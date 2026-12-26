// La caja de una pantalla de la app en la landing. Con 1000 px o más, o en celular, la app va a su ancho real;
// entre 760 y 1000 px se arma a 1000 y se achica entera, para que se vea la versión de compu de la app y no
// una disposición que la app no tiene.
// Las pantallas de la app cambian el título de la pestaña (por ejemplo "Genesis · Test Builder"): en la landing queda el suyo.
const titulo = document.title;
new MutationObserver(() => { if (document.title !== titulo) document.title = titulo; }).observe(document.head, { subtree: true, childList: true, characterData: true });

export function caja(host: HTMLElement, alto: (ancho: number) => number) {
  const box = host.parentElement!;
  const medir = () => {
    const cs = getComputedStyle(box);
    const W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = alto(W);
    const ancho = W >= 1000 || W < 760 ? W : 1000, s = W / ancho;
    host.style.width = `${ancho}px`;
    host.style.height = `${H}px`;
    host.style.transform = `scale(${s})`;
    box.style.height = `${Math.round(H * s)}px`;
  };
  medir();
  new ResizeObserver(medir).observe(box);
}
