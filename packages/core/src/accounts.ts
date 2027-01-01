import { randomBytes } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import { type Queries, schema } from '@wikistead/db'
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notExists, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { accountSuspended, signedOut, writeLog } from './access.ts'
import { noteAddress } from './addresses.ts'
import { type Actor, type Context, DAY, HOUR, later, type Mail, MINUTE } from './context.ts'
import { checkEmail, checkPassword, checkUsername } from './names.ts'
import { describe, invalid, Problem, violatedConstraint } from './problem.ts'
import { countAttempt, forgetAttempt, mailKey, networkOf } from './rate-limits.ts'
import { otherSessions } from './sessions.ts'
import { createToken, hashToken } from './tokens.ts'
import { discardChanges } from './waiting.ts'

const { accounts, accountTokens, invitations, joinRequests, members, retiredUsernames, sessions, themeDrafts, waitingChanges, wikis } = schema

type Account = typeof accounts.$inferSelect
type TokenKind = typeof accountTokens.$inferSelect['kind']

const LIFETIME: Record<TokenKind, number> = { verify: DAY, change_email: DAY, reset: HOUR }
/** An account that is never confirmed is removed after this time, which frees its username. */
export const UNCONFIRMED_LIFETIME = 7 * DAY

const usernameTaken = () =>
  new Problem('username-taken', 'This username is taken. Choose another one, or sign in if it is yours.', { field: 'username' })
const linkExpired = () => new Problem('link-expired', 'This link has expired or was already used.')
const emailTaken = () => new Problem('email-taken', 'This email address already belongs to another account.')

