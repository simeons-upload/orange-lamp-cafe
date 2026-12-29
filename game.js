import * as T from 'three';
import {load,build,U} from './world.js';
import {EffectComposer} from './lib/pp/EffectComposer.js';import {RenderPass} from './lib/pp/RenderPass.js';import {UnrealBloomPass} from './lib/pp/UnrealBloomPass.js';import {OutputPass} from './lib/pp/OutputPass.js';
const $=i=>document.getElementById(i),cv=$('c'),touch=matchMedia('(pointer:coarse)').matches;if(touch)document.body.classList.add('touch');
const R=new T.WebGLRenderer({canvas:cv,antialias:false,powerPreference:'high-performance'});R.toneMapping=T.AgXToneMapping;R.toneMappingExposure=1.12;
const scene=new T.Scene(),cam=new T.PerspectiveCamera(66,1,.05,400);cam.rotation.order='YXZ';
// quality adapts to the machine: 0 low, 1 medium, 2 high
const GR={uCon:{value:1.14},uLift:{value:.035},uSat:{value:1.16}};let q=touch?0:2,comp,bloom,refl,PR=1;const maxPR=()=>Math.min(devicePixelRatio||1,[1,1.25,1.75][q]);
const mirror=new T.PerspectiveCamera(),bias=new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
function setup(){comp?.dispose?.();const rt=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType,samples:q?4:2});comp=new EffectComposer(R,rt);comp.addPass(new RenderPass(scene,cam));bloom=new UnrealBloomPass(new T.Vector2(256,256),.07,.5,3.0);if(q)comp.addPass(bloom);const out=new OutputPass();out.material.fragmentShader=out.material.fragmentShader.replace(/}\s*$/,`
    vec3 g=gl_FragColor.rgb;g=clamp((g-.40)*uCon+.40+uLift,0.,1.);g=mix(g,g*g*(3.-2.*g),.35);float l=dot(g,vec3(.2126,.7152,.0722));gl_FragColor.rgb=clamp(mix(vec3(l),g,uSat),0.,1.);
    gl_FragColor.rgb+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;\n}`).replace('void main','uniform float uCon,uLift,uSat;\nvoid main');Object.assign(out.material.uniforms,GR);comp.addPass(out);
  refl?.dispose();refl=q?new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter}):null;U.reflMap.value=refl?.texture||null;U.reflOn.value=q?1:0;size()}
function size(){const w=innerWidth,h=innerHeight;PR=maxPR();R.setPixelRatio(PR);R.setSize(w,h,false);comp.setPixelRatio(PR);comp.setSize(w,h);refl?.setSize(Math.round(w*PR*.5),Math.round(h*PR*.5));cam.aspect=w/h;cam.updateProjectionMatrix()}
// ------------------------------------------------ player
const P={x:0,y:0,yaw:0,pitch:-.02,eye:1.64,vx:0,vy:0,bob:0,zoom:1,zt:1,seat:null,back:null,t:1},keys={};let L,W,run=false,drink=null,inter=null,time=0;
const DR=[['Flat white','#c98a55'],['Cappuccino','#e59a92'],['Espresso','#3a2a22'],['Hot cocoa','#8a3b2c']];
const toW=(x,y,z)=>new T.Vector3(x,z,-y); // plan metres -> three
function push(px,py,r){ // circle against every collider
  for(let n=0;n<3;n++){
    for(const[x,y,q]of L.circles){const dx=px-x,dy=py-y,d=Math.hypot(dx,dy),m=q+r;if(d<m&&d>1e-6){px=x+dx/d*m;py=y+dy/d*m}}
    for(const[x,y,hx,hy,a]of L.boxes){const c=Math.cos(a),s=Math.sin(a),dx=px-x,dy=py-y;let u=dx*c+dy*s,v=-dx*s+dy*c;const cu=Math.max(-hx,Math.min(hx,u)),cw=Math.max(-hy,Math.min(hy,v)),ex=u-cu,ey=v-cw,d=Math.hypot(ex,ey);
      if(d<r){if(d>1e-6){u=cu+ex/d*r;v=cw+ey/d*r}else if(hx-Math.abs(u)<hy-Math.abs(v))u=Math.sign(u)*(hx+r);else v=Math.sign(v)*(hy+r);px=x+u*c-v*s;py=y+u*s+v*c}}
    for(const[ax,ay,bx,by]of L.walls){const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy))),ex=px-ax-dx*t,ey=py-ay-dy*t,d=Math.hypot(ex,ey),m=r+.05;if(d<m&&d>1e-6){px=ax+dx*t+ex/d*m;py=ay+dy*t+ey/d*m}}}
  return[px,py]}
