const APP_VERSION = '4';

// ---------- Hilfsfunktionen ----------
const $ = sel => document.querySelector(sel);
const DAY = 86400000;
const INTERVALS = [0, 1, 3, 7, 16, 35, 90]; // Tage je Lernstufe (Leitner)
const MAX_BOX = INTERVALS.length - 1;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function renderMd(src) {
  const math = [];
  src = src.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (m, d, i) => {
    math.push([d ?? i, d != null]);
    return `@@M${math.length - 1}@@`;
  });
  let html = window.marked ? marked.parse(src) : `<pre>${esc(src)}</pre>`;
  return html.replace(/@@M(\d+)@@/g, (m, n) => {
    const [tex, display] = math[n];
    return window.katex ? katex.renderToString(tex, { displayMode: display, throwOnError: false }) : esc(tex);
  });
}

// Letzte Bewertung einer Karte: 2 = gewusst, 1 = unsicher, 0 = nicht gewusst, null = neu
function lastRating(p) {
  if (!p) return null;
  if (p.r != null) return p.r;
  return p.box === 0 ? 0 : 2; // ältere Einträge ohne gespeicherte Bewertung
}

function stats(cards) {
  const now = Date.now();
  const s = { total: cards.length, due: 0, knew: 0, unsure: 0, wrong: 0, fresh: 0 };
  for (const c of cards) {
    const p = Store.progress(c.id);
    if (!p || p.due <= now) s.due++;
    const r = lastRating(p);
    if (r === 2) s.knew++; else if (r === 1) s.unsure++; else if (r === 0) s.wrong++; else s.fresh++;
  }
  return s;
}

// Balken nach letzter Bewertung: grün = gewusst, gelb = unsicher, rot = nicht gewusst, grau = neu
function barHtml(s, cls = 'bar') {
  const pct = n => s.total ? (100 * n / s.total).toFixed(2) : 0;
  const tip = `${s.knew} gewusst · ${s.unsure} unsicher · ${s.wrong} nicht gewusst · ${s.fresh} neu`;
  return `<span class="${cls}" title="${tip}"><span class="seg-knew" style="width:${pct(s.knew)}%"></span><span class="seg-unsure" style="width:${pct(s.unsure)}%"></span><span class="seg-wrong" style="width:${pct(s.wrong)}%"></span></span>`;
}

function statsHtml(s) {
  const done = s.total && s.knew === s.total;
  return `<span class="stat ${done ? 'done' : ''}" title="gewusst / gesamt">${s.knew} / ${s.total}</span>${barHtml(s)}`;
}

function nodeAt(root, key) {
  if (!key) return root;
  let n = root;
  for (const i of key.split('.')) { n = n.children[+i]; if (!n) return null; }
  return n;
}

function parsedDeck(deck) { return Parser.parse(deck.md, deck.id); }

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- Layout ----------
function setHeader(title, { back = null, actions = '' } = {}) {
  $('#title').textContent = title;
  document.title = title === 'Karteikarten' ? title : `${title} · Karteikarten`;
  const b = $('#backBtn');
  b.hidden = !back;
  b.onclick = () => { location.hash = back; };
  $('#headerActions').innerHTML = actions;
}

// ---------- Router ----------
window.addEventListener('hashchange', route);
function route() {
  const [, view, a, b, c] = location.hash.split('/');
  document.onkeydown = null;
  $('#view').onchange = null;
  switch (view) {
    case 'deck': return viewDeck(a);
    case 'edit': return viewEdit(a);
    case 'learn': return viewLearn(a, b || '', c || 'due');
    default: return viewHome();
  }
}

