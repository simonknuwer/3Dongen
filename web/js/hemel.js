// Zon, lucht, sterren, mist en regen. Zonnestand uitgerekend voor Dongen.
import * as THREE from '../vendor/three.module.min.js';
import { gedeeld } from './materialen.js';

const RAD = Math.PI / 180, LAT = 51.627 * RAD, LON = 4.94;

/** Zomertijd in Nederland: laatste zondag van maart en oktober, 01:00 UTC. */
export function utcVerschil(klok) {
  const j = new Date(klok).getUTCFullYear(), laatste = m => { const d = new Date(Date.UTC(j, m + 1, 0, 2)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return +d; };
  return klok >= laatste(2) && klok < laatste(9) + 36e5 ? 2 : 1;
}
export function zonnestand(klok) {
  const utc = klok - utcVerschil(klok) * 36e5, d = utc / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * RAD, L = (280.459 + .98564736 * d) * RAD + (1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), H = (280.46062 + 360.98564737 * d + LON) * RAD - ra;
  const hoogte = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(LAT) - Math.sin(LAT) * Math.cos(H));
  return { hoogte, az, x: Math.cos(hoogte) * Math.sin(az), y: Math.sin(hoogte), z: -Math.cos(hoogte) * Math.cos(az) };
}

const mengk = (a, b, t) => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
const K = c => new THREE.Color(c);

