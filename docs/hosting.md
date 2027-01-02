# Running WikiStead in public

This guide sets up WikiStead on a server of your own, with encrypted connections, mail and backups. You need to be able to use a terminal. You do not need to have run a server before.

The commands are for Debian or Ubuntu and for the user `root`. In all of them, replace `wikis.example` with your own domain.

## 1. What you need

- A server with 2 GB of memory and 20 GB of disk, and with a public IPv4 address. Images and archives of wikis are kept on the disk, so choose a larger one if you expect many.
- A domain. It can be a part of one you have, such as `wikis.example.org`.
- An account with a service that sends mail over SMTP. People confirm their address when they sign up, so nobody can take part without mail. Sending from your own server works too, but many large mail providers reject mail from new servers.

## 2. Point the domain at the server

Every wiki gets its own subdomain. Where you manage the domain, add two records:

| Type | Name | Value |
|---|---|---|
| A | `wikis.example` | the IPv4 address of the server |
| A | `*.wikis.example` | the same address |

If the server has an IPv6 address, add two records of the type AAAA with it. Leave them out if you are not sure, because a wrong one keeps some people away. For [one wiki without subdomains](#5-one-wiki-without-subdomains) you need only the first record.

Wait until both names lead to your server. These commands have to print its address:

```bash
getent ahosts wikis.example
getent ahosts any.wikis.example
```

## 3. Install

Sign in to the server and install Git, Docker and two small tools this guide uses. The second command is [Docker's own installer](https://docs.docker.com/engine/install/).

```bash
apt-get update && apt-get install -y git curl cron openssl
curl -fsSL https://get.docker.com | sh
```

If the server has a firewall, open ports 80 and 443 for TCP, and 443 for UDP.

Get WikiStead and make a file for your settings:

```bash
git clone https://github.com/TrulyAverage/WikiStead.git /opt/wikistead
cd /opt/wikistead
cp .env.public.example .env
chmod 600 .env
sed -i "s/^DATABASE_PASSWORD=.*/DATABASE_PASSWORD=$(openssl rand -hex 24)/" .env
```

Open `.env` in an editor, for example with `nano .env`. Fill in `DOMAIN`, `SMTP_URL` and `MAIL_FROM`. Your mail service tells you the server, the port, the user and the password for `SMTP_URL`. For port 465, the address starts with `smtps://` in place of `smtp://`. Every other setting has a comment that explains it.

Then start everything. The first time takes a few minutes.

```bash
docker compose up -d --wait
```

At the end, three lines say `Healthy`. Open `https://wikis.example` in a browser. The first visit takes some seconds, because the server requests its certificate then. Each wiki gets one the same way when it is first opened.

If something else happens, see [when something goes wrong](#12-when-something-goes-wrong).

All commands that start with `docker compose` have to be run in `/opt/wikistead`.

## 4. Make the first account

Sign up on your website and open the link in the mail. Then make your account an operator:

```bash
docker compose exec app node packages/core/scripts/operator.ts add your-username
```

It answers `your-username is now an operator.` and your website has an **Operator** link from then on. Operators read reports about whole wikis, suspend or delete wikis, switch off their CSS, and suspend accounts. To take the role back, write `remove` in place of `add`.

Create a wiki and open it, to see whether its subdomain works.

## 5. One wiki without subdomains

If you want one wiki on the main domain, set `SINGLE_WIKI=true` in `.env` before you start WikiStead for the first time. After you have made your account an operator, the front page lets you create the wiki or restore it from an archive. Until then it shows the command for that.

Choose this at the beginning. An installation that has several wikis would show only the oldest one.

## 6. Mail that arrives

Mail from a domain without the right records often ends up as spam. Your mail service shows you records for these two:

- SPF names the servers that may send mail for your domain.
- DKIM is a key with which your mail service signs each mail.

Add them where you manage the domain. The sender in `MAIL_FROM` has to use that domain. A third record, DMARC, tells others what to do with mail that fails both checks. This one is a safe start:

| Type | Name | Value |
|---|---|---|
| TXT | `_dmarc.wikis.example` | `v=DMARC1; p=none` |

To test it, sign up with a second address at a large mail provider. In the mail it receives, look for the option to show the original. It should say `pass` for SPF and DKIM.

## 7. Keep images with an S3 service

Images and archives are on the server's disk unless you set the `S3_` lines in `.env`. Any service that understands the S3 protocol works. The bucket should be private, because WikiStead checks who may see an image and passes it on.

Before the first start, fill in the lines and remove the `#` in front of them. WikiStead tries out the bucket when it starts, and stops with a message if it cannot store, read and delete a file.

To move an installation that has images already, fill in the lines and then run:

```bash
docker compose stop app
docker compose run --rm app node packages/core/scripts/files.ts copy
docker compose up -d --wait
```

The second command says how many files it copied. If it stops halfway, run it again. It skips what is there already. The copy on the disk stays, so you can go back by running the same command with `--to-disk` at the end and removing the lines.

## 8. Backups

A backup has the file `.env`, the database, the images and the version of WikiStead they belong to. The database comes before the images, so that every image it mentions is in the backup too.

This makes a script that puts a backup into `/var/backups/wikistead` and removes those older than 14 days:

```bash
cat > /etc/cron.daily/wikistead <<'END'
#!/bin/sh
set -eu
umask 077
backups=/var/backups/wikistead
folder=$backups/$(date +%F-%H%M%S)
rm -rf "$backups/unfinished"
mkdir -p "$backups/unfinished"
cd /opt/wikistead
cp .env "$backups/unfinished/settings"
git rev-parse HEAD > "$backups/unfinished/version"
docker compose exec -T database pg_dump -U wikistead -Fc wikistead > "$backups/unfinished/database"
docker compose exec -T app sh -c 'tar -cf - -C /data . || [ $? -eq 1 ]' > "$backups/unfinished/files.tar"
mv "$backups/unfinished" "$folder"
find "$backups" -mindepth 1 -maxdepth 1 -mtime +14 -exec rm -r {} +
END
chmod +x /etc/cron.daily/wikistead
```

The server runs it every night. Run it once by hand now:

```bash
/etc/cron.daily/wikistead
ls -lh /var/backups/wikistead/*
```

You should see a folder with the date and the time, and four files in it that are not empty. A folder named `unfinished` means that something went wrong, and the message says what. If `tar` says that a file was removed while it was reading, that image was deleted at that moment and the backup is fine.

If the images are with an S3 service, `files.tar` has nothing in it. Turn on versions for the bucket, or have the service copy it.

A backup on the same disk is lost together with it. Copy the folder to another place every day, for example with `rsync` or `restic`. It contains email addresses and the keys to your services, so keep it where only you can read it.

### Restore a backup

> **Warning:** `docker compose down --volumes` deletes all wikis and accounts that are on the server now. On a new server there is nothing to delete.

On a new server, do steps 2 and 3 first, up to making the file `.env`. Put your backup in `/var/backups/wikistead`. Then, with the name of the backup you want:

```bash
cd /opt/wikistead
backup=/var/backups/wikistead/2027-01-31-062501
cp "$backup/settings" .env
docker compose down --volumes
docker compose up -d --wait database
docker compose exec -T database pg_restore -U wikistead -d wikistead --exit-on-error < "$backup/database"
docker compose run --rm --no-deps -T app tar -xf - -C /data < "$backup/files.tar"
docker compose up -d --wait
```

Try this once on another server before you need it.

## 9. Update

Make a backup first. An update can change the database, and only a backup brings the old version back.

```bash
cd /opt/wikistead
/etc/cron.daily/wikistead
git pull
docker compose build --pull
docker compose up -d --wait
```

The website is away for some seconds. Visitors see a message that asks them to try again in a minute.

To go back, return to the version the backup was made with, and then [restore the backup](#restore-a-backup):

```bash
git checkout "$(cat /var/backups/wikistead/2027-01-31-062501/version)"
docker compose build
```

Before the next update, run `git checkout main`.

This guide keeps the database at PostgreSQL 18. Do not change that number in `compose.yaml` on your own, because a newer PostgreSQL cannot read the files of an older one.

## 10. If anyone can make a wiki

On a public host, you are responsible for what strangers write. These parts of WikiStead help with that:

- `APPROVE_WIKIS=true` in `.env` has every new wiki wait until an operator approves it.
- Reports about a whole wiki are under **Operator**. Reports about a page go to the moderators of its wiki.
- A suspended wiki closes to everyone and keeps its content. Its owners see the reason, and can still export it.
- **Switch off CSS** takes away the CSS that admins wrote for the themes and elements of a wiki, for example if it imitates another website. Colors and layout stay, nothing is deleted, and the admins see your reason. If you cannot reach the website, run `docker compose exec app node packages/core/scripts/operator.ts css-off your-username address-of-the-wiki "The reason"`. `css-on` takes it back.
- **Refuse exports** is for content that nobody may pass on. Use it together with suspending.
- **Delete this wiki** closes a wiki and removes it after 14 days, in which you can bring it back. You can also have it removed at once. It stays in your backups until those are removed.
- A suspended account cannot sign in. What it wrote stays.

Every one of these is in the operators' log with a name and a reason.

Many countries require a public website to have terms, a privacy page and a way to reach you. WikiStead cannot write these for you. Put their addresses into `TERMS_URL`, `PRIVACY_URL` and `CONTACT_URL`, and they appear at the bottom of every screen. For the privacy page, the README lists [which personal data is kept](../README.md#personal-data), who sees it and for how long. Caddy and the app write no list of visitors. Your mail service and your backups hold personal data as well.

If you change the code of WikiStead, the license requires that visitors can get your version. Put its address into `SOURCE_URL`.

After you change `.env`, run this to use the new settings:

```bash
docker compose up -d --wait
```

## 11. More than 50 new wikis a week

Let's Encrypt issues at most 50 new certificates a week for one domain and its subdomains. Above that, new wikis cannot be opened for some days. One certificate for all subdomains avoids this. To get it, Caddy has to add a record to your domain by itself, which works with most DNS providers.

Find your provider in the [list of modules](https://github.com/caddy-dns). This example is for Cloudflare. For another one, replace `cloudflare` in both files, and look in the module's description for what comes after the name.

```bash
cat > Dockerfile.proxy <<'END'
FROM caddy:2-builder AS builder
RUN xcaddy build --with github.com/caddy-dns/cloudflare
FROM caddy:2
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
END
cat > Caddyfile.proxy <<'END'
{$DOMAIN}, *.{$DOMAIN} {
	tls {
		dns cloudflare {env.DNS_TOKEN}
	}
	encode zstd gzip
	reverse_proxy app:3000
}
END
cat > compose.override.yaml <<'END'
services:
  proxy:
    build: { context: ., dockerfile: Dockerfile.proxy }
    image: wikistead-proxy
    environment:
      DOMAIN: ${DOMAIN}
    env_file: .env.proxy
    volumes: ["./Caddyfile.proxy:/etc/caddy/Caddyfile:ro"]
END
```

Create a token at your provider that may change the records of this domain only. Put it into a file of its own, which only the proxy reads, and start again:

```bash
echo 'DNS_TOKEN=your-token' > .env.proxy
chmod 600 .env.proxy
docker compose up -d --build --wait
```

Docker reads `compose.override.yaml` by itself. Updates leave these four files alone. The backup does not have them, so keep a copy.

## 12. When something goes wrong

See which part has a problem, and read what it says:

```bash
docker compose ps --all
docker compose logs --tail 50 app
docker compose logs --tail 50 proxy
```

**The app does not start.** Its log names every setting that is wrong, such as `SMTP_URL is missing.` Correct it in `.env` and run `docker compose up -d --wait` again.

**`Cannot read IPv6 setup`.** IPv6 is turned off on the server. Set `IPV6=false` in `.env`.

**`port is already allocated` or `address already in use`.** Another web server is using port 80 or 443. Stop it, for example with `systemctl disable --now apache2` or `nginx`.

**The browser says the connection is not safe, or cannot connect.** The proxy's log has the reason next to the name. In most cases the name does not lead to this server yet, port 80 or 443 is closed in a firewall, or an AAAA record has a wrong address. A name that is neither your domain nor a wiki never gets a certificate. After several failed attempts Let's Encrypt makes you wait for an hour.

**No mail arrives.** The app's log says `Mail could not be sent` with the reason. Many companies that rent out servers block the ports for mail until you ask them. If the log shows nothing, the mail was sent, so look in the spam folder and at [the records for mail](#6-mail-that-arrives).

**The disk is full.** `docker system df` shows what uses it. `docker image prune` removes what old updates left behind. Exports and restores are refused when they would leave less than 1 GB free, so that the database can go on writing.

**Someone deleted pages or images by mistake.** That does not need a backup. Moderators can bring them back on the wiki.

When you ask for help, add the output of the three commands. Remove names and addresses from it first.
