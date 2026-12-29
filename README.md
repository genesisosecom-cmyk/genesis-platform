# Genesis · Campus, formularios pre-llamada y panel de superadmin

React + Vite + Supabase. Estética *ambient gradient* oscura con color principal `#f0641f`.

## Dos apps: campus y admin

El código es uno solo, pero se construyen y se publican **dos apps separadas** que usan la misma base de Supabase (mismos datos, se actualizan en vivo entre las dos):

| App | Para quién | Entrada | Dev | Build | Sale en |
| --- | --- | --- | --- | --- | --- |
| **Campus** | alumnos (y formularios públicos `/f/…`) | `index.html` → `src/main.tsx` → `src/App.tsx` | `npm run dev` | `npm run build` | `dist/` |
| **Admin** (web) | superadmin, SDRs y closers (admin, paneles de SDR y closer y SOPs) | `admin.html` → `src/admin-main.tsx` → `src/AdminApp.tsx` | `npm run dev:admin` (puerto 5174) | `npm run build:admin` | `dist-admin/` |

- El campus no importa pantallas de `src/admin` ni de `src/crm` (solo componentes visuales como gráficos y `admin/ui`). Así el código del admin no viaja en lo que baja un alumno, y el campus puede pasar a ser app de escritorio sin llevarse el admin.
- `npm run build && npm run check:campus` falla si el bundle del campus trae código del admin.
- Los permisos siguen en el servidor: RLS en todas las tablas, funciones `crm_*` y la Edge Function `admin-users`, que valida el rol `superadmin`. Separar las apps no cambia eso.
- Variables nuevas en las dos apps: `VITE_CAMPUS_URL` y `VITE_ADMIN_URL` (sin barra final), para los links entre apps. Un SDR o closer que entra al campus ve un botón a la app del equipo; un alumno que entra al admin ve un botón al campus.
- **Deploy en Vercel:** dos proyectos apuntando a este repo. Campus: build `npm run build`, output `dist`. Admin: build `npm run build:admin`, output `dist-admin`, en su propio dominio o subdominio. Los dos usan este `vercel.json` (rewrite del SPA).
- **Supabase Auth:** agregar la URL del admin y `https://ADMIN/actualizar-clave` en *URL Configuration → Redirect URLs*, para que la recuperación de contraseña funcione desde el admin.
- Cuando el campus pase a escritorio, los formularios públicos `/f/…` y el rewrite `/api/public/…` necesitan seguir en una app web.

## Qué incluye

**Campus (miembros)**
- Login con Supabase Auth (sin registro público: los usuarios los crea el superadmin) y recuperación de contraseña.
- **01 · Tu avance**, **02 · Módulos** (videos + marcar lecciones como completadas) y **03 · Baúl de herramientas**.
- El progreso se guarda por usuario en la base de datos.

**Formularios pre-clase** — `/f/<link>` (principal: `/f/pre-clase`)
- Formato paso a paso, una pantalla por pregunta, con atajos de teclado (Enter, letras A/B/C) y barra de progreso.
- Pre-clase: ¿Quién sos? → programa (Genesis OG, Genesis Lite, Genesis OS) → clase y fecha según la agenda de ese programa → preguntas (las que quiera) → enviar.
- También se pueden armar formularios personalizados (texto corto, texto largo, opción única y escala).
- No hace falta cuenta para responder.

