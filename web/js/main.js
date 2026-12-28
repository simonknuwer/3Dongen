import * as THREE from '../vendor/three.module.min.js';
import { Huizen } from './huizen.js';
import { Gevels } from './gevels.js';
import { Wereld } from './wereld.js';
import { Speler, hoekverschil } from './speler.js';
import { Net, Verkeer } from './verkeer.js';
import { OV } from './ov.js';
import { Hemel, utcVerschil } from './hemel.js';
import { AUTOS, FIETSEN } from './voertuigen.js';
import { gedeeld } from './materialen.js';
import { Geluid } from './geluid.js';

const $ = id => document.getElementById(id), tast = matchMedia('(pointer:coarse)').matches;
const bewaar = (k, v) => { try { localStorage.setItem('3dongen.' + k, JSON.stringify(v)); } catch {} };
const lees = (k, d) => { try { return JSON.parse(localStorage.getItem('3dongen.' + k)) ?? d; } catch { return d; } };
const el = (t, tekst, k) => { const e = document.createElement(t); if (tekst != null) e.textContent = tekst; if (k) e.className = k; return e; };
const param = new URLSearchParams(location.search);

// --- klok: milliseconden Nederlandse kloktijd, gelezen met de UTC-functies --------
const nu = () => { const u = Date.now(); return u + utcVerschil(u + 36e5) * 36e5; };
const klok = { live: true, ms: nu(), tempo: 1 };
const dagsoort = ms => ['zondag', , , , , , 'zaterdag'][new Date(ms).getUTCDay()] || 'werkdag';
const uurVan = ms => (ms % 864e5) / 36e5;
const hhmm = ms => new Date(ms).toISOString().slice(11, 16);

// --- beeld --------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('beeld'), antialias: true, powerPreference: 'high-performance' });
let schaal = Math.min(devicePixelRatio, tast ? 1.5 : 1.75);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, .15, 14000);
const maat = () => { renderer.setPixelRatio(schaal); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < innerHeight ? 74 : 62; if (tast && innerWidth < innerHeight) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * .13, innerWidth, innerHeight); else camera.clearViewOffset(); camera.updateProjectionMatrix(); };
addEventListener('resize', maat); maat();

const huizen = new Huizen(), gevels = new Gevels(), wereld = new Wereld(scene), hemel = new Hemel(scene, renderer), speler = new Speler(scene, wereld), geluid = new Geluid();
if (tast) { wereld.straal = { vol: 380, ver: 900 }; hemel.schaduw(1024, 70); }
let net, verkeer, ov, adressen, meerijden = null;

const laad = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
const stand = (f, t) => { $('laadbalk').style.width = f * 100 + '%'; if (t) $('laadtekst').textContent = t; };

