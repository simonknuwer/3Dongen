// Laadt en ontlaadt vakken rond de speler, en weet hoe hoog de grond is en waar je tegenaan rijdt.
import * as THREE from '../vendor/three.module.min.js';
import { maakMaterialen, maakBomen, gedeeld, winter } from './materialen.js';
import { Bouwsel, gekleurd } from './vormen.js';
import { bordenGroep, kantel } from './borden.js';
import { autoVormen, LAKKEN } from './voertuigen.js';

const VAK = 500, N5 = 101;
export const KLAS = { RIJBAAN: 1, FIETSPAD: 2, STOEP: 3, PARKEER: 4, GROEN: 5, NAT: 6, OVERIG: 7, DEK: 8 };
const OPSTAND = [0, 0, .03, .09, 0, .05, -.6, .06, 0];
const mat4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), op = new THREE.Vector3(0, 1, 0), kleur = new THREE.Color();
const ruis = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

function dingVormen() {
  const S = '#8d9296', D = '#2f3336', H = '#7a5a3c';
  const maak = f => { const b = new Bouwsel(); f(b); return b.geo(); };
  return {
    lichtmast: maak(b => b.rol(.075, 7, S, 0, 3.5, 0, 0, 0, .05, 6).doos(1.3, .05, .05, S, .6, 7, 0, .08).doos(.6, .09, .2, D, 1.35, 7.04, 0, .05)),
    lichtpunt: maak(b => b.rol(.05, 3.8, D, 0, 1.9, 0, 0, 0, .04, 6).rol(.1, .4, '#d8d8d0', 0, 4, 0, 0, 0, .22, 8).rol(.24, .06, D, 0, 4.22, 0, 0, 0, .1, 8)),
    bank: maak(b => { for (let i = 0; i < 3; i++) b.doos(.11, .04, 1.8, H, -.14 + i * .14, .45, 0); b.doos(.04, .12, 1.8, H, -.27, .66, 0).doos(.04, .12, 1.8, H, -.31, .84, 0); for (const z of [-.7, .7]) b.doos(.4, .43, .06, D, 0, .22, z).doos(.05, .5, .06, D, -.28, .65, z); }),
    afvalbak: maak(b => b.rol(.2, .75, '#3c5a45', 0, .62, 0).rol(.03, .3, S, 0, .15, 0).rol(.22, .06, D, 0, 1.02, 0)),
    afsluitpaal: maak(b => b.rol(.07, .95, '#e8e6df', 0, .47, 0, 0, 0, .07, 8).rol(.073, .14, '#c4161c', 0, .74, 0, 0, 0, .073, 8)),
    abri: maak(b => b.doos(1.5, .1, 4, D, .1, 2.5, 0).doos(.05, 2.1, 3.8, '#8fa9b0', -.55, 1.35, 0).doos(1.2, 2.1, .05, '#8fa9b0', 0, 1.35, -1.9).doos(.4, .06, 2.4, H, -.25, .5, 0).doos(.06, 2.5, .06, D, .6, 1.25, 1.9).doos(.06, 2.5, .06, D, .6, 1.25, -1.9)),
    verkeersregelinstallatiepaal: maak(b => b.rol(.06, 3.4, S, 0, 1.7, 0).doos(.22, .95, .3, '#141618', .08, 2.95, 0).doos(.02, 1.1, .46, '#141618', -.02, 2.95, 0)),
    drukknoppaal: maak(b => b.rol(.05, 1.2, S, 0, .6, 0).doos(.1, .22, .14, GEEL_, .05, 1.05, 0)),
    vlaggenmast: maak(b => b.rol(.05, 7, '#e9e9e6', 0, 3.5, 0, 0, 0, .03)),
    hectometerpaal: maak(b => b.doos(.05, .9, .14, '#e9e9e6', 0, .45, 0).doos(.06, .3, .22, '#1c6b3a', 0, .9, 0)),
    speelvoorziening: maak(b => b.doos(.08, 2.1, .08, '#b9422f', -.7, 1.05, -.7).doos(.08, 2.1, .08, '#b9422f', .7, 1.05, -.7).doos(.08, 2.1, .08, '#b9422f', -.7, 1.05, .7).doos(.08, 2.1, .08, '#b9422f', .7, 1.05, .7).doos(1.5, .08, 1.5, H, 0, 1.15, 0).doos(1.7, .06, .5, '#e2b53a', 1.35, .6, 0, -.7).doos(1.6, .1, 1.6, '#2c6e91', 0, 2.15, 0)),
    zendmast: maak(b => b.rol(.45, 38, '#b9bdc0', 0, 19, 0, 0, 0, .2, 8).rol(.9, 2.4, '#d9dcde', 0, 36, 0, 0, 0, .9, 6)),
    silo: maak(b => b.rol(1.4, 6, '#c9cdca', 0, 4, 0, 0, 0, 1.4, 14).rol(1.4, 1, '#b7bbb8', 0, 7.5, 0, 0, 0, .3, 14)),
    hoogspanningsmast: maak(b => { const k = '#8f979b'; for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.doos(.18, 30, .18, k, x * 1.6, 15, z * 1.6, x * .1); for (let i = 0; i < 9; i++) { const w = 6 - i * .55; b.doos(w, .1, .1, k, 0, 2 + i * 3, w / 2.4).doos(w, .1, .1, k, 0, 2 + i * 3, -w / 2.4).doos(.1, .1, w, k, w / 2.4, 2 + i * 3, 0).doos(.1, .1, w, k, -w / 2.4, 2 + i * 3, 0); } for (const y of [22, 27, 32]) b.doos(.3, .3, y === 27 ? 15 : 11, k, 0, y, 0); b.doos(.5, 6, .5, k, 0, 32, 0); }),
    fietsenrek: maak(b => { for (let i = -3; i < 4; i++) b.doos(.9, .05, .04, S, 0, .6, i * .4).doos(.04, .6, .04, S, .4, .3, i * .4).doos(.04, .6, .04, S, -.4, .3, i * .4); }),
    brievenbus: maak(b => b.doos(.5, 1.2, .45, '#e8590c', 0, .65, 0)),
    sirene: maak(b => b.rol(.1, 8, S, 0, 4, 0).rol(.35, .8, D, 0, 8.3, 0)),
  };
}
const GEEL_ = '#f2c500';
const VOET = { lichtmast: .09, lichtpunt: .08, afsluitpaal: .09, verkeersregelinstallatiepaal: .1, bank: .45, afvalbak: .25, brievenbus: .35, hoogspanningsmast: 2.2, zendmast: .6, silo: 1.5, speelvoorziening: 1, vlaggenmast: .08, sirene: .15 };

