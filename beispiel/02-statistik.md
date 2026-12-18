# Kapitel 1: Lageparameter

## 1.1 Mittelwerte

### Wie lautet die Formel für den Mittelwert?
$$\bar{x} = \frac{1}{n} \sum_{i=1}^{n} x_i$$

### Wann ist der Median robuster als der Mittelwert?
Bei **Ausreißern**: Der Median hängt nur von der Reihenfolge ab, nicht von den extremen Werten selbst.

# Kapitel 2: Streuung

## 2.1 Varianz

### Was beschreibt die Varianz?
Die mittlere quadratische Abweichung vom Mittelwert:

$$\sigma^2 = \frac{1}{n} \sum_{i=1}^{n} (x_i - \bar{x})^2$$

### Beispiel-Code: Varianz in Python
```python
def varianz(xs):
    m = sum(xs) / len(xs)
    return sum((x - m) ** 2 for x in xs) / len(xs)
```
