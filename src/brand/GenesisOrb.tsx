import { useEffect, useRef } from 'react';
import { animate, fitCanvas, glowSprite } from './canvas';

/** La semilla de Genesis: un núcleo de luz con órbitas de partículas y destellos. */
export default function GenesisOrb({ size = 28, className = '', label }: { size?: number; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const N = size > 80 ? 140 : 46;
    const parts = Array.from({ length: N }, (_, i) => ({
      ring: i % 3,
      a: (i / N) * Math.PI * 2 * 3.7,
      v: 0.00018 + (i % 7) * 0.00003,
      r: 0.6 + (i % 5) * 0.08,
    }));
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      // Halo
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      halo.addColorStop(0, 'rgba(255,120,40,0.55)');
      halo.addColorStop(0.35, 'rgba(240,100,31,0.18)');
      halo.addColorStop(1, 'rgba(240,100,31,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      // Órbitas inclinadas
      const tilt = [0.32, -0.5, 0.9];
      ctx.lineWidth = Math.max(0.6, R / 60);
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * 0.82, R * 0.28, tilt[k] + t * 0.00005 * (k + 1), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,170,110,${0.14 - k * 0.03})`;
        ctx.stroke();
      }
      // Partículas sobre las órbitas
      for (const p of parts) {
        const a = p.a + t * p.v * (p.ring + 1);
        const rx = R * 0.82 * p.r, ry = R * 0.28 * p.r, rot = tilt[p.ring] + t * 0.00005 * (p.ring + 1);
        const x0 = Math.cos(a) * rx, y0 = Math.sin(a) * ry;
        const x = cx + x0 * Math.cos(rot) - y0 * Math.sin(rot);
        const y = cy + x0 * Math.sin(rot) + y0 * Math.cos(rot);
        const front = Math.sin(a) > 0 ? 1 : 0.45;
        const s = Math.max(2, R * 0.09) * front;
        ctx.globalAlpha = 0.55 * front;
        ctx.drawImage(sp, x - s, y - s, s * 2, s * 2);
      }
      // Núcleo que respira
      const pulse = 1 + Math.sin(t * 0.0024) * 0.06;
      const core = R * 0.42 * pulse;
      ctx.globalAlpha = 1;
      ctx.drawImage(sp, cx - core, cy - core, core * 2, core * 2);
      ctx.drawImage(sp, cx - core * 0.55, cy - core * 0.55, core * 1.1, core * 1.1);
      // Destello en cruz
      const fl = 0.5 + 0.5 * Math.sin(t * 0.0013);
      ctx.globalAlpha = 0.35 + fl * 0.35;
      const g1 = ctx.createLinearGradient(cx - R, cy, cx + R, cy);
      g1.addColorStop(0, 'rgba(255,200,150,0)');
      g1.addColorStop(0.5, 'rgba(255,230,200,0.9)');
      g1.addColorStop(1, 'rgba(255,200,150,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(cx - R * 0.95, cy - Math.max(0.5, R / 90), R * 1.9, Math.max(1, R / 45));
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }, [size]);
  return (
    <canvas
      ref={ref}
      className={`orb ${className}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
