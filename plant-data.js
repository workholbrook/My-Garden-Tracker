// My Garden Tracking v0.2.0 (2B) — Declarative Botanical Catalog & Relationships (Zero DOM/DB)

export const CANONICAL_FAMILIES = [
  'Solanaceae', 'Brassicaceae', 'Cucurbitaceae', 'Fabaceae',
  'Apiaceae', 'Amaryllidaceae', 'Amaranthaceae', 'Asteraceae',
  'Lamiaceae', 'Poaceae', 'Polygonaceae', 'Asparagaceae', 'Rosaceae'
];

const makeSpecies = (
  id, common_name, short_label, scientific_name, botanical_family,
  plant_role, guild_roles, lifecycle, phenology, geometry, soil_ecology, cultivation
) => ({
  id, common_name, short_label, scientific_name, botanical_family,
  plant_role, guild_roles, lifecycle, phenology, geometry, soil_ecology, cultivation
});

export const PLANT_SPECIES = [
  makeSpecies(
    'tomato', 'Tomato', 'Tomato', 'Solanum lycopersicum', 'Solanaceae',
    'primary', ['fruiting_anchor'], 'annual',
    { frost_tolerance: 'tender', min_soil_germ_f: 65, frost_kill_f: 32, spring_window_frost_offset_days: [7, 45], fall_window_frost_offset_days: null, days_to_germinate: [5, 10], days_to_culinary: [65, 85], days_to_botanical_seed: 95, is_multi_harvest: true, gdd_base_f: 50, gdd_to_culinary: 1300 },
    { canopy_stratum: 'L2', spacing_in: 24, footprint_fu: 2.0, needs_support: true, mature_dims_in: { h: 72, w: 24, rd: 36 } },
    { root_depth_class: 'R3', ph_range: [6.0, 6.8], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 1.5, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: false },
    { propagation_methods: ['transplant'], safety_flags: ['TOXIC_LEAVES'], notes: 'Stake or cage early; avoid Solanaceae beds within 3–4 years.' }
  ),
  makeSpecies(
    'pepper', 'Sweet Pepper', 'Pepper', 'Capsicum annuum', 'Solanaceae',
    'primary', ['fruiting_anchor'], 'annual',
    { frost_tolerance: 'very_tender', min_soil_germ_f: 70, frost_kill_f: 32, spring_window_frost_offset_days: [14, 45], fall_window_frost_offset_days: null, days_to_germinate: [10, 21], days_to_culinary: [65, 80], days_to_botanical_seed: 95, is_multi_harvest: true, gdd_base_f: 55, gdd_to_culinary: 1200 },
    { canopy_stratum: 'L1', spacing_in: 18, footprint_fu: 1.0, needs_support: false, mature_dims_in: { h: 30, w: 18, rd: 24 } },
    { root_depth_class: 'R2', ph_range: [6.0, 6.8], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: false },
    { propagation_methods: ['transplant'], safety_flags: ['TOXIC_LEAVES'], notes: 'Wait until nights stay above 55°F before transplanting.' }
  ),
  makeSpecies(
    'pole_bean', 'Pole Bean', 'PoleBean', 'Phaseolus vulgaris', 'Fabaceae',
    'primary', ['nitrogen_fixer', 'vertical_vine'], 'annual',
    { frost_tolerance: 'tender', min_soil_germ_f: 60, frost_kill_f: 32, spring_window_frost_offset_days: [7, 65], fall_window_frost_offset_days: [-75, -60], days_to_germinate: [7, 10], days_to_culinary: [60, 70], days_to_botanical_seed: 95, is_multi_harvest: true, gdd_base_f: 50, gdd_to_culinary: 1150 },
    { canopy_stratum: 'L2', spacing_in: 6, footprint_fu: 0.5, needs_support: true, mature_dims_in: { h: 96, w: 14, rd: 30 } },
    { root_depth_class: 'R3', ph_range: [6.0, 6.8], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: true },
    { propagation_methods: ['direct_sow'], safety_flags: ['RHIZOBIA_INOCULANT_TIP'], notes: 'Active twiner; climbs 7–8 ft poles or sturdy corn stalks.' }
  ),
  makeSpecies(
    'cucumber', 'Cucumber', 'Cucumber', 'Cucumis sativus', 'Cucurbitaceae',
    'primary', ['vertical_vine'], 'annual',
    { frost_tolerance: 'tender', min_soil_germ_f: 65, frost_kill_f: 32, spring_window_frost_offset_days: [10, 60], fall_window_frost_offset_days: [-75, -55], days_to_germinate: [5, 10], days_to_culinary: [55, 65], days_to_botanical_seed: 85, is_multi_harvest: true, gdd_base_f: 55, gdd_to_culinary: 950 },
    { canopy_stratum: 'L2', spacing_in: 12, footprint_fu: 1.0, needs_support: true, mature_dims_in: { h: 60, w: 20, rd: 24 } },
    { root_depth_class: 'R2', ph_range: [6.0, 7.0], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 1.5, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Trellising saves floor space and improves airflow.' }
  ),
  makeSpecies(
    'basil', 'Sweet Basil', 'Basil', 'Ocimum basilicum', 'Lamiaceae',
    'companion', ['insectary', 'culinary_herb'], 'annual',
    { frost_tolerance: 'very_tender', min_soil_germ_f: 68, frost_kill_f: 38, spring_window_frost_offset_days: [10, 60], fall_window_frost_offset_days: null, days_to_germinate: [5, 10], days_to_culinary: [30, 60], days_to_botanical_seed: 90, is_multi_harvest: true, gdd_base_f: 50, gdd_to_culinary: 700 },
    { canopy_stratum: 'L0', spacing_in: 10, footprint_fu: 0.5, needs_support: false, mature_dims_in: { h: 18, w: 12, rd: 12 } },
    { root_depth_class: 'R1', ph_range: [6.0, 7.0], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Pinch flower buds to extend leaf harvest; great rim companion for tomatoes.' }
  ),
  makeSpecies(
    'marigold', 'French Marigold', 'Marigold', 'Tagetes patula', 'Asteraceae',
    'companion', ['insectary', 'trap_crop'], 'annual',
    { frost_tolerance: 'tender', min_soil_germ_f: 65, frost_kill_f: 32, spring_window_frost_offset_days: [0, 60], fall_window_frost_offset_days: null, days_to_germinate: [5, 7], days_to_culinary: [45, 60], days_to_botanical_seed: 80, is_multi_harvest: true, gdd_base_f: 50, gdd_to_culinary: 600 },
    { canopy_stratum: 'L0', spacing_in: 8, footprint_fu: 0.25, needs_support: false, mature_dims_in: { h: 12, w: 10, rd: 10 } },
    { root_depth_class: 'R1', ph_range: [6.0, 7.2], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 0.75, drainage_sensitivity: 'low', amf_host: true, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Attracts beneficial hoverflies and lacewings along bed borders.' }
  ),
  makeSpecies(
    'radish', 'Spring Radish', 'Radish', 'Raphanus sativus', 'Brassicaceae',
    'primary', ['relay_crop'], 'annual',
    { frost_tolerance: 'hardy', min_soil_germ_f: 45, frost_kill_f: 25, spring_window_frost_offset_days: [-35, -7], fall_window_frost_offset_days: [-45, -25], days_to_germinate: [3, 7], days_to_culinary: [22, 30], days_to_botanical_seed: 75, is_multi_harvest: false, gdd_base_f: 40, gdd_to_culinary: 450 },
    { canopy_stratum: 'L0', spacing_in: 3, footprint_fu: 0.1, needs_support: false, mature_dims_in: { h: 6, w: 4, rd: 6 } },
    { root_depth_class: 'R1', ph_range: [6.0, 7.0], sun_hours: { min: 4, ideal: 6 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: false, n_fixer: false },
    { propagation_methods: ['direct_sow'], safety_flags: [], notes: 'Fast relay crop to tuck around young transplants.' }
  ),
  makeSpecies(
    'carrot', 'Carrot', 'Carrot', 'Daucus carota', 'Apiaceae',
    'primary', ['root_crop'], 'biennial',
    { frost_tolerance: 'hardy', min_soil_germ_f: 45, frost_kill_f: 20, spring_window_frost_offset_days: [-21, 14], fall_window_frost_offset_days: [-80, -65], days_to_germinate: [12, 21], days_to_culinary: [65, 80], days_to_botanical_seed: 365, is_multi_harvest: false, gdd_base_f: 40, gdd_to_culinary: 1000 },
    { canopy_stratum: 'L0', spacing_in: 3, footprint_fu: 0.1, needs_support: false, mature_dims_in: { h: 12, w: 4, rd: 12 } },
    { root_depth_class: 'R2', ph_range: [6.0, 6.8], sun_hours: { min: 5, ideal: 8 }, water_in_per_week: 1.0, drainage_sensitivity: 'high', amf_host: true, n_fixer: false },
    { propagation_methods: ['direct_sow'], safety_flags: [], notes: 'Keep soil surface evenly moist until germination.' }
  ),
  makeSpecies(
    'spinach', 'Spinach', 'Spinach', 'Spinacia oleracea', 'Amaranthaceae',
    'primary', ['leafy_green'], 'annual',
    { frost_tolerance: 'hardy', min_soil_germ_f: 40, frost_kill_f: 20, spring_window_frost_offset_days: [-42, -14], fall_window_frost_offset_days: [-60, -35], days_to_germinate: [5, 14], days_to_culinary: [35, 45], days_to_botanical_seed: 75, is_multi_harvest: true, gdd_base_f: 38, gdd_to_culinary: 550 },
    { canopy_stratum: 'L0', spacing_in: 6, footprint_fu: 0.25, needs_support: false, mature_dims_in: { h: 8, w: 8, rd: 8 } },
    { root_depth_class: 'R1', ph_range: [6.5, 7.5], sun_hours: { min: 3, ideal: 6 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: false, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Ideal for cool spring, fall, or cold frames.' }
  ),
  makeSpecies(
    'lettuce', 'Leaf Lettuce', 'Lettuce', 'Lactuca sativa', 'Asteraceae',
    'primary', ['leafy_green', 'groundcover'], 'annual',
    { frost_tolerance: 'semi_hardy', min_soil_germ_f: 40, frost_kill_f: 26, spring_window_frost_offset_days: [-30, 14], fall_window_frost_offset_days: [-60, -35], days_to_germinate: [4, 10], days_to_culinary: [30, 50], days_to_botanical_seed: 80, is_multi_harvest: true, gdd_base_f: 40, gdd_to_culinary: 600 },
    { canopy_stratum: 'L0', spacing_in: 8, footprint_fu: 0.25, needs_support: false, mature_dims_in: { h: 8, w: 10, rd: 8 } },
    { root_depth_class: 'R1', ph_range: [6.0, 6.8], sun_hours: { min: 3, ideal: 6 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: true, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Cut-and-come-again outer leaves; likes afternoon shade in summer.' }
  ),
  makeSpecies(
    'garlic', 'Garlic', 'Garlic', 'Allium sativum', 'Amaryllidaceae',
    'primary', ['pest_repellent'], 'perennial',
    { frost_tolerance: 'hardy', min_soil_germ_f: 40, frost_kill_f: -20, spring_window_frost_offset_days: null, fall_window_frost_offset_days: [14, 42], days_to_germinate: [14, 30], days_to_culinary: [240, 270], days_to_botanical_seed: 270, is_multi_harvest: false, gdd_base_f: 40, gdd_to_culinary: 2000 },
    { canopy_stratum: 'L0', spacing_in: 6, footprint_fu: 0.25, needs_support: false, mature_dims_in: { h: 24, w: 6, rd: 12 } },
    { root_depth_class: 'R1', ph_range: [6.0, 7.0], sun_hours: { min: 6, ideal: 8 }, water_in_per_week: 0.75, drainage_sensitivity: 'high', amf_host: true, n_fixer: false },
    { propagation_methods: ['clove'], safety_flags: ['ALLIUM_PET_TOXIC'], notes: 'Plant cloves in fall 4–6 weeks before ground freezes; mulch deeply.' }
  ),
  makeSpecies(
    'kale', 'Kale', 'Kale', 'Brassica oleracea', 'Brassicaceae',
    'primary', ['leafy_green'], 'biennial',
    { frost_tolerance: 'hardy', min_soil_germ_f: 45, frost_kill_f: 10, spring_window_frost_offset_days: [-35, 14], fall_window_frost_offset_days: [-70, -45], days_to_germinate: [5, 10], days_to_culinary: [50, 65], days_to_botanical_seed: 365, is_multi_harvest: true, gdd_base_f: 40, gdd_to_culinary: 800 },
    { canopy_stratum: 'L1', spacing_in: 18, footprint_fu: 1.0, needs_support: false, mature_dims_in: { h: 24, w: 18, rd: 18 } },
    { root_depth_class: 'R2', ph_range: [6.0, 7.5], sun_hours: { min: 4, ideal: 6 }, water_in_per_week: 1.0, drainage_sensitivity: 'moderate', amf_host: false, n_fixer: false },
    { propagation_methods: ['direct_sow', 'transplant'], safety_flags: [], notes: 'Flavor sweetens after light autumn frosts.' }
  )
];

export const PLANT_RELATIONSHIPS = [
  { plant_a: 'tomato', plant_b: 'basil', type: 'synergy', category: 'guild', reason: 'Basil draws pollinators and thrives in tomato rim microclimates.' },
  { plant_a: 'tomato', plant_b: 'marigold', type: 'synergy', category: 'pest', reason: 'Marigolds attract beneficial hoverflies and lacewings near nightshades.' },
  { plant_a: 'tomato', plant_b: 'carrot', type: 'synergy', category: 'guild', reason: 'Deep taproots and shallow feeders share space cleanly.' },
  { plant_a: 'pole_bean', plant_b: 'cucumber', type: 'synergy', category: 'n_fix', reason: 'Legume roots associate with nitrogen-fixing rhizobia.' },
  { plant_a: 'pole_bean', plant_b: 'garlic', type: 'clash', category: 'allelopathy', reason: 'Alliums can stunt nearby bean growth in tight spacing.' },
  { plant_a: 'carrot', plant_b: 'garlic', type: 'synergy', category: 'pest', reason: 'Strong allium scent helps mask carrot foliage from rust flies.' }
];

const SPECIES_MAP = Object.fromEntries(PLANT_SPECIES.map((p) => [p.id, p]));

export const getPlantById = (id) => SPECIES_MAP[id] || null;
export const listPlantSpecies = () => PLANT_SPECIES;
export function getRelationshipsForPlant(plantId) {
  return PLANT_RELATIONSHIPS.filter((r) => r.plant_a === plantId || r.plant_b === plantId);
}
