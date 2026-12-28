// Bussen volgens de echte dienstregeling (OVapi/NDOV), op de echte route.
import * as THREE from '../vendor/three.module.min.js';
import { maakLijnbus } from './voertuigen.js';
import { halteUV, bordMateriaal } from './borden.js';

const DAG = 864e5, iso = ms => new Date(ms).toISOString().slice(0, 10); // ms is al Nederlandse kloktijd
const STOP = 9; // seconden halteren, als de dienstregeling alleen hele minuten kent

export class OV {
  constructor(scene, wereld, net, d) {
    Object.assign(this, { scene, wereld, net, d }); this.bussen = new Map(); this.actief = [];
    this.dagen = Object.keys(d.kalender).sort();
    for (const p of d.patronen) this.spreid(p);
    this.zetHaltes();
  }

  /** De dienstregeling rondt af op minuten; haltes met dezelfde tijd worden naar afstand uitgesmeerd. */
  spreid(p) {
    const h = p.haltes;
    for (let i = 0; i < h.length;) {
      let j = i; while (j + 1 < h.length && h[j + 1][3] <= h[i][3]) j++;
      if (j > i && i > 0) { const t = h[i][2], t1 = j + 1 < h.length ? h[j + 1][2] : t + 60, s0 = h[i][1], s1 = j + 1 < h.length ? h[j + 1][1] : h[j][1] + 300; for (let q = i; q <= j; q++) h[q][2] = h[q][3] = t + (t1 - t) * (h[q][1] - s0) / Math.max(1, s1 - s0); }
      i = j + 1;
    }
    p.duur = h.at(-1)[2];
  }

  /** Dienstregeling van een dag; buiten de geldige periode de laatste vergelijkbare weekdag. */
  dag(ms) {
    let k = iso(ms);
    if (!(k in this.d.kalender)) { const w = new Date(ms).getUTCDay(), l = this.dagen.filter(x => new Date(x).getUTCDay() === w); k = l[Math.min(l.length - 1, 3)]; }
    return this.d.schemas[this.d.kalender[k]];
  }

  /** Route op de rijbaan leggen: rechts van het hart van de weg waar de bus rijdt. */
  route(p) {
    if (p.r) return p.r;
    const pad = p.pad, cum = [0]; for (let i = 1; i < pad.length; i++) cum.push(cum[i - 1] + Math.hypot(pad[i][0] - pad[i - 1][0], pad[i][1] - pad[i - 1][1]));
    let uit = [], j = 1;
    for (let s = 0; s <= cum.at(-1); s += 5) {
      while (j < cum.length - 1 && cum[j] < s) j++;
      const l = cum[j] - cum[j - 1] || 1, t = (s - cum[j - 1]) / l, dx = (pad[j][0] - pad[j - 1][0]) / l, dz = (pad[j][1] - pad[j - 1][1]) / l, x = pad[j - 1][0] + dx * l * t, z = pad[j - 1][1] + dz * l * t;
      const q = this.net.dichtst(x, z, 1, 16, [dx, dz]);
      if (q) { const r = q.dx * dx + q.dz * dz > 0 ? 1 : -1, o = this.net.baan(q.k, q.k.een ? 1 : r, 'auto'); uit.push([q.x + q.dz * o, q.z - q.dx * o]); }
      else uit.push([x - dz * 1.6, z + dx * 1.6]);
    }
    for (let k = 0; k < 3; k++) uit = uit.map((q, i) => i && i < uit.length - 1 ? [(uit[i - 1][0] + q[0] * 2 + uit[i + 1][0]) / 4, (uit[i - 1][1] + q[1] * 2 + uit[i + 1][1]) / 4] : q);
    return p.r = uit;
  }
  plek(p, s) { const r = this.route(p), f = Math.max(0, Math.min(r.length - 1.001, (s - p.van) / 5)), i = f | 0, t = f - i; return [r[i][0] + (r[i + 1][0] - r[i][0]) * t, r[i][1] + (r[i + 1][1] - r[i][1]) * t]; }

  langs(p, t) { // afstand langs de route op t seconden na het begin
    const h = p.haltes; let i = 0; while (i < h.length - 2 && h[i + 1][2] <= t) i++;
    const weg = h[i][3] + (i && h[i][3] - h[i][2] < STOP ? STOP : 0), aan = Math.max(weg + 5, h[i + 1][2]), f = Math.max(0, Math.min(1, (t - weg) / (aan - weg))), g = f * f * (3 - 2 * f);
    return { s: h[i][1] + (h[i + 1][1] - h[i][1]) * (f * .6 + g * .4), i, stil: t < weg };
  }

