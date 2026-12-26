# Copia de la app para la landing

Estos archivos son copia exacta de `src/` de la rama `claude/app-prueba` (commit b80379e, 25/12/2026),
la versión que se ve hoy en la app de prueba. La landing (`/lp/vsl3`) monta las pantallas reales con ellos,
con datos de ejemplo, para que se vean igual que en la app.

No se editan a mano: si la app cambia, se vuelven a copiar. Lo único que cambia la landing está en
`build.mjs` (plugin `appLanding`): fuerza el modo de ejemplo, no bloquea el scroll de la página, apunta el
cerebro a `/lp/galaxia/cerebro-points.bin` y reemplaza por vacíos los módulos que hablan con el servidor
(sesión, Supabase, chat real, conexión de Claude, router).
