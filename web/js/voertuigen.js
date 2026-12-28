// De garage: alle modellen zijn uit vormen opgebouwd, geen echte merken.
import * as THREE from '../vendor/three.module.min.js';
import { Bouwsel, gekleurd } from './vormen.js';

export const LAKKEN = ['#8c9196', '#1b1d20', '#e8e8e4', '#5b6167', '#22344f', '#8f1d1d', '#c9ccce', '#2b2e33', '#3b5568', '#f0efe9', '#6e6a62', '#1f3f35'];

// lijf en ruit: zijprofiel [x, y] met de neus naar +x, in meters.
export const AUTOS = [
  { naam: 'Stadsautootje', uitleg: 'klein, wendbaar, past overal', kleur: '#d7c94b', lang: 3.6, breed: 1.62, wiel: .28, as: [1.15, -1.13], top: 155, trek: 3.4, rem: 9, grip: 7.5,
    lijf: [[-1.78, .3], [-1.8, .78], [-1.7, .95], [.75, .93], [1.55, .78], [1.8, .6], [1.78, .28]], ruit: [[-1.68, .93], [-1.45, 1.45], [.1, 1.46], [.85, .92]] },
  { naam: 'Hatchback', uitleg: 'de standaard Nederlander', kleur: '#8f1d1d', lang: 4.25, breed: 1.78, wiel: .31, as: [1.33, -1.3], top: 190, trek: 4.2, rem: 9.5, grip: 8,
    lijf: [[-2.08, .32], [-2.12, .8], [-2, .98], [.85, .95], [1.85, .8], [2.12, .6], [2.1, .28]], ruit: [[-1.95, .96], [-1.45, 1.44], [.05, 1.46], [.98, .94]] },
  { naam: 'Stationwagen', uitleg: 'met plek voor statieven', kleur: '#22344f', lang: 4.7, breed: 1.82, wiel: .32, as: [1.42, -1.4], top: 210, trek: 4.4, rem: 9.5, grip: 8,
    lijf: [[-2.3, .34], [-2.34, .82], [-2.25, .98], [.95, .95], [2.05, .8], [2.34, .6], [2.32, .28]], ruit: [[-2.2, .96], [-1.85, 1.44], [.05, 1.46], [1.08, .94]] },
  { naam: 'SUV', uitleg: 'hoog, breed, stoeprandproof', kleur: '#5b6167', lang: 4.6, breed: 1.9, wiel: .37, as: [1.38, -1.36], top: 200, trek: 4.4, rem: 9, grip: 7.4,
    lijf: [[-2.24, .42], [-2.29, 1], [-2.18, 1.14], [1, 1.12], [2.05, .98], [2.29, .72], [2.26, .36]], ruit: [[-2.12, 1.12], [-1.75, 1.66], [.05, 1.68], [1.02, 1.1]] },
  { naam: 'Elektrische sedan', uitleg: 'stil en belachelijk snel', kleur: '#e8e8e4', lang: 4.75, breed: 1.88, wiel: .34, as: [1.45, -1.42], top: 225, trek: 8.5, rem: 10, grip: 9, stil: 1,
    lijf: [[-2.3, .34], [-2.37, .8], [-2.3, .98], [1, .92], [2.1, .76], [2.37, .56], [2.34, .28]], ruit: [[-2, .97], [-.95, 1.42], [.1, 1.43], [1.25, .9]] },
  { naam: 'Bestelbus', uitleg: 'pakketje voor de buren', kleur: '#f0efe9', lang: 5.4, breed: 2.02, wiel: .35, as: [1.75, -1.6], top: 165, trek: 3, rem: 8, grip: 6.4,
    lijf: [[-2.66, .4], [-2.7, 2.3], [-2.6, 2.42], [1.05, 2.42], [1.3, 2.3], [1.98, 1.3], [2.6, 1.08], [2.7, .7], [2.68, .34]], ruit: [[1.06, 1.36], [1.06, 2.26], [1.33, 2.24], [2.02, 1.33]], dicht: 1 },
  { naam: 'Sportwagen', uitleg: 'laag, luid, totaal onpraktisch', kleur: '#e8590c', lang: 4.4, breed: 1.9, wiel: .34, as: [1.3, -1.3], top: 290, trek: 9.5, rem: 11, grip: 11,
    lijf: [[-2.16, .26], [-2.2, .78], [-2.05, .9], [.75, .78], [1.9, .62], [2.2, .44], [2.17, .2]], ruit: [[-1.75, .88], [-.75, 1.16], [-.05, 1.18], [.95, .76]] },
  { naam: 'Klassieke bolhoed', uitleg: 'uit 1965, haast heeft hij niet', kleur: '#7fb5b5', lang: 4.05, breed: 1.56, wiel: .33, as: [1.2, -1.2], top: 115, trek: 2.2, rem: 6, grip: 5.5,
    lijf: [[-1.95, .36], [-2.02, .62], [-1.75, .98], [-1.3, 1.12], [.55, 1.08], [1.2, 1.02], [1.75, .82], [2.02, .5], [1.98, .32]], ruit: [[-1.35, 1.1], [-.85, 1.46], [.1, 1.5], [.55, 1.07]] },
  { naam: 'Trekker', uitleg: 'heel Dongen erachter', kleur: '#2f7d3a', lang: 4.4, breed: 2.3, wiel: .85, as: [1.35, -1.05], top: 45, trek: 2.2, rem: 6, grip: 6, terrein: 1, trekker: 1 },
  { naam: 'Lijnbus', uitleg: 'twaalf meter eigen dienstregeling', kleur: '#c9332c', lang: 12, breed: 2.55, wiel: .48, as: [3.3, -2.9], top: 90, trek: 1.8, rem: 5.5, grip: 4.8, bus: 1 },
];

