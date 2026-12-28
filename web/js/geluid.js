// Motor, wind en regen, live gemaakt met WebAudio.
export class Geluid {
  constructor() { this.aan = true; }
  wek() {
    if (this.c) { if (this.c.state === 'suspended') this.c.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.c = new A(), uit = this.uit = c.createGain(); uit.gain.value = .5; uit.connect(c.destination);
    this.o = [1, .5, 1.51].map((f, i) => { const o = c.createOscillator(); o.type = i === 1 ? 'square' : 'sawtooth'; o.f = f; o.start(); return o; });
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 300; this.mg = c.createGain(); this.mg.gain.value = 0; this.o.forEach(o => o.connect(this.lp)); this.lp.connect(this.mg).connect(uit);
    const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.ruis = b;
    const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(); this.wf = c.createBiquadFilter(); this.wf.type = 'bandpass'; this.wf.Q.value = .5; this.wg = c.createGain(); this.wg.gain.value = 0; s.connect(this.wf).connect(this.wg).connect(uit);
    const r = c.createBiquadFilter(); r.type = 'highpass'; r.frequency.value = 2500; this.rg = c.createGain(); this.rg.gain.value = 0; s.connect(r).connect(this.rg).connect(uit);
  }
  wissel() { this.aan = !this.aan; if (this.uit) this.uit.gain.value = this.aan ? .5 : 0; return this.aan; }
  zet(soort, v, gas, stil, regen) {
    this.soort = soort; if (!this.c) return; const t = this.c.currentTime, s = Math.abs(v), motor = soort === 'auto' || soort === 'vlieg' || soort === 'bus';
    const vers = Math.min(5, Math.floor(s / 7.5)), toer = soort === 'vlieg' ? 62 + gas * 40 : soort === 'bus' ? 34 + s * 2 : stil ? 120 + s * 16 : 38 + (s - vers * 7.5) * 6 + vers * 9 + gas * 8;
    this.o.forEach(o => o.frequency.setTargetAtTime(toer * o.f, t, .09)); this.lp.frequency.setTargetAtTime(stil && soort === 'auto' ? 260 : 180 + gas * 420 + s * 9, t, .1);
    this.mg.gain.setTargetAtTime(motor ? (stil && soort === 'auto' ? .025 : .07 + gas * .08) : 0, t, .15); this.wf.frequency.setTargetAtTime(250 + s * 22, t, .2); this.wg.gain.setTargetAtTime(Math.min(.22, s * (motor ? .0055 : .012)), t, .2); this.rg.gain.setTargetAtTime(regen ? .06 : 0, t, .5);
  }
  toeter() { this.wek(); const c = this.c; if (!c) return; const fiets = this.soort === 'fiets', g = c.createGain(), t = c.currentTime; g.connect(this.uit); for (const f of fiets ? [2100, 3370] : [392, 494]) { const o = c.createOscillator(); o.type = fiets ? 'sine' : 'square'; o.frequency.value = f; o.connect(g); o.start(); o.stop(t + .7); } g.gain.setValueAtTime(fiets ? .2 : .1, t); g.gain.exponentialRampToValueAtTime(.001, t + (fiets ? .6 : .45)); }
  klap(k) { const c = this.c; if (!c) return; const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(); s.buffer = this.ruis; f.type = 'lowpass'; f.frequency.value = 500; s.connect(f).connect(g).connect(this.uit); g.gain.setValueAtTime(k, c.currentTime); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + .35); s.start(); s.stop(c.currentTime + .4); }
}
