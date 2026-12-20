/* Procesamiento de audio sin dependencias: time-stretch (WSOLA), detección de BPM y corte por transitorios. */
(function () {
  'use strict';
  const MF = (window.MF = window.MF || {});

  function mono(buf) {
    const n = buf.length, ch = buf.numberOfChannels, m = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) m[i] += d[i] / ch;
    }
    return m;
  }

  function makeBuffer(ch, length, sr) {
    return new AudioBuffer({ numberOfChannels: ch, length: Math.max(1, length), sampleRate: sr });
  }

  /* ---------- time-stretch: cambia la duración sin cambiar el tono ----------
   * ratio = duración de salida / duración de entrada (2 = el doble de lento). */
  function stretch(buf, ratio) {
    if (!(ratio > 0) || Math.abs(ratio - 1) < 0.002) return buf;
    const sr = buf.sampleRate, ch = buf.numberOfChannels, n = buf.length;
    const N = 2048, Hs = N / 4, tol = 512, ovl = N - Hs;
    if (n < N * 2) return buf;
    const m = mono(buf);
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const outLen = Math.round(n * ratio);
    const outs = [], norm = new Float32Array(outLen + N * 2);
    for (let c = 0; c < ch; c++) outs.push(new Float32Array(outLen + N * 2));
    const data = [];
    for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    const Ha = Hs / ratio;
    let prev = 0;
    for (let k = 0; ; k++) {
      const outPos = k * Hs;
      if (outPos >= outLen) break;
      const nominal = Math.round(k * Ha);
      if (nominal >= n) break;
      let best = Math.min(nominal, n - N);
      if (k > 0) {
        const tgt = prev + Hs; // continuación natural del fotograma anterior
        if (tgt + ovl < n) {
          const lo = Math.max(0, nominal - tol), hi = Math.min(n - N, nominal + tol);
          let bs = -Infinity;
          for (let cand = lo; cand <= hi; cand += 2) {
            let s = 0;
            for (let i = 0; i < ovl; i += 4) s += m[cand + i] * m[tgt + i];
            if (s > bs) { bs = s; best = cand; }
          }
        }
      }
      for (let c = 0; c < ch; c++) {
        const d = data[c], o = outs[c];
        for (let i = 0; i < N; i++) o[outPos + i] += d[best + i] * win[i];
      }
      for (let i = 0; i < N; i++) norm[outPos + i] += win[i];
      prev = best;
    }
    const out = makeBuffer(ch, outLen, sr);
    for (let c = 0; c < ch; c++) {
      const o = outs[c], dst = out.getChannelData(c);
      for (let i = 0; i < outLen; i++) dst[i] = norm[i] > 1e-3 ? o[i] / norm[i] : 0;
    }
    return out;
  }

  /* Caché de buffers estirados: por buffer original y razón (redondeada a milésimas). */
  const cache = new WeakMap();
  const key = r => Math.round(r * 1000);
  function cached(buf, ratio) {
    const m = cache.get(buf);
    return (m && m.get(key(ratio))) || null;
  }
  function stretchCached(buf, ratio) {
    let m = cache.get(buf);
    if (!m) { m = new Map(); cache.set(buf, m); }
    const k = key(ratio);
    if (!m.has(k)) {
      if (m.size > 6) m.delete(m.keys().next().value);
      m.set(k, stretch(buf, ratio));
    }
    return m.get(k);
  }
  /* ¿Este clip se estira sin cambiar el tono? (solo entre 0.5x y 2x; fuera de eso se usa el ajuste por velocidad) */
  function clipRatio(c, bpm) {
    if (!c || !(c.bpm > 0) || c.keep === false) return 0;
    const r = c.bpm / bpm;
    return r >= 0.5 && r <= 2 ? r : 0;
  }
  /* Calcula (si falta) los clips estirados del proyecto. Es síncrono: se llama antes de reproducir o exportar. */
  function prepare(state) {
    let n = 0;
    MF.TRACKS.forEach(t => {
      const c = state.tracks[t].clip, buf = MF.audio.clip[t], r = clipRatio(c, state.bpm);
      if (c && buf && r && !cached(buf, r)) { stretchCached(buf, r); n++; }
    });
    return n;
  }

  /* ---------- envolvente de energía y detección de BPM ---------- */
  function flux(m, hop, win) {
    const frames = Math.max(0, Math.floor((m.length - win) / hop));
    const e = new Float32Array(frames), f = new Float32Array(frames);
    for (let k = 0; k < frames; k++) {
      let s = 0;
      for (let i = 0; i < win; i++) { const v = m[k * hop + i]; s += v * v; }
      e[k] = Math.log1p(1000 * Math.sqrt(s / win));
    }
    for (let k = 1; k < frames; k++) f[k] = Math.max(0, e[k] - e[k - 1]);
    return f;
  }

  function detectBpm(buf) {
    const m = mono(buf), hop = 512, rate = buf.sampleRate / hop;
    const f = flux(m, hop, 1024);
    if (f.length < rate * 1.5) return null;
    let mean = 0;
    for (let i = 0; i < f.length; i++) mean += f[i];
    mean /= f.length;
    const x = f.map(v => v - mean);
    const lagMin = Math.floor((60 / 200) * rate), lagMax = Math.ceil((60 / 55) * rate);
    const ac = new Float32Array(lagMax + 2);
    let r0 = 0;
    for (let i = 0; i < x.length; i++) r0 += x[i] * x[i];
    if (r0 <= 0) return null;
    for (let lag = lagMin - 1; lag <= lagMax + 1 && lag < x.length; lag++) {
      let s = 0;
      for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
      ac[lag] = s / r0;
    }
    let best = 0, bs = -Infinity;
    for (let lag = lagMin; lag <= lagMax && lag < x.length - 1; lag++) {
      const bpm = (60 * rate) / lag;
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 105) / 0.8, 2)); // los tempos habituales pesan más
      const s = ac[lag] * (0.55 + 0.45 * prior);
      if (s > bs) { bs = s; best = lag; }
    }
    if (!best || bs <= 0) return null;
    // interpolación parabólica
    const a = ac[best - 1], b = ac[best], c = ac[best + 1], d = a - 2 * b + c;
    const lag = d < 0 ? best + (0.5 * (a - c)) / d : best;
    let bpm = (60 * rate) / lag;
    // si dura un número entero de compases a un tempo parecido, ese tempo es más exacto
    const dur = buf.duration;
    let snapped = null;
    for (let bars = 1; bars <= 64; bars++) {
      const cand = (240 * bars) / dur;
      if (cand < 55 || cand > 200) continue;
      for (const mul of [1, 2, 0.5]) {
        const err = Math.abs((cand * mul) / bpm - 1);
        if (err < 0.04 && (!snapped || err < snapped.err)) snapped = { bpm: cand, err, bars };
      }
    }
    if (snapped) bpm = snapped.bpm;
    return { bpm: Math.round(bpm * 10) / 10, confidence: Math.max(0, Math.min(1, bs * 2)), bars: snapped ? snapped.bars : Math.max(1, Math.round((dur * bpm) / 240)) };
  }

  /* ---------- corte por transitorios: tiempos (s) de los golpes más claros ---------- */
  function onsets(buf, max) {
    const m = mono(buf), hop = 256, win = 512, sr = buf.sampleRate;
    const f = flux(m, hop, win);
    if (!f.length) return [];
    let mean = 0, sd = 0;
    for (let i = 0; i < f.length; i++) mean += f[i];
    mean /= f.length;
    for (let i = 0; i < f.length; i++) sd += (f[i] - mean) * (f[i] - mean);
    sd = Math.sqrt(sd / f.length);
    // un golpe justo al inicio no produce flujo (no hay nada antes): se detecta por su energía
    let e0 = 0;
    for (let i = 0; i < 1024 && i < m.length; i++) e0 += m[i] * m[i];
    const startsHit = Math.sqrt(e0 / 1024) > 0.02;
    if (startsHit) max -= 1;
    const thr = mean + 0.6 * sd, minGap = Math.round((0.07 * sr) / hop), peaks = [];
    for (let i = 1; i < f.length - 1; i++) {
      if (f[i] > thr && f[i] >= f[i - 1] && f[i] > f[i + 1]) peaks.push({ i, v: f[i] });
    }
    peaks.sort((a, b) => b.v - a.v);
    const kept = [];
    for (const p of peaks) {
      if (kept.length >= max) break;
      if (kept.every(q => Math.abs(q.i - p.i) >= minGap)) kept.push(p);
    }
    // el golpe empieza un poco antes del máximo del flujo
    const times = kept.map(p => Math.max(0, ((p.i - 1) * hop) / sr)).filter(t => !startsHit || t > 0.07);
    if (startsHit) times.push(0);
    return times.sort((a, b) => a - b);
  }

  /* Recorta un AudioBuffer entre dos tiempos (s), con un fundido mínimo para evitar clics. */
  function slice(buf, from, to) {
    const sr = buf.sampleRate, a = Math.max(0, Math.floor(from * sr)), b = Math.min(buf.length, Math.floor(to * sr));
    const len = Math.max(1, b - a), out = makeBuffer(buf.numberOfChannels, len, sr), fade = Math.min(64, len >> 1);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const s = buf.getChannelData(c), d = out.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = s[a + i];
      for (let i = 0; i < fade; i++) { d[i] *= i / fade; d[len - 1 - i] *= i / fade; }
    }
    return out;
  }

  MF.dsp = { stretch, stretchCached, cached, clipRatio, prepare, detectBpm, onsets, slice };
})();