function extrusie(p, breed, taps = 0) {
  const s = new THREE.Shape(p.map(q => new THREE.Vector2(...q))), b = .05;
  const g = new THREE.ExtrudeGeometry(s, { depth: breed - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * .7, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -breed / 2 + b);
  if (taps) { const a = g.attributes.position, y0 = Math.min(...p.map(q => q[1])), y1 = Math.max(...p.map(q => q[1])); for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) * (1 - taps * Math.max(0, (a.getY(i) - y0) / (y1 - y0)))); g.computeVertexNormals(); }
  return g;
}
const RUIT = '#1a2329', RUBBER = '#17181a', VELG = '#a5aaae';

function wielGeo(r, b, grof) {
  if (grof) return new Bouwsel().bij(new THREE.LatheGeometry([[r * .6, -b / 2], [r, -b * .42], [r, b * .42], [r * .6, b / 2]].map(v => new THREE.Vector2(...v)), 11), RUBBER, 0, 0, 0, Math.PI / 2)
    .bij(new THREE.CircleGeometry(r * .62, 11), '#8d9499', 0, 0, b * .47).bij(new THREE.CircleGeometry(r * .62, 11), '#8d9499', 0, 0, -b * .47, 0, Math.PI).geo();
  const q = new Bouwsel(), n = 26, p = [[r * .66, -b / 2], [r * .93, -b / 2], [r, -b * .34], [r, b * .34], [r * .93, b / 2], [r * .66, b / 2]].map(v => new THREE.Vector2(...v));
  q.bij(new THREE.LatheGeometry(p, n), RUBBER, 0, 0, 0, Math.PI / 2).rol(r * .64, b * .5, '#23262a', 0, 0, 0, Math.PI / 2, 0, r * .64, n);
  const spaken = 5;
  for (const z of [-1, 1]) {
    q.bij(new THREE.TorusGeometry(r * .63, r * .045, 6, n), VELG, 0, 0, z * b * .45);
    for (let i = 0; i < spaken; i++) { const a = i / spaken * 6.283, l = r * .56; q.bij(new THREE.BoxGeometry(l, r * .17, .03), VELG, Math.cos(a) * l / 2, Math.sin(a) * l / 2, z * b * .42, 0, 0, a); }
    q.rol(r * .12, .04, '#d6dadd', 0, 0, z * b * .43, Math.PI / 2, 0, r * .12, 8);
  }
  return q.geo();
}

const lijn = (p, x) => { for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const [a, b] = [p[i - 1], p[i]]; return a[1] + (b[1] - a[1]) * Math.max(0, (x - a[0]) / (b[0] - a[0] || 1)); } return p.at(-1)[1]; };
const glad = (p, x, d) => { let s = 0; for (let i = -3; i <= 3; i++) s += lijn(p, x + i * d / 3); return s / 7; };

