# ✨ Formas 3D con las manos

Crea figuras 3D en el aire con tus manos, usando solo la cámara web y el navegador. Las figuras tienen luces, sombras, reflejos y brillo, y las puedes agarrar, girar, estirar, lanzar y explotar.

**Pruébalo:** https://dabs77.github.io/manos-3d/

## Gestos

| Gesto | Qué hace |
| --- | --- |
| 🤏🤏 Pellizca (pulgar + índice) con **las dos manos** en el aire y sepáralas | Crea una figura entre tus manos; el tamaño depende de la distancia. Suelta para dejarla. |
| 🤏 Pellizca **una figura** | La agarras: muévela, gírala con la muñeca, y acerca o aleja la mano de la cámara para traerla o alejarla. |
| 🤏🤏 Pellizca **la misma figura** con las dos manos | Estírala o encógela y gírala. |
| 💨 Suéltala mientras la mueves | Sale lanzada y rebota contra los bordes, el piso y otras figuras. |
| ✊ Puño sobre una figura (~0.5 s) | ¡Explota en fragmentos! |
| ☝️ Apunta con el índice a la barra (~0.6 s) | Elige figura, material y color. |

Sin cámara también funciona con el ratón: **doble clic** crea o explota, y **arrastrar** mueve y lanza.

**Teclas:** `1–9`/`0` figura · `M` material · `G` gravedad · `B` fondo (cámara / estudio) · `Z` deshacer · `C` limpiar · `S` foto · `H` ayuda.

## Qué trae

- **10 figuras:** cubo, esfera, dona, nudo, diamante, gema, cono, estrella, corazón y cápsula.
- **6 materiales:** plástico brillante, metal, vidrio (con refracción), neón (con brillo), tornasol y mate. Hay 7 colores y uno al azar 🌈.
- **Luz realista:** iluminación de ambiente (reflejos), sombras suaves proyectadas sobre el piso de tu propia cámara y brillo (bloom).
- **Física:** inercia, rebotes, choques entre figuras y gravedad opcional.

## Cómo funciona

- **[MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)** detecta 21 puntos por mano (hasta 2 manos), con coordenadas 3D reales.
- **Gestos (`hands.js`):**
  - El pellizco se mide como la distancia pulgar–índice relativa al tamaño de la mano, con histéresis para que no parpadee.
  - El puño exige que las puntas de los dedos queden pegadas a los nudillos, para no confundirlo con un pellizco.
  - El movimiento se suaviza con un filtro One Euro.
  - Cada mano conserva su identidad entre cuadros.
- **Rotación de la muñeca:** se calcula una base de la palma con los puntos 3D (muñeca, nudillos del índice, del medio y del meñique). El giro de la mano desde que agarras se aplica a la figura.
- **Profundidad:** el tamaño aparente de la mano indica si la acercas o la alejas de la cámara.
- **[Three.js](https://threejs.org/)** se encarga de los materiales físicos (`MeshPhysicalMaterial` con transmisión, iridiscencia y clearcoat), el entorno `RoomEnvironment` para los reflejos, las sombras PCF suaves, `UnrealBloomPass` y el tone mapping ACES.

Todo corre en tu navegador; el video no sale de tu equipo.

## Correr localmente

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

La cámara requiere `localhost` o HTTPS.

## Pruebas

`test/e2e_inject.js` reemplaza la detección por manos sintéticas y ejecuta un guion completo: crear con dos manos, agarrar y mover, estirar, elegir en la paleta, lanzar y explotar con el puño. Se carga en la página (por ejemplo con Chrome sin interfaz y DevTools) y deja el resultado de cada paso en `window.__m3dLog`.
