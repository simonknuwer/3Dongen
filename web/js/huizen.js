// Huizen in detail: dak en voortuin met de luchtfoto erop, voorgevels met echte kozijnen, beplanting per tuin.
import * as THREE from '../vendor/three.module.min.js';
import { Bouwsel, gekleurd } from './vormen.js';
import { gedeeld } from './materialen.js';

const WIT = '#e6e5df', GRIJS = '#8b9093', DONKER = '#2b3034', STEEN = '#96713f';
const DEUREN = ['#24303a', '#1d2a22', '#5a2320', '#e2e0d8', '#3a3f44', '#6b4a2b'];
let teller = 0;
const ruis = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Kozijn met neg, vakken en raamdorpel; x = langs de gevel, y = hoog, z = naar de straat. */
function raam(b, r, x, y, w, h, d, vakken) {
  const k = .075;
  b.doos(w, k, .1, WIT, x, y + k / 2, d + .02).doos(w, k, .1, WIT, x, y + h - k / 2, d + .02);
  for (const s of [-1, 1]) b.doos(k, h, .1, WIT, x + s * (w - k) / 2, y + h / 2, d + .02);
  let u = -w / 2; vakken.forEach((v, i) => { u += v * w; if (i < vakken.length - 1) b.doos(k, h, .1, WIT, x + u, y + h / 2, d + .02); });
  b.doos(w + .12, .06, .2, '#6e6a63', x, y - .03, d + .07);
  // De kleur draagt twee toevalsgetallen: gordijn en licht.
  const t = ++teller; r.doos(w - .04, h - .04, .02, new THREE.Color().setRGB(ruis(t, 1), ruis(t, 2), 0), x, y + h / 2, d + .012);
}

function gevel(b, r, g) {
  const [, , , , , L, nr, [u0, u1, dr], [ud, dd], db] = g, w = u1 - u0, m = (u0 + u1) / 2, z = ruis(nr, 7);
  // Begane grond: brede pui met witte lijst erboven, voordeur ernaast.
  raam(b, r, m, .45, w - .15, 2.0, dr, z < .5 ? [.3, .7] : [.7, .3]);
  b.doos(w + .1, .14, .3, WIT, m, 2.56, dr + .14);
  b.doos(1.02, 2.25, .08, WIT, ud, 1.15, dd + .02).doos(.86, 2.06, .06, DEUREN[Math.floor(ruis(nr, 3) * DEUREN.length)], ud, 1.09, dd + .05);
  r.doos(.22, 1.1, .02, '#ffffff', ud + .18, 1.3, dd + .085);
  b.doos(.05, .3, .05, '#c9cccd', ud - .33, 1.05, dd + .1).doos(1.3, .1, .75, WIT, ud, 2.5, dd + .36).doos(1.2, .14, .5, '#8e8a82', ud, .05, dd + .25);
  b.doos(.2, .14, .02, '#f4f4f0', ud + (ud > m ? -.72 : .72), 1.65, dd + .02);
  // Verdieping: breed raam boven de pui, klein raam boven de deur.
  raam(b, r, m, 3.45, Math.min(w - .5, 2.5), 1.45, db, z < .5 ? [.35, .65] : [.5, .5]);
  raam(b, r, ud, 3.95, .62, .8, db, [1]);
  // Goot en regenpijp.
  b.doos(L, .13, .17, GRIJS, L / 2, 5.5, db + .1);
  if (nr % 4 < 2) b.rol(.04, 5.4, GRIJS, .08, 2.75, db + .06, 0, 0, .04, 6);
}

function schoorsteen(b, [, x, y, z, a]) {
  const c = new THREE.Matrix4().makeRotationY(a); const q = new Bouwsel();
  q.doos(.95, 1.5, .62, STEEN, 0, .1, 0).doos(1.05, .1, .72, '#a5a096', 0, .88, 0).rol(.1, .3, '#8a4a34', -.22, 1.05, 0).rol(.1, .3, '#8a4a34', .22, 1.05, 0);
  const g = q.geo().applyMatrix4(c); b.bijkleur(g, x, y, z);
}

/** Struik: blaadjeskaarten rond een lage bol, met dezelfde bladtextuur als de bomen. */
function struikvorm() {
  const p = [], n = [], u = [], c = [], idx = [];
  for (let i = 0; i < 16; i++) {
    const t = (i + .5) / 16, a = i * 2.39996, r = Math.sin(Math.PI * Math.min(.95, .25 + t * .75)) * .55, m = new THREE.Vector3(Math.cos(a) * r, .1 + t * .72, Math.sin(a) * r);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(ruis(i, 1) * 6, ruis(i, 2) * 6, ruis(i, 3) * 6)), k = p.length / 3;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], j) => {
      const v = new THREE.Vector3(x * .62, y * .62, 0).applyQuaternion(q); v.y *= .7; v.add(m); v.y = Math.max(-.03, Math.min(1.05, v.y));
      p.push(v.x, v.y, v.z); const w = new THREE.Vector3(v.x, v.y * .9 - .05, v.z).normalize(); n.push(w.x, w.y + .35, w.z);
      u.push(j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : .08); const l = .42 + .62 * Math.min(1, Math.max(0, v.y)); c.push(l, l, l);
    });
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx);
  return g;
}

