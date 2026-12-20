# My Garden Tracking

A local-first, mobile-friendly garden tracking web app built for home growers and Master Gardeners. Runs with zero build step on GitHub Pages using ES modules, SQLite WebAssembly (`sql.js`), and IndexedDB.

**Current Release:** `v0.1.1` (Micro-Sprint 2A — Polish, Bed Types, Modular Split & Strict CSP)

---

## Core Features (`v0.1.1`)

- **Privacy-First Local Storage:** Zero account or forced location required (`US-01`). All garden beds, settings, and photos persist locally in SQLite + IndexedDB.
- **9 Real-World Bed Types & 5 Footprint Shapes:** Supports `raised_bed`, `keyhole` (5 ft, 6 ft, 8 ft, 4x6 horseshoe, custom presets with notch & compost-basket area cutouts), `cold_frame`, `walipini` (underground bed with `Pit Depth (ft)`), `grow_bag`, `container`, `in_ground`, `tree_guild`, and `other`.
- **Automatic `v0.1.0` → `v0.1.1` Upgrade:** Existing `v0.1.0` local databases and restored `.json` backups automatically rebuild `garden_beds` via SQLite's 12-step migration pattern to unlock `walipini` while keeping existing beds and foreign-keyed photos intact.
- **811 Safe Digging Reminder (`SPATIAL-03`):** Displays a non-blocking *811 — Call Before You Dig* utility-locate reminder whenever creating, editing, or expanding `in_ground` or `walipini` beds.
- **EXIF/GPS-Stripped Yard Photos (`ARCH-01`):** Client-side `<canvas>` decode/re-encode generates a 1600 px full image and 320 px thumbnail (WebP with JPEG fallback), stripping camera EXIF/XMP/IPTC/GPS metadata before saving to IndexedDB.
- **Portable Backups:** Export and restore a full `.json` archive (SQLite snapshot + compressed photo blobs, validated before overwriting local data) or download the raw SQLite `.db` file anytime from Settings.
- **Outdoor Mobile Ergonomics (`SPATIAL-02`):** WCAG 2.2 AA contrast (≥5.11:1 across all UI pairs) and ≥48 px tap targets (`--touch-min: 48px`) across buttons, inputs, and photo delete controls.

---

## Architecture & Module Map

Every file stays within a **≤500-line ceiling** and follows a strict **zero-cycle ES module DAG**:

```text
media-store.js -> bed-utils.js -> db.js -> bed-wizard.js -> app.js
```

| File | Lines | Responsibility |
| :--- | :---: | :--- |
| `index.html` | 123 | App shell, strict CSP `<meta>` tag (`ADR-09`), photo & settings modals, `data-action` hooks, `sql.js` loader |
| `styles.css` | 380 | Mobile-first outdoor WCAG 2.2 AA styles, `--touch-min: 48px`, native `<progress>`, `.safety-box` callouts |
| `media-store.js` | 184 | Hardened IndexedDB runner (`runTx`, timeout/close recovery) and `<canvas>` EXIF-stripping photo compressor |
| `bed-utils.js` | 122 | Pure data-driven `BED_TYPES`, `KEYHOLE_PRESETS`, cutout area math, size labels, and `isDiggingBedType()` |
| `db.js` | 453 | SQLite schema (`PRAGMA foreign_keys = ON`), atomic `withTx`, `v0.1.0 -> v0.1.1` rebuild, `.json`/`.db` backup & restore |
| `bed-wizard.js` | 276 | Bed setup & edit wizard (`SHAPE_PARSERS`, `readBedForm()`, `initBedWizard(ctx)` DI module, mid-wizard draft saves) |
| `app.js` | 441 | Thin view router, shared delegated action bus (`registerActions` / `initActionListener`), onboarding, dashboard, modals |

### Security & Modular Guardrails (`ADR-09`)

- **Strict Client CSP:** `index.html` enforces `script-src-attr 'none'`, `style-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and `'wasm-unsafe-eval'` strictly for `sql.js`.
- **Zero Inline Handlers or Styles:** No `onclick=`, `onchange=`, `onsubmit=`, `style=`, or JS `.style.` mutations anywhere in the codebase. Progress bars use native `<progress>`.
- **Shared Delegated Action Bus:** One `document` click listener routes all static and dynamic controls via `data-action` attributes.
- **Sprint 2 Plugin Pattern:** Feature modules (`bed-wizard.js`, and upcoming `plantings-ui.js` / `logs-ui.js`) initialize via dependency injection (`init*(ctx)`) and register their actions on the shared bus without circular imports.

---

## Local Testing & Release Pipeline

### Run Locally
Because the app uses native ES modules (`type="module"`), serve the repo folder over HTTP rather than opening `index.html` via `file://`:

```bash
python3 -m http.server 8080
# or: npx serve .
```

Open `http://localhost:8080` in your browser (or deploy via GitHub Pages on `main` for HTTPS rear-camera access on mobile).

### Branch & PR Workflow
1. Create a `dev` branch from `main`.
2. Upload updated files with exact root filenames (`index.html`, `styles.css`, `media-store.js`, `bed-utils.js`, `db.js`, `bed-wizard.js`, `app.js`, `README.md`).
3. Open a Pull Request (`dev` → `main`) and inspect **Files changed** for clean diffs and zero duplicate filenames.
4. Merge into `main`, delete the `dev` branch, and optionally pull/tag locally:

```bash
git checkout main
git pull origin main
git tag -a v0.1.1 -m "Micro-Sprint 2A: strict CSP, delegated actions, modular refactor, walipini/cold frame, 48px targets"
git push origin v0.1.1
```

### Pre-Release Verification (`AGILE-05` / `GOV-03`)
- **Zero Inline Handlers:** `grep -rn "onclick=" .` must return zero matches.
- **Console & CSP Sweep:** Test all flows in desktop or mobile **Chrome DevTools Console** on your GitHub Pages URL with zero JS errors and zero `Content-Security-Policy` violations. *(Note: Strict CSP intentionally blocks Acode's injected in-app console script.)*
- **Privacy & Safety Spot-Check:** Confirm exported photos contain zero EXIF/GPS metadata after `<canvas>` re-encoding, and confirm the **811** notice renders on `in_ground` and `walipini` beds.

---

## Roadmap

- **2B (`v0.2.0`):** `plant-data.js` (declarative botanical catalog & relationships) + `plantings-ui.js` (active/ended plantings, custom varieties, bed-card plant pills).
- **2C (`v0.2.1`):** `horticulture.js` (frost-anchored windows, 3–4 yr / 4–5 yr post-disease rotation, dual `C_now`/`C_mature` FU crowding), additive Schema v2 (`specs_json`, `guild_role`), and `tests.html`.
- **2D (`v0.3.0`):** `logs-ui.js` (care logs, FIFRA *"The Label Is the Law"* pest notice, Extension Lab Soil Test overrides, multi-harvest & lifecycle closeout, photo planting tags).
- **2E (`v0.3.1`):** `manifest.json` + `sw.js` with locally vendored `sql.js` WASM for true cold-start Airplane Mode and `'self'`-only CSP.
- **3A–3B (`v0.4.0`–`v0.5.0`):** Timeboxed weather/imagery spikes, geodesic tangent-plane 2D bed editor, NREL SPA seasonal shadows, and GDD thermal clock.
