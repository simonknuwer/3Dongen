// Verkeer rond de speler: zoveel auto's, fietsers en voetgangers als er bij dit uur horen.
import * as THREE from '../vendor/three.module.min.js';
import { autoVormen, maakMens, maakFiets, FIETSEN, LAKKEN } from './voertuigen.js';
import { gekleurd } from './vormen.js';

const RANG = { primary: 6, primary_link: 5, secondary: 5, tertiary: 4, tertiary_link: 4, unclassified: 3, residential: 2, living_street: 1, service: 0, cycleway: 1, track: 0 };
const mat4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), een = new THREE.Vector3(1, 1, 1), op = new THREE.Vector3(0, 1, 0), nul = new THREE.Matrix4().makeScale(0, 0, 0), kleur = new THREE.Color();
const SOORT = { auto: 1, fiets: 2, voet: 4 };
const JASSEN = ['#2c5f8a', '#7a2e2e', '#33393f', '#c9a227', '#4d6b3c', '#8a8f94', '#b5533c', '#1f2a44', '#d8d5cc', '#5b3a66'];

// Zachte ronde vlek voor koplampen en achterlichten.
const rond = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), v = g.createRadialGradient(32, 32, 0, 32, 32, 32); v.addColorStop(0, '#fff'); v.addColorStop(.3, '#fffc'); v.addColorStop(1, '#fff0'); g.fillStyle = v; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();

export class Net {
  constructor(d) {
    this.knopen = d.knopen; this.kanten = d.kanten; this.plekken = d.plekken;
    this.uit = d.knopen.map(() => []);
    this.raster = new Map();
    d.kanten.forEach((k, i) => {
      k.i = i; k.cum = [0]; k.r = RANG[k.h] ?? 0;
      for (let j = 1; j < k.p.length; j++) k.cum.push(k.cum[j - 1] + Math.hypot(k.p[j][0] - k.p[j - 1][0], k.p[j][1] - k.p[j - 1][1]));
      k.l = Math.max(.5, k.cum.at(-1)); k.w ??= k.m & 1 ? 5 : 2.2; k.c ??= 0;
      k.mx = k.p.reduce((s, p) => s + p[0], 0) / k.p.length; k.mz = k.p.reduce((s, p) => s + p[1], 0) / k.p.length;
      this.uit[k.a].push([k, 1]); this.uit[k.b].push([k, -1]);
      for (let j = 1; j < k.p.length; j++) { const [ax, az] = k.p[j - 1], [bx, bz] = k.p[j]; for (let x = Math.floor((Math.min(ax, bx) - 15) / 50); x <= Math.floor((Math.max(ax, bx) + 15) / 50); x++) for (let z = Math.floor((Math.min(az, bz) - 15) / 50); z <= Math.floor((Math.max(az, bz) + 15) / 50); z++) { const s = x * 10007 + z; (this.raster.get(s) || this.raster.set(s, []).get(s)).push([k, j]); } }
    });
    // Verkeerslichten binnen 45 m horen bij één regeling.
    this.sein = new Map(); let g = 0;
    d.knopen.forEach((k, i) => { if (!k[2] || this.sein.has(i)) return; g++; d.knopen.forEach((q, j) => { if (q[2] && !this.sein.has(j) && Math.hypot(q[0] - k[0], q[1] - k[1]) < 45) this.sein.set(j, g); }); });
  }
  punt(k, s) { // plek en richting op een kant
    let j = 1; while (j < k.p.length - 1 && k.cum[j] < s) j++;
    const a = k.p[j - 1], b = k.p[j], l = k.cum[j] - k.cum[j - 1] || 1, t = Math.max(0, Math.min(1, (s - k.cum[j - 1]) / l));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  dichtst(x, z, masker = 3, max = 25, richt = null) {
    let beste = null, bd = max;
    for (const [k, j] of this.raster.get(Math.floor(x / 50) * 10007 + Math.floor(z / 50)) || []) {
      if (!(k.m & masker)) continue;
      const a = k.p[j - 1], b = k.p[j], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)), l = Math.sqrt(L);
      if (richt && Math.abs((dx * richt[0] + dz * richt[1]) / l) < .8) continue;
      const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z);
      if (d < bd) { bd = d; beste = { k, x: px, z: pz, dx: dx / l, dz: dz / l, s: k.cum[j - 1] + t * l, d }; }
    }
    return beste;
  }
  /** Zijwaartse plek op de weg, + is links van de getekende richting. */
  baan(k, r, soort) {
    if (soort === 'auto') return k.een ? k.c : k.c - r * (k.fl && k.fr ? Math.min(k.w / 4, 1) : k.w > 4.4 ? k.w / 4 : k.w * .12); // tussen de fietsstroken door
    if (soort === 'fiets' && (r > 0 ? k.fr : k.fl)) return r > 0 ? k.fr : k.fl; // op de fietsstrook
    if (soort === 'fiets') return k.h === 'cycleway' || !(k.m & 1) ? k.c - (k.een && r > 0 ? 0 : r * Math.min(.7, k.w / 4)) : k.c - r * Math.max(.5, k.w / 2 - .6);
    return 0;
  }
  groen(knoop, dx, dz, t) {
    const g = this.sein.get(knoop); if (!g) return 1;
    const f = (t + g * 11) % 46, ns = Math.abs(dz) > Math.abs(dx);
    return ns ? (f < 18 ? 1 : f < 21 ? .5 : 0) : (f > 23 && f < 41 ? 1 : f >= 41 && f < 44 ? .5 : 0);
  }
}