export class Hemel {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer; this.weer = 'helder'; this.nacht = 0;
    this.zon = new THREE.DirectionalLight('#fff', 3); this.zon.castShadow = true;
    this.schaduw(2048, 95);
    this.hemi = new THREE.HemisphereLight('#bcd4ea', '#8a8068', 1); scene.add(this.zon, this.zon.target, this.hemi);
    scene.fog = new THREE.FogExp2('#c5d6e2', .00025);
    this.u = { boven: { value: K('#3a76b8') }, onder: { value: K('#c5d6e2') }, zon: { value: new THREE.Vector3(0, 1, 0) }, zk: { value: K('#fff') }, wolk: { value: .35 }, nacht: { value: 0 }, t: gedeeld.uTijd };
    this.koepel = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 d; void main(){ d=normalize(position); vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `uniform vec3 boven,onder,zon,zk; uniform float wolk,nacht,t; varying vec3 d;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.; a*=.5; } return s; }
        void main(){ vec3 r=normalize(d); float y=max(r.y,0.); vec3 c=mix(onder,boven,pow(y,.48));
          float z=max(dot(r,zon),0.); c+=zk*(pow(z,8.)*.12+pow(z,90.)*.35)*(1.-wolk*.75);
          c+=zk*smoothstep(.99985,.99995,z)*8.*(1.-smoothstep(.5,.9,wolk));
          if(r.y>.015){ vec2 q=r.xz/(r.y+.12)*1.5+t*.0035; float f=fb(q), a=smoothstep(1.02-wolk*.95,1.32-wolk*.95,f+.32)*smoothstep(.015,.16,r.y); vec3 w=mix(onder*1.12+zk*.12,onder*.72,smoothstep(.35,.85,fb(q*1.7+3.))); c=mix(c,w,a*.9);
            vec2 s=r.xz/(1.+r.y)*220.; vec2 i=floor(s); float st=step(.9965,h(i))*smoothstep(.45,.0,length(fract(s)-.5)); c+=st*nacht*(1.-a)*h(i+9.)*1.2; }
          gl_FragColor=vec4(c,1.); #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`.replace('gl_FragColor=vec4(c,1.); #include', 'gl_FragColor=vec4(c,1.);\n#include') }));
    this.koepel.frustumCulled = false; this.koepel.renderOrder = -1; scene.add(this.koepel);
    const N = 2600, p = new Float32Array(N * 6); for (let i = 0; i < N; i++) { const x = Math.random() * 40 - 20, y = Math.random() * 20, z = Math.random() * 40 - 20; p.set([x, y, z, x + .02, y - .55, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.regen = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#b8c6d0', transparent: true, opacity: .3 })); this.regen.frustumCulled = false; this.regen.visible = false; scene.add(this.regen);
  }
  schaduw(px, r) { const s = this.zon.shadow; s.map?.dispose(); s.map = null; s.mapSize.set(px, px); Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 700 }); s.camera.updateProjectionMatrix(); s.bias = -.0004; s.normalBias = .06; this.sr = r; }

  update(klok, cam, P, dt, vliegt) {
    const z = zonnestand(klok), graden = z.hoogte / RAD, dag = THREE.MathUtils.smoothstep(graden, -7, 9), W = { helder: .3, bewolkt: .86, regen: .97, mist: .8 }[this.weer], grijs = this.weer === 'helder' ? 0 : this.weer === 'bewolkt' ? .7 : .92;
    this.nacht = 1 - THREE.MathUtils.smoothstep(graden, -6, 3);
    const warm = 1 - THREE.MathUtils.smoothstep(graden, 0, 16), gloed = warm * THREE.MathUtils.smoothstep(graden, -8, -1);
    let boven = mengk(K('#0a1430'), K('#2f6fb8'), dag), onder = mengk(K('#1c2a45'), K('#bcd3e4'), dag); onder.lerp(K('#e8955a'), gloed * .62); boven.lerp(K('#5a5a8c'), gloed * .3);
    const gr = mengk(K('#1a212e'), K('#a9b4bd'), dag); boven.lerp(gr.clone().multiplyScalar(.85), grijs); onder.lerp(gr, grijs);
    const maan = graden < -4, zk = mengk(K('#ffb070'), K('#fff4e2'), graden / 22);
    this.u.boven.value.copy(boven); this.u.onder.value.copy(onder); this.u.zon.value.set(z.x, z.y, z.z); this.u.zk.value.copy(zk).multiplyScalar(graden > -3 ? 1 : 0); this.u.wolk.value += (W - this.u.wolk.value) * Math.min(1, dt); this.u.nacht.value = this.nacht;
    this.koepel.position.copy(cam.position);
    const licht = maan ? .5 : 3.1 * THREE.MathUtils.smoothstep(graden, -1, 12) * (1 - grijs * .82);
    this.zon.intensity = licht; this.zon.color.copy(maan ? K('#8fa8d8') : zk); this.zon.castShadow = licht > .1;
    const s = maan ? { x: .4, y: .8, z: .45 } : { x: z.x, y: Math.max(z.y, .07), z: z.z }, stap = this.sr * 2 / this.zon.shadow.mapSize.x * 8, px = Math.round(P.x / stap) * stap, pz = Math.round(P.z / stap) * stap;
    this.zon.target.position.set(px, P.y, pz); this.zon.position.set(px + s.x * 320, P.y + s.y * 320, pz + s.z * 320);
    this.hemi.intensity = 2.1 - .4 * dag + .4 * dag * grijs; this.hemi.color.copy(mengk(K('#4d6494'), K('#cfe0ef'), dag)); this.hemi.groundColor.copy(mengk(K('#3a3630'), K('#8d8470'), dag));
    this.scene.fog.color.copy(onder); this.scene.fog.density = { helder: vliegt ? .00009 : .00022, bewolkt: vliegt ? .00014 : .00034, regen: .00085, mist: .009 }[this.weer];
    gedeeld.uLucht.value.copy(boven).lerp(onder, .55); gedeeld.uNacht.value = this.nacht;
    gedeeld.uNat.value += ((this.weer === 'regen' ? 1 : 0) - gedeeld.uNat.value) * Math.min(1, dt * .5);
    this.regen.visible = this.weer === 'regen';
    if (this.regen.visible) { this.valt = ((this.valt || 0) + dt * 11) % 20; this.regen.position.set(cam.position.x, cam.position.y - 10 - this.valt + (this.valt > 10 ? 10 : 0), cam.position.z); this.regen.material.opacity = .12 + .24 * dag; }
    return z;
  }
}
