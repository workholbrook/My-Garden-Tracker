---
name: plant-data-curator
description: Curate and validate canonical Plant Library region profiles, species records, and regional overlays in workholbrook/My-Garden-Tracker.
---

# Plant Data Curator Runbook

Use this skill when curating climate regions, plant species, or regional overlays under `library/` in `workholbrook/My-Garden-Tracker`.

## 1. Strict Scope & Forbidden Edits

- **Allowed paths:** `schemas/`, `library/`, `scripts/`, `exports/`, and `.agents/skills/plant-data-curator/`.
- **Forbidden paths:** NEVER modify root browser runtime files (`index.html`, `app.js`, `db.js`, `plant-data.js`, `plantings-ui.js`, `yard-grid-ui.js`, `bed-grid-ui.js`, `bed-wizard.js`, `bed-utils.js`, `media-store.js`, `styles.css`, `grid.css`, `sw.js`).
- **Google Sheet:** NEVER edit the Google Sheet backlog (Gemini is the single writer).
- **Git discipline:** Work on a dedicated feature branch (never push directly to `main`). Open a PR for human review.

## 2. Phase 0 Gate & Status Machine

Queue entries in `library/queue.json` follow `"pending" -> "review_ready" -> "verified"`.

- **Phase 0 hard gate:** Do NOT add any files to `library/species/` or populate `regional_notes` / `phase_2_regional_overlays` until ALL 8 anchor regions in `phase_0_regions` are marked `"verified"` by human review.
- **Status promotion:** Automated curator runs may move items from `"pending"` to `"review_ready"`, never directly to `"verified"`.

## 3. Batch Caps

- Phase 0 (regions): at most **2 regions per run**.
- Phase 1a / 1b (species): at most **3 species per run**.
- Phase 2 (regional overlays): at most **3 species-region overlays per run**.

## 4. Citation & Climate Normals Standards

- Hardiness zones MUST use the **2023 USDA Plant Hardiness Zone Map** (`library/zones/usda-zones.json`, half-zones `1a` through `13b`, strictly numeric).
- Heat days (`modern_heat_days_over_86f`), frost dates (`p10`/`p50`/`p90`), and `monthly_temp_curve_f` MUST cite **NOAA 1991-2020 climate normals** or peer-reviewed state climatology / land-grant Extension bulletins.
- Plant phenology, pest pressure, and cultural mitigations MUST cite primary university Extension, USDA, or botanical garden references with valid URLs and `source_org`.

## 5. Safety, FIFRA & Copy Hygiene

- **Safety (every species):** Always populate `safety.pet_toxicity` and `safety.human_edible_parts`.
- **AI-02 toxic lookalike gate:** Whenever `plant_role === "yard_forage"` or `botanical_family === "Apiaceae"`, provide a clear, non-empty `safety.toxic_lookalike_warning`.
- **FIFRA compliance:** Mitigations and user-facing summaries must stay strictly cultural, mechanical, or varietal. NEVER include pesticide brand names, active chemical product recommendations, spray schedules, or dosage/mixing ratios.
- **Care-rule pairing:** Any `GROWS_WITH_CARE` or `MARGINAL_STRUGGLES` regional note MUST include >=1 canonical `struggle_code` and >=1 canonical `mitigation` from `library/lookups/suitability-codes.json`.
- **Thermal consistency:** Keep `phenology.min_soil_germ_f` equal to `thermal_envelope.min_soil_germ_f`, and `phenology.bolt_temp_f` equal to `thermal_envelope.bolt_or_drop_temp_f`.
- **WCAG SC 1.4.1:** Never express suitability ratings by color alone; always preserve text `label`, `icon`, and `symbol` fields.
- **Copy & privacy hygiene:** Zero em dashes (`U+2014`) or en dashes (`U+2013`). Frame all summaries by climate region/zone; NEVER include street addresses, 5-digit ZIP codes, lat/lon coordinates, or hyper-local city/county names.

## 6. Validator Exit Gate

Before committing or opening a PR, run:

```bash
node scripts/validate-plant-data.mjs
```

The command MUST exit `0` with zero errors.
