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
  let state = loadSaved() || MF.generate('techno', MF.defaultState(), 'song');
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
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(MF.serialize(state))); } catch (e) { /* sin almacenamiento */ }
    }, 400);
  }
  function remember() {
    history.push(MF.cloneState(state));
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
  let prepT = 0;
  function changed() {
    paintLanes();
    paintMixer();
    if (player.engine) player.engine.applyState(state);
    saveSoon();
    clearTimeout(prepT); // los clips ajustados al tempo se calculan antes de que haga falta
    prepT = setTimeout(() => { try { MF.dsp.prepare(state); } catch (e) { /* se usará el ajuste por velocidad */ } }, 300);
  }

  /* ---------- reproductor ---------- */
  const cols = [];
  let lastStep = -1;
  let liveSec = -1;
  const player = new MF.Player(state, {
    onStep(step, sec, bar) {
      if (lastStep >= 0) (cols[lastStep] || []).forEach(n => n.classList.remove('now'));
      (cols[step] || []).forEach(n => n.classList.add('now'));
      lastStep = step;
      if (MF.roll) MF.roll.playhead(step);
      if (sec >= 0) {
        if (sec !== liveSec) followSection(sec);
        const b = timelineBlocks[sec];
        if (b) b.prog.style.width = (((bar * MF.STEPS + step + 1) / (state.song.sections[sec].bars * MF.STEPS)) * 100) + '%';
      }
    },
    onStart() { setPlayButton(true); drawScope(); drawMeters(); },
    onStop() {
      if (lastStep >= 0) (cols[lastStep] || []).forEach(n => n.classList.remove('now'));
      if (MF.roll) MF.roll.playhead(-1);
      lastStep = -1;
      liveSec = -1;
      timelineBlocks.forEach(b => { b.el.classList.remove('live'); b.prog.style.width = '0'; });
      paintMasks();
      setPlayButton(false);
      setTimeout(drawMeters, 50);
    }
  });

  /* Al cambiar de sección en vivo: marca el bloque y muestra su patrón en el secuenciador. */
  function followSection(sec) {
    liveSec = sec;
    timelineBlocks.forEach((b, i) => {
      b.el.classList.toggle('live', i === sec);
      if (i !== sec) b.prog.style.width = '0';
    });
    const pat = state.song.sections[sec].pattern;
    if (pat !== state.slot) { state.slot = pat; MF.bind(state); paintSlots(); MF.TRACKS.forEach(paintTrack); }
    paintMasks();
  }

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
    const nameEl = el('span', 'name', MF.LABELS[name]);
    top.append(nameEl, mute);
    const vol = el('input');
    vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = 0.01;
    vol.dataset.act = 'vol';
    vol.setAttribute('aria-label', 'Volumen de ' + MF.LABELS[name]);
    h.append(top, vol);
    return { h, mute, vol, nameEl };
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
    let voiceSel = null;
    if (MF.PLANES.includes(name)) {
      voiceSel = select('voice', [['', 'Sin voz sintética']].concat(MF.VOICES.map(v => [v, MF.VOICE_LABELS[v]])));
      voiceSel.title = 'Voz sintética: suena si la pista no tiene una muestra asignada';
      voiceSel.setAttribute('aria-label', 'Voz sintética de ' + MF.LABELS[name]);
      hd.h.append(voiceSel);
    }
    row.append(hd.h, steps);
    seq.append(row);
    rows[name] = { el: row, vol: hd.vol, mute: hd.mute, btns, nameEl: hd.nameEl, voiceSel };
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

  /* ---------- mezclador ---------- */
  const strips = {};
  const CH_COLOR = n => (MF.DRUMS.includes(n) ? 'var(--drum)' : n === 'bass' ? 'var(--bass)' : 'var(--lead)');
  const KNOBS = [
    ['eqHigh', 'AGU', -12, 12, 0.5], ['eqMid', 'MED', -12, 12, 0.5], ['eqLow', 'GRA', -12, 12, 0.5],
    ['pan', 'PAN', -1, 1, 0.01], ['sendD', 'DLY', 0, 1, 0.01], ['sendV', 'REV', 0, 1, 0.01]
  ];

  function buildMixer() {
    const box = $('#mixer');
    box.textContent = '';
    MF.TRACKS.forEach(n => {
      const ch = el('div', 'ch');
      ch.dataset.track = n;
      ch.style.setProperty('--c', CH_COLOR(n));
      const ms = el('div', 'ms');
      const m = el('button', null, 'M'); m.type = 'button'; m.dataset.act = 'mute'; m.title = 'Silenciar';
      const so = el('button', null, 'S'); so.type = 'button'; so.dataset.act = 'solo'; so.title = 'Solo';
      ms.append(m, so);
      const fb = el('div', 'faderbox');
      const f = el('input', 'fader');
      f.type = 'range'; f.min = 0; f.max = 1; f.step = 0.01; f.dataset.k = 'vol';
      f.setAttribute('aria-label', 'Volumen de ' + MF.LABELS[n]);
      const mt = el('div', 'meter'), mi = el('i');
      mt.append(mi);
      fb.append(f, mt);
      const kn = el('div', 'knobs');
      const inputs = { vol: f };
      KNOBS.forEach(([k, lab, min, max, step]) => {
        const l = el('label', null, lab);
        const r = el('input');
        r.type = 'range'; r.min = min; r.max = max; r.step = step; r.dataset.k = k;
        r.setAttribute('aria-label', lab + ' de ' + MF.LABELS[n]);
        l.append(r);
        kn.append(l);
        inputs[k] = r;
      });
      const imp = el('div', 'imp');
      let bs = null;
      if (MF.DRUMS.includes(n)) {
        bs = el('button', null, 'Sonido'); bs.type = 'button'; bs.dataset.import = 'sample';
        bs.title = 'Cargar un sonido propio para esta pista';
        imp.append(bs);
      }
      const bc = el('button', null, 'Clip'); bc.type = 'button'; bc.dataset.import = 'clip';
      bc.title = 'Colocar un audio largo en este canal';
      imp.append(bc);
      const cn = el('span', 'cn', MF.LABELS[n]);
      ch.append(cn, ms, fb, kn, imp);
      box.append(ch);
      strips[n] = { el: ch, m, so, mi, inputs, bs, bc, cn };
    });
    const mc = el('div', 'ch master');
    const mf = el('input', 'fader');
    mf.type = 'range'; mf.min = 0; mf.max = 1; mf.step = 0.01; mf.dataset.k = 'master';
    mf.setAttribute('aria-label', 'Volumen master');
    const fb = el('div', 'faderbox'), mt = el('div', 'meter'), mi = el('i');
    mt.append(mi); fb.append(mf, mt);
    mc.append(el('span', 'cn', 'Master'), fb, el('span', 'sub', 'limitador −1.5 dB'));
    box.append(mc);
    strips.master = { el: mc, mi, inputs: { master: mf } };
  }

  function paintMixer() {
    MF.TRACKS.forEach(n => {
      const t = state.tracks[n], st = strips[n];
      if (!st) return;
      Object.keys(st.inputs).forEach(k => { if (document.activeElement !== st.inputs[k]) st.inputs[k].value = t[k]; });
      st.m.classList.toggle('on', !!t.mute);
      st.so.classList.toggle('on', !!t.solo);
      if (st.bs) st.bs.classList.toggle('has', !!t.sample);
      st.bc.classList.toggle('has', !!t.clip);
    });
    if (strips.master && document.activeElement !== strips.master.inputs.master) strips.master.inputs.master.value = state.fx.master;
    MF.TRACKS.forEach(n => { if (rows[n] && document.activeElement !== rows[n].vol) rows[n].vol.value = state.tracks[n].vol; });
    const fxm = $('#fx-master');
    if (fxm && document.activeElement !== fxm) fxm.value = state.fx.master;
  }

  $('#mixer').addEventListener('input', e => {
    const k = e.target.dataset.k, ch = e.target.closest('.ch');
    if (!k || !ch) return;
    if (k === 'master') state.fx.master = +e.target.value;
    else state.tracks[ch.dataset.track][k] = +e.target.value;
    changed();
  });
  $('#mixer').addEventListener('pointerdown', e => {
    if (e.target.dataset.k) remember();
  });
  $('#mixer').addEventListener('click', e => {
    const ib = e.target.closest('[data-import]');
    if (ib) { pickAudio(ib.closest('.ch').dataset.track, ib.dataset.import); return; }
    const b = e.target.closest('[data-act]'), ch = e.target.closest('.ch');
    if (!b || !ch || !ch.dataset.track) return;
    const t = state.tracks[ch.dataset.track];
    remember();
    if (b.dataset.act === 'mute') t.mute = !t.mute; else t.solo = !t.solo;
    paintTrack(ch.dataset.track);
    changed();
  });
  $('#mixer').addEventListener('dblclick', e => {
    const k = e.target.dataset.k, ch = e.target.closest('.ch');
    if (!k || !ch || !ch.dataset.track) return; // doble clic: restablece el control
    const d = MF.defaultState().tracks[ch.dataset.track];
    state.tracks[ch.dataset.track][k] = d[k];
    changed();
  });

  /* ---------- pistas de percusión libres (Perc 1–8) ---------- */
  const revealed = {};
  const laneUsed = n => !!state.tracks[n].sample || !!state.tracks[n].voice || !!revealed[n] || state.bank.some(p => p[n].some(Boolean));
  const laneName = n => {
    const smp = state.tracks[n].sample;
    return smp ? smp.name.replace(/\.[^.]+$/, '').slice(0, 22) : (state.tracks[n].voice ? MF.VOICE_LABELS[state.tracks[n].voice] : MF.LABELS[n]);
  };
  function paintLanes() {
    MF.PLANES.forEach(n => {
      const u = laneUsed(n), nm = laneName(n);
      if (rows[n]) { rows[n].el.hidden = !u; rows[n].nameEl.textContent = nm; rows[n].nameEl.title = nm; }
      if (strips[n]) { strips[n].el.hidden = !u; strips[n].cn.textContent = nm; strips[n].cn.title = nm; }
    });
    const lane = $('#btn-lane');
    if (lane) lane.hidden = MF.PLANES.every(laneUsed);
  }
  seq.addEventListener('change', e => {
    const s = e.target.closest('select[data-act="voice"]'), row = e.target.closest('.row');
    if (!s || !row) return;
    remember();
    state.tracks[row.dataset.track].voice = s.value || null;
    changed();
    const v = s.value;
    if (v && player.engine && !player.playing) { try { player.engine.pvoice(row.dataset.track, player.engine.ctx.currentTime + 0.02, v, 0.9); } catch (err) { /* sin vista previa */ } }
  });
  $('#btn-lane').addEventListener('click', () => {
    const next = MF.PLANES.find(n => !laneUsed(n));
    if (next) { revealed[next] = true; paintLanes(); paintEditor(); }
  });

  /* ---------- biblioteca de sonidos ---------- */
  const LIB = { limit: 80 };
  const fmtSize = b => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const ASSIGN = MF.DRUMS.slice(0, 5).concat(MF.PLANES);

  function fillSelect(sel, first, entries, keep) {
    sel.textContent = '';
    const o0 = el('option', null, first); o0.value = ''; sel.append(o0);
    entries.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; sel.append(o); });
    sel.value = entries.some(e => e[0] === keep) ? keep : '';
  }

  function renderLib() {
    const all = MF.lib.list();
    const cl = all.map(m => MF.lib.classify(m));
    const regionSel = $('#lib-region'), rhythmSel = $('#lib-rhythm'), catSel = $('#lib-cat');

    // región -> ritmo -> carpeta, cada filtro con sus conteos
    const rc = {};
    all.forEach((m, i) => { const r = cl[i].region; if (r) rc[r] = (rc[r] || 0) + 1; });
    fillSelect(regionSel, 'Todas las regiones', MF.lib.BASE.filter(r => rc[r.key]).map(r => [r.key, r.label + ' (' + rc[r.key] + ')']), regionSel.value);
    const region = regionSel.value;

    const hc = {};
    all.forEach((m, i) => {
      const c = cl[i];
      if (!c.rhythm || (region && c.region !== region)) return;
      const k = c.region + '|' + c.rhythm;
      hc[k] = (hc[k] || 0) + 1;
    });
    const rhythmEntries = [];
    MF.lib.BASE.forEach(r => r.rhythms.forEach(n => {
      const k = r.key + '|' + n;
      if (hc[k]) rhythmEntries.push([k, (region ? '' : r.label.replace('Ritmos ', '') + ' · ') + n + ' (' + hc[k] + ')']);
    }));
    fillSelect(rhythmSel, 'Todos los ritmos', rhythmEntries, rhythmSel.value);
    const rhythm = rhythmSel.value;
    $('#lib-kit').disabled = !rhythm;

    const cats = {};
    all.forEach(m => { cats[m.category] = (cats[m.category] || 0) + 1; });
    fillSelect(catSel, 'Todas las carpetas', Object.keys(cats).sort((a, b) => a.localeCompare(b)).map(c => [c, c + ' (' + cats[c] + ')']), catSel.value);
    const cat = catSel.value;

    const q = $('#lib-search').value.trim().toLowerCase();
    const found = all.filter((m, i) => {
      const c = cl[i];
      return (!region || c.region === region) && (!rhythm || (c.region + '|' + c.rhythm) === rhythm) &&
        (!cat || m.category === cat) && (!q || (m.path + ' ' + m.name).toLowerCase().includes(q));
    }).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));

    const bytes = all.reduce((a, m) => a + m.size, 0);
    $('#lib-info').textContent = all.length
      ? all.length + ' sonidos · ' + fmtSize(bytes) + (MF.lib.isPersistent() ? '' : ' · solo en esta sesión')
      : 'vacía';
    renderCover();

    const box = $('#lib-list');
    box.textContent = '';
    found.slice(0, LIB.limit).forEach(m => {
      const row = el('div', 'lrow');
      row.dataset.id = m.id;
      const play = el('button', null, '▶'); play.type = 'button'; play.dataset.a = 'play'; play.title = 'Escuchar';
      const nm = el('span', 'nm', m.name); nm.title = m.path;
      const asg = el('select'); asg.dataset.a = 'assign'; asg.setAttribute('aria-label', 'Asignar ' + m.name + ' a una pista');
      const o = el('option', null, '→ pista…'); o.value = ''; asg.append(o);
      ASSIGN.forEach(n => { const op = el('option', null, MF.LABELS[n]); op.value = n; asg.append(op); });
      const g = el('optgroup'); g.label = 'Como clip largo en…';
      MF.TRACKS.forEach(n => { const op = el('option', null, MF.LABELS[n]); op.value = 'clip:' + n; g.append(op); });
      asg.append(g);
      const del = el('button', null, '✕'); del.type = 'button'; del.dataset.a = 'del'; del.title = 'Quitar de la biblioteca';
      row.append(play, nm, el('span', 'tag', cl[all.indexOf(m)] && cl[all.indexOf(m)].rhythm ? cl[all.indexOf(m)].rhythm : m.category), el('span', 'sz', fmtSize(m.size)), asg, del);
      box.append(row);
    });
    if (found.length > LIB.limit) {
      const more = el('button', 'btn lmore', 'Mostrar más (' + (found.length - LIB.limit) + ' restantes)');
      more.type = 'button'; more.dataset.a = 'more';
      box.append(more);
    } else if (all.length && !found.length) {
      box.append(el('span', 'hint', 'Ningún sonido coincide con los filtros.'));
    }
  }

  /* Cobertura de la librería base: qué ritmos de la lista ya tienen audios y cuáles faltan. */
  function renderCover() {
    const cov = MF.lib.coverage();
    let have = 0, total = 0;
    const body = $('#lib-cover-body');
    body.textContent = '';
    cov.forEach(r => {
      const sec = el('div');
      const got = r.rhythms.filter(x => x.count).length;
      have += got; total += r.rhythms.length;
      sec.append(el('h4', null, r.label + ' · ' + got + '/' + r.rhythms.length));
      const chips = el('div', 'cover-chips');
      r.rhythms.forEach(x => {
        const c = el('button', 'cchip' + (x.count ? ' has' : ''), x.count ? x.name + ' (' + x.count + ')' : x.name);
        c.type = 'button'; c.disabled = !x.count;
        c.dataset.region = r.key; c.dataset.rhythm = x.name;
        c.title = x.count ? 'Ver estos sonidos' : 'Sin audios todavía';
        chips.append(c);
      });
      sec.append(chips);
      body.append(sec);
    });
    $('#lib-cover-sum').textContent = 'Librería base: ' + have + ' de ' + total + ' ritmos con audios' + (have < total ? ' (ver cuáles faltan)' : '');
  }
  $('#lib-cover-body').addEventListener('click', e => {
    const c = e.target.closest('.cchip.has');
    if (!c) return;
    $('#lib-region').value = c.dataset.region;
    renderLib();
    $('#lib-rhythm').value = c.dataset.region + '|' + c.dataset.rhythm;
    LIB.limit = 80;
    renderLib();
  });
  ['#lib-region', '#lib-rhythm'].forEach(id => $(id).addEventListener('change', () => {
    if (id === '#lib-region') $('#lib-rhythm').value = '';
    LIB.limit = 80;
    renderLib();
  }));

  /* Kit del ritmo: un sonido de cada instrumento (por nombre de archivo) en Perc 1–8. */
  const stemOf = n => n.replace(/\.[^.]+$/, '').toLowerCase().replace(/[\s_\-.]*\d+$/, '').replace(/[\s_\-.]*(loop|solo|take|v)$/, '');
  $('#lib-kit').addEventListener('click', async () => {
    const rhythm = $('#lib-rhythm').value;
    if (!rhythm) return;
    const items = MF.lib.list().filter(m => { const c = MF.lib.classify(m); return (c.region + '|' + c.rhythm) === rhythm; })
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    const groups = new Map();
    items.forEach(m => { const k = stemOf(m.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); });
    setStatus('Montando el kit…', 'busy');
    const picks = [];
    let loops = 0;
    for (const members of groups.values()) {
      if (picks.length >= MF.PLANES.length) break;
      const m = members[0];
      try {
        const buf = await MF.lib.getBuffer(m.id);
        if (buf.duration > 4) { loops++; continue; } // audios largos: mejor como clip
        const alts = [];
        for (const x of members.slice(1, 5)) { // el resto del mismo instrumento pasa a variantes (round-robin)
          try { const b = await MF.lib.getBuffer(x.id); if (b.duration <= 4) alts.push([x, b]); } catch (e) { /* se omite */ }
        }
        picks.push([m, buf, alts]);
      } catch (e) { /* se omite */ }
    }
    if (!picks.length) { setStatus('Ese ritmo solo tiene audios largos (loops). Colócalos con "Como clip largo en…".', 'error'); return; }
    remember();
    MF.PLANES.forEach((n, i) => {
      if (picks[i]) {
        MF.audio.sample[n] = picks[i][1];
        const alts = picks[i][2].map(([x, b]) => { const id = Math.random().toString(36).slice(2, 8); MF.audio.altBuf[id] = b; return { id, name: x.name, lib: x.id }; });
        state.tracks[n].sample = { name: picks[i][0].name, lib: picks[i][0].id, alts };
        revealed[n] = true;
      }
    });
    paintAudio();
    changed();
    setStatus('Kit montado en Perc 1–' + picks.length + ': ' + picks.map(p => p[0].name.replace(/\.[^.]+$/, '')).join(', ') + '.' + (loops ? ' ' + loops + ' audios largos quedaron fuera (úsalos como clip).' : ''), 'ok');
  });

  async function importItems(items) {
    if (!items.length) return;
    const info = $('#lib-info');
    try {
      const r = await MF.lib.add(items, (i, n) => { info.textContent = 'Importando ' + i + ' de ' + n + '…'; });
      renderLib();
      let msg = r.added + ' sonidos añadidos a la biblioteca';
      if (r.skipped) msg += ', ' + r.skipped + ' ya estaban';
      if (r.ignored) msg += ', ' + r.ignored + ' archivos ignorados (no son audio)';
      if (r.failed) msg += ', ' + r.failed + ' fallaron (¿sin espacio?)';
      setStatus(msg + '.', r.failed ? 'error' : 'ok');
    } catch (err) {
      renderLib();
      setStatus('No se pudo importar: ' + err.message, 'error');
    }
  }
  const pathOf = f => f.webkitRelativePath || f.name;
  $('#lib-folder').addEventListener('click', () => $('#lib-in-folder').click());
  $('#lib-files').addEventListener('click', () => $('#lib-in-files').click());
  ['#lib-in-folder', '#lib-in-files'].forEach(id => $(id).addEventListener('change', e => {
    const items = Array.from(e.target.files).map(f => ({ file: f, path: pathOf(f) }));
    e.target.value = '';
    importItems(items);
  }));
  const libPanel = $('#libpanel');
  ['dragenter', 'dragover'].forEach(t => libPanel.addEventListener(t, e => { e.preventDefault(); libPanel.classList.add('drag'); }));
  libPanel.addEventListener('dragleave', e => { if (!libPanel.contains(e.relatedTarget)) libPanel.classList.remove('drag'); });
  libPanel.addEventListener('drop', async e => {
    e.preventDefault();
    libPanel.classList.remove('drag');
    importItems(await MF.lib.fromDrop(e.dataTransfer));
  });
  $('#lib-search').addEventListener('input', () => { LIB.limit = 80; renderLib(); });
  $('#lib-cat').addEventListener('change', () => { LIB.limit = 80; renderLib(); });
  $('#lib-clear').addEventListener('click', async () => {
    if (!MF.lib.list().length) return;
    if (!confirm('¿Vaciar toda la biblioteca de sonidos de este navegador? Los proyectos conservan los nombres, pero habrá que volver a importar los archivos.')) return;
    await MF.lib.clear();
    renderLib();
    setStatus('Biblioteca vaciada.', '');
  });

  $('#lib-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'), row = e.target.closest('.lrow');
    if (!b) return;
    if (b.dataset.a === 'more') { LIB.limit += 80; renderLib(); return; }
    if (!row) return;
    const id = row.dataset.id;
    try {
      if (b.dataset.a === 'play') await MF.lib.audition(id);
      else if (b.dataset.a === 'del') { await MF.lib.remove(id); renderLib(); }
    } catch (err) { setStatus(err.message, 'error'); }
  });
  $('#lib-list').addEventListener('change', async e => {
    const sel = e.target.closest('select[data-a="assign"]'), row = e.target.closest('.lrow');
    if (!sel || !row || !sel.value) return;
    const lane = sel.value, id = row.dataset.id;
    sel.value = '';
    try {
      const buf = await MF.lib.getBuffer(id);
      const m = MF.lib.get(id);
      if (lane.startsWith('clip:')) {
        const n = lane.slice(5), barSec = (60 / state.bpm) * 4;
        remember();
        MF.audio.clip[n] = buf;
        state.tracks[n].clip = { name: m.name, lib: id, start: 1, bars: Math.max(1, Math.min(MF.MAX_BARS, Math.round(buf.duration / barSec))), bpm: 0 };
        paintAudio();
        changed();
        setStatus(m.name + ' colocado como clip en ' + laneName(n) + ' (' + buf.duration.toFixed(1) + ' s). Ajusta inicio, compases y BPM original en "Audio importado".', 'ok');
        return;
      }
      remember();
      MF.audio.sample[lane] = buf;
      state.tracks[lane].sample = { name: m.name, lib: id };
      if (MF.PLANES.includes(lane)) revealed[lane] = true;
      paintAudio();
      changed();
      MF.lib.audition(id).catch(() => {});
      setStatus(m.name + ' asignado a ' + MF.LABELS[lane] + '. Pinta golpes en esa pista del secuenciador.', 'ok');
    } catch (err) { setStatus(err.message, 'error'); }
  });

  /* Tras cargar un proyecto o recargar la página: vuelve a decodificar las muestras de la biblioteca. */
  async function restoreLib() {
    let any = false;
    for (const n of MF.TRACKS) {
      const smp = state.tracks[n].sample;
      if (!smp || !smp.lib || MF.audio.sample[n] || !MF.lib.get(smp.lib)) continue;
      try {
        const full = await MF.lib.getBuffer(smp.lib);
        MF.audio.sample[n] = smp.cut ? MF.dsp.slice(full, smp.cut[0], smp.cut[1]) : full;
        any = true;
      } catch (e) { /* queda marcada como faltante */ }
    }
    for (const n of MF.TRACKS) {
      const sp = state.tracks[n].sample;
      for (const a of (sp && sp.alts) || []) {
        if (!a.lib || MF.audio.altBuf[a.id] || !MF.lib.get(a.lib)) continue;
        try { MF.audio.altBuf[a.id] = await MF.lib.getBuffer(a.lib); any = true; } catch (e) { /* faltante */ }
      }
    }
    for (const n of MF.TRACKS) {
      const c = state.tracks[n].clip;
      if (!c || !c.lib || MF.audio.clip[n] || !MF.lib.get(c.lib)) continue;
      try { MF.audio.clip[n] = await MF.lib.getBuffer(c.lib); any = true; } catch (e) { /* queda marcada como faltante */ }
    }
    if (any) paintAudio();
  }

  /* ---------- audio importado ---------- */
  let audioTarget = null;
  function pickAudio(track, kind) {
    audioTarget = { track, kind };
    $('#file-audio').click();
  }
  $('#file-audio').addEventListener('change', async e => {
    const f = e.target.files[0], tg = audioTarget;
    e.target.value = '';
    if (!f || !tg) return;
    setStatus('Decodificando ' + f.name + '…', 'busy');
    try {
      const buf = await MF.decodeAudio(f);
      remember();
      const tr = state.tracks[tg.track];
      if (tg.kind === 'alt') {
        if (!tr.sample) throw new Error('Carga primero un sonido en esa pista.');
        if ((tr.sample.alts || []).length >= 4) throw new Error('Máximo 4 variantes por pista.');
        const id = Math.random().toString(36).slice(2, 8);
        MF.audio.altBuf[id] = buf;
        tr.sample.alts = (tr.sample.alts || []).concat([{ id, name: f.name }]);
        paintAudio(); changed();
        setStatus('Variante añadida a ' + MF.LABELS[tg.track] + ': ' + f.name + '.', 'ok');
        return;
      }
      MF.audio[tg.kind][tg.track] = buf;
      if (tg.kind === 'sample') tr.sample = { name: f.name };
      else {
        const barSec = (60 / state.bpm) * 4;
        tr.clip = { name: f.name, start: 1, bars: Math.max(1, Math.min(MF.MAX_BARS, Math.round(buf.duration / barSec))), bpm: 0 };
      }
      paintAudio();
      changed();
      setStatus((tg.kind === 'sample' ? 'Sonido' : 'Clip') + ' cargado en ' + MF.LABELS[tg.track] + ': ' + f.name + ' (' + buf.duration.toFixed(1) + ' s).', 'ok');
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  /* BPM probable de un clip: lo pone como "BPM original" y ajusta los compases. */
  function detectClipBpm(track) {
    const buf = MF.audio.clip[track], c = state.tracks[track].clip;
    if (!buf || !c) { setStatus('Ese clip no está cargado.', 'error'); return; }
    const r = MF.dsp.detectBpm(buf);
    if (!r) { setStatus('No pude detectar un pulso claro en ese audio. Escribe el BPM original a mano.', 'error'); return; }
    remember();
    c.bpm = r.bpm; c.bars = Math.max(1, Math.min(MF.MAX_BARS, r.bars)); c.keep = true;
    paintAudio(); changed();
    setStatus('BPM detectado: ' + r.bpm + ' (' + r.bars + ' compases). El clip ahora sigue el tempo del proyecto (' + state.bpm + '). Si suena a la mitad o al doble, corrige el BPM original.', 'ok');
  }

  /* Corta un loop en sus golpes y los reparte en las pistas Perc 1–8, con el ritmo del primer compás. */
  function chopClip(track) {
    const buf = MF.audio.clip[track], c = state.tracks[track].clip;
    if (!buf || !c) { setStatus('Ese clip no está cargado.', 'error'); return; }
    const hits = MF.dsp.onsets(buf, MF.PLANES.length);
    if (hits.length < 2) { setStatus('No encontré golpes separados en ese audio. Prueba con un loop más percusivo.', 'error'); return; }
    const det = c.bpm > 0 ? null : MF.dsp.detectBpm(buf);
    const bpm = c.bpm > 0 ? c.bpm : (det ? det.bpm : state.bpm);
    const stepSec = 60 / bpm / 4;
    remember();
    const pat = state.bank[state.slot];
    MF.PLANES.forEach(n => pat[n].fill(0));
    hits.forEach((t0, k) => {
      const n = MF.PLANES[k];
      const t1 = Math.min(hits[k + 1] != null ? hits[k + 1] : buf.duration, t0 + 1.5, buf.duration);
      MF.audio.sample[n] = MF.dsp.slice(buf, t0, t1);
      const meta = { name: c.name.replace(/\.[^.]+$/, '') + ' · ' + (k + 1) };
      if (c.lib) { meta.lib = c.lib; meta.cut = [t0, t1]; }
      state.tracks[n].sample = meta;
      const step = Math.round(t0 / stepSec);
      if (step >= 0 && step < MF.STEPS) pat[n][step] = 1;
      revealed[n] = true;
    });
    MF.PLANES.forEach(n => paintTrack(n)); paintAudio(); paintMasks(); changed();
    setStatus('Loop cortado en ' + hits.length + ' pads (Perc 1–' + hits.length + ') con su ritmo del primer compás, a ' + bpm + ' BPM. Quita el clip original si solo quieres los pads.' + (c.lib ? '' : ' Estos pads no vienen de la biblioteca: tras recargar la página habrá que volver a cargarlos.'), 'ok');
  }

  function paintAudio() {
    const box = $('#audio-list');
    box.textContent = '';
    MF.TRACKS.forEach(n => {
      const t = state.tracks[n];
      [['sample', 'Sonido'], ['clip', 'Clip']].forEach(([kind, label]) => {
        const v = t[kind];
        if (!v) return;
        const row = el('div', 'arow');
        row.style.setProperty('--c', CH_COLOR(n));
        row.dataset.track = n; row.dataset.kind = kind;
        row.append(el('span', 'at', MF.LABELS[n] + ' · ' + label));
        const loaded = !!MF.audio[kind][n];
        row.append(el('span', 'an' + (loaded ? '' : ' miss'), loaded ? v.name : v.name + ' (vuelve a cargarlo)'));
        if (kind === 'clip') {
          [['start', 'Empieza en el compás', 1, MF.MAX_BARS, 1], ['bars', 'Dura (compases)', 1, MF.MAX_BARS, 1], ['bpm', 'BPM original (0 = sin ajuste)', 0, 300, 0.1]].forEach(([k, lab, min, max, step]) => {
            const l = el('label', null, lab), i = el('input');
            i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = v[k]; i.dataset.k = k;
            l.append(i); row.append(l);
          });
        }
        if (kind === 'sample') {
          const num = (k, lab, min, max, step, val) => {
            const l = el('label', null, lab), i = el('input');
            i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = val; i.dataset.s = k;
            l.append(i); return l;
          };
          const sel = (k, lab, opts, val) => {
            const l = el('label', null, lab), i = el('select'); i.dataset.s = k;
            opts.forEach(([v, t2]) => { const o = el('option', null, t2); o.value = v; i.append(o); });
            i.value = String(val); l.append(i); return l;
          };
          row.append(
            num('tune', 'Afinación (semitonos)', -24, 24, 0.5, v.tune || 0),
            num('att', 'Ataque (ms)', 0, 500, 1, v.att || 0),
            num('dec', 'Caída (ms, 0 = natural)', 0, 4000, 10, v.dec || 0),
            num('human', 'Humanizar (0–1)', 0, 1, 0.05, v.human || 0),
            sel('choke', 'Grupo de corte', [['0', 'Ninguno'], ['1', 'A'], ['2', 'B'], ['3', 'C'], ['4', 'D']], v.choke || 0),
            sel('mode', 'Variantes', [['rr', 'Round-robin'], ['vel', 'Por velocidad']], v.mode || 'rr')
          );
          const rl = el('label', null, 'Invertir'), rc = el('input'); rc.type = 'checkbox'; rc.checked = !!v.rev; rc.dataset.s = 'rev';
          rl.append(rc); row.append(rl);
          (v.alts || []).forEach(a => {
            const ok = !!MF.audio.altBuf[a.id];
            const chip = el('span', 'an alt' + (ok ? '' : ' miss'), '+ ' + (ok ? a.name : a.name + ' (vuelve a cargarlo)'));
            const x = el('button', 'btn', '✕'); x.type = 'button'; x.dataset.altrm = a.id; x.title = 'Quitar variante';
            row.append(chip, x);
          });
          if ((v.alts || []).length < 4) {
            const add = el('button', 'btn', '+ Variante'); add.type = 'button'; add.dataset.altadd = '1';
            add.title = 'Otro golpe del mismo instrumento: suenan en round-robin o según la velocidad';
            row.append(add);
          }
        }
        if (kind === 'clip') {
          const kl = el('label', null, 'Mantener tono'), kc = el('input'); kc.type = 'checkbox'; kc.checked = v.keep !== false; kc.dataset.k = 'keep';
          kl.title = 'Ajusta el clip al tempo del proyecto sin cambiar su tono (time-stretch, entre 0.5x y 2x)';
          kl.append(kc); row.append(kl);
          const db = el('button', 'btn', 'Detectar BPM'); db.type = 'button'; db.dataset.detect = '1';
          const cb = el('button', 'btn', 'Cortar en pads'); cb.type = 'button'; cb.dataset.chop = '1';
          cb.title = 'Separa los golpes del loop y los reparte en Perc 1–8 con su ritmo original';
          row.append(db, cb);
        }
        const rm = el('button', 'btn', 'Quitar'); rm.type = 'button'; rm.dataset.rm = '1';
        row.append(rm);
        box.append(row);
      });
    });
  }
  $('#audio-list').addEventListener('click', e => {
    const row0 = e.target.closest('.arow');
    if (row0 && e.target.closest('[data-altadd]')) { pickAudio(row0.dataset.track, 'alt'); return; }
    if (row0 && e.target.closest('[data-detect]')) { detectClipBpm(row0.dataset.track); return; }
    if (row0 && e.target.closest('[data-chop]')) { chopClip(row0.dataset.track); return; }
    const ar = e.target.closest('[data-altrm]');
    if (ar && row0) {
      remember();
      const sp = state.tracks[row0.dataset.track].sample;
      sp.alts = (sp.alts || []).filter(x => x.id !== ar.dataset.altrm);
      paintAudio(); changed();
      return;
    }
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    const row = b.closest('.arow');
    remember();
    state.tracks[row.dataset.track][row.dataset.kind] = null;
    // el audio decodificado se conserva en memoria para que Deshacer lo recupere
    paintAudio(); changed();
  });
  $('#audio-list').addEventListener('change', e => {
    const si = e.target.closest('[data-s]'), srow = e.target.closest('.arow');
    if (si && srow) {
      remember();
      const t = state.tracks[srow.dataset.track];
      const val = si.type === 'checkbox' ? si.checked : (si.tagName === 'SELECT' && si.dataset.s === 'mode' ? si.value : +si.value);
      t.sample = MF.sanitize({ tracks: { [srow.dataset.track]: { sample: Object.assign({}, t.sample, { [si.dataset.s]: val }) } } }, state).tracks[srow.dataset.track].sample;
      paintAudio(); changed();
      return;
    }
    const i = e.target.closest('input[data-k]'), row = e.target.closest('.arow');
    if (!i || !row) return;
    remember();
    const t = state.tracks[row.dataset.track];
    const cv = i.type === 'checkbox' ? i.checked : +i.value;
    t.clip = MF.sanitize({ tracks: { [row.dataset.track]: { clip: Object.assign({}, t.clip, { [i.dataset.k]: cv }) } } }, state).tracks[row.dataset.track].clip;
    paintAudio(); changed();
  });

  function drawMeters() {
    if (!player.playing || !player.engine) {
      Object.keys(strips).forEach(n => { strips[n].mi.style.height = '0'; });
      $('#lufs').textContent = 'pico —';
      return;
    }
    const peak = an => {
      const d = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(d);
      let p = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
      return p;
    };
    MF.TRACKS.forEach(n => {
      const an = player.engine.meters[n];
      if (an) strips[n].mi.style.height = Math.min(100, peak(an) * 100) + '%';
    });
    if (player.engine.analyser) {
      const p = peak(player.engine.analyser);
      strips.master.mi.style.height = Math.min(100, p * 100) + '%';
      $('#lufs').textContent = 'pico ' + (p > 0 ? (20 * Math.log10(p)).toFixed(1) : '−∞') + ' dBFS';
    }
    requestAnimationFrame(drawMeters);
  }

  /* Cutoff en escala logarítmica: slider 0..100 <-> 60..9000 Hz */
  const hzToSlider = hz => (100 * Math.log(hz / 60)) / Math.log(150);
  const sliderToHz = v => 60 * Math.pow(150, v / 100);

  /* ---------- sincronizar estado -> pantalla ---------- */
  function paintTrack(name) {
    const tr = state.tracks[name], r = rows[name];
    r.mute.classList.toggle('active', tr.mute);
    if (r.voiceSel) r.voiceSel.value = tr.voice || '';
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

  /* Pistas apagadas en la sección que se está viendo (la que suena o la seleccionada). */
  function viewSection() {
    if (state.mode !== 'song') return null;
    const i = player.playing && liveSec >= 0 ? liveSec : selSec;
    const sec = state.song.sections[i];
    return sec && sec.pattern === state.slot ? sec : null;
  }
  function paintMasks() {
    const sec = viewSection();
    MF.TRACKS.forEach(n => rows[n].el.classList.toggle('off', !!sec && sec.layers[n] === false));
  }

  function paintSlots() {
    const box = $('#slots');
    Array.from(box.children).forEach((b, i) => {
      b.classList.toggle('on', i === state.slot);
      b.classList.toggle('has', !MF.isEmptyPattern(state.bank[i]));
      b.setAttribute('aria-pressed', i === state.slot ? 'true' : 'false');
    });
  }

  /* ---------- canción: línea de tiempo y editor de sección ---------- */
  let selSec = 0;
  let timelineBlocks = [];

  function paintSong() {
    const secs = state.song.sections;
    if (selSec >= secs.length) selSec = Math.max(0, secs.length - 1);
    $('#mode-loop').setAttribute('aria-pressed', state.mode === 'loop' ? 'true' : 'false');
    $('#mode-song').setAttribute('aria-pressed', state.mode === 'song' ? 'true' : 'false');
    $('#mode-loop').classList.toggle('on', state.mode === 'loop');
    $('#mode-song').classList.toggle('on', state.mode === 'song');
    $('#repeat').checked = !!state.repeat;
    const total = MF.songBars(state);
    $('#song-info').textContent = secs.length
      ? secs.length + ' secciones · ' + total + ' compases · ' + fmtTime(MF.songSeconds(state))
      : 'sin secciones';
    $('#song-empty').hidden = secs.length > 0;
    $('#sec-editor').hidden = secs.length === 0;

    const tl = $('#timeline');
    tl.textContent = '';
    timelineBlocks = secs.map((sec, i) => {
      const b = el('button', 'block pat-' + sec.pattern + (i === selSec ? ' sel' : ''));
      b.type = 'button';
      b.setAttribute('role', 'listitem');
      b.style.setProperty('--bars', sec.bars);
      b.dataset.i = i;
      const t = el('span', 'bt', MF.LETTERS[sec.pattern]);
      b.append(t, el('span', 'bn', sec.name), el('span', 'bb', sec.bars + ' c.'));
      const prog = el('span', 'prog');
      b.append(prog);
      tl.append(b);
      return { el: b, prog };
    });
    if (player.playing && liveSec >= 0 && timelineBlocks[liveSec]) timelineBlocks[liveSec].el.classList.add('live');
    paintEditor();
  }

  function fmtTime(sec) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  function paintEditor() {
    const sec = state.song.sections[selSec];
    if (!sec) return;
    $('#sec-name').value = sec.name;
    const bars = $('#sec-bars');
    if (!Array.from(bars.options).some(o => +o.value === sec.bars)) {
      const o = el('option', null, String(sec.bars));
      const after = Array.from(bars.options).find(x => +x.value > sec.bars);
      bars.insertBefore(o, after || null);
    }
    bars.value = sec.bars;
    $('#sec-pattern').value = sec.pattern;
    $('#sec-crash').checked = sec.crash;
    $('#sec-riser').checked = sec.riser;
    $('#sec-fill').checked = sec.fill;
    const box = $('#sec-layers');
    if (!box.children.length) {
      MF.TRACKS.forEach(n => {
        const b = el('button', 'layer', MF.LABELS[n]);
        b.type = 'button';
        b.dataset.layer = n;
        b.style.setProperty('--c', MF.DRUMS.includes(n) ? 'var(--drum)' : (n === 'bass' ? 'var(--bass)' : 'var(--lead)'));
        box.append(b);
      });
    }
    Array.from(box.children).forEach(b => {
      b.setAttribute('aria-pressed', sec.layers[b.dataset.layer] !== false ? 'true' : 'false');
      b.hidden = MF.PLANES.includes(b.dataset.layer) && !laneUsed(b.dataset.layer);
      if (MF.PLANES.includes(b.dataset.layer)) b.textContent = laneName(b.dataset.layer);
    });
  }

  function secEdit(fn) {
    const sec = state.song.sections[selSec];
    if (!sec) return;
    remember();
    fn(sec);
    paintSong();
    paintMasks();
    changed();
  }

  function selectSection(i) {
    selSec = i;
    const sec = state.song.sections[i];
    if (sec && !player.playing && sec.pattern !== state.slot) {
      state.slot = sec.pattern;
      MF.bind(state);
      paintSlots();
      MF.TRACKS.forEach(paintTrack);
    }
    paintSong();
    paintMasks();
  }

  $('#timeline').addEventListener('click', e => {
    const b = e.target.closest('.block');
    if (b) selectSection(+b.dataset.i);
  });
  $('#timeline').addEventListener('dblclick', e => {
    const b = e.target.closest('.block');
    if (b) playFrom(+b.dataset.i);
  });

  function playFrom(i) {
    if (player.playing) player.stop();
    state.mode = 'song';
    paintSong();
    player.start({ sec: i });
  }

  $('#sec-name').addEventListener('change', e => secEdit(s => { s.name = e.target.value.trim().slice(0, 24) || s.name; }));
  $('#sec-bars').addEventListener('change', e => secEdit(s => {
    const others = MF.songBars(state) - s.bars;
    s.bars = Math.max(1, Math.min(+e.target.value, MF.MAX_BARS - others));
  }));
  $('#sec-pattern').addEventListener('change', e => {
    secEdit(s => { s.pattern = +e.target.value; });
    selectSection(selSec);
  });
  $('#sec-crash').addEventListener('change', e => secEdit(s => { s.crash = e.target.checked; }));
  $('#sec-riser').addEventListener('change', e => secEdit(s => { s.riser = e.target.checked; }));
  $('#sec-fill').addEventListener('change', e => secEdit(s => { s.fill = e.target.checked; }));
  $('#sec-layers').addEventListener('click', e => {
    const b = e.target.closest('.layer');
    if (b) secEdit(s => { s.layers[b.dataset.layer] = s.layers[b.dataset.layer] === false; });
  });
  $('#sec-left').addEventListener('click', () => {
    const a = state.song.sections;
    if (selSec > 0) { remember(); [a[selSec - 1], a[selSec]] = [a[selSec], a[selSec - 1]]; selSec--; paintSong(); changed(); }
  });
  $('#sec-right').addEventListener('click', () => {
    const a = state.song.sections;
    if (selSec < a.length - 1) { remember(); [a[selSec + 1], a[selSec]] = [a[selSec], a[selSec + 1]]; selSec++; paintSong(); changed(); }
  });
  $('#sec-dup').addEventListener('click', () => {
    const a = state.song.sections, s = a[selSec];
    if (!s || a.length >= MF.MAX_SECTIONS || MF.songBars(state) + s.bars > MF.MAX_BARS) {
      setStatus('No caben más compases (máximo ' + MF.MAX_BARS + ').', 'error');
      return;
    }
    remember();
    a.splice(selSec + 1, 0, MF.clone(s));
    selSec++;
    paintSong(); changed();
  });
  $('#sec-del').addEventListener('click', () => {
    const a = state.song.sections;
    if (!a.length) return;
    remember();
    a.splice(selSec, 1);
    if (!a.length) state.mode = 'loop';
    paintSong(); paintMasks(); changed();
  });
  $('#sec-add').addEventListener('click', () => {
    const a = state.song.sections;
    const bars = Math.min(8, MF.MAX_BARS - MF.songBars(state));
    if (a.length >= MF.MAX_SECTIONS || bars < 1) { setStatus('No caben más secciones (máximo ' + MF.MAX_BARS + ' compases).', 'error'); return; }
    remember();
    const layers = {};
    MF.TRACKS.forEach(n => { layers[n] = true; });
    a.push({ name: 'Sección ' + (a.length + 1), bars, pattern: state.slot, layers, crash: false, riser: false, fill: false });
    selSec = a.length - 1;
    paintSong(); changed();
  });
  $('#sec-play').addEventListener('click', () => playFrom(selSec));

  $('#mode-loop').addEventListener('click', () => setMode('loop'));
  $('#mode-song').addEventListener('click', () => {
    if (!state.song.sections.length) { setStatus('Primero crea una canción: pídesela a la IA o añade secciones.', 'error'); return; }
    setMode('song');
  });
  function setMode(m) {
    state.mode = m;
    paintSong(); paintMasks(); changed();
  }
  $('#repeat').addEventListener('change', e => { state.repeat = e.target.checked; changed(); });

  /* ---------- patrones A–D ---------- */
  function buildSlots() {
    MF.LETTERS.forEach((L, i) => {
      const b = el('button', 'seg-btn', L);
      b.type = 'button';
      b.title = 'Editar el patrón ' + L;
      b.addEventListener('click', () => {
        state.slot = i;
        MF.bind(state);
        paintSlots();
        MF.TRACKS.forEach(paintTrack);
        paintMasks();
        changed();
      });
      $('#slots').append(b);
    });
  }
  $('#copy-to').addEventListener('change', e => {
    const to = e.target.value;
    e.target.value = '';
    if (to === '') return;
    replaceState(MF.copySlot(state, +to));
    setStatus('Patrón ' + MF.LETTERS[state.slot] + ' copiado a ' + MF.LETTERS[+to] + '.', '');
  });

  function sync() {
    $('#bpm').value = state.bpm;
    $('#bpm-out').textContent = state.bpm;
    $('#swing').value = state.swing;
    $('#swing-out').textContent = state.swing;
    $('#root').value = state.root;
    $('#scale').value = state.scale;
    ['delay', 'reverb', 'drive', 'sidechain', 'master'].forEach(k => { $('#fx-' + k).value = state.fx[k]; });
    $('#pattern-name').textContent = state.name;
    paintSlots();
    paintSong();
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
    paintMasks();
    paintAudio();
    changed();
    restoreLib();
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
  $('#btn-mutate').addEventListener('click', () => { replaceState(MF.mutate(state, 0.18)); setStatus('Patrón ' + MF.LETTERS[state.slot] + ' mutado.', ''); });
  $('#btn-random').addEventListener('click', () => {
    const kind = styleKind();
    replaceState(MF.generate(MF.randomStyleKey(), state, kind));
    selSec = 0;
    paintSong();
    setStatus((kind === 'song' ? 'Nueva canción al azar: ' : 'Nuevo patrón al azar: ') + state.name + '.', '');
  });
  $('#btn-clear').addEventListener('click', () => {
    replaceState(MF.clearSlot(state));
    setStatus('Patrón ' + MF.LETTERS[state.slot] + ' vaciado.', '');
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

  function currentKind() {
    const r = document.querySelector('input[name="kind"]:checked');
    return r ? r.value : 'song';
  }

  // Los estilos rápidos crean música: con "Solo la mezcla" generan una canción completa.
  function styleKind() { const k = currentKind(); return k === 'mix' ? 'song' : k; }

  function colombiaHint(key) {
    return key === 'cumbia' || key === 'champeta'
      ? ' Asigna muestras de tu biblioteca a Perc 1–4 (llamador, tambor alegre, tambora, guache) para oír la percusión.' : '';
  }

  function buildChips() {
    MF.STYLE_LIST.forEach(st => {
      const b = el('button', 'chip', st.label);
      b.type = 'button';
      b.addEventListener('click', () => {
        const kind = styleKind();
        replaceState(MF.generate(st.key, state, kind));
        selSec = 0;
        paintSong();
        setStatus((kind === 'song' ? 'Canción de ' : 'Patrón de ') + st.label + ' generado localmente.' + colombiaHint(st.key), '');
      });
      $('#chips').append(b);
    });
  }

  /* Respuesta de Claude -> estado. Con kind 'pattern' solo se toma patterns.A y va al patrón en edición. */
  function applyAi(patch, kind) {
    if (kind === 'mix') {
      return MF.sanitize({ mixer: patch.mixer, fx: patch.fx, synth: patch.synth, mode: state.mode }, state);
    }
    if (kind === 'pattern') {
      const L = MF.LETTERS[state.slot];
      const p = patch.patterns && (patch.patterns.A || patch.patterns[L]);
      const one = Object.assign({}, patch, { patterns: p ? { [L]: p } : {}, mode: state.mode });
      delete one.sections; delete one.song; delete one.bank;
      return MF.sanitize(one, state);
    }
    return MF.sanitize(patch, state);
  }

  function refreshKeyState() {
    $('#key-state').textContent = MF.ai.hasKey()
      ? 'Clave guardada en este navegador: Claude compondrá tus peticiones.'
      : 'Sin clave: se usa el generador local por palabras clave.';
  }

  async function onGenerate() {
    const text = $('#prompt').value.trim();
    if (!text) { setStatus('Escribe qué música quieres, o elige un ritmo y un género y pulsa "Generar con este ritmo".', 'error'); return; }
    const btn = $('#btn-generate');
    const kind = currentKind();
    btn.disabled = true;
    try {
      if (kind === 'mix' && !MF.ai.hasKey()) {
        const r = MF.localMix(text, state);
        replaceState(r.state);
        setStatus('Mezcla local: ' + r.notes.join(', ') + '. Con una API key, Claude mezcla a medida.', 'ok');
        return;
      }
      if (MF.ai.hasKey()) {
        setStatus('Claude está componiendo…', 'busy');
        try {
          let measured = null;
          if (kind === 'mix') {
            try { measured = MF.dsp.analyze(await MF.renderBuffer(state, exportInfo().bars)); MF.lastAnalysis = measured; } catch (e) { /* sin análisis */ }
          }
          const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 120000);
          let patch;
          try { patch = await MF.ai.ask(text, state, kind, ctl.signal, measured); }
          catch (e) { throw ctl.signal.aborted ? new Error('Claude tardó más de 2 minutos en responder') : e; }
          finally { clearTimeout(timer); }
          replaceState(applyAi(patch, kind));
          if (kind !== 'mix') { selSec = 0; paintSong(); }
          setStatus(kind === 'mix' ? 'Mezcla ajustada por Claude.' : 'Listo: ' + state.name + ' · compuesto por Claude.', 'ok');
          return;
        } catch (err) {
          if (kind === 'mix') {
            const r = MF.localMix(text, state);
            replaceState(r.state);
            setStatus('No pude hablar con Claude (' + err.message + '). Mezcla local: ' + r.notes.join(', ') + '.', 'error');
            return;
          }
          const local = MF.localGenerate(text, state, kind);
          replaceState(local.state);
          selSec = 0;
          paintSong();
          setStatus('No pude hablar con Claude (' + err.message + '). Usé el generador local: ' + local.style + '.', 'error');
          return;
        }
      }
      const local = MF.localGenerate(text, state, kind);
      replaceState(local.state);
      selSec = 0;
      paintSong();
      setStatus('Generador local (sin API key): interpreté "' + local.style + '". Conecta una clave para que Claude componga a medida.' +
        colombiaHint(local.style.toLowerCase()), 'ok');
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

  function exportInfo() {
    const song = state.mode === 'song' && state.song.sections.length > 0;
    const bars = song ? MF.songBars(state) : +$('#bars').value;
    const base = (state.name || 'cancion').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'cancion';
    return { song, bars, base: 'music_factory_' + base + '_' + state.bpm + 'bpm' };
  }

  async function runExport(btnId, label, work) {
    const btn = $(btnId), info = exportInfo();
    document.querySelectorAll('.exportbar .btn').forEach(b => { b.disabled = true; });
    setStatus(label + ' (' + info.bars + ' compases)…', 'busy');
    try {
      await work(info);
    } catch (err) {
      setStatus('No se pudo exportar: ' + err.message, 'error');
    } finally {
      document.querySelectorAll('.exportbar .btn').forEach(b => { b.disabled = false; });
      btn.blur();
    }
  }

  $('#btn-export').addEventListener('click', () => runExport('#btn-export', 'Renderizando la mezcla', async info => {
    const tv = $('#master-target').value, target = tv === '' ? null : +tv;
    const blob = await MF.renderWav(state, info.bars, target);
    download(info.base + '.wav', blob);
    const m = blob.mastering;
    setStatus('WAV exportado: ' + (info.song ? 'canción completa' : 'bucle') + ' de ' + info.bars + ' compases a ' + state.bpm + ' bpm.' +
      (m ? ' Volumen: ' + (m.before != null ? m.before.toFixed(1) : '—') + ' → ' + (m.after != null ? m.after.toFixed(1) : '—') + ' LUFS, pico ' + m.peak.toFixed(1) + ' dBFS.' : ''), 'ok');
  }));

  /* Informe de mezcla: nivel, pico y balance por bandas, con sugerencias. */
  function showReport(a) {
    const box = $('#mix-report');
    box.hidden = false;
    box.textContent = '';
    const head = el('div', 'mr-head');
    head.append(
      el('span', null, 'Volumen ' + (a.lufs != null ? a.lufs.toFixed(1) + ' LUFS' : '—')),
      el('span', null, 'Pico ' + a.peakDb.toFixed(1) + ' dBFS'),
      el('span', null, 'Crest ' + a.crest.toFixed(1) + ' dB')
    );
    box.append(head);
    const maxPct = Math.max.apply(null, a.bands.map(b => b.pct)) || 1;
    a.bands.forEach(b => {
      const row = el('div', 'mr-band');
      const bar = el('i'); bar.style.width = (b.pct / maxPct * 100) + '%';
      row.append(el('span', null, b.label), bar, el('b', null, b.pct.toFixed(1) + '%'));
      box.append(row);
    });
    const ul = el('ul', 'mr-tips');
    MF.dsp.advice(a).forEach(t => ul.append(el('li', null, t)));
    box.append(ul, el('p', 'hint', 'Sugerencias orientativas: son reglas generales, tu oído decide.'));
  }
  $('#btn-analyze').addEventListener('click', () => runExport('#btn-analyze', 'Analizando la mezcla', async info => {
    const a = MF.dsp.analyze(await MF.renderBuffer(state, info.bars));
    MF.lastAnalysis = a;
    showReport(a);
    setStatus('Análisis listo: ' + (a.lufs != null ? a.lufs.toFixed(1) + ' LUFS, ' : '') + 'pico ' + a.peakDb.toFixed(1) + ' dBFS.', 'ok');
  }));
  $('#btn-stems').addEventListener('click', () => runExport('#btn-stems', 'Renderizando stems', async info => {
    const blob = await MF.renderStems(state, info.bars, t => setStatus(t + '…', 'busy'));
    download(info.base + '_stems.zip', blob);
    setStatus('Stems exportados en un ZIP: mezcla y una pista por instrumento, alineadas desde el compás 1.', 'ok');
  }));
  $('#btn-midi').addEventListener('click', () => runExport('#btn-midi', 'Generando MIDI', async info => {
    download(info.base + '.mid', MF.exportMidi(state, info.bars));
    setStatus('MIDI exportado: una pista por instrumento (batería en el canal 10).', 'ok');
  }));

  $('#btn-save').addEventListener('click', () => {
    download('music_factory_proyecto.json', new Blob([JSON.stringify(MF.serialize(state), null, 2)], { type: 'application/json' }));
  });
  $('#btn-load').addEventListener('click', () => $('#file-load').click());
  $('#file-load').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      replaceState(MF.sanitize(JSON.parse(await f.text()), MF.defaultState()));
      selSec = 0;
      paintSong();
      setStatus('Proyecto cargado: ' + state.name + '.', 'ok');
    } catch (err) {
      setStatus('El archivo no es un proyecto válido.', 'error');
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
  buildMixer();
  buildSlots();
  MF.lib.init().then(() => { renderLib(); restoreLib(); });
  $('#api-model').value = MF.ai.getModel();
  refreshKeyState();
  sync();
  flatLine();
  setStatus('Escribe una idea y pulsa Generar, o elige un ritmo y un género y pulsa "Generar con este ritmo". Después, Espacio para reproducir.', '');

  MF.app = { state, player, replaceState, sync, paintSong, paintAudio, renderLib, styleKind, afterGenerate() { selSec = 0; paintSong(); }, remember, changed, setStatus };
})(window.MF);
