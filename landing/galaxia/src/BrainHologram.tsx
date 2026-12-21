import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * El cerebro de Genesis AI en 3D real: partículas sobre la superficie de un modelo del cerebro,
 * sinapsis entre puntos cercanos, pulsos de luz que lo recorren y resplandor (bloom).
 * El último paso convierte el brillo en transparencia: se suma a la página como luz, sin recuadro.
 *
 * /brand/cerebro-points.bin: [uint32 N][uint32 S][int16 pos 3N][int8 normal 3N][uint16 seg 2S]
 * Posiciones normalizadas a [-1, 1] en el eje más largo.
 */

/** Copia de la landing: los puntos viajan junto al bundle (en el campus están en /brand/). */
const POINTS_URL = '/lp/galaxia/cerebro-points.bin';

const VERT = /* glsl */ `
  attribute vec3 normal2;
  attribute float seed;
  uniform float uTime;
  uniform float uPhase;
  uniform float uAct;
  uniform float uSize;
  uniform float uPx;
  uniform vec3 uBurstPos;
  uniform float uBurstAge;
  varying float vGlow;
  varying float vRim;
  varying float vLit;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal2);
    vec3 v = normalize(-mv.xyz);
    vRim = pow(1.0 - abs(dot(n, v)), 2.2);
    // Luz lateral: marca los pliegues
    vec3 L = normalize(vec3(-0.5, 0.7, 0.6));
    vLit = max(dot(n, L), 0.0);
    // Pulsos que viajan por el cerebro, como señales
    float w1 = sin(dot(position, vec3(0.9, 0.35, 0.2)) * 5.0 - uPhase * 1.6);
    float w2 = sin(dot(position, vec3(-0.3, 0.8, 0.5)) * 7.0 - uPhase * 1.1 + 1.7);
    float pulse = pow(max(0.0, w1), 18.0) + pow(max(0.0, w2), 24.0) * 0.8;
    // Pensando: más frentes de señal, en todas las direcciones
    float w3 = sin(dot(position, vec3(0.2, -0.6, 0.9)) * 9.0 - uPhase * 2.3 + 0.6);
    float w4 = sin(length(position - vec3(0.3, 0.2, -0.2)) * 14.0 - uPhase * 3.1);
    pulse += uAct * (pow(max(0.0, w3), 22.0) * 0.55 + pow(max(0.0, w4), 26.0) * 0.6);
    // Una zona que se activa (cuando la IA usa una herramienta): una onda que sale de un punto y se apaga.
    float bd = length(position - uBurstPos);
    pulse += exp(-uBurstAge * 1.4) * pow(max(0.0, sin(bd * 11.0 - uBurstAge * 5.5)), 10.0) * smoothstep(0.9, 0.0, bd) * 1.1;
    float tw = 0.55 + 0.45 * sin(uTime * (0.8 + seed * 2.2) + seed * 40.0);
    // Neuronas que se disparan: pocas en calma, muchas cuando piensa
    float fireRate = 3.0 + uAct * 9.0;
    float fire = step(0.992 - uAct * 0.035, seed) * pow(max(0.0, sin(uTime * fireRate * (0.6 + seed) + seed * 90.0)), 6.0 - uAct * 3.0);
    vGlow = pulse * 1.3 + tw * 0.15 + fire * (0.8 + uAct * 0.3);
    gl_PointSize = max(1.2, uSize * uPx * (0.7 + seed * 0.6 + pulse * 0.9 + fire * 0.8 * uAct) / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uHot;
  uniform float uAct;
  varying float vGlow;
  varying float vRim;
  varying float vLit;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.0, d);
    float k = clamp(vRim * 0.45 + vGlow * 0.7 + vLit * 0.15, 0.0, 1.0);
    vec3 col = mix(uBase, uHot, k);
    float a = core * (0.05 + vLit * 0.16 + vRim * 0.42 + vGlow * 0.55);
    gl_FragColor = vec4(col * a, a);
  }
`;