export class Huizen {
  async begin(scene, blad) {
    // Tuinstruiken houden hun blad in de winter, anders dan de bomen.
    const groen = new THREE.MeshLambertMaterial({ map: blad.userData.zomer, alphaTest: .42, side: THREE.DoubleSide, vertexColors: true });
    groen.onBeforeCompile = blad.onBeforeCompile;
    const [d, foto] = await Promise.all([fetch('data/huizen.json').then(r => r.json()), new THREE.TextureLoader().loadAsync('data/huizen.jpg')]);
    foto.colorSpace = THREE.SRGBColorSpace; foto.anisotropy = 8;
    const groep = this.groep = new THREE.Group(), klein = this.klein = new THREE.Group(); this.midden = d.midden;
    // De foto is van dichtbij te zacht; pannen, tegels en korrel komen er in de shader overheen.
    const mat = dak => {
      const m = new THREE.MeshLambertMaterial({ map: foto, flatShading: true, side: THREE.DoubleSide });
      m.onBeforeCompile = s => {
        s.uniforms.uNat = gedeeld.uNat;
        s.vertexShader = 'varying vec3 vW2;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW2=position;');
        s.fragmentShader = 'uniform float uNat; varying vec3 vW2; float hs2(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          { float d=length(vViewPosition), dicht=1.-smoothstep(18.,60.,d);
            ${dak ? '' : 'diffuseColor.rgb=pow(diffuseColor.rgb,vec3(.6))*.85;'} // schaduw uit de luchtfoto ophalen
            ${dak ? 'float r=fract(vW2.y/.2); diffuseColor.rgb*=mix(1.,.8+.3*smoothstep(0.,.35,r),dicht);' : 'float k=.75+.5*hs2(floor(vW2.xz*28.)); float k2=.86+.28*hs2(floor(vW2.xz*7.)); diffuseColor.rgb*=mix(1.,k*k2,dicht*.7);'}
            diffuseColor.rgb*=1.-uNat*.3; }`);
      };
      m.customProgramCacheKey = () => 'huis' + dak;
      return m;
    };
    for (const laag of ['dak', 'tuin']) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d[laag].p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d[laag].u, 2)); g.setIndex(d[laag].i); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat(laag === 'dak')); m.receiveShadow = true; m.castShadow = laag === 'dak'; groep.add(m);
    }
    const b = new Bouwsel(), ruiten = new Bouwsel();
    for (const g of d.gevels) {
      if (g[0] === 'schoorsteen') { schoorsteen(b, g); continue; }
      const q = new Bouwsel(), r = new Bouwsel(); gevel(q, r, g);
      const w = new THREE.Matrix4().makeRotationY(g[4]).setPosition(g[1], g[2], g[3]);
      b.bijkleur(q.geo().applyMatrix4(w), 0, 0, 0); ruiten.bijkleur(r.geo().applyMatrix4(w), 0, 0, 0);
    }
    const muur = new THREE.Mesh(b.geo(), gekleurd); muur.castShadow = muur.receiveShadow = true; groep.add(muur);
    const glas = new THREE.MeshLambertMaterial({ vertexColors: true });
    glas.onBeforeCompile = s => {
      s.uniforms.uLucht = gedeeld.uLucht; s.uniforms.uLicht = gedeeld.uLicht;
      s.vertexShader = 'varying vec3 vW2;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW2=position;');
      s.fragmentShader = 'uniform vec3 uLucht; uniform float uLicht; varying vec3 vW2; vec3 gloed2;\n' + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 v=normalize(cameraPosition-vW2), n=normalize(cross(dFdx(vW2),dFdy(vW2))); float sp=.18+.62*pow(1.-abs(dot(v,n)),3.);
          float k=vColor.g, g=vColor.r<.4?.55+.25*sin((vW2.x+vW2.z)*38.):0.; vec3 c=mix(vec3(.03,.035,.04),vec3(.5,.48,.43),g*.55);
          diffuseColor.rgb=mix(c,uLucht,sp); gloed2=k*1.4<uLicht?vec3(1.,.7,.38)*(.5+g*.5):vec3(0.); }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=gloed2;');
    };
    groep.add(new THREE.Mesh(ruiten.geo(), glas));
    if (d.struiken.length) {
      const m = new THREE.InstancedMesh(struikvorm(), groen, d.struiken.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), O = new THREE.Vector3(0, 1, 0), K = new THREE.Color();
      d.struiken.forEach(([x, y, z, r, h, R, G, B], i) => {
        m.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(O, ruis(x, z) * 6.28), new THREE.Vector3(r, h, r)));
        // Kleur uit de foto, zonder de schaduw die erin zit.
        const l = 105 / Math.max(45, (R + G + B) / 3); m.setColorAt(i, K.setRGB(Math.min(1, R * l * 1.15 / 255), Math.min(1, G * l * 1.25 / 255), Math.min(1, B * l * .85 / 255), THREE.SRGBColorSpace));
      });
      m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); klein.add(m);
    }
    groep.add(klein); scene.add(groep); groep.updateMatrixWorld(true); groep.traverse(o => o.matrixAutoUpdate = false);
  }
  update(x, z) {
    if (!this.groep) return;
    const d = Math.hypot(x - this.midden[0], z - this.midden[1]) - this.midden[2];
    this.groep.visible = d < 1500; this.klein.visible = d < 300;
  }
}
