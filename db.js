// My Garden Tracking v0.2.1 — Local SQLite Schema v2, Migrations, Plantings CRUD & Backups
import {
  saveSqliteSnapshot, loadSqliteSnapshot, getAllPhotoBlobs, savePhotoBlob, clearAllMedia
} from './media-store.js?v=0.2.1';
import { BED_TYPES } from './bed-utils.js?v=0.2.1';

export const APP_VERSION = '0.2.1';
export const SCHEMA_VERSION = 2;

const SQL_WASM_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
const BED_TYPE_VALUES = BED_TYPES.map((t) => t.value);
const BED_TYPE_CHECK_SQL = BED_TYPE_VALUES.map((v) => `'${v}'`).join(', ');

const GARDEN_BEDS_COLS_SQL = `
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  bed_type TEXT NOT NULL DEFAULT 'raised_bed' CHECK (bed_type IN (${BED_TYPE_CHECK_SQL})),
  shape TEXT NOT NULL DEFAULT 'rectangular', keyhole_preset TEXT,
  length_ft REAL, width_ft REAL, height_ft REAL, diameter_ft REAL,
  compost_basket_diameter_ft REAL, volume_gal REAL, container_count INTEGER DEFAULT 1, area_sqft REAL,
  sun_exposure TEXT, orientation TEXT,
  has_outside_companions INTEGER NOT NULL DEFAULT 0, outside_companions_notes TEXT, soil_baseline_notes TEXT,
  on_canvas INTEGER NOT NULL DEFAULT 0, x_in REAL, y_in REAL, rotation_deg REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
`;

