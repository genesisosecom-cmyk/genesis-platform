## Cerebro del campus (`cerebro-campus/`)

Leé siempre `CEREBRO-CAMPUS.md` (en la raíz) antes de tocar `cerebro-campus/` o de subir información nueva al repo.

Todo lo que está en `cerebro-campus/` lo leen los alumnos a través de la IA del campus: cada commit a main lo sube solo. Por eso:

- Cuando Manu o Santiago suban o cambien información en este repo (una clase, un SOP, una regla, una skill, un recurso), proponé si conviene que vaya también a `cerebro-campus/` y cómo: ruta del archivo, `tipo`, `agentes` y `titulo`, y qué partes quedarían afuera por confidenciales. Preguntá sí o no **antes** de crear o cambiar nada en `cerebro-campus/`.
- Nunca pongas en `cerebro-campus/` datos de alumnos, claves, precios internos, conversaciones privadas ni nombres de cursos o creadores externos.
- No muevas `CEREBRO-CAMPUS.md` adentro de `cerebro-campus/`.
- Antes de commitear, corré `node .github/scripts/cerebro-campus-al-campus.mjs . --revisar` y arreglá lo que marque.
