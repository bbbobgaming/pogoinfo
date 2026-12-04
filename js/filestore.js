/* Auto-saves the app data to a JSON file on this computer (File System Access API, Chrome/Edge).
   The file handle is remembered in IndexedDB; the browser asks permission again after a restart. */
const FileStore = (() => {
  const supported = 'showSaveFilePicker' in window && 'indexedDB' in window;
  const DB = 'raid-sim', STORE = 'kv', KEY = 'dataFile';
  let handle = null, granted = false, timer = null, pending = null, lastError = '';
  const listeners = new Set();
  const notify = () => listeners.forEach(fn => fn(status()));

  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
      };
    });
  }
  const remember = h => idb('readwrite', s => (h ? s.put(h, KEY) : s.delete(KEY)));

  async function init() {
    if (!supported) return status();
    try {
      handle = (await idb('readonly', s => s.get(KEY))) || null;
      if (handle) granted = (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
    } catch (e) { handle = null; }
    notify();
    return status();
  }

  const pickerOpts = { types: [{ description: 'Raid Simulator data', accept: { 'application/json': ['.json'] } }] };

  async function createNew(state) {
    handle = await window.showSaveFilePicker({ ...pickerOpts, suggestedName: 'raid-sim-data.json' });
    granted = true;
    await remember(handle);
    await write(state);
    notify();
  }

  /* Returns the parsed contents so the app can load them. */
  async function openExisting() {
    const [h] = await window.showOpenFilePicker(pickerOpts);
    const data = JSON.parse(await (await h.getFile()).text());
    granted = (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
    handle = h;
    await remember(handle);
    notify();
    return data;
  }

  async function reconnect() {
    if (!handle) return false;
    granted = (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
    notify();
    return granted;
  }

  async function unlink() {
    handle = null; granted = false;
    await remember(null);
    notify();
  }

  async function write(state) {
    if (!handle || !granted) return;
    try {
      const w = await handle.createWritable();
      await w.write(JSON.stringify(state, null, 2));
      await w.close();
      lastError = '';
    } catch (e) {
      lastError = e.message;
      granted = false;
    }
    notify();
  }

  function schedule(state) {
    if (!handle || !granted) return;
    pending = state;
    clearTimeout(timer);
    timer = setTimeout(() => write(pending), 600);
  }

  function status() {
    return { supported, linked: !!handle, granted, name: handle ? handle.name : '', error: lastError };
  }

  return { init, createNew, openExisting, reconnect, unlink, schedule, status, onChange: fn => listeners.add(fn) };
})();
