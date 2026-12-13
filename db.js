import {
  saveSqliteSnapshot,
  loadSqliteSnapshot,
  getAllPhotoBlobs,
  savePhotoBlob,
  clearAllMedia
} from './media-store.js';

export const APP_VERSION = '0.1.0';
export const SCHEMA_VERSION = 1;

const SQL_WASM_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';

let SQL = null;
let db = null;

export function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function nowIso() {
  return new Date().toISOString();
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length ? rows[0] : null;
}

async function persistDb() {
  const bytes = db.export();
  await saveSqliteSnapshot(bytes);
}

export async function withTx(fn) {
  db.run('BEGIN TRANSACTION;');
  try {
    const result = fn();
    db.run('COMMIT;');
    await persistDb();
    return result;
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch (_) {
      // Ignore rollback errors if transaction already closed
    }
    throw err;
  }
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
  unit_system            TEXT NOT NULL DEFAULT 'imperial'
                         CHECK (unit_system IN ('imperial', 'metric')),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS garden_beds (
  id                         TEXT PRIMARY KEY,
  name                       TEXT NOT NULL,
  sort_order                 INTEGER NOT NULL DEFAULT 0,
  bed_type                   TEXT NOT NULL DEFAULT 'raised_bed'
                             CHECK (bed_type IN (
                               'raised_bed', 'keyhole', 'grow_bag',
                               'container', 'in_ground', 'cold_frame',
                               'tree_guild', 'other'
                             )),
  shape                      TEXT NOT NULL DEFAULT 'rectangular'
                             CHECK (shape IN (
                               'rectangular', 'circular', 'keyhole',
                               'container', 'irregular'
                             )),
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
  created_at                 TEXT NOT NULL,
  updated_at                 TEXT NOT NULL,
  deleted_at                 TEXT
);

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
  photo_role      TEXT NOT NULL DEFAULT 'setup'
                  CHECK (photo_role IN ('setup', 'progress', 'diagnostic', 'harvest')),
  caption         TEXT,
  ai_status       TEXT NOT NULL DEFAULT 'pending'
                  CHECK (ai_status IN ('pending', 'queued', 'analyzed', 'skipped')),
  ai_summary_json TEXT,
  analyzed_at     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

-- Sprint 2 tables provisioned cleanly in schema v1
CREATE TABLE IF NOT EXISTS plant_catalog (
  id                    TEXT PRIMARY KEY,
  common_name           TEXT NOT NULL,
  short_label           TEXT NOT NULL,
  scientific_name       TEXT,
  botanical_family      TEXT NOT NULL,
  plant_role            TEXT NOT NULL DEFAULT 'primary'
                        CHECK (plant_role IN (
                          'primary', 'companion', 'perennial_herb',
                          'cover_crop', 'yard_forage'
                        )),
  days_to_culinary_min  INTEGER,
  days_to_culinary_max  INTEGER,
  days_to_seed_maturity INTEGER,
  frost_tolerance       TEXT CHECK (frost_tolerance IN ('hardy', 'half_hardy', 'tender')),
  sun_need              TEXT CHECK (sun_need IN ('full_sun', 'part_shade', 'full_shade')),
  water_need            TEXT CHECK (water_need IN ('low', 'medium', 'high')),
  is_multi_harvest      INTEGER NOT NULL DEFAULT 0 CHECK (is_multi_harvest IN (0, 1)),
  is_custom             INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
  notes                 TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  deleted_at            TEXT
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
  planting_method TEXT NOT NULL DEFAULT 'transplant'
                  CHECK (planting_method IN (
                    'direct_sown', 'transplant', 'volunteer', 'overwintered'
                  )),
  spot_label      TEXT,
  planted_at      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN (
                    'active', 'harvested_out', 'chop_and_drop',
                    'seed_saved', 'winter_killed', 'removed'
                  )),
  ended_at        TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

CREATE TABLE IF NOT EXISTS care_logs (
  id           TEXT PRIMARY KEY,
  bed_id       TEXT NOT NULL REFERENCES garden_beds(id) ON DELETE CASCADE,
  planting_id  TEXT REFERENCES bed_plantings(id) ON DELETE SET NULL,
  action_type  TEXT NOT NULL CHECK (action_type IN (
                 'water', 'compost_bed', 'side_dress', 'biochar',
                 'wood_ash', 'mulch', 'chop_and_drop', 'weed',
                 'prune', 'pest_treatment', 'soil_test', 'other'
               )),
  action_date  TEXT NOT NULL,
  amount_value REAL,
  amount_unit  TEXT,
  notes        TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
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
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT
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
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_garden_beds_sort      ON garden_beds(sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_bed_photos_bed_date   ON bed_photos(bed_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_bed_plantings_bed     ON bed_plantings(bed_id, status);
CREATE INDEX IF NOT EXISTS idx_care_logs_bed_date    ON care_logs(bed_id, action_date DESC);
CREATE INDEX IF NOT EXISTS idx_harvest_logs_bed_date ON harvest_logs(bed_id, harvest_date DESC);
`;

async function runMigrations() {
  db.run('PRAGMA foreign_keys = ON;');
  db.run(SCHEMA_V1_SQL);

  const versionRow = queryOne("SELECT value FROM app_meta WHERE key = 'schema_version'");
  if (!versionRow) {
    const ts = nowIso();
    await withTx(() => {
      db.run("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', ?)", [String(SCHEMA_VERSION)]);
      db.run("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('splash_seen', '0')");
      db.run("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('device_id', ?)", [makeId()]);
      db.run(
        `INSERT INTO user_settings (id, display_name, hardiness_zone, last_spring_frost_mmdd, first_fall_frost_mmdd, unit_system, created_at, updated_at)
         VALUES (?, '', '6a', '05-05', '10-15', 'imperial', ?, ?)`,
        [makeId(), ts, ts]
      );
    });
  }
}

export async function initDatabase() {
  if (!window.initSqlJs) {
    throw new Error('sql.js failed to load. Check internet connection for initial CDN load.');
  }
  SQL = await window.initSqlJs({
    locateFile: (file) => `${SQL_WASM_CDN}${file}`
  });

  const savedBytes = await loadSqliteSnapshot();
  db = savedBytes ? new SQL.Database(new Uint8Array(savedBytes)) : new SQL.Database();
  await runMigrations();
}

export function getMeta(key) {
  const row = queryOne('SELECT value FROM app_meta WHERE key = ?', [key]);
  return row ? row.value : null;
}

export async function setMeta(key, value) {
  await withTx(() => {
    db.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [key, String(value)]);
  });
}

export function getUserSettings() {
  return queryOne('SELECT * FROM user_settings LIMIT 1');
}

export async function saveUserSettings(patch) {
  const current = getUserSettings();
  const ts = nowIso();
  await withTx(() => {
    db.run(
      `UPDATE user_settings
       SET display_name = ?,
           hardiness_zone = ?,
           last_spring_frost_mmdd = ?,
           first_fall_frost_mmdd = ?,
           unit_system = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        patch.display_name ?? current.display_name,
        patch.hardiness_zone ?? current.hardiness_zone,
        patch.last_spring_frost_mmdd ?? current.last_spring_frost_mmdd,
        patch.first_fall_frost_mmdd ?? current.first_fall_frost_mmdd,
        patch.unit_system ?? current.unit_system,
        ts,
        current.id
      ]
    );
  });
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

