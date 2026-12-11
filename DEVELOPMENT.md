# Local Development

## Prerequisites
- **Node >= 22.12** (see [`.nvmrc`](./.nvmrc))
- **Python 3.9+**
- Sibling [`aeclib`](https://github.com/aeclib/aeclib) repository checked out at `../aeclib`

## Setup & Run

```bash
npm install
npm run dev
```

`predev` and `prebuild` automatically run [`scripts/bundle-aeclib.py`](./scripts/bundle-aeclib.py) to package `../aeclib` into `public/wheels/` (gitignored) for the Pyodide Web Worker.

## Scripts

```bash
npm test      # Run Vitest unit tests
npm run build # Typecheck + bundle production static site into dist/
```

## GitHub Pages Deployment

Deployment is handled automatically on pushes to `main` (or manual dispatch) via [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which checks out `aeclib/aeclib` at `AECLIB_REF`, bundles the wheel, runs `npm test` and `npm run build`, and publishes `./dist` to GitHub Pages.
