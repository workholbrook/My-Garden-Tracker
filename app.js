// My Garden Tracking v0.2.1 — Thin View Router, Shared Action Bus (ADR-09) & Dual-Res Grid Wiring
import {
  APP_VERSION, initDatabase, getMeta, setMeta,
  getUserSettings, saveUserSettings, listBeds, getBed,
  createBedsBatch, softDeleteBed, listBedPhotos, softDeleteBedPhoto,
  getStorageStats, exportRawSqliteBytes, exportFullBackupJson,
  importFullBackupJson, resetAllLocalData
} from './db.js?v=0.2.1';
import { getPhotoBlob, deletePhotoBlob } from './media-store.js?v=0.2.1';
import { isDiggingBedType, labelForBedType, formatBedSizeLabel } from './bed-utils.js?v=0.2.1';
import { initBedWizard } from './bed-wizard.js?v=0.2.1';
import { initPlantingsUI } from './plantings-ui.js?v=0.2.1';
import { initBedGridUI } from './bed-grid-ui.js?v=0.2.1';
import { initYardGridUI } from './yard-grid-ui.js?v=0.2.1';

const UNIT_OPTIONS = [
  { value: 'imperial', label: 'Imperial (ft / gal)' },
  { value: 'metric', label: 'Metric (m / L)' }
];

const SETTINGS_INPUT_MAP = [
  ['setting-display-name', 'display_name', ''],
  ['setting-zone', 'hardiness_zone', ''],
  ['setting-units', 'unit_system', 'imperial'],
  ['setting-spring-frost', 'last_spring_frost_mmdd', ''],
  ['setting-fall-frost', 'first_fall_frost_mmdd', '']
];

const MODAL_STACK = ['photo-modal', 'plant-modal', 'settings-modal', 'bed-grid-modal'];

const state = {
  view: 'loading',
  expandedBeds: new Set(),
  activeModalPhoto: null,
  modalBlobUrl: null,
  viewBlobUrls: [],
  toastTimer: null
};

const actionHandlers = new Map();
const el = (id) => document.getElementById(id);
let wizard = null;
let plantings = null;
let bedGrid = null;
let yardGrid = null;

export function registerActions(map) {
  for (const [name, fn] of Object.entries(map)) actionHandlers.set(name, fn);
}

export function initActionListener() {
  document.addEventListener('click', (event) => {
    const backdrop = event.target.closest('[data-backdrop-close]');
    if (backdrop && event.target === backdrop) return closeModal(backdrop.dataset.backdropClose);
    const trigger = event.target.closest('[data-action]');
    if (!trigger || trigger.disabled) return;
    actionHandlers.get(trigger.dataset.action)?.(trigger, event);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    for (const id of MODAL_STACK) {
      if (el(id) && !el(id).classList.contains('hidden')) {
        closeModal(id);
        break;
      }
    }
  });
}