**Panel de superadmin** — `/admin` en la app de admin (solo usuarios con rol `superadmin`)
- **Leads, Métricas y Equipo:** leads de la landing por lanzamiento con filtros por SDR, closer y estado; métricas por versión, fuente, SDR y closer; y el equipo de ventas (ver abajo).
- **Contenido:** crear, ordenar, publicar/ocultar y eliminar módulos y lecciones. Cada módulo se puede dividir en **secciones** (ej: "Búsqueda y validación de producto") con sus clases; en el campus la lista de clases se agrupa por sección. Cada lección lleva el link del video (YouTube no listado, Vimeo, Loom, Bunny o .mp4), duración, descripción y **recursos de la clase** (archivos descargables de hasta 50 MB o links, con título y descripción corta), con vista previa.
- **Herramientas:** baúl de herramientas con archivos subidos (bucket privado `toolbox`, hasta 50 MB) o links externos; borrador/publicada y orden.
- **Resumen:** usuarios activos, avance promedio, respuestas sin leer, cobrado en el mes, cuotas vencidas y próximos cobros.
- **Usuarios:** avance de cada alumno por módulo, última actividad y formularios respondidos. Alta de usuarios (miembro o admin) con contraseña temporal (no vence) y botón para copiar los datos de acceso; en el primer ingreso el usuario elige su contraseña. También se puede regenerar la contraseña temporal, quitar acceso, dar rol admin y eliminar usuarios.
- **Respuestas:** bandeja filtrable por próximas clases, coach y estado; vista de cada respuesta con sus preguntas, "marcar como leída", notas internas y eliminar.
- **Formularios:** crear/editar formularios y los textos de la pantalla de inicio, copiar el link, pausar/activar.
- **Agenda:** clases grupales semanales y 1:1 a pedido, con qué programas acceden a cada una.
- **Finanzas:** por mes, año o todo: facturación (contrato completo en el mes del primer pago del cliente), cash collected, gastos (únicos o mensuales recurrentes), comisiones y fijos del equipo, resultado neto, reparto a socios y lo que queda en la empresa. Cuánto le corresponde a cada miembro, pagos registrados y saldo pendiente. Las comisiones se asignan por cliente (% sobre lo cobrado). Todo en USD.
- **Clientes y pagos:** ficha de cada cliente (programa, estado, fechas, contacto), plan de cuotas generado automáticamente, registrar pagos, deuda vencida, próximos vencimientos, y su avance en el campus y sus formularios.

**Onboarding de clientes nuevos** — `/onboarding` (campus) y `/admin/onboarding`
- Formulario de onboarding dentro del campus (basado en el de Limitless, adaptado a ecommerce): 14 pasos con varias preguntas cada uno, pasos ⚡ "Hacelo hoy" y pasos que aparecen según la etapa del negocio (sin tienda / tienda sin ventas / vendiendo). El avance se guarda solo en la cuenta del alumno (tabla `onboarding_responses`), se puede dejar y seguir otro día, y las respuestas quedan en su usuario.
- En el inicio del campus el alumno ve "Completá tu formulario de onboarding" hasta que lo envía.
- Pipeline por cliente: venta cerrada → acceso al campus → primer ingreso → formulario → kickoff. En `/admin/onboarding` se ven los pendientes, los formularios sin leer y los usuarios del campus que no tienen ficha de cliente (para vincularlos).
- Desde la ficha del cliente: **Dar acceso al campus** (crea el usuario ya vinculado y arma el mensaje con los datos de acceso y el link al onboarding), **Vincular usuario existente**, ver las respuestas y **Marcar kickoff hecho** (también pasa el lead del CRM de «Cliente · falta onboarding» a «Cliente», y al revés: el botón del panel closer marca el kickoff en la ficha).
- Las preguntas están en `src/onboarding/questions.ts`.

**SOPs** — `/sops` (y `/admin/sops`)
- Los procesos del negocio en un solo lugar, agrupados por área (Ventas, Onboarding, Finanzas…). Cada SOP es un link (artifact, Doc, Loom) o un texto escrito ahí.
- Lo ven los admins, SDRs y closers; los alumnos no. Cada SOP puede ser para todo el equipo o solo para admins, y quedar como borrador.

Clientes y usuarios se vinculan solos por email (al crear cualquiera de los dos o al cambiar el email del cliente); si el alumno usa otro email se vincula a mano desde la ficha o desde Usuarios.

## Puesta en marcha

Proyecto actual: `genesis-platform` (`zanwrwysbmvgytfzymaz`, São Paulo). Los pasos 1 y 2 ya están aplicados.

1. **Base de datos:** ejecutá los archivos de `supabase/migrations/` en orden (SQL Editor o `supabase db push`). Crean las tablas, las políticas RLS y dos formularios de ejemplo.
2. **Edge Function:** desplegá `supabase/functions/admin-users` (`supabase functions deploy admin-users`). Es la que permite al admin crear usuarios.
3. **Auth:** en *Authentication → Sign In / Providers* desactivá *Allow new users to sign up*. En *URL Configuration* agregá la URL del sitio y `https://TU-DOMINIO/actualizar-clave` como redirect.
4. **Primer superadmin:** creá el usuario en *Authentication → Users → Add user* y después ejecutá:
   ```sql
   update public.profiles set role = 'superadmin' where email = 'manu@…';
   ```
