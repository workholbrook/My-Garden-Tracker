#!/usr/bin/env node
// Zero-dependency validator for schemas/ and library/ plant data.
// Usage: node scripts/validate-plant-data.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'library');

const errors = [];
const warnings = [];

const err = (scope, msg) => errors.push(`[ERROR] ${scope}: ${msg}`);
const warn = (scope, msg) => warnings.push(`[WARN] ${scope}: ${msg}`);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isNumOrNull = (v) => v === null || isNum(v);
const isNumPair = (v) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

const EXPECTED_BED_TYPES = [
  'raised_bed',
  'keyhole',
  'cold_frame',
  'walipini',
  'grow_bag',
  'container',
  'in_ground',
  'tree_guild',
  'other'
];

const EXPECTED_REGIONS = [
  'midwest-6a',
  'pnw-maritime-8b',
  'southwest-arid-9a',
  'southeast-humid-8b',
  'northeast-5b',
  'high-plains-5a',
  'california-mediterranean-9b',
  'subtropical-10b'
];

const EXPECTED_CORE_SPECIES = [
  'tomato',
  'pepper',
  'pole_bean',
  'cucumber',
  'basil',
  'marigold',
  'radish',
  'carrot',
  'spinach',
  'lettuce',
  'garlic',
  'kale'
];

const ALLOWED_QUEUE_STATUSES = new Set(['pending', 'review_ready', 'verified']);
const ALLOWED_LIFECYCLE_MODES = new Set(['PERENNIAL_HARDINESS', 'THERMAL_WINDOW_ANNUAL']);
const ALLOWED_PET_TOXICITY = new Set(['non_toxic', 'mild', 'moderate', 'severe', 'unknown_verify']);
const ALLOWED_HUMIDITY_RISK = new Set(['low', 'moderate', 'high']);
const ALLOWED_MOISTURE_REGIMES = new Set([
  'arid', 'semi_arid', 'subhumid', 'humid', 'maritime',
  'mediterranean', 'tropical_wet_dry', 'tropical_humid'
]);
const ALLOWED_SEASON_PATTERNS = new Set([
  'four_season_cold_winter', 'maritime_mild_wet_winter', 'hot_arid_bimodal',
  'humid_long_summer', 'short_cool_season', 'high_plains_diurnal',
  'mediterranean_dry_summer', 'subtropical_frost_rare'
]);
const ALLOWED_REL_TYPES = new Set(['synergy', 'clash', 'neutral']);

const FIFRA_BRAND_PATTERNS = [
  /\broundup\b/i,
  /\bsevin\b/i,
  /\bortho\b/i,
  /\bbonide\b/i,
  /\bcaptain\s+jack'?s?\b/i,
  /\bspectracide\b/i,
  /\braid\b/i,
  /\bdaconil\b/i,
  /\bmonterey\b/i,
  /\bserenade\b/i,
  /\bseven\s+dust\b/i,
  /\bmalathion\b/i,
  /\bcarbaryl\b/i,
  /\bimidacloprid\b/i,
  /\bglyphosate\b/i,
  /\bpermethrin\b/i,
  /\bchlorothalonil\b/i
];

const FIFRA_DOSAGE_PATTERNS = [
  /\b\d+(\.\d+)?\s*(tbsp|tablespoons?|tsp|teaspoons?|oz|fl\.?\s*oz|ml|cups?)\s*(per|\/)\s*(gal|gallon|l|liter|qt|quart)\b/i,
  /\bmix\s+\d+(\.\d+)?\s*(tbsp|tsp|oz|ml)\b/i,
  /\bspray\s+(every\s+)?\d+\s*(days?|weeks?)\b/i,
  /\bdrench\s+with\s+\d+/i,
  /\bapply\s+\d+(\.\d+)?\s*(oz|tbsp|tsp|ml|lbs?)\s+per\b/i
];