/** Oppervlak door dwarsdoorsneden heen; elke doorsnede is een rij punten van links onder via het dak naar rechts onder. */
function huid(rijen) {
  const n = rijen[0].length, p = [], idx = [];
  rijen.forEach(r => r.forEach(v => p.push(...v)));
  for (let i = 0; i + 1 < rijen.length; i++) for (let j = 0; j + 1 < n; j++) { const a = i * n + j, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Carrosserie: het zijprofiel uit de garage, met ronde flanken, ingesneden wielkasten en een glazen opbouw. */
function koets(a, lak, rest, grof) {
  const L = a.lang / 2, B = a.breed / 2, lijf = a.lijf, boven = lijf.slice(1, -1).map(q => [...q]), dorpel = Math.min(lijf[0][1], lijf.at(-1)[1]) - .04, hoog = Math.max(...lijf.map(q => q[1]));
  const R = a.wiel + .065, xs = new Set(), stap = grof ? .7 : .11, dun = a.dicht ? .05 : .09;
  for (let x = -L; x <= L; x += stap) xs.add(+x.toFixed(3));
  for (const d of grof ? [.08] : [.02, .05, .1, .17]) { xs.add(+(L - d).toFixed(3)); xs.add(+(d - L).toFixed(3)); } xs.add(L);
  for (const w of a.as) for (const t of grof ? [-1, -.8, 0, .8, 1] : [-1, -.97, -.88, -.7, -.45, -.15, .15, .45, .7, .88, .97, 1]) xs.add(+(w + t * R).toFixed(3));
  const X = [...xs].filter(x => Math.abs(x) <= L).sort((p, q) => p - q);
  const breed = x => { const e = L - Math.abs(x), t = Math.max(0, 1 - e / (a.dicht && x < 0 ? .12 : .62)); return B * (1 - (x > 0 ? .17 : .1) * t * t - (e < .06 ? .05 : 0)); };
  const dak = x => { const e = L - Math.abs(x); return glad(boven, x, .16) - (e < .12 ? Math.pow(1 - e / .12, 2) * .1 : 0); };
  const onder = x => { let y = dorpel + Math.max(0, .1 - (L - Math.abs(x)) * .4); for (const w of a.as) { const d = Math.abs(x - w); if (d < R) y = Math.max(y, a.wiel + Math.sqrt(R * R - d * d)); } return y; };
  const rij = x => {
    const w = breed(x), t = dak(x), o = Math.min(onder(x), t - .1), m = o + (t - o) * .5, k = [[w * .97, o], [w, Math.min(m, o + .08)], [w * 1.0, m], [w * .985, t - Math.min(.2, (t - o) * .3)], [w * .955, t - .055], [w * .89, t - .012], [w * .5, t + .012]];
    if (grof) k.splice(1, 1), k.splice(3, 1);
    return [...k.map(([z, y]) => [x, y, -z]), [x, t + .018, 0], ...k.reverse().map(([z, y]) => [x, y, z])];
  };
  const alle = X.map(rij); lak.bij(huid(alle), '#fff');
  for (const [q, kant] of [[alle[0], -1], [alle.at(-1), 1]]) { // neus en kont dicht
    const p = [], c = [q[0][0], (q[0][1] + q[q.length >> 1][1]) / 2, 0]; for (let i = 0; i + 1 < q.length; i++) p.push(...(kant > 0 ? [c, q[i + 1], q[i]] : [c, q[i], q[i + 1]]).flat()); p.push(...(kant > 0 ? [c, q[0], q.at(-1)] : [c, q.at(-1), q[0]]).flat());
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); lak.bij(g, '#fff');
  }
  // Donkere bak onderin, zodat je door de wielkasten niet naar buiten kijkt.
  rest.doos(a.lang * .95, .2, B * 1.5, '#131416', 0, dorpel + .1, 0); for (const w of a.as) { const t = Math.min(a.wiel + R * .95, dak(w) - .07); rest.doos(R * 2, t - .15, B * 1.36, '#0e0f10', w, (t + .15) / 2, 0); }
  if (!a.dicht) {
    const r = a.ruit, y1 = Math.max(...r.map(q => q[1])), x0 = r[0][0], x3 = r.at(-1)[0], op = r.filter(q => q[1] > y1 - .12).map(q => q[0]), x1 = Math.min(...op), x2 = Math.max(...op);
    const kap = r.map(q => [...q]), ys = x => glad(kap, x, .1), N = grof ? 5 : 22, RX = [...new Set([...Array(N + 1).keys()].map(i => +(x0 + (x3 - x0) * i / N).toFixed(3)).concat([x1, x2]))].sort((p, q) => p - q);
    const deel = x => { const t = Math.max(ys(x), dak(x) - .1), v = dak(x) - .11, u = Math.max(0, Math.min(1, (t - v) / (y1 - v))), w = breed(x) * .93, top = w * (1 - .2 * u); return { v, t, w, top }; };
    const glas = RX.map(x => { const { v, t, w, top } = deel(x); const k = [[w, v], [(w + top) / 2 + .015, (v + t) / 2], [top, t - .05], [top * .93, t - .008], [top * .5, t + .014]]; return [...k.map(([z, y]) => [x, y, -z]), [x, t + .02, 0], ...k.slice().reverse().map(([z, y]) => [x, y, z])]; });
    rest.bij(huid(glas), RUIT);
    // Dak en stijlen in lakkleur, een fractie buiten het glas.
    const uit = (q, d) => q.map(([x, y, z]) => [x, y + d, z * (1 + d * .9)]), dakrij = RX.map((x, i) => [x, uit(glas[i], .012)]).filter(([x]) => x >= x1 - .02 && x <= x2 + .02);
    lak.bij(huid(dakrij.map(([, q]) => q.slice(2, 9))), '#fff');
    const stijl = (xa, xb, br) => { for (const z of [-1, 1]) { const A = deel(xa), C = deel(xb), p = [[xa - br, A.v, A.w * 1.012], [xa + br, A.v, A.w * 1.012], [xb + br * .8, C.t - .03, C.top * 1.02], [xb - br * .8, C.t - .03, C.top * 1.02]].map(([x, y, w]) => [x, y, w * z]), o = z > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.flatMap(i => p[i]), 3)); g.computeVertexNormals(); lak.bij(g, '#fff'); } };
    stijl(x3 - .1, x2 - .02, .055); stijl(x0 + .16, x1 + .06, .13); stijl(-.32, -.36, .045);
    // Deurnaden en grepen
    const zij = (x, y0, h, b, k) => { for (const z of [-1, 1]) rest.doos(b, h, .012, k, x, y0 + h / 2, z * (breed(x) * .998)); };
    for (const x of [x3 - .16, -.34, ...(a.lang > 4 ? [Math.max(x0 + .45, a.as[1] + R * .55)] : [])]) zij(x, dorpel + .16, dak(x) - dorpel - .3, .012, '#0c0d0e');
    for (const x of [-.18, ...(a.lang > 4 ? [-.98] : [])]) zij(x, dak(x) - .19, .028, .17, '#2c3034');
  } else {
    rest.bij(extrusie(a.ruit, a.breed * .985), RUIT);
    for (const z of [-1, 1]) { rest.doos(.014, 1.7, .012, '#8b8f92', .15, 1.25, z * B * .999); rest.doos(1.7, .03, .014, '#8b8f92', -.85, 1.3, z * B * .999); } rest.doos(.012, 1.7, .014, '#8b8f92', -L + .012, 1.3, 0);
  }
  // Voorkant: grille, koplampen, bumperspleet. Achter: lampen, bumper, kenteken.
  const yk = Math.min(dak(L - .3) - .14, a.dicht ? .95 : 9), bol = (b, k, x, y, z, l, h, d, ry = 0) => { const g = new THREE.SphereGeometry(.5, grof ? 5 : 12, grof ? 4 : 8); g.scale(l, h, d); b.bij(g, k, x, y, z, 0, ry); };
  rest.doos(.05, .1, B * .95, '#14171a', L - .028, yk - .05, 0).doos(.05, .13, B * 1.25, '#101214', L - .03, dorpel + .16, 0);
  if (!grof) rest.doos(.02, .012, B * .9, '#b9bec2', L + .002, yk - .05, 0);
  const ha = a.dicht ? 1.05 : Math.max(dak(-L + .2) - .17, .62);
  for (const z of [-1, 1]) {
    bol(rest, '#fffbea', L - .145, yk, z * B * .73, .34, .13, .36, z * .5); if (!grof) bol(rest, '#3a3f44', L - .23, yk - .005, z * B * .73, .3, .17, .43, z * .5);
    if (a.dicht) rest.doos(.04, .46, .13, '#a81410', -L + .01, ha, z * B * .88); else { bol(rest, '#a81410', -L + .13, ha, z * B * .78, .26, .14, .36, -z * .35); }
    // Spiegels
    const xs = a.ruit.at(-1)[0] - (a.dicht ? .3 : .2), y = a.dicht ? 1.5 : dak(xs) + .07; bol(lak, '#fff', xs, y, z * (B + .1), .12, .15, .22); rest.doos(.05, .04, .12, '#1b1d1f', xs + .02, y - .05, z * (B + .01));
  }
  rest.doos(.04, .09, B * 1.3, '#191b1d', -L + .015, dorpel + .13, 0).doos(.03, .11, .52, GEEL, -L - .008, a.dicht ? .72 : ha - .17, 0).doos(.03, .11, .52, GEEL, L + .004, dorpel + .19, 0);
  if (!grof) for (const y of [ha - .17, dorpel + .19]) rest.doos(.034, .06, .4, '#26231a', y === ha - .17 ? -L - .009 : L + .005, a.dicht && y !== dorpel + .19 ? .72 : y, 0);
}