// --- invoer --------------------------------------------------------------------------
const toets = {}, stick = { x: 0, y: 0 }, knop = {}, pedaal = { gas: 0, rem: 0, stuur: 0 };
const typt = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
addEventListener('keydown', e => {
  if (typt()) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) { if (document.activeElement?.type === 'range') return; e.preventDefault(); }
  if (!e.repeat) {
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (i >= 0) kiesModus(MODI[i][0]);
    if (e.code === 'KeyC') wisselCamera(); if (e.code === 'KeyG') paneel('garage'); if (e.code === 'KeyR') opWeg(speler); if (e.code === 'KeyH') geluid.toeter(); if (e.code === 'KeyM') melding(geluid.wissel() ? 'Geluid aan' : 'Geluid uit'); if (e.code === 'Escape') { paneel(null); stopMee(); }
  }
  toets[e.code] = 1; geluid.wek();
});
addEventListener('keyup', e => { toets[e.code] = 0; });
addEventListener('blur', () => { for (const k in toets) toets[k] = 0; });
const rijdt = () => speler.soort === 'auto' || speler.soort === 'fiets';
const invoer = () => {
  const as = (a, b) => (a ? 1 : 0) - (b ? 1 : 0), klem = x => Math.max(-1, Math.min(1, x));
  let g = as(toets.KeyW || toets.ArrowUp, toets.KeyS || toets.ArrowDown) + stick.y, s = as(toets.KeyA || toets.ArrowLeft, toets.KeyD || toets.ArrowRight) - stick.x - pedaal.stuur;
  if (rijdt()) g += pedaal.rem > 0 ? -pedaal.rem : pedaal.gas;
  const pad = navigator.getGamepads?.()[0]; if (pad) { s -= Math.abs(pad.axes[0]) > .12 ? pad.axes[0] : 0; g += (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0); }
  return { gas: klem(g), stuur: klem(s), hand: !!(toets.Space || knop.hand || pad?.buttons[0]?.pressed), ren: !!(toets.ShiftLeft || toets.ShiftRight || knop.ren || tast && speler.soort === 'fiets' && pedaal.gas > .95) };
};
let sleep = null;
const doek = $('beeld');
doek.addEventListener('pointerdown', e => { sleep = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() }; doek.setPointerCapture(e.pointerId); document.activeElement?.blur?.(); geluid.wek(); });
doek.addEventListener('pointermove', e => { if (sleep?.id !== e.pointerId) return; const k = speler.kijk; k.h -= (e.clientX - sleep.x) * .005; k.v = Math.max(-1.2, Math.min(1.2, k.v - (e.clientY - sleep.y) * .004)); k.t = 0; sleep.x = e.clientX; sleep.y = e.clientY; });
const los = e => { if (sleep?.id === e.pointerId) { if (e.type === 'pointerup' && Math.hypot(e.clientX - sleep.x0, e.clientY - sleep.y0) < 6 && performance.now() - sleep.t < 400) prik(e.clientX, e.clientY); sleep = null; } };
doek.addEventListener('pointerup', los); doek.addEventListener('pointercancel', los);
if (tast) {
  // Rijden zoals in een racespel: links een stuur om te slepen, rechts de pedalen; rem links van het gas.
  const w = $('stuur'), rad = w.firstElementChild; let x0 = 0;
  w.addEventListener('pointerdown', e => { w.setPointerCapture(e.pointerId); x0 = e.clientX; geluid.wek(); });
  w.addEventListener('pointermove', e => { if (!w.hasPointerCapture(e.pointerId)) return; const d = Math.max(-1, Math.min(1, (e.clientX - x0) / 70)); if (Math.abs(e.clientX - x0) > 70) x0 = e.clientX - Math.sign(d) * 70; pedaal.stuur = Math.sign(d) * Math.pow(Math.abs(d), 1.4); rad.style.transform = `rotate(${d * 100}deg)`; });
  for (const t of ['pointerup', 'pointercancel']) w.addEventListener(t, () => { pedaal.stuur = 0; rad.style.transform = ''; });
  // Hoog op het gaspedaal drukken is vol gas, laag is rustig aan.
  for (const p of ['gas', 'rem']) { const b = $('p' + p), druk = e => { const r = b.getBoundingClientRect(), h = 1 - (e.clientY - r.top) / r.height; pedaal[p] = p === 'rem' ? 1 : Math.max(.45, Math.min(1, .45 + h * .85)); b.style.setProperty('--druk', pedaal[p]); b.classList.add('in'); };
    b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); druk(e); geluid.wek(); }); b.addEventListener('pointermove', e => { if (b.hasPointerCapture(e.pointerId)) druk(e); });
    for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { pedaal[p] = 0; b.classList.remove('in'); }); }
  $('toeter').onclick = () => geluid.toeter();
  addEventListener('contextmenu', e => e.preventDefault());
  const s = $('stick'), zet = e => { const r = s.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / 48, y = (e.clientY - r.top - r.height / 2) / 48, l = Math.max(1, Math.hypot(x, y)); stick.x = Math.abs(x / l) < .12 ? 0 : x / l; stick.y = Math.abs(y / l) < .12 ? 0 : -y / l; s.firstElementChild.style.transform = `translate(${x / l * 40}px,${y / l * 40}px)`; };
  s.addEventListener('pointerdown', e => { s.setPointerCapture(e.pointerId); zet(e); geluid.wek(); }); s.addEventListener('pointermove', e => { if (s.hasPointerCapture(e.pointerId)) zet(e); });
  for (const t of ['pointerup', 'pointercancel']) s.addEventListener(t, () => { stick.x = stick.y = 0; s.firstElementChild.style.transform = ''; });
  document.querySelectorAll('#tast button').forEach(b => { b.addEventListener('pointerdown', () => { knop[b.dataset.t] = 1; }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => knop[b.dataset.t] = 0); });
}

