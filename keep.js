/* Keep: saving and backup shared by my web apps. No page markup here, so it drops into any app.
   key      storage name, unique per app (apps on one github.io address can share browser storage)
   parse    text -> state; must throw on anything that is not this app's data
   fresh    () -> empty state
   hasData  state -> true if there is something worth keeping
   onError  message -> show it to the person */
'use strict';
function createKeep({ key, parse, fresh, hasData, onError = () => {} }) {
  let opened = null, timer = null, ready = false, latest = null, missing = false, persisted = null;
  const open = () => opened || (opened = new Promise((res, rej) => {
    const r = indexedDB.open(key, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = (mode, fn) => open().then((d) => new Promise((res, rej) => {
    const tx = d.transaction('kv', mode), q = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(q.result); tx.onerror = tx.onabort = () => rej(tx.error);
  }));
  /* The second copy. Nothing is written until recover() has read it, or an empty start would wipe it. */
  const flush = () => { clearTimeout(timer); if (ready && latest !== null) run('readwrite', (s) => s.put(latest, 'state')).catch(() => {}); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  return {
    load() {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
        if (raw) return parse(raw);
      } catch (e) { try { if (raw) localStorage.setItem(key + '.damaged', raw); } catch (_) { /* storage full */ } }
      missing = true;
      return fresh();
    },
    save(state) {
      latest = JSON.stringify(state);
      clearTimeout(timer); timer = setTimeout(flush, 300);
      try { localStorage.setItem(key, latest); return true; }
      catch (e) { onError('Could not save: phone storage is full or blocked'); return false; }
    },
    /* Call once at start. Resolves to the saved second copy if the main one was lost, else null. */
    async recover(current) {
      let found = null;
      try {
        const text = await run('readonly', (s) => s.get('state'));
        if (missing && text && !hasData(current())) { const s = parse(text); if (hasData(s)) found = s; }
      } catch (e) { /* no IndexedDB, or an unreadable copy */ }
      ready = true;
      if (!found) { if (latest === null && !missing) latest = JSON.stringify(current()); flush(); }
      return found;
    },
    async protect() {
      try { persisted = await navigator.storage.persist(); } catch (e) { persisted = null; }
      return persisted;
    },
    status() {
      return 'A second copy is kept automatically on this phone'
        + (persisted === true ? ', and the browser has agreed not to clear it.' : persisted === false ? ', but the browser has not promised to keep it.' : '.')
        + ' Only a backup file survives deleting the app.';
    },
    /* Share sheet on iPhone (Save to Files, then iCloud Drive); a download elsewhere. Throws AbortError if cancelled. */
    async shareFile(text, name) {
      const file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file] });
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
    copyText: (text) => navigator.clipboard.writeText(text)
  };
}
if (typeof module !== 'undefined') module.exports = { createKeep };