const escapeHtml = (val) => String(val ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const renderOptions = (items, selected) => items.map((item) => {
  const value = typeof item === 'string' ? item : item.value;
  const label = typeof item === 'string' ? (item || 'Not set yet') : item.label;
  return `<option value="${escapeHtml(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${escapeHtml(label)}</option>`;
}).join('');

const field = (id, label, control, { wrapId = '', labelId = '', cls = '' } = {}) =>
  `<div class="field-group${cls ? ` ${cls}` : ''}"${wrapId ? ` id="${wrapId}"` : ''}><label${labelId ? ` id="${labelId}"` : ''} for="${id}">${label}</label>${control}</div>`;

const textField = (id, name, label, val, { placeholder = '', max = 60, required = false } = {}) =>
  field(id, label, `<input type="text" id="${id}" name="${name}" maxlength="${max}" value="${escapeHtml(val)}"${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ''}${required ? ' required' : ''} />`);

const selectField = (id, name, label, items, selected) =>
  field(id, label, `<select id="${id}" name="${name}">${renderOptions(items, selected)}</select>`);

const numField = (id, name, label, val, { placeholder = '', wrapId = '', labelId = '', min = '0', max = '', step = 'any' } = {}) =>
  field(id, label, `<input type="number" id="${id}" name="${name}" step="${step}" min="${min}"${max ? ` max="${max}"` : ''} value="${escapeHtml(val ?? '')}"${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ''} />`, { wrapId, labelId });

function mountView(viewName, html, { showBar = true, showAddBed = false } = {}) {
  state.view = viewName;
  for (const url of state.viewBlobUrls) URL.revokeObjectURL(url);
  state.viewBlobUrls = [];
  el('top-bar').classList.toggle('hidden', !showBar);
  el('btn-add-bed-top').classList.toggle('hidden', !showAddBed);
  el('btn-yard-map-top')?.classList.toggle('hidden', !showAddBed || viewName === 'yard-grid');
  el('view-root').innerHTML = html;
}

function showToast(msg, ms = 2600) {
  const toast = el('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.add('hidden'), ms);
}

function closeModal(id) {
  if (id === 'bed-grid-modal') { bedGrid?.closeBedGrid(); return; }
  el(id)?.classList.add('hidden');
  if (id !== 'photo-modal') return;
  if (state.modalBlobUrl) URL.revokeObjectURL(state.modalBlobUrl);
  state.modalBlobUrl = null;
  state.activeModalPhoto = null;
  el('photo-modal-img').removeAttribute('src');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadThumbMap(blobKeys) {
  const map = new Map();
  for (const key of new Set(blobKeys.filter(Boolean))) {
    const rec = await getPhotoBlob(key);
    if (!rec?.thumbBlob) continue;
    const url = URL.createObjectURL(rec.thumbBlob);
    state.viewBlobUrls.push(url);
    map.set(key, url);
  }
  return map;
}

function renderDig811Notice(bedType, withId = false) {
  return `<div${withId ? ' id="dig-811-notice"' : ''} class="safety-box${isDiggingBedType(bedType) ? '' : ' hidden'}" role="note">`
    + '<strong>811 — Call Before You Dig:</strong> Excavating an in-ground bed, trench, or sunken walipini? '
    + 'Contact 811 (or your local utility locate service) 2–3 business days before digging and respect utility marks.</div>';
}

function renderPhotoStrip(photos, thumbMap) {
  if (!photos.length) return '<p class="small-note">No photos attached yet.</p>';
  return `<div class="photo-strip">${photos.map((p) => {
    const src = thumbMap.get(p.local_blob_key);
    const img = src
      ? `<img src="${src}" alt="Garden bed photo" data-action="open-photo" data-photo-id="${escapeHtml(p.id)}" data-bed-id="${escapeHtml(p.bed_id)}" />`
      : '<div class="bed-thumb">Missing</div>';
    return `<div class="photo-tile">${img}<span class="photo-badge">${escapeHtml(p.photo_role || 'setup')}</span>`
      + `<button type="button" class="photo-del-btn" data-action="delete-photo" data-photo-id="${escapeHtml(p.id)}" data-bed-id="${escapeHtml(p.bed_id)}" aria-label="Delete photo">&times;</button></div>`;
  }).join('')}</div>`;
}

async function saveProfileFromForm(form, blankMsg) {
  const data = Object.fromEntries(new FormData(form));
  const displayName = String(data.display_name || '').trim();
  if (!displayName) { showToast(blankMsg); return false; }
  await saveUserSettings({ ...data, display_name: displayName });
  return true;
}

function renderSplash() {
  const steps = [
    ['Private & Local by Default', 'Everything saves to SQLite + IndexedDB on your device—no account or forced location required.'],
    ['Dual-Resolution 2D Garden Grid', 'Arrange beds on a 3" Yard Map and zoom into a 0.5" precision bed grid overlay with keyhole masking.'],
    ['Portable Backups', 'Export a full .json archive or raw SQLite .db anytime from Settings.']
  ];
  mountView('splash', `<section class="card stack-lg">
    <div class="stack-sm">
      <span class="version-pill">Local-First &bull; v${escapeHtml(APP_VERSION)}</span>
      <h1 class="splash-title">My Garden Tracking</h1>
      <p class="muted-text">Map your real-world garden beds, track plantings and photos offline, and keep full ownership of your soil and garden records.</p>
    </div>
    <div class="intro-steps">${steps.map(([t, d], i) => `<div class="intro-step"><span class="step-num">${i + 1}</span><div><strong>${t}</strong><p class="muted-text">${d}</p></div></div>`).join('')}</div>
    <button type="button" data-action="finish-splash" class="btn btn-primary btn-block">Get Started</button>
  </section>`, { showBar: false });
}

function renderProfileStep() {
  const s = getUserSettings();
  mountView('profile', `<section class="card stack-md">
    <div class="stack-sm">
      <h2>Welcome! Set Up Your Garden Profile</h2>
      <p class="muted-text">Only your name is required. Zone and frost dates can be updated anytime in Settings.</p>
    </div>
    <form id="profile-form" class="stack-md">
      ${textField('onboard-name', 'display_name', 'Your Name', s.display_name, { placeholder: 'e.g. Alex', required: true })}
      <div class="grid-2">
        ${textField('onboard-zone', 'hardiness_zone', 'USDA Hardiness Zone', s.hardiness_zone, { placeholder: 'e.g. 6a', max: 10 })}
        ${selectField('onboard-units', 'unit_system', 'Units', UNIT_OPTIONS, s.unit_system)}
      </div>
      <div class="grid-2">
        ${textField('onboard-spring', 'last_spring_frost_mmdd', 'Avg Last Spring Frost (MM-DD)', s.last_spring_frost_mmdd, { placeholder: '05-05', max: 5 })}
        ${textField('onboard-fall', 'first_fall_frost_mmdd', 'Avg First Fall Frost (MM-DD)', s.first_fall_frost_mmdd, { placeholder: '10-15', max: 5 })}
      </div>
      <button type="submit" class="btn btn-primary btn-block">Continue</button>
    </form>
  </section>`);

  el('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await saveProfileFromForm(e.currentTarget, 'Please enter your name to continue.'))) return;
    await (listBeds().length ? renderDashboard() : renderBedCountStep());
  });
}

function renderBedCountStep() {
  const s = getUserSettings();
  mountView('bed-count', `<section class="card stack-md">
    <div class="stack-sm">
      <h2>Hi ${escapeHtml(s.display_name || 'Gardener')} — How Many Growing Zones?</h2>
      <p class="muted-text">Count raised beds, keyhole gardens, cold frames, walipinis, or grow-bag zones. You can add or remove beds anytime.</p>
    </div>
    <form id="bed-count-form" class="stack-md">
      <div class="stepper-row">
        <button type="button" class="stepper-btn" data-action="step-bed-count" data-delta="-1" aria-label="Decrease bed count">&minus;</button>
        <input type="number" id="bed-count-input" class="stepper-input" min="1" max="50" value="2" required />
        <button type="button" class="stepper-btn" data-action="step-bed-count" data-delta="1" aria-label="Increase bed count">+</button>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Create Beds &amp; Set Up Details</button>
    </form>
  </section>`);

  el('bed-count-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const count = Math.min(50, Math.max(1, parseInt(el('bed-count-input').value, 10) || 1));
    await wizard.openWizard(await createBedsBatch(count), false);
  });
}

async function renderDashboard() {
  const settings = getUserSettings();
  const beds = listBeds();
  const photosByBed = new Map(beds.map((b) => [b.id, state.expandedBeds.has(b.id) ? listBedPhotos(b.id) : []]));
  const activePlantsByBed = new Map(beds.map((b) => [b.id, plantings.getActivePlantings(b.id)]));
  mountView('dashboard', '', { showBar: true, showAddBed: true });

  const thumbMap = await loadThumbMap([
    ...beds.map((b) => b.cover_blob_key),
    ...[...photosByBed.values()].flat().map((p) => p.local_blob_key)
  ]);

  const totalArea = beds.reduce((sum, b) => sum + (Number(b.area_sqft) || 0), 0);
  const totalPlantings = [...activePlantsByBed.values()].reduce((sum, list) => sum + list.length, 0);
  const stats = [
    [beds.length, 'Active Beds'],
    [totalArea ? `~${+totalArea.toFixed(1)}` : '—', 'Total Sq Ft'],
    [totalPlantings, 'Active Plantings'],
    [beds.reduce((sum, b) => sum + (Number(b.photo_count) || 0), 0), 'Saved Photos']
  ];

  const cardsHtml = beds.length ? beds.map((b) => {
    const expanded = state.expandedBeds.has(b.id);
    const activeCount = activePlantsByBed.get(b.id)?.length || 0;
    const cover = thumbMap.get(b.cover_blob_key);
    const thumb = cover ? `<img class="bed-thumb" src="${cover}" alt="${escapeHtml(b.name)}" />` : '<div class="bed-thumb">No pic</div>';
    const plantPillsHtml = expanded ? plantings.renderBedPlantPills(b.id) : '';
    const body = expanded ? `<div class="bed-body">
      ${renderDig811Notice(b.bed_type)}
      <div class="pill-row">
        ${b.sun_exposure ? `<span class="pill">Sun: ${escapeHtml(b.sun_exposure.replace('_', ' '))}</span>` : ''}
        ${b.orientation ? `<span class="pill">Facing: ${escapeHtml(b.orientation)}</span>` : ''}
      </div>
      <div class="stack-sm">
        <strong>Active Plantings (${activeCount})</strong>
        ${plantPillsHtml || '<p class="small-note">No plants placed yet. Open the 0.5" bed grid to plant.</p>'}
      </div>
      ${b.has_outside_companions && b.outside_companions_notes ? `<div class="callout-box"><strong>Outside Companions:</strong> ${escapeHtml(b.outside_companions_notes)}</div>` : ''}
      ${b.soil_baseline_notes ? `<p class="muted-text"><strong>Soil Notes:</strong> ${escapeHtml(b.soil_baseline_notes)}</p>` : ''}
      <div class="stack-sm"><strong>Photos (${b.photo_count})</strong>${renderPhotoStrip(photosByBed.get(b.id), thumbMap)}</div>
      <div class="button-row">
        <button type="button" class="btn btn-primary btn-sm" data-action="open-bed-grid" data-bed-id="${escapeHtml(b.id)}">Open 0.5" Bed Grid</button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="edit-bed" data-bed-id="${escapeHtml(b.id)}">Edit Bed</button>
        <button type="button" class="btn btn-danger btn-sm" data-action="delete-bed" data-bed-id="${escapeHtml(b.id)}">Delete</button>
      </div>
    </div>` : '';

    return `<article class="bed-card${expanded ? ' expanded' : ''}">
      <button type="button" class="bed-summary-btn" data-action="toggle-bed" data-bed-id="${escapeHtml(b.id)}" aria-expanded="${expanded}">
        ${thumb}
        <div class="bed-header-info">
          <div class="bed-name">${escapeHtml(b.name)}</div>
          <div class="pill-row">
            <span class="pill">${escapeHtml(labelForBedType(b.bed_type))}</span>
            <span class="pill">${escapeHtml(formatBedSizeLabel(b))}</span>
            ${b.area_sqft ? `<span class="pill pill-green">~${escapeHtml(b.area_sqft)} sq ft</span>` : ''}
            ${activeCount ? `<span class="pill pill-green">${activeCount} plant${activeCount === 1 ? '' : 's'}</span>` : ''}
            ${b.has_outside_companions ? '<span class="pill pill-companion">Outside Companions</span>' : ''}
          </div>
        </div>
        <span class="chevron" aria-hidden="true">&#9662;</span>
      </button>${body}</article>`;
  }).join('') : `<section class="card stack-md"><h3>No Garden Beds Yet</h3>
    <p class="muted-text">Tap "+ Add Bed" above to set up your first raised bed, keyhole garden, cold frame, or walipini.</p>
    <button type="button" data-action="add-bed" class="btn btn-primary">+ Add Your First Bed</button></section>`;

  el('view-root').innerHTML = `<div class="stack-md">
    <div class="button-row spread">
      <div class="stack-xs">
        <h2>${escapeHtml(settings.display_name || 'My')}'s Garden</h2>
        <p class="muted-text">Zone ${escapeHtml(settings.hardiness_zone || '—')} &bull; Frost window ${escapeHtml(settings.last_spring_frost_mmdd || '—')} to ${escapeHtml(settings.first_fall_frost_mmdd || '—')} &bull; ${escapeHtml(settings.unit_system)}</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-action="open-yard-grid">Open 3" Yard Map</button>
    </div>
    <div class="stats-strip">${stats.map(([v, l]) => `<div class="stat-box"><div class="stat-value">${v}</div><div class="stat-label">${l}</div></div>`).join('')}</div>
    <div class="stack-sm">${cardsHtml}</div>
  </div>`;
}

async function openPhotoModal(photoId, bedId) {
  const photo = listBedPhotos(bedId).find((p) => p.id === photoId);
  const rec = photo ? await getPhotoBlob(photo.local_blob_key) : null;
  if (!rec?.fullBlob) return showToast('Photo blob missing from local storage.');
  if (state.modalBlobUrl) URL.revokeObjectURL(state.modalBlobUrl);
  state.modalBlobUrl = URL.createObjectURL(rec.fullBlob);
  state.activeModalPhoto = photo;
  const kb = photo.byte_size ? `${Math.round(photo.byte_size / 1024)} KB` : '—';
  const dateStr = photo.captured_at ? new Date(photo.captured_at).toLocaleString() : '—';
  el('photo-modal-title').textContent = `${getBed(bedId)?.name || 'Bed'} Photo`;
  el('photo-modal-img').src = state.modalBlobUrl;
  el('photo-modal-meta').textContent = `${photo.width_px || '?'} x ${photo.height_px || '?'} px • ${kb} • ${dateStr} • AI: ${photo.ai_status}`;
  el('photo-modal').classList.remove('hidden');
}

async function handleDeletePhoto(photoId, bedId) {
  if (!confirm('Delete this photo from local storage?')) return;
  if (state.view === 'wizard') await wizard.saveDraftIfActive();
  const photo = listBedPhotos(bedId).find((p) => p.id === photoId);
  await softDeleteBedPhoto(photoId);
  if (photo?.local_blob_key) await deletePhotoBlob(photo.local_blob_key);
  if (state.activeModalPhoto?.id === photoId) closeModal('photo-modal');
  showToast('Photo deleted.');
  await (state.view === 'wizard' ? wizard.renderCurrent() : renderDashboard());
}

function openSettingsModal() {
  const s = getUserSettings();
  const stats = getStorageStats();
  for (const [id, col, fallback] of SETTINGS_INPUT_MAP) el(id).value = s[col] || fallback;
  el('storage-summary-text').textContent = `SQLite schema v${stats.schemaVersion} • ${stats.bedCount} beds • ${stats.plantingCount} plantings • ${stats.photoCount} photos stored locally.`;
  el('settings-modal').classList.remove('hidden');
}

function wireGlobalForms() {
  el('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await saveProfileFromForm(e.currentTarget, 'Name cannot be blank.'))) return;
    closeModal('settings-modal');
    showToast('Settings saved.');
    if (state.view === 'dashboard') await renderDashboard();
  });

  el('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await importFullBackupJson(JSON.parse(await file.text()));
      closeModal('settings-modal');
      bedGrid?.closeBedGrid();
      state.expandedBeds.clear();
      showToast('Backup restored successfully.');
      await routeAfterInit();
    } catch (err) {
      console.error(err);
      showToast('Invalid backup file — existing data kept safe.');
    }
  });
}

