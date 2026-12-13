import {
  APP_VERSION,
  initDatabase,
  getMeta,
  setMeta,
  getUserSettings,
  saveUserSettings,
  listBeds,
  getBed,
  createBedsBatch,
  updateBed,
  softDeleteBed,
  listBedPhotos,
  addBedPhoto,
  softDeleteBedPhoto,
  getStorageStats,
  exportRawSqliteBytes,
  exportFullBackupJson,
  importFullBackupJson,
  resetAllLocalData,
  makeId
} from './db.js';

import {
  compressImageFile,
  savePhotoBlob,
  getPhotoBlob,
  deletePhotoBlob
} from './media-store.js';

const BED_TYPES = [
  { value: 'raised_bed', label: 'Raised Bed', defaultShape: 'rectangular' },
  { value: 'keyhole', label: 'Keyhole Garden', defaultShape: 'keyhole' },
  { value: 'grow_bag', label: 'Grow Bags', defaultShape: 'container' },
  { value: 'container', label: 'Containers / Pots', defaultShape: 'container' },
  { value: 'in_ground', label: 'In-Ground Row / Plot', defaultShape: 'rectangular' },
  { value: 'cold_frame', label: 'Cold Frame / Hoop Bed', defaultShape: 'rectangular' },
  { value: 'tree_guild', label: 'Tree Guild / Food Forest', defaultShape: 'circular' },
  { value: 'other', label: 'Other Growing Zone', defaultShape: 'irregular' }
];

const KEYHOLE_PRESETS = {
  standard_6ft: {
    label: 'Standard 6 ft Round Keyhole (15 in compost basket)',
    diameter_ft: 6,
    compost_basket_diameter_ft: 1.25,
    height_ft: 3,
    length_ft: null,
    width_ft: null
  },
  compact_5ft: {
    label: 'Compact 5 ft Round Keyhole (12 in compost basket)',
    diameter_ft: 5,
    compost_basket_diameter_ft: 1.0,
    height_ft: 2.5,
    length_ft: null,
    width_ft: null
  },
  large_8ft: {
    label: 'Large 8 ft Round Keyhole (18 in compost basket)',
    diameter_ft: 8,
    compost_basket_diameter_ft: 1.5,
    height_ft: 3,
    length_ft: null,
    width_ft: null
  },
  horseshoe_4x6: {
    label: '4 x 6 ft Horseshoe / U-Shaped Keyhole',
    diameter_ft: null,
    compost_basket_diameter_ft: 1.25,
    height_ft: 2,
    length_ft: 6,
    width_ft: 4
  },
  custom: {
    label: 'Custom Keyhole Dimensions',
    diameter_ft: null,
    compost_basket_diameter_ft: 1.25,
    height_ft: null,
    length_ft: null,
    width_ft: null
  }
};

const state = {
  view: 'splash', // 'splash' | 'bed-count' | 'bed-wizard' | 'dashboard'
  wizardBedIds: [],
  wizardIndex: 0,
  wizardMode: 'onboarding', // 'onboarding' | 'edit'
  expandedBedIds: new Set(),
  activeModalPhoto: null,
  activeObjectUrls: []
};

