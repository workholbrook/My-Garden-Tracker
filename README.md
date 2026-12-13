# My Garden Tracking

A mobile-first, offline-capable web app for permaculture and home gardeners to map real garden beds, track actual plantings and companion relationships, log soil care, and build a visual photo history stored privately on-device.

## Current Version: `v0.1.0` (Sprint 1 MVP)

- **Personalized Onboarding:** Welcome splash screen (`"Welcome to My Garden Tracking, what shall I call you?"`), hardiness zone/frost defaults, and quick bed-count scaffolding.
- **Flexible Bed Setup Wizard:** Supports rectangular beds, circular beds, **keyhole gardens** (5 ft, 6 ft, 8 ft round presets, 4 × 6 ft horseshoe, and custom dimensions with compost-basket cutout area estimates), **grow bags**, **containers/pots**, in-ground rows, cold frames, and tree guilds.
- **Outside-Footprint Companions:** Captures nearby border flowers, potted herbs, or perimeter trellises sitting outside each bed's main footprint.
- **Local Photo Capture (AI-Ready):** Native mobile rear-camera capture and gallery upload with automatic client-side compression (1600px full WebP/JPEG + 320px thumbnail) and `ai_status` metadata ready for future vision diagnostics.
- **Collapsible Bed Dashboard:** At-a-glance yard stats (active beds, estimated sq ft, photo count, outside-companion count), expandable bed cards, and a full-size photo viewer modal.
- **Local Backups & Portability:** One-tap export/import for full portable backups (`.json`, including compressed photos) and raw SQLite database exports (`.db`).

## Architecture

Built with zero build tools and vanilla ES modules for clean versioning and straightforward deployment to GitHub Pages or Cloudflare Pages.

| File | Responsibility |
| :--- | :--- |
| `index.html` | App shell, photo/settings modals, and `sql.js` WASM loader |
| `styles.css` | Mobile-first, outdoor-readable responsive UI styles |
| `media-store.js` | IndexedDB persistence (`sqlite_snapshot` + `photo_blobs`) and `<canvas>` image compression |
| `db.js` | Normalized SQLite v1 schema (`PRAGMA foreign_keys = ON`), UUID primary keys, soft deletes, atomic transactions, and backup export/import |
| `app.js` | View router, onboarding wizard, keyhole/container area math, dashboard, and modal controllers |

### Local-First Storage Strategy
- **Structured data** lives in browser-based SQLite (`sql.js`) and persists as a binary snapshot in IndexedDB.
- **Binary photos** stay in a dedicated IndexedDB object store (`photo_blobs`) linked by `bed_photos.local_blob_key`, keeping heavy phone images out of SQLite WASM memory.
- **Cloud-ready schema:** UUID `TEXT` primary keys, ISO-8601 timestamps, and `deleted_at` soft deletes allow direct migration to Cloud PostgreSQL + Object Storage later.

## Running Locally & On Mobile

Because the app uses ES modules (`type="module"`), serve the folder over HTTP/HTTPS rather than opening `index.html` via `file://`.

```bash
# Option 1: Node
npx serve .

# Option 2: Python 3
python -m http.server 8080
```

Open `http://localhost:8080` in your browser. To test direct mobile camera capture (`capture="environment"`), enable **GitHub Pages** on your `main` branch and open the HTTPS URL on your phone.

## Roadmap

- **Sprint 2 (`v0.2.0`):** Botanical plant catalog (`plant_catalog`), real plantings per bed, live companion synergy/clash & crop-rotation warnings, and care/soil/harvest logs.
- **Release 2:** Seasonal & cross-bed yield rollups, user accounts, and Cloud PostgreSQL + Cloud Object Storage sync.
- **Release 3:** AI vision analysis on saved bed photos (setup evaluation, weed/pest/health diagnostics) and a custom drag-and-drop 2D garden designer.
