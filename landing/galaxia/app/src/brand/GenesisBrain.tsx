import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { animate, fitCanvas, glowSprite, proj, rot } from './canvas';
import type { BrainLook } from './BrainHologram';

const TAU = Math.PI * 2;
const BrainHologram = lazy(() => import('./BrainHologram'));

/** Una capa de efectos sobre el cerebro: la órbita (atrás o adelante), destellos y el barrido de luz. */
function useLayer(ref: React.RefObject<HTMLCanvasElement>, front: boolean, media?: React.RefObject<HTMLElement>, look?: React.MutableRefObject<BrainLook>) {
  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      // Con `look` (Genesis AI), el cerebro dice dónde está y cuánta luz tiene: la órbita lo sigue.
      const o = look?.current.out;
      const fx = o && o.bw > 0 ? o.fx : 1;
      if (fx <= 0.005) return;
      const cx = w / 2, cy = o && o.bw > 0 ? o.cy : h * 0.45;
      // Medio ancho y medio alto del cerebro en pantalla. La órbita (R) nunca pasa del 46 % del ancho: no se corta.
      const BW = o && o.bw > 0 ? o.bw : Math.min(w * (w < 600 ? 0.4 : 0.3), h * 0.5), BH = BW * 0.56;
      const R = Math.min(BW * 1.42, w * 0.46);
      const el = media?.current;
      if (el) {
        const px = `${Math.round(BW * 2.6)}px`;
        if (el.style.width !== px) el.style.width = px;
      }
      const tilt = 0.32;
      // Órbita
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fx;
      ctx.strokeStyle = front ? 'rgba(255,170,110,0.5)' : 'rgba(255,150,80,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      let on = false;
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * TAU;
        const q = proj(rot({ x: Math.cos(a), y: 0, z: Math.sin(a) }, t * 0.00006, tilt), cx, cy, R, 6);
        if ((q.z < 0) === front) { on ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); on = true; } else on = false;
      }
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      for (const k of [0, 2.1, 4.2]) {
        const a = t * 0.0007 + k;
        const q = proj(rot({ x: Math.cos(a), y: 0, z: Math.sin(a) }, t * 0.00006, tilt), cx, cy, R, 6);
        if ((q.z < 0) === front) {
          ctx.globalAlpha = 0.9 * fx;
          ctx.drawImage(sp, q.x - 11, q.y - 11, 22, 22);
        }
      }
      if (!front) {
        // Base del proyector
        const by = cy + BH * 1.15;
        ctx.save();
        ctx.translate(cx, by);
        ctx.scale(1, 0.2);
        const base = ctx.createRadialGradient(0, 0, 0, 0, 0, BW * 0.8);
        base.addColorStop(0, 'rgba(255,140,60,0.45)');
        base.addColorStop(1, 'rgba(255,106,26,0)');
        ctx.globalAlpha = fx;
        ctx.fillStyle = base;
        ctx.beginPath(); ctx.arc(0, 0, BW * 0.8, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,150,80,0.4)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, BW * 0.42, 0, TAU); ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        return;
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }, [ref, front, media, look]);
}

/** Si la compu no tiene WebGL, el holograma no se dibuja pero la página sigue andando. */
class SoftFail extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

/** El cerebro de Genesis: el holograma, con órbita, destellos y un barrido de luz. */
export default function GenesisBrain({ className = '', active = false, look }: { className?: string; active?: boolean; look?: React.MutableRefObject<BrainLook> }) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  useLayer(back, false, undefined, look);
  useLayer(front, true, undefined, look);
  return (
    <div className={`brain ${className}`} aria-hidden="true">
      <canvas ref={back} className="brain__fx" />
      <SoftFail>
        <Suspense fallback={null}>
          <BrainHologram active={active} look={look} />
        </Suspense>
      </SoftFail>
      <canvas ref={front} className="brain__fx" />
    </div>
  );
}
