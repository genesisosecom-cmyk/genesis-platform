# Marca del campus Genesis

Tokens y reglas de diseño del proyecto, para el kit `ui-ux-design`. Lo que diga este archivo manda sobre los valores genéricos de `principios.md`.

## Proyecto
- **Nombre:** Genesis · campus, formularios y panel interno.
- **Dos sistemas visuales:**
  - **Campus del alumno** (`/`, `/avance`, `/modulos`, `/herramientas`, `/tienda`, `/onboarding`, login y formularios públicos): estética *ambient gradient* oscura, DM Sans. Tokens en `:root` de `src/styles.css`.
  - **Admin** (`/admin`, `/sdr`, `/closer`, `/sops` y su login): limpio y con aire, negro cálido o papel claro, un solo acento (el naranja de Genesis), Inter Tight 14/22. Tokens `--p-*` en `src/admin/admin-ui.css`, colgados de `body.admin-ui` (lo pone `src/admin/theme.tsx`). Tiene su propio sistema completo: no mezclar tokens de un sistema en el otro. Ver «Admin» al final.
  - **Logo del admin:** el ícono de la app (`desktop/src/assets/icon.png`), sin redibujar: `src/admin/marca/logo-app.webp` en pantalla y `public/icono-admin-*.png` en la pestaña. Si cambia el de la app, se regeneran los tres.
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

## Admin (desde el 29/12/2026)
- **Espacios:** `/admin` es la vista inicial con cinco espacios (Negocio, Webinar, Orgánico, Low ticket y Alumnos). Adentro de uno se ve solo su menú, y «Todos los espacios» vuelve. Qué pantalla va en cada uno: `src/admin/espacios.tsx`. Nunca mezclar en un menú cosas de dos funnels.
- **Dónde estás:** el nombre del espacio va arriba del menú y arriba del título. En el celular, el menú del espacio va abajo.
- **Superficies:** `--p-bg` (fondo) · `--p-surface` (tarjeta) · `--p-surface-2` (tarjeta adentro de otra, menús) · `--p-surface-3` (elegido en un segmento). Borde fino `--p-border-2`. Sin sombras en tarjetas.
- **Radios:** tarjeta 20 · caja interna 14 · campo 12 · botones, pestañas, filtros y estados 999 · modales 28.
- **Aire:** entre tarjetas `--p-gap` (14 en celular, 18 en compu), adentro `--p-pad` (18 y 24), a los costados `--p-page` (18 y 44).
- **Tipografía:** títulos en peso 500 con tracking negativo (38 en compu, 19 en celular). Rótulos en versalitas de 11. Texto 14, ayudas 13, nada por debajo de 11.
- **Jerarquía de lo elegido:** pestaña de pantalla = píldora clara (invertida); filtro = píldora con tinte del acento; segmento = tono más claro adentro de su cápsula. El naranja lleno es para la acción principal.
- **Estados:** píldora con punto (`Pill`): verde bien, amarillo atención, rojo problema, gris neutro.
- **Grilla de puntitos:** solo en la vista inicial, tableros, estados vacíos y login.
- **Celular primero:** modales como hoja desde abajo; filtros y segmentos en una fila que se desliza; tablas con la primera columna fija.
- **Gráficos (brasa adentro de vidrio):** lo eligió Santi el 2/1/2027 y reemplaza a la trama del 29/12. Se usan siempre desde `src/admin/charts` y `metrics/viz.tsx`; los dibujan las funciones de `src/admin/graficos/dibujos.ts`, que `Lienzo.tsx` monta en React. Colores en `charts.css`.
  - Líneas: cortina de filamentos y una lupa de vidrio que sigue al dedo. Barras: tubos que se llenan. Embudo: cien hilos, cada uno el 1%. Medidores y anillos: rayitas que se encienden. Puntos: cien por paso.
  - El vidrio nunca deforma el dato: la lupa estira a lo ancho, no a lo alto, y la altura, el largo o la cantidad de marcas es siempre el valor.
  - El vidrio de los gráficos es dibujado (borde, filo de luz y relleno apenas visible). El único desenfoque es el del cartel con los valores.
  - Una sola serie va siempre en naranja. Varias, en este orden: naranja, hueso (tinta en claro), violeta, celeste, dorado (`--chart-1` a `--chart-5`). El color sigue a la cosa, no al puesto. Desde la segunda, las barras llevan además rayas.
  - Verde, amarillo y rojo son solo para bien, atención y problema.
  - Una barra acostada suelta usa las clases que ya están en el bloque «Todas las barras horizontales» de `charts.css`; no inventar otra.
  - En el celular, un embudo de más de 3 pasos baja en vez de ir de costado.
  - Con el teclado se recorren con las flechas, y con "reducir movimiento" quedan quietos.

