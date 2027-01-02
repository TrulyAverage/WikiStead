# WikiStead

A host for wikis whose pages can be styled without writing code, with the code still there for people who prefer it.

WikiStead is in early development. These parts work:

- Accounts, wikis and members, with a choice of who may do what on a wiki, in a category or on a page.
- A visual editor for pages with info boxes, columns, tabs, tables and images. Colors, borders and widths are settings beside the page.
- The same pages as code, in Markdown with a preview. You can switch while you write.
- Merging, when two people edit a page at once.
- Themes for a whole wiki, for a category or for a single page, with eight finished ones to choose from. Each was checked for contrast, and readers can turn themes off.
- An editor for themes that needs no code. Colors, fonts, images and the layout have controls beside a page that changes at once. It warns about text that is hard to read, and every published version can be brought back.
- CSS for themes, for those who want more than the controls. It changes the page while you write, and it cannot reach anything outside the wiki. The [names it can rely on](docs/theme-css.md) are listed with examples.
- Elements that a wiki makes itself, such as a character card with fields for a name and a portrait. People fill them in beside the page, and a change to an element reaches every page with it. The [guide to own elements](docs/elements.md) has examples.
- Themes as files, with their images, for taking a theme to another wiki.
- A menu that admins fill with their own links.
- Page history with comparing, restoring, renaming and deleting, and a list of recent changes.
- Approval for the first changes of newcomers, which readers do not see until a moderator lets them through.
- Reverting everything a person did on a wiki in one step, which can be undone, and blocking them.
- Reports from readers and a log of what moderators and admins did.
- Search through the titles, tags and texts of a wiki.
- Exporting a whole wiki with its history as one file, and restoring it on another installation. The [format of the file](docs/archive-format.md) is described for other tools.
- Deleting a wiki, with 14 days to change your mind.

The Wikidot importer is planned. To run WikiStead in public, follow the [guide for hosting](docs/hosting.md).

## Working on it

You need Node.js 22.18 or later, pnpm 10 and Docker.

```bash
pnpm install
cp .env.example .env
docker compose -f compose.dev.yaml up -d
pnpm dev
```

Then open http://wikistead.localhost:5173. Wikis get addresses such as http://harbour.wikistead.localhost:5173, which work without further setup in Chrome, Edge and Firefox. Every mail the website sends arrives at http://localhost:8025.

Uploaded images are stored in the folder named by `FILES_DIR` in `.env`, which is `data/files` unless you change it. The database only knows their names, so a backup needs both. They can also be kept with an S3 service, which `.env.example` explains. `pnpm files copy` moves the ones you have.

To approve wikis and choose the ones on the front page, make your account an operator:

```bash
pnpm operator add your-username
```

Operators also read reports about whole wikis, suspend wikis and accounts, switch off the CSS of a wiki, and see what other operators did. They find this under **Operator** on the main domain. A suspended wiki keeps its content and its address, and a suspended account keeps what it wrote. All of this can be taken back.

## Personal data

| What | Who sees it | How long it is kept |
| - | - | - |
| Username | everyone | until the account is deleted |
| Email address | the person and operators | until the account is deleted |
| Network addresses an account was used from, once a day | operators | 90 days, also after the account is deleted |
| Accounts whose email address was never confirmed | operators | 7 days |
| Changes that a moderator declined | their author and moderators | 30 days |
| Reports, with the name of whoever sent them | moderators, or operators if they are about a whole wiki | as long as the wiki |
| Logs of what moderators, admins and operators did | moderators or operators | as long as the wiki, or as long as the installation |
| Pages, edits and images | whoever may read them | as long as the wiki, with "Deleted account" as the author once the account is deleted |
| Archives of a wiki, with the usernames of everyone who wrote there | owners of the wiki | 7 days, or until there is a newer one. A copy that an owner downloaded is out of reach |
| Names of authors in a restored wiki | whoever may read what they wrote | as long as the wiki, or until an owner or operator takes the name away |
| A wiki that was deleted | nobody, except that its owners can export it | 14 days |

A network address counts how often something was tried, such as signing in, for at most a day. For IPv6 only the first half of an address is stored.

Run the tests before you send a change. The browser tests need a browser, which the first command downloads once.

```bash
pnpm --filter @wikistead/web exec playwright install chromium
pnpm test
pnpm test:browser
pnpm typecheck
```

To see what a page looks like, turn the example into an HTML file and open it in a browser:

```bash
pnpm preview examples/tour.md tour.html
```

The example, `examples/tour.md`, uses every element and shows how each one is written.

## License

[AGPL-3.0-or-later](LICENSE)
