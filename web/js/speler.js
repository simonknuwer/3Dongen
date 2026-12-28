// Vier manieren om je te verplaatsen. Hoek h: 0 = oost, tegen de klok in; vooruit is (cos h, -sin h).
import * as THREE from '../vendor/three.module.min.js';
import { AUTOS, FIETSEN, maakAuto, maakFiets, maakMens, maakVliegtuig, trap, loop } from './voertuigen.js';
import { KLAS } from './wereld.js';

const klem = (x, a, b) => Math.max(a, Math.min(b, x));
const naar = (a, b, k) => a + (b - a) * k;
export const hoekverschil = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export class Speler {
  constructor(scene, wereld) {
    this.scene = scene; this.wereld = wereld; this.x = 0; this.z = 0; this.y = 0; this.h = 0; this.v = 0;
    this.soort = 'auto'; this.keuze = { auto: 1, fiets: 0 }; this.kleur = null; this.fase = 0; this.stuur = 0; this.gier = 0;
    this.camera = 0; this.kijk = { h: 0, v: 0, t: 0 }; this.model = null; this.lampen = [];
    const l = this.licht = new THREE.SpotLight('#fff1d8', 0, 60, .55, .6, 1.4); scene.add(l, l.target);
  }

  zet(soort, keuze) {
    const oud = this.soort;
    if (keuze !== undefined) this.keuze[soort] = keuze;
    if (this.model) { this.scene.remove(this.model); this.model.traverse(o => o.geometry?.dispose()); }
    this.soort = soort; this.rol = this.stamp = 0;
    if (soort === 'auto') { this.a = AUTOS[this.keuze.auto]; this.model = maakAuto(this.a, this.kleur || undefined); }
    else if (soort === 'fiets') { this.a = FIETSEN[this.keuze.fiets]; this.model = maakFiets(this.a, '#e8590c', 0); }
    else if (soort === 'voet') { this.a = { naam: 'Te voet' }; this.model = maakMens('#e8590c', '#2b303a', 0); }
    else {
      this.a = { naam: 'Sportvliegtuig' }; this.model = maakVliegtuig();
      this.y = Math.max(this.y, this.wereld.grond(this.x, this.z).y + 160); this.v = 48; this.gas = .7;
    }
    if (oud === 'vlieg' && soort !== 'vlieg') { this.v = 0; this.opWeg?.(this); }
    if (soort !== 'vlieg') { this.v = Math.min(this.v, soort === 'voet' ? 0 : 5); this.y = this.wereld.grond(this.x, this.z).y; }
    this.scene.add(this.model); this.kijk.h = this.kijk.v = 0; this.sprong = true;
  }

  plaats(x, z, h = this.h) { this.x = x; this.z = z; this.h = h; this.v = this.soort === 'vlieg' ? 48 : 0; this.y = this.wereld.grond(x, z).y + (this.soort === 'vlieg' ? 160 : 0); this.sprong = true; }

  /** i: gas -1..1, stuur -1..1 (links +), hand, ren, gier */
  stap(dt, i) {
    dt = Math.min(dt, .05);
    const n = Math.max(1, Math.ceil(Math.abs(this.v) * dt / .4));
    for (let k = 0; k < n; k++) this[this.soort](dt / n, i);
    this.kijk.t += dt;
    if (this.kijk.t > 2.5 && Math.abs(this.v) > 1.5 && this.soort !== 'voet') { this.kijk.h *= Math.exp(-dt * 2); this.kijk.v *= Math.exp(-dt * 2); }
    this.toon(dt);
  }

  verplaats(dt, stralen) {
    const c = Math.cos(this.h), s = -Math.sin(this.h);
    this.x += c * this.v * dt; this.z += s * this.v * dt;
    const wiel = this.soort !== 'voet';
    for (const [d, r] of stralen) {
      // Borden: met de auto of fiets gaan ze om, te voet loop je ertegenaan.
      const p = this.wereld.raakPalen(this.x + c * d, this.z + s * d, r, c * Math.sign(this.v || 1), s * Math.sign(this.v || 1), wiel && Math.abs(this.v) > (this.soort === 'auto' ? .4 : 2.2) ? Math.abs(this.v) : 0);
      if (typeof p === 'number') { if (p) { this.v *= this.soort === 'auto' ? .88 : .35; this.klap = Math.max(this.klap || 0, .35); } }
      else if (p) { this.x += p[0]; this.z += p[1]; if (wiel) this.v *= .5; }
      const w = this.verkeer?.(this.x + c * d, this.z + s * d, r, c * this.v, s * this.v);
      if (w) {
        this.x += w.dx; this.z += w.dz; const l = Math.hypot(w.dx, w.dz) || 1, nx = w.dx / l, nz = w.dz / l, dicht = -((c * this.v - w.vx) * nx + (s * this.v - w.vz) * nz);
        if (dicht > 0) { const kop = Math.abs(c * nx + s * nz); this.v += (c * nx + s * nz) * dicht * w.massa * 1.15; if (kop < .5) this.v *= .97; if (dicht > 1.5) this.klap = Math.max(this.klap || 0, Math.min(1, dicht / 14)); }
        if (d && wiel) this.h += -Math.sign(d) * (w.dx * s - w.dz * c) * .1;
      }
      const b = this.wereld.botsing(this.x + c * d, this.z + s * d, r);
      if (!b) continue;
      this.x += b[0]; this.z += b[1];
      const l = Math.hypot(...b) || 1, tegen = -(b[0] * c + b[1] * s) / l * Math.sign(this.v);
      if (tegen > .25) { if (Math.abs(this.v) > 4) this.klap = Math.min(1, Math.abs(this.v) / 20); this.v *= -.12 * tegen; }
      else this.v *= 1 - dt * 3;
      // Schampen draait de neus mee.
      if (d) this.h += -Math.sign(d) * (b[0] * s - b[1] * c) * .12;
    }
  }

  auto(dt, i) {
    const a = this.a, g = this.wereld.grond(this.x, this.z), los = !a.terrein && [KLAS.GROEN, KLAS.OVERIG, 0].includes(g.klas) && g.vast, nat = g.klas === KLAS.NAT;
    const top = a.top / 3.6 * (nat ? .06 : los ? .4 : 1), v = this.v;
    let acc = 0;
    if (i.gas > 0) acc = v < -.3 ? a.rem : i.gas * a.trek * Math.max(0, 1 - Math.pow(Math.max(0, v) / top, 1.6));
    else if (i.gas < 0) acc = v > .3 ? i.gas * a.rem : i.gas * 2.2 * Math.max(0, 1 + v / 6);
    if (i.hand) acc -= Math.sign(v) * a.rem * .8;
    acc -= v * (los ? .35 : .025) + Math.sign(v) * .12;
    if (v > top) acc -= (v - top) * 1.5;
    acc *= this.nat ? .85 : 1;
    const w = v + acc * dt; this.v = i.gas === 0 && Math.sign(w) !== Math.sign(v) && Math.abs(v) < .3 ? 0 : w;
    const wb = a.as[0] - a.as[1], grip = a.grip * (this.nat ? .72 : 1) * (los ? .6 : 1) * (i.hand ? .7 : 1);
    const grens = Math.min(.62, Math.atan(grip * wb / Math.max(1, this.v * this.v)));
    this.stuur = naar(this.stuur, i.stuur * grens, 1 - Math.exp(-dt * 7));
    const om = this.v * Math.tan(this.stuur) / wb; this.h += om * dt; this.zij = om * this.v; this.langs = acc;
    const b = a.breed / 2 * .95;
    this.verplaats(dt, a.bus ? [[5, b], [2.5, b], [0, b], [-2.5, b], [-5, b]] : [[a.lang / 2 - b, b], [0, b], [-a.lang / 2 + b, b]]);
    this.fase += this.v * dt;
  }

  fiets(dt, i) {
    const a = this.a, g = this.wereld.grond(this.x, this.z), los = [KLAS.GROEN, 0].includes(g.klas) && !a.dik, top = a.top / 3.6 * (g.klas === KLAS.NAT ? .1 : los ? .5 : 1) * (i.ren ? 1 : .8), v = this.v;
    let acc = i.gas > 0 ? a.kracht * i.gas * Math.max(0, 1 - v / top) * 1.6 : i.gas < 0 ? (v > .2 ? -5 : -.8 * (v > -1)) : -.12 * Math.sign(v);
    if (v > top) acc -= (v - top); if (i.hand) acc -= 5 * Math.sign(v);
    const w = v + acc * dt; this.v = i.gas <= 0 && v > 0 && w < 0 ? 0 : w;
    const grens = Math.min(.75, Math.atan(4.2 * 1.06 / Math.max(.8, v * v)));
    this.stuur = naar(this.stuur, i.stuur * grens, 1 - Math.exp(-dt * 6));
    const om = this.v * Math.tan(this.stuur) / 1.06; this.h += om * dt; this.zij = om * this.v; this.langs = acc;
    this.verplaats(dt, [[.4, .33], [-.4, .33]]);
    this.fase += (i.gas > 0 ? Math.max(this.v, 1) : 0) * dt * 1.7;
  }

  voet(dt, i) {
    // Lopen gaat ten opzichte van waar je kijkt.
    const wil = Math.hypot(i.gas, i.stuur), snel = i.ren ? 5.2 : 1.7, basis = this.h + this.kijk.h;
    if (wil > .1) { const r = basis + Math.atan2(i.stuur, i.gas), d = hoekverschil(r, this.h) * (1 - Math.exp(-dt * 12)); this.h += d; this.kijk.h -= d; }
    this.v = naar(this.v, Math.min(1, wil) * snel, 1 - Math.exp(-dt * 9)); if (this.v < .03) this.v = 0;
    this.verplaats(dt, [[0, .28]]);
    this.fase += this.v * dt * (i.ren ? 2.6 : 3.7);
  }

  vlieg(dt, i) {
    this.gas = klem(this.gas + (i.ren ? .5 : 0) * dt - (i.hand ? .5 : 0) * dt, 0, 1);
    const g = this.wereld.grond(this.x, this.z), hoogte = this.y - g.y - 1.2, opGrond = hoogte < .15;
    this.rol = naar(this.rol, i.stuur * 1.05, 1 - Math.exp(-dt * 1.9));
    const lift = klem(this.v / 26, 0, 1);
    const doel = opGrond && this.v < 26 ? 0 : -i.gas * .5 - (this.v < 24 ? .35 * (1 - this.v / 24) : 0);
    this.stamp = naar(this.stamp, doel, 1 - Math.exp(-dt * 1.7));
    if (opGrond) this.rol = naar(this.rol, 0, 1 - Math.exp(-dt * 6));
    this.v += (this.gas * 9 - this.v * this.v * .0021 - Math.sin(this.stamp) * 8 - (opGrond && this.gas < .05 ? 3 : 0)) * dt; this.v = klem(this.v, 0, 95);
    this.h += (opGrond ? i.stuur * .7 * klem(this.v / 8, 0, 1) : Math.tan(klem(this.rol, -1.1, 1.1)) * 9.81 / Math.max(18, this.v) * 1.25) * dt;
    const c = Math.cos(this.h), s = -Math.sin(this.h), hv = this.v * Math.cos(this.stamp);
    this.x += c * hv * dt; this.z += s * hv * dt;
    const daal = this.v * Math.sin(this.stamp) - (1 - lift) * 7; this.y += daal * dt; this.daal = daal;
    const n = this.wereld.grond(this.x, this.z), p = this.y < n.y + 45 && this.wereld.pandOp(this.x, this.z);
    if ((p && this.y < n.y + p[6] + .8) || (this.y < n.y + 1.2 && (daal < -5 || Math.abs(this.rol) > .6)) || (n.klas === KLAS.NAT && this.y < n.y + 1.6)) {
      this.klap = 1; this.neer?.(); this.y = n.y + 170; this.v = 48; this.gas = .7; this.rol = this.stamp = 0; this.sprong = true; return;
    }
    if (this.y < n.y + 1.2) { this.y = n.y + 1.2; this.stamp = Math.max(this.stamp, 0); }
    this.y = Math.min(this.y, 1500);
    this.fase += (this.gas * 60 + 12) * dt;
  }

  toon(dt) {
    const m = this.model, c = Math.cos(this.h), s = -Math.sin(this.h), H = (l, b = 0) => this.wereld.grond(this.x + c * l - s * b, this.z + s * l + c * b).y;
    m.rotation.order = 'YZX';
    if (this.soort === 'vlieg') { m.position.set(this.x, this.y, this.z); m.rotation.set(-this.rol, this.h, this.stamp); m.prop.rotation.x = this.fase; }
    else {
      const l = this.soort === 'auto' ? (this.a.as[0] - this.a.as[1]) / 2 : .5, b = this.soort === 'auto' ? this.a.breed / 2 - .1 : 0;
      const v = b ? (H(l, b) + H(l, -b)) / 2 : H(l), a = b ? (H(-l, b) + H(-l, -b)) / 2 : H(-l), y = this.soort === 'voet' ? H(0) : (v + a) / 2, k = this.sprong ? 1 : 1 - Math.exp(-dt * 16);
      this.y = naar(this.y, y, k); this.stamp = this.soort === 'voet' ? 0 : naar(this.stamp || 0, Math.atan2(v - a, 2 * l), k);
      this.kantel = b ? naar(this.kantel || 0, Math.atan2((H(0, b) - H(0, -b)), 2 * b), k) : 0;
      m.position.set(this.x, this.y, this.z);
      if (this.soort === 'auto') {
        m.rotation.set(-this.kantel, this.h, this.stamp);
        m.kast.rotation.x = naar(m.kast.rotation.x, klem((this.zij || 0) * .0065, -.07, .07), k * .4); m.kast.rotation.z = naar(m.kast.rotation.z, klem((this.langs || 0) * .004, -.04, .04), k * .4);
        for (const w of m.wielen) { w.q.rotation.z = -this.fase / w.r; if (w.voor) w.d.rotation.y = this.stuur; }
      } else if (this.soort === 'fiets') { this.rol = naar(this.rol || 0, Math.atan((this.zij || 0) / 9.81), k); m.rotation.set(-this.rol, this.h, this.stamp); for (const w of m.wielen) w.rotation.z -= this.v * dt / .35; trap(m, this.fase); }
      else { m.rotation.set(0, this.h, 0); loop(m, this.fase, klem(this.v * .3, 0, .85)); }
    }
    this.licht.intensity = this.soort === 'auto' ? this.nacht * 260 : this.soort === 'fiets' ? this.nacht * 50 : 0;
    this.licht.visible = this.licht.intensity > 1;
    this.licht.position.set(this.x + c * 1.6, this.y + 1, this.z + s * 1.6); this.licht.target.position.set(this.x + c * 16, this.y - .3, this.z + s * 16);
  }

  /** Camerastanden: 0 achter, 1 van binnenuit, 2 hoog. */
  zetCamera(cam, dt) {
    const S = this.soort, m = this.camera;
    const [af, op, kijkop, oog, vo] = S === 'auto' ? this.a.bus ? [15, 5.5, 2.4, 1.95, 5.6] : this.a.trekker ? [8.5, 4, 1.8, 2.3, -.4] : this.a.dicht ? [8, 3.4, 1.6, 1.85, 1.2] : [6.4, 2.6, 1.1, this.a.ruit ? Math.max(...this.a.ruit.map(q => q[1])) - .22 : 1.2, .15]
      : S === 'fiets' ? [4.6, 2.3, 1.25, 1.75, .12] : S === 'voet' ? [3.6, 2.05, 1.45, 1.66, .1] : [16, 4.2, 1, .75, 1.1];
    const h = this.h + this.kijk.h, kv = this.kijk.v;
    this.model.visible = !(m === 1 && S !== 'vlieg');
    if (m === 1) {
      const c = Math.cos(this.h), s = -Math.sin(this.h);
      cam.position.set(this.x + c * vo, this.y + oog, this.z + s * vo);
      const st = (this.stamp || 0) * (S === 'voet' ? 0 : 1) + kv, r = Math.cos(st);
      cam.up.set(0, 1, 0); cam.lookAt(cam.position.x + Math.cos(h) * r, cam.position.y + Math.sin(st), cam.position.z - Math.sin(h) * r);
      if (S === 'vlieg') cam.rotateZ(this.rol); else if (S === 'fiets') cam.rotateZ((this.rol || 0) * .5);
      this.sprong = false; return;
    }
    const f = m === 2 ? S === 'vlieg' ? 3.5 : 6 : 1, el = klem((m === 2 ? .85 : Math.atan2(op - kijkop, af)) - kv, -.05, 1.5), R = af * f;
    const doelh = S === 'voet' ? h : h; this.ch = this.sprong ? doelh : this.ch + hoekverschil(doelh, this.ch) * (1 - Math.exp(-dt * (this.kijk.t < .3 || S === 'voet' ? 18 : 5)));
    let x = this.x - Math.cos(this.ch) * R * Math.cos(el), z = this.z + Math.sin(this.ch) * R * Math.cos(el), y = this.y + kijkop + R * Math.sin(el);
    // Camera niet door gevels: haal hem naar voren tot hij vrij staat.
    if (S !== 'vlieg' && m === 0) for (let i = 10; i > 1; i--) { const t = i / 10, px = this.x + (x - this.x) * t, pz = this.z + (z - this.z) * t, p = this.wereld.pandOp(px, pz); if (!p || this.wereld.grond(px, pz).y + p[6] < y) { if (i < 10) { const q = Math.max(.15, t - .05); x = this.x + (x - this.x) * q; z = this.z + (z - this.z) * q; y = this.y + kijkop + (y - this.y - kijkop) * q; } break; } }
    y = Math.max(y, this.wereld.grond(x, z).y + .4);
    cam.up.set(0, 1, 0); cam.position.set(x, y, z); cam.lookAt(this.x, this.y + kijkop, this.z);
    this.sprong = false;
  }
}
