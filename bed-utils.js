// My Garden Tracking v0.2.1 — Pure Bed Types, Area Math & True-Shape 2D Grid Geometry

export const BED_TYPES = [
  { value: 'raised_bed', label: 'Raised Bed', defaultShape: 'rectangular' },
  { value: 'keyhole', label: 'Keyhole Garden', defaultShape: 'keyhole' },
  { value: 'cold_frame', label: 'Cold Frame / Hoop Bed', defaultShape: 'rectangular' },
  { value: 'walipini', label: 'Walipini / Sunken Greenhouse', defaultShape: 'rectangular' },
  { value: 'grow_bag', label: 'Grow Bags', defaultShape: 'container' },
  { value: 'container', label: 'Containers / Pots', defaultShape: 'container' },
  { value: 'in_ground', label: 'In-Ground Row / Plot', defaultShape: 'rectangular' },
  { value: 'tree_guild', label: 'Tree Guild / Food Forest', defaultShape: 'circular' },
  { value: 'other', label: 'Other Growing Zone', defaultShape: 'irregular' }
];

const DIGGING_TYPES = new Set(['in_ground', 'walipini']);

export const KEYHOLE_PRESETS = {
  standard_6ft: { label: 'Standard 6 ft Round Keyhole (15 in basket)', diameter_ft: 6, compost_basket_diameter_ft: 1.25, height_ft: 3, length_ft: null, width_ft: null },
  compact_5ft: { label: 'Compact 5 ft Round Keyhole (12 in basket)', diameter_ft: 5, compost_basket_diameter_ft: 1.0, height_ft: 2.5, length_ft: null, width_ft: null },
  large_8ft: { label: 'Large 8 ft Round Keyhole (18 in basket)', diameter_ft: 8, compost_basket_diameter_ft: 1.5, height_ft: 3, length_ft: null, width_ft: null },
  horseshoe_4x6: { label: '4 x 6 ft Horseshoe / U-Shaped Keyhole', diameter_ft: null, compost_basket_diameter_ft: 1.25, height_ft: 2, length_ft: 6, width_ft: 4 },
  custom: { label: 'Custom Keyhole Dimensions', diameter_ft: null, compost_basket_diameter_ft: 1.25, height_ft: null, length_ft: null, width_ft: null }
};

export function numOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const isDiggingBedType = (val) => DIGGING_TYPES.has(val);
export const defaultShapeForBedType = (val) => BED_TYPES.find((t) => t.value === val)?.defaultShape || 'rectangular';
export const labelForBedType = (val) => BED_TYPES.find((t) => t.value === val)?.label || val;
export const snapToStep = (val, step) => Math.round(val / step) * step;

export function computeAreaSqFt(bed) {
  const shape = bed.shape;
  if (shape === 'rectangular') return bed.length_ft && bed.width_ft ? +(bed.length_ft * bed.width_ft).toFixed(1) : null;
  if (shape === 'circular') return bed.diameter_ft ? +(Math.PI * (bed.diameter_ft / 2) ** 2).toFixed(1) : null;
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
      return +Math.max(1, Math.PI * (R * R - r * r) - 1.5 * Math.max(0.5, R - r)).toFixed(1);
    }
    return null;
  }
  if (shape === 'container') {
    const count = Math.max(1, parseInt(bed.container_count || 1, 10));
    if (bed.diameter_ft) return +(Math.PI * (bed.diameter_ft / 2) ** 2 * count).toFixed(1);
    if (bed.volume_gal) {
      const estDiamFt = Math.max(0.75, Math.pow(bed.volume_gal, 0.36) * 0.58);
      return +(Math.PI * (estDiamFt / 2) ** 2 * count).toFixed(1);
    }
    return null;
  }
  if (shape === 'irregular') return bed.area_sqft ? +Number(bed.area_sqft).toFixed(1) : null;
  return null;
}

export function formatBedSizeLabel(bed) {
  if (bed.shape === 'rectangular' && bed.length_ft && bed.width_ft) {
    const depthLabel = bed.bed_type === 'walipini' ? 'pit depth' : 'deep';
    return `${bed.length_ft} x ${bed.width_ft} ft${bed.height_ft ? ` x ${bed.height_ft} ft ${depthLabel}` : ''}`;
  }
  if (bed.shape === 'circular' && bed.diameter_ft) return `${bed.diameter_ft} ft diameter`;
  if (bed.shape === 'keyhole') {
    if (bed.keyhole_preset === 'horseshoe_4x6' || (bed.length_ft && bed.width_ft && !bed.diameter_ft)) {
      return `${bed.length_ft || 6} x ${bed.width_ft || 4} ft horseshoe`;
    }
    return bed.diameter_ft ? `${bed.diameter_ft} ft keyhole` : 'Keyhole (size pending)';
  }
  if (bed.shape === 'container') {
    const cnt = bed.container_count || 1;
    return `${cnt} x ${bed.volume_gal ? `${bed.volume_gal} gal` : 'size pending'}`;
  }
  return bed.area_sqft ? `~${bed.area_sqft} sq ft` : 'Size not set yet';
}

