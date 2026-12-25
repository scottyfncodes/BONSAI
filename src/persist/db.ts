/** IndexedDB, for what is too large for localStorage: portraits and life films. */
const DB = 'bonsai-studio';
export type StoreName = 'portraits' | 'moments';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('portraits')) db.createObjectStore('portraits', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('moments')) db.createObjectStore('moments', { keyPath: ['treeId', 'seq'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open storage'));
    req.onblocked = () => reject(new Error('Storage is in use by an older tab'));
  });
}

/** Run one transaction; resolves with the result of the request `fn` returns, once it is safely stored. */
export async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error('Storage error'));
      t.onabort = () => reject(t.error ?? new Error('Storage aborted'));
    });
  } finally {
    db.close();
  }
}
