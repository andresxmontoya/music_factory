/* Music Factory — biblioteca de sonidos del usuario.
 * Guarda los archivos de audio en IndexedDB (persisten entre sesiones; sirve para miles de muestras)
 * y solo decodifica cuando se escucha o se asigna a una pista. Si IndexedDB no está disponible
 * (por ejemplo, en una vista previa aislada), funciona en memoria durante la sesión. */
(function (MF) {
  'use strict';

  const DB_NAME = 'music_factory_library';
  const EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|aif|aiff|opus|webm)$/i;
  let db = null;
  let persistent = false;
  const index = new Map();      // id -> { id, name, path, category, size }
  const memData = new Map();    // respaldo en memoria: id -> ArrayBuffer
  const decoded = new Map();    // caché de AudioBuffer (se mantiene corta)
  let playing = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('Sin IndexedDB')); return; }
      let req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        req.result.createObjectStore('meta', { keyPath: 'id' });
        req.result.createObjectStore('data');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Base de datos bloqueada'));
    });
  }
  const done = tx => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción cancelada'));
  });

  async function init() {
    try {
      db = await open();
      const all = await new Promise((resolve, reject) => {
        const r = db.transaction('meta').objectStore('meta').getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      all.forEach(m => index.set(m.id, m));
      persistent = true;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) {
      db = null;
      persistent = false;
    }
    return { persistent, count: index.size };
  }

  /* Librería base: regiones y ritmos (la estructura de carpetas esperada: REGIÓN / ritmo / audios). */
  const BASE = [
    { key: 'venezuela', match: 'venezuela', label: 'Ritmos Venezuela', rhythms: ['Gaita zuliana', 'Polo margariteño', 'Vals', 'Calipso', 'Joropo', 'Onda nueva', 'Merengue', 'Pasaje', 'Salsa', 'Parranda', 'Cumboto', 'Quichimba', 'Caraballeda', 'Aragua', 'Veleño', 'San Milán', 'Sangueo', 'Tarma', 'Patanemo'] },
    { key: 'colombia', match: 'colombia', label: 'Ritmos Colombia', rhythms: ['Sentado', 'Chalupa', 'Fandango', 'Cumbia', 'Gaira Corrida', 'Merengue', 'Tambora', 'Guacerna', 'Chandé', 'Mapalé', 'Son de negro'] },
    { key: 'africa', match: 'africa', label: 'Ritmos africanos', rhythms: ['Kawa', 'Ndombolo', 'Ayalé', 'Lanban', 'Djole', 'Semu foli', 'Gnawa', 'Sabar', 'Igbo'] },
    { key: 'costarica', match: 'costarica', label: 'Ritmos Costa Rica', rhythms: ['Sincopao', 'Morano', 'Jacana', 'Capitana', 'Chocolate'] },
    { key: 'cuba', match: 'cuba', label: 'Ritmos Cuba', rhythms: ['Songo', 'Guaguancó', 'Chachachá', 'Mozambique', 'Son', 'Makuta', 'Yambú', 'Columbia', 'Congo de comparsa', 'Pilón', 'Dengue', 'Bolero'] }
  ];
  const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  BASE.forEach(r => { r.rnorm = r.rhythms.map(norm); });

  /* Región y ritmo de una muestra según las carpetas de su ruta (sin tildes ni mayúsculas). */
  function classify(meta) {
    if (meta._c) return meta._c;
    const segs = meta.path.split('/').filter(Boolean).slice(0, -1).map(norm);
    let region = BASE.find(r => segs.some(s => s.includes(r.match)));
    let rhythm = null;
    const search = region ? [region] : BASE;
    for (const r of search) {
      const i = r.rnorm.findIndex(rn => segs.includes(rn));
      if (i >= 0) { region = r; rhythm = r.rhythms[i]; break; }
    }
    meta._c = { region: region ? region.key : null, rhythm };
    return meta._c;
  }

  /* Cobertura: cuántos sonidos hay de cada ritmo de la lista base. */
  function coverage() {
    const counts = {};
    index.forEach(m => { const c = classify(m); if (c.region && c.rhythm) { const k = c.region + '|' + c.rhythm; counts[k] = (counts[k] || 0) + 1; } });
    return BASE.map(r => ({ key: r.key, label: r.label, rhythms: r.rhythms.map(n => ({ name: n, count: counts[r.key + '|' + n] || 0 })) }));
  }

  const category = path => {
    const parts = path.split('/').filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 2] : 'Sin carpeta';
  };

  /* items: [{ file, path }]. Los archivos que no son de audio se ignoran; los repetidos (misma ruta y tamaño) también. */
  async function add(items, onProgress) {
    const audio = items.filter(it => EXT.test(it.file.name));
    let added = 0, skipped = 0, failed = 0;
    for (let i = 0; i < audio.length; i++) {
      const { file, path } = audio[i];
      const id = (path + '|' + file.size).slice(0, 200);
      if (onProgress) onProgress(i + 1, audio.length);
      if (index.has(id)) { skipped++; continue; }
      try {
        const buf = await file.arrayBuffer();
        const meta = { id, name: file.name, path, category: category(path), size: file.size };
        if (db) {
          const tx = db.transaction(['meta', 'data'], 'readwrite');
          tx.objectStore('meta').put(meta);
          tx.objectStore('data').put(buf, id);
          await done(tx);
        } else {
          memData.set(id, buf);
        }
        index.set(id, meta);
        added++;
      } catch (e) {
        failed++;
        if (e && e.name === 'QuotaExceededError') break;
      }
    }
    return { added, skipped, failed, ignored: items.length - audio.length };
  }

  async function bytes(id) {
    if (!db) return memData.get(id) || null;
    return new Promise((resolve, reject) => {
      const r = db.transaction('data').objectStore('data').get(id);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  }

  async function getBuffer(id) {
    if (decoded.has(id)) return decoded.get(id);
    const meta = index.get(id), ab = await bytes(id);
    if (!meta || !ab) throw new Error('El sonido ya no está en la biblioteca.');
    const buf = await MF.decodeAudio(new File([ab.slice(0)], meta.name)); // decodeAudioData consume el buffer: se pasa una copia
    decoded.set(id, buf);
    if (decoded.size > 40) decoded.delete(decoded.keys().next().value);
    return buf;
  }

  async function remove(id) {
    index.delete(id); decoded.delete(id); memData.delete(id);
    if (db) {
      const tx = db.transaction(['meta', 'data'], 'readwrite');
      tx.objectStore('meta').delete(id);
      tx.objectStore('data').delete(id);
      await done(tx);
    }
  }
  async function clear() {
    index.clear(); decoded.clear(); memData.clear();
    if (db) {
      const tx = db.transaction(['meta', 'data'], 'readwrite');
      tx.objectStore('meta').clear();
      tx.objectStore('data').clear();
      await done(tx);
    }
  }

  /* Escucha una muestra (una a la vez). */
  async function audition(id) {
    const buf = await getBuffer(id);
    const ctx = MF.audio.ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    if (playing) { try { playing.stop(); } catch (e) { /* ya terminó */ } }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    playing = src;
  }

  /* Archivos de una carpeta arrastrada (recorre subcarpetas). */
  async function fromDrop(dt) {
    const out = [];
    const walk = async (entry, prefix) => {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        out.push({ file, path: prefix + entry.name });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch.length) break;
          for (const e of batch) await walk(e, prefix + entry.name + '/');
        }
      }
    };
    const entries = Array.from(dt.items || []).map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
    if (entries.some(Boolean)) { for (const e of entries) if (e) await walk(e, ''); }
    else Array.from(dt.files || []).forEach(f => out.push({ file: f, path: f.name }));
    return out;
  }

  async function usage() {
    try {
      const e = await navigator.storage.estimate();
      return { used: e.usage || 0, quota: e.quota || 0 };
    } catch (err) { return null; }
  }

  MF.lib = {
    init, add, getBuffer, remove, clear, audition, fromDrop, usage, BASE, classify, coverage,
    list: () => Array.from(index.values()),
    get: id => index.get(id),
    isPersistent: () => persistent,
    EXT
  };
})(window.MF);
