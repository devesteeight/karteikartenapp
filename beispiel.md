# Kapitel 1: Relationale Datenbanken

## 1.1 Grundbegriffe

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

## 1.3 SQL – Schnellkarten

Welcher Befehl liest Daten? :: `SELECT`
Welcher Befehl löscht eine Tabelle? :: `DROP TABLE`
Wofür steht ACID? :: Atomicity, Consistency, Isolation, Durability

# Kapitel 2: Mathematik

## 2.1 Statistik

### Wie lautet die Formel für den Mittelwert?
$$\bar{x} = \frac{1}{n} \sum_{i=1}^{n} x_i$$

### Was beschreibt die Varianz?
Die mittlere quadratische Abweichung vom Mittelwert:

$$\sigma^2 = \frac{1}{n} \sum_{i=1}^{n} (x_i - \bar{x})^2$$

### Beispiel-Code: Mittelwert in Python
```python
def mittelwert(xs):
    return sum(xs) / len(xs)
```
