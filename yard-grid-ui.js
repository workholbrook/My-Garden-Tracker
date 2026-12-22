// My Garden Tracking v0.2.1 — Total Garden 3-Inch Snap Grid (MGT-23, David Peck Ref)
import {
  listBeds, getBed, getYardLayout, saveYardLayout, updateBedSpatial
} from './db.js?v=0.2.1';
import {
  snapToStep, computeAreaSqFt, getBedFootprintIn, getBedOutlineSvg
} from './bed-utils.js?v=0.2.1';

const SNAP_IN = 3;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 3.0;

function svgPointFromEvent(svg, evt) {
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX;
  pt.y = evt.clientY;
  const ctm = svg.getScreenCTM();
  return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

export function initYardGridUI(ctx) {
  const { el, escapeHtml, mountView, showToast, registerActions, openBedGrid, onBackToDashboard } = ctx;

  const yState = {
    mode: 'inspect', // 'inspect' | 'edit'
    cleanPreview: false,
    selectedBedId: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    drag: null
  };

  function getViewBox(layout) {
    const w = Number(layout.yard_width_in) || 480;
    const h = Number(layout.yard_height_in) || 360;
    const vw = w / yState.zoom;
    const vh = h / yState.zoom;
    yState.panX = clamp(yState.panX, -vw * 0.25, Math.max(0, w - vw * 0.75));
    yState.panY = clamp(yState.panY, -vh * 0.25, Math.max(0, h - vh * 0.75));
    return { x: +yState.panX.toFixed(1), y: +yState.panY.toFixed(1), w: +vw.toFixed(1), h: +vh.toFixed(1), yardW: w, yardH: h };
  }

  function renderBedGroupSvg(bed, isSelected, hitR) {
    const fp = getBedFootprintIn(bed);
    const x = Number.isFinite(Number(bed.x_in)) ? Number(bed.x_in) : 24;
    const y = Number.isFinite(Number(bed.y_in)) ? Number(bed.y_in) : 24;
    const rot = Number(bed.rotation_deg) || 0;
    const cx = fp.wIn / 2;
    const cy = fp.hIn / 2;
    const dimText = `${+(fp.wIn / 12).toFixed(2)}' × ${+(fp.hIn / 12).toFixed(2)}'`;
    const cls = `yard-bed-group${isSelected && !yState.cleanPreview ? ' is-selected' : ''}`;
    const showHandles = isSelected && yState.mode === 'edit' && !yState.cleanPreview;
    const spinY = -Math.max(18, hitR * 0.8);

    const handles = showHandles ? `
      <rect class="yard-sel-frame" x="-2" y="-2" width="${fp.wIn + 4}" height="${fp.hIn + 4}" rx="3" />
      <line class="yard-handle-stem" x1="${cx}" y1="0" x2="${cx}" y2="${spinY}" />
      <g class="yard-handle" data-handle="rotate" data-bed-id="${escapeHtml(bed.id)}">
        <circle class="hit-target" cx="${cx}" cy="${spinY}" r="${hitR}" />
        <circle class="handle-dot handle-rotate" cx="${cx}" cy="${spinY}" r="${Math.max(5, hitR * 0.32)}" />
      </g>
      <g class="yard-handle" data-handle="resize" data-bed-id="${escapeHtml(bed.id)}">
        <circle class="hit-target" cx="${fp.wIn}" cy="${fp.hIn}" r="${hitR}" />
        <rect class="handle-dot handle-resize" x="${fp.wIn - 6}" y="${fp.hIn - 6}" width="12" height="12" rx="2" />
      </g>` : '';

    return `<g class="${cls}" data-bed-group="${escapeHtml(bed.id)}" transform="translate(${x} ${y}) rotate(${rot} ${cx} ${cy})">
      ${getBedOutlineSvg(fp, { cls: 'yard-bed-fill', cutoutCls: 'yard-cutout-fill' })}
      <text class="yard-bed-label" x="${cx}" y="${cy - 3}" text-anchor="middle">${escapeHtml(bed.name)}</text>
      ${yState.cleanPreview ? '' : `<text class="yard-bed-sub" x="${cx}" y="${cy + 10}" text-anchor="middle">${escapeHtml(dimText)}</text>`}
      ${handles}
    </g>`;
  }

  function render() {
    const layout = getYardLayout();
    const beds = listBeds();
    const placed = beds.filter((b) => b.on_canvas);
    const unplaced = beds.filter((b) => !b.on_canvas);
    if (yState.selectedBedId && !placed.some((b) => b.id === yState.selectedBedId)) yState.selectedBedId = null;

    const vb = getViewBox(layout);
    const hitR = Math.max(14, Math.round(vb.w * 0.045));
    const selBed = placed.find((b) => b.id === yState.selectedBedId) || null;
    const yardWft = +(vb.yardW / 12).toFixed(1);
    const yardHft = +(vb.yardH / 12).toFixed(1);

    const trayHtml = yState.cleanPreview ? '' : `<div class="yard-tray stack-sm">
      <div class="button-row spread">
        <strong>Unplaced Beds Tray (${unplaced.length})</strong>
        <span class="small-note">Tap to drop onto 3" yard grid</span>
      </div>
      ${unplaced.length
        ? `<div class="pill-row">${unplaced.map((b) => {
            const fp = getBedFootprintIn(b);
            return `<button type="button" class="btn btn-secondary btn-sm" data-action="yard-place-bed" data-bed-id="${escapeHtml(b.id)}">+ ${escapeHtml(b.name)} (${+(fp.wIn / 12).toFixed(1)}'×${+(fp.hIn / 12).toFixed(1)}')</button>`;
          }).join('')}</div>`
        : '<p class="small-note">All beds are placed on your yard layout.</p>'}
    </div>`;

    const selBarHtml = (!yState.cleanPreview && selBed) ? `<div class="yard-sel-bar">
      <div class="stack-xs">
        <strong>${escapeHtml(selBed.name)}</strong>
        <span id="yard-sel-readout" class="small-note">Pos ${Math.round(selBed.x_in || 0)}", ${Math.round(selBed.y_in || 0)}" &bull; ${Math.round(selBed.rotation_deg || 0)}&deg; &bull; ~${selBed.area_sqft || '—'} sq ft</span>
      </div>
      <div class="button-row">
        <button type="button" class="btn btn-primary btn-sm" data-action="open-bed-grid" data-bed-id="${escapeHtml(selBed.id)}">Open 0.5" Bed Grid</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="yard-nudge-rot" data-delta="-1" aria-label="Rotate -1 degree">-1&deg;</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="yard-nudge-rot" data-delta="1" aria-label="Rotate +1 degree">+1&deg;</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="yard-nudge-rot" data-delta="reset">0&deg;</button>
        <button type="button" class="btn btn-danger btn-sm" data-action="yard-unplace-bed" data-bed-id="${escapeHtml(selBed.id)}">Return to Tray</button>
      </div>
    </div>` : '';

    mountView('yard-grid', `<section class="card stack-md yard-shell">
      <div class="button-row spread">
        <div>
          <h2>Total Garden Map (3" Grid)</h2>
          <p class="muted-text">${yardWft} &times; ${yardHft} ft yard &bull; ${yState.cleanPreview ? 'Clean Preview' : (yState.mode === 'inspect' ? 'Inspect/Pan: tap a bed to zoom into its 0.5" grid' : 'Edit Layout: drag to move (3"), corner to resize, top dot to spin')}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="yard-back-dashboard">Dashboard</button>
      </div>

      <div class="button-row spread yard-toolbar">
        <div class="segmented-group" role="group" aria-label="Yard interaction mode">
          <button type="button" class="btn btn-sm ${!yState.cleanPreview && yState.mode === 'inspect' ? 'btn-primary' : 'btn-ghost'}" data-action="yard-mode" data-mode="inspect">Inspect / Pan</button>
          <button type="button" class="btn btn-sm ${!yState.cleanPreview && yState.mode === 'edit' ? 'btn-primary' : 'btn-ghost'}" data-action="yard-mode" data-mode="edit">Edit Layout</button>
          <button type="button" class="btn btn-sm ${yState.cleanPreview ? 'btn-primary' : 'btn-ghost'}" data-action="yard-toggle-preview">Clean Preview</button>
        </div>
        <div class="button-row">
          <button type="button" class="btn btn-ghost btn-sm" data-action="yard-zoom" data-dir="out" aria-label="Zoom out">&minus;</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="yard-zoom" data-dir="fit">Fit</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="yard-zoom" data-dir="in" aria-label="Zoom in">+</button>
        </div>
      </div>

      ${trayHtml}
      ${selBarHtml}

      <div class="svg-stage-frame${yState.cleanPreview ? ' clean-preview' : ''}">
        <svg id="yard-svg" class="grid-svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Total Garden 3-inch grid canvas">
          <defs>
            <pattern id="yard-pat-3in" width="3" height="3" patternUnits="userSpaceOnUse">
              <path class="grid-line-minor" d="M 3 0 L 0 0 0 3" fill="none" />
            </pattern>
            <pattern id="yard-pat-12in" width="12" height="12" patternUnits="userSpaceOnUse">
              <rect width="12" height="12" fill="url(#yard-pat-3in)" />
              <path class="grid-line-mid" d="M 12 0 L 0 0 0 12" fill="none" />
            </pattern>
            <pattern id="yard-pat-60in" width="60" height="60" patternUnits="userSpaceOnUse">
              <rect width="60" height="60" fill="url(#yard-pat-12in)" />
              <path class="grid-line-major" d="M 60 0 L 0 0 0 60" fill="none" />
            </pattern>
          </defs>
          <rect class="yard-ground" x="0" y="0" width="${vb.yardW}" height="${vb.yardH}" />
          ${yState.cleanPreview ? '' : `<rect class="yard-grid-overlay" x="0" y="0" width="${vb.yardW}" height="${vb.yardH}" fill="url(#yard-pat-60in)" />`}
          <rect class="yard-border" x="0" y="0" width="${vb.yardW}" height="${vb.yardH}" />
          ${placed.map((b) => renderBedGroupSvg(b, b.id === yState.selectedBedId, hitR)).join('')}
        </svg>
      </div>

      ${yState.cleanPreview ? '' : `<form id="yard-bounds-form" class="yard-bounds-bar">
        <label class="small-note" for="yard-w-ft">Yard Width (ft)</label>
        <input type="number" id="yard-w-ft" name="w_ft" min="8" max="200" step="1" value="${yardWft}" />
        <label class="small-note" for="yard-h-ft">Depth (ft)</label>
        <input type="number" id="yard-h-ft" name="h_ft" min="8" max="200" step="1" value="${yardHft}" />
        <button type="submit" class="btn btn-secondary btn-sm">Update Yard Size</button>
      </form>`}
    </section>`, { showBar: true, showAddBed: true });

    wireSvgPointerEvents(layout);
    wireBoundsForm();
  }

  function wireBoundsForm() {
    const form = el('yard-bounds-form');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const wFt = clamp(Number(fd.get('w_ft')) || 40, 8, 200);
      const hFt = clamp(Number(fd.get('h_ft')) || 30, 8, 200);
      await saveYardLayout({ yard_width_in: snapToStep(wFt * 12, 12), yard_height_in: snapToStep(hFt * 12, 12) });
      yState.zoom = 1;
      yState.panX = 0;
      yState.panY = 0;
      showToast(`Yard bounds set to ${wFt} × ${hFt} ft.`);
      render();
    });
  }

  function wireSvgPointerEvents(layout) {
    const svg = el('yard-svg');
    if (!svg) return;
    const yardW = Number(layout.yard_width_in) || 480;
    const yardH = Number(layout.yard_height_in) || 360;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      const handleEl = e.target.closest('[data-handle]');
      const bedEl = e.target.closest('[data-bed-group]');
      const pt = svgPointFromEvent(svg, e);

      if (yState.mode === 'edit' && !yState.cleanPreview && handleEl) {
        e.stopPropagation();
        const bed = getBed(handleEl.dataset.bedId);
        if (!bed) return;
        const fp = getBedFootprintIn(bed);
        svg.setPointerCapture(e.pointerId);
        yState.drag = {
          kind: handleEl.dataset.handle,
          bed,
          fp,
          groupEl: svg.querySelector(`[data-bed-group="${bed.id}"]`),
          startPt: pt,
          origX: Number(bed.x_in) || 0,
          origY: Number(bed.y_in) || 0,
          origRot: Number(bed.rotation_deg) || 0,
          curPatch: null
        };
        return;
      }

      if (bedEl && !yState.cleanPreview) {
        const bedId = bedEl.dataset.bedGroup;
        if (yState.mode === 'inspect') {
          yState.selectedBedId = bedId;
          openBedGrid(bedId);
          return;
        }
        const bed = getBed(bedId);
        if (!bed) return;
        const wasSelected = yState.selectedBedId === bedId;
        yState.selectedBedId = bedId;
        if (!wasSelected) { render(); return; }
        const fp = getBedFootprintIn(bed);
        svg.setPointerCapture(e.pointerId);
        yState.drag = {
          kind: 'move',
          bed,
          fp,
          groupEl: bedEl,
          startPt: pt,
          origX: Number(bed.x_in) || 0,
          origY: Number(bed.y_in) || 0,
          origRot: Number(bed.rotation_deg) || 0,
          moved: false,
          curPatch: null
        };
        return;
      }

      // Pan canvas
      svg.setPointerCapture(e.pointerId);
      yState.drag = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: yState.panX,
        origPanY: yState.panY
      };
    });

    svg.addEventListener('pointermove', (e) => {
      const d = yState.drag;
      if (!d) return;
      if (d.kind === 'pan') {
        const rect = svg.getBoundingClientRect();
        const vbW = yardW / yState.zoom;
        const vbH = yardH / yState.zoom;
        const dxIn = ((e.clientX - d.startClientX) / Math.max(1, rect.width)) * vbW;
        const dyIn = ((e.clientY - d.startClientY) / Math.max(1, rect.height)) * vbH;
        yState.panX = d.origPanX - dxIn;
        yState.panY = d.origPanY - dyIn;
        const vb = getViewBox(layout);
        svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
        return;
      }

      const pt = svgPointFromEvent(svg, e);
      const readout = el('yard-sel-readout');

      if (d.kind === 'move') {
        const nx = clamp(snapToStep(d.origX + (pt.x - d.startPt.x), SNAP_IN), 0, Math.max(0, yardW - d.fp.wIn));
        const ny = clamp(snapToStep(d.origY + (pt.y - d.startPt.y), SNAP_IN), 0, Math.max(0, yardH - d.fp.hIn));
        d.moved = d.moved || nx !== d.origX || ny !== d.origY;
        d.curPatch = { x_in: nx, y_in: ny };
        d.groupEl?.setAttribute('transform', `translate(${nx} ${ny}) rotate(${d.origRot} ${d.fp.wIn / 2} ${d.fp.hIn / 2})`);
        if (readout) readout.textContent = `Pos ${nx}", ${ny}" • ${Math.round(d.origRot)}° • ~${d.bed.area_sqft || '—'} sq ft`;
        return;
      }

      if (d.kind === 'rotate') {
        const cx = d.origX + d.fp.wIn / 2;
        const cy = d.origY + d.fp.hIn / 2;
        const rawDeg = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI + 90;
        const deg = ((Math.round(rawDeg / 15) * 15) % 360 + 360) % 360;
        d.curPatch = { rotation_deg: deg };
        d.groupEl?.setAttribute('transform', `translate(${d.origX} ${d.origY}) rotate(${deg} ${d.fp.wIn / 2} ${d.fp.hIn / 2})`);
        if (readout) readout.textContent = `Pos ${Math.round(d.origX)}", ${Math.round(d.origY)}" • ${deg}° • ~${d.bed.area_sqft || '—'} sq ft`;
        return;
      }

      if (d.kind === 'resize') {
        const rad = (-d.origRot * Math.PI) / 180;
        const cx = d.origX + d.fp.wIn / 2;
        const cy = d.origY + d.fp.hIn / 2;
        const rx = (pt.x - cx) * Math.cos(rad) - (pt.y - cy) * Math.sin(rad) + d.fp.wIn / 2;
        const ry = (pt.x - cx) * Math.sin(rad) + (pt.y - cy) * Math.cos(rad) + d.fp.hIn / 2;
        const nwIn = clamp(snapToStep(rx, SNAP_IN), 18, yardW);
        const nhIn = clamp(snapToStep(ry, SNAP_IN), 18, yardH);
        const nextBed = { ...d.bed };
        if (d.fp.isRound) {
          const diamIn = Math.max(nwIn, nhIn);
          nextBed.diameter_ft = +(diamIn / 12).toFixed(2);
          d.curPatch = { diameter_ft: nextBed.diameter_ft };
        } else {
          nextBed.length_ft = +(nwIn / 12).toFixed(2);
          nextBed.width_ft = +(nhIn / 12).toFixed(2);
          d.curPatch = { length_ft: nextBed.length_ft, width_ft: nextBed.width_ft };
        }
        nextBed.area_sqft = computeAreaSqFt(nextBed);
        d.curPatch.area_sqft = nextBed.area_sqft;
        if (readout) readout.textContent = `Resize ${+(nwIn / 12).toFixed(2)}' × ${+(nhIn / 12).toFixed(2)}' • ~${nextBed.area_sqft || '—'} sq ft`;
      }
    });

    const finishDrag = async (e) => {
      const d = yState.drag;
      if (!d) return;
      yState.drag = null;
      try { svg.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      if (d.kind !== 'pan' && d.curPatch) {
        await updateBedSpatial(d.bed.id, d.curPatch);
        render();
      }
    };

    svg.addEventListener('pointerup', finishDrag);
    svg.addEventListener('pointercancel', finishDrag);
  }

  registerActions({
    'open-yard-grid': () => render(),
    'yard-back-dashboard': () => onBackToDashboard(),
    'yard-mode': (btn) => {
      yState.cleanPreview = false;
      yState.mode = btn.dataset.mode === 'edit' ? 'edit' : 'inspect';
      render();
    },
    'yard-toggle-preview': () => { yState.cleanPreview = !yState.cleanPreview; render(); },
    'yard-zoom': (btn) => {
      const dir = btn.dataset.dir;
      if (dir === 'fit') { yState.zoom = 1; yState.panX = 0; yState.panY = 0; }
      else yState.zoom = clamp(+(yState.zoom * (dir === 'in' ? 1.3 : 0.77)).toFixed(2), MIN_ZOOM, MAX_ZOOM);
      render();
    },
    'yard-place-bed': async (btn) => {
      const bed = getBed(btn.dataset.bedId);
      if (!bed) return;
      const layout = getYardLayout();
      const fp = getBedFootprintIn(bed);
      const cx = snapToStep(Math.max(0, ((Number(layout.yard_width_in) || 480) - fp.wIn) / 2), SNAP_IN);
      const cy = snapToStep(Math.max(0, ((Number(layout.yard_height_in) || 360) - fp.hIn) / 2), SNAP_IN);
      await updateBedSpatial(bed.id, { on_canvas: true, x_in: cx, y_in: cy, rotation_deg: 0 });
      yState.selectedBedId = bed.id;
      yState.mode = 'edit';
      yState.cleanPreview = false;
      showToast(`Placed "${bed.name}" on the 3" yard grid.`);
      render();
    },
    'yard-unplace-bed': async (btn) => {
      await updateBedSpatial(btn.dataset.bedId, { on_canvas: false });
      if (yState.selectedBedId === btn.dataset.bedId) yState.selectedBedId = null;
      showToast('Returned bed to Unplaced Tray.');
      render();
    },
    'yard-nudge-rot': async (btn) => {
      const bed = yState.selectedBedId ? getBed(yState.selectedBedId) : null;
      if (!bed) return;
      const next = btn.dataset.delta === 'reset'
        ? 0
        : (((Number(bed.rotation_deg) || 0) + Number(btn.dataset.delta || 0)) % 360 + 360) % 360;
      await updateBedSpatial(bed.id, { rotation_deg: next });
      render();
    }
  });

  return { renderYardGrid: render };
}
