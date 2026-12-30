// Arma las dos landings con el checkout arriba a partir de landing/low-ticket/base.html:
//   checkout-completa  titular, video, checkout y después todo el resto de la base
//   checkout-corta     titular, video y checkout. Termina ahí (queda el pie legal)
// Después de cambiar la base, correr `node scripts/landings-checkout.mjs` y subir los dos archivos. No editarlos a mano.
// El checkout es el mismo de la base: los planes y un botón que va a pagar a Whop (/api/lp/checkout).
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('../public/lp/', import.meta.url);
const base = readFileSync(new URL('../landing/low-ticket/base.html', import.meta.url), 'utf8');

/** Cambia un texto que tiene que estar una sola vez: si la principal cambió y ya no está, avisa en vez de armar algo roto. */
function cambiar(html, de, a) {
  const n = html.split(de).length - 1;
  if (n !== 1) throw new Error(`Esperaba 1 vez y está ${n}: ${de.slice(0, 80)}`);
  return html.replace(de, () => a);
}
/** El pedazo que va desde `ini` (incluido) hasta `fin` (sin incluir). */
function pedazo(html, ini, fin) {
  const i = html.indexOf(ini), f = html.indexOf(fin, i + ini.length);
  if (i < 0 || f < 0) throw new Error(`No encuentro: ${ini.slice(0, 60)} … ${fin.slice(0, 60)}`);
  return html.slice(i, f);
}

const CSS = `
/* ===== Checkout arriba, con la garantía al lado del botón (scripts/landings-checkout.mjs) ===== */
.hero{padding-bottom:0}
#oferta{padding-top:44px}
#oferta .t2{font-size:clamp(28px,7.8vw,34px)}
#oferta .head{margin-bottom:26px}
.pago-g{display:grid;gap:52px;max-width:540px;margin:0 auto}
.pago-g .pc-list{margin-top:24px;gap:11px}.pago-g .pc-list li{font-size:15.5px}
.pago-g .plan{padding:18px 18px}
.pago-g .cta{margin-top:26px;gap:12px}.pago-g .mbtn{width:100%}
.gar{position:relative;padding:28px 24px 26px;border-radius:28px;background:linear-gradient(160deg,var(--paper2),#ffe3cd);color:var(--pink);box-shadow:0 0 0 4px var(--acc),0 26px 70px -18px rgba(255,106,26,.6)}
.gar p{letter-spacing:-.02em}
.gar-k{padding-right:112px;font-size:19px;font-weight:600;color:var(--pacc)}
.gar-t{margin:26px 0 0;font:600 25px/1.12 Inter,system-ui,sans-serif;letter-spacing:-.04em}
.gar-t b{display:block;margin:0 0 6px -.04em;font-size:clamp(38px,13.4vw,60px);line-height:.95;font-weight:600;letter-spacing:-.065em;white-space:nowrap}
.gar-t em{display:block;font-style:normal;color:var(--pacc)}
.gar-s{margin-top:16px;padding-top:16px;border-top:1px solid var(--pline);font-size:16px;line-height:1.4;color:#5b5049;text-wrap:balance}
.sello{position:absolute;top:-40px;right:14px;width:112px;height:112px;transform:rotate(9deg);filter:drop-shadow(0 10px 16px rgba(120,45,5,.35))}
.sello .borde{transform-origin:50% 50%;animation:sello 40s linear infinite}
.sello text{fill:#fff;font-family:Inter,system-ui,sans-serif;font-weight:600;text-anchor:middle}
@keyframes sello{to{transform:rotate(1turn)}}
.garantia .guar{margin-top:0}
@media(min-width:760px){#oferta{padding-top:72px}#oferta .t2{font-size:clamp(38px,3.8vw,52px)}#oferta .head{margin-bottom:44px}.pago-g .plan{padding:24px}.gar{padding:40px 40px 36px;border-radius:36px}.gar-k{font-size:22px}.gar-t{font-size:34px}.gar-t b{font-size:76px;margin-bottom:10px}.gar-s{font-size:18px;margin-top:24px;padding-top:22px}.sello{top:-58px;right:26px;width:148px;height:148px}}
@media(min-width:1000px){.pago-g{grid-template-columns:minmax(0,1fr) minmax(0,1.06fr);gap:56px;max-width:1080px;align-items:center}}
@media(prefers-reduced-motion:reduce){.sello .borde{animation:none}}
`;

