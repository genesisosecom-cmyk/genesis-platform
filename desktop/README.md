# Genesis Campus de escritorio (versión de testeo)

App en Electron que abre el campus web y le da una IA que corre con la cuenta de Claude del propio usuario. Es solo para testeo propio: para dársela a alumnos con su cuenta de Claude hace falta la confirmación por escrito de Anthropic (ver "Antes de darla a alumnos").

## Qué hace

- **Ventana del campus:** carga `https://genesis-platform-pi.vercel.app` (se cambia con `GENESIS_CAMPUS_URL`). Mismo login y mismos datos de Supabase que la web.
- **Sin admin:** `/admin`, `/sdr`, `/closer`, `/sops` y los formularios `/f/...` se abren en el navegador y la app vuelve al inicio.
- **IA en segundo plano:** corre el Claude Code oficial con el Agent SDK, sin ventana ni terminal visible (el SDK lo lanza con `windowsHide`). No tiene acceso a archivos ni a la terminal: solo `WebSearch`, `WebFetch` y la herramienta `campus`, que le pide cosas a la ventana del campus.
- **Cuenta del usuario:** usa la sesión que el usuario inició en Claude Code, o su propia API key (guardada cifrada con `safeStorage`). La app nunca lee ni guarda la sesión de Claude; para saber si hay sesión corre `claude auth status --json`.

## Probarla en Windows

1. Instalá Node 22 o más nuevo y Claude Code (instalador oficial de Anthropic).
2. Abrí una terminal, corré `claude`, escribí `/login` y entrá con tu cuenta Pro, Max o Ultra. Es una sola vez.
3. En esta carpeta: `npm install` y después `npm start`.
4. Para armar el instalador sin firmar: `npm run dist:win` (queda en `release/`). Desde Linux, sin wine: `npm run dist:win:dir` y después `makensis build/installer-manual.nsi`.

El instalador no trae Claude Code adentro: usa el que instalaste con el instalador oficial.

En la app, el menú **IA → Conectar la IA…** muestra si está conectada y deja elegir entre tu cuenta de Claude Code o una API key.

## Módulos sin capturas ni grabación

En `/modulos` la ventana no sale en capturas, grabaciones ni pantalla compartida; en el resto del campus sí.
Lo decide la app por la dirección (`src/proteccion.js`), sin funciones nuevas en el puente. En Mac suma
`native/captura-mac.c`, que se compila al armar la app (`scripts/armar-captura-mac.mjs`).

## Cómo la usa el campus

Adentro de la app existe `window.genesisDesktop` (en el navegador no). Los tipos están en `types/genesis-desktop.d.ts`.

```ts
const ia = window.genesisDesktop?.ia;
if (ia) {
  const off = ia.onEvent((e) => {
    if (e.type === 'text') appendToChat(e.text);
    if (e.type === 'action') ia.respondAction(e.callId, runCampusAction(e.action, e.args));
    if (e.type === 'done') off();
  });
  await ia.run({
    agent: 'chat', // o 'test-builder'
    prompt: mensajeDelAlumno,
    context: { alumno, claseActual, tienda },
    actions: [{ name: 'buscar_anuncios', description: 'Busca anuncios de referencia por palabra clave' }],
    // Para el test builder: un subagente por fase.
    agents: { 'fase-1': { description: '…', prompt: '…', tools: ['WebSearch'] } },
  });
}
```

- `actions` son las cosas que Claude puede pedirle al campus (leer la tienda de Shopify, buscar anuncios con la conexión de GitHub, guardar un resultado). Las corre el campus con la sesión del alumno, así Claude no toca credenciales de Supabase ni de Shopify.
- `sessionId` (del evento `session` o `done`) sigue una conversación.
- Las instrucciones de los agentes `chat` y `test-builder` están en `src/agents.js`, para completar con el cerebro de Genesis y las fases del testeo.

## Antes de darla a alumnos

- Genesis acepta los Commercial Terms de Anthropic y no modifica el binario de Claude Code.
- Confirmar por escrito con ventas de Anthropic que los agentes de la app pueden correr con la cuenta de Claude del alumno. La doc de Claude Code pide API key para productos hechos con el Agent SDK.
- Si no lo aprueban, la misma app funciona con la API key de cada alumno (ya está en **Conectar la IA**).
- Firmar la app (Apple Developer en Mac, certificado en Windows) y sumar auto-update.

## La oficial y la de prueba

| | Genesis Campus (oficial) | Genesis Campus Prueba |
| --- | --- | --- |
| Rama que la publica | `main` | `claude/app-prueba` |
| Canal en R2 | `alumnos/` | `prueba/` |
| Abre | el campus de producción | la vista previa de `claude/app-prueba` |
| Id de Windows | `com.genesis.campus.desktop` | `com.genesis.campus.desktop.prueba` |
| Carpeta de datos | `Genesis Campus App` | `Genesis Campus` |

- La diferencia la hace `src/campus-prueba.json`, que arma la acción solo para la de prueba. Todo lo demás es el mismo código (`src/config.js`, `src/identidad.js`).
- El id de la ventana tiene que ser igual al `appId` del instalador: Windows saca de ahí el nombre y el ícono de la barra de tareas. `pruebas/canales.test.mjs` lo controla y la acción instala cada versión en una Windows limpia (`pruebas/instalacion.ps1`) antes de subirla.
- Para armar y probar la oficial sin publicarla: Actions > App de escritorio > Run workflow, canal `alumnos`, subir `no`.
- **Descarga:** los alumnos la bajan desde `/descargar`, con su cuenta. Links fijos con la última versión: `<bucket>/alumnos/Genesis-Campus-Windows.exe` y `<bucket>/alumnos/Genesis-Campus-Mac.dmg`.

## Actualización automática

La app busca versiones nuevas al abrir y cada 4 horas (`src/updater.js`, con electron-updater). Si hay, la baja en segundo plano y ofrece reiniciar; si el alumno elige "Después", se instala sola al cerrar. En el modal de la IA se ve la versión y hay un "Buscar actualizaciones".

- **De dónde baja:** los releases de GitHub de `UPDATE_GITHUB` (`src/config.js`, tiene que ser un repo público), o la carpeta web de `GENESIS_UPDATE_URL` / `"actualizaciones"` en `campus-prueba.json`.
- **Publicar una versión:** subir `version` en `package.json`, armar `win-unpacked` con `npm run dist:win:dir`, después `node scripts/armar-instalador.mjs release/win-unpacked release` (necesita `makensis`; en Ubuntu `apt install nsis`) y subir `Genesis-Campus-Setup-<versión>.exe` y `latest.yml` al release (o a la carpeta).
- **Firma:** sin firmar, Windows muestra el aviso de SmartScreen la primera vez; las actualizaciones igual funcionan.
