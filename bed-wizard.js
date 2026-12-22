// My Garden Tracking v0.2.1 — Bed Setup & Edit Wizard Module
import { makeId, getBed, updateBed, listBedPhotos, addBedPhoto } from './db.js?v=0.2.1';
import { compressImageFile, savePhotoBlob } from './media-store.js?v=0.2.1';
import {
  BED_TYPES, KEYHOLE_PRESETS, numOrNull, isDiggingBedType,
  defaultShapeForBedType, labelForBedType, computeAreaSqFt, formatBedSizeLabel
} from './bed-utils.js?v=0.2.1';

export const SHAPES = [
  ['rectangular', 'Rectangular / Box'], ['circular', 'Circular / Round'],
  ['keyhole', 'Keyhole / Horseshoe'], ['container', 'Grow Bags / Containers'],
  ['irregular', 'Irregular / Custom Area']
].map(([value, label]) => ({ value, label }));

const SUN_OPTIONS = [
  ['', 'Not set yet'], ['full_sun', 'Full Sun (6+ hrs)'],
  ['part_shade', 'Part Shade (3-6 hrs)'], ['full_shade', 'Full Shade (<3 hrs)']
].map(([value, label]) => ({ value, label }));

const ORIENTATIONS = ['', 'N-S', 'E-W', 'South-Facing', 'North-Facing', 'East-Facing', 'West-Facing'];

export const SHAPE_PARSERS = {
  rectangular: (fd) => ({
    length_ft: numOrNull(fd.get('rect_length_ft')),
    width_ft: numOrNull(fd.get('rect_width_ft')),
    height_ft: numOrNull(fd.get('rect_height_ft'))
  }),
  circular: (fd) => ({
    diameter_ft: numOrNull(fd.get('circ_diameter_ft')),
    height_ft: numOrNull(fd.get('circ_height_ft'))
  }),
  keyhole: (fd, preset) => ({
    compost_basket_diameter_ft: numOrNull(fd.get('kh_basket_ft')) ?? 1.25,
    height_ft: numOrNull(fd.get('kh_height_ft')),
    diameter_ft: preset === 'horseshoe_4x6' ? null : numOrNull(fd.get('kh_diameter_ft')),
    length_ft: preset === 'horseshoe_4x6' || preset === 'custom' ? numOrNull(fd.get('kh_length_ft')) : null,
    width_ft: preset === 'horseshoe_4x6' || preset === 'custom' ? numOrNull(fd.get('kh_width_ft')) : null
  }),
  container: (fd) => ({
    container_count: Math.max(1, parseInt(fd.get('container_count'), 10) || 1),
    volume_gal: numOrNull(fd.get('volume_gal')),
    diameter_ft: numOrNull(fd.get('cont_diameter_ft'))
  }),
  irregular: (fd) => ({ area_sqft: numOrNull(fd.get('area_sqft')) })
};

export function readBedForm(form, fallbackName) {
  const fd = new FormData(form);
  const bedType = fd.get('bed_type') || 'raised_bed';
  const shape = fd.get('shape') || defaultShapeForBedType(bedType);
  const keyholePreset = shape === 'keyhole' ? (fd.get('keyhole_preset') || 'standard_6ft') : null;
  const hasOutside = Boolean(form.querySelector('#bed-has-companions')?.checked);

  const bed = {
    name: String(fd.get('name') || '').trim() || fallbackName || 'Garden Bed',
    bed_type: bedType, shape, keyhole_preset: keyholePreset,
    length_ft: null, width_ft: null, height_ft: null, diameter_ft: null,
    compost_basket_diameter_ft: null, volume_gal: null, container_count: 1, area_sqft: null,
    sun_exposure: fd.get('sun_exposure') || null,
    orientation: fd.get('orientation') || null,
    has_outside_companions: hasOutside,
    outside_companions_notes: hasOutside ? (String(fd.get('outside_companions_notes') || '').trim() || null) : null,
    soil_baseline_notes: String(fd.get('soil_baseline_notes') || '').trim() || null,
    ...(SHAPE_PARSERS[shape]?.(fd, keyholePreset) || {})
  };
  bed.area_sqft = computeAreaSqFt(bed);
  return bed;
}