// ---------- Startseite ----------
function viewHome() {
  setHeader('Karteikarten', {
    actions: `<button class="btn" id="importBtn">Importieren</button>
              <button class="btn primary" id="newBtn">+ Neu</button>`,
  });
  const decks = Store.decks().slice().sort((x, y) => x.name.localeCompare(y.name, 'de'));
  $('#view').innerHTML = decks.length ? `
    <div class="grid">
      ${decks.map(d => {
        const s = stats(Parser.allCards(parsedDeck(d)));
        return `<a class="deck-card" href="#/deck/${d.id}">
          <h2>${esc(d.name)}</h2>
          <div class="row">${statsHtml(s)}</div>
          <small>${s.due ? `${s.due} Karten fällig` : 'Alles erledigt ✓'}</small>
        </a>`;
      }).join('')}
    </div>
    <div class="footer-actions">
      <button class="btn ghost" id="exportAll">Sicherung herunterladen</button>
      <button class="btn ghost" id="importAll">Sicherung laden</button>
    </div>` : `
    <div class="empty">
      <p>Noch keine Fächer vorhanden.</p>
      <p>Lege ein neues Fach an, importiere eine Markdown-Datei<br>oder starte mit dem Beispiel.</p>
      <button class="btn primary" id="sampleBtn">Beispiel laden</button>
      <p><button class="btn ghost" id="importAll">Sicherung laden</button></p>
    </div>`;
  $('#view').insertAdjacentHTML('beforeend', `<p class="version">Version ${APP_VERSION}</p>`);

  $('#newBtn').onclick = () => { location.hash = '#/edit/new'; };
  $('#importBtn').onclick = () => $('#fileInput').click();
  $('#importAll').onclick = () => $('#backupInput').click();
  if ($('#exportAll')) $('#exportAll').onclick = () =>
    download(`karteikarten-sicherung-${new Date().toISOString().slice(0, 10)}.json`, Store.exportAll(), 'application/json');
  if ($('#sampleBtn')) $('#sampleBtn').onclick = async () => {
    try {
      const md = await (await fetch('beispiel.md')).text();
      Store.saveDeck({ id: uid(), name: 'Beispiel', md });
      route();
    } catch { alert('Beispiel konnte nicht geladen werden.'); }
  };
}

$('#fileInput').onchange = async e => {
  for (const f of e.target.files) {
    const md = await f.text();
    const name = f.name.replace(/\.(md|markdown|txt)$/i, '');
    const existing = Store.decks().find(d => d.name === name);
    if (existing && confirm(`„${name}“ existiert bereits. Inhalt ersetzen? (Lernfortschritt bleibt erhalten)`)) {
      existing.md = md; Store.saveDeck(existing);
    } else if (!existing) {
      Store.saveDeck({ id: uid(), name, md });
    }
  }
  e.target.value = '';
  route();
};

$('#backupInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { Store.importAll(await f.text()); route(); }
  catch (err) { alert('Fehler beim Laden: ' + err.message); }
};

function download(name, content, type = 'text/markdown') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Filter & Auswahl ----------
const FILTERS = [
  ['weak', 'Nicht grün', 'rote, gelbe und neue Karten'],
  ['red', 'Nur rot', 'nur nicht gewusste Karten'],
  ['due', 'Fällig', 'nach Wiederholungsplan fällige Karten'],
  ['all', 'Alle', 'alle Karten'],
];
const getFilter = () => localStorage.getItem('kk.filter') || 'weak';

function matches(card, mode, now = Date.now()) {
  const p = Store.progress(card.id);
  const r = lastRating(p);
  if (mode === 'weak') return r !== 2;
  if (mode === 'red') return r === 0;
  if (mode === 'due') return !p || p.due <= now;
  return true;
}

function ratingClass(card) {
  const r = lastRating(Store.progress(card.id));
  return r == null ? 'rn' : `r${r}`;
}

const selKey = id => `kk.sel.${id}`;
const loadSel = id => new Set(JSON.parse(sessionStorage.getItem(selKey(id)) || '[]'));
const saveSel = (id, set) => sessionStorage.setItem(selKey(id), JSON.stringify([...set]));
const openKey = id => `kk.open.${id}`;

