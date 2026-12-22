// My Garden Tracking v0.2.0 (2B) — Zoomed-In Bed Grid & Plant Detail Modal (DI Module)
import { makeId, getBed, listBedPlantings, addBedPlanting, updateBedPlanting, softDeleteBedPlanting } from './db.js';
import { PLANT_SPECIES, getPlantById, getRelationshipsForPlant } from './plant-data.js';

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

function getGridDims(bed) {
  if (bed.shape === 'rectangular' && bed.length_ft && bed.width_ft) {
    return { cols: Math.max(2, Math.min(12, Math.round(bed.length_ft))), rows: Math.max(2, Math.min(8, Math.round(bed.width_ft))) };
  }
  if (bed.shape === 'circular' && bed.diameter_ft) {
    const d = Math.max(2, Math.min(10, Math.round(bed.diameter_ft)));
    return { cols: d, rows: d };
  }
  if (bed.shape === 'keyhole') {
    const d = bed.diameter_ft ? Math.max(4, Math.min(10, Math.round(bed.diameter_ft))) : 6;
    return { cols: d, rows: bed.width_ft ? Math.max(4, Math.min(8, Math.round(bed.width_ft))) : d };
  }
  if (bed.shape === 'container') {
    const cnt = Math.max(1, parseInt(bed.container_count || 1, 10) || 1);
    const cols = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(cnt))));
    return { cols, rows: Math.max(1, Math.ceil(cnt / cols)) };
  }
  const area = Number(bed.area_sqft) || 16;
  const cols = Math.max(2, Math.min(10, Math.ceil(Math.sqrt(area))));
  return { cols, rows: Math.max(2, Math.min(8, Math.ceil(area / cols))) };
}

function cellCoord(col, row) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return `${letters[row] || row + 1}${col + 1}`;
}

