# Sincronización del Cerebro Génesis con el campus

El cerebro del campus se nutre de la carpeta `cerebro-campus/` del repo Cerebro Génesis. Cada commit a main que la toque la sube a `kb_docs`.

Archivos de esta carpeta y a dónde van en el repo Cerebro Génesis:

| Acá | En Cerebro Génesis |
|---|---|
| `cerebro-campus-al-campus.mjs` | `.github/scripts/cerebro-campus-al-campus.mjs` |
| `cerebro-al-campus.yml` | `.github/workflows/cerebro-al-campus.yml` |
| `CEREBRO-CAMPUS.md` | `CEREBRO-CAMPUS.md` (raíz, fuera de `cerebro-campus/`) |
| `CLAUDE-cerebro-campus.md` | se suma como sección al `CLAUDE.md` de la raíz |

La carpeta `cerebro-campus/` se arma (o se regenera) con:

```
node scripts/cerebro-a-campus.mjs <ruta al repo Cerebro Génesis> --carpeta <ruta>/cerebro-campus
```

Secretos en el repo Cerebro Génesis (Settings > Secrets and variables > Actions): `CAMPUS_SUPABASE_URL` y `CAMPUS_SUPABASE_SERVICE_ROLE_KEY`.

El botón "Cargar el cerebro" del admin (JSON) queda como respaldo.
