// Kleine gereedschapskist om vormen samen te stellen tot één geometrie met kleuren.
import * as THREE from '../vendor/three.module.min.js';

const kl = new THREE.Color();
export class Bouwsel {
  constructor() { this.p = []; this.n = []; this.c = []; }
  bij(geo, kleur, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    if (!g.attributes.normal) g.computeVertexNormals();
    this.p.push(...g.attributes.position.array); this.n.push(...g.attributes.normal.array);
    kl.set(kleur);
    for (let i = 0; i < g.attributes.position.count; i++) this.c.push(kl.r, kl.g, kl.b);
    return this;
  }
  /** Een geometrie die zijn eigen kleuren al heeft. */
  bijkleur(g, x, y, z) { const q = g.clone(); q.translate(x, y, z); this.p.push(...q.attributes.position.array); this.n.push(...q.attributes.normal.array); this.c.push(...q.attributes.color.array); return this; }
  doos(l, h, b, kleur, x, y, z, rz = 0, ry = 0) { return this.bij(new THREE.BoxGeometry(l, h, b), kleur, x, y, z, 0, ry, rz); }
  rol(r, h, kleur, x, y, z, rx = 0, rz = 0, r2 = r, n = 10) { return this.bij(new THREE.CylinderGeometry(r2, r, h, n), kleur, x, y, z, rx, 0, rz); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
export const gekleurd = new THREE.MeshLambertMaterial({ vertexColors: true });
