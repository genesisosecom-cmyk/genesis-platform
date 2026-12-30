/* El pago adentro de la landing (Whop Elements). Lo usan /lp/checkout-completa y /lp/checkout-corta.
   Docs: https://docs.whop.com/payments/checkout-embed
   - El formulario es de Whop y vive en su propio marco: acá no pasa ningún dato de la tarjeta.
   - El acceso no depende de esta página: lo da el aviso de Whop al servidor, con el código (claim) que va en la metadata,
     igual que en el checkout de siempre.
   - Si el formulario no carga, queda el botón que va a pagar a whop.com (/api/lp/checkout). */
{
 const PLANES={base:'plan_oINlWxumbOraC',pro:'plan_4zEq2DVBDkFhs'}; /* los mismos ids que se ven en el link de pago de Whop */
 const ESPERA=20000,SITIO='https://app.genesisecom.com';
 const LP=self.LP,caja=document.getElementById('pago'),marco=document.getElementById('pago-form'),oferta=document.getElementById('oferta');
 const plan=()=>document.getElementById('plan-pro')?.checked?'pro':'base';
 /* en una vista previa y en la dirección del admin, /activar no existe */
 const vuelta=LP.REAL&&!location.hostname.startsWith('project-f5uda')?location.origin:SITIO;
 const nuevo=()=>{const a='abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';return Array.from(crypto.getRandomValues(new Uint8Array(28)),b=>a[b%a.length]).join('')};
 const estado=e=>{caja.dataset.estado=e};
 let whop=null,actual=null;

 const cargar=()=>whop||(whop=new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdn.whop.com/elements/amber/elements.js';s.async=true;s.setAttribute('data-whop-elements','');
  s.onload=()=>self.WhopElements?ok(self.WhopElements({locale:'es'})):no(new Error('sin WhopElements'));s.onerror=()=>no(new Error('no cargó'));document.head.appendChild(s)}));

 /* Empezó a pagar: tocó el formulario. Vale una vez por formulario. Guarda la cookie de la compra (con ella /activar la
    encuentra aunque cierre la pestaña) y avisa al servidor, que le pasa a Meta de qué anuncio vino. */
 const empezo=c=>{
  if(!c||c.empezo)return;c.empezo=true;
  const viejos=(/(?:^|;\s*)gz_compra=([^;]+)/.exec(document.cookie)?.[1]||'').split('.').filter(x=>/^[\w-]{16,80}$/.test(x)&&x!==c.claim);
  if(LP.REAL)document.cookie='gz_compra='+[c.claim,...viejos].slice(0,5).join('.')+'; Path=/; Max-Age='+60*86400+'; Secure; SameSite=Lax';
  const ic=LP.s+'-click-'+Date.now();
  LP.send('click',c.plan,ic);
  if(LP.REAL)fetch(LP.API+'/pago',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({claim:c.claim,landing:LP.L,titular:LP.T,plan:c.plan,session:LP.s,ic,utm:LP.utm})}).catch(()=>{});
 };

 const montar=async()=>{
  const p=plan();if(actual&&actual.plan===p)return;
  if(actual){clearTimeout(actual.reloj);try{actual.co&&actual.co.destroy()}catch(e){}}
  const c=actual={plan:p,claim:nuevo(),empezo:false};
  marco.textContent='';estado('cargando');
  c.reloj=setTimeout(()=>{if(c===actual&&!c.listo)estado('error')},ESPERA);
  try{
   const w=await cargar();if(c!==actual)return;
   const metadata={landing:LP.L,plan:p,session:LP.s,claim:c.claim,...(LP.T?{titular:LP.T}:{}),...LP.utm};
   for(const k in metadata)metadata[k]=String(metadata[k]).slice(0,200);
   const volver=vuelta+'/activar?c='+c.claim;
   c.co=w.checkout.create({plan:PLANES[p],metadata,returnUrl:volver,appearance:{theme:{appearance:'dark',accentColor:'orange',grayColor:'sand'},variables:{'--radius':'14px'},classes:{'whop-Checkout':{backgroundColor:'transparent'},'whop-CheckoutLayout':{backgroundColor:'transparent'},'whop-CheckoutCollection':{backgroundColor:'transparent'},'whop-CheckoutPayButton':{backgroundColor:'#e2560f',color:'#ffffff',fontWeight:'600'}}},
    onComplete:r=>{empezo(c);location.assign(volver+(r&&r.paymentId?'&payment_id='+encodeURIComponent(r.paymentId):''))}});
   c.co.create('checkout',{onReady:()=>{c.listo=true;clearTimeout(c.reloj);if(c===actual)estado('listo')},
    onError:e=>{console.warn('pago',e&&e.code,e&&e.message);if(c===actual&&!c.listo)estado('error')}}).mount(marco);
  }catch(e){console.warn('pago',e&&e.message);if(c===actual)estado('error')}
 };

 /* el formulario está en otro marco: que lo tocó se nota porque el foco pasa a ese marco */
 setInterval(()=>{const a=document.activeElement;if(actual&&a&&a.tagName==='IFRAME'&&marco.contains(a))empezo(actual)},400);
 document.querySelectorAll('input[name=plan]').forEach(r=>r.addEventListener('change',()=>{if(actual)montar()}));
 /* se carga cuando la página ya está y el pago está cerca, así no le compite al video */
 const cerca=()=>{if(!('IntersectionObserver' in self))return montar();const io=new IntersectionObserver(es=>{if(es.some(x=>x.isIntersecting)){io.disconnect();montar()}},{rootMargin:'500px 0px'});io.observe(oferta)};
 if(document.readyState==='complete')cerca();else addEventListener('load',cerca,{once:true});
}