// ------------------------------------------------ sound, all synthesised
let AC,master,mute=false;const noise=(d,f,g,qv=1,ty='bandpass')=>{if(!AC||mute)return;const b=AC.createBuffer(1,AC.sampleRate*d,AC.sampleRate),a=b.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1);const s=AC.createBufferSource(),fl=AC.createBiquadFilter(),gn=AC.createGain();s.buffer=b;fl.type=ty;fl.frequency.value=f;fl.Q.value=qv;gn.gain.setValueAtTime(0,AC.currentTime);gn.gain.linearRampToValueAtTime(g,AC.currentTime+Math.min(.01,d*.1));gn.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+d);s.connect(fl).connect(gn).connect(master);s.start()};
const step=()=>{noise(.09,220+Math.random()*90,.20,.8,'lowpass');noise(.05,1500+Math.random()*500,.025,1.2)},clink=(f=2100,g=.05)=>{if(!AC||mute)return;for(const k of[1,2.41,3.9]){const o=AC.createOscillator(),n=AC.createGain();o.frequency.value=f*k;n.gain.setValueAtTime(g/k,AC.currentTime);n.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+.5/k);o.connect(n).connect(master);o.start();o.stop(AC.currentTime+.6)}};
function audio(){if(AC)return;try{AC=new(window.AudioContext||webkitAudioContext)();master=AC.createGain();master.gain.value=.8;master.connect(AC.destination);
  const b=AC.createBuffer(2,AC.sampleRate*6,AC.sampleRate);for(let c=0;c<2;c++){const a=b.getChannelData(c);let l=0;for(let i=0;i<a.length;i++){l=l*.985+(Math.random()*2-1)*.015;a[i]=l}for(let i=0;i<4000;i++){const t=i/4000;a[i]=a[i]*t+a[a.length-4000+i]*(1-t)}}const s=AC.createBufferSource(),g=AC.createGain();s.buffer=b;s.loop=true;s.loopEnd=6-4000/AC.sampleRate;g.gain.value=.35;s.connect(g).connect(master);s.start();
  setInterval(()=>{if(run&&Math.random()<.45)clink(1500+Math.random()*1800,.007)},4200)}catch{}}
// ------------------------------------------------ drink
const cupG=new T.Group(),steam=new T.Group();let cupLiquid;
function makeCup(){const lt=(p,s=36)=>new T.LatheGeometry(p.map(a=>new T.Vector2(...a)),s),m=(c,r)=>new T.MeshStandardMaterial({color:c,roughness:r,envMapIntensity:1.0});
  const body=m('#d8d2c6',.25);body.side=T.DoubleSide;cupG.add(new T.Mesh(lt([[0,.004],[.03,.004],[.038,.003],[.045,.018],[.0455,.05],[.044,.09],[.0405,.09],[.04,.03],[0,.01]]),body),new T.Mesh(lt([[.0442,.088],[.0435,.091],[.041,.091],[.0402,.088]]),m('#6d4a35',.3)));
  const c=new T.CatmullRomCurve3(Array.from({length:9},(_,i)=>new T.Vector3(.041+.040*Math.sin(Math.PI*i/8)**.75,.046+.029*Math.cos(Math.PI*i/8),0)));cupG.add(new T.Mesh(new T.TubeGeometry(c,24,.0062,10),body));
  cupLiquid=new T.Mesh(new T.CircleGeometry(.0405,36),m('#c98a55',.35));cupLiquid.rotation.x=-Math.PI/2;cupLiquid.position.y=.078;cupG.add(cupLiquid);
  const cs=document.createElement('canvas');cs.width=cs.height=64;const g=cs.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(255,255,255,.5)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,64,64);const tx=new T.CanvasTexture(cs);
  for(let i=0;i<7;i++){const s=new T.Sprite(new T.SpriteMaterial({map:tx,transparent:true,depthWrite:false,opacity:0}));s.userData.p=i/7;steam.add(s)}steam.position.y=.085;cupG.add(steam);cupG.visible=false;scene.add(cupG)}
