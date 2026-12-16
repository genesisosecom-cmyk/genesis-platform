import { useEffect, useRef } from 'react';
import { animate, fitCanvas, glowSprite, proj, rot, seeded } from './canvas';

const TAU = Math.PI * 2;

/** Una capa de efectos sobre el cerebro: la órbita (atrás o adelante), destellos y el barrido de luz. */
function useLayer(ref: React.RefObject<HTMLCanvasElement>, front: boolean, media?: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const rnd = seeded('brain-sparks');
    const sparks = Array.from({ length: 34 }, () => ({ a: rnd() * TAU, r: Math.sqrt(rnd()), ph: rnd() * TAU, sp: 0.6 + rnd() * 1.4 }));
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h * 0.45;
      // Medio ancho y medio alto del cerebro en pantalla. La órbita (R) nunca pasa del 46 % del ancho: no se corta.
      const BW = Math.min(w * 0.3, h * 0.5), BH = BW * 0.56;
      const R = BW * 1.42;
      const el = media?.current;
      if (el) {
        const px = `${Math.round(BW * 2.6)}px`;
        if (el.style.width !== px) el.style.width = px;
      }
      const tilt = 0.32;
      // Órbita
      ctx.globalCompositeOperation = 'source-over';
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
          ctx.globalAlpha = 0.9;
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
        ctx.globalAlpha = 1;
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
      // Destellos sobre el cerebro
      for (const s of sparks) {
        const tw = Math.max(0, Math.sin(t * 0.0012 * s.sp + s.ph));
        if (tw < 0.2) continue;
        const x = cx + Math.cos(s.a) * s.r * BW * 0.85, y = cy - BH * 0.1 + Math.sin(s.a) * s.r * BH * 0.8;
        ctx.globalAlpha = tw * 0.9;
        const z = 3 + tw * 9;
        ctx.drawImage(sp, x - z, y - z, z * 2, z * 2);
        const L = z * 2.6;
        ctx.fillStyle = 'rgba(255,236,215,0.8)';
        ctx.globalAlpha = tw * 0.6;
        ctx.fillRect(x - L, y - 0.4, L * 2, 0.8);
        ctx.fillRect(x - 0.4, y - L * 0.7, 0.8, L * 1.4);
      }
      // Barrido holográfico de arriba abajo
      const k = (t * 0.00012) % 1;
      const sy = cy - BH * 1.1 + k * BH * 2.3;
      const band = ctx.createLinearGradient(0, sy - 26, 0, sy + 26);
      band.addColorStop(0, 'rgba(255,190,130,0)');
      band.addColorStop(0.5, 'rgba(255,200,150,0.16)');
      band.addColorStop(1, 'rgba(255,190,130,0)');
      ctx.globalAlpha = Math.sin(k * Math.PI);
      ctx.fillStyle = band;
      ctx.beginPath();
      ctx.ellipse(cx, cy, BW * 0.98, BH * 1.2, 0, 0, TAU);
      ctx.clip();
      ctx.fillRect(cx - BW, sy - 26, BW * 2, 52);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }, [ref, front, media]);
}

/** El cerebro de Genesis: el holograma, con órbita, destellos y un barrido de luz. */
export default function GenesisBrain({ className = '' }: { className?: string }) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const media = useRef<HTMLDivElement>(null);
  useLayer(back, false, media);
  useLayer(front, true);
  const video = useRef<HTMLVideoElement>(null);
  // El giro es lento y es lo que muestra la página: se reproduce siempre, aunque el navegador no quiera autoplay.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    const play = () => { if (v.paused) v.play().catch(() => {}); };
    play();
    v.addEventListener('canplay', play);
    const evs = ['pointerdown', 'pointermove', 'touchstart', 'scroll', 'keydown'] as const;
    evs.forEach((e) => window.addEventListener(e, play, { passive: true }));
    const onVis = () => { if (!document.hidden) play(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      v.removeEventListener('canplay', play);
      evs.forEach((e) => window.removeEventListener(e, play));
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return (
    <div className={`brain ${className}`} aria-hidden="true">
      <canvas ref={back} className="brain__fx" />
      <div ref={media} className="brain__media">
        <video ref={video} className="brain__img" poster="/brand/cerebro.webp" autoPlay muted loop playsInline preload="auto" disablePictureInPicture>
          <source src="/brand/cerebro.mp4" type="video/mp4" />
          <source src="/brand/cerebro.webm" type="video/webm" />
        </video>
      </div>
      <canvas ref={front} className="brain__fx" />
    </div>
  );
}