/* ---------- Dual-Resolution 2D Grid Geometry (Inches) ---------- */

export function getBedFootprintIn(bed) {
  const shape = bed.shape || 'rectangular';
  const clampIn = (ft, fallbackIn) => Math.max(12, snapToStep((Number(ft) || (fallbackIn / 12)) * 12, 3));
  if (shape === 'circular') {
    const d = clampIn(bed.diameter_ft, 72);
    return { shape, wIn: d, hIn: d, isRound: true, isHorseshoe: false, basketRIn: 0, notchWIn: 0 };
  }
  if (shape === 'keyhole') {
    const isHorseshoe = bed.keyhole_preset === 'horseshoe_4x6' || Boolean(bed.length_ft && bed.width_ft && !bed.diameter_ft);
    const wIn = isHorseshoe ? clampIn(bed.length_ft, 72) : clampIn(bed.diameter_ft, 72);
    const hIn = isHorseshoe ? clampIn(bed.width_ft, 48) : wIn;
    const rawBasketIn = Math.max(9, (Number(bed.compost_basket_diameter_ft) || 1.25) * 12);
    const basketRIn = Math.min(Math.min(wIn, hIn) * 0.22, rawBasketIn / 2);
    const notchWIn = Math.min(wIn * 0.35, 18);
    return { shape, wIn, hIn, isRound: !isHorseshoe, isHorseshoe, basketRIn, notchWIn };
  }
  if (shape === 'container') {
    const cnt = Math.max(1, parseInt(bed.container_count || 1, 10));
    const singleIn = Math.max(12, Math.round((Number(bed.diameter_ft) || 1.25) * 12));
    const cols = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(cnt))));
    const rows = Math.max(1, Math.ceil(cnt / cols));
    return { shape, wIn: Math.max(24, snapToStep(cols * singleIn, 3)), hIn: Math.max(24, snapToStep(rows * singleIn, 3)), isRound: false, isHorseshoe: false, basketRIn: 0, notchWIn: 0 };
  }
  if (shape === 'irregular') {
    const area = Math.max(4, Number(bed.area_sqft) || 16);
    const sideFt = Math.sqrt(area);
    const s = clampIn(sideFt, 48);
    return { shape, wIn: s, hIn: s, isRound: false, isHorseshoe: false, basketRIn: 0, notchWIn: 0 };
  }
  return {
    shape: 'rectangular',
    wIn: clampIn(bed.length_ft, 96),
    hIn: clampIn(bed.width_ft, 48),
    isRound: false, isHorseshoe: false, basketRIn: 0, notchWIn: 0
  };
}

export function isPointInsideBed(bed, xIn, yIn, { allowOutsideRing = false, ringIn = 12 } = {}) {
  const fp = getBedFootprintIn(bed);
  const cx = fp.wIn / 2;
  const cy = fp.hIn / 2;
  const dx = xIn - cx;
  const dy = yIn - cy;
  const dist = Math.hypot(dx, dy);

  if (fp.shape === 'keyhole') {
    if (dist <= fp.basketRIn) return { valid: false, reason: 'Inside center compost basket cutout.' };
    if (Math.abs(dx) <= fp.notchWIn / 2 && yIn >= cy && yIn <= fp.hIn + 0.01) {
      return { valid: false, reason: 'Inside keyhole walkway notch cutout.' };
    }
  }

  const inCore = fp.isRound
    ? dist <= cx
    : (xIn >= 0 && xIn <= fp.wIn && yIn >= 0 && yIn <= fp.hIn);
  if (inCore) return { valid: true, zone: 'bed' };

  if (allowOutsideRing && bed.has_outside_companions) {
    const inRing = fp.isRound
      ? dist <= cx + ringIn
      : (xIn >= -ringIn && xIn <= fp.wIn + ringIn && yIn >= -ringIn && yIn <= fp.hIn + ringIn);
    if (inRing) return { valid: true, zone: 'ring' };
  }
  return { valid: false, reason: 'Outside plantable bed boundary.' };
}

export function getBedOutlineSvg(fp, { cls = 'bed-shape-fill', cutoutCls = 'bed-cutout-fill' } = {}) {
  const cx = fp.wIn / 2;
  const cy = fp.hIn / 2;
  let outer = '';
  if (fp.isRound) {
    outer = `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${cx}" />`;
  } else {
    outer = `<rect class="${cls}" x="0" y="0" width="${fp.wIn}" height="${fp.hIn}" rx="2" />`;
  }
  if (fp.shape !== 'keyhole') return outer;
  const notchX = +(cx - fp.notchWIn / 2).toFixed(2);
  const notchH = +(fp.hIn - cy + 0.5).toFixed(2);
  return outer
    + `<rect class="${cutoutCls}" x="${notchX}" y="${cy}" width="${fp.notchWIn}" height="${notchH}" />`
    + `<circle class="${cutoutCls}" cx="${cx}" cy="${cy}" r="${fp.basketRIn}" />`;
}
