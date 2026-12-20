/* Music Factory — teoría musical, generadores de patrones y validación.
 * Todo el estado de la consola vive en un objeto plano (ver defaultState). */
(function (MF) {
  'use strict';

  const STEPS = 16;
  const ROWS = 8; // filas del piano roll: grados 0..7 de la escala

  const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

  const SCALES = {
    menor: { label: 'Menor natural', iv: [0, 2, 3, 5, 7, 8, 10] },
    mayor: { label: 'Mayor', iv: [0, 2, 4, 5, 7, 9, 11] },
    dorica: { label: 'Dórica', iv: [0, 2, 3, 5, 7, 9, 10] },
    frigia: { label: 'Frigia', iv: [0, 1, 3, 5, 7, 8, 10] },
    armonica: { label: 'Menor armónica', iv: [0, 2, 3, 5, 7, 8, 11] },
    pentamenor: { label: 'Pentatónica menor', iv: [0, 3, 5, 7, 10] }
  };

  const DRUMS = ['kick', 'clap', 'hat', 'ohat', 'perc'];
  const MELODIC = ['bass', 'lead'];
  const TRACKS = DRUMS.concat(MELODIC);
  const LABELS = {
    kick: 'Bombo', clap: 'Clap', hat: 'Hi-hat', ohat: 'Hi-hat abierto',
    perc: 'Percusión', bass: 'Bajo', lead: 'Lead'
  };
  const WAVES = ['sawtooth', 'square', 'triangle', 'sine'];
  const WAVE_LABELS = { sawtooth: 'Sierra', square: 'Cuadrada', triangle: 'Triángulo', sine: 'Seno' };

  /* ---------- utilidades ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const chance = p => Math.random() < p;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const between = (a, b) => a + Math.random() * (b - a);
  const int = (a, b) => Math.floor(between(a, b + 1));
  const clone = o => JSON.parse(JSON.stringify(o));
  const blankDrum = () => new Array(STEPS).fill(0);
  const blankNotes = () => new Array(STEPS).fill(null);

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

  /* ---------- estado ---------- */
  function defaultState() {
    return {
      name: 'Patrón vacío',
      bpm: 128, swing: 0, root: 9, scale: 'menor',
      fx: { delay: 0.25, reverb: 0.2, drive: 0.2, sidechain: 0.5, master: 0.8 },
      tracks: {
        kick: { steps: blankDrum(), vol: 0.95, mute: false },
        clap: { steps: blankDrum(), vol: 0.75, mute: false },
        hat: { steps: blankDrum(), vol: 0.6, mute: false },
        ohat: { steps: blankDrum(), vol: 0.55, mute: false },
        perc: { steps: blankDrum(), vol: 0.6, mute: false },
        bass: { notes: blankNotes(), vol: 0.85, mute: false, wave: 'sawtooth', cutoff: 700, res: 6, decay: 0.22, octave: -2 },
        lead: { notes: blankNotes(), vol: 0.6, mute: false, wave: 'square', cutoff: 2600, res: 3, decay: 0.18, octave: -1 }
      }
    };
  }

  /* Convierte "x...x..." / [1,0,..] en un arreglo de 16 pasos 0/1. */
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
  /* Convierte "0..3..." / [0,null,3,..] en 16 pasos de grado (0-7) o null. */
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

  /* Mezcla un parche (de un generador, de la IA o de un archivo) sobre un estado base,
   * validando y recortando todo. Nunca confía en la forma del parche. */
  function sanitize(patch, base) {
    const s = clone(base || defaultState());
    if (!patch || typeof patch !== 'object') return s;
    const num = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? clamp(v, a, b) : d; };

    const name = patch.nombre !== undefined ? patch.nombre : patch.name;
    if (typeof name === 'string' && name.trim()) s.name = name.trim().slice(0, 60);
    s.bpm = Math.round(num(patch.bpm, 60, 200, s.bpm));
    s.swing = Math.round(num(patch.swing, 0, 100, s.swing));
    s.root = Math.round(num(patch.root, 0, 11, s.root));
    if (Object.prototype.hasOwnProperty.call(SCALES, patch.scale)) s.scale = patch.scale;

    const fx = patch.fx || {};
    ['delay', 'reverb', 'drive', 'sidechain', 'master'].forEach(k => {
      s.fx[k] = num(fx[k], 0, 1, s.fx[k]);
    });

    const T = patch.tracks || {};
    DRUMS.forEach(n => {
      const t = T[n];
      if (t === undefined || t === null) return;
      const arr = (typeof t === 'object' && !Array.isArray(t)) ? t.steps : t;
      if (arr !== undefined) s.tracks[n].steps = toSteps(arr);
      if (t && typeof t === 'object' && !Array.isArray(t)) {
        s.tracks[n].vol = num(t.vol, 0, 1, s.tracks[n].vol);
        if (typeof t.mute === 'boolean') s.tracks[n].mute = t.mute;
      }
    });
    MELODIC.forEach(n => {
      const t = T[n];
      if (t === undefined || t === null) return;
      const dst = s.tracks[n];
      const arr = (typeof t === 'object' && !Array.isArray(t)) ? t.notes : t;
      if (arr !== undefined) dst.notes = toNotes(arr);
      if (t && typeof t === 'object' && !Array.isArray(t)) {
        if (WAVES.includes(t.wave)) dst.wave = t.wave;
        dst.cutoff = num(t.cutoff, 60, 9000, dst.cutoff);
        dst.res = num(t.res, 0, 20, dst.res);
        dst.decay = num(t.decay, 0.04, 1, dst.decay);
        dst.octave = Math.round(num(t.octave, -3, 1, dst.octave));
        dst.vol = num(t.vol, 0, 1, dst.vol);
        if (typeof t.mute === 'boolean') dst.mute = t.mute;
      }
    });
    return s;
  }

  /* Formato compacto (cadenas de 16 caracteres) para hablar con la IA. */
  function toCompact(s) {
    const str = a => a.map(v => (v ? 'x' : '.')).join('');
    const nstr = a => a.map(v => (v == null ? '.' : String(v))).join('');
    const syn = tr => ({
      notes: nstr(tr.notes), wave: tr.wave, cutoff: Math.round(tr.cutoff),
      res: +tr.res.toFixed(1), decay: +tr.decay.toFixed(2), octave: tr.octave
    });
    const t = s.tracks;
    return {
      nombre: s.name, bpm: s.bpm, swing: s.swing, root: s.root, scale: s.scale,
      fx: {
        delay: +s.fx.delay.toFixed(2), reverb: +s.fx.reverb.toFixed(2),
        drive: +s.fx.drive.toFixed(2), sidechain: +s.fx.sidechain.toFixed(2)
      },
      tracks: {
        kick: str(t.kick.steps), clap: str(t.clap.steps), hat: str(t.hat.steps),
        ohat: str(t.ohat.steps), perc: str(t.perc.steps),
        bass: syn(t.bass), lead: syn(t.lead)
      }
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

  /* ---------- estilos ---------- */
  const STYLES = {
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

  function generate(styleKey, base) {
    const st = STYLES[styleKey] || STYLES.techno;
    return sanitize(st.make(), base);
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
    ['techno', /techno|tecno|industrial|hipn|minimal|oscur|dark|rave/]
  ];
  const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

  function localGenerate(text, base) {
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
    return { state: sanitize(patch, base), style: STYLES[style].label };
  }

  /* ---------- variaciones ---------- */
  function mutate(state, amount) {
    const a = amount == null ? 0.15 : amount;
    const s = clone(state);
    ['hat', 'ohat', 'perc'].forEach(n => {
      s.tracks[n].steps = s.tracks[n].steps.map(v => (chance(a * 0.6) ? 1 - v : v));
    });
    s.tracks.clap.steps = s.tracks.clap.steps.map((v, i) => (!v && i % 2 === 1 && chance(a * 0.12) ? 1 : v));
    MELODIC.forEach(n => {
      s.tracks[n].notes = s.tracks[n].notes.map(v => {
        if (!chance(a)) return v;
        if (v === null) return chance(0.5) ? pick([0, 2, 4, 7]) : null;
        return chance(0.35) ? null : clamp(v + pick([-2, -1, 1, 2]), 0, ROWS - 1);
      });
    });
    s.name = (state.name || 'Patrón').replace(/ ·? ?var\.$/, '') + ' · var.';
    return s;
  }

  Object.assign(MF, {
    STEPS, ROWS, NOTE_NAMES, SCALES, DRUMS, MELODIC, TRACKS, LABELS, WAVES, WAVE_LABELS,
    STYLE_LIST, clamp, scaleSemis, midiOf, noteName, defaultState, sanitize, toCompact,
    generate, randomStyleKey, localGenerate, mutate, clone
  });
})(window.MF = window.MF || {});