5. **Frontend:** copiá `.env.example` a `.env` con la URL y la anon/publishable key del proyecto.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # build de producción en dist/
```

En Vercel, cargá `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` como variables de entorno. `vercel.json` ya tiene el rewrite para las rutas del SPA.

## Leads de la landing (applygenesis.com)

La landing reenvía cada evento server-to-server a la Edge Function `ingest`:

| Endpoint | Qué hace |
| --- | --- |
| `POST …/ingest/optin` | Crea o actualiza el lead (clave: email en minúsculas y/o teléfono solo dígitos) y lo suma al lanzamiento actual. Responde `{ ok, id, repetido }`. |
| `POST …/ingest/visita` | Suma 1 visita por día, fuente y versión (`tracking.ab`). |
| `POST …/ingest/grupo` | Marca que tocó "Entrar al grupo". Si el optin todavía no llegó, queda pendiente y se aplica cuando llega. |
| `POST …/ingest/aplicacion` | Guarda la aplicación post-clase, asigna SDR si no tenía y responde `{ ok, ruta, sdr, wa }` (sin SDR: `sdr` vacío y el WhatsApp por defecto). Con `funnel: "evergreen"` entra al evergreen (etapa «Aplicó») y lee las preguntas nuevas: `vende_hoy`, `que_vende`, `ciclo_recompra`, `capital`, `video`. |
| `POST …/ingest/palabra` | Palabra clave del evergreen (ManyChat). Responde `{ ok, id, lead_launch_id, repetido }`. Exige `X-Genesis-Secret`. |

- URL base: `https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/ingest/optin`. Con el dominio del campus también funciona `https://CAMPUS/api/public/optin` (rewrite en `vercel.json`).
- Deploy: `supabase functions deploy ingest --no-verify-jwt` y el secret `GENESIS_INGEST_SECRET` (`supabase secrets set GENESIS_INGEST_SECRET=…`). La landing lo manda en el header `X-Genesis-Secret`; por ahora, si no viene se acepta igual y queda registrado en `ingest_log`.
- Toda la lógica está en las funciones de Postgres `ingest_*` (migración `20261031000000_leads.sql`), una llamada por evento.
- Lanzamientos (ciclos) en la tabla `launches`; cada uno pertenece a un funnel y `is_current` marca el ciclo actual **de ese funnel**. Sin el campo `funnel`, los eventos de la landing entran al ciclo actual del funnel `webinar`.
- `POST …/ingest/palabra` (ManyChat): alguien escribió una palabra clave. Ver «Funnels».
- Prueba de punta a punta (borra sus datos al final):
  ```bash
  GENESIS_INGEST_SECRET=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/test-ingest.mjs https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/ingest/optin
  ```

## Funnels (webinars, evergreen orgánico y los que vengan)

Un **funnel** es un contenedor permanente; un **lanzamiento** (`launches`) es un ciclo dentro de un funnel. Todo lo que ya colgaba de `launch_id` (leads, eventos, visitas, llamadas) queda agrupado por funnel sin migrar nada.

```
funnels (webinar · evergreen-organico · el próximo)
   └── launches (ciclos: clase-17-11 … | evergreen-2026-q4, uno por trimestre)
          └── lead_launches, lead_events, landing_visits, sales_calls, tasks, contenido
```