const goal=t=>{$('goal').textContent=t};
function order(i){$('menu').classList.remove('on');drink={n:DR[i][0],s:'brew',t:5.5,left:4};cupLiquid.material.color.set(DR[i][1]);cupLiquid.position.y=.078;goal(`Your ${drink.n.toLowerCase()} is on its way. Listen for the bell at the counter.`);clink(1200,.05);setTimeout(()=>noise(4.2,3200,.05,.6),700);cv.focus();lock()}
DR.forEach(([n,c],i)=>{const b=document.createElement('button');b.innerHTML='<b></b><span></span>';b.firstChild.style.background=c;b.lastChild.textContent=n;b.onclick=()=>order(i);$('card').append(b)});
{const b=document.createElement('button');b.innerHTML='<b></b><span>Maybe later</span>';b.onclick=()=>{$('menu').classList.remove('on');lock()};$('card').append(b)}
const sip=()=>{if(drink?.s!=='hold'||P.sip>0)return;P.sip=1.5;drink.left--;setTimeout(()=>{noise(.35,900,.03,.8);cupLiquid.position.y-=.015},600);if(!drink.left)setTimeout(()=>{drink=null;cupG.visible=false;clink(1700,.06);goal('Lovely. Order another at the screens, or keep exploring.')},1700)};
function find(){ // what the player could use now
  const fx=Math.cos(P.yaw),fy=Math.sin(P.yaw),look=(x,y,r,d=.72)=>{const dx=x-P.x,dy=y-P.y,l=Math.hypot(dx,dy);return l<r&&(l<.35||(dx*fx+dy*fy)/l>d)?l:0},K=L.points.kiosk,U_=L.points.pickup;
  if(P.seat)return drink?.s==='hold'?{t:'Take a sip',f:sip}:{t:'Stand up',f:stand};
  if(!drink&&look(K[0],K[1],1.9))return{t:'Order a drink',f:()=>{document.exitPointerLock?.();$('menu').classList.add('on');$('card').querySelector('button').focus()}};
  if(drink?.s==='ready'&&look(U_[0],U_[1],1.9))return{t:`Take your ${drink.n.toLowerCase()}`,f:()=>{drink.s='hold';clink(1900,.05);goal('Find a seat you like and sit down with your drink.')}};
  let b=null,bd=9;for(const s of L.seats){const l=look(s[0],s[1],1.45,.8);if(l&&l<bd){bd=l;b=s}}
  return b?{t:'Sit down',f:()=>sit(b)}:null}
