// Speicher-Schicht. Aktuell: localStorage im Browser.
// Später wird hier die OneDrive-Anbindung eingehängt (gleiche Schnittstelle).

const Store = (() => {
  const K_DECKS = 'kk.decks';
  const K_PROGRESS = 'kk.progress';

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let decks = read(K_DECKS, []);
  let progress = read(K_PROGRESS, {});

  return {
    decks: () => decks,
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
    progress: id => progress[id],
    setProgress(id, p) { progress[id] = p; write(K_PROGRESS, progress); },
    resetProgress(ids) { ids.forEach(id => delete progress[id]); write(K_PROGRESS, progress); },

    exportAll: () => JSON.stringify({ version: 1, exported: new Date().toISOString(), decks, progress }, null, 2),
    importAll(json) {
      const data = JSON.parse(json);
      if (!Array.isArray(data.decks)) throw new Error('Ungültige Sicherungsdatei');
      for (const d of data.decks) {
        const i = decks.findIndex(x => x.id === d.id);
        if (i >= 0) decks[i] = d; else decks.push(d);
      }
      Object.assign(progress, data.progress || {});
      write(K_DECKS, decks);
      write(K_PROGRESS, progress);
    },
  };
})();
