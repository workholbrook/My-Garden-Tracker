// My Garden Tracking v0.1.1 — IndexedDB Storage & Client-Side EXIF-Stripping Compression (ARCH-01)

const IDB_NAME = 'my_garden_tracking_media_v1';
const IDB_VERSION = 1;
const STORE_SNAPSHOT = 'sqlite_snapshot';
const STORE_PHOTOS = 'photo_blobs';
const SNAPSHOT_KEY = 'main_db';
const IDB_TIMEOUT_MS = 4000;

const PHOTO_PRESETS = {
  full: { maxDim: 1600, quality: 0.82 },
  thumb: { maxDim: 320, quality: 0.75 }
};

let dbPromise = null;

function withTimeout(promise, ms, label) {
  let timerId = null;
  const timeout = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(`IndexedDB timeout during ${label}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timerId));
}

function openMediaDb() {
  if (dbPromise) return dbPromise;
  dbPromise = withTimeout(
    new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (event) => {
        const idb = event.target.result;
        if (!idb.objectStoreNames.contains(STORE_SNAPSHOT)) idb.createObjectStore(STORE_SNAPSHOT);
        if (!idb.objectStoreNames.contains(STORE_PHOTOS)) idb.createObjectStore(STORE_PHOTOS, { keyPath: 'key' });
      };
      req.onsuccess = () => {
        const idb = req.result;
        idb.onversionchange = () => { idb.close(); dbPromise = null; };
        idb.onclose = () => { dbPromise = null; };
        resolve(idb);
      };
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked by another tab'));
    }),
    IDB_TIMEOUT_MS,
    'openMediaDb'
  ).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

/* ---------- Shared IndexedDB Transaction Runner (Rule of Three) ---------- */

async function runTx(stores, mode, label, executor) {
  const idb = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = idb.transaction(stores, mode);
      let reqResult;
      const fail = (err) => reject(err || new Error(`IndexedDB error during ${label}`));

      tx.oncomplete = () => resolve(reqResult);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error(`IndexedDB transaction aborted during ${label}`));

      try {
        const req = executor(tx);
        if (req && 'onsuccess' in req) {
          req.onsuccess = () => { reqResult = req.result; };
          req.onerror = () => fail(req.error);
        }
      } catch (err) {
        fail(err);
      }
    }),
    IDB_TIMEOUT_MS,
    label
  );
}

export const saveSqliteSnapshot = (uint8Array) =>
  runTx(STORE_SNAPSHOT, 'readwrite', 'saveSqliteSnapshot', (tx) => {
    tx.objectStore(STORE_SNAPSHOT).put(uint8Array, SNAPSHOT_KEY);
  });

export const loadSqliteSnapshot = async () =>
  (await runTx(STORE_SNAPSHOT, 'readonly', 'loadSqliteSnapshot', (tx) =>
    tx.objectStore(STORE_SNAPSHOT).get(SNAPSHOT_KEY)
  )) || null;

export const savePhotoBlob = (key, { fullBlob, thumbBlob, mimeType }) =>
  runTx(STORE_PHOTOS, 'readwrite', 'savePhotoBlob', (tx) => {
    tx.objectStore(STORE_PHOTOS).put({
      key,
      fullBlob,
      thumbBlob,
      mimeType: mimeType || 'image/webp',
      createdAt: new Date().toISOString()
    });
  });

export const getPhotoBlob = async (key) =>
  (await runTx(STORE_PHOTOS, 'readonly', 'getPhotoBlob', (tx) =>
    tx.objectStore(STORE_PHOTOS).get(key)
  )) || null;

export const deletePhotoBlob = (key) =>
  runTx(STORE_PHOTOS, 'readwrite', 'deletePhotoBlob', (tx) => {
    tx.objectStore(STORE_PHOTOS).delete(key);
  });

export const getAllPhotoBlobs = async () =>
  (await runTx(STORE_PHOTOS, 'readonly', 'getAllPhotoBlobs', (tx) =>
    tx.objectStore(STORE_PHOTOS).getAll()
  )) || [];

export const clearAllMedia = () =>
  runTx([STORE_SNAPSHOT, STORE_PHOTOS], 'readwrite', 'clearAllMedia', (tx) => {
    tx.objectStore(STORE_SNAPSHOT).clear();
    tx.objectStore(STORE_PHOTOS).clear();
  });

/* ---------- Canvas Decode/Re-Encode Image Sanitizer (ARCH-01) ---------- */

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unsupported or corrupted image file')); };
    img.src = url;
  });
}

function encodeCanvas(canvas, mimeType, quality) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mimeType, quality));
}

async function renderResizedBlob(img, { maxDim, quality }) {
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
  const height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(img, 0, 0, width, height);

    const webp = await encodeCanvas(canvas, 'image/webp', quality);
    if (webp && webp.type === 'image/webp') {
      return { blob: webp, width, height, mimeType: 'image/webp' };
    }
    const jpeg = await encodeCanvas(canvas, 'image/jpeg', quality);
    if (!jpeg) throw new Error('Image compression failed');
    return { blob: jpeg, width, height, mimeType: 'image/jpeg' };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Decodes and re-encodes camera/gallery photos through <canvas> to strip
 * EXIF/XMP/IPTC/GPS metadata and embedded thumbnails (ARCH-01), producing
 * a 1600px full copy and a 320px dashboard thumbnail.
 */
export async function compressImageFile(file) {
  const img = await loadImageFromFile(file);
  const full = await renderResizedBlob(img, PHOTO_PRESETS.full);
  const thumb = await renderResizedBlob(img, PHOTO_PRESETS.thumb);
  return {
    fullBlob: full.blob,
    thumbBlob: thumb.blob,
    width: full.width,
    height: full.height,
    byteSize: full.blob.size,
    mimeType: full.mimeType
  };
}
