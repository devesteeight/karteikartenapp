// Kleine VS-Code-Erweiterung: ==Text== wird in der normalen Markdown-Vorschau gelb markiert
// (gleiche Schreibweise wie in der Karteikarten-App und in Obsidian).

function markPlugin(md) {
  md.core.ruler.push('karteikarten_mark', state => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue;
      const kids = block.children;

      // 1) Alle gültigen "=="-Stellen in Text-Tokens finden
      const marks = []; // { t: Token-Index, pos, open }
      let open = false;
      kids.forEach((tok, t) => {
        if (tok.type !== 'text') return;
        const s = tok.content;
        for (let i = s.indexOf('=='); i >= 0; i = s.indexOf('==', i + 2)) {
          if (s[i + 2] === '=') { i++; continue; } // "===" ignorieren
          const before = i > 0 ? s[i - 1] : '';
          const after = i + 2 < s.length ? s[i + 2] : '';
          if (!open && after && !/\s/.test(after)) { marks.push({ t, pos: i, open: true }); open = true; }
          else if (open && before && !/\s/.test(before)) { marks.push({ t, pos: i, open: false }); open = false; }
        }
      });
      if (open) marks.pop(); // unpaariges "==" bleibt normaler Text
      if (!marks.length) continue;

      // 2) Text-Tokens an diesen Stellen aufteilen und <mark>/</mark> einsetzen
      const out = [];
      kids.forEach((tok, t) => {
        const here = marks.filter(m => m.t === t);
        if (!here.length) return out.push(tok);
        let last = 0;
        for (const m of here) {
          if (m.pos > last) { const x = new state.Token('text', '', 0); x.content = tok.content.slice(last, m.pos); out.push(x); }
          const h = new state.Token('html_inline', '', 0);
          h.content = m.open ? '<mark>' : '</mark>';
          out.push(h);
          last = m.pos + 2;
        }
        if (last < tok.content.length) { const x = new state.Token('text', '', 0); x.content = tok.content.slice(last); out.push(x); }
      });
      block.children = out;
    }
  });
  return md;
}

exports.markPlugin = markPlugin;
exports.activate = () => ({ extendMarkdownIt: md => markPlugin(md) });
exports.deactivate = () => {};