const GEO_STREET_RE = /\b\d{1,5}\s+[A-Z][a-zA-Z0-9.\-']+(?:\s+[A-Z][a-zA-Z0-9.\-']+){0,2}\s+(St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Pkwy|Parkway|Cir|Circle|Pl|Place)\b\.?/;
const GEO_ZIP_RE = /\b\d{5}(?:-\d{4})?\b/;
const GEO_LATLON_RE = /(?:^|[\s(,])[-+]?(?:[1-8]?\d(?:\.\d{2,})|90(?:\.0{2,}))\s*[,/]\s*[-+]?(?:1[0-7]\d(?:\.\d{2,})|[1-9]?\d(?:\.\d{2,})|180(?:\.0{2,}))(?:$|[\s),])/;
const GEO_LATLON_CARDINAL_RE = /\b\d{1,3}\.\d{2,}\s*°?\s*[NS]\b.*\b\d{1,3}\.\d{2,}\s*°?\s*[EW]\b/i;
const GEO_COUNTY_RE = /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(County|Parish|Borough|Township)\b/;
const GEO_CITY_STATE_RE = /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/;
const GEO_CITY_NAMES_RE = /\b(Indianapolis|Fort Wayne|Bloomington|Seattle|Portland|Tacoma|Phoenix|Tucson|Albuquerque|Atlanta|Charlotte|Raleigh|Savannah|Boston|Burlington|Albany|Denver|Boulder|Cheyenne|Sacramento|Fresno|San Diego|San Jose|San Francisco|Miami|Tampa|Orlando|Houston|Dallas|Austin|Chicago|Minneapolis|Columbus|Cleveland|Cincinnati|Detroit|Nashville|Memphis|New Orleans)\b/i;

function readJson(filePath, relLabel) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    err(relLabel, `cannot read file (${e.message})`);
    return null;
  }
  if (raw.includes('\u2014') || raw.includes('\u2013')) {
    err(relLabel, 'contains forbidden em dash (U+2014) or en dash (U+2013)');
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    err(relLabel, `invalid JSON (${e.message})`);
    return null;
  }
}

function listJsonFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs.readdirSync(dirPath)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => path.join(dirPath, f));
}

function checkRequired(scope, obj, keys) {
  if (!isObj(obj)) {
    err(scope, 'expected JSON object');
    return false;
  }
  let ok = true;
  for (const k of keys) {
    if (!(k in obj) || obj[k] === undefined) {
      err(scope, `missing required field "${k}"`);
      ok = false;
    }
  }
  return ok;
}

function checkFifraText(scope, text) {
  if (typeof text !== 'string' || !text.trim()) return;
  for (const re of FIFRA_BRAND_PATTERNS) {
    if (re.test(text)) {
      err(scope, `FIFRA check failed: mentions pesticide brand/active ingredient matching ${re}`);
    }
  }
  for (const re of FIFRA_DOSAGE_PATTERNS) {
    if (re.test(text)) {
      err(scope, `FIFRA check failed: contains dosage/spray schedule advice matching ${re}`);
    }
  }
}

function checkUserFacingText(scope, text) {
  if (typeof text !== 'string' || !text.trim()) return;
  checkFifraText(scope, text);
  if (text.includes('\u2014') || text.includes('\u2013')) {
    err(scope, 'copy hygiene failed: contains em/en dash');
  }
  if (GEO_STREET_RE.test(text)) {
    err(scope, 'geo hygiene failed: contains street address pattern');
  }
  if (GEO_ZIP_RE.test(text)) {
    err(scope, 'geo hygiene failed: contains 5-digit ZIP code pattern');
  }
  if (GEO_LATLON_RE.test(text) || GEO_LATLON_CARDINAL_RE.test(text)) {
    err(scope, 'geo hygiene failed: contains exact lat/lon coordinate pattern');
  }
  if (GEO_COUNTY_RE.test(text)) {
    err(scope, 'geo hygiene failed: contains hyper-local county/parish name');
  }
  if (GEO_CITY_STATE_RE.test(text) || GEO_CITY_NAMES_RE.test(text)) {
    err(scope, 'geo hygiene failed: contains hyper-local city name; frame by climate region/zone instead');
  }
}

// 1. Validate schemas/ JSON syntax
const schemaFiles = listJsonFiles(path.join(ROOT, 'schemas'));
for (const sf of schemaFiles) {
  const rel = path.relative(ROOT, sf);
  const s = readJson(sf, rel);
  if (s) checkRequired(rel, s, ['$schema', 'title', 'type']);
}

