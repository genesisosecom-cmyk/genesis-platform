# El cerebro se actualiza solo

El cerebro que leen Genesis AI y los agentes del Test Builder (tabla `kb_docs`) tiene dos fuentes:

1. **El repo Cerebro Génesis.** Cada vez que se sube algo a `main`, una GitHub Action lo pasa al campus.
2. **Las llamadas grupales de Fathom.** La base las pasa sola cada hora (`kb_sync_calls`, cron `kb-sync-llamadas`).
   En el admin del Test Builder, en "Llamadas grupales en el cerebro", el equipo elige cuáles entran:
   una por una, o todas las que tengan cierto texto en el título. Las privadas o de negocio no entran nunca solas.

Cada ficha de llamada lleva su fecha. Si una llamada choca con una clase, los agentes toman lo más nuevo.

## Activar la sincronización del repo (una sola vez, en el repo Cerebro Génesis)

1. Copiar `scripts/cerebro-a-campus.mjs` a `.github/scripts/cerebro-a-campus.mjs`.
2. Copiar `scripts/cerebro-sync/cerebro-al-campus.yml` a `.github/workflows/cerebro-al-campus.yml`.
3. En GitHub, Settings → Secrets and variables → Actions, cargar:
   - `CAMPUS_SUPABASE_URL`: la URL del proyecto Supabase del campus.
   - `CAMPUS_SUPABASE_SERVICE_ROLE_KEY`: la service role key de ese proyecto (Supabase → Project Settings → API).
4. Subir a `main`, o correr la Action a mano desde la pestaña Actions.

El botón "Actualizar el cerebro" del admin sigue andando como respaldo (con el JSON que genera
`node scripts/cerebro-a-campus.mjs <ruta-al-repo> --json`). Ni el botón ni la Action borran las llamadas.

Si cambia la estructura de carpetas del cerebro, hay que actualizar el script en los dos repos.
