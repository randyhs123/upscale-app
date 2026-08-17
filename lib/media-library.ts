export type MediaItem = {
  id: string;
  blob: Blob;
  filename: string;
  createdAt: number;
  model: string;
  scale: string;
  width: number;
  height: number;
  size: number;
  mime: string;
};

const DATABASE_NAME = "cetak-naik-library";
const DATABASE_VERSION = 1;
const STORE_NAME = "images";

function openLibrary() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Library lokal tidak dapat dibuka."));
  });
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const database = await openLibrary();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    const fail = () => {
      database.close();
      reject(request.error ?? transaction.error ?? new Error("Library lokal tidak dapat diperbarui."));
    };
    transaction.oncomplete = () => {
      database.close();
      resolve(result);
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
  });
}

export function saveMediaItem(item: MediaItem) {
  return runTransaction("readwrite", (store) => store.put(item));
}

export async function listMediaItems() {
  const items = await runTransaction<MediaItem[]>("readonly", (store) => store.getAll());
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteMediaItem(id: string) {
  return runTransaction("readwrite", (store) => store.delete(id));
}

export function clearMediaItems() {
  return runTransaction("readwrite", (store) => store.clear());
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
