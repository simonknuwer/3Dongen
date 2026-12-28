// RVV-borden, getekend op één gedeelde plaat van 16 kolommen vakjes.
import * as THREE from '../vendor/three.module.min.js';

const M = 128, ROOD = '#c4161c', RIJ = 20, WIT = '#f4f4f0', ZWART = '#17171a';
const doek = document.createElement('canvas'); doek.width = M * 16; doek.height = M * RIJ;
const g = doek.getContext('2d');
export const plaat = new THREE.CanvasTexture(doek);
plaat.colorSpace = THREE.SRGBColorSpace; plaat.anisotropy = 8;
const vakje = new Map();
let vol = 0;

const tekst = (t, x, y, m, k = ZWART, f = 700) => { g.font = `${f} ${m}px Overpass, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = k; g.fillText(t, x, y + m * .06); };

/** Uitsneden uit het officiële boekje: tools/5_borden.py zet ze op één plaat, 16 naast elkaar. */
const [bron, LIJST] = await Promise.all([
  new Promise((ja, nee) => { const i = new Image(); i.onload = () => ja(i); i.onerror = nee; i.src = 'data/borden.png'; }),
  fetch('data/borden.json').then(r => r.json())]);
const knip = (c, spiegel) => { const [n] = LIJST[c]; g.save(); if (spiegel) { g.translate(M, 0); g.scale(-1, 1); } g.drawImage(bron, n % 16 * M, (n >> 4) * M, M, M, 0, 0, M, M); g.restore(); };
const getal = (t, k = ZWART) => tekst(t, 64, 65, t.length > 2 ? 46 : 60, k);
// Borden met een eigen getal of plaatsnaam worden over het lege model heen geschreven.
const EIGEN = {
  A1: z => { knip('C1'); getal(z || '50'); },
  A2: z => { g.fillStyle = WIT; g.beginPath(); g.arc(64, 64, 61, 0, 7); g.fill(); getal(z || '50', '#9a9da0'); g.save(); g.beginPath(); g.arc(64, 64, 61, 0, 7); g.clip(); g.strokeStyle = ZWART; g.lineWidth = 4; for (const d of [-9, 0, 9]) { g.beginPath(); g.moveTo(26 + d, 122); g.lineTo(98 + d, 6); g.stroke(); } g.restore(); },
  A4: z => { knip('E4'); g.fillStyle = '#0a80c8'; g.fillRect(12, 12, 104, 104); tekst(z || '15', 64, 46, 58, WIT); tekst('km/h', 64, 96, 30, WIT); },
  C4: z => knip('C4', z === 'L'), D2: z => knip('D2', z[0] === 'L'), D5: z => knip('D5', z[0] === 'L'), D6: z => knip('D6', z.includes('L')),
  H1: z => plaats(z), H2: z => { plaats(z); g.strokeStyle = ROOD; g.lineWidth = 11; g.beginPath(); g.moveTo(4, 122); g.lineTo(124, 6); g.stroke(); },
};
// Het plaatsnaambord is 3,6 keer zo breed als hoog en vult zijn hele vakje; de letters rekken dus mee.
const plaats = z => { g.fillStyle = '#0a80c8'; g.fillRect(2, 2, 124, 124); g.strokeStyle = WIT; g.lineWidth = 3; g.strokeRect(5, 8, 118, 112); const [n, gem] = (z || 'Dongen').split(' gem. '); g.save(); g.scale(1 / 3.6, 1); tekst(n, 230, gem ? 50 : 66, gem ? 62 : 84, WIT); if (gem) tekst('gem. ' + gem, 230, 98, 34, WIT); g.restore(); };
const BREED = { H1: 3.6, H2: 3.6, A1: 1, A2: 1, A4: 1 };
// Hoogte van het bord in meters; driehoeken zijn wat groter dan ronde borden.
const HOOG = c => /^(H|G13|G14)/.test(c) ? c[0] === 'H' ? .42 : .22 : /^(B[3-6]|J)/.test(c) ? .74 : /^(E([5-9]|1\d)|L[89]|L12|G2|K14)/.test(c) ? .84 : /^(L2|L3)/.test(c) ? .66 : .62;

function nieuw(sleutel, teken, breed = 1) {
  if (vakje.has(sleutel)) return vakje.get(sleutel);
  if (vol >= 16 * RIJ) return null;
  const i = vol++, x = i % 16, y = i >> 4;
  g.save(); g.translate(x * M, y * M); g.beginPath(); g.rect(0, 0, M, M); g.clip(); teken(); g.restore();
  plaat.needsUpdate = true;
  const uv = [x / 16, 1 - (y + 1) / RIJ, 1 / 16, 1 / RIJ, breed];
  vakje.set(sleutel, uv);
  return uv;
}
nieuw('paal', () => { g.fillStyle = '#8b9094'; g.fillRect(0, 0, M, M); });

const VARIANT = { L3: 'L3b', B3a: 'B3', C15: 'C15', E8n: 'E8', E10a: 'E10' };
export function bordUV(code, z) {
  if (!code) return null;
  const c = VARIANT[code] || (LIJST[code] ? code : code.match(/^[A-Z]+\d+[a-z]?/)?.[0]), k = LIJST[c] ? c : c?.match(/^[A-Z]+\d+/)?.[0];
  if (!LIJST[k]) return null;
  const eigen = EIGEN[k];
  return nieuw(k + '|' + (eigen ? z : ''), () => eigen ? eigen(z || '') : knip(k), BREED[k] ?? LIJST[k][1]);
}
export function onderbordUV(t) {
  return nieuw('t|' + t, () => { g.fillStyle = WIT; g.fillRect(2, 2, 124, 124); g.strokeStyle = ZWART; g.lineWidth = 3; g.strokeRect(6, 7, 116, 114);
    const w = t.split(' '), r = ['']; for (const q of w) { if ((r.at(-1) + q).length > 14 && r.at(-1)) r.push(''); r[r.length - 1] += q + ' '; }
    g.save(); g.scale(1 / 2.4, 1); r.slice(0, 3).forEach((s, i, a) => { const n = Math.min(3, a.length), m = n > 2 ? 34 : n > 1 ? 44 : 52; tekst(s.trim(), 154, 64 + (i - (n - 1) / 2) * m, Math.min(m, 470 / Math.max(6, s.trim().length))); }); g.restore(); }, 2.4);
}

/** Voorkant met de afbeelding, achterkant kaal grijs aluminium. */
export const bordMateriaal = new THREE.MeshLambertMaterial({ map: plaat, alphaTest: .5, side: THREE.DoubleSide });
bordMateriaal.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif(!gl_FrontFacing) diffuseColor.rgb=vec3(.42,.44,.46);'); };

const grijs = vakje.get('paal');
/** Losse borden op dezelfde plek hangen onder elkaar aan één paal. Elke paal is los omver te rijden. */
export function bordenGroep(lijst, x0, z0) {
  const palen = new Map();
  for (const [c, z, t, x, y, zz, h] of lijst) {
    const uv = bordUV(c, z);
    if (!uv) continue;
    let k = [...palen.values()].find(p => Math.hypot(p.x - x, p.z - zz) < .7);
    if (!k) { k = { x, y, z: zz, b: [] }; palen.set(x + '|' + zz, k); }
    if (k.b.length < 6 && !k.b.some(q => q[3] === c && Math.cos(q[1] - h) > .9)) k.b.push([uv, h, t, c]);
  }
  const p = [], u = [], n = [], idx = [], los = [];
  const vlakje = (q, uv, nn) => { const b = p.length / 3; q.forEach(v => p.push(...v)); for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) u.push(uv[0] + (.015 + .97 * s) * uv[2], uv[1] + (.015 + .97 * t) * uv[3]); for (let i = 0; i < 4; i++) n.push(...nn); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (const { x, y, z, b } of palen.values()) {
    const X = x - x0, Z = z - z0, begin = p.length;
    b.sort((a, c) => (c[3][0] < 'E') - (a[3][0] < 'E'));
    // Per kijkrichting stapelen; de onderkant van het laagste bord hangt op 2,2 m, een G13 of BB22 lager.
    const kanten = new Map();
    for (const q of b) { const k = Math.round(q[1] * 2 / Math.PI); (kanten.get(k) || kanten.set(k, []).get(k)).push(q); }
    const maat = q => HOOG(q[3]) + .05 + (q[2] ? .3 : 0), hoogst = Math.max(...[...kanten.values()].map(l => l.reduce((s, q) => s + maat(q), 0)));
    const laag = b.length === 1 && /^(D2|D3|G13)$/.test(b[0][3]) ? .9 : 2.2, top = laag + hoogst + .05;
    for (let i = 0; i < 6; i++) { const a = i * 1.0472, e = a + 1.0472, r = .03, m = a + .52; vlakje([[X + Math.cos(e) * r, y - .3, Z + Math.sin(e) * r], [X + Math.cos(a) * r, y - .3, Z + Math.sin(a) * r], [X + Math.cos(a) * r, y + top, Z + Math.sin(a) * r], [X + Math.cos(e) * r, y + top, Z + Math.sin(e) * r]], grijs, [Math.cos(m), 0, Math.sin(m)]); }
    for (const l of kanten.values()) {
      let Y = y + top - .03;
      for (const [uv, h, t, c] of l) {
        const dx = Math.cos(h), dz = -Math.sin(h), rx = -dz, rz = dx, ox = X + dx * .045, oz = Z + dz * .045, H = HOOG(c), B = H * uv[4] / 2;
        const bord = (uv, B, y1, y0) => vlakje([[ox + rx * B, y0, oz + rz * B], [ox - rx * B, y0, oz - rz * B], [ox - rx * B, y1, oz - rz * B], [ox + rx * B, y1, oz + rz * B]], uv, [dx, 0, dz]);
        bord(uv, B, Y, Y - H); Y -= H + .03;
        if (t) { const o = onderbordUV(t); if (o) { bord(o, .3, Y, Y - .25); Y -= .28; } }
      }
    }
    los.push({ x, y, z, X, Z, begin, eind: p.length, top });
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, bordMateriaal); m.castShadow = true; m.palen = los;
  for (const q of los) q.mesh = m;
  return m;
}

/** Legt een paal om in richting (dx, dz); `hoek` loopt van 0 naar bijna plat. */
export function kantel(q, hoek) {
  const a = q.mesh.geometry.attributes, P = a.position.array, N = a.normal.array; q.p0 ??= P.slice(q.begin, q.eind); q.n0 ??= N.slice(q.begin, q.eind);
  const c = Math.cos(hoek), s = Math.sin(hoek), draai = (b, i, o, ox, oy, oz) => { const x = b[i] - ox, y = b[i + 1] - oy, z = b[i + 2] - oz, l = x * q.dx + z * q.dz, k = l * c + y * s - l; o[q.begin + i] = b[i] + k * q.dx; o[q.begin + i + 1] = oy + y * c - l * s; o[q.begin + i + 2] = b[i + 2] + k * q.dz; };
  for (let i = 0; i < q.p0.length; i += 3) { draai(q.p0, i, P, q.X, q.y, q.Z); draai(q.n0, i, N, 0, 0, 0); }
  a.position.needsUpdate = a.normal.needsUpdate = true;
}
