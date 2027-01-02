// Corre dentro del Electron de verdad. Usa la CLI de Shopify de verdad contra un Shopify de mentira.
import electron from 'electron';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {pathToFileURL} from 'node:url';
import {arrancar,estado,registro} from './falso.mjs';
const NUEVO=process.env.P_NUEVO,VIEJO=process.env.P_VIEJO,CA=process.env.P_CA;
const raiz=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'José Ñandú & cía '));
let persona,suya;
let malas=0;const ok=(c,t,x='')=>{console.log(`${c?'OK ':'MAL'} ${t}${x?' → '+x:''}`);if(!c)malas++};
process.env.NODE_EXTRA_CA_CERTS=process.env.P_CA_JUNTO||path.join(CA,'c.pem');
async function principal(){
const S=await arrancar(path.join(CA,'k.pem'),path.join(CA,'c.pem'));
const conProxy=()=>{process.env.SHOPIFY_HTTPS_PROXY=process.env.SHOPIFY_HTTP_PROXY=`http://127.0.0.1:${S.puerto}`};
for(const k of Object.keys(process.env))if(/^CLAUDE/.test(k))delete process.env[k];
const sub=process.platform==='win32'?['shopify-cli-kit-nodejs','Config']:process.platform==='darwin'?['Library','Preferences','shopify-cli-kit-nodejs']:['shopify-cli-kit-nodejs'];
const ponerPersona=(n)=>{persona=path.join(raiz,n);suya=path.join(persona,...sub,'config.json');fs.mkdirSync(persona,{recursive:true});if(process.platform==='win32')process.env.APPDATA=persona;else if(process.platform==='darwin')process.env.HOME=persona;else process.env.XDG_CONFIG_HOME=persona};ponerPersona('persona vieja');
const sembrar=(...al)=>{fs.rmSync(suya,{force:true});if(!al.length)return;const s={};al.forEach((a,i)=>{s['user-'+i]={identity:{accessToken:'t',refreshToken:'r',expiresAt:'2030-01-01T00:00:00.000Z',scopes:['openid'],userId:'user-'+i,alias:a},applications:{}}});fs.mkdirSync(path.dirname(suya),{recursive:true});fs.writeFileSync(suya,JSON.stringify({sessionStore:JSON.stringify({'accounts.shopify.com':s}),currentSessionId:'user-0'}))};
const falla=async(f)=>{try{await f();return null}catch(e){return e.message}};
const tienda='mitienda-prueba.myshopify.com';
async function flujo(cli,avisos=[]){await cli.iniciarSesion(a=>avisos.push(a));const o=await cli.organizaciones();const t=await cli.tiendas(o[0].id);const r=await cli.crearApp({org:o[0].id,tienda:t[0]?.dominio??tienda},a=>avisos.push(a));return{o,t,r}}
process.on('unhandledRejection',e=>{console.log('MAL sin atrapar',e);electron.app.exit(1)});
await electron.app.whenReady();
console.log(process.platform,process.arch,'electron',process.versions.electron,'|',raiz);
// PATH sin git
if(process.env.P_SIN_GIT){const k=Object.keys(process.env).find(x=>x.toUpperCase()==='PATH');process.env[k]=process.env.P_SIN_GIT}
const traer=async(f,d)=>{electron.app.setPath('userData',path.join(raiz,d));return import(pathToFileURL(f).href)};
const nueva=await traer(NUEVO,'datos nueva');
const t0=Date.now();
// 0) Shopify de verdad: solo hasta que da el link (no se inicia sesión).
if(!process.env.P_SIN_REAL){const extra=process.env.NODE_EXTRA_CA_CERTS;if(process.env.P_CA_REAL)process.env.NODE_EXTRA_CA_CERTS=process.env.P_CA_REAL;if(process.env.P_PROXY_REAL)process.env.SHOPIFY_HTTPS_PROXY=process.env.P_PROXY_REAL;
 const a=await Promise.race([new Promise(r=>{nueva.iniciarSesion(x=>x.paso==='login'&&r(x)).catch(e=>r({error:e.message}))}),new Promise(r=>setTimeout(()=>r({error:'60 s sin link'}),170000))]);
 ok(/^https:\/\/accounts\.shopify\.com\//.test(a.url??'')&&a.codigo&&a.abierto===false,'Shopify de verdad da el link para iniciar sesión',a.error??a.url.replace(/=.*/,'=…'));process.env.NODE_EXTRA_CA_CERTS=extra;}
conProxy();
const vieja=VIEJO?await traer(VIEJO,'datos nueva'):null;
if(vieja){process.env.CLOUD_SHELL='1';const bin=path.join(raiz,'datos nueva','shopify','cli');if(!fs.existsSync(bin))await vieja.instalar();
 sembrar();const m1=await falla(()=>flujo(vieja));const m2=await falla(()=>flujo(vieja));
 console.log('    1.0.2, compu limpia, primer toque:',m1);console.log('    1.0.2, segundo toque:',m2);
 ok(/No authenticated account/.test(m1??'')&&/Which account would you like/.test(m2??''),'la 1.0.2 falla como en la captura');
 sembrar('otra@ejemplo.com');ok(/Which account would you like/.test(await falla(()=>flujo(vieja))??''),'la 1.0.2 falla con UNA cuenta ya guardada');delete process.env.CLOUD_SHELL}
ponerPersona('persona nueva');
for(const cuentas of [[],['a@ejemplo.com'],['a@ejemplo.com','b@ejemplo.com']]){
 sembrar(...cuentas);const antes=cuentas.length?fs.readFileSync(suya,'utf8'):null;fs.rmSync(path.join(raiz,'datos nueva','shopify','app'),{recursive:true,force:true,maxRetries:10,retryDelay:300});registro.length=0;
 const av=[];let r,e;try{r=await flujo(nueva,av)}catch(x){e=x.message+' | '+(x.crudo??'')}
 ok(r&&r.o[0].nombre==='Tienda de Prueba'&&r.t[0].dominio===tienda&&r.t[0].nombre==='Mi Tienda'&&r.r.clientId.startsWith('cid')&&r.r.secret==='secreto-de-mentira',`conectar de punta a punta con ${cuentas.length} cuenta(s) guardada(s) en la compu`,e);
 ok((cuentas.length?fs.readFileSync(suya,'utf8'):null)===antes&&(cuentas.length>0||!fs.existsSync(suya)),'  las cuentas de la persona quedan igual');
 const ver=registro.filter(x=>/CreateAppVersion/.test(x.b??'')).at(-1)?.b??'';ok(nueva.PERMISOS.every(p=>ver.includes(p))&&!/metaobject|FAQ/i.test(ver),'  la app se publica con los permisos del campus y nada más');
}
ok(nueva.estado().appCreada,'queda marcada como conectada');
const creadas=estado.creadas;let e=await falla(()=>flujo(nueva));ok(!e&&estado.creadas===creadas,'volver a conectar usa la misma app, sin crear otra',e);
estado.borrada=true;e=await falla(()=>flujo(nueva));ok(!e&&estado.creadas===creadas+1,'si borraron la app en Shopify, la crea de nuevo',e);
if(process.env.P_REPETIR){let mal=0;const N=+process.env.P_REPETIR;for(let i=0;i<N;i++){fs.rmSync(path.join(raiz,'datos nueva','shopify','app'),{recursive:true,force:true,maxRetries:10,retryDelay:300});try{await flujo(nueva)}catch(x){mal++;console.log('MAL vuelta',i,x.message,'|',x.crudo)}}ok(!mal,`${N} conexiones seguidas sin una falla`,mal+' fallas');console.log(mal?'FALLARON':'TODO BIEN');electron.app.exit(mal?1:0);return}
// sesión vencida
const miaDir=()=>{const b=path.join(raiz,'datos nueva','shopify','sesiones');return path.join(b,String(Math.max(...fs.readdirSync(b).map(Number))),...sub,'config.json')};
const vencer=()=>{const c=JSON.parse(fs.readFileSync(miaDir(),'utf8'));const s=JSON.parse(c.sessionStore);for(const u of Object.values(s['accounts.shopify.com'])){u.identity.expiresAt='2020-01-01T00:00:00.000Z';for(const a of Object.values(u.applications))a.expiresAt='2020-01-01T00:00:00.000Z'}c.sessionStore=JSON.stringify(s);fs.writeFileSync(miaDir(),JSON.stringify(c))};
vencer();e=await falla(()=>nueva.organizaciones());ok(!e,'sesión vencida que se puede renovar: sigue sola',e);
vencer();estado.refresh='no';e=await falla(()=>nueva.organizaciones());ok(/^La sesión de Shopify se cerró/.test(e??''),'sesión vencida del todo: lo dice en español',e);
estado.refresh='ok';e=await falla(()=>flujo(nueva));ok(!e,'  y Conectar Shopify la arregla',e);
estado.usuario='otra-cuenta@ejemplo.com';e=await falla(()=>flujo(nueva));ok(!e&&fs.readFileSync(miaDir(),'utf8').includes('otra-cuenta@')&&!fs.readFileSync(miaDir(),'utf8').includes('nueva@'),'cambiar de cuenta de Shopify',e);
{const b=path.join(raiz,'datos nueva','shopify','sesiones');ok(fs.readdirSync(b).length<=2,'  las sesiones viejas de la app se borran',fs.readdirSync(b).length+' en disco')}
estado.negar=true;e=await falla(()=>flujo(nueva));ok(/^No se dio el permiso/.test(e??''),'cancelar en la página de Shopify',e);estado.negar=false;
await nueva.iniciarSesion();fs.rmSync(path.join(raiz,'datos nueva','shopify','app'),{recursive:true,force:true,maxRetries:10,retryDelay:300});estado.sinPermiso=true;e=await falla(()=>nueva.crearApp({org:'111',tienda}));ok(/^Con esta cuenta Shopify no te deja/.test(e??''),'cuenta sin permiso para crear apps',e);estado.sinPermiso=false;
S.cerrar();e=await falla(()=>flujo(nueva));ok(/^No se pudo hablar con Shopify/.test(e??''),'sin conexión',e);
console.log(`${malas?'FALLARON '+malas:'TODO BIEN'} en ${Math.round((Date.now()-t0)/1000)} s`);
try{fs.rmSync(raiz,{recursive:true,force:true,maxRetries:10,retryDelay:300})}catch{}
electron.app.exit(malas?1:0);
}
principal().catch(e=>{console.log('MAL',e);electron.app.exit(1)});
