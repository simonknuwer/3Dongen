// Patronen en shaders: alles wordt in code getekend, er zijn geen textuurbestanden.
import * as THREE from '../vendor/three.module.min.js';

export const gedeeld = {
  uPat: { value: null }, uFoto: { value: null }, uFotoR: { value: new THREE.Vector4() },
  uTijd: { value: 0 }, uNat: { value: 0 }, uLucht: { value: new THREE.Color(.6, .75, .9) },
  uLicht: { value: 0 }, uNacht: { value: 0 },
};

let zaad = 7;
export const toeval = () => (zaad = zaad * 16807 % 2147483647) / 2147483647;

// --- patronen: 512 x 512, 1 kanaal, gemiddeld 0.5, naadloos -------------------
function patronen() {
  const N = 512, lagen = 10, d = new Uint8Array(N * N * lagen);
  const ruis = g => { const a = new Float32Array(g * g).map(toeval); return (x, y) => {
    x = x * g / N; y = y * g / N; const i = x | 0, j = y | 0, u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
    const q = (a_, b_) => a[(b_ % g) * g + a_ % g];
    return (q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t; }; };
  const n8 = ruis(8), n32 = ruis(32), n128 = ruis(128), n256 = ruis(256), wit = () => toeval() - .5;
  const steen = new Float32Array(4096).map(() => toeval() - .5);
  const F = [
    (x, y) => .5 + wit() * .22 + (n256(x, y) - .5) * .2 + (n8(x, y) - .5) * .08,                       // 0 asfalt
    (x, y) => { // 1 keperverband, stenen van 20 x 10 cm op 2 m
      const w = N / 20, i = x / w | 0, j = y / w | 0, fx = x / w - i, fy = y / w - j, m = ((i - j) % 4 + 4) % 4;
      const hor = m < 2, a = hor ? i - m : i, b = hor ? j : j - (m === 2 ? 1 : 0);
      const u = hor ? (fx + m) / 2 : (fy + (m === 2 ? 1 : 0)) / 2, v = hor ? fy : fx;
      const voeg = Math.min(u * 2, 2 - u * 2, v, 1 - v) < .07;
      return voeg ? .33 : .52 + steen[(((a + 40) % 20) * 53 + ((b + 40) % 20) * 7 + hor) & 4095] * .2 + wit() * .07; },
    (x, y) => { // 2 stoeptegels 30 x 30 in halfsteens, op 1.8 m
      const w = N / 6, j = y / w | 0, xx = x / w + (j & 1) * .5, i = xx | 0, u = xx - i, v = y / w - j;
      return Math.min(u, 1 - u, v, 1 - v) < .025 ? .34 : .51 + steen[(i % 6) * 31 + j * 7] * .1 + wit() * .06; },
    (x, y) => .5 + (n128(x, y) - .5) * .35 + (n32(x, y) - .5) * .25 + wit() * .3,                        // 3 gras
    (x, y) => .5 + (n128(x, y) - .5) * .55 + (n256(x, y) - .5) * .4 + wit() * .12,                       // 4 bodem
    (x, y) => .5 + Math.sin(y / N * Math.PI * 2 * 8) * .1 + (n128(x, y) - .5) * .25 + wit() * .1,        // 5 voren
    (x, y) => { // 6 metselwerk 21 x 6 cm op 1.05 x 0.96 m
      const j = y / 32 | 0, xx = x / (N / 5) + (j & 1) * .5, i = xx | 0, u = (xx - i) * 21, v = (y / 32 - j) * 6;
      return u < .9 || v < .9 ? .62 : .49 + steen[(i % 5) * 97 + j * 13] * .24 + wit() * .06; },
    (x, y) => { // 7 dakpannen op 1.2 x 1.2 m (4 rijen, 5 pannen)
      const u = x / N * 5 % 1, v = y / N * 4 % 1, i = x / N * 5 | 0, j = y / N * 4 | 0;
      return .36 + Math.sin(u * Math.PI) * .2 + (1 - v) * .06 - (v > .9 ? .14 : 0) + steen[i * 17 + j * 5] * .06 + wit() * .04; },
    (x, y) => .2 + n8(x, y) * .35 + n32(x, y) * .2 + ruis8b(x, y) * .05,                                // 8 grote vlekken
    (x, y) => .5 + wit() * .08 + (n32(x, y) - .5) * .12,                                                // 9 beton
  ];
  const ruis8b = ruis(64);
  F.forEach((f, l) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) d[l * N * N + y * N + x] = Math.max(0, Math.min(255, f(x, y) * 255)); });
  const t = new THREE.DataArrayTexture(d, N, N, lagen);
  t.format = THREE.RedFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const KOP = `
uniform highp sampler2DArray uPat; uniform sampler2D uFoto; uniform vec4 uFotoR;
uniform float uTijd, uNat, uLicht, uNacht; uniform vec3 uLucht; varying vec3 vW;
float hs(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*43.7); }
float pat(vec2 u,float l){ return texture(uPat,vec3(u,l)).r*2.; }
vec3 lin(vec3 c){ return pow(c,vec3(2.2)); }
vec3 deurkleur(float q){ return lin(q<.22?vec3(.9,.89,.86):q<.4?vec3(.13,.2,.17):q<.55?vec3(.16,.2,.3):q<.68?vec3(.36,.1,.1):q<.82?vec3(.42,.28,.17):vec3(.2,.21,.22)); }`;