function sit(s){P.back=[P.x,P.y];P.seat=s;P.from=[P.x,P.y,P.eye,P.yaw,P.pitch];P.t=0;P.vx=P.vy=0;noise(.25,300,.08,.7,'lowpass');if(drink?.s==='hold')goal('Take your time. Press E to sip, walk to stand up.')}
function stand(){[P.x,P.y]=P.back;P.seat=null;P.from=null;P.t=1;noise(.2,300,.06,.7,'lowpass')}
const use=()=>{if(run&&inter&&!$('menu').classList.contains('on'))inter.f()};
// ------------------------------------------------ input
let locked=false,drag=null;const lock=()=>{if(touch)return;try{const p=cv.requestPointerLock?.();p?.catch?.(()=>{})}catch{}};
document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===cv});
const turn=(dx,dy,k=.0021)=>{k*=P.zoom<1?.35+.65*P.zoom:1;P.yaw-=dx*k;P.pitch=Math.max(-1.45,Math.min(1.45,P.pitch-dy*k))};
addEventListener('mousemove',e=>{if(!run||$('menu').classList.contains('on'))return;if(locked)turn(e.movementX,e.movementY);else if(drag){turn(e.clientX-drag[0],e.clientY-drag[1],.004);drag=[e.clientX,e.clientY]}});
cv.addEventListener('mousedown',e=>{if(!run||touch)return;if(e.button===2){P.zt=.42;return}if(!locked){drag=[e.clientX,e.clientY];lock()}});addEventListener('mouseup',e=>{drag=null;if(e.button===2)P.zt=1});cv.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('wheel',e=>{if(run)P.zt=Math.max(.2,Math.min(1,P.zt*Math.exp(e.deltaY*.0012)))},{passive:true});
addEventListener('keydown',e=>{if(!run)return;if($('menu').classList.contains('on')){if(e.code==='Escape'){$('menu').classList.remove('on')}return}keys[e.code]=1;if(/Arrow|Space/.test(e.code))e.preventDefault();if(e.repeat)return;if(e.code==='KeyE')use();if(e.code==='KeyF')sip();if(e.code==='KeyM')$('snd').click()});
addEventListener('keyup',e=>{keys[e.code]=0});addEventListener('blur',()=>{for(const k in keys)keys[k]=0});
const tc={};let sx=0,sy=0,pinch=0;
cv.addEventListener('touchstart',e=>{for(const t of e.changedTouches)tc[t.identifier]={x:t.clientX,y:t.clientY,x0:t.clientX,y0:t.clientY,mv:t.clientX<innerWidth*.42&&t.clientY>innerHeight*.35&&!Object.values(tc).some(o=>o.mv)};pinch=0},{passive:true});
cv.addEventListener('touchmove',e=>{const looks=[];for(const t of e.changedTouches){const o=tc[t.identifier];if(!o)continue;if(o.mv){sx=Math.max(-1,Math.min(1,(t.clientX-o.x0)/46));sy=Math.max(-1,Math.min(1,(t.clientY-o.y0)/46));$('stick').firstElementChild.style.transform=`translate(${sx*36}px,${sy*36}px)`}else looks.push([t,o])}
  const all=Object.values(tc).filter(o=>!o.mv);if(all.length===2){for(const[t,o]of looks){o.x=t.clientX;o.y=t.clientY}const d=Math.hypot(all[0].x-all[1].x,all[0].y-all[1].y);if(pinch)P.zt=Math.max(.2,Math.min(1,P.zt*pinch/d));pinch=d}else for(const[t,o]of looks){turn(t.clientX-o.x,t.clientY-o.y,.0048);o.x=t.clientX;o.y=t.clientY}},{passive:true});
const te=e=>{for(const t of e.changedTouches){if(tc[t.identifier]?.mv){sx=sy=0;$('stick').firstElementChild.style.transform=''}delete tc[t.identifier]}pinch=0};cv.addEventListener('touchend',te);cv.addEventListener('touchcancel',te);
$('act').onclick=use;$('snd').onclick=()=>{mute=!mute;$('snd').textContent=mute?'Sound off':'Sound on';if(master)master.gain.value=mute?0:.8;cv.focus()};$('full').onclick=()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen())?.catch?.(()=>{});cv.focus()};
$('go').onclick=()=>{audio();run=true;$('intro').classList.add('off');$('hud').classList.add('on');goal('Order a warm drink at the screens near the entrance.');Object.assign(P,{x:L.spawn[0],y:L.spawn[1],yaw:L.spawn[2],pitch:-.02});cv.focus();lock()};
// ------------------------------------------------ frame
let motes;function dust(){const n=420,p=new Float32Array(n*3);for(let i=0;i<n;i++){p[i*3]=-9+Math.random()*14;p[i*3+1]=.2+Math.random()*3;p[i*3+2]=2.2-Math.random()*8}const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));motes=new T.Points(g,new T.PointsMaterial({color:'#ffe2b8',size:.006,transparent:true,opacity:.5,depthWrite:false}));motes.frustumCulled=false;scene.add(motes)}
const ease=t=>t*t*(3-2*t),angd=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
function move(dt){
  if(P.seat){const f=(keys.KeyW||keys.ArrowUp||keys.KeyS||keys.ArrowDown||keys.KeyA||keys.KeyD||Math.hypot(sx,sy)>.6);if(P.t<1){P.t=Math.min(1,P.t+dt/.9);const k=ease(P.t),s=P.seat,a=P.from;P.x=a[0]+(s[0]-a[0])*k;P.y=a[1]+(s[1]-a[1])*k;P.eye=a[2]+(s[3]-a[2])*k;const b=P.y2??0;P.yaw=a[3]+angd(a[3],s[2])*k;P.pitch=a[4]+(-.1-a[4])*k}else if(f)stand();return}
  P.eye+=(1.64-P.eye)*Math.min(1,dt*6);
  let f=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-sy,r=(keys.KeyD?1:0)-(keys.KeyA?1:0)+sx;if(keys.ArrowLeft)P.yaw+=dt*1.8;if(keys.ArrowRight)P.yaw-=dt*1.8;
  const l=Math.hypot(f,r);if(l>1){f/=l;r/=l}const sp=(keys.ShiftLeft||keys.ShiftRight?3.1:1.75),c=Math.cos(P.yaw),s=Math.sin(P.yaw),tx=(f*c+r*s)*sp,ty=(f*s-r*c)*sp,k=1-Math.exp(-dt*10);P.vx+=(tx-P.vx)*k;P.vy+=(ty-P.vy)*k;
  const ox=P.x,oy=P.y,n=Math.max(1,Math.ceil(Math.hypot(P.vx,P.vy)*dt/.05));for(let i=0;i<n;i++)[P.x,P.y]=push(P.x+P.vx*dt/n,P.y+P.vy*dt/n,.22);
  const d=Math.hypot(P.x-ox,P.y-oy),b0=P.bob;P.bob+=d/.74;if(Math.floor(P.bob)!==Math.floor(b0))step()}
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
function place(){
  if(P.dbg){const[p,y,t,f]=P.dbg;cam.position.copy(toW(...p));cam.rotation.set(t*Math.PI/180,-y*Math.PI/180,0);cam.fov=2*Math.atan(.5/(f*cam.aspect))*180/Math.PI;cam.updateProjectionMatrix();return}
  if(!run){const t=calm?0:time*.05;const x=2.75+Math.sin(t)*.25,y=1.95+Math.cos(t)*.15;cam.position.copy(toW(x,y,1.55));const a=2.3+Math.sin(t*1.3)*.10;cam.rotation.set(-.015,a-Math.PI/2,0);return}
  const bob=calm||P.seat?0:Math.sin(P.bob*Math.PI*2)*.011*Math.min(1,Math.hypot(P.vx,P.vy)),br=P.seat&&!calm?Math.sin(time*1.4)*.003:0;cam.position.copy(toW(P.x,P.y,P.eye+bob+br));cam.rotation.set(P.pitch,P.yaw-Math.PI/2,0)}
