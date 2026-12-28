// Echte gevels: straatfoto's van Mapillary, rechtgetrokken en vlak voor de muren gezet. Laadt alleen wat dichtbij is.
import * as THREE from '../vendor/three.module.min.js';
import { gedeeld } from './materialen.js';

export class Gevels {
  async begin(scene) {
    this.scene = scene; this.delen = [];
    try { const d = await (await fetch('data/gevels.json')).json(); this.makers = d.makers; this.delen = d.delen.map(([naam, x0, z0, x1, z1]) => ({ naam, x0, z0, x1, z1 })); } catch { /* zonder fotogevels werkt de wereld ook */ }
  }
  update(x, z) {
    let dichtst = null;
    for (const v of this.delen || []) {
      const d = v.d = Math.hypot(Math.max(v.x0 - x, 0, x - v.x1), Math.max(v.z0 - z, 0, z - v.z1));
      if (!v.mesh && !v.laadt && d < 350 && (!dichtst || d < dichtst.d)) dichtst = v;
      if (v.mesh && d > 600) { this.scene.remove(v.mesh); v.mesh.geometry.dispose(); v.mesh.material.map.dispose(); v.mesh.material.dispose(); v.mesh = null; }
    }
    if (dichtst && !this.bezig) this.laad(dichtst);
  }
  async laad(v) {
    v.laadt = this.bezig = true;
    try {
      const [d, t] = await Promise.all([fetch(`data/gevel/${v.naam}.json`).then(r => r.json()), new THREE.TextureLoader().loadAsync(`data/gevel/${v.naam}.jpg`)]);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.u, 2)); g.setIndex(d.i); g.computeVertexNormals();
      const m = new THREE.MeshLambertMaterial({ map: t, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      m.onBeforeCompile = s => {
        s.uniforms.uNat = gedeeld.uNat;
        s.fragmentShader = 'uniform float uNat;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb=min(vec3(.95),pow(diffuseColor.rgb,vec3(.87))*1.4)*(1.-uNat*.2);');
      };
      v.mesh = new THREE.Mesh(g, m); v.mesh.receiveShadow = true; v.mesh.matrixAutoUpdate = false; this.scene.add(v.mesh);
      v.laadt = false;
    } catch (e) { console.warn(v.naam, e); }
    this.bezig = false;
  }
}