export function getBed(id) {
  return queryOne('SELECT * FROM garden_beds WHERE id = ? AND deleted_at IS NULL', [id]);
}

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
        `INSERT INTO garden_beds (
           id, name, sort_order, bed_type, shape, container_count,
           has_outside_companions, created_at, updated_at
         ) VALUES (?, ?, ?, 'raised_bed', 'rectangular', 1, 0, ?, ?)`,
        [id, `Bed ${order}`, order, ts, ts]
      );
    }
  });
  return createdIds;
}

export async function updateBed(id, data) {
  const ts = nowIso();
  await withTx(() => {
    db.run(
      `UPDATE garden_beds
       SET name = ?,
           bed_type = ?,
           shape = ?,
           keyhole_preset = ?,
           length_ft = ?,
           width_ft = ?,
           height_ft = ?,
           diameter_ft = ?,
           compost_basket_diameter_ft = ?,
           volume_gal = ?,
           container_count = ?,
           area_sqft = ?,
           sun_exposure = ?,
           orientation = ?,
           has_outside_companions = ?,
           outside_companions_notes = ?,
           soil_baseline_notes = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        data.name,
        data.bed_type,
        data.shape,
        data.keyhole_preset ?? null,
        data.length_ft ?? null,
        data.width_ft ?? null,
        data.height_ft ?? null,
        data.diameter_ft ?? null,
        data.compost_basket_diameter_ft ?? null,
        data.volume_gal ?? null,
        data.container_count ?? 1,
        data.area_sqft ?? null,
        data.sun_exposure ?? null,
        data.orientation ?? null,
        data.has_outside_companions ? 1 : 0,
        data.outside_companions_notes ?? null,
        data.soil_baseline_notes ?? null,
        ts,
        id
      ]
    );
  });
}

export async function softDeleteBed(id) {
  const ts = nowIso();
  await withTx(() => {
    db.run('UPDATE garden_beds SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]);
    db.run('UPDATE bed_photos SET deleted_at = ?, updated_at = ? WHERE bed_id = ?', [ts, ts, id]);
  });
}

export function listBedPhotos(bedId) {
  return queryAll(
    `SELECT * FROM bed_photos
     WHERE bed_id = ? AND deleted_at IS NULL
     ORDER BY captured_at DESC`,
    [bedId]
  );
}

export async function addBedPhoto({ bedId, localBlobKey, mimeType, widthPx, heightPx, byteSize, photoRole = 'setup', caption = '' }) {
  const id = makeId();
  const ts = nowIso();
  await withTx(() => {
    db.run(
      `INSERT INTO bed_photos (
         id, bed_id, local_blob_key, mime_type, width_px, height_px,
         byte_size, captured_at, photo_role, caption, ai_status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [id, bedId, localBlobKey, mimeType, widthPx, heightPx, byteSize, ts, photoRole, caption, ts, ts]
    );
  });
  return id;
}

export async function softDeleteBedPhoto(photoId) {
  const ts = nowIso();
  await withTx(() => {
    db.run('UPDATE bed_photos SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, photoId]);
  });
}

export function getStorageStats() {
  const bedCount = queryOne('SELECT COUNT(*) AS c FROM garden_beds WHERE deleted_at IS NULL AND is_archived = 0').c;
  const photoCount = queryOne('SELECT COUNT(*) AS c FROM bed_photos WHERE deleted_at IS NULL').c;
  return { bedCount, photoCount, schemaVersion: SCHEMA_VERSION };
}

/* ---------- Binary & Backup Helpers ---------- */

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  return uint8ToBase64(new Uint8Array(buffer));
}

export function exportRawSqliteBytes() {
  return db.export();
}

export async function exportFullBackupJson() {
  const sqliteBase64 = uint8ToBase64(db.export());
  const photoRecords = await getAllPhotoBlobs();
  const photos = [];
  for (const item of photoRecords) {
    photos.push({
      key: item.key,
      mimeType: item.mimeType || 'image/webp',
      fullBase64: await blobToBase64(item.fullBlob),
      thumbBase64: await blobToBase64(item.thumbBlob)
    });
  }
  return {
    app: 'My Garden Tracking',
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    sqliteBase64,
    photos
  };
}

export async function importFullBackupJson(payload) {
  if (!payload || !payload.sqliteBase64) {
    throw new Error('Invalid backup file format.');
  }
  const sqliteBytes = base64ToUint8(payload.sqliteBase64);
  const restoredDb = new SQL.Database(sqliteBytes);
  // Sanity check required table exists
  restoredDb.exec('SELECT key, value FROM app_meta LIMIT 1;');

  await clearAllMedia();
  db.close();
  db = restoredDb;
  await runMigrations();
  await persistDb();

  if (Array.isArray(payload.photos)) {
    for (const p of payload.photos) {
      const fullBlob = new Blob([base64ToUint8(p.fullBase64)], { type: p.mimeType || 'image/webp' });
      const thumbBlob = new Blob([base64ToUint8(p.thumbBase64)], { type: p.mimeType || 'image/webp' });
      await savePhotoBlob(p.key, { fullBlob, thumbBlob, mimeType: p.mimeType || 'image/webp' });
    }
  }
}

export async function resetAllLocalData() {
  await clearAllMedia();
  db.close();
  db = new SQL.Database();
  await runMigrations();
}
