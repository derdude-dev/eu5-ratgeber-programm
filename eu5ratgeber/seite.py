"""Seite im Browser auf Englisch (Englischpaket Stufe 3, release/ENGLISCH.md).

Der Quelltext in web/ bleibt deutsch. Steht das Spiel nicht auf Deutsch, liefert der Server dieselben Dateien mit englischen Texten aus: Jede
Zeichenkette, jeder Template-String und jedes HTML-Stück wird im Quelltext durch den Eintrag aus texte_seite_en.json ersetzt, die eingesetzten
Ausdrücke wandern mit. Deutsche Spieler bekommen die Dateien unverändert.

Schlüssel im Katalog:
    "Größte Länder"                                   fester Text
    "Spielstand {} und Daten-Mod {}"                  ${…} ist {}; andere Reihenfolge im Englischen: {1} … {0}
    "Kein Treffer, <1>alles zeigen</1>"               Tags mit Attributen sind nummeriert, <b> <i> <br> stehen da, wie sie sind
    "/Steuern für (.+)/"                              Suchmuster für Spieltexte, englisches Gegenstück als ganzes Muster
Text zwischen Blockelementen (div, p, td, li …) ist je ein Eintrag, title/placeholder/aria-label/alt sind eigene Einträge. null heißt: kein Text,
bleibt stehen (Schlüssel, Klassen). Heißt ein Wort in einer Datei anders, gilt dort der Eintrag "ort.js|Lage" vor "Lage". Fehlt ein Eintrag, bleibt der Text deutsch; tools/texte.py seite meldet das, tests/test_seite_en.py auch.
"""
import functools
import json
import os
import re

KATALOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "texte_seite_en.json")
INLINE = {"b", "i", "em", "strong", "code", "span", "a", "br", "small", "sub", "sup", "u", "label", "wbr"}
ATTRIBUTE = {"title", "placeholder", "aria-label", "alt"}
AUF, ZU = "\ue000", "\ue001"                          # Platzhalter für ${…} in zusammengesetzten Texten
MARKE = re.compile(AUF + r"(\d+)" + ZU)
TAG = re.compile(r"<(/?)([a-zA-Z][\w-]*)((?:\"[^\"]*\"|'[^']*'|[^>\"'])*)>|<!--.*?-->", re.S)
ATTR = re.compile(r"([\w-]+)=(\"[^\"]*\"|'[^']*')", re.S)
BUCHSTABE = re.compile(r"[A-Za-zÄÖÜäöüß]")
# Zeichenketten, die nach Schlüssel, Auswahl oder Klasse aussehen. Ein einzelnes kleines Wort ist nur Anzeige als Beschriftung ({ t: "seit" }, l:, v:)
# oder wenn es in ue("…") steht.
KLEIN = re.compile(r"[a-z0-9_\-]*")
KEIN_TEXT = re.compile(r"(?=.*(?:[_#/.=:\[\]]|--))(?:\{\}|[a-z0-9_\-./#:%&=?+*,;()\[\]\s>~^$|\"'\\!<@])*"
                       r"|[A-Z][a-z]*(?:[A-Z][a-zA-Z]*)+|[A-Z_0-9]+(?:\{\}[A-Z_0-9]*)*|\w+_\w+|\w+\('?\{?\}?\w*'?\)|(?:\{\}|[^a-zA-ZÄÖÜäöüß])*[a-z]?(?:\{\}|[^a-zA-ZÄÖÜäöüß])*")
