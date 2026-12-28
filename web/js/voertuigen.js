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

function wielGeo(r, b) {
  return new Bouwsel().rol(r, b, RUBBER, 0, 0, 0, Math.PI / 2, 0, r, 18).rol(r * .62, b + .02, VELG, 0, 0, 0, Math.PI / 2, 0, r * .62, 12).doos(r * 1.1, .05, b + .03, '#6d7276', 0, 0, 0).doos(.05, r * 1.1, b + .03, '#6d7276', 0, 0, 0).geo();
}

function vorm(a) {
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
    lak.bij(extrusie(a.lijf, B), '#fff');
    if (a.dicht) rest.bij(extrusie(a.ruit, B * .985), RUIT);
    else {
      rest.bij(extrusie(a.ruit, B * .93, .16), RUIT);
      const y = Math.max(...a.ruit.map(q => q[1])), t = a.ruit.filter(q => q[1] > y - .1).map(q => q[0]), x0 = Math.min(...t), x1 = Math.max(...t);
      lak.doos(x1 - x0 + .06, .05, B * .76, '#fff', (x0 + x1) / 2, y + .02, 0);
      // Raamstijlen in lakkleur
      const sch = [[a.ruit[0], a.ruit[1]], [a.ruit.at(-1), a.ruit.at(-2)]];
      for (const [o, h] of sch) for (const z of [-1, 1]) { const dx = h[0] - o[0], dy = h[1] - o[1]; lak.bij(new THREE.BoxGeometry(Math.hypot(dx, dy), .07, .07), '#fff', (o[0] + h[0]) / 2, (o[1] + h[1]) / 2, z * B * .425, 0, 0, Math.atan2(dy, dx)); }
      lak.doos(.09, y - a.lijf[3][1], .06, '#fff', -.35, (y + a.lijf[3][1]) / 2, B * .425).doos(.09, y - a.lijf[3][1], .06, '#fff', -.35, (y + a.lijf[3][1]) / 2, -B * .425);
    }
    for (const z of [-1, 1]) lak.doos(.14, .13, .2, '#fff', a.ruit.at(-1)[0] - (a.dicht ? .3 : .15), a.dicht ? 1.55 : a.lijf[3][1] + .08, z * (B / 2 + .08));
    rest.doos(a.lang * .9, .16, B * .97, '#1c1e20', 0, .3, 0);
  }
  const h = a.bus ? .75 : a.trekker ? 1.15 : (a.lijf.at(-2)[1] + a.lijf.at(-3)[1]) / 2 - .02, v = a.trekker ? 2 : L, z0 = a.trekker ? .3 : B * .37;
  for (const z of [-1, 1]) rest.doos(.12, .13, a.trekker ? .16 : .34, '#fdf6df', v - .07, h, z * z0).doos(.1, a.dicht ? .4 : .15, a.dicht ? .14 : .3, '#b3120f', a.trekker ? -1.7 : -L + .04, a.trekker ? 1.6 : h + .12, z * (a.trekker ? .9 : B * .4));
  if (!a.trekker) rest.doos(.03, .11, .5, GEEL, -L - .02, a.dicht ? .75 : .55, 0).doos(.03, .11, .5, GEEL, L + .01, .4, 0);
  const wb = a.bus ? .3 : a.trekker ? .5 : .2, wielen = [];
  a.as.forEach((x, i) => { for (const z of [-1, 1]) { const r = a.trekker && i === 0 ? .5 : a.wiel; wielen.push({ x, y: r, z: z * (B / 2 - (a.trekker && i === 0 ? .4 : wb / 2) + .01), r, b: wb, voor: i === 0 }); } });
  return { lak, rest, wielen };
}
const GEEL = '#f2c500';

export const lakmat = kleur => new THREE.MeshPhongMaterial({ color: kleur, shininess: 90, specular: '#556068' });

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
    const { lak, rest, wielen } = vorm(a);
    for (const w of wielen) rest.rol(w.r, w.b, RUBBER, w.x, w.y, w.z, Math.PI / 2, 0, w.r, 10).rol(w.r * .6, w.b + .02, VELG, w.x, w.y, w.z, Math.PI / 2, 0, w.r * .6, 6);
    return { lak: lak.geo(), rest: rest.geo() };
  });
  uit.lakmat = new THREE.MeshPhongMaterial({ shininess: 70, specular: '#48525a' });
  return uit;
}