let nr = 0;
function haak(mat, hoekpunt, hoofd, kleur, extra = '', eigen = {}, naam = '') {
  const sleutel = 'haak' + (naam || nr++); // anders deelt three.js één programma voor alle materialen
  mat.customProgramCacheKey = () => sleutel;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, gedeeld, eigen);
    s.vertexShader = hoekpunt[0] + '\nvarying vec3 vW;\n' + s.vertexShader.replace('#include <project_vertex>',
      `#include <project_vertex>\n{ vec4 w=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nw=instanceMatrix*w;\n#endif\nvW=(modelMatrix*w).xyz; }\n` + hoekpunt[1]);
    s.fragmentShader = KOP + hoofd + '\n' + s.fragmentShader.replace('#include <color_fragment>', kleur)
      .replace('#include <emissivemap_fragment>', extra);
  };
  return mat;
}

export function maakMaterialen(luchtfoto, r) {
  gedeeld.uPat.value = patronen();
  gedeeld.uFoto.value = luchtfoto;
  gedeeld.uFotoR.value.set(...r);

  const grond = foto => haak(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
    ['attribute float aMat; varying float vMat; varying vec2 vF;', 'vMat=aMat; vF=vec2(position.x,-position.z)/50000.+.5;'], 'varying float vMat; varying vec2 vF; uniform sampler2D uVak;', `
  {
    int m=int(vMat+.5); float d=length(vViewPosition); vec3 c=lin(vColor.rgb);
    // laag en schaal per materiaal
    float l=0., s=2., k=1.;
    if(m==1){l=1.;s=2.;} else if(m==2){l=1.;s=1.6;} else if(m==3){l=2.;s=1.8;} else if(m==4||m==15){l=9.;s=2.;}
    else if(m==5||m==9||m==13){l=3.;s=1.7;} else if(m==6||m==7||m==10||m==11){l=4.;s=2.3;} else if(m==8){l=5.;s=6.;}
    if(m==14) c*=mix(1.,pat(vW.xz/2.,0.),.5);
    else if(m!=12) c*=mix(1.,pat(vW.xz/s,l),k);
    if(m==15){ float v=fract((vW.x+vW.z)*.9); c*=.9+.1*step(.03,v); }
    float vlek=pat(vW.xz/83.,8.)*pat(vW.zx/29.,8.);
    bool groen=(m>=5&&m<=11);
    c*=mix(1.,vlek,groen?.35:.16);
    vec2 uv=(vW.xz-uFotoR.xy)/uFotoR.zw; uv.y=1.-uv.y;
    vec3 f=texture2D(uFoto,uv).rgb*1.12;
    float in_=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
    // Tuinen en groen krijgen van dichtbij de kleur van de luchtfoto: gazon, terras, moestuin.
    vec3 fd=texture2D(uVak,vF).rgb; if(m==11||m==5||m==6||m==9) c=mix(c,fd*(.5+.5*pat(vW.xz/1.7,3.)),m==11?mix(.6,.9,smoothstep(10.,60.,d)):.4);
    if(m!=12&&m!=14) c=mix(c,f,in_*smoothstep(60.,420.,d)*(groen?.85:.6)+in_*(groen?.18:0.));
    if(m==12){
      vec2 q=vW.xz*.11; float t=uTijd*.03;
      float g=pat(q+vec2(t,t*.6),8.)+pat(q*2.3-vec2(t*.8,t),8.)-1.7;
      vec3 v=normalize(cameraPosition-vW);
      float fr=.12+.75*pow(1.-clamp(v.y+g*.12,0.,1.),3.);
      c=mix(c*.5,uLucht,fr);
    }
    c*=1.-uNat*(m<5||m==15?.42:.2);
    diffuseColor.rgb=c;
  }`, '', { uVak: { value: foto } }, 'grond');

  const pand = haak(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    ['attribute float aSoort; attribute vec4 aU; varying vec4 vU; varying float vSoort, vH;',
      'vU=aU*.01; vSoort=aSoort; vH=position.y*.02-aU.z*.02;'],
    'varying vec4 vU; varying float vSoort, vH; float gloed; vec3 gloedkleur;', `
  {
    float d=length(vViewPosition), dicht=1.-smoothstep(45.,170.,d); int s=int(vSoort+.5); bool muur=s>7; int k=s-(muur?8:0);
    vec3 c=lin(vColor.rgb); float zaad=floor(vColor.a*255.+.5); gloed=0.; gloedkleur=vec3(1.,.72,.4);
    vec3 v=normalize(cameraPosition-vW); vec3 n=normalize(cross(dFdx(vW),dFdy(vW)));
    float spiegel=.22+.6*pow(1.-abs(dot(v,n)),3.);
    vec3 glas=mix(vec3(.025,.032,.038),uLucht,spiegel);
    if(muur){
      float u=vU.x,L=vU.y,h=vH,goot=vU.w;
      if(k==0){ float p=fract(u/.16); c*=mix(1.,.82+.26*step(.08,p)*(.85+.3*hs(vec2(floor(u/.16),zaad))),dicht); }
      else if(k==2){ c*=mix(1.,.9+.16*sin(u*25.),dicht*.8); if(h<.5) c=mix(c,vec3(.25),.7); }
      else c*=mix(1.,pat(vec2(u/1.05,h/.96),6.),dicht);
      float raam=0.,kozijn=0.,deur=0.,kb=max(.07,min(.16,d*.0016)); vec2 id=vec2(0.);
      if((k==1||k==3||k==4)&&L>1.7&&h>0.){
        float fl=k==1?2.75:3.3, br=k==1?2.7:2.2, n_=max(1.,floor(L/br)), cw=L/n_, ci=floor(u/cw), cx=(u/cw-ci-.5)*cw;
        float f=floor(h/fl), hy=h-f*fl; id=vec2(ci+zaad*3.,f+floor(L*7.));
        bool blind=k==1&&L>7.4&&hs(vec2(zaad,floor(L*5.)))<.62;
        bool past=f*fl+2.35<goot+.12;
        float hw=min(cw*.36,k==1?1.05:.95), lo=f<.5?.75:.9, ho=2.35;
        if(k==4&&f<.5){ lo=.35; ho=2.7; hw=cw*.45; }
        float dc=floor(hs(vec2(zaad,L))*n_);
        bool dv=f<.5&&k!=3&&ci==dc&&L<15.&&L>2.2&&!blind;
        if(dv&&goot>2.){
          float dx=cx-(k==1?-cw*.5+.75:0.);
          if(abs(dx)<.5&&h<2.2){ deur=1.; if(abs(dx)>.43||h>2.12) kozijn=1.; }
          float a=cx-.45; hw=min(hw,cw*.5-1.); if(k==1){ if(hw>.25&&abs(a-.1)<hw&&hy>lo&&hy<ho){ raam=1.; if(abs(a-.1)>hw-kb||hy<lo+kb||hy>ho-kb) kozijn=1.; } }
        } else if(past&&!(blind&&hs(id)<.86)&&abs(cx)<hw&&hy>lo&&hy<ho){
          raam=1.; if(abs(cx)>hw-kb||hy<lo+kb||hy>ho-kb||(hw>.8&&abs(cx+hw*.35)<.035)) kozijn=1.;
        }
        if(k==4&&abs(h-3.05)<.22&&goot>3.) c=deurkleur(hs(vec2(zaad,2.)));
      } else if(k==2&&L>7.){
        float n_=max(1.,floor(L/6.)),cw=L/n_,ci=floor(u/cw),cx=(u/cw-ci-.5)*cw; id=vec2(ci+zaad,floor(L*3.));
        float q=hs(id);
        if(q<.3&&abs(cx)<1.9&&h<min(4.1,goot-.4)) c=mix(vec3(.45,.47,.48),vec3(.6),step(.5,fract(h*1.6)));
        else if(q>.55&&abs(cx)<cw*.38&&h>goot-1.7&&h<goot-.7&&goot>3.5) raam=1.;
        else if(q>.42&&q<.55&&abs(cx)<.5&&h<2.2) deur=1.;
      } else if(k==0&&L>2.&&L<9.&&h<2.05&&hs(vec2(zaad,floor(L*4.)))<.3&&abs(u-L*.5)<.95){ deur=1.; }
      // Dakkapel: wit boeiboord met een doorlopend raam; goot is hier de onderkant.
      if(k==7){ float y=h-goot; c=vec3(.7,.69,.66)*mix(1.,.93+.07*step(.06,fract(u/.2)),dicht); if(L>1.2&&u>.2&&u<L-.2&&y>.35&&y<1.35){ raam=1.; float a=mod(u-.2,(L-.4)/max(1.,floor((L-.4)/.95))); id=vec2(zaad,floor(u)); if(u<.28||u>L-.28||y<.43||y>1.27||a<.06) kozijn=1.; } }
      if(k==5){ float g=step(.05,fract(u/1.6))*step(.04,fract(h/1.1)); c=mix(vec3(.8),mix(vec3(.3,.36,.34),uLucht,.45),g); gloed=uNacht*.12*g; gloedkleur=vec3(1.,.8,.55); }
      if(deur>.5) c=deurkleur(fract(sin(zaad*12.9898)*4375.85))*(.8+.2*step(.06,abs(fract(vH*1.1)-.5)));
      if(raam>.5){ float g=hs(id+.5); c=mix(glas,vec3(.5,.48,.43)*(.6+.4*sin(u*60.)),(g<.25?.45:.0)*dicht); if(hs(id*1.7+3.1)<uLicht){ gloed=.55+.45*g; gloedkleur=mix(vec3(1.,.6,.28),vec3(1.,.86,.66),hs(id+9.)); } }
      if(kozijn>.5){ c=vec3(.72,.71,.68); gloed=0.; }
      if(k!=0&&k!=5&&h<.28) c*=.6;
    } else {
      if(k==5){ float g=step(.06,fract(vU.x/1.6))*step(.05,fract(vH/.7)); c=mix(vec3(.8),mix(vec3(.32,.38,.36),uLucht,.5),g); gloed=uNacht*.1*g; }
      else if(vU.y>.5) c*=mix(1.,pat(vec2(vU.x/1.2,vH/1.05),7.),dicht);
      else c*=mix(1.,pat(vW.xz/2.,9.),dicht);
      c*=1.-uNat*.25;
    }
    diffuseColor.rgb=c;
  }`, 'totalEmissiveRadiance+=gloedkleur*gloed*1.15+diffuseColor.rgb*vec3(1.,.8,.56)*uNacht*.3*exp(-max(vH,0.)/5.);');

  const heg = haak(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), ['attribute float aAo; varying float vAo;', 'vAo=aAo*.01;'], 'varying float vAo;', `
  { float g=pat(vW.xz*.8+vW.y*.5,4.)*pat(vW.xy*.9+vW.zz*.3,4.)*pat(vW.zy*2.1+vW.xx*.7,3.); float t=hs(floor(vW.xz/14.));
    diffuseColor.rgb=mix(vec3(.06,.11,.03),vec3(.12,.155,.05),t)*(.3+g*.8)*(.5+.6*vAo)*mix(vec3(1.),vec3(1.25,.95,.75),uWinter*.8); }`);
  const oud = heg.onBeforeCompile;
  heg.onBeforeCompile = s => { oud(s); s.uniforms.uWinter = winter; s.fragmentShader = 'uniform float uWinter;\n' + s.fragmentShader; };

  const ver = new THREE.MeshLambertMaterial({ map: luchtfoto });
  return { grond, pand, heg, ver };
}
export const winter = { value: 0 };