  ritten(ms) {
    const uit = [];
    for (const d of [0, 1]) { const dag = ms - d * DAG, sec = (ms - Math.floor(ms / DAG) * DAG) / 1e3 + d * 86400; for (const i of this.dag(dag)) { const r = this.d.ritten[i]; if (r.t <= sec && sec <= r.t + this.d.patronen[r.p].duur) uit.push({ id: i + '_' + d, r, p: this.d.patronen[r.p], start: ms - (sec - r.t) * 1e3 }); } }
    return uit;
  }

  update(ms, P, nacht, zicht) {
    if (Math.abs(ms - (this.laatst ?? 0)) > 500) { this.laatst = ms; this.actief = this.ritten(ms); }
    const hier = new Set();
    for (const a of this.actief) {
      const t = (ms - a.start) / 1e3, l = this.langs(a.p, t); a.halte = a.p.haltes[l.i + 1]; a.stil = l.stil;
      const [x, z] = this.plek(a.p, l.s); a.x = x; a.z = z; a.buiten = l.s < a.p.van || l.s > a.p.van + (this.route(a.p).length - 1) * 5;
      if (a.buiten || (Math.hypot(x - P.x, z - P.z) > zicht && this.volg !== a.id)) continue;
      hier.add(a.id);
      let b = this.bussen.get(a.id);
      const k = this.plek(a.p, l.s + 3.3), q = this.plek(a.p, l.s - 2.9), h = Math.atan2(-(k[1] - q[1]), k[0] - q[0]);
      if (!b) { b = { g: maakLijnbus(`${a.r.lijn} ${a.r.naar}`) }; this.scene.add(b.g); this.bussen.set(a.id, b); b.x = x; b.z = z; }
      const y1 = this.wereld.grond(k[0], k[1]).y, y0 = this.wereld.grond(q[0], q[1]).y, dt = Math.max(.001, (ms - (b.ms ?? ms - 16)) / 1e3), bx = (k[0] * 2.9 + q[0] * 3.3) / 6.2, bz = (k[1] * 2.9 + q[1] * 3.3) / 6.2;
      b.v = Math.min(25, Math.hypot(bx - b.x, bz - b.z) / dt); b.g.wielen.forEach(w => w.q.rotation.z -= Math.hypot(bx - b.x, bz - b.z) / w.r); b.ms = ms;
      b.x = bx; b.z = bz; b.y = (y0 + y1) / 2; b.h = h; b.g.position.set(b.x, b.y, b.z); b.g.rotation.order = 'YZX'; b.g.rotation.set(0, h, Math.atan2(y1 - y0, 6.2)); b.a = a;
    }
    for (const [id, b] of this.bussen) if (!hier.has(id)) { this.scene.remove(b.g); b.g.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); }); this.bussen.delete(id); }
  }

  /** Eerstvolgende vertrekken bij een halte. */
  vertrek(naam, ms, n = 6) {
    const uit = [], nul = Math.floor(ms / DAG) * DAG;
    for (const d of [-1, 0, 1]) for (const i of this.dag(nul + d * DAG)) { const r = this.d.ritten[i], p = this.d.patronen[r.p]; p.haltes.forEach((h, j) => { if (h[0] === naam && j < p.haltes.length - 1) { const t = nul + d * DAG + (r.t + h[3]) * 1e3; if (t > ms - 2e4) uit.push([t, r.lijn, r.naar]); } }); }
    return uit.sort((a, b) => a[0] - b[0]).slice(0, n);
  }
  halteBij(x, z) { let b = null, d = 1e9; for (const h of this.d.haltes) { const e = Math.hypot(h[1] - x, h[2] - z); if (e < d) { d = e; b = h; } } return [b, d]; }

  zetHaltes() {
    const uv = halteUV(), g = new THREE.PlaneGeometry(.75, .75), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, uv[0] + u.getX(i) * uv[2], uv[1] + u.getY(i) * uv[2]);
    this.hm = this.d.haltes.map(h => { const q = new THREE.Group(), b = new THREE.Mesh(g, bordMateriaal), p = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 2.9, 6), new THREE.MeshLambertMaterial({ color: '#6d7276' })); b.position.y = 2.6; b.position.z = .05; p.position.y = 1.45; q.add(b, p); q.h = h; this.scene.add(q);
      const w = this.net.dichtst(h[1], h[2], 1, 25); if (w) q.rotation.y = Math.atan2(w.dx, w.dz); return q; });
  }
  hoogtes(P) { for (const q of this.hm) { q.visible = Math.hypot(q.h[1] - P.x, q.h[2] - P.z) < 350; if (q.visible) q.position.set(q.h[1], this.wereld.grond(q.h[1], q.h[2]).y, q.h[2]); } }
}