- **Selector de funnel** (arriba en el admin; en los paneles de SDR y closer, debajo del título): Todos · Webinars · Evergreen orgánico y, al lado, el ciclo. Se guarda la última elección por usuario (en el navegador). Leads, Ventas, Métricas, Tareas, Contenido y Reportes se filtran por ese selector. Con «Todos», el ciclo por defecto es el actual del webinar.
- **Resumen:** con «Todos», caja y ventas consolidadas y una tarjeta por funnel; con un funnel, sus KPIs (`funnels.config.kpis`, función `funnel_overview`).
- **Tareas:** `tasks` y `task_phases` tienen `funnel_id` (el de la tarea es siempre el de su fase). «Mis tareas» muestra todos los funnels. Una tarea puede repetirse todas las semanas (`recurrence = 'semanal:mar'`): al pasarla a «Hecha» se crea sola la de la semana siguiente (rituales del martes, viernes y sábado).
- **Leads del evergreen:** entran por palabra clave y avanzan por las etapas de `funnels.config.stages` (`lead_launches.stage`): Palabra recibida → En conversación → Calificado → Aplicó → Llamada agendada → Cerró OS / Cerró Lite / No cerró / Nutrición / No califica. La ficha guarda subavatar, palabra, pieza que lo trajo, dolor, frase textual y las 4 preguntas de calificación. **Calificado = vende hoy + capital para Genesis OS** (`sells_today` y carril `os`); no se usa la inversión en Meta. Agendar, cerrar o no cerrar la llamada mueve la etapa sola. Los leads se identifican por email, teléfono o **Instagram** (`leads.instagram`).
- **Palabras:** `POST …/ingest/palabra` con `{ nombre, instagram y/o telefono, keyword, canal, content_url? }` y el header `X-Genesis-Secret` (obligatorio en esta ruta). Crea o encuentra el lead, lo suma al ciclo actual del evergreen con su palabra, resuelve qué pieza lo trajo (por link, o por palabra + fecha) y deja el evento `palabra`. Lo mismo se puede cargar a mano desde Leads → «Cargar palabra». Todos los endpoints aceptan `funnel` (id o tipo, ej. `evergreen`) o `launch_id` para entrar a otro funnel.
- **Contenido** (Admin → Orgánico → Contenido): registro de piezas (`content_pieces`) con formato, subavatar, dolor, palabra, estado y métricas a 48 h, 7 y 30 días (`content_metrics`). **Pipeline**: el recorrido de cada video (idea → títulos y miniaturas → preproducción → grabación → edición → programado → subido; los formatos que no son YouTube largo saltean títulos y miniaturas), con la fecha en que entró a cada paso (`content_pipeline`, `content_options`, `content_steps`, función `content_mover`). `content_pieces.status` sigue mandando y lo comparte Poppy Genesis: títulos y preproducción son, para Poppy, «Idea o concepto». **Métricas**: publicaciones de Instagram y YouTube leídas de Zernio (`social_*`, función `social-metrics`, secret `ZERNIO_API_KEY`, cron cada 2 horas). **Publicaciones** muestra cada pieza como en su red (grilla de perfil para Instagram, tarjetas de canal para YouTube) o en lista, del período elegido o todas; al abrir una, el video y los comentarios se leen en vivo con la misma función (acciones `medios` y `comentarios`, solo superadmin) y no se guardan. Los links de Instagram vencen a los pocos días: no copiarlos a la base. Vista **Semana** (grilla lunes a domingo por formato, con el hilo, el pedido y las notas del ritual, `content_weeks`), **Lista** (filtros y lecturas pendientes) y **Resultados** por pieza, por palabra y por subavatar (`content_results`, `keyword_results`, `subavatar_results`): salen solos de qué pieza y qué palabra trajo a cada lead, cruzado con llamadas y pagos.
- **Reporte de ventas por fases** (SOP 04, tabla `sales_reports`): antes de la llamada, triage y después de la llamada, con carril (OS / Lite) y a qué pieza va cada dato. **Una llamada no se puede cerrar sin su reporte** (lo valida `crm_record_call_result`); el setter puede adelantar las fases 1 y 2 desde la ficha del lead. Admin → Reportes de ventas los lista con filtros por dolor, subavatar y motivo de no cierre, y marca las llamadas hechas que no lo tienen.
- **Métricas** (landing, VSL, tests, ads) son del funnel de webinars: con otro funnel elegido no aparecen.
- Genesis Lite es interno: solo aparece como programa y como carril de la llamada, nunca en algo público.

### Cómo sumar un funnel nuevo

No hace falta tocar el código: es una fila en `funnels` con su configuración, su primer ciclo y sus fases de tareas.

