"""Versionen. Mod und Programm kommen getrennt zu den Spielern (Mod aus dem Workshop, Programm als Download).

MOD_VERSION: der Mod, zu dem dieses Programm passt. Weicht der gefundene Mod davon ab, warnt das Programm (spielversion.pruefen).
PROGRAMM_VERSION: die Exe. Eine Korrektur nur am Programm erhöht nur diese Nummer.
Öffentlich starten beide mit 0.30, unsere Zählung läuft einfach weiter (Nutzer 05.11.).
Die Geschichte der Mod-Versionen steht in tools/build_mod.py.
"""
MOD_VERSION = "0.32.0"       # 30.12.: Mehrspieler (Nutzer: „ja“) – Zeilen je Spieler gekennzeichnet, leere Texte außerhalb einer Partie
PROGRAMM_VERSION = "0.35.0"   # 31.12.: binäre Spielstände über rakaly, Startoption nicht mehr nötig (Mod unverändert)
