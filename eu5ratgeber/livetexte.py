"""Texte der Seitenleiste im Mod: leeren und wechseln (Mod 0.32, Mehrspieler).

Das Spiel bildet aus den Dateien aller Mods eine Prüfsumme, auch aus den Übersetzungen (game/main_menu/checksum_manifest.txt). Im Mehrspieler
muss sie bei allen gleich sein. Berechnet wird sie nur beim Einhängen der Mods – beim Spielstart und nach einer anderen Mod-Auswahl
(debug.log application.cpp:946, 30.12.) –, nicht wenn das Spiel später die Texte neu lädt. Darum stehen Texte einer Partie nur im Mod, solange
sie läuft; sonst liegt dort Byte für Byte die leere Datei des Baus. Der Bau legt sie zusätzlich in rg_leer/ ab (außerhalb der Ordner, die das
Spiel einbindet). Nur Standardbibliothek und pfade: der Wächter benutzt das Modul auch.
"""
import os
from pathlib import Path

from . import pfade

LEER = "rg_leer"
VORSATZ = "rg_ratgeber_live_l_"


def ziel(ordner, name):
    """Platz einer Live-Datei im Mod: rg_ratgeber_live_l_german.yml -> main_menu/localization/german/…"""
    return Path(ordner) / "main_menu" / "localization" / name[len(VORSATZ):-len(".yml")] / name


def ersetzen(ordner, datei, inhalt):
    """Datei in einem Zug austauschen. Die Hilfsdatei liegt in der Wurzel des Mods: im Übersetzungsordner zählte ein Rest zur Prüfsumme."""
    datei.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(ordner) / "rg_live.tmp"
    tmp.write_bytes(inhalt)
    os.replace(tmp, datei)


def mods():
    """Alle Fassungen unseres Mods, in die der Ratgeber geschrieben haben kann: Playset, mod-Ordner, Workshop."""
    nutzer = pfade.nutzer()
    alle = pfade.aktive_mods(nutzer) + [os.path.join(nutzer, "mod", pfade.MOD_ID)] + pfade.workshop_mods(pfade.bibliotheken())
    out = {os.path.normcase(os.path.normpath(p)): os.path.normpath(p) for p in alle if pfade.mod_id(p) == pfade.MOD_ID}
    return list(out.values())


def leeren(ordner=None):
    """Leere Live-Dateien des Baus wiederherstellen -> [geänderte Dateien]. Ein Mod vor 0.32 hat kein rg_leer und bleibt, wie er ist."""
    out = []
    for m in [ordner] if ordner else mods():
        for f in sorted((Path(m) / LEER).glob(VORSATZ + "*.yml")):
            z, neu = ziel(m, f.name), f.read_bytes()
            if not z.exists() or z.read_bytes() != neu:
                ersetzen(m, z, neu)
                out.append(z)
    return out
