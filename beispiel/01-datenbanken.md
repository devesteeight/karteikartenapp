# Kapitel 1: Grundbegriffe

## 1.1 Schlüssel

### Was ist ein Primärschlüssel?
Ein Attribut (oder eine Attributkombination), das jedes Tupel einer Relation **eindeutig** identifiziert.

- darf nicht `NULL` sein
- ist minimal (kein Attribut kann weggelassen werden)

### Was ist ein Fremdschlüssel?
Ein Attribut, das auf den Primärschlüssel einer **anderen** Relation verweist und so referenzielle Integrität sicherstellt.

## 1.2 Normalformen

### Wann ist eine Relation in der 1. Normalform?
Wenn alle Attribute **atomar** sind, also keine Listen oder verschachtelten Werte enthalten.

### Wann ist eine Relation in der 3. Normalform?
Wenn sie in 2NF ist und **kein Nicht-Schlüsselattribut transitiv** vom Schlüssel abhängt.

| Normalform | Bedingung |
|---|---|
| 1NF | atomare Werte |
| 2NF | volle funktionale Abhängigkeit |
| 3NF | keine transitiven Abhängigkeiten |

# Kapitel 2: SQL

## 2.1 Befehle (Schnellkarten)

Welcher Befehl liest Daten? :: `SELECT`
Welcher Befehl löscht eine Tabelle? :: `DROP TABLE`
Wofür steht ACID? :: Atomicity, Consistency, Isolation, Durability

## 2.2 Joins

### Was liefert ein INNER JOIN?
Nur die Zeilen, für die in **beiden** Tabellen ein passender Eintrag existiert.

### Was liefert ein LEFT JOIN?
Alle Zeilen der linken Tabelle; fehlt rechts ein Partner, werden die Spalten mit `NULL` gefüllt.