// 2. Validate library/zones/usda-zones.json
const validZoneIds = new Set();
const zonesPath = path.join(LIB, 'zones', 'usda-zones.json');
const zonesDoc = readJson(zonesPath, 'library/zones/usda-zones.json');
if (zonesDoc) {
  checkRequired('library/zones/usda-zones.json', zonesDoc, ['map_edition', 'zones']);
  if (zonesDoc.map_edition !== '2023') {
    err('library/zones/usda-zones.json', `map_edition must be "2023", got ${JSON.stringify(zonesDoc.map_edition)}`);
  }
  if (!Array.isArray(zonesDoc.zones)) {
    err('library/zones/usda-zones.json', 'zones must be an array');
  } else {
    if (zonesDoc.zones.length !== 26) {
      err('library/zones/usda-zones.json', `expected 26 half-zones (1a-13b), got ${zonesDoc.zones.length}`);
    }
    const expectedZoneIds = [];
    for (let z = 1; z <= 13; z++) {
      expectedZoneIds.push(`${z}a`, `${z}b`);
    }
    zonesDoc.zones.forEach((z, idx) => {
      const zScope = `library/zones/usda-zones.json[zones[${idx}]]`;
      if (!checkRequired(zScope, z, ['zone_id', 'full_zone', 'min_winter_f', 'max_winter_f', 'map_edition'])) return;
      if (validZoneIds.has(z.zone_id)) err(zScope, `duplicate zone_id "${z.zone_id}"`);
      validZoneIds.add(z.zone_id);
      if (z.zone_id !== expectedZoneIds[idx]) {
        err(zScope, `expected zone_id "${expectedZoneIds[idx]}", got "${z.zone_id}"`);
      }
      if (!Number.isInteger(z.full_zone) || z.full_zone < 1 || z.full_zone > 13) {
        err(zScope, `invalid full_zone ${z.full_zone}`);
      }
      if (!isNum(z.min_winter_f) || !isNum(z.max_winter_f)) {
        err(zScope, 'min_winter_f and max_winter_f must be strictly numeric');
      } else if (z.max_winter_f - z.min_winter_f !== 5) {
        err(zScope, `expected 5 F span, got ${z.min_winter_f} to ${z.max_winter_f}`);
      }
      if (z.map_edition !== '2023') err(zScope, `map_edition must be "2023"`);
    });
    const first = zonesDoc.zones[0];
    const last = zonesDoc.zones[zonesDoc.zones.length - 1];
    if (first && (first.min_winter_f !== -60 || first.max_winter_f !== -55)) {
      err('library/zones/usda-zones.json', 'zone 1a must span -60 to -55 F');
    }
    if (last && (last.min_winter_f !== 65 || last.max_winter_f !== 70)) {
      err('library/zones/usda-zones.json', 'zone 13b must span 65 to 70 F');
    }
  }
}

// 3. Validate library/lookups/
const suitPath = path.join(LIB, 'lookups', 'suitability-codes.json');
const suitDoc = readJson(suitPath, 'library/lookups/suitability-codes.json');
const validRatings = new Set();
const validStruggleCodes = new Set();
const validMitigations = new Set();
const validEcoStatuses = new Set();
const validFamilies = new Set();

if (suitDoc) {
  const sScope = 'library/lookups/suitability-codes.json';
  checkRequired(sScope, suitDoc, ['ratings', 'struggle_codes', 'mitigations', 'ecological_status', 'botanical_families']);
  if (Array.isArray(suitDoc.ratings)) {
    const requiredRatings = ['THRIVES', 'GROWS_WITH_CARE', 'SEASONAL_SHIFT', 'MARGINAL_STRUGGLES', 'UNSUITABLE'];
    suitDoc.ratings.forEach((r, i) => {
      const rScope = `${sScope}[ratings[${i}]]`;
      if (!checkRequired(rScope, r, ['code', 'label', 'icon', 'symbol', 'description'])) return;
      validRatings.add(r.code);
      // WCAG SC 1.4.1 non-color text label and icon/symbol requirement
      if (!isStr(r.label)) err(rScope, 'WCAG SC 1.4.1 requires non-empty text label');
      if (!isStr(r.icon) || !isStr(r.symbol)) {
        err(rScope, 'WCAG SC 1.4.1 requires non-empty icon and symbol');
      }
      checkUserFacingText(rScope, r.description);
    });
    for (const req of requiredRatings) {
      if (!validRatings.has(req)) err(sScope, `missing canonical rating "${req}"`);
    }
  }
  for (const [key, targetSet] of [
    ['struggle_codes', validStruggleCodes],
    ['mitigations', validMitigations],
    ['ecological_status', validEcoStatuses],
    ['botanical_families', validFamilies]
  ]) {
    if (!Array.isArray(suitDoc[key]) || suitDoc[key].length === 0) {
      err(sScope, `"${key}" must be a non-empty array`);
    } else {
      for (const item of suitDoc[key]) {
        if (!isStr(item)) err(sScope, `invalid entry in "${key}"`);
        else {
          targetSet.add(item);
          if (key === 'mitigations') checkFifraText(`${sScope}[mitigations:${item}]`, item);
        }
      }
    }
  }
}

