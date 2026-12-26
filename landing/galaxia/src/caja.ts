// La caja de una pantalla de la app en la landing. Con 1000 px o más, o en celular, la app va a su ancho real;
// entre 760 y 1000 px se arma a 1000 y se achica entera, para que se vea la versión de compu de la app y no
// una disposición que la app no tiene.
export function caja(host: HTMLElement, alto: (ancho: number) => number) {
  const box = host.parentElement!;
  const medir = () => {
    const W = box.clientWidth, H = alto(W);
    const ancho = W >= 1000 || W < 760 ? W : 1000, s = W / ancho;
    host.style.width = `${ancho}px`;
    host.style.height = `${H}px`;
    host.style.transform = s === 1 ? '' : `scale(${s})`;
    box.style.height = `${Math.round(H * s)}px`;
  };
  medir();
  new ResizeObserver(medir).observe(box);
}
