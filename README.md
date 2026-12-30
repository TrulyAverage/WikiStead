# WikiStead

A host for wikis whose pages can be styled without writing code, with the code still there for people who prefer it.

WikiStead is in early development. You can create accounts and wikis, gather members and decide who may do what. Pages cannot be written on the website yet. Their engine exists: it stores pages, converts them to editable text and back, and renders them as HTML.

## Working on it

You need Node.js 22.18 or later, pnpm 10 and Docker.

```bash
pnpm install
cp .env.example .env
docker compose -f compose.dev.yaml up -d
pnpm dev
```

Then open http://wikistead.localhost:5173. Wikis get addresses such as http://harbour.wikistead.localhost:5173, which work without further setup in Chrome, Edge and Firefox. Every mail the website sends arrives at http://localhost:8025.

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
