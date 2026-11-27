// Génère les icônes PWA (PNG RGBA) sans dépendance : radar + cible, couleurs de l'app.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2];
const BG = [5, 5, 13, 255];            // --bg-deep du theme cyberpunk
const RING_IN = [0, 229, 255];         // --cyan
const RING_MID = [168, 85, 247];       // --violet
const RING_OUT = [232, 121, 249];      // --magenta
const DOT = [0, 229, 255];             // --cyan

const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // profondeur
  ihdr[9] = 6;   // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filtre none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Anneaux : rayon, épaisseur, opacité, arc [début, fin] en degrés (null = complet).
const RINGS = [
  { r: 0.34, w: 0.085, a: 1.0, arc: null, c: RING_IN },
  { r: 0.58, w: 0.07, a: 0.7, arc: [150, 50], c: RING_MID },
  { r: 0.82, w: 0.055, a: 0.4, arc: [195, 15], c: RING_OUT },
];
const DOT_R = 0.135;

function inArc(deg, [from, to]) {
  // Secteur parcouru dans le sens horaire de `from` à `to`.
  const span = (to - from + 360) % 360;
  const rel = (deg - from + 360) % 360;
  return rel <= span;
}

function coverage(nx, ny, scale) {
  // Renvoie [couleur, alpha] du contenu en coordonnées normalisées [-1,1].
  // Les arcs s'ouvrent vers le haut : on redescend le motif pour centrer optiquement.
  const x = nx / scale;
  const y = (ny - 0.055) / scale;
  const d = Math.hypot(x, y);
  if (d <= DOT_R) return [DOT, 1];
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  for (const ring of RINGS) {
    if (Math.abs(d - ring.r) <= ring.w / 2) {
      if (ring.arc && !inArc(deg, ring.arc)) continue;
      return [ring.c, ring.a];
    }
  }
  return null;
}

function render(size, { scale = 1, bg = BG } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 3; // sur-échantillonnage pour l'anticrénelage
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0, hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const nx = ((px + (sx + 0.5) / SS) / size) * 2 - 1;
          const ny = ((py + (sy + 0.5) / SS) / size) * 2 - 1;
          const hit = coverage(nx, ny, scale);
          if (hit) {
            r += hit[0][0] * hit[1];
            g += hit[0][1] * hit[1];
            b += hit[0][2] * hit[1];
            a += hit[1];
            hits++;
          }
        }
      }
      const total = SS * SS;
      const cov = a / total;
      const i = (py * size + px) * 4;
      if (hits === 0) {
        buf[i] = bg[0]; buf[i + 1] = bg[1]; buf[i + 2] = bg[2]; buf[i + 3] = bg[3];
      } else {
        // Contenu composé sur le fond.
        const cr = r / a, cg = g / a, cb = b / a;
        buf[i] = Math.round(cr * cov + bg[0] * (1 - cov));
        buf[i + 1] = Math.round(cg * cov + bg[1] * (1 - cov));
        buf[i + 2] = Math.round(cb * cov + bg[2] * (1 - cov));
        buf[i + 3] = 255;
      }
    }
  }
  return buf;
}

const targets = [
  ['icon-192.png', 192, { scale: 0.78 }],
  ['icon-512.png', 512, { scale: 0.78 }],
  // Maskable : contenu dans le cercle de sécurité (80 % central), fond à bord perdu.
  ['icon-maskable-512.png', 512, { scale: 0.56 }],
  ['apple-touch-icon.png', 180, { scale: 0.74 }],
  ['favicon-32.png', 32, { scale: 0.86 }],
];
fs.mkdirSync(OUT, { recursive: true });
for (const [name, size, opts] of targets) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, png(size, render(size, opts)));
  console.log(name, size + 'x' + size, fs.statSync(file).size + ' o');
}
