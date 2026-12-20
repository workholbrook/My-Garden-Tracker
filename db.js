// My Garden Tracking v0.1.1 — Local SQLite Persistence, Migrations & Backups
import {
  saveSqliteSnapshot, loadSqliteSnapshot,
  getAllPhotoBlobs, savePhotoBlob, clearAllMedia
} from './media-store.js';
import { BED_TYPE_VALUES } from './bed-utils.js';

export const APP_VERSION = '0.1.1';
export const SCHEMA_VERSION = 1;

const SQL_WASM_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
const DEFAULT_MIME = 'image/webp';
const BED_TYPE_SQL_LIST = BED_TYPE_VALUES.map((v) => `'${v}'`).join(', ');
const AUDIT_COLS = 'created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT';

const SETTINGS_COLS = [
  'display_name', 'hardiness_zone', 'last_spring_frost_mmdd', 'first_fall_frost_mmdd', 'unit_system'
];

const BED_UPDATE_COLS = [
  'name', 'bed_type', 'shape', 'keyhole_preset', 'length_ft', 'width_ft', 'height_ft',
  'diameter_ft', 'compost_basket_diameter_ft', 'volume_gal', 'container_count', 'area_sqft',
  'sun_exposure', 'orientation', 'has_outside_companions', 'outside_companions_notes',
  'soil_baseline_notes'
];

const GARDEN_BEDS_COLS = ['id', 'sort_order', ...BED_UPDATE_COLS, 'is_archived', 'created_at', 'updated_at', 'deleted_at'];

let SQL = null;
let db = null;

export function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

const nowIso = () => new Date().toISOString();

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

const queryOne = (sql, params = []) => queryAll(sql, params)[0] || null;
const countRows = (table, whereSql) => queryOne(`SELECT COUNT(*) AS c FROM ${table} WHERE ${whereSql}`).c;
const setMetaRow = (key, value) => db.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [key, String(value)]);

function updateRow(table, id, columns, values, ts = nowIso()) {
  const assignments = [...columns.map((c) => `${c} = ?`), 'updated_at = ?'].join(', ');
  db.run(`UPDATE ${table} SET ${assignments} WHERE id = ?`, [...values, ts, id]);
}