// ---------- Fach-Ansicht (Kapitelbaum) ----------
function viewDeck(id) {
  const deck = Store.deck(id);
  if (!deck) return (location.hash = '#/');
  const root = parsedDeck(deck);
  const all = Parser.allCards(root);
  const s = stats(all);
  const filter = getFilter();
  const filterLabel = FILTERS.find(f => f[0] === filter)[1];
  const count = cards => cards.filter(c => matches(c, filter)).length;
  const sel = loadSel(id);
  const allIds = new Set(all.map(c => c.id));
  [...sel].forEach(x => { if (!allIds.has(x)) sel.delete(x); }); // gelöschte Karten aus Auswahl entfernen
  const savedOpen = JSON.parse(sessionStorage.getItem(openKey(id)) || 'null');

  setHeader(deck.name, {
    back: '#/',
    actions: `<button class="btn" id="editBtn">Bearbeiten</button>
              <details class="menu"><summary class="btn">⋯</summary><div>
                <button id="dlBtn">Als .md herunterladen</button>
                <button id="resetBtn">Lernfortschritt zurücksetzen</button>
                <button id="delBtn" class="danger">Fach löschen</button>
              </div></details>`,
  });

  const cardRow = c => `
    <div class="card-row">
      <label><input type="checkbox" class="sel-card" value="${c.id}" ${sel.has(c.id) ? 'checked' : ''}>
        <span class="dot ${ratingClass(c)}"></span><span class="q">${esc(c.question)}</span></label>
      <a class="btn small play" href="#/learn/${id}/c-${c.id}/all" title="Nur diese Frage lernen">▶</a>
    </div>`;

  function renderNode(node, key, depth) {
    const cards = Parser.allCards(node);
    if (!cards.length) return '';
    const n = count(cards);
    const open = savedOpen ? savedOpen.includes(key) : depth < 1;
    return `<details class="node" data-key="${key}" ${open ? 'open' : ''}>
      <summary>
        <input type="checkbox" class="sel-node" data-key="${key}" title="Kapitel auswählen">
        <span class="node-title">${esc(node.title)}</span>
        <span class="node-stats">${statsHtml(stats(cards))}</span>
        <a class="btn small play ${n ? 'primary' : 'disabled'}" href="#/learn/${id}/${key}/${filter}"
           title="${n} Karten lernen (${filterLabel})">▶ ${n}</a>
      </summary>
      <div class="node-body">
        ${node.cards.map(cardRow).join('')}
        ${node.children.map((c, i) => renderNode(c, `${key}.${i}`, depth + 1)).join('')}
      </div>
    </details>`;
  }

  const total = count(all);
  $('#view').innerHTML = `
    <section class="deck-head">
      <div class="big-stats">
        <div><b>${s.total}</b><span>Karten</span></div>
        <div><b>${s.due}</b><span>fällig</span></div>
        <div><b>${s.knew}</b><span>gewusst</span></div>
      </div>
      ${barHtml(s, 'bar big-bar')}
      <div class="legend">
        <span><i class="seg-knew"></i>gewusst (${s.knew})</span>
        <span><i class="seg-unsure"></i>unsicher (${s.unsure})</span>
        <span><i class="seg-wrong"></i>nicht gewusst (${s.wrong})</span>
        <span><i></i>neu (${s.fresh})</span>
      </div>
      <div class="filter-label">Was lernen?</div>
      <div class="segmented" id="filterSeg">
        ${FILTERS.map(([k, label, tip]) => `<button data-f="${k}" class="${k === filter ? 'active' : ''}" title="${tip}">${label}</button>`).join('')}
      </div>
      <div class="deck-buttons">
        <a class="btn primary big ${total ? '' : 'disabled'}" href="#/learn/${id}//${filter}">Ganzes Fach lernen (${total})</a>
      </div>
      <label class="toggle"><input type="checkbox" id="shuffleChk" ${localStorage.getItem('kk.shuffle') === '1' ? 'checked' : ''}> Karten mischen</label>
    </section>
    ${all.length ? `
    <div class="tree-tools">
      <button class="btn ghost small" id="expandAll">Alle aufklappen</button>
      <button class="btn ghost small" id="collapseAll">Alle zuklappen</button>
    </div>
    <section class="tree" id="tree">
      ${root.cards.map(cardRow).join('')}
      ${root.children.map((c, i) => renderNode(c, `${i}`, 0)).join('')}
    </section>
    <div class="selbar" id="selbar" hidden></div>`
    : `<div class="empty"><p>Noch keine Karten erkannt.</p><p>Tippe auf „Bearbeiten“, um Inhalte hinzuzufügen.</p></div>`}`;

  // --- Filter
  document.querySelectorAll('#filterSeg button').forEach(b => b.onclick = () => {
    localStorage.setItem('kk.filter', b.dataset.f);
    viewDeck(id);
  });

  // --- Aufgeklappte Kapitel merken
  const saveOpen = () => sessionStorage.setItem(openKey(id),
    JSON.stringify([...document.querySelectorAll('details.node[open]')].map(d => d.dataset.key)));
  document.querySelectorAll('details.node').forEach(d => d.addEventListener('toggle', saveOpen));
  if ($('#expandAll')) {
    $('#expandAll').onclick = () => { document.querySelectorAll('details.node').forEach(d => d.open = true); saveOpen(); };
    $('#collapseAll').onclick = () => { document.querySelectorAll('details.node').forEach(d => d.open = false); saveOpen(); };
  }

  // --- Auswahl
  // Klicks auf Häkchen und Buttons in der Kapitelzeile sollen das Kapitel nicht auf-/zuklappen
  document.querySelectorAll('.node > summary .sel-node, .node > summary .play').forEach(el =>
    el.addEventListener('click', e => e.stopPropagation()));
  document.querySelectorAll('.node > summary').forEach(sm => sm.addEventListener('click', e => {
    if (e.target.closest('.sel-node, .play')) e.preventDefault();
  }));

  function refreshSel() {
    saveSel(id, sel);
    document.querySelectorAll('.sel-card').forEach(cb => { cb.checked = sel.has(cb.value); });
    document.querySelectorAll('.sel-node').forEach(cb => {
      const ids = Parser.allCards(nodeAt(root, cb.dataset.key)).map(c => c.id);
      const k = ids.filter(x => sel.has(x)).length;
      cb.checked = k > 0 && k === ids.length;
      cb.indeterminate = k > 0 && k < ids.length;
    });
    const bar = $('#selbar');
    if (!bar) return;
    const chosen = all.filter(c => sel.has(c.id));
    const nf = count(chosen);
    bar.hidden = !chosen.length;
    bar.innerHTML = `
      <span><b>${chosen.length}</b> ausgewählt</span>
      <div class="selbar-btns">
        <button class="btn ghost small" id="selClear">Aufheben</button>
        <a class="btn small" href="#/learn/${id}/sel/all">Alle (${chosen.length})</a>
        ${filter !== 'all' ? `<a class="btn small primary ${nf ? '' : 'disabled'}" href="#/learn/${id}/sel/${filter}">${filterLabel} (${nf})</a>` : ''}
      </div>`;
    if ($('#selClear')) $('#selClear').onclick = () => { sel.clear(); refreshSel(); };
  }

  $('#view').onchange = e => {
    if (e.target.classList.contains('sel-card')) {
      e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value);
      refreshSel();
    } else if (e.target.classList.contains('sel-node')) {
      const ids = Parser.allCards(nodeAt(root, e.target.dataset.key)).map(c => c.id);
      ids.forEach(x => e.target.checked ? sel.add(x) : sel.delete(x));
      refreshSel();
    }
  };
  refreshSel();

  $('#shuffleChk').onchange = e => localStorage.setItem('kk.shuffle', e.target.checked ? '1' : '0');
  $('#editBtn').onclick = () => { location.hash = `#/edit/${id}`; };
  $('#dlBtn').onclick = () => download(`${deck.name}.md`, deck.md);
  $('#resetBtn').onclick = () => {
    if (confirm('Lernfortschritt für dieses Fach wirklich zurücksetzen?')) { Store.resetProgress(all.map(c => c.id)); route(); }
  };
  $('#delBtn').onclick = () => {
    if (confirm(`Fach „${deck.name}“ wirklich löschen?`)) { Store.deleteDeck(id); location.hash = '#/'; }
  };
}

