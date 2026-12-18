# Cerebro del campus: cómo funciona la carpeta `cerebro-campus/`

Esta guía está en la raíz a propósito: **no** está dentro de `cerebro-campus/`, así que no llega al campus y los agentes no la leen.

## Qué es

`cerebro-campus/` es todo lo que saben Genesis AI y los 15 agentes del Test Builder. Lo que está en esa carpeta llega al campus; lo que está fuera, no. El resto del repo (fuentes, borradores, notas internas) sigue siendo solo del equipo.

Cada commit a `main` que toque `cerebro-campus/` dispara la acción **Cerebro al campus** (`.github/workflows/cerebro-al-campus.yml`):

1. Revisa todas las fichas. Si una sola está mal, **no sube nada** y la acción queda en rojo con la lista de lo que hay que arreglar.
2. Sube las fichas nuevas, actualiza las que cambiaron y borra del campus las que ya no están en la carpeta.
3. Las llamadas grupales de Fathom no se tocan: entran por su propio camino (cada hora, desde el admin).

En 1 o 2 minutos después del commit, los agentes ya responden con lo nuevo.

## Cómo es una ficha

Un archivo `.md` por tema, en cualquier subcarpeta. Arriba lleva este encabezado:

```markdown
---
tipo: clase
agentes: [validador, investigador]
titulo: "Cómo validar un producto con la biblioteca de anuncios"
---

# Cómo validar un producto con la biblioteca de anuncios

## Primera idea
...
```

| Campo | Qué poner |
|---|---|
| `tipo` | `clase`, `conocimiento`, `skill`, `sop`, `regla`, `fabrica` o `recurso` |
| `agentes` | Qué agentes la usan. `[]` = la ven todos. |
| `titulo` | El título que va a ver el agente. Claro y concreto. |
| `origen` | Solo en las fichas generadas desde `propio/` (ver abajo). En las escritas a mano no va. |

Los agentes válidos son:

| id | Paso del Test Builder |
|---|---|
| `genesis` | Genesis AI, el chat general |
| `configuracion` | Configuración y tutoriales |
| `buscador` | Buscador de producto |
| `validador` | Validador |
| `investigador` | Investigador |
| `cotizacion` | Cotización |
| `fiscal` | Setup fiscal |
| `oferta` | Oferta |
| `marca` | Marca |
| `tienda` | Tienda (Shopify) |
| `meta` | Meta y píxel |
| `estratega` | Estratega |
| `creativos` | Creativos (la fábrica) |
| `lanzador` | Lanzador |
| `analista` | Analista |

Un agente lee las fichas que lo nombran **más** las que tienen `agentes: []`.

## Cómo la leen los agentes

- Buscan por palabras (búsqueda de texto completo en español) y traen las fichas que mejor coinciden con lo que preguntó el alumno.
- Por eso ayuda que el título y los `##` usen las palabras que usaría un alumno ("ROAS", "biblioteca de anuncios", "precio de venta"), no solo jerga interna.
- Una ficha de más de 40.000 caracteres se parte sola por secciones `##`. Mejor que cada ficha sea de un tema.
- Si una llamada contradice una clase, el agente se queda con la más nueva.

## Buenas prácticas

1. **Un tema por archivo**, con un `#` de título y una sección `##` por idea.
2. **Nada confidencial**: datos de alumnos, precios internos, claves, números de cuenta, conversaciones privadas. Todo lo que entra a esta carpeta lo puede leer cualquier alumno a través de la IA.
3. **Sin nombres de cursos ni creadores externos.** La acción igual borra los que conoce (los de `fuentes/`), pero mejor no ponerlos.
4. **Archivos que empiezan con `_`** (por ejemplo `_borrador.md`) se saltean: sirven para dejar algo a medio hacer sin que llegue al campus.
5. **Borrar una ficha la saca del campus** en el próximo commit.
6. **Antes de subir**, se puede revisar localmente:
   ```
   node .github/scripts/cerebro-campus-al-campus.mjs . --revisar
   ```

## Fichas generadas desde `propio/`

Las 839 fichas iniciales salieron de las clases y recursos de `propio/`. Esas llevan `origen:` en el encabezado. Si se cambia la clase original en `propio/`, **no llega sola al campus**: hay que regenerar su ficha con el script `scripts/cerebro-a-campus.mjs --carpeta` del repo del campus (genesis-platform) y commitear el resultado. El script solo reescribe las fichas con `origen:` y nunca toca las escritas a mano.

## Si la acción falla

En GitHub, pestaña **Actions** > **Cerebro al campus** > la corrida en rojo. El paso "Revisar las fichas" dice qué archivo y qué campo están mal. Se arregla, se commitea y vuelve a correr sola. También se puede correr a mano con **Run workflow**.

Necesita dos secretos en el repo (Settings > Secrets and variables > Actions): `CAMPUS_SUPABASE_URL` y `CAMPUS_SUPABASE_SERVICE_ROLE_KEY`.