```sql
-- 1. El funnel y su configuración (etapas del pipeline, KPIs del tablero, programas y palabras)
insert into public.funnels (id, name, kind, sort, config) values (
  'mini-clase', 'Mini clases', 'otro', 3,   -- kind: webinar | evergreen | otro
  '{"stages": ["Nuevo", "En conversación", "Aplicó", "Cerró", "No cerró"],
    "kpis": ["calificados", "aplicaciones", "llamadas", "cierres", "cash"],
    "programs": [{"id": "Genesis OS", "price_usd": 5000, "public": true}],
    "keywords": []}'
);
-- 2. Su primer ciclo (uno actual por funnel)
insert into public.launches (id, name, funnel_id, is_current) values ('mini-clase-2027-01', 'Mini clase · enero 2027', 'mini-clase', true);
-- 3. Sus fases de tareas (nombre y prefijo únicos en todo el campus)
insert into public.task_phases (name, prefix, sort, funnel_id) values ('Mini clase · Armado', 'MC', 40, 'mini-clase');
```

- `kind` define qué pantallas usa: `evergreen` → tablero por etapas, ficha de calificación y palabras; `webinar` → listas del SDR, métricas de landing y ads; `otro` → como webinar, sin las métricas de landing.
- KPIs disponibles: `optins`, `calificados`, `aplicaciones`, `llamadas`, `cierres`, `cierres_os`, `cierres_lite`, `cash`, `conversaciones_por_palabra`, `conversaciones_calificadas`.
- Para que la landing o ManyChat manden eventos a ese funnel: campo `"funnel": "mini-clase"` en el cuerpo del POST.
- Ciclos nuevos (por ejemplo, el del trimestre siguiente): Admin → Config. CRM → «Nuevo ciclo», eligiendo el funnel, y «Marcar como actual».
- Para borrar un funnel de prueba: primero sus tareas, los leads de sus ciclos, sus fases, sus ciclos y al final la fila de `funnels`.

## Equipo de ventas: paneles de SDR y closer

