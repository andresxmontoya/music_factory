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
    'Eres el productor de una consola de música electrónica de 16 pasos (un compás de semicorcheas).',
    'Respondes SOLO con un objeto JSON válido: sin texto adicional y sin bloques de código.',
    '',
    'Formato:',
    '{',
    '  "nombre": "título corto del patrón",',
    '  "bpm": 60-200,',
    '  "swing": 0-60,',
    '  "root": 0-11 (0=Do, 2=Re, 4=Mi, 5=Fa, 7=Sol, 9=La, 11=Si; los sostenidos van entre medias),',
    '  "scale": "menor" | "mayor" | "dorica" | "frigia" | "armonica" | "pentamenor",',
    '  "fx": { "delay": 0-1, "reverb": 0-1, "drive": 0-1, "sidechain": 0-1 },',
    '  "tracks": {',
    '    "kick": "16 caracteres: x = golpe, . = silencio",',
    '    "clap": "...", "hat": "...", "ohat": "...", "perc": "...",',
    '    "bass": { "notes": "16 caracteres: dígito 0-7 = grado de la escala (0 tónica, 7 octava), . = silencio",',
    '              "wave": "sawtooth|square|triangle|sine", "cutoff": 80-8000, "res": 0-18, "decay": 0.05-0.8, "octave": -3 a 1 },',
    '    "lead": { mismo formato que bass }',
    '  }',
    '}',
    '',
    'Reglas:',
    '- Cada cadena tiene exactamente 16 caracteres. El paso 0 es el primer tiempo; 0, 4, 8 y 12 son los cuatro tiempos; 2, 6, 10 y 14 son los contratiempos.',
    '- Compón con intención de género: el bajo deja espacio al bombo, el lead no compite con el bajo, el hi-hat abierto va a contratiempo.',
    '- Un bajo ácido usa res alto (10-17), cutoff bajo (250-600) y notas en muchos pasos. Un pad o lead ambiental usa decay largo y reverb alto.',
    '- Si recibes el patrón actual y la petición es un ajuste ("más oscuro", "quita el lead", "más rápido"), modifica ese patrón en vez de empezar de cero.',
    '- Devuelve siempre el patrón completo.'
  ].join('\n');

  function extractJson(text) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('La respuesta no contenía un patrón JSON.');
    return JSON.parse(text.slice(a, b + 1));
  }

  async function ask(request, state, signal) {
    const key = store.get(KEY);
    if (!key) throw new Error('Falta la API key.');
    const user = 'Petición: ' + request + '\n\nPatrón actual:\n' + JSON.stringify(MF.toCompact(state));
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
        max_tokens: 2000,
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
