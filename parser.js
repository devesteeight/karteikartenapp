// Markdown -> Kapitelbaum mit Karteikarten
//
// Regeln:
//  - Überschriften (#, ##, ### ...) bilden die Kapitelstruktur.
//  - Eine Überschrift OHNE Unterüberschriften, unter der Text steht, ist eine Karte:
//      Überschrift = Frage, Text darunter = Antwort.
//  - Zusätzlich: Zeilen der Form "Frage :: Antwort" sind Schnellkarten
//    (dann wird die Überschrift selbst nicht zur Karte).
//  - Überschriften in Code-Blöcken (```) werden ignoriert.
//  - Steht im Text einer Karte eine Zeile "---", gehört alles darüber noch zur Frage
//    (z. B. ein Bild), alles darunter ist die Antwort.

const Parser = (() => {
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  const QUICK = /^\s*(?:[-*]\s+)?(.+?)\s+::\s+(.+)$/;

  function parse(md, deckId) {
    const root = { title: null, level: 0, children: [], body: [], cards: [] };
    const stack = [root];
    let inFence = false;

    for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      const m = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (m) {
        const level = m[1].length;
        while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
        const node = { title: m[2].trim(), level, children: [], body: [], cards: [] };
        stack[stack.length - 1].children.push(node);
        stack.push(node);
      } else {
        stack[stack.length - 1].body.push({ text: line, fenced: inFence || /^\s*(```|~~~)/.test(line) });
      }
    }

    function build(node, path) {
      const myPath = node.title ? [...path, node.title] : path;
      const quick = node.body.filter(l => !l.fenced && QUICK.test(l.text));
      const text = node.body.map(l => l.text).join('\n').trim();

      if (quick.length) {
        for (const l of quick) {
          const [, q, a] = QUICK.exec(l.text);
          node.cards.push(makeCard(q.trim(), a.trim(), myPath));
        }
      } else if (node.title && node.children.length === 0 && text) {
        const sep = node.body.findIndex(l => !l.fenced && /^\s*---\s*$/.test(l.text));
        const join = ls => ls.map(l => l.text).join('\n').trim();
        const card = makeCard(node.title, sep < 0 ? text : join(node.body.slice(sep + 1)), path);
        if (sep >= 0 && join(node.body.slice(0, sep))) card.extra = join(node.body.slice(0, sep));
        node.cards.push(card);
        node.isCardHeading = true;
      }
      node.children.forEach(c => build(c, myPath));
      delete node.body;
    }

    function makeCard(question, answer, path) {
      return {
        id: hash(deckId + '|' + path.join('>') + '|' + question),
        question, answer, path,
      };
    }

    build(root, []);
    // Karten-Überschriften aus dem Baum entfernen (sie sind Karten, keine Kapitel)
    (function prune(node) {
      const keep = [];
      for (const c of node.children) {
        if (c.isCardHeading) node.cards.push(...c.cards);
        else { prune(c); keep.push(c); }
      }
      node.children = keep;
    })(root);
    return root;
  }

  function allCards(node) {
    const out = [...node.cards];
    node.children.forEach(c => out.push(...allCards(c)));
    return out;
  }

  return { parse, allCards, hash };
})();
