const api = window.genesisDesktop.actualizacion;
const $ = (id) => document.getElementById(id);

const MB = (n) => `${(n / 1024 / 1024).toFixed(0)} MB`;

function render(s) {
  document.body.dataset.fase = s.fase;
  const nueva = s.version ? `Versión ${s.version}` : '';
  $('v-actual').textContent = `Versión ${s.actual}`;
  $('v-nueva').textContent = nueva;
  $('versions').hidden = !(s.version && (s.fase === 'bajando' || s.fase === 'lista'));
  $('progress').hidden = !(s.fase === 'bajando' || s.fase === 'buscando');
  $('restart').hidden = s.fase !== 'lista';

  const later = $('later');
  let titulo = '';
  let texto = '';
  switch (s.fase) {
    case 'buscando':
      titulo = 'Buscando una versión nueva…';
      texto = 'Tarda unos segundos.';
      later.textContent = 'Cerrar';
      break;
    case 'bajando': {
      titulo = 'Hay una versión nueva';
      texto = 'La estoy bajando. Podés seguir usando el campus mientras tanto: te aviso cuando esté lista.';
      later.textContent = 'Seguir usando el campus';
      const pct = Math.round(s.porcentaje || 0);
      $('fill').style.width = `${pct}%`;
      $('bar').setAttribute('aria-valuenow', String(pct));
      $('pct').textContent = `${pct} %`;
      $('bytes').textContent = s.total ? `${MB(s.transferido || 0)} de ${MB(s.total)}` : '';
      break;
    }
    case 'lista':
      titulo = 'La versión nueva está lista';
      texto = 'Reiniciá ahora para usarla. Si preferís seguir, se instala sola cuando cierres la app.';
      later.textContent = 'Después';
      break;
    case 'al-dia':
      titulo = 'Tenés la última versión';
      texto = `Estás usando la versión ${s.actual} del campus.`;
      later.textContent = 'Listo';
      break;
    default:
      titulo = s.fase === 'no-disponible' ? 'Actualizaciones no disponibles' : 'No se pudo actualizar';
      texto = s.mensaje || '';
      later.textContent = 'Cerrar';
  }
  $('title').textContent = titulo;
  $('lead').textContent = texto;
  (s.fase === 'lista' ? $('restart') : later).focus({ preventScroll: true });
}

api.estado().then(render).catch(() => {});
api.onEstado(render);

api.backdrop().then((src) => {
  if (src) { $('backdrop').src = src; document.body.classList.add('has-backdrop'); }
}).catch(() => {});

const close = () => api.cerrar().catch(() => window.close());
$('close').onclick = close;
$('later').onclick = close;
$('scrim').onclick = close;
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
$('restart').onclick = () => {
  $('restart').disabled = true;
  $('restart').textContent = 'Reiniciando…';
  api.reiniciar().catch(() => { $('restart').disabled = false; $('restart').textContent = 'Reiniciar ahora'; });
};