const LINE_VERT = /* glsl */ `
  uniform float uPhase;
  uniform float uAct;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float w = sin(dot(position, vec3(0.9, 0.35, 0.2)) * 5.0 - uPhase * 1.6);
    float w3 = sin(dot(position, vec3(0.2, -0.6, 0.9)) * 9.0 - uPhase * 2.3 + 0.6);
    vA = 0.03 + uAct * 0.03 + pow(max(0.0, w), 10.0) * 0.35 + uAct * pow(max(0.0, w3), 10.0) * 0.3;
    gl_Position = projectionMatrix * mv;
  }
`;
const LINE_FRAG = /* glsl */ `
  uniform vec3 uBase;
  varying float vA;
  void main() { gl_FragColor = vec4(uBase * vA, vA); }
`;

// Chispas que corren por las sinapsis, de un punto al otro (solo se ven cuando piensa).
const SPARK_VERT = /* glsl */ `
  attribute vec3 pb;
  attribute float off;
  uniform float uPhase;
  uniform float uAct;
  uniform float uSize;
  uniform float uPx;
  varying float vA;
  void main() {
    float k = fract(uPhase * (0.35 + off * 0.5) + off * 7.0);
    vec3 p = mix(position, pb, k);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vA = uAct * sin(k * 3.14159);
    gl_PointSize = uSize * uPx * 2.0 * (0.5 + vA) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const SPARK_FRAG = /* glsl */ `
  uniform vec3 uHot;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5 || vA < 0.01) discard;
    float a = smoothstep(0.5, 0.0, d) * vA * 0.8;
    gl_FragColor = vec4(uHot * a, a);
  }
