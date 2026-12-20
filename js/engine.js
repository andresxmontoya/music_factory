/* Music Factory — motor de audio (Web Audio API) y secuenciador.
 * El mismo Engine suena en vivo (AudioContext) o se renderiza a WAV (OfflineAudioContext). */
(function (MF) {
  'use strict';

  const { TRACKS, DRUMS, MELODIC } = MF;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  // Ajuste de nivel por pista para que los volúmenes por defecto queden equilibrados.
  const TRIM = { kick: 1, clap: 0.85, hat: 0.55, ohat: 0.5, perc: 0.6, bass: 0.9, lead: 0.5 };

  function makeNoise(ctx) {
    const len = ctx.sampleRate * 2;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function makeImpulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }
  function driveCurve(amount) {
    const n = 1024, k = 1 + amount * 14, c = new Float32Array(n), norm = Math.tanh(k);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
    return c;
  }

  class Engine {
    constructor(ctx, opts) {
      const c = (this.ctx = ctx);
      this.live = !!(opts && opts.live);
      this.noiseBuf = makeNoise(c);
      this.driveAmt = -1;
      this.tempo = 0;
      this.sc = 0;

      // Cadena principal: bus -> saturación -> compresor -> master -> salida
      this.bus = c.createGain();
      this.shaper = c.createWaveShaper();
      this.shaper.oversample = '2x';
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.knee.value = 10;
      this.comp.ratio.value = 4;
      this.comp.attack.value = 0.005;
      this.comp.release.value = 0.15;
      this.master = c.createGain();
      this.bus.connect(this.shaper);
      this.shaper.connect(this.comp);
      this.comp.connect(this.master);
      this.master.connect(c.destination);

      // Bus de música (bajo + lead): aquí actúa el sidechain del bombo
      this.music = c.createGain();
      this.music.connect(this.bus);

      // Delay con realimentación filtrada
      this.delay = c.createDelay(2);
      this.fb = c.createGain();
      this.fb.gain.value = 0.4;
      const tone = c.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 3200;
      this.delayWet = c.createGain();
      this.dSend = c.createGain();
      this.dSend.connect(this.delay);
      this.delay.connect(tone);
      tone.connect(this.fb);
      this.fb.connect(this.delay);
      tone.connect(this.delayWet);
      this.delayWet.connect(this.comp);

      // Reverb por convolución con un impulso generado
      this.verb = c.createConvolver();
      this.verb.buffer = makeImpulse(c, 2.4, 2.8);
      this.verbWet = c.createGain();
      this.vSend = c.createGain();
      this.vSend.connect(this.verb);
      this.verb.connect(this.verbWet);
      this.verbWet.connect(this.comp);

      // Una ganancia por pista
      this.tg = {};
      TRACKS.forEach(n => { this.tg[n] = c.createGain(); });
      DRUMS.forEach(n => this.tg[n].connect(this.bus));
      MELODIC.forEach(n => this.tg[n].connect(this.music));
      const clapSend = c.createGain();
      clapSend.gain.value = 0.3;
      this.tg.clap.connect(clapSend);
      clapSend.connect(this.vSend);
      this.tg.lead.connect(this.dSend);
      this.tg.lead.connect(this.vSend);

      if (this.live) {
        this.analyser = c.createAnalyser();
        this.analyser.fftSize = 1024;
        this.master.connect(this.analyser);
      }
    }

    _set(param, v) {
      if (this.live) param.setTargetAtTime(v, this.ctx.currentTime, 0.02);
      else param.value = v;
    }

    applyState(s) {
      TRACKS.forEach(n => {
        const t = s.tracks[n];
        this._set(this.tg[n].gain, t.mute ? 0 : t.vol * TRIM[n]);
      });
      const fx = s.fx;
      this._set(this.delayWet.gain, fx.delay * 0.8);
      this._set(this.verbWet.gain, fx.reverb * 1.1);
      this._set(this.master.gain, fx.master);
      if (this.tempo !== s.bpm) {
        this.delay.delayTime.value = (60 / s.bpm) * 0.75; // corchea con puntillo
        this.tempo = s.bpm;
      }
      this.sc = fx.sidechain;
      if (Math.abs(fx.drive - this.driveAmt) > 0.001) {
        this.shaper.curve = driveCurve(fx.drive);
        this.driveAmt = fx.drive;
      }
    }

    /* Dispara todo lo que suena en el paso `step` en el instante `t`. */
    triggerStep(s, step, t, stepDur) {
      const T = s.tracks;
      if (T.kick.steps[step] && !T.kick.mute) { this.kick(t, 1); this.duck(t, this.sc); }
      if (T.clap.steps[step] && !T.clap.mute) this.clap(t, 0.9);
      if (T.hat.steps[step] && !T.hat.mute) this.hat(t, step % 4 === 2 ? 0.9 : (step % 2 ? 0.45 : 0.65));
      if (T.ohat.steps[step] && !T.ohat.mute) this.ohat(t, 0.8);
      if (T.perc.steps[step] && !T.perc.mute) this.perc(t, 0.8, step);
      MELODIC.forEach(n => {
        const tr = T[n];
        if (tr.mute) return;
        const d = tr.notes[step];
        if (d == null) return;
        let len = 1;
        while (len < 16 && tr.notes[(step + len) % 16] == null) len++;
        this[n](t, MF.midiOf(s, tr, d), len * stepDur, tr, 0.9);
      });
    }

    duck(t, amt) {
      if (amt <= 0.01) return;
      const g = this.music.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(1 - amt * 0.85, t);
      g.linearRampToValueAtTime(1, t + 0.2);
    }

    noise(t, dur) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      src.start(t, Math.random() * 1.5);
      src.stop(t + dur);
      return src;
    }

    /* ----- voces de percusión ----- */
    kick(t, v) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(160, t);
      o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      o.connect(g).connect(this.tg.kick);
      o.start(t); o.stop(t + 0.5);
      // chasquido inicial
      const n = this.noise(t, 0.02), hp = c.createBiquadFilter(), cg = c.createGain();
      hp.type = 'highpass'; hp.frequency.value = 2200;
      cg.gain.setValueAtTime(0.25 * v, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
      n.connect(hp).connect(cg).connect(this.tg.kick);
    }
    clap(t, v) {
      const c = this.ctx, n = this.noise(t, 0.3), bp = c.createBiquadFilter(), g = c.createGain();
      bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 1.2;
      g.gain.setValueAtTime(0.0001, t);
      [0, 0.012, 0.024].forEach(k => {
        g.gain.setValueAtTime(v, t + k);
        g.gain.exponentialRampToValueAtTime(0.1 * v, t + k + 0.01);
      });
      g.gain.setValueAtTime(v, t + 0.036);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      n.connect(bp).connect(g).connect(this.tg.clap);
    }
    hat(t, v) {
      const c = this.ctx, n = this.noise(t, 0.08), hp = c.createBiquadFilter(), g = c.createGain();
      hp.type = 'highpass'; hp.frequency.value = 7200;
      g.gain.setValueAtTime(v * 0.8, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      n.connect(hp).connect(g).connect(this.tg.hat);
    }
    ohat(t, v) {
      const c = this.ctx, n = this.noise(t, 0.35), hp = c.createBiquadFilter(), g = c.createGain();
      hp.type = 'highpass'; hp.frequency.value = 6800;
      g.gain.setValueAtTime(v * 0.7, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      n.connect(hp).connect(g).connect(this.tg.ohat);
    }
    perc(t, v, step) {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain();
      const f = 520 * [1, 1.5, 1.25, 2][step % 4];
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.09);
      g.gain.setValueAtTime(v * 0.6, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g).connect(this.tg.perc);
      o.start(t); o.stop(t + 0.2);
    }

    /* ----- voces melódicas ----- */
    bass(t, midi, dur, p, v) {
      const c = this.ctx, f = mtof(midi);
      const o = c.createOscillator(), sub = c.createOscillator();
      o.type = p.wave; o.frequency.value = f;
      sub.type = 'sine'; sub.frequency.value = f / 2;
      const sg = c.createGain(); sg.gain.value = 0.5;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = p.res;
      const end = Math.max(0.06, Math.min(dur * 0.98, p.decay * 2.2));
      lp.frequency.setValueAtTime(Math.min(p.cutoff * 5, 14000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(p.cutoff, 40), t + Math.max(0.04, p.decay));
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + end);
      o.connect(lp); sub.connect(sg); sg.connect(lp);
      lp.connect(g).connect(this.tg.bass);
      o.start(t); sub.start(t);
      o.stop(t + end + 0.03); sub.stop(t + end + 0.03);
    }
    lead(t, midi, dur, p, v) {
      const c = this.ctx, f = mtof(midi);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = p.res;
      const end = Math.max(0.08, Math.min(dur * 1.1, p.decay * 2.4));
      lp.frequency.setValueAtTime(Math.min(p.cutoff * 3, 14000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(p.cutoff, 60), t + Math.max(0.05, p.decay));
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v * 0.6, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + end);
      [-7, 7].forEach(det => {
        const o = c.createOscillator();
        o.type = p.wave; o.frequency.value = f; o.detune.value = det;
        o.connect(lp);
        o.start(t); o.stop(t + end + 0.03);
      });
      lp.connect(g).connect(this.tg.lead);
    }
  }

  /* ---------- secuenciador en vivo ---------- */
  class Player {
    constructor(state, hooks) {
      this.state = state;
      this.hooks = hooks || {};
      this.ctx = null;
      this.engine = null;
      this.playing = false;
      this.queue = [];
      this.timer = null;
      this.step = 0;
      this.grid = 0;
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.engine = new Engine(this.ctx, { live: true });
        this.engine.applyState(this.state);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    }
    start() {
      this.ensure();
      if (this.playing) return;
      this.playing = true;
      this.step = 0;
      this.queue = [];
      this.grid = this.ctx.currentTime + 0.08;
      this.timer = setInterval(() => this.tick(), 25);
      const loop = () => {
        if (!this.playing) return;
        const now = this.ctx.currentTime;
        while (this.queue.length && this.queue[0].t <= now) {
          const q = this.queue.shift();
          if (this.hooks.onStep) this.hooks.onStep(q.step);
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      if (this.hooks.onStart) this.hooks.onStart();
    }
    stop() {
      if (!this.playing) return;
      this.playing = false;
      clearInterval(this.timer);
      this.queue = [];
      if (this.hooks.onStop) this.hooks.onStop();
    }
    toggle() { if (this.playing) this.stop(); else this.start(); }
    tick() {
      const s = this.state;
      const ahead = this.ctx.currentTime + 0.14;
      while (this.grid < ahead) {
        const stepDur = 60 / s.bpm / 4;
        const off = this.step % 2 === 1 ? (s.swing / 100) * stepDur * 0.5 : 0;
        const t = this.grid + off;
        this.engine.triggerStep(s, this.step, t, stepDur);
        this.queue.push({ step: this.step, t });
        this.grid += stepDur;
        this.step = (this.step + 1) % MF.STEPS;
      }
    }
    /* Escucha una nota al pintarla en el piano roll. */
    preview(name, degree) {
      this.ensure();
      const tr = this.state.tracks[name];
      this.engine[name](this.ctx.currentTime + 0.01, MF.midiOf(this.state, tr, degree), 0.25, tr, 0.9);
    }
  }

  /* ---------- exportación a WAV ---------- */
  function encodeWav(buf) {
    const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
    let peak = 0;
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    }
    const gain = peak > 0 ? 0.89 / peak : 1; // normaliza a -1 dBFS
    const view = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); view.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, ch, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * ch * 2, true);
    view.setUint16(32, ch * 2, true); view.setUint16(34, 16, true);
    w(36, 'data'); view.setUint32(40, n * ch * 2, true);
    const chans = [];
    for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < ch; c++) {
        const v = Math.max(-1, Math.min(1, chans[c][i] * gain));
        view.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
        o += 2;
      }
    }
    return new Blob([view], { type: 'audio/wav' });
  }

  async function renderWav(state, bars) {
    const sr = 44100, steps = bars * MF.STEPS, stepDur = 60 / state.bpm / 4;
    const total = steps * stepDur + 2.5; // cola para delay y reverb
    const ctx = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
    const eng = new Engine(ctx, { live: false });
    eng.applyState(state);
    for (let s = 0; s < steps; s++) {
      const step = s % MF.STEPS;
      const off = step % 2 === 1 ? (state.swing / 100) * stepDur * 0.5 : 0;
      eng.triggerStep(state, step, 0.02 + s * stepDur + off, stepDur);
    }
    return encodeWav(await ctx.startRendering());
  }

  Object.assign(MF, { Engine, Player, renderWav });
})(window.MF);
