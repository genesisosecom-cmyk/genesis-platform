import { useState } from 'react';
import type { PasoTutorial } from './pasos';
import './tutorial.css';

/** La captura de un paso, con la marca donde hay que tocar. */
export default function Captura({ paso, ya = false }: { paso: PasoTutorial; ya?: boolean }) {
  const { marca: m, src } = paso;
  const [lista, setLista] = useState(false);
  if (!src || !paso.w || !paso.h) return null;
  return (
    <figure className="tut-cap" style={{ aspectRatio: `${paso.w} / ${paso.h}`, ['--tut-prop' as string]: paso.w / paso.h }}>
      <img src={src} alt={paso.alt ?? ''} width={paso.w} height={paso.h} loading={ya ? 'eager' : 'lazy'} decoding="async" onLoad={() => setLista(true)} />
      {m && lista && (
        <span className="tut-cap__marca" aria-hidden="true" style={{ left: `${m[0]}%`, top: `${m[1]}%`, width: `${m[2]}%`, height: `${m[3]}%` }}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
            <path d="M9 11.5V4.8a1.7 1.7 0 0 1 3.4 0v5l5.2 1c1.2.2 2 1.3 1.9 2.5l-.5 4.6c-.2 1.8-1.7 3.1-3.4 3.1h-3.4c-1.1 0-2.1-.5-2.8-1.4L5 14.500c-.6-.8-.4-1.9.4-2.4.7-.5 1.6-.3 2.2.3z" fill="#fff" stroke="#17100b" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        </span>
      )}
    </figure>
  );
}