- **Equipo** (Admin → Equipo): cada persona tiene nombre, link de WhatsApp, usuario del campus (creado en Usuarios como Miembro) y los roles SDR y/o closer, cada uno activo, pausado o de baja. También se configura el WhatsApp por defecto.
- **Reparto:** round-robin ponderado entre los SDR activos (peso 2 = el doble de leads). Todos los leads se asignan en el optin (o al aplicar, si no se habían registrado), califiquen o no. Sin SDR activos el lead queda sin asignar y /aplicacion devuelve el WhatsApp por defecto. Un lead asignado no cambia salvo que el admin lo reasigne (o reparta los de un SDR que se da de baja).
- **Panel SDR** (`/sdr`): sus leads ordenados por prioridad (aplicaron y califican primero), WhatsApp, estado post-clase, notas, próxima tarea y agenda con closer.
- **Panel closer** (`/closer`): llamadas de hoy, próximas y pasadas sin resultado. Al cerrar carga monto, cobrado, medio de pago y comprobante (bucket privado `receipts`); se crea el cliente en Clientes y pagos o se le suma el pago si ya existía con el mismo email o teléfono.
- SDRs y closers ven solo su panel, no el campus. Leen únicamente sus leads (RLS) y todas las acciones pasan por las funciones `crm_*` de la base, que validan permisos y dejan el historial con autor y fecha.
- **Métricas de pauta y embudo** (Admin → Métricas, solo superadmin): un filtro de lanzamiento y rango para todo el panel y 8 secciones: cómo viene la pauta (con flecha de hoy contra ayer), cómo baja el tráfico, anuncios, test de versiones (ganador con prueba z), de dónde vienen los opt-ins, qué respondieron (inversión y país por prefijo del teléfono), después del registro (embudo, estado del tracker, intentos y el tablero del equipo) y ventas. Sale de `crm_ads_metrics` (migración `20261109011632_crm_ads_metrics.sql`). Cada número tiene su ⓘ.
- **Tests de landing** (Admin → Métricas → «Test de versiones»; se cargan en Config. CRM → «Tests de landing»): cada test con sus versiones (código de `tracking.ab`, titular, orden) y los cambios hechos durante el test. Cada visita o registro va al test que tenía ese código activo en su fecha y hora; los que llegan tarde con la página en caché se cuentan como «rezagados» y los códigos desconocidos como «sin test». Vistas: test actual (matriz titular × orden, por titular, por orden, evolución con los cambios marcados y costo estimado por versión), historial y comparación. Desde el 12/11 15:12 cada visita se guarda con su hora, UTM y `ad_id` (`landing_visit_log`); antes solo hay totales por día, que en los días de corte se reparten por hora («≈», estimado). Función `crm_landing_tests`.
- **Meta Ads** (función edge `meta-ads`, Graph API v24.0): inversión, impresiones, alcance, clics, visitas a la landing y estados de entrega, cruzados con los leads por `ad_id` o `utm_content`. Secrets: `META_ACCESS_TOKEN` y `META_AD_ACCOUNT_ID` (con o sin `act_`). El token nunca sale de la función. Caché de 5 minutos en `meta_ads_cache`. Deploy: `supabase functions deploy meta-ads`.
- **Shopify del alumno** (función edge `shopify`, Admin API 2026-10): en **Mi tienda** (`/tienda`) cada alumno conecta su propia tienda. Crea una app en su Dev Dashboard de Shopify (permisos `read_orders,read_products,read_inventory`), la instala en su tienda y pega el dominio `.myshopify.com`, el Client ID y el Client secret. La función pide un token con el *client credentials grant* (dura 24 h) y lo renueva sola. El Client secret y el token se guardan cifrados (AES-GCM) en `shopify_connections`, sin acceso desde el navegador. Los pedidos de los últimos 60 días se traen con una exportación masiva (bulk operation) y se guardan resumidos 30 minutos, sin datos personales de los compradores. Los admins ven la tienda desde la ficha del cliente (**Tienda Shopify → Ver tienda**). Secret: `SHOPIFY_ENCRYPTION_KEY` (`openssl rand -base64 32`; si se cambia, todos los alumnos tienen que volver a conectar). Deploy: `supabase functions deploy shopify`.
- **Métricas del equipo** (`crm_team_metrics`): en Admin → Métricas, sección «Equipo de ventas» (SDR y closer, por lanzamiento y rango de fechas), y en la pestaña «Métricas» de cada panel, donde cada SDR o closer ve solo lo suyo. Cada número tiene un ⓘ que explica qué mide.
- **Dials:** la SDR registra cada intento con «Atendió» o «No atendió» (`crm_dial(p_ll, p_delta, p_outcome)`), para el pick-up rate por llamada.
- **Recursos:** además de los del admin, cada SDR o closer puede cargar los suyos (link o texto); los ve solo esa persona (`crm_resources.owner_id`).
- **Tiempo real:** los paneles de SDR y closer, la ficha del lead, Leads, Métricas, Ventas, Clientes, Finanzas, Respuestas y Tareas se actualizan solos cuando otro carga algo (Supabase Realtime, respeta RLS; migración `20261108145145_realtime_crm.sql`). Las visitas de la landing no se escuchan: se ven con «Actualizar».
- **Admin → Leads** filtra por lanzamiento, SDR, closer y estado, reasigna y reparte los leads sin SDR. **Admin → Métricas** muestra visitas, optins, calificados, aplicaciones, agendas, ventas y cash collected por SDR y por closer.

## Seguridad

- Las contraseñas temporales no vencen, pero en el primer ingreso el usuario tiene que elegir una propia antes de usar el campus. Mientras un admin no cambie su contraseña temporal, no tiene permisos de admin.

- Todas las tablas tienen RLS: un miembro solo ve su perfil, su progreso y sus respuestas; clientes y pagos son solo para superadmin.
- Los formularios activos son públicos para leer y responder; las respuestas solo las lee el superadmin (o el propio usuario si respondió logueado).
- La service role key solo se usa dentro de la Edge Function, nunca en el navegador.

## Contenido

| Qué | Dónde |
| --- | --- |
| Módulos, lecciones y videos | Panel → Contenido (tablas `modules` y `lessons`) |
| Herramientas del baúl | Panel → Herramientas (tabla `tools` + bucket `toolbox`) |
| Link de "Solicitar acceso" | `src/config.ts` |
| Colores y estilos | `src/styles.css` (variables en `:root`) |
