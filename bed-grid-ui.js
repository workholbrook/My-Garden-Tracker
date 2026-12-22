// My Garden Tracking v0.2.1 — Zoomed 0.5-Inch Bed Grid Overlay (MGT-24, David Peck Ref)
import {
  getBed, listBedPlantings, addBedPlantingsBatch, updateBedPlanting
} from './db.js?v=0.2.1';
import {
  snapToStep, getBedFootprintIn, isPointInsideBed, getBedOutlineSvg
} from './bed-utils.js?v=0.2.1';
import { PLANT_SPECIES, getPlantById } from './plant-data.js?v=0.2.1';

const BED_SNAP_IN = 0.5;
const RING_IN = 12;
const MAX_ROW_PLANTS = 24;

function svgPointFromEvent(svg, evt) {
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX;
  pt.y = evt.clientY;
  const ctm = svg.getScreenCTM();
  return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
}

function resolvePlantCoords(p, fp) {
  if (p.x_in !== null && p.x_in !== undefined && p.y_in !== null && p.y_in !== undefined) {
    return { x: Number(p.x_in), y: Number(p.y_in) };
  }
  const m = String(p.spot_label || '').match(/^([A-Z])(\d+)$/i);
  if (m) {
    const row = m[1].toUpperCase().charCodeAt(0) - 65;
    const col = Math.max(0, parseInt(m[2], 10) - 1);
    return {
      x: Math.min(fp.wIn - 6, col * 12 + 6),
      y: Math.min(fp.hIn - 6, row * 12 + 6)
    };
  }
  return { x: fp.wIn / 2, y: fp.hIn / 2 };
}

function buildRowPoints(bed, start, end, spacingIn) {
  const step = Math.max(2, Number(spacingIn) || 6);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const count = Math.min(MAX_ROW_PLANTS, Math.max(1, Math.floor(dist / step) + 1));
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0 : i / (count - 1);
    const x = snapToStep(start.x + dx * t, BED_SNAP_IN);
    const y = snapToStep(start.y + dy * t, BED_SNAP_IN);
    const hit = isPointInsideBed(bed, x, y, { allowOutsideRing: true, ringIn: RING_IN });
    if (hit.valid) pts.push({ x, y, zone: hit.zone });
  }
  return pts;
}