function registerCoreActions() {
  const today = () => new Date().toISOString().slice(0, 10);
  registerActions({
    'finish-splash': async () => { await setMeta('splash_seen', '1'); await routeAfterInit(); },
    'step-bed-count': (btn) => {
      const input = el('bed-count-input');
      input.value = String(Math.min(50, Math.max(1, (parseInt(input.value, 10) || 1) + Number(btn.dataset.delta || 0))));
    },
    'add-bed': async () => wizard.openWizard(await createBedsBatch(1), true),
    'edit-bed': async (btn) => wizard.openWizard([btn.dataset.bedId], true),
    'delete-bed': async (btn) => {
      const bed = getBed(btn.dataset.bedId);
      if (!bed || !confirm(`Delete "${bed.name}" and its photos?`)) return;
      const photos = listBedPhotos(bed.id);
      await softDeleteBed(bed.id);
      for (const p of photos) await deletePhotoBlob(p.local_blob_key);
      state.expandedBeds.delete(bed.id);
      showToast(`Deleted "${bed.name}".`);
      await renderDashboard();
    },
    'toggle-bed': async (btn) => {
      const id = btn.dataset.bedId;
      state.expandedBeds.has(id) ? state.expandedBeds.delete(id) : state.expandedBeds.add(id);
      await renderDashboard();
    },
    'open-photo': (img) => openPhotoModal(img.dataset.photoId, img.dataset.bedId),
    'delete-photo': (btn, e) => { e.stopPropagation(); handleDeletePhoto(btn.dataset.photoId, btn.dataset.bedId); },
    'delete-photo-modal': () => { if (state.activeModalPhoto) handleDeletePhoto(state.activeModalPhoto.id, state.activeModalPhoto.bed_id); },
    'open-settings': () => openSettingsModal(),
    'close-modal': (btn) => closeModal(btn.dataset.modal),
    'export-json': async () => {
      downloadBlob(new Blob([JSON.stringify(await exportFullBackupJson())], { type: 'application/json' }), `my-garden-backup-${today()}.json`);
      showToast('Exported full .json backup.');
    },
    'export-sqlite': () => {
      downloadBlob(new Blob([exportRawSqliteBytes()], { type: 'application/octet-stream' }), `my-garden-${today()}.db`);
      showToast('Exported raw SQLite .db file.');
    },
    'replay-splash': () => { closeModal('settings-modal'); renderSplash(); },
    'reset-all': async () => {
      if (!confirm('Reset ALL local garden beds, settings, and photos? Export a backup first if needed.')) return;
      await resetAllLocalData();
      state.expandedBeds.clear();
      bedGrid?.closeBedGrid();
      closeModal('settings-modal');
      showToast('All local data cleared.');
      renderSplash();
    }
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((err) => {
    console.warn('Service worker registration skipped:', err.message);
  });
}

async function routeAfterInit() {
  if (getMeta('splash_seen') !== '1') return renderSplash();
  if (!getUserSettings()?.display_name?.trim()) return renderProfileStep();
  if (!listBeds().length) return renderBedCountStep();
  await renderDashboard();
}

async function boot() {
  el('version-badge').textContent = `v${APP_VERSION}`;
  wizard = initBedWizard({
    el, escapeHtml, field, textField, selectField, numField,
    mountView, showToast, loadThumbMap, renderDig811Notice, renderPhotoStrip,
    registerActions,
    onBedSaved: (bedId) => state.expandedBeds.add(bedId),
    onDone: () => renderDashboard()
  });
  plantings = initPlantingsUI({
    el, escapeHtml, renderOptions, showToast, registerActions,
    onChanged: (bedId) => {
      bedGrid?.refreshIfOpen(bedId);
      if (state.view === 'dashboard') renderDashboard();
    }
  });
  bedGrid = initBedGridUI({
    el, escapeHtml, renderOptions, showToast, registerActions,
    openAddPlantModal: (bedId, opts) => plantings.openAddPlantModal(bedId, opts),
    openPlantDetailModal: (bedId, plantingId) => plantings.openPlantDetailModal(bedId, plantingId),
    onBedChanged: () => { if (state.view === 'dashboard') renderDashboard(); }
  });
  yardGrid = initYardGridUI({
    el, escapeHtml, mountView, showToast, registerActions,
    openBedGrid: (bedId) => bedGrid.openBedGrid(bedId),
    onBackToDashboard: () => renderDashboard()
  });
  registerCoreActions();
  initActionListener();
  wireGlobalForms();
  registerServiceWorker();
  try {
    await initDatabase();
    await routeAfterInit();
  } catch (err) {
    console.error(err);
    el('view-root').innerHTML = `<section class="card stack-sm"><h2>Database Startup Error</h2><p class="muted-text">${escapeHtml(err.message)}</p></section>`;
  }
}

boot();