function cup(dt){
  if(!drink||drink.s==='brew'){cupG.visible=false;if(drink&&(drink.t-=dt)<=0){drink.s='ready';clink(1568,.12);setTimeout(()=>clink(2093,.12),160);goal(`${drink.n} ready. Pick it up at the counter, next to the glass fridge.`)}return}
  cupG.visible=true;if(drink.s==='ready'){const p=L.points.pickup;cupG.position.copy(toW(p[0],p[1],p[2]));cupG.quaternion.identity()}
  else{P.sip=Math.max(0,(P.sip||0)-dt);const a=P.sip>0?Math.sin(Math.PI*(1-P.sip/1.5)):0,v=new T.Vector3(.17-.17*a,-.215+.075*a,-.42+.22*a);cupG.position.copy(v.applyQuaternion(cam.quaternion).add(cam.position));cupG.quaternion.setFromEuler(new T.Euler(a*.75,cam.rotation.y-.5,0,'YXZ'))}
  for(const s of steam.children){const p=(s.userData.p+time*.28)%1;s.position.set(Math.sin(p*7+s.userData.p*9)*.012,p*.13,Math.cos(p*5)*.008);s.scale.setScalar(.03+p*.06);s.material.opacity=.20*Math.sin(Math.PI*p)*(drink.left/4)}}
const v1=new T.Vector3(),v2=new T.Vector3();
function reflect(){ // the floor mirrors the room from below
  if(!refl)return;v1.setFromMatrixPosition(cam.matrixWorld);v2.set(0,0,-1).applyQuaternion(cam.quaternion).add(v1);mirror.position.set(v1.x,-v1.y,v1.z);mirror.up.set(0,1,0).applyQuaternion(cam.quaternion);mirror.up.y*=-1;mirror.up.negate();mirror.lookAt(v2.x,-v2.y,v2.z);
  mirror.projectionMatrix.copy(cam.projectionMatrix);mirror.updateMatrixWorld();U.reflMat.value.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
  const G=W.groups,hide=[...G.floor,...G.out,...G.ph,motes,cupG],was=hide.map(o=>o.visible);hide.forEach(o=>o.visible=false);const tm=R.toneMapping;R.toneMapping=T.NoToneMapping;R.setRenderTarget(refl);R.clear();R.render(scene,mirror);R.setRenderTarget(null);R.toneMapping=tm;hide.forEach((o,i)=>o.visible=was[i])}
