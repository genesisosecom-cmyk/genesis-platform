const api = window.genesisDesktop.settings;
const $ = (id) => document.getElementById(id);
if (navigator.userAgent.includes('Mac')) document.body.classList.add('mac');

// Mientras el alumno instala o inicia sesión en la otra ventana, se revisa solo hasta que quede conectado.
const CADA = 4000;
const HASTA = 20 * 60 * 1000;
let espera = null; // { desde, timer }
let ultimo = null;

function render(s) {
  ultimo = s;
  const conKey = s.mode === 'apiKey';
  if (s.connected) dejarDeEsperar();
  const esperando = Boolean(espera);

  const status = $('status');
  status.classList.toggle('is-on', Boolean(s.connected));
  status.classList.toggle('is-warn', !s.connected);
  status.classList.toggle('is-espera', esperando);
  $('status-text').textContent = s.connected
    ? conKey ? 'Conectado con tu API key' : 'Tu Claude está conectado'
    : esperando ? 'Esperando que termines…'
      : conKey ? 'Falta una API key' : 'Todavía no está conectado';

  $('cuenta-texto').textContent = s.connected
    ? 'Ya podés usar los agentes del campus.'
    : esperando ? ''
      : !s.installed ? 'La app instala Claude Code, el programa oficial de Anthropic, y te lleva a iniciar sesión. Lo hacés una sola vez.'
        : s.noContesta ? 'Claude Code está en tu compu pero no responde. Tocá el botón para instalarlo de nuevo e iniciar sesión.'
          : 'Iniciás sesión en la página de Claude, una sola vez.';
  $('cuenta-texto').hidden = !$('cuenta-texto').textContent;
  $('pasos').hidden = !esperando || s.connected;
  $('paso-1').textContent = !s.installed || s.noContesta
    ? 'Se abrió una ventana que instala Claude Code. Puede tardar unos minutos: no la cierres.'
    : 'Se abrió una ventana de Claude. Dejala abierta.';

  $('conectar').hidden = s.connected;
  $('conectar').textContent = esperando ? 'Abrir la ventana otra vez' : 'Conectar mi Claude';
  $('conectar').classList.toggle('btn--primary', !esperando);
  $('listo').hidden = !s.connected;
  $('planes').hidden = s.connected;

  $('card-key').hidden = esperando;
  $('use-cuenta').hidden = !conKey;
  $('clear-key').hidden = !s.hasApiKey;
}

async function act(fn) {
  $('error').textContent = '';
  try {
    render(await fn());
  } catch (err) {
    // Nunca queda en "Revisando…", ni se muestra el error del sistema tal cual (por ejemplo "spawn EINVAL").
    if (!ultimo) $('status-text').textContent = 'No pude revisar tu Claude';
    const texto = String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    $('error').textContent = /\b(spawn|E[A-Z]{4,})\b/.test(texto)
      ? 'Algo en tu compu no dejó abrir Claude. Cerrá y abrí la app, y probá de nuevo. Si sigue igual, escribinos a soporte.'
      : texto;
  }
}

function dejarDeEsperar() {
  clearInterval(espera?.timer);
  espera = null;
}
function esperar() {
  dejarDeEsperar();
  const desde = Date.now();
  espera = {
    timer: setInterval(() => {
      if (Date.now() - desde > HASTA) dejarDeEsperar();
      act(() => api.status());
    }, CADA),
  };
}

$('conectar').onclick = () =>
  act(async () => {
    if (ultimo?.mode === 'apiKey') await api.setMode('cuenta');
    const s = await api.status();
    if (s.connected) return s;
    const abrio = s.installed && !s.noContesta ? await api.login() : await api.installClaude();
    if (!abrio) throw new Error('No pude abrir la ventana para conectar Claude. Cerrá y abrí la app, y probá de nuevo.');
    esperar();
    return s;
  });
$('ver-planes').onclick = () => api.verPlanes().catch(() => {});
$('use-cuenta').onclick = () => act(() => api.setMode('cuenta'));
$('save-key').onclick = () =>
  act(async () => {
    const s = await api.saveKey($('key').value);
    $('key').value = '';
    return s;
  });
$('clear-key').onclick = () => act(() => api.clearKey());

act(async () => {
  const s = await api.status();
  $('card-key').open = s.mode === 'apiKey';
  return s;
});
window.addEventListener('focus', () => act(() => api.status()));

// Modal: fondo con el campus desenfocado; se cierra con la cruz, con Escape o tocando afuera.
api.backdrop().then((src) => {
  if (src) { $('backdrop').src = src; document.body.classList.add('has-backdrop'); }
}).catch(() => {});
const close = () => api.close().catch(() => window.close());
$('close').onclick = close;
$('listo').onclick = close;
$('scrim').onclick = close;
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

api.version().then((v) => { $('version').textContent = `Versión ${v}`; }).catch(() => {});
$('check-updates').onclick = () => api.checkUpdates().catch(() => {});