// Mensen lopen en trappen in de shader: elk hoekpunt weet om welk scharnier het zwaait.
function levend(groep, basis) {
  const p = [], n = [], c = [], d = [];
  groep.updateMatrixWorld(true);
  const mens = groep.mens || groep, k = new THREE.Vector3();
  groep.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    const been = mens.benen.includes(o.parent) ? o.parent : o, b = mens.benen.indexOf(been), a = groep.mens ? -1 : mens.armen.indexOf(o); been.getWorldPosition(k);
    const s = b >= 0 ? (b ? -1 : 1) : a >= 0 ? (a ? .8 : -.8) : 0;
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); c.push(...g.attributes.color.array);
    for (let i = 0; i < g.attributes.position.count; i++) { const q = i * 3, wit = g.attributes.color.array; d.push(s * basis, k.x, k.y, wit[q] > .99 && wit[q + 2] > .99 ? wit[q + 1] > .99 ? 1 : .5 : 0); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('aDeel', new THREE.Float32BufferAttribute(d, 4));
  return g;
}
function levendMateriaal() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = s => {
    s.vertexShader = 'attribute vec4 aDeel; attribute float aFase; attribute vec3 aJas;\n' + s.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\nif(aDeel.w>.8) vColor.rgb=aJas; else if(aDeel.w>.3) vColor.rgb=mix(vec3(.02,.025,.045),aJas.brg,.22);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float h=sin(aFase)*aDeel.x, c=cos(h), s=sin(h); vec2 q=transformed.xy-aDeel.yz; transformed.xy=aDeel.yz+vec2(c*q.x-s*q.y,s*q.x+c*q.y); }');
  };
  return m;
}