// --- modi en garage -------------------------------------------------------------------
const MODI = [['auto', 'Auto'], ['fiets', 'Fiets'], ['voet', 'Lopen'], ['vlieg', 'Vliegen']];
for (const [k, n] of MODI) { const b = el('button', n); b.id = 'm-' + k; b.append(el('small')); b.onclick = () => speler.soort === k && !meerijden ? (k === 'auto' || k === 'fiets') && paneel('garage') : kiesModus(k); $('modi').append(b); }
function kiesModus(k, keuze) {
  stopMee(); speler.zet(k, keuze); bewaar('modus', k); bewaar('keuze', speler.keuze);
  for (const [m] of MODI) { const b = $('m-' + m); b.setAttribute('aria-pressed', m === k); b.lastChild.textContent = m === 'auto' ? AUTOS[speler.keuze.auto].naam : m === 'fiets' ? FIETSEN[speler.keuze.fiets].naam : m === 'voet' ? 'Shift is rennen' : 'Sportvliegtuig'; }
  wereld.straal = k === 'vlieg' ? { vol: tast ? 250 : 420, ver: tast ? 1500 : 2900 } : tast ? { vol: 380, ver: 900 } : { vol: 620, ver: 1500 };
  if (tast) { const r = rijdt(); $('stuur').hidden = $('pedalen').hidden = $('toeter').hidden = !r; $('stick').hidden = $('tast').hidden = r; $('tast').firstElementChild.textContent = k === 'vlieg' ? 'Meer gas' : 'Rennen'; $('tast').lastElementChild.hidden = k !== 'vlieg'; $('toeter').textContent = k === 'fiets' ? 'Bel' : 'Toeter'; $('pgas').lastElementChild.textContent = k === 'fiets' ? 'Trappen' : 'Gas'; pedaal.gas = pedaal.rem = pedaal.stuur = stick.x = stick.y = 0; }
  vulGarage();
}
function vulGarage() {
  const f = speler.soort === 'fiets', l = f ? FIETSEN : AUTOS; $('garagetitel').textContent = f ? 'Fietsenstalling' : 'Garage';
  $('garage').replaceChildren(...l.map((a, i) => { const li = el('li'), b = el('button', a.naam); b.append(el('small', `${a.uitleg}, tot ${a.top} km/u`)); b.setAttribute('aria-pressed', i === speler.keuze[f ? 'fiets' : 'auto']); b.onclick = () => { speler.kleur = null; kiesModus(f ? 'fiets' : 'auto', i); }; li.append(b); return li; }));
  $('lak').replaceChildren(...(f ? [] : ['#8f1d1d', '#e8590c', '#d7c94b', '#2f7d3a', '#22344f', '#7fb5b5', '#e8e8e4', '#8c9196', '#1b1d20']).map(k => { const b = el('button'); b.style.background = k; b.setAttribute('aria-label', 'Kleur ' + k); b.onclick = () => { speler.kleur = k; speler.model.lak?.material.color.set(k); }; return b; }));
}
function wisselCamera() { speler.camera = (speler.camera + 1) % 3; speler.kijk.h = speler.kijk.v = 0; speler.sprong = true; melding(['Van achteren', 'Door je eigen ogen', 'Van boven'][speler.camera]); }
$('k-camera').onclick = wisselCamera;

const PANELEN = { tijd: 'k-tijd', zoek: 'k-zoek', bus: 'k-bus', hulp: 'k-hulp', garage: null };
let open = null;
function paneel(p) { open = open === p ? null : p; for (const k in PANELEN) { $('p-' + k).hidden = k !== open; if (PANELEN[k]) $(PANELEN[k]).setAttribute('aria-expanded', k === open); } if (open === 'zoek' && !tast) $('zoek').focus(); if (open === 'bus') toonBussen(); if (open === 'tijd') toonTijd(true); }
for (const k in PANELEN) if (PANELEN[k]) $(PANELEN[k]).onclick = () => paneel(k);
let mt; function melding(t) { $('melding').textContent = t; $('melding').classList.add('aan'); clearTimeout(mt); mt = setTimeout(() => $('melding').classList.remove('aan'), 2200); }
$('toetsen').replaceChildren(...(tast ? [['Stuur', 'links, sleep opzij'], ['Gas', 'rechts; hoger drukken is harder'], ['Rem', 'links van het gas; blijf drukken voor achteruit'], ['Stick', 'bij lopen en vliegen'], ['Slepen', 'rondkijken'], ['Tik', 'pand bekijken']] : [['W A S D', 'rijden, of de pijltjes'], ['Spatie', 'handrem, of minder gas in de lucht'], ['Shift', 'rennen, sprinten, meer gas in de lucht'], ['1 2 3 4', 'auto, fiets, lopen, vliegen'], ['C', 'andere camera'], ['G', 'garage'], ['R', 'terug op de weg'], ['H', 'toeter of bel'], ['M', 'geluid aan of uit'], ['Slepen', 'rondkijken']]).flatMap(([a, b]) => [el('dt', a), el('dd', b)]));

