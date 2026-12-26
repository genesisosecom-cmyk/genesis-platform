// El cerebro de Genesis AI en la landing: el mismo holograma de la app (GenesisBrain + BrainHologram).
// Se monta en cada [data-cerebro]; el 3D (three.js) se carga aparte, cuando hace falta.
// Si el elemento tiene data-act="1", el cerebro "piensa" (como cuando Genesis AI está respondiendo):
// el chat de la sección de Genesis AI lo prende y lo apaga.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import GenesisBrain from './GenesisBrain';

function Brain({ el }: { el: HTMLElement }) {
  const [on, setOn] = useState(el.dataset.act === '1');
  useEffect(() => {
    const mo = new MutationObserver(() => setOn(el.dataset.act === '1'));
    mo.observe(el, { attributes: true, attributeFilter: ['data-act'] });
    return () => mo.disconnect();
  }, [el]);
  return <GenesisBrain active={on} />;
}

document.querySelectorAll<HTMLElement>('[data-cerebro]').forEach((el) => {
  createRoot(el).render(<Brain el={el} />);
});