// ---------- Editor ----------
function viewEdit(id) {
  const isNew = id === 'new';
  const deck = isNew ? { id: uid(), name: '', md: '# Kapitel 1\n\n## Erste Frage?\nAntwort …\n' } : Store.deck(id);
  if (!deck) return (location.hash = '#/');

  setHeader(isNew ? 'Neues Fach' : 'Bearbeiten', {
    back: isNew ? '#/' : `#/deck/${id}`,
    actions: `<button class="btn primary" id="saveBtn">Speichern</button>`,
  });

  $('#view').innerHTML = `
    <div class="editor">
      <input id="nameInput" class="input" placeholder="Name des Fachs, z. B. Datenbanken" value="${esc(deck.name)}">
      <textarea id="mdInput" class="input" spellcheck="true">${esc(deck.md)}</textarea>
      <div class="editor-info" id="parseInfo"></div>
      <details class="help">
        <summary>Format-Hilfe</summary>
        <pre># Kapitel
## Unterkapitel
### Frage als Überschrift?
Antwort darunter – beliebig lang, mit **Fett**, Listen,
Formeln wie $E = mc^2$ oder $$\\sum_{i=1}^n i$$ und Code.

## Anderes Unterkapitel
Was ist X? :: Schnellkarte in einer Zeile
Was ist Y? :: Noch eine</pre>
        <p>Eine Überschrift <b>ohne Unterüberschriften</b> mit Text darunter wird zur Karte.
        Alle Überschriften darüber sind Kapitel. Zeilen mit <code> :: </code> sind Schnellkarten.</p>
      </details>
    </div>`;

  const ta = $('#mdInput');
  const info = () => {
    const root = Parser.parse(ta.value, deck.id);
    const n = Parser.allCards(root).length;
    let chapters = 0;
    (function count(x) { x.children.forEach(c => { chapters++; count(c); }); })(root);
    $('#parseInfo').textContent = `${n} Karten in ${chapters} Kapiteln erkannt`;
  };
  ta.oninput = info;
  info();

  ta.onkeydown = e => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en } = ta;
      ta.setRangeText('  ', s, en, 'end');
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
  };

  function save() {
    const name = $('#nameInput').value.trim();
    if (!name) { alert('Bitte einen Namen eingeben.'); $('#nameInput').focus(); return; }
    deck.name = name;
    deck.md = ta.value;
    Store.saveDeck(deck);
    location.hash = `#/deck/${deck.id}`;
  }
  $('#saveBtn').onclick = save;
}