export class Wereld {
  constructor(scene) {
    this.scene = scene; this.vakken = new Map(); this.werkers = []; this.wacht = new Map(); this.nr = 0; this.bezig = 0;
    this.straal = { vol: 620, ver: 1500 }; this.bladeren = true;
  }

  async begin(voortgang) {
    this.info = await (await fetch('data/wereld.json')).json();
    voortgang?.(.1);
    const laad = u => new THREE.TextureLoader().loadAsync(u).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
    const [foto, omgeving] = await Promise.all([laad('data/luchtfoto.jpg'), laad('data/omgeving.jpg')]);
    voortgang?.(.3);
    this.mat = maakMaterialen(foto, this.info.foto);
    this.boom = maakBomen();
    this.ding = dingVormen();
    this.autos = autoVormen();
    for (const [naam, x, z] of this.info.vakken) {
      const v = { naam, x, z, staat: 0, groep: new THREE.Group() };
      v.groep.position.set(x, 0, z); v.verte = this.verteVak(v); this.scene.add(v.groep, v.verte);
      this.vakken.set(this.sleutel(x, z), v);
    }
    this.horizon(omgeving);
    for (let i = 0; i < Math.min(3, navigator.hardwareConcurrency || 2); i++) {
      const w = new Worker(new URL('./lader.js', import.meta.url), { type: 'module' });
      w.onmessage = e => { const f = this.wacht.get(e.data.id); this.wacht.delete(e.data.id); this.bezig--; f?.(e.data); };
      this.werkers.push(w);
    }
  }

  sleutel(x, z) { return Math.floor((x + 1e4 + 200) / VAK) + '_' + Math.floor((z + 1e4 + 100) / VAK); }
  vakOp(x, z) { return this.vakken.get(this.sleutel(x, z)); }

