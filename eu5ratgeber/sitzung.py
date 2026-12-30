"""Laufende Sitzung aus logs/multiplayer.log (das Spiel schreibt sie auch im Einzelspieler): Ist es Mehrspieler, welches Land steuert dieser
Rechner, wie heißt der Spieler? Das Spiel schreibt das Log gepuffert, die letzten Zeilen können fehlen – ob eine Partie läuft, sagt darum
debug.log (livelog.LogReader), und das Land von hier zählt nur, wenn der Mod es als gespielt nennt.

Bei jeder Wahl und jedem Wechsel (auch change_player eines Mods, 30.12.: POR -> GBH) steht dort ein Block
    [15:17:59][ingame_idler_logic.cpp:978]: Local Machine ID: 1
    Is Multiplayer: true
    …
    _Player ID: 1
    New Country: GBH
für jeden Spieler auf jedem Rechner; unser Land ist der Block, dessen Player ID die eigene Machine ID ist. Im Hauptmenü verwirft das Spiel den
Spielzustand („Destroying gamestate“). Geprüft an Logs von Host und Gast (02.11.) und einer gehosteten Runde (30.12.).
"""
import os
import re

from . import pfade

LOG = os.path.join(pfade.nutzer(), "logs", "multiplayer.log")
BLOCK = re.compile(rb"\]: Local Machine ID: (\d+)\s*$")
FELD = re.compile(rb"^_?([A-Za-z ]+): (\S+)\s*$")
NAME = re.compile(rb"CAddPlayer local player: (.+) with machine ID: \d+ sender: \d+\s*$")


class SitzungsLog:
    def __init__(self, path=LOG):
        self.path = path
        self.name = None
        self._neu()

    def _neu(self):
        self.pos, self.kopf = 0, b""
        self.block = None                       # Felder des gerade gelesenen Blocks
        self.land, self.mehrspieler = None, False

    def lesen(self, ab=None):
        """Neues lesen. ab: Startzeit des Spiels (Unix) – eine ältere Datei stammt aus der vorigen Sitzung (Absturz) und gilt nicht."""
        try:
            if ab is not None and os.path.getmtime(self.path) < ab:
                self._neu()
                return self
            with open(self.path, "rb") as f:
                kopf = f.read(200)
                if os.path.getsize(self.path) < self.pos or not kopf.startswith(self.kopf):
                    self._neu()
                self.kopf = kopf
                f.seek(self.pos)
                data = f.read()
        except OSError:
            self._neu()
            return self
        data = data[:data.rfind(b"\n") + 1]
        self.pos += len(data)
        for roh in data.replace(b"\x00", b"").splitlines():
            self._zeile(roh)
        return self

    def _zeile(self, roh):
        m = BLOCK.search(roh)
        if m:
            self.block = {b"Local": m[1]}
            return
        if self.block is not None and not roh.startswith(b"["):
            f = FELD.match(roh)
            if f:
                self.block[f[1]] = f[2]
                if f[1] == b"New Country":      # danach kommt nichts mehr, was wir brauchen
                    self._block_ende()
            return
        self.block = None
        m = NAME.search(roh)
        if m:
            self.name = m[1].decode("utf-8", "replace")
        elif b"Destroying gamestate" in roh or (b"Removing player" in roh and b"IsLocalPlayer: yes" in roh):
            self.land, self.mehrspieler = None, False

    def _block_ende(self):
        b, self.block = self.block, None
        if b.get(b"Player ID") != b[b"Local"]:
            return                              # Wahl eines Mitspielers
        land = b[b"New Country"]                # „No“: keins
        self.land = None if land == b"No" or b.get(b"Removing player") == b"true" else land.decode("ascii", "replace")
        self.mehrspieler = self.land is not None and b.get(b"Is Multiplayer") == b"true"
