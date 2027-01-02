const APP_VERSION = '25';

// ---------- Hilfsfunktionen ----------
const $ = sel => document.querySelector(sel);
const INTERVALS = [0, 1, 3, 7, 16, 35, 90]; // Tage je Lernstufe (Leitner)
const MAX_BOX = INTERVALS.length - 1;
const REPEAT_GAP = 10; // „Nicht gewusst“ kommt nach so vielen anderen Karten wieder

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function renderMd(src) {
  src = Images.preprocess(src);
  const math = [];
  src = src.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (m, d, i) => {
    math.push([d ?? i, d != null]);
    return `@@M${math.length - 1}@@`;
  });
  let html = Images.postprocess(window.marked ? marked.parse(src) : `<pre>${esc(src)}</pre>`);
  // ==Text== = gelb markieren (wie in Obsidian), nicht in Code
  html = html.replace(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)|==(?=\S)([^=\n<]*?[^=\s])==/g, (m, code, t) => code || `<mark>${t}</mark>`);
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

// Gewusste Karte, die laut Wiederholungsplan wieder dran ist (blassgrün)
const isFaded = (p, now = Date.now()) => lastRating(p) === 2 && p.due <= now;

// Fälligkeit in n Tagen. Ein Lerntag beginnt um 4 Uhr, damit Lernen nach Mitternacht noch zum Vortag zählt
function dueIn(days, now) {
  const d = new Date(now - 4 * 3600000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 4).getTime();
}

function stats(cards) {
  const now = Date.now();
  const s = { total: cards.length, due: 0, knew: 0, faded: 0, unsure: 0, wrong: 0, fresh: 0 };
  for (const c of cards) {
    const p = Store.progress(c.id);
    if (!p || p.due <= now) s.due++;
    if (isFaded(p, now)) s.faded++;
    const r = lastRating(p);
    if (r === 2) s.knew++; else if (r === 1) s.unsure++; else if (r === 0) s.wrong++; else s.fresh++;
  }
  return s;
}

// Balken nach letzter Bewertung: grün = gewusst, blassgrün = wieder auffrischen, gelb = unsicher, rot = nicht gewusst, grau = neu
function barHtml(s, cls = 'bar') {
  const pct = n => s.total ? (100 * n / s.total).toFixed(2) : 0;
  const tip = `${s.knew} gewusst${s.faded ? ` (davon ${s.faded} auffrischen)` : ''} · ${s.unsure} unsicher · ${s.wrong} nicht gewusst · ${s.fresh} neu`;
  return `<span class="${cls}" title="${tip}"><span class="seg-knew" style="width:${pct(s.knew - s.faded)}%"></span><span class="seg-faded" style="width:${pct(s.faded)}%"></span><span class="seg-unsure" style="width:${pct(s.unsure)}%"></span><span class="seg-wrong" style="width:${pct(s.wrong)}%"></span></span>`;
}

function statsHtml(s) {
  const done = s.total && s.knew === s.total && !s.faded;
  return `<span class="stat ${done ? 'done' : ''}" title="gewusst / gesamt">${s.knew} / ${s.total}</span>${barHtml(s)}`;
}

// Baum eines Fachs: oberste Ebene = Zusammenfassungen, darunter deren Kapitel
function subjectTree(subject) {
  const root = { title: subject.name, children: [], cards: [] };
  for (const d of Store.decksOf(subject.id)) {
    const r = Parser.parse(d.md, d.id);
    r.title = d.name;
    r.deckId = d.id;
    Parser.allCards(r).forEach(c => { c.deck = d.name; c.folder = subject.name; });
    root.children.push(r);
  }
  return root;
}

// Schlüssel eines Knotens: "<deckId>" oder "<deckId>.0.2" (Kapitelpfad in der Zusammenfassung)
function nodeAt(root, key) {
  if (!key) return root;
  const [deckId, ...idx] = key.split('.');
  let n = root.children.find(c => c.deckId === deckId);
  for (const i of idx) { if (!n) return null; n = n.children[+i]; }
  return n || null;
}

