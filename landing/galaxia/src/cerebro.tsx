// El cerebro de Genesis AI en la landing: el mismo holograma de la app (GenesisBrain + BrainHologram).
// Se monta en cada [data-cerebro]; el 3D (three.js) se carga aparte, cuando hace falta.
import { createRoot } from 'react-dom/client';
import GenesisBrain from './GenesisBrain';

document.querySelectorAll<HTMLElement>('[data-cerebro]').forEach((el) => {
  createRoot(el).render(<GenesisBrain />);
});