const BASE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS user_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1), display_name TEXT DEFAULT '', hardiness_zone TEXT DEFAULT '',
  unit_system TEXT NOT NULL DEFAULT 'imperial', last_spring_frost_mmdd TEXT DEFAULT '',
  first_fall_frost_mmdd TEXT DEFAULT '', updated_at TEXT
);
CREATE TABLE IF NOT EXISTS yard_layouts (
  id INTEGER PRIMARY KEY CHECK (id = 1), yard_width_in REAL NOT NULL DEFAULT 480,
  yard_height_in REAL NOT NULL DEFAULT 360, backdrop_blob_key TEXT, pixels_per_inch REAL, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS garden_beds (${GARDEN_BEDS_COLS_SQL});
CREATE TABLE IF NOT EXISTS bed_photos (
  id TEXT PRIMARY KEY, bed_id TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  local_blob_key TEXT NOT NULL, photo_role TEXT NOT NULL DEFAULT 'setup', mime_type TEXT,
  width_px INTEGER, height_px INTEGER, byte_size INTEGER, captured_at TEXT NOT NULL,
  ai_status TEXT NOT NULL DEFAULT 'pending', deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS bed_plantings (
  id TEXT PRIMARY KEY, bed_id TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  plant_id TEXT NOT NULL, variety_name TEXT, quantity INTEGER NOT NULL DEFAULT 1,
  planting_method TEXT NOT NULL DEFAULT 'transplant', spot_label TEXT, x_in REAL, y_in REAL,
  status TEXT NOT NULL DEFAULT 'active', planted_at TEXT NOT NULL, ended_at TEXT,
  notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bed_photos_bed ON bed_photos(bed_id);
CREATE INDEX IF NOT EXISTS idx_bed_plantings_bed ON bed_plantings(bed_id);
`;

const ADDITIVE_COLS = {
  user_settings: [
    ['unit_system', "TEXT NOT NULL DEFAULT 'imperial'"],
    ['last_spring_frost_mmdd', "TEXT DEFAULT ''"],
    ['first_fall_frost_mmdd', "TEXT DEFAULT ''"],
    ['updated_at', 'TEXT']
  ],
  garden_beds: [
    ['on_canvas', 'INTEGER NOT NULL DEFAULT 0'], ['x_in', 'REAL'],
    ['y_in', 'REAL'], ['rotation_deg', 'REAL NOT NULL DEFAULT 0'], ['sort_order', 'INTEGER NOT NULL DEFAULT 0']
  ],
  bed_plantings: [
    ['variety_name', 'TEXT'], ['planting_method', "TEXT NOT NULL DEFAULT 'transplant'"],
    ['spot_label', 'TEXT'], ['x_in', 'REAL'], ['y_in', 'REAL'],
    ['status', "TEXT NOT NULL DEFAULT 'active'"], ['ended_at', 'TEXT'], ['notes', 'TEXT'],
    ['created_at', "TEXT NOT NULL DEFAULT ''"], ['updated_at', "TEXT NOT NULL DEFAULT ''"], ['deleted_at', 'TEXT']
  ]
};

let SQL = null;
let db = null;

const nowIso = () => new Date().toISOString();

export function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/* ---------- Low-Level SQLite Helpers ---------- */

function queryAll(targetDb, sql, params = []) {
  const stmt = targetDb.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

const queryOne = (targetDb, sql, params = []) => queryAll(targetDb, sql, params)[0] || null;
const tableColumns = (targetDb, tbl) => new Set(queryAll(targetDb, `PRAGMA table_info(${tbl})`).map((r) => r.name));
const persist = async () => { if (db) await saveSqliteSnapshot(db.export()); };

async function withTx(fn) {
  db.run('BEGIN TRANSACTION');
  try {
    const res = fn();
    db.run('COMMIT');
    await persist();
    return res;
  } catch (err) {
    try { db.run('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

/* ---------- Automatic Schema Migrations (v0.1.0 -> v0.1.1 -> v0.2.0) ---------- */

function rebuildGardenBedsForWalipini(targetDb) {
  const meta = queryOne(targetDb, "SELECT sql FROM sqlite_master WHERE type='table' AND name='garden_beds'");
  if (!meta?.sql || meta.sql.includes("'walipini'")) return;
  const existingCols = [...tableColumns(targetDb, 'garden_beds')];
  targetDb.run('PRAGMA foreign_keys = OFF');
  targetDb.run('BEGIN TRANSACTION');
  try {
    targetDb.run(`CREATE TABLE garden_beds_v2 (${GARDEN_BEDS_COLS_SQL})`);
    const targetCols = tableColumns(targetDb, 'garden_beds_v2');
    const shared = existingCols.filter((c) => targetCols.has(c));
    if (shared.length) {
      const cols = shared.join(', ');
      targetDb.run(`INSERT INTO garden_beds_v2 (${cols}) SELECT ${cols} FROM garden_beds`);
    }
    targetDb.run('DROP TABLE garden_beds');
    targetDb.run('ALTER TABLE garden_beds_v2 RENAME TO garden_beds');
    targetDb.run('COMMIT');
  } catch (err) {
    try { targetDb.run('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    targetDb.run('PRAGMA foreign_keys = ON');
  }
}

function runMigrations(targetDb) {
  targetDb.run('PRAGMA foreign_keys = ON');
  targetDb.run(BASE_SCHEMA_SQL);
  rebuildGardenBedsForWalipini(targetDb);
  for (const [table, defs] of Object.entries(ADDITIVE_COLS)) {
    const cols = tableColumns(targetDb, table);
    for (const [col, def] of defs) {
      if (!cols.has(col)) targetDb.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  }
  const ts = nowIso();
  targetDb.run("INSERT OR IGNORE INTO user_settings (id, display_name, unit_system, updated_at) VALUES (1, '', 'imperial', ?)", [ts]);
  targetDb.run('INSERT OR IGNORE INTO yard_layouts (id, yard_width_in, yard_height_in, updated_at) VALUES (1, 480, 360, ?)', [ts]);
  targetDb.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', ['schema_version', String(SCHEMA_VERSION)]);
}

/* ---------- Database Lifecycle ---------- */

async function loadSqlJs() {
  if (SQL) return SQL;
  if (typeof window.initSqlJs !== 'function') throw new Error('sql.js loader unavailable.');
  SQL = await window.initSqlJs({ locateFile: (file) => `${SQL_WASM_CDN}${file}` });
  return SQL;
}

export async function initDatabase() {
  await loadSqlJs();
  const savedBytes = await loadSqliteSnapshot();
  db = savedBytes ? new SQL.Database(new Uint8Array(savedBytes)) : new SQL.Database();
  runMigrations(db);
  await persist();
  return db;
}

/* ---------- App Meta, Settings & Yard Layout ---------- */

export const getMeta = (key) => queryOne(db, 'SELECT value FROM app_meta WHERE key = ?', [key])?.value ?? null;
export const setMeta = (key, val) => withTx(() => db.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [key, String(val)]));

export function getUserSettings() {
  return queryOne(db, 'SELECT * FROM user_settings WHERE id = 1') || {
    id: 1, display_name: '', hardiness_zone: '', unit_system: 'imperial',
    last_spring_frost_mmdd: '', first_fall_frost_mmdd: ''
  };
}

export async function saveUserSettings(patch) {
  const cur = getUserSettings();
  await withTx(() => db.run(
    `UPDATE user_settings SET display_name = ?, hardiness_zone = ?, unit_system = ?,
       last_spring_frost_mmdd = ?, first_fall_frost_mmdd = ?, updated_at = ? WHERE id = 1`,
    [
      patch.display_name ?? cur.display_name ?? '', patch.hardiness_zone ?? cur.hardiness_zone ?? '',
      patch.unit_system || cur.unit_system || 'imperial',
      patch.last_spring_frost_mmdd ?? cur.last_spring_frost_mmdd ?? '',
      patch.first_fall_frost_mmdd ?? cur.first_fall_frost_mmdd ?? '', nowIso()
    ]
  ));
}

export function getYardLayout() {
  return queryOne(db, 'SELECT * FROM yard_layouts WHERE id = 1') || {
    id: 1, yard_width_in: 480, yard_height_in: 360, backdrop_blob_key: null, pixels_per_inch: null
  };
}

export async function saveYardLayout(patch) {
  const cur = getYardLayout();
  await withTx(() => db.run(
    `UPDATE yard_layouts SET yard_width_in = ?, yard_height_in = ?, backdrop_blob_key = ?,
       pixels_per_inch = ?, updated_at = ? WHERE id = 1`,
    [
      patch.yard_width_in ?? cur.yard_width_in ?? 480, patch.yard_height_in ?? cur.yard_height_in ?? 360,
      patch.backdrop_blob_key !== undefined ? patch.backdrop_blob_key : cur.backdrop_blob_key,
      patch.pixels_per_inch !== undefined ? patch.pixels_per_inch : cur.pixels_per_inch, nowIso()
    ]
  ));
}

/* ---------- Garden Beds CRUD ---------- */

const hydrateBed = (row) => (row ? {
  ...row,
  has_outside_companions: Boolean(row.has_outside_companions),
  on_canvas: Boolean(row.on_canvas)
} : null);

export function listBeds() {
  return queryAll(db, `
    SELECT b.*,
      (SELECT COUNT(*) FROM bed_photos p WHERE p.bed_id = b.id AND p.deleted_at IS NULL) AS photo_count,
      (SELECT p.local_blob_key FROM bed_photos p WHERE p.bed_id = b.id AND p.deleted_at IS NULL ORDER BY p.captured_at DESC LIMIT 1) AS cover_blob_key
    FROM garden_beds b WHERE b.deleted_at IS NULL ORDER BY b.sort_order ASC, b.created_at ASC
  `).map(hydrateBed);
}

export const getBed = (id) => hydrateBed(queryOne(db, 'SELECT * FROM garden_beds WHERE id = ? AND deleted_at IS NULL', [id]));

export async function createBedsBatch(count) {
  const n = Math.min(50, Math.max(1, parseInt(count, 10) || 1));
  const existing = queryOne(db, 'SELECT COUNT(*) AS c FROM garden_beds WHERE deleted_at IS NULL')?.c || 0;
  const ids = [];
  const ts = nowIso();
  await withTx(() => {
    for (let i = 0; i < n; i += 1) {
      const id = makeId();
      ids.push(id);
      db.run(
        `INSERT INTO garden_beds (id, name, bed_type, shape, sort_order, created_at, updated_at)
         VALUES (?, ?, 'raised_bed', 'rectangular', ?, ?, ?)`,
        [id, `Garden Bed ${existing + i + 1}`, existing + i, ts, ts]
      );
    }
  });
  return ids;
}

export async function updateBed(id, d) {
  const safeType = BED_TYPE_VALUES.includes(d.bed_type) ? d.bed_type : 'raised_bed';
  await withTx(() => db.run(
    `UPDATE garden_beds SET name = ?, bed_type = ?, shape = ?, keyhole_preset = ?,
       length_ft = ?, width_ft = ?, height_ft = ?, diameter_ft = ?,
       compost_basket_diameter_ft = ?, volume_gal = ?, container_count = ?, area_sqft = ?,
       sun_exposure = ?, orientation = ?, has_outside_companions = ?,
       outside_companions_notes = ?, soil_baseline_notes = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    [
      d.name || 'Garden Bed', safeType, d.shape || 'rectangular', d.keyhole_preset ?? null,
      d.length_ft ?? null, d.width_ft ?? null, d.height_ft ?? null, d.diameter_ft ?? null,
      d.compost_basket_diameter_ft ?? null, d.volume_gal ?? null, d.container_count ?? 1, d.area_sqft ?? null,
      d.sun_exposure ?? null, d.orientation ?? null, d.has_outside_companions ? 1 : 0,
      d.outside_companions_notes ?? null, d.soil_baseline_notes ?? null, nowIso(), id
    ]
  ));
}

