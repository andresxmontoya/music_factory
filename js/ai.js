/* Music Factory — cliente de IA.
 * Habla directamente con la API de Anthropic desde el navegador, usando la clave del usuario
 * (guardada solo en su localStorage). Sin clave, la consola usa el generador local de music.js. */
(function (MF) {
  'use strict';

  const KEY = 'mf.apikey';
  const MODEL = 'mf.model';
  const DEFAULT_MODEL = 'claude-sonnet-5-5';

  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } }
  };

  const SYSTEM = [
    'Eres el productor de una consola de música electrónica. Compones canciones completas con cuatro patrones',
    '(A, B, C, D) de un compás de 16 pasos (semicorcheas) y una lista de secciones que los ordena.',
    'Respondes SOLO con un objeto JSON válido: sin texto adicional y sin bloques de código.',
    '',
    'Formato:',
    '{',
    '  "nombre": "título corto de la canción",',
    '  "bpm": 60-200,',
    '  "swing": 0-60,',
    '  "root": 0-11 (0=Do, 2=Re, 4=Mi, 5=Fa, 7=Sol, 9=La, 11=Si; los sostenidos van entre medias),',
    '  "scale": "menor" | "mayor" | "dorica" | "frigia" | "armonica" | "pentamenor",',
    '  "fx": { "delay": 0-1, "reverb": 0-1, "drive": 0-1, "sidechain": 0-1 },',
    '  "synth": {',
    '    "bass": { "wave": "sawtooth|square|triangle|sine|sub808|fm|pluck|pad", "cutoff": 80-8000, "res": 0-18, "decay": 0.05-0.8, "octave": -3 a 1 },',
    '    "lead": { mismo formato }',
    '  },',
    '  "mixer": { "kick|clap|hat|ohat|perc|bass|lead": { "vol": 0-1, "pan": -1 a 1, "eqLow": -12 a 12, "eqMid": -12 a 12, "eqHigh": -12 a 12 (dB), "sendD": 0-1 (envío a delay), "sendV": 0-1 (envío a reverb), "mute": bool, "solo": bool } },',
    '  "patterns": {',
    '    "A": { "kick": "16 caracteres: x = golpe, . = silencio", "clap": "...", "hat": "...", "ohat": "...", "perc": "...",',
    '           "bass": "16 caracteres: dígito 0-7 = grado de la escala (0 tónica, 7 octava), . = silencio", "lead": "..." },',
    '    "B": { ... }, "C": { ... }, "D": { ... }',
    '    (opcional, por patrón) "roll": { "bass": [[paso 0-15, duración en pasos, nota MIDI, velocidad 0-1], ...], "lead": [...] }:',
    '    notas libres con acordes, duraciones y tonos exactos; si existen, suenan en lugar de la rejilla de esa pista.',
    '    Si el estado que recibes ya trae "roll", consérvalo salvo que te pidan cambiar esa melodía.',
    '  },',
    '  "sections": [',
    '    { "nombre": "Intro", "bars": 8, "pattern": "D", "layers": ["kick","hat"], "crash": false, "riser": false, "fill": false },',
    '    ...',
    '  ]',
    '}',
    '',
    'Reglas de composición:',
    '- Cada cadena tiene exactamente 16 caracteres. El paso 0 es el primer tiempo; 0, 4, 8 y 12 son los cuatro tiempos; 2, 6, 10 y 14 son los contratiempos.',
    '- Los nombres de pista son exactamente: kick, clap, hat, ohat, perc, bass, lead. "layers" lista las pistas que suenan en esa sección.',
    '- Da a cada patrón una función: A = groove principal; B = breakdown (sin bombo ni clap, protagonizan bajo y lead); C = drop o punto álgido (el más denso); D = intro/outro (solo base rítmica).',
    '- Estructura de canción electrónica: intro, build, drop, breakdown, segundo build, segundo drop y outro. La energía sube y baja: añade pistas gradualmente en los builds y quítalas en el outro.',
    '- "bars" va de 1 a 64 y la suma de todas las secciones no pasa de 128 compases (lo normal: 64 a 96). Como máximo 16 secciones.',
    '- "riser": true pone un barrido ascendente en los 2 últimos compases de la sección. "fill": true añade un redoble de clap en el último compás. "crash": true marca la entrada de la sección con un platillo. Úsalos antes y en los drops.',
    '- El bajo deja espacio al bombo, el lead no compite con el bajo y el hi-hat abierto va a contratiempo. Un bajo ácido usa res alto (10-17), cutoff bajo (250-600) y notas en muchos pasos; un lead ambiental usa decay largo y reverb alto.',
    '',
    'Percusión del usuario: si la canción actual trae "muestras", las pistas p1–p8 tocan muestras que el usuario cargó (el nombre indica qué son: llamador, tambor alegre, tambora, guache, maracas, gaita, bombo legüeño, congas…). Escribe en "patterns" las cadenas de esas pistas (x = golpe) y respeta el papel de cada instrumento: el llamador marca el pulso, el alegre improvisa, la tambora lleva el fondo, el guache o las maracas llenan en semicorcheas. No inventes pistas p sin muestra, salvo que les des una voz sintética con "voice" en "tracks" (por ejemplo "tracks": {"p1": {"voice": "llamador"}}) y su patrón normal en "patterns"; voces posibles: llamador, alegre, tambora, guache, conga, congaslap, congabass, bongo, clave, cowbell, guiro, maracas, timbal, caja. Para ritmos colombianos (cumbia, champeta, bullerengue, currulao, porro) combina esas pistas con bombo, bajo y sintetizadores electrónicos.',
    '',
    'Mezcla: bombo y bajo centrados; hi-hats y percusión repartidos en el panorama; recorta graves del lead y de los hats (eqLow negativo) para dejar sitio al bajo; no subas varias pistas a la vez a 1.0; los envíos de reverb son para clap, percusión y lead, no para bombo ni bajo.',
    '',
    'Si recibes la canción actual y la petición es un ajuste ("más oscuro", "quita el lead del drop", "alarga el outro", "más rápido"), modifica esa canción en vez de empezar de cero. Devuelve siempre la canción completa.'
  ].join('\n');

  const PATTERN_ONLY = '\n\nEsta vez el usuario solo quiere UN patrón: ponlo en "patterns.A", deja B, C y D con todo en silencio ("................") y devuelve "sections" como lista vacía.';

  const MIX_ONLY = '\n\nEsta vez el usuario solo quiere ajustar la MEZCLA y el sonido: devuelve únicamente "mixer", "fx" y "synth" con los valores nuevos (completos, partiendo de los actuales) y no incluyas patrones ni secciones.';

  function extractJson(text) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('La respuesta no contenía un JSON.');
    return JSON.parse(text.slice(a, b + 1));
  }

  /* kind: 'song' (canción completa), 'pattern' (un patrón) o 'mix' (solo mezcla y sonido) */
  async function ask(request, state, kind, signal, measured) {
    const key = store.get(KEY);
    if (!key) throw new Error('Falta la API key.');
    const user = 'Petición: ' + request + '\n\nCanción actual:\n' + JSON.stringify(MF.toCompact(state)) +
      (measured ? '\n\nMedición real de la mezcla actual (renderizada): ' + JSON.stringify({
        lufs: measured.lufs == null ? null : +measured.lufs.toFixed(1), picoDbfs: +measured.peakDb.toFixed(1), crestDb: +measured.crest.toFixed(1),
        energiaPorBanda: measured.bands.reduce((o, b) => { o[b.key] = +b.pct.toFixed(1); return o; }, {}),
        avisos: MF.dsp.advice(measured)
      }) + '\nUsa estos datos para decidir los ajustes de mezcla.' : '') +
      (kind === 'pattern' ? PATTERN_ONLY : kind === 'mix' ? MIX_ONLY : '');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: store.get(MODEL) || DEFAULT_MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        messages: [{ role: 'user', content: user }]
      })
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).error.message; } catch (e) { /* sin detalle */ }
      throw new Error('Error ' + res.status + (detail ? ': ' + detail : ''));
    }
    const data = await res.json();
    if (data.stop_reason === 'max_tokens') throw new Error('la respuesta de Claude quedó cortada');
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    return extractJson(text);
  }

  MF.ai = {
    DEFAULT_MODEL,
    hasKey: () => !!store.get(KEY),
    setKey: v => store.set(KEY, v.trim()),
    clearKey: () => store.del(KEY),
    getModel: () => store.get(MODEL) || DEFAULT_MODEL,
    setModel: v => (v.trim() ? store.set(MODEL, v.trim()) : store.del(MODEL)),
    ask
  };
})(window.MF);
