// My Garden Tracking v0.1.1 — Pure Bed Types, Presets & Area Math (No DOM/DB)

export const BED_TYPES = [
  { value: 'raised_bed', label: 'Raised Bed', defaultShape: 'rectangular' },
  { value: 'keyhole', label: 'Keyhole Garden', defaultShape: 'keyhole' },
  { value: 'cold_frame', label: 'Cold Frame / Hoop Bed', defaultShape: 'rectangular' },
  { value: 'walipini', label: 'Walipini (Underground Bed)', defaultShape: 'rectangular', digging: true, depthLabel: 'pit depth' },
  { value: 'grow_bag', label: 'Grow Bags', defaultShape: 'container' },
  { value: 'container', label: 'Containers / Pots', defaultShape: 'container' },
  { value: 'in_ground', label: 'In-Ground Row / Plot', defaultShape: 'rectangular', digging: true },
  { value: 'tree_guild', label: 'Tree Guild / Food Forest', defaultShape: 'circular' },
  { value: 'other', label: 'Other Growing Zone', defaultShape: 'irregular' }
];

const BED_TYPE_MAP = Object.fromEntries(BED_TYPES.map((t) => [t.value, t]));

export const BED_TYPE_VALUES = BED_TYPES.map((t) => t.value);

const preset = (label, dims = {}) => ({
  label,
  diameter_ft: null,
  compost_basket_diameter_ft: 1.25,
  height_ft: null,
  length_ft: null,
  width_ft: null,
  ...dims
});

export const KEYHOLE_PRESETS = {
  standard_6ft: preset('Standard 6 ft Round Keyhole (15 in compost basket)', { diameter_ft: 6, compost_basket_diameter_ft: 1.25, height_ft: 3 }),
  compact_5ft: preset('Compact 5 ft Round Keyhole (12 in compost basket)', { diameter_ft: 5, compost_basket_diameter_ft: 1.0, height_ft: 2.5 }),
  large_8ft: preset('Large 8 ft Round Keyhole (18 in compost basket)', { diameter_ft: 8, compost_basket_diameter_ft: 1.5, height_ft: 3 }),
  horseshoe_4x6: preset('4 x 6 ft Horseshoe / U-Shaped Keyhole', { length_ft: 6, width_ft: 4, compost_basket_diameter_ft: 1.25, height_ft: 2 }),
  custom: preset('Custom Keyhole Dimensions')
};

const round1 = (n) => +Number(n).toFixed(1);
const circleArea = (diam) => Math.PI * (diam / 2) ** 2;

export function numOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function isDiggingBedType(bedType) {
  return Boolean(BED_TYPE_MAP[bedType]?.digging);
}

export function defaultShapeForBedType(bedType) {
  return BED_TYPE_MAP[bedType]?.defaultShape || 'rectangular';
}

export function labelForBedType(bedType) {
  return BED_TYPE_MAP[bedType]?.label || bedType;
}

export function isHorseshoeKeyhole(bed) {
  return Boolean(
    bed?.keyhole_preset === 'horseshoe_4x6' ||
    (bed?.length_ft && bed?.width_ft && !bed?.diameter_ft)
  );
}

const AREA_BY_SHAPE = {
  rectangular: (b) => (b.length_ft && b.width_ft ? round1(b.length_ft * b.width_ft) : null),
  circular: (b) => (b.diameter_ft ? round1(circleArea(b.diameter_ft)) : null),
  keyhole: (b) => {
    const basketD = b.compost_basket_diameter_ft || 1.25;
    if (isHorseshoeKeyhole(b)) {
      const len = b.length_ft || 6;
      const wid = b.width_ft || 4;
      const notch = 1.5 * Math.min(2.5, wid * 0.6);
      return round1(Math.max(1, len * wid - notch - circleArea(basketD)));
    }
    if (!b.diameter_ft) return null;
    const outerR = b.diameter_ft / 2;
    const innerR = Math.min(outerR * 0.45, basketD / 2);
    const annulus = circleArea(b.diameter_ft) - circleArea(innerR * 2);
    const notch = 1.5 * Math.max(0.5, outerR - innerR);
    return round1(Math.max(1, annulus - notch));
  },
  container: (b) => {
    const count = Math.max(1, parseInt(b.container_count || 1, 10) || 1);
    const diam = b.diameter_ft || (b.volume_gal ? Math.max(0.75, Math.pow(b.volume_gal, 0.36) * 0.58) : null);
    return diam ? round1(circleArea(diam) * count) : null;
  },
  irregular: (b) => {
    const area = numOrNull(b.area_sqft);
    return area ? round1(area) : null;
  }
};

export function computeAreaSqFt(bed) {
  const fn = AREA_BY_SHAPE[bed?.shape];
  return fn ? fn(bed) : null;
}

const LABEL_BY_SHAPE = {
  rectangular: (b) => {
    if (!b.length_ft || !b.width_ft) return null;
    const depthTag = BED_TYPE_MAP[b.bed_type]?.depthLabel || 'deep';
    return `${b.length_ft} x ${b.width_ft} ft${b.height_ft ? ` x ${b.height_ft} ft ${depthTag}` : ''}`;
  },
  circular: (b) => (b.diameter_ft ? `${b.diameter_ft} ft diameter` : null),
  keyhole: (b) => {
    if (isHorseshoeKeyhole(b)) return `${b.length_ft || 6} x ${b.width_ft || 4} ft horseshoe`;
    return b.diameter_ft ? `${b.diameter_ft} ft keyhole` : 'Keyhole (size pending)';
  },
  container: (b) => {
    const cnt = Math.max(1, parseInt(b.container_count || 1, 10) || 1);
    const size = b.volume_gal ? `${b.volume_gal} gal` : (b.diameter_ft ? `${b.diameter_ft} ft diam` : 'size pending');
    return `${cnt} x ${size}`;
  }
};

export function formatBedSizeLabel(bed) {
  const label = LABEL_BY_SHAPE[bed?.shape]?.(bed);
  if (label) return label;
  const area = numOrNull(bed?.area_sqft);
  return area ? `~${round1(area)} sq ft` : 'Size not set yet';
}