let last=performance.now(),ft=[],warm=0;
export function frame(dt){time+=dt;if(run&&!$('menu').classList.contains('on'))move(dt);P.zoom+=(P.zt-P.zoom)*Math.min(1,dt*9);const f=2*Math.atan(Math.tan((cam.aspect<1?78:62)*Math.PI/360)*P.zoom)*180/Math.PI;if(Math.abs(f-cam.fov)>.001){cam.fov=f;cam.updateProjectionMatrix()}
  place();cam.updateMatrixWorld();cup(dt);U.sunV.value.copy(W.sun).transformDirection(cam.matrixWorldInverse);motes.rotation.y=time*.004;
  if(run){inter=find();$('act').classList.toggle('on',!!inter);$('dot').classList.toggle('hit',!!inter);if(inter){const t=(touch?'':'E  ')+inter.t;if($('act').textContent!==t)$('act').textContent=t}}
  reflect();comp.render(dt)}
function loop(now){requestAnimationFrame(loop);if(document.hidden){last=now;return}const dt=Math.min(.05,(now-last)/1000);if(now-last<150)ft.push(now-last);last=now;frame(dt);
  if(ft.length>90){ft.sort((a,b)=>a-b);const m=ft[45];ft=[];if(++warm>1&&m>24&&q>0&&!window.__noAdapt){q--;setup()}}}
(async()=>{try{
  const bar=$('go').querySelector('i'),lab=$('go').querySelector('span'),D=await load(p=>{bar.style.width=Math.min(100,p*100)+'%';lab.textContent='Loading '+Math.min(99,Math.round(p*100))+'%'});
  L=D.L;W=build(scene,D,R.capabilities.getMaxAnisotropy());W.groups.floor=W.groups.arch.filter(m=>m.userData.m==='floor');makeCup();dust();
  // reflections for everything but the floor: one light probe per room
  const pm=new T.PMREMGenerator(R);W.groups.glass.forEach(m=>m.visible=false);U.reflOn.value=0;const tm=R.toneMapping;R.toneMapping=T.NoToneMapping;const dummy=new T.DataTexture(new Uint8Array([90,80,70,255]),1,1);dummy.needsUpdate=true;U.reflMap.value=dummy;
  const env=[[.6,3.4,1.5],[-13.2,-.2,1.9]].map(p=>pm.fromScene(scene,0,.05,300,{position:toW(...p)}).texture);R.toneMapping=tm;W.groups.glass.forEach(m=>m.visible=true);for(const m of W.mats)if(m.isMeshStandardMaterial){m.envMap=env[m.userData.zone];m.needsUpdate=true}scene.environment=env[0];
  addEventListener('resize',size);setup();frame(.016);lab.textContent='Walk in';bar.style.width='0';$('go').disabled=false;$('go').focus();
  const CAMS={wide:[[2.6,.6,1.62],-28,-3,.62],counter:[[-.2,3.4,1.6],4,-4,.75],lounge:[[-2.6,2.0,1.6],-112,-5,.62],garden:[[-10.6,.4,1.6],-72,-4,.6],table:[[.05,-.18,1.12],-8,-42,1],entrance:[[.8,4.6,1.62],28,-2,.62],lamps:[[-.6,-.2,1.5],8,22,.62],kitchen:[[-3.9,4.4,1.6],12,-3,.62]};
  const shoot=async(names=Object.keys(CAMS),w=1280,h=720)=>{const pr=R.getPixelRatio();R.setPixelRatio(1);R.setSize(w,h,false);comp.setPixelRatio(1);comp.setSize(w,h);refl?.setSize(w/2,h/2);cam.aspect=w/h;for(const n of names){P.dbg=CAMS[n]||P.dbg;frame(0);const b=await new Promise(r=>cv.toBlob(r));await fetch('/save/'+n+'.png',{method:'POST',body:b})}P.dbg=null;size();return names.length};
  if(location.hostname==='localhost')Object.assign(window,{__g:{shoot,CAMS,U,P,L,W,R,GR,bloom:()=>bloom,scene,cam,frame,keys,setQ:n=>{q=n;setup()},find,push,get drink(){return drink},get inter(){return inter},order,use}});requestAnimationFrame(loop)
}catch(e){console.error(e);$('go').querySelector('span').textContent='Could not load the café';}})();
