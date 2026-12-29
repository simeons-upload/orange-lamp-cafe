import * as T from 'three';
import {load,build,U} from './world.js';
import {createPipeline} from './post.js';
import {createLife} from './life.js';import {createAudio} from './audio.js';import {Player,HeldCup,push} from './player.js';
const $=i=>document.getElementById(i),cv=$('c'),touch=matchMedia('(pointer:coarse)').matches;if(touch)document.body.classList.add('touch');
const R=new T.WebGLRenderer({canvas:cv,antialias:false,powerPreference:'high-performance'});
const scene=new T.Scene(),cam=new T.PerspectiveCamera(66,1,.05,400);cam.rotation.order='YXZ';
// the frame pipeline (post.js) picks its quality from the graphics chip and holds 60 fps by itself
let pipe;const size=()=>{pipe.setSize(innerWidth,innerHeight,devicePixelRatio||1)};
// ------------------------------------------------ player
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,keys={};let P={zoom:1,zt:1},A=null,H=new HeldCup({calm}),life=null,L,W,run=false,drink=null,inter=null,time=0;
const DR=[['Flat white','#c98a55'],['Cappuccino','#ecd0a8'],['Espresso','#3a2a22'],['Hot cocoa','#8a3b2c']];
const toW=(x,y,z)=>new T.Vector3(x,z,-y); // plan metres -> three
let mute=false;
// ------------------------------------------------ drink
const cupG=new T.Group();let cupLiquid;
const surf={};function surface(i){ // what is in the cup, painted once per drink: crema, milk foam, latte art, cocoa dust
  if(surf[i])return surf[i];const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');let n=7+i*13;const rnd=()=>(n=n*16807%2147483647)/2147483647,TAU=Math.PI*2;
  const[edge,mid,core]=[['#6b3a19','#a9682f','#b8763a'],['#8a5426','#d9b283','#f0dfc6'],['#7a4517','#9a5d22','#43210f'],['#4a2413','#6b3a22','#7a4529']][i],a=g.createRadialGradient(256,256,20,256,256,256);a.addColorStop(0,core);a.addColorStop(i===2?.55:.78,i===2?core:mid);a.addColorStop(i===2?.8:.93,mid);a.addColorStop(1,edge);g.fillStyle=a;g.fillRect(0,0,512,512);
  const blot=(k,col,o,s0,s1,R=250)=>{g.fillStyle=col;for(let j=0;j<k;j++){const t=rnd()*TAU,q=R*Math.sqrt(rnd()),z=s0+rnd()*(s1-s0);g.globalAlpha=o*(.4+rnd());g.beginPath();g.ellipse(256+q*Math.cos(t),256+q*Math.sin(t),z,z*(.4+rnd()*.6),rnd()*3,0,TAU);g.fill()}g.globalAlpha=1};
  blot(260,mid,.10,6,34);blot(160,edge,.07,4,22);
  if(i===0){g.fillStyle=g.strokeStyle='#f3e3cb';g.lineCap='round';g.filter='blur(1.6px)';for(let k=0;k<7;k++){const y=390-k*42,w=138-Math.abs(k-1.6)*19;g.lineWidth=17-k*1.2;g.beginPath();g.moveTo(256-w,y-46);g.quadraticCurveTo(256-w*.5,y+22,256,y+10);g.quadraticCurveTo(256+w*.5,y+22,256+w,y-46);g.stroke()}g.beginPath();g.moveTo(256,142);g.bezierCurveTo(206,84,196,142,256,186);g.bezierCurveTo(316,142,306,84,256,142);g.fill();g.lineWidth=5;g.strokeStyle='#a9682f';g.beginPath();g.moveTo(256,150);g.lineTo(256,410);g.stroke();g.filter='none'}
  if(i===1){blot(420,'#fff6e6',.16,3,20,205);g.filter='blur(.7px)';for(let j=0;j<1500;j++){const t=rnd()*TAU,q=170*Math.pow(rnd(),.7);g.globalAlpha=.25+rnd()*.5;g.fillStyle='#5b2f18';g.fillRect(256+q*Math.cos(t),256+q*Math.sin(t),1.4+rnd()*2.4,1.4+rnd()*2.4)}g.globalAlpha=1;g.filter='none'}
  if(i===2)blot(240,'#c98a45',.12,3,16,250);
  if(i===3){g.strokeStyle='#e9d2b8';g.lineCap='round';g.filter='blur(3px)';g.globalAlpha=.8;g.lineWidth=15;g.beginPath();for(let t=0;t<15;t+=.12){const q=18+t*11;g.lineTo(256+q*Math.cos(t),256+q*Math.sin(t))}g.stroke();g.globalAlpha=1;g.filter='none'}
  g.strokeStyle='#ffffff';g.lineWidth=1.2;for(let j=0;j<70;j++){const t=rnd()*TAU,q=222+rnd()*26;g.globalAlpha=.10+rnd()*.22;g.beginPath();g.arc(256+q*Math.cos(t),256+q*Math.sin(t),1.5+rnd()*5,0,TAU);g.stroke()}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return surf[i]=t}