// --- tijd en weer ------------------------------------------------------------------------
const keus = (id, l, zet) => { const w = $(id), k = l.map(([v, t]) => { const b = el('button', t); b.onclick = () => { zet(v); k.forEach(q => q.setAttribute('aria-pressed', q === b)); }; w.append(b); b.v = v; return b; }); return v => k.forEach(q => q.setAttribute('aria-pressed', q.v === v)); };
const zetTempo = keus('tempo', [[1, 'Normaal'], [10, '10×'], [60, '60×']], v => { klok.tempo = v; if (v > 1) { klok.live = false; $('live').checked = false; } });
const zetWeer = keus('weer', [['helder', 'Helder'], ['bewolkt', 'Bewolkt'], ['regen', 'Regen'], ['mist', 'Mist']], v => { hemel.weer = v; speler.nat = v === 'regen'; });
zetTempo(1); zetWeer('helder');
$('live').onchange = e => { klok.live = e.target.checked; if (klok.live) { klok.tempo = 1; zetTempo(1); } };
const vast = () => { klok.live = false; $('live').checked = false; };
$('uur').oninput = e => { vast(); klok.ms = Math.floor(klok.ms / 864e5) * 864e5 + e.target.value * 6e4; tijdSprong(); };
$('dag').onchange = e => { const d = Date.parse(e.target.value + 'T00:00:00Z'); if (d) { vast(); klok.ms = d + klok.ms % 864e5; tijdSprong(); } };
$('drukte').oninput = e => { verkeer.factor = e.target.value / 100; verkeer.tel = 0; $('drukte-tekst').textContent = e.target.value + '%'; };
function tijdSprong() { toonTijd(); verkeer.tel = 0; }
function toonTijd(alles) {
  const d = new Date(klok.ms); $('klok').textContent = hhmm(klok.ms); $('datum').textContent = d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (open === 'tijd' || alles) { $('uurtekst').textContent = hhmm(klok.ms); if (document.activeElement !== $('uur')) $('uur').value = klok.ms % 864e5 / 6e4; if (document.activeElement !== $('dag')) $('dag').value = d.toISOString().slice(0, 10); const a = verkeer.aantal; if (a) $('telling').textContent = `Nu om je heen: ${a.auto} auto's, ${a.fiets} fietsers, ${a.voet} voetgangers. Onderweg in de gemeente: ${ov.actief.filter(x => !x.buiten).length} bussen.`; }
}

