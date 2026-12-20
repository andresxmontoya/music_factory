# Music Factory

Estudio de canciones de música electrónica con IA, 100 % en el navegador. Sin compilar ni instalar: abre `index.html`.

Pides una canción, la IA compone los patrones y la estructura, tú la retocas y la exportas para terminarla en tu DAW.

## Qué hace

- **Canción completa**: cuatro patrones (A–D) de 16 pasos y una línea de tiempo de secciones (intro, build, drop, breakdown, outro…) hasta 128 compases.
- **Secuenciador**: bombo, clap, hi-hat, hi-hat abierto, percusión, bajo y lead (piano roll por grados de la escala), con swing, sidechain, delay, reverb y saturación.
- **Transiciones** por sección: crash al entrar, riser en los dos últimos compases y redoble de clap.
- **IA**: con una API key de Anthropic, Claude compone la canción entera y la ajusta ("más oscuro", "quita el lead del drop", "alarga el outro"). Sin clave, un generador local interpreta palabras clave (estilo, bpm, tonalidad, ambiente).
- **Estilos rápidos**: techno, house, trance, acid, electro, drum & bass, ambient.
- **Mezclador**: canal por pista con volumen, pan, EQ de 3 bandas, envíos a delay y reverb, mute/solo y medidores; master con limitador. Doble clic en un control lo restablece. Con "Solo la mezcla" la IA ajusta todo esto ("más graves", "más ancho", "bajo más limpio").
- **Audio importado** (MP3, WAV, OGG, M4A): en cada pista de batería, *Sonido* sustituye la voz sintética por tu one-shot; en cualquier canal, *Clip* coloca un audio largo desde un compás, con ajuste opcional de tempo por velocidad (cambia el tono). Pasa por el mismo canal (EQ, pan, envíos) y entra en la mezcla y en los stems. El proyecto guarda solo los nombres: al reabrirlo hay que volver a cargar los archivos.
- **Biblioteca de sonidos**: importa o arrastra carpetas enteras de baterías y percusiones (MP3, WAV, OGG, M4A, FLAC, AIFF). Se guardan en el navegador (IndexedDB), con búsqueda y filtro por carpeta, y se decodifican solo al escucharlas o asignarlas, así que sirve para bibliotecas grandes. Desde cada fila las asignas a la batería o a una de las ocho **pistas de percusión libres** (Perc 1–8, que toman el nombre de la muestra). Las asignaciones se restauran al reabrir el proyecto.
- **Librería base por región y ritmo**: si tus carpetas siguen la estructura REGIÓN / ritmo / audios (Ritmos Venezuela, Colombia, africanos, Costa Rica y Cuba, con sus 56 ritmos), la biblioteca filtra por región y ritmo, muestra qué ritmos ya tienen audios y cuáles faltan, y **Montar kit del ritmo** pone un sonido de cada instrumento en Perc 1–8. Los audios largos (loops) se colocan como clip desde "→ pista… / Como clip largo en…". La app no incluye audios: los importas tú.
- **Motor de muestras**: cada pista de percusión con sonido propio admite hasta 4 variantes (round-robin o por velocidad), afinación en semitonos, ataque y caída, humanización determinista, invertir y grupos de corte (A–D, p. ej. hat cerrado corta al abierto). "Montar kit del ritmo" usa los archivos numerados del mismo instrumento como variantes.
- **Clips de audio con time-stretch**: con un BPM original, el clip se ajusta al tempo del proyecto sin cambiar el tono (entre 0.5x y 2x; fuera de ese rango, o desactivando "Mantener tono", se ajusta por velocidad). "Detectar BPM" lo estima del propio audio. "Cortar en pads" separa los golpes del loop en Perc 1–8 y escribe su ritmo del primer compás; si el audio viene de la biblioteca, los cortes se restauran al recargar.
- **Piano roll libre** (bajo y lead): notas con tono, duración y velocidad por patrón, acordes y arrastre con el ratón. Si una pista tiene notas libres en un patrón, suenan en lugar de la rejilla de grados; "Pasar la rejilla al piano roll" convierte la melodía existente. Se guarda en el proyecto, la IA lo recibe y puede escribirlo (`roll`), y se exporta a MIDI.
- **Línea de tiempo de clips**: un carril por pista con audio largo. Arrastra para mover, el borde derecho cambia la duración, doble clic corta en ese compás (la parte derecha sigue el audio donde lo dejó el corte), y hay botones para duplicar, cortar a la mitad y borrar (también Alt+clic o clic derecho). Se guarda en el proyecto, se deshace y suena igual en el WAV, los stems y el reproductor.
- **Grabar con el micrófono**: en el panel de audio eliges la pista y la entrada, y grabas con cuenta de un compás y la mezcla sonando (usa audífonos). La toma queda como clip desde el compás 1, con un campo de latencia para corregir el retraso de tu equipo, y se guarda en la biblioteca (carpeta Grabaciones) para que sobreviva al recargar. Necesita permiso del navegador: funciona abriendo `index.html` o desde GitHub Pages.
- **Voces sintéticas de percusión y esbozos de ritmo**: cada pista Perc 1–8 puede sonar sin muestras con una voz sintética (llamador, tambor alegre, tambora, guache, conga, tumba, bongó, clave, campana, güiro, maracas, timbal, caja); una muestra asignada tiene prioridad. En la biblioteca, "Esbozos de ritmo" aplica al patrón una plantilla de 16 pasos para 11 de los 56 ritmos (Cumbia, Mapalé, Merengue y Champeta de Colombia; Son, Chachachá, Guaguancó, Songo, Mozambique y Bolero de Cuba; Salsa de Venezuela). Son **esbozos aproximados**, no transcripciones: los ritmos en 6/8, 12/8 o 3/4 no caben en la rejilla de 16 pasos y quedan pendientes.
- **Kit de percusión real libre (CC0)**: el botón "Descargar kit libre" baja desde tu navegador 38 grabaciones de la Versilian Community Sample Library (licencia CC0, https://github.com/sgossner/VCSL): congas, tumba, quinto, bongó, claves, campana, güiro, cajón, tambores de marco y cabasa. Se normalizan y se guardan en tu biblioteca; "Usar en las pistas con voz" las asigna a las pistas con voz sintética, con 2–4 variantes en round-robin. La app no incluye los audios. No existen llamador, tambor alegre, tambora ni guache colombianos en esa biblioteca: se usan sustitutos y cada muestra conserva su nombre real.
- **Voces de sintetizador** (bajo y lead): sierra, cuadrada, triángulo, seno, **sub808** (bombo-bajo con caída de tono), **fm** (timbre metálico), **pluck** (pulsada corta) y **pad** (acorde largo con ataque lento). La IA puede elegirlas.
- **Volumen final y análisis**: al exportar el WAV puedes llevar la mezcla a −14 LUFS (streaming), −11 o −9 (club) con un limitador de anticipación a −1 dBFS; si eliges normalizar, solo se ajusta el pico. "Analizar mezcla" mide LUFS (ITU BS.1770), pico, crest y el reparto de energía en seis bandas, con sugerencias; con "Solo la mezcla" la IA recibe esa medición real para decidir los ajustes.
- **Estilos colombianos**: Cumbia y Champeta crean la base electrónica y dejan los patrones de llamador, tambor alegre, tambora y guache en Perc 1–4, listos para tus muestras. Son puntos de partida inspirados en esos ritmos, editables. Con API key, Claude lee los nombres de tus muestras y compone con ellas.
- **Exportar**: mezcla en WAV, stems en ZIP (mezcla + una pista por instrumento + efectos, alineados) y MIDI (una pista por instrumento, batería en el canal 10).
- Guardar y cargar proyectos (JSON), deshacer, y guardado automático en el navegador.

## Uso

1. Abre `index.html` (o publica la carpeta con GitHub Pages).
2. Escribe una idea y pulsa **Generar**, o elige un estilo rápido. "Canción completa" crea todo; "Solo un patrón" rellena el patrón que estás editando.
3. **Espacio** reproduce. En modo *Canción* suena la línea de tiempo; doble clic en una sección reproduce desde ahí. En modo *Bucle* suena solo el patrón en edición.
4. Edita: clic o arrastra para pintar pasos; en cada sección elige patrón, pistas que suenan y transiciones.
5. Exporta WAV, stems o MIDI.

## Conectar con Claude

En *Conectar con Claude (API)* pega tu API key. Se guarda solo en el `localStorage` de tu navegador y las peticiones van directamente a `api.anthropic.com`. El modelo por defecto es `claude-sonnet-5-5` y se puede cambiar.

## Estructura

```
index.html        interfaz
css/style.css     estilos
js/music.js       modelo de datos, escalas, generadores por estilo
js/dsp.js         time-stretch (WSOLA), detección de BPM y corte por transitorios
  js/roll.js        piano roll libre
  js/engine.js      motor de audio (Web Audio), secuenciador, render sin conexión
js/export.js      stems en ZIP y MIDI
js/library.js     biblioteca de sonidos (IndexedDB)
js/ai.js          cliente de la API de Anthropic
js/app.js         interfaz
```

## Notas

- Las secciones aplican máscaras de pistas sobre el patrón que eligen, así que con cuatro patrones se arma una canción larga.
- Los stems se renderizan sin compresión de master, para que se sumen sin saturar en el DAW.

## Generar por ritmo y género

Los estilos rápidos (chips) se reemplazaron por un selector **Ritmo → Género** en el panel de IA.
El ritmo sale de la lista base (5 regiones, 56 ritmos, más Champeta en Colombia); el género es
*Tradicional* (solo percusión del ritmo) o un género electrónico (Techno, House, Trance, Acid, Electro,
Drum & Bass, Ambient) que aporta bombo, bajo, lead y la estructura de la canción, con la percusión del ritmo
en Perc 1–8. Respeta «Canción completa / Solo un patrón». Los ritmos sin esbozo aparecen como «pendiente»:
con API key Claude los compone; sin ella se pide importar audios. Si el kit CC0 está descargado se asigna solo.
