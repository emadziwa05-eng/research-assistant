// Everything you save stays in this browser (IndexedDB). Nothing here is sent to the public repository.
const NAME = "aps-monitor";
export const STORES = ["projects", "papers", "texts", "cases", "evidence", "drafts", "chats", "tasks", "events", "kv"];
let opening;

function open() {
  opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => STORES.forEach((s) => request.result.createObjectStore(s, { keyPath: "id" }));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = null; reject(new Error("This browser will not let the site save data. Private browsing can cause this.")); };
  });
  return opening;
}

async function run(store, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(new Error(tx.error?.name === "QuotaExceededError" ? "This browser is out of storage space. Back up, then remove some full texts." : "Could not save in this browser."));
  });
}

export const all = (store) => run(store, "readonly", (s) => s.getAll());
export const get = (store, id) => run(store, "readonly", (s) => s.get(id));
export const put = (store, value) => run(store, "readwrite", (s) => s.put(value)).then(() => value);
export const del = (store, id) => run(store, "readwrite", (s) => s.delete(id));

export async function exportAll() {
  const data = {};
  for (const store of STORES) data[store] = await all(store);
  return { app: NAME, version: 1, exported: new Date().toISOString(), data };
}

/** Adds the backup to what is already here. Matching records are replaced by the backup's copy. */
export async function importAll(backup) {
  if (backup?.app !== NAME || typeof backup.data !== "object") throw new Error("That file is not a backup from this site.");
  let count = 0;
  const db = await open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, "readwrite");
    for (const store of STORES) {
      for (const record of Array.isArray(backup.data[store]) ? backup.data[store] : []) {
        if (typeof record?.id === "string") { tx.objectStore(store).put(record); count += 1; }
      }
    }
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(new Error("The backup could not be restored. Nothing was changed."));
  });
  return count;
}

export async function wipe() {
  const db = await open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, "readwrite");
    STORES.forEach((s) => tx.objectStore(s).clear());
    tx.oncomplete = resolve;
    tx.onerror = () => reject(new Error("The data could not be erased."));
  });
  for (const name of [PREFS, KEY, "aps-zotero"]) { localStorage.removeItem(name); sessionStorage.removeItem(name); }
}

const PREFS = "aps-prefs";
const KEY = "aps-claude-key";
export const prefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
export const setPrefs = (change) => localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...change }));

export const claudeKey = () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || "";
export function setClaudeKey(key, remember) {
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
  if (key) (remember ? localStorage : sessionStorage).setItem(KEY, key);
}
export const keyRemembered = () => Boolean(localStorage.getItem(KEY));