const el = {
  topBar: document.getElementById('top-bar'),
  versionBadge: document.getElementById('version-badge'),
  btnAddBedTop: document.getElementById('btn-add-bed-top'),
  btnOpenSettings: document.getElementById('btn-open-settings'),
  viewRoot: document.getElementById('view-root'),
  toast: document.getElementById('toast'),
  photoModal: document.getElementById('photo-modal'),
  photoModalTitle: document.getElementById('photo-modal-title'),
  photoModalImg: document.getElementById('photo-modal-img'),
  photoModalMeta: document.getElementById('photo-modal-meta'),
  btnClosePhotoModal: document.getElementById('btn-close-photo-modal'),
  btnDeletePhotoModal: document.getElementById('btn-delete-photo-modal'),
  settingsModal: document.getElementById('settings-modal'),
  settingsForm: document.getElementById('settings-form'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  storageSummaryText: document.getElementById('storage-summary-text'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnExportSqlite: document.getElementById('btn-export-sqlite'),
  inputImportJson: document.getElementById('input-import-json'),
  btnReplaySplash: document.getElementById('btn-replay-splash'),
  btnResetAll: document.getElementById('btn-reset-all')
};

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function revokeAllObjectUrls() {
  for (const url of state.activeObjectUrls) {
    URL.revokeObjectURL(url);
  }
  state.activeObjectUrls = [];
}

function trackBlobUrl(blob) {
  const url = URL.createObjectURL(blob);
  state.activeObjectUrls.push(url);
  return url;
}

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
}

function numOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function computeAreaSqFt(bed) {
  const shape = bed.shape;
  if (shape === 'rectangular') {
    if (bed.length_ft && bed.width_ft) return +(bed.length_ft * bed.width_ft).toFixed(1);
    return null;
  }
  if (shape === 'circular') {
    if (bed.diameter_ft) {
      const r = bed.diameter_ft / 2;
      return +(Math.PI * r * r).toFixed(1);
    }
    return null;
  }
  if (shape === 'keyhole') {
    const basketD = bed.compost_basket_diameter_ft || 1.25;
    if (bed.keyhole_preset === 'horseshoe_4x6' || (bed.length_ft && bed.width_ft && !bed.diameter_ft)) {
      const gross = (bed.length_ft || 6) * (bed.width_ft || 4);
      const notch = 1.5 * Math.min(2.5, (bed.width_ft || 4) * 0.6);
      const basket = Math.PI * (basketD / 2) ** 2;
      return +Math.max(1, gross - notch - basket).toFixed(1);
    }
    if (bed.diameter_ft) {
      const R = bed.diameter_ft / 2;
      const r = Math.min(R * 0.45, basketD / 2);
      const annulus = Math.PI * (R * R - r * r);
      const notch = 1.5 * Math.max(0.5, R - r);
      return +Math.max(1, annulus - notch).toFixed(1);
    }
    return null;
  }
  if (shape === 'container') {
    const count = Math.max(1, parseInt(bed.container_count || 1, 10));
    if (bed.diameter_ft) {
      const r = bed.diameter_ft / 2;
      return +(Math.PI * r * r * count).toFixed(1);
    }
    if (bed.volume_gal) {
      // Approximate circular footprint for fabric grow bags / pots
      const estDiamFt = Math.max(0.75, Math.pow(bed.volume_gal, 0.36) * 0.58);
      const r = estDiamFt / 2;
      return +(Math.PI * r * r * count).toFixed(1);
    }
    return null;
  }
  if (shape === 'irregular') {
    return bed.area_sqft ? +Number(bed.area_sqft).toFixed(1) : null;
  }
  return null;
}

function formatBedSizeLabel(bed) {
  if (bed.shape === 'rectangular' && bed.length_ft && bed.width_ft) {
    const h = bed.height_ft ? ` x ${bed.height_ft} ft deep` : '';
    return `${bed.length_ft} x ${bed.width_ft} ft${h}`;
  }
  if (bed.shape === 'circular' && bed.diameter_ft) {
    return `${bed.diameter_ft} ft diameter`;
  }
  if (bed.shape === 'keyhole') {
    if (bed.keyhole_preset === 'horseshoe_4x6' || (bed.length_ft && bed.width_ft && !bed.diameter_ft)) {
      return `${bed.length_ft || 6} x ${bed.width_ft || 4} ft horseshoe`;
    }
    if (bed.diameter_ft) {
      return `${bed.diameter_ft} ft keyhole`;
    }
    return 'Keyhole (size pending)';
  }
  if (bed.shape === 'container') {
    const cnt = bed.container_count || 1;
    const gal = bed.volume_gal ? `${bed.volume_gal} gal` : 'size pending';
    return `${cnt} x ${gal}`;
  }
  if (bed.area_sqft) {
    return `~${bed.area_sqft} sq ft`;
  }
  return 'Size not set yet';
}

function labelForBedType(val) {
  const found = BED_TYPES.find((t) => t.value === val);
  return found ? found.label : val;
}

/* ---------- View Router ---------- */

async function render() {
  revokeAllObjectUrls();
  el.versionBadge.textContent = `v${APP_VERSION}`;

  const showTopBar = state.view !== 'splash';
  el.topBar.classList.toggle('hidden', !showTopBar);
  el.btnAddBedTop.classList.toggle('hidden', state.view !== 'dashboard');

  if (state.view === 'splash') {
    renderSplash();
  } else if (state.view === 'bed-count') {
    renderBedCount();
  } else if (state.view === 'bed-wizard') {
    await renderBedWizard();
  } else {
    await renderDashboard();
  }
}

/* ---------- View 1: Splash Screen ---------- */

function renderSplash() {
  const settings = getUserSettings();
  const existingBeds = listBeds();

  el.viewRoot.innerHTML = `
    <section class="card stack-lg">
      <div class="stack-sm">
        <span class="version-pill" style="width: fit-content;">My Garden Tracking · v${APP_VERSION}</span>
        <h1 class="splash-title">Welcome to My Garden Tracking, what shall I call you?</h1>
        <p class="muted-text">
          Map your actual backyard garden beds, log real plants and permaculture companions,
          and keep visual records stored privately on your device.
        </p>
      </div>

      <div class="intro-steps">
        <div class="intro-step">
          <div class="step-num">1</div>
          <div>
            <strong>Set up your real beds</strong>
            <p class="small-note">Enter how many beds, keyhole gardens, grow bags, or containers you have, plus sizes and outside-footprint companions.</p>
          </div>
        </div>
        <div class="intro-step">
          <div class="step-num">2</div>
          <div>
            <strong>Snap baseline bed photos</strong>
            <p class="small-note">Photos compress automatically and save locally so your garden history is ready for future AI vision analysis and cloud sync.</p>
          </div>
        </div>
        <div class="intro-step">
          <div class="step-num">3</div>
          <div>
            <strong>Grow season by season</strong>
            <p class="small-note">Track plantings, soil amendments, companion synergies, and harvests offline right from your yard.</p>
          </div>
        </div>
      </div>

      <form id="splash-form" class="stack-md">
        <div class="field-group">
          <label for="splash-name-input">What shall I call you?</label>
          <input
            type="text"
            id="splash-name-input"
            placeholder="Enter your name or nickname"
            value="${escapeHtml(settings.display_name)}"
            maxlength="60"
            autocomplete="given-name"
            required
          />
        </div>

        <button type="submit" class="btn btn-primary btn-block">
          ${existingBeds.length ? 'Continue to My Garden' : 'Set Up My Garden'}
        </button>
      </form>
    </section>
  `;

  document.getElementById('splash-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('splash-name-input').value.trim();
    if (!name) {
      showToast('Please enter a name to continue.');
      return;
    }
    await saveUserSettings({ display_name: name });
    await setMeta('splash_seen', '1');
    state.view = listBeds().length ? 'dashboard' : 'bed-count';
    await render();
  });
}

/* ---------- View 2: Bed Count Input ---------- */

