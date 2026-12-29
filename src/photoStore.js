const DB_NAME = 'our-new-year-island';
const STORE_NAME = 'captures';
const MAX_BLOB_BYTES = 5 * 1024 * 1024;

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Photo gallery is not supported by this browser.')); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Photo gallery could not be opened.'));
    request.onblocked = () => reject(new Error('Close other open copies of this game to enable the photo gallery.'));
  });
}
function request(db, mode, action) {
  const transaction = db.transaction(STORE_NAME, mode);
  return action(transaction.objectStore(STORE_NAME));
}

/** Local, bounded photo storage. No server, account, cookies, or personal-data upload. */
export class PhotoStore {
  constructor() { this.urls = new Map(); }
  async save(blob) {
    if (!(blob instanceof Blob) || blob.type !== 'image/png') throw new Error('Only a rendered PNG can be stored.');
    if (blob.size > MAX_BLOB_BYTES) throw new Error('This photo is too large to store locally; its download is still available.');
    const entry = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, createdAt: new Date().toISOString(), blob };
    const db = await openDatabase();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        store.put(entry);
        const records = store.getAll();
        records.onsuccess = () => {
          const stale = records.result.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
          for (const item of stale.slice(0, Math.max(0, stale.length - 96))) store.delete(item.id);
        };
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error ?? new Error('Photo storage is full.'));
        transaction.onabort = () => reject(transaction.error ?? new Error('Photo storage was cancelled.'));
      });
    } finally { db.close(); }
    return { id: entry.id, createdAt: entry.createdAt };
  }
  async list() {
    const db = await openDatabase();
    try {
      const rows = await new Promise((resolve, reject) => {
        const result = request(db, 'readonly', store => store.getAll());
        result.onsuccess = () => resolve(result.result);
        result.onerror = () => reject(result.error);
      });
      return rows
        .filter(row => row && typeof row.id === 'string' && row.blob instanceof Blob && row.blob.type === 'image/png' && row.blob.size <= MAX_BLOB_BYTES)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 96)
        .map(row => {
          if (!this.urls.has(row.id)) this.urls.set(row.id, URL.createObjectURL(row.blob));
          return { id: row.id, createdAt: row.createdAt, src: this.urls.get(row.id) };
        });
    } finally { db.close(); }
  }
  async clear() {
    let db;
    try {
      db = await openDatabase();
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).clear();
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    } finally {
      db?.close();
      for (const url of this.urls.values()) URL.revokeObjectURL(url);
      this.urls.clear();
    }
  }
  dispose() {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
