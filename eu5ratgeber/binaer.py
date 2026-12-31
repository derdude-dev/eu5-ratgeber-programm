"""Binäre Spielstände lesen. Ohne die Startoption -force_text_save speichert das Spiel binär (~36 statt 300 MB); rakaly
(https://github.com/rakaly/cli, MIT, liegt der Exe bei) macht daraus Text. Der ist anders eingerückt als der des Spiels, deshalb passt
umformen() ihn an; geprüft am 31.12.2026: Momentaufnahme und Karte gleich wie aus dem Text-Spielstand.

Kommt nach einem Spielpatch ein neues Feld dazu, bricht rakaly ab (--unknown-key error: lieber gar nicht als falsch lesen). Dann hilft die
Startoption, bis rakaly nachzieht; spielversion.pruefen sagt es dem Spieler.

Kopfzeile: SAV + Fassung (2) + Art (2) + Zufall (8) + Länge der Metadaten (8, hexadezimal) + 8 Nullen. Art 00 = Text, 01 = binär,
02 und 03 = dasselbe gepackt. Bis 0.34 galt der Anfang der Länge („0004“) als Kennzeichen für Text: Spielstände mit mehr als 320 KB
Metadaten wurden als binär abgelehnt.
"""
import os
import re
import struct
import subprocess
import tempfile
import threading

from . import pfade
from .sprache import ue

BLOCK = 32 << 20                 # so viel Text auf einmal: nie liegen zwei volle Fassungen im Speicher (bis 500 MB)
ZEITGRENZE = 300                 # Sekunden; gemessen 2–5
FEHLER = {}                      # schluessel(pfad) -> Grund: in diesem Programmlauf nicht lesbar, nicht noch einmal versuchen
META = re.compile(rb"\x0c\x00(.{4})..\x01\x00\x0f\x00\x24\x00([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})", re.S)   # Datum, dann Partie
GRENZE = re.compile(rb"\n\}\n(?=\w+=)")
FARBE = re.compile(rb"=(rgb|hsv|hsv360)\n\t*\{\n\t*([^\n{}]*)\n\t*\}")
LISTE = re.compile(rb"=\{\n\t*([^\n{}=]+)\n\t*\}")
MONATE = (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)


class NichtLesbar(ValueError):
    pass


def ist_text(kopf):
    """Kopfzeile (Bytes) eines Text-Spielstands?"""
    return kopf[:3] == b"SAV" and kopf[5:7] == b"00"


def programm():
    p = os.path.join(pfade.paket_ordner(), "rakaly", "rakaly.exe")
    return p if os.path.isfile(p) else None


def schluessel(pfad):
    st = os.stat(pfad)
    return os.path.normcase(os.path.abspath(pfad)), st.st_mtime_ns, st.st_size


def meta(anfang):
    """(playthrough_id, datum) aus dem Anfang eines binären Spielstands, ohne ihn umzuwandeln. Steht dort nichts Passendes: (None, None)."""
    m = META.search(anfang)
    if not m:
        return None, None
    tage = struct.unpack("<i", m[1])[0] // 24                 # Stunden seit dem Jahr -5000, jedes Jahr hat 365 Tage
    j, tag = divmod(tage, 365)
    if not 1 <= j - 5000 <= 9999:
        return None, None
    for mon, n in enumerate(MONATE, 1):
        if tag < n:
            return m[2].decode(), f"{j - 5000}.{mon}.{tag + 1}"
        tag -= n


def umformen(b):
    """Text von rakaly in die Schreibweise des Spiels bringen: nur Einrückung und Klammern, keine Werte."""
    teile, i, kopf = [], 0, b"\n\tdatabase={"
    while (j := b.find(kopf + b"\n", i)) >= 0:                # Einträge einer „database“ schreibt das Spiel ohne die zwei Stufen davor
        j += len(kopf)
        e = b.find(b"\n\t}", j)
        if e < 0:
            raise NichtLesbar(ue("Der umgewandelte Spielstand ist unvollständig"))
        teile += [b[i:j], b[j:e].replace(b"\n\t\t", b"\n")]
        i = e
    return LISTE.sub(rb"={ \1 }", FARBE.sub(rb"=\1 { \2 }", b"".join([*teile, b[i:]])))


def _abschnitte(strom):
    """Text in Stücken, geschnitten nur zwischen zwei Blöcken der obersten Ebene."""
    rest = b""
    while neu := strom.read(BLOCK):
        rest += neu
        schnitt = 0
        for m in GRENZE.finditer(rest):
            schnitt = m.end() - 1                             # der Zeilenumbruch gehört zum nächsten Stück (umformen sucht danach)
        if schnitt:
            yield rest[:schnitt]
            rest = rest[schnitt:]
    yield rest


def text(pfad):
    """Binärer Spielstand als Text (Bytes) in der Schreibweise des Spiels. NichtLesbar, wenn rakaly fehlt oder abbricht."""
    exe = programm()
    if not exe:
        raise NichtLesbar(ue("rakaly.exe fehlt"))
    with tempfile.TemporaryFile() as meldung:
        p = subprocess.Popen([exe, "melt", "--unknown-key", "error", "--format", "eu5", "--to-stdout", pfad], stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=meldung, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        uhr = threading.Timer(ZEITGRENZE, p.kill)
        uhr.start()
        try:
            with p.stdout:
                teile = [umformen(s) for s in _abschnitte(p.stdout)]
            code = p.wait()
        finally:
            uhr.cancel()
            if p.poll() is None:
                p.kill()
                p.wait()
        if code:
            meldung.seek(0)
            zeilen = meldung.read(2000).decode("utf-8", "replace").strip().splitlines()
            raise NichtLesbar(zeilen[0] if zeilen else ue(t"rakaly bricht ab, Fehlercode {code}"))
    return b"".join(teile)