function vorm(a, grof) {
  const lak = new Bouwsel(), rest = new Bouwsel(), L = a.lang / 2, B = a.breed;
  if (a.bus) {
    lak.bij(extrusie([[-6, .35], [-6, 2.95], [-5.8, 3.05], [5.75, 3.05], [6, 2.8], [6, .35]], B), '#fff');
    rest.doos(11.2, 1.05, B + .02, RUIT, -.2, 1.95, 0).doos(.06, 1.7, B - .3, RUIT, 5.99, 1.75, 0).doos(.06, 1, B - .5, RUIT, -5.99, 2.1, 0);
    for (const x of [4.9, 0]) rest.doos(1.25, 2.1, .03, '#28343b', x, 1.45, B / 2 + .005);
    rest.doos(2.6, .3, 1.8, '#dfe1e0', -2, 3.15, 0);
    for (let i = -4; i < 4; i++) rest.doos(.07, 1.05, B + .03, '#111417', i * 1.4 - .6, 1.95, 0);
  } else if (a.trekker) {
    lak.doos(1.9, .75, .8, '#fff', 1.05, 1.15, 0).doos(1.4, .12, 1.5, '#fff', -.75, 2.72, 0);
    rest.doos(1.25, 1.35, 1.3, RUIT, -.75, 1.98, 0).doos(3.6, .35, .6, '#26292b', .1, .75, 0).rol(.05, .9, '#333', .9, 1.95, .25);
    for (const z of [-1, 1]) lak.doos(1.3, .1, .5, '#fff', -1.05, 1.78, z * .9);
  } else {
    koets(a, lak, rest, grof);
  }
  const h = a.bus ? .75 : a.trekker ? 1.15 : (a.lijf.at(-2)[1] + a.lijf.at(-3)[1]) / 2 - .02, v = a.trekker ? 2 : L, z0 = a.trekker ? .3 : B * .37;
  if (a.bus || a.trekker) for (const z of [-1, 1]) rest.doos(.12, .13, a.trekker ? .16 : .34, '#fdf6df', v - .07, h, z * z0).doos(.1, a.dicht ? .4 : .15, a.dicht ? .14 : .3, '#b3120f', a.trekker ? -1.7 : -L + .04, a.trekker ? 1.6 : h + .12, z * (a.trekker ? .9 : B * .4));
  if (a.bus) rest.doos(.03, .11, .5, GEEL, -L - .02, a.dicht ? .75 : .55, 0).doos(.03, .11, .5, GEEL, L + .01, .4, 0);
  const wb = a.bus ? .3 : a.trekker ? .5 : .2, wielen = [];
  a.as.forEach((x, i) => { for (const z of [-1, 1]) { const r = a.trekker && i === 0 ? .5 : a.wiel; wielen.push({ x, y: r, z: z * (B / 2 - (a.trekker && i === 0 ? .4 : wb / 2) + .01), r, b: wb, voor: i === 0 }); } });
  return { lak, rest, wielen };
}
const GEEL = '#f2c500';

