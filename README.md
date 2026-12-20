# Music Factory

Consola de IA para hacer música electrónica, directamente en el navegador. Es una caja de ritmos, un sintetizador de bajo y lead y un secuenciador de 16 pasos, con una IA que compone el patrón a partir de lo que le escribas.

Sin dependencias ni compilación: HTML, CSS y JavaScript puros sobre la Web Audio API.

## Cómo usarla

Abre `index.html` en el navegador (doble clic) o sírvela localmente:

```bash
python3 -m http.server 8000
# http://localhost:8000
```

1. Escribe una idea ("trance melódico a 140 bpm en re menor, mucho eco") y pulsa **Generar**, o elige un estilo rápido.
2. **Espacio** reproduce y detiene.
3. Edita a mano: clic o arrastra sobre los pasos; en el piano roll del bajo y del lead, clic para poner una nota y clic sobre ella para borrarla.
4. **Mutar** varía el patrón actual, **Aleatorio** cambia de estilo y **Deshacer** (Ctrl/Cmd + Z) vuelve atrás.
5. **Exportar WAV** renderiza N compases (con cola de delay y reverb) y los descarga.

## La IA

- **Sin clave**: un generador local interpreta palabras clave (estilo, bpm, tonalidad, "oscuro", "profundo", "rápido"…) y construye el patrón con reglas de cada género: techno, house, trance, acid, electro, drum & bass y ambient.
- **Con una API key de Anthropic** (panel "Conectar con Claude"): Claude compone el patrón completo (ritmos, líneas de bajo y lead, tonalidad, efectos y parámetros del sintetizador) y también ajusta el patrón actual cuando se lo pides: "más oscuro", "quita el lead", "dobla el hi-hat".

La clave se guarda solo en el `localStorage` de tu navegador y se envía directamente a `api.anthropic.com`. Úsala con una clave con límite de gasto y no publiques esta página con una clave dentro. Todo lo que devuelve la IA se valida y se recorta (`sanitize` en `js/music.js`) antes de tocar el estado.

## Estructura

```
index.html        interfaz
css/style.css     estilos
js/music.js       teoría, estado, generadores por género, validación, "IA" local
js/engine.js      motor de audio, secuenciador en vivo y exportación a WAV
js/ai.js          cliente de la API de Anthropic
js/app.js         interfaz: secuenciador, controles, guardado
```

El estado de la consola es un objeto JSON plano (**Guardar patrón** / **Cargar patrón** lo exportan e importan). El mismo `Engine` suena en vivo y se renderiza sin conexión para el WAV.

## Publicarla con GitHub Pages

En el repositorio: *Settings → Pages → Deploy from a branch → `main` / root*.

## Ideas siguientes

- Exportar MIDI además de WAV.
- Más pistas melódicas (pad, arpegiador) y acordes.
- Cadena de patrones para armar una canción con secciones.
- Notas con acento y *slide* para bajos ácidos más fieles.
