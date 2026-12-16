# Marca del campus Genesis

Tokens y reglas de diseño del proyecto, para el kit `ui-ux-design`. Lo que diga este archivo manda sobre los valores genéricos de `principios.md`.

## Proyecto
- **Nombre:** Genesis · campus, formularios y panel interno.
- **Dos sistemas visuales:**
  - **Campus del alumno** (`/`, `/avance`, `/modulos`, `/herramientas`, `/tienda`, `/onboarding`, login y formularios públicos): estética *ambient gradient* oscura, DM Sans. Tokens en `:root` de `src/styles.css`.
  - **Panel interno** (`/admin`, `/sdr`, `/closer`, `/sops`): lenguaje del admin de Shopify (Polaris), Inter 13/20. Tokens `--p-*` en `src/admin/admin-ui.css`, colgados de `body.admin-ui`. Tiene su propio sistema completo: no mezclar tokens de un sistema en el otro.
- **Uso diario:** el alumno entra a seguir la próxima clase, ver cuánto le falta y bajar una herramienta.
- **Pregunta del inicio del campus:** «¿qué hago ahora?». La respuesta es la clase para seguir (o el onboarding, si está pendiente).
- **Tema:** oscuro (el campus no tiene modo claro).
- **Textos:** español de Argentina, con voseo. Botones con verbo.

## Tipografía (campus)
- Familia: DM Sans. Pesos 400 y 500 (300 no se usa en títulos ni números).
- Escala: 12 (eyebrows, metadatos) · 13 · 14 (lectura) · 15 · 18 · 20/24 (títulos de tarjeta) · 30 (números de stat) · h1 con `clamp(32px, 5vw, 48px)`.
- Eyebrow: 12 px, mayúscula, `letter-spacing: 0.22em`, `--muted`. Nada por debajo de 12 px.
- Números que cambian: `font-variant-numeric: tabular-nums`.

## Superficies (de atrás hacia adelante)
| Token | Valor | Cuándo usarlo | Cuándo NO |
|---|---|---|---|
| `--bg` | `#090705` | Fondo de la página, detrás del degradado ambiente. | Fondo de tarjeta. |
| `--glass` | `rgba(14, 11, 9, 0.55)` + blur 18 | Tarjetas y paneles (`.glass`). | Para marcar algo elegido. |
| `--glass-hover` | `rgba(22, 16, 12, 0.7)` | Hover de tarjetas clickeables. | Como fondo fijo. |
| `--accent-soft` | `rgba(240, 100, 31, 0.14)` | Fondo de lo elegido o en curso (pestaña activa, clase actual). | Decoración. |

## Bordes
| Token | Valor | Cuándo |
|---|---|---|
| `--line` | `rgba(255,255,255,0.08)` | Borde por defecto de tarjetas y controles. |
| `--accent-line` | `rgba(240,100,31,0.45)` | Foco de input, hover de lo clickeable y el único elemento «en curso». |

## Texto
| Token | Valor | Cuándo | Contraste medido |
|---|---|---|---|
| `--text` | `#f3ece6` | Títulos, números, lectura. | 17:1 sobre tarjeta |
| `--muted` | `#a8a09a` | Bajadas, descripciones, eyebrows, metadatos. Es el gris más tenue permitido para texto. | 7,7:1 sobre tarjeta · 4,7:1 sobre la zona naranja del fondo |
| `--placeholder` | `#81786f` | Solo placeholders de inputs. | 4,6:1 |

Antes era `--muted: rgba(243,236,230,0.5)`: daba 4,7:1 sobre tarjeta pero 3,7:1 sobre la mancha naranja del fondo, donde están el menú y las tarjetas del inicio.

## Color con significado
| Token | Valor | Rol único |
|---|---|---|
| `--accent` | `#f0641f` | La acción principal de la vista (1 botón primario) y «lo que pasa ahora» (clase actual, pestaña activa, módulo en curso). Texto encima: `#140802` (6,2:1). |
| `--good` | `#7fdcaa` | Completado: clase vista, módulo terminado, «Completada». |
| `--good-soft` | `rgba(54,186,120,0.16)` | Fondo de los estados completados. |
| `#ff8a5c` | | Errores de login y formularios (pendiente de pasar a token `--bad`). |

Regla: si algo es naranja, tiene que poder responder «¿esto es lo más importante o lo que pasa ahora?». Si no, va en `--text` o `--muted`. Los números de módulo, las etiquetas de categoría y los íconos decorativos van en gris.

## Radios y sombras
- Controles chicos 8 · botones e inputs 10–12 · tarjetas 16 (`--radius`) · chips y pestañas 999.
- Sin sombras de color ni glow. La única luz es el degradado ambiente del fondo.

## Movimiento
- `--ease: cubic-bezier(0.22, 1, 0.36, 1)`. Entrada `.fade-in` de 0,7 s al abrir una vista.
- Hover de tarjetas: borde `--accent-line` y `translateY(-2px)`.
- `prefers-reduced-motion`: se apagan el degradado animado y las entradas.

## Deuda conocida (no tocar sin pedirlo)
- El degradado ambiente (`.ambient`) es la pieza de marca del campus.
- El panel interno (Polaris) tiene su propio sistema; este archivo no lo cambia.
- Hay ~160 colores `rgba()` sueltos en `styles.css` (CRM, métricas, formularios). Lo nuevo usa tokens.
- `admin-light-legacy.css` queda como está.

## Pantallas del campus y su pregunta principal
| Pantalla | Pregunta que responde | Acción primaria |
|---|---|---|
| Inicio `/` | ¿Qué hago ahora? | Completar el onboarding (si falta) o seguir la clase donde quedó. |
| Tu avance `/avance` | ¿Cuánto llevo y cuánto me falta? | Seguir la próxima clase. |
| Módulos `/modulos` | ¿En qué módulo estoy? | Entrar al módulo en curso. |
| Clase `/modulos/:m/:l` | ¿Qué tengo que ver y hacer en esta clase? | Marcar como completada. |
| Baúl `/herramientas` | ¿Dónde está la herramienta que necesito? | Abrir o descargar. |
| Mi tienda `/tienda` | ¿Cómo vienen mis ventas? | Conectar la tienda (si no está). |
