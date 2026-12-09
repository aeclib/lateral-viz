# Lateral-Viz

Free, open-source, 100% client-side lateral **wind** and **seismic** load visualizer for residential, low-rise, and mid-rise buildings under 100 feet tall—built with [`aeclib`](https://github.com/aeclib/aeclib) running directly in the browser via Pyodide WebAssembly.

## Features
- **Multi-View Pure Vector SVG:** Interactive **Isometric (2.5D)** (with corner camera snaps & drag-orbit), **2D Elevation**, and **2D Plan** views.
- **Wind & Seismic Lateral Loads:** ASCE 7 Ch. 27 MWFRS Directional wind pressures and Ch. 12 Equivalent Lateral Force (ELF) seismic loads distributed across building levels and width, reconciling identically to Base Shear ($V = \sum F_i$).
- **IBC / ASCE 7 Edition Switcher:** Switch between **IBC 2024 (ASCE 7-22)**, **IBC 2021 / 2018 (ASCE 7-16)**, and **IBC 2015 (ASCE 7-10)** on an **LRFD** or **ASD** basis.
- **URL Query Param Config Sharing:** Every geometry, wind, seismic, and view parameter syncs to URL query parameters (`?v=1&...`) for instant bookmarking and sharing—zero backend required.

## Local Development
Requires **Node >= 22.12** and **Python 3.9+** with the sibling [`aeclib`](https://github.com/aeclib/aeclib) repository checked out at `../aeclib`:

```bash
npm install
npm run dev
```

`predev` and `prebuild` automatically bundle `../aeclib` into `public/wheels/` (gitignored) for the Pyodide Web Worker.

```bash
npm test      # Run Vitest unit tests
npm run build # Typecheck + bundle production static site into dist/
```

## Engineering Disclaimer
This tool is provided for educational, visualization, and preliminary load estimation purposes only. It is not a substitute for licensed structural engineering judgment, project-specific site hazard lookups, or official building code verification.

## Stay Updated
You can get project updates on the architecture and design decisions behind this tool on [Substack](https://aeccoder.substack.com/).

## License
Licensed under the [Apache License 2.0](./LICENSE).
