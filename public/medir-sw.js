/* Medición: imita una red 4G lenta (ida y vuelta de 150 ms y 1,6 Mbps compartidos) para lo que pide la página. Solo para la vista previa de medición. */
let RED={rtt:0,bps:0};const activos=new Set();let visto=new Set(),libre=0,registro=[];
self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{const d=e.data;if(d.red){RED=d.red;visto=new Set();registro=[];activos.clear();e.ports[0]&&e.ports[0].postMessage('ok')}if(d.dame){e.ports[0].postMessage(registro)}});
const espera=ms=>new Promise(r=>setTimeout(r,ms));
/* reparto parejo del ancho de banda entre lo que está bajando, con más peso para lo que el navegador trata como urgente */
let ult=0,corre=false;
function tic(){const t=performance.now(),dt=t-ult;ult=t;let p=0;for(const a of activos)p+=a.peso;const cupo=RED.bps/8/1000*dt;for(const a of [...activos]){a.falta-=cupo*a.peso/p;if(a.falta<=0){activos.delete(a);a.ok()}}if(activos.size)setTimeout(tic,8);else corre=false}
const baja=(bytes,peso)=>new Promise(ok=>{activos.add({falta:bytes,peso,ok});if(!corre){corre=true;ult=performance.now();setTimeout(tic,8)}});
const PESO={document:8,style:6,font:6,script:3,image:1};
const TEXTO=/javascript|css|html|json|svg|mpegurl/;
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(!RED.bps||/\/medir(-sw)?\.(js|html)$/.test(u.pathname))return;if(r.method!=='GET')return;if(/converteai.*(smartplayer|player)\.js$/.test(r.url)){e.respondWith(Response.redirect(r.url+'?medir_x='+Math.random(),302));return}e.respondWith(lento(r,u))});
async function lento(r,u){
 const t0=performance.now();let red=RED.rtt;if(!visto.has(u.origin)){visto.add(u.origin);red+=u.origin===location.origin?RED.rtt*2:RED.rtt*3}
 let res;
 try{
  if(r.mode==='no-cors'&&u.origin!==location.origin){try{res=await fetch(r.url,{mode:'cors',credentials:'omit',cache:'reload'})}catch(x){res=await fetch(r,{cache:'reload'})}}
  else if(r.mode==='navigate')res=await fetch(r.url,{credentials:'include',cache:'reload',redirect:'follow'});
  else res=await fetch(r,{cache:'reload'});
 }catch(x){return Response.error()}
 const opaca=res.type==='opaque';let cuerpo=null,n=/smartplayer\.js/.test(r.url)?262449:20000;
 if(!opaca){cuerpo=await res.arrayBuffer();n=Number(res.headers.get('content-length'))||0;const tipo=res.headers.get('content-type')||'';if(!n||n>cuerpo.byteLength)n=cuerpo.byteLength;if(TEXTO.test(tipo)&&n>=cuerpo.byteLength*.95&&cuerpo.byteLength>1400){try{n=(await new Response(new Blob([cuerpo]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).byteLength}catch(x){}}}
 const pas=performance.now()-t0;if(pas<red)await espera(red-pas);
 await baja(n+500,PESO[r.destination]||(r.destination===''?2:1));
 registro.push({u:r.url.slice(0,220),n,d:r.destination,op:opaca,ini:Math.round(performance.timeOrigin+t0),fin:Math.round(performance.timeOrigin+performance.now())});
 if(opaca)return res;
 const h=new Headers(res.headers);h.delete('content-encoding');h.delete('content-length');h.set('cache-control','no-store');
 return new Response([204,304].includes(res.status)?null:cuerpo,{status:res.status,statusText:res.statusText,headers:h});
}
