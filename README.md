# Karteikarten

Lern-App für Karteikarten aus Markdown-Zusammenfassungen. Läuft im Browser auf Laptop, Tablet und Handy und lässt sich wie eine App installieren (PWA).

## Format

```markdown
# Kapitel
## Unterkapitel
### Frage als Überschrift?
Antwort darunter, mit **Fett**, Listen, Tabellen, Code und Formeln ($E = mc^2$).

## Anderes Unterkapitel
Was ist X? :: Schnellkarte in einer Zeile
```

- Eine Überschrift **ohne Unterüberschriften**, unter der Text steht, wird zur Karte (Überschrift = Frage, Text = Antwort).
- Alle Überschriften darüber bilden die Kapitelstruktur.
- Zeilen mit ` :: ` sind Schnellkarten.

## Lernen

- Bewertung: Nicht gewusst / Unsicher / Gewusst (Tastatur: Leertaste, 1, 2, 3)
- Spaced Repetition: Gewusste Karten kommen nach 1, 3, 7, 16, 35, 90 Tagen wieder
- Nicht gewusste Karten werden in derselben Runde wiederholt, bis sie sitzen
- Filter „Was lernen?“: Nicht grün (rot, gelb, neu) · Nur rot · Fällig · Alle
- Gezielt lernen: ▶ an jedem Kapitel oder an einer einzelnen Frage, oder Kapitel/Fragen per Häkchen auswählen

## Lokal starten

`start.bat` per Doppelklick ausführen (benötigt Python), danach öffnet sich http://localhost:8000.

## Dateien

| Datei | Inhalt |
|---|---|
| `parser.js` | Markdown in Kapitelbaum und Karten umwandeln |
| `store.js` | Speicher (aktuell Browser-Speicher, später OneDrive) |
| `app.js` | Oberfläche, Lernmodus, Wiederholungsintervalle |
| `sw.js` | Service Worker für Offline-Nutzung |
