const IDB_NAME = 'my_garden_tracking_media_v1';
const IDB_VERSION = 1;
const STORE_SNAPSHOT = 'sqlite_snapshot';
const STORE_PHOTOS = 'photo_blobs';
const SNAPSHOT_KEY = 'main_db';
const IDB_TIMEOUT_MS = 3000;

let dbPromise = null;

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`IndexedDB timeout during ${label}`)), ms)
    )
  ]);
}

function openMediaDb() {
  if (dbPromise) return dbPromise;
  dbPromise = withTimeout(
    new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
          db.createObjectStore(STORE_SNAPSHOT);
        }
        if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
          db.createObjectStore(STORE_PHOTOS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    }),
    IDB_TIMEOUT_MS,
    'openMediaDb'
  );
  return dbPromise;
}

export async function saveSqliteSnapshot(uint8Array) {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).put(uint8Array, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }),
    IDB_TIMEOUT_MS,
    'saveSqliteSnapshot'
  );
}

export async function loadSqliteSnapshot() {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOT).get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }),
    IDB_TIMEOUT_MS,
    'loadSqliteSnapshot'
  );
}

export async function savePhotoBlob(key, { fullBlob, thumbBlob, mimeType }) {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PHOTOS, 'readwrite');
      tx.objectStore(STORE_PHOTOS).put({
        key,
        fullBlob,
        thumbBlob,
        mimeType,
        createdAt: new Date().toISOString()
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }),
    IDB_TIMEOUT_MS,
    'savePhotoBlob'
  );
}

export async function getPhotoBlob(key) {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PHOTOS, 'readonly');
      const req = tx.objectStore(STORE_PHOTOS).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }),
    IDB_TIMEOUT_MS,
    'getPhotoBlob'
  );
}

export async function deletePhotoBlob(key) {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PHOTOS, 'readwrite');
      tx.objectStore(STORE_PHOTOS).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }),
    IDB_TIMEOUT_MS,
    'deletePhotoBlob'
  );
}

export async function getAllPhotoBlobs() {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PHOTOS, 'readonly');
      const req = tx.objectStore(STORE_PHOTOS).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    }),
    IDB_TIMEOUT_MS,
    'getAllPhotoBlobs'
  );
}

export async function clearAllMedia() {
  const db = await openMediaDb();
  return withTimeout(
    new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SNAPSHOT, STORE_PHOTOS], 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).clear();
      tx.objectStore(STORE_PHOTOS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }),
    IDB_TIMEOUT_MS,
    'clearAllMedia'
  );
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function renderResizedBlob(img, maxDim, quality) {
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * ratio));
  const height = Math.max(1, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.type === 'image/webp') {
          resolve({ blob, width, height, mimeType: 'image/webp' });
        } else {
          // Fallback to JPEG if browser lacks WebP encoder
          canvas.toBlob(
            (jpgBlob) => {
              if (!jpgBlob) return reject(new Error('Image compression failed'));
              resolve({ blob: jpgBlob, width, height, mimeType: 'image/jpeg' });
            },
            'image/jpeg',
            quality
          );
        }
      },
      'image/webp',
      quality
    );
  });
}

/**
 * Resizes uploaded camera/gallery photos into a 1600px full copy
 * and a fast 320px dashboard thumbnail before IndexedDB storage.
 */
export async function compressImageFile(file) {
  const img = await loadImageFromFile(file);
  const full = await renderResizedBlob(img, 1600, 0.82);
  const thumb = await renderResizedBlob(img, 320, 0.75);
  return {
    fullBlob: full.blob,
    thumbBlob: thumb.blob,
    width: full.width,
    height: full.height,
    byteSize: full.blob.size,
    mimeType: full.mimeType
  };
}