WORT_VOR_REGEX = {"return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "await", "yield"}


# ---------------------------------------------------------------- JavaScript zerlegen
def zerlege(s, i=0, innen=False):
    """[(art, …)]: ("code", text), ("str", zeichen, roh), ("tpl", [roh oder Knotenliste, …]), ("regex", roh). innen: bis zur schließenden }."""
    aus, code, tiefe = [], [], 0

    def ab():
        if code:
            aus.append(("code", "".join(code)))
            code.clear()
    n = len(s)
    while i < n:
        c = s[i]
        if c in "\"'":
            j = i + 1
            while s[j] != c:
                j += 2 if s[j] == "\\" else 1
            ab()
            aus.append(("str", c, s[i + 1:j]))
            i = j + 1
        elif c == "`":
            ab()
            teile, j, k = [], i + 1, i + 1
            while s[j] != "`":
                if s[j] == "\\":
                    j += 2
                elif s.startswith("${", j):
                    teile.append(s[k:j])
                    knoten, j = zerlege(s, j + 2, True)
                    teile.append(knoten)
                    k = j
                else:
                    j += 1
            aus.append(("tpl", [*teile, s[k:j]]))
            i = j + 1
        elif s.startswith("//", i) or s.startswith("/*", i):
            j = s.find("\n", i) if s[i + 1] == "/" else s.index("*/", i) + 2
            j = n if j < 0 else j
            code.append(s[i:j])
            i = j
        elif c == "/" and _regex_moeglich(aus, code):
            j, klasse = i + 1, False
            while s[j] != "/" or klasse:
                klasse = s[j] == "[" or klasse and s[j] != "]"
                j += 2 if s[j] == "\\" else 1
            j += 1
            while j < n and s[j].isalpha():
                j += 1
            ab()
            aus.append(("regex", s[i:j]))
            i = j
        else:
            if innen and c == "}" and tiefe == 0:
                ab()
                return aus, i + 1
            tiefe += (c == "{") - (c == "}")
            code.append(c)
            i += 1
    ab()
    return (aus, i) if innen else aus


def _ohne_kommentar(t):
    return re.sub(r"/\*.*?\*/|//[^\n]*", "", t, flags=re.S)


def _regex_moeglich(aus, code):
    t = _ohne_kommentar("".join(code)).rstrip()
    if not t:
        return not aus or aus[-1][0] == "code"
    if t[-1] in ")]}":
        return False
    w = re.search(r"[\w$]+$", t)
    return w[0] in WORT_VOR_REGEX if w else True


# ---------------------------------------------------------------- Texte finden und ersetzen
class Uebersetzer:
    """hole(schlüssel, kontext) -> englischer Text oder None. kontext: html, attribut, text, regex (für die Bestandsaufnahme)."""

    def __init__(self, hole):
        self.hole = hole

    def js(self, s):
        return self.knoten(zerlege(s))

    def knoten(self, liste):
        aus, an = [], True
        for nr, k in enumerate(liste):
            if k[0] == "code":
                aus.append(k[1])
                for m in re.finditer(r"// seite: (an|aus)\b", k[1]):     # Bereiche ohne Übersetzung, z. B. das Wörterbuch der Code-Namen
                    an = m[1] == "an"
            elif not an and k[0] != "tpl":
                aus.append(k[1] + k[2] + k[1] if k[0] == "str" else k[1])
            elif k[0] == "regex":
                aus.append(self.hole(k[1], "regex") or k[1])
            elif k[0] == "str":
                vor = liste[nr - 1][1] if nr and liste[nr - 1][0] == "code" else ""
                nach = liste[nr + 1][1] if nr + 1 < len(liste) and liste[nr + 1][0] == "code" else ""
                bleibt = schluesselstelle(vor, nach) or KLEIN.fullmatch(k[2]) and not re.search(r"\b(?:[ltv]:|ue\()\s*$", vor)
                aus.append(k[1] + (k[2] if bleibt else self.text(k[2], [], k[1])) + k[1])
            else:
                werte = [self.knoten(t) for t in k[1][1::2]]
                roh = "".join(t if isinstance(t, str) else f"{AUF}{i // 2}{ZU}" for i, t in enumerate(k[1]))
                neu = self.text(roh, werte, "`")
                aus.append("`" + MARKE.sub(lambda m: "${" + werte[int(m[1])] + "}", neu) + "`")
        return "".join(aus)

    def text(self, roh, werte, zeichen):
        if TAG.search(roh):
            return self.html(roh, zeichen)
        return self.stueck(roh, "text", zeichen, bool(re.search(r"\n\s", roh)))

    def html(self, roh, zeichen=None):
        """HTML mit Platzhaltern: Blockelemente trennen, Texte und Attribute einzeln übersetzen."""
        aus, puffer, i, roh_bis = [], [], 0, None
        for m in TAG.finditer(roh):
            if roh_bis:                                              # in <style>/<script>: bis zum schließenden Tag unverändert
                if m[1] and m[2] == roh_bis:
                    aus.append(self.js(roh[i:m.start()]) if roh_bis == "script" else roh[i:m.start()])
                    aus.append(m[0])
                    roh_bis, i = None, m.end()
                continue
            puffer.append(roh[i:m.start()])
            i = m.end()
            tag = m[0] if not m[2] else f"<{m[1]}{m[2]}{ATTR.sub(lambda a: self.attribut(a, zeichen), m[3])}>"
            if m[2] and m[2].lower() in INLINE:
                puffer.append((m[1], m[2], tag))
            else:
                aus += [self.lauf(puffer, zeichen), tag]
                puffer = []
                if m[2] in ("style", "script") and not m[1]:
                    roh_bis = m[2]
        puffer.append(roh[i:])
        aus.append(self.lauf(puffer, zeichen))
        return "".join(aus)

    def attribut(self, a, zeichen):
        if a[1] not in ATTRIBUTE:
            return a[0]
        q = a[2][0]
        return f"{a[1]}={q}{self.stueck(a[2][1:-1], 'attribut', q, True)}{q}"

    def lauf(self, puffer, zeichen):
        """Textlauf aus Text und Inline-Tags -> ein Eintrag; Tags und Leerraum am Rand gehören nicht dazu."""
        puffer = [p for p in puffer if p != ""]
        hat = lambda p: isinstance(p, str) and BUCHSTABE.search(MARKE.sub("", re.sub(r"&\w+;", "", p)))       # noqa: E731
        nr = [i for i, p in enumerate(puffer) if hat(p)]
        flach = lambda ps: "".join(p if isinstance(p, str) else p[2] for p in ps)                          # noqa: E731
        puffer = [zeichensetzung(p) if isinstance(p, str) and not hat(p) else p for p in puffer]
        if not nr:
            return flach(puffer)
        a, b = nr[0], nr[-1] + 1
        while _offen(puffer[a:b]) > 0 and b < len(puffer):           # <b>Wirkung</b> am Ende: das schließende Tag gehört dazu
            b += 1
        while _offen(puffer[a:b]) < 0 and a > 0:
            a -= 1
        schl, tags, stapel = [], {}, []
        for p in puffer[a:b]:
            if isinstance(p, str):
                schl.append(p)
            elif p[2] in (f"<{p[1]}>", f"</{p[1]}>") and not (p[0] and stapel and stapel[-1][0] == p[1] and stapel[-1][1]):
                if not p[0] and p[1] not in ("br", "wbr"):
                    stapel.append((p[1], None))
                elif p[0] and stapel:
                    stapel.pop()
                schl.append(p[2])
            elif not p[0]:
                n = len(tags) // 2 + 1
                tags[f"<{n}>"], tags[f"</{n}>"] = p[2], f"</{p[1]}>"
                if p[1] not in ("br", "wbr"):
                    stapel.append((p[1], n))
                schl.append(f"<{n}>")
            else:
                n = stapel.pop()[1] if stapel else None
                schl.append(f"</{n}>" if n else p[2])
        neu = self.stueck("".join(schl), "html", zeichen, True)
        neu = re.sub(r"</?\d+>", lambda m: tags.get(m[0], m[0]), neu)
        return flach(puffer[:a]) + neu + flach(puffer[b:])

    def stueck(self, roh, kontext, zeichen, falten):
        """Ein Textstück ohne Blockelemente. Leerraum am Rand bleibt, Platzhalter werden von vorn gezählt."""
        kern = roh.strip()
        if not BUCHSTABE.search(MARKE.sub("", re.sub(r"&\w+;|</?\d+>|</?\w+>", "", kern))):
            return zeichensetzung(roh)
        marken = [m[0] for m in MARKE.finditer(kern)]
        schl = MARKE.sub("{}", kern)
        if kontext == "text" and KEIN_TEXT.fullmatch(schl) and not re.search(" (?:von|oder) ", schl):
            return roh
        if falten:
            schl = re.sub(r"\s+", " ", schl)
        neu = self.hole(schl, kontext)
        if neu is None:
            return roh
        if zeichen:                                                 # im englischen Text darf das Begrenzungszeichen vorkommen
            neu = re.sub(r"(?<!\\)" + re.escape(zeichen), "&quot;" if kontext == "attribut" else "\\" + zeichen, neu)
        reihe = iter(marken)
        neu = re.sub(r"\{(\d*)\}", lambda m: marken[int(m[1])] if m[1] else next(reihe), neu)
        a = roh.index(kern)
        return roh[:a] + neu + roh[a + len(kern):]


def zeichensetzung(s):
    """„${…}“ ohne eigenes Wort: nur die Anführungszeichen wechseln."""
    return s.translate({0x201E: 0x201C, 0x201C: 0x201D})


def _offen(ps):
    return sum((-1 if p[0] else 1) for p in ps if not isinstance(p, str) and p[1] not in ("br", "wbr"))


AUFRUF = re.compile(r"(?:\$|\$\$|querySelector(?:All)?|getElementById|closest|matches|addEventListener|removeEventListener|dispatchEvent|createElement(?:NS)?"
                    r"|store\.\w+|classList\.\w+|getAttribute|setAttribute|removeAttribute|setProperty|getPropertyValue|startsWith|endsWith|split|join|fetch|getContext"
                    r"|matchMedia|new Event|new Worker|new URL|insertAdjacentHTML|normalize|import|TextDecoder|open|get\w*Item|setItem|hasOwnProperty|has|ansicht)\(\s*$")


def schluesselstelle(vor, nach):
    """Zeichenkette ist Schlüssel, keine Anzeige: Vergleich, Objektschlüssel, Zugriff x["…"], Argument einer DOM-Funktion."""
    v, n = _ohne_kommentar(vor).rstrip(), nach.lstrip()
    if re.search(r"[=!]==?$", v) or re.match(r"[=!]==?", n) or re.search(r"\bcase$|\bin$", v) or re.match(r"in\s", n):
        return True
    if n.startswith(":") and v[-1:] in ("{", ","):
        return True
    if n.startswith("]") and re.search(r"[\w$)\]?.]\[$", v):
        return True
    return bool(AUFRUF.search(v))


# ---------------------------------------------------------------- Ausliefern
@functools.lru_cache(maxsize=1)
def katalog():
    try:
        with open(KATALOG, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def uebersetzt(name, text, kat=None):
    """Datei aus web/ (Name für die Endung) mit englischen Texten."""
    kat = katalog() if kat is None else kat
    u = Uebersetzer(lambda schl, kontext: kat[k] if (k := f"{name}|{schl}") in kat else kat.get(schl))
    if name.endswith(".html"):
        return u.html(text).replace('<html lang="de"', '<html lang="en"', 1)
    return u.js(text)


@functools.lru_cache(maxsize=64)
def _datei(pfad, stand):
    with open(pfad, encoding="utf-8") as f:
        return uebersetzt(os.path.basename(pfad), f.read()).encode("utf-8")


def datei(pfad, deutsch):
    """Inhalt einer Datei aus web/ in der Sprache der Ausgabe."""
    if deutsch:
        with open(pfad, "rb") as f:
            return f.read()
    return _datei(pfad, os.stat(pfad).st_mtime_ns)


def texte(namen_und_texte):
    """Bestandsaufnahme: {schlüssel: [(datei, kontext)]} aller Textstücke, die der Übersetzer nachschlagen würde."""
    aus = {}
    for name, text in namen_und_texte:
        def hole(schl, kontext, name=name):
            aus.setdefault(schl, []).append((name, kontext))
        u = Uebersetzer(hole)
        u.html(text) if name.endswith(".html") else u.js(text)
    return aus