export async function updateBedSpatial(id, patch) {
  const cur = getBed(id);
  if (!cur) return;
  const pick = (k) => (patch[k] !== undefined ? patch[k] : cur[k]);
  await withTx(() => db.run(
    `UPDATE garden_beds SET on_canvas = ?, x_in = ?, y_in = ?, rotation_deg = ?,
       length_ft = ?, width_ft = ?, diameter_ft = ?, area_sqft = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    [
      pick('on_canvas') ? 1 : 0, pick('x_in'), pick('y_in'), pick('rotation_deg') ?? 0,
      pick('length_ft'), pick('width_ft'), pick('diameter_ft'), pick('area_sqft'), nowIso(), id
    ]
  ));
}

export async function softDeleteBed(id) {
  const ts = nowIso();
  await withTx(() => {
    db.run('UPDATE garden_beds SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]);
    db.run('UPDATE bed_photos SET deleted_at = ? WHERE bed_id = ? AND deleted_at IS NULL', [ts, id]);
    db.run('UPDATE bed_plantings SET deleted_at = ?, updated_at = ? WHERE bed_id = ? AND deleted_at IS NULL', [ts, ts, id]);
  });
}

/* ---------- Bed Photos & Plantings CRUD ---------- */

export const listBedPhotos = (bedId) =>
  queryAll(db, 'SELECT * FROM bed_photos WHERE bed_id = ? AND deleted_at IS NULL ORDER BY captured_at DESC', [bedId]);

export async function addBedPhoto({ bedId, localBlobKey, mimeType, widthPx, heightPx, byteSize, photoRole = 'setup' }) {
  const id = makeId();
  await withTx(() => db.run(
    `INSERT INTO bed_photos (id, bed_id, local_blob_key, photo_role, mime_type, width_px, height_px, byte_size, captured_at, ai_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [id, bedId, localBlobKey, photoRole, mimeType || 'image/webp', widthPx ?? null, heightPx ?? null, byteSize ?? null, nowIso()]
  ));
  return id;
}

export const softDeleteBedPhoto = (photoId) =>
  withTx(() => db.run('UPDATE bed_photos SET deleted_at = ? WHERE id = ?', [nowIso(), photoId]));

export const listBedPlantings = (bedId) =>
  queryAll(db, 'SELECT * FROM bed_plantings WHERE bed_id = ? AND deleted_at IS NULL ORDER BY planted_at DESC, created_at DESC', [bedId]);

export async function addBedPlanting(d) {
  const id = d.id || makeId();
  const ts = nowIso();
  await withTx(() => db.run(
    `INSERT INTO bed_plantings
      (id, bed_id, plant_id, variety_name, quantity, planting_method, spot_label, x_in, y_in, status, planted_at, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, d.bed_id, d.plant_id, d.variety_name ?? null, Math.max(1, parseInt(d.quantity, 10) || 1),
      d.planting_method || 'transplant', d.spot_label ?? null, d.x_in ?? null, d.y_in ?? null,
      d.status || 'active', d.planted_at || ts.slice(0, 10), d.notes ?? null, ts, ts
    ]
  ));
  return id;
}

export async function addBedPlantingsBatch(items) {
  if (!Array.isArray(items) || !items.length) return [];
  const ts = nowIso();
  const ids = [];
  await withTx(() => {
    for (const d of items) {
      const id = d.id || makeId();
      ids.push(id);
      db.run(
        `INSERT INTO bed_plantings
          (id, bed_id, plant_id, variety_name, quantity, planting_method, spot_label, x_in, y_in, status, planted_at, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, d.bed_id, d.plant_id, d.variety_name ?? null, Math.max(1, parseInt(d.quantity, 10) || 1),
          d.planting_method || 'direct_sow', d.spot_label ?? null, d.x_in ?? null, d.y_in ?? null,
          d.status || 'active', d.planted_at || ts.slice(0, 10), d.notes ?? null, ts, ts
        ]
      );
    }
  });
  return ids;
}

