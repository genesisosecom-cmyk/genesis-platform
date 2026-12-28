// Solo para /demo/anuncios (rama de prueba): datos de ejemplo para ver el diseño sin GetHookd ni sesión.
// Marca y anuncios inventados; las miniaturas son dibujos simples. Nada de esto corre en el campus real.
import type { Ad, BrandHit, BrandReport, Funnel } from './api';

const TONOS: [string, string][] = [['#3b2416', '#c2410c'], ['#1d2430', '#5b7a99'], ['#2a1f12', '#d6a35c'], ['#14231c', '#4f9b76'], ['#2b1720', '#b4577a'], ['#221a2e', '#7d63b8']];

/** Una miniatura vertical dibujada: fondo en degradé, un "producto" y una mano. */
function thumb(i: number, w = 400, h = 500) {
  const [a, b] = TONOS[i % TONOS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><rect x="${w * 0.28}" y="${h * 0.22}" width="${w * 0.44}" height="${h * 0.46}" rx="22" fill="rgba(0,0,0,.35)"/><rect x="${w * 0.33}" y="${h * 0.3}" width="${w * 0.34}" height="${h * 0.08}" rx="8" fill="rgba(255,255,255,.55)"/><circle cx="${w * 0.5}" cy="${h * 0.52}" r="${w * 0.09}" fill="rgba(255,255,255,.25)"/><ellipse cx="${w * (0.3 + (i % 3) * 0.2)}" cy="${h * 0.9}" rx="${w * 0.3}" ry="${h * 0.16}" fill="rgba(240,190,150,.35)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Una captura dibujada de una página de producto. */
function pagina(i: number) {
  const [a, b] = TONOS[i % TONOS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f6f1ec"/><rect width="640" height="36" fill="#1b1410"/><rect x="24" y="12" width="90" height="12" rx="6" fill="#ffffff55"/><rect x="24" y="60" width="280" height="300" rx="14" fill="${a}"/><rect x="60" y="110" width="210" height="190" rx="18" fill="${b}"/><rect x="330" y="70" width="260" height="22" rx="6" fill="#2a211b"/><rect x="330" y="104" width="200" height="14" rx="6" fill="#8a7f76"/><rect x="330" y="140" width="110" height="26" rx="6" fill="#c2410c"/><rect x="330" y="186" width="280" height="10" rx="5" fill="#cfc6be"/><rect x="330" y="204" width="250" height="10" rx="5" fill="#cfc6be"/><rect x="330" y="222" width="230" height="10" rx="5" fill="#cfc6be"/><rect x="330" y="270" width="280" height="46" rx="10" fill="#1b1410"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

let n = 0;
function ad(brand: string, title: string, body: string, cta: string, video = true): Ad {
  const i = n++;
  return {
    id: `demo-${i}`, brandId: 1, brand, logo: '', title, body, format: video ? 'Video' : 'Estático', start: '2026-11-17', days: 33 - (i % 20),
    stars: 5 - (i % 3), score: ['Winning', 'Optimized', 'Growing'][i % 3], used: 3 + (i % 7), variants: 2 + (i % 4), thumb: thumb(i), video: video ? 'demo.mp4' : '',
    length: video ? 24 + (i % 40) : null, link: 'https://casa-norte.example/', domain: 'casa-norte.example', cta, pageType: 'product_page', share: '', meta: '',
  };
}

const B = 'Casa Norte';
const F1 = [
  ad(B, 'Apretá cualquier tornillo sin esfuerzo ni desgaste', 'El destornillador eléctrico que entra en un cajón y te salva cualquier arreglo de la casa. Batería para 3 meses, 30 puntas y maletín.', 'Comprar ahora'),
  ad(B, 'El regalo que tu viejo sí va a usar', 'Set completo con maletín. Envío gratis a todo el país.', 'Comprar ahora'),
  ad(B, 'Armé el placard en 10 minutos', 'Probalo 30 días. Si no te sirve, te devolvemos la plata.', 'Ver oferta', false),
  ad(B, 'Dejá de pelear con los tornillos', 'Recargable por USB-C, liviano y con luz LED.', 'Comprar ahora'),
  ad(B, 'Hasta 40 % menos solo esta semana', 'Stock limitado.', 'Comprar ahora'),
];
const F2 = [
  ad(B, 'Organizá todo el taller en un solo lugar', 'Organizador de pared con 48 ganchos. Se instala sin agujerear.', 'Ver más'),
  ad(B, 'Antes y después de mi garaje', 'Lo que cambia tener cada herramienta a la vista.', 'Comprar ahora', false),
  ad(B, 'Lo instalé en 5 minutos', 'Sin taladro, sin tarugos.', 'Comprar ahora'),
];
const F3 = [
  ad(B, '7 herramientas que todo departamento necesita', 'Una lista armada por gente que arregla casas hace 20 años.', 'Leer la nota', false),
  ad(B, 'Por qué los electricistas usan esta pinza', 'La nota que explica el truco.', 'Leer la nota'),
];
const F4 = [ad(B, '¿Qué herramienta te falta? Hacé el test', 'Respondé 4 preguntas y te armamos el kit.', 'Hacer el test')];
const F5 = [ad(B, 'Linterna recargable de 1000 lúmenes', 'Para cortes de luz y camping.', 'Comprar ahora', false)];

const FUNNELS: Funnel[] = [
  { url: 'https://casa-norte.example/products/destornillador-electrico-inalambrico-recargable-set-30-piezas-con-maletin', path: '', ads: 18, share: 3.98, type: 'product_page', firstSeen: '2026-11-17', change7d: 12.5, next: '', preview: '', top: F1 },
  { url: 'https://casa-norte.example/products/organizador-de-pared-48-ganchos', path: '', ads: 11, share: 2.43, type: 'product_page', firstSeen: '2026-10-02', change7d: -4, next: 'https://casa-norte.example/cart', preview: pagina(1), top: F2 },
  { url: 'https://notas.casa-norte.example/7-herramientas-que-todo-departamento-necesita', path: '', ads: 7, share: 1.55, type: 'listicle', firstSeen: '2026-12-01', change7d: 40, next: 'https://casa-norte.example/collections/kits', preview: pagina(2), top: F3 },
  { url: 'https://casa-norte.example/pages/quiz-kit-ideal', path: '', ads: 4, share: 0.88, type: 'quiz_page', firstSeen: '2026-12-10', change7d: null, next: 'https://casa-norte.example/products/kit-a-medida', preview: '', top: F4 },
  { url: 'https://casa-norte.example/', path: '', ads: 2, share: 0.44, type: 'homepage', firstSeen: '2026-09-14', change7d: 0, next: '', preview: '', top: F5 },
];

const REPORT: BrandReport = {
  brand: { id: 1, name: B, logo: '', domain: 'casa-norte.example', active: 452, withLanding: 431, totalFunnels: 53 },
  overview: {
    matching: 452, analyzed: 120,
    tiers: [{ value: 'winning', count: 38 }, { value: 'optimized', count: 74 }, { value: 'growing', count: 120 }, { value: 'scaling', count: 96 }, { value: 'testing', count: 124 }],
    formats: [{ by: 'display_formats', sample: null, basis: 'all', items: [{ value: 'video', count: 301 }, { value: 'image', count: 121 }, { value: 'carousel', count: 30 }] }],
    offers: [{ by: 'offer_type', sample: 120, basis: 'analyzed_ads', items: [{ value: 'free_shipping', count: 64 }, { value: 'percent_off', count: 41 }, { value: 'guarantee', count: 22 }, { value: 'bundle', count: 12 }] }],
    angles: [{ by: 'angle', sample: 120, basis: 'analyzed_ads', items: [{ value: 'problem_solution', count: 52 }, { value: 'benefits', count: 33 }, { value: 'social_proof', count: 19 }, { value: 'offer', count: 16 }] }],
    personas: [{ by: 'who_in_ad', sample: 120, basis: 'analyzed_ads', items: [{ value: 'customer_creator', count: 61 }, { value: 'nobody', count: 44 }, { value: 'expert', count: 15 }] }],
    hooks: [{ by: 'written_hook', sample: 120, basis: 'analyzed_ads', items: [{ value: 'callout', count: 40 }, { value: 'bold_claim', count: 35 }, { value: 'question', count: 25 }, { value: 'story', count: 20 }] }],
  },
  funnels: FUNNELS,
  brands_left: 3, brands_daily: 5,
};

// Casos difíciles, todos inventados, con la forma de lo que manda GetHookd de verdad.
const vacia = (url: string, ads: number | null, share: number | null, type: string, top: Ad[] = []): Funnel => ({ url, path: '', ads, share, type, firstSeen: '2026-08-03', change7d: null, next: '', preview: '', top });
const largo = (t: string, d: number, x: Partial<Ad> = {}): Ad => ({ ...ad('Vitalia Naturals', t, 'Want a simple way to support your body from within?\n\nIntroducing Vitalia Beetroot, a premium capsule formula that supports healthy circulation and everyday energy. Two capsules a day, free shipping over $50 and a 90-day guarantee.\nStock up for the season with the bundle.', 'Learn more'), days: d, share: 'https://casa-norte.example/anuncio', ...x });
const DUROS: Record<number, BrandReport> = {
  8: { ...REPORT, funnels: FUNNELS.map((f) => ({ ...f, change7d: null, next: '', preview: '' })) },
  4: { ...REPORT, brand: { id: 4, name: 'Vitalia Naturals Wellness Company International ', logo: 'https://casa-norte.example/no-existe.png', domain: 'shop.vitalia-naturals-wellness.example', active: 4042, withLanding: 3987, totalFunnels: 214 },
    overview: { ...REPORT.overview, matching: 4042, analyzed: 1422, tiers: [{ value: 'winning', count: 305 }, { value: 'optimized', count: 481 }, { value: 'growing', count: 1115 }, { value: 'scaling', count: 971 }, { value: 'testing', count: 972 }],
      formats: [{ by: 'display_formats', sample: 4042, basis: 'matching_ads', items: [{ value: 'video', count: 2512 }, { value: 'image', count: 1502 }, { value: 'dco', count: 24 }] }, { by: 'video_format', sample: 1422, basis: 'analyzed_ads', items: [{ value: 'ugc', count: 418 }, { value: 'animation', count: 60 }] }],
      offers: [{ by: 'offer_type', sample: 1422, basis: 'analyzed_ads', items: [{ value: 'none', count: 1133 }, { value: 'guarantee', count: 251 }] }],
      hooks: [{ by: 'written_hook', sample: 1422, basis: 'analyzed_ads', items: [{ value: 'callout', count: 1047 }, { value: 'price_offer', count: 20 }] }, { by: 'spoken_hook', sample: 1422, basis: 'analyzed_ads', items: [{ value: 'story', count: 291 }, { value: 'none', count: 171 }] }] },
    funnels: [
      vacia('https://shop.vitalia-naturals-wellness.example/', 2003, 49.55, ''),
      vacia('https://offer.vitalia-deals.example/pages/3f2a9c1b-77aa-4c0e-9d1f-0a1b2c3d4e5f', 831, 20.56, '', [largo('Learn the benefits of female-focused beef organs →', 1), largo('', 111, { format: 'Varias versiones', video: '', length: null, thumb: 'https://casa-norte.example/no.jpg' }), largo('Support stamina and heart health every single day with the original cold-pressed organic beetroot formula', 107, { length: 604 }), largo('Buy 3 Get 3 FREE!', 39)]),
      vacia('https://www.facebook.com/vitalianaturals', 307, 7.6, '', [largo("Restore Your Body's Natural Defense", 41)]),
      vacia('https://shop.vitalia-naturals-wellness.example/products/rbh8k2m4q1', 258, 6.38, 'advertorial', [largo('Was $49.99. Now $34.99', 47), largo('Try it', 48)]),
      vacia('https://shop.vitalia-naturals-wellness.example/collections/all-supplements-superfoods-and-daily-greens', 120, 2.97, 'collection_page', [largo('Shop all', 12), largo('Shop all', 12), largo('Shop all', 12)]),
      vacia('https://shop.vitalia-naturals-wellness.example/pages/quiz', 44, 1.09, 'quiz_page'), vacia('https://falla.example/x', 21, 0.52, 'listicle'), vacia('https://vacio.example/y', null, null, ''),
    ] },
  5: { ...REPORT, brand: { id: 5, name: 'Un Solo Funnel', logo: '', domain: '', active: 3, withLanding: 3, totalFunnels: 1 }, overview: { ...REPORT.overview, matching: 3, analyzed: 3, tiers: [{ value: 'growing', count: 1 }, { value: 'testing', count: 2 }], personas: [], formats: [{ by: 'display_formats', sample: 3, basis: 'matching_ads', items: [{ value: 'video', count: 2 }] }], hooks: [], offers: [], angles: [] },
    funnels: [vacia('https://un-solo.example/products/gotas-de-oregano', 3, 100, 'product_page', [largo("Powered by Two of Nature's Most Studied Botanicals 🌿", 66), largo('Oil of oregano', 55), largo('Oil of oregano', 66)])] },
  6: { ...REPORT, brand: { id: 6, name: 'Dos Funnels', logo: '', domain: 'dos.example', active: 9, withLanding: null, totalFunnels: 2 }, overview: { matching: 9, analyzed: 0, tiers: [{ value: 'testing', count: 9 }], formats: [{ by: 'display_formats', sample: 9, basis: 'matching_ads', items: [{ value: 'image', count: 9 }] }], offers: [], angles: [], personas: [], hooks: [] },
    funnels: [vacia('https://dos.example/', 1, 11.1, 'homepage', [largo('Un anuncio solo', 5)]), vacia('https://dos.example/blogs/notas/por-que-dormis-mal', 8, 88.9, 'blog_post', [largo('Por qué dormís mal', 5), largo('La nota', 9)])] },
  7: { ...REPORT, brand: { id: 7, name: 'Sin Páginas', logo: '', domain: 'sin.example', active: 12, withLanding: 0, totalFunnels: 0 }, funnels: [] },
};

const HITS: BrandHit[] = [
  { id: 1, name: B, logo: '', domain: 'casa-norte.example', active: 452 },
  { id: 2, name: 'Casa Norte Outlet', logo: '', domain: 'outlet.casa-norte.example', active: 37 },
  { id: 3, name: 'Norte Hogar', logo: '', domain: '', active: 8 },
  { id: 4, name: "Vitalia Naturals Wellness Company International ", logo: "", domain: "shop.vitalia.example", active: 4042 },
];

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Responde como la función gethookd, con datos de ejemplo. ?cargando=1 deja el reporte cargando. */
export async function demoHookd(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const q = new URLSearchParams(window.location.search);
  await espera(250);
  switch (body.action) {
    case 'peek': return { brands_left: 3, brands_daily: 5 };
    case 'brands': return { brands: HITS };
    case 'brand':
      if (q.get('cargando')) await new Promise(() => {});
      if (body.brand_id === 9) return { __error: 'Usaste los 5 reportes de marca de hoy. Mañana se renuevan.', brands_left: 0 };
      if (DUROS[Number(body.brand_id)]) return DUROS[Number(body.brand_id)];
      return q.get('vacio') ? { ...REPORT, funnels: [] } : REPORT;
    case 'funnel_ads':
      await espera(500);
      if (String(body.url).includes('falla')) return { __error: 'No se pudo conectar con la biblioteca. Probá de nuevo.' };
      if (String(body.url).includes('vacio')) return { ads: [] };
      if (body.brand_id === 4) return { ads: [largo('Restore your energy', 47), largo('Real food, not synthetic', 63), largo('Vitamins that absorb better', 81), largo('90-day guarantee', 12), largo('Free gift', 9), largo('Story of a customer', 7), largo('Before and after', 5), largo('Quiz', 3)] };
      return { ads: FUNNELS.find((f) => f.url === body.url)?.top ?? [] };
    case 'search': return { ads: [...F1, ...F2, ...F3, ...F4, ...F5], total: 18420, has_more: true, remaining_today: 47 };
    default: return {};
  }
}