export function initBedGridUI(ctx) {
  const { el, escapeHtml, renderOptions, showToast, registerActions, openAddPlantModal, openPlantDetailModal, onBedChanged } = ctx;

  const bState = {
    bedId: null,
    mode: 'place', // 'place' | 'row' | 'move'
    rowSpeciesId: 'carrot',
    zoom: 1,
    panX: 0,
    panY: 0,
    drag: null
  };

  function getOverlayBounds(bed, fp) {
    const pad = bed.has_outside_companions ? RING_IN + 4 : 6;
    const fullW = fp.wIn + pad * 2;
    const fullH = fp.hIn + pad * 2;
    const vw = fullW / bState.zoom;
    const vh = fullH / bState.zoom;
    const minX = -pad;
    const minY = -pad;
    const maxX = Math.max(minX, minX + fullW - vw);
    const maxY = Math.max(minY, minY + fullH - vh);
    bState.panX = Math.max(minX, Math.min(maxX, bState.panX));
    bState.panY = Math.max(minY, Math.min(maxY, bState.panY));
    return { x: +bState.panX.toFixed(2), y: +bState.panY.toFixed(2), w: +vw.toFixed(2), h: +vh.toFixed(2), pad, fullW, fullH };
  }

  function renderOverlay() {
    if (!bState.bedId) return;
    const bed = getBed(bState.bedId);
    if (!bed) return closeOverlay();

    const fp = getBedFootprintIn(bed);
    const plantings = listBedPlantings(bed.id);
    const active = plantings.filter((p) => p.status === 'active');
    const ended = plantings.filter((p) => p.status !== 'active');
    const usedFu = active.reduce((sum, p) => {
      const sp = getPlantById(p.plant_id);
      return sum + (sp?.geometry?.footprint_fu || 0.5) * (Number(p.quantity) || 1);
    }, 0);
    const capacity = Number(bed.area_sqft) || +((fp.wIn * fp.hIn) / 144).toFixed(1);
    const crowdPct = capacity > 0 ? Math.min(100, Math.round((usedFu / capacity) * 100)) : 0;
    const vb = getOverlayBounds(bed, fp);

    const ringSvg = bed.has_outside_companions
      ? (fp.isRound
          ? `<circle class="bed-ring-zone" cx="${fp.wIn / 2}" cy="${fp.hIn / 2}" r="${fp.wIn / 2 + RING_IN}" />`
          : `<rect class="bed-ring-zone" x="${-RING_IN}" y="${-RING_IN}" width="${fp.wIn + RING_IN * 2}" height="${fp.hIn + RING_IN * 2}" rx="4" />`)
      : '';

    const plantsSvg = active.map((p) => {
      const sp = getPlantById(p.plant_id);
      const pos = resolvePlantCoords(p, fp);
      const r = Math.max(1.5, (sp?.geometry?.spacing_in || 6) / 2);
      const label = sp?.short_label || p.variety_name || 'Plant';
      const fontSz = Math.max(2.1, Math.min(4.2, r * 0.45));
      return `<g class="plant-node" data-plant-node="${escapeHtml(p.id)}" transform="translate(${pos.x} ${pos.y})">
        <circle class="plant-footprint" cx="0" cy="0" r="${r}" />
        <circle class="plant-center" cx="0" cy="0" r="${Math.min(1.4, r * 0.28)}" />
        <text class="plant-label" x="0" y="${-(r * 0.15)}" font-size="${fontSz}" text-anchor="middle">${escapeHtml(label)}</text>
      </g>`;
    }).join('');

    const speciesOpts = PLANT_SPECIES.map((s) => ({ value: s.id, label: `${s.short_label} (${s.geometry.spacing_in}")` }));
    const rowControls = bState.mode === 'row'
      ? `<div class="bed-row-bar">
          <label class="small-note" for="bed-row-species">Row Crop:</label>
          <select id="bed-row-species" name="row_species">${renderOptions(speciesOpts, bState.rowSpeciesId)}</select>
          <span class="small-note">Drag start &rarr; end to auto-space</span>
        </div>`
      : '';

    const endedHtml = ended.length
      ? `<div class="stack-xs"><strong>Ended / Historical (${ended.length})</strong><div class="pill-row">${ended.map((p) => {
          const sp = getPlantById(p.plant_id);
          return `<button type="button" class="pill pill-btn" data-action="open-plant-modal" data-bed-id="${escapeHtml(bed.id)}" data-planting-id="${escapeHtml(p.id)}">${escapeHtml(sp?.short_label || p.variety_name || 'Plant')} (${escapeHtml(p.status.replace('_', ' '))})</button>`;
        }).join('')}</div></div>`
      : '';

    el('bed-grid-modal-title').textContent = `${bed.name} — 0.5" Precision Grid`;
    el('bed-grid-modal-sub').textContent = `${+(fp.wIn / 12).toFixed(2)}' × ${+(fp.hIn / 12).toFixed(2)}' (${fp.shape}) • Minor 0.5" / Major 6" & 12"`;
    el('bed-grid-modal-body').innerHTML = `
      <div class="stack-sm">
        <div class="button-row spread">
          <span class="small-note"><strong>Crowding:</strong> ${usedFu.toFixed(1)} / ${capacity.toFixed(1)} FU (${crowdPct}%)</span>
          <span class="pill ${crowdPct > 90 ? 'pill-companion' : 'pill-green'}">${crowdPct > 90 ? 'Warning: Crowded' : 'Healthy Space'}</span>
        </div>
        <progress class="progress-track" value="${Math.min(usedFu, capacity)}" max="${capacity}" aria-label="Bed crowding"></progress>
      </div>

      <div class="button-row spread yard-toolbar">
        <div class="segmented-group" role="group" aria-label="Bed grid mode">
          <button type="button" class="btn btn-sm ${bState.mode === 'place' ? 'btn-primary' : 'btn-ghost'}" data-action="bed-grid-mode" data-mode="place">Tap to Plant</button>
          <button type="button" class="btn btn-sm ${bState.mode === 'row' ? 'btn-primary' : 'btn-ghost'}" data-action="bed-grid-mode" data-mode="row">Quick Row</button>
          <button type="button" class="btn btn-sm ${bState.mode === 'move' ? 'btn-primary' : 'btn-ghost'}" data-action="bed-grid-mode" data-mode="move">Move / Pan</button>
        </div>
        <div class="button-row">
          <button type="button" class="btn btn-ghost btn-sm" data-action="bed-grid-zoom" data-dir="out" aria-label="Zoom out">&minus;</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="bed-grid-zoom" data-dir="fit">Fit</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="bed-grid-zoom" data-dir="in" aria-label="Zoom in">+</button>
        </div>
      </div>

      ${rowControls}

      <div class="svg-stage-frame bed-overlay-stage">
        <svg id="bed-svg" class="grid-svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Zoomed 0.5-inch garden bed grid">
          <defs>
            <pattern id="bed-pat-half" width="0.5" height="0.5" patternUnits="userSpaceOnUse">
              <path class="grid-line-micro" d="M 0.5 0 L 0 0 0 0.5" fill="none" />
            </pattern>
            <pattern id="bed-pat-6in" width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="url(#bed-pat-half)" />
              <path class="grid-line-mid" d="M 6 0 L 0 0 0 6" fill="none" />
            </pattern>
            <pattern id="bed-pat-12in" width="12" height="12" patternUnits="userSpaceOnUse">
              <rect width="12" height="12" fill="url(#bed-pat-6in)" />
              <path class="grid-line-major" d="M 12 0 L 0 0 0 12" fill="none" />
            </pattern>
          </defs>
          ${ringSvg}
          ${getBedOutlineSvg(fp, { cls: 'bed-soil-fill', cutoutCls: 'bed-cutout-mask' })}
          <rect class="bed-grid-overlay" x="${-vb.pad}" y="${-vb.pad}" width="${vb.fullW}" height="${vb.fullH}" fill="url(#bed-pat-12in)" />
          ${getBedOutlineSvg(fp, { cls: 'bed-outline-stroke', cutoutCls: 'bed-cutout-mask' })}
          <g id="bed-plants-layer">${plantsSvg}</g>
          <g id="bed-row-preview"></g>
        </svg>
      </div>

      <p id="bed-coord-readout" class="small-note">${bed.has_outside_companions ? 'Tip: Dashed 12" perimeter accepts outside-footprint companions. Tap any plant circle for details.' : 'Tip: Tap any valid 0.5" spot to plant, or tap an existing plant circle for details.'}</p>
      ${endedHtml}`;

    el('bed-grid-modal').classList.remove('hidden');
    el('bed-row-species')?.addEventListener('change', (e) => { bState.rowSpeciesId = e.currentTarget.value; });
    wireBedPointerEvents(bed, fp, vb);
  }

  function wireBedPointerEvents(bed, fp, vb) {
    const svg = el('bed-svg');
    if (!svg) return;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      const nodeEl = e.target.closest('[data-plant-node]');
      const pt = svgPointFromEvent(svg, e);

      if (bState.mode === 'place') {
        if (nodeEl) {
          openPlantDetailModal(bed.id, nodeEl.dataset.plantNode);
          return;
        }
        const x = snapToStep(pt.x, BED_SNAP_IN);
        const y = snapToStep(pt.y, BED_SNAP_IN);
        const hit = isPointInsideBed(bed, x, y, { allowOutsideRing: true, ringIn: RING_IN });
        if (!hit.valid) return showToast(hit.reason);
        openAddPlantModal(bed.id, { x_in: x, y_in: y, zone: hit.zone });
        return;
      }

      if (bState.mode === 'row') {
        const sp = getPlantById(bState.rowSpeciesId) || PLANT_SPECIES[0];
        svg.setPointerCapture(e.pointerId);
        bState.drag = {
          kind: 'row',
          sp,
          start: { x: snapToStep(pt.x, BED_SNAP_IN), y: snapToStep(pt.y, BED_SNAP_IN) },
          end: { x: snapToStep(pt.x, BED_SNAP_IN), y: snapToStep(pt.y, BED_SNAP_IN) }
        };
        return;
      }

      if (bState.mode === 'move' && nodeEl) {
        svg.setPointerCapture(e.pointerId);
        bState.drag = {
          kind: 'move-plant',
          plantingId: nodeEl.dataset.plantNode,
          nodeEl,
          lastValid: null
        };
        return;
      }

      svg.setPointerCapture(e.pointerId);
      bState.drag = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: bState.panX,
        origPanY: bState.panY
      };
    });

    svg.addEventListener('pointermove', (e) => {
      const d = bState.drag;
      if (!d) return;
      if (d.kind === 'pan') {
        const rect = svg.getBoundingClientRect();
        const dx = ((e.clientX - d.startClientX) / Math.max(1, rect.width)) * vb.w;
        const dy = ((e.clientY - d.startClientY) / Math.max(1, rect.height)) * vb.h;
        bState.panX = d.origPanX - dx;
        bState.panY = d.origPanY - dy;
        const nextVb = getOverlayBounds(bed, fp);
        svg.setAttribute('viewBox', `${nextVb.x} ${nextVb.y} ${nextVb.w} ${nextVb.h}`);
        return;
      }

      const pt = svgPointFromEvent(svg, e);
      const x = snapToStep(pt.x, BED_SNAP_IN);
      const y = snapToStep(pt.y, BED_SNAP_IN);
      const readout = el('bed-coord-readout');

      if (d.kind === 'row') {
        d.end = { x, y };
        const pts = buildRowPoints(bed, d.start, d.end, d.sp.geometry.spacing_in);
        const r = Math.max(1.2, (d.sp.geometry.spacing_in || 6) / 2);
        const preview = el('bed-row-preview');
        if (preview) {
          preview.innerHTML = `<line class="row-guide-line" x1="${d.start.x}" y1="${d.start.y}" x2="${d.end.x}" y2="${d.end.y}" />`
            + pts.map((p) => `<circle class="row-preview-dot" cx="${p.x}" cy="${p.y}" r="${r}" />`).join('');
        }
        if (readout) readout.textContent = `Row preview: ${pts.length} ${d.sp.short_label} (${d.sp.geometry.spacing_in}" spacing)`;
        return;
      }

      if (d.kind === 'move-plant') {
        const hit = isPointInsideBed(bed, x, y, { allowOutsideRing: true, ringIn: RING_IN });
        if (hit.valid) {
          d.lastValid = { x, y, zone: hit.zone };
          d.nodeEl.setAttribute('transform', `translate(${x} ${y})`);
          if (readout) readout.textContent = `Move plant to ${x.toFixed(1)}" × ${y.toFixed(1)}"`;
        } else if (readout) {
          readout.textContent = `Blocked: ${hit.reason}`;
        }
      }
    });

    const finishDrag = async (e) => {
      const d = bState.drag;
      if (!d) return;
      bState.drag = null;
      try { svg.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }

      if (d.kind === 'row') {
        const pts = buildRowPoints(bed, d.start, d.end, d.sp.geometry.spacing_in);
        if (!pts.length) { showToast('No valid plantable points in that row.'); return renderOverlay(); }
        const today = new Date().toISOString().slice(0, 10);
        await addBedPlantingsBatch(pts.map((p) => ({
          bed_id: bed.id,
          plant_id: d.sp.id,
          quantity: 1,
          planting_method: d.sp.cultivation?.propagation_methods?.[0] || 'direct_sow',
          spot_label: p.zone === 'ring' ? `Rim (${p.x.toFixed(1)}", ${p.y.toFixed(1)}")` : `${p.x.toFixed(1)}", ${p.y.toFixed(1)}"`,
          x_in: p.x,
          y_in: p.y,
          planted_at: today
        })));
        showToast(`Planted row of ${pts.length} ${d.sp.short_label}.`);
        renderOverlay();
        onBedChanged(bed.id);
        return;
      }

      if (d.kind === 'move-plant' && d.lastValid) {
        const { x, y, zone } = d.lastValid;
        const label = zone === 'ring' ? `Rim (${x.toFixed(1)}", ${y.toFixed(1)}")` : `${x.toFixed(1)}", ${y.toFixed(1)}"`;
        await updateBedPlanting(d.plantingId, { x_in: x, y_in: y, spot_label: label });
        showToast(`Moved plant to ${label}.`);
        renderOverlay();
        onBedChanged(bed.id);
      }
    };

    svg.addEventListener('pointerup', finishDrag);
    svg.addEventListener('pointercancel', finishDrag);
  }

  function openBedGrid(bedId) {
    const bed = getBed(bedId);
    if (!bed) return;
    bState.bedId = bedId;
    bState.zoom = 1;
    bState.panX = -16;
    bState.panY = -16;
    renderOverlay();
  }

  function closeOverlay() {
    bState.bedId = null;
    bState.drag = null;
    el('bed-grid-modal')?.classList.add('hidden');
  }

  registerActions({
    'open-bed-grid': (btn) => openBedGrid(btn.dataset.bedId),
    'close-bed-grid': () => closeOverlay(),
    'bed-grid-mode': (btn) => { bState.mode = btn.dataset.mode || 'place'; renderOverlay(); },
    'bed-grid-zoom': (btn) => {
      const dir = btn.dataset.dir;
      if (dir === 'fit') { bState.zoom = 1; bState.panX = -16; bState.panY = -16; }
      else bState.zoom = Math.max(0.8, Math.min(4.0, +(bState.zoom * (dir === 'in' ? 1.35 : 0.74)).toFixed(2)));
      renderOverlay();
    }
  });

  return {
    openBedGrid,
    closeBedGrid: closeOverlay,
    refreshIfOpen: (bedId) => { if (bState.bedId && (!bedId || bState.bedId === bedId)) renderOverlay(); }
  };
}