// ---------- Lernmodus ----------
function viewLearn(id, key, mode) {
  const deck = Store.deck(id);
  if (!deck) return (location.hash = '#/');
  const root = parsedDeck(deck);
  let queue, title;
  if (key === 'sel') {                       // Auswahl aus dem Kapitelbaum
    const sel = loadSel(id);
    queue = Parser.allCards(root).filter(c => sel.has(c.id));
    title = 'Auswahl';
  } else if (key.startsWith('c-')) {         // eine einzelne Frage
    queue = Parser.allCards(root).filter(c => c.id === key.slice(2));
    title = 'Einzelne Frage';
  } else {                                   // ein Kapitel (oder ganzes Fach)
    const node = nodeAt(root, key);
    if (!node) return (location.hash = `#/deck/${id}`);
    queue = Parser.allCards(node);
    title = node.title || deck.name;
  }
  queue = queue.filter(c => matches(c, mode));
  if (localStorage.getItem('kk.shuffle') === '1') shuffle(queue);

  const total = queue.length;
  const result = { 0: 0, 1: 0, 2: 0 }; // Ergebnis beim ersten Versuch je Karte
  const answered = new Set();          // Karten, die schon einmal bewertet wurden
  let card = null, flipped = false;

  setHeader(title, { back: `#/deck/${id}` });

  function next() {
    card = queue.shift();
    flipped = false;
    if (!card) return finish();
    const repeat = answered.has(card.id);
    const open = queue.filter(c => answered.has(c.id)).length + (repeat ? 1 : 0);
    $('#view').innerHTML = `
      <div class="learn">
        <div class="progress"><span style="width:${100 * answered.size / total}%"></span></div>
        <div class="counter">${repeat
          ? `<span class="tag">Wiederholung</span> ${answered.size} / ${total} · noch ${open} zu wiederholen`
          : `Karte ${answered.size + 1} / ${total}${open ? ` · ${open} zu wiederholen` : ''}`}</div>
        <article class="flashcard" id="fc">
          <div class="crumb">${esc(card.path.join(' › '))}</div>
          <div class="question md">${renderMd(card.question)}</div>
          <div class="answer md" hidden>${renderMd(card.answer)}</div>
        </article>
        <div class="actions" id="actions">
          <button class="btn primary big wide" id="showBtn">Antwort zeigen <kbd>Leertaste</kbd></button>
        </div>
      </div>`;
    $('#showBtn').onclick = flip;
    $('#fc').onclick = () => { if (!flipped) flip(); };
  }

  function flip() {
    flipped = true;
    $('#fc .answer').hidden = false;
    $('#fc').classList.add('flipped');
    $('#actions').innerHTML = `
      <button class="btn rate r0" data-r="0">Nicht gewusst <kbd>1</kbd></button>
      <button class="btn rate r1" data-r="1">Unsicher <kbd>2</kbd></button>
      <button class="btn rate r2" data-r="2">Gewusst <kbd>3</kbd></button>`;
    document.querySelectorAll('.rate').forEach(b => b.onclick = () => rate(+b.dataset.r));
  }

  function rate(r) {
    const now = Date.now();
    const p = Store.progress(card.id) || { box: 0, reviews: 0 };
    let box = p.box;
    if (r === 0) box = 0;
    else if (r === 1) box = Math.max(1, box - 1);
    else box = Math.min(MAX_BOX, box + 1);
    const days = r === 0 ? 0 : Math.max(1, INTERVALS[box]);
    Store.setProgress(card.id, { box, due: now + days * DAY - 3600000, last: now, r: answered.has(card.id) ? p.r : r, reviews: (p.reviews || 0) + 1 });

    if (!answered.has(card.id)) { answered.add(card.id); result[r]++; }
    // Nicht gewusst: kommt in dieser Runde nach ein paar Karten nochmal, bis sie sitzt
    if (r === 0) queue.splice(Math.min(3, queue.length), 0, card);
    next();
  }

  function finish() {
    document.onkeydown = null;
    $('#view').innerHTML = `
      <div class="empty finish">
        ${total ? `<h2>Geschafft! 🎉</h2>
          <div class="big-stats">
            <div><b class="c2">${result[2]}</b><span>gewusst</span></div>
            <div><b class="c1">${result[1]}</b><span>unsicher</span></div>
            <div><b class="c0">${result[0]}</b><span>nicht gewusst</span></div>
          </div>` : `<h2>Keine passenden Karten 👍</h2><p>Mit dem gewählten Filter gibt es hier gerade nichts zu lernen.</p>`}
        <p>
          <a class="btn primary" href="#/deck/${id}">Zurück zum Fach</a>
          <a class="btn" href="#/learn/${id}/${key}/all" onclick="setTimeout(route)">Alle Karten üben</a>
        </p>
      </div>`;
  }

  document.onkeydown = e => {
    if (e.target.matches('input, textarea')) return;
    if (!flipped && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flip(); }
    else if (flipped && ['1', '2', '3'].includes(e.key)) rate(+e.key - 1);
    else if (e.key === 'Escape') location.hash = `#/deck/${id}`;
  };

  next();
}

// ---------- Start ----------
document.addEventListener('click', e => {
  document.querySelectorAll('details.menu[open]').forEach(m => { if (!m.contains(e.target)) m.open = false; });
});
route();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Neue Version installiert -> Seite einmal automatisch neu laden
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
