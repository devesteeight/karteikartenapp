// OneDrive-Synchronisation über Microsoft Graph.
//
// Anmeldung: OAuth 2.0 Authorization Code Flow mit PKCE (Single-Page-App, kein Geheimnis nötig).
// Zugriff:   nur auf den App-Ordner "OneDrive/Apps/Karteikarten" (Berechtigung Files.ReadWrite.AppFolder).
//
// Aufbau in OneDrive:
//   Apps/Karteikarten/
//     <Fach>/<Zusammenfassung>.md
//     _fortschritt.json

const Sync = (() => {
  const CLIENT_ID = '2083ac76-d006-4d36-8dcb-f17d66b9dcaa';
  const AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
  const SCOPES = 'Files.ReadWrite.AppFolder offline_access openid profile';
  const PROGRESS_FILE = '_fortschritt.json';
  const K_AUTH = 'kk.auth';
  const K_PKCE = 'kk.pkce';
  const K_STATE = 'kk.syncstate';

  // Testmodus (nur auf localhost): Graph-Aufrufe gehen an einen lokalen Nachbau von OneDrive
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const testBase = isLocal ? localStorage.getItem('kk.test.graph') : null;
  const GRAPH = testBase || 'https://graph.microsoft.com/v1.0';
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
  // Bei Microsoft ist nur diese Adresse als Rücksprung-Adresse eingetragen
  const HOME_URL = 'https://devesteeight.github.io/karteikartenapp/';
  const supported = !!testBase || redirectUri() === HOME_URL || redirectUri() + '/' === HOME_URL;

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

  let auth = read(K_AUTH, null); // { access, accessExp, refresh, account }
  const saved = read(K_STATE, {});
  const state = {
    connected: testBase ? localStorage.getItem('kk.test.connected') === '1' : !!auth,
    busy: false,
    lastSync: saved.lastSync || null,
    error: null,
    needsLogin: false,
    account: auth ? auth.account : null,
    lastChanged: false,
  };

  const listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(state); } catch (e) { console.error(e); } });

  class NeedsLogin extends Error {}
  const httpError = async (res, what) => {
    let msg = '';
    try { const j = await res.json(); msg = (j.error && (j.error.message || j.error)) || ''; } catch { /* leer */ }
    const e = new Error(`${what}: HTTP ${res.status}${msg ? ' – ' + msg : ''}`);
    e.status = res.status;
    return e;
  };

  // ---------- Anmeldung (PKCE)
  const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function authorizeUrl(extra = {}) {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const st = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const pk = read(K_PKCE, {});
    pk[st] = verifier;
    write(K_PKCE, pk);
    const p = new URLSearchParams({
      client_id: CLIENT_ID, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES,
      code_challenge: challenge, code_challenge_method: 'S256', state: st, response_mode: 'query', ...extra,
    });
    return `${AUTH}/authorize?${p}`;
  }

  async function tokenRequest(params) {
    const res = await fetch(`${AUTH}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, scope: SCOPES, ...params }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) {
      const e = new Error(j.error_description || j.error || `Token-Fehler ${res.status}`);
      e.oauth = true;
      throw e;
    }
    return j;
  }

  function accountFromIdToken(idToken) {
    try {
      const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(escape(atob(part + '==='.slice((part.length + 3) % 4))));
      const c = JSON.parse(json);
      return c.preferred_username || c.email || c.name || null;
    } catch { return null; }
  }

  function saveTokens(j) {
    auth = {
      access: j.access_token,
      accessExp: Date.now() + (Number(j.expires_in || 3600) - 120) * 1000,
      refresh: j.refresh_token || (auth && auth.refresh),
      account: (j.id_token && accountFromIdToken(j.id_token)) || (auth && auth.account) || null,
    };
    write(K_AUTH, auth);
    state.account = auth.account;
  }

  async function exchangeCode(code, st) {
    const pk = read(K_PKCE, {});
    const verifier = pk[st];
    delete pk[st];
    write(K_PKCE, pk);
    if (!verifier) throw new Error('Anmeldung ungültig (bitte erneut verbinden)');
    saveTokens(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier }));
  }

  // Stille Anmeldung im unsichtbaren Rahmen (klappt, solange die Microsoft-Sitzung im Browser besteht)
  function silentLogin() {
    return new Promise(async (resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      const done = (fn, v) => { clearTimeout(timer); window.removeEventListener('message', onMsg); iframe.remove(); fn(v); };
      const onMsg = async e => {
        if (e.origin !== location.origin || !e.data || !e.data.kkAuth) return;
        const q = new URLSearchParams(e.data.kkAuth);
        if (!q.get('code')) return done(reject, new Error(q.get('error') || 'silent failed'));
        try { await exchangeCode(q.get('code'), q.get('state')); done(resolve); } catch (err) { done(reject, err); }
      };
      const timer = setTimeout(() => done(reject, new Error('timeout')), 10000);
      window.addEventListener('message', onMsg);
      const extra = { prompt: 'none' };
      if (auth && auth.account) extra.login_hint = auth.account;
      iframe.src = await authorizeUrl(extra);
      document.body.appendChild(iframe);
    });
  }

  async function getToken() {
    if (testBase) return 'test';
    if (!auth) throw new NeedsLogin();
    if (auth.access && Date.now() < auth.accessExp) return auth.access;
    if (auth.refresh) {
      try {
        saveTokens(await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh }));
        return auth.access;
      } catch (e) {
        if (!e.oauth) throw e; // Netzwerkfehler -> später erneut versuchen
      }
    }
    try { await silentLogin(); return auth.access; } catch { throw new NeedsLogin(); }
  }

  // ---------- Microsoft Graph
  async function graph(method, path, { body, headers = {} } = {}) {
    const url = path.startsWith('http') ? path : GRAPH + path;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await getToken();
      const h = { Authorization: `Bearer ${token}`, ...headers };
      let b = body;
      if (body instanceof Blob) h['Content-Type'] = body.type || 'application/octet-stream';
      else if (body != null && typeof body !== 'string') { b = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
      else if (typeof body === 'string' && !h['Content-Type']) h['Content-Type'] = 'text/plain; charset=utf-8';
      const res = await fetch(url, { method, headers: h, body: b, cache: 'no-store' });
      if (res.status === 401 && attempt === 0 && auth) { auth.accessExp = 0; continue; }
      return res;
    }
  }
  async function graphJson(method, path, opts, what) {
    const res = await graph(method, path, opts);
    if (!res.ok) throw await httpError(res, what || `${method} ${path}`);
    return res.json();
  }
  async function listChildren(id) {
    const out = [];
    let url = `/me/drive/items/${id}/children?$top=200&$select=id,name,file,folder,cTag,eTag,parentReference`;
    while (url) {
      const j = await graphJson('GET', url, undefined, 'Ordner lesen');
      out.push(...j.value);
      url = j['@odata.nextLink'];
    }
    return out;
  }
  async function download(id) {
    const res = await graph('GET', `/me/drive/items/${id}/content`);
    if (!res.ok) throw await httpError(res, 'Datei laden');
    return (await res.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }
  async function downloadBlob(id) {
    const res = await graph('GET', `/me/drive/items/${id}/content`);
    if (!res.ok) throw await httpError(res, 'Bild laden');
    return res.blob();
  }
  const uploadNew = (parentId, filename, text, behavior = 'rename') =>
    graphJson('PUT', `/me/drive/items/${parentId}:/${encodeURIComponent(filename)}:/content?@microsoft.graph.conflictBehavior=${behavior}`,
      { body: text }, 'Datei hochladen');
  const uploadExisting = (id, text, eTag) =>
    graph('PUT', `/me/drive/items/${id}/content`, { body: text, headers: eTag ? { 'If-Match': eTag } : {} });
  const createFolder = (parentId, name) =>
    graphJson('POST', `/me/drive/items/${parentId}/children`,
      { body: { name, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' } }, 'Ordner anlegen');
  const patchItem = (id, body) => graphJson('PATCH', `/me/drive/items/${id}`, { body }, 'Umbenennen/Verschieben');
  async function deleteItem(id) {
    const res = await graph('DELETE', `/me/drive/items/${id}`);
    if (!res.ok && res.status !== 404) throw await httpError(res, 'Löschen');
  }

  // ---------- Hilfen
  const safeName = n => (n || '').replace(/[\\/:*?"<>|#%]/g, '-').replace(/[. ]+$/, '').replace(/^[._ ]+/, '').trim() || 'Ohne Namen';
  const fileName = d => safeName(d.name) + '.md';
  const nameFromFile = f => f.replace(/\.md$/i, '');
  const syncInfo = it => ({ cTag: it.cTag, eTag: it.eTag });
  function cardIdMap(md, oldId, newId) {
    const a = Parser.allCards(Parser.parse(md, oldId));
    const b = Parser.allCards(Parser.parse(md, newId));
    return a.map((c, i) => [c.id, b[i].id]);
  }
  // Lokale Zusammenfassung übernimmt die ID der OneDrive-Datei
  function adopt(d, item) {
    Store.replaceDeckId(d.id, {
      ...d, id: item.id, name: nameFromFile(item.name), subjectId: item.parentReference.id,
      sync: syncInfo(item), dirty: undefined, dirtyMeta: undefined,
    }, cardIdMap(d.md, d.id, item.id));
  }

  // ---------- Abgleich
  let timer = null, again = false, pendingLocal = false;

  async function run() {
    if (!state.connected) return;
    if (state.busy) { again = true; return; }
    state.busy = true; state.error = null; state.lastChanged = false; pendingLocal = false;
    emit();
    let changed = false;
    try {
      const root = await graphJson('GET', '/me/drive/special/approot', undefined, 'App-Ordner öffnen');

      // 1) Lokal gelöschte Elemente auch in OneDrive löschen
      for (const id of Store.tombstones()) { await deleteItem(id); Store.clearTombstone(id); }

      // 2) Aktuellen Stand aus OneDrive lesen
      const top = await listChildren(root.id);
      // Fächer = Ordner; versteckte (.obsidian) und eigene Ordner (_bilder) ausgenommen
      const folders = top.filter(i => i.folder && !/^[._]/.test(i.name));
      let imgFolder = top.find(i => i.folder && i.name.toLowerCase() === Images.FOLDER);
      const images = []; // { item, path }
      if (imgFolder) for (const it of await listChildren(imgFolder.id)) if (it.file && Images.isImage(it.name)) images.push({ item: it, path: `${imgFolder.name}/${it.name}` });
      const progItem = top.find(i => i.file && i.name === PROGRESS_FILE);
      const folderById = new Map(folders.map(f => [f.id, f]));
      const files = new Map();
      for (const f of folders) {
        for (const it of await listChildren(f.id)) {
          if (it.name.startsWith('.')) continue;
          if (it.file && /\.md$/i.test(it.name)) files.set(it.id, it);
          else if (it.file && Images.isImage(it.name)) images.push({ item: it, path: `${f.name}/${it.name}` });
          else if (it.folder) { // z. B. Bilder-Unterordner von VS Code/Obsidian
            for (const x of await listChildren(it.id)) if (x.file && Images.isImage(x.name)) images.push({ item: x, path: `${f.name}/${it.name}/${x.name}` });
          }
        }
      }

      // 3) Fächer = Ordner
      for (const s of Store.subjects()) {
        let local = !s.sync;
        if (s.sync && !folderById.has(s.id)) {
          // In OneDrive gelöscht: nur übernehmen, wenn hier nichts Ungesichertes drin ist
          const pending = Store.decksOf(s.id).some(d => !d.sync || d.dirty);
          if (!pending) { Store.removeSubjectLocal(s.id); changed = true; continue; }
          local = true;
        }
        if (local) {
          let f = folders.find(x => x.name.toLowerCase() === safeName(s.name).toLowerCase());
          if (!f) { f = await createFolder(root.id, safeName(s.name)); folders.push(f); folderById.set(f.id, f); }
          Store.replaceSubjectId(s.id, { id: f.id, name: f.name, sync: true });
          changed = true;
        } else if (s.dirtyName) {
          const f = await patchItem(s.id, { name: safeName(s.name) });
          Store.applySubject({ id: s.id, name: f.name, sync: true });
          changed = true;
        } else if (folderById.get(s.id).name !== s.name) {
          Store.applySubject({ id: s.id, name: folderById.get(s.id).name, sync: true });
          changed = true;
        }
      }
      for (const f of folders) {
        if (!Store.subject(f.id)) { Store.applySubject({ id: f.id, name: f.name, sync: true }); changed = true; }
      }

      // 3b) Bilder: neue hochladen (vor den Zusammenfassungen, die sie benutzen), dann fehlende laden
      for (const e of Images.pending()) {
        const blob = await Images.blobOf(e).catch(() => null);
        if (!blob) continue;
        const dir = e.path.split('/').slice(0, -1).join('/').toLowerCase();
        let parent = dir === Images.FOLDER ? null : folders.find(f => f.name.toLowerCase() === dir);
        if (!parent) parent = imgFolder || (imgFolder = await createFolder(root.id, Images.FOLDER));
        const item = await uploadNew(parent.id, e.path.split('/').pop(), blob, 'replace');
        const path = `${parent.name}/${item.name}`;
        Images.uploaded(e.path, path, item);
        images.push({ item, path });
      }
      if (await Images.reconcile(images, downloadBlob)) changed = true;

      // 4) Zusammenfassungen = .md-Dateien
      for (const d of Store.decks()) {
        if (!d.sync) {
          const fname = fileName(d);
          const same = [...files.values()].find(it => it.parentReference.id === d.subjectId && it.name.toLowerCase() === fname.toLowerCase());
          let item;
          if (same && (await download(same.id)) === d.md) item = same;
          else item = await uploadNew(d.subjectId, fname, d.md);
          files.set(item.id, item);
          adopt(d, item);
          changed = true;
          continue;
        }

        const remote = files.get(d.id);
        if (!remote) {
          // In OneDrive gelöscht: lokale Änderungen nicht verlieren, sonst ebenfalls löschen
          if (d.dirty) {
            const item = await uploadNew(d.subjectId, fileName(d), d.md);
            files.set(item.id, item);
            adopt(d, item);
          } else Store.removeDeckLocal(d.id);
          changed = true;
          continue;
        }

        const remoteChanged = remote.cTag !== d.sync.cTag;
        if (d.dirty) {
          let ok = false;
          if (!remoteChanged) {
            const res = await uploadExisting(d.id, d.md, d.sync.eTag);
            if (res.ok) { Store.markDeckSynced(d.id, await res.json(), d.md); ok = true; }
            else if (res.status !== 412) throw await httpError(res, 'Datei speichern');
          }
          if (!ok) {
            // Konflikt: lokale Fassung als Kopie sichern, OneDrive-Fassung übernehmen
            const copyName = safeName(`${d.name} (Konflikt ${new Date().toLocaleDateString('de-DE')})`) + '.md';
            const item = await uploadNew(remote.parentReference.id, copyName, d.md);
            files.set(item.id, item);
            Store.applyDeck({ id: item.id, subjectId: item.parentReference.id, name: nameFromFile(item.name), md: d.md, sync: syncInfo(item), updated: Date.now() });
            const md = await download(d.id);
            Store.applyDeck({ ...d, md, name: nameFromFile(remote.name), subjectId: remote.parentReference.id, sync: syncInfo(remote), dirty: undefined, dirtyMeta: undefined });
            changed = true;
            continue;
          }
        } else if (remoteChanged) {
          const md = await download(d.id);
          Store.applyDeck({ ...d, md, sync: syncInfo(remote) });
          changed = true;
        }

        // Name / Fach
        const cur = Store.deck(d.id);
        if (cur.dirtyMeta) {
          const it = await patchItem(d.id, { name: fileName(cur), parentReference: { id: cur.subjectId } });
          Store.applyDeck({ ...cur, name: nameFromFile(it.name), subjectId: it.parentReference.id, sync: syncInfo(it), dirtyMeta: undefined });
          changed = true;
        } else {
          const name = nameFromFile(remote.name), sid = remote.parentReference.id;
          if (cur.name !== name || cur.subjectId !== sid) { Store.applyDeck({ ...cur, name, subjectId: sid }); changed = true; }
        }
      }

      // Neue Dateien aus OneDrive (z. B. auf einem anderen Gerät oder im Explorer angelegt)
      for (const it of files.values()) {
        if (!Store.deck(it.id) && Store.subject(it.parentReference.id)) {
          const md = await download(it.id);
          Store.applyDeck({ id: it.id, subjectId: it.parentReference.id, name: nameFromFile(it.name), md, sync: syncInfo(it), updated: Date.now() });
          changed = true;
        }
      }

      // 5) Lernfortschritt: je Karte gewinnt der neuere Stand
      let remoteProgress = {};
      if (progItem) {
        try { remoteProgress = JSON.parse(await download(progItem.id)).progress || {}; } catch { remoteProgress = {}; }
      }
      const m = Store.mergeProgress(remoteProgress);
      if (m.localChanged) changed = true;
      if (m.remoteNeedsUpdate) {
        const body = JSON.stringify({ version: 1, updated: new Date().toISOString(), progress: Store.rawProgress() });
        if (progItem) {
          const res = await uploadExisting(progItem.id, body, progItem.eTag);
          if (res.status === 412) again = true; // anderes Gerät war schneller -> gleich nochmal abgleichen
          else if (!res.ok) throw await httpError(res, 'Fortschritt speichern');
        } else {
          await uploadNew(root.id, PROGRESS_FILE, body, 'replace');
        }
      }

      state.lastSync = Date.now();
      state.needsLogin = false;
      write(K_STATE, { lastSync: state.lastSync });
    } catch (e) {
      if (e instanceof NeedsLogin) state.needsLogin = true;
      else state.error = navigator.onLine === false ? 'Keine Internetverbindung' : (e.message || String(e));
      console.warn('Synchronisation:', e);
    } finally {
      state.busy = false;
      state.lastChanged = changed;
      emit();
      if (again) { again = false; schedule(1500); }
    }
  }

  function schedule(delay = 4000) {
    if (!state.connected) return;
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  return {
    state, supported, HOME_URL,
    onChange: fn => listeners.add(fn),

    // Beim Start: Rückkehr von der Microsoft-Anmeldung verarbeiten
    async init() {
      const q = new URLSearchParams(location.search);
      if (!q.has('code') && !q.has('error')) return 'normal';
      if (window.parent !== window) {
        window.parent.postMessage({ kkAuth: location.search }, location.origin);
        return 'iframe';
      }
      history.replaceState(null, '', redirectUri() + location.hash);
      if (q.has('error')) {
        state.error = 'Anmeldung nicht abgeschlossen: ' + (q.get('error_description') || q.get('error'));
        return 'normal';
      }
      try {
        await exchangeCode(q.get('code'), q.get('state'));
        state.connected = true;
        state.needsLogin = false;
      } catch (e) {
        state.error = 'Anmeldung fehlgeschlagen: ' + e.message;
      }
      return 'normal';
    },

    async connect() {
      if (testBase) { localStorage.setItem('kk.test.connected', '1'); state.connected = true; schedule(100); emit(); return; }
      location.assign(await authorizeUrl({ prompt: 'select_account' }));
    },
    async reconnect() {
      if (testBase) { state.needsLogin = false; schedule(100); return; }
      const extra = auth && auth.account ? { login_hint: auth.account } : {};
      location.assign(await authorizeUrl(extra));
    },
    disconnect() {
      auth = null;
      write(K_AUTH, null);
      if (testBase) localStorage.removeItem('kk.test.connected');
      Store.detachAll();
      Images.detachAll();
      Object.assign(state, { connected: false, needsLogin: false, error: null, account: null, lastSync: null });
      write(K_STATE, null);
      emit();
    },
    syncNow: () => { clearTimeout(timer); return run(); },
    schedule,
    // Wird bei jeder lokalen Änderung aufgerufen
    localChange() { pendingLocal = true; schedule(); },

    start() {
      if (state.connected) schedule(300);
      window.addEventListener('online', () => schedule(500));
      document.addEventListener('visibilitychange', () => {
        if (!state.connected) return;
        if (document.visibilityState === 'visible' && Date.now() - (state.lastSync || 0) > 60000) schedule(300);
        if (document.visibilityState === 'hidden' && (pendingLocal || Store.hasPendingChanges() || Images.hasPending())) { clearTimeout(timer); run(); }
      });
    },
  };
})();
