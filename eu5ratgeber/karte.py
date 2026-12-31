"""Ansicht „Karte“ (31.12., Nutzerwunsch nach dem Blick auf PDX Tools): Weltkarte mit Zeitraffer aus dem Spielstand.

Eigene Umsetzung, kein Code von PDX Tools (dort AGPL, hier MIT). Quellen, alle auf dem Rechner des Spielers:
- Spielstand: je Ort Besitzer, Markt, Religion, Kultur, Werte und ownership_history (Datum, Besitzer; ab 1.4), Farben der Länder,
  Religionen, Kulturen und Märkte, Einwohner aus den Pops.
- Spielordner: map_data/locations.png (eine Farbe je Ort), named_locations (Farbe -> Ort), default.map (Wasser, Gebirge).
Das Bild zerlegt der Browser (web/karte_bild.js) – das Programm käme sonst nicht ohne Bildbibliothek aus.

Gespeichert wird je Partie nur der neueste Stand (Tabelle karten): der Zeitraffer der Grenzen steckt ganz im letzten Spielstand.
"""
import glob
import json
import os
import re
import threading
import zlib

from . import gamedata, spielversion
from .savefile import SaveFile
from .sprache import ue

FORMAT = 1                       # Aufbau der Kartendaten; erhöhen, wenn sich aus_spielstand() ändert -> wird bei Bedarf neu gelesen
SCHEMA = "CREATE TABLE IF NOT EXISTS karten (partie_id TEXT PRIMARY KEY, datum TEXT, format INTEGER, json BLOB)"
KARTE = os.path.join(gamedata.GAME_DIR, "in_game", "map_data")
BILD = os.path.join(KARTE, "locations.png")
ARTEN = {"sea_zones": 1, "lakes": 2, "impassable_mountains": 3, "non_ownable": 4}      # 0 = Land

FELD = re.compile(rb"\n\t\t\t(\w+)=([^\s{]+)")
ENDE = re.compile(rb"\n\t{3}[^\t]")
WECHSEL = re.compile(rb"\{\s*date=([\d.]+)(?:\s+owner=(\d+))?(?:\s+tag=\"([^\"]*)\")?")
STAMM = re.compile(rb"\n\tdefinition=(\w+)")
POPS = re.compile(rb"\n\t+pops=\{([\d\s]*)\}")
GROESSE = re.compile(rb"\n\t+size=([\d.]+)")
FARBE = re.compile(rb"\n\tcolor=rgb \{ (\d+) (\d+) (\d+) \}")
# Ausgabe -> (Feld im Spielstand, Nachkommastellen)
ZAHLEN = {"kontrolle": ("control", 3), "entwicklung": ("development", 1), "steuer": ("tax", 2), "moeglich": ("possible_tax", 2),
          "wohlstand": ("prosperity", 2)}
IDS = {"besitzer": "owner", "besetzt": "controller", "markt": "market", "religion": "religion", "kultur": "culture"}


def tag_zahl(datum):
    """'1337.4.1' -> laufende Zahl (31 Tage je Monat, 12 Monate): im Browser leicht zurückzurechnen, Reihenfolge stimmt."""
    j, m, t = (int(x) for x in datum.split(".")[:3])
    return (j * 12 + m - 1) * 31 + t - 1


def _farbe(raw):
    m = FARBE.search(raw)
    return [int(x) for x in m.groups()] if m else None


def _name(raw, feld):
    """Namensschlüssel eines Eintrags: feld="X" oder feld={ name="X" … }."""
    m = re.search(rb"\n\t" + feld + rb"=(?:\"([^\"]*)\"|\{\s*name=\"([^\"]*)\")", raw)
    return (m.group(1) or m.group(2) or b"").decode("utf-8", "replace") if m else None


