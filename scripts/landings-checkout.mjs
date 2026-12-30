// Arma las dos landings con el pago arriba a partir de la principal (public/lp/vsl3.html):
//   checkout-completa  titular, video, pago y después todo el resto de la principal
//   checkout-corta     titular, video y pago. Termina ahí (queda el pie legal)
// Después de cambiar vsl3.html, correr `node scripts/landings-checkout.mjs` y subir los dos archivos. No editarlos a mano.
// El pago es public/lp/pago.js.
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('../public/lp/', import.meta.url);
const base = readFileSync(new URL('vsl3.html', DIR), 'utf8');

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
/* ===== Pago adentro de la landing (scripts/landings-checkout.mjs) ===== */
.hero{padding-bottom:0}
#oferta{padding-top:44px}
#oferta .t2{font-size:clamp(28px,7.8vw,34px)}
#oferta .head{margin-bottom:26px}
.pago-g{display:grid;gap:28px;max-width:540px;margin:0 auto}
.pago-g .pc-list{margin-top:24px;gap:11px}.pago-g .pc-list li{font-size:15.5px}
.pago-g .plan{padding:18px 18px}
.pago-caja{position:relative;padding:14px 0;overflow:hidden;border-radius:24px;background:var(--card)}
.pago-caja::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px var(--line2);pointer-events:none}
.pago-carga{display:none;gap:12px}
.pago-carga i{display:block;height:52px;border-radius:14px;background:linear-gradient(100deg,rgba(255,255,255,.05) 40%,rgba(255,255,255,.1) 50%,rgba(255,255,255,.05) 60%) 0 0/300% 100%;animation:pagocarga 1.6s linear infinite}
.pago-carga i:first-child{height:88px}.pago-carga i:last-child{background:rgba(255,106,26,.28);animation:none}
@keyframes pagocarga{from{background-position:120% 0}to{background-position:-30% 0}}
[data-estado=cargando] .pago-carga{display:grid;position:absolute;inset:24px 20px auto}
[data-estado=cargando] .pago-form{min-height:430px;opacity:0}
.pago-form{transition:opacity .3s}
[data-estado=error] .pago-form{display:none}
.pago-falla{display:none;text-align:center;padding:14px 20px}[data-estado=error] .pago-falla{display:block}
.pago-falla p{margin:6px auto 20px;max-width:300px;font-size:16px;color:var(--mut);text-wrap:balance}
.pago-falla .mbtn{width:100%}
.pago-pie{margin-top:18px;text-align:center;font-size:14px;line-height:1.5;color:var(--mut);text-wrap:balance}
.pago-pie a{color:var(--ink);text-underline-offset:4px;text-decoration-color:var(--line2)}
.pago-pie span{display:block}
[data-estado=error]~.pago-pie .otra{display:none}
.garantia .guar{margin-top:0}
@media(min-width:760px){#oferta{padding-top:72px}#oferta .t2{font-size:clamp(38px,3.8vw,52px)}#oferta .head{margin-bottom:44px}.pago-caja{padding:16px 0}[data-estado=cargando] .pago-carga{inset:32px 32px auto}.pago-g .plan{padding:24px}}
@media(min-width:1000px){.pago-g{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:48px;max-width:1080px;align-items:start}}
@media(prefers-reduced-motion:reduce){.pago-carga i{animation:none}}
`;

const oferta = pedazo(base, '<section class="sec" id="oferta">', '<!-- 7. Preguntas -->');
const planes = pedazo(oferta, '  <div class="plans"', '  <div class="cta">');
const garantia = pedazo(oferta, ' <div class="guar" data-rv>', '</div></section>').trim();
const PAGO = `<!-- 2. Pago: los planes y el formulario de Whop, sin salir de la página -->
<section class="sec" id="oferta"><div class="wrap">
 <div class="head"><h2 class="t2">Elegí tu plan. <span>Cancelás cuando&nbsp;quieras.</span></h2></div>
 <div class="pago-g">
  <div>
${planes.trimEnd()}
  </div>
  <div>
   <div class="pago-caja" id="pago" data-estado="cargando">
    <div class="pago-carga" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <div class="pago-form" id="pago-form"></div>
    <div class="pago-falla" role="status"><p>El formulario no cargó. Podés pagar en la página de&nbsp;Whop.</p><a class="mbtn" href="#checkout-49" data-base="#checkout-49" data-pro="#checkout-78"><span data-buy>Empezar por USD 49</span> <svg aria-hidden="true"><use href="#arrow"/></svg></a></div>
    <noscript><p>Para pagar acá necesitás JavaScript prendido.</p></noscript>
   </div>
   <p class="pago-pie"><span>Se cobra cada 4 semanas · Acceso inmediato · Pago seguro por Whop</span><span class="otra">¿Preferís Apple Pay o Google Pay? <a href="#checkout-49" data-base="#checkout-49" data-pro="#checkout-78">Pagá en&nbsp;Whop</a></span></p>
  </div>
 </div>
</div></section>

`;

/** Lo que cambia en las dos: sin el botón debajo del video, el pago arriba, y cada una se mide con su nombre. */
function comun(id) {
  let h = base;
  h = cambiar(h, '<!DOCTYPE html>\n', `<!DOCTYPE html>\n<!-- Archivo armado por scripts/landings-checkout.mjs a partir de vsl3.html: no editar a mano. -->\n`);
  h = h.replaceAll("'lp_t_vsl3'", `'lp_t_${id}'`);
  h = cambiar(h, "const L='vsl3'", `const L='${id}'`);
  h = cambiar(h, 'self.LP={send,link,fb,pagar}', 'self.LP={send,link,fb,pagar,REAL,API,L,s,T,utm}');
  h = cambiar(h, '\n</style>\n<script>', `${CSS}</style>\n<link rel="preconnect" href="https://cdn.whop.com">\n<script>`);
  h = cambiar(h, pedazo(h, ' <div class="cta hero-cta">', '</div></section>'), '');
  h = cambiar(h, oferta, '');
  // «Llegó a la oferta» = vio los planes: la sección con el formulario es más alta que la pantalla.
  h = cambiar(h, 'seen.observe(of)', "seen.observe(of.querySelector('.plans'))");
  // El pago va después del guion de los planes, que deja listo self.LP y los botones.
  h = cambiar(h, '<script>\n{\n /* cada bloque sube suave al aparecer */', '<script src="/lp/pago.js"></script>\n<script>\n{\n /* cada bloque sube suave al aparecer */');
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
  h = cambiar(h, pedazo(h, '<link rel="preload" as="style" href="/lp/galaxia/genesis-ai.css"', '<noscript>'), '');
  h = h.replace(/<link rel="stylesheet" href="\/lp\/galaxia\/[\w-]+\.css">/g, '');
  h = cambiar(h, pedazo(h, ' /* las líneas que unen las tarjetas con Genesis', '}\n</script>\n<script type="module">'), '');
  h = cambiar(h, pedazo(h, '<script type="module">', '</body>'), '');
  return h;
}

for (const [id, html] of [['checkout-completa', completa()], ['checkout-corta', corta()]]) {
  writeFileSync(new URL(`${id}.html`, DIR), html);
  console.log(id, html.length);
}