// --- zoeken en springen --------------------------------------------------------------------
function opWeg(s, x = s.x, z = s.z) {
  const m = s.soort === 'fiets' ? 2 : s.soort === 'voet' ? 5 : 1; let b = null; for (const r of [30, 60]) for (let i = 0; i < 9 && !b; i++) b = net.dichtst(x + (i % 3 - 1) * r, z + (Math.floor(i / 3) - 1) * r, m, 45);
  if (!b) return; const r = b.k.een ? 1 : Math.cos(Math.atan2(-b.dz, b.dx) - s.h) >= 0 ? 1 : -1, o = net.baan(b.k, r, s.soort === 'fiets' ? 'fiets' : 'auto');
  const stoep = s.soort === 'voet' ? b.k.vr ?? b.k.vl ?? o : o;
  s.plaats(b.x + b.dz * stoep, b.z - b.dx * stoep, Math.atan2(-b.dz * r, b.dx * r));
}
function spring(naam, nr, p) {
  stopMee(); speler.x = p[0]; speler.z = p[1];
  if (speler.soort === 'vlieg') speler.plaats(p[0], p[1]); else opWeg(speler, p[0], p[1]);
  if (speler.soort !== 'vlieg') { // kijk naar de voordeur
    const h = Math.atan2(-(p[1] - speler.z), p[0] - speler.x); if (speler.soort === 'voet') speler.h = h; else speler.kijk.h = hoekverschil(h, speler.h); speler.kijk.t = -4; speler.sprong = true;
  }
  paneel(null); melding(nr ? `${naam} ${nr}` : naam);
}
function zoek() {
  const q = $('zoek').value.trim().toLowerCase(), m = q.match(/^(.*?)\s*(\d+\w*)?$/), s = m[1], nr = m[2]; if (s.length < 2) { $('treffers').replaceChildren(); return []; }
  const uit = []; const norm = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
  for (const n of Object.keys(adressen).filter(n => norm(n).includes(norm(s))).sort((a, b) => norm(b).startsWith(norm(s)) - norm(a).startsWith(norm(s)) || a.localeCompare(b)).slice(0, 7)) {
    const h = adressen[n]; if (nr) { const k = Object.keys(h).find(x => x.toLowerCase() === nr) || Object.keys(h).find(x => parseInt(x) === parseInt(nr)); if (k) uit.push([n, k, h[k]]); }
    else { const k = Object.keys(h); uit.push([n, '', h[k[k.length >> 1]]]); }
  }
  for (const [n, , x, z] of net.plekken) if (uit.length < 9 && norm(n).includes(norm(q))) uit.push([n, '', [x, z]]);
  $('treffers').replaceChildren(...uit.length ? uit.map(u => { const li = el('li'), b = el('button', `${u[0]} ${u[1]}`); b.onclick = () => spring(...u); li.append(b); return li; }) : [el('li', 'Niet gevonden binnen de gemeente Dongen.')]);
  return uit;
}
$('zoek').oninput = zoek; $('zoek').onkeydown = e => { if (e.key === 'Enter') { const u = zoek()[0]; if (u) { $('zoek').blur(); spring(...u); } } e.stopPropagation(); };

// --- bussen ----------------------------------------------------------------------------------
function toonBussen() {
  const l = ov.actief.filter(a => a.x != null && !a.buiten).sort((a, b) => Math.hypot(a.x - speler.x, a.z - speler.z) - Math.hypot(b.x - speler.x, b.z - speler.z));
  $('buslijst').replaceChildren(...l.length ? l.map(a => { const li = el('li'), b = el('button'); b.append(el('span', a.r.lijn, 'lijn'), a.r.naar, el('small', (a.halte ? 'Volgende: ' + a.halte[0].replace(/^Dongen, /, '') : '') + ', tik om mee te rijden')); b.onclick = () => { meerijden = ov.volg = a.id; paneel(null); melding(`Je rijdt mee met lijn ${a.r.lijn} naar ${a.r.naar}`); }; li.append(b); return li; }) : [el('li', 'Op dit moment rijdt er geen bus in de gemeente.')]);
  const [h, d] = ov.halteBij(speler.x, speler.z); $('haltenaam').textContent = `${h[0].replace(/^Dongen, /, '')}, ${d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'}`;
  $('vertrek').replaceChildren(...ov.vertrek(h[0], klok.ms).map(([t, n, naar]) => { const tr = el('tr'), td = el('td'); td.append(el('span', n, 'lijn')); tr.append(el('td', hhmm(t)), td, el('td', naar)); return tr; }));
}
function stopMee() { if (!meerijden) return; const b = ov.bussen.get(meerijden); if (b) { speler.x = b.x; speler.z = b.z; opWeg(speler); } meerijden = ov.volg = null; speler.model.visible = true; }

// --- pand aantikken --------------------------------------------------------------------------
const straal = new THREE.Raycaster(); straal.far = 600;
function prik(px, py) {
  straal.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2), camera);
  const t = [...wereld.vakken.values()].filter(v => v.pand && v.d < 500).map(v => v.pand), r = straal.intersectObjects(t, false)[0]; let p = null;
  if (r) { const d = straal.ray.direction; for (const e of [.3, .8, 1.6]) if ((p = wereld.pandOp(r.point.x + d.x * e, r.point.z + d.z * e))) break; }
  $('pand').hidden = !p; if (!p) return;
  const [id, jaar, doel, n, opp, adres, h] = p; $('pand-adres').textContent = adres || 'Bijgebouw zonder adres';
  $('pand-feiten').replaceChildren(...[['Bouwjaar', jaar], ['Gebruik', doel ? doel.replaceAll('functie', '').replaceAll(',', ', ') : 'schuur of bijgebouw'], ['Hoogte', h.toFixed(1).replace('.', ',') + ' m'], ['Grondvlak', opp + ' m²'], ...(n > 1 ? [['Adressen', n]] : []), ['BAG-pand', id]].flatMap(([a, b]) => [el('dt', a), el('dd', b)]));
}
$('pand-dicht').onclick = () => $('pand').hidden = true;

