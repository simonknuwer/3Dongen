// RVV-borden, getekend op één gedeelde plaat van 16 x 16 vakjes.
import * as THREE from '../vendor/three.module.min.js';

const M = 128, ROOD = '#c4161c', BLAUW = '#0a4fa3', GEEL = '#f2c500', WIT = '#f4f4f0', ZWART = '#17171a';
const doek = document.createElement('canvas'); doek.width = doek.height = M * 16;
const g = doek.getContext('2d');
export const plaat = new THREE.CanvasTexture(doek);
plaat.colorSpace = THREE.SRGBColorSpace; plaat.anisotropy = 8;
const vakje = new Map();
let vol = 0;

const rond = (vul, rand, r = 60) => { g.beginPath(); g.arc(64, 64, r, 0, 7); g.fillStyle = vul; g.fill(); if (rand) { g.lineWidth = 13; g.strokeStyle = rand; g.beginPath(); g.arc(64, 64, r - 6.5, 0, 7); g.stroke(); } };
const veel = (p, vul, rand, w = 12) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = vul; g.fill(); if (rand) { g.lineJoin = 'round'; g.lineWidth = w; g.strokeStyle = rand; g.stroke(); } };
const tekst = (t, x, y, m, k = ZWART, f = 700) => { g.font = `${f} ${m}px Overpass, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = k; g.fillText(t, x, y + m * .06); };
const vlak = (k, x = 6, y = 6, b = 116, h = 116) => { g.fillStyle = WIT; g.fillRect(x - 3, y - 3, b + 6, h + 6); g.fillStyle = k; g.fillRect(x, y, b, h); };
const pijl = (a, k = WIT, s = 1) => { g.save(); g.translate(64, 64); g.rotate(a); g.scale(s, s); g.fillStyle = k; g.beginPath(); [[-9, 42], [-9, -8], [-28, -8], [0, -44], [28, -8], [9, -8], [9, 42]].forEach(p => g.lineTo(...p)); g.fill(); g.restore(); };
const fiets = (k, s = 1, x = 64, y = 68) => { g.save(); g.translate(x, y); g.scale(s, s); g.strokeStyle = k; g.lineWidth = 5; for (const q of [-24, 24]) { g.beginPath(); g.arc(q, 10, 17, 0, 7); g.stroke(); } g.beginPath(); [[-24, 10], [-10, -16], [14, -16], [-2, 10], [-24, 10], [-2, 10], [-14, -24], [-20, -24]].forEach(p => g.lineTo(...p)); g.moveTo(24, 10); g.lineTo(12, -26); g.lineTo(20, -28); g.stroke(); g.restore(); };
const auto = (k, y = 64, s = 1) => { g.save(); g.translate(64, y); g.scale(s, s); g.fillStyle = k; g.beginPath(); [[-34, 12], [-34, -2], [-22, -4], [-14, -18], [12, -18], [22, -4], [34, 0], [34, 12]].forEach(p => g.lineTo(...p)); g.fill(); for (const q of [-19, 19]) { g.beginPath(); g.arc(q, 13, 8, 0, 7); g.fill(); } g.restore(); };
const loper = (k, x = 64, s = 1) => { g.save(); g.translate(x, 64); g.scale(s, s); g.strokeStyle = g.fillStyle = k; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(3, -34, 8, 0, 7); g.fill(); g.beginPath(); [[2, -22], [0, 4], [14, 34]].forEach(p => g.lineTo(...p)); g.moveTo(0, 4); g.lineTo(-14, 34); g.moveTo(-15, 0); g.lineTo(2, -18); g.lineTo(17, -2); g.stroke(); g.restore(); };
const drie = (rand = ROOD) => veel([[64, 12], [121, 112], [7, 112]], WIT, rand, 13);
const streep = (k = ROOD) => { g.strokeStyle = k; g.lineWidth = 12; g.beginPath(); g.moveTo(24, 24); g.lineTo(104, 104); g.stroke(); };
const bocht = (naar, k = WIT) => { g.save(); if (naar < 0) { g.translate(128, 0); g.scale(-1, 1); } g.fillStyle = k; g.beginPath(); [[44, 106], [44, 46], [70, 46], [70, 28], [104, 55], [70, 82], [70, 64], [62, 64], [62, 106]].forEach(p => g.lineTo(...p)); g.fill(); g.restore(); };

const TEKEN = {
  A1: z => { rond(WIT, ROOD); tekst(z || '50', 64, 64, 58); }, A2: z => { rond(WIT, '#777'); tekst(z || '50', 64, 64, 58, '#777'); streep('#555'); },
  A4: z => { vlak(BLAUW); tekst(z || '15', 64, 64, 58, WIT); }, A5: z => { vlak(BLAUW); tekst(z || '15', 64, 64, 58, WIT); streep(); },
  B1: () => veel([[64, 6], [122, 64], [64, 122], [6, 64]], GEEL, WIT, 10), B2: () => { veel([[64, 6], [122, 64], [64, 122], [6, 64]], GEEL, WIT, 10); streep(ZWART); },
  B3: () => { drie(); g.fillStyle = ZWART; g.fillRect(58, 44, 12, 60); g.fillRect(40, 70, 48, 8); }, B4: () => { drie(); g.fillStyle = ZWART; g.fillRect(60, 44, 12, 60); g.fillRect(40, 70, 26, 8); }, B5: () => { drie(); g.fillStyle = ZWART; g.fillRect(56, 44, 12, 60); g.fillRect(64, 70, 26, 8); },
  B6: () => veel([[64, 118], [8, 18], [120, 18]], WIT, ROOD, 14),
  B7: () => { const p = []; for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; p.push([64 + 60 * Math.cos(a), 64 + 60 * Math.sin(a)]); } veel(p, ROOD, WIT, 6); tekst('STOP', 64, 64, 36, WIT, 800); },
  C1: () => rond(WIT, ROOD), C2: () => { rond(ROOD); g.fillStyle = WIT; g.fillRect(22, 53, 84, 22); },
  C3: () => { vlak(BLAUW); pijl(0, WIT, 1.05); }, C4: z => { vlak(BLAUW); pijl(z === 'L' ? -Math.PI / 2 : Math.PI / 2, WIT, 1.05); },
  C5: () => { vlak(BLAUW); pijl(0, WIT, .8); }, C6: () => { rond(WIT, ROOD); auto(ZWART); }, C12: () => { rond(WIT, ROOD); auto(ZWART, 72, .85); },
  C7: () => { rond(WIT, ROOD); auto(ZWART, 64, 1.1); }, C15: () => { rond(WIT, ROOD); fiets(ZWART, .95); }, C16: () => { rond(WIT, ROOD); loper(ZWART); }, C14: () => { rond(WIT, ROOD); fiets(ZWART, .95); },
  D1: () => { rond(BLAUW, null); for (let i = 0; i < 3; i++) { g.save(); g.translate(64, 64); g.rotate(i * 2.094); g.strokeStyle = WIT; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 34, -.2, 1.25); g.stroke(); g.restore(); } },
  D2: z => { rond(BLAUW); pijl(z === 'L' ? -2.36 : 2.36); }, D4: () => { rond(BLAUW); pijl(0); }, D5: z => { rond(BLAUW); bocht(z === 'L' ? -1 : 1); }, D6: z => { rond(BLAUW); pijl(0, WIT, .9); bocht(z.includes?.('L') ? -1 : 1); },
  E1: () => { rond(BLAUW, ROOD); streep(); }, E2: () => { rond(BLAUW, ROOD); streep(); g.beginPath(); g.moveTo(104, 24); g.lineTo(24, 104); g.stroke(); }, E3: () => { rond(BLAUW, ROOD); fiets(WIT, .7); streep(); },
  E4: () => { vlak(BLAUW); tekst('P', 64, 64, 104, WIT); }, E5: () => { vlak(BLAUW); tekst('P', 64, 44, 66, WIT); tekst('TAXI', 64, 98, 32, WIT); }, E6: () => { vlak(BLAUW); tekst('P', 64, 40, 62, WIT); g.strokeStyle = WIT; g.lineWidth = 7; g.beginPath(); g.arc(60, 92, 17, .2, 4.2); g.moveTo(60, 70); g.lineTo(62, 92); g.lineTo(78, 92); g.lineTo(86, 108); g.stroke(); },
  E7: () => { vlak(BLAUW); tekst('P', 64, 42, 62, WIT); auto(WIT, 96, .8); }, E8: () => { vlak(BLAUW); tekst('P', 64, 42, 62, WIT); auto(WIT, 96, .9); }, E9: () => { vlak(BLAUW); tekst('P', 64, 44, 62, WIT); tekst('vergunning', 64, 98, 19, WIT); }, E10: () => { vlak(WIT); rond(BLAUW, ROOD, 44); streep(); }, E11: () => { vlak(WIT); rond('#888', '#555', 44); },
  F5: () => { rond(WIT, ROOD); g.save(); g.translate(-24, 0); pijl(0, ROOD, .75); g.translate(48, 128); g.scale(1, -1); pijl(0, ZWART, .75); g.restore(); }, F6: () => { vlak(BLAUW); g.save(); g.translate(24, 0); pijl(0, WIT, .85); g.translate(-48, 128); g.scale(1, -1); pijl(0, ROOD, .75); g.restore(); },
  G5: () => { vlak(BLAUW); g.fillStyle = WIT; g.fillRect(66, 40, 44, 34); veel([[60, 42], [88, 20], [116, 42]], WIT); auto(WIT, 96, .7); loper(WIT, 34, .7); }, G6: () => { TEKEN.G5(); streep(); }, G7: () => { rond(BLAUW); loper(WIT); }, G9: () => rond(BLAUW),
  G11: () => { rond(BLAUW); fiets(WIT, 1.05); }, G12: () => { rond(BLAUW); fiets(WIT, 1.05); streep(); }, G12a: () => { rond(BLAUW); fiets(WIT, .8, 64, 46); tekst('⛍', 64, 92, 4, WIT); auto(WIT, 90, .55); }, G13: () => { vlak(BLAUW, 6, 34, 116, 60); tekst('fietspad', 64, 64, 28, WIT); },
  J1: () => drie(), J2: () => { drie(); g.save(); g.translate(20, 22); g.scale(.68, .68); bocht(1, ZWART); g.restore(); }, J3: () => { drie(); g.save(); g.translate(20, 22); g.scale(.68, .68); bocht(-1, ZWART); g.restore(); },
  J21: () => { drie(); loper(ZWART, 52, .62); loper(ZWART, 78, .56); }, J23: () => { drie(); loper(ZWART, 64, .7); }, J24: () => { drie(); fiets(ZWART, .72, 64, 80); }, J22: () => { drie(); loper(ZWART, 64, .7); },
  J32: () => { drie(); [ROOD, GEEL, '#2b9348'].forEach((k, i) => { g.fillStyle = k; g.beginPath(); g.arc(64, 54 + i * 19, 8, 0, 7); g.fill(); }); }, J37: () => { drie(); g.fillStyle = ZWART; g.fillRect(58, 42, 12, 38); g.fillRect(58, 88, 12, 12); }, J38: () => { drie(); g.fillStyle = ZWART; g.beginPath(); g.ellipse(64, 96, 30, 14, 0, 3.14, 0); g.fill(); },
  J8: () => { drie(); g.strokeStyle = ZWART; g.lineWidth = 11; g.beginPath(); g.moveTo(46, 52); g.lineTo(82, 98); g.moveTo(82, 52); g.lineTo(46, 98); g.stroke(); },
  L2: () => { vlak(BLAUW); veel([[64, 14], [116, 112], [12, 112]], WIT); loper(ZWART, 64, .72); g.fillStyle = ZWART; for (let i = 0; i < 5; i++) g.fillRect(34 + i * 13, 103, 7, 6); },
  L3: () => { vlak(BLAUW); tekst('BUS', 64, 64, 40, WIT); }, L3b: () => TEKEN.L3(), L8: () => { vlak(BLAUW); g.fillStyle = WIT; g.fillRect(55, 40, 18, 74); g.fillStyle = ROOD; g.fillRect(34, 22, 60, 20); }, L9: () => { vlak(BLAUW); g.fillStyle = WIT; g.fillRect(40, 50, 18, 60); g.fillRect(40, 60, 40, 16); g.fillStyle = ROOD; g.fillRect(80, 46, 16, 44); },
  H1: () => { vlak(BLAUW, 4, 36, 120, 56); tekst('Dongen', 64, 64, 30, WIT); }, H2: () => { vlak(BLAUW, 4, 36, 120, 56); tekst('Dongen', 64, 64, 30, WIT); streep(); },
  K: () => { vlak(BLAUW, 4, 36, 120, 56); }, BB22: () => { vlak(WIT, 40, 6, 48, 116); g.fillStyle = ROOD; for (let i = 0; i < 4; i++) veel([[40, 10 + i * 30], [88, 26 + i * 30], [88, 38 + i * 30], [40, 22 + i * 30]], ROOD); },
};

function nieuw(sleutel, teken) {
  if (vakje.has(sleutel)) return vakje.get(sleutel);
  if (vol >= 255) return null;
  const i = vol++, x = i % 16, y = i >> 4;
  g.save(); g.translate(x * M, y * M); g.beginPath(); g.rect(0, 0, M, M); g.clip(); teken(); g.restore();
  plaat.needsUpdate = true;
  const uv = [x / 16, 1 - (y + 1) / 16, 1 / 16];
  vakje.set(sleutel, uv);
  return uv;
}
nieuw('paal', () => { g.fillStyle = '#8b9094'; g.fillRect(0, 0, M, M); });

export function bordUV(code, z) {
  const f = TEKEN[code] || TEKEN[code?.match(/^[A-Z]+\d+/)?.[0]];
  return f && nieuw(code + '|' + z, () => f(z));
}
export function onderbordUV(t) {
  return nieuw('t|' + t, () => { vlak(WIT, 4, 42, 120, 44); g.strokeStyle = ZWART; g.lineWidth = 2; g.strokeRect(5, 43, 118, 42);
    const w = t.split(' '), r = ['']; for (const q of w) { if ((r.at(-1) + q).length > 16 && r.at(-1)) r.push(''); r[r.length - 1] += q + ' '; }
    r.slice(0, 3).forEach((s, i, a) => tekst(s.trim(), 64, 64 + (i - (Math.min(3, a.length) - 1) / 2) * 14, a.length > 1 ? 13 : 17)); });
}
export const halteUV = () => nieuw('halte', () => { vlak(GEEL, 4, 4, 120, 120); g.fillStyle = ZWART; g.fillRect(24, 30, 80, 48); g.fillStyle = GEEL; g.fillRect(30, 37, 68, 20); g.fillStyle = ZWART; for (const q of [44, 84]) { g.beginPath(); g.arc(q, 80, 9, 0, 7); g.fill(); } tekst('H A L T E', 64, 108, 16); });

export const bordMateriaal = new THREE.MeshLambertMaterial({ map: plaat, alphaTest: .5, side: THREE.DoubleSide });

/** Losse borden op dezelfde plek hangen onder elkaar aan één paal. */
export function bordenGroep(lijst, x0, z0) {
  const palen = new Map();
  for (const [c, z, t, x, y, zz, h] of lijst) {
    const uv = bordUV(c, z);
    if (!uv) continue;
    let k = [...palen.values()].find(p => Math.hypot(p.x - x, p.z - zz) < .7);
    if (!k) { k = { x, y, z: zz, b: [] }; palen.set(x + '|' + zz, k); }
    if (k.b.length < 6) k.b.push([uv, h, t, c]);
  }
  const p = [], u = [], n = [], idx = [];
  const vlakje = (q, uv, nn, v0 = 0, v1 = 1) => { const b = p.length / 3; q.forEach(v => p.push(...v)); for (const [s, t] of [[0, v0], [1, v0], [1, v1], [0, v1]]) u.push(uv[0] + (.02 + .96 * s) * uv[2], uv[1] + (.02 + .96 * t) * uv[2]); for (let i = 0; i < 4; i++) n.push(...nn); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const grijs = vakje.get('paal');
  for (const { x, y, z, b } of palen.values()) {
    const X = x - x0, Z = z - z0, top = 2.25 + .68 * Math.min(3, b.length);
    for (const a of [0, 1.571]) { const c = Math.cos(a) * .03, s = Math.sin(a) * .03; vlakje([[X - c, y, Z - s], [X + c, y, Z + s], [X + c, y + top, Z + s], [X - c, y + top, Z - s]], grijs, [s * 33, 0, c * 33]); }
    const hoogte = new Map();
    b.sort((a, c) => (c[3][0] < 'E') - (a[3][0] < 'E'));
    for (const [uv, h, t] of b) {
      const kant = Math.round(h * 2 / Math.PI), nr = hoogte.get(kant) ?? 0; hoogte.set(kant, nr + 1);
      const dx = Math.cos(h), dz = -Math.sin(h), rx = -dz, rz = dx, m = .33, Y = y + top - .36 - nr * .7, ox = X + dx * .045, oz = Z + dz * .045;
      // Van voren gezien ligt links aan de +r-kant.
      const q = (s, tt, f = 1) => [ox + rx * s * m * f, Y + tt, oz + rz * s * m * f];
      vlakje([q(1, -m), q(-1, -m), q(-1, m), q(1, m)], uv, [dx, 0, dz]);
      if (t && nr < 2) { const o = onderbordUV(t); if (o) vlakje([q(1, -m - .2), q(-1, -m - .2), q(-1, -m + .02), q(1, -m + .02)], o, [dx, 0, dz], .3, .7); }
    }
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bordMateriaal); m.castShadow = true;
  return m;
}
