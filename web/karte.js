"use strict";
// Ansicht „Karte“ (31.12., Nutzerwunsch): Weltkarte mit neun Darstellungen und Zeitraffer der Grenzen. Daten: /api/karte (eu5ratgeber/karte.py),
// Kartenbild: /api/karte/bild, zerlegt in karte_bild.js. Gezeichnet wird mit WebGL2: ein Feld mit der Orts-ID je Bildpunkt, dazu Farbe und
// Gruppe (Land, Markt) je Ort. Zeitraffer und Wechsel der Darstellung tauschen nur diese kleinen Tabellen aus, das Feld bleibt stehen.
const KT = { el: null, d: null, pid: null, karte: null, art: store.get("rg_karte") || "laender", x: 0, y: 0, tpp: 8, wahl: 0, maus: 0, zeit: null,
             welt: false, lauf: null, tempo: 1, gl: null, empf: [], empfWahl: null };
const KT_ARTEN = {
  laender: { t: "Länder", liste: "Größte Länder" },
  empfehlungen: { t: "Empfehlungen", info: "Die Empfehlungen des Ratgebers an ihrem Ort: Baustellen, Ziele, Gegner, Krankheiten" },
  kontrolle: { t: "Kontrolle", zahl: v => pct(v, 0), feld: "kontrolle" },
  entwicklung: { t: "Entwicklung", zahl: v => fmt(v, 1), feld: "entwicklung" },
  einwohner: { t: "Einwohner", zahl: v => fmt(v, 1) + " Tsd.", feld: "einwohner" },
  luecke: { t: "Steuerlücke", zahl: v => fmt(v, 2), info: "Mögliche Steuer minus eingenommene Steuer je Ort: hier geht durch fehlende Kontrolle am meisten verloren." },
  wohlstand: { t: "Wohlstand", zahl: v => fmt(v, 2), feld: "wohlstand" },
  maerkte: { t: "Märkte", feld: "markt", gruppe: "maerkte", liste: "Größte Märkte" },
  religion: { t: "Religion", feld: "religion", gruppe: "religionen", liste: "Verbreitetste Religionen" },
  kultur: { t: "Kultur", feld: "kultur", gruppe: "kulturen", liste: "Verbreitetste Kulturen" },
};
// Farbleiter in einem Ton, wenig -> viel. Orange, weil Blau das Wasser ist; dunkel und hell je eigene Stufen.
const KT_LEITER = { hell: ["#fdeed9", "#f7cf9a", "#eda95a", "#d67f2a", "#a9571a", "#6f330f"],
                    dunkel: ["#3a2413", "#6b3c17", "#a05c1f", "#d0843a", "#f0b573", "#fde3bd"] };
const KT_GRUND = { hell: { wasser: "#c3d3e1", leer: "#dcdad4", berg: "#b9b6ae", ohne: "#cfccc4" },
                   dunkel: { wasser: "#1f2f3f", leer: "#4a4d52", berg: "#33363a", ohne: "#3d4045" } };
// Empfehlungen: Farben nach Wichtigkeit; unser Land hell abgesetzt, alles andere zurückhaltend
const KT_EMPF = { hell: { hoch: "#c2362b", mittel: "#e08a1e", niedrig: "#4a78b5", wir: "#f3ead8", land: "#dcdad4" },
                  dunkel: { hoch: "#ff6b5e", mittel: "#f0a63c", niedrig: "#7aa7e0", wir: "#5e5648", land: "#3d4045" } };
const ktDunkel = () => matchMedia("(prefers-color-scheme: dark)").matches;
const ktRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// ---------------------------------------------------------------- Rechnen (ohne Seite prüfbar, tests/karte_probe.js)
const ktDatum = z => `${Math.floor(z / 372)}.${Math.floor(z % 372 / 31) + 1}.${z % 31 + 1}`;      // Gegenstück zu karte.tag_zahl

// Besitzer je Orts-ID (Stelle 0 frei) zum Zeitpunkt zeit; merkt sich, wie weit die Wechsel schon angewendet sind
function ktBesitzer(d, zeit) {
  if (zeit === null || !d.verlauf.length) return (d._jetzt ??= [0, ...d.orte.besitzer.map(b => b || 0)]);
  let s = d._zeit;
  if (!s || zeit < s.zeit) s = d._zeit = { zeit, i: 0, b: new Array(d.namen.length + 1).fill(0) };
  while (s.i < d.verlauf.length && d.verlauf[s.i][0] <= zeit) { const [, ort, wer] = d.verlauf[s.i++]; s.b[ort] = wer; }
  s.zeit = zeit;
  return s.b;
}

function ktWert(d, art, id) {
  if (art === "luecke") {
    const m = d.orte.moeglich[id - 1];
    return typeof m === "number" ? Math.max(0, m - (d.orte.steuer[id - 1] || 0)) : null;
  }
  return d.orte[KT_ARTEN[art].feld][id - 1];
}

// Oberes Ende der Farbleiter: 98 von 100 Orten liegen darunter, einzelne Ausreißer färben sonst alles andere gleich
function ktGrenze(d, art) {
  const v = [];
  for (let i = 1; i <= d.namen.length; i++) { const w = d.orte.besitzer[i - 1] ? ktWert(d, art, i) : null; if (typeof w === "number") v.push(w); }
  v.sort((a, b) => a - b);
  const max = v[v.length - 1] || 1, g = v[Math.ceil((v.length - 1) * 0.98)] || max;
  (d._offen ??= {})[art] = g < max;                             // Legende: „und mehr“ nur, wenn Orte darüber liegen
  return g;
}

