// Utilidades compartidas por los dibujos de marca (orbe, portadas y mapa).

/** PRNG determinístico a partir de un texto: la misma portada para el mismo módulo. */
export function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Sprite de brillo naranja (se dibuja con 'lighter' para que sume luz). */
let glowCache: HTMLCanvasElement | null = null;
export function glowSprite() {
  if (glowCache) return glowCache;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,226,190,1)');
  gr.addColorStop(0.22, 'rgba(255,150,70,0.9)');
  gr.addColorStop(0.55, 'rgba(240,100,31,0.25)');
  gr.addColorStop(1, 'rgba(240,100,31,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowCache = c;
  return c;
}

/** Ajusta el canvas a su tamaño en pantalla y a la densidad de píxeles. */
export function fitCanvas(cv: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/** Corre `draw` en cada cuadro solo mientras el canvas está en pantalla (y una vez si hay movimiento reducido). */
export function animate(cv: HTMLCanvasElement, draw: (t: number) => void, opts: { always?: boolean } = {}) {
  let raf = 0, visible = false, stopped = false;
  const still = reducedMotion();
  const loop = (t: number) => {
    if (stopped) return;
    draw(t);
    if (!still && (visible || opts.always)) raf = requestAnimationFrame(loop);
  };
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    cancelAnimationFrame(raf);
    if (visible) raf = requestAnimationFrame(loop);
  });
  io.observe(cv);
  const ro = new ResizeObserver(() => draw(performance.now()));
  ro.observe(cv);
  requestAnimationFrame((t) => draw(t));
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
  };
}

/** Un punto 3D rotado (yaw sobre Y, pitch sobre X) y proyectado con perspectiva. */
export type V3 = { x: number; y: number; z: number };
export function rot(p: V3, yaw: number, pitch: number): V3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy;
  const cp = Math.cos(pitch), spn = Math.sin(pitch);
  return { x, y: p.y * cp - z1 * spn, z: p.y * spn + z1 * cp };
}
export function proj(p: V3, cx: number, cy: number, R: number, f = 3.2) {
  const s = f / (f + p.z);
  return { x: cx + p.x * R * s, y: cy + p.y * R * s, s, z: p.z };
}
