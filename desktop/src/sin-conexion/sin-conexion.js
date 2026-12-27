const $ = (id) => document.getElementById(id);
// La app avisa por la dirección si lo que falla es la conexión del alumno o el campus.
if (new URLSearchParams(location.search).get('que') === 'campus') {
  $('titulo').textContent = 'El campus no está respondiendo';
  $('texto').textContent = 'No es tu internet. Lo seguimos probando y se abre solo apenas vuelva.';
}
$('reintentar').onclick = async () => {
  $('reintentar').disabled = true;
  $('estado').textContent = 'Probando…';
  const ok = await window.genesisDesktop.sinConexion.reintentar().catch(() => false);
  if (ok) return;
  $('reintentar').disabled = false;
  $('estado').textContent = 'Todavía no. Lo sigo probando solo.';
};