function makeCup(){const lt=(p,s=36)=>new T.LatheGeometry(p.map(a=>new T.Vector2(...a)),s),m=(c,r)=>new T.MeshStandardMaterial({color:c,roughness:r,envMapIntensity:1.0});
  const body=m('#d8d2c6',.25);body.side=T.DoubleSide;cupG.add(new T.Mesh(lt([[0,.004],[.03,.004],[.038,.003],[.045,.018],[.0455,.05],[.044,.09],[.0405,.09],[.04,.03],[0,.01]]),body),new T.Mesh(lt([[.0442,.088],[.0435,.091],[.041,.091],[.0402,.088]]),m('#6d4a35',.3)));
  const c=new T.CatmullRomCurve3(Array.from({length:9},(_,i)=>new T.Vector3(.041+.040*Math.sin(Math.PI*i/8)**.75,.046+.029*Math.cos(Math.PI*i/8),0)));cupG.add(new T.Mesh(new T.TubeGeometry(c,24,.0062,10),body));
  cupLiquid=new T.Mesh(new T.CircleGeometry(.0405,36),m('#c98a55',.35));cupLiquid.rotation.x=-Math.PI/2;cupLiquid.position.y=.078;cupG.add(cupLiquid);
  cupG.visible=false;scene.add(cupG)}
const goal=t=>{$('goal').textContent=t};
function order(i){$('menu').classList.remove('on');drink={n:DR[i][0],s:'brew',t:5.5,left:4};cupLiquid.material.map=surface(i);cupLiquid.material.color.set('#fff');cupLiquid.material.needsUpdate=true;cupLiquid.position.y=.078;goal(`Your ${drink.n.toLowerCase()} is on its way. Listen for the bell at the counter.`);A?.brew(5.5);life.brew(5.5);life.order(drink.n,false);cv.focus();lock()}
DR.forEach(([n,c],i)=>{const b=document.createElement('button');b.innerHTML='<b></b><span></span>';b.firstChild.style.background=c;b.lastChild.textContent=n;b.onclick=()=>order(i);$('card').append(b)});
{const b=document.createElement('button');b.innerHTML='<b></b><span>Maybe later</span>';b.onclick=()=>{$('menu').classList.remove('on');lock()};$('card').append(b)}
const sip=()=>{if(drink?.s!=='hold'||H.sipping||P.busy)return;H.sip({lips:()=>{A?.sip();drink.left--;cupLiquid.position.y-=.015},done:()=>{if(drink&&!drink.left){drink=null;cupG.visible=false;life.setCup(null);life.order(null);A?.down();goal('Lovely. Order another at the screens, or keep exploring.')}}})};
function find(){ // what the player could use now
  const fx=Math.cos(P.yaw),fy=Math.sin(P.yaw),look=(x,y,r,d=.72)=>{const dx=x-P.x,dy=y-P.y,l=Math.hypot(dx,dy);return l<r&&(l<.35||(dx*fx+dy*fy)/l>d)?l:0},K=L.points.kiosk,U_=L.points.pickup;
  if(P.busy)return null;if(P.seat)return drink?.s==='hold'?{t:'Take a sip',f:sip}:{t:'Stand up',f:stand};
  if(!drink&&look(K[0],K[1],1.9))return{t:'Order a drink',f:()=>{document.exitPointerLock?.();$('menu').classList.add('on');$('card').querySelector('button').focus()}};
  if(drink?.s==='ready'&&look(U_[0],U_[1],1.9))return{t:`Take your ${drink.n.toLowerCase()}`,f:()=>{drink.s='hold';H.hide();A?.cup();life.order(null);goal('Find a seat you like and sit down with your drink.')}};
  let b=null,bd=9;for(const s of L.seats){const l=look(s[0],s[1],1.45,.8);if(l&&l<bd){bd=l;b=s}}
  return b?{t:'Sit down',f:()=>sit(b)}:null}