const oferta = pedazo(base, '<section class="sec" id="oferta">', '<!-- 7. Preguntas -->');
const planes = pedazo(oferta, '  <div class="plans"', '  <div class="cta">');
const garantia = pedazo(oferta, ' <div class="guar" data-rv>', '</div></section>').trim();
const boton = pedazo(oferta, '  <div class="cta">', ' </div>\n <div class="guar"');
const PAGO = `<!-- 2. Checkout: los planes con el botón que lleva a Whop, y la garantía pegada -->
<section class="sec" id="oferta"><div class="wrap">
 <div class="head"><h2 class="t2">Elegí tu plan. <span>Cancelás cuando&nbsp;quieras.</span></h2></div>
 <div class="pago-g">
  <div>
${planes.trimEnd()}
${boton.trimEnd()}
  </div>
  <div class="gar">
   <svg class="sello" viewBox="0 0 120 120" aria-hidden="true"><path class="borde" fill="#ee5f12" stroke="#ee5f12" stroke-width="4" stroke-linejoin="round" d="M60.0 2.0L68.1 9.1L77.9 4.8L83.4 14.1L94.1 13.1L96.4 23.6L106.9 25.9L105.9 36.6L115.2 42.1L110.9 51.9L118.0 60.0L110.9 68.1L115.2 77.9L105.9 83.4L106.9 94.1L96.4 96.4L94.1 106.9L83.4 105.9L77.9 115.2L68.1 110.9L60.0 118.0L51.9 110.9L42.1 115.2L36.6 105.9L25.9 106.9L23.6 96.4L13.1 94.1L14.1 83.4L4.8 77.9L9.1 68.1L2.0 60.0L9.1 51.9L4.8 42.1L14.1 36.6L13.1 25.9L23.6 23.6L25.9 13.1L36.6 14.1L42.1 4.8L51.9 9.1Z"/><circle cx="60" cy="60" r="44" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/><text x="60" y="68" font-size="44" letter-spacing="-2.5">45</text><text x="60" y="85" font-size="15" letter-spacing="-.2">días</text></svg>
   <p class="gar-k">Garantía</p>
   <h3 class="gar-t"><b>$5.000.000</b> de pesos en 45&nbsp;días <em>o te devuelvo la&nbsp;plata.</em></h3>
   <p class="gar-s">Si en 45 días no llegaste, te devuelvo lo que&nbsp;pagaste.</p>
  </div>
 </div>
</div></section>

`;

/** Lo que cambia en las dos: sin el botón debajo del video, el pago arriba, y cada una se mide con su nombre. */
function comun(id) {
  let h = base;
  h = cambiar(h, '<!DOCTYPE html>\n', `<!DOCTYPE html>\n<!-- Archivo armado por scripts/landings-checkout.mjs a partir de landing/low-ticket/base.html: no editar a mano. -->\n`);
  h = h.replaceAll("'lp_t_vsl3'", `'lp_t_${id}'`);
  h = cambiar(h, "const L='vsl3'", `const L='${id}'`);
  // Quien entra por el link propio de una landing la sigue viendo después en la dirección de los anuncios (middleware.js).
  h = cambiar(h, 'send(\'visita\');', `if(!/(^|; )gz_landing=/.test(document.cookie))document.cookie='gz_landing=${id}; Path=/; Max-Age=15552000; SameSite=Lax; Secure';send('visita');`);
  h = cambiar(h, '\n</style>\n<script>', `${CSS}</style>\n<script>`);
  h = cambiar(h, pedazo(h, ' <div class="cta hero-cta">', '</div></section>'), '');
  h = cambiar(h, oferta, '');
  // «Llegó a la oferta» = vio los planes: la sección con la garantía es más alta que la pantalla.
  h = cambiar(h, 'seen.observe(of)', "seen.observe(of.querySelector('.plans'))");
  return h;
}

function completa() {
  let h = comun('checkout-completa');
  h = cambiar(h, '<!-- 3. Cómo funciona:', `${PAGO}<!-- 3. Cómo funciona:`);
  // La garantía sigue estando, entre los alumnos y las preguntas.
  h = cambiar(h, '<!-- 6. Precio -->\n', `<!-- 6. Garantía -->\n<section class="sec garantia"><div class="wrap">\n ${garantia}\n <div class="cta"><a class="mbtn" href="#oferta" data-ir>Elegir mi plan <svg aria-hidden="true"><use href="#arrow"/></svg></a></div>\n</div></section>\n\n`);
  // El botón fijo aparece cuando el pago ya quedó arriba.
  h = cambiar(h, "top=document.querySelector('.hero-cta')", "top=document.getElementById('oferta')");
  return h;
}

function corta() {
  let h = comun('checkout-corta');
  // Después del pago no hay nada más, salvo el pie legal.
  h = cambiar(h, pedazo(h, '<!-- 3. Cómo funciona:', '</main>'), PAGO);
  h = cambiar(h, pedazo(h, '<!-- Botón fijo abajo:', '<footer class="pie">'), '');
  // Sin las pantallas de la app no hacen falta sus estilos ni sus dibujos.
  h = cambiar(h, pedazo(h, '<!-- estilos de las pantallas de la app:', '<noscript>'), '');
  h = h.replace(/<link rel="stylesheet" href="\/lp\/galaxia\/[\w-]+\.css">/g, '');
  h = cambiar(h, pedazo(h, ' /* las líneas que unen las tarjetas con Genesis', '}\n</script>\n<script type="module">'), '');
  h = cambiar(h, pedazo(h, '<script type="module">', '</body>'), '');
  return h;
}

for (const [id, html] of [['checkout-completa', completa()], ['checkout-corta', corta()]]) {
  writeFileSync(new URL(`${id}.html`, DIR), html);
  console.log(id, html.length);
}
