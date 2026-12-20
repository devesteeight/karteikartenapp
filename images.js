// Bilder: liegen im Browser in IndexedDB (offline verfügbar) und in OneDrive.
//
// In OneDrive:  Apps/Karteikarten/_bilder/<name>   (von der App eingefügte Bilder)
//               zusätzlich gefunden: Bilder direkt im Fach-Ordner oder einem Unterordner davon
//               (z. B. von VS Code oder Obsidian dort abgelegt).
// Im Markdown:  ![](../_bilder/bild.jpg)   oder   ![[bild.jpg]]   (Obsidian-Schreibweise, auch ![[bild.jpg|300]])
// Gefunden wird ein Bild über seinen Pfad, sonst über seinen Dateinamen.

const Images = (() => {
  const FOLDER = '_bilder';
  const K_INDEX = 'kk.images'; // { [pfad klein]: { path, rid?, cTag?, blob, pending? } }
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };
  const ext = name => (name.split('.').pop() || '').toLowerCase();
  const isImage = name => ext(name) in MIME;
  const mimeOf = name => MIME[ext(name)] || 'application/octet-stream';
  const baseName = p => p.split('/').pop();
  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

  let index = (() => { try { return JSON.parse(localStorage.getItem(K_INDEX)) || {}; } catch { return {}; } })();
  const saveIndex = () => localStorage.setItem(K_INDEX, JSON.stringify(index));

  // ---------- IndexedDB
  let dbp = null;
  function db() {
    dbp = dbp || new Promise((res, rej) => {
      const r = indexedDB.open('kk-bilder', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('b');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('b', mode);
      const r = fn(t.objectStore('b'));
      t.oncomplete = () => res(r ? r.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const putBlob = (k, b) => tx('readwrite', s => s.put(b, k));
  const getBlob = k => tx('readonly', s => s.get(k));
  const delBlob = k => tx('readwrite', s => s.delete(k));

  const urls = new Map(); // Blob-Schlüssel -> Objekt-URL
  function forget(key) { if (urls.has(key)) { URL.revokeObjectURL(urls.get(key)); urls.delete(key); } }

  // ---------- Verkleinern (Fotos vom Handy sind oft 3–10 MB)
  async function shrink(file) {
    const MAX = 1600;
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { return file; } // z. B. SVG: unverändert übernehmen
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 500000 && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const g = c.getContext('2d');
    const toBlob = (type, q) => new Promise(res => c.toBlob(res, type, q));
    if (file.type === 'image/png') { // Skizzen/Screenshots: als PNG gestochen scharf lassen, wenn nicht zu groß
      g.drawImage(bmp, 0, 0, c.width, c.height);
      const png = await toBlob('image/png');
      if (png && png.size < 1500000) return png;
    }
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return (await toBlob('image/jpeg', 0.85)) || file;
  }

  // Bild aus dem Editor hinzufügen; liefert den Pfad für das Markdown
  async function add(file) {
    const blob = await shrink(file);
    const e = { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }[blob.type] || 'jpg';
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const name = `bild-${stamp}-${Math.random().toString(36).slice(2, 5)}.${e}`;
    const path = `${FOLDER}/${name}`;
    const key = 'l-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    await putBlob(key, blob);
    index[path.toLowerCase()] = { path, blob: key, pending: true };
    saveIndex();
    return `../${path}`;
  }

  // ---------- Auflösen und Anzeigen
  function resolve(src, folder) {
    try { src = decodeURI(src); } catch { /* so lassen */ }
    src = src.split(/[?#]/)[0];
    const parts = [];
    for (const p of (src.startsWith('/') ? src : `${folder}/${src}`).split('/')) {
      if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
    }
    const exact = index[parts.join('/').toLowerCase()];
    if (exact) return exact;
    const base = baseName(src).toLowerCase();
    const cands = Object.values(index).filter(e => baseName(e.path).toLowerCase() === base);
    const f = (folder || '').toLowerCase() + '/';
    return cands.find(e => e.path.toLowerCase().startsWith(f)) ||
      cands.find(e => e.path.toLowerCase().startsWith(FOLDER + '/')) || cands[0] || null;
  }

  // renderMd-Hilfe: Obsidian-Bilder in <img> umwandeln (vor marked)
  const preprocess = md => md.replace(/!\[\[([^\]|]+?)(?:\|(\d+)(?:x\d+)?)?\]\]/g, (m, name, w) => isImage(name.trim())
    ? `<img data-src="${encodeURI(name.trim())}" alt=""${w ? ` width="${w}"` : ''}>` : m);
  // renderMd-Hilfe: lokale Bilder nicht direkt laden lassen (nach marked)
  const postprocess = html => html.replace(/<img([^>]*?)\ssrc="([^"]*)"/g, (m, pre, src) =>
    /^(https?:|data:|blob:)/i.test(src) ? m : `<img${pre} src="${PIXEL}" data-src="${src}"`)
    .replace(/<img data-src="([^"]*)"/g, `<img src="${PIXEL}" data-src="$1"`);

  async function hydrate(container, folder) {
    for (const img of container.querySelectorAll('img[data-src]')) {
      if (folder != null) img.dataset.folder = folder;
      const e = resolve(img.dataset.src, img.dataset.folder || '');
      let url = null;
      if (e && e.blob) {
        url = urls.get(e.blob);
        if (!url) {
          const b = await getBlob(e.blob).catch(() => null);
          if (b) { url = URL.createObjectURL(b); urls.set(e.blob, url); }
        }
      }
      const note = img.nextElementSibling && img.nextElementSibling.classList.contains('img-missing') ? img.nextElementSibling : null;
      if (url) {
        img.src = url;
        img.removeAttribute('data-src');
        img.hidden = false;
        if (note) note.remove();
      } else if (!note) {
        img.hidden = true;
        img.insertAdjacentHTML('afterend', `<span class="img-missing">🖼 Bild nicht gefunden: ${baseName(img.dataset.src).replace(/[<>&"]/g, '')}</span>`);
      }
    }
  }

  // ---------- Für die Synchronisation
  const pending = () => Object.values(index).filter(e => e.pending);
  const blobOf = e => getBlob(e.blob);
  function uploaded(oldPath, newPath, item) {
    const e = index[oldPath.toLowerCase()];
    if (!e) return;
    delete index[oldPath.toLowerCase()];
    index[newPath.toLowerCase()] = { path: newPath, rid: item.id, cTag: item.cTag, blob: e.blob };
    saveIndex();
  }
  // remote: [{ item, path }] = alle Bilder in OneDrive; fehlende/geänderte werden geladen
  async function reconcile(remote, fetchBlob) {
    let changed = false;
    const byRid = new Map(Object.values(index).filter(e => e.rid).map(e => [e.rid, e]));
    const next = {};
    for (const e of Object.values(index)) if (e.pending) next[e.path.toLowerCase()] = e;
    for (const { item, path } of remote) {
      const old = byRid.get(item.id);
      byRid.delete(item.id);
      const e = old ? { ...old, path } : { path, rid: item.id };
      if (!old || old.cTag !== item.cTag || !e.blob) {
        const b = await fetchBlob(item.id);
        const key = 'r-' + item.id;
        await putBlob(key, new Blob([b], { type: mimeOf(item.name) }));
        if (old && old.blob && old.blob !== key) await delBlob(old.blob);
        forget(key);
        e.blob = key; e.cTag = item.cTag;
        changed = true;
      }
      if (old && old.path !== path) changed = true;
      next[path.toLowerCase()] = e;
      index = { ...index, [path.toLowerCase()]: e }; // schon während des Ladens anzeigbar
    }
    for (const e of byRid.values()) { // in OneDrive gelöscht
      if (e.blob) { await delBlob(e.blob).catch(() => {}); forget(e.blob); }
      changed = true;
    }
    index = next;
    saveIndex();
    return changed;
  }
  // Verbindung getrennt: alles gilt wieder als nur lokal (wird beim nächsten Verbinden hochgeladen)
  function detachAll() {
    for (const e of Object.values(index)) { delete e.rid; delete e.cTag; e.pending = true; }
    saveIndex();
  }

  // ---------- Sicherung
  async function exportAll() {
    const out = {};
    for (const e of Object.values(index)) {
      const b = await getBlob(e.blob).catch(() => null);
      if (b) out[e.path] = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
    }
    return out;
  }
  async function importAll(images) {
    for (const [path, dataUrl] of Object.entries(images || {})) {
      if (index[path.toLowerCase()]) continue;
      const blob = await (await fetch(dataUrl)).blob();
      const key = 'l-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      await putBlob(key, blob);
      index[path.toLowerCase()] = { path, blob: key, pending: true };
    }
    saveIndex();
  }

  return {
    FOLDER, isImage, add, resolve, preprocess, postprocess, hydrate,
    pending, blobOf, uploaded, reconcile, detachAll, hasPending: () => pending().length > 0,
    exportAll, importAll,
  };
})();