function sit(s){P.sit(s);if(drink?.s==='hold')goal('Take your time. Press E to sip, walk to stand up.')}
const stand=()=>P.rise();
const use=()=>{if(run&&inter&&!$('menu').classList.contains('on'))inter.f()};
// ------------------------------------------------ input
let locked=false,drag=null;const lock=()=>{if(touch)return;try{const p=cv.requestPointerLock?.({unadjustedMovement:true});p?.catch?.(e=>{if(e.name==='NotSupportedError')cv.requestPointerLock()})}catch{}};
document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===cv});
const turn=(dx,dy,k=.0021)=>P.look?.(dx,dy,k);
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
$('act').onclick=use;$('snd').onclick=()=>{mute=!mute;$('snd').textContent=mute?'Sound off':'Sound on';A?.setMute(mute);cv.focus()};$('full').onclick=()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen())?.catch?.(()=>{});cv.focus()};
$('go').onclick=()=>{A.start();run=true;$('intro').classList.add('off');$('hud').classList.add('on');goal('Order a warm drink at the screens near the entrance.');P.place(L.spawn[0],L.spawn[1],L.spawn[2]);cv.focus();lock()};
// ------------------------------------------------ frame
function move(dt){const I=P.input;I.f=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-sy;I.r=(keys.KeyD?1:0)-(keys.KeyA?1:0)+sx;I.run=!!(keys.ShiftLeft||keys.ShiftRight);I.turn=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0)}
function place(){
  if(P.dbg){const[p,y,t,f]=P.dbg;cam.position.copy(toW(...p));cam.rotation.set(t*Math.PI/180,-y*Math.PI/180,0);cam.fov=2*Math.atan(.5/(f*cam.aspect))*180/Math.PI;cam.updateProjectionMatrix();return}
  if(!run){const t=calm?0:time*.05;const x=2.75+Math.sin(t)*.25,y=1.95+Math.cos(t)*.15;cam.position.copy(toW(x,y,1.55));const a=2.3+Math.sin(t*1.3)*.10;cam.rotation.set(-.015,a-Math.PI/2,0);return}
  const v=P.view;cam.position.copy(toW(v.x,v.y,v.z));cam.rotation.set(v.pitch,v.yaw-Math.PI/2,v.roll)}
const v1=new T.Vector3(),cq=new T.Quaternion(),ce=new T.Euler(0,0,0,'YXZ'),cp0=new T.Vector3(),cvel=new T.Vector3();
function cup(dt){
  if(!drink||drink.s==='brew'){cupG.visible=false;if(drink&&(drink.t-=dt)<=0){drink.s='ready';A?.bell();life.order(drink.n,true);goal(`${drink.n} ready. Pick it up at the counter, next to the glass fridge.`)}return}
  cp0.copy(cupG.position);
  if(drink.s==='ready'){const p=L.points.pickup;cupG.position.copy(toW(p[0],p[1],p[2]));cupG.quaternion.identity();cvel.set(0,0,0)}
  else{H.update(dt,P);cupG.position.set(...H.pos).applyQuaternion(cam.quaternion).add(cam.position);cq.setFromEuler(ce.set(0,P.yaw-Math.PI/2,0));cupG.quaternion.copy(cq);cq.setFromEuler(ce.set(...H.rot));cupG.quaternion.multiply(cq);cupLiquid.rotation.set(-Math.PI/2+H.liquid[0]-H.rot[0]*.55*(H.sipping?1:0),H.liquid[1],0);if(cupG.visible&&dt>0)cvel.copy(cupG.position).sub(cp0).divideScalar(dt).clampLength(0,3)}
  if(!drink){cupG.visible=false;return}
  cupG.visible=true;cupG.updateMatrixWorld();life.setCup(v1.set(0,.09,0).applyMatrix4(cupG.matrixWorld),drink.left/4*(H.sipping?.5:1),cvel)}