def _landname(raw):
    """[Schlüssel, Stammland]: ein eigener Name (override_name) geht vor; Aufständische tragen eine Vorlage und ihr Stammland (Base)."""
    m = re.search(rb"\n\tcountry_name=\{(.*?)\n\t\}", raw, re.S)
    if not m:
        return [_name(raw, b"country_name"), None]
    f = {k.decode(): v.decode("utf-8", "replace") for k, v in re.findall(rb"(\w+)=\"([^\"]*)\"", m[1])}
    return [f.get("override_name") or f.get("name"), f.get("Base")]


def land_text(names, tag, name, stamm):
    """Anzeigename; aus der Vorlage „$ADJ$er Aufstand“ mit Stammland Athen wird „Aufstand (Athen)“."""
    t = names(name or tag) or tag
    if t == tag and re.fullmatch(r"[A-Z]{3}\d\d", t or ""):
        return ue(t"Untergegangenes Land {t}")   # im Spiel entstanden und wieder verschwunden, der Name ist nicht mehr gespeichert
    ohne = re.sub(r"\$?\bADJ\w*\$?\w*\s*", "", t).strip()
    if ohne != t and ohne:
        t = ohne[0].upper() + ohne[1:]
        if stamm:
            t += f" ({names(stamm)})"
    return t


def aus_spielstand(sv):
    """Kartendaten eines Spielstands. Listen je Ort in der Reihenfolge der Orts-IDs (ID n an Stelle n-1); None = kein Wert."""
    orte = [k for k in sv.meta["compatibility"]["locations"]]
    n = len(orte)
    out = {k: [None] * n for k in (*IDS, *ZAHLEN, "rohstoff", "einwohner")}
    groesse = {pid: float(m.group(1)) for pid, raw in sv.raw_entries("population/database") if (m := GROESSE.search(raw))}
    verlauf, kuerzel = [], {}
    for lid, raw in sv.raw_entries("locations/locations"):
        if not 0 < lid <= n:
            continue
        i = lid - 1
        p = raw.find(b"\n\t\t\tpopulation={")
        f = dict(FELD.findall(raw, 0, p if p > 0 else len(raw)))
        for k, feld in IDS.items():
            v = f.get(feld.encode())
            if v is not None and v.isdigit():
                out[k][i] = int(v)
        for k, (feld, stellen) in ZAHLEN.items():
            v = f.get(feld.encode())
            if v is not None:
                out[k][i] = round(float(v), stellen)
        if b"raw_material" in f:
            out["rohstoff"][i] = f[b"raw_material"].decode()
        if p > 0 and (m := POPS.search(raw, raw.rfind(b"pops={") - 12 if b"pops={" in raw else p)):
            out["einwohner"][i] = round(sum(groesse.get(int(x), 0) for x in m.group(1).split()), 2)
        h = raw.find(b"\n\t\t\townership_history={")
        if h >= 0:
            e = ENDE.search(raw, h + 5)
            letzter = None
            for datum, wer, tag in WECHSEL.findall(raw, h, e.start() if e else len(raw)):
                letzter = (tag_zahl(datum.decode()), int(wer or 0))
                verlauf.append((letzter[0], lid, letzter[1]))
                kuerzel.setdefault(letzter[1], tag.decode("utf-8", "replace"))
            # Geht ein Land in einem anderen auf (Vereinigung, Annexion), fehlt der Wechsel in der Liste (649 von 13.613 Orten,
            # Walachei 1359) – das Datum steht dann in last_owner_change
            jetzt, wann = out["besitzer"][i] or 0, f.get(b"last_owner_change")
            if letzter and letzter[1] != jetzt:
                verlauf.append((max(letzter[0], tag_zahl(wann.decode()) if wann else tag_zahl(str(sv.meta["date"]))), lid, jetzt))
    verlauf.sort(key=lambda v: v[0])             # stabil: Reihenfolge je Ort bleibt
    tags = sv.block("countries/tags")
    gebraucht = {b for b in out["besitzer"] + out["besetzt"] if b} | {v[2] for v in verlauf if v[2]}
    laender, farbe_von = {}, {}
    for cid, raw in sv.raw_entries("countries/database"):
        if (m := STAMM.search(raw, 0, 400)) and (f := _farbe(raw)):
            farbe_von.setdefault(m[1].decode(), f)
        if cid in gebraucht:
            laender[cid] = [tags.get(cid), *_landname(raw), _farbe(raw)]
    # Untergegangene Länder (Byzanz nach dem Bürgerkrieg) stehen nur noch mit Kürzel im Verlauf: Farbe vom Nachfolger mit demselben
    # Stammland, sonst eine feste, aus dem Kürzel gerechnete
    for cid in gebraucht - laender.keys():
        tag = kuerzel.get(cid) or "?"
        z = zlib.crc32(tag.encode())
        laender[cid] = [tag, None, None, farbe_von.get(tag) or [60 + (z >> s & 127) for s in (0, 8, 16)]]
    gruppen = {}
    for k, pfad in (("religionen", "religion_manager/database"), ("kulturen", "culture_manager/database")):
        gruppen[k] = {i: [_name(raw, b"name"), _farbe(raw)] for i, raw in sv.raw_entries(pfad)}
    gruppen["maerkte"] = {}
    for i, raw in sv.raw_entries("market_manager/database"):
        m = re.search(rb"\n\tcenter=(\d+)", raw)
        gruppen["maerkte"][i] = [int(m.group(1)) if m else None, _farbe(raw)]
    return {"datum": ".".join(str(sv.meta["date"]).split(".")[:3]), "schluessel": orte, "orte": out, "verlauf": verlauf,
            "laender": laender, **gruppen}


