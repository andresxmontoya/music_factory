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


  /* ---------- loudness (ITU-R BS.1770 / EBU R128) ---------- */
  function biquad(b0, b1, b2, a0, a1, a2) { return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]; }
  function kFilters(sr) {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    let A = Math.pow(10, G / 40), w = (2 * Math.PI * f0) / sr, al = Math.sin(w) / (2 * Q), c = Math.cos(w), sA = Math.sqrt(A);
    const shelf = biquad(A * ((A + 1) + (A - 1) * c + 2 * sA * al), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - 2 * sA * al),
      (A + 1) - (A - 1) * c + 2 * sA * al, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - 2 * sA * al);
    const h0 = 38.13547087602444, hQ = 0.5003270373238773;
    w = (2 * Math.PI * h0) / sr; al = Math.sin(w) / (2 * hQ); c = Math.cos(w);
    const hp = biquad((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
    return [shelf, hp];
  }
  /* Respuesta (dB) de un biquad a una frecuencia. */
  function respDb(k, f, sr) {
    const w = (2 * Math.PI * f) / sr, cr = Math.cos(w), ci = -Math.sin(w), c2r = Math.cos(2 * w), c2i = -Math.sin(2 * w);
    const nr = k[0] + k[1] * cr + k[2] * c2r, ni = k[1] * ci + k[2] * c2i;
    const dr = 1 + k[3] * cr + k[4] * c2r, di = k[3] * ci + k[4] * c2i;
    return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
  }
  /* Los coeficientes de la norma son para 48 kHz: a otras frecuencias de muestreo se calibra a 997 Hz (+0.691 dB). */
  const calib = sr => Math.pow(10, (0.691 - kFilters(sr).reduce((a, k) => a + respDb(k, 997, sr), 0)) / 10);
  function runBiquad(x, k) {
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = k[0] * x[i] + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }
  /* Loudness integrada (LUFS) con puertas absoluta (−70) y relativa (−10 LU). null si no hay señal. */
  function lufs(buf) {
    const sr = buf.sampleRate, flt = kFilters(sr), chans = [];
    for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) {
      let x = buf.getChannelData(c);
      flt.forEach(k => { x = runBiquad(x, k); });
      chans.push(x);
    }
    const cal = calib(sr);
    const blk = Math.round(0.4 * sr), hop = Math.round(0.1 * sr), pw = [];
    for (let s = 0; s + blk <= buf.length; s += hop) {
      let z = 0;
      chans.forEach(x => { let sum = 0; for (let i = s; i < s + blk; i++) sum += x[i] * x[i]; z += sum / blk; });
      pw.push(z * cal);
    }
    const L = z => -0.691 + 10 * Math.log10(z);
    const abs = pw.filter(z => z > 0 && L(z) > -70);
    if (!abs.length) return null;
    const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
    const g = abs.filter(z => L(z) > rel);
    return g.length ? L(g.reduce((a, b) => a + b, 0) / g.length) : null;
  }

  /* Pico de muestra en dBFS. */
  function peakDb(buf) {
    let p = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; } }
    return p > 0 ? 20 * Math.log10(p) : -Infinity;
  }

  /* Limitador con anticipación: aplica `gain` y no deja pasar del techo `ceil` (lineal). */
  function limit(buf, gain, ceil) {
    const sr = buf.sampleRate, n = buf.length, ch = buf.numberOfChannels;
    const look = Math.max(8, Math.round(0.002 * sr)), rel = Math.exp(-1 / (0.08 * sr));
    const data = [];
    for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    const req = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let p = 0;
      for (let c = 0; c < ch; c++) { const a = Math.abs(data[c][i]) * gain; if (a > p) p = a; }
      req[i] = p > ceil ? ceil / p : 1;
    }
    // mínimo deslizante sobre la ventana de anticipación (deque monótona) y suavizado por promedio
    const gmin = new Float32Array(n), dq = [];
    for (let i = 0; i < n; i++) {
      while (dq.length && req[dq[dq.length - 1]] >= req[i]) dq.pop();
      dq.push(i);
      while (dq[0] <= i - look) dq.shift();
      gmin[i] = req[dq[0]];
    }
    const gs = new Float32Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) { // promedio de las últimas `look` ganancias: rampa de bajada sin pasar de la petición
      acc += gmin[i];
      if (i >= look) acc -= gmin[i - look];
      gs[i] = acc / Math.min(i + 1, look);
    }
    const gl = new Float32Array(n);
    for (let i = n - 1; i >= 0; i--) gl[i] = gs[Math.min(n - 1, i + look)]; // la ganancia llega antes que el golpe
    let g = 1;
    for (let i = 0; i < n; i++) { g = Math.min(gl[i], g + (1 - g) * (1 - rel)); gl[i] = g; }
    const out = makeBuffer(ch, n, sr);
    for (let c = 0; c < ch; c++) {
      const o = out.getChannelData(c);
      for (let i = 0; i < n; i++) { const v = data[c][i] * gain * gl[i]; o[i] = v > ceil ? ceil : (v < -ceil ? -ceil : v); }
    }
    return out;
  }

  /* Lleva la mezcla a `target` LUFS sin pasar del techo (dBFS): sube la ganancia y el limitador recoge los picos. */
  function masterTo(buf, target, ceilDb) {
    const ceil = Math.pow(10, (ceilDb == null ? -1 : ceilDb) / 20), cur = lufs(buf);
    if (cur == null) return buf;
    const base = Math.pow(10, (target - cur) / 20);
    let gain = base, out = limit(buf, gain, ceil);
    for (let pass = 0; pass < 4; pass++) {
      const m = lufs(out);
      if (m == null || Math.abs(m - target) < 0.15) break;
      gain = Math.min(base * 4, gain * Math.pow(10, (target - m) / 20)); // como mucho +12 dB de empuje
      out = limit(buf, gain, ceil);
    }
    return out;
  }

  /* ---------- análisis de mezcla ---------- */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = i + k + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  const BANDS = [['sub', 'Sub (20–60 Hz)', 20, 60], ['bajo', 'Bajo (60–250 Hz)', 60, 250], ['medbajo', 'Medios graves (250–500 Hz)', 250, 500],
    ['medio', 'Medios (0.5–2 kHz)', 500, 2000], ['medalto', 'Medios agudos (2–6 kHz)', 2000, 6000], ['agudo', 'Agudos (6–16 kHz)', 6000, 16000]];
  function analyze(buf) {
    const sr = buf.sampleRate, m = mono(buf), N = 4096, win = new Float32Array(N), en = BANDS.map(() => 0);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const re = new Float32Array(N), im = new Float32Array(N);
    let frames = 0;
    for (let s = 0; s + N <= m.length; s += N) {
      let rms = 0;
      for (let i = 0; i < N; i++) rms += m[s + i] * m[s + i];
      if (rms / N < 1e-7) continue; // silencio y colas
      for (let i = 0; i < N; i++) { re[i] = m[s + i] * win[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 1; k < N / 2; k++) {
        const f = (k * sr) / N, p = re[k] * re[k] + im[k] * im[k];
        for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b][2] && f < BANDS[b][3]) { en[b] += p; break; }
      }
      frames++;
    }
    const tot = en.reduce((a, b) => a + b, 0) || 1;
    const bands = BANDS.map((b, i) => ({ key: b[0], label: b[1], pct: (100 * en[i]) / tot }));
    const pk = peakDb(buf), l = lufs(buf);
    let sum = 0;
    const d0 = buf.getChannelData(0);
    for (let i = 0; i < d0.length; i++) sum += d0[i] * d0[i];
    const rmsDb = 10 * Math.log10(sum / d0.length + 1e-12);
    return { lufs: l, peakDb: pk, crest: pk - rmsDb, bands, frames };
  }
  /* Sugerencias orientativas en lenguaje llano. */
  function advice(a, target) {
    const out = [], b = Object.fromEntries(a.bands.map(x => [x.key, x.pct]));
    if (!a.frames) return ['No hay señal suficiente para analizar.'];
    if (a.peakDb > -0.3) out.push('El pico llega a ' + a.peakDb.toFixed(1) + ' dBFS: riesgo de saturación. Baja el volumen del master o usa la exportación con objetivo de LUFS (limita a −1 dBFS).');
    if (a.lufs != null) {
      if (a.lufs < -20) out.push('La mezcla está baja (' + a.lufs.toFixed(1) + ' LUFS). Al exportar con un objetivo de LUFS se sube sin deformar.');
      else if (a.lufs > -8) out.push('La mezcla es muy fuerte (' + a.lufs.toFixed(1) + ' LUFS): puede sonar aplastada. Baja saturación o sidechain más marcado.');
    }
    if (a.crest < 6) out.push('Poca dinámica (crest ' + a.crest.toFixed(1) + ' dB): suena comprimida. Baja la saturación o el volumen de lo que empuja el limitador.');
    if (b.sub + b.bajo > 88) out.push('Casi toda la energía está en los graves (' + (b.sub + b.bajo).toFixed(0) + '%): sube el brillo de hats y lead o recorta graves del lead (EQ low).');
    else if (b.sub + b.bajo < 40) out.push('Pocos graves (' + (b.sub + b.bajo).toFixed(0) + '% de la energía): sube el bajo o el bombo, o el EQ low del bajo.');
    if (b.sub > 55) out.push('El sub domina (' + b.sub.toFixed(0) + '%): puede no oírse en altavoces pequeños; refuerza el bajo medio (60–250 Hz).');
    if (b.medbajo > 22) out.push('Hay acumulación en 250–500 Hz (' + b.medbajo.toFixed(0) + '%): suena embarrado. Baja un poco el EQ mid de las pistas armónicas.');
    if (b.medalto + b.agudo < 1.2) out.push('Faltan agudos: sube el EQ high de hats y percusión.');
    else if (b.medalto + b.agudo > 20) out.push('Muchos agudos (' + (b.medalto + b.agudo).toFixed(0) + '%): puede cansar. Baja el EQ high del lead o los hats.');
    if (!out.length) out.push('Nada llama la atención: el balance y el nivel están dentro de lo habitual.' + (target ? '' : ''));
    return out;
  }

  MF.dsp = { lufs, peakDb, masterTo, analyze, advice, BANDS, stretch, stretchCached, cached, clipRatio, prepare, detectBpm, onsets, slice };
})();