// --- kaartje ------------------------------------------------------------------------------------
const kaart = $('kaart').getContext('2d'); let kaartbeeld = null;
function tekenKaart(P, h) {
  const W = 360, S = speler.soort === 'vlieg' && !meerijden ? .12 : .62, g = kaart, [fx, fz, fb, fh] = wereld.info.foto;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#8fa06a'; g.fillRect(0, 0, W, W);
  g.translate(W / 2, W / 2); g.rotate(h - Math.PI / 2); g.scale(S, S); g.translate(-P.x, -P.z);
  if (kaartbeeld) g.drawImage(kaartbeeld, fx, fz, fb, fh);
  const R = 200 / S; g.lineCap = 'round';
  for (const k of net.kanten) { if (Math.abs(k.mx - P.x) > R || Math.abs(k.mz - P.z) > R || !(k.m & 3)) continue; g.strokeStyle = k.h === 'cycleway' ? '#c4161c' : k.r > 3 ? '#fff' : '#ffffffb0'; g.lineWidth = k.h === 'cycleway' ? 2 : 3 + k.r; g.beginPath(); k.p.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); }
  for (const a of ov.actief) if (a.x != null && !a.buiten) { g.fillStyle = '#7a1f6d'; g.strokeStyle = '#fff'; g.lineWidth = 2 / S; g.beginPath(); g.arc(a.x, a.z, 7 / S, 0, 7); g.fill(); g.stroke(); }
  g.setTransform(1, 0, 0, 1, W / 2, W / 2); g.fillStyle = '#0a4fa3'; g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); [[0, -17], [12, 13], [0, 6], [-12, 13]].forEach(p => g.lineTo(...p)); g.closePath(); g.stroke(); g.fill();
  const a = h - Math.PI / 2; g.fillStyle = '#fff'; g.beginPath(); const nx = Math.sin(a) * 150, ny = -Math.cos(a) * 150; g.arc(nx, ny, 15, 0, 7); g.fill(); g.fillStyle = '#c4161c'; g.font = '800 21px Overpass, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nx, ny + 2);
}

