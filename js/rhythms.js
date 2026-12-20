/* Music Factory — plantillas de ritmo para las pistas Perc 1–8 con voces sintéticas.
 * Son esbozos en la rejilla de 16 pasos (un compás de 4/4, cada paso una semicorchea), inspirados en cada ritmo
 * y editables. NO son transcripciones fieles: los ritmos en 6/8, 12/8 o 3/4 no caben en esta rejilla y quedan
 * pendientes, igual que los que no tengo claros. Para sonar auténticos, usa tus propios audios. */
(function (MF) {
  'use strict';

  const $ = s => document.querySelector(s);
  const E8 = [0, 2, 4, 6, 8, 10, 12, 14];
  const CLAVE_SON = [0, 3, 6, 10, 12], CLAVE_RUMBA = [0, 3, 7, 10, 12];

  /* clave: región/ritmo (en minúsculas y sin tildes). lanes: [voz, pasos]. */
  const T = {
    'colombia/cumbia': { bpm: 92, swing: 12, note: 'Llamador en 2 y 4, tambor alegre sincopado, tambora y guache continuo.',
      lanes: [['llamador', [4, 12]], ['alegre', [0, 3, 6, 8, 10, 11, 14]], ['tambora', [0, 7, 8, 15]], ['guache', [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]]] },
    'colombia/mapale': { bpm: 124, swing: 0, note: 'Rápido y marcado: llamador en negras, alegre denso y guache en corcheas.',
      lanes: [['llamador', [0, 4, 8, 12]], ['alegre', [0, 2, 3, 6, 8, 10, 11, 14]], ['tambora', [0, 8]], ['guache', E8]] },
    'colombia/merengue': { bpm: 118, swing: 0, note: 'Estilo merengue vallenato: caja y guacharaca (guache) en corcheas, tambora en el pulso.',
      lanes: [['caja', [0, 3, 4, 6, 8, 11, 12, 14]], ['guache', E8], ['tambora', [0, 8]]] },
    'colombia/champeta': { bpm: 102, swing: 4, note: 'Base de champeta: llamador en 2 y 4, alegre cruzado y guache en corcheas.',
      lanes: [['llamador', [4, 12]], ['alegre', [1, 3, 6, 9, 11, 14]], ['tambora', [0, 8]], ['guache', E8]] },
    'cuba/son': { bpm: 100, swing: 0, note: 'Clave de son 3-2, campana en negras y tumbao de conga.',
      lanes: [['clave', CLAVE_SON], ['cowbell', [0, 4, 8, 12]], ['congaslap', [4, 12]], ['conga', [6, 14]], ['bongo', [2, 6, 10, 14]]] },
    'venezuela/salsa': { bpm: 104, swing: 0, note: 'Clave 3-2, campana, tumbao y martillo de bongó en corcheas.',
      lanes: [['clave', CLAVE_SON], ['cowbell', [0, 4, 8, 12]], ['congaslap', [4, 12]], ['conga', [6, 10, 14]], ['bongo', E8], ['timbal', [3, 7, 11, 15]]] },
    'cuba/chachacha': { bpm: 112, swing: 0, note: 'Güiro en corcheas, campana en negras y la conga que marca el "cha-cha-cha".',
      lanes: [['clave', CLAVE_SON], ['guiro', E8], ['cowbell', [0, 4, 8, 12]], ['congaslap', [8, 12, 14]]] },
    'cuba/guaguanco': { bpm: 100, swing: 0, note: 'Clave de rumba 3-2 y congas conversando (tumba y conga).',
      lanes: [['clave', CLAVE_RUMBA], ['congabass', [0, 4, 10]], ['conga', [3, 6, 8, 14]], ['congaslap', [7, 12]]] },
    'cuba/songo': { bpm: 108, swing: 0, note: 'Clave de son 3-2, campana sincopada y tumbao de conga.',
      lanes: [['clave', CLAVE_SON], ['cowbell', [0, 2, 4, 6, 8, 10, 12, 14]], ['congaslap', [4, 12]], ['conga', [3, 6, 10, 14]], ['timbal', [2, 6, 10, 14]]] },
    'cuba/mozambique': { bpm: 112, swing: 0, note: 'Esbozo de comparsa: tumba en el pulso, congas y campana.',
      lanes: [['congabass', [0, 4, 8, 12]], ['conga', [2, 6, 10, 14]], ['congaslap', [3, 7, 11, 15]], ['cowbell', [0, 3, 6, 8, 11, 14]]] },
    'cuba/bolero': { bpm: 76, swing: 0, note: 'Suave: bongó y maracas en corcheas con clave ligera.',
      lanes: [['bongo', [0, 6, 8, 14]], ['maracas', E8], ['clave', CLAVE_SON]] }
  };

  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
  const key = (region, name) => region + '/' + norm(name);
  const has = (region, name) => !!T[key(region, name)];

  function apply(region, name) {
    const tpl = T[key(region, name)];
    if (!tpl) return false;
    const a = MF.app, s = a.state;
    a.remember();
    const pat = s.bank[s.slot];
    MF.PLANES.forEach((n, i) => {
      const lane = tpl.lanes[i];
      pat[n].fill(0);
      if (lane) {
        lane[1].forEach(st => { pat[n][st] = 1; });
        // una muestra propia tiene prioridad: la voz sintética solo se pone en pistas sin muestra
        if (!s.tracks[n].sample) s.tracks[n].voice = lane[0];
      } else if (!s.tracks[n].sample) s.tracks[n].voice = null;
    });
    s.bpm = tpl.bpm; s.swing = tpl.swing;
    s.name = name;
    a.sync();
    a.changed();
    return tpl;
  }

  function fillRhythms() {
    const reg = $('#tpl-region').value, sel = $('#tpl-rhythm');
    sel.textContent = '';
    const base = MF.lib.BASE.find(b => b.key === reg);
    (base ? base.rhythms : []).forEach(r => {
      const o = document.createElement('option');
      o.value = r;
      o.textContent = r + (has(reg, r) ? '  ✓ esbozo' : '  · pendiente');
      sel.append(o);
    });
    note();
  }
  function note() {
    const reg = $('#tpl-region').value, r = $('#tpl-rhythm').value;
    const tpl = T[key(reg, r)];
    $('#tpl-apply').disabled = !tpl;
    $('#tpl-note').textContent = tpl
      ? 'Esbozo aproximado (' + tpl.bpm + ' bpm): ' + tpl.note + ' Edítalo a tu gusto.'
      : 'Sin plantilla todavía: o es un ritmo en 6/8, 12/8 o 3/4 (no cabe en la rejilla de 16 pasos) o aún no tengo un patrón fiable. Con tus audios en la biblioteca sí puedes montar su kit.';
  }

  /* ---------- generar desde un ritmo y un género ---------- */
  const GENRE_OFF = ['cumbia', 'champeta']; // son ritmos, no géneros electrónicos
  const extra = { colombia: ['Champeta'] };  // ritmos que no están en la lista base pero ya tienen esbozo
  const rhythmsOf = b => b.rhythms.concat(extra[b.key] || []);

  function steps16(list) { const a = new Array(MF.STEPS).fill(0); list.forEach(i => { a[i] = 1; }); return a; }

  /* Devuelve el estado generado, o null si ese ritmo aún no tiene esbozo. */
  function generateRhythm(region, name, genre, base, kind) {
    const tpl = T[key(region, name)];
    if (!tpl) return null;
    const trad = genre === 'tradicional';
    const styleKey = trad ? 'cumbia' : genre;
    const st = MF.generateWith(styleKey, patch => {
      const z = () => new Array(MF.STEPS).fill(0);
      if (trad) {
        // solo la percusión del ritmo, con un bajo suave y sin sintetizador de lead
        ['kick', 'clap', 'hat', 'ohat', 'perc'].forEach(n => { patch.tracks[n] = z(); });
        patch.tracks.lead.notes = new Array(MF.STEPS).fill(null);
        patch.bpm = tpl.bpm; patch.swing = tpl.swing;
        patch.fx.sidechain = 0.15;
      } else {
        patch.bpm = Math.max(Math.round(tpl.bpm * 0.9), Math.min(Math.round(tpl.bpm * 1.4), patch.bpm));
        patch.swing = Math.max(patch.swing || 0, Math.round(tpl.swing / 2));
      }
      MF.PLANES.forEach((n, i) => {
        const lane = tpl.lanes[i];
        patch.tracks[n] = lane ? { steps: steps16(lane[1]), voice: lane[0] } : { steps: z(), voice: null };
      });
      patch.name = name + ' · ' + (trad ? 'Tradicional' : (MF.STYLE_LIST.find(x => x.key === genre) || { label: genre }).label);
    }, base, kind);
    return st;
  }

  function initGenerator() {
    const box = $('#rhgen');
    if (!box || !MF.lib || !MF.lib.BASE) return;
    const sel = $('#rg-rhythm'), gen = $('#rg-genre');
    MF.lib.BASE.forEach(b => {
      const g = document.createElement('optgroup'); g.label = b.label;
      rhythmsOf(b).forEach(r => {
        const o = document.createElement('option');
        o.value = b.key + '|' + r;
        o.textContent = r + (has(b.key, r) ? '' : '  · pendiente');
        g.append(o);
      });
      sel.append(g);
    });
    [['tradicional', 'Tradicional (solo percusión)']].concat(MF.STYLE_LIST.filter(s => !GENRE_OFF.includes(s.key)).map(s => [s.key, s.label])).forEach(([k, l]) => {
      const o = document.createElement('option'); o.value = k; o.textContent = l; gen.append(o);
    });
    const info = () => {
      const [reg, r] = sel.value.split('|'), tpl = T[key(reg, r)];
      $('#rg-note').textContent = tpl
        ? tpl.note
        : 'Este ritmo aún no tiene esbozo: con una API key Claude lo compone a su manera; si no, importa tus audios y arma su kit en la biblioteca.';
    };
    sel.addEventListener('change', info); info();
    $('#rg-go').addEventListener('click', () => {
      const a = MF.app, [reg, r] = sel.value.split('|'), genre = gen.value;
      const kind = a.styleKind();
      const st = generateRhythm(reg, r, genre, a.state, kind);
      if (!st) {
        const region = MF.lib.BASE.find(b => b.key === reg).label;
        const gl = genre === 'tradicional' ? 'tradicional' : (MF.STYLE_LIST.find(x => x.key === genre) || {}).label;
        if (MF.ai.hasKey()) {
          $('#prompt').value = 'Ritmo ' + r + ' (' + region + '), versión ' + gl + '. Usa las pistas de percusión p1–p8 con voces sintéticas (campo "voice") o con las muestras del usuario, y respeta el compás y el papel de cada tambor.';
          $('#btn-generate').click();
        } else a.setStatus('Aún no tengo el esbozo de ' + r + '. Conecta una API key para que Claude lo componga, o importa tus audios y monta su kit en la biblioteca.', 'error');
        return;
      }
      a.replaceState(st);
      a.afterGenerate();
      a.setStatus(r + ' · ' + (genre === 'tradicional' ? 'Tradicional' : gl2(genre)) + ' generado (' + (kind === 'song' ? 'canción completa' : 'patrón') + '). Pulsa Espacio para oír.' +
        (MF.cc0 && MF.cc0.have() ? '' : ' Suena con voces sintéticas: descarga el kit libre o importa tus audios en la biblioteca.'), 'ok');
      if (MF.cc0 && MF.cc0.have()) MF.cc0.useKit();
    });
  }
  const gl2 = g => (MF.STYLE_LIST.find(x => x.key === g) || { label: g }).label;

  function init() {
    if (!$('#tpl-region') || !MF.lib || !MF.lib.BASE) return;
    const reg = $('#tpl-region');
    MF.lib.BASE.forEach(b => { const o = document.createElement('option'); o.value = b.key; o.textContent = b.label; reg.append(o); });
    reg.addEventListener('change', fillRhythms);
    $('#tpl-rhythm').addEventListener('change', note);
    $('#tpl-apply').addEventListener('click', () => {
      const r = $('#tpl-rhythm').value, tpl = apply(reg.value, r);
      if (tpl) MF.app.setStatus('Esbozo de ' + r + ' aplicado a Perc 1–' + tpl.lanes.length + ' del patrón ' + MF.LETTERS[MF.app.state.slot] + ' (' + tpl.bpm + ' bpm). Dale Reproducir.', 'ok');
    });
    initGenerator();
    fillRhythms();
    const n = Object.keys(T).length, total = MF.lib.BASE.reduce((a, b) => a + b.rhythms.length, 0);
    $('#tpl-count').textContent = n + ' de ' + total + ' ritmos con esbozo';
  }

  MF.rhythms = { T, has, apply, init, generateRhythm };
  init();
})(window.MF);
