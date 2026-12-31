# EU5 Ratgeber

Strategieberater für Europa Universalis V. Das Programm liest deine laufende Partie und schreibt Empfehlungen in eine Seitenleiste im Spiel. Dazu gibt es eine Seite im Browser mit allen Daten.

Dieses Repo enthält das Programm. Die Seitenleiste kommt aus dem Mod EU5 Ratgeber im Steam Workshop. Ohne den Mod zeigt das Programm nur die Seite im Browser.

**Stand:** veröffentlicht, in Entwicklung. Seitenleiste und Seite im Browser auf Deutsch und Englisch.

## Wie es arbeitet

Der Mod schreibt jeden Spielmonat Werte ins Log des Spiels. Das Programm liest dieses Log und die Spielstände, rechnet und schreibt die Texte für die Seitenleiste. Es läuft nur auf deinem Rechner und schickt nichts ins Internet. Nur dein Klick auf „In PDX Tools öffnen“ (Ansicht Karte) öffnet [pdx.tools](https://pdx.tools), eine Seite anderer Entwickler, und übergibt ihr den Spielstand im Browser. Es enthält keine Spieldateien, sondern liest sie aus deiner Installation.

Voraussetzungen: Windows, Europa Universalis V über Steam.

## Starten

Fertiges Programm: Zip von der Seite [Releases](https://github.com/derdude-dev/eu5-ratgeber-programm/releases) laden, `release/LIESMICH.txt` lesen.

Aus dem Quelltext (Python 3.14, nur Standardbibliothek):

```
python tools/ratgeber.py start --browser
```

Spielstände: Das Spiel speichert binär. [rakaly](https://github.com/rakaly/cli) (MIT) macht daraus Text und liegt dem fertigen Programm bei. Wer aus dem Quelltext startet, legt `rakaly.exe` aus Release 0.8.29 in den Ordner `rakaly/` oder setzt in Steam die Startoption `-force_text_save`.

Exe bauen: `rakaly.exe` wie oben ablegen, PyInstaller in einem venv unter `../Exe_bau/venv` installieren, dann `python tools/build_exe.py`.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `eu5ratgeber/` | Einlesen, Regeln, Empfehlungen, Texte für die Seitenleiste; `pfade.py` findet Spiel, Nutzerdaten und Mod |
| `web/` | Seite im Browser |
| `tools/` | `ratgeber.py` (Server), `waechter.py` (Start mit dem Spiel), `programm.py` (Einstieg der Exe), `build_exe.py` |
| `analysis/MECHANIK.md` | Geprüfte Formeln, Quelle für das Wiki im Programm |

## Lizenz

MIT, siehe [LICENSE](LICENSE). Das Programmsymbol stammt aus einem Foto unter CC BY 2.0, Angaben in [NOTICE.md](NOTICE.md).

Kein offizielles Produkt von Paradox Interactive. Europa Universalis V ist eine Marke von Paradox Interactive.

## English

A strategy advisor for Europa Universalis V. This repository holds the companion program for the EU5 Ratgeber mod. The in-game panel and the browser page are available in German and English. Download: [Releases](https://github.com/derdude-dev/eu5-ratgeber-programm/releases), instructions: `release/README_en.txt`. To run from source, put `rakaly.exe` 0.8.29 into `rakaly/` or set the launch option `-force_text_save`. MIT license.