// Frage als Klartext für Listen (Bilder als 🖼)
const plainQ = c => c.question.replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '🖼')
  .replace(/\*\*|__|==|`/g, '').replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, '$1$2').trim() + (c.extra && /!\[/.test(c.extra) ? ' 🖼' : '');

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
let shownHash = null; // zuletzt angezeigte Seite
function route() {
  const from = shownHash;
  const changed = from !== location.hash;
  if (changed) { saveScroll(); mark = null; }
  shownHash = location.hash;
  render();
  if (changed) restorePlace(from || '');
}

function render() {
  const [, view, a, b, c] = location.hash.split('/');
  document.onkeydown = null;
  $('#view').onchange = null;
  $('#view').onclick = null;
  switch (view) {
    case 'subject': return viewSubject(a);
    case 'edit': return viewEdit(a);
    case 'new': return viewEdit(null, a);
    case 'learn': return viewLearn(a, b || '', validFilter(c));
    case 'sync': return viewSync();
    default: return viewHome();
  }
}

// ---------- Zurück zum Fach: gleiche Höhe, zuletzt Angetipptes kurz markieren ----------
history.scrollRestoration = 'manual'; // die App stellt die Höhe selbst wieder her
let mark = null; // { key, until }: Kapitel oder einzelne Frage (c-…), aus der man gerade zurückkommt

function saveScroll() {
  const [, view, sid] = (shownHash || '').split('/');
  if (view === 'subject') sess.set(`kk.scroll.${sid}`, window.scrollY);
}
window.addEventListener('pagehide', saveScroll);

function restorePlace(from) {
  const [, view, sid] = location.hash.split('/');
  const [, fromView, , key] = from.split('/');
  const back = view === 'subject' && (!from || ['learn', 'edit', 'new', 'sync'].includes(fromView));
  window.scrollTo(0, back ? sess.get(`kk.scroll.${sid}`, 0) : 0);
  if (back && fromView === 'learn') { mark = { key, until: Date.now() + 1000 }; showMark(); }
}

// Lässt genau die Zeile aufleuchten, die zum Lernen angetippt wurde (Frage, Unterkapitel oder Zusammenfassung)
function showMark() {
  if (!mark || !mark.key || Date.now() > mark.until) return;
  const el = mark.key.startsWith('c-') ? $(`.card-row[data-id="${mark.key.slice(2)}"]`)
    : $(`details.node[data-key="${mark.key}"] > summary`);
  if (el) el.classList.add('last-place');
}

const menuHtml = items => `<details class="menu"><summary class="btn" title="Mehr">⋯</summary><div>
  ${items.map(([id, label, cls]) => `<button id="${id}" class="${cls || ''}">${label}</button>`).join('')}</div></details>`;

// ---------- OneDrive-Synchronisation: Anzeige ----------
function syncBtnHtml() {
  return `<a class="btn sync-btn" id="syncBtn" href="#/sync">${syncBtnInner()}</a>`;
}
function syncBtnInner() {
  const st = Sync.state;
  let cls = 'off', tip = 'Nicht mit OneDrive verbunden';
  if (st.connected) {
    if (st.busy) { cls = 'busy'; tip = 'Synchronisiere …'; }
    else if (st.needsLogin) { cls = 'err'; tip = 'Anmeldung abgelaufen'; }
    else if (st.error) { cls = 'warn'; tip = `Nicht synchronisiert: ${st.error}`; }
    else { cls = 'ok'; tip = st.lastSync ? `Synchronisiert ${timeAgo(st.lastSync)}` : 'Verbunden'; }
  }
  return `<span class="cloud" title="${esc(tip)}">☁</span><span class="sync-dot ${cls}"></span>`;
}
function updateSyncBtn() { const b = $('#syncBtn'); if (b) b.innerHTML = syncBtnInner(); }

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  return `am ${new Date(t).toLocaleDateString('de-DE')}`;
}

function syncBannerHtml() {
  const st = Sync.state;
  if (st.connected && st.needsLogin)
    return `<div class="banner">OneDrive-Anmeldung abgelaufen – Änderungen werden gesammelt, aber nicht abgeglichen.
      <button class="btn small primary" id="reconnectBtn">Erneut anmelden</button></div>`;
  return '';
}
function bindBanner() { if ($('#reconnectBtn')) $('#reconnectBtn').onclick = () => Sync.reconnect(); }

function viewSync() {
  setHeader('Synchronisation', { back: '#/' });
  const st = Sync.state;
  const status = !st.connected ? '' : st.busy ? 'Synchronisiere gerade …'
    : st.needsLogin ? 'Anmeldung abgelaufen – bitte erneut anmelden.'
    : st.error ? `Letzter Versuch fehlgeschlagen: ${esc(st.error)}`
    : st.lastSync ? `Zuletzt synchronisiert ${timeAgo(st.lastSync)}.` : 'Verbunden.';
  $('#view').innerHTML = `
    <section class="panel">
      <h2>☁ OneDrive</h2>
      ${st.connected ? `
        <p>Verbunden${st.account ? ` als <b>${esc(st.account)}</b>` : ''}.</p>
        <p class="${st.error || st.needsLogin ? 'warn-text' : 'muted'}">${status}</p>
        <div class="row-btns">
          ${st.needsLogin ? `<button class="btn primary" id="reconnectBtn2">Erneut anmelden</button>`
                          : `<button class="btn primary" id="syncNowBtn" ${st.busy ? 'disabled' : ''}>Jetzt synchronisieren</button>`}
          <button class="btn" id="disconnectBtn">Verbindung trennen</button>
        </div>
        <p class="muted small">Deine Daten liegen in <b>OneDrive › Apps › Karteikarten</b>: ein Ordner pro Fach,
          eine <code>.md</code>-Datei pro Zusammenfassung und <code>_fortschritt.json</code> für den Lernfortschritt.
          Die Dateien kannst du auch direkt im Explorer bearbeiten.</p>`
      : `
        <p>Verbinde die App mit deinem OneDrive, damit Laptop, Tablet und Handy dieselben Fächer,
           Zusammenfassungen und denselben Lernfortschritt haben.</p>
        <ul class="muted">
          <li>Die App bekommt nur Zugriff auf ihren eigenen Ordner <b>OneDrive › Apps › Karteikarten</b>.</li>
          <li>Was du hier schon angelegt hast, wird beim ersten Abgleich hochgeladen.</li>
          <li>Lernen geht weiterhin auch offline – abgeglichen wird, sobald wieder Internet da ist.</li>
        </ul>
        ${st.error ? `<p class="warn-text">${esc(st.error)}</p>` : ''}
        ${Sync.supported ? `<button class="btn primary big" id="connectBtn">Mit OneDrive verbinden</button>` : `
        <p class="warn-text">Die Synchronisation funktioniert nur in der Online-Version der App, nicht unter dieser
          Adresse (<code>${esc(location.host)}</code>).</p>
        <p class="muted small">Deine Daten hier liegen nur in diesem Browser unter dieser Adresse. Zum Übernehmen:
          auf der Startseite <b>Sicherung herunterladen</b>, dann in der Online-Version <b>Sicherung laden</b>
          und dort mit OneDrive verbinden.</p>
        <a class="btn primary big" href="${Sync.HOME_URL}">Online-Version öffnen</a>`}`}
    </section>`;
  if ($('#connectBtn')) $('#connectBtn').onclick = () => {
    if (!navigator.onLine) return alert('Zum Verbinden wird eine Internetverbindung benötigt.');
    Sync.connect();
  };
  if ($('#syncNowBtn')) $('#syncNowBtn').onclick = () => Sync.syncNow();
  if ($('#reconnectBtn2')) $('#reconnectBtn2').onclick = () => Sync.reconnect();
  if ($('#disconnectBtn')) $('#disconnectBtn').onclick = () => {
    if (confirm('Verbindung zu OneDrive trennen? Deine Daten bleiben auf diesem Gerät und in OneDrive erhalten.')) Sync.disconnect();
  };
}

// ---------- Startseite: Fächer ----------
function viewHome() {
  setHeader('Karteikarten', {
    actions: `${syncBtnHtml()}<button class="btn primary" id="newSubjectBtn">+ Neues Fach</button>`,
  });
  const subjects = Store.subjects();
  $('#view').innerHTML = syncBannerHtml() + (subjects.length ? `
    <div class="grid">
      ${subjects.map(sub => {
        const decks = Store.decksOf(sub.id);
        const s = stats(Parser.allCards(subjectTree(sub)));
        return `<a class="deck-card" href="#/subject/${sub.id}">
          <h2>${esc(sub.name)}</h2>
          <div class="row">${statsHtml(s)}</div>
          <small>${decks.length} Zusammenfassung${decks.length === 1 ? '' : 'en'} · ${!s.total ? 'noch leer' : s.due ? `${s.due} Karten fällig` : 'alles erledigt ✓'}</small>
        </a>`;
      }).join('')}
    </div>
    <div class="footer-actions">
      <button class="btn ghost" id="exportAll">Sicherung herunterladen</button>
      <button class="btn ghost" id="importAll">Sicherung laden</button>
    </div>` : `
    <div class="empty">
      <p>Noch keine Fächer vorhanden.</p>
      <p>Lege ein Fach an und füge Zusammenfassungen hinzu,<br>oder starte mit dem Beispiel.</p>
      <button class="btn primary" id="sampleBtn">Beispiel laden</button>
      <p><button class="btn ghost" id="importAll">Sicherung laden</button></p>
    </div>`);
  $('#view').insertAdjacentHTML('beforeend', `<p class="version">Version ${APP_VERSION}</p>`);
  bindBanner();

  $('#newSubjectBtn').onclick = () => {
    const name = (prompt('Name des Fachs, z. B. Datenbanken') || '').trim();
    if (!name) return;
    const s = Store.saveSubject({ id: Store.newId(), name });
    location.hash = `#/subject/${s.id}`;
  };
  $('#importAll').onclick = () => $('#backupInput').click();
  if ($('#exportAll')) $('#exportAll').onclick = async () => {
    const data = JSON.parse(Store.exportAll());
    data.images = await Images.exportAll();
    download(`karteikarten-sicherung-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
  };
  if ($('#sampleBtn')) $('#sampleBtn').onclick = async () => {
    try {
      const sub = Store.saveSubject({ id: Store.newId(), name: 'Beispiel-Fach' });
      for (const [file, name] of [['beispiel/01-datenbanken.md', '01 Relationale Datenbanken'], ['beispiel/02-statistik.md', '02 Statistik']]) {
        const md = await (await fetch(file)).text();
        Store.saveDeck({ id: Store.newId(), subjectId: sub.id, name, md });
      }
      route();
    } catch { alert('Beispiel konnte nicht geladen werden.'); }
  };
}

// Import von .md-Dateien in ein Fach
let importSubjectId = null;
$('#fileInput').onchange = async e => {
  const sid = importSubjectId;
  for (const f of e.target.files) {
    const md = await f.text();
    const name = f.name.replace(/\.(md|markdown|txt)$/i, '');
    const existing = Store.decksOf(sid).find(d => d.name === name);
    if (existing) {
      if (confirm(`„${name}“ gibt es in diesem Fach schon. Inhalt ersetzen? (Lernfortschritt bleibt erhalten)`)) {
        existing.md = md; Store.saveDeck(existing);
      }
    } else {
      Store.saveDeck({ id: Store.newId(), subjectId: sid, name, md });
    }
  }
  e.target.value = '';
  route();
};

$('#backupInput').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const text = await f.text();
    await Images.importAll(JSON.parse(text).images);
    Store.importAll(text);
    route();
  }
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
  ['today', 'Heute lernen', 'rote, gelbe, neue und blassgrüne Karten'],
  ['red', 'Nur rot', 'nur nicht gewusste Karten'],
  ['due', 'Fällig', 'nach Wiederholungsplan fällige Karten'],
  ['all', 'Alle', 'alle Karten'],
];
const validFilter = f => FILTERS.some(x => x[0] === f) ? f : 'today';
const getFilter = () => validFilter(localStorage.getItem('kk.filter'));

function matches(card, mode, now = Date.now()) {
  const p = Store.progress(card.id);
  const r = lastRating(p);
  if (mode === 'today') return r !== 2 || isFaded(p, now);
  if (mode === 'red') return r === 0;
  if (mode === 'due') return !p || p.due <= now;
  return true;
}

function ratingClass(card) {
  const p = Store.progress(card.id);
  const r = lastRating(p);
  return r == null ? 'rn' : isFaded(p) ? 'r2 faded' : `r${r}`;
}

// Sitzungszustand je Fach (bleibt beim Hin- und Herwechseln zum Lernmodus erhalten)
const sess = {
  get: (k, d) => JSON.parse(sessionStorage.getItem(k) ?? 'null') ?? d,
  set: (k, v) => sessionStorage.setItem(k, JSON.stringify(v)),
};
const loadSel = sid => new Set(sess.get(`kk.sel.${sid}`, []));
const saveSel = (sid, set) => sess.set(`kk.sel.${sid}`, [...set]);

// ---------- Fach-Ansicht: Zusammenfassungen > Kapitel > Fragen ----------
function viewSubject(sid) {
  const subject = Store.subject(sid);
  if (!subject) return (location.hash = '#/');
  const root = subjectTree(subject);
  const all = Parser.allCards(root);
  const s = stats(all);
  const filter = getFilter();
  const filterLabel = FILTERS.find(f => f[0] === filter)[1];
  const count = cards => cards.filter(c => matches(c, filter)).length;
  const selecting = sess.get(`kk.selmode.${sid}`, false);
  const sel = loadSel(sid);
  const allIds = new Set(all.map(c => c.id));
  [...sel].forEach(x => { if (!allIds.has(x)) sel.delete(x); }); // gelöschte Karten aus Auswahl entfernen
  const savedOpen = sess.get(`kk.open.${sid}`, null);

  setHeader(subject.name, {
    back: '#/',
    actions: `${syncBtnHtml()}<a class="btn primary" href="#/new/${sid}" title="Neue Zusammenfassung">+ Neu</a>
      ${menuHtml([
        ['importBtn', 'Zusammenfassung importieren (.md)'],
        ['renameBtn', 'Fach umbenennen'],
        ['resetBtn', 'Lernfortschritt zurücksetzen'],
        ['delBtn', 'Fach löschen', 'danger'],
      ])}`,
  });

  const cardRow = c => `
    <label class="card-row" data-id="${c.id}" title="${selecting ? '' : 'Diese Frage lernen'}">
      <input type="checkbox" class="sel-card" value="${c.id}" ${sel.has(c.id) ? 'checked' : ''}>
      <span class="dot ${ratingClass(c)}"></span><span class="q">${esc(plainQ(c))}</span>
    </label>`;

  function renderNode(node, key, depth) {
    const cards = Parser.allCards(node);
    const isDeck = depth === 0;
    if (!cards.length && !isDeck) return '';
    const n = count(cards);
    const open = savedOpen ? savedOpen.includes(key) : isDeck;
    return `<details class="node ${isDeck ? 'deck' : ''}" data-key="${key}" ${open ? 'open' : ''}>
      <summary>
        <input type="checkbox" class="sel-node" data-key="${key}" ${cards.length ? '' : 'disabled'}>
        <span class="node-head">
          <span class="node-title">${esc(node.title)}</span>
          ${isDeck ? `<a class="btn small ghost edit" href="#/edit/${node.deckId}" title="Zusammenfassung bearbeiten">✎</a>` : ''}
        </span>
        <span class="node-stats">${cards.length ? statsHtml(stats(cards)) : '<span class="stat">noch leer</span>'}</span>
        <a class="btn small play ${n ? 'primary' : 'disabled'}" href="#/learn/${sid}/${key}/${filter}"
           title="${n} Karten lernen (${filterLabel})">▶ ${n}</a>
      </summary>
      <div class="node-body">
        ${(node.seq || [...node.cards.map(card => ({ card })), ...node.children.map((n, index) => ({ node: n, index }))])
          .map(x => x.card ? cardRow(x.card) : renderNode(x.node, `${key}.${x.index}`, depth + 1)).join('')}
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
        <span><i class="seg-faded"></i>davon auffrischen (${s.faded})</span>
        <span><i class="seg-unsure"></i>unsicher (${s.unsure})</span>
        <span><i class="seg-wrong"></i>nicht gewusst (${s.wrong})</span>
        <span><i></i>neu (${s.fresh})</span>
      </div>
      <div class="filter-label">Was lernen?</div>
      <div class="segmented" id="filterSeg">
        ${FILTERS.map(([k, label, tip]) => `<button data-f="${k}" class="${k === filter ? 'active' : ''}" title="${tip}">${label}</button>`).join('')}
      </div>
      <div class="deck-buttons">
        <a class="btn primary big ${total ? '' : 'disabled'}" href="#/learn/${sid}//${filter}">Ganzes Fach lernen (${total})</a>
      </div>
      <label class="toggle"><input type="checkbox" id="shuffleChk" ${localStorage.getItem('kk.shuffle') === '1' ? 'checked' : ''}> Karten mischen</label>
    </section>
    ${root.children.length ? `
    <div class="tree-tools">
      <button class="btn small ${selecting ? 'primary' : ''}" id="selModeBtn">${selecting ? 'Fertig' : 'Auswählen'}</button>
      <span class="spacer"></span>
      <button class="btn ghost small" id="expandAll">Alle aufklappen</button>
      <button class="btn ghost small" id="collapseAll">Alle zuklappen</button>
    </div>
    <section class="tree ${selecting ? 'selecting' : ''}" id="tree">
      ${root.children.map(d => renderNode(d, d.deckId, 0)).join('')}
    </section>
    <div class="selbar" id="selbar" hidden></div>`
    : `<div class="empty"><p>Noch keine Zusammenfassungen in diesem Fach.</p>
         <p><a class="btn primary" href="#/new/${sid}">+ Neue Zusammenfassung</a>
            <button class="btn" id="importBtn2">Datei importieren</button></p></div>`}`;

  // --- Filter
  document.querySelectorAll('#filterSeg button').forEach(b => b.onclick = () => {
    localStorage.setItem('kk.filter', b.dataset.f);
    viewSubject(sid);
  });

  // --- Aufgeklappte Kapitel merken
  const saveOpen = () => sess.set(`kk.open.${sid}`,
    [...document.querySelectorAll('details.node[open]')].map(d => d.dataset.key));
  document.querySelectorAll('details.node').forEach(d => d.addEventListener('toggle', saveOpen));
  if ($('#expandAll')) {
    $('#expandAll').onclick = () => { document.querySelectorAll('details.node').forEach(d => d.open = true); saveOpen(); };
    $('#collapseAll').onclick = () => { document.querySelectorAll('details.node').forEach(d => d.open = false); saveOpen(); };
  }

  // --- Auswahlmodus
  if ($('#selModeBtn')) $('#selModeBtn').onclick = () => {
    if (selecting) sel.clear();
    saveSel(sid, sel);
    sess.set(`kk.selmode.${sid}`, !selecting);
    viewSubject(sid);
  };

  // Klicks auf Häkchen und Knöpfe in der Kapitelzeile sollen das Kapitel nicht auf-/zuklappen
  document.querySelectorAll('.node > summary .sel-node, .node > summary .play, .node > summary .edit').forEach(el =>
    el.addEventListener('click', e => e.stopPropagation()));

  // Normalmodus: Tipp auf eine Frage = genau diese Frage lernen
  $('#view').onclick = e => {
    const row = e.target.closest('.card-row');
    if (row && !selecting) { e.preventDefault(); location.hash = `#/learn/${sid}/c-${row.dataset.id}/all`; }
  };

  function refreshSel() {
    saveSel(sid, sel);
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
    bar.hidden = !selecting;
    bar.innerHTML = chosen.length ? `
      <span><b>${chosen.length}</b> ausgewählt</span>
      <div class="selbar-btns">
        <a class="btn small" href="#/learn/${sid}/sel/all">Alle lernen (${chosen.length})</a>
        ${filter !== 'all' ? `<a class="btn small primary ${nf ? '' : 'disabled'}" href="#/learn/${sid}/sel/${filter}">${filterLabel} (${nf})</a>` : ''}
      </div>` : `<span class="muted">Tippe Fragen oder Kapitel an, um sie auszuwählen.</span>`;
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
  showMark(); // falls ein Abgleich die Ansicht während der Markierung neu zeichnet

  // --- Sonstiges
  $('#shuffleChk').onchange = e => localStorage.setItem('kk.shuffle', e.target.checked ? '1' : '0');
  const importMd = () => { importSubjectId = sid; $('#fileInput').click(); };
  $('#importBtn').onclick = importMd;
  if ($('#importBtn2')) $('#importBtn2').onclick = importMd;
  $('#renameBtn').onclick = () => {
    const name = (prompt('Neuer Name des Fachs', subject.name) || '').trim();
    if (name) { subject.name = name; Store.saveSubject(subject); route(); }
  };
  $('#resetBtn').onclick = () => {
    if (confirm(`Lernfortschritt für „${subject.name}“ wirklich zurücksetzen?`)) { Store.resetProgress(all.map(c => c.id)); route(); }
  };
  $('#delBtn').onclick = () => {
    const n = root.children.length;
    if (confirm(`Fach „${subject.name}“ mit ${n} Zusammenfassung${n === 1 ? '' : 'en'} wirklich löschen?`)) {
      Store.resetProgress(all.map(c => c.id));
      Store.deleteSubject(sid);
      location.hash = '#/';
    }
  };
}

// ---------- Editor (eine Zusammenfassung) ----------
function viewEdit(deckId, newInSubject) {
  const isNew = !deckId;
  const deck = isNew
    ? { id: Store.newId(), subjectId: newInSubject, name: '', md: '# Kapitel 1\n\n## Unterkapitel 1.1\n\n### Erste Frage?\nAntwort …\n' }
    : Store.deck(deckId);
  if (!deck || !Store.subject(deck.subjectId)) return (location.hash = '#/');
  const back = `#/subject/${deck.subjectId}`;

  setHeader(isNew ? 'Neue Zusammenfassung' : 'Bearbeiten', {
    back,
    actions: `<button class="btn primary" id="saveBtn">Speichern</button>
      ${isNew ? '' : menuHtml([['dlBtn', 'Als .md herunterladen'], ['delDeckBtn', 'Zusammenfassung löschen', 'danger']])}`,
  });

  $('#view').innerHTML = `
    <div class="editor">
      <div class="editor-row">
        <input id="nameInput" class="input" placeholder="Name, z. B. 01 Relationales Modell" value="${esc(deck.name)}">
        <select id="subjectSel" class="input" title="Fach">
          ${Store.subjects().map(s => `<option value="${s.id}" ${s.id === deck.subjectId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
      </div>
      <div class="editor-tools">
        <button class="btn small" id="imgBtn" title="Bild einfügen (auch per Strg+V oder Hineinziehen)">🖼 Bild</button>
        <button class="btn small" id="previewBtn">Vorschau</button>
        <span class="editor-info" id="parseInfo"></span>
      </div>
      <textarea id="mdInput" class="input" spellcheck="true">${esc(deck.md)}</textarea>
      <div id="preview" class="preview md" hidden></div>
      <details class="help">
        <summary>Format-Hilfe</summary>
        <pre># Kapitel
## Unterkapitel
### Frage als Überschrift?
Antwort darunter – beliebig lang, mit **Fett**, Listen,
Formeln wie $E = mc^2$ oder $$\\sum_{i=1}^n i$$,
\`Fachbegriff\` (graue Box) und ==gelb markiert==.

## Anderes Unterkapitel
Was ist X? :: Schnellkarte in einer Zeile
Was ist Y? :: Noch eine

### Was zeigt dieses Bild?
![](../_bilder/bild.jpg)
---
Alles über der Linie --- gehört zur Frage,
alles darunter ist die Antwort.</pre>
        <p>Eine Überschrift <b>ohne Unterüberschriften</b> mit Text darunter wird zur Karte.
        Alle Überschriften darüber sind Kapitel. Zeilen mit <code> :: </code> sind Schnellkarten.</p>
        <p>Bilder fügst du mit <b>🖼 Bild</b> ein (am Laptop auch mit Strg+V oder per Hineinziehen). Sie landen in
        OneDrive im Ordner <code>Karteikarten/_bilder</code>. Ohne Trennlinie <code>---</code> gehört ein Bild zur Antwort.</p>
        <p>Tipp: Mit einer Nummer am Anfang des Namens (01, 02 …) bestimmst du die Reihenfolge der Zusammenfassungen im Fach.</p>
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

  // --- Bilder einfügen
  async function insertImages(files) {
    files = [...files].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    const btn = $('#imgBtn');
    btn.disabled = true; btn.textContent = '🖼 …';
    try {
      let text = '';
      for (const f of files) text += `![](${await Images.add(f)})\n`;
      const { selectionStart: s, selectionEnd: en, value: v } = ta;
      const before = s > 0 && v[s - 1] !== '\n' ? '\n' : '';
      ta.setRangeText(before + text, s, en, 'end');
      ta.focus();
      info();
      if (!$('#preview').hidden) showPreview();
    } catch (err) { alert('Bild konnte nicht eingefügt werden: ' + err.message); }
    btn.disabled = false; btn.textContent = '🖼 Bild';
  }
  $('#imgBtn').onclick = () => $('#imageInput').click();
  $('#imageInput').onchange = e => { insertImages(e.target.files); e.target.value = ''; };
  ta.onpaste = e => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    if (files.some(f => f.type.startsWith('image/'))) { e.preventDefault(); insertImages(files); }
  };
  ta.ondragover = e => e.preventDefault();
  ta.ondrop = e => {
    const files = [...(e.dataTransfer ? e.dataTransfer.files : [])];
    if (files.length) { e.preventDefault(); insertImages(files); }
  };

  // --- Vorschau
  const subjectName = () => (Store.subject($('#subjectSel').value) || {}).name || '';
  function showPreview() {
    $('#preview').innerHTML = renderMd(ta.value);
    Images.hydrate($('#preview'), subjectName());
  }
  $('#previewBtn').onclick = () => {
    const on = $('#preview').hidden;
    $('#preview').hidden = !on;
    ta.hidden = on;
    $('#previewBtn').textContent = on ? 'Bearbeiten' : 'Vorschau';
    $('#previewBtn').classList.toggle('primary', on);
    if (on) showPreview();
  };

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
    deck.subjectId = $('#subjectSel').value;
    Store.saveDeck(deck);
    location.hash = `#/subject/${deck.subjectId}`;
  }
  $('#saveBtn').onclick = save;
  if (!isNew) {
    $('#dlBtn').onclick = () => download(`${deck.name}.md`, deck.md);
    $('#delDeckBtn').onclick = () => {
      if (confirm(`Zusammenfassung „${deck.name}“ wirklich löschen?`)) {
        Store.resetProgress(Parser.allCards(Parser.parse(deck.md, deck.id)).map(c => c.id));
        Store.deleteDeck(deck.id);
        location.hash = back;
      }
    };
  }
}

// Bild groß anzeigen (Tipp schließt wieder)
function zoomImage(img) {
  const o = document.createElement('div');
  o.className = 'lightbox';
  o.innerHTML = `<img src="${img.src}" alt="">`;
  o.onclick = () => o.remove();
  document.body.appendChild(o);
}

// ---------- Lernmodus ----------
function viewLearn(sid, key, mode) {
  const subject = Store.subject(sid);
  if (!subject) return (location.hash = '#/');
  const root = subjectTree(subject);
  let queue, title;
  if (key === 'sel') {                       // Auswahl aus dem Kapitelbaum
    const sel = loadSel(sid);
    queue = Parser.allCards(root).filter(c => sel.has(c.id));
    title = 'Auswahl';
  } else if (key.startsWith('c-')) {         // eine einzelne Frage
    queue = Parser.allCards(root).filter(c => c.id === key.slice(2));
    title = 'Einzelne Frage';
  } else {                                   // Zusammenfassung, Kapitel oder ganzes Fach
    const node = nodeAt(root, key);
    if (!node) return (location.hash = `#/subject/${sid}`);
    queue = Parser.allCards(node);
    title = node.title;
  }
  queue = queue.filter(c => matches(c, mode));
  if (localStorage.getItem('kk.shuffle') === '1') shuffle(queue);

  setHeader(title, { back: `#/subject/${sid}` });

  const total = queue.length;
  const result = { 0: 0, 1: 0, 2: 0 }; // Ergebnis beim ersten Versuch je Karte
  const answered = new Set();          // Karten, die schon einmal bewertet wurden
  const round = { pos: 0, size: 0 };   // laufende Wiederholungsrunde: jede offene Karte einmal
  const seen = [];                     // schon bewertete Karten, zuletzt bewertete am Ende
  const number = new Map();            // Karten-ID -> Nummer im ersten Durchgang
  let card = null, flipped = false, counter = '';
  let look = 0;                        // Rückblick: so viele Karten vor der aktuellen (0 = aktuelle Karte)

  // Zurückblättern geht nur innerhalb derselben Zusammenfassung
  const past = () => seen.filter(c => c.id !== card.id && c.deck === card.deck);

  function next() {
    card = queue.shift();
    flipped = false;
    look = 0;
    if (!card) return finish();
    const repeat = answered.has(card.id);
    const open = queue.filter(c => answered.has(c.id)).length + (repeat ? 1 : 0);
    if (repeat) {
      if (round.pos >= round.size) { round.pos = 0; round.size = open; }
      round.pos++;
    } else number.set(card.id, answered.size + 1);
    counter = repeat
      ? `<span class="tag">Wiederholung</span> ${round.pos} / ${round.size} · noch ${open} zu wiederholen`
      : `Karte ${answered.size + 1} / ${total}${open ? ` · ${open} zu wiederholen` : ''}`;
    render();
  }

  // Zeigt die aktuelle Karte oder im Rückblick eine frühere (mit Antwort, ohne Bewertung)
  function render() {
    const list = past();
    const c = look ? list[list.length - look] : card;
    $('#view').innerHTML = `
      <div class="learn">
        <div class="progress"><span style="width:${100 * answered.size / total}%"></span></div>
        <div class="counter">
          <button class="step" id="prevBtn" title="Vorherige Frage (←)" aria-label="Vorherige Frage" ${look < list.length ? '' : 'disabled'}>‹</button>
          <span>${look ? `<span class="tag look">Rückblick</span> Karte ${number.get(c.id)} / ${total}` : counter}</span>
          <button class="step" id="nextBtn" title="Nächste Frage (→)" aria-label="Nächste Frage" ${look ? '' : 'disabled'}>›</button>
        </div>
        <article class="flashcard" id="fc">
          <div class="crumb">${esc([c.deck, ...c.path].join(' › '))}</div>
          <div class="question md">${renderMd(c.question)}</div>
          ${c.extra ? `<div class="question-extra md">${renderMd(c.extra)}</div>` : ''}
          <div class="answer md" hidden>${renderMd(c.answer)}</div>
        </article>
        <div class="actions" id="actions">${look
          ? `<button class="btn primary big wide" id="resumeBtn">Zurück zur aktuellen Karte</button>`
          : `<button class="btn primary big wide" id="showBtn">Antwort zeigen <kbd>Leertaste</kbd></button>`}
        </div>
      </div>`;
    $('#prevBtn').onclick = () => step(1);
    $('#nextBtn').onclick = () => step(-1);
    $('#fc').onclick = e => {
      if ((look || flipped) && e.target.tagName === 'IMG') return zoomImage(e.target);
      if (!look && !flipped) flip();
    };
    if (look) {
      $('#resumeBtn').onclick = () => step(-look);
      showAnswer();
    } else {
      $('#showBtn').onclick = flip;
      if (flipped) flip(); // Antwort war vor dem Zurückblättern schon offen
    }
    Images.hydrate($('#fc'), c.folder);
  }

  function step(n) {
    const to = look + n;
    if (to < 0 || to > past().length) return;
    look = to;
    render();
    window.scrollTo(0, 0);
  }

  function showAnswer() {
    $('#fc .answer').hidden = false;
    $('#fc').classList.add('flipped');
  }

  function flip() {
    flipped = true;
    showAnswer();
    $('#actions').innerHTML = `
      <button class="btn rate r0" data-r="0">Nicht gewusst <kbd>1</kbd></button>
      <button class="btn rate r1" data-r="1">Unsicher <kbd>2</kbd></button>
      <button class="btn rate r2" data-r="2">Gewusst <kbd>3</kbd></button>`;
    document.querySelectorAll('.rate').forEach(b => b.onclick = () => rate(+b.dataset.r));
  }

  function rate(r) {
    const now = Date.now();
    const p = Store.progress(card.id) || { box: 0, reviews: 0 };
    const early = p.due > now; // vor dem Termin geübt: Stufe steigt nicht, Termin rückt nicht nach hinten
    let box = p.box;
    if (r === 0) box = 0;
    else if (r === 1) box = Math.max(1, box - 1);
    else if (!early) box = Math.min(MAX_BOX, box + 1);
    let due = dueIn(r === 0 ? 0 : Math.max(1, INTERVALS[box]), now);
    if (early) due = Math.min(due, p.due);
    Store.setProgress(card.id, { box, due, last: now, r, reviews: (p.reviews || 0) + 1 });

    if (!answered.has(card.id)) { answered.add(card.id); result[r]++; }
    if (seen.some(c => c.id === card.id)) seen.splice(seen.findIndex(c => c.id === card.id), 1);
    seen.push(card);
    // Nicht gewusst: kommt in dieser Runde nochmal, bis sie sitzt
    if (r === 0) queue.splice(Math.min(REPEAT_GAP, queue.length), 0, card);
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
          <a class="btn primary" href="#/subject/${sid}">Zurück zum Fach</a>
          <a class="btn" href="#/learn/${sid}/${key}/all" onclick="setTimeout(route)">Alle Karten üben</a>
        </p>
      </div>`;
  }

  document.onkeydown = e => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowLeft') step(1);
    else if (e.key === 'ArrowRight') step(-1);
    else if (e.key === 'Escape') location.hash = `#/subject/${sid}`;
    else if (look) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); step(-look); } }
    else if (!flipped && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flip(); }
    else if (flipped && ['1', '2', '3'].includes(e.key)) rate(+e.key - 1);
  };

  next();
}

// ---------- Start ----------
document.addEventListener('click', e => {
  document.querySelectorAll('details.menu[open]').forEach(m => { if (!m.contains(e.target)) m.open = false; });
});

Store.onLocalChange = () => Sync.localChange();
Sync.onChange(st => {
  updateSyncBtn();
  if (!st.busy) Images.hydrate(document);
  const h = location.hash;
  if (h === '#/sync') viewSync();
  // Nach einem Abgleich mit Änderungen: Übersicht neu zeichnen (nicht beim Lernen oder Bearbeiten)
  else if (!st.busy && st.lastChanged && (h === '' || h === '#/' || h.startsWith('#/subject/'))) route();
  else if (!st.busy && (h === '' || h === '#/') && !$('.banner') !== !syncBannerHtml()) route();
});

(async () => {
  const mode = await Sync.init();
  if (mode === 'iframe') return; // unsichtbarer Anmelde-Rahmen: nur Code weiterreichen
  route();
  Sync.start();
})();

if ('serviceWorker' in navigator && location.protocol !== 'file:' && window.parent === window) {
  // Neue Version installiert -> Seite einmal automatisch neu laden
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
