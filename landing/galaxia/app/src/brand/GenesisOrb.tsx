import { useEffect, useRef } from 'react';
import { animate, fitCanvas, glowSprite } from './canvas';

/** El orbe de Genesis: el anillo naranja del logo, con luz que lo recorre y un núcleo que respira. */
export default function GenesisOrb({ size = 28, className = '', label, tone = 'orange' }: { size?: number; className?: string; label?: string; tone?: 'orange' | 'white' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2;
      const r = R * 0.52, lw = Math.max(1.4, R * 0.13);
      ctx.clearRect(0, 0, w, h);
      // Halo
      const halo = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, R);
      halo.addColorStop(0, 'rgba(255,106,26,0.28)');
      halo.addColorStop(0.6, 'rgba(255,106,26,0.08)');
      halo.addColorStop(1, 'rgba(255,106,26,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      // Núcleo tenue
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.002);
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      core.addColorStop(0, `rgba(255,180,120,${0.1 + pulse * 0.08})`);
      core.addColorStop(1, 'rgba(255,106,26,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      // El anillo
      const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      const white = tone === 'white';
      ring.addColorStop(0, white ? '#ffffff' : '#ffb27a');
      ring.addColorStop(0.5, white ? '#fff4ea' : '#ff6a1a');
      ring.addColorStop(1, white ? '#ffd9bd' : '#c8360b');
      ctx.lineWidth = lw;
      ctx.strokeStyle = ring;
      ctx.shadowColor = white ? 'rgba(255,240,225,0.9)' : 'rgba(255,106,26,0.8)';
      ctx.shadowBlur = R * 0.35;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Luz que recorre el anillo
      const a = t * 0.0011;
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 14; k++) {
        const aa = a - k * 0.06;
        ctx.globalAlpha = (1 - k / 14) * 0.5;
        const s = lw * 2.6;
        ctx.drawImage(sp, cx + Math.cos(aa) * r - s, cy + Math.sin(aa) * r - s, s * 2, s * 2);
      }
      // Destello
      ctx.globalAlpha = 0.35 + pulse * 0.4;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, L = R * 0.55;
      const g = ctx.createLinearGradient(x - L, y, x + L, y);
      g.addColorStop(0, 'rgba(255,220,190,0)');
      g.addColorStop(0.5, 'rgba(255,236,220,0.9)');
      g.addColorStop(1, 'rgba(255,220,190,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - L, y - 0.5, L * 2, 1);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }, [size, tone]);
  return (
    <canvas ref={ref} className={`orb ${className}`} style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
  );
}