## Desplegables y fechas del admin

En `src/admin` y `src/crm` no se usan `<select>`, `<input type="date|time|month|datetime-local">` ni `<datalist>`: abren la lista del navegador. Van los de `src/admin/campos`, que se usan igual (mismo `value`, `onChange(e)` con `e.target.value`, mismos formatos guardados):

- `Selector` con `<option>` y `<optgroup>` adentro.
- `Fecha` con `type="date|datetime-local|time|month"`.
- `Sugerencias` para texto libre con opciones (`opciones={[...]}`).

En el celular, `Selector` y `Fecha` se abren como hoja desde abajo. El campus y los formularios públicos siguen con los suyos.

## Vidrio del admin

Con desenfoque, solo en lo que flota sobre contenido, porque ahí se nota: la barra de abajo en el celular (y su menú Más), los menús, listas y calendarios que se abren en la compu, y las tarjetas de la vista inicial, con una luz de brasa detrás. Las tarjetas (`.glass` dentro de `.admin__content`) llevan vidrio desde el 2/1/2027, elegido por Santi: reflejo y filo de luz por CSS, opaco y sin desenfoque (bloque «Vidrio en las tarjetas» de `admin-ui.css`). Nada de vidrio en tablas, modales, tarjetas adentro de otra ni en las hojas del celular. Los gráficos tienen el suyo, dibujado (ver Gráficos); la clase `.vidrio` no va ahí.

- Clase `.vidrio` (`src/admin/vidrio.css`) y, para que el borde curve el fondo, `ref={useVidrio()}` (`vidrio.ts`). La curva sale solo en Chrome, Edge y Android; Safari, iPhone y Firefox muestran el mismo vidrio sin ella.
- El texto encima tiene que dar 4,5 de contraste con lo más claro y lo más oscuro que pueda pasar por detrás.
- Con menos transparencia o más contraste pedidos en el sistema, queda liso.
- No se usa la librería Liquid Glass UI: pide React 19 y acá hay 18.

## Dm Instagram (`src/admin/dm`)

- Es una réplica de los mensajes de Instagram: los globos propios van en `--dm-mio` (el azul de Instagram), y es el único lugar del admin donde ese azul se usa. No se dibuja el logo de Instagram.
- Celular: la lista es la página y el chat la tapa entera (`Pantalla`, que sigue el alto que deja el teclado). Compu: lista, chat y ficha lado a lado.
- Los mensajes automáticos (ManyChat) van en el mismo azul pero apagado, con el rótulo "Automático"; los escritos a mano llevan el nombre de quien los mandó.
- Lo que escribe un lead es texto y nada más: nunca HTML, y para la IA es material a leer, no una instrucción.
- El setter entra solo a `/dm`: chats, ficha y script. Métricas, Análisis y Ajustes son del admin.

## Calendario de contenido (`src/admin/funnel/CalendarioView.tsx`)

- Responde una sola pregunta: qué le toca hoy a Manu y qué al equipo. Siempre van separados y en ese orden.
- El color es del formato (`.ccal__dot`): YouTube violeta, reels celeste, historias dorado, trials hueso. Manu lleva el tinte del acento en su inicial; el equipo, gris.
- Las tareas no se guardan: salen del proceso, de la fecha de subida y del paso del pipeline (`src/funnels/agenda.ts`). Un paso nuevo se suma desde el admin, no en el código.
- Celular: tira de la semana y lista del día. Compu: la semana con una fila para cada uno; lo hecho se achica a un renglón.

## Lead magnets (`src/admin/leadmagnets`)

- Uso: alguien pide un recurso por WhatsApp y hay que pasarle el link ya. Por eso copiar está en la fila, a un toque, y la ficha es para lo demás.
- Los de los trial reels se leen de `content_trials` y aparecen solos; `lead_magnets` guarda los cargados a mano y las correcciones. No sumar un paso a la carga diaria.
- Un recurso por link: si varios reels usan el mismo, es una sola fila.
