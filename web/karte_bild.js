"use strict";
// Zerlegt die Ortskarte des Spiels (locations.png, 16384 × 8192, eine Farbe je Ort) in ein Feld mit der Orts-ID je Bildpunkt, in halber
// Auflösung. Läuft als Hilfsfaden (Worker), damit die Seite bedienbar bleibt. Das PNG wird hier selbst gelesen statt über <img> und
// Canvas: Farben bleiben genau (keine Farbprofile, kein Schutz vor Canvas-Auslesen), und es liegt nie ein 500-MB-Bild im Speicher.

// Ruft zeile(y, Bytes, Bytes je Punkt) für jede Bildzeile auf. Nur, was das Spiel benutzt: 8 Bit, RGB oder RGBA, ohne Interlace.
async function pngZeilen(puffer, kopf, zeile) {
  const b = new Uint8Array(puffer), v = new DataView(puffer);
  if (v.getUint32(0) !== 0x89504e47) throw new Error("kein PNG");
  let p = 8, w = 0, h = 0, bpp = 0;
  const teile = [];
  while (p < b.length) {
    const n = v.getUint32(p), art = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]), d = p + 8;
    if (art === "IHDR") {
      w = v.getUint32(d); h = v.getUint32(d + 4);
      bpp = { 2: 3, 6: 4 }[b[d + 9]];
      if (b[d + 8] !== 8 || !bpp || b[d + 12]) throw new Error("PNG-Format unbekannt");
      kopf(w, h);
    } else if (art === "IDAT") teile.push(b.subarray(d, d + n));
    else if (art === "IEND") break;
    p = d + n + 4;
  }
  const len = w * bpp, strom = new Blob(teile).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  let vor = new Uint8Array(len), akt = new Uint8Array(len), y = 0, i = -1, filter = 0;      // i = -1: Filterbyte steht aus
  while (y < h) {
    const { done, value } = await strom.read();
    if (done) throw new Error("PNG bricht ab");
    let q = 0;
    while (q < value.length && y < h) {
      if (i < 0) { filter = value[q++]; i = 0; continue; }
      const m = Math.min(len - i, value.length - q);
      akt.set(value.subarray(q, q + m), i);
      q += m; i += m;
      if (i < len) continue;
      entfiltern(filter, akt, vor, bpp);
      zeile(y++, akt, bpp);
      [vor, akt] = [akt, vor];
      i = -1;
    }
  }
}

function entfiltern(art, a, v, n) {
  const l = a.length;
  if (art === 1) for (let i = n; i < l; i++) a[i] += a[i - n];
  else if (art === 2) for (let i = 0; i < l; i++) a[i] += v[i];
  else if (art === 3) for (let i = 0; i < l; i++) a[i] += ((i < n ? 0 : a[i - n]) + v[i]) >> 1;
  else if (art === 4) for (let i = 0; i < l; i++) {
    const x = i < n ? 0 : a[i - n], y = v[i], z = i < n ? 0 : v[i - n];
    const px = Math.abs(y - z), py = Math.abs(x - z), pz = Math.abs(x + y - 2 * z);
    a[i] += px <= py && px <= pz ? x : py <= pz ? y : z;
  } else if (art !== 0) throw new Error("PNG-Filter unbekannt");
}

// farben: je Ort "rrggbb" oder null (Stelle n-1 = ID n). Ergebnis: ids (Uint16, 0 = kein Ort), w, h, mitte (x, y je ID), rahmen (x0, y0, x1, y1)
async function karteZerlegen(puffer, farben, melden = () => {}) {
  const lut = new Uint16Array(1 << 24), n = farben.length + 1;
  farben.forEach((f, i) => { if (f) lut[parseInt(f, 16)] = i + 1; });
  const sx = new Float64Array(n), sy = new Float64Array(n), zahl = new Uint32Array(n), rahmen = new Uint16Array(n * 4);
  let ids, w, h;
  await pngZeilen(puffer, (bw, bh) => { w = bw >> 1; h = bh >> 1; ids = new Uint16Array(w * h); }, (y, z, bpp) => {
    if (y & 1 || y >> 1 >= h) return;
    y >>= 1;
    if (!(y & 255)) melden(y / h);
    for (let x = 0, q = 0, o = y * w; x < w; x++, q += 2 * bpp) {
      const id = lut[z[q] << 16 | z[q + 1] << 8 | z[q + 2]];
      ids[o + x] = id;
      if (!id) continue;
      const r = id * 4;
      if (!zahl[id]++) { rahmen[r] = rahmen[r + 2] = x; rahmen[r + 1] = y; }
      if (x < rahmen[r]) rahmen[r] = x; else if (x > rahmen[r + 2]) rahmen[r + 2] = x;
      rahmen[r + 3] = y;
      sx[id] += x; sy[id] += y;
    }
  });
  const mitte = new Float32Array(n * 2);
  for (let i = 1; i < n; i++) if (zahl[i]) { mitte[2 * i] = sx[i] / zahl[i]; mitte[2 * i + 1] = sy[i] / zahl[i]; }
  return { ids, w, h, mitte, rahmen };
}

if (typeof WorkerGlobalScope !== "undefined") onmessage = async e => {
  try {
    const r = await fetch("/api/karte/bild");
    if (!r.ok) throw new Error((await r.json()).fehler);
    const k = await karteZerlegen(await r.arrayBuffer(), e.data, anteil => postMessage({ anteil }));
    postMessage({ karte: k }, [k.ids.buffer, k.mitte.buffer, k.rahmen.buffer]);
  } catch (x) { postMessage({ fehler: x.message }); }
};