// Rangliste neben der Karte: [{name, wert, farbe, orte: [IDs], id}]
function ktRang(d, art, besitzer, nurWir, n = 15) {
  const A = KT_ARTEN[art];
  if (A.zahl) {
    const r = [];
    for (let i = 1; i <= d.namen.length; i++) {
      const b = d.orte.besitzer[i - 1], w = ktWert(d, art, i);
      if (b && typeof w === "number" && (!nurWir || b === d.wir)) r.push({ id: i, name: d.namen[i - 1], land: d.laender[b]?.[1], wert: w, orte: [i] });
    }
    return r.sort((a, b) => b.wert - a.wert).slice(0, n);
  }
  const g = new Map(), quelle = art === "laender" ? d.laender : d[A.gruppe];
  for (let i = 1; i <= d.namen.length; i++) {
    if (d.arten[i - 1]) continue;
    const k = art === "laender" ? besitzer[i] || null : d.orte[A.feld][i - 1];
    if (k === null || k === undefined || (nurWir && art !== "laender" && d.orte.besitzer[i - 1] !== d.wir)) continue;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(i);
  }
  const alle = [...g].map(([k, orte]) => {
    const q = quelle[k] || [];
    return { schluessel: k, name: (art === "laender" ? q[1] : q[0]) || "?", farbe: art === "laender" ? q[2] : q[1], wert: orte.length, orte };
  }).sort((a, b) => b.wert - a.wert);
  const top = alle.slice(0, n), wir = art === "laender" && alle.findIndex(x => x.schluessel === d.wir);
  if (wir >= n) top.push({ ...alle[wir], platz: wir + 1 });
  return top;
}

// Empfehlungen (schon gefiltert und gereiht, app.js empfListe) auf Orte der Karte legen: r.karte nennt Orts-IDs, Länderkürzel oder Märkte
// (empfehlungen.py _wo). -> [{nr, r, orte: gefärbte Orte, neben: nur blass, nadeln: Orte mit Nummer}], ohne Stelle auf der Karte nicht dabei
function ktEmpf(d, liste, mitte) {
  const aus = [];
  for (const r of liste) {
    const k = r.karte || {}, da = i => i > 0 && i <= d.namen.length;
    let orte = (k.orte || []).filter(da), neben = [];
    if (k.haupt) { neben = orte.slice(1); orte = orte.slice(0, 1); }
    for (const m of k.maerkte || []) if (da(d.maerkte[m]?.[2])) orte.push(d.maerkte[m][2]);
    const land = new Set(Object.entries(d.laender).filter(([, l]) => (k.laender || []).includes(l[0])).map(([i]) => Number(i)));
    if (land.size) d.orte.besitzer.forEach((b, i) => { if (land.has(b)) orte.push(i + 1); });
    if (!orte.length) continue;
    aus.push({ nr: aus.length + 1, r, orte, neben, nadeln: orte.length <= 8 && !land.size ? orte : [ktMitte(orte, mitte)] });
  }
  return aus;
}
// Der Ort, der der Mitte (Median) einer Gruppe am nächsten liegt
function ktMitte(orte, mitte) {
  const med = k => orte.map(i => mitte[2 * i + k]).sort((a, b) => a - b)[orte.length >> 1], x = med(0), y = med(1);
  const ab = i => (mitte[2 * i] - x) ** 2 + (mitte[2 * i + 1] - y) ** 2;
  return orte.reduce((a, b) => ab(b) < ab(a) ? b : a);
}

// Ort -> Farbe in der Darstellung Empfehlungen; ist eine ausgewählt, treten die übrigen zurück
function ktEmpfFarben(liste, wahl, farben) {
  const aus = new Map(), rang = { hoch: 0, mittel: 1, niedrig: 2 };
  const reihe = [...liste].sort((a, b) => (b.r.id === wahl) - (a.r.id === wahl) || (rang[a.r.prio] ?? 3) - (rang[b.r.prio] ?? 3));
  const setze = (i, c, kraft) => { if (!aus.has(i)) aus.set(i, [c, kraft]); };
  for (const x of reihe) x.orte.forEach(i => setze(i, farben[x.r.prio] || farben.niedrig, !wahl || x.r.id === wahl ? 1 : 0.35));
  for (const x of reihe) if (!wahl || x.r.id === wahl) x.neben.forEach(i => setze(i, farben[x.r.prio] || farben.niedrig, 0.4));
  return aus;
}

// Farbe (RGBA, A = 255 für unser Land) und Gruppe (Grenzen) je Ort
function ktTabellen(d, art, zeit, dunkel, farbe, gruppe) {
  const A = KT_ARTEN[art], G = Object.fromEntries(Object.entries(KT_GRUND[dunkel ? "dunkel" : "hell"]).map(([k, v]) => [k, ktRgb(v)]));
  const leiter = KT_LEITER[dunkel ? "dunkel" : "hell"].map(ktRgb), max = A.zahl ? (d._max ??= {})[art] ??= ktGrenze(d, art) : 0;
  const besitzer = ktBesitzer(d, art === "laender" ? zeit : null), nr = (d._nr ??= new Map(Object.keys(d.laender).map((k, i) => [Number(k), i + 1])));
  const E = art === "empfehlungen" ? Object.fromEntries(Object.entries(KT_EMPF[dunkel ? "dunkel" : "hell"]).map(([k, v]) => [k, ktRgb(v)])) : null;
  const marken = E && ktEmpfFarben(KT.empf, KT.empfWahl, E);
  for (let i = 1; i <= d.namen.length; i++) {
    const o = i - 1, b = besitzer[i], kind = d.arten[o];
    let c = kind === 1 || kind === 2 ? G.wasser : kind ? G.berg : G.leer;
    if (kind === 1 || kind === 2) { /* Wasser bleibt Wasser */ } else if (art === "laender") c = (b && d.laender[b]?.[2]) || c;
    else if (E) {
      const grund = !b ? c : b === d.wir ? E.wir : E.land, m = marken.get(i);
      c = m ? grund.map((v, j) => Math.round(v + (m[0][j] - v) * m[1])) : grund;
    } else if (A.zahl) {
      const w = b ? ktWert(d, art, i) : null;
      if (typeof w === "number") {
        const p = Math.min(1, Math.max(0, w / max)) * (leiter.length - 1), k = Math.min(leiter.length - 2, Math.floor(p));
        c = leiter[k].map((v, j) => Math.round(v + (leiter[k + 1][j] - v) * (p - k)));
      } else if (b) c = G.ohne;
    } else if (!kind) c = d[A.gruppe][d.orte[A.feld][o]]?.[1] || c;
    farbe.set(c, i * 4);
    farbe[i * 4 + 3] = b && b === d.wir ? 255 : 0;
    gruppe[i] = art === "maerkte" ? (kind || d.orte.markt[o] === null ? 0 : d.orte.markt[o] + 1) : nr.get(b) || 0;
  }
}

