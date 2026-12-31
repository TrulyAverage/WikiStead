# WikiStead

A host for wikis whose pages can be styled without writing code, with the code still there for people who prefer it.

WikiStead is in early development. These parts work:

- Accounts, wikis and members, with a choice of who may do what on a wiki, in a category or on a page.
- A visual editor for pages with info boxes, columns, tabs, tables and images. Colors, borders and widths are settings beside the page.
- The same pages as code, in Markdown with a preview. You can switch while you write.
- Merging, when two people edit a page at once.
- Page history with comparing, restoring, renaming and deleting, and a list of recent changes.

Themes without code, tools against vandalism and the Wikidot importer are planned. There is no guide for running WikiStead in public yet.

## Working on it

You need Node.js 22.18 or later, pnpm 10 and Docker.

```bash
pnpm install
cp .env.example .env
docker compose -f compose.dev.yaml up -d
pnpm dev
```

Then open http://wikistead.localhost:5173. Wikis get addresses such as http://harbour.wikistead.localhost:5173, which work without further setup in Chrome, Edge and Firefox. Every mail the website sends arrives at http://localhost:8025.

Uploaded images are stored in the folder named by `FILES_DIR` in `.env`, which is `data/files` unless you change it. The database only knows their names, so a backup needs both.

To approve wikis and choose the ones on the front page, make your account an operator:

```bash
pnpm operator add your-username
```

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