const microPath = path.join(LIB, 'lookups', 'microclimates.json');
const microDoc = readJson(microPath, 'library/lookups/microclimates.json');
if (microDoc) {
  const mScope = 'library/lookups/microclimates.json';
  checkRequired(mScope, microDoc, ['bed_types', 'yard_modifiers']);
  const seenBedTypes = new Set();
  for (const section of ['bed_types', 'yard_modifiers']) {
    if (!Array.isArray(microDoc[section])) {
      err(mScope, `"${section}" must be an array`);
      continue;
    }
    microDoc[section].forEach((entry, i) => {
      const eScope = `${mScope}[${section}[${i}]]`;
      if (!checkRequired(eScope, entry, [
        'id', 'label', 'category', 'thermal_effect',
        'frost_extension_days', 'sun_transmission_pct',
        'moisture_effect', 'drainage_effect', 'overwinter_zone_penalty'
      ])) return;
      if (section === 'bed_types') {
        if (entry.category !== 'bed_type') err(eScope, 'category must be "bed_type"');
        seenBedTypes.add(entry.id);
      } else if (entry.category !== 'yard_modifier') {
        err(eScope, 'category must be "yard_modifier"');
      }
      checkRequired(`${eScope}.thermal_effect`, entry.thermal_effect, [
        'soil_temp_offset_f', 'air_temp_offset_f', 'frost_buffer_f'
      ]);
      checkRequired(`${eScope}.frost_extension_days`, entry.frost_extension_days, [
        'spring_earlier_days', 'fall_later_days'
      ]);
      if (!isNum(entry.sun_transmission_pct) || entry.sun_transmission_pct < 0 || entry.sun_transmission_pct > 100) {
        err(eScope, 'sun_transmission_pct must be between 0 and 100');
      }
      if (!isNum(entry.overwinter_zone_penalty) || entry.overwinter_zone_penalty > 0) {
        err(eScope, 'overwinter_zone_penalty must be <= 0');
      }
      if (entry.notes) checkUserFacingText(`${eScope}.notes`, entry.notes);
    });
  }
  for (const bt of EXPECTED_BED_TYPES) {
    if (!seenBedTypes.has(bt)) err(mScope, `missing BED_TYPES entry "${bt}"`);
  }
}

const mediaPath = path.join(LIB, 'lookups', 'growing-media.json');
const mediaDoc = readJson(mediaPath, 'library/lookups/growing-media.json');
if (mediaDoc) {
  const scope = 'library/lookups/growing-media.json';
  checkRequired(scope, mediaDoc, ['media']);
  if (Array.isArray(mediaDoc.media)) {
    mediaDoc.media.forEach((m, i) => {
      const mScope = `${scope}[media[${i}]]`;
      checkRequired(mScope, m, ['id', 'label', 'category', 'composition', 'drainage', 'water_holding', 'typical_ph_range']);
      if (!isNumPair(m?.typical_ph_range)) err(mScope, 'typical_ph_range must be a [min, max] number pair');
      if (m?.notes) checkUserFacingText(`${mScope}.notes`, m.notes);
    });
  }
}

