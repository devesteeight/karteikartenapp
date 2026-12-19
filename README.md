# Karteikarten

Lern-App für Karteikarten aus Markdown-Zusammenfassungen. Läuft im Browser auf Laptop, Tablet und Handy und lässt sich wie eine App installieren (PWA).

## Aufbau

**Fach → Zusammenfassung → Kapitel → Unterkapitel → Fragen.** Jede Zusammenfassung ist eine eigene Markdown-Datei; eine Nummer am Namensanfang (01, 02 …) bestimmt die Reihenfolge.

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
- Gezielt lernen: ▶ an jeder Zusammenfassung und jedem Kapitel; Tipp auf eine Frage lernt genau diese
- „Auswählen“: beliebige Kapitel und Fragen ankreuzen und gemeinsam lernen

## Synchronisation (OneDrive)

Über ☁ oben rechts einmal pro Gerät mit dem Microsoft-Konto verbinden. Daten liegen in **OneDrive › Apps › Karteikarten**:
ein Ordner pro Fach, eine `.md`-Datei pro Zusammenfassung, `_fortschritt.json` für den Lernfortschritt.
Abgleich beim Öffnen, nach Änderungen und beim Schließen; offline wird gesammelt. Gleichzeitige Änderungen an
derselben Datei erzeugen eine Kopie „(Konflikt …)“, es geht nichts verloren.

## Lokal starten

`start.bat` per Doppelklick ausführen (benötigt Python), danach öffnet sich http://localhost:8000.

## Dateien

| Datei | Inhalt |
|---|---|
| `parser.js` | Markdown in Kapitelbaum und Karten umwandeln |
| `store.js` | Lokaler Speicher (Fächer, Zusammenfassungen, Fortschritt, Änderungsmarker) |
| `sync.js` | OneDrive-Synchronisation (Microsoft-Anmeldung mit PKCE, Abgleich über Microsoft Graph) |
| `app.js` | Oberfläche, Lernmodus, Wiederholungsintervalle |
| `sw.js` | Service Worker für Offline-Nutzung |
| `vendor/` | Bibliotheken: marked 12.0.2 (Markdown), KaTeX 0.16.11 (Formeln), beide MIT-Lizenz |