export function initBedWizard(ctx) {
  const {
    el, escapeHtml, field, textField, selectField, numField,
    mountView, showToast, loadThumbMap, renderDig811Notice, renderPhotoStrip,
    registerActions, onBedSaved, onDone
  } = ctx;

  const wState = { queue: [], index: 0, returnToDashboard: false, activeBed: null };

  async function saveDraftIfActive() {
    const form = el('bed-wizard-form');
    if (!form || !wState.activeBed) return;
    await updateBed(wState.activeBed.id, readBedForm(form, wState.activeBed.name));
  }

  async function renderCurrent() {
    const bed = wState.queue[wState.index] ? getBed(wState.queue[wState.index]) : null;
    wState.activeBed = bed;
    if (!bed) return onDone();

    const photos = listBedPhotos(bed.id);
    const total = wState.queue.length;
    const stepNum = wState.index + 1;
    const isEditingSingle = wState.returnToDashboard && total === 1;
    const presetOpts = Object.entries(KEYHOLE_PRESETS).map(([value, p]) => ({ value, label: p.label }));

    mountView('wizard', `<section class="card stack-md">
      <div class="stack-sm">
        <div class="button-row spread">
          <h2>${isEditingSingle ? `Edit ${escapeHtml(bed.name)}` : `Set Up Bed ${stepNum} of ${total}`}</h2>
          <span id="wizard-type-pill" class="pill">${escapeHtml(labelForBedType(bed.bed_type))}</span>
        </div>
        ${total > 1 ? `<progress class="progress-track" value="${stepNum}" max="${total}" aria-label="Setup progress"></progress>` : ''}
      </div>
      <form id="bed-wizard-form" class="stack-md">
        ${textField('bed-name', 'name', 'Bed Name', bed.name, { required: true })}
        <div class="grid-2">
          ${selectField('bed-type', 'bed_type', 'Bed Type', BED_TYPES, bed.bed_type)}
          ${selectField('bed-shape', 'shape', 'Footprint Shape', SHAPES, bed.shape)}
        </div>
        ${renderDig811Notice(bed.bed_type, true)}
        <div id="dims-rectangular" class="grid-3">
          ${numField('rect-length', 'rect_length_ft', 'Length (ft)', bed.length_ft, { placeholder: 'e.g. 8' })}
          ${numField('rect-width', 'rect_width_ft', 'Width (ft)', bed.width_ft, { placeholder: 'e.g. 4' })}
          ${numField('rect-height', 'rect_height_ft', 'Height / Depth (ft)', bed.height_ft, { placeholder: 'e.g. 1.5', labelId: 'rect-height-label' })}
        </div>
        <div id="dims-circular" class="grid-2 hidden">
          ${numField('circ-diam', 'circ_diameter_ft', 'Diameter (ft)', bed.diameter_ft, { placeholder: 'e.g. 6' })}
          ${numField('circ-height', 'circ_height_ft', 'Height / Depth (ft)', bed.height_ft, { placeholder: 'e.g. 2' })}
        </div>
        <div id="dims-keyhole" class="stack-sm hidden">
          ${selectField('kh-preset', 'keyhole_preset', 'Keyhole Preset', presetOpts, bed.keyhole_preset || 'standard_6ft')}
          <div class="grid-3">
            ${numField('kh-diam', 'kh_diameter_ft', 'Outer Diameter (ft)', bed.diameter_ft, { wrapId: 'kh-diam-wrap' })}
            ${numField('kh-len', 'kh_length_ft', 'Length (ft)', bed.length_ft, { wrapId: 'kh-len-wrap' })}
            ${numField('kh-wid', 'kh_width_ft', 'Width (ft)', bed.width_ft, { wrapId: 'kh-wid-wrap' })}
            ${numField('kh-basket', 'kh_basket_ft', 'Compost Basket (ft)', bed.compost_basket_diameter_ft ?? 1.25)}
            ${numField('kh-height', 'kh_height_ft', 'Wall Height (ft)', bed.height_ft)}
          </div>
        </div>
        <div id="dims-container" class="grid-3 hidden">
          ${numField('cont-count', 'container_count', 'Count', bed.container_count ?? 1, { min: '1', max: '200', step: '1' })}
          ${numField('cont-vol', 'volume_gal', 'Volume Each (gal)', bed.volume_gal, { placeholder: 'e.g. 10' })}
          ${numField('cont-diam', 'cont_diameter_ft', 'Diameter (ft, opt.)', bed.diameter_ft)}
        </div>
        <div id="dims-irregular" class="hidden">
          ${numField('irreg-area', 'area_sqft', 'Estimated Growing Area (sq ft)', bed.area_sqft, { placeholder: 'Leave blank to fill later' })}
        </div>
        <div id="area-preview" class="calc-banner">Estimated growing area: pending</div>
        <div class="grid-2">
          ${selectField('bed-sun', 'sun_exposure', 'Sun Exposure', SUN_OPTIONS, bed.sun_exposure)}
          ${selectField('bed-orient', 'orientation', 'Orientation', ORIENTATIONS, bed.orientation)}
        </div>
        <label class="checkbox-card">
          <input type="checkbox" id="bed-has-companions" name="has_outside_companions"${bed.has_outside_companions ? ' checked' : ''} />
          <span><strong>Outside-Footprint Companions</strong><br /><span class="small-note">Track pollinator flowers, perimeter herbs, or adjacent pots around this bed.</span></span>
        </label>
        ${field('bed-comp-notes', 'Outside Companion Notes', `<textarea id="bed-comp-notes" name="outside_companions_notes" placeholder="e.g. Marigolds &amp; borage along south rim">${escapeHtml(bed.outside_companions_notes || '')}</textarea>`, { wrapId: 'companions-notes-wrap', cls: bed.has_outside_companions ? '' : 'hidden' })}
        ${field('bed-soil-notes', 'Soil Mix / Baseline Notes (optional)', `<textarea id="bed-soil-notes" name="soil_baseline_notes" placeholder="e.g. 50/50 compost &amp; topsoil, woodchip mulch">${escapeHtml(bed.soil_baseline_notes || '')}</textarea>`)}
        <div class="stack-sm">
          <div class="button-row spread">
            <h4>Bed Photos (${photos.length})</h4>
            <div class="button-row">
              <label class="btn btn-secondary btn-sm file-btn">Take Photo<input type="file" id="input-camera-photo" accept="image/*" capture="environment" hidden /></label>
              <label class="btn btn-ghost btn-sm file-btn">Upload<input type="file" id="input-gallery-photo" accept="image/*" multiple hidden /></label>
            </div>
          </div>
          <div id="wizard-photo-slot"></div>
        </div>
        <div class="button-row spread">
          <button type="button" data-action="wizard-back" class="btn btn-ghost">${isEditingSingle ? 'Cancel' : (wState.index > 0 ? 'Back' : 'Skip to Dashboard')}</button>
          <button type="submit" class="btn btn-primary">${stepNum < total ? 'Save &amp; Next Bed' : 'Save &amp; Finish'}</button>
        </div>
      </form>
    </section>`);

    const thumbMap = await loadThumbMap(photos.map((p) => p.local_blob_key));
    el('wizard-photo-slot').innerHTML = renderPhotoStrip(photos, thumbMap);
    wireForm(el('bed-wizard-form'), bed);
  }

  function wireForm(form, bed) {
    const [typeSel, shapeSel, khPresetSel, compCheck] = ['bed-type', 'bed-shape', 'kh-preset', 'bed-has-companions'].map(el);

    const applyKeyholePreset = (key) => {
      const p = KEYHOLE_PRESETS[key];
      if (!p || key === 'custom') return;
      el('kh-diam').value = p.diameter_ft ?? '';
      el('kh-len').value = p.length_ft ?? '';
      el('kh-wid').value = p.width_ft ?? '';
      el('kh-basket').value = p.compost_basket_diameter_ft ?? 1.25;
      el('kh-height').value = p.height_ft ?? '';
    };

    const maybeSeedKeyhole = () => {
      if (shapeSel.value === 'keyhole' && !el('kh-diam').value && !el('kh-len').value) applyKeyholePreset(khPresetSel.value);
    };

    const syncFormUI = () => {
      const shape = shapeSel.value;
      for (const s of SHAPES) el(`dims-${s.value}`).classList.toggle('hidden', s.value !== shape);
      el('wizard-type-pill').textContent = labelForBedType(typeSel.value);
      el('dig-811-notice').classList.toggle('hidden', !isDiggingBedType(typeSel.value));
      el('rect-height-label').textContent = typeSel.value === 'walipini' ? 'Pit Depth (ft)' : 'Height / Depth (ft)';
      const khKey = khPresetSel.value;
      el('kh-diam-wrap').classList.toggle('hidden', khKey === 'horseshoe_4x6');
      el('kh-len-wrap').classList.toggle('hidden', khKey !== 'horseshoe_4x6' && khKey !== 'custom');
      el('kh-wid-wrap').classList.toggle('hidden', khKey !== 'horseshoe_4x6' && khKey !== 'custom');
      el('companions-notes-wrap').classList.toggle('hidden', !compCheck.checked);

      const preview = readBedForm(form, bed.name);
      el('area-preview').textContent = preview.area_sqft
        ? `Usable growing area: ~${preview.area_sqft} sq ft (${formatBedSizeLabel(preview)})`
        : 'Size not set yet — leave blank to fill later.';
    };

    typeSel.addEventListener('change', () => { shapeSel.value = defaultShapeForBedType(typeSel.value); maybeSeedKeyhole(); syncFormUI(); });
    shapeSel.addEventListener('change', () => { maybeSeedKeyhole(); syncFormUI(); });
    khPresetSel.addEventListener('change', () => { applyKeyholePreset(khPresetSel.value); syncFormUI(); });
    compCheck.addEventListener('change', syncFormUI);
    form.addEventListener('input', syncFormUI);

    const uploadPhotos = async (input) => {
      const files = [...(input.files || [])];
      input.value = '';
      if (!files.length) return;
      await updateBed(bed.id, readBedForm(form, bed.name));
      let added = 0;
      for (const file of files) {
        try {
          const c = await compressImageFile(file);
          const localBlobKey = `photo_${makeId()}`;
          await savePhotoBlob(localBlobKey, c);
          await addBedPhoto({ bedId: bed.id, localBlobKey, mimeType: c.mimeType, widthPx: c.width, heightPx: c.height, byteSize: c.byteSize });
          added += 1;
        } catch (err) { console.error(err); showToast('Could not process one photo.'); }
      }
      if (added) showToast(`Saved ${added} EXIF-stripped photo${added > 1 ? 's' : ''}.`);
      await renderCurrent();
    };

    for (const inputId of ['input-camera-photo', 'input-gallery-photo']) {
      el(inputId).addEventListener('change', (e) => uploadPhotos(e.currentTarget));
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await updateBed(bed.id, readBedForm(form, bed.name));
      onBedSaved(bed.id);
      if (wState.index + 1 < wState.queue.length) {
        wState.index += 1;
        await renderCurrent();
      } else {
        wState.activeBed = null;
        showToast('Bed saved locally.');
        await onDone();
      }
    });

    syncFormUI();
  }

  registerActions({
    'wizard-back': async () => {
      if (wState.returnToDashboard || wState.index === 0) {
        wState.activeBed = null;
        await onDone();
      } else {
        wState.index -= 1;
        await renderCurrent();
      }
    }
  });

  return {
    openWizard: async (queue, returnToDashboard = false) => {
      wState.queue = queue;
      wState.index = 0;
      wState.returnToDashboard = returnToDashboard;
      await renderCurrent();
    },
    renderCurrent,
    saveDraftIfActive
  };
}