function renderBedCount() {
  const settings = getUserSettings();
  const gardener = escapeHtml(settings.display_name || 'Gardener');

  el.viewRoot.innerHTML = `
    <section class="card stack-lg">
      <div class="stack-sm">
        <h2>Great to meet you, ${gardener}.</h2>
        <p class="muted-text">
          How many garden beds or growing zones are you starting with?
          Include raised beds, keyhole gardens, in-ground rows, or grouped grow-bag/container zones.
        </p>
      </div>

      <form id="bed-count-form" class="stack-lg">
        <div class="stepper-row">
          <button type="button" id="btn-count-dec" class="stepper-btn" aria-label="Decrease bed count">-</button>
          <input type="number" id="input-bed-count" class="stepper-input" min="1" max="50" value="3" required />
          <button type="button" id="btn-count-inc" class="stepper-btn" aria-label="Increase bed count">+</button>
        </div>

        <p class="small-note" style="text-align: center;">
          You can add, edit, or archive beds anytime from your dashboard.
        </p>

        <div class="button-row spread">
          <button type="button" id="btn-count-back" class="btn btn-ghost">Back</button>
          <button type="submit" class="btn btn-primary">Continue to Bed Details</button>
        </div>
      </form>
    </section>
  `;

  const input = document.getElementById('input-bed-count');
  document.getElementById('btn-count-dec').addEventListener('click', () => {
    input.value = Math.max(1, (parseInt(input.value, 10) || 1) - 1);
  });
  document.getElementById('btn-count-inc').addEventListener('click', () => {
    input.value = Math.min(50, (parseInt(input.value, 10) || 1) + 1);
  });
  document.getElementById('btn-count-back').addEventListener('click', async () => {
    state.view = 'splash';
    await render();
  });

  document.getElementById('bed-count-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const count = Math.min(50, Math.max(1, parseInt(input.value, 10) || 1));
    const ids = await createBedsBatch(count);
    state.wizardBedIds = ids;
    state.wizardIndex = 0;
    state.wizardMode = 'onboarding';
    state.view = 'bed-wizard';
    await render();
  });
}

/* ---------- View 3: Per-Bed Setup / Edit Wizard ---------- */

