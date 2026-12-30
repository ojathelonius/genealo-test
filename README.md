# Genealo

A small, private family-tree viewer for local GEDCOM files. Genealo runs entirely in your browser: your `.ged` file is never uploaded or sent to a server. The local Vite process only serves the app and its built-in demo.

**Live app:** https://ojathelonius.github.io/genealo-test/

## Requirements

- Node.js 20 or newer
- npm (included with Node.js)

## Run locally on Windows

Open **Command Prompt**, **PowerShell**, or **Git Bash** and run:

```bash
cd C:\Users\louis\code\genealo
npm install
npm run dev
```

Then open **http://localhost:5173** in your browser.

The built-in fictional **29-person demo** loads automatically. It is a coherent Yorkshire family spanning five generations (1912–2024), with plausible dates and places, siblings, cousins, half-siblings, and one remarriage. It renders as one connected family without warnings. Large trees open at a readable zoom focused on the earliest-born person; use **Fit** for the full overview. If port 5173 is already busy, Vite prints the actual local URL in the terminal. To choose a different port explicitly:

```bash
npm run dev -- --port 5174
```

Then open `http://localhost:5174`.

## Use the app

- **Open .ged** — choose a local GEDCOM file.
- **Drag and drop** — drop a `.ged` file anywhere in the window.
- **Demo** — restore the built-in example.
- **Drag the canvas** — pan around the tree.
- **Mouse wheel / pinch** — zoom in and out.
- **+ / −** — zoom with buttons.
- **Fit** or **F** — fit the whole tree in the viewport.

Cards show each person's name and lifespan. Hover over a card to see full birth and death dates when present.

## Supported input

- GEDCOM **5.5.1** with **UTF-8** encoding
- Individual (`INDI`) and family (`FAM`) records
- `NAME`, `GIVN`, and `SURN` names
- `BIRT`, `DEAT`, and `MARR` dates
- `HUSB`, `WIFE`, `CHIL`, `FAMC`, and `FAMS` relationships
- Disconnected family groups and isolated individuals

As required by the selected family-chart data format, each displayed person must have `SEX M` or `SEX F`. Records with `U`, `X`, a blank value, or another value are skipped and reported in a persistent **incomplete tree** warning. Missing references and relationship cycles are also reported rather than failing silently.

GEDCOM 7 and legacy encodings such as ANSEL are not supported in this version; the app shows a clear import error for them.

## How the layout works

1. GEDCOM records are normalized into people, unions, and symmetric parent/child/spouse relationships.
2. The graph is split into connected components so disconnected families can share one viewport.
3. [family-chart](https://github.com/donatso/family-chart) supplies the couple-aware layout when it covers every person in a component exactly once.
4. Components that family-chart cannot represent completely use [d3-dag](https://github.com/erikbrinkman/d3-dag), a layered Sugiyama-style DAG layout. A deterministic layered layout is the last-resort fallback.
5. D3 renders the composed result as a minimal SVG with shared pan/zoom.

This coverage check prevents the root-centric family-chart layout from silently omitting extended relatives or disconnected people.

## Tests and production build

```bash
npm test
npm run build
```

For browser tests, install Chromium once and then run Playwright:

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright starts its own local server on port 4173. Screenshots from the test run are written to `artifacts/`.

To serve the production build locally:

```bash
npm run build
npm run preview
```

Open **http://localhost:4173/genealo-test/** (production builds use the repository’s Pages base path).

## GitHub Pages deployment

Pushes to `main` run `.github/workflows/deploy.yml`, which installs dependencies, runs the unit tests, builds the static site, and deploys `dist/` with the official GitHub Pages actions. The repository’s Pages source is **GitHub Actions**. The workflow can also be started manually with **Actions → Deploy to GitHub Pages → Run workflow**.

Live URL: **https://ojathelonius.github.io/genealo-test/**

## Project structure

```text
genealo/
├── .github/
│   └── workflows/
│       └── deploy.yml        # Build and deploy to GitHub Pages
├── public/
│   └── demo.ged              # Built-in realistic 29-person, five-generation demo
├── src/
│   ├── encoding.js           # Strict UTF-8 decoding
│   ├── gedcom.js             # GEDCOM parsing, normalization, and validation
│   ├── graph.js              # Components, root candidates, and cycle detection
│   ├── layout.js             # family-chart composition and d3-dag fallback
│   ├── viewer.js             # D3 SVG rendering, pan, zoom, and fit
│   ├── main.js               # Import, demo, warnings, and UI state
│   └── styles.css            # Responsive minimal styling
├── tests/
│   ├── fixtures/             # Disconnected, extended, cyclic, and invalid-data cases
│   ├── encoding.test.js
│   ├── gedcom.test.js
│   ├── layout.test.js
│   └── e2e/app.spec.js       # Real-browser workflows and screenshots
├── index.html
├── package.json
├── playwright.config.js
├── vite.config.js            # Local development and Pages base paths
└── vitest.config.js
```

## Current limits

- Viewing only; no editing or GEDCOM export.
- GEDCOM 5.5.1 UTF-8 only.
- M/F sex values only, with explicit skipping and warnings for other values.
- Very large files may take longer to lay out and can produce a dense canvas; use zoom and Fit to navigate.