export class Verkeer {
  constructor(scene, wereld, net, cijfers) {
    Object.assign(this, { scene, wereld, net, cijfers }); this.lijst = []; this.t = 0; this.tel = 0; this.factor = 1; this.hinder = [];
    this.max = { auto: 110, fiets: 70, voet: 80 };
    // Winkels en scholen trekken voetgangers en fietsers.
    this.net.kanten.forEach(k => { let n = 0; for (const [, s, x, z] of net.plekken) if (Math.hypot(k.mx - x, k.mz - z) < 90) n += s === 'school' ? 2 : 1; k.trek = 1 + Math.min(4, n * .5); });
    this.autos = autoVormen();
    const inst = (g, m, n) => { const q = new THREE.InstancedMesh(g, m, n); q.frustumCulled = false; q.castShadow = true; q.count = 0; scene.add(q); return q; };
    this.am = this.autos.map(a => ({ lak: inst(a.lak, this.autos.lakmat, 60), rest: inst(a.rest, gekleurd, 60) }));
    const mens = maakMens('#ffffff', '#ff00ff', 1), lm = levendMateriaal();
    this.lm = {}; for (const [s, g, n] of [['voet', levend(mens, .5), this.max.voet], ['fiets', levend((() => { const f = maakFiets(FIETSEN[0], '#ffffff', 1, '#ff00ff'); f.mens.benen.forEach(b => { b.rotation.z = .78; b.knie.rotation.z = -.95; }); return f; })(), .38), this.max.fiets]]) {
      g.setAttribute('aFase', new THREE.InstancedBufferAttribute(new Float32Array(n), 1)); g.setAttribute('aJas', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
      this.lm[s] = inst(g, lm, n); this.lm[s].castShadow = false;
    }
    const punten = (k, m) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600), 3)); const p = new THREE.Points(g, new THREE.PointsMaterial({ color: k, size: m, map: rond, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); p.frustumCulled = false; scene.add(p); return p; };
    this.seinp = punten('#fff', .5); this.seinp.material.vertexColors = true; this.seinp.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(600), 3));
    this.voor = punten('#fff3d6', .55); this.achter = punten('#ff2a1a', .38);
  }

  /** Voertuigen per uur op deze kant, voor dit tijdstip. */
  intensiteit(k, soort, dag, uur) {
    const c = this.cijfers, e = c.straten[k.n]?.[soort] ?? c.etmaal[k.h]?.[soort] ?? c.etmaal[k.h?.replace('_link', '')]?.[soort] ?? 0;
    const u = c.uren[dag][soort], som = this['som' + dag + soort] ??= u.reduce((a, b) => a + b, 0), h = Math.floor(uur), f = uur - h - .5, a = u[h], b = u[(h + (f < 0 ? 23 : 1)) % 24];
    return e * (soort === 'auto' ? 1 : k.trek || 1) * c.dagfactor[soort][dag] * (a + (b - a) * Math.abs(f)) / som;
  }

  plan(x, z, dag, uur, R) {
    this.doel = {};
    for (const s of ['auto', 'fiets', 'voet']) {
      const l = [], ms = { auto: 0, fiets: 4.4, voet: 1.35 }[s], r = s === 'auto' ? R : Math.min(R, 330); let som = 0;
      for (const k of this.net.kanten) {
        const mag = k.m & SOORT[s] || (s === 'voet' && (k.vl != null || k.vr != null));
        if (!mag || k.h === 'steps') continue;
        const d = Math.hypot(k.mx - x, k.mz - z); if (d > r) continue;
        const q = this.intensiteit(k, s, dag, uur) * this.factor / 3600 / (ms || k.v / 3.6 * .85) * k.l;
        if (q > 0) { som += q; l.push([k, som]); }
      }
      this.doel[s] = { l, som, n: Math.min(this.max[s], Math.floor(som + (this.rest ??= Math.random()))), r };
    }
  }

  maak(s, P, eerste) {
    const D = this.doel[s]; if (!D.l.length) return;
    for (let poging = 0; poging < 6; poging++) {
      const w = Math.random() * D.som, k = D.l.find(q => q[1] >= w)?.[0]; if (!k) return;
      const r = k.een && s !== 'voet' ? 1 : Math.random() < .5 ? 1 : -1, pos = Math.random() * k.l, [x, z] = this.net.punt(k, r > 0 ? pos : k.l - pos), d = Math.hypot(x - P.x, z - P.z);
      // Niet voor je neus laten verschijnen.
      if (!eerste && d < D.r * .55) continue; if (eerste && d < 12) continue;
      if (this.lijst.some(a => a.k === k && a.r === r && a.soort === s && Math.abs(a.s - pos) < (s === 'auto' ? 10 : 2))) continue;
      const m = Math.random() * 100 | 0, a = { soort: s, k, r, s: pos, v: 0, m: s === 'auto' ? this.wereld.kies(m) : 0, kl: new THREE.Color(s === 'auto' ? LAKKEN[m % LAKKEN.length] : JASSEN[m % JASSEN.length]), aard: .88 + Math.random() * .24, uit: 0, fase: m, wacht: 0, x: 0, z: 0, h: 0, nieuw: true };
      a.L = s === 'auto' ? 4.4 : s === 'fiets' ? 1.8 : .5; a.kant = Math.random() < .5 ? 'vl' : 'vr'; a.v = this.wens(a) * .8; this.kiesVolgende(a); this.lijst.push(a); return;
    }
  }
  wens(a) { return a.soort === 'auto' ? a.k.v / 3.6 * (a.k.h === 'service' ? .6 : .93) * a.aard : (a.soort === 'fiets' ? 4.6 : 1.35) * a.aard; }

  kiesVolgende(a) {
    const n = a.r > 0 ? a.k.b : a.k.a, e = this.net.punt(a.k, a.r > 0 ? a.k.l : 0), ex = e[2] * a.r, ez = e[3] * a.r; let som = 0; const l = [];
    for (const [k, r] of this.net.uit[n]) {
      if (k === a.k) continue;
      if (a.soort === 'voet' ? !(k.m & 4 || k.vl != null || k.vr != null) : !(k.m & SOORT[a.soort])) continue;
      if (k.een && r < 0 && a.soort !== 'voet' && !(a.soort === 'fiets' && k.fe)) continue;
      const b = this.net.punt(k, r > 0 ? 0 : k.l), c = b[2] * r * ex + b[3] * r * ez, e_ = this.cijfers.etmaal[k.h]?.[a.soort] ?? 20;
      const w = (e_ + 5) * Math.pow(.25 + (c + 1) / 2, 2.2); som += w; l.push([k, r, som, c]);
    }
    const w = Math.random() * som, q = l.find(q => q[2] >= w);
    a.nk = q ? q[0] : a.k; a.nr = q ? q[1] : -a.r; a.bocht = q ? q[3] : -1; a.knoop = n; a.aantal = l.length;
  }

  update(dt, P, dag, uur, nacht, R, tijdS) {
    this.t += dt; dt = Math.min(dt, .1);
    if ((this.tel -= dt) < 0 || !this.doel) { this.tel = 2; this.plan(P.x, P.z, dag, uur, R); }
    const aantal = { auto: 0, fiets: 0, voet: 0 };
    this.lijst = this.lijst.filter(a => { const d = Math.hypot(a.x - P.x, a.z - P.z), weg = !a.nieuw && (d > this.doel[a.soort].r * 1.25 + 60 || (aantal[a.soort] >= this.doel[a.soort].n * 1.15 + 2 && d > 160)); if (!weg) aantal[a.soort]++; return !weg; });
    for (const s in aantal) { const mis = this.doel[s].n - aantal[s]; for (let i = 0; i < Math.min(mis, this.vol ? 2 : 200); i++) this.maak(s, P, !this.vol); }
    this.vol = true;
    const rij = new Map(), naarKnoop = new Map();
    for (const a of this.lijst) { const s = a.k.i * 4 + (a.r > 0 ? 0 : 2) + (a.soort === 'auto' ? 0 : 1); if (a.soort === 'voet') continue; (rij.get(s) || rij.set(s, []).get(s)).push(a); if (a.soort === 'auto') (naarKnoop.get(a.knoop) || naarKnoop.set(a.knoop, []).get(a.knoop)).push(a); }
    for (const l of rij.values()) l.sort((a, b) => a.s - b.s);
    for (const a of this.lijst) this.stap(a, dt, rij, naarKnoop, tijdS);
    this.teken(nacht); this.tekenSeinen(tijdS, P);
  }

  /** Raakt een cirkel een rijdende auto, bus, fietser of voetganger? Geeft de duw en de snelheid van de ander. */
  botsing(x, z, r, vx, vz) {
    let uit = null;
    const toets = (o, L, B, massa) => {
      const c = Math.cos(o.h), s = -Math.sin(o.h), ex = x - o.x, ez = z - o.z, half = Math.max(0, L / 2 - B), t = Math.max(-half, Math.min(half, ex * c + ez * s)), px = ex - c * t, pz = ez - s * t, e = Math.hypot(px, pz) || 1e-3, R = r + B;
      if (e >= R) return; const nx = px / e, nz = pz / e; uit = { dx: nx * (R - e), dz: nz * (R - e), vx: c * o.v, vz: s * o.v, massa };
      const dicht = -((vx - c * o.v) * nx + (vz - s * o.v) * nz);
      if (dicht > .3 && o.lijf) { o.stuk = 2.5 + Math.min(4, dicht * .3); const duw = Math.min(6, dicht * (1 - massa)); o.sx = (o.sx || 0) - nx * duw; o.sz = (o.sz || 0) - nz * duw; }
    };
    for (const a of this.lijst) {
      if (Math.abs(a.x - x) > 7 || Math.abs(a.z - z) > 7) continue; a.lijf = 1;
      a.soort === 'auto' ? toets(a, a.L + .1, .88, .62) : a.soort === 'fiets' ? toets(a, 1.8, .28, .22) : toets(a, .5, .22, .12);
    }
    for (const b of this.bussen?.() || []) if (Math.abs(b.x - x) < 9 && Math.abs(b.z - z) < 9) toets({ x: b.x, z: b.z, h: b.h, v: b.v || 0 }, 12, 1.27, .95);
    return uit;
  }

  tekenSeinen(t, P) {
    let n = 0; const p = this.seinp.geometry.attributes.position, c = this.seinp.geometry.attributes.color;
    for (const v of this.wereld.vakken.values()) if (v.seinen?.length && v.d < 300) for (const d of v.seinen) {
      const s = d.s ??= this.seinVan(d); if (!s || n > 196) continue;
      const g = this.net.groen(s[0], s[1], s[2], t), h = g === 1 ? 2.66 : g ? 2.95 : 3.24;
      for (const k of [.2, -.05]) { p.setXYZ(n, d[1] + Math.cos(d[4]) * k, d[2] + h, d[3] - Math.sin(d[4]) * k); c.setXYZ(n++, g === 1 ? .1 : 1, g === 1 ? 1 : g ? .6 : .06, g === 1 ? .45 : .03); }
    }
    this.seinp.geometry.setDrawRange(0, n); p.needsUpdate = c.needsUpdate = true; this.seinp.visible = n > 0;
  }
  seinVan(d) { // bij welk licht hoort deze paal, en voor welke rijrichting?
    let k = null, b = 50; for (const i of this.net.sein.keys()) { const q = this.net.knopen[i], e = Math.hypot(q[0] - d[1], q[1] - d[3]); if (e < b) { b = e; k = i; } }
    const w = this.net.dichtst(d[1], d[3], 1, 20); return k == null || !w ? false : [k, w.dx, w.dz];
  }

  stap(a, dt, rij, naarKnoop, tijdS) {
    const rest = a.k.l - a.s; let v0 = this.wens(a), gat = 1e3, vl = a.v; a.uitw = 0;
    if (a.soort !== 'voet') {
      const s = a.k.i * 4 + (a.r > 0 ? 0 : 2) + (a.soort === 'auto' ? 0 : 1), l = rij.get(s), j = l.indexOf(a);
      if (j < l.length - 1) { gat = l[j + 1].s - a.s - (a.L + l[j + 1].L) / 2; vl = l[j + 1].v; }
      else { const n = rij.get(a.nk.i * 4 + (a.nr > 0 ? 0 : 2) + (a.soort === 'auto' ? 0 : 1)); if (n?.length && n[0] !== a) { gat = rest + n[0].s - (a.L + n[0].L) / 2; vl = n[0].v; } }
      if (a.soort === 'auto') {
        const f = rij.get(s + 1); if (f) for (const q of f) if (q.s > a.s - 4 && q.s < a.s + 16) a.uitw = 1;
        if (a.bocht < .85) v0 = Math.min(v0, Math.sqrt((a.bocht < .3 ? 16 : 45) + 3.4 * rest));
        const licht = this.net.sein.has(a.knoop) && rest < 60 ? this.net.groen(a.knoop, ...this.net.punt(a.k, a.r > 0 ? a.k.l : 0).slice(2), tijdS) : 1;
        if (licht < 1 && !(licht === .5 && rest < a.v * a.v / 7)) { if (rest - 2 < gat) { gat = Math.max(.1, rest - 2); vl = 0; } }
        else if (rest < 26 && a.aantal > 1 && !this.net.sein.has(a.knoop) && a.wacht < 7) {
          const e = this.net.punt(a.k, a.r > 0 ? a.k.l : 0), dx = e[2] * a.r, dz = e[3] * a.r;
          for (const b of naarKnoop.get(a.knoop) || []) {
            if (b.k === a.k || b.wacht > 1) continue; const br = b.k.l - b.s; if (br > 38) continue;
            const g = this.net.punt(b.k, b.r > 0 ? b.k.l : 0), bx = g[2] * b.r, bz = g[3] * b.r; if (dx * bx + dz * bz < -.7 && a.bocht > .6) continue;
            const rechts = dx * bz - dz * bx < -.3; // b komt van rechts
            if (b.k.r > a.k.r || (b.k.r === a.k.r && rechts)) { const stop = Math.max(.1, rest - 3.5); if (stop < gat) { gat = stop; vl = 0; } break; }
          }
        }
        a.wacht = a.v < .5 && gat < 6 ? a.wacht + dt : a.v > 2 ? 0 : a.wacht;
      }
    }
    const ch = Math.cos(a.h), sh = -Math.sin(a.h);
    if (!a.nieuw) for (const o of this.hinder) { const ex = o.x - a.x, ez = o.z - a.z, f = ex * ch + ez * sh, z = Math.abs(ex * sh - ez * ch); if (f > 0 && f < 35 && z < o.b + (a.soort === 'auto' ? .9 : .3)) { const g = f - a.L / 2 - o.l; if (g < gat) { gat = Math.max(.05, g); vl = Math.max(0, o.v * (ch * Math.cos(o.h) - sh * Math.sin(o.h))); } } }
    // Intelligent Driver Model
    const A = a.soort === 'auto' ? 1.7 : 1, s0 = a.soort === 'auto' ? 1.6 : .7, ster = s0 + Math.max(0, a.v * (a.soort === 'auto' ? 1.2 : .7) + a.v * (a.v - vl) / (2 * Math.sqrt(A * 2.4)));
    a.v = Math.max(0, a.v + A * (1 - Math.pow(a.v / Math.max(.3, v0), 4) - (gat < 900 ? (ster / Math.max(.2, gat)) ** 2 : 0)) * dt * (gat < 2 ? 2 : 1));
    if (a.stuk > 0) { a.stuk -= dt; a.v *= Math.exp(-dt * 6); } // na een tik eerst even bijkomen
    a.s += a.v * dt; a.fase += a.v * dt * (a.soort === 'voet' ? 3.7 : 1.7);
    while (a.s >= a.k.l) { a.s -= a.k.l; a.k = a.nk; a.r = a.nr; this.kiesVolgende(a); }
    a.uit += ((a.uitw || 0) - a.uit) * Math.min(1, dt * 1.4);
    const k = a.k, p = this.net.punt(k, a.r > 0 ? a.s : k.l - a.s); let o;
    if (a.soort === 'voet') { if (k.m & 4 && k.vl == null && k.vr == null) o = k.c * .8 + a.r * ((a.aard - 1) * 2); else { if (k[a.kant] == null) a.kant = a.kant === 'vl' ? 'vr' : 'vl'; o = k[a.kant] + (a.aard - 1) * 2.5; } }
    else o = this.net.baan(k, a.r, a.soort) + a.r * a.uit * 1.15;
    if (a.sx || a.sz || a.ux || a.uz) { // weggeduwd: schuift uit en rijdt daarna rustig terug naar zijn strook
      a.ux = (a.ux || 0) + (a.sx || 0) * dt; a.uz = (a.uz || 0) + (a.sz || 0) * dt; const q = Math.exp(-dt * 5); a.sx = (a.sx || 0) * q; a.sz = (a.sz || 0) * q;
      if (!(a.stuk > 0)) { const w = Math.exp(-dt * .9); a.ux *= w; a.uz *= w; if (Math.hypot(a.ux, a.uz) < .02) a.ux = a.uz = a.sx = a.sz = 0; }
    }
    const tx = p[0] + p[3] * o + (a.ux || 0), tz = p[1] - p[2] * o + (a.uz || 0), dx = p[2] * a.r, dz = p[3] * a.r;
    if (a.nieuw || Math.hypot(tx - a.x, tz - a.z) > 14) { a.x = tx; a.z = tz; a.h = Math.atan2(-dz, dx); a.nieuw = false; }
    else {
      // Vloeiend langs de rijlijn: het voertuig trekt naar zijn plek toe in plaats van te springen.
      const kk = 1 - Math.exp(-dt * (a.soort === 'auto' ? 2 + a.v * .45 : 3 + a.v * .5)), ox = a.x, oz = a.z;
      a.x += dx * a.v * dt * (1 - kk) + (tx - a.x) * kk; a.z += dz * a.v * dt * (1 - kk) + (tz - a.z) * kk;
      const mx = a.x - ox, mz = a.z - oz, m = Math.hypot(mx, mz);
      const w = m > .012 ? Math.atan2(-mz, mx) : a.h; let d = Math.atan2(Math.sin(w - a.h), Math.cos(w - a.h)); a.h += Math.max(-2.6 * dt, Math.min(2.6 * dt, d * Math.min(1, dt * 7)));
    }
  }

  teken(nacht) {
    const n = this.autos.map(() => 0), m = { fiets: 0, voet: 0 }; let li = 0; const V = this.voor.geometry.attributes.position, A = this.achter.geometry.attributes.position, o = this.oog, e = this.eigen;
    if (e && nacht > .1) { const c = Math.cos(e.h), s = -Math.sin(e.h), l = e.l + .03; for (const z of [-.6, .6]) { V.setXYZ(li, e.x + c * l - s * z, e.y + .66, e.z + s * l + c * z); A.setXYZ(li++, e.x - c * l - s * z, e.y + .78, e.z - s * l + c * z); } }
    for (const a of this.lijst) {
      const y = this.wereld.grond(a.x, a.z).y;
      // Wie tegen de lens plakt, tekenen we even niet: anders kijk je in een bestelbus.
      if (o && o.y < y + 3.6 && Math.hypot(a.x - o.x, a.z - o.z) < (a.soort === 'auto' ? 3.3 : 1)) continue;
      mat4.compose(v3.set(a.x, y, a.z), q4.setFromAxisAngle(op, a.h), een);
      if (a.soort === 'auto') {
        const q = this.am[a.m], i = n[a.m]; if (i >= 60) continue; n[a.m]++;
        q.lak.setMatrixAt(i, mat4); q.rest.setMatrixAt(i, mat4); q.lak.setColorAt(i, a.kl);
        if (nacht > .1 && li < 198) { const c = Math.cos(a.h), s = -Math.sin(a.h); for (const z of [-.6, .6]) { V.setXYZ(li, a.x + c * 2.2 - s * z, y + .66, a.z + s * 2.2 + c * z); A.setXYZ(li++, a.x - c * 2.2 - s * z, y + .75, a.z - s * 2.2 + c * z); } }
      } else { const q = this.lm[a.soort], i = m[a.soort]++; q.setMatrixAt(i, mat4); q.geometry.attributes.aFase.array[i] = a.v > .1 ? a.fase : 0; a.kl.toArray(q.geometry.attributes.aJas.array, i * 3); }
    }
    this.am.forEach((q, i) => { for (const x of [q.lak, q.rest]) { x.count = n[i]; x.instanceMatrix.needsUpdate = true; } if (q.lak.instanceColor) q.lak.instanceColor.needsUpdate = true; });
    for (const s in m) { const q = this.lm[s]; q.count = m[s]; q.instanceMatrix.needsUpdate = true; q.geometry.attributes.aFase.needsUpdate = q.geometry.attributes.aJas.needsUpdate = true; }
    for (const p of [this.voor, this.achter]) { p.geometry.setDrawRange(0, li); p.geometry.attributes.position.needsUpdate = true; p.visible = li > 0; }
    this.aantal = { auto: n.reduce((a, b) => a + b, 0), ...m };
  }
}
