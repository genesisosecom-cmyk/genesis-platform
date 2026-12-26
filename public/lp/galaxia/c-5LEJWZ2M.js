import{a as z,b as se,c as ue,d as le,e as K,f as b,g as D,h as I,i as ce,j as fe,k as me,l as de,m as ve,n as pe,o as be,p as X,q as we,r as he,s as ge,t as Ee,u as Ae,v as xe,w as Re}from"./c-4P7XACYW.js";import{a as Me,b as ye}from"./c-B7UOL7HD.js";import{b as O}from"./c-6ZDK5XPD.js";var C=O(Me(),1);var Pe=O(ye(),1),Se=`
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
    // Pulsos que viajan por el cerebro, como se\xF1ales
    float w1 = sin(dot(position, vec3(0.9, 0.35, 0.2)) * 5.0 - uPhase * 1.6);
    float w2 = sin(dot(position, vec3(-0.3, 0.8, 0.5)) * 7.0 - uPhase * 1.1 + 1.7);
    float pulse = pow(max(0.0, w1), 18.0) + pow(max(0.0, w2), 24.0) * 0.8;
    // Pensando: m\xE1s frentes de se\xF1al, en todas las direcciones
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
`,ze=`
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
`,Ce=`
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
`,Le=`
  uniform vec3 uBase;
  varying float vA;
  void main() { gl_FragColor = vec4(uBase * vA, vA); }
`,ke=`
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
`,Ge=`
  uniform vec3 uHot;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5 || vA < 0.01) discard;
    float a = smoothstep(0.5, 0.0, d) * vA * 0.8;
    gl_FragColor = vec4(uHot * a, a);
  }
`;async function _e(j){let E=await(await fetch(j)).arrayBuffer(),A=new Uint32Array(E,0,2),c=A[0],L=A[1],s=8,k=new Int16Array(E,s,c*3);s+=c*6;let G=new Int8Array(E,s,c*3);s+=c*3,s=Math.ceil(s/2)*2;let f=new Uint16Array(E,s,L*2),y=new Float32Array(c*3),d=new Float32Array(c*3);for(let n=0;n<c*3;n++)y[n]=k[n]/32767,d[n]=G[n]/127;return{N:c,pos:y,nrm:d,seg:f}}function qe(){return{ambient:0,state:"idle",burst:0,hero:null,back:null,out:{cy:0,bw:0,gain:1,fx:1,amb:0}}}function Fe({className:j="",active:E=!1,look:A}){let c=(0,C.useRef)(null),L=(0,C.useRef)(E);return L.current=E,(0,C.useEffect)(()=>{let s=c.current,k=!1,G=0,f=new me({antialias:!0,alpha:!0,premultipliedAlpha:!0,powerPreference:"high-performance"});f.setClearColor(0,0),f.setPixelRatio(Math.min(window.devicePixelRatio,2)),s.appendChild(f.domElement);let y=new de,d=new ce(30,1,.1,100),n=new fe;y.add(n);let Y=new K("#ff5a0a"),Te=new K("#ffc08a"),i={uTime:{value:0},uPhase:{value:0},uAct:{value:0},uSize:{value:.012},uPx:{value:800},uBase:{value:Y},uHot:{value:Te},uBurstPos:{value:new le(9,9,9)},uBurstAge:{value:99}},He={uPhase:i.uPhase,uAct:i.uAct,uBase:{value:Y}},v=new Ee(f);v.addPass(new Ae(y,d));let W=new xe(new ue(1,1),.62,.35,.2);v.addPass(W),v.addPass(new Re);let $=new ge({uniforms:{tDiffuse:{value:null},uGain:{value:1}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:"uniform sampler2D tDiffuse; uniform float uGain; varying vec2 vUv; void main() { vec3 c = texture2D(tDiffuse, vUv).rgb * uGain; float a = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0); gl_FragColor = vec4(c, a); }"});v.addPass($);let J=(()=>{let e=document.createElement("canvas");e.width=e.height=128;let a=e.getContext("2d"),l=a.createRadialGradient(64,64,0,64,64,64);return l.addColorStop(0,"rgba(255,140,60,0.22)"),l.addColorStop(.5,"rgba(255,106,26,0.05)"),l.addColorStop(1,"rgba(255,106,26,0)"),a.fillStyle=l,a.fillRect(0,0,128,128),new we(e)})(),M=new pe(new ve({map:J,blending:z,depthWrite:!1,transparent:!0}));M.scale.set(2.2,1.6,1),n.add(M);let P=null;_e("/lp/galaxia/cerebro-points.bin").then(({N:e,pos:a,nrm:l,seg:w})=>{if(k)return;P=a;let h=new D;h.setAttribute("position",new b(a,3)),h.setAttribute("normal2",new b(l,3));let x=new Float32Array(e);for(let o=0;o<e;o++)x[o]=o*2654435761%1e3/1e3;h.setAttribute("seed",new b(x,1));let _=new X(h,new I({uniforms:i,vertexShader:Se,fragmentShader:ze,transparent:!0,depthWrite:!1,blending:z}));n.add(_);let T=new D;T.setAttribute("position",new b(a,3)),T.setIndex(new b(new Uint32Array(w),1)),n.add(new be(T,new I({uniforms:He,vertexShader:Ce,fragmentShader:Le,transparent:!0,depthWrite:!1,blending:z})));let p=Math.min(w.length/2,2400),F=new Float32Array(p*3),g=new Float32Array(p*3),S=new Float32Array(p);for(let o=0;o<p;o++){let V=w[o*2],H=w[o*2+1],ie=o%2===0;for(let B=0;B<3;B++)F[o*3+B]=a[(ie?V:H)*3+B],g[o*3+B]=a[(ie?H:V)*3+B];S[o]=o*2654435761%997/997}let R=new D;R.setAttribute("position",new b(F,3)),R.setAttribute("pb",new b(g,3)),R.setAttribute("off",new b(S,1));let U=new X(R,new I({uniforms:i,vertexShader:ke,fragmentShader:Ge,transparent:!0,depthWrite:!1,blending:z}));U.frustumCulled=!1,n.add(U)}).catch(()=>{});let u=0,r=0,Be=Math.tan(se.degToRad(d.fov/2)),Q=(e,a)=>{!r||e<=0||(d.position.set(0,0,r/2/(e*Be)),d.lookAt(0,0,0),n.position.y=(r/2-a)/e)},Z=()=>{if(u=s.clientWidth,r=s.clientHeight,!u||!r||(f.setSize(u,r,!1),v.setSize(u,r),W.resolution.set(u,r),d.aspect=u/r,i.uPx.value=r,d.updateProjectionMatrix(),A))return;let e=Math.min(u*(u<600?.4:.3),r*.5);Q(e,r*.45)},ee=new ResizeObserver(Z);ee.observe(s),Z();let m={x:0,y:0,tx:0,ty:0},te=e=>{m.tx=(e.clientX/window.innerWidth-.5)*2,m.ty=(e.clientY/window.innerHeight-.5)*2};window.addEventListener("pointermove",te,{passive:!0});let ae=!0,oe=new IntersectionObserver(([e])=>{ae=e.isIntersecting});oe.observe(s);let q=new he,ne=0,t={amb:A?.current.ambient??0,gain:1,cy:0,bw:0,burst:A?.current.burst??0,state:"idle",still:0,frame:0,px:0},N=typeof matchMedia<"u"&&matchMedia("(prefers-reduced-motion: reduce)").matches,re=()=>{if(G=requestAnimationFrame(re),!ae||document.hidden){q.getDelta();return}let e=A?.current;if(t.frame++,e&&t.amb>.97&&t.state==="idle"&&i.uAct.value<.02&&t.frame%2)return;let a=Math.min(q.getDelta(),.05),l=q.elapsedTime,w=L.current?1:0;if(e){e.state!==t.state&&e.state==="error"&&(t.burst=-1),t.state=e.state,w={idle:0,thinking:1,tool:.8,streaming:.55,error:0,off:0}[e.state];let p=1-Math.exp(-a/(N?.01:.22));t.amb+=(e.ambient-t.amb)*p;let F=(.84-Math.max(t.amb,e.ambient*.6)*.69)*(e.state==="off"?.45:e.state==="error"?.8:1)+i.uAct.value*(.05+t.amb*.09);t.gain+=(F-t.gain)*(1-Math.exp(-a/.3)),$.uniforms.uGain.value=t.gain;let g=e.hero??{cy:r*.45,bw:Math.min(u*(u<600?.4:.3),r*.5)},S=e.back??{cy:r*.5,bw:g.bw*2},R=t.amb*t.amb*(3-2*t.amb);t.cy=g.cy+(S.cy-g.cy)*R,t.bw=g.bw+(S.bw-g.bw)*R;let U=N?1:1+Math.sin(l*.9)*.008;if(Q(t.bw*U,t.cy),e.burst!==t.burst&&P){let V=P.length/3,H=Math.floor(Math.random()*V)*3;i.uBurstPos.value.set(P[H],P[H+1],P[H+2]),i.uBurstAge.value=0,t.burst=e.burst}i.uBurstAge.value+=a;let o=Math.min(window.devicePixelRatio,t.amb>.6?1.25:1.75);o!==t.px&&(t.px=o,f.setPixelRatio(o),f.setSize(u,r,!1),v.setPixelRatio(o),v.setSize(u,r)),e.out={cy:t.cy,bw:t.bw,gain:t.gain,fx:Math.max(0,1-t.amb*1.15)*(e.state==="off"?.5:1),amb:t.amb}}let h=i.uAct.value;i.uAct.value=h+(w-h)*(w>h?.06:.018);let x=i.uAct.value;i.uTime.value=l;let _=e?(1-t.amb*.7)*(e.state==="off"?.5:1)*(N?.2:1):1;i.uPhase.value+=a*(1+x*2.2)*(e?.6+_*.4:1),ne+=a*(.22+x*.35)*_,W.strength=.62+x*.16,M.material.color.setScalar(1+x*.6);let T=e?1-t.amb:1;m.x+=(m.tx*T-m.x)*.04,m.y+=(m.ty*T-m.y)*.04,n.rotation.y=ne+m.x*.25,n.rotation.x=-.12+m.y*.12,n.position.x=0,M.position.y=Math.sin(l*.7)*.02,n.children.forEach(p=>{p!==M&&(p.position.y=Math.sin(l*.7)*.04)}),v.render()};return re(),()=>{k=!0,cancelAnimationFrame(G),ee.disconnect(),oe.disconnect(),window.removeEventListener("pointermove",te),y.traverse(e=>{let a=e;a.geometry?.dispose(),a.material?.dispose()}),J.dispose(),v.dispose(),f.dispose(),f.domElement.remove()}},[]),(0,Pe.jsx)("div",{ref:c,className:`brain__holo ${j}`,"aria-hidden":"true"})}export{qe as a,Fe as b};
