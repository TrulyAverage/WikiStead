# WikiStead

A host for wikis whose pages can be styled without writing code, with the code still there for people who prefer it.

WikiStead is in early development. There is no website to run yet. The part that exists is the page engine, which stores pages, converts them to editable text and back, and renders them as HTML.

## Working on it

You need Node.js 22.18 or later and pnpm 10.

```bash
pnpm install
pnpm test
pnpm typecheck
```

To see what a page looks like, turn the example into an HTML file and open it in a browser:

```bash
pnpm preview examples/tour.md tour.html
```

The example, `examples/tour.md`, uses every element and shows how each one is written.

## License

[AGPL-3.0-or-later](LICENSE)