// --- mensen en fietsen ------------------------------------------------------------
const HUID = ['#e8b995', '#c98f68', '#8a5a3c', '#f0c8a8'], HAAR = ['#3a2a1e', '#6b4a2c', '#b08a50', '#1b1613', '#8e8a84'];
export function maakMens(jas = '#2c5f8a', broek = '#2b303a', k = 0) {
  const g = new THREE.Group(), deel = (b, x, y, z) => { const m = new THREE.Mesh(b.geo(), gekleurd); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 8), huid = HUID[k % 4], haar = HAAR[k % 5];
  g.romp = deel(new Bouwsel().bij(cap(.17, .36), jas, 0, 0, 0).bij(new THREE.SphereGeometry(.115, 12, 10), huid, .01, .5, 0).bij(new THREE.SphereGeometry(.125, 12, 8, 0, 7, 0, 1.75), haar, -.015, .52, 0, 0, 0, .25).rol(.05, .12, huid, 0, .38, 0), 0, 1.12, 0);
  g.benen = [-1, 1].map(s => deel(new Bouwsel().bij(cap(.075, .66), broek, 0, -.42, 0).doos(.26, .09, .1, '#26211d', .05, -.84, 0), 0, .88, s * .095));
  g.armen = [-1, 1].map(s => deel(new Bouwsel().bij(cap(.055, .46), jas, 0, -.26, 0).bij(new THREE.SphereGeometry(.05, 6, 6), huid, 0, -.56, 0), 0, 1.4, s * .23));
  return g;
}
export const FIETSEN = [
  { naam: 'Omafiets', uitleg: 'rechtop, terugtraprem, onverwoestbaar', kleur: '#1b1d20', top: 25, kracht: 1.1, krom: 0 },
  { naam: 'E-bike', uitleg: '25 km/u zonder zweten', kleur: '#3b5568', top: 27, kracht: 2.1, krom: .1 },
  { naam: 'Racefiets', uitleg: 'lycra niet inbegrepen', kleur: '#c4161c', top: 46, kracht: 1.7, krom: .55 },
  { naam: 'Fatbike', uitleg: 'we oordelen niet. Een beetje.', kleur: '#3a3a34', top: 32, kracht: 2.4, krom: 0, dik: 1 },
];
export function maakFiets(f, jas, k) {
  const g = new THREE.Group(), r = f.dik ? .3 : .35, b = new Bouwsel(), buis = (x0, y0, x1, y1, d = .018, kl = f.kleur) => b.rol(d, Math.hypot(x1 - x0, y1 - y0), kl, (x0 + x1) / 2, (y0 + y1) / 2, 0, 0, Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2, d, 6);
  buis(-.52, r, -.08, .32); buis(-.08, .32, -.22, .88); buis(-.52, r, -.2, .78); buis(-.08, .32, .38, .84); buis(-.2, .8, .38, .9); buis(.54, r, .36, 1.02);
  b.doos(.26, .06, .16, '#26211d', -.25, .93, 0).doos(.05, .03, .56, '#333', f.krom > .3 ? .44 : .3, 1.05, 0).doos(.08, .07, .07, '#fdf6df', .47, .86, 0).doos(.05, .06, .06, '#b3120f', -.72, .72, 0);
  if (f.krom < .3) b.doos(.5, .02, .16, '#333', -.55, .76, 0);
  const lijf = new THREE.Mesh(b.geo(), gekleurd); g.add(lijf);
  g.wielen = [-.52, .54].map(x => { const w = new Bouwsel().bij(new THREE.TorusGeometry(r, f.dik ? .055 : .02, 6, 20), RUBBER).rol(.03, .1, VELG, 0, 0, 0, Math.PI / 2); for (let i = 0; i < 6; i++) w.doos(r * 2, .006, .006, '#999', 0, 0, 0, i * .524); const m = new THREE.Mesh(w.geo(), gekleurd); m.position.set(x, r, 0); g.add(m); return m; });
  const p = maakMens(jas, '#2b303a', k); p.position.set(-.24, .1, 0); g.add(p); p.romp.rotation.z = -.12 - f.krom; p.romp.position.x += f.krom * .16; p.armen.forEach(a => { a.rotation.z = .95 - f.krom * .5; a.position.x += f.krom * .3; });
  g.mens = p; g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
/** Benen laten trappen of lopen; fase in radialen. */
export const trap = (g, f) => g.mens.benen.forEach((b, i) => { b.rotation.z = .75 + Math.sin(f + i * Math.PI) * .38; b.position.y = .88; });
export const loop = (m, f, s) => { m.benen.forEach((b, i) => b.rotation.z = Math.sin(f + i * Math.PI) * s); m.armen.forEach((b, i) => b.rotation.z = -Math.sin(f + i * Math.PI) * s * .8); m.romp.position.y = 1.12 + Math.abs(Math.cos(f)) * s * .05; };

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
