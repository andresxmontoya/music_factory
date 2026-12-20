/* Music Factory — línea de tiempo de clips de audio.
 * Un carril por pista con clip. Cada clip tiene una región principal y copias del mismo audio:
 * arrastrar mueve, el borde derecho cambia la duración, doble clic corta en ese compás,
 * Alt+clic o clic derecho borra, y los botones duplican, parten por la mitad o borran. */
(function (MF) {
  'use strict';

  const LABEL_W = 96, BAR_W = 26, LANE_H = 38, RULER_H = 18, EDGE = 7;
  const $ = s => document.querySelector(s);
  const A = () => MF.app;

  let cv, g, sel = null, drag = null, sig = '';
  let lanes = [], totalBars = 16;

  const color = n => getComputedStyle(document.documentElement).getPropertyValue(MF.DRUMS.includes(n) ? '--drum' : n === 'bass' ? '--bass' : '--lead').trim() || '#2ec4b6';

  function layout() {
    const s = A().state;
    lanes = MF.TRACKS.filter(n => s.tracks[n].clip);
    let end = 16;
    if (s.mode === 'song' && s.song.sections.length) end = Math.max(end, MF.songBars(s));
    lanes.forEach(n => MF.clipRegions(s.tracks[n].clip).forEach(r => { end = Math.max(end, r.start - 1 + r.bars); }));
    totalBars = Math.min(MF.MAX_BARS + 8, end + 4);
  }

  function setup() {
    layout();
    const dpr = window.devicePixelRatio || 1;
    const W = LABEL_W + totalBars * BAR_W, H = RULER_H + Math.max(1, lanes.length) * LANE_H;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [W, H];
  }

  const rect = (li, r) => ({ x: LABEL_W + (r.start - 1) * BAR_W, y: RULER_H + li * LANE_H + 4, w: r.bars * BAR_W, h: LANE_H - 8 });

  function paint() {
    if (!cv) return;
    const [W, H] = setup();
    const s = A().state;
    g.clearRect(0, 0, W, H);
    g.font = '10px ui-monospace, monospace';
    // sombreado de secciones de la canción
    if (s.mode === 'song') {
      let b = 0;
      s.song.sections.forEach((sec, i) => {
        g.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.05)';
        g.fillRect(LABEL_W + b * BAR_W, RULER_H, sec.bars * BAR_W, H - RULER_H);
        b += sec.bars;
      });
    }
    for (let i = 0; i <= totalBars; i++) {
      const x = LABEL_W + i * BAR_W;
      g.fillStyle = i % 4 === 0 ? '#3a4048' : '#23272c';
      g.fillRect(x, i % 4 === 0 ? 0 : RULER_H - 5, 1, H);
      if (i % 4 === 0 && i < totalBars) { g.fillStyle = '#8c9198'; g.fillText(String(i + 1), x + 3, 11); }
    }
    if (!lanes.length) {
      g.fillStyle = '#8c9198'; g.font = '12px system-ui, sans-serif';
      g.fillText('Aún no hay clips. Carga un audio largo en una pista con "Clip" y aparecerá aquí.', 12, RULER_H + 24);
      return;
    }
    lanes.forEach((n, li) => {
      const y = RULER_H + li * LANE_H, col = color(n);
      g.fillStyle = '#23272c'; g.fillRect(0, y + LANE_H - 1, W, 1);
      g.fillStyle = '#e9e7e2'; g.font = '11px system-ui, sans-serif';
      g.fillText(MF.LABELS[n], 8, y + LANE_H / 2 + 4);
      const loaded = !!MF.audio.clip[n];
      MF.clipRegions(s.tracks[n].clip).forEach(r => {
        const b = rect(li, r), on = sel && sel.n === n && sel.i === r.i;
        g.globalAlpha = loaded ? 1 : 0.45;
        g.fillStyle = col; g.fillRect(b.x, b.y, b.w - 1, b.h);
        g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(b.x, b.y + b.h - 6, b.w - 1, 6);
        g.globalAlpha = 1;
        if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(b.x + 1, b.y + 1, b.w - 3, b.h - 2); }
        g.fillStyle = '#0b0c0e'; g.font = '10px ui-monospace, monospace';
        g.save(); g.beginPath(); g.rect(b.x, b.y, b.w - 2, b.h); g.clip();
        g.fillText(s.tracks[n].clip.name + (r.off ? '  +' + r.off : ''), b.x + 4, b.y + 12);
        g.restore();
        g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(b.x + b.w - 4, b.y + 6, 2, b.h - 12); // asa de duración
      });
    });
  }

  function hit(px, py) {
    const s = A().state, li = Math.floor((py - RULER_H) / LANE_H);
    if (li < 0 || li >= lanes.length) return null;
    const n = lanes[li], regs = MF.clipRegions(s.tracks[n].clip);
    for (let k = regs.length - 1; k >= 0; k--) {
      const b = rect(li, regs[k]);
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        return { n, i: regs[k].i, edge: px >= b.x + b.w - EDGE, reg: regs[k], b };
      }
    }
    return { n, i: -1, li };
  }

  function point(e) {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  const barAt = px => Math.max(1, Math.floor((px - LABEL_W) / BAR_W) + 1);

  /* Aplica `fn(regs)` a las regiones de una pista y escribe el resultado. */
  function edit(n, fn, quiet) {
    const a = A(), t = a.state.tracks[n];
    const regs = MF.clipRegions(t.clip).map(r => Object.assign({}, r));
    if (!quiet) a.remember();
    const out = fn(regs);
    if (out === false) return;
    const next = MF.setClipRegions(t.clip, regs);
    if (!next) { t.clip = null; MF.audio.clip[n] = null; sel = null; a.sync && a.sync(); }
    else t.clip = MF.sanitize({ tracks: { [n]: { clip: next } } }, a.state).tracks[n].clip;
    paint();
    a.changed();
    if (a.paintAudio) a.paintAudio();
  }

  function splitAt(n, i, bar) {
    edit(n, regs => {
      const r = regs.find(x => x.i === i);
      if (!r || bar <= r.start || bar >= r.start + r.bars) return false;
      const k = bar - r.start;
      const right = { start: bar, bars: r.bars - k, off: r.off + k, gain: r.gain };
      r.bars = k;
      regs.push(right);
      sel = { n, i: regs.length - 1 };
    });
  }
  function dup(n, i) {
    edit(n, regs => {
      const r = regs.find(x => x.i === i);
      if (!r || regs.length >= 33) return false;
      regs.push({ start: Math.min(MF.MAX_BARS, r.start + r.bars), bars: r.bars, off: r.off, gain: r.gain });
      sel = { n, i: regs.length - 1 };
    });
  }
  function del(n, i) {
    edit(n, regs => {
      const k = regs.findIndex(x => x.i === i);
      if (k < 0) return false;
      regs.splice(k, 1);
      sel = null;
    });
  }
  function half(n, i) {
    const r = MF.clipRegions(A().state.tracks[n].clip).find(x => x.i === i);
    if (r && r.bars >= 2) splitAt(n, i, r.start + Math.floor(r.bars / 2));
  }

  function down(e) {
    const [px, py] = point(e), h = hit(px, py);
    if (!h || h.i < 0) { sel = null; paint(); return; }
    if (e.altKey || e.button === 2) { e.preventDefault(); del(h.n, h.i); return; }
    sel = { n: h.n, i: h.i };
    drag = { n: h.n, i: h.i, mode: h.edge ? 'size' : 'move', x0: px, start: h.reg.start, bars: h.reg.bars, moved: false };
    cv.setPointerCapture(e.pointerId);
    paint();
  }
  function move(e) {
    const [px, py] = point(e);
    if (!drag) {
      const h = hit(px, py);
      cv.style.cursor = !h || h.i < 0 ? 'default' : h.edge ? 'ew-resize' : 'grab';
      return;
    }
    const d = Math.round((px - drag.x0) / BAR_W);
    if (!drag.moved && d === 0) return;
    if (!drag.moved) { A().remember(); drag.moved = true; }
    edit(drag.n, regs => {
      const r = regs.find(x => x.i === drag.i);
      if (!r) return false;
      if (drag.mode === 'move') r.start = Math.max(1, Math.min(MF.MAX_BARS, drag.start + d));
      else r.bars = Math.max(1, Math.min(MF.MAX_BARS, drag.bars + d));
    }, true);
  }
  function up() { drag = null; }

  function signature() {
    const s = A().state;
    return s.mode + '|' + MF.TRACKS.map(n => { const c = s.tracks[n].clip; return c ? JSON.stringify(MF.clipRegions(c)) + (MF.audio.clip[n] ? 1 : 0) : ''; }).join(',') + '|' + (s.song ? MF.songBars(s) : 0);
  }

  function init() {
    cv = $('#clip-tl');
    if (!cv) return;
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', e => { e.preventDefault(); const [px, py] = point(e), h = hit(px, py); if (h && h.i >= 0) del(h.n, h.i); });
    cv.addEventListener('dblclick', e => { const [px, py] = point(e), h = hit(px, py); if (h && h.i >= 0) splitAt(h.n, h.i, barAt(px)); });
    const need = fn => () => { if (sel) fn(sel.n, sel.i); };
    $('#clip-dup').addEventListener('click', need(dup));
    $('#clip-half').addEventListener('click', need(half));
    $('#clip-del').addEventListener('click', need(del));
    document.addEventListener('keydown', e => {
      if (!sel || /INPUT|SELECT|TEXTAREA/.test((e.target.tagName || ''))) return;
      if (document.activeElement !== cv) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(sel.n, sel.i); }
      else if (e.key === 'd') dup(sel.n, sel.i);
    });
    cv.tabIndex = 0;
    setInterval(() => { const s = signature(); if (s !== sig) { sig = s; paint(); } }, 250);
    paint();
  }

  MF.clips = { init, paint };
  init();
})(window.MF);
