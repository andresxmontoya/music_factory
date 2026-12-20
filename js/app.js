/* Music Factory — interfaz de la consola. */
(function (MF) {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* ---------- estado, historial y guardado ---------- */
  const SAVE_KEY = 'mf.state';
  let state = loadSaved() || MF.generate('techno', MF.defaultState());
  const history = [];

  function loadSaved() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      return raw ? MF.sanitize(JSON.parse(raw), MF.defaultState()) : null;
    } catch (e) { return null; }
  }
  let saveTimer = null;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* sin almacenamiento */ }
    }, 400);
  }
  function remember() {
    history.push(MF.clone(state));
    if (history.length > 30) history.shift();
  }
  function replaceState(next) {
    remember();
    Object.keys(state).forEach(k => { delete state[k]; });
    Object.assign(state, next);
    sync();
  }
  function undo() {
    if (!history.length) return;
    const prev = history.pop();
    Object.keys(state).forEach(k => { delete state[k]; });
    Object.assign(state, prev);
    sync();
    setStatus('Deshecho.', '');
  }
  function changed() {
    if (player.engine) player.engine.applyState(state);
    saveSoon();
  }

  /* ---------- reproductor ---------- */
  const cols = [];
  let lastStep = -1;
  const player = new MF.Player(state, {
    onStep(step) {
      if (lastStep >= 0) (cols[lastStep] || []).forEach(n => n.classList.remove('now'));
      (cols[step] || []).forEach(n => n.classList.add('now'));
      lastStep = step;
    },
    onStart() { setPlayButton(true); drawScope(); },
    onStop() {
      if (lastStep >= 0) (cols[lastStep] || []).forEach(n => n.classList.remove('now'));
      lastStep = -1;
      setPlayButton(false);
    }
  });

  function setPlayButton(on) {
    const b = $('#btn-play');
    b.textContent = on ? '■ Detener' : '▶ Reproducir';
    b.classList.toggle('playing', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  /* ---------- construcción del secuenciador ---------- */
  const rows = {};
  const seq = $('#seq');

  function groups(make) {
    const wrap = el('div', 'steps');
    for (let g = 0; g < 4; g++) {
      const grp = el('div', 'grp');
      for (let k = 0; k < 4; k++) grp.append(make(g * 4 + k));
      wrap.append(grp);
    }
    return wrap;
  }

  function head(name) {
    const h = el('div', 'rowhead');
    const top = el('div', 'headtop');
    const mute = el('button', 'mute', 'M');
    mute.type = 'button';
    mute.title = 'Silenciar';
    mute.dataset.act = 'mute';
    top.append(el('span', 'name', MF.LABELS[name]), mute);
    const vol = el('input');
    vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = 0.01;
    vol.dataset.act = 'vol';
    vol.setAttribute('aria-label', 'Volumen de ' + MF.LABELS[name]);
    h.append(top, vol);
    return { h, mute, vol };
  }

  function labeled(text, control) {
    const l = el('label');
    l.append(text, control);
    return l;
  }
  function select(act, options) {
    const s = el('select');
    s.dataset.act = act;
    options.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; s.append(o); });
    return s;
  }
  function range(act, min, max, step) {
    const r = el('input');
    r.type = 'range'; r.min = min; r.max = max; r.step = step;
    r.dataset.act = act;
    return r;
  }

  function buildRuler() {
    const row = el('div', 'row ruler');
    row.append(el('div'));
    const steps = groups(i => {
      const s = el('span', null, String(i + 1));
      s.dataset.i = i;
      return s;
    });
    row.append(steps);
    seq.append(row);
  }

  function buildDrum(name) {
    const row = el('div', 'row drum');
    row.dataset.track = name;
    const hd = head(name);
    const btns = [];
    const steps = groups(i => {
      const b = el('button', 'step');
      b.type = 'button';
      b.dataset.i = i;
      b.setAttribute('aria-label', MF.LABELS[name] + ' paso ' + (i + 1));
      btns.push(b);
      return b;
    });
    row.append(hd.h, steps);
    seq.append(row);
    rows[name] = { el: row, vol: hd.vol, mute: hd.mute, btns };
  }

  function buildMelodic(name) {
    const row = el('div', 'row melodic');
    row.dataset.track = name;
    const hd = head(name);

    const synth = el('div', 'synth');
    const wave = select('wave', MF.WAVES.map(w => [w, MF.WAVE_LABELS[w]]));
    const octave = select('octave', [[-3, '-3'], [-2, '-2'], [-1, '-1'], [0, '0'], [1, '+1']]);
    const cutoff = range('cutoff', 0, 100, 1);
    const res = range('res', 0, 20, 0.1);
    const decay = range('decay', 0.04, 1, 0.01);
    synth.append(
      labeled('Onda', wave), labeled('Octava', octave),
      labeled('Corte', cutoff), labeled('Resonancia', res),
      labeled('Decay', decay)
    );
    hd.h.append(synth);

    const roll = el('div', 'roll');
    const cells = [];
    const labs = [];
    for (let d = MF.ROWS - 1; d >= 0; d--) {
      const rr = el('div', 'rr');
      const lab = el('span', 'lab');
      labs[d] = lab;
      cells[d] = [];
      const steps = groups(i => {
        const c = el('button', 'cell');
        c.type = 'button';
        c.dataset.i = i;
        c.dataset.d = d;
        c.setAttribute('aria-label', MF.LABELS[name] + ' paso ' + (i + 1) + ' grado ' + d);
        cells[d][i] = c;
        return c;
      });
      rr.append(lab, steps);
      roll.append(rr);
    }
    row.append(hd.h, roll);
    seq.append(row);
    rows[name] = { el: row, vol: hd.vol, mute: hd.mute, cells, labs, wave, octave, cutoff, res, decay };
  }

  function build() {
    seq.textContent = '';
    buildRuler();
    MF.DRUMS.forEach(buildDrum);
    MF.MELODIC.forEach(buildMelodic);
    for (let i = 0; i < MF.STEPS; i++) {
      cols[i] = Array.from(seq.querySelectorAll('[data-i="' + i + '"]'));
    }
  }

  /* Cutoff en escala logarítmica: slider 0..100 <-> 60..9000 Hz */
  const hzToSlider = hz => (100 * Math.log(hz / 60)) / Math.log(150);
  const sliderToHz = v => 60 * Math.pow(150, v / 100);

  /* ---------- sincronizar estado -> pantalla ---------- */
  function paintTrack(name) {
    const tr = state.tracks[name], r = rows[name];
    r.mute.classList.toggle('active', tr.mute);
    r.el.classList.toggle('muted', tr.mute);
    if (r.btns) {
      r.btns.forEach((b, i) => {
        const on = !!tr.steps[i];
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    } else {
      const octaveAt = MF.SCALES[state.scale].iv.length;
      for (let d = 0; d < MF.ROWS; d++) {
        r.labs[d].textContent = MF.noteName(state, d) + (d >= octaveAt ? '′' : '');
        for (let i = 0; i < MF.STEPS; i++) r.cells[d][i].classList.toggle('on', tr.notes[i] === d);
      }
    }
  }

  function sync() {
    $('#bpm').value = state.bpm;
    $('#bpm-out').textContent = state.bpm;
    $('#swing').value = state.swing;
    $('#swing-out').textContent = state.swing;
    $('#root').value = state.root;
    $('#scale').value = state.scale;
    ['delay', 'reverb', 'drive', 'sidechain', 'master'].forEach(k => { $('#fx-' + k).value = state.fx[k]; });
    $('#pattern-name').textContent = state.name;
    MF.TRACKS.forEach(n => {
      const r = rows[n], tr = state.tracks[n];
      r.vol.value = tr.vol;
      if (r.wave) {
        r.wave.value = tr.wave;
        r.octave.value = tr.octave;
        r.cutoff.value = hzToSlider(tr.cutoff);
        r.res.value = tr.res;
        r.decay.value = tr.decay;
      }
      paintTrack(n);
    });
    changed();
  }

  /* ---------- edición de pasos (clic y arrastre) ---------- */
  let painting = null;

  function applyPaint(cell) {
    const name = cell.closest('.row').dataset.track;
    const i = +cell.dataset.i;
    const tr = state.tracks[name];
    if (cell.classList.contains('step')) {
      if (tr.steps[i] !== painting.value) { tr.steps[i] = painting.value; paintTrack(name); changed(); }
    } else {
      const d = +cell.dataset.d;
      if (painting.value === 'set') {
        if (tr.notes[i] !== d) { tr.notes[i] = d; paintTrack(name); changed(); player.preview(name, d); }
      } else if (tr.notes[i] === d) {
        tr.notes[i] = null; paintTrack(name); changed();
      }
    }
  }

  seq.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    const cell = e.target.closest('.step, .cell');
    if (!cell) return;
    const name = cell.closest('.row').dataset.track;
    const tr = state.tracks[name];
    remember();
    if (cell.classList.contains('step')) {
      painting = { value: tr.steps[+cell.dataset.i] ? 0 : 1 };
    } else {
      painting = { value: tr.notes[+cell.dataset.i] === +cell.dataset.d ? 'clear' : 'set' };
    }
    applyPaint(cell);
    e.preventDefault();
  });
  seq.addEventListener('pointerover', e => {
    if (!painting) return;
    const cell = e.target.closest('.step, .cell');
    if (cell) applyPaint(cell);
  });
  window.addEventListener('pointerup', () => { painting = null; });

  seq.addEventListener('click', e => {
    const m = e.target.closest('[data-act="mute"]');
    if (!m) return;
    const name = m.closest('.row').dataset.track;
    state.tracks[name].mute = !state.tracks[name].mute;
    paintTrack(name);
    changed();
  });

  seq.addEventListener('input', e => {
    const t = e.target, act = t.dataset.act, row = t.closest('.row');
    if (!act || !row) return;
    const tr = state.tracks[row.dataset.track];
    if (act === 'vol') tr.vol = +t.value;
    else if (act === 'cutoff') tr.cutoff = sliderToHz(+t.value);
    else if (act === 'res') tr.res = +t.value;
    else if (act === 'decay') tr.decay = +t.value;
    else if (act === 'wave') tr.wave = t.value;
    else if (act === 'octave') tr.octave = +t.value;
    else return;
    changed();
  });

  /* ---------- controles globales ---------- */
  function fillSelects() {
    MF.NOTE_NAMES.forEach((n, i) => { const o = el('option', null, n); o.value = i; $('#root').append(o); });
    Object.keys(MF.SCALES).forEach(k => { const o = el('option', null, MF.SCALES[k].label); o.value = k; $('#scale').append(o); });
  }

  $('#bpm').addEventListener('input', e => { state.bpm = +e.target.value; $('#bpm-out').textContent = state.bpm; changed(); });
  $('#swing').addEventListener('input', e => { state.swing = +e.target.value; $('#swing-out').textContent = state.swing; changed(); });
  $('#root').addEventListener('change', e => { state.root = +e.target.value; MF.MELODIC.forEach(paintTrack); changed(); });
  $('#scale').addEventListener('change', e => { state.scale = e.target.value; MF.MELODIC.forEach(paintTrack); changed(); });
  ['delay', 'reverb', 'drive', 'sidechain', 'master'].forEach(k => {
    $('#fx-' + k).addEventListener('input', e => { state.fx[k] = +e.target.value; changed(); });
  });

  $('#btn-play').addEventListener('click', () => player.toggle());
  $('#btn-mutate').addEventListener('click', () => { replaceState(MF.mutate(state, 0.18)); setStatus('Patrón mutado.', ''); });
  $('#btn-random').addEventListener('click', () => {
    replaceState(MF.generate(MF.randomStyleKey(), state));
    setStatus('Nuevo patrón al azar: ' + state.name + '.', '');
  });
  $('#btn-clear').addEventListener('click', () => {
    const fresh = MF.defaultState();
    ['bpm', 'swing', 'root', 'scale', 'fx'].forEach(k => { fresh[k] = MF.clone(state[k]); });
    replaceState(fresh);
    setStatus('Patrones limpios.', '');
  });
  $('#btn-undo').addEventListener('click', undo);

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select, button, summary')) return;
    if (e.code === 'Space') { e.preventDefault(); player.toggle(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  });

  /* ---------- IA ---------- */
  function setStatus(msg, kind) {
    const s = $('#ai-status');
    s.textContent = msg;
    s.className = 'status' + (kind ? ' ' + kind : '');
  }

  function buildChips() {
    MF.STYLE_LIST.forEach(st => {
      const b = el('button', 'chip', st.label);
      b.type = 'button';
      b.addEventListener('click', () => {
        replaceState(MF.generate(st.key, state));
        setStatus('Patrón de ' + st.label + ' generado localmente.', '');
      });
      $('#chips').append(b);
    });
  }

  function refreshKeyState() {
    $('#key-state').textContent = MF.ai.hasKey()
      ? 'Clave guardada en este navegador: Claude compondrá tus peticiones.'
      : 'Sin clave: se usa el generador local por palabras clave.';
  }

  async function onGenerate() {
    const text = $('#prompt').value.trim();
    if (!text) { setStatus('Escribe qué música quieres, o elige un estilo rápido.', 'error'); return; }
    const btn = $('#btn-generate');
    btn.disabled = true;
    try {
      if (MF.ai.hasKey()) {
        setStatus('Claude está componiendo…', 'busy');
        try {
          const patch = await MF.ai.ask(text, state);
          replaceState(MF.sanitize(patch, state));
          setStatus('Listo: ' + state.name + ' · compuesto por Claude.', 'ok');
          return;
        } catch (err) {
          const local = MF.localGenerate(text, state);
          replaceState(local.state);
          setStatus('No pude hablar con Claude (' + err.message + '). Usé el generador local: ' + local.style + '.', 'error');
          return;
        }
      }
      const local = MF.localGenerate(text, state);
      replaceState(local.state);
      setStatus('Generador local (sin API key): interpreté "' + local.style + '". Conecta una clave para que Claude componga a medida.', 'ok');
    } finally {
      btn.disabled = false;
    }
  }
  $('#btn-generate').addEventListener('click', onGenerate);
  $('#prompt').addEventListener('keydown', e => { if (e.key === 'Enter') onGenerate(); });

  $('#btn-save-key').addEventListener('click', () => {
    MF.ai.setKey($('#api-key').value);
    MF.ai.setModel($('#api-model').value);
    $('#api-key').value = '';
    refreshKeyState();
  });
  $('#btn-clear-key').addEventListener('click', () => {
    MF.ai.clearKey();
    $('#api-key').value = '';
    refreshKeyState();
  });

  /* ---------- exportar / guardar / cargar ---------- */
  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  $('#btn-export').addEventListener('click', async () => {
    const btn = $('#btn-export'), bars = +$('#bars').value;
    btn.disabled = true;
    setStatus('Renderizando ' + bars + ' compases…', 'busy');
    try {
      const blob = await MF.renderWav(state, bars);
      download('music_factory_' + state.bpm + 'bpm_' + bars + 'c.wav', blob);
      setStatus('WAV exportado (' + bars + ' compases a ' + state.bpm + ' bpm).', 'ok');
    } catch (err) {
      setStatus('No se pudo exportar: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-save').addEventListener('click', () => {
    download('music_factory_patron.json', new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  });
  $('#btn-load').addEventListener('click', () => $('#file-load').click());
  $('#file-load').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      replaceState(MF.sanitize(JSON.parse(await f.text()), MF.defaultState()));
      setStatus('Patrón cargado: ' + state.name + '.', 'ok');
    } catch (err) {
      setStatus('El archivo no es un patrón válido.', 'error');
    }
  });

  /* ---------- osciloscopio ---------- */
  const canvas = $('#scope'), g2 = canvas.getContext('2d');
  function flatLine() {
    g2.clearRect(0, 0, canvas.width, canvas.height);
    g2.strokeStyle = '#2b2f35'; g2.lineWidth = 1;
    g2.beginPath(); g2.moveTo(0, canvas.height / 2); g2.lineTo(canvas.width, canvas.height / 2); g2.stroke();
  }
  function drawScope() {
    if (!player.playing || !player.engine || !player.engine.analyser) { flatLine(); return; }
    const an = player.engine.analyser, data = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(data);
    g2.clearRect(0, 0, canvas.width, canvas.height);
    g2.strokeStyle = '#ff9f1c'; g2.lineWidth = 1.5;
    g2.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * canvas.width;
      const y = (data[i] / 255) * canvas.height;
      if (i === 0) g2.moveTo(x, y); else g2.lineTo(x, y);
    }
    g2.stroke();
    requestAnimationFrame(drawScope);
  }

  /* ---------- arranque ---------- */
  fillSelects();
  build();
  buildChips();
  $('#api-model').value = MF.ai.getModel();
  refreshKeyState();
  sync();
  flatLine();
  setStatus('Escribe una idea y pulsa Generar, o elige un estilo. Después, Espacio para reproducir.', '');

  MF.app = { state, player };
})(window.MF);