const containersPath = path.join(LIB, 'lookups', 'containers.json');
const containersDoc = readJson(containersPath, 'library/lookups/containers.json');
if (containersDoc) {
  const scope = 'library/lookups/containers.json';
  checkRequired(scope, containersDoc, ['containers']);
  if (Array.isArray(containersDoc.containers)) {
    containersDoc.containers.forEach((c, i) => {
      const cScope = `${scope}[containers[${i}]]`;
      if (!checkRequired(cScope, c, ['id', 'label', 'type', 'volume_gal', 'depth_in', 'diameter_in'])) return;
      if (!['pot', 'grow_bag'].includes(c.type)) err(cScope, `invalid container type "${c.type}"`);
      if (!isNum(c.volume_gal) || c.volume_gal <= 0) err(cScope, 'volume_gal must be > 0');
      if (!isNum(c.depth_in) || c.depth_in <= 0) err(cScope, 'depth_in must be > 0');
      if (!isNum(c.diameter_in) || c.diameter_in <= 0) err(cScope, 'diameter_in must be > 0');
    });
  }
}

// 4. Validate library/queue.json
const queuePath = path.join(LIB, 'queue.json');
const queueDoc = readJson(queuePath, 'library/queue.json');
const queueCoreSpeciesIds = new Set();
let allPhase0Verified = false;
let hasPhase2QueueEntries = false;

if (queueDoc) {
  const qScope = 'library/queue.json';
  checkRequired(qScope, queueDoc, [
    'phase_0_regions', 'phase_1a_core_migration', 'phase_1b_species', 'phase_2_regional_overlays'
  ]);
  for (const listName of ['phase_0_regions', 'phase_1a_core_migration', 'phase_1b_species', 'phase_2_regional_overlays']) {
    const arr = queueDoc[listName];
    if (!Array.isArray(arr)) {
      err(qScope, `"${listName}" must be an array`);
      continue;
    }
    const seen = new Set();
    arr.forEach((item, i) => {
      const iScope = `${qScope}[${listName}[${i}]]`;
      if (!checkRequired(iScope, item, ['id', 'status'])) return;
      if (seen.has(item.id)) err(iScope, `duplicate id "${item.id}"`);
      seen.add(item.id);
      if (!ALLOWED_QUEUE_STATUSES.has(item.status)) {
        err(iScope, `invalid status "${item.status}"`);
      }
      if (listName === 'phase_1a_core_migration') queueCoreSpeciesIds.add(item.id);
    });
  }
  if (Array.isArray(queueDoc.phase_0_regions)) {
    const p0Ids = new Set(queueDoc.phase_0_regions.map((x) => x?.id));
    for (const rId of EXPECTED_REGIONS) {
      if (!p0Ids.has(rId)) err(qScope, `phase_0_regions missing anchor region "${rId}"`);
    }
    allPhase0Verified = queueDoc.phase_0_regions.length > 0
      && queueDoc.phase_0_regions.every((x) => x?.status === 'verified');
  }
  if (Array.isArray(queueDoc.phase_1a_core_migration)) {
    for (const sId of EXPECTED_CORE_SPECIES) {
      if (!queueCoreSpeciesIds.has(sId)) {
        err(qScope, `phase_1a_core_migration missing core species "${sId}"`);
      }
    }
  }
  if (Array.isArray(queueDoc.phase_2_regional_overlays) && queueDoc.phase_2_regional_overlays.length > 0) {
    hasPhase2QueueEntries = true;
  }
}