def speichern(db, sv):
    """Karte eines eingelesenen Spielstands ablegen, wenn er der neueste der Partie ist. db.commit() macht der Aufrufer."""
    pid, datum = sv.meta.get("playthrough_id"), ".".join(str(sv.meta["date"]).split(".")[:3])
    db.execute(SCHEMA)
    alt = db.execute("SELECT datum, format FROM karten WHERE partie_id=?", (pid,)).fetchone()
    if alt and alt[1] == FORMAT and tag_zahl(alt[0]) > tag_zahl(datum):
        return False
    _ablegen(db, pid, aus_spielstand(sv))
    return True


def _ablegen(db, pid, k):
    db.execute(SCHEMA)
    db.execute("INSERT OR REPLACE INTO karten VALUES (?,?,?,?)",
               (pid, k["datum"], FORMAT, zlib.compress(json.dumps(k, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 6)))


def dateien(pid, ordner=None):
    """Lesbare Spielstände einer Partie, neueste zuerst und je Datum einer: [{pfad, name, datum, groesse}]."""
    from .history import is_text_save, peek_meta
    out = {}
    for pfad in glob.glob(os.path.join(glob.escape(ordner or spielversion.SAVES), "*.eu5")):
        try:
            if not is_text_save(pfad):
                continue
            p, datum = peek_meta(pfad)
            if p == pid and datum not in out:
                out[datum] = {"pfad": pfad, "name": os.path.basename(pfad), "datum": datum, "groesse": os.path.getsize(pfad)}
        except OSError:
            continue
    return sorted(out.values(), key=lambda d: tag_zahl(d["datum"]), reverse=True)


_lesen = threading.Lock()                        # ein Spielstand auf einmal: jeder braucht 0,3–0,5 GB Speicher


def holen(db, lock, pid, ordner=None, log=print):
    """Neueste Karte der Partie. Fehlt sie (Partie aus der Zeit vor 0.33), wird sie jetzt aus dem Spielstand gelesen (~10 s, ohne Sperre
    der Datenbank). None: Partie unbekannt oder kein Spielstand mehr da."""
    def gespeichert():
        with lock:
            try:
                r = db.execute("SELECT datum, json FROM karten WHERE partie_id=? AND format=?", (pid, FORMAT)).fetchone()
            except Exception:                    # noqa: BLE001 – Tabelle gibt es noch nicht
                r = None
            neu = db.execute("SELECT datum FROM momentaufnahmen WHERE partie_id=? ORDER BY jahr DESC LIMIT 1", (pid,)).fetchone()
        return r, neu
    r, neu = gespeichert()
    if not neu:
        return None
    if not r or r[0] != neu[0]:
        with _lesen:
            r, neu = gespeichert()               # hat ein anderer Aufruf sie inzwischen gelesen?
            for x in dateien(pid, ordner) if not r or r[0] != neu[0] else []:
                if r and tag_zahl(x["datum"]) <= tag_zahl(r[0]):
                    break
                log(ue(t"Karte: {x['name']} wird gelesen"))
                try:
                    k = aus_spielstand(SaveFile(x["pfad"]))
                except (OSError, ValueError, KeyError, IndexError) as e:      # abgeschnitten (Absturz beim Speichern): der nächstältere
                    log(ue(t"Karte: FEHLER {x['name']}: {e}"))
                    continue
                with lock:
                    _ablegen(db, pid, k)
                    db.commit()
                return k
    return json.loads(zlib.decompress(r[1])) if r else None


_geo = {}


def geografie(ordner=KARTE):
    """{"farben": {Ort: "rrggbb"}, "arten": {Ort: Zahl aus ARTEN}} aus dem Spielordner, einmal je Dateistand."""
    dateien_ = sorted(glob.glob(os.path.join(glob.escape(ordner), "named_locations", "*.txt")))
    karte = os.path.join(ordner, "default.map")
    stand = tuple(os.path.getmtime(p) for p in [*dateien_, karte])
    if _geo.get("stand") != (ordner, stand):
        farben = {}
        for p in dateien_:
            with open(p, encoding="utf-8-sig") as f:
                for z in f:
                    if m := re.match(r"\s*([^\s#=]+)\s*=\s*([0-9a-fA-F]{1,6})\b", z):
                        farben[m[1]] = m[2].lower().zfill(6)
        with open(karte, encoding="utf-8-sig") as f:
            text = re.sub(r"#[^\n]*", "", f.read())
        arten = {}
        for k, art in ARTEN.items():
            for m in re.finditer(r"(?m)^\s*" + k + r"\s*=\s*\{([^}]*)\}", text):
                arten.update(dict.fromkeys(m[1].split(), art))
        try:                                     # offenes Meer steht unter impassable_mountains, erst die Geländeart verrät es
            with open(os.path.join(ordner, "location_templates.txt"), encoding="utf-8-sig") as f:
                for m in re.finditer(r"(?m)^\s*(\S+)\s*=\s*\{[^}\n]*topography\s*=\s*ocean_wasteland", f.read()):
                    arten[m[1]] = 1
        except OSError:
            pass
        _geo.update(stand=(ordner, stand), farben=farben, arten=arten)
    return _geo


def antwort(k, names, wir=None, geo=None):
    """Kartendaten mit Namen und Farben für die Seite (/api/karte)."""
    geo = geo or geografie()
    schluessel = k["schluessel"]
    rohstoffe = sorted({r for r in k["orte"]["rohstoff"] if r})
    ortsname = [names(s) for s in schluessel]
    return {
        "datum": k["datum"], "wir": wir,
        "farben": [geo["farben"].get(s) for s in schluessel], "arten": [geo["arten"].get(s, 0) for s in schluessel],
        "namen": ortsname, "orte": k["orte"], "verlauf": k["verlauf"],
        "laender": {i: [tag, land_text(names, tag, name, stamm), farbe] for i, (tag, name, stamm, farbe) in k["laender"].items()},
        "religionen": {i: [names(n), f] for i, (n, f) in k["religionen"].items()},
        "kulturen": {i: [names(n), f] for i, (n, f) in k["kulturen"].items()},
        "maerkte": {i: [ortsname[z - 1] if z and z <= len(ortsname) else "?", f, z] for i, (z, f) in k["maerkte"].items()},
        "rohstoffe": {r: names(r) for r in rohstoffe},
    }
