/* Music Factory — grabación con el micrófono.
 * Graba voz o instrumento en una pista como clip de audio, alineado con el compás 1 del proyecto.
 * Opcional: cuenta de un compás y reproducir la mezcla mientras grabas (con audífonos, para no meter la mezcla en el micrófono). */
(function (MF) {
  'use strict';

  const $ = s => document.querySelector(s);
  const A = () => MF.app;

  let stream = null, rec = null, chunks = [], actx = null, an = null, meterT = 0, t0 = 0;
  let countSec = 0, startedPlayer = false, track = 'lead', busy = false, timers = [];

  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const say = (m, k) => A().setStatus(m, k || '');

  const explain = err => {
    const n = err && err.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'El navegador no dio acceso al micrófono. Permítelo en el icono del candado de la barra de direcciones. Si la app está dentro de una página incrustada, ábrela en su propia pestaña.';
    if (n === 'NotFoundError') return 'No encontré ningún micrófono conectado.';
    if (n === 'NotReadableError') return 'Otro programa está usando el micrófono. Ciérralo y vuelve a intentar.';
    return 'No pude abrir el micrófono: ' + ((err && err.message) || err);
  };

  async function fillDevices() {
    const sel = $('#rec-dev');
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
      const cur = sel.value;
      sel.textContent = '';
      const def = document.createElement('option'); def.value = ''; def.textContent = 'Micrófono predeterminado'; sel.append(def);
      devs.forEach((d, i) => { if (!d.deviceId || d.deviceId === 'default') return; const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('Entrada ' + (i + 1)); sel.append(o); });
      if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    } catch (e) { /* sin lista de dispositivos */ }
  }

  function ctx() {
    if (!MF.audio.ctx) { const AC = window.AudioContext || window.webkitAudioContext; MF.audio.ctx = new AC(); }
    if (MF.audio.ctx.state === 'suspended') MF.audio.ctx.resume();
    return MF.audio.ctx;
  }

  function beep(c, at, hi) {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = hi ? 1568 : 1047;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.35, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    o.connect(g).connect(c.destination);
    o.start(at); o.stop(at + 0.09);
  }

  function ui(recording) {
    $('#rec-start').disabled = recording;
    $('#rec-stop').disabled = !recording;
    $('#rec-track').disabled = recording;
    $('#rec-dev').disabled = recording;
    $('#rec-box').classList.toggle('rec-on', recording);
    if (!recording) { $('#rec-meter i').style.width = '0'; $('#rec-time').textContent = '0:00'; }
  }

  function loopMeter() {
    if (!an) return;
    const d = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(d);
    let p = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
    const w = Math.min(100, Math.max(0, (20 * Math.log10(p + 1e-5) + 60) / 60 * 100));
    const bar = $('#rec-meter i');
    bar.style.width = w + '%';
    bar.classList.toggle('hot', p > 0.97);
    const s = Math.max(0, (performance.now() - t0) / 1000 - countSec);
    $('#rec-time').textContent = Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    if ((performance.now() - t0) / 1000 > 600) stop();
    meterT = requestAnimationFrame(loopMeter);
  }

  async function start() {
    if (busy || rec) return;
    if (!supported()) { say('Este navegador no permite grabar. Usa Chrome, Edge, Firefox o Safari recientes.', 'error'); return; }
    busy = true;
    track = $('#rec-track').value;
    try {
      const dev = $('#rec-dev').value;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: Object.assign({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }, dev ? { deviceId: { exact: dev } } : {})
      });
    } catch (err) { busy = false; say(explain(err), 'error'); return; }
    fillDevices();
    const c = ctx();
    const src = c.createMediaStreamSource(stream);
    an = c.createAnalyser(); an.fftSize = 1024;
    src.connect(an);
    const state = A().state, beat = 60 / state.bpm, withMix = $('#rec-play').checked, count = $('#rec-count').checked;
    countSec = count ? beat * 4 : 0;
    const player = A().player;
    if (player.playing) player.stop();
    chunks = [];
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => MediaRecorder.isTypeSupported(m));
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = finish;
    rec.start(250);
    t0 = performance.now();
    if (count) {
      const now = c.currentTime + 0.05;
      for (let i = 0; i < 4; i++) beep(c, now + i * beat, i === 0);
      say('Cuenta de un compás… empieza a grabar en la cuarta nota.', 'busy');
    } else say('Grabando en ' + MF.LABELS[track] + '…', 'busy');
    startedPlayer = false;
    if (withMix) {
      timers.push(setTimeout(() => { try { player.start(); startedPlayer = true; } catch (e) { /* sin reproducción */ } }, countSec * 1000));
    }
    if (count) timers.push(setTimeout(() => say('Grabando en ' + MF.LABELS[track] + '…', 'busy'), countSec * 1000));
    ui(true);
    busy = false;
    meterT = requestAnimationFrame(loopMeter);
  }

  function stop() {
    timers.forEach(clearTimeout); timers = [];
    if (rec && rec.state !== 'inactive') rec.stop();
    if (startedPlayer && A().player.playing) A().player.stop();
    startedPlayer = false;
    cancelAnimationFrame(meterT);
  }

  async function finish() {
    const type = rec && rec.mimeType || 'audio/webm';
    const blob = new Blob(chunks, { type });
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; rec = null; an = null;
    ui(false);
    if (!blob.size) { say('No se grabó nada.', 'error'); return; }
    say('Procesando la grabación…', 'busy');
    try {
      const raw = await MF.decodeAudio(Object.assign(blob, { name: 'grabacion' }));
      const lat = Math.max(0, +$('#rec-lat').value || 0) / 1000;
      const skip = Math.min(raw.duration - 0.05, countSec + lat);
      const c = MF.audio.ctx, sr = raw.sampleRate, off = Math.round(skip * sr), len = raw.length - off;
      if (len < sr * 0.1) { say('La grabación es demasiado corta.', 'error'); return; }
      const buf = c.createBuffer(raw.numberOfChannels, len, sr);
      for (let ch = 0; ch < raw.numberOfChannels; ch++) buf.getChannelData(ch).set(raw.getChannelData(ch).subarray(off));
      const a = A(), s = a.state, barSec = (60 / s.bpm) * 4;
      const d = new Date(), name = 'Grabación ' + String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0') + '.' + String(d.getSeconds()).padStart(2, '0') + '.wav';
      a.remember();
      MF.audio.clip[track] = buf;
      s.tracks[track].clip = { name, start: 1, bars: Math.max(1, Math.min(MF.MAX_BARS, Math.ceil(buf.duration / barSec - 0.05))), bpm: 0 };
      // se guarda también en la biblioteca para que sobreviva al recargar (si el navegador lo permite)
      try {
        const file = new File([MF.encodeWav(buf, false)], name, { type: 'audio/wav' });
        const r = await MF.lib.add([{ file, path: 'Grabaciones/' + name }]);
        const meta = MF.lib.list().find(m => m.name === name && m.path === 'Grabaciones/' + name);
        if (r.added && meta) s.tracks[track].clip.lib = meta.id;
        if (a.renderLib) a.renderLib();
      } catch (e) { /* queda solo en memoria */ }
      a.paintAudio(); a.changed();
      say('Grabación lista en ' + MF.LABELS[track] + ': ' + buf.duration.toFixed(1) + ' s desde el compás 1. Si suena corrida, ajusta la latencia y vuelve a grabar.', 'ok');
    } catch (err) { say(err.message, 'error'); }
  }

  function init() {
    if (!$('#rec-start')) return;
    const sel = $('#rec-track');
    MF.TRACKS.forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = MF.LABELS[n]; sel.append(o); });
    sel.value = 'lead';
    if (!supported()) { $('#rec-start').disabled = true; $('#rec-note').textContent = 'Este navegador no permite grabar.'; }
    $('#rec-start').addEventListener('click', start);
    $('#rec-stop').addEventListener('click', stop);
    ui(false);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && rec) stop(); });
  }

  MF.mic = { init, start, stop };
  init();
})(window.MF);
