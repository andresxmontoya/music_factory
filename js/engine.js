/* Music Factory — motor de audio (Web Audio API) y secuenciador.
 * El mismo Engine suena en vivo (AudioContext) o se renderiza sin conexión (OfflineAudioContext). */
(function (MF) {
  'use strict';

  const { TRACKS, DRUMS, MELODIC } = MF;
  /* Audio importado (en memoria): one-shots que sustituyen la voz de una pista y clips largos. */
  const audio = { sample: {}, clip: {}, altBuf: {}, ctx: null };
  /* Copia invertida de un AudioBuffer (en caché por buffer). */
  const revCache = new WeakMap();
  function reversed(ctx, buf) {
    let r = revCache.get(buf);
    if (r) return r;
    r = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const a = buf.getChannelData(c), b = r.getChannelData(c);
      for (let i = 0, n = a.length; i < n; i++) b[i] = a[n - 1 - i];
    }
    revCache.set(buf, r);
    return r;
  }
  async function decodeAudio(file) {
    if (file.size > 40 * 1024 * 1024) throw new Error('El archivo pesa más de 40 MB.');
    if (!audio.ctx) { const AC = window.AudioContext || window.webkitAudioContext; audio.ctx = new AC(); }
    let buf;
    try { buf = await audio.ctx.decodeAudioData(await file.arrayBuffer()); }
    catch (e) { throw new Error('No pude decodificar "' + file.name + '". Prueba con MP3, WAV, OGG o M4A.'); }
    if (buf.duration > 600) throw new Error('El audio dura más de 10 minutos.');
    return buf;
  }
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
    /* opts: live (AudioContext en vivo), only (renderiza solo esa pista; 'fx' = risers y crash),
     *       flat (sin compresión de master, para stems) */
    constructor(ctx, opts) {
      const o = opts || {};
      const c = (this.ctx = ctx);
      this.live = !!o.live;
      this.only = o.only || null;
      this.noiseBuf = makeNoise(c);
      this.driveAmt = -1;
      this.tempo = 0;
      this.sc = 0;

      // Cadena principal: bus -> saturación -> compresor -> master -> salida
      this.bus = c.createGain();
      this.shaper = c.createWaveShaper();
      this.shaper.oversample = '2x';
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = o.flat ? 0 : -14;
      this.comp.knee.value = 10;
      this.comp.ratio.value = o.flat ? 1 : 4;
      this.comp.attack.value = 0.005;
      this.comp.release.value = 0.15;
      this.master = c.createGain();
      this.bus.connect(this.shaper);
      this.shaper.connect(this.comp);
      // limitador de master: evita recortes al sumar canales y efectos
      this.lim = c.createDynamicsCompressor();
      this.lim.threshold.value = o.flat ? 0 : -1.5;
      this.lim.knee.value = 0;
      this.lim.ratio.value = o.flat ? 1 : 20;
      this.lim.attack.value = 0.001;
      this.lim.release.value = 0.06;
      this.comp.connect(this.lim);
      this.lim.connect(this.master);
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
      // Canal por pista: ganancia -> EQ de 3 bandas -> pan -> (medidor) -> bus; envíos a delay y reverb tras el EQ
      this.tg = {};
      this.strip = {};
      this.meters = {};
      TRACKS.forEach(n => {
        const g = (this.tg[n] = c.createGain());
        const low = c.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 120;
        const mid = c.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = 0.9;
        const high = c.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 6500;
        const pan = c.createStereoPanner();
        const sd = c.createGain(), sv = c.createGain();
        g.connect(low); low.connect(mid); mid.connect(high); high.connect(pan);
        high.connect(sd); sd.connect(this.dSend);
        high.connect(sv); sv.connect(this.vSend);
        pan.connect(MELODIC.includes(n) ? this.music : this.bus);
        this.strip[n] = { low, mid, high, pan, sd, sv };
        if (this.live) {
          const an = c.createAnalyser();
          an.fftSize = 1024;
          pan.connect(an);
          this.meters[n] = an;
        }
      });

      // Efectos de transición (risers y crash)
      this.fxBus = c.createGain();
      this.fxBus.gain.value = 0.7;
      this.fxBus.connect(this.bus);
      this.fxBus.connect(this.vSend);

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
      const anySolo = TRACKS.some(n => s.tracks[n].solo);
      TRACKS.forEach(n => {
        const t = s.tracks[n], st = this.strip[n];
        const audible = !t.mute && (!anySolo || t.solo);
        this._set(this.tg[n].gain, audible ? t.vol * (TRIM[n] || 0.8) : 0);
        this._set(st.low.gain, t.eqLow || 0);
        this._set(st.mid.gain, t.eqMid || 0);
        this._set(st.high.gain, t.eqHigh || 0);
        this._set(st.pan.pan, t.pan || 0);
        this._set(st.sd.gain, t.sendD || 0);
        this._set(st.sv.gain, t.sendV || 0);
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

    /* Dispara lo que suena en el paso `step`, en el instante `t`.
     * pat: patrón (bank[i]); mask: qué pistas están activas en la sección (o null = todas). */
    triggerStep(s, step, t, stepDur, pat, mask) {
      const T = s.tracks;
      pat = pat || s.bank[s.slot];
      const on = n => !T[n].mute && (!mask || mask[n] !== false);
      const aud = n => !this.only || this.only === n;

      const smp = n => (T[n].sample && audio.sample[n]) || null;
      if (pat.kick[step] && on('kick')) {
        if (aud('kick')) { if (smp('kick')) this.hit('kick', T['kick'].sample, t, 1); else this.kick(t, 1); }
        this.duck(t, this.sc); // el sidechain actúa aunque se renderice otra pista
      }
      if (pat.clap[step] && on('clap') && aud('clap')) { if (smp('clap')) this.hit('clap', T['clap'].sample, t, 0.9); else this.clap(t, 0.9); }
      if (pat.hat[step] && on('hat') && aud('hat')) {
        const v = step % 4 === 2 ? 0.9 : (step % 2 ? 0.45 : 0.65);
        if (smp('hat')) this.hit('hat', T.hat.sample, t, v); else this.hat(t, v);
      }
      MF.PLANES.forEach(n => {
        if (!pat[n][step] || !on(n) || !aud(n)) return;
        const b = smp(n);
        if (b) this.hit(n, T[n].sample, t, 0.9);
        else if (T[n].voice) this.pvoice(n, t, T[n].voice, 0.9); // sin muestra: voz sintética si la hay; si no, la pista calla
      });
      if (pat.ohat[step] && on('ohat') && aud('ohat')) { if (smp('ohat')) this.hit('ohat', T['ohat'].sample, t, 0.8); else this.ohat(t, 0.8); }
      if (pat.perc[step] && on('perc') && aud('perc')) { if (smp('perc')) this.hit('perc', T['perc'].sample, t, 0.8); else this.perc(t, 0.8, step); }
      MELODIC.forEach(n => {
        if (!on(n) || !aud(n)) return;
        const rl = pat.roll && pat.roll[n];
        if (rl && rl.length) { // piano roll libre: notas con su propio tono, duración y velocidad
          rl.forEach(x => { if (x.s === step) this[n](t, x.m, x.l * stepDur, T[n], 0.9 * x.v); });
          return;
        }
        const d = pat[n][step];
        if (d == null) return;
        let len = 1;
        while (len < 16 && pat[n][(step + len) % 16] == null) len++;
        this[n](t, MF.midiOf(s, T[n], d), len * stepDur, T[n], 0.9);
      });
    }

    /* Número pseudoaleatorio determinista: el mismo proyecto suena igual en cada render. */
    rand() {
      this.seed = (Math.imul(this.seed || 12345, 1664525) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }

    /* Sample importado en lugar de la voz sintética: variantes, afinación, envolvente, humanización y corte. */
    hit(n, sp, t, v) {
      const main = audio.sample[n];
      if (!main) return;
      const list = [main];
      (sp.alts || []).forEach(a => { const b = audio.altBuf[a.id]; if (b) list.push(b); });
      let buf = main;
      if (list.length > 1) {
        if (sp.mode === 'vel') buf = list[Math.max(0, Math.min(list.length - 1, Math.floor((v - 0.3) / 0.7 * list.length)))];
        else { this.rr = this.rr || {}; const k = (this.rr[n] || 0); buf = list[k % list.length]; this.rr[n] = k + 1; }
      }
      const h = sp.human || 0;
      if (h > 0) { v *= 1 - h * 0.25 * this.rand(); t += h * 0.006 * this.rand(); }
      const cents = h > 0 ? (this.rand() * 2 - 1) * h * 25 : 0;
      const rate = Math.pow(2, (sp.tune || 0) / 12 + cents / 1200);
      const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
      src.buffer = sp.rev ? reversed(this.ctx, buf) : buf;
      src.playbackRate.value = rate;
      const att = (sp.att || 0) / 1000, dec = (sp.dec || 0) / 1000;
      if (att > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); } else g.gain.setValueAtTime(v, t);
      let end = t + buf.duration / rate;
      if (dec > 0 && dec < end - t) {
        g.gain.setValueAtTime(v, Math.max(t + att, t + dec - 0.02));
        g.gain.linearRampToValueAtTime(0, t + dec);
        end = t + dec;
      }
      src.connect(g).connect(this.tg[n]);
      const grp = sp.choke | 0;
      if (grp > 0) {
        this.voices = this.voices || {};
        const live = (this.voices[grp] || []).filter(x => x.end > t);
        live.forEach(x => {
          x.g.gain.cancelScheduledValues(t);
          x.g.gain.setTargetAtTime(0, t, 0.004);
          try { x.src.stop(t + 0.04); } catch (e) { /* ya terminó */ }
        });
        live.length = 0;
        live.push({ src, g, end });
        this.voices[grp] = live;
      }
      src.start(t);
      if (dec > 0) src.stop(end + 0.01);
    }

    /* Clips de audio largos: arrancan en su compás de inicio (abs = compás absoluto desde 0). */
    clips(s, abs, t, stepDur) {
      MF.TRACKS.forEach(n => {
        const c = s.tracks[n].clip, buf = audio.clip[n];
        if (!c || !buf || (this.only && this.only !== n)) return;
        const barSec = MF.STEPS * stepDur;
        const r = MF.dsp.clipRatio(c, s.bpm), sb = r ? MF.dsp.cached(buf, r) : null;
        // con time-stretch el clip ya viene ajustado; si no, se ajusta por velocidad (cambia el tono)
        const rate = sb ? 1 : (c.bpm > 0 ? s.bpm / c.bpm : 1);
        MF.clipRegions(c).forEach(reg => {
          const at = reg.start - 1;
          const go = s.mode === 'song' && s.song.sections.length
            ? abs === at
            : abs >= at && (abs - at) % reg.bars === 0; // en bucle, cada región se repite cada `bars` compases
          if (!go) return;
          const dur = reg.bars * barSec, vol = 0.9 * reg.gain;
          const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
          src.buffer = sb || buf;
          src.playbackRate.value = rate;
          g.gain.setValueAtTime(vol, t);
          g.gain.setValueAtTime(vol, Math.max(t, t + dur - 0.03));
          g.gain.linearRampToValueAtTime(0, t + dur);
          src.connect(g).connect(this.tg[n]);
          const skip = reg.off * barSec * rate; // segundos del búfer que se saltan
          if (skip < src.buffer.duration) src.start(t, skip);
          else return;
          src.stop(t + dur + 0.01);
        });
      });
    }

    /* Transiciones de sección: crash al entrar, riser en los 2 últimos compases, redoble al final. */
    special(sec, bar, step, t, stepDur) {
      if (!sec || (this.only && this.only !== 'fx')) return;
      if (step === 0 && bar === 0 && sec.crash) this.crash(t);
      if (sec.riser && step === 0 && bar === Math.max(0, sec.bars - 2)) {
        this.riser(t, Math.min(2, sec.bars) * 16 * stepDur);
      }
      if (sec.fill && bar === sec.bars - 1 && step >= 12) this.clap(t, 0.45 + (step - 12) * 0.17);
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
    /* Voces sintéticas de percusión (aproximaciones): golpe tonal con caída de tono + ráfaga de ruido filtrado. */
    pvoice(n, t, kind, v) {
      const c = this.ctx, dest = this.tg[n];
      const tone = (f0, f1, dur, vol, type) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur * 0.6);
        g.gain.setValueAtTime(v * vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(dest);
        o.start(t); o.stop(t + dur + 0.02);
      };
      const noise = (dur, vol, ftype, f, q, att) => {
        const src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
        src.buffer = this.noiseBuf; src.loop = true;
        fl.type = ftype; fl.frequency.value = f; fl.Q.value = q || 0.8;
        const a = att || 0.002;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v * vol, t + a);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(fl).connect(g).connect(dest);
        src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
      };
      switch (kind) {
        case 'llamador': tone(200, 150, 0.24, 0.9); noise(0.03, 0.25, 'bandpass', 1800, 1.2); break;
        case 'alegre': tone(340, 250, 0.2, 0.8); noise(0.04, 0.4, 'bandpass', 2600, 1.2); break;
        case 'tambora': tone(125, 78, 0.38, 1); noise(0.07, 0.25, 'lowpass', 600, 0.7); break;
        case 'guache': noise(0.08, 0.5, 'bandpass', 5500, 0.9, 0.012); break;
        case 'conga': tone(330, 290, 0.3, 0.85, 'triangle'); noise(0.025, 0.25, 'bandpass', 2000, 1.2); break;
        case 'congaslap': noise(0.07, 0.8, 'bandpass', 1500, 2.2); tone(420, 330, 0.09, 0.5); break;
        case 'congabass': tone(150, 105, 0.42, 1); noise(0.03, 0.2, 'lowpass', 500, 0.7); break;
        case 'bongo': tone(470, 420, 0.15, 0.8, 'triangle'); noise(0.02, 0.2, 'bandpass', 3000, 1.2); break;
        case 'clave': tone(2500, 2400, 0.07, 0.8); break;
        case 'cowbell': {
          [560, 845].forEach(f => {
            const o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
            o.type = 'square'; o.frequency.value = f;
            fl.type = 'bandpass'; fl.frequency.value = 700; fl.Q.value = 1.5;
            g.gain.setValueAtTime(v * 0.28, t);
            g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
            o.connect(fl).connect(g).connect(dest);
            o.start(t); o.stop(t + 0.3);
          });
          break;
        }
        case 'guiro': noise(0.05, 0.4, 'highpass', 4500, 0.7); break;
        case 'maracas': noise(0.05, 0.45, 'highpass', 6500, 0.7, 0.004); break;
        case 'timbal': tone(520, 430, 0.2, 0.7); noise(0.06, 0.4, 'bandpass', 3500, 1); break;
        case 'caja': noise(0.13, 0.7, 'bandpass', 2200, 0.8); tone(220, 170, 0.1, 0.5); break;
        default: break;
      }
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
    /* Voces extra para bajo y lead: 808, FM, pluck y pad. Devuelven true si la onda pedida es una de ellas. */
    voice(n, t, midi, dur, p, v) {
      const kind = p.wave;
      if (!['sub808', 'fm', 'pluck', 'pad'].includes(kind)) return false;
      const c = this.ctx, f = mtof(midi), dest = this.tg[n];
      const g = c.createGain();
      const stop = (nodes, end) => nodes.forEach(o => { o.start(t); o.stop(end); });
      if (kind === 'sub808') {
        const o = c.createOscillator(), sh = c.createWaveShaper(), lp = c.createBiquadFilter();
        const end = Math.max(0.25, Math.min(dur * 1.15, 0.25 + p.decay * 3.2));
        const curve = new Float32Array(257);
        for (let k = 0; k < 257; k++) { const x = (k / 128) - 1; curve[k] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
        sh.curve = curve;
        o.type = 'sine';
        o.frequency.setValueAtTime(f * 2.2, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
        lp.type = 'lowpass'; lp.frequency.value = Math.max(300, Math.min(p.cutoff * 2.5, 9000)); lp.Q.value = 0.7;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v * (n === 'bass' ? 1 : 0.7), t + 0.004);
        g.gain.setValueAtTime(v * (n === 'bass' ? 1 : 0.7), t + Math.max(0.01, end * 0.35));
        g.gain.exponentialRampToValueAtTime(0.0001, t + end);
        o.connect(sh).connect(lp).connect(g).connect(dest);
        stop([o], t + end + 0.03);
      } else if (kind === 'fm') {
        const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain();
        const end = Math.max(0.1, Math.min(dur * 1.05, p.decay * 3));
        car.type = 'sine'; car.frequency.value = f;
        mod.type = 'sine'; mod.frequency.value = f * (n === 'bass' ? 1 : 2);
        const idx = f * (1.5 + p.res / 5);
        mg.gain.setValueAtTime(idx, t);
        mg.gain.exponentialRampToValueAtTime(Math.max(1, idx * 0.08), t + Math.max(0.06, p.decay));
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v * 0.7, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + end);
        mod.connect(mg).connect(car.frequency);
        car.connect(g).connect(dest);
        stop([car, mod], t + end + 0.03);
      } else if (kind === 'pluck') {
        const o = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter();
        const end = Math.max(0.12, Math.min(dur * 1.2, 0.12 + p.decay * 1.6));
        o.type = 'sawtooth'; o.frequency.value = f; o2.type = 'square'; o2.frequency.value = f; o2.detune.value = 9;
        lp.type = 'lowpass'; lp.Q.value = Math.min(p.res, 8);
        lp.frequency.setValueAtTime(Math.min(f * 14, 12000), t);
        lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 120), t + Math.min(0.25, end * 0.6));
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v * 0.55, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + end);
        o.connect(lp); o2.connect(lp); lp.connect(g).connect(dest);
        stop([o, o2], t + end + 0.03);
      } else { // pad
        const lp = c.createBiquadFilter(), oscs = [];
        const rel = 0.3, end = Math.max(0.3, dur) + rel, att = Math.min(0.22, end * 0.4);
        lp.type = 'lowpass'; lp.Q.value = Math.min(p.res, 6); lp.frequency.value = Math.max(300, Math.min(p.cutoff, 9000));
        [-12, 0, 12].forEach(det => {
          const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
          o.connect(lp); oscs.push(o);
        });
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v * 0.3, t + att);
        g.gain.setValueAtTime(v * 0.3, t + Math.max(att, end - rel));
        g.gain.linearRampToValueAtTime(0, t + end);
        lp.connect(g).connect(dest);
        stop(oscs, t + end + 0.03);
      }
      return true;
    }
    bass(t, midi, dur, p, v) {
      if (this.voice('bass', t, midi, dur, p, v)) return;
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
      if (this.voice('lead', t, midi, dur, p, v)) return;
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

    /* ----- efectos de transición ----- */
    crash(t) {
      const c = this.ctx, n = this.noise(t, 1.8), hp = c.createBiquadFilter(), g = c.createGain();
      hp.type = 'highpass'; hp.frequency.value = 4200;
      g.gain.setValueAtTime(0.55, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      n.connect(hp).connect(g).connect(this.fxBus);
    }
    riser(t, dur) {
      const c = this.ctx, n = this.noise(t, dur + 0.05), bp = c.createBiquadFilter(), g = c.createGain();
      bp.type = 'bandpass'; bp.Q.value = 2.5;
      bp.frequency.setValueAtTime(300, t);
      bp.frequency.exponentialRampToValueAtTime(9000, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.6, t + dur * 0.97);
      g.gain.linearRampToValueAtTime(0, t + dur);
      n.connect(bp).connect(g).connect(this.fxBus);
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(1760, t + dur);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.1, t + dur * 0.97);
      og.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(og).connect(this.fxBus);
      o.start(t); o.stop(t + dur + 0.02);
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
      this.bar = 0;
      this.sec = 0;
      this.done = false;
      this.finish = 0;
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
    /* opts.sec: empieza la canción desde esa sección */
    start(opts) {
      this.ensure();
      if (this.playing) return;
      MF.dsp.prepare(this.state);
      this.playing = true;
      this.step = 0;
      this.bar = 0;
      this.sec = (opts && opts.sec) || 0;
      this.abs = 0;
      if (this.state.mode === 'song') {
        for (let i = 0; i < this.sec && i < this.state.song.sections.length; i++) this.abs += this.state.song.sections[i].bars;
      }
      this.done = false;
      this.queue = [];
      this.grid = this.ctx.currentTime + 0.08;
      this.timer = setInterval(() => this.tick(), 25);
      const loop = () => {
        if (!this.playing) return;
        const now = this.ctx.currentTime;
        while (this.queue.length && this.queue[0].t <= now) {
          const q = this.queue.shift();
          if (this.hooks.onStep) this.hooks.onStep(q.step, q.sec, q.bar);
        }
        if (this.done && !this.queue.length && now >= this.finish) { this.stop(); return; }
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
      while (!this.done && this.grid < ahead) {
        const stepDur = 60 / s.bpm / 4;
        const sections = s.song.sections;
        const songMode = s.mode === 'song' && sections.length > 0;
        if (songMode && this.sec >= sections.length) this.sec = 0;
        const sec = songMode ? sections[this.sec] : null;
        const pat = sec ? s.bank[sec.pattern] : s.bank[s.slot];
        const off = this.step % 2 === 1 ? (s.swing / 100) * stepDur * 0.5 : 0;
        const t = this.grid + off;
        if (this.step === 0) this.engine.clips(s, this.abs, t, stepDur);
        this.engine.triggerStep(s, this.step, t, stepDur, pat, sec ? sec.layers : null);
        this.engine.special(sec, this.bar, this.step, t, stepDur);
        this.queue.push({ step: this.step, t, sec: sec ? this.sec : -1, bar: this.bar });
        this.grid += stepDur;
        this.step = (this.step + 1) % MF.STEPS;
        if (this.step === 0) this.abs++;
        if (this.step === 0 && sec) {
          this.bar++;
          if (this.bar >= sec.bars) {
            this.bar = 0;
            this.sec++;
            if (this.sec >= sections.length) {
              if (s.repeat) { this.sec = 0; this.abs = 0; }
              else { this.done = true; this.finish = this.grid; }
            }
          }
        }
      }
    }
    /* Escucha una nota al pintarla en el piano roll. */
    preview(name, degree) {
      this.ensure();
      const tr = this.state.tracks[name];
      this.engine[name](this.ctx.currentTime + 0.01, MF.midiOf(this.state, tr, degree), 0.25, tr, 0.9);
    }
  }

  /* ---------- plan de la canción (para exportar) ---------- */
  /* Lista de compases a renderizar: toda la canción en modo canción, o `bars` repeticiones del bucle. */
  function plan(s, bars) {
    const out = [];
    if (s.mode === 'song' && s.song.sections.length) {
      s.song.sections.forEach(sec => {
        for (let b = 0; b < sec.bars; b++) out.push({ pat: s.bank[sec.pattern], mask: sec.layers, sec, bar: b });
      });
    } else {
      for (let b = 0; b < bars; b++) out.push({ pat: s.bank[s.slot], mask: null, sec: null, bar: b });
    }
    return out;
  }

  /* ---------- renderizado sin conexión ---------- */
  async function renderBuffer(state, bars, opts) {
    const o = opts || {};
    MF.dsp.prepare(state);
    const sr = 44100, stepDur = 60 / state.bpm / 4, pl = plan(state, bars);
    const total = pl.length * 16 * stepDur + 2.5; // cola para delay y reverb
    const ctx = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
    const eng = new Engine(ctx, { live: false, only: o.only, flat: o.flat });
    eng.applyState(state);
    pl.forEach((b, bi) => {
      for (let step = 0; step < MF.STEPS; step++) {
        const off = step % 2 === 1 ? (state.swing / 100) * stepDur * 0.5 : 0;
        const t = 0.02 + (bi * MF.STEPS + step) * stepDur + off;
        if (step === 0) eng.clips(state, bi, t, stepDur);
        eng.triggerStep(state, step, t, stepDur, b.pat, b.mask);
        eng.special(b.sec, b.bar, step, t, stepDur);
      }
    });
    return ctx.startRendering();
  }

  /* WAV de 16 bits. normalize: ajusta el pico a -1 dBFS (la mezcla); los stems conservan su nivel. */
  function encodeWav(buf, normalize) {
    const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
    let peak = 0;
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    }
    const gain = normalize ? (peak > 0 ? 0.89 / peak : 1) : (peak > 0.99 ? 0.99 / peak : 1);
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

  /* target: LUFS objetivo (con limitador a −1 dBFS) o null para solo normalizar el pico. */
  async function renderWav(state, bars, target) {
    const raw = await renderBuffer(state, bars);
    if (target == null) return encodeWav(raw, true);
    const before = MF.dsp.lufs(raw), buf = MF.dsp.masterTo(raw, target, -1);
    const blob = encodeWav(buf, false);
    blob.mastering = { before, after: MF.dsp.lufs(buf), peak: MF.dsp.peakDb(buf) };
    return blob;
  }

  Object.assign(MF, { audio, decodeAudio, Engine, Player, plan, renderBuffer, encodeWav, renderWav });
})(window.MF);