export function createAccounts(context: Context) {
  const { db } = context
  /** Checked when an account does not exist, so that both cases take the same time. */
  const placeholderHash = hashPassword(createToken())

  const find = (accountId: string) => findAccount(context, accountId)

  async function findConfirmed(email: string): Promise<Account | undefined> {
    const [account] = await db.select().from(accounts).where(and(eq(accounts.email, email), isNotNull(accounts.emailVerifiedAt)))
    return account
  }

  const link = (path: string, token: string) => new URL(`/-/${path}?token=${token}`, context.baseUrl).href

  async function createLink(kind: TokenKind, account: Account, newEmail?: string): Promise<string> {
    const token = createToken()
    await db.transaction(async (tx) => {
      if (!await lockAccount(tx, account.id)) throw signedOut()
      await tx.delete(accountTokens).where(and(eq(accountTokens.accountId, account.id), eq(accountTokens.kind, kind)))
      await tx.insert(accountTokens).values({
        accountId: account.id, kind, newEmail, hash: hashToken(token), expiresAt: later(context, LIFETIME[kind]),
      })
    })
    return link(kind === 'reset' ? 'reset' : 'verify', token)
  }

  /** Uses a link up. Every other link of the account stops working too, because the account has changed. */
  async function useToken(tx: Queries, token: string, kinds: TokenKind[]) {
    const isThis = eq(accountTokens.hash, hashToken(token))
    // The account comes first, as everywhere, so that two changes at once never wait for each other.
    const [found] = await tx.select({ accountId: accountTokens.accountId }).from(accountTokens).where(isThis)
    if (!found || !await lockAccount(tx, found.accountId)) throw linkExpired()
    const [used] = await tx.delete(accountTokens).where(isThis).returning()
    if (!used || !kinds.includes(used.kind) || used.expiresAt <= context.now()) throw linkExpired()
    await tx.delete(accountTokens).where(eq(accountTokens.accountId, used.accountId))
    return used
  }

  async function send(mail: Mail): Promise<void> {
    try {
      await context.mailer.send(mail)
    } catch (error) {
      console.error('Mail could not be sent:', describe(error))
      throw new Problem('mail-failed', 'The mail could not be sent. Try sending it again in a few minutes.')
    }
  }

  const countMail = (email: string) => countAttempt(context, { key: mailKey(email), count: 3, period: HOUR })

  /** Asks the owner of an address to confirm it, or tells them it is already in use. The sender is not told which. */
  async function sendConfirmation(account: Account, email: string, kind: 'verify' | 'change_email'): Promise<void> {
    const owner = await findConfirmed(email)
    if (owner) {
      return send({
        to: email,
        subject: 'You already have an account',
        text: `Someone, perhaps you, tried to use this address for another WikiStead account.\n\n` +
          `You already have an account with it. Your username is ${owner.username}. If you forgot your password, ask for a new one here:\n\n` +
          `${new URL('/-/forgot', context.baseUrl).href}\n\nIf it was not you, you can ignore this mail. Nothing has changed.\n`,
      })
    }
    const url = await createLink(kind, account, kind === 'change_email' ? email : undefined)
    await send({
      to: email,
      subject: 'Confirm your email address',
      text: `Open this link to confirm this address for the WikiStead account "${account.username}":\n\n${url}\n\n` +
        `The link works for 24 hours. ${account.emailVerifiedAt ? '' : 'An account that is not confirmed within 7 days is removed. '}` +
        `If you did not ask for this, ignore this mail and do not open the link.\n`,
    })
  }

  return {
    async signUp(input: { username: string; email: string; password: string; ip: string }): Promise<{ accountId: string; mailed: boolean }> {
      const username = checkUsername(input.username)
      const email = checkEmail(input.email)
      checkPassword(input.password, username, email)
      // Usernames are public, so trying them has a loose limit and does not count as signing up.
      const network = networkOf(input.ip)
      await countAttempt(context, { key: `username:${network}`, count: 60, period: HOUR })
      if ((await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.username, username))).length > 0 || await isRetired(db, username)) throw usernameTaken()
      await countAttempt(context, { key: `sign-up:${network}`, count: 5, period: HOUR })
      await countAttempt(context, { key: `sign-up-day:${network}`, count: 20, period: DAY })
      await countMail(email)
      const passwordHash = await hashPassword(input.password)
      const account = await db.transaction(async (tx) => {
        const [account] = await tx.insert(accounts).values({ username, email, passwordHash, createdAt: context.now() })
          .onConflictDoNothing({ target: accounts.username }).returning()
        // Looked up again, because the name may have been given up just now.
        if (!account || await isRetired(tx, username)) throw usernameTaken()
        return account
      })
      await noteAddress(context, account.id, input.ip)
      // The account exists either way. The person can ask for the mail again.
      const mailed = await sendConfirmation(account, email, 'verify').then(() => true, (error) => {
        if (error instanceof Problem) return false
        throw error
      })
      return { accountId: account.id, mailed }
    },

    async resendVerification(actor: Actor): Promise<void> {
      const account = await find(actor.accountId)
      if (account.emailVerifiedAt) throw new Problem('already-verified', 'Your email address is already confirmed.')
      await countMail(account.email)
      await sendConfirmation(account, account.email, 'verify')
    },

    /** Uses a link that confirms the address of a new account or a changed address. */
    async verifyEmail(token: string): Promise<{ accountId: string }> {
      const changed = await db.transaction(async (tx) => {
        const used = await useToken(tx, token, ['verify', 'change_email'])
        const [before] = await tx.select().from(accounts).where(eq(accounts.id, used.accountId))
        await tx.update(accounts)
          .set({ emailVerifiedAt: context.now(), ...(used.newEmail ? { email: used.newEmail } : {}) })
          .where(eq(accounts.id, used.accountId))
        return { before: before!, newEmail: used.newEmail }
      }).catch((error) => {
        throw violatedConstraint(error) === 'accounts_confirmed_email' ? emailTaken() : error
      })
      const { before, newEmail } = changed
      if (newEmail && before.emailVerifiedAt) {
        context.background(send({
          to: before.email,
          subject: 'Your email address was changed',
          text: `The email address of your WikiStead account "${before.username}" was changed to another one. ` +
            `This address no longer works for signing in.\n\nIf it was not you, contact the people who run ${context.baseUrl.host}.\n`,
        }))
      }
      return { accountId: before.id }
    },

    /** Checks a username or confirmed email address together with a password. Returns the account's id. */
    async checkPassword(input: { login: string; password: string; ip: string }): Promise<string> {
      const login = input.login.replaceAll('\0', '').trim().toLowerCase().slice(0, 254)
      const account = login.includes('@')
        ? await findConfirmed(login)
        : (await db.select().from(accounts).where(and(eq(accounts.username, login), isNull(accounts.deletedAt))))[0]
      const network = networkOf(input.ip)
      // By what was typed. Counting by account would reveal which address belongs to a username.
      const pair = `sign-in:${hashToken(login)}:${network}`
      const all = `sign-in:${network}`
      await countAttempt(context, { key: pair, count: 10, period: 15 * MINUTE })
      await countAttempt(context, { key: all, count: 100, period: HOUR })
      const correct = await matches(account?.passwordHash ?? await placeholderHash, input.password)
      if (!account || !correct) {
        throw new Problem('wrong-login', 'The username or password is not right. If you have not confirmed your email address yet, sign in with your username.')
      }
      await forgetAttempt(context, pair)
      await forgetAttempt(context, all)
      // Only someone who knows the password learns this.
      if (account.suspendedAt) throw accountSuspended(account.suspendedReason)
      await noteAddress(context, account.id, input.ip)
      return account.id
    },

    /** Sends a link for a new password if the address has an account. Gives the same answer if it does not. */
    async requestReset(input: { email: string; ip: string }): Promise<void> {
      const email = checkEmail(input.email)
      await countAttempt(context, { key: `reset:${networkOf(input.ip)}`, count: 10, period: HOUR })
      await countMail(email)
      // Not awaited, because the time this takes would reveal whether there is an account.
      context.background((async () => {
        const account = await findConfirmed(email) ??
          (await db.select().from(accounts).where(eq(accounts.email, email)).orderBy(desc(accounts.createdAt)).limit(1))[0]
        if (!account || account.suspendedAt) return
        const url = await createLink('reset', account)
        await send({
          to: email,
          subject: 'Choose a new password',
          text: `Open this link to choose a new password for the WikiStead account "${account.username}":\n\n${url}\n\n` +
            `The link works for one hour. If you did not ask for this, you can ignore this mail. Your password stays the same.\n`,
        })
      })())
    },

    /** Sets a new password and signs the account out everywhere. Using the link also proves the address. */
    async resetPassword(token: string, password: string): Promise<{ accountId: string }> {
      const [pending] = await db.select({ username: accounts.username, email: accounts.email }).from(accountTokens)
        .innerJoin(accounts, eq(accounts.id, accountTokens.accountId)).where(eq(accountTokens.hash, hashToken(token)))
      if (!pending) throw linkExpired()
      checkPassword(password, pending.username, pending.email)
      const passwordHash = await hashPassword(password)
      return db.transaction(async (tx) => {
        const { accountId } = await useToken(tx, token, ['reset'])
        await tx.update(accounts).set({ passwordHash, emailVerifiedAt: context.now() }).where(eq(accounts.id, accountId))
        await tx.delete(sessions).where(eq(sessions.accountId, accountId))
        return { accountId }
      }).catch((error) => {
        throw violatedConstraint(error) === 'accounts_confirmed_email' ? emailTaken() : error
      })
    },

    /** Sets a new password and ends every session except the given one. */
    async changePassword(actor: Actor, sessionId: string, current: string, next: string): Promise<void> {
      const account = await confirmPassword(context, actor, current)
      checkPassword(next, account.username, account.email)
      const passwordHash = await hashPassword(next)
      await db.transaction(async (tx) => {
        await tx.update(accounts).set({ passwordHash }).where(eq(accounts.id, account.id))
        await tx.delete(accountTokens).where(and(eq(accountTokens.accountId, account.id), eq(accountTokens.kind, 'reset')))
        await tx.delete(sessions).where(otherSessions(account.id, sessionId))
      })
    },

    /** Asks the new address for confirmation. Nothing changes until then. */
    async changeEmail(actor: Actor, password: string, newEmail: string): Promise<void> {
      const email = checkEmail(newEmail)
      const account = await confirmPassword(context, actor, password)
      if (email === account.email && account.emailVerifiedAt) throw invalid('email', 'This already is your email address.')
      await countMail(email)
      await sendConfirmation(account, email, 'change_email')
    },

    /** The wikis that would be without an owner if this account were gone. */
    onlyOwnerOf: (actor: Actor) => onlyOwnerOf(db, actor.accountId),

    /**
     * Deletes an account. What the person wrote stays, under a name that says nothing about them. Text they wrote is not
     * searched for their name.
     */
    async remove(actor: Actor, password: string): Promise<void> {
      const { id, username } = await confirmPassword(context, actor, password)
      await db.transaction(async (tx) => {
        const [account] = await tx.select().from(accounts).where(and(eq(accounts.id, id), isNull(accounts.deletedAt))).for('no key update')
        if (!account) return
        // Every change of roles takes the same lock, so nobody can become the only owner from here on.
        const joined = tx.select({ id: members.wikiId }).from(members).where(eq(members.accountId, id))
        await tx.select({ id: wikis.id }).from(wikis).where(inArray(wikis.id, joined)).orderBy(asc(wikis.id)).for('no key update')
        const owned = await onlyOwnerOf(tx, id)
        if (owned.length > 0) throw new Problem('only-owner', 'You are the only owner of a wiki. Hand it over first.', { details: { wikis: owned } })

        await tx.delete(accountTokens).where(eq(accountTokens.accountId, id))
        await tx.delete(sessions).where(eq(sessions.accountId, id))
        await tx.delete(joinRequests).where(eq(joinRequests.accountId, id))
        await tx.delete(invitations).where(or(eq(invitations.invitedBy, id), account.emailVerifiedAt ? eq(invitations.email, account.email) : undefined))
        await tx.delete(themeDrafts).where(eq(themeDrafts.accountId, id))
        await discardChanges(context, tx, eq(waitingChanges.authorId, id))
        for (const { wikiId, role } of await tx.delete(members).where(eq(members.accountId, id)).returning()) {
          await writeLog(tx, { wikiId, actor, action: 'left', details: { from: role }, at: context.now() })
        }
        await tx.insert(retiredUsernames).values({ hash: hashToken(username) }).onConflictDoNothing()
        await tx.update(accounts).set({
          username: `deleted-${randomBytes(5).toString('hex').slice(0, 8)}`, email: '', passwordHash: '', emailVerifiedAt: null, isOperator: false, deletedAt: context.now(),
        }).where(eq(accounts.id, id))
      })
    },

    async details(actor: Actor): Promise<{ username: string; email: string; verified: boolean }> {
      const account = await find(actor.accountId)
      return { username: account.username, email: account.email, verified: account.emailVerifiedAt !== null }
    },
  }
}

