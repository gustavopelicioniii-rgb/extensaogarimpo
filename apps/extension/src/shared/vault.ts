/**
 * Guarda o código de acesso da extensão no IndexedDB dela. O chrome.storage é legível pelo script
 * que roda dentro do YouTube; este banco só o service worker e o menu da extensão alcançam.
 */
const DB = "garimpo";
const STORE = "segredos";
const KEY = "acesso";

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error ?? new Error("Armazenamento da extensão indisponível."));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Não foi possível gravar o acesso.")); };
    };
  });
}

export const readToken = () => run<unknown>("readonly", (s) => s.get(KEY)).then((v) => (typeof v === "string" ? v : null));
export const saveToken = (token: string) => run("readwrite", (s) => s.put(token, KEY)).then(() => undefined);