export function frame(dt){time+=dt;if(run){if($('menu').classList.contains('on'))Object.assign(P.input,{f:0,r:0,turn:0});else move(dt);P.update(dt);A.update(dt,P.view)}P.zoom+=(P.zt-P.zoom)*Math.min(1,dt*9);const f=2*Math.atan(Math.tan((cam.aspect<1?78:62)*Math.PI/360)*P.zoom)*180/Math.PI;if(Math.abs(f-cam.fov)>.001){cam.fov=f;cam.updateProjectionMatrix()}
  place();cam.updateMatrixWorld();cup(dt);U.sunV.value.copy(W.sun).transformDirection(cam.matrixWorldInverse);life.update(dt,run?{x:P.view.x,y:P.view.y,eye:P.view.z,yaw:P.yaw}:null);
  P.sk=(P.sk||0)+((P.seat?1:0)-(P.sk||0))*Math.min(1,dt*4);
  if(run){inter=find();$('act').classList.toggle('on',!!inter);$('dot').classList.toggle('hit',!!inter);if(inter){const t=(touch?'':'E  ')+inter.t;if($('act').textContent!==t)$('act').textContent=t}}
  pipe.render(dt,{zoom:P.zoom,seat:P.sk,held:drink?.s==='hold'?.62:0,cut:!!P.dbg&&!dt})}
function loop(now){requestAnimationFrame(loop);if(document.hidden){pipe.pause();return}const dt=pipe.tick(now);if(dt)frame(dt)}
(async()=>{try{
  const bar=$('go').querySelector('i'),lab=$('go').querySelector('span'),D=await load(p=>{bar.style.width=Math.min(100,p*100)+'%';lab.textContent='Loading '+Math.min(99,Math.round(p*100))+'%'});
  L=D.L;W=build(scene,D,R.capabilities.getMaxAnisotropy());W.groups.floor=W.groups.arch.filter(m=>m.userData.m==='floor');makeCup();
  P=Object.assign(new Player(L,{calm}),{zoom:1,zt:1});A=createAudio({level:L});A.preload();P.on={step:(f,v,s)=>A.step(f,v,s),sit:()=>A.sit(),stand:()=>A.stand()};
  // reflections for everything but the floor: one light probe per room
  const pm=new T.PMREMGenerator(R);W.groups.glass.forEach(m=>m.visible=false);U.reflOn.value=0;const tm=R.toneMapping;R.toneMapping=T.NoToneMapping;const dummy=new T.DataTexture(new Uint8Array([90,80,70,255]),1,1);dummy.needsUpdate=true;U.reflMap.value=dummy;
  const env=[[.6,3.4,1.5],[-13.2,-.2,1.9]].map(p=>pm.fromScene(scene,0,.05,300,{position:toW(...p)}).texture);R.toneMapping=tm;W.groups.glass.forEach(m=>m.visible=true);for(const m of W.mats)if(m.isMeshStandardMaterial){m.envMap=env[m.userData.zone];m.needsUpdate=true}scene.environment=env[0];
  life=createLife(scene,cam,L,U,{renderer:R,world:W,calm});
  pipe=createPipeline(R,scene,cam,{world:W,U,sun:W.sun,maxLit:L.maxLit,touch,dust:false,onQuality:n=>life.setQuality(n)});life.setQuality(pipe.quality);addEventListener('resize',size);size();frame(.016);lab.textContent='Walk in';bar.style.width='0';$('go').disabled=false;$('go').focus();
  const CAMS={wide:[[2.6,.6,1.62],-28,-3,.62],counter:[[-.2,3.4,1.6],4,-4,.75],lounge:[[-2.6,2.0,1.6],-112,-5,.62],garden:[[-10.6,.4,1.6],-72,-4,.6],table:[[.05,-.18,1.12],-8,-42,1],entrance:[[.8,4.6,1.62],28,-2,.62],lamps:[[-.6,-.2,1.5],8,22,.62],kitchen:[[-3.9,4.4,1.6],12,-3,.62]};
  const shoot=async(names=Object.keys(CAMS),w=1280,h=720,n=24)=>{pipe.setSize(w,h,1);for(const c of names){P.dbg=CAMS[c]||P.dbg;frame(0);for(let i=1;i<n;i++)frame(.016);const b=await new Promise(r=>cv.toBlob(r));await fetch('/save/'+c+'.png',{method:'POST',body:b})}P.dbg=null;size();return names.length};
  if(location.hostname==='localhost')Object.assign(window,{__g:{shoot,CAMS,U,P,L,W,R,pipe,scene,cam,frame,keys,life,A,H,setQ:n=>{pipe.setQuality(n);life.setQuality(n)},find,push:(x,y,r)=>push(L,x,y,r),get drink(){return drink},get inter(){return inter},order,use}});requestAnimationFrame(loop)
}catch(e){console.error(e);$('go').querySelector('span').textContent='Could not load the café';}})();
