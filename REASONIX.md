# REASONIX.md — Vidaur Universal Video Player

## Stack

- **Language:** Vanilla JavaScript (ES5 IIFE, no transpiler)
- **Markup:** HTML5 + CSS3 (glassmorphism dark theme, ~1090 lines CSS)
- **Server:** Node.js `http` module (bare, no Express) — COOP/COEP with `credentialless`
- **CDN deps (loaded at runtime):** hls.js (HLS), dash.js (DASH), FFmpeg.wasm (MKV transcoding)
- **No package.json** — zero npm dependencies at rest

## Layout

Flat — all files at the project root, no subdirectories.

| Path | Role |
|---|---|
| `index.html` | Shell + start screen + CDN script injection (287 lines) |
| `styles.css` | Dark glassmorphism theme, responsive layout |
| `app.js` | Player engine — IIFE-wrapped |
| `server.js` | Dev server (no build step required) |
| `serve.json` | Config for `npx serve` |

## Commands

No build/test/lint scripts — the project is zero-config static files.

```bash
node server.js          # → http://localhost:3300
# or just open index.html (no server features)
```

## Conventions (visible in the code)

- **IIFE module pattern** — `;(function() { 'use strict'; ... })();` wraps all of `app.js`.
- **Section decoration** — box-drawing comment banners (`/* ═══ ... ═══ */`).
- **DOM cache at top** — `const $ = id => document.getElementById(id)`, `qs`, `qsa`.
- **Float button** lives in the info-bar (always visible), not the controls overlay.
- **YouTube** uses a direct iframe with `credentialless` + `sandbox` attributes (no `YT.Player` API).
- **No test files, no lint config, no formatter config** found anywhere in the project.

## Watch out for

- **COOP/COEP + credentialless iframe** — SharedArrayBuffer IS available for FFmpeg.wasm MKV transcoding. YouTube works via the `credentialless` iframe attribute.
- **YouTube loads in an iframe** — our custom controls overlay is hidden for YouTube (YouTube's own controls show inside the iframe). Float mode still works via the info-bar button.
- **No error boundary in app.js** — destroy/create cycles (e.g. rapidly switching sources) can leave orphaned event listeners or stale `hlsInstance`/`dashInstance` refs if `destroy()` isn't called first.
- **CDN availability** — hls.js, dash.js, and FFmpeg.wasm are loaded from CDN at runtime, not bundled.