// 5. Validate library/regions/ (may be empty in Phase 0)
const regionFiles = listJsonFiles(path.join(LIB, 'regions'));
const validRegionIds = new Set();
for (const rf of regionFiles) {
  const rel = path.relative(ROOT, rf);
  const reg = readJson(rf, rel);
  if (!reg) continue;
  if (!checkRequired(rel, reg, [
    'region_id', 'usda_zones', 'koppen_class', 'moisture_regime',
    'ahs_heat_zone', 'modern_heat_days_over_86f', 'chill_hours_range',
    'frost_dates', 'monthly_temp_curve_f', 'season_pattern',
    'baseline_soils', 'regional_hazards', 'citations'
  ])) continue;
  if (validRegionIds.has(reg.region_id)) err(rel, `duplicate region_id "${reg.region_id}"`);
  validRegionIds.add(reg.region_id);
  if (!Array.isArray(reg.usda_zones) || reg.usda_zones.length === 0) {
    err(rel, 'usda_zones must be a non-empty array');
  } else {
    for (const zid of reg.usda_zones) {
      if (!validZoneIds.has(zid)) err(rel, `usda_zone "${zid}" not found in usda-zones.json`);
    }
  }
  if (!ALLOWED_MOISTURE_REGIMES.has(reg.moisture_regime)) {
    err(rel, `invalid moisture_regime "${reg.moisture_regime}"`);
  }
  if (!ALLOWED_SEASON_PATTERNS.has(reg.season_pattern)) {
    err(rel, `invalid season_pattern "${reg.season_pattern}"`);
  }
  if (!isNum(reg.ahs_heat_zone) || reg.ahs_heat_zone < 1 || reg.ahs_heat_zone > 12) {
    err(rel, `ahs_heat_zone must be 1..12`);
  }
  if (!isNum(reg.modern_heat_days_over_86f) || reg.modern_heat_days_over_86f < 0) {
    err(rel, `modern_heat_days_over_86f must be >= 0`);
  }
  checkRequired(`${rel}.chill_hours_range`, reg.chill_hours_range, ['min_hours', 'max_hours']);
  if (checkRequired(`${rel}.frost_dates`, reg.frost_dates, ['spring', 'fall'])) {
    checkRequired(`${rel}.frost_dates.spring`, reg.frost_dates.spring, ['p10', 'p50', 'p90']);
    checkRequired(`${rel}.frost_dates.fall`, reg.frost_dates.fall, ['p10', 'p50', 'p90']);
  }
  if (!Array.isArray(reg.monthly_temp_curve_f) || reg.monthly_temp_curve_f.length !== 12) {
    err(rel, 'monthly_temp_curve_f must have exactly 12 monthly entries');
  }
  if (!Array.isArray(reg.citations) || reg.citations.length === 0) {
    err(rel, 'citations must be a non-empty array');
  }
  if (reg.display_name) checkUserFacingText(`${rel}.display_name`, reg.display_name);
  if (reg.climate_summary) checkUserFacingText(`${rel}.climate_summary`, reg.climate_summary);
}

// 6. Validate library/species/ (may be empty in Phase 0)
const speciesFiles = listJsonFiles(path.join(LIB, 'species'));
const validSpeciesIds = new Set();
let hasRegionalOverlayData = false;

if (speciesFiles.length > 0 && !allPhase0Verified) {
  err('phase-gate', 'library/species/ contains records before all phase_0_regions in queue.json are "verified"');
}
if (hasPhase2QueueEntries && !allPhase0Verified) {
  err('phase-gate', 'phase_2_regional_overlays is non-empty before all phase_0_regions in queue.json are "verified"');
}