export const lakmat = kleur => new THREE.MeshPhongMaterial({ color: kleur, shininess: 110, specular: '#7a858d', side: THREE.DoubleSide });

/** Bestuurbaar model met draaiende wielen. */
export function maakAuto(a, kleur = a.kleur) {
  const g = new THREE.Group(), { lak, rest, wielen } = vorm(a), kast = new THREE.Group();
  const m = new THREE.Mesh(lak.geo(), lakmat(kleur)), n = new THREE.Mesh(rest.geo(), gekleurd);
  kast.add(m, n); g.add(kast);
  g.wielen = wielen.map(w => { const d = new THREE.Group(), q = new THREE.Mesh(wielGeo(w.r, w.b), gekleurd); d.position.set(w.x, w.y, w.z); d.add(q); g.add(d); return { d, q, ...w }; });
  g.kast = kast; g.lak = m;
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return g;
}

/** Zelfde auto's, wielen vast, voor het verkeer en de parkeervakken. */
export function autoVormen() {
  const uit = AUTOS.slice(0, 8).map(a => {
    const { lak, rest, wielen } = vorm(a, true);
    for (const w of wielen) rest.bijkleur(wielGeo(w.r, w.b, true), w.x, w.y, w.z);
    return { lak: lak.geo(), rest: rest.geo() };
  });
  uit.lakmat = new THREE.MeshPhongMaterial({ shininess: 90, specular: '#5f6a72', side: THREE.DoubleSide });
  return uit;
}