// --- boom: kaartjes met blad of kale takken -----------------------------------
function boomtextuur(kaal, naald) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = kaal ? '#5b5046' : '#5a4a3a'; g.fillRect(0, 240, 256, 16);
  g.beginPath(); g.rect(0, 0, 256, 236); g.clip();
  if (kaal) {
    g.strokeStyle = '#6a5d50'; g.lineCap = 'round';
    const tak = (x, y, a, l, w) => { if (w < .5) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke();
      for (let i = 0; i < 3; i++) tak(X, Y, a + (toeval() - .5) * 1.5, l * (.62 + toeval() * .25), w * .66); };
    for (let i = 0; i < 6; i++) tak(128, 120, i * 1.05 + toeval(), 34, 4);
  } else for (let i = 0; i < (naald ? 1500 : 900); i++) {
    const a = toeval() * 6.283, r = Math.sqrt(toeval()) * 112, x = 128 + Math.cos(a) * r, y = 118 + Math.sin(a) * r, l = 150 + toeval() * 105;
    g.fillStyle = `rgb(${l * .92 | 0},${l | 0},${l * .72 | 0})`;
    g.beginPath(); g.ellipse(x, y, naald ? 1.2 : 3 + toeval() * 4, naald ? 8 : 2.4 + toeval() * 2, toeval() * 6.283, 0, 6.283); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// Kroonvormen naar soort. y0 en y1: waar de kroon begint en eindigt (deel van de hoogte), straal(t): breedte van onder naar boven,
// slank: grootste kroonstraal als deel van de hoogte, kleur: tint, verzadiging, lichtheid, tak: kleur zonder blad.
const bol = (macht = 1) => t => Math.sin(Math.PI * Math.min(.98, .06 + .9 * Math.pow(t, macht)));
const BOOMSOORTEN = [
  { naam: 'eik', y0: .28, y1: .93, straal: bol(.8), n: 26, kaart: .46, slank: .5, kleur: [.235, .42, .23], tak: [.8, .78, .74], stam: '#6b5a48' },
  { naam: 'naaldboom', naald: 1, y0: .1, y1: .97, straal: t => 1.02 - t, n: 26, kaart: .42, slank: .3, kleur: [.33, .28, .15], tak: [.8, .78, .74], stam: '#6d4f3c' },
  { naam: 'zuilboom', y0: .1, y1: .97, straal: t => Math.pow(Math.sin(Math.PI * (.08 + .88 * t)), .45), n: 22, kaart: .62, slank: .17, kleur: [.25, .44, .2], tak: [.8, .78, .72], stam: '#77695a' },
  { naam: 'berk', y0: .24, y1: .97, straal: bol(.85), n: 18, kaart: .44, slank: .27, kleur: [.215, .5, .33], tak: [.85, .66, .6], stam: '#e9e6df' },
  { naam: 'roodbladig', y0: .24, y1: .94, straal: bol(.85), n: 26, kaart: .46, slank: .45, kleur: [.985, .34, .13], tak: [.78, .72, .7], stam: '#6e6259' },
  { naam: 'sierboom', y0: .3, y1: .95, straal: bol(1), n: 18, kaart: .5, slank: .42, kleur: [.21, .4, .3], tak: [.86, .72, .68], stam: '#6a4c40' },
  { naam: 'linde', y0: .2, y1: .97, straal: bol(.62), n: 30, kaart: .45, slank: .36, kleur: [.27, .45, .21], tak: [.76, .74, .7], stam: '#6f6458' },
  { naam: 'es', y0: .36, y1: .96, straal: bol(1.1), n: 17, kaart: .46, slank: .42, kleur: [.2, .48, .31], tak: [.84, .82, .76], stam: '#7d7264' },
  { naam: 'wilg', y0: .14, y1: .93, straal: bol(.9), n: 26, kaart: .42, hang: 1.9, slank: .5, kleur: [.22, .26, .36], tak: [1, .86, .56], stam: '#6d6152' },
];

export function maakBomen() {
  const stamkleur = k => { const c = new THREE.Color(k), t = new THREE.Color('#5a4a3a'); return [c.r / t.r, c.g / t.g, c.b / t.b]; };
  const vorm = (S, ver) => {
    const p = [], n = [], u = [], c = [], idx = [], stam = stamkleur(S.stam), kaarten = ver ? Math.round(S.n * .3) : Math.round(S.n * 1.55), groot = S.kaart * (ver ? 1.55 : .84), dik = S.slank < .2 ? 2.2 : 1;
    const vier = (q, nn, uv, k) => { const b = p.length / 3; q.forEach((v, i) => { p.push(v.x, v.y, v.z); n.push(...nn(v)); u.push(...uv[i]); c.push(...k(v)); }); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    const top = S.y0 + (S.y1 - S.y0) * .7, P = (h, y, r) => new THREE.Vector3(Math.cos(h) * r * dik, y, Math.sin(h) * r * dik), zij = ver ? 4 : 7;
    for (let i = 0; i < zij; i++) {
      const a = i / zij * 6.283, b = (i + 1) / zij * 6.283, nn = () => [Math.cos(a), 0, Math.sin(a)], uv = [[.1, .02], [.2, .02], [.2, .04], [.1, .04]];
      vier([P(b, 0, .085), P(a, 0, .085), P(a, S.y0, .055), P(b, S.y0, .055)], nn, uv, () => stam); vier([P(b, S.y0, .055), P(a, S.y0, .055), P(a, top, .02), P(b, top, .02)], nn, uv, () => stam);
    }
    const H = S.y1 - S.y0, kern = new THREE.Vector3(0, S.y0 + H * .45, 0), plat = Math.min(.42, H * .55) * (S.hang || 1) * .85;
    for (let i = 0; i < kaarten; i++) {
      const t = (i + .5) / kaarten, maat = groot * (S.naald ? 1.15 - .85 * t : 1), r = Math.max(0, S.straal(t) * (.55 + .4 * ((i * .618) % 1)) - maat * .32), a = i * 2.39996;
      const m = new THREE.Vector3(Math.cos(a) * r, S.y0 + H * t, Math.sin(a) * r), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(toeval() * 6, toeval() * 6, toeval() * 6));
      const h = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, w]) => { const v = new THREE.Vector3(s * maat, w * maat, 0).applyQuaternion(q); v.y *= plat; v.add(m); v.y = Math.max(S.y0 - .06 * (S.hang ? 2 : 1), Math.min(1.02, v.y)); return v; });
      vier(h, v => { const w = v.clone().sub(kern); w.y *= 1.1 / H; w.normalize(); return [w.x, w.y * .8 + .35, w.z]; }, [[0, .08], [1, .08], [1, 1], [0, 1]], v => { const k = .5 + .55 * Math.min(1, Math.max(0, (v.y - S.y0) / H * .8 + Math.hypot(v.x, v.z) * .25)); return [k, k, k]; });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx);
    return g;
  };
  const mat = naald => {
    const m = new THREE.MeshLambertMaterial({ map: null, alphaTest: .42, side: THREE.DoubleSide, vertexColors: true });
    m.userData = { zomer: boomtextuur(false, naald), kaal: naald ? null : boomtextuur(true) };
    m.map = m.userData.zomer;
    m.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
      s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif(uv.y<.05) vColor=color;'); // de stam houdt zijn eigen kleur
    };
    return m;
  };
  return { soorten: BOOMSOORTEN.map(S => ({ ...S, dicht: vorm(S, false), ver: vorm(S, true) })), loof: mat(false), naald: mat(true) };
}
