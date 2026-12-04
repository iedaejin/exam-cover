// What the page remembers in this browser: the blank cover (IndexedDB "exam-cover", store "cover") and the
// form values (localStorage "exam-cover-values"). Nothing leaves the computer. If the browser refuses
// storage (private window, some file:// pages), the cover is kept for this visit only and
// EC.store.persistent becomes false, so the page can say so.
globalThis.EC = globalThis.EC || {};

EC.store = (() => {
  const DB = "exam-cover", STORE = "cover", KEY = "blank", VALUES = "exam-cover-values";
  const api = { persistent: true };
  let memory = null;  // {bytes, name}: the cover of this visit, whatever the browser keeps

  function open() {
    return new Promise((ok, fail) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error || new Error("IndexedDB error"));
      req.onblocked = () => fail(new Error("IndexedDB blocked"));
    });
  }

  async function run(mode, op) {
    const db = await open();
    try {
      return await new Promise((ok, fail) => {
        const tx = db.transaction(STORE, mode);
        const req = op(tx.objectStore(STORE));
        tx.oncomplete = () => ok(req.result);
        tx.onerror = tx.onabort = () => fail(tx.error || new Error("IndexedDB error"));
      });
    } finally {
      db.close();
    }
  }

  /** Keep the blank cover (bytes: Uint8Array, name: its file name). Never throws. */
  api.saveCover = async (bytes, name) => {
    memory = { bytes: bytes.slice(), name: name || "" };
    try {
      await run("readwrite", (s) => s.put(memory, KEY));
      api.persistent = true;
    } catch (e) {
      api.persistent = false;
    }
  };

  /** Forget the kept cover (back to the site's default). Never throws. */
  api.clearCover = async () => {
    memory = null;
    try { await run("readwrite", (s) => s.delete(KEY)); } catch (e) { /* nothing kept: nothing to forget */ }
  };

  /** -> {bytes: Uint8Array, name} or null. Never throws. */
  api.loadCover = async () => {
    try {
      const v = await run("readonly", (s) => s.get(KEY));
      if (v && v.bytes) return { bytes: new Uint8Array(v.bytes), name: v.name || "" };
    } catch (e) {
      api.persistent = false;
    }
    return memory && { bytes: memory.bytes.slice(), name: memory.name };
  };

  api.saveValues = (values) => {
    try { localStorage.setItem(VALUES, JSON.stringify(values)); } catch (e) { /* not kept: nothing else to do */ }
  };

  /** -> the values saved last time, or null. */
  api.loadValues = () => {
    try {
      const v = JSON.parse(localStorage.getItem(VALUES) || "null");
      return v && typeof v === "object" ? v : null;
    } catch (e) {
      return null;
    }
  };

  return api;
})();
