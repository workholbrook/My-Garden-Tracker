// My Garden Tracking v0.2.1 — Plant Placement & Detail Modal (DI Module)
import {
  makeId, listBedPlantings, addBedPlanting, updateBedPlanting, softDeleteBedPlanting
} from './db.js?v=0.2.1';
import { PLANT_SPECIES, getPlantById, getRelationshipsForPlant } from './plant-data.js?v=0.2.1';

const METHOD_OPTIONS = [
  ['transplant', 'Transplant'],
  ['direct_sow', 'Direct Sown'],
  ['overwintered', 'Overwintered'],
  ['volunteer', 'Volunteer']
].map(([value, label]) => ({ value, label }));

const STATUS_OPTIONS = [
  ['active', 'Active'],
  ['harvested_out', 'Harvested Out'],
  ['seed_saved', 'Seed Saved'],
  ['chop_and_drop', 'Chop & Drop'],
  ['winter_killed', 'Winter Killed'],
  ['removed', 'Removed']
].map(([value, label]) => ({ value, label }));

export function initPlantingsUI(ctx) {
  const { el, escapeHtml, renderOptions, showToast, registerActions, onChanged } = ctx;

  const getActivePlantings = (bedId) => listBedPlantings(bedId).filter((p) => p.status === 'active');

  function formatSpotLabel(xIn, yIn, zone = 'bed') {
    const base = `${Number(xIn).toFixed(1)}", ${Number(yIn).toFixed(1)}"`;
    return zone === 'ring' ? `Rim (${base})` : base;
  }

  function openAddPlantModal(bedId, { x_in = null, y_in = null, spot_label = null, zone = 'bed', defaultPlantId = 'tomato' } = {}) {
    const label = spot_label || (x_in !== null && y_in !== null ? formatSpotLabel(x_in, y_in, zone) : 'Bed');
    const speciesOpts = PLANT_SPECIES.map((s) => ({
      value: s.id,
      label: `${s.common_name} (${s.geometry.spacing_in}" • ${s.botanical_family})`
    }));
    const today = new Date().toISOString().slice(0, 10);

    el('plant-modal-title').textContent = `Plant at ${label}`;
    el('plant-modal-body').innerHTML = `
      <form id="add-planting-form" class="stack-md">
        <div class="field-group">
          <label for="plant-species-select">Plant Species</label>
          <select id="plant-species-select" name="plant_id">${renderOptions(speciesOpts, defaultPlantId)}</select>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="plant-variety">Variety (optional)</label>
            <input type="text" id="plant-variety" name="variety_name" maxlength="60" placeholder="e.g. Sungold" />
          </div>
          <div class="field-group">
            <label for="plant-qty">Quantity</label>
            <input type="number" id="plant-qty" name="quantity" min="1" max="50" value="1" required />
          </div>
        </div>
        <div class="grid-2">
          <div class="field-group">
            <label for="plant-method">Planting Method</label>
            <select id="plant-method" name="planting_method">${renderOptions(METHOD_OPTIONS, 'transplant')}</select>
          </div>
          <div class="field-group">
            <label for="plant-date">Planted Date</label>
            <input type="text" id="plant-date" name="planted_at" maxlength="10" value="${today}" placeholder="YYYY-MM-DD" required />
          </div>
        </div>
        <div class="field-group">
          <label for="plant-notes">Notes (optional)</label>
          <textarea id="plant-notes" name="notes" placeholder="e.g. North trellis edge, inoculated seeds"></textarea>
        </div>
        <div class="button-row spread">
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" data-modal="plant-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Planting</button>
        </div>
      </form>`;

    el('plant-modal').classList.remove('hidden');
    el('add-planting-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      await addBedPlanting({
        id: makeId(),
        bed_id: bedId,
        plant_id: String(fd.get('plant_id')),
        variety_name: String(fd.get('variety_name') || '').trim() || null,
        quantity: Math.max(1, parseInt(fd.get('quantity'), 10) || 1),
        planting_method: String(fd.get('planting_method') || 'transplant'),
        spot_label: label,
        x_in,
        y_in,
        planted_at: String(fd.get('planted_at') || today).trim(),
        notes: String(fd.get('notes') || '').trim() || null
      });
      el('plant-modal').classList.add('hidden');
      showToast(`Planted at ${label}.`);
      onChanged(bedId);
    });
  }

  function openPlantDetailModal(bedId, plantingId) {
    const planting = listBedPlantings(bedId).find((p) => p.id === plantingId);
    if (!planting) return;
    const sp = getPlantById(planting.plant_id);
    const rels = getRelationshipsForPlant(planting.plant_id);
    const synHtml = rels.filter((r) => r.type === 'synergy').map((r) => {
      const other = getPlantById(r.plant_a === planting.plant_id ? r.plant_b : r.plant_a);
      return `<span class="pill pill-green">+ ${escapeHtml(other?.short_label || '')}</span>`;
    }).join('');
    const clashHtml = rels.filter((r) => r.type === 'clash').map((r) => {
      const other = getPlantById(r.plant_a === planting.plant_id ? r.plant_b : r.plant_a);
      return `<span class="pill pill-companion">! ${escapeHtml(other?.short_label || '')}</span>`;
    }).join('');

    const posText = planting.x_in != null && planting.y_in != null
      ? `${Number(planting.x_in).toFixed(1)}" × ${Number(planting.y_in).toFixed(1)}"`
      : (planting.spot_label || '—');
    const title = sp
      ? `${sp.common_name}${planting.variety_name ? ` — ${planting.variety_name}` : ''}`
      : (planting.variety_name || 'Plant');

    el('plant-modal-title').textContent = title;
    el('plant-modal-body').innerHTML = `
      <div class="stack-md">
        <div class="pill-row">
          <span class="pill">Pos: ${escapeHtml(posText)}</span>
          ${sp ? `<span class="pill">${escapeHtml(sp.botanical_family)}</span>` : ''}
          ${sp ? `<span class="pill">Canopy ${escapeHtml(sp.geometry.canopy_stratum)} / Root ${escapeHtml(sp.soil_ecology.root_depth_class)}</span>` : ''}
          ${sp ? `<span class="pill">${escapeHtml(sp.geometry.footprint_fu)} FU ea</span>` : ''}
        </div>
        ${sp ? `<p class="muted-text"><em>${escapeHtml(sp.scientific_name)}</em> &bull; Spacing ${sp.geometry.spacing_in}" &bull; pH ${sp.soil_ecology.ph_range[0]}–${sp.soil_ecology.ph_range[1]} &bull; Culinary ${sp.phenology.days_to_culinary[0]}–${sp.phenology.days_to_culinary[1]} days</p>` : ''}
        ${sp?.cultivation?.safety_flags?.length ? `<div class="safety-box"><strong>Safety / Care Note:</strong> ${escapeHtml(sp.cultivation.safety_flags.join(', ').replace(/_/g, ' '))}</div>` : ''}
        ${(synHtml || clashHtml) ? `<div class="stack-sm"><strong>Companion Relationships</strong><div class="pill-row">${synHtml}${clashHtml}</div></div>` : ''}
        <form id="edit-planting-form" class="stack-md">
          <div class="grid-2">
            <div class="field-group">
              <label for="edit-plant-qty">Quantity</label>
              <input type="number" id="edit-plant-qty" name="quantity" min="1" max="50" value="${escapeHtml(planting.quantity)}" required />
            </div>
            <div class="field-group">
              <label for="edit-plant-status">Status</label>
              <select id="edit-plant-status" name="status">${renderOptions(STATUS_OPTIONS, planting.status)}</select>
            </div>
          </div>
          <div class="field-group">
            <label for="edit-plant-notes">Notes</label>
            <textarea id="edit-plant-notes" name="notes">${escapeHtml(planting.notes || '')}</textarea>
          </div>
          <div class="button-row spread">
            <button type="button" class="btn btn-danger btn-sm" data-action="delete-planting" data-bed-id="${escapeHtml(bedId)}" data-planting-id="${escapeHtml(plantingId)}">Remove</button>
            <button type="submit" class="btn btn-primary btn-sm">Save Changes</button>
          </div>
        </form>
      </div>`;

    el('plant-modal').classList.remove('hidden');
    el('edit-planting-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      await updateBedPlanting(plantingId, {
        quantity: Math.max(1, parseInt(fd.get('quantity'), 10) || 1),
        status: String(fd.get('status') || 'active'),
        notes: String(fd.get('notes') || '').trim() || null
      });
      el('plant-modal').classList.add('hidden');
      showToast('Plant updated.');
      onChanged(bedId);
    });
  }

  registerActions({
    'open-plant-modal': (btn) => openPlantDetailModal(btn.dataset.bedId, btn.dataset.plantingId),
    'delete-planting': async (btn) => {
      if (!confirm('Remove this plant from the bed?')) return;
      await softDeleteBedPlanting(btn.dataset.plantingId);
      el('plant-modal').classList.add('hidden');
      showToast('Plant removed.');
      onChanged(btn.dataset.bedId);
    }
  });

  return {
    getActivePlantings,
    openAddPlantModal,
    openPlantDetailModal,
    renderBedPlantPills: (bedId) => {
      const active = getActivePlantings(bedId);
      if (!active.length) return '';
      return `<div class="pill-row">${active.map((p) => {
        const sp = getPlantById(p.plant_id);
        const tag = p.spot_label || (p.x_in != null ? `${Number(p.x_in).toFixed(0)}"` : '—');
        return `<button type="button" class="pill pill-green pill-btn" data-action="open-plant-modal" data-bed-id="${escapeHtml(bedId)}" data-planting-id="${escapeHtml(p.id)}">${escapeHtml(sp?.short_label || p.variety_name || 'Plant')} (${escapeHtml(tag)})</button>`;
      }).join('')}</div>`;
    }
  };
}