  grof(x, z) {
    const { foto: [x0, z0], grof: { stap, breed, h } } = this.info, hoog = h.length / breed;
    const fx = Math.max(0, Math.min(breed - 1.001, (x - x0) / stap)), fz = Math.max(0, Math.min(hoog - 1.001, (z - z0) / stap)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * breed + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + breed] * (1 - u) + h[k + breed + 1] * u) * v;
  }

  verteVak(v) {
    const g = new THREE.PlaneGeometry(VAK, VAK, 10, 10).rotateX(-Math.PI / 2), p = g.attributes.position, u = g.attributes.uv, [fx, fz, fb, fh] = this.info.foto;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + v.x, z = p.getZ(i) + v.z; p.setY(i, this.grof(x, z) - .05); u.setXY(i, (x - fx) / fb, 1 - (z - fz) / fh); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat.ver); m.position.set(v.x, 0, v.z); m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  }

  horizon(t) {
    const R = 12000, n = 49, g = new THREE.BufferGeometry(), p = [], u = [], idx = [], stap = VAK;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = -R - 200 + i * stap, z = -R - 100 + j * stap;
      p.push(x, this.grof(x, z) - .6, z); u.push((x + R) / (2 * R), 1 - (z + R) / (2 * R));
      // Binnen de gemeente nemen de vakken het over.
      if (i < n && j < n && !this.vakOp(x + stap / 2, z + stap / 2)) { const k = j * (n + 1) + i; idx.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(idx); g.computeVertexNormals();
    this.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: t })));
    const onder = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: t }));
    onder.position.y = -1.5; this.scene.add(onder);
  }

  update(x, z) {
    const lijst = [];
    for (const v of this.vakken.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(v.x - x) - 250), Math.max(0, Math.abs(v.z - z) - 250));
      v.d = d;
      const wil = d < this.straal.vol ? 2 : d < this.straal.ver ? 1 : 0;
      if (wil > v.staat && !v.laadt) lijst.push(v);
      else if (v.staat && d > this.straal.ver + 250) this.ruim(v);
      else if (v.staat === 2 && d > this.straal.vol + 300 && !v.laadt) lijst.push(v);
      if (v.staat) this.detail(v, d);
      v.verte.visible = !(v.staat === 2);
    }
    lijst.sort((a, b) => a.d - b.d);
    for (const v of lijst) { if (this.bezig >= this.werkers.length + 1) break; this.laad(v, v.d < this.straal.vol ? 2 : 1); }
    this.klaarDichtbij = ![...this.vakken.values()].some(v => v.d < 200 && v.staat < 2);
  }

  detail(v, d) {
    v.boomdicht?.forEach(m => m.visible = d < 170); v.boomver?.forEach(m => m.visible = d >= 170);
    if (v.klein) v.klein.visible = d < 330;
    if (v.heg) v.heg.visible = d < 420;
  }

  laad(v, staat) {
    v.laadt = true; this.bezig++;
    const id = ++this.nr;
    this.wacht.set(id, r => {
      v.laadt = false;
      if (r.fout) { console.warn(r.fout); v.fouten = (v.fouten || 0) + 1; if (v.fouten > 3) v.laadt = true; return; }
      this.ruim(v); this.bouw(v, r, staat);
    });
    this.werkers[id % this.werkers.length].postMessage({ id, url: new URL('../data/vak/' + v.naam, import.meta.url).href, vol: staat === 2 });
  }

  ruim(v) {
    v.groep.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.geometry.userData.vast) o.geometry.dispose(); });
    v.gmat?.dispose(); v.foto?.dispose(); v.foto?.image?.close?.(); v.gmat = v.foto = null;
    v.groep.clear(); v.staat = 0; v.verte.visible = true;
    v.boomdicht = v.boomver = v.palen = v.klein = v.heg = v.botsraster = v.lampen = v.H = v.klas = v.D = v.kop = null;
  }

  bouw(v, { kop, uit }, staat) {
    v.kop = kop; v.staat = staat; v.H = uit.H; v.D = uit.D; v.klas = uit.klas;
    const geo = (p, k, i, schaal) => {
      const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(p, 4);
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); if (k) g.setAttribute('color', new THREE.BufferAttribute(k, 4, true));
      g.setIndex(new THREE.BufferAttribute(i, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10 / schaal, 0), 380 / schaal); g.boundingBox = new THREE.Box3(new THREE.Vector3(-330 / schaal, -20 / schaal, -330 / schaal), new THREE.Vector3(330 / schaal, 90 / schaal, 330 / schaal));
      return [g, ib];
    };
    const zet = (g, m, schaal, sch) => { const q = new THREE.Mesh(g, m); q.scale.setScalar(schaal); q.receiveShadow = true; q.castShadow = sch; v.groep.add(q); return q; };
    if (uit.pi.length) {
      const [g, ib] = geo(uit.pp, uit.pk, uit.pi, .02);
      g.setAttribute('aSoort', new THREE.InterleavedBufferAttribute(ib, 1, 3)); g.setAttribute('aU', new THREE.BufferAttribute(uit.pu, 4));
      v.pand = zet(g, this.mat.pand, .02, true);
    } else v.pand = null;
    this.zetBomen(v, uit.bomen);
    if (staat === 2) {
      const [g, ib] = geo(uit.gp, uit.gk, uit.gi, .01);
      g.setAttribute('aMat', new THREE.InterleavedBufferAttribute(ib, 1, 3));
      const t = v.foto = new THREE.Texture(uit.foto); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
      zet(g, v.gmat = this.mat.grond(t), .01, false);
      if (uit.hi?.length) { const [h, ib] = geo(uit.hp, null, uit.hi, .01); h.setAttribute('aAo', new THREE.InterleavedBufferAttribute(ib, 1, 3)); h.computeVertexNormals(); v.heg = zet(h, this.mat.heg, .01, true); }
      v.klein = new THREE.Group(); v.groep.add(v.klein);
      this.zetDingen(v); this.zetHekken(v); this.zetParkeer(v);
      const b = bordenGroep(kop.borden, v.x, v.z); if (b) { v.klein.add(b); v.palen = b.palen; }
    }
    v.bomen = uit.bomen;
    v.groep.updateMatrixWorld(true);
    this.detail(v, v.d);
  }

  zetBomen(v, b) {
    const per = this.boom.soorten.map(() => []);
    for (let i = 0; i < b.length; i += 6) per[b[i + 5]]?.push(i);
    v.boomdicht = []; v.boomver = [];
    per.forEach((lijst, soort) => {
      if (!lijst.length) return;
      const S = this.boom.soorten[soort], mat = S.naald ? this.boom.naald : this.boom.loof;
      for (const [geo, bak, sch] of [[S.dicht, v.boomdicht, true], [S.ver, v.boomver, false]]) {
        geo.userData.vast = true;
        const m = new THREE.InstancedMesh(geo, mat, lijst.length);
        lijst.forEach((i, j) => {
          const h = b[i + 3] * .01, r = Math.min(b[i + 4] * .01, h * S.slank), k = ruis(b[i], b[i + 2]), k2 = ruis(b[i + 2], b[i]);
          m.setMatrixAt(j, mat4.compose(v3.set(b[i] * .01, b[i + 1] * .01 - .05, b[i + 2] * .01), q4.setFromAxisAngle(op, k * 6.28), s3.set(r * (.92 + k2 * .16), h, r * (1.08 - k2 * .16))));
          const [H, V, L] = S.kleur;
          m.setColorAt(j, S.naald || this.bladeren ? kleur.setHSL(H + (k - .5) * .03, V + k2 * .1, L + (k - .5) * .07) : kleur.setRGB(S.tak[0] + k * .2, S.tak[1] + k * .2, S.tak[2] + k * .18));
        });
        m.castShadow = sch; m.receiveShadow = false; m.computeBoundingSphere(); v.groep.add(m); bak.push(m);
      }
    });
  }

  seizoen(maand) {
    const blad = maand > 3 && maand < 11; // april t/m oktober
    winter.value = blad ? 0 : 1;
    if (blad === this.bladeren) return;
    this.bladeren = blad;
    this.boom.loof.map = blad ? this.boom.loof.userData.zomer : this.boom.loof.userData.kaal; this.boom.loof.alphaTest = blad ? .42 : .3; this.boom.loof.needsUpdate = true;
    for (const v of this.vakken.values()) if (v.staat) { for (const m of [...v.boomdicht, ...v.boomver]) { v.groep.remove(m); m.dispose(); } this.zetBomen(v, v.bomen); v.groep.updateMatrixWorld(true); this.detail(v, v.d); }
  }

  zetDingen(v) {
    const per = {};
    v.lampen = [];
    for (const d of v.kop.dingen) {
      const s = d[0] === 'verkeersbordpaal' || d[0] === 'afval apart plaats' ? null : d[0];
      if (s && this.ding[s]) (per[s] ??= []).push(d);
      if (s === 'lichtmast' || s === 'lichtpunt') v.lampen.push(d);
    }
    v.seinen = per.verkeersregelinstallatiepaal || [];
    for (const [s, l] of Object.entries(per)) {
      this.ding[s].userData.vast = true;
      const m = new THREE.InstancedMesh(this.ding[s], gekleurd, l.length);
      l.forEach((d, i) => m.setMatrixAt(i, mat4.compose(v3.set(d[1] - v.x, d[2], d[3] - v.z), q4.setFromAxisAngle(op, d[4]), s3.set(1, 1, 1))));
      m.castShadow = true; m.computeBoundingSphere();
      (s.includes('mast') && s !== 'lichtmast' || s === 'silo' ? v.groep : v.klein).add(m);
    }
    // Lichtvlekken onder de lantaarns; alleen 's nachts zichtbaar.
    if (v.lampen.length) {
      const m = new THREE.InstancedMesh(this.vlek ??= Object.assign(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), { userData: { vast: true } }), this.vlekmat ??= vlekMateriaal(), v.lampen.length);
      v.lampen.forEach((d, i) => { const l = d[0] === 'lichtmast', a = l ? 1.3 : 0, x = d[1] + Math.cos(d[4]) * a, z = d[3] - Math.sin(d[4]) * a, r = l ? 10 : 6; m.setMatrixAt(i, mat4.compose(v3.set(x - v.x, d[2] + .16, z - v.z), q4.identity(), s3.set(r, 1, r))); });
      m.computeBoundingSphere(); m.renderOrder = 2; v.klein.add(m);
      const p = new Float32Array(v.lampen.length * 3);
      v.lampen.forEach((d, i) => { const l = d[0] === 'lichtmast', a = l ? 1.35 : 0; p.set([d[1] + Math.cos(d[4]) * a - v.x, d[2] + (l ? 6.96 : 4), d[3] - Math.sin(d[4]) * a - v.z], i * 3); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const pt = new THREE.Points(g, this.lampmat ??= new THREE.PointsMaterial({ color: '#ffd9a0', size: .9, transparent: true, map: stip(), depthWrite: false, blending: THREE.AdditiveBlending }));
      v.groep.add(pt);
    }
  }

  nacht(n) { if (this.vlekmat) { this.vlekmat.opacity = n * .5; this.vlekmat.visible = n > .02; } if (this.lampmat) { this.lampmat.opacity = n; this.lampmat.visible = n > .02; } }

  zetHekken(v) {
    const p = [], c = [], idx = [];
    for (const h of v.kop.hekken) {
      const muur = h[0] !== 'hek', H = h[0] === 'geluidsscherm' ? 3 : muur ? 1.7 : 1.3, k = muur ? [.33, .22, .17] : [.13, .17, .14];
      for (let i = 1; i + 5 < h.length; i += 3) {
        const A = h.slice(i, i + 3), B = h.slice(i + 3, i + 6), l = Math.hypot(B[0] - A[0], B[2] - A[2]);
        if (l < .05) continue;
        const dx = (B[0] - A[0]) / l, dz = (B[2] - A[2]) / l;
        const vlak = (t0, t1, y0, y1, d) => { for (const s of d ? [-d, d] : [0]) { const b = p.length / 3; for (const [t, y] of [[t0, y0], [t1, y0], [t1, y1], [t0, y1]]) { p.push(A[0] + dx * t - dz * s - v.x, A[1] + (B[1] - A[1]) * t / l + y, A[2] + dz * t + dx * s - v.z); c.push(...k); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); } if (d) { const b = p.length / 3; for (const [t, s] of [[t0, -d], [t1, -d], [t1, d], [t0, d]]) { p.push(A[0] + dx * t - dz * s - v.x, A[1] + (B[1] - A[1]) * t / l + y1, A[2] + dz * t + dx * s - v.z); c.push(k[0] * 1.2, k[1] * 1.2, k[2] * 1.2); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); } };
        if (muur) vlak(0, l, -.2, H, .1);
        else { vlak(0, l, H - .05, H); vlak(0, l, H * .5, H * .5 + .04); vlak(0, l, .12, .16); const n = Math.min(40, Math.max(1, Math.round(l / .35))); for (let j = 0; j < n; j++) { const t = (j + .5) / n * l; vlak(t - .018, t + .018, 0, H); } }
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.hekmat ??= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; v.klein.add(m);
  }

  /** Geparkeerde auto's op echte vakken; `bezet` (0..1) hangt af van het uur. */
  zetParkeer(v) {
    const P = v.kop.parkeer, per = this.autos.map(() => []);
    v.geparkeerd = [];
    for (let i = 0; i < P.length; i += 4) {
      const k = ruis(P[i], P[i + 2]);
      if (k > (this.bezet ?? .6)) continue;
      const m = Math.floor(ruis(P[i + 2], P[i]) * 997) % 100, soort = this.kies(m);
      per[soort].push([P[i], P[i + 1], P[i + 2], P[i + 3] + (ruis(P[i], 3) < .5 ? Math.PI : 0) + (k - .3) * .06, m]);
      v.geparkeerd.push([P[i], P[i + 2], P[i + 3]]);
    }
    v.pgroep = new THREE.Group();
    per.forEach((l, s) => { if (l.length) for (const [geo, mat, lak] of [[this.autos[s].lak, this.autos.lakmat, 1], [this.autos[s].rest, gekleurd, 0]]) {
      geo.userData.vast = true;
      const m = new THREE.InstancedMesh(geo, mat, l.length);
      l.forEach((d, i) => { m.setMatrixAt(i, mat4.compose(v3.set(d[0] - v.x, d[1], d[2] - v.z), q4.setFromAxisAngle(op, d[3]), s3.set(1, 1, 1))); if (lak) m.setColorAt(i, kleur.set(LAKKEN[(d[4] * 7 + (d[0] | 0) * 3 + 9999) % LAKKEN.length])); });
      m.castShadow = !!lak; m.receiveShadow = !!lak; m.computeBoundingSphere(); v.pgroep.add(m);
    } });
    v.klein.add(v.pgroep); v.botsraster = null;
  }
  kies(m) { return m < 30 ? 0 : m < 58 ? 1 : m < 74 ? 2 : m < 92 ? 3 : m < 97 ? 5 : 4; }
  parkeerdruk(b) {
    if (Math.abs(b - (this.bezet ?? -1)) < .04) return;
    this.bezet = b;
    for (const v of this.vakken.values()) if (v.staat === 2 && v.pgroep) { v.klein.remove(v.pgroep); v.pgroep.traverse(o => o.isInstancedMesh && o.dispose()); this.zetParkeer(v); v.groep.updateMatrixWorld(true); }
  }

  /** Hoogte en soort ondergrond op een plek. */
  grond(x, z) {
    const v = this.vakOp(x, z);
    if (!v?.H) return { y: this.grof(x, z), klas: 0, vast: false };
    const lx = Math.max(0, Math.min(499.99, x - v.x + 250)), lz = Math.max(0, Math.min(499.99, z - v.z + 250)), klas = v.klas[(lz | 0) * VAK + (lx | 0)];
    const G = klas === 8 && v.D ? v.D : v.H, fx = lx / 5, fz = lz / 5, i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, k = j * N5 + i;
    return { y: ((G[k] * (1 - a) + G[k + 1] * a) * (1 - b) + (G[k + N5] * (1 - a) + G[k + N5 + 1] * a) * b) * .01 + OPSTAND[klas], klas, vast: true };
  }

  raster(v) {
    const R = v.botsraster = new Map(), C = 8;
    const bij = (q, x0, z0, x1, z1) => { for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const k = i * 100003 + j; (R.get(k) || R.set(k, []).get(k)).push(q); } };
    const lijn = (a, b, c, d) => bij([a, b, c, d], Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d));
    for (const f of v.kop.voet) for (let i = 1, n = f.length; i < n; i += 2) { const j = i + 2 < n ? i + 2 : 1; lijn(f[i] * .01 + v.x, f[i + 1] * .01 + v.z, f[j] * .01 + v.x, f[j + 1] * .01 + v.z); }
    for (const h of v.kop.hekken || []) for (let i = 1; i + 5 < h.length; i += 3) lijn(h[i], h[i + 2], h[i + 3], h[i + 5]);
    const stip = (x, z, r) => bij([x, z, r], x - r, z - r, x + r, z + r);
    if (v.staat === 2) {
      for (let i = 0; i < v.bomen.length; i += 6) stip(v.bomen[i] * .01 + v.x, v.bomen[i + 2] * .01 + v.z, Math.min(.35, .07 * v.bomen[i + 4] * .01 + .08));
      for (const d of v.kop.dingen) if (VOET[d[0]]) stip(d[1], d[3], VOET[d[0]]);
      for (const [x, z, a] of v.geparkeerd || []) { const c = Math.cos(a), s = -Math.sin(a), q = [[2.1, .85], [2.1, -.85], [-2.1, -.85], [-2.1, .85]].map(([l, b]) => [x + c * l - s * b, z + s * l + c * b]); q.forEach((p, i) => { const r = q[(i + 1) % 4]; lijn(p[0], p[1], r[0], r[1]); }); }
    }
    return R;
  }

  /** Borden en haltepalen geven allemaal mee: wie erin rijdt, legt ze om. Te voet loop je ertegenaan. */
  raakPalen(x, z, r, dx, dz, omver) {
    const v = this.vakOp(x, z); let duw = null, n = 0;
    for (const l of [v?.palen, this.haltes]) if (l) for (const q of l) {
      if (q.om) continue; const ex = x - q.x, ez = z - q.z, e = Math.hypot(ex, ez), R = r + .04;
      if (e >= R) continue;
      if (omver) { q.om = 1; q.hoek = 0; q.snel = 2.5 + omver * .25; q.dx = dx; q.dz = dz; (this.vallend ??= new Set()).add(q); n++; }
      else if (e > 1e-3) duw = [ex / e * (R - e), ez / e * (R - e)];
    }
    return n || duw;
  }
  valPalen(dt) {
    if (!this.vallend?.size) return;
    for (const q of this.vallend) { q.snel += dt * 9 * Math.sin(q.hoek + .15); q.hoek = Math.min(1.5, q.hoek + q.snel * dt); kantel(q, q.hoek); if (q.hoek >= 1.5) this.vallend.delete(q); }
  }

  /** Duwt een cirkel uit muren, hekken en palen. Geeft [dx, dz] of null. */
  botsing(x, z, r) {
    const v = this.vakOp(x, z);
    if (!v?.kop) return null;
    const cel = (v.botsraster || this.raster(v)), l = cel.get(Math.floor(x / 8) * 100003 + Math.floor(z / 8));
    if (!l) return null;
    let dx = 0, dz = 0;
    for (const q of l) {
      let px, pz, R = r;
      if (q.length === 3) { [px, pz] = q; R += q[2]; }
      else { const ax = q[2] - q[0], az = q[3] - q[1], L = ax * ax + az * az || 1, t = Math.max(0, Math.min(1, ((x + dx - q[0]) * ax + (z + dz - q[1]) * az) / L)); px = q[0] + ax * t; pz = q[1] + az * t; }
      const ex = x + dx - px, ez = z + dz - pz, e = Math.hypot(ex, ez);
      if (e < R && e > 1e-4) { dx += ex / e * (R - e); dz += ez / e * (R - e); }
    }
    return dx || dz ? [dx, dz] : null;
  }

  pandOp(x, z) {
    const v = this.vakOp(x, z);
    for (const w of [v]) if (w?.kop) for (const f of w.kop.voet) {
      let in_ = false; const X = (x - w.x) * 100, Z = (z - w.z) * 100;
      for (let i = 1, j = f.length - 2; i < f.length; j = i, i += 2) if ((f[i + 1] > Z) !== (f[j + 1] > Z) && X < (f[j] - f[i]) * (Z - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) in_ = !in_;
      if (in_) return w.kop.panden[f[0]];
    }
    return null;
  }
}

function stip() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff'); r.addColorStop(.25, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function vlekMateriaal() {
  return new THREE.MeshBasicMaterial({ map: stip(), color: '#c98d4a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
