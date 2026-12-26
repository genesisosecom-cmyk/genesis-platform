const api = window.genesisDesktop.settings;
const $ = (id) => document.getElementById(id);
if (navigator.userAgent.includes('Mac')) document.body.classList.add('mac');

function render(s) {
  $('card-cuenta').classList.toggle('active', s.mode === 'cuenta');
  $('card-key').classList.toggle('active', s.mode === 'apiKey');
  $('use-cuenta').hidden = s.mode === 'cuenta';
  // Sin Claude Code, lo primero es instalarlo: el inicio de sesión aparece después.
  $('install').hidden = $('falta-texto').hidden = s.installed;
  $('login').hidden = $('cuenta-texto').hidden = !s.installed;
  const status = $('status');
  status.classList.toggle('is-on', Boolean(s.connected));
  status.classList.toggle('is-warn', !s.connected);
  let text;
  if (!s.installed) text = 'Falta instalar Claude Code en esta compu';
  else if (s.connected) text = `IA conectada con ${s.mode === 'apiKey' ? 'tu API key' : 'tu cuenta de Claude Code'}`;
  else if (s.mode === 'apiKey') text = 'Falta guardar una API key';
  else text = 'Claude Code no tiene una sesión iniciada';
  $('status-text').textContent = text;
  $('clear-key').disabled = !s.hasApiKey;
}

async function act(fn) {
  $('error').textContent = '';
  try {
    render(await fn());
  } catch (err) {
    $('error').textContent = String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
}

$('use-cuenta').onclick = () => act(() => api.setMode('cuenta'));
$('refresh').onclick = () => act(() => api.status());
$('install').onclick = () =>
  act(async () => {
    if (!(await api.installClaude())) throw new Error('No pude abrir el instalador de Claude Code.');
    return api.status();
  });
$('login').onclick = () =>
  act(async () => {
    if (!(await api.login())) throw new Error('No encontré Claude Code para abrirlo.');
    return api.status();
  });
$('save-key').onclick = () =>
  act(async () => {
    const s = await api.saveKey($('key').value);
    $('key').value = '';
    return s;
  });
$('clear-key').onclick = () => act(() => api.clearKey());

act(() => api.status());
window.addEventListener('focus', () => act(() => api.status()));

// Modal: fondo con el campus desenfocado; se cierra con la cruz, con Escape o tocando afuera.
api.backdrop().then((src) => {
  if (src) { $('backdrop').src = src; document.body.classList.add('has-backdrop'); }
}).catch(() => {});
const close = () => api.close().catch(() => window.close());
$('close').onclick = close;
$('scrim').onclick = close;
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

api.version().then((v) => { $('version').textContent = `Versión ${v}`; }).catch(() => {});
$('check-updates').onclick = () => api.checkUpdates().catch(() => {});