for (const sf of speciesFiles) {
  const rel = path.relative(ROOT, sf);
  const sp = readJson(sf, rel);
  if (!sp) continue;
  if (!checkRequired(rel, sp, [
    'id', 'common_name', 'short_label', 'scientific_name', 'botanical_family',
    'plant_role', 'guild_roles', 'lifecycle', 'lifecycle_zone_mode',
    'phenology', 'geometry', 'soil_ecology', 'cultivation',
    'thermal_envelope', 'container_specs', 'safety', 'suitability_envelope',
    'regional_notes'
  ])) continue;

  if (validSpeciesIds.has(sp.id)) err(rel, `duplicate species id "${sp.id}"`);
  validSpeciesIds.add(sp.id);

  if (!validFamilies.has(sp.botanical_family)) {
    err(rel, `botanical_family "${sp.botanical_family}" is not in canonical enum`);
  }
  if (!ALLOWED_LIFECYCLE_MODES.has(sp.lifecycle_zone_mode)) {
    err(rel, `invalid lifecycle_zone_mode "${sp.lifecycle_zone_mode}"`);
  }

  // Phenology & geometry & soil_ecology & thermal_envelope
  checkRequired(`${rel}.phenology`, sp.phenology, ['gdd_base_f', 'gdd_to_culinary', 'frost_kill_f', 'bolt_temp_f']);
  checkRequired(`${rel}.geometry`, sp.geometry, [
    'canopy_stratum', 'extinction_k', 'spacing_in', 'footprint_fu', 'trellis_fu', 'mature_dims_in'
  ]);
  checkRequired(`${rel}.soil_ecology`, sp.soil_ecology, [
    'root_depth_class', 'ph_range', 'amf_host', 'n_fixer', 'drainage_sensitivity'
  ]);
  checkRequired(`${rel}.thermal_envelope`, sp.thermal_envelope, [
    'min_soil_germ_f', 'opt_soil_germ_f', 'optimal_air_f', 'bolt_or_drop_temp_f'
  ]);
  checkRequired(`${rel}.container_specs`, sp.container_specs, [
    'suitable', 'min_depth_in', 'min_volume_gal', 'overwinter_zone_penalty'
  ]);
  checkRequired(`${rel}.suitability_envelope`, sp.suitability_envelope, [
    'winter_min_f', 'summer_heat_days_max', 'chill_hours_min', 'chill_hours_max',
    'humidity_blight_risk', 'ph_optimal', 'ph_tolerable'
  ]);
  if (sp.suitability_envelope && !ALLOWED_HUMIDITY_RISK.has(sp.suitability_envelope.humidity_blight_risk)) {
    err(rel, `invalid humidity_blight_risk "${sp.suitability_envelope.humidity_blight_risk}"`);
  }

  // Thermal field consistency
  if (isObj(sp.phenology) && isObj(sp.thermal_envelope)) {
    const pMinGerm = sp.phenology.min_soil_germ_f;
    const tMinGerm = sp.thermal_envelope.min_soil_germ_f;
    if (isNum(pMinGerm) && isNum(tMinGerm) && pMinGerm !== tMinGerm) {
      err(rel, `thermal drift: phenology.min_soil_germ_f (${pMinGerm}) !== thermal_envelope.min_soil_germ_f (${tMinGerm})`);
    }
    const pBolt = sp.phenology.bolt_temp_f;
    const tBolt = sp.thermal_envelope.bolt_or_drop_temp_f;
    if (isNum(pBolt) && isNum(tBolt) && pBolt !== tBolt) {
      err(rel, `thermal drift: phenology.bolt_temp_f (${pBolt}) !== thermal_envelope.bolt_or_drop_temp_f (${tBolt})`);
    }
  }

  // Safety completeness & AI-02 toxic lookalike gate
  if (checkRequired(`${rel}.safety`, sp.safety, [
    'pet_toxicity', 'human_edible_parts', 'toxic_parts', 'toxic_lookalike_warning', 'safety_flags'
  ])) {
    if (!ALLOWED_PET_TOXICITY.has(sp.safety.pet_toxicity)) {
      err(`${rel}.safety`, `invalid pet_toxicity "${sp.safety.pet_toxicity}"`);
    }
    if (!Array.isArray(sp.safety.human_edible_parts)) {
      err(`${rel}.safety`, 'human_edible_parts must be an array');
    }
    const needsLookalike = sp.plant_role === 'yard_forage' || sp.botanical_family === 'Apiaceae';
    if (needsLookalike && !isStr(sp.safety.toxic_lookalike_warning)) {
      err(`${rel}.safety`, 'AI-02 gate: non-empty toxic_lookalike_warning required for yard_forage or Apiaceae');
    }
    if (isStr(sp.safety.toxic_lookalike_warning)) {
      checkUserFacingText(`${rel}.safety.toxic_lookalike_warning`, sp.safety.toxic_lookalike_warning);
    }
  }

  if (isObj(sp.cultivation) && isStr(sp.cultivation.notes)) {
    checkUserFacingText(`${rel}.cultivation.notes`, sp.cultivation.notes);
  }

  // Regional notes checks
  if (!Array.isArray(sp.regional_notes)) {
    err(rel, 'regional_notes must be an array');
  } else {
    if (sp.regional_notes.length > 0) hasRegionalOverlayData = true;
    sp.regional_notes.forEach((rn, i) => {
      const rnScope = `${rel}[regional_notes[${i}]]`;
      if (!checkRequired(rnScope, rn, [
        'region_id', 'baseline_rating', 'ecological_status', 'struggle_codes',
        'mitigations', 'regional_pests', 'thrive_summary', 'struggle_summary', 'citations'
      ])) return;
      if (!validRegionIds.has(rn.region_id)) {
        err(rnScope, `region_id "${rn.region_id}" not found in library/regions/`);
      }
      if (!validRatings.has(rn.baseline_rating)) {
        err(rnScope, `invalid baseline_rating "${rn.baseline_rating}"`);
      }
      if (!validEcoStatuses.has(rn.ecological_status)) {
        err(rnScope, `invalid ecological_status "${rn.ecological_status}"`);
      }
      if (!Array.isArray(rn.struggle_codes) || !Array.isArray(rn.mitigations)) {
        err(rnScope, 'struggle_codes and mitigations must be arrays');
      } else {
        for (const sc of rn.struggle_codes) {
          if (!validStruggleCodes.has(sc)) err(rnScope, `unknown struggle_code "${sc}"`);
        }
        for (const m of rn.mitigations) {
          if (!validMitigations.has(m)) err(rnScope, `unknown mitigation "${m}"`);
          checkFifraText(`${rnScope}.mitigations`, m);
        }
        if (['GROWS_WITH_CARE', 'MARGINAL_STRUGGLES'].includes(rn.baseline_rating)) {
          if (rn.struggle_codes.length < 1) {
            err(rnScope, `${rn.baseline_rating} requires >= 1 struggle_code`);
          }
          if (rn.mitigations.length < 1) {
            err(rnScope, `${rn.baseline_rating} requires >= 1 mitigation`);
          }
        }
      }
      checkUserFacingText(`${rnScope}.thrive_summary`, rn.thrive_summary);
      checkUserFacingText(`${rnScope}.struggle_summary`, rn.struggle_summary);
    });
  }
}

