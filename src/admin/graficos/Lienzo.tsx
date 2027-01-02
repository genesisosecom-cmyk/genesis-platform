import './graficos.css';
import { useLayoutEffect, useRef, type CSSProperties } from 'react';

/**
 * Contenedor de un gráfico de dibujos.ts: lo dibuja al ancho que tenga y lo vuelve a dibujar
 * si cambian los datos o el ancho. La entrada animada es solo la primera vez.
 */
export function Lienzo<P extends object>({ dibujar, datos, className, style }: {
  dibujar: (caja: HTMLElement, datos: P) => void;
  datos: P;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ahora = useRef({ dibujar, datos });
  ahora.current = { dibujar, datos };
  const entro = useRef(false);
  // Las funciones de formato se crean en cada render: cuenta cómo escriben un número, no cuál es.
  const firma = JSON.stringify(datos, (_, v: unknown) => (typeof v === 'function' ? String(v(1234.5)) : v));

  useLayoutEffect(() => {
    const marco = ref.current;
    if (!marco) return;
    let ancho = 0;
    let espera = 0;
    const pintar = () => {
      const w = Math.round(marco.clientWidth);
      if (!w || w === ancho) return;
      ancho = w;
      const caja = document.createElement('div');
      caja.className = entro.current ? 'lum' : 'lum entra';
      marco.replaceChildren(caja);
      ahora.current.dibujar(caja, ahora.current.datos);
      if (!entro.current) {
        entro.current = true;
        espera = window.setTimeout(() => caja.classList.remove('entra'), 2600);
      }
    };
    pintar();
    // En una pestaña oculta mide cero: se dibuja cuando aparece.
    const o = new ResizeObserver(pintar);
    o.observe(marco);
    return () => { o.disconnect(); window.clearTimeout(espera); };
  }, [firma]);

  return <div ref={ref} className={className} style={style} />;
}
