/* Music Factory — exportación: stems en ZIP y archivo MIDI. */
(function (MF) {
  'use strict';

  /* ---------- ZIP (sin compresión) ---------- */
  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* files: [{ name, blob, crc, size }]. Las partes son Blobs: el navegador puede guardarlas en disco. */
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    files.forEach(f => {
      const name = enc.encode(f.name);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, f.crc, true); lh.setUint32(18, f.size, true); lh.setUint32(22, f.size, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(lh.buffer, name, f.blob);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true); ch.setUint32(16, f.crc, true); ch.setUint32(20, f.size, true);
      ch.setUint32(24, f.size, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);
      offset += 30 + name.length + f.size;
    });

    const cdSize = central.reduce((a, b) => a + (b.byteLength !== undefined ? b.byteLength : b.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end.buffer]), { type: 'application/zip' });
  }

  const SLUG = {
    kick: 'bombo', clap: 'clap', hat: 'hihat', ohat: 'hihat_abierto',
    perc: 'percusion', bass: 'bajo', lead: 'lead', fx: 'efectos_transicion'
  };

  function stemSlug(n, state) {
    if (SLUG[n]) return SLUG[n];
    const t = state.tracks[n].sample;
    const base = t ? t.name.replace(/\.[^.]+$/, '') : n;
    return (n + '_' + base).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  }

  /* ¿suena esta pista en algún momento del plan? */
  function hasHits(pl, n, state) {
    if (state && state.tracks[n].clip && MF.audio.clip[n]) return true;
    return pl.some(b => {
      if (b.mask && b.mask[n] === false) return false;
      if (b.pat.roll && b.pat.roll[n] && b.pat.roll[n].length) return true;
      return b.pat[n].some(v => v !== 0 && v !== null);
    });
  }

  /* Mezcla + un WAV por pista (sin compresión de master). onProgress(texto) opcional. */
  async function renderStems(live, bars, onProgress) {
    const say = onProgress || (() => {});
    const state = MF.cloneState(live); // el solo no debe dejar pistas en silencio en los stems
    MF.TRACKS.forEach(n => { state.tracks[n].solo = false; });
    const pl = MF.plan(state, bars);
    const names = MF.TRACKS.filter(n => !state.tracks[n].mute && hasHits(pl, n, state) &&
      (!MF.PLANES.includes(n) || (state.tracks[n].sample && MF.audio.sample[n]))); // una pista libre sin muestra no suena
    if (pl.some(b => b.sec && (b.sec.crash || b.sec.riser || b.sec.fill))) names.push('fx');

    const files = [];
    const add = async (name, blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      files.push({ name, blob, crc: crc32(bytes), size: bytes.length });
    };
    say('Mezcla…');
    await add('00_mezcla.wav', MF.encodeWav(await MF.renderBuffer(state, bars), true));
    for (let i = 0; i < names.length; i++) {
      const n = names[i];
      say('Stem ' + (i + 1) + '/' + names.length + ': ' + (n === 'fx' ? 'Efectos' : MF.LABELS[n]));
      const buf = await MF.renderBuffer(state, bars, { only: n, flat: true });
      await add(String(i + 1).padStart(2, '0') + '_' + stemSlug(n, state) + '.wav', MF.encodeWav(buf, false));
    }
    return makeZip(files);
  }

  /* ---------- MIDI (formato 1) ---------- */
  const PPQ = 480;
  const STEP_TICKS = PPQ / 4;
  // p1–p8 → percusión latina de General MIDI: bongós, congas, timbales, cabasa y maracas
  const DRUM_NOTE = { kick: 36, clap: 39, hat: 42, ohat: 46, perc: 37, p1: 60, p2: 61, p3: 64, p4: 70, p5: 65, p6: 66, p7: 69, p8: 56 };

  function vlq(v) {
    const out = [v & 0x7f];
    v >>= 7;
    while (v > 0) { out.unshift((v & 0x7f) | 0x80); v >>= 7; }
    return out;
  }
  const be32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const be16 = v => [(v >> 8) & 255, v & 255];

  function mtrk(events) {
    // events: [{tick, bytes, order}] -> pista con tiempos delta
    events.sort((a, b) => a.tick - b.tick || (a.order || 0) - (b.order || 0));
    const data = [];
    let last = 0;
    events.forEach(e => { data.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; });
    data.push(0, 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, ...be32(data.length), ...data];
  }
  const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes];
  // Los nombres de pista MIDI van en ASCII: muchos lectores no interpretan UTF-8.
  const text = s => Array.from(new TextEncoder().encode(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '')));

  function exportMidi(state, bars) {
    const pl = MF.plan(state, bars);
    const tracks = [];

    const tempo = Math.round(60000000 / state.bpm);
    tracks.push(mtrk([
      { tick: 0, bytes: meta(0x03, text(state.name || 'Music Factory')) },
      { tick: 0, bytes: meta(0x51, [(tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255]) },
      { tick: 0, bytes: meta(0x58, [4, 2, 24, 8]) }
    ]));

    MF.TRACKS.forEach(n => {
      if (state.tracks[n].mute || !hasHits(pl, n)) return;
      const isDrum = MF.DRUMS.includes(n);
      const ch = isDrum ? 9 : (n === 'bass' ? 0 : 1);
      const ev = [{ tick: 0, bytes: meta(0x03, text(MF.LABELS[n])) }];
      pl.forEach((b, bi) => {
        if (b.mask && b.mask[n] === false) return;
        const rl = !isDrum && b.pat.roll && b.pat.roll[n];
        if (rl && rl.length) { // piano roll libre
          rl.forEach(q => {
            const tick = (bi * MF.STEPS + q.s) * STEP_TICKS, len = Math.max(STEP_TICKS / 2, Math.round(q.l * STEP_TICKS * 0.9));
            ev.push({ tick, bytes: [0x90 | ch, q.m, Math.max(1, Math.round(q.v * 127))], order: 1 });
            ev.push({ tick: tick + len, bytes: [0x80 | ch, q.m, 0], order: 0 });
          });
          return;
        }
        for (let st = 0; st < MF.STEPS; st++) {
          const v = b.pat[n][st];
          if (v === 0 || v === null) continue;
          const tick = (bi * MF.STEPS + st) * STEP_TICKS;
          let note, len;
          if (isDrum) { note = DRUM_NOTE[n]; len = STEP_TICKS / 2; }
          else {
            note = MF.clamp(MF.midiOf(state, state.tracks[n], v), 0, 127);
            let l = 1;
            while (l < MF.STEPS && b.pat[n][(st + l) % MF.STEPS] == null && st + l < MF.STEPS) l++;
            len = Math.max(STEP_TICKS / 2, Math.round(l * STEP_TICKS * 0.9));
          }
          ev.push({ tick, bytes: [0x90 | ch, note, 100], order: 1 });
          ev.push({ tick: tick + len, bytes: [0x80 | ch, note, 0], order: 0 });
        }
      });
      tracks.push(mtrk(ev));
    });

    const header = [0x4d, 0x54, 0x68, 0x64, ...be32(6), ...be16(1), ...be16(tracks.length), ...be16(PPQ)];
    const all = tracks.reduce((a, t) => a.concat(t), header);
    return new Blob([new Uint8Array(all)], { type: 'audio/midi' });
  }

  Object.assign(MF, { renderStems, exportMidi });
})(window.MF);