if (hasRegionalOverlayData && !allPhase0Verified) {
  err('phase-gate', 'species regional_notes exist before all phase_0_regions in queue.json are "verified"');
}

// 7. Validate library/relationships/plant-relationships.json
const relPath = path.join(LIB, 'relationships', 'plant-relationships.json');
const relDoc = readJson(relPath, 'library/relationships/plant-relationships.json');
const usingSpeciesFiles = speciesFiles.length > 0;
const relIdPool = usingSpeciesFiles ? validSpeciesIds : queueCoreSpeciesIds;
const relPoolLabel = usingSpeciesFiles ? 'library/species/' : 'library/queue.json (phase_1a_core_migration)';

if (relDoc) {
  const scope = 'library/relationships/plant-relationships.json';
  checkRequired(scope, relDoc, ['relationships']);
  if (!Array.isArray(relDoc.relationships)) {
    err(scope, 'relationships must be an array');
  } else {
    relDoc.relationships.forEach((r, i) => {
      const rScope = `${scope}[relationships[${i}]]`;
      if (!checkRequired(rScope, r, ['plant_a', 'plant_b', 'type', 'category', 'reason'])) return;
      if (!relIdPool.has(r.plant_a)) {
        err(rScope, `plant_a "${r.plant_a}" not found in ${relPoolLabel}`);
      }
      if (!relIdPool.has(r.plant_b)) {
        err(rScope, `plant_b "${r.plant_b}" not found in ${relPoolLabel}`);
      }
      if (r.plant_a === r.plant_b) {
        err(rScope, `self-relationship not allowed for "${r.plant_a}"`);
      }
      if (!ALLOWED_REL_TYPES.has(r.type)) {
        err(rScope, `invalid relationship type "${r.type}"`);
      }
      checkUserFacingText(`${rScope}.reason`, r.reason);
    });
  }
}

// Ensure extra JSON files in library/regions/ and library/species/ aren't silently skipped
for (const w of warnings) console.warn(w);

if (errors.length > 0) {
  for (const e of errors) console.error(e);
  console.error(`\nValidation FAILED with ${errors.length} error(s) and ${warnings.length} warning(s).`);
  process.exit(1);
}

const phaseLabel = allPhase0Verified ? 'Phase 1/2 open' : 'Phase 0 active (species/overlays gated)';
console.log(
  `Validation PASSED: ${schemaFiles.length} schemas, ${validZoneIds.size} USDA zones, `
  + `${regionFiles.length} regions, ${speciesFiles.length} species, `
  + `${relDoc?.relationships?.length || 0} relationships (checked vs ${relPoolLabel}). `
  + `Gate: ${phaseLabel}. Warnings: ${warnings.length}.`
);
