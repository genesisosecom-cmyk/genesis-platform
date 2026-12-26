import { useEffect, useRef } from 'react';
import { animate, fitCanvas } from './canvas';
import { coverScene } from './coverScenes';

/**
 * Portada de un módulo. Si el módulo tiene imagen propia (subida desde el admin) se usa esa;
 * si no, una escena animada distinta para cada módulo.
 */
export default function ModuleCover({ id, number, coverUrl, className = '' }: { id: string; number: number; coverUrl?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (coverUrl) return;
    const cv = ref.current!;
    const draw = coverScene(id, number);
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (w && h) draw(ctx, w, h, t);
    });
  }, [id, number, coverUrl]);

  return (
    <div className={`cover ${className}`} aria-hidden="true">
      {coverUrl ? <img src={coverUrl} alt="" className="cover__img" loading="lazy" /> : <canvas ref={ref} className="cover__canvas" />}
      <div className="cover__shade" />
    </div>
  );
}
