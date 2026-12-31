"""Knopf „In PDX Tools öffnen“ (31.12., Nutzerwunsch): Spielstände der Partie an https://pdx.tools übergeben.

Schnittstelle für lokale Programme, beschrieben in der Anleitung von PDX Tools („Open saves from a local program“): Das Programm bietet
unter http://127.0.0.1:<Port>/<Kennung>/ eine kleine Seite an und öffnet https://pdx.tools/import#port=…&token=…. Bestätigt der Spieler dort,
öffnet PDX Tools die kleine Seite in einem Fenster, und die übergibt die Spielstände von Fenster zu Fenster im Browser. Ausgewertet
wird im Browser; hochgeladen wird nur, wenn der Spieler das auf pdx.tools selbst tut.

Die Kennung ist zufällig und gilt bis zum Ende des Programms; ohne sie gibt der Server keine Spielstände heraus.
"""
import json
import os
import re
import secrets
from urllib.parse import urlencode

from . import pfade
from .sprache import ue

ADRESSE = "https://pdx.tools"
HOECHSTENS = 12                  # Stände auf einmal: je 200–450 MB im Speicher des Browsers
_angebote = {}                   # Kennung -> [{pfad, name, datum, groesse}]


def anbieten(dateien, port, alle=False):
    """Angebot anlegen -> {url, dateien} für die Seite; None ohne Spielstand. dateien: neueste zuerst (karte.dateien)."""
    auswahl = dateien[:HOECHSTENS if alle else 1]
    if not auswahl:
        return None
    kennung = next((k for k, v in _angebote.items() if v == auswahl), None) or secrets.token_urlsafe(24)
    _angebote[kennung] = auswahl
    return {"url": ADRESSE + "/import#" + urlencode({"port": port, "token": kennung}),
            "dateien": [{k: d[k] for k in ("name", "datum", "groesse")} for d in auswahl]}


def anfrage(pfad):
    """Pfad der Anfrage -> ("seite", Bytes) | ("datei", Dateipfad) | None (gehört nicht hierher oder Kennung unbekannt)."""
    m = re.fullmatch(r"/([\w-]{16,128})/(?:saves/(\d{1,3}))?", pfad)
    angebot = _angebote.get(m[1]) if m else None
    if angebot is None:
        return None
    if m[2] is None:
        return "seite", _seite(angebot)
    i = int(m[2])
    return ("datei", angebot[i]["pfad"]) if i < len(angebot) and os.path.exists(angebot[i]["pfad"]) else None


def _seite(angebot):
    """web/pdxtools.html mit Angebot und Texten; „<“ maskiert, damit ein Dateiname das Skript nicht beenden kann."""
    def groesse(d):                              # PDX Tools vergleicht sie genau; das Spiel kann den Stand seit dem Klick neu geschrieben haben
        try:
            return os.path.getsize(d["pfad"])
        except OSError:
            return d["groesse"]
    daten = {"ziel": ADRESSE, "staende": [{"name": d["name"], "size": groesse(d)} for d in angebot],
             "laden": ue("Spielstand wird übergeben …"), "fehler": ue("Der Spielstand ließ sich nicht lesen."),
             "allein": ue("Diese Seite öffnet PDX Tools selbst. Du kannst sie schließen.")}
    with open(os.path.join(pfade.paket_ordner(), "web", "pdxtools.html"), encoding="utf-8") as f:
        return f.read().replace("{DATEN}", json.dumps(daten, ensure_ascii=False).replace("<", "\\u003c")).encode("utf-8")