// ---------------------------------------------------------------- Zeichnen
const KT_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const KT_FS = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D uIds, uGruppe; uniform sampler2D uFarbe;
uniform vec2 uEcke, uBild; uniform float uTpp, uPx; uniform uint uWahl, uMaus; uniform vec3 uRand;
out vec4 aus;
uint punkt(ivec2 q) {
  ivec2 g = textureSize(uIds, 0);
  if (q.y < 0 || q.y >= g.y) return 0u;
  q.x = ((q.x % g.x) + g.x) % g.x;
  return texelFetch(uIds, q, 0).r;
}
// Nah heran: die vier nächsten Kartenpunkte stimmen nach Abstand ab, das rundet die Treppen der Grenzen ab
uint ort(vec2 p) {
  if (uTpp >= 1.0) return punkt(ivec2(floor(p)));
  vec2 h = p - 0.5, f = fract(h); ivec2 q = ivec2(floor(h));
  uint n[4] = uint[4](punkt(q), punkt(q + ivec2(1, 0)), punkt(q + ivec2(0, 1)), punkt(q + ivec2(1, 1)));
  float g[4] = float[4]((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  uint best = n[0]; float max = -1.0;
  for (int i = 0; i < 4; i++) { float s = 0.0; for (int j = 0; j < 4; j++) if (n[j] == n[i]) s += g[j]; if (s > max) { max = s; best = n[i]; } }
  return best;
}
ivec2 st(uint i) { return ivec2(int(i & 255u), int(i >> 8)); }
uint gruppe(uint i) { return texelFetch(uGruppe, st(i), 0).r; }
void main() {
  vec2 p = uEcke + vec2(gl_FragCoord.x, uBild.y - gl_FragCoord.y) * uTpp;
  uint o = ort(p);
  vec4 f = texelFetch(uFarbe, st(o), 0);
  vec3 c = f.rgb;
  if (uTpp > 1.0) {
    c = vec3(0.0);
    for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) c += texelFetch(uFarbe, st(ort(p + (vec2(x, y) - 1.0) * uTpp / 3.0)), 0).rgb;
    c /= 9.0;
  }
  float r = uTpp * uPx;
  uint gr = gruppe(o); bool land = false, wir = false, orte = false, wahl = false;
  for (int k = 0; k < 4; k++) {
    vec2 v = k == 0 ? vec2(1, 0) : k == 1 ? vec2(-1, 0) : k == 2 ? vec2(0, 1) : vec2(0, -1);
    uint n = ort(p + v * r), n2 = ort(p + v * r * 2.0);
    if (n != o) { orte = true; if (gruppe(n) != gr) land = true; }
    if (f.a > 0.5 && texelFetch(uFarbe, st(n2), 0).a < 0.5) wir = true;
    if (o == uWahl && n2 != o) wahl = true;
  }
  if (orte && uTpp < 0.7) c = mix(c, vec3(0.0), 0.22);
  if (land) c = mix(c, vec3(0.0), uTpp > 3.0 ? 0.38 : 0.62);
  if (o == uMaus && o != 0u) c = mix(c, vec3(1.0), 0.18);
  if (wir) c = uRand;
  if (wahl) c = vec3(1.0);
  aus = vec4(c, 1.0);
}`;

function ktGl() {
  const cv = $("#kt-bild"), gl = cv.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error("Dieser Browser kann die Karte nicht zeichnen (WebGL 2 fehlt oder ist abgeschaltet).");
  const { ids, w, h } = KT.karte;
  if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < w) throw new Error("Die Grafikkarte ist zu klein für die Karte.");
  (KT.texturen || []).forEach(t => gl.deleteTexture(t));         // andere Ortsliste (Spielversion): das alte Feld (64 MB) freigeben
  KT.texturen = [];
  const pr = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, KT_VS], [gl.FRAGMENT_SHADER, KT_FS]]) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error("Karte: " + gl.getShaderInfoLog(sh));
    gl.attachShader(pr, sh);
  }
  gl.linkProgram(pr); gl.useProgram(pr);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const tex = einheit => {
    gl.activeTexture(gl.TEXTURE0 + einheit); gl.bindTexture(gl.TEXTURE_2D, KT.texturen[einheit] = gl.createTexture());
    for (const [k, v] of [["MIN_FILTER", "NEAREST"], ["MAG_FILTER", "NEAREST"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]])
      gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + k], gl[v]);
  };
  tex(0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, w, h, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, ids);
  tex(1); tex(2);
  const u = Object.fromEntries(["uIds", "uFarbe", "uGruppe", "uEcke", "uBild", "uTpp", "uPx", "uWahl", "uMaus", "uRand"].map(n => [n, gl.getUniformLocation(pr, n)]));
  gl.uniform1i(u.uIds, 0); gl.uniform1i(u.uFarbe, 1); gl.uniform1i(u.uGruppe, 2);
  const zeilen = Math.ceil((KT.d.namen.length + 1) / 256);
  KT.gl = { gl, u, zeilen, farbe: new Uint8Array(zeilen * 1024), gruppe: new Uint16Array(zeilen * 256) };
}

function ktFaerben() {
  if (!KT.gl || !KT.d) return;
  const { gl, zeilen, farbe, gruppe } = KT.gl;
  farbe.set(ktRgb(KT_GRUND[ktDunkel() ? "dunkel" : "hell"].wasser), 0);
  ktTabellen(KT.d, KT.art, KT.zeit, ktDunkel(), farbe, gruppe);
  gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, zeilen, 0, gl.RGBA, gl.UNSIGNED_BYTE, farbe);
  gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, 256, zeilen, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, gruppe);
  ktZeichnen();
}

function ktZeichnen() {
  if (!KT.gl || !KT.d || KT.rahmen) return;
  KT.rahmen = requestAnimationFrame(() => { KT.rahmen = 0; if (KT.gl && KT.d) ktBild(); });
}

function ktBild() {
  const { gl, u } = KT.gl, cv = gl.canvas, dpr = devicePixelRatio || 1, b = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (!b || !h) return;
  if (cv.width !== b || cv.height !== h) { cv.width = b; cv.height = h; }
  ktBegrenzen();
  gl.viewport(0, 0, b, h);
  gl.uniform2f(u.uEcke, KT.x - cv.clientWidth / 2 * KT.tpp, KT.y - cv.clientHeight / 2 * KT.tpp);
  gl.uniform2f(u.uBild, b, h);
  gl.uniform1f(u.uTpp, KT.tpp / dpr); gl.uniform1f(u.uPx, Math.max(1, dpr * 0.75));
  gl.uniform1ui(u.uWahl, KT.wahl); gl.uniform1ui(u.uMaus, KT.maus);
  gl.uniform3fv(u.uRand, ktDunkel() ? [1, 1, 1] : [0.08, 0.08, 0.08]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  ktNadeln();
}

// Nummern der Empfehlungen über der Karte. Liegen Nadeln enger als 26 Punkte, steht eine für alle: die wichtigste Nummer und wie viele noch.
function ktNadeln() {
  const el = $("#kt-nadeln"), cv = $("#kt-bild"), { mitte, w } = KT.karte, da = [];
  if (KT.art !== "empfehlungen") { if (el.firstChild) el.innerHTML = ""; return; }
  const reihe = [...KT.empf].sort((a, b) => (b.r.id === KT.empfWahl) - (a.r.id === KT.empfWahl));
  for (const x of reihe) for (const ort of x.nadeln) {
    if (!mitte[2 * ort]) continue;
    const px = ((mitte[2 * ort] - KT.x + w * 1.5) % w - w / 2) / KT.tpp + cv.clientWidth / 2, py = (mitte[2 * ort + 1] - KT.y) / KT.tpp + cv.clientHeight / 2;
    if (px < 0 || py < 0 || px > cv.clientWidth || py > cv.clientHeight) continue;
    const nah = da.find(n => Math.hypot(n.px - px, n.py - py) < 26);
    if (nah) nah.alle.add(x); else da.push({ px, py, x, alle: new Set([x]) });
  }
  el.innerHTML = da.map(n => `<button data-empf="${n.x.nr - 1}" class="${esc(n.x.r.prio)}${n.x.r.id === KT.empfWahl ? " on" : ""}" style="left:${Math.round(n.px)}px;top:${Math.round(n.py)}px"
    title="${esc([...n.alle].map(x => `${x.nr}. ${x.r.titel}`).join("\n"))}">${n.x.nr}${n.alle.size > 1 ? `<small>+${n.alle.size - 1}</small>` : ""}</button>`).join("");
}

// Empfehlungen neu auf die Karte legen: neue Daten, andere Partie oder anderer Schwerpunkt
function ktEmpfNeu() {
  const da = KT.d && KT.karte && KT.daten?.meta.partie_id === KT.pid, liste = da ? empfListe(KT.daten) : [];
  KT.empf = da ? ktEmpf(KT.d, liste, KT.karte.mitte) : [];
  KT.empfOhne = liste.length - KT.empf.length;
  if (!KT.empf.some(x => x.r.id === KT.empfWahl)) KT.empfWahl = null;
  if (KT.art === "empfehlungen" && KT.gl) { ktFaerben(); ktTabelle(); }
}
function ktEmpfWaehle(x) {
  if (!x) return;
  KT.empfWahl = x.r.id;
  if (x.orte.length === 1) KT.wahl = x.orte[0];
  ktDetail(); ktFaerben(); ktTabelle();
  ktZeige(x.orte);
  if (x.orte.length === 1) { KT.tpp = Math.max(KT.tpp, 0.5); ktZeichnen(); }
  const l = $("#kt-liste"), z = l.querySelector(".kt-empf.on");     // nur die Liste rollen, nicht die Seite
  if (z) l.scrollTop += z.getBoundingClientRect().top - l.getBoundingClientRect().top - 40;
}
// Verweis „Auf der Karte zeigen“ in der Kachel Empfehlungen (#karte/empf/<id>): wartet, bis die Karte da ist
function ktEmpfZiel() {
  if (!KT.empfZiel || !KT.d || !KT.gl) return;
  const x = KT.empf.find(y => y.r.id === KT.empfZiel);
  KT.empfZiel = null;
  ktSetzeArt("empfehlungen");
  ktEmpfWaehle(x);
}
const ktEmpfText = (x, i) => `<div class="kt-empf ${esc(x.r.prio)}${x.r.id === KT.empfWahl ? " on" : ""}"><button data-empf="${i}" title="Auf der Karte zeigen"><b>${x.nr}</b> ${esc(x.r.titel)}</button>
  ${x.r.id === KT.empfWahl ? `<p>${esc(x.r.handlung)}</p>${x.r.kachel ? `<p><a href="#" data-kachel="empfehlungen">Begründung in der Kachel Empfehlungen</a></p>` : ""}` : ""}</div>`;

// KT.x/y = Kartenpunkt in der Bildmitte, KT.tpp = Kartenpunkte je Bildschirmpunkt. Die Karte läuft waagerecht um die Welt.
function ktBegrenzen() {
  const cv = $("#kt-bild"), { w, h } = KT.karte;
  KT.tpp = Math.min(Math.max(KT.tpp, 0.06), Math.min(w / cv.clientWidth, h / cv.clientHeight));
  const halb = cv.clientHeight / 2 * KT.tpp;
  KT.y = Math.min(Math.max(KT.y, halb), h - halb);
  KT.x = ((KT.x % w) + w) % w;
}

function ktOrtBei(e) {
  const cv = $("#kt-bild"), r = cv.getBoundingClientRect(), { ids, w, h } = KT.karte;
  const x = Math.floor(KT.x + (e.clientX - r.left - r.width / 2) * KT.tpp), y = Math.floor(KT.y + (e.clientY - r.top - r.height / 2) * KT.tpp);
  return y < 0 || y >= h ? 0 : ids[y * w + ((x % w) + w) % w];
}

function ktZoom(f, e) {
  const r = $("#kt-bild").getBoundingClientRect(), dx = e ? e.clientX - r.left - r.width / 2 : 0, dy = e ? e.clientY - r.top - r.height / 2 : 0;
  const alt = KT.tpp;
  KT.tpp *= f; ktBegrenzen();
  KT.x += dx * (alt - KT.tpp); KT.y += dy * (alt - KT.tpp);
  ktZeichnen();
}

// Ausschnitt auf Orte legen; die äußersten 2 % bleiben außer Acht (Kolonien am anderen Ende der Welt)
function ktZeige(orte) {
  const { mitte, rahmen } = KT.karte, da = orte.filter(i => mitte[2 * i]), cv = $("#kt-bild");
  if (!da.length) return;
  KT.spaeter = cv.clientWidth ? null : orte;                    // Ansicht gerade nicht zu sehen: nachholen, wenn sie wieder aufgeht
  if (KT.spaeter) return;
  const rand = (k, ende) => { const v = da.map(i => rahmen[4 * i + k]).sort((a, b) => a - b); return v[Math.round((v.length - 1) * (ende ? 0.98 : 0.02))]; };
  const x0 = rand(0), y0 = rand(1), x1 = rand(2, 1), y1 = rand(3, 1);
  KT.x = (x0 + x1) / 2; KT.y = (y0 + y1) / 2;
  KT.tpp = Math.max(1.6 * (x1 - x0) / cv.clientWidth, 1.6 * (y1 - y0) / cv.clientHeight, 0.25);
  ktZeichnen();
}

// ---------------------------------------------------------------- Seite
const ktSchritt = f => f ? `<i class="kt-f" style="background:rgb(${f.join(",")})"></i>` : "";
const ktLand = b => b && KT.d.laender[b] ? `${ktSchritt(KT.d.laender[b][2])}${esc(KT.d.laender[b][1])}` : "ohne Besitzer";
const ktArtName = ["", "See", "Binnensee", "Gebirge (unpassierbar)", "nicht besitzbar"];

function ktTabelle() {
  const el = $("#kt-liste"), d = KT.d, A = KT_ARTEN[KT.art];
  if (!el || !d) return;
  if (KT.art === "empfehlungen") {
    el.innerHTML = `<h3>Empfehlungen auf der Karte</h3>${KT.empf.map(ktEmpfText).join("") || `<p class="hint">${KT.laedt ? "Wird geladen …" : "Zurzeit gibt es keine Empfehlung mit einem Ort."}</p>`}
      ${KT.empfOhne ? `<p class="hint">${KT.empfOhne === 1 ? "Eine weitere Empfehlung hat" : `${KT.empfOhne} weitere Empfehlungen haben`} keinen Ort. <a href="#" data-kachel="empfehlungen">Alle Empfehlungen</a></p>` : ""}`;
    return;
  }
  const nurWir = !KT.welt && KT.art !== "laender", r = KT.rang = ktRang(d, KT.art, ktBesitzer(d, KT.art === "laender" ? KT.zeit : null), nurWir);
  const kopf = A.zahl ? `Höchste Werte: ${A.t}` : A.liste;
  el.innerHTML = `<h3>${esc(kopf)}</h3>
    ${KT.art === "laender" ? "" : `<div class="tabs kt-wer"><button data-welt="" class="${nurWir ? "on" : ""}">Unser Land</button><button data-welt="1" class="${nurWir ? "" : "on"}">Welt</button></div>`}
    ${r.length ? `<table>${r.map((x, i) => `<tr data-rang="${i}" tabindex="0" title="Auf der Karte zeigen"><td>${x.platz || i + 1}. ${ktSchritt(x.farbe)}${esc(x.name)}${!nurWir && x.land ? ` <span class="hint">${esc(x.land)}</span>` : ""}</td>
      <td>${A.zahl ? A.zahl(x.wert) : `${nf(0).format(x.wert)}&nbsp;Orte`}</td></tr>`).join("")}</table>` : `<p class="hint">Keine Werte.</p>`}`;
}

function ktLegende() {
  const el = $("#kt-legende"), A = KT_ARTEN[KT.art];
  if (!el || !KT.d) return;
  const l = KT_LEITER[ktDunkel() ? "dunkel" : "hell"];
  el.hidden = !A.zahl && KT.art !== "empfehlungen";
  if (KT.art === "empfehlungen") {
    const F = KT_EMPF[ktDunkel() ? "dunkel" : "hell"];
    el.innerHTML = Object.entries(EMPF_PRIO).map(([k, t]) => `<span class="kt-l">${ktSchritt(ktRgb(F[k]))}${esc(t)}</span>`).join(" ") + `<div class="hint">Blass: die nächstbesten Orte derselben Empfehlung.</div>`;
  }
  if (A.zahl) el.innerHTML = `<b>${esc(A.t)}</b> <span>0</span><i style="background:linear-gradient(90deg,${l.join(",")})"></i><span>${A.zahl(KT.d._max[KT.art])}${KT.d._offen[KT.art] ? " und mehr" : ""}</span>${A.info ? `<div class="hint">${esc(A.info)}</div>` : ""}`;
}

function ktDetail() {
  const el = $("#kt-ort"), d = KT.d, i = KT.wahl;
  if (!el) return;
  if (!d || !i) { el.innerHTML = `<p class="hint">Ein Klick auf einen Ort zeigt seine Werte. Mausrad: Zoom, Ziehen: verschieben.</p>`; return; }
  const o = i - 1, w = k => d.orte[k][o], art = d.arten[o], b = w("besitzer"), g = (k, id) => id === null || id === undefined ? null : d[k][id]?.[0];
  const zeilen = art ? [["Art", ktArtName[art]]] : [
    ["Land", ktLand(b), 1], w("besetzt") && w("besetzt") !== b ? ["Besetzt durch", ktLand(w("besetzt")), 1] : null, ["Markt", g("maerkte", w("markt"))], ["Religion", g("religionen", w("religion"))],
    ["Kultur", g("kulturen", w("kultur"))], ["Rohstoff", w("rohstoff") && d.rohstoffe[w("rohstoff")]],
    ...["einwohner", "kontrolle", "entwicklung", "wohlstand"].map(k => [KT_ARTEN[k].t, typeof w(k) === "number" ? KT_ARTEN[k].zahl(w(k)) : null]),
    b ? ["Steuer (möglich)", `${fmt(w("steuer") ?? 0, 2)} (${fmt(w("moeglich"), 2)})`] : null];
  const wechsel = d.verlauf.filter(v => v[1] === i), empf = KT.empf.map((x, j) => [x, j]).filter(([x]) => x.orte.includes(i));
  el.innerHTML = `<h3>${esc(d.namen[o])}</h3><table>${zeilen.filter(z => z && z[1]).map(([k, v, html]) => `<tr><td>${esc(k)}</td><td>${html ? v : esc(v)}</td></tr>`).join("")}</table>
    ${empf.length ? `<h3>Empfehlungen hier</h3>${empf.map(([x, j]) => `<p><a href="#" data-empf="${j}">${esc(x.r.titel)}</a></p>`).join("")}` : ""}
    ${wechsel.length > 1 ? `<h3>Besitzer</h3><table>${wechsel.map(([z, , wer]) => `<tr><td>${ktDatum(z)}</td><td>${ktLand(wer)}</td></tr>`).join("")}</table>` : ""}
    ${b && b === d.wir ? `<p><a href="#" data-kachel="ort_${i}">Kachel im Ratgeber öffnen</a></p>` : ""}`;
}

function ktZeitLeiste() {
  const el = $("#kt-zeit"), v = KT.d.verlauf;
  if (!v.length) { el.innerHTML = `<span class="hint">Kein Zeitraffer: Spielstände vor Version 1.4 enthalten keinen Verlauf der Besitzer.</span>`; return; }
  KT.von = v[0][0]; KT.bis = ktZahl(KT.d.datum);
  el.innerHTML = `<button id="kt-spiel" class="primary" title="Grenzen seit Spielbeginn abspielen">▶ Abspielen</button>
    <select id="kt-tempo" title="Geschwindigkeit">${[["0.5", ue("langsam")], ["1", ue("normal")], ["3", ue("schnell")]].map(([k, t]) => `<option value="${k}"${Number(k) === KT.tempo ? " selected" : ""}>${t}</option>`).join("")}</select>
    <input type="range" id="kt-regler" aria-label="Datum" min="${KT.von}" max="${KT.bis}" step="1" value="${KT.zeit ?? KT.bis}">
    <b id="kt-datum"></b><span class="hint" id="kt-wechsel"></span>`;
  ktZeitText();
}
const ktZahl = s => { const [j, m, t] = s.split(".").map(Number); return (j * 12 + m - 1) * 31 + t - 1; };

function ktZeitText() {
  if (!$("#kt-datum") || !KT.d.verlauf.length) return;
  const z = KT.zeit ?? KT.bis;
  ktBesitzer(KT.d, z);
  $("#kt-datum").textContent = ktDatum(Math.floor(z));
  $("#kt-wechsel").textContent = `${nf(0).format(KT.d._zeit.i - (KT.d._start ??= KT.d.verlauf.filter(v => v[0] === KT.von).length))} Besitzwechsel`;
  $("#kt-regler").value = z;
}

function ktSetzeZeit(z) {
  KT.zeit = z >= KT.bis ? null : Math.max(z, KT.von);
  if (KT.art !== "laender") return ktSetzeArt("laender", true);
  ktFaerben(); ktZeitText();
  const jetzt = performance.now();                              // Rangliste beim Abspielen höchstens viermal je Sekunde
  if (!KT.lauf || jetzt - (KT.listeUm || 0) > 250) { KT.listeUm = jetzt; ktTabelle(); }
}

function ktSpielen(an) {
  if (KT.lauf) cancelAnimationFrame(KT.lauf.id);
  KT.lauf = null;
  if (an) {
    const lauf = KT.lauf = { zeit: KT.zeit ?? KT.von, um: performance.now() };
    const takt = jetzt => {
      if (KT.lauf !== lauf) return;
      if (aktuelleAnsicht()?.id !== "karte") return ktSpielen(false);
      lauf.zeit += Math.min(jetzt - lauf.um, 200) / 25000 * KT.tempo * (KT.bis - KT.von);      // ganze Partie in 25 s
      lauf.um = jetzt;
      if (lauf.zeit >= KT.bis) { ktSpielen(false); ktSetzeZeit(KT.bis); return; }
      ktSetzeZeit(Math.floor(lauf.zeit));
      lauf.id = requestAnimationFrame(takt);
    };
    lauf.id = requestAnimationFrame(takt);
  }
  const k = $("#kt-spiel");
  if (k) k.textContent = an ? "❚❚ Anhalten" : "▶ Abspielen";
  if (!an) ktTabelle();
}

function ktSetzeArt(a, zeitBleibt) {
  KT.art = KT_ARTEN[a] ? a : "laender";
  store.set("rg_karte", KT.art);
  if (!zeitBleibt) { if (KT.lauf) ktSpielen(false); KT.zeit = null; }
  document.querySelectorAll("#kt-arten button").forEach(b => b.classList.toggle("on", b.dataset.art === KT.art));
  if (!KT.d || !KT.gl) return;                                  // Karte lädt noch: Auswahl gilt, sobald sie da ist
  ktFaerben(); ktLegende(); ktTabelle(); ktZeitText();
}

function ktMeldung(t, fehler) {
  const el = $("#kt-meldung");
  el.hidden = !t; el.textContent = t || ""; el.classList.toggle("neg", !!fehler);
}

function ktZerlegen(farben) {
  return new Promise((ja, nein) => {
    const w = new Worker("/karte_bild.js");
    w.onmessage = e => {
      if (e.data.anteil !== undefined) return ktMeldung(`Kartenbild wird gelesen … ${Math.round(e.data.anteil * 100)} %`);
      w.terminate();
      if (e.data.karte) ja(e.data.karte); else nein(new Error(e.data.fehler));
    };
    w.onerror = e => { w.terminate(); nein(new Error(e.message || "Kartenbild nicht lesbar")); };
    w.postMessage(farben);
  });
}

async function ktLaden(pid) {
  if (KT.laedt === pid) return;
  KT.laedt = pid; KT.fehlt = null;
  const neu = KT.pid !== pid;
  try {
    if (KT.lauf) ktSpielen(false);
    ktMeldung("Karte wird geladen … Beim ersten Mal wird dafür der Spielstand gelesen, das dauert einige Sekunden.");
    const r = await fetch("/api/karte?partie=" + encodeURIComponent(pid)), d = await r.json();
    if (KT.laedt !== pid) return;                               // inzwischen andere Partie gewählt
    if (!r.ok) throw new Error(d.fehler);
    const farben = d.farben.join();
    if (KT.farben !== farben) {
      const karte = await ktZerlegen(d.farben);
      if (KT.laedt !== pid) return;
      Object.assign(KT, { karte, farben, gl: null });
    }
    Object.assign(KT, { d, pid, zeit: null, wahl: neu ? 0 : KT.wahl });
    if (!KT.gl) ktGl();
    ktEmpfNeu();
    $("#kt-bild").style.visibility = "";
    ktSetzeArt(KT.art); ktZeitLeiste(); ktDetail(); ktMeldung("");
    if (neu) { const wir = ktUnsere(); if (wir.length) ktZeige(wir); else ktWelt(); }
    ktEmpfZiel();
  } catch (e) {
    if (KT.laedt === pid) { ktLeeren(); KT.fehlt = pid + KT.sollDatum; ktMeldung(e.message, true); }
  } finally { if (KT.laedt === pid) KT.laedt = null; }
}
// Ohne Karte zu dieser Partie: nichts stehen lassen, was zur vorigen gehört
function ktLeeren() {
  Object.assign(KT, { pid: null, d: null, wahl: 0, maus: 0, zeit: null, spaeter: null, empf: [], empfWahl: null, empfZiel: null });
  $("#kt-nadeln").innerHTML = "";
  $("#kt-bild").style.visibility = "hidden";
  for (const x of ["#kt-liste", "#kt-zeit"]) $(x).innerHTML = "";
  $("#kt-legende").hidden = $("#kt-tipp").hidden = true;
  ktDetail();
}
const ktUnsere = () => KT.d.orte.besitzer.flatMap((b, i) => b && b === KT.d.wir ? [i + 1] : []);
const ktWelt = () => { Object.assign(KT, { x: KT.karte.w / 2, y: KT.karte.h / 2, tpp: 99 }); ktZeichnen(); };

// app.js ruft das nach jedem Laden der Daten: andere Partie oder neuer Spielstand -> Karte neu, wenn sie gerade offen ist
function karteNeu(d) {
  KT.soll = d.meta.partie_id; KT.sollDatum = d.meta.datum; KT.daten = d;
  if (aktuelleAnsicht()?.id === "karte" && KT.el) { ktPruefen(); ktEmpfNeu(); }
}
function ktPruefen() {
  const pid = KT.soll || $("#partie").value;
  if (!pid) return ktMeldung("Noch keine Partie eingelesen.");
  if (KT.laedt && KT.laedt !== pid) { KT.laedt = null; ktMeldung(""); }        // zurück zur vorigen Partie, während die andere noch lädt
  if (KT.pid !== pid) { if (KT.fehlt !== pid + KT.sollDatum) ktLaden(pid); }        // fehlt sie, erst beim nächsten Spielstand wieder fragen
  else if (KT.sollDatum && KT.d.datum !== KT.sollDatum && KT.versucht !== KT.sollDatum) { KT.versucht = KT.sollDatum; ktLaden(pid); }
}

function ktSuche(q) {
  const d = KT.d, el = $("#kt-treffer");
  q = q.trim().toLowerCase();
  const passt = n => { const s = n.toLowerCase(); return s === q ? 0 : s.startsWith(q) ? 1 : s.includes(q) ? 2 : 9; };
  KT.treffer = !d || q.length < 2 ? [] : [
    ...Object.entries(d.laender).map(([k, v]) => ({ p: passt(v[1]), name: v[1], art: "Land", land: Number(k) })),
    ...d.namen.map((n, i) => ({ p: d.arten[i] ? 9 : passt(n) + 0.5, name: n, art: "Ort", ort: i + 1 }))]
    .filter(t => t.p < 9).sort((a, b) => a.p - b.p || a.name.localeCompare(b.name)).filter(t => !t.land || d.orte.besitzer.includes(t.land)).slice(0, 8);
  el.hidden = q.length < 2;
  el.innerHTML = KT.treffer.map((t, i) => `<button data-treffer="${i}">${esc(t.name)} <span class="hint">${t.art}</span></button>`).join("") || `<span class="hint">Nichts gefunden.</span>`;
}
function ktTreffer(i) {
  const t = KT.treffer?.[i];
  if (!t) return;
  $("#kt-treffer").hidden = true;
  if (t.ort) { KT.wahl = t.ort; ktDetail(); ktZeige([t.ort]); KT.tpp = 0.5; ktZeichnen(); }
  else ktZeige(KT.d.orte.besitzer.flatMap((b, j) => b === t.land ? [j + 1] : []));
}

// Knopf „In PDX Tools öffnen“: das leere Fenster gleich beim Klick, sonst hält der Browser es für Werbung und sperrt es
async function ktPdx() {
  const f = open("about:blank");
  try {
    if (f) f.opener = null;
    const r = await fetch(`/api/pdxtools?partie=${encodeURIComponent($("#partie").value)}&alle=${$("#kt-alle").checked ? 1 : 0}`), a = await r.json();
    if (!r.ok) throw new Error(a.fehler);
    if (!f) throw new Error("Der Browser hat das neue Fenster gesperrt. Erlaube Pop-ups für diese Seite und versuche es noch einmal.");
    f.location = a.url;
    ktMeldung("");
  } catch (e) { f?.close(); ktMeldung(e.message, true); }
}

function ktAufbau(el) {
  el.innerHTML = `<div class="kt-leiste"><div class="tabs" id="kt-arten">${Object.entries(KT_ARTEN).map(([k, a]) => `<button data-art="${k}"${a.info ? ` title="${esc(a.info)}"` : ""}>${esc(a.t)}</button>`).join("")}</div>
      <div class="kt-suche"><input type="search" id="kt-q" placeholder="Land oder Ort suchen" autocomplete="off"><div id="kt-treffer" class="card" hidden></div></div>
      <div class="kt-pdx"><button id="kt-pdx" title="Öffnet pdx.tools, eine Seite von anderen Entwicklern, und übergibt ihr den Spielstand im Browser. Hochgeladen wird er nur, wenn du das dort selbst auslöst.">In PDX Tools öffnen ↗</button>
        <label title="Alle vorhandenen Spielstände dieser Partie übergeben (höchstens 12), zum Vergleichen"><input type="checkbox" id="kt-alle"> alle Stände</label></div></div>
    <div class="kt"><div class="kt-karte"><canvas id="kt-bild" tabindex="0" aria-label="Weltkarte"></canvas><div id="kt-nadeln"></div><div id="kt-meldung"></div><div id="kt-tipp" hidden></div>
        <div class="kt-zoom"><button data-zoom="0.6" title="Näher heran">+</button><button data-zoom="1.7" title="Weiter weg">−</button><button data-ziel="wir" title="Zu unserem Land">Wir</button><button data-ziel="welt" title="Ganze Welt">Welt</button></div>
        <div id="kt-legende" class="card" hidden></div></div>
      <aside><div class="card" id="kt-ort"></div><div class="card" id="kt-liste"></div></aside></div>
    <div class="card" id="kt-zeit"></div>`;
  const cv = $("#kt-bild"), tipp = $("#kt-tipp");
  let zug = null;
  cv.addEventListener("wheel", e => { if (KT.d && KT.gl) { e.preventDefault(); ktZoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) / 400), e); } }, { passive: false });
  cv.addEventListener("pointerdown", e => { if (e.button === 0) { zug = { x: e.clientX, y: e.clientY, weg: 0 }; cv.setPointerCapture(e.pointerId); } });
  cv.addEventListener("pointermove", e => {
    if (!KT.d || !KT.gl) return;
    if (zug) {
      const dx = e.clientX - zug.x, dy = e.clientY - zug.y;
      zug.weg += Math.abs(dx) + Math.abs(dy); zug.x = e.clientX; zug.y = e.clientY;
      if (zug.weg > 4) { KT.x -= dx * KT.tpp; KT.y -= dy * KT.tpp; tipp.hidden = true; ktZeichnen(); }
      return;
    }
    const i = ktOrtBei(e), d = KT.d;
    if (i !== KT.maus) { KT.maus = i; ktZeichnen(); }
    tipp.hidden = !i;
    if (!i) return;
    const A = KT_ARTEN[KT.art], w = A.zahl ? ktWert(d, KT.art, i) : A.gruppe ? d[A.gruppe][d.orte[A.feld][i - 1]]?.[0] : null;
    const empf = KT.art === "empfehlungen" ? KT.empf.filter(x => x.orte.includes(i)) : [];
    tipp.innerHTML = `<b>${esc(d.namen[i - 1])}</b><br>${d.arten[i - 1] ? ktArtName[d.arten[i - 1]] : ktLand(ktBesitzer(d, KT.art === "laender" ? KT.zeit : null)[i])}${w !== null && w !== undefined ? `<br>${esc(A.t)}: ${esc(A.zahl ? A.zahl(w) : w)}` : ""}${empf.map(x => `<br>${x.nr}. ${esc(x.r.titel)}`).join("")}`;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    tipp.style.left = Math.min(x + 14, r.width - tipp.offsetWidth - 6) + "px";
    tipp.style.top = (y + 18 + tipp.offsetHeight > r.height ? y - tipp.offsetHeight - 10 : y + 18) + "px";
  });
  cv.addEventListener("pointerup", e => { if (zug && zug.weg <= 4 && KT.d && KT.gl) { KT.wahl = ktOrtBei(e); ktDetail(); ktZeichnen(); } zug = null; });
  cv.addEventListener("pointercancel", () => { zug = null; });
  cv.addEventListener("pointerleave", () => { tipp.hidden = true; if (KT.maus) { KT.maus = 0; ktZeichnen(); } });
  cv.addEventListener("keydown", e => {
    const s = 80 * KT.tpp, t = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (!KT.d || !KT.gl || !(t || e.key === "+" || e.key === "-")) return;
    e.preventDefault();
    if (t) { KT.x += t[0]; KT.y += t[1]; ktZeichnen(); } else ktZoom(e.key === "+" ? 0.6 : 1.7);
  });
  cv.addEventListener("webglcontextlost", e => { e.preventDefault(); KT.gl = null; });
  cv.addEventListener("webglcontextrestored", () => { if (KT.d) { ktGl(); ktFaerben(); } });
  const zeigen = e => {
    const x = e.target.closest("[data-rang]");
    if (x) { const r = KT.rang[x.dataset.rang]; if (r.id) { KT.wahl = r.id; ktDetail(); } ktZeige(r.orte); if (r.id) KT.tpp = Math.max(KT.tpp, 0.5); ktZeichnen(); }
  };
  el.addEventListener("click", e => {
    const b = e.target.closest("button"), k = e.target.closest("[data-kachel]"), empf = e.target.closest("[data-empf]");
    if (empf) { e.preventDefault(); if (KT.art !== "empfehlungen") ktSetzeArt("empfehlungen"); return ktEmpfWaehle(KT.empf[empf.dataset.empf]); }
    if (k) {                                                      // erst die Ansicht wechseln, dann springen (app.js, a[data-oeffne])
      e.preventDefault();
      location.hash = ""; zeigeAnsicht();
      const a = document.createElement("a");
      a.dataset.oeffne = k.dataset.kachel; document.body.append(a); a.click(); a.remove();
      return;
    }
    zeigen(e);
    if (KT.d && KT.gl && !KT.laedt) ktMeldung("");                // Fehlermeldung (z. B. Pop-up gesperrt) mit dem nächsten Klick weg
    if (!e.target.closest(".kt-suche")) $("#kt-treffer").hidden = true;
    if (!b) return;
    if (b.id === "kt-pdx") ktPdx();
    if (b.dataset.art) ktSetzeArt(b.dataset.art);
    if (!KT.d || !KT.gl) return;
    if (b.dataset.welt !== undefined) { KT.welt = !!b.dataset.welt; ktTabelle(); }
    else if (b.dataset.zoom) ktZoom(Number(b.dataset.zoom));
    else if (b.dataset.ziel) { if (b.dataset.ziel === "wir") ktZeige(ktUnsere()); else ktWelt(); }
    else if (b.dataset.treffer) ktTreffer(b.dataset.treffer);
    else if (b.id === "kt-spiel") ktSpielen(!KT.lauf);
  });
  el.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.dataset.rang) zeigen(e);
    if (e.key === "Enter" && e.target.id === "kt-q") ktTreffer(0);
  });
  el.addEventListener("input", e => {
    if (e.target.id === "kt-q") ktSuche(e.target.value);
    if (e.target.id === "kt-regler") { if (KT.lauf) ktSpielen(false); ktSetzeZeit(Number(e.target.value)); }
    if (e.target.id === "kt-tempo") KT.tempo = Number(e.target.value);
  });
  new ResizeObserver(ktZeichnen).observe(cv);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { ktFaerben(); ktLegende(); });
}

ansicht("karte", "Karte", (rest, el) => {
  if (!KT.el) { KT.el = el; ktAufbau(el); ktDetail(); }
  el.style.setProperty("--kt_top", Math.round(el.getBoundingClientRect().top + scrollY) + "px");
  if (rest.startsWith("empf/")) { KT.empfZiel = rest.slice(5); history.replaceState(null, "", "#karte"); }
  ktPruefen();
  ktEmpfNeu(); ktEmpfZiel();
  if (KT.spaeter && KT.d) ktZeige(KT.spaeter);
  ktZeichnen();
});
