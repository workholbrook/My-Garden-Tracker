Project: My Garden Tracker (workholbrook/My-Garden-Tracker)
Architecture & Release Guardrails (NON-NEGOTIABLE):
1. ADR-09 (Strict CSP & Action Bus):
   - Zero inline event handlers (onclick=, onchange=, onsubmit=, oninput=).
   - Zero inline style="..." attributes and zero JS .style. mutations.
   - Route all button clicks through the shared delegated data-action bus in app.js.
   - Keep strict CSP in index.html (script-src-attr 'none'; style-src 'self'; worker-src 'self').
2. MOD-01 (<=500-Line Ceiling & Zero-Cycle DAG):
   - Every single source file MUST stay <=500 lines.
   - Maintain a strict zero-cycle ES module DAG; UI modules initialize via init*(ctx) DI.
3. GOV-03 (Cache-Busting & Service Worker):
   - Bump CACHE_NAME in sw.js and APP_VERSION in db.js on every release.
   - Never rely on Acode's injected console; target clean Chrome DevTools execution.
4. PIPE-01 (Git & Commit Discipline):
   - NEVER push directly to main. Always branch dev from main and open a PR (dev -> main).
   - Every commit MUST have a <50-character summary line + detailed body (scope, schema/security, QA).
5. Attribution (GRID-01):
   - Preserve attribution to David Peck (DMpeck1979@gmail.com) for the dual-res 2D grid reference.
6. Plant Library Scope (library/, schemas/, scripts/, exports/):
   - MOD-01 (<=500 lines/file) applies strictly to root browser runtime files.
   - Canonical data under library/, schemas/, scripts/, and exports/ is governed by `node scripts/validate-plant-data.mjs` (must exit 0).
   - Scheduled plant-data curator runs may NEVER edit root browser runtime files or the Google Sheet backlog.