// --- hoofdlus -------------------------------------------------------------------------------------
let vorig = performance.now(), traag = 0, sinds = 0, frames = 0, klaar = false;
function hud(P, v) {
  const w = net.dichtst(P.x, P.z, 3, 22), vl = speler.soort === 'vlieg' && !meerijden;
  if (w?.k.n) { $('straatnaam').textContent = w.k.n; } else if (!w) $('straatnaam').textContent = vl ? 'Boven Dongen' : 'Buiten de weg';
  if (w && !vl) { const q = Math.round(verkeer.intensiteit(w.k, 'auto', dagsoort(klok.ms), uurVan(klok.ms)) * verkeer.factor), f = Math.round(verkeer.intensiteit(w.k, 'fiets', dagsoort(klok.ms), uurVan(klok.ms)) * verkeer.factor); $('druk').textContent = w.k.m & 1 ? `nu ± ${q} auto's en ${f} fietsers per uur` : f ? `nu ± ${f} fietsers per uur` : ''; } else $('druk').textContent = '';
  const kmh = Math.round(Math.abs(v) * 3.6), lim = w && w.k.m & 1 && !vl ? w.k.v : 0; $('limiet').hidden = !lim; $('limiet').textContent = lim; $('limiet').classList.toggle('hard', lim && kmh > lim + 3 && speler.soort === 'auto' && !meerijden);
  $('kmh').textContent = kmh; $('extra').textContent = vl ? `${Math.round(speler.y - wereld.grond(P.x, P.z).y)} m hoog, gas ${Math.round(speler.gas * 100)}%` : meerijden ? `Lijn ${ov.bussen.get(meerijden)?.a.r.lijn ?? ''}, volgende halte ${ov.bussen.get(meerijden)?.a.halte?.[0].replace(/^Dongen, /, '') ?? ''}` : '';
  tekenKaart(P, P.h);
}
export function stap(dt) {
  if (klok.live) klok.ms = nu(); else klok.ms += dt * 1e3 * klok.tempo;
  gedeeld.uTijd.value += dt; const uur = uurVan(klok.ms), dag = dagsoort(klok.ms);
  let P = speler; const bus = meerijden && ov.bussen.get(meerijden);
  if (meerijden && !bus && ov.actief.length && !ov.actief.some(a => a.id === meerijden && !a.buiten)) { stopMee(); melding('Eindpunt. Uitstappen maar.'); }
  if (!bus) { if (klaar) speler.stap(dt, invoer()); speler.zetCamera(camera, dt); }
  else {
    P = { x: bus.x, z: bus.z, y: bus.y, h: bus.h, v: bus.v, soort: 'bus' }; speler.x = P.x; speler.z = P.z; speler.model.visible = false; speler.kijk.t += dt;
    const h = P.h + speler.kijk.h, c = Math.cos(P.h), s = -Math.sin(P.h);
    if (speler.camera === 1) { camera.position.set(P.x + c * 5.4, P.y + 2.1, P.z + s * 5.4); camera.lookAt(camera.position.x + Math.cos(h) * 10, camera.position.y - .6 + speler.kijk.v * 8, camera.position.z - Math.sin(h) * 10); }
    else { const R = speler.camera ? 60 : 16; camera.position.set(P.x - Math.cos(h) * R, P.y + (speler.camera ? 60 : 6.5) - speler.kijk.v * 8, P.z + Math.sin(h) * R); camera.lookAt(P.x, P.y + 2, P.z); }
  }
  wereld.update(P.x, P.z); huizen.update(P.x, P.z); gevels.update(P.x, P.z); wereld.valPalen(dt);
  const n = hemel.nacht; speler.nacht = n;
  // Hoeveel ramen er licht geven: 's avonds veel, na middernacht bijna niemand.
  const aan = [.05, .03, .02, .02, .03, .08, .25, .45, .4, .3, .25, .25, .25, .25, .25, .28, .4, .58, .66, .68, .66, .6, .42, .16], u0 = Math.floor(uur); gedeeld.uLicht.value = (aan[u0] + (aan[(u0 + 1) % 24] - aan[u0]) * (uur - u0)) * n;
  verkeer.hinder = [{ x: P.x, z: P.z, h: P.h, v: P.v, l: P.soort === 'vlieg' && P.y > wereld.grond(P.x, P.z).y + 4 ? -99 : P.soort === 'auto' ? speler.a.lang / 2 : P.soort === 'bus' ? 6 : .8, b: P.soort === 'auto' || P.soort === 'bus' ? 1 : .5 }, ...[...ov.bussen.values()].filter(b => b.v != null).map(b => ({ x: b.x, z: b.z, h: b.h, v: b.v, l: 6, b: 1.3 }))].filter(o => o.l > 0);
  ov.update(klok.ms, P, n, P.soort === 'vlieg' ? 2500 : 900);
  verkeer.oog = camera.position; verkeer.eigen = P.soort === 'auto' && speler.model.visible ? { x: P.x, y: P.y, z: P.z, h: P.h, l: speler.a.lang / 2 } : null;
  verkeer.update(dt * (klok.tempo > 1 ? 1.5 : 1), P, dag, uur, n, P.soort === 'vlieg' ? 700 : 480, klok.ms / 1e3);
  hemel.update(klok.ms, camera, P, dt, P.soort === 'vlieg'); wereld.nacht(n);
  geluid.zet(P.soort, P.v, P.soort === 'vlieg' ? speler.gas : Math.abs(invoer().gas), speler.a?.stil, hemel.weer === 'regen');
  if (speler.klap) { geluid.klap(speler.klap); speler.klap = 0; }
  if ((traag -= dt) < 0) { traag = .2; hud(P, P.v); toonTijd(); if (open === 'bus' && !document.querySelector('#p-bus:hover')) toonBussen(); }
  if ((sinds -= dt) < 0) { sinds = 5; const d = new Date(klok.ms); wereld.seizoen(d.getUTCMonth() + 1); ov.hoogtes(P); const werk = dag === 'werkdag' && uur > 8 && uur < 17; wereld.parkeerdruk(werk ? .45 : uur > 22 || uur < 7 ? .82 : .64); if (klaar && !meerijden) bewaar('plek', [Math.round(P.x), Math.round(P.z), +P.h.toFixed(2)]); }
}
function lus(t) {
  requestAnimationFrame(lus); const dt = Math.min(.1, (t - vorig) / 1e3); vorig = t;
  stap(dt); renderer.render(scene, camera);
  // Te traag? Dan iets minder pixels, in plaats van een diavoorstelling.
  if (klaar && !document.hidden) { frames++; if (t - (lus.t ??= t) > 3000) { const fps = frames / (t - lus.t) * 1e3; frames = 0; lus.t = t; if (fps < 32 && schaal > .75) { schaal = Math.max(.75, schaal * .82); maat(); } else if (fps < 24 && hemel.sr > 60) hemel.schaduw(1024, 60); } }
}

