# My Garden Tracking

![Version](https://img.shields.io/badge/version-0.1.1-2d5a27)
![Local-First](https://img.shields.io/badge/storage-SQLite%20%2B%20IndexedDB-4f5e4a)
![Build](https://img.shields.io/badge/build-zero%20dependencies-8c5a2b)

A private, local-first web app for home growers and Master Gardeners to map real-world garden beds, calculate usable growing space, and maintain a visual photo history of their yard—right from a phone or browser, with no account required.

**[Launch Live App](https://workholbrook.github.io/My-Garden-Tracker/)**

---

## Why My Garden Tracking?

Most garden apps lock your records behind cloud accounts, strip out real-world bed geometry, or fail when backyard Wi-Fi drops. **My Garden Tracking** stores everything directly on your device using WebAssembly SQLite and IndexedDB so you own your data completely and can edit in the yard offline.

## Key Features

- **Private & Local-First:** No sign-up, no tracking, and no required home address or GPS permissions. Your garden profile, beds, and photos stay on your device.
- **Real-World Bed Types & Area Math:** Track raised beds, keyhole gardens (with built-in 5 ft, 6 ft, 8 ft, and 4×6 ft horseshoe presets that subtract the walkway notch and compost basket), cold frames, sunken walipinis, grow bags, containers, in-ground plots, and tree guilds.
- **Outside-Footprint Companions:** Log perimeter pollinator flowers, herbs, and adjacent companion pots right alongside each bed.
- **Privacy-Safe Yard Photos:** Capture photos directly from your mobile camera or gallery. Images are automatically resized (1600 px full / 320 px thumbnail) and re-encoded via HTML5 `<canvas>` to strip camera EXIF and GPS location metadata before saving.
- **Portable Backups & Recovery:** Export a single `.json` archive (database + compressed photos) for full restore on any device, or export your raw SQLite `.db` file anytime from Settings.
- **Built for Outdoor Use:** High-contrast typography (WCAG 2.2 AA), ≥48 px one-handed tap targets, and non-blocking **811 — Call Before You Dig** reminders on excavation-heavy beds (in-ground plots and walipinis).

---

## Getting Started

### Use Online
Open **[workholbrook.github.io/My-Garden-Tracker](https://workholbrook.github.io/My-Garden-Tracker/)** on your phone or desktop browser.

### Run Locally
Because the app uses native ES modules (`type="module"`), serve the repository folder over a lightweight local HTTP server rather than opening `index.html` directly from `file://`:

```bash
git clone https://github.com/workholbrook/My-Garden-Tracker.git
cd My-Garden-Tracker
python3 -m http.server 8080
# or: npx serve .
```

Then visit `http://localhost:8080` in your browser. No build tools, bundlers, or package installs are required.

---

## Architecture & Security

My Garden Tracking is built with vanilla HTML, CSS, and modular ES6 JavaScript backed by [`sql.js`](https://github.com/sql-js/sql.js/) (SQLite compiled to WebAssembly) and IndexedDB.

- **Strict Content Security Policy:** Enforces a strict `<meta http-equiv="Content-Security-Policy">` blocking inline scripts, inline styles, and inline event attributes (`script-src-attr 'none'`). All UI interactions route through a single delegated `data-action` event listener.
- **Client-Side Metadata Scrubbing:** Photos are decoded and re-encoded in-browser before storage so embedded GPS coordinates and camera EXIF/XMP/IPTC headers never enter your local database or backup exports.
- **Seamless Local Upgrades:** Databases created on earlier releases automatically migrate in-place while preserving existing beds and linked photos.

### Project Structure

```text
My-Garden-Tracker/
├── index.html       # App shell, strict CSP header, and photo/settings modals
├── styles.css       # Mobile-first outdoor WCAG 2.2 AA styles (>=48px targets)
├── app.js           # View router, delegated action bus, onboarding & dashboard
├── bed-wizard.js    # Interactive bed setup & editing workflow
├── bed-utils.js     # Bed types, keyhole presets, and footprint area math
├── db.js            # SQLite schema, migrations, and JSON/SQLite backup engine
├── media-store.js   # IndexedDB storage and canvas EXIF-stripping compressor
└── .nojekyll        # Static asset serving marker for GitHub Pages
```

---

## Roadmap

- **Plant Catalog & Active Plantings:** Track varieties, planting dates, and active crops inside each bed with built-in botanical families.
- **Horticultural Planning Intelligence:** Frost-anchored planting windows, 3–4 year botanical family crop rotation alerts, companion synergies/clashes, and bed crowding indicators.
- **Care, Soil & Harvest Logs:** Log watering, compost, pest observations, lab soil test overrides, and multi-harvest yields.
- **Full Offline PWA:** Installable home-screen app with Service Worker caching and locally bundled SQLite WASM for cold-start Airplane Mode use.
- **Backyard Spatial Layout & Weather:** True-scale 2D drag-and-drop yard mapping, seasonal solar shadow projections, and local frost/GDD climate context.