export function initPlantingsUI(ctx) {
  const { el, escapeHtml, renderOptions, showToast, registerActions, mountView, onChanged } = ctx;
  const pState = { activeBedId: null, selectedCell: null, activePlantingId: null };

  function getActivePlantings(bedId) {
    return listBedPlantings(bedId).filter((p) => p.status === 'active');
  }

  function renderBedGrid(bed) {
    pState.activeBedId = bed.id;
    const { cols, rows } = getGridDims(bed);
    const plantings = listBedPlantings(bed.id);
    const active = plantings.filter((p) => p.status === 'active');
    const bySpot = new Map();
    for (const p of active) {
      if (p.spot_label) bySpot.set(p.spot_label, p);
    }

    const totalCells = cols * rows;
    const usedFu = active.reduce((sum, p) => {
      const sp = getPlantById(p.plant_id);
      return sum + (sp?.geometry?.footprint_fu || 0.5) * (Number(p.quantity) || 1);
    }, 0);
    const capacity = Number(bed.area_sqft) || totalCells;
    const crowdPct = capacity > 0 ? Math.min(100, Math.round((usedFu / capacity) * 100)) : 0;

    const cellsHtml = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const spot = cellCoord(c, r);
        const occupant = bySpot.get(spot);
        if (occupant) {
          const sp = getPlantById(occupant.plant_id);
          const label = sp?.short_label || occupant.variety_name || 'Plant';
          const fam = sp?.botanical_family || 'Custom';
          cellsHtml.push(
            `<button type="button" class="grid-cell occupied" data-action="open-plant-modal" data-bed-id="${escapeHtml(bed.id)}" data-planting-id="${escapeHtml(occupant.id)}" data-spot="${spot}" aria-label="Cell ${spot}: ${escapeHtml(label)}">`
            + `<span class="cell-coord">${spot}</span>`
            + `<span class="cell-crop">${escapeHtml(label)}</span>`
            + `<span class="cell-meta">${escapeHtml(fam.slice(0, 5))}${occupant.quantity > 1 ? ` &times;${occupant.quantity}` : ''}</span>`
            + `</button>`
          );
        } else {
          cellsHtml.push(
            `<button type="button" class="grid-cell empty" data-action="pick-grid-cell" data-bed-id="${escapeHtml(bed.id)}" data-spot="${spot}" aria-label="Empty cell ${spot}">`
            + `<span class="cell-coord">${spot}</span>`
            + `<span class="cell-plus">+</span>`
            + `</button>`
          );
        }
      }
    }

    const ended = plantings.filter((p) => p.status !== 'active');
    const endedHtml = ended.length
      ? `<div class="stack-sm"><h4>Ended / Historical Plantings (${ended.length})</h4><div class="pill-row">${ended.map((p) => {
          const sp = getPlantById(p.plant_id);
          return `<button type="button" class="pill pill-btn" data-action="open-plant-modal" data-bed-id="${escapeHtml(bed.id)}" data-planting-id="${escapeHtml(p.id)}">${escapeHtml(sp?.short_label || p.variety_name || 'Plant')} (${escapeHtml(p.status.replace('_', ' '))})</button>`;
        }).join('')}</div></div>`
      : '';

    mountView('bed-grid', `<section class="card stack-md">
      <div class="button-row spread">
        <div>
          <h2>${escapeHtml(bed.name)} — Bed Grid</h2>
          <p class="muted-text">${cols} &times; ${rows} grid (1 sq ft cells) &bull; Tap a cell to plant, tap a plant for details.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="close-bed-grid">Back</button>
      </div>
      <div class="stack-sm">
        <div class="button-row spread">
          <span class="small-note"><strong>Crowding Estimate:</strong> ${usedFu.toFixed(1)} / ${capacity.toFixed(1)} FU (${crowdPct}%)</span>
          <span class="pill ${crowdPct > 90 ? 'pill-companion' : 'pill-green'}">${crowdPct > 90 ? 'Crowded' : 'Healthy Space'}</span>
        </div>
        <progress class="progress-track" value="${Math.min(usedFu, capacity)}" max="${capacity}" aria-label="Bed crowding"></progress>
      </div>
      <div class="bed-grid-wrap">
        <div class="bed-grid" data-cols="${cols}">${cellsHtml.join('')}</div>
      </div>
      ${endedHtml}
    </section>`, { showBar: true, showAddBed: false });
  }

  function openAddPlantModal(bedId, spot) {
    pState.activeBedId = bedId;
    pState.selectedCell = spot;
    pState.activePlantingId = null;
    const speciesOpts = PLANT_SPECIES.map((s) => ({ value: s.id, label: `${s.common_name} (${s.botanical_family})` }));
    const today = new Date().toISOString().slice(0, 10);

    el('plant-modal-title').textContent = `Plant in Cell ${spot}`;
    el('plant-modal-body').innerHTML = `
      <form id="add-planting-form" class="stack-md">
        <div class="field-group">
          <label for="plant-species-select">Plant Species</label>
          <select id="plant-species-select" name="plant_id">${renderOptions(speciesOpts, 'tomato')}</select>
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
          <textarea id="plant-notes" name="notes" placeholder="e.g. Inoculated seeds, north trellis edge"></textarea>
        </div>
        <div class="button-row spread">
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" data-modal="plant-modal">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Place in ${escapeHtml(spot)}</button>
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
        spot_label: spot,
        planted_at: String(fd.get('planted_at') || today).trim(),
        notes: String(fd.get('notes') || '').trim() || null
      });
      el('plant-modal').classList.add('hidden');
      showToast(`Planted in cell ${spot}.`);
      const bed = getBed(bedId);
      if (bed) renderBedGrid(bed);
      onChanged();
    });
  }

  function openPlantDetailModal(bedId, plantingId) {
    const planting = listBedPlantings(bedId).find((p) => p.id === plantingId);
    if (!planting) return;
    pState.activeBedId = bedId;
    pState.activePlantingId = plantingId;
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

    const title = sp ? `${sp.common_name}${planting.variety_name ? ` — ${planting.variety_name}` : ''}` : (planting.variety_name || 'Plant');
    el('plant-modal-title').textContent = title;
    el('plant-modal-body').innerHTML = `
      <div class="stack-md">
        <div class="pill-row">
          <span class="pill">Cell ${escapeHtml(planting.spot_label || '—')}</span>
          ${sp ? `<span class="pill">${escapeHtml(sp.botanical_family)}</span>` : ''}
          ${sp ? `<span class="pill">Canopy ${escapeHtml(sp.geometry.canopy_stratum)} / Root ${escapeHtml(sp.soil_ecology.root_depth_class)}</span>` : ''}
          ${sp ? `<span class="pill">${escapeHtml(sp.geometry.footprint_fu)} FU ea</span>` : ''}
        </div>
        ${sp ? `<p class="muted-text"><em>${escapeHtml(sp.scientific_name)}</em> &bull; Spacing ${sp.geometry.spacing_in} in &bull; pH ${sp.soil_ecology.ph_range[0]}–${sp.soil_ecology.ph_range[1]} &bull; Culinary ${sp.phenology.days_to_culinary[0]}–${sp.phenology.days_to_culinary[1]} days</p>` : ''}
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
      const bed = getBed(bedId);
      if (bed) renderBedGrid(bed);
      onChanged();
    });
  }

  registerActions({
    'open-bed-grid': (btn) => {
      const bed = getBed(btn.dataset.bedId);
      if (bed) renderBedGrid(bed);
    },
    'close-bed-grid': () => onChanged(true),
    'pick-grid-cell': (btn) => openAddPlantModal(btn.dataset.bedId, btn.dataset.spot),
    'open-plant-modal': (btn) => openPlantDetailModal(btn.dataset.bedId, btn.dataset.plantingId),
    'delete-planting': async (btn) => {
      if (!confirm('Remove this plant from the bed grid?')) return;
      await softDeleteBedPlanting(btn.dataset.plantingId);
      el('plant-modal').classList.add('hidden');
      showToast('Plant removed.');
      const bed = getBed(btn.dataset.bedId);
      if (bed) renderBedGrid(bed);
      onChanged();
    }
  });

  return {
    renderBedGrid,
    getActivePlantings,
    renderBedPlantPills: (bedId) => {
      const active = getActivePlantings(bedId);
      if (!active.length) return '';
      return `<div class="pill-row">${active.map((p) => {
        const sp = getPlantById(p.plant_id);
        return `<button type="button" class="pill pill-green pill-btn" data-action="open-plant-modal" data-bed-id="${escapeHtml(bedId)}" data-planting-id="${escapeHtml(p.id)}">${escapeHtml(sp?.short_label || p.variety_name || 'Plant')} (${escapeHtml(p.spot_label || '—')})</button>`;
      }).join('')}</div>`;
    }
  };
}