/** Locks an account against other changes. Returns false if it is deleted or suspended. */
async function lockAccount(queries: Queries, id: string): Promise<boolean> {
  const [account] = await queries.select({ deletedAt: accounts.deletedAt, suspendedAt: accounts.suspendedAt }).from(accounts).where(eq(accounts.id, id)).for('no key update')
  return account !== undefined && account.deletedAt === null && account.suspendedAt === null
}

const isRetired = async (queries: Queries, username: string) =>
  (await queries.select().from(retiredUsernames).where(eq(retiredUsernames.hash, hashToken(username)))).length > 0

/** The wikis that have no other owner than this account. */
export async function onlyOwnerOf(queries: Queries, accountId: string): Promise<{ address: string; name: string }[]> {
  const other = alias(members, 'other')
  return queries.select({ address: wikis.address, name: wikis.name }).from(members).innerJoin(wikis, eq(wikis.id, members.wikiId))
    .where(and(
      eq(members.accountId, accountId), eq(members.role, 'owner'),
      // Nobody has to look after a wiki that is about to be gone.
      ne(wikis.status, 'deleted'),
      notExists(queries.select({ id: other.accountId }).from(other).where(and(eq(other.wikiId, members.wikiId), eq(other.role, 'owner'), ne(other.accountId, accountId)))),
    )).orderBy(asc(wikis.name))
}

/** Two passes over 19 MiB, as OWASP recommends for Argon2id, which is the library's default variant. */
const hashPassword = (password: string) =>
  hash(password.normalize('NFKC'), { memoryCost: 19_456, timeCost: 2, parallelism: 1 })

const matches = (passwordHash: string, password: string) =>
  password.length > 200 ? Promise.resolve(false) : verify(passwordHash, password.normalize('NFKC'))

async function findAccount({ db }: Context, accountId: string): Promise<Account> {
  const [account] = await db.select().from(accounts).where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt), isNull(accounts.suspendedAt)))
  if (!account) throw new Problem('signed-out', 'Sign in again to continue.')
  return account
}

/** Asks for the password again before something that cannot be undone easily. */
export async function confirmPassword(context: Context, actor: Actor, password: string): Promise<Account> {
  const account = await findAccount(context, actor.accountId)
  const key = `password:${account.id}`
  await countAttempt(context, { key, count: 10, period: 15 * MINUTE })
  if (!await matches(account.passwordHash, password)) throw new Problem('wrong-password', 'This is not your current password.', { field: 'current' })
  await forgetAttempt(context, key)
  return account
}
