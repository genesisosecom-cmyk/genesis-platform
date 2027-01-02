// Shopify de mentira: un proxy que atiende los dominios de Shopify en esta máquina. Nada sale a internet.
import http from 'node:http';import https from 'node:https';import net from 'node:net';import fs from 'node:fs';
export const registro=[];export const estado={usuario:'nueva@ejemplo.com',refresh:'ok',negar:false,borrada:false,sinPermiso:false};
const log=(o)=>registro.push(o);
let espera=1;let pedidos='';
const ESP=['app_home','branding','webhooks','webhook_subscription','privacy_compliance_webhooks','app_access','app_proxy','point_of_sale','events'].map((i)=>({name:i,identifier:i,externalIdentifier:i,experience:'configuration',features:[],uidStrategy:i==='webhook_subscription'?{__typename:'UidStrategiesDynamic',appModuleLimit:50,isClientProvided:false}:{__typename:'UidStrategiesStatic',appModuleLimit:1,isClientProvided:false},validationSchema:null}));
const CID='cid'+'0'.repeat(29);const app={id:'gid://shopify/App/777',key:CID,mods:[],n:0,creada:false};
const mods=(ms)=>ms.map((m,i)=>({uuid:'m'+i,userIdentifier:m.uid||m.type,handle:m.handle||m.type,config:typeof m.config==='string'?JSON.parse(m.config):m.config,target:null,specification:{identifier:m.type,externalIdentifier:m.type,name:m.type,experience:'configuration',managementExperience:'cli'}}));
const info=()=>({id:app.id,key:app.key,organizationId:'gid://shopify/Organization/111',activeRoot:{grantedShopifyApprovalScopes:[]},activeRelease:{id:'gid://shopify/Release/'+app.n,version:{name:'Genesis Campus',appModules:app.mods}}});
const ver=(v)=>{const s=v.version.source?.source??v.version.source??v.version;app.n++;app.pend=mods((typeof s==='string'?JSON.parse(s):s).modules||[]);return{id:'gid://shopify/Version/'+app.n,appModules:app.pend,metadata:{versionTag:'genesis-campus-'+app.n,message:'x'}}};
const respuestas={
 listApps:()=>({appsConnection:{edges:[],pageInfo:{hasNextPage:false}}}),
 fetchSpecifications:()=>({specifications:ESP}),
 publicApiVersions:()=>({publicApiVersions:[{handle:'2026-10'},{handle:'unstable'}]}),
 CreateApp:(o,v)=>{if(estado.sinPermiso)return{appCreate:{app:null,userErrors:[{category:'x',message:'You do not have permission to create apps',on:[]}]}};estado.borrada=false;estado.creadas=(estado.creadas||0)+1;app.creada=true;app.n=1;app.mods=mods((v.initialVersion.source.modules)||[]);return{appCreate:{app:{id:app.id,key:app.key},userErrors:[]}}},
 ActiveAppReleaseFromApiKey:()=>estado.borrada?({app:null}):({app:info(),appByKey:info()}),
 CreateAppVersion:(o,v)=>({appVersionCreate:{version:ver(v),userErrors:[]}}),
 ReleaseVersion:()=>{app.mods=app.pend;return{appReleaseCreate:{release:{version:{id:'gid://shopify/Version/'+app.n,metadata:{message:'x',versionTag:'genesis-campus-'+app.n}}},userErrors:[]}}},
 AppClientCredentials:()=>({get app(){return this.appByKey},appByKey:{id:app.id,activeRoot:{clientCredentials:{secrets:[{key:'secreto-de-mentira'}]}}}}),
 ListOrganizations:(org)=>({currentUserAccount:{uuid:'1',organizationsWithAccessToDestination:{nodes:[org]}}}),
 UserInfo:(o,v,usuario=estado.usuario)=>({currentUserAccount:{uuid:'1',email:usuario,organizations:{nodes:[{name:'Tienda de Prueba'}]}}}),
 ListAccessibleShops:(org)=>({organization:{id:org.id,name:org.name,accessibleShops:{edges:[{node:{id:'s1',shopifyShopId:'900',name:'Mi Tienda',storeType:'PRODUCTION',planName:'Basic',primaryDomain:'mitienda.com',url:'https://mitienda-prueba.myshopify.com',createdAt:'2026-01-01T00:00:00Z'}}],pageInfo:{hasNextPage:false}}}}),
 FindOrganization:(org)=>({currentUserAccount:{organization:org}}),
};
export function arrancar(key,cert){const H=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{const usuario=estado.usuario;let b='';req.on('data',d=>b+=d);req.on('end',()=>{
 const host=req.headers.host;const url=req.url;const resp=(c,o)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(o))};
 log({host,url,b:b.slice(0,3000)});
 if(url.startsWith('/oauth/device_authorization')){pedidos=new URLSearchParams(b).get('scope');espera=1;}
 if(url.startsWith('/oauth/device_authorization'))return resp(200,{device_code:'dc',user_code:'ABCD-EFGH',verification_uri:'https://accounts.shopify.com/activate',verification_uri_complete:'https://accounts.shopify.com/activate-with-code?device_code%5Buser_code%5D=ABCD-EFGH',expires_in:600,interval:1});
 if(url.startsWith('/oauth/token')){const p=new URLSearchParams(b||url.split('?')[1]);const g=p.get('grant_type')||'';
  if(g==='refresh_token'&&estado.refresh!=='ok')return resp(400,{error:'invalid_grant',error_description:'x'});
  if(g.includes('device_code')&&estado.negar)return resp(400,{error:'access_denied'});
  if(g.includes('device_code')&&espera-->0)return resp(400,{error:'authorization_pending'});
  const payload=Buffer.from(JSON.stringify({sub:'uid-'+usuario,email:usuario})).toString('base64url');
  return resp(200,{access_token:'at-'+usuario,refresh_token:'rt',expires_in:3600,scope:(p.get('scope')||'').trim()||pedidos,id_token:`x.${payload}.y`});}
 if(/graphql/.test(url)){const q=JSON.parse(b).query;
  if(/currentUserAccount/.test(q)&&/email/.test(q)&&!/organizations/i.test(q))return resp(200,{data:{currentUserAccount:{uuid:'1',email:usuario}}});
  const op=JSON.parse(b).operationName||(/(?:query|mutation)\s+(\w+)/.exec(q)||[])[1];const org={id:Buffer.from('gid://organization/Organization/111').toString('base64'),name:'Tienda de Prueba',status:'ACTIVE',shopCount:1,url:'https://dev.shopify.com/dashboard/111',__typename:'Organization'};
  const R=respuestas[op];if(R)return resp(200,{data:R(org,JSON.parse(b).variables||{})});
  log({sinRespuesta:op});return resp(200,{data:{}});}
 resp(200,{});});});
return new Promise((ok)=>H.listen(0,'127.0.0.1',()=>{const P=http.createServer((q,r)=>{r.writeHead(404);r.end()});const abiertos=new Set();P.on('connection',(s)=>{abiertos.add(s);s.on('close',()=>abiertos.delete(s))});P.on('connect',(req,s)=>{const c=net.connect(H.address().port,'127.0.0.1',()=>{s.write('HTTP/1.1 200 OK\r\n\r\n');c.pipe(s);s.pipe(c)});c.on('error',()=>s.destroy());s.on('error',()=>c.destroy())});P.listen(0,'127.0.0.1',()=>ok({puerto:P.address().port,cerrar:()=>{P.close();for(const s of abiertos)s.destroy()}}))}));}