`;

async function loadPoints(url: string) {
  const buf = await (await fetch(url)).arrayBuffer();
  const head = new Uint32Array(buf, 0, 2);
  const N = head[0], S = head[1];
  let o = 8;
  const p16 = new Int16Array(buf, o, N * 3); o += N * 6;
  const n8 = new Int8Array(buf, o, N * 3); o += N * 3;
  o = Math.ceil(o / 2) * 2;
  const seg = new Uint16Array(buf, o, S * 2);
  const pos = new Float32Array(N * 3);
  const nrm = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) { pos[i] = p16[i] / 32767; nrm[i] = n8[i] / 127; }
  return { N, pos, nrm, seg };
}

/**
 * Cómo se integra el cerebro en Genesis AI (opcional; sin esto se ve como siempre).
 * Lo escribe la página y lo lee el cuadro de animación: cambiarlo no vuelve a dibujar React ni reinicia nada.
 */
export type BrainState = 'idle' | 'thinking' | 'tool' | 'streaming' | 'error' | 'off';
export type BrainLook = {
  /** 0 = protagonista (inicio), 1 = de fondo (conversación). Se llega de a poco. */
  ambient: number;
  state: BrainState;
  /** Sube cada vez que la IA usa una herramienta: se activa una zona del cerebro. */
  burst: number;
  /** Dónde va en el inicio: centro (px desde arriba) y medio ancho (px). */
  hero: { cy: number; bw: number } | null;
  /** Dónde va de fondo. */
  back: { cy: number; bw: number } | null;
  /** Lo que se está mostrando ahora (lo leen las capas de la órbita). */
  out: { cy: number; bw: number; gain: number; fx: number; amb: number };
};
export function newLook(): BrainLook {
  return { ambient: 0, state: 'idle', burst: 0, hero: null, back: null, out: { cy: 0, bw: 0, gain: 1, fx: 1, amb: 0 } };
}

export default function BrainHologram({ className = '', active = false, look }: { className?: string; active?: boolean; look?: React.MutableRefObject<BrainLook> }) {
  const host = useRef<HTMLDivElement>(null);
  const act = useRef(active);
  act.current = active;

  useEffect(() => {
    const el = host.current!;
    let disposed = false;
    let raf = 0;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const group = new THREE.Group();
    scene.add(group);

    const base = new THREE.Color('#ff5a0a');
    const hot = new THREE.Color('#ffc08a');
    const uniforms = { uTime: { value: 0 }, uPhase: { value: 0 }, uAct: { value: 0 }, uSize: { value: 0.012 }, uPx: { value: 800 }, uBase: { value: base }, uHot: { value: hot }, uBurstPos: { value: new THREE.Vector3(9, 9, 9) }, uBurstAge: { value: 99 } };
    const lineUniforms = { uPhase: uniforms.uPhase, uAct: uniforms.uAct, uBase: { value: base } };

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.62, 0.35, 0.2);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    // Brillo → alfa (color premultiplicado): el negro queda transparente y la luz se suma a la página.
    // uGain: cuánta luz llega a la página (1 = como siempre; Genesis AI la baja cuando el cerebro queda de fondo).
    const toAlpha = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uGain: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform float uGain; varying vec2 vUv; void main() { vec3 c = texture2D(tDiffuse, vUv).rgb * uGain; float a = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0); gl_FragColor = vec4(c, a); }',
    });
    composer.addPass(toAlpha);

    // Núcleo: un brillo suave adentro
    const glowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,140,60,0.22)');
      r.addColorStop(0.5, 'rgba(255,106,26,0.05)');
      r.addColorStop(1, 'rgba(255,106,26,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    core.scale.set(2.2, 1.6, 1);
    group.add(core);

    let pointsPos: Float32Array | null = null;
    loadPoints(POINTS_URL).then(({ N, pos, nrm, seg }) => {
      if (disposed) return;
      pointsPos = pos;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal2', new THREE.BufferAttribute(nrm, 3));
      const seeds = new Float32Array(N);
      for (let i = 0; i < N; i++) seeds[i] = ((i * 2654435761) % 1000) / 1000;
      g.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
      const pts = new THREE.Points(g, new THREE.ShaderMaterial({
        uniforms, vertexShader: VERT, fragmentShader: FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      group.add(pts);
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      lg.setIndex(new THREE.BufferAttribute(new Uint32Array(seg), 1));
      group.add(new THREE.LineSegments(lg, new THREE.ShaderMaterial({
        uniforms: lineUniforms, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      })));
      // Chispas: una por sinapsis (hasta 2.400), viajando de un extremo al otro
      const S = Math.min(seg.length / 2, 2400);
      const pa = new Float32Array(S * 3), pb = new Float32Array(S * 3), off = new Float32Array(S);
      for (let k = 0; k < S; k++) {
        const i = seg[k * 2], j = seg[k * 2 + 1];
        const flip = k % 2 === 0;
        for (let c = 0; c < 3; c++) {
          pa[k * 3 + c] = pos[(flip ? i : j) * 3 + c];
          pb[k * 3 + c] = pos[(flip ? j : i) * 3 + c];
        }
        off[k] = ((k * 2654435761) % 997) / 997;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(pa, 3));
      sg.setAttribute('pb', new THREE.BufferAttribute(pb, 3));
      sg.setAttribute('off', new THREE.BufferAttribute(off, 1));
      const sparks = new THREE.Points(sg, new THREE.ShaderMaterial({
        uniforms, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      sparks.frustumCulled = false;
      group.add(sparks);
    }).catch(() => {});

    let w = 0, h = 0;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    /** Pone el cerebro con medio ancho BW píxeles y el centro a cy píxeles del borde de arriba. */
    const place = (BW: number, cy: number) => {
      if (!h || BW <= 0) return;
      camera.position.set(0, 0, (h / 2) / (BW * tanHalf));
      camera.lookAt(0, 0, 0);
      group.position.y = (h / 2 - cy) / BW;
    };
    const resize = () => {
      w = el.clientWidth; h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloom.resolution.set(w, h);
      camera.aspect = w / h;
      uniforms.uPx.value = h;
      camera.updateProjectionMatrix();
      if (look) return; // Con `look`, el tamaño y la posición se calculan en cada cuadro.
      // Mismo tamaño que la órbita de GenesisBrain: medio ancho del cerebro = BW píxeles, centro al 45 % del alto
      const BW = Math.min(w * (w < 600 ? 0.4 : 0.3), h * 0.5);
      place(BW, h * 0.45);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    let visible = true;
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; });
    io.observe(el);

    const clock = new THREE.Clock();
    let spin = 0;
    // Con `look`: lo que se ve ahora, que se acerca de a poco a lo que pide la página.
    const cur = { amb: look?.current.ambient ?? 0, gain: 1, cy: 0, bw: 0, burst: look?.current.burst ?? 0, state: 'idle' as BrainState, still: 0, frame: 0, px: 0 };
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) { clock.getDelta(); return; }
      const L = look?.current;
      // De fondo y en calma, la mitad de los cuadros alcanza: menos GPU mientras leés y hacés scroll.
      cur.frame++;
      if (L && cur.amb > 0.97 && cur.state === 'idle' && uniforms.uAct.value < 0.02 && cur.frame % 2) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      // Qué tan activo está: pensando a pleno, usando herramientas y escribiendo un poco menos.
      let target = act.current ? 1 : 0;
      if (L) {
        if (L.state !== cur.state && L.state === 'error') { cur.burst = -1; }
        cur.state = L.state;
        target = { idle: 0, thinking: 1, tool: 0.8, streaming: 0.55, error: 0, off: 0 }[L.state];
        const k = 1 - Math.exp(-dt / (reduce ? 0.01 : 0.22));
        cur.amb += (L.ambient - cur.amb) * k;
        // Luz: protagonista a pleno; de fondo muy baja pero con los detalles; sin conexión, baja energía.
        const gainT = (0.84 - Math.max(cur.amb, L.ambient * 0.6) * 0.69) * (L.state === 'off' ? 0.45 : L.state === 'error' ? 0.8 : 1) + uniforms.uAct.value * (0.05 + cur.amb * 0.09);
        cur.gain += (gainT - cur.gain) * (1 - Math.exp(-dt / 0.3));
        toAlpha.uniforms.uGain.value = cur.gain;
        const hero = L.hero ?? { cy: h * 0.45, bw: Math.min(w * (w < 600 ? 0.4 : 0.3), h * 0.5) };
        const back = L.back ?? { cy: h * 0.5, bw: hero.bw * 2 };
        const e = cur.amb * cur.amb * (3 - 2 * cur.amb);
        cur.cy = hero.cy + (back.cy - hero.cy) * e;
        cur.bw = hero.bw + (back.bw - hero.bw) * e;
        // Respiración suave
        const breath = reduce ? 1 : 1 + Math.sin(t * 0.9) * 0.008;
        place(cur.bw * breath, cur.cy);
        // Una herramienta nueva: una zona del cerebro se activa (un punto real de la superficie).
        if (L.burst !== cur.burst && pointsPos) {
          const n = pointsPos.length / 3;
          const i = Math.floor(Math.random() * n) * 3;
          uniforms.uBurstPos.value.set(pointsPos[i], pointsPos[i + 1], pointsPos[i + 2]);
          uniforms.uBurstAge.value = 0;
          cur.burst = L.burst;
        }
        uniforms.uBurstAge.value += dt;
        // Detalle de fondo: menos densidad de píxeles cuando está de fondo (se nota poco y libera la GPU).
        const px = Math.min(window.devicePixelRatio, cur.amb > 0.6 ? 1.25 : 1.75);
        if (px !== cur.px) { cur.px = px; renderer.setPixelRatio(px); renderer.setSize(w, h, false); composer.setPixelRatio(px); composer.setSize(w, h); }
        L.out = { cy: cur.cy, bw: cur.bw, gain: cur.gain, fx: Math.max(0, 1 - cur.amb * 1.15) * (L.state === 'off' ? 0.5 : 1), amb: cur.amb };
      }
      // Se enciende rápido y se apaga despacio
      const a = uniforms.uAct.value;
      uniforms.uAct.value = a + (target - a) * (target > a ? 0.06 : 0.018);
      const A = uniforms.uAct.value;
      uniforms.uTime.value = t;
      // De fondo gira a un tercio de la velocidad; sin conexión, más lento todavía.
      const slow = L ? (1 - cur.amb * 0.7) * (L.state === 'off' ? 0.5 : 1) * (reduce ? 0.2 : 1) : 1;
      uniforms.uPhase.value += dt * (1 + A * 2.2) * (L ? 0.6 + slow * 0.4 : 1);
      spin += dt * (0.22 + A * 0.35) * slow;
      bloom.strength = 0.62 + A * 0.16;
      core.material.color.setScalar(1 + A * 0.6);
      // El mouse lo mueve solo cuando es protagonista.
      const follow = L ? 1 - cur.amb : 1;
      mouse.x += (mouse.tx * follow - mouse.x) * 0.04;
      mouse.y += (mouse.ty * follow - mouse.y) * 0.04;
      group.rotation.y = spin + mouse.x * 0.25;
      group.rotation.x = -0.12 + mouse.y * 0.12;
      group.position.x = 0;
      core.position.y = Math.sin(t * 0.7) * 0.02;
      group.children.forEach((c) => { if (c !== core) c.position.y = Math.sin(t * 0.7) * 0.04; });
      composer.render();
    };
    loop();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | undefined;
        mat?.dispose();
      });
      glowTex.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} className={`brain__holo ${className}`} aria-hidden="true" />;
}