// --- mensen en fietsen ------------------------------------------------------------
const HUID = ['#e8b995', '#c98f68', '#8a5a3c', '#f0c8a8'], HAAR = ['#3a2a1e', '#6b4a2c', '#b08a50', '#1b1613', '#8e8a84'];
/** Mens van 1,75 m. Benen hebben een knie: benen[i] is het bovenbeen, benen[i].knie het onderbeen. */
export function maakMens(jas = '#2c5f8a', broek = '#2b303a', k = 0) {
  const g = new THREE.Group(), deel = (b, x, y, z, ouder = g) => { const m = new THREE.Mesh(b.geo(), gekleurd); m.position.set(x, y, z); m.castShadow = true; ouder.add(m); return m; };
  const cap = (r, l, s = 8) => new THREE.CapsuleGeometry(r, l, 3, s), vlees = HUID[k % 4], haar = HAAR[k % 5], lijf = p => { const q = new THREE.LatheGeometry(p.map(v => new THREE.Vector2(...v)), 12); q.scale(.66, 1, 1); return q; }, ei = (r, x, y, z) => { const q = new THREE.SphereGeometry(r, 12, 10); q.scale(x, y, z); return q; };
  const b = new Bouwsel().bij(lijf([[0, -.27], [.155, -.27], [.17, -.2], [.15, -.02], [.185, .16], [.2, .27], [.15, .35], [.06, .385], [0, .39]]), jas)
    .rol(.052, .12, vlees, .005, .41, 0, 0, 0, .048, 8).bij(ei(.1, .98, 1.22, .84), vlees, .015, .545, 0).bij(ei(.018, 1.3, 1, .8), vlees, .115, .53, 0)
    .bij(new THREE.TorusGeometry(.062, .022, 5, 12), jas, .004, .37, 0, Math.PI / 2);
  // Haar: kapje, met bij een deel van de mensen een langer kapsel.
  const h = new THREE.SphereGeometry(.108, 12, 8, 0, 7, 0, 1.7); h.scale(1, 1.2, .92); b.bij(h, haar, -.008, .56, 0, 0, 0, .3);
  if (k % 3 === 1) b.bij(ei(.1, .62, 1.5, .95), haar, -.062, .48, 0); if (k % 3 === 2) b.bij(ei(.045, 1, 1, 1), haar, -.11, .6, 0);
  g.romp = deel(b, 0, 1.12, 0);
  g.benen = [-1, 1].map(s => {
    const d = deel(new Bouwsel().bij(cap(.078, .3), broek, 0, -.2, 0), 0, .88, s * .088);
    d.knie = deel(new Bouwsel().bij(cap(.058, .3), broek, 0, -.19, 0).bij(ei(.055, 2.3, .85, .85), '#26211d', .055, -.41, 0).doos(.21, .02, .075, '#d9d6cf', .055, -.447, 0), 0, -.42, 0, d); return d;
  });
  g.armen = [-1, 1].map(s => deel(new Bouwsel().bij(cap(.05, .2), jas, 0, -.13, 0).bij(cap(.043, .2), jas, .03, -.38, 0, 0, 0, .22).bij(ei(.045, .8, 1.25, .6), vlees, .06, -.55, 0), 0, 1.42, s * .215));
  return g;
}
export const FIETSEN = [
  { naam: 'Omafiets', uitleg: 'rechtop, terugtraprem, onverwoestbaar', kleur: '#1b1d20', top: 25, kracht: 1.1, krom: 0 },
  { naam: 'E-bike', uitleg: '25 km/u zonder zweten', kleur: '#3b5568', top: 27, kracht: 2.1, krom: .1 },
  { naam: 'Racefiets', uitleg: 'lycra niet inbegrepen', kleur: '#c4161c', top: 46, kracht: 1.7, krom: .55 },
  { naam: 'Fatbike', uitleg: 'we oordelen niet. Een beetje.', kleur: '#3a3a34', top: 32, kracht: 2.4, krom: 0, dik: 1 },
];
export function maakFiets(f, jas, k, broek = '#2b303a') {
  const g = new THREE.Group(), r = f.dik ? .3 : .35, b = new Bouwsel(), buis = (x0, y0, x1, y1, d = .018, kl = f.kleur) => b.rol(d, Math.hypot(x1 - x0, y1 - y0), kl, (x0 + x1) / 2, (y0 + y1) / 2, 0, 0, Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2, d, 6);
  buis(-.52, r, -.08, .32); buis(-.08, .32, -.22, .88); buis(-.52, r, -.2, .78); buis(-.08, .32, .38, .84); buis(-.2, .8, .38, .9); buis(.54, r, .36, 1.02);
  // Spatborden, kettingkast en jasbeschermer
  if (f.krom < .3) { for (const x of [-.52, .54]) b.bij(new THREE.TorusGeometry(r + .035, .016, 5, 14, x > 0 ? 1.9 : 2.5), f.kleur, x, r, 0, 0, 0, x > 0 ? .75 : .7); b.doos(.5, .11, .03, '#22252a', -.3, r - .01, .06); }
  b.rol(.075, .02, '#777', -.08, .32, .045, Math.PI / 2, 0, .075, 12);
  buis(.36, 1.0, f.krom > .3 ? .46 : .3, 1.06, .014, '#aab0b4');
  b.doos(.26, .06, .16, '#26211d', -.25, .93, 0).doos(.05, .03, .56, '#333', f.krom > .3 ? .44 : .3, 1.05, 0).doos(.08, .07, .07, '#fdf6df', .47, .86, 0).doos(.05, .06, .06, '#b3120f', -.72, .72, 0);
  if (f.krom < .3) b.doos(.5, .02, .16, '#333', -.55, .76, 0);
  const lijf = new THREE.Mesh(b.geo(), gekleurd); g.add(lijf);
  g.wielen = [-.52, .54].map(x => { const w = new Bouwsel().bij(new THREE.TorusGeometry(r, f.dik ? .055 : .02, 6, 20), RUBBER).rol(.03, .1, VELG, 0, 0, 0, Math.PI / 2); for (let i = 0; i < 6; i++) w.doos(r * 2, .006, .006, '#999', 0, 0, 0, i * .524); const m = new THREE.Mesh(w.geo(), gekleurd); m.position.set(x, r, 0); g.add(m); return m; });
  const p = maakMens(jas, broek, k); p.position.set(-.24, .1, 0); g.add(p); p.romp.rotation.z = -.12 - f.krom; p.romp.position.x += f.krom * .16; p.armen.forEach(a => { a.rotation.z = .74 - f.krom * .15; a.position.x += f.krom * .3; });
  g.trapper = new THREE.Mesh(new Bouwsel().doos(.17, .025, .02, '#8d9398', .085, 0, .1).doos(.17, .025, .02, '#8d9398', -.085, 0, -.1).doos(.1, .03, .1, '#1c1e20', .17, 0, .15).doos(.1, .03, .1, '#1c1e20', -.17, 0, -.15).geo(), gekleurd); g.trapper.position.set(-.08, .32, 0); g.add(g.trapper);
  g.mens = p; trap(g, .6); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
/** Benen laten trappen of lopen; fase in radialen. */
export function trap(g, f) {
  // Voet op het pedaal: hoeken van heup en knie uit de driehoek bovenbeen, onderbeen, afstand.
  g.trapper.rotation.z = -f;
  g.mens.benen.forEach((b, i) => {
    const a = -f + (i ? 0 : Math.PI), x = -.08 + Math.cos(a) * .17 + .24 - .05, y = .32 + Math.sin(a) * .17 + .1 - .1 - .88, d = Math.min(.835, Math.hypot(x, y)), A = .42, B = .42;
    const heup = Math.acos(Math.max(-1, Math.min(1, (A * A + d * d - B * B) / (2 * A * d)))), knie = Math.acos(Math.max(-1, Math.min(1, (A * A + B * B - d * d) / (2 * A * B))));
    b.rotation.z = Math.atan2(x, -y) + heup; b.knie.rotation.z = knie - Math.PI;
  });
}
export const loop = (m, f, s) => { m.benen.forEach((b, i) => { const p = f + i * Math.PI; b.rotation.z = Math.sin(p) * s; b.knie.rotation.z = -Math.max(0, Math.cos(p + .5)) * s * 1.25 - s * .08; }); m.armen.forEach((b, i) => b.rotation.z = -Math.sin(f + i * Math.PI) * s * .8); m.romp.position.y = 1.12 + Math.abs(Math.cos(f)) * s * .05; };

export function maakVliegtuig(kleur = '#c4161c') {
  const g = new THREE.Group(), b = new Bouwsel(), W = '#eeeeea';
  b.bij(new THREE.CapsuleGeometry(.58, 2.4, 6, 14), W, .5, 0, 0, 0, 0, Math.PI / 2).bij(new THREE.CylinderGeometry(.5, .13, 3.6, 12), W, -2.7, .12, 0, 0, 0, -Math.PI / 2)
    .doos(1.5, .62, .98, RUIT, .55, .55, 0).doos(1.5, .12, 10.6, W, .5, .98, 0).doos(.5, .13, 10.7, kleur, 1.05, .98, 0)
    .doos(.8, .08, 3.3, W, -4.2, .2, 0).doos(.9, 1.35, .09, kleur, -4.3, .85, 0, .25).doos(5.4, .1, 1.18, kleur, -.6, 0, 0);
  for (const z of [-1, 1]) b.bij(new THREE.CylinderGeometry(.035, .035, 2.1, 6), '#999', .6, .25, z * 1.35, z * 1.05).rol(.24, .16, RUBBER, .2, -.95, z * 1.1, Math.PI / 2).doos(.08, .6, .08, '#999', .2, -.7, z * .85);
  b.rol(.2, .14, RUBBER, 2, -.98, 0, Math.PI / 2).doos(.08, .6, .08, '#999', 2, -.65, 0);
  g.add(new THREE.Mesh(b.geo(), gekleurd));
  g.prop = new THREE.Mesh(new Bouwsel().doos(.06, 1.9, .14, '#1c1c1c', 0, 0, 0).rol(.12, .3, kleur, .05, 0, 0, 0, Math.PI / 2, .02).geo(), gekleurd); g.prop.position.x = 2.42; g.add(g.prop);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/** Bus van de dienstregeling, met lijnfilm. */
export function maakLijnbus(tekst) {
  const g = maakAuto(AUTOS[9], '#e9e7e1'), c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const x = c.getContext('2d'); x.fillStyle = '#101010'; x.fillRect(0, 0, 512, 64); x.fillStyle = '#ffb320'; x.font = '700 44px Overpass, Arial'; x.textAlign = 'center'; x.fillText(tekst, 256, 48, 496);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.MeshBasicMaterial({ map: t });
  for (const [px, pz, r, l] of [[6.06, 0, Math.PI / 2, 2.1], [3.2, 1.32, 0, 2], [-6.06, 0, -Math.PI / 2, 1.3]]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(l, l / 8), m); p.position.set(px, 2.78, pz); p.rotation.y = r; g.kast.add(p); }
  const s = new THREE.Mesh(new THREE.BoxGeometry(11.6, .5, 2.6), new THREE.MeshLambertMaterial({ color: '#7a1f6d' })); s.position.set(-.1, .95, 0); g.kast.add(s);
  return g;
}
