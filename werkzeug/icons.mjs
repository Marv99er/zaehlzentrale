// Zeichnet das App-Icon (Öltank mit Füllstand) ohne Bildbibliothek. Aufruf im App-Ordner: node werkzeug/icons.mjs
import { crc32, deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const GRUND = [224, 225, 222], TINTE = [35, 36, 27], LEER = [244, 244, 241], OEL = [146, 122, 101], SPIEGEL = [79, 61, 47];

// Abstand zu einem abgerundeten Rechteck, innen negativ
function rechteck(x, y, l, o, r, u, rund) {
  const dx = Math.abs(x - (l + r) / 2) - (r - l) / 2 + rund, dy = Math.abs(y - (o + u) / 2) - (u - o) / 2 + rund;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rund;
}

function farbe(x, y) { // Koordinaten 0 bis 1, alles liegt in der sicheren Zone für runde Masken
  const d = rechteck(x, y, .23, .32, .77, .76, .09);
  if (d < -.04) {
    if (x > .6 && [.46, .54, .62, .7].some((s) => Math.abs(y - s) < .009)) return y > .56 ? LEER : TINTE;
    return y < .54 ? LEER : y < .565 ? SPIEGEL : OEL;
  }
  if (d < 0 || rechteck(x, y, .32, .23, .45, .36, .03) < 0) return TINTE;
  return GRUND;
}

function teil(typ, daten) {
  const b = Buffer.concat([Buffer.from(typ), daten]), laenge = Buffer.alloc(4), pruef = Buffer.alloc(4);
  laenge.writeUInt32BE(daten.length);
  pruef.writeUInt32BE(crc32(b));
  return Buffer.concat([laenge, b, pruef]);
}

function png(n) {
  const zeile = n * 3 + 1, roh = Buffer.alloc(n * zeile), S = 4;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const s = [0, 0, 0];
      for (let i = 0; i < S; i++) {
        for (let j = 0; j < S; j++) farbe((x + (i + .5) / S) / n, (y + (j + .5) / S) / n).forEach((v, k) => { s[k] += v; });
      }
      s.forEach((v, k) => { roh[y * zeile + 1 + x * 3 + k] = Math.round(v / S / S); });
    }
  }
  const kopf = Buffer.alloc(13);
  kopf.writeUInt32BE(n, 0);
  kopf.writeUInt32BE(n, 4);
  kopf[8] = 8;
  kopf[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), teil("IHDR", kopf), teil("IDAT", deflateSync(roh)), teil("IEND", Buffer.alloc(0))]);
}

for (const [n, name] of [[192, "icon-192"], [512, "icon-512"]]) writeFileSync(`icons/${name}.png`, png(n));
