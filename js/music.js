/* Music Factory — teoría musical, modelo de canción, generadores y validación.
 *
 * Modelo de datos (un único objeto plano, ver defaultState):
 *   bank[0..3]   cuatro patrones (A–D) de un compás de 16 pasos
 *   song         lista de secciones: cada una elige un patrón, qué pistas suenan y efectos de transición
 *   tracks       volumen, mute y parámetros de sonido de cada pista. tracks[n].steps / .notes son un
 *                alias (misma referencia) del patrón que se está editando: bank[slot][n]
 */
(function (MF) {
  'use strict';

  const STEPS = 16;
  const ROWS = 8; // filas del piano roll: grados 0..7 de la escala
  const MAX_BARS = 128; // compases máximos de una canción
  const MAX_SECTIONS = 24;
  const LETTERS = ['A', 'B', 'C', 'D'];

  const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

  const SCALES = {
    menor: { label: 'Menor natural', iv: [0, 2, 3, 5, 7, 8, 10] },
    mayor: { label: 'Mayor', iv: [0, 2, 4, 5, 7, 9, 11] },
    dorica: { label: 'Dórica', iv: [0, 2, 3, 5, 7, 9, 10] },
    frigia: { label: 'Frigia', iv: [0, 1, 3, 5, 7, 8, 10] },
    armonica: { label: 'Menor armónica', iv: [0, 2, 3, 5, 7, 8, 11] },
    pentamenor: { label: 'Pentatónica menor', iv: [0, 3, 5, 7, 10] }
  };

  // p1–p8: pistas de percusión libres para muestras de la biblioteca del usuario (llamador, alegre, tambora, guache…)
  const PLANES = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
  const DRUMS = ['kick', 'clap', 'hat', 'ohat', 'perc'].concat(PLANES);
  const MELODIC = ['bass', 'lead'];
  const TRACKS = DRUMS.concat(MELODIC);
  const LABELS = {
    kick: 'Bombo', clap: 'Clap', hat: 'Hi-hat', ohat: 'Hi-hat abierto',
    perc: 'Percusión', bass: 'Bajo', lead: 'Lead',
    p1: 'Perc 1', p2: 'Perc 2', p3: 'Perc 3', p4: 'Perc 4', p5: 'Perc 5', p6: 'Perc 6', p7: 'Perc 7', p8: 'Perc 8'
  };
  const WAVES = ['sawtooth', 'square', 'triangle', 'sine', 'sub808', 'fm', 'pluck', 'pad'];
  /* Voces sintéticas de percusión para las pistas Perc 1–8 (suenan cuando no hay muestra asignada). */
  const VOICE_LABELS = {
    llamador: 'Llamador', alegre: 'Tambor alegre', tambora: 'Tambora', guache: 'Guache', conga: 'Conga abierta',
    congaslap: 'Conga slap', congabass: 'Tumba (grave)', bongo: 'Bongó', clave: 'Clave', cowbell: 'Campana',
    guiro: 'Güiro', maracas: 'Maracas', timbal: 'Timbal', caja: 'Caja'
  };
  const VOICES = Object.keys(VOICE_LABELS);
  const WAVE_LABELS = { sawtooth: 'Sierra', square: 'Cuadrada', triangle: 'Triángulo', sine: 'Seno', sub808: '808 (sub)', fm: 'FM', pluck: 'Pluck', pad: 'Pad' };

  /* ---------- utilidades ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const chance = p => Math.random() < p;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const between = (a, b) => a + Math.random() * (b - a);
  const int = (a, b) => Math.floor(between(a, b + 1));
  const clone = o => JSON.parse(JSON.stringify(o));
  const blankDrum = () => new Array(STEPS).fill(0);
  const blankNotes = () => new Array(STEPS).fill(null);
  const numIn = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? clamp(v, a, b) : d; };

  function wchoice(pairs) {
    const total = pairs.reduce((a, p) => a + p[1], 0);
    let r = Math.random() * total;
    for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; }
    return pairs[0][0];
  }
  function pickN(arr, n) {
    const c = arr.slice();
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [c[i], c[j]] = [c[j], c[i]];
    }
    return c.slice(0, n);
  }

  /* ---------- teoría ---------- */
  function scaleSemis(scaleKey, degree) {
    const iv = (SCALES[scaleKey] || SCALES.menor).iv;
    const n = iv.length;
    const oct = Math.floor(degree / n);
    const idx = ((degree % n) + n) % n;
    return iv[idx] + 12 * oct;
  }
  function midiOf(state, track, degree) {
    return 60 + state.root + 12 * track.octave + scaleSemis(state.scale, degree);
  }
  function noteName(state, degree) {
    return NOTE_NAMES[(state.root + scaleSemis(state.scale, degree)) % 12];
  }

  /* ---------- patrones ---------- */
  function blankPattern() {
    const p = {};
    DRUMS.forEach(n => { p[n] = blankDrum(); });
    MELODIC.forEach(n => { p[n] = blankNotes(); });
    p.roll = { bass: [], lead: [] }; // piano roll libre: si una pista tiene notas aquí, suenan en lugar de la rejilla
    return p;
  }
  function clonePattern(p) {
    const o = {};
    TRACKS.forEach(n => { o[n] = p[n].slice(); });
    o.roll = {};
    MELODIC.forEach(n => { o.roll[n] = ((p.roll && p.roll[n]) || []).map(x => ({ s: x.s, l: x.l, m: x.m, v: x.v })); });
    return o;
  }
  function isEmptyPattern(p) {
    return DRUMS.every(n => !p[n].some(Boolean)) && MELODIC.every(n => p[n].every(v => v == null) && !((p.roll && p.roll[n]) || []).length);
  }
  /* Notas libres: [paso 0-15, duración en pasos, nota MIDI, velocidad 0-1] o {s,l,m,v}. */
  function cleanRoll(v) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const x of v.slice(0, 128)) {
      const a = Array.isArray(x) ? { s: x[0], l: x[1], m: x[2], v: x[3] } : x;
      if (!a || typeof a !== 'object') continue;
      const st = Math.round(Number(a.s)), l = Math.round(Number(a.l)), m = Math.round(Number(a.m));
      if (!Number.isFinite(st) || !Number.isFinite(m) || st < 0 || st >= STEPS) continue;
      out.push({ s: st, l: clamp(Number.isFinite(l) ? l : 1, 1, 32), m: clamp(m, 0, 127), v: Math.round(numIn(a.v, 0.05, 1, 0.9) * 100) / 100 });
    }
    return out.sort((a, b) => a.s - b.s || a.m - b.m);
  }
  /* La melodía de la rejilla (grados de la escala) convertida a notas libres. */
  function rollFromGrid(state, pat, n) {
    const out = [];
    for (let st = 0; st < STEPS; st++) {
      const d = pat[n][st];
      if (d == null) continue;
      let l = 1;
      while (st + l < STEPS && pat[n][st + l] == null) l++;
      out.push({ s: st, l, m: clamp(midiOf(state, state.tracks[n], d), 0, 127), v: 0.9 });
    }
    return out;
  }

  /* "x...x..." / [1,0,..] -> 16 pasos 0/1 */
  function toSteps(v) {
    const out = blankDrum();
    if (typeof v === 'string') {
      const s = v.replace(/[\s|]/g, '');
      for (let i = 0; i < STEPS; i++) out[i] = /[xX1]/.test(s[i] || '') ? 1 : 0;
    } else if (Array.isArray(v)) {
      for (let i = 0; i < STEPS; i++) out[i] = (v[i] === true || Number(v[i]) > 0 || /^[xX]$/.test(v[i])) ? 1 : 0;
    }
    return out;
  }
  /* "0..3..." / [0,null,3,..] -> 16 pasos de grado (0-7) o null */
  function toNotes(v) {
    const out = blankNotes();
    if (typeof v === 'string') {
      const s = v.replace(/[\s|]/g, '');
      for (let i = 0; i < STEPS; i++) {
        const ch = s[i];
        out[i] = ch !== undefined && /[0-9]/.test(ch) ? clamp(+ch, 0, ROWS - 1) : null;
      }
    } else if (Array.isArray(v)) {
      for (let i = 0; i < STEPS; i++) {
        const n = v[i];
        out[i] = (typeof n === 'number' && Number.isFinite(n) && n >= 0) ? clamp(Math.round(n), 0, ROWS - 1) : null;
      }
    }
    return out;
  }
  /* Lee un patrón (de la IA, de un archivo o de un generador) sobre uno base. */
  function parsePattern(src, base) {
    const out = clonePattern(base || blankPattern());
    if (!src || typeof src !== 'object') return out;
    DRUMS.forEach(n => {
      let v = src[n];
      if (v && typeof v === 'object' && !Array.isArray(v)) v = v.steps;
      if (v !== undefined) out[n] = toSteps(v);
    });
    MELODIC.forEach(n => {
      let v = src[n];
      if (v && typeof v === 'object' && !Array.isArray(v)) v = v.notes;
      if (v !== undefined) out[n] = toNotes(v);
    });
    // una melodía nueva en rejilla reemplaza al piano roll anterior de esa pista; un roll explícito manda sobre la rejilla
    MELODIC.forEach(n => { if (src[n] !== undefined) out.roll[n] = []; });
    if (src.roll && typeof src.roll === 'object') MELODIC.forEach(n => { if (src.roll[n] !== undefined) out.roll[n] = cleanRoll(src.roll[n]); });
    return out;
  }

  /* ---------- estado ---------- */
  function defaultState() {
    return {
      name: 'Patrón vacío',
      bpm: 128, swing: 0, root: 9, scale: 'menor',
      fx: { delay: 0.25, reverb: 0.2, drive: 0.2, sidechain: 0.5, master: 0.8 },
      slot: 0,
      mode: 'loop',
      repeat: false,
      bank: [blankPattern(), blankPattern(), blankPattern(), blankPattern()],
      song: { sections: [] },
      tracks: {
        kick: strip({ vol: 0.95 }),
        clap: strip({ vol: 0.75, sendV: 0.3 }),
        hat: strip({ vol: 0.6, pan: 0.2 }),
        ohat: strip({ vol: 0.55, pan: -0.2 }),
        perc: strip({ vol: 0.6, pan: 0.3 }),
        p1: strip({ vol: 0.75, pan: -0.15 }), p2: strip({ vol: 0.75, pan: 0.2 }),
        p3: strip({ vol: 0.8, pan: 0 }), p4: strip({ vol: 0.55, pan: 0.35 }),
        p5: strip({ vol: 0.7, pan: -0.35 }), p6: strip({ vol: 0.7, pan: 0.45 }),
        p7: strip({ vol: 0.7, pan: -0.5 }), p8: strip({ vol: 0.7, pan: 0.1 }),
        bass: strip({ vol: 0.85, wave: 'sawtooth', cutoff: 700, res: 6, decay: 0.22, octave: -2 }),
        lead: strip({ vol: 0.6, sendD: 1, sendV: 1, wave: 'square', cutoff: 2600, res: 3, decay: 0.18, octave: -1 })
      }
    };
  }
  /* Canal de mezcla por defecto: volumen, mute, solo, pan, EQ de 3 bandas (dB) y envíos a delay/reverb. */
  function strip(o) {
    return Object.assign({ vol: 0.7, mute: false, solo: false, pan: 0, eqLow: 0, eqMid: 0, eqHigh: 0, sendD: 0, sendV: 0, sample: null, clip: null, voice: null }, o);
  }

  /* tracks[n].steps / .notes apuntan al patrón que se edita (misma referencia). */
  function bind(s) {
    s.slot = clamp(Math.round(s.slot) || 0, 0, LETTERS.length - 1);
    const p = s.bank[s.slot];
    DRUMS.forEach(n => { s.tracks[n].steps = p[n]; });
    MELODIC.forEach(n => { s.tracks[n].notes = p[n]; });
    return s;
  }
  /* Copia sin los alias (para guardar en disco o en el historial). */
  function serialize(s) {
    const o = clone(s);
    TRACKS.forEach(n => { delete o.tracks[n].steps; delete o.tracks[n].notes; });
    return o;
  }

  function patternIndex(v) {
    if (typeof v === 'string' && /^[A-Da-d]$/.test(v.trim())) return v.trim().toUpperCase().charCodeAt(0) - 65;
    if (typeof v === 'number' && Number.isFinite(v)) return clamp(Math.round(v), 0, LETTERS.length - 1);
    return 0;
  }
  /* Audio importado: aquí solo van los metadatos; el audio decodificado vive en MF.audio (memoria). */
  function cleanSample(v) {
    if (!v || typeof v !== 'object' || typeof v.name !== 'string') return null;
    const o = { name: v.name.slice(0, 80) };
    if (typeof v.lib === 'string' && v.lib.length <= 200) o.lib = v.lib; // id en la biblioteca persistente
    o.tune = Math.round(numIn(v.tune, -24, 24, 0) * 100) / 100;   // semitonos
    o.att = Math.round(numIn(v.att, 0, 500, 0));                  // ataque (ms)
    o.dec = Math.round(numIn(v.dec, 0, 4000, 0));                 // caída (ms); 0 = natural
    o.rev = !!v.rev;
    if (Array.isArray(v.cut) && v.cut.length === 2 && v.lib) { // trozo de un audio de la biblioteca (chop): [desde, hasta] en segundos
      const f = numIn(v.cut[0], 0, 3600, 0), t = numIn(v.cut[1], 0, 3600, 0);
      if (t > f) o.cut = [Math.round(f * 1000) / 1000, Math.round(t * 1000) / 1000];
    }
    o.choke = Math.round(numIn(v.choke, 0, 4, 0));                // grupo de corte (0 = ninguno)
    o.mode = v.mode === 'vel' ? 'vel' : 'rr';                     // variantes: round-robin o por velocidad
    o.human = Math.round(numIn(v.human, 0, 1, 0) * 100) / 100;    // humanización
    o.alts = (Array.isArray(v.alts) ? v.alts : []).slice(0, 4)
      .filter(a => a && typeof a.name === 'string' && typeof a.id === 'string' && /^[a-z0-9]{1,20}$/.test(a.id))
      .map(a => { const x = { id: a.id, name: a.name.slice(0, 80) }; if (typeof a.lib === 'string' && a.lib.length <= 200) x.lib = a.lib; return x; });
    return o;
  }
  function cleanClip(v) {
    if (!v || typeof v !== 'object' || typeof v.name !== 'string') return null;
    const bpm = Number(v.bpm);
    const o = {
      name: v.name.slice(0, 80),
      start: Math.round(numIn(v.start, 1, MAX_BARS, 1)),   // compás de inicio (1 = el primero)
      bars: Math.round(numIn(v.bars, 1, MAX_BARS, 8)),
      bpm: Number.isFinite(bpm) && bpm >= 40 && bpm <= 300 ? Math.round(bpm * 10) / 10 : 0 // 0 = sin ajuste de tempo
    };
    o.off = Math.round(numIn(v.off, 0, MAX_BARS, 0) * 4) / 4;      // compases del audio que se saltan al empezar
    o.gain = Math.round(numIn(v.gain, 0, 1.5, 1) * 100) / 100;
    if (Array.isArray(v.more)) {
      // copias del mismo audio en otros puntos de la línea de tiempo (cortes y duplicados)
      o.more = v.more.slice(0, 32).map(r => r && typeof r === 'object' ? {
        start: Math.round(numIn(r.start, 1, MAX_BARS, 1)),
        bars: Math.round(numIn(r.bars, 1, MAX_BARS, 1)),
        off: Math.round(numIn(r.off, 0, MAX_BARS, 0) * 4) / 4,
        gain: Math.round(numIn(r.gain, 0, 1.5, 1) * 100) / 100
      } : null).filter(Boolean);
      if (!o.more.length) delete o.more;
    }
    if (typeof v.lib === 'string' && v.lib.length <= 200) o.lib = v.lib;
    o.keep = v.keep !== false; // ajustar al tempo sin cambiar el tono (time-stretch)
    return o;
  }
  /* Regiones de un clip: la principal más las copias. Cada una {start, bars, off, gain}; i = índice (0 = principal). */
  function clipRegions(c) {
    if (!c) return [];
    const out = [{ start: c.start, bars: c.bars, off: c.off || 0, gain: c.gain == null ? 1 : c.gain, i: 0 }];
    (c.more || []).forEach((r, k) => out.push({ start: r.start, bars: r.bars, off: r.off || 0, gain: r.gain == null ? 1 : r.gain, i: k + 1 }));
    return out;
  }
  /* Escribe de vuelta la lista de regiones (la primera pasa a ser la principal). Devuelve el clip nuevo o null si queda vacío. */
  function setClipRegions(c, regs) {
    if (!regs.length) return null;
    const p = regs[0];
    const o = Object.assign({}, c, { start: p.start, bars: p.bars, off: p.off, gain: p.gain });
    if (regs.length > 1) o.more = regs.slice(1).map(r => ({ start: r.start, bars: r.bars, off: r.off, gain: r.gain })); else delete o.more;
    return o;
  }
  function cleanSection(x, i) {
    const layers = {};
    TRACKS.forEach(n => { layers[n] = true; });
    if (Array.isArray(x.layers)) {
      const set = x.layers.map(String);
      // las pistas de percusión libres que la lista no menciona se dejan activas (solo suenan si el patrón tiene golpes)
      const mentionsP = set.some(x => PLANES.includes(x));
      TRACKS.forEach(n => { layers[n] = set.includes(n) || (!mentionsP && PLANES.includes(n)); });
    } else if (x.layers && typeof x.layers === 'object') {
      TRACKS.forEach(n => { layers[n] = x.layers[n] !== false; });
    }
    const name = x.nombre !== undefined ? x.nombre : x.name;
    return {
      name: String(name !== undefined ? name : 'Sección ' + (i + 1)).slice(0, 24),
      bars: Math.round(numIn(x.bars, 1, 64, 8)),
      pattern: patternIndex(x.pattern),
      layers,
      crash: !!x.crash, riser: !!x.riser, fill: !!x.fill
    };
  }

  /* Mezcla un parche (de un generador, de la IA o de un archivo) sobre un estado base,
   * validando y recortando todo. Nunca confía en la forma del parche.
   * Acepta el formato de un solo patrón (tracks.kick = "x...") y el de canción
   * (patterns / bank + sections). */
  function sanitize(patch, base) {
    const s = clone(base || defaultState());
    if (!patch || typeof patch !== 'object') return bind(s);

    const name = patch.nombre !== undefined ? patch.nombre : patch.name;
    if (typeof name === 'string' && name.trim()) s.name = name.trim().slice(0, 60);
    s.bpm = Math.round(numIn(patch.bpm, 60, 200, s.bpm));
    s.swing = Math.round(numIn(patch.swing, 0, 100, s.swing));
    s.root = Math.round(numIn(patch.root, 0, 11, s.root));
    if (Object.prototype.hasOwnProperty.call(SCALES, patch.scale)) s.scale = patch.scale;
    s.slot = Math.round(numIn(patch.slot, 0, LETTERS.length - 1, s.slot));
    if (patch.mode === 'song' || patch.mode === 'loop') s.mode = patch.mode;
    if (typeof patch.repeat === 'boolean') s.repeat = patch.repeat;

    const fx = patch.fx || {};
    ['delay', 'reverb', 'drive', 'sidechain', 'master'].forEach(k => {
      s.fx[k] = numIn(fx[k], 0, 1, s.fx[k]);
    });

    // volumen, mute y parámetros de sonido
    const T = patch.tracks && typeof patch.tracks === 'object' ? patch.tracks : {};
    TRACKS.forEach(n => {
      const dst = s.tracks[n];
      const t = T[n];
      const isObj = t && typeof t === 'object' && !Array.isArray(t);
      if (isObj) {
        dst.vol = numIn(t.vol, 0, 1, dst.vol);
        if (typeof t.mute === 'boolean') dst.mute = t.mute;
      }
      if (isObj && 'sample' in t) dst.sample = DRUMS.includes(n) ? cleanSample(t.sample) : null;
      if (isObj && 'clip' in t) dst.clip = cleanClip(t.clip);
      if (isObj && 'voice' in t) dst.voice = PLANES.includes(n) && VOICES.includes(t.voice) ? t.voice : null;
      const mx = (patch.mixer && typeof patch.mixer[n] === 'object' && patch.mixer[n]) || (isObj ? t : null);
      if (mx) {
        if (mx !== t) dst.vol = numIn(mx.vol, 0, 1, dst.vol);
        if (typeof mx.mute === 'boolean') dst.mute = mx.mute;
        if (typeof mx.solo === 'boolean') dst.solo = mx.solo;
        dst.pan = numIn(mx.pan, -1, 1, dst.pan);
        dst.eqLow = numIn(mx.eqLow, -12, 12, dst.eqLow);
        dst.eqMid = numIn(mx.eqMid, -12, 12, dst.eqMid);
        dst.eqHigh = numIn(mx.eqHigh, -12, 12, dst.eqHigh);
        dst.sendD = numIn(mx.sendD, 0, 1, dst.sendD);
        dst.sendV = numIn(mx.sendV, 0, 1, dst.sendV);
      }
      if (MELODIC.includes(n)) {
        const syn = (patch.synth && typeof patch.synth[n] === 'object' && patch.synth[n]) || (isObj ? t : null);
        if (syn) {
          if (WAVES.includes(syn.wave)) dst.wave = syn.wave;
          dst.cutoff = numIn(syn.cutoff, 60, 9000, dst.cutoff);
          dst.res = numIn(syn.res, 0, 20, dst.res);
          dst.decay = numIn(syn.decay, 0.04, 1, dst.decay);
          dst.octave = Math.round(numIn(syn.octave, -3, 1, dst.octave));
          dst.vol = numIn(syn.vol, 0, 1, dst.vol);
        }
      }
    });

    // patrones
    if (patch.patterns && typeof patch.patterns === 'object') {
      LETTERS.forEach((L, i) => { if (patch.patterns[L]) s.bank[i] = parsePattern(patch.patterns[L], s.bank[i]); });
    } else if (Array.isArray(patch.bank)) {
      patch.bank.slice(0, LETTERS.length).forEach((p, i) => { if (p) s.bank[i] = parsePattern(p, s.bank[i]); });
    } else {
      s.bank[s.slot] = parsePattern(patch.tracks, s.bank[s.slot]); // formato de un solo patrón
    }

    // secciones de la canción
    const src = Array.isArray(patch.sections) ? patch.sections
      : (patch.song && Array.isArray(patch.song.sections) ? patch.song.sections : null);
    if (src) {
      const list = [];
      let total = 0;
      for (const x of src.slice(0, MAX_SECTIONS)) {
        if (!x || typeof x !== 'object') continue;
        const sec = cleanSection(x, list.length);
        if (total + sec.bars > MAX_BARS) sec.bars = MAX_BARS - total;
        if (sec.bars < 1) break;
        total += sec.bars;
        list.push(sec);
      }
      s.song.sections = list;
      if (list.length && patch.mode !== 'loop') s.mode = 'song';
    }
    return bind(s);
  }

  function cloneState(s) { return sanitize(serialize(s), defaultState()); }

  const songBars = s => s.song.sections.reduce((a, x) => a + x.bars, 0);
  const songSeconds = s => songBars(s) * 16 * (60 / s.bpm / 4);

  /* Formato compacto (cadenas de 16 caracteres) para hablar con la IA. */
  function mixerCompact(s) {
    const o = {};
    TRACKS.forEach(n => {
      const t = s.tracks[n], r = v => +v.toFixed(2);
      o[n] = { vol: r(t.vol), pan: r(t.pan), eqLow: r(t.eqLow), eqMid: r(t.eqMid), eqHigh: r(t.eqHigh), sendD: r(t.sendD), sendV: r(t.sendV), mute: t.mute, solo: t.solo };
    });
    return o;
  }
  function toCompact(s) {
    const str = a => a.map(v => (v ? 'x' : '.')).join('');
    const nstr = a => a.map(v => (v == null ? '.' : String(v))).join('');
    const lanes = PLANES.filter(n => s.tracks[n].sample);
    const pat = p => {
      const o = {
        kick: str(p.kick), clap: str(p.clap), hat: str(p.hat), ohat: str(p.ohat), perc: str(p.perc),
        bass: nstr(p.bass), lead: nstr(p.lead)
      };
      lanes.forEach(n => { o[n] = str(p[n]); });
      const roll = {};
      MELODIC.forEach(n => { if (p.roll && p.roll[n].length) roll[n] = p.roll[n].map(x => [x.s, x.l, x.m, x.v]); });
      if (Object.keys(roll).length) o.roll = roll;
      return o;
    };
    const syn = tr => ({
      wave: tr.wave, cutoff: Math.round(tr.cutoff), res: +tr.res.toFixed(1),
      decay: +tr.decay.toFixed(2), octave: tr.octave
    });
    const patterns = {};
    LETTERS.forEach((L, i) => { patterns[L] = pat(s.bank[i]); });
    return {
      nombre: s.name, bpm: s.bpm, swing: s.swing, root: s.root, scale: s.scale,
      fx: {
        delay: +s.fx.delay.toFixed(2), reverb: +s.fx.reverb.toFixed(2),
        drive: +s.fx.drive.toFixed(2), sidechain: +s.fx.sidechain.toFixed(2)
      },
      synth: { bass: syn(s.tracks.bass), lead: syn(s.tracks.lead) },
      mixer: mixerCompact(s),
      muestras: lanes.reduce((o, n) => { o[n] = s.tracks[n].sample.name; return o; }, {}),
      patterns,
      sections: s.song.sections.map(x => ({
        nombre: x.name, bars: x.bars, pattern: LETTERS[x.pattern],
        layers: TRACKS.filter(n => x.layers[n]), crash: x.crash, riser: x.riser, fill: x.fill
      }))
    };
  }

  /* ---------- bloques para los generadores ---------- */
  const mk = idx => { const a = blankDrum(); idx.forEach(i => { a[i] = 1; }); return a; };

  // Ritmo euclidiano: k golpes repartidos en n pasos, rotado r pasos.
  function euclid(k, n, r) {
    const a = [];
    for (let i = 0; i < n; i++) a.push((i * k) % n < k ? 1 : 0);
    const out = new Array(n).fill(0);
    for (let i = 0; i < n; i++) out[(i + (r || 0)) % n] = a[i];
    return out;
  }
  function rndHats(pEven, pOdd) {
    const a = blankDrum();
    for (let i = 0; i < STEPS; i++) a[i] = chance(i % 2 ? pOdd : pEven) ? 1 : 0;
    return a;
  }
  function bassRolling(skip, density) {
    const a = blankNotes();
    for (let i = 0; i < STEPS; i++) {
      if (skip.includes(i)) continue;
      if (chance(density)) a[i] = wchoice([[0, 6], [7, 1.2], [3, 1], [2, 0.8], [5, 0.6]]);
    }
    return a;
  }
  function notesAt(idx, pool) {
    const a = blankNotes();
    idx.forEach(i => { a[i] = wchoice(pool); });
    return a;
  }
  function arp(pattern, restProb) {
    const a = blankNotes();
    for (let i = 0; i < STEPS; i++) if (!chance(restProb)) a[i] = pattern[i % pattern.length];
    return a;
  }
  function acidLine(density) {
    const a = blankNotes();
    let prev = 0;
    for (let i = 0; i < STEPS; i++) {
      if (!chance(density)) continue;
      prev = chance(0.3) ? prev : wchoice([[0, 5], [3, 2], [5, 1.5], [7, 2], [2, 1], [4, 1.2], [6, 0.6]]);
      a[i] = prev;
    }
    return a;
  }

  /* ---------- estilos (cada uno genera un patrón base) ---------- */
  const STYLES = {
    cumbia: {
      label: 'Cumbia',
      make() {
        return {
          name: 'Cumbia electrónica', bpm: int(88, 100), swing: int(0, 8), scale: pick(['pentamenor', 'menor']),
          fx: { delay: between(0.2, 0.35), reverb: between(0.2, 0.35), drive: between(0.1, 0.25), sidechain: between(0.3, 0.5) },
          tracks: {
            // sin muestras: el bombo hace de tambora, el hi-hat de guacharaca (chi-ki-chi) y la percusión de llamador a contratiempo
            kick: mk(pick([[0, 8], [0, 7, 8], [0, 8, 15]])), clap: mk([]), hat: mk([0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]), ohat: mk([]), perc: mk([2, 6, 10, 14]),
            // p1 llamador, p2 tambor alegre, p3 tambora, p4 guache/maracas (se oyen cuando asignas muestras)
            p1: mk([2, 6, 10, 14]), p2: mk(pickN([0, 3, 6, 8, 10, 11, 14], 5)), p3: mk([0, 7, 8, 15]),
            p4: mk([0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]),
            bass: { notes: notesAt([0, 6, 8, 14], [[0, 6], [4, 2], [2, 1]]), wave: 'sine', cutoff: int(500, 900), res: between(1, 3), decay: between(0.18, 0.3), octave: -2 },
            lead: { notes: notesAt(pickN([2, 4, 6, 10, 12, 14], 4), [[4, 3], [2, 2], [0, 2], [7, 1]]), wave: 'triangle', cutoff: int(2200, 3600), res: between(1, 3), decay: between(0.12, 0.22), octave: -1 }
          }
        };
      }
    },
    champeta: {
      label: 'Champeta',
      make() {
        return {
          name: 'Champeta electrónica', bpm: int(98, 108), swing: int(0, 8), scale: pick(['pentamenor', 'dorica']),
          fx: { delay: between(0.2, 0.35), reverb: between(0.15, 0.3), drive: between(0.2, 0.4), sidechain: between(0.35, 0.55) },
          tracks: {
            kick: mk([0, 4, 8, 12]), clap: mk([3, 6, 11, 14]), hat: rndHats(0.3, 0.55), ohat: mk([2, 10]), perc: mk([]),
            p1: mk([4, 12]), p2: mk(pickN([1, 3, 6, 9, 11, 14], 4)), p3: mk([0, 8]),
            p4: mk([0, 2, 4, 6, 8, 10, 12, 14]),
            bass: { notes: notesAt([0, 3, 6, 8, 11, 14], [[0, 6], [3, 2], [4, 1]]), wave: 'sawtooth', cutoff: int(450, 800), res: between(2, 5), decay: between(0.12, 0.2), octave: -2 },
            lead: { notes: notesAt(pickN([2, 5, 7, 10, 13, 15], 4), [[4, 3], [2, 2], [0, 1], [7, 1]]), wave: 'sawtooth', cutoff: int(1800, 3000), res: between(2, 4), decay: between(0.1, 0.16), octave: -1 }
          }
        };
      }
    },
    techno: {
      label: 'Techno',
      make() {
        const bass = chance(0.6) ? bassRolling([0, 4, 8, 12], 0.85)
          : notesAt([2, 6, 10, 14], [[0, 6], [3, 1], [7, 1]]);
        return {
          name: 'Techno', bpm: int(128, 138), swing: int(0, 10), scale: pick(['menor', 'frigia']),
          fx: { delay: between(0.2, 0.4), reverb: between(0.15, 0.3), drive: between(0.3, 0.5), sidechain: between(0.45, 0.65) },
          tracks: {
            kick: mk([0, 4, 8, 12]), clap: mk([4, 12]), hat: rndHats(0.5, 0.6),
            ohat: mk([2, 6, 10, 14]), perc: euclid(int(3, 5), 16, int(0, 3)),
            bass: { notes: bass, wave: 'sawtooth', cutoff: int(350, 900), res: between(4, 9), decay: between(0.12, 0.2), octave: -2 },
            lead: { notes: notesAt(pickN([3, 6, 7, 10, 11, 14], 3), [[4, 3], [7, 2], [2, 2], [0, 1]]), wave: 'square', cutoff: int(1800, 3200), res: between(2, 5), decay: between(0.1, 0.18), octave: -1 }
          }
        };
      }
    },
    house: {
      label: 'House',
      make() {
        const groove = pick([[0, 3, 6, 10], [2, 6, 10, 14], [0, 3, 8, 11], [1, 4, 7, 10, 13]]);
        return {
          name: 'House', bpm: int(120, 126), swing: int(20, 38), scale: pick(['dorica', 'menor', 'mayor']),
          fx: { delay: between(0.2, 0.35), reverb: between(0.2, 0.35), drive: between(0.1, 0.25), sidechain: between(0.5, 0.7) },
          tracks: {
            kick: mk([0, 4, 8, 12]), clap: mk([4, 12]), hat: rndHats(0.15, 0.7),
            ohat: mk([2, 6, 10, 14]), perc: euclid(5, 16, int(0, 2)),
            bass: { notes: notesAt(groove, [[0, 5], [3, 1.5], [4, 1.5], [7, 1]]), wave: 'sawtooth', cutoff: int(500, 1000), res: between(2, 5), decay: between(0.16, 0.26), octave: -2 },
            lead: { notes: notesAt(pickN([0, 3, 6, 9, 10, 13], 4), [[2, 3], [4, 3], [0, 2], [6, 1]]), wave: 'sawtooth', cutoff: int(1600, 2800), res: between(1, 3), decay: between(0.14, 0.24), octave: -1 }
          }
        };
      }
    },
    trance: {
      label: 'Trance',
      make() {
        const pat = pick([[0, 2, 4, 7, 4, 2], [0, 4, 7, 4], [0, 2, 4, 2, 7, 4, 2, 0]]);
        return {
          name: 'Trance', bpm: int(136, 142), swing: 0, scale: pick(['menor', 'armonica']),
          fx: { delay: between(0.35, 0.55), reverb: between(0.35, 0.5), drive: between(0.15, 0.3), sidechain: between(0.6, 0.8) },
          tracks: {
            kick: mk([0, 4, 8, 12]), clap: mk([4, 12]), hat: rndHats(0.1, 0.35),
            ohat: mk([2, 6, 10, 14]), perc: mk([]),
            bass: { notes: notesAt([2, 6, 10, 14], [[0, 7], [2, 1], [7, 1]]), wave: 'sawtooth', cutoff: int(500, 900), res: between(2, 4), decay: between(0.14, 0.2), octave: -2 },
            lead: { notes: arp(pat, 0.12), wave: 'sawtooth', cutoff: int(3000, 5000), res: between(1, 3), decay: between(0.12, 0.2), octave: -1 }
          }
        };
      }
    },
    acid: {
      label: 'Acid',
      make() {
        return {
          name: 'Acid', bpm: int(122, 132), swing: int(8, 22), scale: pick(['menor', 'frigia', 'pentamenor']),
          fx: { delay: between(0.3, 0.5), reverb: between(0.1, 0.2), drive: between(0.45, 0.7), sidechain: between(0.35, 0.55) },
          tracks: {
            kick: mk([0, 4, 8, 12]), clap: mk([4, 12]), hat: rndHats(0.2, 0.5),
            ohat: mk([2, 6, 10, 14]), perc: euclid(int(3, 5), 16, int(0, 3)),
            bass: { notes: acidLine(between(0.7, 0.9)), wave: 'sawtooth', cutoff: int(250, 600), res: between(11, 17), decay: between(0.18, 0.3), octave: -2 },
            lead: { notes: blankNotes(), wave: 'square', cutoff: 2200, res: 3, decay: 0.15, octave: -1 }
          }
        };
      }
    },
    electro: {
      label: 'Electro',
      make() {
        return {
          name: 'Electro', bpm: int(118, 128), swing: int(0, 12), scale: pick(['frigia', 'menor']),
          fx: { delay: between(0.25, 0.4), reverb: between(0.15, 0.3), drive: between(0.25, 0.45), sidechain: between(0.3, 0.5) },
          tracks: {
            kick: mk(pick([[0, 3, 6, 10], [0, 3, 7, 10, 14], [0, 6, 10, 11]])), clap: mk([4, 12]),
            hat: rndHats(0.7, 0.3), ohat: mk(pick([[], [14], [6, 14]])), perc: euclid(7, 16, int(0, 2)),
            bass: { notes: notesAt(pickN([0, 3, 6, 7, 10, 11, 14], 5), [[0, 5], [3, 1.5], [5, 1.5], [7, 1]]), wave: 'sawtooth', cutoff: int(450, 900), res: between(4, 8), decay: between(0.14, 0.22), octave: -2 },
            lead: { notes: arp(pick([[0, 4, 7, 4], [0, 2, 3, 7], [7, 5, 4, 2]]), 0.3), wave: 'square', cutoff: int(2000, 3500), res: between(2, 5), decay: between(0.1, 0.16), octave: -1 }
          }
        };
      }
    },
    dnb: {
      label: 'Drum & Bass',
      make() {
        return {
          name: 'Drum & Bass', bpm: int(170, 176), swing: 0, scale: pick(['menor', 'dorica']),
          fx: { delay: between(0.15, 0.3), reverb: between(0.2, 0.35), drive: between(0.25, 0.4), sidechain: between(0.2, 0.4) },
          tracks: {
            kick: mk(pick([[0, 10], [0, 10, 11], [0, 7, 10]])), clap: mk([4, 12]),
            hat: mk([0, 2, 4, 6, 8, 10, 12, 14]), ohat: mk(pick([[], [6], [14]])), perc: euclid(int(3, 5), 16, int(0, 4)),
            bass: { notes: notesAt([0, 3, 10], [[0, 5], [3, 2], [5, 1], [7, 1]]), wave: 'sawtooth', cutoff: int(350, 700), res: between(3, 7), decay: between(0.3, 0.5), octave: -2 },
            lead: { notes: notesAt([6, 14], [[4, 2], [7, 2], [2, 1]]), wave: 'triangle', cutoff: 2400, res: 2, decay: 0.3, octave: -1 }
          }
        };
      }
    },
    ambient: {
      label: 'Ambient',
      make() {
        return {
          name: 'Ambient', bpm: int(80, 96), swing: int(0, 15), scale: pick(['pentamenor', 'dorica', 'mayor']),
          fx: { delay: between(0.5, 0.7), reverb: between(0.6, 0.85), drive: 0, sidechain: 0.1 },
          tracks: {
            kick: mk(pick([[0], [0, 10], []])), clap: mk([]), hat: euclid(3, 16, int(0, 5)),
            ohat: mk([]), perc: euclid(2, 16, int(0, 7)),
            bass: { notes: notesAt([0, 8], [[0, 6], [2, 1], [4, 1]]), wave: 'sine', cutoff: 500, res: 1, decay: 0.8, octave: -2 },
            lead: { notes: notesAt(pickN([0, 3, 6, 8, 10, 13], 5), [[0, 2], [2, 2], [4, 2], [5, 1], [7, 2]]), wave: 'triangle', cutoff: between(1500, 3000), res: 1, decay: 0.7, octave: 0 }
          }
        };
      }
    }
  };
  const STYLE_LIST = Object.keys(STYLES).map(k => ({ key: k, label: STYLES[k].label }));

  /* ---------- de un patrón base a una canción ---------- */
  function breakPattern(A) { // B: sin bombo ni clap, protagonizan bajo y lead
    const B = clonePattern(A);
    B.kick = blankDrum();
    B.clap = blankDrum();
    B.hat = mk([2, 6, 10, 14]);
    B.ohat = blankDrum();
    B.bass = notesAt([0, 8], [[0, 6], [3, 1], [4, 1]]);
    B.lead = A.lead.some(v => v != null)
      ? A.lead.map((v, i) => (v != null ? v : (chance(0.18) ? pick([0, 2, 4, 7]) : null)))
      : arp(pick([[0, 4, 7, 4], [4, 2, 0, 2]]), 0.45);
    return B;
  }
  function dropPattern(A) { // C: más denso que A
    const C = clonePattern(A);
    C.hat = A.hat.map((v, i) => (v || (chance(i % 2 ? 0.5 : 0.25) ? 1 : 0)));
    C.perc = A.perc.map(v => (v || (chance(0.12) ? 1 : 0)));
    C.bass = A.bass.map(v => (v != null ? v : (chance(0.18) ? 0 : null)));
    C.lead = A.lead.some(v => v != null)
      ? A.lead.map(v => (v != null ? v : (chance(0.2) ? pick([0, 2, 4, 7]) : null)))
      : notesAt(pickN([2, 6, 10, 14], 3), [[4, 2], [7, 2], [2, 1]]);
    return C;
  }
  function introPattern(A) { // D: intro/outro, solo la base rítmica
    const D = blankPattern();
    D.kick = A.kick.slice();
    D.hat = mk([2, 6, 10, 14]);
    D.perc = A.perc.slice();
    return D;
  }

  const sec = (name, bars, pattern, layers, flags) => Object.assign(
    { name, bars, pattern, layers: layers.concat(PLANES.filter(p => !layers.includes(p))) }, flags || {});

  function sectionsFor(style) {
    const ALL = TRACKS.slice();
    const k = style === 'dnb' ? 2 : 1;
    if (style === 'ambient') {
      return [
        sec('Intro', 8, 'B', ['bass', 'lead']),
        sec('Desarrollo', 16, 'A', ALL),
        sec('Clímax', 16, 'C', ALL, { crash: true }),
        sec('Calma', 8, 'B', ['bass', 'lead', 'perc'], { riser: true }),
        sec('Final', 16, 'D', ['bass', 'lead', 'hat'])
      ];
    }
    return [
      sec('Intro', 8 * k, 'D', ['kick', 'hat', 'perc']),
      sec('Build', 8 * k, 'A', ['kick', 'clap', 'hat', 'ohat', 'bass'], { riser: true, fill: true }),
      sec('Drop', 16 * k, 'C', ALL, { crash: true }),
      sec('Breakdown', 8 * k, 'B', ['bass', 'lead', 'hat', 'perc'], { riser: true }),
      sec('Build 2', 8 * k, 'A', ALL, { riser: true, fill: true }),
      sec('Drop 2', 16 * k, 'C', ALL, { crash: true }),
      sec('Outro', 8 * k, 'D', ['kick', 'hat', 'perc'])
    ];
  }

  function songFromPatch(styleKey, patch, base) {
    const A = parsePattern(patch.tracks, blankPattern());
    const p2 = Object.assign({}, patch, {
      patterns: { A, B: breakPattern(A), C: dropPattern(A), D: introPattern(A) },
      sections: sectionsFor(styleKey),
      mode: 'song'
    });
    const s = sanitize(p2, base);
    s.slot = 0;
    return bind(s);
  }

  /* kind: 'song' (canción completa) o 'pattern' (solo el patrón en edición) */
  function generate(styleKey, base, kind) {
    const key = STYLES[styleKey] ? styleKey : 'techno';
    const patch = STYLES[key].make();
    return kind === 'song' ? songFromPatch(key, patch, base) : sanitize(patch, base);
  }
  /* Como generate, pero deja que `mutate(patch)` cambie el patrón del estilo antes de construir la canción. */
  function generateWith(styleKey, mutate, base, kind) {
    const key = STYLES[styleKey] ? styleKey : 'techno';
    const patch = STYLES[key].make();
    if (mutate) mutate(patch);
    return kind === 'song' ? songFromPatch(key, patch, base) : sanitize(patch, base);
  }
  function randomStyleKey() { return pick(Object.keys(STYLES)); }

  /* ---------- "IA" local: interpreta palabras clave sin necesitar API ---------- */
  const KEYWORDS = [
    ['dnb', /drum ?(and|&|n|'n) ?bass|\bdnb\b|jungle|liquid/],
    ['ambient', /ambient|ambiental|chill|downtempo|relaj|calma|atmosf|meditaci/],
    ['acid', /acid|303|ácido|acido/],
    ['trance', /trance|uplifting|épic|epic/],
    ['house', /house|disco|funk|deep/],
    ['electro', /electro|breakbeat|breaks|synthwave|retro|80s|ochenta/],
    ['cumbia', /cumbia|gaita|tambora|llamador|tambor alegre|bullerengue|vallenat|colombia|caribe/],
    ['champeta', /champeta|picó|pico\b|cartagena|palenque/],
    ['techno', /techno|tecno|industrial|hipn|minimal|oscur|dark|rave/]
  ];
  const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

  function localGenerate(text, base, kind) {
    const t = String(text || '').toLowerCase();
    let style = null;
    for (const [k, re] of KEYWORDS) { if (re.test(t)) { style = k; break; } }
    if (!style) style = randomStyleKey();
    const patch = STYLES[style].make();

    const mb = t.match(/(\d{2,3})\s*bpm/) || t.match(/\b(\d{2,3})\b/);
    if (mb && +mb[1] >= 60 && +mb[1] <= 200) patch.bpm = +mb[1];

    const mk2 = t.match(/\b(do|re|mi|fa|sol|la|si|[a-g])\s*(#|♯|b|♭|sostenido|bemol)?\s*(menor|mayor|minor|major)\b/);
    if (mk2) {
      let pc = PC[mk2[1]];
      if (mk2[2]) pc += /^(#|♯|sostenido)$/.test(mk2[2]) ? 1 : -1;
      patch.root = (pc + 12) % 12;
      patch.scale = /mayor|major/.test(mk2[3]) ? 'mayor' : 'menor';
    }

    const mods = [];
    const tweak = (re, label, fn) => { if (re.test(t)) { fn(); mods.push(label); } };
    tweak(/oscur|dark|sombr|siniestr/, 'oscuro', () => {
      if (!mk2) patch.scale = 'frigia';
      patch.tracks.bass.cutoff *= 0.7;
      if (patch.tracks.lead) patch.tracks.lead.cutoff *= 0.7;
    });
    tweak(/brillant|alegre|feliz|bright|happy|luminos/, 'brillante', () => {
      if (!mk2) patch.scale = pick(['mayor', 'dorica']);
      if (patch.tracks.lead) patch.tracks.lead.cutoff = Math.min(8000, patch.tracks.lead.cutoff * 1.5);
    });
    tweak(/duro|agresiv|hard|fuerte|distors/, 'duro', () => {
      patch.fx.drive = Math.min(1, (patch.fx.drive || 0.3) + 0.3);
      patch.bpm = Math.min(200, patch.bpm + 4);
    });
    tweak(/profund|deep|espacial|eco|reverb|amplio/, 'espacial', () => {
      patch.fx.reverb = Math.min(1, (patch.fx.reverb || 0.2) + 0.25);
      patch.fx.delay = Math.min(1, (patch.fx.delay || 0.2) + 0.15);
    });
    tweak(/r[aá]pid|veloz|fast|energ/, 'rápido', () => { patch.bpm = Math.min(200, patch.bpm + 8); });
    tweak(/lent|slow|pausad/, 'lento', () => { patch.bpm = Math.max(60, patch.bpm - 10); });

    patch.name = STYLES[style].label + (mods.length ? ' · ' + mods.join(', ') : '');
    const state = kind === 'song' ? songFromPatch(style, patch, base) : sanitize(patch, base);
    return { state, style: STYLES[style].label };
  }

  /* ---------- mezcla local por palabras clave (sin API) ---------- */
  function localMix(text, base) {
    const t = String(text || '').toLowerCase();
    const s = cloneState(base);
    const T = s.tracks, notes = [];
    const nudge = (n, k, d, lo, hi) => { T[n][k] = clamp(T[n][k] + d, lo, hi); };
    const rule = (re, label, fn) => { if (re.test(t)) { fn(); notes.push(label); } };
    rule(/grave|bajo|sub|pesad|graves|punch|pegada/, 'más graves', () => { nudge('bass', 'eqLow', 3, -12, 12); nudge('kick', 'eqLow', 2, -12, 12); nudge('bass', 'vol', 0.05, 0, 1); });
    rule(/brillo|brillant|agudo|aire|claridad|bright/, 'más brillo', () => { nudge('hat', 'eqHigh', 3, -12, 12); nudge('ohat', 'eqHigh', 3, -12, 12); nudge('lead', 'eqHigh', 2, -12, 12); });
    rule(/espacio|espacial|ampli|reverb|atmosf|profund/, 'más espacio', () => { nudge('lead', 'sendV', 0.25, 0, 1); nudge('clap', 'sendV', 0.2, 0, 1); nudge('perc', 'sendV', 0.15, 0, 1); s.fx.reverb = clamp(s.fx.reverb + 0.1, 0, 1); });
    rule(/ancho|stereo|estéreo|abierto/, 'más ancho', () => { nudge('hat', 'pan', 0.25, -1, 1); nudge('ohat', 'pan', -0.25, -1, 1); nudge('perc', 'pan', 0.2, -1, 1); nudge('lead', 'pan', -0.15, -1, 1); });
    rule(/limpi|barro|embarr|claro|defin/, 'más limpio', () => { nudge('bass', 'eqMid', -3, -12, 12); nudge('lead', 'eqLow', -4, -12, 12); nudge('kick', 'eqMid', -2, -12, 12); });
    rule(/seco|menos (reverb|eco|delay)|directo/, 'más seco', () => { TRACKS.forEach(n => { T[n].sendV *= 0.5; T[n].sendD *= 0.5; }); s.fx.reverb *= 0.6; s.fx.delay *= 0.6; });
    rule(/agresiv|duro|sucio|distors|potente|fuerte/, 'más agresivo', () => { s.fx.drive = clamp(s.fx.drive + 0.2, 0, 1); nudge('lead', 'eqMid', 2, -12, 12); nudge('clap', 'vol', 0.08, 0, 1); });
    rule(/suave|calid|c[aá]lid|oscur|dark/, 'más cálido', () => { nudge('hat', 'eqHigh', -3, -12, 12); nudge('lead', 'eqHigh', -3, -12, 12); nudge('bass', 'eqLow', 1, -12, 12); });
    rule(/bombo|kick/, 'más bombo', () => nudge('kick', 'vol', 0.08, 0, 1));
    if (!notes.length) notes.push('sin cambios: prueba con "más graves", "más brillo", "más espacio", "más ancho", "más limpio"');
    return { state: bind(s), notes };
  }

  /* ---------- variaciones y edición ---------- */
  function mutate(state, amount) {
    const a = amount == null ? 0.15 : amount;
    const s = cloneState(state);
    const P = s.bank[s.slot];
    ['hat', 'ohat', 'perc'].forEach(n => {
      P[n] = P[n].map(v => (chance(a * 0.6) ? 1 - v : v));
    });
    P.clap = P.clap.map((v, i) => (!v && i % 2 === 1 && chance(a * 0.12) ? 1 : v));
    MELODIC.forEach(n => {
      P[n] = P[n].map(v => {
        if (!chance(a)) return v;
        if (v === null) return chance(0.5) ? pick([0, 2, 4, 7]) : null;
        return chance(0.35) ? null : clamp(v + pick([-2, -1, 1, 2]), 0, ROWS - 1);
      });
    });
    s.name = (state.name || 'Patrón').replace(/ ·? ?var\.$/, '') + ' · var.';
    return bind(s);
  }
  function clearSlot(state) {
    const s = cloneState(state);
    s.bank[s.slot] = blankPattern();
    return bind(s);
  }
  function copySlot(state, to) {
    const s = cloneState(state);
    if (to !== s.slot && to >= 0 && to < LETTERS.length) s.bank[to] = clonePattern(s.bank[s.slot]);
    return bind(s);
  }

  Object.assign(MF, {
    STEPS, ROWS, MAX_BARS, MAX_SECTIONS, LETTERS, NOTE_NAMES, SCALES, DRUMS, PLANES, MELODIC, TRACKS, LABELS,
    WAVES, WAVE_LABELS, VOICES, VOICE_LABELS, STYLE_LIST, generateWith, clamp, scaleSemis, midiOf, noteName, defaultState, blankPattern,
    isEmptyPattern, cleanRoll, clipRegions, setClipRegions, rollFromGrid, bind, serialize, sanitize, cloneState, songBars, songSeconds, toCompact,
    generate, randomStyleKey, localGenerate, localMix, mutate, clearSlot, copySlot, clone
  });
})(window.MF = window.MF || {});