function softDeleteWhere(table, column, id, ts) {
  db.run(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE ${column} = ?`, [ts, ts, id]);
}

async function persistDb() {
  await saveSqliteSnapshot(db.export());
}

export async function withTx(fn) {
  db.run('BEGIN TRANSACTION;');
  try {
    const result = fn();
    db.run('COMMIT;');
    await persistDb();
    return result;
  } catch (err) {
    try { db.run('ROLLBACK;'); } catch (_) { /* already closed */ }
    throw err;
  }
}

function gardenBedsTableSql(tableName = 'garden_beds') {
  return `
CREATE TABLE IF NOT EXISTS ${tableName} (
  id                         TEXT PRIMARY KEY,
  name                       TEXT NOT NULL,
  sort_order                 INTEGER NOT NULL DEFAULT 0,
  bed_type                   TEXT NOT NULL DEFAULT 'raised_bed' CHECK (bed_type IN (${BED_TYPE_SQL_LIST})),
  shape                      TEXT NOT NULL DEFAULT 'rectangular' CHECK (shape IN ('rectangular', 'circular', 'keyhole', 'container', 'irregular')),
  keyhole_preset             TEXT,
  length_ft                  REAL,
  width_ft                   REAL,
  height_ft                  REAL,
  diameter_ft                REAL,
  compost_basket_diameter_ft REAL,
  volume_gal                 REAL,
  container_count            INTEGER DEFAULT 1,
  area_sqft                  REAL,
  sun_exposure               TEXT CHECK (sun_exposure IN ('full_sun', 'part_shade', 'full_shade')),
  orientation                TEXT,
  has_outside_companions     INTEGER NOT NULL DEFAULT 0 CHECK (has_outside_companions IN (0, 1)),
  outside_companions_notes   TEXT,
  soil_baseline_notes        TEXT,
  is_archived                INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  ${AUDIT_COLS}
);`;
}

const SCHEMA_V1_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
  id                     TEXT PRIMARY KEY,
  display_name           TEXT NOT NULL DEFAULT '',
  hardiness_zone         TEXT NOT NULL DEFAULT '6a',
  last_spring_frost_mmdd TEXT NOT NULL DEFAULT '05-05',
  first_fall_frost_mmdd  TEXT NOT NULL DEFAULT '10-15',
  unit_system            TEXT NOT NULL DEFAULT 'imperial' CHECK (unit_system IN ('imperial', 'metric')),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);

${gardenBedsTableSql('garden_beds')}

CREATE TABLE IF NOT EXISTS bed_photos (
  id              TEXT PRIMARY KEY,
  bed_id          TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  planting_id     TEXT,
  local_blob_key  TEXT NOT NULL,
  cloud_url       TEXT,
  mime_type       TEXT NOT NULL DEFAULT 'image/webp',
  width_px        INTEGER,
  height_px       INTEGER,
  byte_size       INTEGER,
  captured_at     TEXT NOT NULL,
  photo_role      TEXT NOT NULL DEFAULT 'setup' CHECK (photo_role IN ('setup', 'progress', 'diagnostic', 'harvest')),
  caption         TEXT,
  ai_status       TEXT NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('pending', 'queued', 'analyzed', 'skipped')),
  ai_summary_json TEXT,
  analyzed_at     TEXT,
  ${AUDIT_COLS}
);

-- Sprint 2 tables provisioned cleanly in schema v1
CREATE TABLE IF NOT EXISTS plant_catalog (
  id                    TEXT PRIMARY KEY,
  common_name           TEXT NOT NULL,
  short_label           TEXT NOT NULL,
  scientific_name       TEXT,
  botanical_family      TEXT NOT NULL,
  plant_role            TEXT NOT NULL DEFAULT 'primary' CHECK (plant_role IN ('primary', 'companion', 'perennial_herb', 'cover_crop', 'yard_forage')),
  days_to_culinary_min  INTEGER,
  days_to_culinary_max  INTEGER,
  days_to_seed_maturity INTEGER,
  frost_tolerance       TEXT CHECK (frost_tolerance IN ('hardy', 'half_hardy', 'tender')),
  sun_need              TEXT CHECK (sun_need IN ('full_sun', 'part_shade', 'full_shade')),
  water_need            TEXT CHECK (water_need IN ('low', 'medium', 'high')),
  is_multi_harvest      INTEGER NOT NULL DEFAULT 0 CHECK (is_multi_harvest IN (0, 1)),
  is_custom             INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
  notes                 TEXT,
  ${AUDIT_COLS}
);

CREATE TABLE IF NOT EXISTS plant_relationships (
  id                TEXT PRIMARY KEY,
  plant_id_a        TEXT NOT NULL REFERENCES plant_catalog(id) ON DELETE CASCADE,
  plant_id_b        TEXT NOT NULL REFERENCES plant_catalog(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('synergy', 'clash')),
  reason            TEXT NOT NULL,
  UNIQUE (plant_id_a, plant_id_b, relationship_type),
  CHECK (plant_id_a <> plant_id_b)
);

CREATE TABLE IF NOT EXISTS bed_plantings (
  id              TEXT PRIMARY KEY,
  bed_id          TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  plant_id        TEXT NOT NULL REFERENCES plant_catalog(id) ON DELETE RESTRICT,
  variety_name    TEXT,
  quantity        INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  planting_method TEXT NOT NULL DEFAULT 'transplant' CHECK (planting_method IN ('direct_sown', 'transplant', 'volunteer', 'overwintered')),
  spot_label      TEXT,
  planted_at      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'harvested_out', 'chop_and_drop', 'seed_saved', 'winter_killed', 'removed')),
  ended_at        TEXT,
  notes           TEXT,
  ${AUDIT_COLS}
);

CREATE TABLE IF NOT EXISTS care_logs (
  id           TEXT PRIMARY KEY,
  bed_id       TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  planting_id  TEXT REFERENCES bed_plantings(id) ON DELETE SET NULL,
  action_type  TEXT NOT NULL CHECK (action_type IN ('water', 'compost_bed', 'side_dress', 'biochar', 'wood_ash', 'mulch', 'chop_and_drop', 'weed', 'prune', 'pest_treatment', 'soil_test', 'other')),
  action_date  TEXT NOT NULL,
  amount_value REAL,
  amount_unit  TEXT,
  notes        TEXT,
  ${AUDIT_COLS}
);

CREATE TABLE IF NOT EXISTS soil_readings (
  id                  TEXT PRIMARY KEY,
  bed_id              TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  care_log_id         TEXT REFERENCES care_logs(id) ON DELETE SET NULL,
  recorded_at         TEXT NOT NULL,
  ph                  REAL CHECK (ph BETWEEN 0.0 AND 14.0),
  moisture_level      TEXT,
  fertility_level     TEXT,
  soil_temp_f         REAL,
  light_level         TEXT,
  clay_pct_estimate   REAL CHECK (clay_pct_estimate BETWEEN 0 AND 100),
  organic_matter_note TEXT,
  ${AUDIT_COLS}
);

CREATE TABLE IF NOT EXISTS harvest_logs (
  id             TEXT PRIMARY KEY,
  planting_id    TEXT NOT NULL REFERENCES bed_plantings(id) ON DELETE CASCADE,
  bed_id         TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  harvest_date   TEXT NOT NULL,
  quantity       REAL NOT NULL CHECK (quantity > 0),
  unit           TEXT NOT NULL,
  quality_rating INTEGER CHECK (quality_rating BETWEEN 1 AND 5),
  saved_seeds    INTEGER NOT NULL DEFAULT 0 CHECK (saved_seeds IN (0, 1)),
  notes          TEXT,
  ${AUDIT_COLS}
);

CREATE INDEX IF NOT EXISTS idx_garden_beds_sort      ON garden_beds(sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_bed_photos_bed_date   ON bed_photos(bed_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_bed_plantings_bed     ON bed_plantings(bed_id, status);
CREATE INDEX IF NOT EXISTS idx_care_logs_bed_date    ON care_logs(bed_id, action_date DESC);
CREATE INDEX IF NOT EXISTS idx_harvest_logs_bed_date ON harvest_logs(bed_id, harvest_date DESC);
`;

async function upgradeGardenBedsCheckIfNeeded() {
  const ddl = queryOne("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'garden_beds'")?.sql || '';
  if (BED_TYPE_VALUES.every((v) => ddl.includes(`'${v}'`))) return;

  const colList = GARDEN_BEDS_COLS.join(', ');
  db.run('PRAGMA foreign_keys = OFF;');
  try {
    await withTx(() => {
      db.run('DROP TABLE IF EXISTS garden_beds_v011_new;');
      db.run(gardenBedsTableSql('garden_beds_v011_new'));
      db.run(`INSERT INTO garden_beds_v011_new (${colList}) SELECT ${colList} FROM garden_beds;`);
      db.run('DROP TABLE garden_beds;');
      db.run('ALTER TABLE garden_beds_v011_new RENAME TO garden_beds;');
      db.run('CREATE INDEX IF NOT EXISTS idx_garden_beds_sort ON garden_beds(sort_order, created_at);');
    });
  } finally {
    db.run('PRAGMA foreign_keys = ON;');
  }
}

async function runMigrations() {
  db.run('PRAGMA foreign_keys = ON;');
  db.run(SCHEMA_V1_SQL);
  await upgradeGardenBedsCheckIfNeeded();

  if (!queryOne("SELECT value FROM app_meta WHERE key = 'schema_version'")) {
    const ts = nowIso();
    await withTx(() => {
      setMetaRow('schema_version', SCHEMA_VERSION);
      setMetaRow('splash_seen', '0');
      setMetaRow('device_id', makeId());
      db.run(
        `INSERT INTO user_settings (id, display_name, hardiness_zone, last_spring_frost_mmdd, first_fall_frost_mmdd, unit_system, created_at, updated_at)
         VALUES (?, '', '6a', '05-05', '10-15', 'imperial', ?, ?)`,
        [makeId(), ts, ts]
      );
    });
  }
}

export async function initDatabase() {
  if (!window.initSqlJs) throw new Error('sql.js failed to load. Check internet connection for initial CDN load.');
  SQL = await window.initSqlJs({ locateFile: (file) => `${SQL_WASM_CDN}${file}` });
  const savedBytes = await loadSqliteSnapshot();
  db = savedBytes ? new SQL.Database(new Uint8Array(savedBytes)) : new SQL.Database();
  await runMigrations();
}

export const getMeta = (key) => queryOne('SELECT value FROM app_meta WHERE key = ?', [key])?.value ?? null;
export const setMeta = (key, value) => withTx(() => setMetaRow(key, value));
export const getUserSettings = () => queryOne('SELECT * FROM user_settings LIMIT 1');

export async function saveUserSettings(patch) {
  const current = getUserSettings();
  const normalized = { ...patch, unit_system: patch.unit_system ?? patch.units };
  const values = SETTINGS_COLS.map((c) => normalized[c] ?? current[c]);
  await withTx(() => updateRow('user_settings', current.id, SETTINGS_COLS, values));
}

export function listBeds() {
  return queryAll(
    `SELECT b.*,
            (SELECT COUNT(*) FROM bed_photos p WHERE p.bed_id = b.id AND p.deleted_at IS NULL) AS photo_count,
            (SELECT p.local_blob_key FROM bed_photos p WHERE p.bed_id = b.id AND p.deleted_at IS NULL ORDER BY p.captured_at DESC LIMIT 1) AS cover_blob_key
     FROM garden_beds b
     WHERE b.deleted_at IS NULL AND b.is_archived = 0
     ORDER BY b.sort_order ASC, b.created_at ASC`
  );
}

export const getBed = (id) => queryOne('SELECT * FROM garden_beds WHERE id = ? AND deleted_at IS NULL', [id]);

export async function createBedsBatch(count) {
  const existingCount = listBeds().length;
  const createdIds = [];
  const ts = nowIso();
  await withTx(() => {
    for (let i = 0; i < count; i += 1) {
      const id = makeId();
      const order = existingCount + i + 1;
      createdIds.push(id);
      db.run(
        `INSERT INTO garden_beds (id, name, sort_order, bed_type, shape, container_count, has_outside_companions, created_at, updated_at)
         VALUES (?, ?, ?, 'raised_bed', 'rectangular', 1, 0, ?, ?)`,
        [id, `Bed ${order}`, order, ts, ts]
      );
    }
  });
  return createdIds;
}

export async function updateBed(id, data) {
  const normalized = { ...data, container_count: data.container_count ?? 1, has_outside_companions: data.has_outside_companions ? 1 : 0 };
  const values = BED_UPDATE_COLS.map((c) => normalized[c] ?? null);
  await withTx(() => updateRow('garden_beds', id, BED_UPDATE_COLS, values));
}

export async function softDeleteBed(id) {
  const ts = nowIso();
  await withTx(() => {
    softDeleteWhere('garden_beds', 'id', id, ts);
    softDeleteWhere('bed_photos', 'bed_id', id, ts);
  });
}

export const listBedPhotos = (bedId) =>
  queryAll('SELECT * FROM bed_photos WHERE bed_id = ? AND deleted_at IS NULL ORDER BY captured_at DESC', [bedId]);

export async function addBedPhoto({
  bedId, localBlobKey, mimeType = DEFAULT_MIME, widthPx, heightPx, byteSize, photoRole = 'setup', caption = ''
}) {
  const id = makeId();
  const ts = nowIso();
  await withTx(() => {
    db.run(
      `INSERT INTO bed_photos (id, bed_id, local_blob_key, mime_type, width_px, height_px, byte_size, captured_at, photo_role, caption, ai_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [id, bedId, localBlobKey, mimeType, widthPx, heightPx, byteSize, ts, photoRole, caption, ts, ts]
    );
  });
  return id;
}

export const softDeleteBedPhoto = (photoId) => withTx(() => softDeleteWhere('bed_photos', 'id', photoId, nowIso()));

export function getStorageStats() {
  return {
    bedCount: countRows('garden_beds', 'deleted_at IS NULL AND is_archived = 0'),
    photoCount: countRows('bed_photos', 'deleted_at IS NULL'),
    schemaVersion: SCHEMA_VERSION
  };
}

/* ---------- Binary & Backup Helpers ---------- */

function uint8ToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function base64ToUint8(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const blobToBase64 = async (blob) => uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
const base64ToBlob = (b64, mimeType = DEFAULT_MIME) => new Blob([base64ToUint8(b64)], { type: mimeType });

export const exportRawSqliteBytes = () => db.export();

export async function exportFullBackupJson() {
  const photoRecords = await getAllPhotoBlobs();
  const photos = [];
  for (const item of photoRecords) {
    photos.push({
      key: item.key,
      mimeType: item.mimeType || DEFAULT_MIME,
      fullBase64: await blobToBase64(item.fullBlob),
      thumbBase64: await blobToBase64(item.thumbBlob)
    });
  }
  return {
    app: 'My Garden Tracking',
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    sqliteBase64: uint8ToBase64(db.export()),
    photos
  };
}

export async function importFullBackupJson(payload) {
  if (!payload || typeof payload.sqliteBase64 !== 'string') throw new Error('Invalid backup file format.');

  const restoredDb = new SQL.Database(base64ToUint8(payload.sqliteBase64));
  let decodedPhotos = [];
  try {
    restoredDb.exec('SELECT key, value FROM app_meta LIMIT 1;');
    if (Array.isArray(payload.photos)) {
      decodedPhotos = payload.photos.map((p) => {
        const mimeType = p.mimeType || DEFAULT_MIME;
        return {
          key: p.key,
          mimeType,
          fullBlob: base64ToBlob(p.fullBase64, mimeType),
          thumbBlob: base64ToBlob(p.thumbBase64, mimeType)
        };
      });
    }
  } catch (err) {
    restoredDb.close();
    throw err;
  }

  await clearAllMedia();
  db.close();
  db = restoredDb;
  await runMigrations();
  await persistDb();

  for (const photo of decodedPhotos) await savePhotoBlob(photo.key, photo);
}

export async function resetAllLocalData() {
  await clearAllMedia();
  db.close();
  db = new SQL.Database();
  await runMigrations();
}
