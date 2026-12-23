# Bundled libraries for the labs

Built once with esbuild and committed, so the site build needs no install step and the
pages make no outside requests. Each file loads only when a lab needs it.

| File | What it is | Version | License |
|---|---|---|---|
| `editor.js` | CodeMirror 6 with the JavaScript, SQL and JSON languages, themed from `shared/tokens.css` | codemirror 6.0.2 | MIT |
| `strip-types.js` | `stripTypes()` around Sucrase: removes TypeScript annotations and keeps line numbers | sucrase 3.35.1 | MIT |
| `three.js` | The parts of Three.js the 3D figures use, with OrbitControls | three 0.188.0 | MIT |
| `land-110m.json` | Coastlines for the globe, from `world-atlas` 2.0.2 (Natural Earth, public domain) | 2.0.2 | ISC |

The entry files are in `src/`. To rebuild one, install the packages in an empty folder and run, for example:

```sh
npm install esbuild codemirror @codemirror/lang-javascript @codemirror/lang-sql @codemirror/lang-json
npx esbuild editor.js --bundle --format=esm --minify --target=es2022 --outfile=../editor.js
```