(async () => {
  try {
    stand(.05, 'Kaartvakken en luchtfoto halen…');
    const [n, o, a, c] = await Promise.all([laad('data/net.json'), laad('data/ov.json'), laad('data/adressen.json'), laad('verkeer.json'), wereld.begin(f => stand(.05 + f)), gevels.begin(scene)]);
    await huizen.begin(scene, wereld.boom.loof);
    $('makers').textContent = (gevels.makers || []).join(', ');
    stand(.45, 'Verkeer en bussen op pad sturen…');
    net = new Net(n); adressen = a; verkeer = new Verkeer(scene, wereld, net, c); ov = new OV(scene, wereld, net, o); speler.opWeg = opWeg; speler.verkeer = (...a) => verkeer.botsing(...a); verkeer.bussen = () => [...ov.bussen.values()].filter(b => b.v != null); speler.neer = () => melding('Dat ging niet goed. Je hangt alweer in de lucht.');
    const img = new Image(); img.src = 'data/luchtfoto.jpg'; img.decode().then(() => kaartbeeld = img, () => {});
    Object.assign(speler.keuze, lees('keuze', {})); const [x, z, h] = lees('plek', [60, 40, 0]);
    if (param.has('t')) { vast(); klok.ms = Date.parse(param.get('t') + 'Z'); } if (param.has('weer')) { hemel.weer = param.get('weer'); zetWeer(hemel.weer); }
    speler.x = x; speler.z = z; speler.h = h; if (param.has('x')) { speler.x = +param.get('x'); speler.z = +param.get('z'); speler.h = +(param.get('h') || 0); }
    wereld.bezet = .6; wereld.seizoen(new Date(klok.ms).getUTCMonth() + 1);
    kiesModus(param.get('m') || lees('modus', 'auto')); if (speler.soort !== 'vlieg' && !param.has('los')) opWeg(speler);
    speler.camera = +(param.get('c') || 0);
    window.D = { speler, wereld, verkeer, ov, net, klok, hemel, renderer, camera, scene, stap, spring, kiesModus };
    $('hud').hidden = false; requestAnimationFrame(lus);
    const wacht = setInterval(() => { const w = [...wereld.vakken.values()].filter(v => v.d < 200), k = w.filter(v => v.staat === 2).length; stand(.5 + .5 * k / Math.max(1, w.length), 'Straten, huizen en bomen neerzetten…'); if (!k && w.length && w.every(v => v.fouten > 3)) { clearInterval(wacht); $('laadtekst').textContent = 'De kaartvakken zijn hier niet op te halen. Start 3Dongen op je eigen computer; hoe dat gaat staat in de README.'; return; } if (wereld.klaarDichtbij && k) { clearInterval(wacht); klaar = true; speler.y = wereld.grond(speler.x, speler.z).y + (speler.soort === 'vlieg' ? 160 : 0); speler.sprong = true; let n = 3; const weg = () => { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); /* wacht tot het beeld echt getekend is */ if (n--) return requestAnimationFrame(weg); $('laden').style.opacity = 0; setTimeout(() => $('laden').hidden = true, 600); window.klaar = true; }; weg(); if (!lees('gezien')) { bewaar('gezien', 1); paneel('hulp'); } } }, 150);
  } catch (e) { console.error(e); stand(0, 'Laden mislukt: ' + e.message + '. Ververs de pagina om het nog eens te proberen.'); }
})();
