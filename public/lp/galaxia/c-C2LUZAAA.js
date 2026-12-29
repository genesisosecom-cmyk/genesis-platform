// Los datos de ejemplo de Ad Radar y Funnel Hacking en la landing (build.mjs lo pone en lugar de app/src/ads/demo.ts).
// Suplementos: tres anuncios activos que se vieron en la app (captura del 19/12/2026) y tres dibujados.
// Todo lo demás son marcas inventadas con dibujos propios. No llama a nadie.
const uri = (s) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;
const lienzo = (s, w = 200, h = 250) => uri(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">${s}</svg>`);
const TX = (x, y, w, c = '#cfc5ba', h = 9) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}"/>`;
// Texto con el ancho fijo: entra igual con cualquier letra del teléfono.
const T = (t, x, y, w, s, c, a = 'start') => `<text x="${x}" y="${y}" text-anchor="${a}" textLength="${w}" lengthAdjust="spacingAndGlyphs" font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-weight="800" font-size="${s}" fill="${c}">${t}</text>`;
const TALADRO = (x, y, s, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><rect x="-52" y="-22" width="78" height="40" rx="14" fill="#ff6a1a"/><rect x="24" y="-14" width="26" height="24" rx="5" fill="#2b2b2f"/><rect x="50" y="-5" width="34" height="6" rx="3" fill="#d9d4cd"/><path d="M-40 12h32l-6 58a8 8 0 0 1-8 7h-22a8 8 0 0 1-8-9z" fill="#26262a"/><rect x="-48" y="66" width="48" height="16" rx="6" fill="#ff6a1a"/><rect x="-10" y="20" width="9" height="16" rx="4" fill="#ffb27a"/></g>`;
const TORN = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-15" y="-9" width="30" height="12" rx="5" fill="#e9e3da"/><path d="M-6 3h12v44l-6 11-6-11z" fill="#b9b2a8"/><path d="M-6 12l12 5M-6 22l12 5M-6 32l12 5" stroke="#7d766d" stroke-width="3"/></g>`;
const GANCHOS = (bg, x = 0) => `<rect width="200" height="250" fill="${bg}"/><rect x="22" y="38" width="156" height="150" rx="8" fill="#d8c3a5"/>${[0, 1, 2, 3, 4, 5].map((i) => [0, 1, 2, 3, 4].map((j) => `<circle cx="${40 + i * 24}" cy="${56 + j * 28}" r="2.6" fill="#8d7556"/>`).join('')).join('')}<g transform="translate(${x} 0)"><path d="M56 62v56" stroke="#7a4a26" stroke-width="9" stroke-linecap="round"/><rect x="38" y="56" width="38" height="16" rx="4" fill="#3a3a40"/><path d="M104 60v34" stroke="#c9c9cf" stroke-width="6"/><rect x="97" y="92" width="14" height="44" rx="6" fill="#d5461a"/><path d="M146 62a12 12 0 1 0 .1 0M146 84v50" stroke="#55555c" stroke-width="8" fill="none" stroke-linecap="round"/></g>`;
const POTE = (x, y, tapa, cuerpo, banda) => `<g transform="translate(${x} ${y})"><rect x="8" width="84" height="24" rx="6" fill="${tapa}"/><rect y="20" width="100" height="112" rx="14" fill="${cuerpo}"/><rect y="52" width="100" height="50" fill="${banda}"/><rect x="8" y="28" width="9" height="96" rx="4" fill="#fff" opacity=".16"/></g>`;
const ART = {
  creatina: `<rect width="200" height="250" fill="#d7f25a"/>${T('CREATINA', 14, 42, 172, 34, '#12140a')}${T('Un scoop por día. Listo.', 14, 62, 128, 12, '#12140a')}<ellipse cx="100" cy="226" rx="72" ry="10" fill="#a9c236"/>${POTE(50, 88, '#0f110a', '#1b1e12', '#ff5a1f')}${T('FORJA', 62, 173, 76, 25, '#fff')}`,
  magnesio: `<rect width="200" height="250" fill="#1f2a5c"/><circle cx="154" cy="58" r="30" fill="#f6e7b0"/><circle cx="142" cy="50" r="28" fill="#1f2a5c"/>${T('2x1', 14, 62, 96, 58, '#fff')}${T('en magnesio', 14, 82, 96, 16, '#b9c4ff')}<ellipse cx="100" cy="230" rx="70" ry="9" fill="#151d44"/>${POTE(56, 98, '#f3efe4', '#5468d6', '#f3efe4')}${T('LUMBRE', 66, 180, 80, 20, '#1f2a5c')}`,
  colageno: `<rect width="200" height="250" fill="#f7d9c8"/><circle cx="100" cy="150" r="78" fill="#fbeee4"/>${T('Colágeno', 22, 44, 156, 36, '#7a2e1d')}${T('sabor limón', 22, 64, 86, 16, '#c2552f')}<path d="M62 96h76l-9 124a8 8 0 0 1-8 7H79a8 8 0 0 1-8-7z" fill="#fff" opacity=".75"/><path d="M65 132h70l-6 86a8 8 0 0 1-8 7H79a8 8 0 0 1-8-7z" fill="#ffd45e"/><circle cx="138" cy="100" r="23" fill="#ffc21f"/><circle cx="138" cy="100" r="18" fill="#fff3bf"/><path d="M138 82v36M120 100h36M125 87l26 26M151 87l-26 26" stroke="#ffc21f" stroke-width="3"/><rect x="84" y="78" width="7" height="122" rx="3" fill="#c2552f" transform="rotate(-8 88 140)"/>`,
  destornillador: `<rect width="200" height="250" fill="#5a2410"/><circle cx="110" cy="112" r="86" fill="#8c3a17"/>${TALADRO(92, 98, 1.06, -10)}${TORN(174, 74, -100)}<path d="M0 250c10-46 40-66 76-62s70 26 80 62z" fill="#e2ad86"/>`,
  regalo: `<rect width="200" height="250" fill="#24344a"/><circle cx="100" cy="126" r="82" fill="#33496a"/><rect x="42" y="104" width="116" height="90" rx="8" fill="#f1e4d3"/><rect x="34" y="84" width="132" height="30" rx="7" fill="#fff6ea"/><rect x="90" y="84" width="20" height="110" fill="#ff6a1a"/><path d="M100 84c-34-4-46-38-22-42 16-2 22 22 22 42 0-20 6-44 22-42 24 4 12 38-22 42z" fill="#ff6a1a"/>`,
  placard: `<rect width="200" height="250" fill="#b98a55"/><rect y="204" width="200" height="46" fill="#8a6136"/><rect x="46" y="34" width="108" height="174" rx="4" fill="#f3ead9"/><path d="M100 34v174" stroke="#c9b693" stroke-width="3"/><rect x="88" y="110" width="5" height="26" rx="2" fill="#7c6440"/><rect x="107" y="110" width="5" height="26" rx="2" fill="#7c6440"/>${TALADRO(152, 176, 0.46, 8)}`,
  tornillos: `<rect width="200" height="250" fill="#16352a"/><circle cx="100" cy="125" r="90" fill="#1f4a3a"/>${TORN(58, 58, -24)}${TORN(132, 48, 16)}${TORN(96, 116, 62)}${TORN(48, 158, 12)}${TORN(148, 146, -34)}`,
  descuento: `<rect width="200" height="250" fill="#ff6a1a"/><circle cx="100" cy="108" r="72" fill="#1b0d05"/>${T('40%', 100, 124, 88, 46, '#fff', 'middle')}${TALADRO(116, 206, 0.5)}`,
  ganchos: GANCHOS('#3b2e5a'),
  ganchos2: `${GANCHOS('#1d3b4f', 6)}<path d="M200 250c-6-60-40-80-66-70-20 10-10 40 4 70z" fill="#d79c74"/>`,
  garaje: `<rect width="100" height="250" fill="#4a4540"/><rect x="100" width="100" height="250" fill="#c95a22"/><g fill="#77706a"><rect x="12" y="150" width="34" height="50" rx="4" transform="rotate(-14 30 175)"/><rect x="48" y="170" width="40" height="38" rx="4" transform="rotate(12 68 190)"/><path d="M20 120l58 26-4 10-58-26z"/></g><rect x="114" y="60" width="72" height="12" rx="3" fill="#ffe2c4"/><rect x="114" y="116" width="72" height="12" rx="3" fill="#ffe2c4"/><rect x="114" y="172" width="72" height="12" rx="3" fill="#ffe2c4"/><g fill="#7a2f0d"><rect x="120" y="34" width="16" height="26"/><rect x="142" y="40" width="20" height="20"/><rect x="122" y="88" width="24" height="28"/><rect x="154" y="94" width="20" height="22"/><rect x="124" y="146" width="44" height="26"/></g><path d="M100 0v250" stroke="#fff" stroke-width="4"/>`,
  siete: `<rect width="200" height="250" fill="#efe4d4"/>${T('7', 100, 160, 84, 150, '#c2410c', 'middle')}${TX(34, 188, 132, '#8a7a66', 10)}${TX(50, 208, 100, '#b6a791', 10)}`,
  pinza: `<rect width="200" height="250" fill="#6d2030"/><circle cx="100" cy="120" r="86" fill="#8b2c40"/><path d="M92 40l6 58M116 40l-14 58" stroke="#d3cfc8" stroke-width="15" stroke-linecap="round"/><path d="M98 104c-30 24-36 54-34 96M102 104c30 24 38 54 36 96" stroke="#ffb03a" stroke-width="17" fill="none" stroke-linecap="round"/><circle cx="100" cy="102" r="12" fill="#4b4744"/>`,
  pregunta: `<rect width="200" height="250" fill="#ff8a3d"/>${T('?', 100, 146, 70, 130, '#241006', 'middle')}<rect x="30" y="170" width="140" height="22" rx="11" fill="#fff3e6"/><rect x="30" y="200" width="140" height="22" rx="11" fill="#fff3e6"/>`,
  linterna: `<rect width="200" height="250" fill="#101a26"/><path d="M92 128L0 40V0h150z" fill="#ffdf9e" opacity=".55"/><g transform="translate(118 150) rotate(-132)"><rect x="-20" y="-34" width="40" height="28" rx="5" fill="#ff6a1a" transform="translate(0 58)"/><rect x="-14" y="-90" width="28" height="112" rx="8" fill="#3b3b42"/></g>`,
};
const PAG = {
  producto: `<rect width="320" height="210" fill="#f7f1ea"/><rect x="16" y="16" width="138" height="170" rx="10" fill="#f0c9a8"/>${TALADRO(78, 88, 0.82, -8)}${TX(170, 22, 130, '#2a1c13', 12)}${TX(170, 42, 96, '#2a1c13', 12)}${TX(170, 66, 58, '#ff6a1a', 16)}${TX(170, 96, 134)}${TX(170, 112, 120)}${TX(170, 128, 104)}<rect x="170" y="150" width="134" height="32" rx="8" fill="#1b110a"/>${TX(204, 162, 66, '#fff', 8)}`,
  organizador: `<rect width="320" height="210" fill="#f7f1ea"/><svg x="16" y="16" width="138" height="172" viewBox="0 0 200 250">${GANCHOS('#55457f')}</svg>${TX(170, 22, 122, '#2a1c13', 12)}${TX(170, 42, 78, '#2a1c13', 12)}${TX(170, 66, 58, '#ff6a1a', 16)}${TX(170, 96, 134)}${TX(170, 112, 112)}<rect x="170" y="134" width="134" height="32" rx="8" fill="#1b110a"/>${TX(204, 146, 66, '#fff', 8)}`,
  lista: `<rect width="320" height="210" fill="#fffaf3"/>${TX(20, 16, 250, '#2a1c13', 13)}${TX(20, 36, 170, '#2a1c13', 13)}${[0, 1, 2].map((i) => `<rect x="20" y="${64 + i * 47}" width="54" height="38" rx="6" fill="${['#f0c9a8', '#d8c3a5', '#e9b1a0'][i]}"/>${T(i + 1, 88, 82 + i * 47, 9, 16, '#c2410c')}${TX(108, 69 + i * 47, 150, '#4b3a2d', 9)}${TX(108, 86 + i * 47, 184)}`).join('')}`,
  quiz: `<rect width="320" height="210" fill="#fff4e8"/><rect x="60" y="18" width="200" height="6" rx="3" fill="#ecd6c0"/><rect x="60" y="18" width="50" height="6" rx="3" fill="#ff6a1a"/>${TX(70, 42, 180, '#2a1c13', 13)}${[0, 1, 2, 3].map((i) => `<rect x="${i % 2 ? 166 : 44}" y="${76 + (i > 1 ? 60 : 0)}" width="110" height="50" rx="10" fill="#fff" stroke="${i === 1 ? '#ff6a1a' : '#e6d3bf'}" stroke-width="${i === 1 ? 3 : 1.5}"/>${TX((i % 2 ? 166 : 44) + 22, 96 + (i > 1 ? 60 : 0), 66, '#6e5c4d')}`).join('')}`,
};
const pag = (k) => lienzo(PAG[k], 320, 210);

let n = 0;
function ad(brand, domain, art, title, body, cta, video = true) {
  const i = n++;
  return {
    id: `demo-${i}`, brandId: 1, brand, logo: '', title, body, format: video ? 'Video' : 'Estático', start: '2026-11-17', days: 33 - (i % 20),
    stars: 5 - (i % 2), score: ['Winning', 'Optimized'][i % 2], used: 3 + (i % 7), variants: 2 + (i % 4), thumb: lienzo(ART[art]), video: video ? 'demo.mp4' : '',
    length: video ? 24 + ((i * 7) % 40) : null, link: `https://${domain}/`, domain, cta, pageType: 'product_page', share: '', meta: '',
  };
}
const visto = (id, brand, img, start, days, stars, score, title, body) => ({
  id, brandId: 1, brand, logo: '', title, body, format: 'Estático', start, days, stars, score, used: null, variants: null, thumb: `/lp/vsl3/ads/${img}.webp`,
  video: '', length: null, link: '', domain: '', cta: 'Comprar', pageType: 'product_page', share: '', meta: '',
});

const SUPLES = [
  visto('v1', 'Supplement Superstores', 'superstores', '2026-10-16', 64, 4, 'Optimized', 'Now open in Indianapolis', "Indy, you've made your pick."),
  visto('v2', 'Bioflexoem-OEM Suppl…', 'capsulas', '2026-11-24', 25, 5, 'Winning', 'Talk to Our Expert Now For Your Pro…', 'Massive Capsule Production in Action!'),
  ad('Forja', 'forja.example', 'creatina', 'Creatina sin vueltas', 'Un scoop por día y listo. Envío gratis a todo el país.', 'Comprar ahora', false),
  visto('v3', 'Dietary Supplement An…', 'canela', '2026-11-11', 38, 5, 'Winning', 'Ceylon Cinnamon 7200mg Equivale…', 'Our Community Ranked The Top 4 Supplement Formulas…'),
  ad('Lumbre', 'lumbre.example', 'magnesio', 'Magnesio 2x1 hasta el domingo', 'Llevás dos frascos y pagás uno.', 'Ver oferta', false),
  ad('Nácar', 'nacar.example', 'colageno', 'El colágeno que sí da ganas de tomar', 'Sabor limón, sin azúcar agregada.', 'Comprar ahora'),
];
const CN = ['Casa Norte', 'casa-norte.example'], TS = ['Taller Sur', 'taller-sur.example'], KH = ['Kit Hogar', 'kit-hogar.example'];
const F1 = [
  ad(...CN, 'destornillador', 'Apretá cualquier tornillo sin esfuerzo ni desgaste', 'El destornillador eléctrico que entra en un cajón y te salva cualquier arreglo de la casa. Batería para 3 meses, 30 puntas y maletín.', 'Comprar ahora'),
  ad(...CN, 'regalo', 'El regalo que tu viejo sí va a usar', 'Set completo con maletín. Envío gratis a todo el país.', 'Comprar ahora'),
  ad(...CN, 'placard', 'Armé el placard en 10 minutos', 'Probalo 30 días. Si no te sirve, te devolvemos la plata.', 'Ver oferta', false),
  ad(...CN, 'tornillos', 'Dejá de pelear con los tornillos', 'Recargable por USB-C, liviano y con luz LED.', 'Comprar ahora'),
  ad(...CN, 'descuento', 'Hasta 40 % menos solo esta semana', 'Stock limitado.', 'Comprar ahora', false),
];
const F2 = [
  ad(...CN, 'ganchos', 'Organizá todo el taller en un solo lugar', 'Organizador de pared con 48 ganchos. Se instala sin agujerear.', 'Ver más'),
  ad(...CN, 'garaje', 'Antes y después de mi garaje', 'Lo que cambia tener cada herramienta a la vista.', 'Comprar ahora', false),
  ad(...CN, 'ganchos2', 'Lo instalé en 5 minutos', 'Sin taladro, sin tarugos.', 'Comprar ahora'),
];
const F3 = [
  ad(...CN, 'siete', '7 herramientas que todo departamento necesita', 'Una lista armada por gente que arregla casas hace 20 años.', 'Leer la nota', false),
  ad(...CN, 'pinza', 'Por qué los electricistas usan esta pinza', 'La nota que explica el truco.', 'Leer la nota'),
];
const F4 = [ad(...CN, 'pregunta', '¿Qué herramienta te falta? Hacé el test', 'Respondé 4 preguntas y te armamos el kit.', 'Hacer el test')];
const F5 = [ad(...CN, 'linterna', 'Linterna recargable de 1000 lúmenes', 'Para cortes de luz y camping.', 'Comprar ahora', false)];
const de = (a, [brand, domain]) => ({ ...a, id: `${a.id}-${brand}`, brand, domain });
const DESTORNILLADOR = [F1[0], de(F1[4], TS), de(F1[3], KH), F1[2], de(F1[1], TS), de(F3[1], KH)];
const ORGANIZADOR = [F2[0], de(F2[1], TS), de(F2[2], KH), de(F3[0], TS), de(F1[2], KH), F1[4]];

const W = 'https://casa-norte.example';
const FUNNELS = [
  { url: `${W}/products/destornillador-electrico-inalambrico-recargable-set-30-piezas-con-maletin`, path: '', ads: 18, share: 3.98, type: 'product_page', firstSeen: '2026-11-17', change7d: 12.5, next: '', preview: pag('producto'), top: F1 },
  { url: `${W}/products/organizador-de-pared-48-ganchos`, path: '', ads: 11, share: 2.43, type: 'product_page', firstSeen: '2026-10-02', change7d: -4, next: `${W}/cart`, preview: pag('organizador'), top: F2 },
  { url: 'https://notas.casa-norte.example/7-herramientas-que-todo-departamento-necesita', path: '', ads: 7, share: 1.55, type: 'listicle', firstSeen: '2026-12-01', change7d: 40, next: `${W}/collections/kits`, preview: pag('lista'), top: F3 },
  { url: `${W}/pages/quiz-kit-ideal`, path: '', ads: 4, share: 0.88, type: 'quiz_page', firstSeen: '2026-12-10', change7d: null, next: `${W}/products/kit-a-medida`, preview: pag('quiz'), top: F4 },
  { url: `${W}/`, path: '', ads: 2, share: 0.44, type: 'homepage', firstSeen: '2026-09-14', change7d: 0, next: '', preview: '', top: F5 },
];
const g = (by, basis, items) => [{ by, sample: basis === 'all' ? null : 120, basis, items: items.map(([value, count]) => ({ value, count })) }];
const REPORT = {
  brand: { id: 1, name: 'Casa Norte', logo: '', domain: 'casa-norte.example', active: 452, withLanding: 431, totalFunnels: 53 },
  overview: {
    matching: 452, analyzed: 120,
    tiers: g('', 'all', [['winning', 38], ['optimized', 74], ['growing', 120], ['scaling', 96], ['testing', 124]])[0].items,
    formats: g('display_formats', 'all', [['video', 301], ['image', 121], ['carousel', 30]]),
    offers: g('offer_type', 'analyzed_ads', [['free_shipping', 64], ['percent_off', 41], ['guarantee', 22], ['bundle', 12]]),
    angles: g('angle', 'analyzed_ads', [['problem_solution', 52], ['benefits', 33], ['social_proof', 19], ['offer', 16]]),
    personas: g('who_in_ad', 'analyzed_ads', [['customer_creator', 61], ['nobody', 44], ['expert', 15]]),
    hooks: g('written_hook', 'analyzed_ads', [['callout', 40], ['bold_claim', 35], ['question', 25], ['story', 20]]),
  },
  funnels: FUNNELS, brands_left: 3, brands_daily: 5,
};

/** Responde como la función gethookd, con datos de ejemplo. */
export async function demoHookd(body) {
  switch (body.action) {
    case 'peek': return { brands_left: 3, brands_daily: 5 };
    case 'brands': return { brands: [{ id: 1, name: 'Casa Norte', logo: '', domain: 'casa-norte.example', active: 452 }] };
    case 'brand': return REPORT;
    case 'funnel_ads': return { ads: FUNNELS.find((f) => f.url === body.url)?.top ?? [] };
    case 'search': {
      await new Promise((r) => setTimeout(r, 250));
      const q = body.query || '';
      const [ads, total] = q.startsWith('dest') ? [DESTORNILLADOR, 412] : q.startsWith('org') ? [ORGANIZADOR, 638] : [SUPLES, 1883];
      return { ads, total, has_more: true, remaining_today: 12 };
    }
    default: return {};
  }
}
