/* Music Factory — kit de percusión real con licencia libre (CC0).
 * Descarga desde tu navegador algunas grabaciones de la Versilian Community Sample Library (VCSL, CC0 / dominio público)
 * a tu biblioteca y las asigna a las pistas que tienen voz sintética. La app no incluye estos audios: se bajan de
 * https://github.com/sgossner/VCSL cuando tú lo pides (unos 9 MB). No hay llamador, tambor alegre, tambora ni guache
 * colombianos en esa biblioteca: se usan instrumentos parecidos (tambor de marco, quinto, cabasa) y cada muestra conserva su nombre real. */
(function (MF) {
  'use strict';

  const $ = s => document.querySelector(s);
  const RAW = 'https://raw.githubusercontent.com/sgossner/VCSL/master/';
  const ROOT = 'Kit libre CC0 (VCSL)';
  const MAN = {
 "conga": [
  "Membranophones/Struck Membranophones/Conga/Conga_HitN_v2_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Conga_HitN_v2_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Conga_HitN_v3_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Conga_HitN_v1_rr1_Sum.wav"
 ],
 "congaslap": [
  "Membranophones/Struck Membranophones/Conga/Conga_HitFM_v2_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Conga_HitFM_v2_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Conga_HitFM_v1_rr1_Sum.wav"
 ],
 "congabass": [
  "Membranophones/Struck Membranophones/Conga/Tumba_HitN_v2_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Tumba_HitN_v2_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Tumba_HitN_v3_rr1_Sum.wav"
 ],
 "alegre": [
  "Membranophones/Struck Membranophones/Conga/Quinto_HitN_v2_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Quinto_HitN_v2_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Conga/Quinto_HitN_v3_rr1_Sum.wav"
 ],
 "llamador": [
  "Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_v3_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_v3_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_v2_rr1_Sum.wav"
 ],
 "tambora": [
  "Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v3_rr1_Sum.wav",
  "Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v3_rr2_Sum.wav",
  "Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav"
 ],
 "bongo": [
  "Membranophones/Struck Membranophones/Bongos/BongoH_Hit1_v2_rr1_Mid.wav",
  "Membranophones/Struck Membranophones/Bongos/BongoH_Hit1_v2_rr2_Mid.wav",
  "Membranophones/Struck Membranophones/Bongos/BongoH_Hit1_v3_rr1_Mid.wav"
 ],
 "clave": [
  "Idiophones/Struck Idiophones/Claves/Claves1_Hit_v2_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Claves/Claves1_Hit_v3_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Claves/Claves2_Hit_v2_rr1_Mid.wav"
 ],
 "cowbell": [
  "Idiophones/Struck Idiophones/Cowbells/Cowbell1_Hit_v3_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Cowbells/Cowbell1_Hit_v4_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Cowbells/Cowbell1_Normal_v3_rr1_Mid.wav"
 ],
 "guiro": [
  "Idiophones/Struck Idiophones/Guiro/Guiro_Hit_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Guiro/Guiro_Hit_rr2_Mid.wav"
 ],
 "maracas": [
  "Idiophones/Struck Idiophones/Cabasa/Cabasa1_Hit_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Cabasa/Cabasa1_Hit_rr2_Mid.wav"
 ],
 "guache": [
  "Idiophones/Struck Idiophones/Cabasa/Cabasa1_Rub_v2_rr1_Mid.wav",
  "Idiophones/Struck Idiophones/Cabasa/Cabasa1_Rub_v2_rr2_Mid.wav",
  "Idiophones/Struck Idiophones/Cabasa/Cabasa1_Rub_v1_rr2_Mid.wav"
 ],
 "caja": [
  "Idiophones/Struck Idiophones/Cajon/Cajon_hit2_f_rr1.wav",
  "Idiophones/Struck Idiophones/Cajon/Cajon_hit2_f_rr2.wav",
  "Idiophones/Struck Idiophones/Cajon/Cajon_hit3_f_rr1.wav"
 ]
};
  /* Sustitutos: aviso en pantalla de que no es el instrumento colombiano real. */
  const STAND_IN = { llamador: 'tambor de marco pequeño', alegre: 'quinto', tambora: 'tambor de marco grande', guache: 'cabasa', caja: 'cajón', maracas: 'cabasa' };
  const DECAY = { tambora: 700, guache: 180 };

  const baseName = p => p.split('/').pop();
  const pathOf = (v, p) => ROOT + '/' + MF.VOICE_LABELS[v] + '/' + baseName(p);
  const A = () => MF.app;
  const say = (m, k) => A().setStatus(m, k || '');

  const inLib = () => {
    const have = new Map(MF.lib.list().map(m => [m.path, m]));
    const out = {};
    Object.keys(MAN).forEach(v => { out[v] = MAN[v].map(p => have.get(pathOf(v, p))).filter(Boolean); });
    return out;
  };
  const total = () => Object.values(MAN).reduce((a, l) => a + l.length, 0);
  const have = () => Object.values(inLib()).reduce((a, l) => a + l.length, 0);

  /* Baja, normaliza el nivel (las grabaciones vienen muy bajas) y guarda cada WAV en la biblioteca. */
  async function download() {
    const btn = $('#cc0-get'), info = $('#cc0-info');
    btn.disabled = true;
    const have0 = new Set(MF.lib.list().map(m => m.path));
    const jobs = [];
    Object.keys(MAN).forEach(v => MAN[v].forEach(p => { if (!have0.has(pathOf(v, p))) jobs.push([v, p]); }));
    let done = 0, failed = 0, lastErr = '';
    try {
      for (const [v, p] of jobs) {
        info.textContent = 'Descargando ' + (done + failed + 1) + ' de ' + jobs.length + '…';
        try {
          const res = await fetch(RAW + p.split('/').map(encodeURIComponent).join('/'));
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const blob = await res.blob();
          const buf = await MF.decodeAudio(Object.assign(blob, { name: baseName(p) }));
          const wav = MF.encodeWav(buf, true); // normaliza el pico
          const file = new File([wav], baseName(p), { type: 'audio/wav' });
          const r = await MF.lib.add([{ file, path: pathOf(v, p) }]);
          if (r.added || r.skipped) done++; else failed++;
        } catch (e) { failed++; lastErr = e.message || String(e); if (failed >= 4 && !done) break; }
      }
    } finally { btn.disabled = false; }
    if (A().renderLib) A().renderLib();
    paint();
    if (failed && !done) say('No pude descargar el kit (' + lastErr + '). Si la app está dentro de una página incrustada, ábrela en su propia pestaña; también hace falta conexión a internet.', 'error');
    else say('Kit libre descargado: ' + done + ' sonidos añadidos' + (failed ? ', ' + failed + ' fallaron' : '') + '. Pulsa "Usar en las pistas con voz".', failed ? 'error' : 'ok');
  }

  /* Asigna el kit real a las pistas Perc 1–8 que tienen voz sintética y aún no tienen muestra propia. */
  async function useKit() {
    const a = A(), s = a.state, lib = inLib();
    const lanes = MF.PLANES.filter(n => s.tracks[n].voice && !s.tracks[n].sample && lib[s.tracks[n].voice] && lib[s.tracks[n].voice].length);
    if (!lanes.length) { say(have() ? 'No hay pistas con voz sintética sin muestra. Aplica antes un esbozo de ritmo.' : 'Primero descarga el kit libre.', 'error'); return; }
    say('Asignando el kit real…', 'busy');
    a.remember();
    const used = [];
    for (const n of lanes) {
      const v = s.tracks[n].voice, items = lib[v];
      try {
        const buf = await MF.lib.getBuffer(items[0].id);
        const alts = [];
        for (const m of items.slice(1, 5)) {
          const b = await MF.lib.getBuffer(m.id);
          const id = Math.random().toString(36).slice(2, 8);
          MF.audio.altBuf[id] = b;
          alts.push({ id, name: m.name, lib: m.id });
        }
        MF.audio.sample[n] = buf;
        s.tracks[n].sample = { name: items[0].name, lib: items[0].id, alts, mode: 'rr', human: 0.2, dec: DECAY[v] || 0 };
        used.push(MF.VOICE_LABELS[v] + (STAND_IN[v] ? ' (' + STAND_IN[v] + ')' : ''));
      } catch (e) { /* esa pista queda con su voz sintética */ }
    }
    a.paintAudio(); a.changed();
    say('Kit real en ' + used.length + ' pistas: ' + used.join(', ') + '. Las muestras se alternan para que no suene a máquina.', 'ok');
  }

  function paint() {
    const n = have(), t = total();
    $('#cc0-info').textContent = n ? n + ' de ' + t + ' sonidos del kit en tu biblioteca' : 'sin descargar (' + t + ' sonidos, unos 9 MB)';
    $('#cc0-use').disabled = !n;
  }

  function init() {
    if (!$('#cc0-get')) return;
    $('#cc0-get').addEventListener('click', download);
    $('#cc0-use').addEventListener('click', useKit);
    const wait = () => (MF.lib && MF.app ? paint() : setTimeout(wait, 300));
    wait();
    setInterval(() => { if (MF.lib) paint(); }, 2500);
  }

  MF.cc0 = { MAN, download, useKit, have, total, init };
  init();
})(window.MF);
