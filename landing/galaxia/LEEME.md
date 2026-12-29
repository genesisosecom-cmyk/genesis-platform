# Galaxia y cerebro para la landing del VSL

La landing `public/lp/vsl.html` usa los mismos dibujos de la app:

- **Galaxia del Test Builder** (`src/galaxyScene.ts`, `src/canvas.ts`): en la maqueta de la app, quieta en el día 4 (12 pasos hechos y el Analista leyendo el veredicto).
- **Cerebro de Genesis AI** (`src/GenesisBrain.tsx`, `src/BrainHologram.tsx`): de portada del video, hasta que tocan play.

Los archivos de `src/` son copias de la rama `claude/app-prueba` (commit 3a11e5e), con tres cambios: las rutas de import, `agents-lite.ts` en lugar de `agents.ts` (solo id, nombre y orden de los 13 pasos, sin las instrucciones de los agentes), `SHORT` exportado para que en celular cada estrella muestre solo su número y los puntos del cerebro en `/lp/galaxia/cerebro-points.bin`. Cuando la app pase a main, se pueden importar directo de `src/`.

Para volver a armar los scripts de `public/lp/galaxia/`:

```
cd landing/galaxia
npm install
npm run build
```

Los videos: en `public/lp/vsl.html`, el `div#video` tiene `data-v1` y `data-v2`. Se pega el link de cada VSL (YouTube, Vimeo, Wistia o un .mp4). `?v=1` o `?v=2` en la URL elige cuál se ve; sin parámetro, el 1. El titular sigue con `?t=1`, `?t=2` o `?t=3` (sin parámetro, uno al azar que queda fijo para esa persona).

## Ad Radar y Funnel Hacking
Los datos y los dibujos de estas dos pantallas salen de `src/anuncios-demo.js` (reemplaza a `app/src/ads/demo.ts` al armar). Las fotos de los tres anuncios reales están en `public/lp/vsl3/ads/`.
