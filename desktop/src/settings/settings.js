const api = window.genesisDesktop.settings;
const $ = (id) => document.getElementById(id);

function render(s) {
  $('card-cuenta').classList.toggle('active', s.mode === 'cuenta');
  $('card-key').classList.toggle('active', s.mode === 'apiKey');
  let text;
  if (!s.installed) text = '<span class="warn">No encontré Claude Code en esta compu.</span> Instalalo desde claude.com/claude-code y tocá "Revisar de nuevo".';
  else if (s.connected) text = `<span class="ok">IA conectada</span> con ${s.mode === 'apiKey' ? 'tu API key' : 'tu cuenta de Claude Code'}.`;
  else if (s.mode === 'apiKey') text = '<span class="warn">Falta guardar una API key.</span>';
  else text = '<span class="warn">Claude Code no tiene una sesión iniciada.</span> Abrilo para iniciar sesión.';
  $('status').innerHTML = text;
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
