// Speicher-Schicht: localStorage im Browser, abgeglichen mit OneDrive über sync.js.
//
// Datenmodell:
//   Fach (subject)            { id, name, sync?, dirtyName? }
//   Zusammenfassung (deck)    { id, subjectId, name, md, updated, sync?: { cTag, eTag }, dirty?, dirtyMeta? }
//   Lernfortschritt           { [kartenId]: { box, due, last, r, reviews } | { cleared: true, last } }
//
// "sync" gesetzt  = existiert in OneDrive (id ist dann die OneDrive-Element-ID)
// "dirty"         = Inhalt lokal geändert, noch nicht hochgeladen
// "dirtyMeta"     = Name oder Fach lokal geändert
// Gelöschte, bereits synchronisierte Elemente landen in "tombstones" und werden beim nächsten Abgleich in OneDrive gelöscht.

const Store = (() => {
  const K_SUBJECTS = 'kk.subjects';
  const K_DECKS = 'kk.decks';
  const K_PROGRESS = 'kk.progress';
  const K_TOMBS = 'kk.tombstones';
  const K_ALIAS = 'kk.alias';

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const copy = o => (o ? JSON.parse(JSON.stringify(o)) : o);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });

  let subjects = read(K_SUBJECTS, []);
  let decks = read(K_DECKS, []);
  let progress = read(K_PROGRESS, {});
  let tombs = read(K_TOMBS, []);
  // Alte ID -> neue ID (wenn ein Element beim ersten Abgleich die OneDrive-ID bekommt).
  // So landen Änderungen aus noch offenen Ansichten trotzdem beim richtigen Element.
  let alias = read(K_ALIAS, {});
  const R = id => { let x = id; for (let i = 0; i < 5 && alias[x]; i++) x = alias[x]; return x; };
  const addAlias = (o, n) => { if (o !== n) { alias[o] = n; write(K_ALIAS, alias); } };

  const saveSubjects = () => write(K_SUBJECTS, subjects);
  const saveDecks = () => write(K_DECKS, decks);
  const saveProgress = () => write(K_PROGRESS, progress);
  const saveTombs = () => write(K_TOMBS, tombs);

  const api = {
    newId,
    byName,
    onLocalChange: null, // wird von der App gesetzt (stößt die Synchronisation an)
  };
  const changed = () => { if (api.onLocalChange) api.onLocalChange(); };

  // Ältere Daten (ohne Fächer): jede Zusammenfassung bekommt ein eigenes Fach mit gleichem Namen.
  function migrate() {
    let dirty = false;
    for (const d of decks) {
      if (!d.subjectId || !subjects.some(s => s.id === d.subjectId)) {
        const s = { id: newId(), name: d.name };
        subjects.push(s);
        d.subjectId = s.id;
        dirty = true;
      }
    }
    if (dirty) { saveSubjects(); saveDecks(); }
  }
  migrate();

  Object.assign(api, {
    // ---------- Fächer (Rückgabe immer als Kopie)
    subjects: () => copy(subjects).sort(byName),
    subject: id => copy(subjects.find(s => s.id === R(id))),
    resolveId: R,
    saveSubject(s) {
      s = copy(s);
      s.id = R(s.id);
      const i = subjects.findIndex(x => x.id === s.id);
      if (i >= 0 && subjects[i].sync && subjects[i].name !== s.name) s.dirtyName = true;
      if (i >= 0) subjects[i] = s; else subjects.push(s);
      saveSubjects();
      changed();
      return copy(s);
    },
    deleteSubject(id) {
      id = R(id);
      const s = subjects.find(x => x.id === id);
      if (s && s.sync) { tombs.push(id); saveTombs(); }
      subjects = subjects.filter(x => x.id !== id);
      decks = decks.filter(d => d.subjectId !== id);
      saveSubjects(); saveDecks();
      changed();
    },

    // ---------- Zusammenfassungen (Rückgabe immer als Kopie)
    decks: () => copy(decks),
    decksOf: subjectId => copy(decks.filter(d => d.subjectId === R(subjectId))).sort(byName),
    deck: id => copy(decks.find(d => d.id === R(id))),
    saveDeck(deck) {
      deck = copy(deck);
      deck.id = R(deck.id);
      deck.subjectId = R(deck.subjectId);
      const i = decks.findIndex(d => d.id === deck.id);
      const old = i >= 0 ? decks[i] : null;
      if (old && old.sync) {
        if (old.md !== deck.md) deck.dirty = true;
        if (old.name !== deck.name || old.subjectId !== deck.subjectId) deck.dirtyMeta = true;
      }
      deck.updated = Date.now();
      if (i >= 0) decks[i] = deck; else decks.push(deck);
      saveDecks();
      changed();
      return copy(deck);
    },
    deleteDeck(id) {
      id = R(id);
      const d = decks.find(x => x.id === id);
      if (d && d.sync) { tombs.push(id); saveTombs(); }
      decks = decks.filter(x => x.id !== id);
      saveDecks();
      changed();
    },

    // ---------- Lernfortschritt
    progress: id => { const p = progress[id]; return p && !p.cleared ? p : undefined; },
    setProgress(id, p) { progress[id] = p; saveProgress(); changed(); },
    // Zurücksetzen als "Grabstein", damit es sich auf andere Geräte überträgt
    resetProgress(ids) {
      const now = Date.now();
      ids.forEach(id => { if (progress[id]) progress[id] = { cleared: true, last: now }; });
      saveProgress();
      changed();
    },

    // ---------- Sicherung
    exportAll: () => JSON.stringify({ version: 2, exported: new Date().toISOString(), subjects, decks, progress }, null, 2),
    importAll(json) {
      const data = JSON.parse(json);
      if (!Array.isArray(data.decks)) throw new Error('Ungültige Sicherungsdatei');
      for (const s of data.subjects || []) {
        const i = subjects.findIndex(x => x.id === s.id);
        if (i >= 0) subjects[i] = s; else subjects.push(s);
      }
      for (const d of data.decks) {
        const i = decks.findIndex(x => x.id === d.id);
        if (i >= 0) decks[i] = d; else decks.push(d);
      }
      Object.assign(progress, data.progress || {});
      saveSubjects(); saveDecks(); saveProgress();
      migrate();
      changed();
    },

    // ---------- Nur für die Synchronisation (lösen keinen neuen Abgleich aus)
    tombstones: () => tombs.slice(),
    clearTombstone(id) { tombs = tombs.filter(x => x !== id); saveTombs(); },
    applySubject(s) {
      const i = subjects.findIndex(x => x.id === s.id);
      if (i >= 0) subjects[i] = copy(s); else subjects.push(copy(s));
      saveSubjects();
    },
    removeSubjectLocal(id) {
      subjects = subjects.filter(x => x.id !== id);
      decks = decks.filter(d => d.subjectId !== id);
      saveSubjects(); saveDecks();
    },
    replaceSubjectId(oldId, newSubject) {
      subjects = subjects.filter(x => x.id !== oldId && x.id !== newSubject.id);
      subjects.push(copy(newSubject));
      decks.forEach(d => { if (d.subjectId === oldId) d.subjectId = newSubject.id; });
      addAlias(oldId, newSubject.id);
      saveSubjects(); saveDecks();
    },
    applyDeck(d) {
      const i = decks.findIndex(x => x.id === d.id);
      if (i >= 0) decks[i] = copy(d); else decks.push(copy(d));
      saveDecks();
    },
    removeDeckLocal(id) { decks = decks.filter(x => x.id !== id); saveDecks(); },
    // Zusammenfassung bekommt eine neue ID (OneDrive-ID); Kartenfortschritt wird mit umgezogen
    replaceDeckId(oldId, newDeck, cardIdMap) {
      decks = decks.filter(x => x.id !== oldId && x.id !== newDeck.id);
      decks.push(copy(newDeck));
      for (const [o, n] of cardIdMap) {
        if (progress[o] && o !== n) {
          progress[n] = { ...progress[o], last: Math.max(progress[o].last || 0, Date.now() - 1) };
          delete progress[o];
        }
      }
      addAlias(oldId, newDeck.id);
      saveDecks(); saveProgress();
    },
    markDeckSynced(id, item, uploadedMd) {
      const d = decks.find(x => x.id === id);
      if (!d) return;
      d.sync = { cTag: item.cTag, eTag: item.eTag };
      if (d.md === uploadedMd) delete d.dirty;
      saveDecks();
    },
    rawProgress: () => progress,
    // Abgleich je Karte: der neuere Eintrag (Feld "last") gewinnt
    mergeProgress(remote) {
      let localChanged = false, remoteNeedsUpdate = false;
      for (const [id, r] of Object.entries(remote || {})) {
        const l = progress[id];
        if (!l || (r.last || 0) > (l.last || 0)) { progress[id] = r; localChanged = true; }
      }
      for (const [id, l] of Object.entries(progress)) {
        const r = remote ? remote[id] : null;
        if (!r || (l.last || 0) > (r.last || 0)) { remoteNeedsUpdate = true; break; }
      }
      if (localChanged) saveProgress();
      return { localChanged, remoteNeedsUpdate };
    },
    // Nach "Verbindung trennen": alles wieder als rein lokal betrachten
    detachAll() {
      subjects.forEach(s => { delete s.sync; delete s.dirtyName; });
      decks.forEach(d => { delete d.sync; delete d.dirty; delete d.dirtyMeta; });
      tombs = [];
      saveSubjects(); saveDecks(); saveTombs();
    },
    hasPendingChanges: () => tombs.length > 0 || subjects.some(s => !s.sync || s.dirtyName) ||
      decks.some(d => !d.sync || d.dirty || d.dirtyMeta),
  });

  return api;
})();