async function renderBedWizard() {
  const bedId = state.wizardBedIds[state.wizardIndex];
  const bed = getBed(bedId);
  if (!bed) {
    state.view = 'dashboard';
    await render();
    return;
  }

  const photos = listBedPhotos(bed.id);
  const total = state.wizardBedIds.length;
  const stepNum = state.wizardIndex + 1;
  const isOnboarding = state.wizardMode === 'onboarding';
  const pct = Math.round((stepNum / total) * 100);

  const typeOptions = BED_TYPES.map(
    (t) => `<option value="${t.value}" ${bed.bed_type === t.value ? 'selected' : ''}>${escapeHtml(t.label)}</option>`
  ).join('');

  const keyholePresetOptions = Object.entries(KEYHOLE_PRESETS)
    .map(
      ([k, p]) =>
        `<option value="${k}" ${(bed.keyhole_preset || 'standard_6ft') === k ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
    )
    .join('');

  el.viewRoot.innerHTML = `
    <section class="card stack-md">
      ${
        isOnboarding
          ? `
            <div class="stack-sm">
              <div class="button-row spread">
                <span class="small-note"><strong>Bed ${stepNum} of ${total}</strong></span>
                <span class="small-note">${pct}% complete</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            </div>
          `
          : `<h2>Edit Garden Bed</h2>`
      }

      <form id="bed-wizard-form" class="stack-md">
        <div class="field-group">
          <label for="bed-name">Bed Name / Nickname</label>
          <input type="text" id="bed-name" value="${escapeHtml(bed.name)}" placeholder="e.g. West Wooden Raised Bed" maxlength="60" required />
        </div>

        <div class="grid-2">
          <div class="field-group">
            <label for="bed-type">Bed Type</label>
            <select id="bed-type">${typeOptions}</select>
          </div>
          <div class="field-group">
            <label for="bed-shape">Footprint Shape</label>
            <select id="bed-shape">
              <option value="rectangular" ${bed.shape === 'rectangular' ? 'selected' : ''}>Rectangular</option>
              <option value="circular" ${bed.shape === 'circular' ? 'selected' : ''}>Circular</option>
              <option value="keyhole" ${bed.shape === 'keyhole' ? 'selected' : ''}>Keyhole</option>
              <option value="container" ${bed.shape === 'container' ? 'selected' : ''}>Grow Bag / Container</option>
              <option value="irregular" ${bed.shape === 'irregular' ? 'selected' : ''}>Irregular / Custom</option>
            </select>
          </div>
        </div>

        <!-- Dynamic Shape Dimension Fields -->
        <div id="dims-rectangular" class="grid-3">
          <div class="field-group">
            <label for="dim-length">Length (ft)</label>
            <input type="number" step="0.1" min="0.5" id="dim-length" value="${bed.length_ft ?? ''}" placeholder="e.g. 8" />
          </div>
          <div class="field-group">
            <label for="dim-width">Width (ft)</label>
            <input type="number" step="0.1" min="0.5" id="dim-width" value="${bed.width_ft ?? ''}" placeholder="e.g. 4" />
          </div>
          <div class="field-group">
            <label for="dim-height-rect">Depth / Height (ft)</label>
            <input type="number" step="0.1" min="0.2" id="dim-height-rect" value="${bed.height_ft ?? ''}" placeholder="e.g. 2" />
          </div>
        </div>

        <div id="dims-circular" class="grid-2 hidden">
          <div class="field-group">
            <label for="dim-diameter-circ">Diameter (ft)</label>
            <input type="number" step="0.1" min="0.5" id="dim-diameter-circ" value="${bed.diameter_ft ?? ''}" placeholder="e.g. 4" />
          </div>
          <div class="field-group">
            <label for="dim-height-circ">Height (ft)</label>
            <input type="number" step="0.1" min="0.2" id="dim-height-circ" value="${bed.height_ft ?? ''}" placeholder="e.g. 2" />
          </div>
        </div>

        <div id="dims-keyhole" class="stack-sm hidden">
          <div class="field-group">
            <label for="dim-keyhole-preset">Common Keyhole Garden Size</label>
            <select id="dim-keyhole-preset">${keyholePresetOptions}</select>
          </div>
          <div id="keyhole-round-fields" class="grid-3">
            <div class="field-group">
              <label for="dim-keyhole-diam">Outer Diameter (ft)</label>
              <input type="number" step="0.1" min="3" id="dim-keyhole-diam" value="${bed.diameter_ft ?? 6}" />
            </div>
            <div class="field-group">
              <label for="dim-keyhole-basket">Compost Basket Dia (ft)</label>
              <input type="number" step="0.05" min="0.5" id="dim-keyhole-basket" value="${bed.compost_basket_diameter_ft ?? 1.25}" />
            </div>
            <div class="field-group">
              <label for="dim-keyhole-height">Wall Height (ft)</label>
              <input type="number" step="0.1" min="0.5" id="dim-keyhole-height" value="${bed.height_ft ?? 3}" />
            </div>
          </div>
          <div id="keyhole-horseshoe-fields" class="grid-3 hidden">
            <div class="field-group">
              <label for="dim-kh-length">Outer Length (ft)</label>
              <input type="number" step="0.1" min="3" id="dim-kh-length" value="${bed.length_ft ?? 6}" />
            </div>
            <div class="field-group">
              <label for="dim-kh-width">Outer Width (ft)</label>
              <input type="number" step="0.1" min="3" id="dim-kh-width" value="${bed.width_ft ?? 4}" />
            </div>
            <div class="field-group">
              <label for="dim-kh-basket-hs">Basket Dia (ft)</label>
              <input type="number" step="0.05" min="0.5" id="dim-kh-basket-hs" value="${bed.compost_basket_diameter_ft ?? 1.25}" />
            </div>
          </div>
        </div>

        <div id="dims-container" class="grid-3 hidden">
          <div class="field-group">
            <label for="dim-container-count">How Many Bags / Pots?</label>
            <input type="number" min="1" max="100" id="dim-container-count" value="${bed.container_count ?? 1}" />
          </div>
          <div class="field-group">
            <label for="dim-volume-gal">Size (Gallons each)</label>
            <input type="number" step="1" min="1" id="dim-volume-gal" value="${bed.volume_gal ?? 10}" placeholder="e.g. 10" />
          </div>
          <div class="field-group">
            <label for="dim-container-diam">Diameter (ft, optional)</label>
            <input type="number" step="0.1" min="0.3" id="dim-container-diam" value="${bed.diameter_ft ?? ''}" placeholder="optional" />
          </div>
        </div>

        <div id="dims-irregular" class="field-group hidden">
          <label for="dim-irregular-area">Estimated Growing Area (sq ft)</label>
          <input type="number" step="0.5" min="1" id="dim-irregular-area" value="${bed.area_sqft ?? ''}" placeholder="e.g. 24" />
        </div>

        <div id="live-area-banner" class="calc-banner">Estimated usable planting area: --</div>

        <div class="grid-2">
          <div class="field-group">
            <label for="bed-sun">Sun Exposure</label>
            <select id="bed-sun">
              <option value="">Not sure yet</option>
              <option value="full_sun" ${bed.sun_exposure === 'full_sun' ? 'selected' : ''}>Full Sun (6+ hrs)</option>
              <option value="part_shade" ${bed.sun_exposure === 'part_shade' ? 'selected' : ''}>Part Shade (3-6 hrs)</option>
              <option value="full_shade" ${bed.sun_exposure === 'full_shade' ? 'selected' : ''}>Full Shade (under 3 hrs)</option>
            </select>
          </div>
          <div class="field-group">
            <label for="bed-orientation">Orientation / Trellis Note</label>
            <input type="text" id="bed-orientation" value="${escapeHtml(bed.orientation || '')}" placeholder="e.g. West-facing, north trellis" maxlength="80" />
          </div>
        </div>

        <!-- Outside-Footprint Companion Plants -->
        <div class="stack-sm">
          <label class="checkbox-card">
            <input type="checkbox" id="bed-outside-companions" ${bed.has_outside_companions ? 'checked' : ''} />
            <div>
              <strong>Are there companion plants outside the main footprint of this bed?</strong>
              <p class="small-note">For example: border marigolds, adjacent potted herbs, nearby pollinator strips, or perimeter trellises.</p>
            </div>
          </label>

          <div id="outside-companions-box" class="field-group ${bed.has_outside_companions ? '' : 'hidden'}">
            <label for="bed-outside-companions-notes">Describe outside-footprint companion plants</label>
            <textarea
              id="bed-outside-companions-notes"
              placeholder="e.g. Potted rosemary at south corner, nasturtiums along outer west edge, milkweed 4 ft north"
            >${escapeHtml(bed.outside_companions_notes || '')}</textarea>
          </div>
        </div>

        <!-- Bed Photo Capture & Upload -->
        <div class="stack-sm">
          <label><strong>Bed Photos (Saved Locally, AI-Vision Ready)</strong></label>
          <p class="small-note">Snap a photo from your phone or upload from your gallery. Images compress automatically for fast offline storage.</p>
          <div class="button-row">
            <label class="btn btn-secondary btn-sm file-btn">
              Take Photo
              <input type="file" id="input-camera-photo" accept="image/*" capture="environment" hidden />
            </label>
            <label class="btn btn-secondary btn-sm file-btn">
              Upload From Gallery
              <input type="file" id="input-gallery-photo" accept="image/*" multiple hidden />
            </label>
          </div>
          <div id="wizard-photo-strip" class="photo-strip"></div>
        </div>

        <div class="field-group">
          <label for="bed-soil-notes">Soil &amp; Setup Notes (optional)</label>
          <textarea id="bed-soil-notes" placeholder="e.g. Hugelkultur base, topped with leaf compost, drip line installed">${escapeHtml(bed.soil_baseline_notes || '')}</textarea>
        </div>

        <div class="button-row spread">
          <button type="button" id="btn-wizard-back" class="btn btn-ghost">
            ${isOnboarding ? (state.wizardIndex === 0 ? 'Cancel' : 'Previous Bed') : 'Cancel'}
          </button>
          <div class="button-row">
            ${isOnboarding ? `<button type="button" id="btn-wizard-skip" class="btn btn-ghost">Fill Later</button>` : ''}
            <button type="submit" class="btn btn-primary">
              ${isOnboarding ? (stepNum === total ? 'Finish Setup' : 'Save & Next Bed') : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </section>
  `;

  // Wire dynamic shape/keyhole switching
  const typeSel = document.getElementById('bed-type');
  const shapeSel = document.getElementById('bed-shape');
  const khPresetSel = document.getElementById('dim-keyhole-preset');
  const outsideChk = document.getElementById('bed-outside-companions');
  const outsideBox = document.getElementById('outside-companions-box');

  function collectFormPayload() {
    const shape = shapeSel.value;
    const preset = khPresetSel.value;
    const payload = {
      name: document.getElementById('bed-name').value.trim() || bed.name,
      bed_type: typeSel.value,
      shape,
      keyhole_preset: shape === 'keyhole' ? preset : null,
      length_ft: null,
      width_ft: null,
      height_ft: null,
      diameter_ft: null,
      compost_basket_diameter_ft: null,
      volume_gal: null,
      container_count: 1,
      area_sqft: null,
      sun_exposure: document.getElementById('bed-sun').value || null,
      orientation: document.getElementById('bed-orientation').value.trim() || null,
      has_outside_companions: outsideChk.checked,
      outside_companions_notes: outsideChk.checked
        ? document.getElementById('bed-outside-companions-notes').value.trim() || null
        : null,
      soil_baseline_notes: document.getElementById('bed-soil-notes').value.trim() || null
    };

    if (shape === 'rectangular') {
      payload.length_ft = numOrNull(document.getElementById('dim-length').value);
      payload.width_ft = numOrNull(document.getElementById('dim-width').value);
      payload.height_ft = numOrNull(document.getElementById('dim-height-rect').value);
    } else if (shape === 'circular') {
      payload.diameter_ft = numOrNull(document.getElementById('dim-diameter-circ').value);
      payload.height_ft = numOrNull(document.getElementById('dim-height-circ').value);
    } else if (shape === 'keyhole') {
      if (preset === 'horseshoe_4x6') {
        payload.length_ft = numOrNull(document.getElementById('dim-kh-length').value);
        payload.width_ft = numOrNull(document.getElementById('dim-kh-width').value);
        payload.compost_basket_diameter_ft = numOrNull(document.getElementById('dim-kh-basket-hs').value) || 1.25;
      } else {
        payload.diameter_ft = numOrNull(document.getElementById('dim-keyhole-diam').value);
        payload.compost_basket_diameter_ft = numOrNull(document.getElementById('dim-keyhole-basket').value) || 1.25;
        payload.height_ft = numOrNull(document.getElementById('dim-keyhole-height').value);
      }
    } else if (shape === 'container') {
      payload.container_count = Math.max(1, parseInt(document.getElementById('dim-container-count').value, 10) || 1);
      payload.volume_gal = numOrNull(document.getElementById('dim-volume-gal').value);
      payload.diameter_ft = numOrNull(document.getElementById('dim-container-diam').value);
    } else if (shape === 'irregular') {
      payload.area_sqft = numOrNull(document.getElementById('dim-irregular-area').value);
    }

    payload.area_sqft = computeAreaSqFt(payload);
    return payload;
  }

  function syncDimensionVisibility() {
    const shape = shapeSel.value;
    document.getElementById('dims-rectangular').classList.toggle('hidden', shape !== 'rectangular');
    document.getElementById('dims-circular').classList.toggle('hidden', shape !== 'circular');
    document.getElementById('dims-keyhole').classList.toggle('hidden', shape !== 'keyhole');
    document.getElementById('dims-container').classList.toggle('hidden', shape !== 'container');
    document.getElementById('dims-irregular').classList.toggle('hidden', shape !== 'irregular');

    if (shape === 'keyhole') {
      const isHorseshoe = khPresetSel.value === 'horseshoe_4x6';
      document.getElementById('keyhole-round-fields').classList.toggle('hidden', isHorseshoe);
      document.getElementById('keyhole-horseshoe-fields').classList.toggle('hidden', !isHorseshoe);
    }
    updateAreaBanner();
  }

  function updateAreaBanner() {
    const payload = collectFormPayload();
    const banner = document.getElementById('live-area-banner');
    if (payload.area_sqft) {
      const note = payload.shape === 'keyhole' ? ' (after notch & compost basket)' : '';
      banner.textContent = `Estimated usable planting area: ~${payload.area_sqft} sq ft${note}`;
    } else {
      banner.textContent = 'Enter dimensions above to estimate usable planting area.';
    }
  }

  typeSel.addEventListener('change', () => {
    const meta = BED_TYPES.find((t) => t.value === typeSel.value);
    if (meta) {
      shapeSel.value = meta.defaultShape;
      syncDimensionVisibility();
    }
  });

  shapeSel.addEventListener('change', syncDimensionVisibility);

  khPresetSel.addEventListener('change', () => {
    const preset = KEYHOLE_PRESETS[khPresetSel.value];
    if (preset && khPresetSel.value !== 'custom') {
      if (preset.diameter_ft) document.getElementById('dim-keyhole-diam').value = preset.diameter_ft;
      if (preset.compost_basket_diameter_ft) {
        document.getElementById('dim-keyhole-basket').value = preset.compost_basket_diameter_ft;
        document.getElementById('dim-kh-basket-hs').value = preset.compost_basket_diameter_ft;
      }
      if (preset.height_ft) document.getElementById('dim-keyhole-height').value = preset.height_ft;
      if (preset.length_ft) document.getElementById('dim-kh-length').value = preset.length_ft;
      if (preset.width_ft) document.getElementById('dim-kh-width').value = preset.width_ft;
    }
    syncDimensionVisibility();
  });

  outsideChk.addEventListener('change', () => {
    outsideBox.classList.toggle('hidden', !outsideChk.checked);
  });

  document.getElementById('bed-wizard-form').addEventListener('input', updateAreaBanner);
  syncDimensionVisibility();

  // Render photos strip inside wizard
  await populatePhotoStrip(document.getElementById('wizard-photo-strip'), bed.id, photos, true);

  async function handlePhotoFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    // Save current unsaved form edits first so nothing gets lost on re-render
    await updateBed(bed.id, collectFormPayload());

    for (const file of files) {
      try {
        const compressed = await compressImageFile(file);
        const blobKey = `photo_${makeId()}`;
        await savePhotoBlob(blobKey, {
          fullBlob: compressed.fullBlob,
          thumbBlob: compressed.thumbBlob,
          mimeType: compressed.mimeType
        });
        await addBedPhoto({
          bedId: bed.id,
          localBlobKey: blobKey,
          mimeType: compressed.mimeType,
          widthPx: compressed.width,
          heightPx: compressed.height,
          byteSize: compressed.byteSize,
          photoRole: 'setup'
        });
      } catch (err) {
        console.error(err);
        showToast('Could not process one of the selected photos.');
      }
    }
    showToast(`Saved ${files.length} photo${files.length > 1 ? 's' : ''} locally.`);
    await render();
  }

  document.getElementById('input-camera-photo').addEventListener('change', (e) => handlePhotoFiles(e.target.files));
  document.getElementById('input-gallery-photo').addEventListener('change', (e) => handlePhotoFiles(e.target.files));

  document.getElementById('btn-wizard-back').addEventListener('click', async () => {
    if (isOnboarding && state.wizardIndex > 0) {
      await updateBed(bed.id, collectFormPayload());
      state.wizardIndex -= 1;
      await render();
    } else {
      state.view = 'dashboard';
      await render();
    }
  });

  const skipBtn = document.getElementById('btn-wizard-skip');
  if (skipBtn) {
    skipBtn.addEventListener('click', async () => {
      if (state.wizardIndex + 1 < state.wizardBedIds.length) {
        state.wizardIndex += 1;
      } else {
        state.view = 'dashboard';
      }
      await render();
    });
  }

  document.getElementById('bed-wizard-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await updateBed(bed.id, collectFormPayload());
    if (isOnboarding && state.wizardIndex + 1 < state.wizardBedIds.length) {
      state.wizardIndex += 1;
      await render();
    } else {
      state.expandedBedIds.add(bed.id);
      state.view = 'dashboard';
      showToast(isOnboarding ? 'Garden setup complete!' : 'Bed updated.');
      await render();
    }
  });
}

/* ---------- View 4: Collapsible Bed Dashboard ---------- */

async function renderDashboard() {
  const settings = getUserSettings();
  const beds = listBeds();
  const gardener = escapeHtml(settings.display_name || 'Gardener');

  const totalSqFt = beds.reduce((sum, b) => sum + (Number(b.area_sqft) || 0), 0);
  const totalPhotos = beds.reduce((sum, b) => sum + (Number(b.photo_count) || 0), 0);
  const bedsWithPerimeter = beds.filter((b) => b.has_outside_companions).length;

  el.viewRoot.innerHTML = `
    <section class="stack-md">
      <div class="stack-sm">
        <h2>${gardener}'s Garden</h2>
        <p class="muted-text">Zone ${escapeHtml(settings.hardiness_zone)} · Stored offline in local SQLite + IndexedDB</p>
      </div>

      <div class="stats-strip">
        <div class="stat-box">
          <div class="stat-value">${beds.length}</div>
          <div class="stat-label">Active Beds</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${totalSqFt ? totalSqFt.toFixed(1) : '--'}</div>
          <div class="stat-label">Est. Sq Ft</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${totalPhotos}</div>
          <div class="stat-label">Bed Photos</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${bedsWithPerimeter}</div>
          <div class="stat-label">Outer Companions</div>
        </div>
      </div>

      <div id="beds-list" class="stack-sm"></div>
    </section>
  `;

  const listEl = document.getElementById('beds-list');

  if (!beds.length) {
    listEl.innerHTML = `
      <div class="card stack-md" style="text-align:center;">
        <p class="muted-text">No garden beds set up yet.</p>
        <button type="button" id="btn-empty-start" class="btn btn-primary">Set Up Garden Beds</button>
      </div>
    `;
    document.getElementById('btn-empty-start').addEventListener('click', async () => {
      state.view = 'bed-count';
      await render();
    });
    return;
  }

  for (const bed of beds) {
    const isExpanded = state.expandedBedIds.has(bed.id);
    const card = document.createElement('article');
    card.className = `bed-card ${isExpanded ? 'expanded' : ''}`;

    const coverHtml = bed.cover_blob_key
      ? `<img class="bed-thumb" data-cover-key="${escapeHtml(bed.cover_blob_key)}" alt="${escapeHtml(bed.name)}" />`
      : `<div class="bed-thumb">No Photo</div>`;

    card.innerHTML = `
      <button type="button" class="bed-summary-btn" aria-expanded="${isExpanded}">
        ${coverHtml}
        <div class="bed-header-info">
          <div class="bed-name">${escapeHtml(bed.name)}</div>
          <div class="pill-row">
            <span class="pill pill-green">${escapeHtml(labelForBedType(bed.bed_type))}</span>
            <span class="pill">${escapeHtml(formatBedSizeLabel(bed))}</span>
            ${bed.area_sqft ? `<span class="pill">~${bed.area_sqft} sq ft</span>` : ''}
            ${bed.has_outside_companions ? `<span class="pill pill-companion">Outside Companions</span>` : ''}
            <span class="pill">${bed.photo_count} photo${bed.photo_count === 1 ? '' : 's'}</span>
          </div>
        </div>
        <span class="chevron">▾</span>
      </button>

      <div class="bed-body ${isExpanded ? '' : 'hidden'}">
        <div class="pill-row">
          ${bed.sun_exposure ? `<span class="pill">Sun: ${escapeHtml(bed.sun_exposure.replace('_', ' '))}</span>` : ''}
          ${bed.orientation ? `<span class="pill">${escapeHtml(bed.orientation)}</span>` : ''}
        </div>

        ${
          bed.has_outside_companions
            ? `<div class="callout-box">
                 <strong>Outside-Footprint Companions:</strong>
                 ${escapeHtml(bed.outside_companions_notes || 'Yes (no details added yet)')}
               </div>`
            : ''
        }

        ${bed.soil_baseline_notes ? `<p class="muted-text"><strong>Soil / Notes:</strong> ${escapeHtml(bed.soil_baseline_notes)}</p>` : ''}

        <div class="stack-sm">
          <div class="button-row spread">
            <strong class="small-note">Bed Photos</strong>
            <label class="btn btn-secondary btn-sm file-btn">
              + Add Photo
              <input type="file" class="quick-bed-photo-input" accept="image/*" capture="environment" hidden />
            </label>
          </div>
          <div class="photo-strip" data-bed-photos="${escapeHtml(bed.id)}"></div>
        </div>

        <div class="button-row spread">
          <div class="button-row">
            <button type="button" class="btn btn-secondary btn-sm btn-edit-bed">Edit Bed</button>
            <button type="button" class="btn btn-ghost btn-sm" disabled title="Coming in Sprint 2">Plants &amp; Logs (Sprint 2)</button>
          </div>
          <button type="button" class="btn btn-danger btn-sm btn-delete-bed">Delete</button>
        </div>
      </div>
    `;

    listEl.appendChild(card);

    // Load cover thumbnail lazily from IndexedDB
    if (bed.cover_blob_key) {
      const imgEl = card.querySelector(`[data-cover-key="${bed.cover_blob_key}"]`);
      getPhotoBlob(bed.cover_blob_key).then((rec) => {
        if (rec && imgEl) {
          imgEl.src = trackBlobUrl(rec.thumbBlob || rec.fullBlob);
        }
      });
    }

    // Load expanded photo strip if open
    if (isExpanded) {
      const stripEl = card.querySelector(`[data-bed-photos="${bed.id}"]`);
      const photos = listBedPhotos(bed.id);
      await populatePhotoStrip(stripEl, bed.id, photos, false);
    }

    // Toggle collapse/expand
    card.querySelector('.bed-summary-btn').addEventListener('click', async () => {
      if (state.expandedBedIds.has(bed.id)) {
        state.expandedBedIds.delete(bed.id);
      } else {
        state.expandedBedIds.add(bed.id);
      }
      await render();
    });

    // Quick add photo from dashboard card
    card.querySelector('.quick-bed-photo-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file);
        const blobKey = `photo_${makeId()}`;
        await savePhotoBlob(blobKey, {
          fullBlob: compressed.fullBlob,
          thumbBlob: compressed.thumbBlob,
          mimeType: compressed.mimeType
        });
        await addBedPhoto({
          bedId: bed.id,
          localBlobKey: blobKey,
          mimeType: compressed.mimeType,
          widthPx: compressed.width,
          heightPx: compressed.height,
          byteSize: compressed.byteSize,
          photoRole: 'progress'
        });
        showToast('Photo added.');
        await render();
      } catch (err) {
        console.error(err);
        showToast('Failed to save photo.');
      }
    });

    // Edit bed
    card.querySelector('.btn-edit-bed').addEventListener('click', async () => {
      state.wizardBedIds = [bed.id];
      state.wizardIndex = 0;
      state.wizardMode = 'edit';
      state.view = 'bed-wizard';
      await render();
    });

    // Delete bed
    card.querySelector('.btn-delete-bed').addEventListener('click', async () => {
      if (!window.confirm(`Remove "${bed.name}" and its photos from your active garden?`)) return;
      await softDeleteBed(bed.id);
      state.expandedBedIds.delete(bed.id);
      showToast('Bed removed.');
      await render();
    });
  }
}

/* ---------- Photo Strip & Viewer Modal ---------- */

async function populatePhotoStrip(container, bedId, photos, allowInlineDelete) {
  if (!photos.length) {
    container.innerHTML = `<p class="small-note">No photos saved yet.</p>`;
    return;
  }
  container.innerHTML = '';

  for (const photo of photos) {
    const rec = await getPhotoBlob(photo.local_blob_key);
    if (!rec) continue;

    const tile = document.createElement('div');
    tile.className = 'photo-tile';
    const thumbUrl = trackBlobUrl(rec.thumbBlob || rec.fullBlob);

    tile.innerHTML = `
      <img src="${thumbUrl}" alt="Garden bed photo" />
      <span class="photo-badge">AI Ready</span>
      ${allowInlineDelete ? `<button type="button" class="photo-del-btn" aria-label="Delete photo">x</button>` : ''}
    `;

    tile.querySelector('img').addEventListener('click', () => openPhotoModal(photo, rec));

    if (allowInlineDelete) {
      tile.querySelector('.photo-del-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await softDeleteBedPhoto(photo.id);
        await deletePhotoBlob(photo.local_blob_key);
        showToast('Photo removed.');
        await render();
      });
    }

    container.appendChild(tile);
  }
}

function openPhotoModal(photo, blobRec) {
  state.activeModalPhoto = photo;
  el.photoModalImg.src = trackBlobUrl(blobRec.fullBlob);
  const dt = new Date(photo.captured_at).toLocaleString();
  const kb = photo.byte_size ? `${Math.round(photo.byte_size / 1024)} KB` : '';
  el.photoModalTitle.textContent = `Bed Photo (${photo.photo_role})`;
  el.photoModalMeta.textContent = `Captured ${dt} · ${photo.width_px || '?'}x${photo.height_px || '?'} · ${kb} · AI Status: ${photo.ai_status}`;
  el.photoModal.classList.remove('hidden');
}

function closePhotoModal() {
  state.activeModalPhoto = null;
  el.photoModal.classList.add('hidden');
}

/* ---------- Settings & Backup Modal ---------- */

function openSettingsModal() {
  const s = getUserSettings();
  const stats = getStorageStats();
  document.getElementById('setting-display-name').value = s.display_name || '';
  document.getElementById('setting-zone').value = s.hardiness_zone || '6a';
  document.getElementById('setting-units').value = s.unit_system || 'imperial';
  document.getElementById('setting-spring-frost').value = s.last_spring_frost_mmdd || '05-05';
  document.getElementById('setting-fall-frost').value = s.first_fall_frost_mmdd || '10-15';
  el.storageSummaryText.textContent = `SQLite Schema v${stats.schemaVersion} · ${stats.bedCount} active beds · ${stats.photoCount} compressed photos stored locally.`;
  el.settingsModal.classList.remove('hidden');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Global Event Wiring ---------- */

el.btnAddBedTop.addEventListener('click', async () => {
  const [newId] = await createBedsBatch(1);
  state.wizardBedIds = [newId];
  state.wizardIndex = 0;
  state.wizardMode = 'edit';
  state.view = 'bed-wizard';
  await render();
});

el.btnOpenSettings.addEventListener('click', openSettingsModal);
el.btnCloseSettings.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
el.btnClosePhotoModal.addEventListener('click', closePhotoModal);

el.btnDeletePhotoModal.addEventListener('click', async () => {
  if (!state.activeModalPhoto) return;
  if (!window.confirm('Delete this photo from local storage?')) return;
  const target = state.activeModalPhoto;
  closePhotoModal();
  await softDeleteBedPhoto(target.id);
  await deletePhotoBlob(target.local_blob_key);
  showToast('Photo deleted.');
  await render();
});

el.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await saveUserSettings({
    display_name: document.getElementById('setting-display-name').value.trim(),
    hardiness_zone: document.getElementById('setting-zone').value.trim() || '6a',
    unit_system: document.getElementById('setting-units').value,
    last_spring_frost_mmdd: document.getElementById('setting-spring-frost').value.trim() || '05-05',
    first_fall_frost_mmdd: document.getElementById('setting-fall-frost').value.trim() || '10-15'
  });
  el.settingsModal.classList.add('hidden');
  showToast('Settings saved.');
  await render();
});

el.btnExportJson.addEventListener('click', async () => {
  const backup = await exportFullBackupJson();
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlob(
    new Blob([JSON.stringify(backup)], { type: 'application/json' }),
    `my-garden-tracking-backup-${dateStamp}.json`
  );
  showToast('Full backup exported.');
});

el.btnExportSqlite.addEventListener('click', () => {
  const bytes = exportRawSqliteBytes();
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlob(
    new Blob([bytes], { type: 'application/x-sqlite3' }),
    `my-garden-tracking-${dateStamp}.db`
  );
  showToast('SQLite .db exported.');
});

el.inputImportJson.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    await importFullBackupJson(parsed);
    el.settingsModal.classList.add('hidden');
    state.expandedBedIds.clear();
    state.view = listBeds().length ? 'dashboard' : 'splash';
    showToast('Backup restored!');
    await render();
  } catch (err) {
    console.error(err);
    showToast('Import failed: invalid backup file.');
  }
});

el.btnReplaySplash.addEventListener('click', async () => {
  el.settingsModal.classList.add('hidden');
  state.view = 'splash';
  await render();
});

el.btnResetAll.addEventListener('click', async () => {
  if (!window.confirm('Erase all beds, settings, and photos stored in this browser?')) return;
  await resetAllLocalData();
  el.settingsModal.classList.add('hidden');
  state.expandedBedIds.clear();
  state.view = 'splash';
  showToast('Local data reset.');
  await render();
});

/* ---------- Boot ---------- */

async function boot() {
  try {
    await initDatabase();
    const splashSeen = getMeta('splash_seen') === '1';
    const beds = listBeds();
    if (!splashSeen) {
      state.view = 'splash';
    } else if (!beds.length) {
      state.view = 'bed-count';
    } else {
      state.view = 'dashboard';
    }
    await render();
  } catch (err) {
    console.error(err);
    el.viewRoot.innerHTML = `
      <div class="card stack-sm">
        <h3>Startup Error</h3>
        <p class="muted-text">${escapeHtml(err.message)}</p>
        <p class="small-note">Make sure you serve these modular files over a local web server or GitHub Pages (browsers block ES modules on raw file:// URLs).</p>
      </div>
    `;
  }
}

boot();
