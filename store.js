// Speicher-Schicht. Aktuell: localStorage im Browser.
// Später wird hier die OneDrive-Anbindung eingehängt (gleiche Schnittstelle).
//
// Datenmodell:
//   Fach (subject)            { id, name }
//   Zusammenfassung (deck)    { id, subjectId, name, md, updated }
//   Lernfortschritt           { [kartenId]: { box, due, last, r, reviews } }

const Store = (() => {
  const K_SUBJECTS = 'kk.subjects';
  const K_DECKS = 'kk.decks';
  const K_PROGRESS = 'kk.progress';

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });

  let subjects = read(K_SUBJECTS, []);
  let decks = read(K_DECKS, []);
  let progress = read(K_PROGRESS, {});

  // Ältere Daten (ohne Fächer): jede Zusammenfassung bekommt ein eigenes Fach mit gleichem Namen.
  function migrate() {
    let changed = false;
    for (const d of decks) {
      if (!d.subjectId || !subjects.some(s => s.id === d.subjectId)) {
        const s = { id: newId(), name: d.name };
        subjects.push(s);
        d.subjectId = s.id;
        changed = true;
      }
    }
    if (changed) { write(K_SUBJECTS, subjects); write(K_DECKS, decks); }
  }
  migrate();

  return {
    newId,
    byName,

    // --- Fächer
    subjects: () => subjects.slice().sort(byName),
    subject: id => subjects.find(s => s.id === id),
    saveSubject(s) {
      const i = subjects.findIndex(x => x.id === s.id);
      if (i >= 0) subjects[i] = s; else subjects.push(s);
      write(K_SUBJECTS, subjects);
      return s;
    },
    deleteSubject(id) {
      subjects = subjects.filter(s => s.id !== id);
      decks = decks.filter(d => d.subjectId !== id);
      write(K_SUBJECTS, subjects);
      write(K_DECKS, decks);
    },

    // --- Zusammenfassungen
    decks: () => decks,
    decksOf: subjectId => decks.filter(d => d.subjectId === subjectId).sort(byName),
    deck: id => decks.find(d => d.id === id),
    saveDeck(deck) {
      deck.updated = Date.now();
      const i = decks.findIndex(d => d.id === deck.id);
      if (i >= 0) decks[i] = deck; else decks.push(deck);
      write(K_DECKS, decks);
      return deck;
    },
    deleteDeck(id) {
      decks = decks.filter(d => d.id !== id);
      write(K_DECKS, decks);
    },

    // --- Lernfortschritt
    progress: id => progress[id],
    setProgress(id, p) { progress[id] = p; write(K_PROGRESS, progress); },
    resetProgress(ids) { ids.forEach(id => delete progress[id]); write(K_PROGRESS, progress); },

    // --- Sicherung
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
      write(K_SUBJECTS, subjects);
      write(K_DECKS, decks);
      write(K_PROGRESS, progress);
      migrate();
    },
  };
})();