export async function updateBedPlanting(id, patch) {
  const cur = queryOne(db, 'SELECT * FROM bed_plantings WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!cur) return;
  const pick = (k) => (patch[k] !== undefined ? patch[k] : cur[k]);
  const nextStatus = patch.status ?? cur.status ?? 'active';
  const ts = nowIso();
  const endedAt = nextStatus === 'active' ? null : (patch.ended_at ?? cur.ended_at ?? ts.slice(0, 10));
  await withTx(() => db.run(
    `UPDATE bed_plantings SET variety_name = ?, quantity = ?, planting_method = ?, spot_label = ?,
       x_in = ?, y_in = ?, status = ?, planted_at = ?, ended_at = ?, notes = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    [
      pick('variety_name'), Math.max(1, parseInt(pick('quantity'), 10) || 1),
      pick('planting_method') || 'transplant', pick('spot_label'), pick('x_in'), pick('y_in'),
      nextStatus, pick('planted_at'), endedAt, pick('notes'), ts, id
    ]
  ));
}

export async function softDeleteBedPlanting(id) {
  const ts = nowIso();
  await withTx(() => db.run('UPDATE bed_plantings SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]));
}

/* ---------- Storage Stats, Backups & Reset ---------- */

export function getStorageStats() {
  return {
    schemaVersion: Number(getMeta('schema_version')) || SCHEMA_VERSION,
    bedCount: queryOne(db, 'SELECT COUNT(*) AS c FROM garden_beds WHERE deleted_at IS NULL')?.c || 0,
    photoCount: queryOne(db, 'SELECT COUNT(*) AS c FROM bed_photos WHERE deleted_at IS NULL')?.c || 0,
    plantingCount: queryOne(db, 'SELECT COUNT(*) AS c FROM bed_plantings WHERE deleted_at IS NULL')?.c || 0
  };
}

export const exportRawSqliteBytes = () => db.export();

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

const blobToBase64 = async (blob) => (blob ? bytesToBase64(new Uint8Array(await blob.arrayBuffer())) : null);

export async function exportFullBackupJson() {
  const photoRecs = await getAllPhotoBlobs();
  const photos = [];
  for (const r of photoRecs) {
    photos.push({
      key: r.key, mimeType: r.mimeType || 'image/webp',
      fullBase64: await blobToBase64(r.fullBlob), thumbBase64: await blobToBase64(r.thumbBlob)
    });
  }
  return {
    app: 'My Garden Tracking', version: APP_VERSION, schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(), sqliteBase64: bytesToBase64(db.export()), photos
  };
}

export async function importFullBackupJson(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.sqliteBase64 !== 'string' || payload.sqliteBase64.length < 32) {
    throw new Error('Invalid backup structure.');
  }
  await loadSqlJs();
  const candidate = new SQL.Database(base64ToBytes(payload.sqliteBase64));
  try {
    const tables = new Set(queryAll(candidate, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name));
    if (!tables.has('garden_beds') || !tables.has('user_settings')) throw new Error('Backup missing required tables.');
    runMigrations(candidate);
    const decodedPhotos = (Array.isArray(payload.photos) ? payload.photos : [])
      .filter((p) => p?.key && p.fullBase64 && p.thumbBase64)
      .map((p) => {
        const mime = p.mimeType || 'image/webp';
        return {
          key: p.key, mimeType: mime,
          fullBlob: new Blob([base64ToBytes(p.fullBase64)], { type: mime }),
          thumbBlob: new Blob([base64ToBytes(p.thumbBase64)], { type: mime })
        };
      });
    const migratedBytes = candidate.export();
    if (db) db.close();
    db = candidate;
    await clearAllMedia();
    for (const p of decodedPhotos) await savePhotoBlob(p.key, p);
    await saveSqliteSnapshot(migratedBytes);
  } catch (err) {
    if (candidate !== db) candidate.close();
    throw err;
  }
}

export async function resetAllLocalData() {
  if (db) db.close();
  await clearAllMedia();
  await loadSqlJs();
  db = new SQL.Database();
  runMigrations(db);
  await persist();
}
