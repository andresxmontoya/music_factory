/* Music Factory — piano roll libre para el bajo y el lead.
 * Cada patrón (A–D) puede tener notas libres (paso, duración, nota MIDI, velocidad) por pista melódica.
 * Si una pista tiene notas libres en el patrón, suenan en lugar de la rejilla de grados. */
(function (MF) {
  'use strict';

  const KEYS_W = 58, CELL_W = 44, ROW_H = 14, LO = 24, HI = 96, VEL_H = 64;
  const W = KEYS_W + MF.STEPS * CELL_W, H = (HI - LO + 1) * ROW_H;
  const BLACK = [1, 3, 6, 8, 10];
  const NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
  const $ = s => document.querySelector(s);

  let track = 'bass', lastLen = 2, sel = null, drag = null, head = -1, sig = '', centered = '';
  let cv, vc, g, vg, wrap;
  const vxs = new WeakMap(); // posición de la barra de velocidad de cada nota

  const A = () => MF.app;
  const pat = () => A().state.bank[A().state.slot];
  const notes = () => pat().roll[track];
  const color = () => getComputedStyle(document.documentElement).getPropertyValue(track === 'bass' ? '--bass' : '--lead').trim() || '#2ec4b6';
  const nameOf = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);

  function scaleSet() {
    const s = A().state, iv = (MF.SCALES[s.scale] || MF.SCALES.menor).iv;
    return new Set(iv.map(i => (s.root + i) % 12));
  }
  /* Notas que suenan ahora desde la rejilla (se muestran como fantasma mientras no hay notas libres). */
  const ghost = () => MF.rollFromGrid(A().state, pat(), track);

  function setup() {
    cv = $('#roll-canvas'); vc = $('#roll-vel'); wrap = $('#roll-wrap');
    const dpr = window.devicePixelRatio || 1;
    [[cv, W, H], [vc, W, VEL_H]].forEach(([c, w, h]) => {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.style.width = w + 'px'; c.style.height = h + 'px';
      c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    });
    g = cv.getContext('2d'); vg = vc.getContext('2d');
  }

  function paint() {
    if (!g) return;
    const s = A().state, col = color(), inS = scaleSet(), roll = notes();
    g.clearRect(0, 0, W, H);
    for (let m = HI; m >= LO; m--) {
      const y = (HI - m) * ROW_H, pc = m % 12, black = BLACK.includes(pc);
      g.fillStyle = black ? '#101214' : '#15171a';
      if (inS.has(pc)) g.fillStyle = black ? '#17201f' : '#1a2523';
      g.fillRect(KEYS_W, y, W - KEYS_W, ROW_H);
      g.fillStyle = black ? '#26292e' : '#e9e7e2';
      g.fillRect(0, y, KEYS_W - 1, ROW_H - 1);
      if (pc === 0) { g.fillStyle = '#15110a'; g.font = '10px ui-monospace, monospace'; g.fillText(nameOf(m), 4, y + ROW_H - 4); }
      if (pc === (s.root % 12)) { g.fillStyle = col; g.fillRect(KEYS_W - 4, y + 2, 3, ROW_H - 5); } // tónica
      g.fillStyle = '#23272c';
      g.fillRect(KEYS_W, y + ROW_H - 1, W - KEYS_W, 1);
    }
    for (let i = 0; i <= MF.STEPS; i++) {
      g.fillStyle = i % 4 === 0 ? '#3a4048' : '#23272c';
      g.fillRect(KEYS_W + i * CELL_W, 0, 1, H);
    }
    const list = roll.length ? roll : ghost();
    const real = roll.length > 0;
    list.forEach(n => {
      const x = KEYS_W + n.s * CELL_W + 1, y = (HI - n.m) * ROW_H + 1, w = n.l * CELL_W - 2, h = ROW_H - 2;
      g.globalAlpha = real ? 0.35 + 0.65 * n.v : 0.35;
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
      if (!real) { g.strokeStyle = col; g.setLineDash([4, 3]); g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.setLineDash([]); }
      if (real && n === sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x, y, w, h); g.lineWidth = 1; }
      if (real && w > 30) { g.fillStyle = '#0b0c0d'; g.font = '10px ui-monospace, monospace'; g.fillText(nameOf(n.m), x + 4, y + h - 3); }
    });
    paintVel(roll, col);
    info(real, list.length);
  }

  function paintVel(roll, col) {
    vg.clearRect(0, 0, W, VEL_H);
    vg.fillStyle = '#15171a'; vg.fillRect(0, 0, W, VEL_H);
    vg.fillStyle = '#8c9198'; vg.font = '10px ui-monospace, monospace'; vg.fillText('Velocidad', 4, 14);
    for (let i = 0; i <= MF.STEPS; i++) { vg.fillStyle = i % 4 === 0 ? '#3a4048' : '#23272c'; vg.fillRect(KEYS_W + i * CELL_W, 0, 1, VEL_H); }
    const idx = {};
    roll.forEach(n => {
      const k = idx[n.s] = (idx[n.s] || 0) + 1;
      const x = KEYS_W + n.s * CELL_W + 4 + (k - 1) * 8, h = Math.round(n.v * (VEL_H - 8));
      vg.globalAlpha = n === sel ? 1 : 0.7;
      vg.fillStyle = col; vg.fillRect(x, VEL_H - 4 - h, 6, h);
      vg.globalAlpha = 1;
      vxs.set(n, x);
    });
  }

  function info(real, count) {
    const A_ = A().state, L = MF.LETTERS[A_.slot], nm = track === 'bass' ? 'Bajo' : 'Lead';
    $('#roll-info').textContent = real
      ? nm + ' · patrón ' + L + ': ' + count + (count === 1 ? ' nota libre' : ' notas libres')
      : (count ? nm + ' · patrón ' + L + ': suena la rejilla (' + count + ' notas). Haz clic para editar como piano roll.' : nm + ' · patrón ' + L + ': vacío. Haz clic para escribir una nota.');
    $('#roll-clear').disabled = !real;
    $('#roll-convert').disabled = real || !count;
    document.querySelectorAll('#roll-track button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === track ? 'true' : 'false'));
  }

  /* ---------- edición ---------- */
  const pos = e => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const cellOf = p => ({ step: Math.max(0, Math.min(MF.STEPS - 1, Math.floor((p.x - KEYS_W) / CELL_W))), m: Math.max(LO, Math.min(HI, HI - Math.floor(p.y / ROW_H))) });
  function noteAt(p) {
    const c = cellOf(p);
    const list = notes();
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i];
      if (n.m === c.m && p.x >= KEYS_W + n.s * CELL_W && p.x < KEYS_W + (n.s + n.l) * CELL_W) return n;
    }
    return null;
  }
  function audition(m) {
    try {
      const pl = A().player;
      pl.ensure();
      const eng = pl.engine, t = pl.ctx.currentTime + 0.01;
      eng[track](t, m, 0.28, A().state.tracks[track], 0.8);
    } catch (e) { /* sin audio todavía */ }
  }
  /* Antes de editar: si solo hay rejilla, se convierte a notas libres para no perder la melodía. */
  function ensureRoll() {
    if (!notes().length) { const gl = ghost(); if (gl.length) pat().roll[track] = gl; }
  }
  const sort = () => notes().sort((a, b) => a.s - b.s || a.m - b.m);
  const commit = () => { sort(); A().changed(); paint(); };

  function down(e) {
    cv.focus();
    const p = pos(e);
    if (p.x < KEYS_W) { audition(cellOf(p).m); return; }
    e.preventDefault();
    const c = cellOf(p);
    let n = noteAt(p);
    if (n && (e.button === 2 || e.altKey)) { A().remember(); pat().roll[track] = notes().filter(x => x !== n); sel = null; commit(); return; }
    if (e.button !== 0) return;
    A().remember();
    if (!n) {
      ensureRoll();
      n = { s: c.step, l: Math.min(lastLen, MF.STEPS - c.step), m: c.m, v: 0.9 };
      notes().push(n);
      audition(n.m);
      drag = { n, mode: 'resize', c0: c, s0: n.s, m0: n.m, l0: n.l, moved: true };
    } else {
      const edge = p.x > KEYS_W + (n.s + n.l) * CELL_W - 9;
      drag = { n, mode: edge ? 'resize' : 'move', c0: c, s0: n.s, m0: n.m, l0: n.l, moved: false };
      audition(n.m);
    }
    sel = n;
    cv.setPointerCapture(e.pointerId);
    paint();
  }
  function move(e) {
    if (!drag) {
      const p = pos(e), n = p.x >= KEYS_W ? noteAt(p) : null;
      cv.style.cursor = !n ? 'crosshair' : (p.x > KEYS_W + (n.s + n.l) * CELL_W - 9 ? 'ew-resize' : 'grab');
      return;
    }
    const c = cellOf(pos(e)), n = drag.n;
    if (drag.mode === 'resize') {
      n.l = Math.max(1, Math.min(MF.STEPS - n.s, c.step - n.s + 1));
      lastLen = n.l;
    } else {
      const s = Math.max(0, Math.min(MF.STEPS - 1, drag.s0 + c.step - drag.c0.step)), m = Math.max(LO, Math.min(HI, drag.m0 + c.m - drag.c0.m));
      if (m !== n.m) audition(m);
      n.s = s; n.m = m; n.l = Math.min(n.l, MF.STEPS - n.s);
    }
    drag.moved = true;
    paint();
  }
  function up() {
    if (!drag) return;
    drag = null;
    commit();
  }

  function velDown(e) {
    const r = vc.getBoundingClientRect(), x = e.clientX - r.left;
    let best = null, bd = 1e9;
    notes().forEach(n => { const d = Math.abs((vxs.has(n) ? vxs.get(n) + 3 : -999) - x); if (d < bd) { bd = d; best = n; } });
    if (!best || bd > 12) return;
    e.preventDefault();
    A().remember();
    sel = best;
    vc.setPointerCapture(e.pointerId);
    velSet(e, best);
    vc._drag = best;
  }
  function velSet(e, n) {
    const r = vc.getBoundingClientRect(), y = e.clientY - r.top;
    n.v = Math.round(Math.max(0.05, Math.min(1, (VEL_H - 4 - y) / (VEL_H - 8))) * 100) / 100;
    paint();
  }

  function key(e) {
    const n = sel;
    if (!n || !notes().includes(n)) return;
    let done = true;
    if (e.key === 'Delete' || e.key === 'Backspace') { A().remember(); pat().roll[track] = notes().filter(x => x !== n); sel = null; }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { A().remember(); n.m = Math.max(LO, Math.min(HI, n.m + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1))); audition(n.m); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { A().remember(); n.s = Math.max(0, Math.min(MF.STEPS - 1, n.s + (e.key === 'ArrowRight' ? 1 : -1))); n.l = Math.min(n.l, MF.STEPS - n.s); }
    else if (e.key === '[' || e.key === ']') { A().remember(); n.l = Math.max(1, Math.min(MF.STEPS - n.s, n.l + (e.key === ']' ? 1 : -1))); lastLen = n.l; }
    else done = false;
    if (done) { e.preventDefault(); commit(); }
  }

  function transpose(semi) {
    ensureRoll();
    const list = notes();
    if (!list.length) return;
    A().remember();
    (sel && list.includes(sel) ? [sel] : list).forEach(n => { n.m = Math.max(LO, Math.min(HI, n.m + semi)); });
    commit();
  }

  function centerView() {
    const k = track + ':' + A().state.slot;
    if (k === centered) return;
    centered = k;
    const list = notes().length ? notes() : ghost();
    const mid = list.length ? list.reduce((a, n) => a + n.m, 0) / list.length : (track === 'bass' ? 48 : 66);
    wrap.scrollTop = Math.max(0, (HI - mid) * ROW_H - wrap.clientHeight / 2);
  }

  function signature() {
    const s = A().state, p = pat();
    return [track, s.slot, s.root, s.scale, JSON.stringify(p.roll), p.bass.join(), p.lead.join(), s.tracks[track].octave].join('|');
  }

  function init() {
    if (!$('#roll-canvas') || !MF.app) return;
    setup();
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      const n = noteAt(pos(e));
      if (n) { A().remember(); pat().roll[track] = notes().filter(x => x !== n); sel = null; commit(); }
    });
    cv.addEventListener('keydown', key);
    vc.addEventListener('pointerdown', velDown);
    vc.addEventListener('pointermove', e => { if (vc._drag) velSet(e, vc._drag); });
    const velEnd = () => { if (vc._drag) { vc._drag = null; A().changed(); } };
    vc.addEventListener('pointerup', velEnd);
    vc.addEventListener('pointercancel', velEnd);
    $('#roll-track').addEventListener('click', e => {
      const b = e.target.closest('button[data-t]');
      if (!b) return;
      track = b.dataset.t; sel = null; sig = ''; check();
    });
    $('#roll-convert').addEventListener('click', () => {
      const gl = ghost();
      if (!gl.length) return;
      A().remember(); pat().roll[track] = gl; sel = null; commit();
      A().setStatus('La rejilla pasó al piano roll: ahora puedes alargar notas, hacer acordes y cambiar velocidades.', 'ok');
    });
    $('#roll-clear').addEventListener('click', () => {
      A().remember(); pat().roll[track] = []; sel = null; commit();
      A().setStatus('Esa pista vuelve a sonar con la rejilla de grados.', 'ok');
    });
    $('#roll-up').addEventListener('click', () => transpose(12));
    $('#roll-down').addEventListener('click', () => transpose(-12));
    $('#roll-len').addEventListener('change', e => { lastLen = +e.target.value; });
    // repinta cuando cambia el estado (deshacer, cargar, otro patrón, nueva canción…)
    const check = () => { const s = signature(); if (s !== sig) { sig = s; centerView(); paint(); } };
    setInterval(check, 200);
    check();
  }

  /* cabezal de reproducción: columna del paso actual */
  function playhead(step) {
    const h = $('#roll-head');
    if (!h) return;
    h.style.display = step >= 0 ? 'block' : 'none';
    if (step >= 0) h.style.left = (KEYS_W + step * CELL_W) + 'px';
    h.style.width = CELL_W + 'px';
    head = step;
  }

  MF.roll = { init, paint, playhead };
  init();
})(window.MF);
