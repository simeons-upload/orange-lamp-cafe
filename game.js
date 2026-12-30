import * as T from 'three';
import {load,build,probes,U} from './world.js';
import {createPipeline,guessQuality} from './post.js';import {createLight,LU,GLSL as LGLSL} from './light.js';
import {createHands} from './hands.js';import {createLife} from './life.js';import {createArrival,createStart} from './arrive.js';import {createPhoto} from './photo.js';import {loadPeople} from './people.js';import {createAudio} from './audio.js';import {Player,HeldCup,push} from './player.js';
const $=i=>document.getElementById(i),cv=$('c'),touch=matchMedia('(pointer:coarse)').matches;if(touch)document.body.classList.add('touch');
const R=new T.WebGLRenderer({canvas:cv,antialias:false,powerPreference:'high-performance'});/*glguard*/{const gl=R.getContext(),D=gl.deleteProgram.bind(gl);if(gl.getExtension('KHR_parallel_shader_compile'))gl.deleteProgram=p=>{let n=0;const f=()=>{if(!p||gl.isContextLost()||gl.getProgramParameter(p,37297)||++n>400)D(p);else setTimeout(f,25)};f()}}
const scene=new T.Scene(),cam=new T.PerspectiveCamera(66,1,.05,400);cam.rotation.order='YXZ';
// the frame pipeline (post.js) picks its quality from the graphics chip and holds 60 fps by itself
let pipe;const size=()=>{pipe.setSize(innerWidth,innerHeight,devicePixelRatio||1)};
// ------------------------------------------------ player
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,keys={};let P={zoom:1,zt:1},A=null,H=new HeldCup({calm}),life=null,people=null,L,W,run=false,drink=null,inter=null,time=0;
const DR=[['Flat white','#c98a55'],['Cappuccino','#ecd0a8'],['Espresso','#3a2a22'],['Hot cocoa','#8a3b2c']];
const toW=(x,y,z)=>new T.Vector3(x,z,-y); // plan metres -> three
let mute=false,arr=null,moved=false,photo=null; // arr = arrive.js: start screen camera and the opening move
// ------------------------------------------------ drink
let cupG,HD,take=null,leave=0,tap=null; // hands.js: mug, hand and sleeve; take = picking the cup up, leave = lowering the empty cup, tap = finger on the order screen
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
function makeCup(){HD=createHands(R,U,Math.min(8,R.capabilities.getMaxAnisotropy()));cupG=HD.cup;scene.add(HD.cup,HD.arm);HD.warm(cam,scene).catch(e=>console.warn('hands',e))}
const talkers=(p,L)=>{const o=[];for(const c of p.colliders||[]){const[x,y]=c;let t=o.find(q=>Math.hypot(q[0]-x,q[1]-y)<1.7);if(t){t[0]=(t[0]+x)/2;t[1]=(t[1]+y)/2;t.n++}else{t=[x,y,1.15];t.n=1;o.push(t)}}return o.filter(t=>t.n>1).slice(0,4)}; // tables with two or more guests
const near=(x,y,r)=>{const dx=P.x-x,dy=P.y-y,l=Math.hypot(dx,dy)||1,t=push(L,x+dx/l*Math.min(l,r),y+dy/l*Math.min(l,r),.22);return{x:t[0],y:t[1],d:Math.hypot(t[0]-x,t[1]-y)}}; // half a step closer, so that an arm reaches
const panel=()=>$('menu').classList.contains('on')||$('gfx').classList.contains('on');
const goal=t=>{$('goal').textContent=t};
function order(i){$('menu').classList.remove('on');drink={n:DR[i][0],s:'brew',t:5.5,left:4};HD.drink(i);HD.level(.078);leave=0;{const K=L.points.kiosk,g=near(K[0],K[1],.62);if(!P.seat&&HD.ok&&g.d<.95){const o=toW(P.x,P.y,P.view.z),d=toW(K[0],K[1],K[2]).sub(o).normalize(),h=new T.Raycaster(o,d,.05,2).intersectObjects(scene.children.filter(m=>m.isMesh&&m.userData.m==='screen'))[0];tap={t:0,g,at:h?h.point:null}}}goal(`Your ${drink.n.toLowerCase()} is on its way. Listen for the bell at the counter.`);A?.brew(5.5);life.brew(5.5);life.order(drink.n,false);people?.order?.();cv.focus();lock()}
DR.forEach(([n,c],i)=>{const b=document.createElement('button');b.innerHTML='<b></b><span></span>';b.firstChild.style.background=c;b.lastChild.textContent=n;b.onclick=()=>order(i);$('card').append(b)});
{const b=document.createElement('button');b.innerHTML='<b></b><span>Maybe later</span>';b.onclick=()=>{$('menu').classList.remove('on');lock()};$('card').append(b)}
const sip=()=>{if(drink?.s!=='hold'||H.sipping||P.busy)return;H.sip({lips:()=>{A?.sip();drink.left--;HD.level(HD.liquid.position.y-.015)},done:()=>{if(drink&&!drink.left){drink=null;leave=.001;life.setCup(null);life.order(null);A?.down();goal('Lovely. Order another at the screens, or keep exploring.')}}})};
function find(){ // what the player could use now
  const fx=Math.cos(P.yaw),fy=Math.sin(P.yaw),look=(x,y,r,d=.72)=>{const dx=x-P.x,dy=y-P.y,l=Math.hypot(dx,dy);return l<r&&(l<.35||(dx*fx+dy*fy)/l>d)?l:0},K=L.points.kiosk,U_=L.points.pickup;
  if(P.busy)return null;if(P.seat)return drink?.s==='hold'?{t:'Take a sip',f:sip}:{t:'Stand up',f:stand};
  if(!drink&&look(K[0],K[1],1.9))return{t:'Order a drink',f:()=>{document.exitPointerLock?.();$('menu').classList.add('on');$('card').querySelector('button').focus()}};
  if(drink?.s==='ready'&&look(U_[0],U_[1],1.9))return{t:`Take your ${drink.n.toLowerCase()}`,f:()=>{drink.s='hold';H.hide();const g=near(U_[0],U_[1],.5);if(HD.ok&&g.d<.72&&!calm){take={t:0,g,tilt:0,want:Math.min(0,-.66-P.pitch)};H.shown=1}else A?.cup();life.order(null);goal('Find a seat you like and sit down with your drink.')}};
  let b=null,bd=9;for(const s of L.seats){const l=look(s[0],s[1],1.45,.8);if(l&&l<bd){bd=l;b=s}}
  return b&&(moved||=Math.hypot(P.x-arr.end[0],P.y-arr.end[1])>.5)?{t:'Sit down',f:()=>sit(b)}:null}
function sit(s){P.sit(s);if(drink?.s==='hold')goal('Take your time. Press E to sip, walk to stand up.')}
const stand=()=>P.rise();
const use=()=>{if(run&&inter&&!panel()&&!photo.on)inter.f()};
// ------------------------------------------------ input
let locked=false,drag=null;const lock=()=>{if(touch)return;try{const p=cv.requestPointerLock?.({unadjustedMovement:true});p?.catch?.(e=>{if(e.name==='NotSupportedError')cv.requestPointerLock()})}catch{}};
document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===cv});
const turn=(dx,dy,k=.0021)=>photo?.on?photo.look(dx,dy,Math.min(k,.002)):P.look?.(dx,dy,k),wheel=k=>{if(photo?.on)photo.zoom(k);else P.zt=Math.max(.2,Math.min(1,P.zt*k))};
addEventListener('mousemove',e=>{if(!run||panel())return;if(locked)turn(e.movementX,e.movementY);else if(drag){turn(e.clientX-drag[0],e.clientY-drag[1],.004);drag=[e.clientX,e.clientY]}});
cv.addEventListener('mousedown',e=>{if(!run||touch)return;if(e.button===2){P.zt=.42;return}if(!locked){drag=[e.clientX,e.clientY];if(!photo?.on)lock()}});addEventListener('mouseup',e=>{drag=null;if(e.button===2)P.zt=1});cv.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('wheel',e=>{if(run)wheel(Math.exp(e.deltaY*.0012))},{passive:true});
addEventListener('keydown',e=>{if(!run)return;if(panel()){if(e.code==='Escape'||(e.code==='KeyG'&&$('gfx').classList.contains('on'))){$('menu').classList.remove('on');gfxShow(false)}return}if(e.code==='KeyG'){photo.close();gfxShow(true);return}if(e.code==='KeyP'&&!e.repeat){arr.stop();if(photo.on)photo.close();else{document.exitPointerLock?.();photo.open()}return}if(photo.on){keys[e.code]=1;if(/Arrow|Space/.test(e.code))e.preventDefault();if(e.code==='Escape')photo.close();if(e.code==='Enter'||e.code==='KeyE')photo.save();return}keys[e.code]=1;if(/Arrow|Space/.test(e.code))e.preventDefault();if(e.repeat)return;if(e.code==='KeyE')use();if(e.code==='KeyF')sip();if(e.code==='KeyM')$('snd').click()});
addEventListener('keyup',e=>{keys[e.code]=0});addEventListener('blur',()=>{for(const k in keys)keys[k]=0});
const tc={};let sx=0,sy=0,pinch=0;
cv.addEventListener('touchstart',e=>{for(const t of e.changedTouches)tc[t.identifier]={x:t.clientX,y:t.clientY,x0:t.clientX,y0:t.clientY,mv:t.clientX<innerWidth*.42&&t.clientY>innerHeight*.35&&!Object.values(tc).some(o=>o.mv)};pinch=0},{passive:true});
cv.addEventListener('touchmove',e=>{const looks=[];for(const t of e.changedTouches){const o=tc[t.identifier];if(!o)continue;if(o.mv){sx=Math.max(-1,Math.min(1,(t.clientX-o.x0)/46));sy=Math.max(-1,Math.min(1,(t.clientY-o.y0)/46));$('stick').firstElementChild.style.transform=`translate(${sx*36}px,${sy*36}px)`}else looks.push([t,o])}
  const all=Object.values(tc).filter(o=>!o.mv);if(all.length===2){for(const[t,o]of looks){o.x=t.clientX;o.y=t.clientY}const d=Math.hypot(all[0].x-all[1].x,all[0].y-all[1].y);if(pinch)wheel(pinch/d);pinch=d}else for(const[t,o]of looks){turn(t.clientX-o.x,t.clientY-o.y,.0048);o.x=t.clientX;o.y=t.clientY}},{passive:true});
const te=e=>{for(const t of e.changedTouches){if(tc[t.identifier]?.mv){sx=sy=0;$('stick').firstElementChild.style.transform=''}delete tc[t.identifier]}pinch=0};cv.addEventListener('touchend',te);cv.addEventListener('touchcancel',te);
$('act').onclick=use;$('snd').onclick=()=>{mute=!mute;$('snd').textContent=mute?'Sound off':'Sound on';A?.setMute(mute);cv.focus()};$('full').onclick=()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen())?.catch?.(()=>{});cv.focus()};
// graphics settings: Auto follows the graphics chip and may step down by itself; a chosen level stays
const GFX=[['Auto','Picks the best level your computer can hold'],['Low','For weak laptops and older phones'],['Medium','For a MacBook Air and most laptops'],['High','For a gaming computer'],['Ultra','Everything on. Needs a strong graphics card']];
let gfx=0,gfxAuto=1;try{gfx=Math.max(0,GFX.findIndex(g=>g[0]===localStorage.getItem('cafe-graphics')))}catch{}
// Ultra only: 2K-4K surfaces and relief (ultratex.js). Loaded when Ultra is chosen, freed when it is left; High stays on screen until everything is on the card
let uar=null;const ultraArch=()=>{const on=pipe.quality>2;return on||uar?(uar??=import('./ultraarch.js').then(m=>m.createUltraArch({R,scene,cam,W,L,life}))).then(u=>(u.set(pipe.quality>2))).catch(e=>{uar=null;console.warn('Ultra building parts: '+e.message)}):Promise.resolve()};
let use_=null;const ultraSet=()=>{const on=pipe.quality>2;return on||use_?(use_??=import('./ultraset.js').then(m=>m.createUltraSet({R,scene,cam,W,L,life}))).then(u=>u.set(pipe.quality>2)).catch(e=>{use_=null;console.warn('Ultra models: '+e.message)}):Promise.resolve()};
let utx=null,ultraAt=null;const ultraTex=()=>{ultraSet();ultraArch();people?.setQuality?.(pipe.quality);const on=pipe.quality>2;return on||utx?(utx??=import('./ultratex.js')).then(m=>m.set(pipe.quality>2,{R,scene,cam,W,L,at:v=>ultraAt?.(v)})).catch(e=>{utx=null;console.warn('Ultra surfaces: '+e.message)}):Promise.resolve()};
const ultraAll=()=>Promise.all([ultraSet(),ultraTex(),ultraArch(),people?.setQuality?.(pipe.quality),typeof dense==='undefined'?0:dense?.level(pipe.quality)]); // surfaces and dense furniture
function gfxApply(i){gfx=i;try{localStorage.setItem('cafe-graphics',GFX[i][0])}catch{}if(pipe){pipe.fixed=i>0;pipe.setQuality(i?i-1:gfxAuto);life.setQuality(pipe.quality);ultraTex();W.setQuality?.(pipe.quality)}gfxMark()}
function gfxMark(){[...$('gfxl').children].forEach((b,i)=>b.setAttribute('aria-checked',i===gfx))}
let gfxT=0;function gfxShow(on){const back=$('gfx').classList.contains('on')&&!on;$('gfx').classList.toggle('on',on);clearInterval(gfxT);if(on){for(const k in keys)keys[k]=0;document.exitPointerLock?.();gfxMark();$('gfxl').children[gfx].focus();
  let n=pipe?.stats.frames||0,t=performance.now();const say=()=>{const m=performance.now(),f=pipe?.stats.frames||0;$('gfxs').textContent=pipe?.stats.internal?`${Math.round((f-n)*1000/(m-t))} frames per second at ${pipe.stats.internal.join(' x ')}${gfx?'':', '+GFX[pipe.quality+1][0]+' level'}`:'';n=f;t=m};$('gfxs').textContent='Measuring speed';gfxT=setInterval(say,1000)}
  else if(back&&run){cv.focus();lock()}}
GFX.forEach(([n,d],i)=>{const b=document.createElement('button');b.setAttribute('role','radio');b.innerHTML='<b></b><span><strong></strong><small></small></span>';b.querySelector('strong').textContent=n;b.querySelector('small').textContent=d;b.onclick=()=>gfxApply(i);$('gfxl').append(b)});
$('gfxl').onkeydown=e=>{const k={ArrowDown:1,ArrowUp:-1}[e.key];if(!k)return;e.preventDefault();e.stopPropagation();const a=[...$('gfxl').children];a[(a.indexOf(document.activeElement)+k+a.length)%a.length].focus()};
$('gfxb').onclick=$('gfxi').onclick=()=>gfxShow(true);$('gfxd').onclick=()=>gfxShow(false);$('gfx').onclick=e=>{if(e.target===$('gfx'))gfxShow(false)};
$('go').onclick=()=>{A.start();run=true;$('intro').classList.add('off');P.place(...arr.end);if(!arr.go())arrived();cv.focus();lock()};
for(const n of['keydown','mousedown','touchstart'])addEventListener(n,e=>{if(run&&!e.repeat)arr.skip()},{passive:true}); // any key or tap ends the opening move
// ------------------------------------------------ frame
function move(dt){const I=P.input;I.f=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-sy;I.r=(keys.KeyD?1:0)-(keys.KeyA?1:0)+sx;I.run=!!(keys.ShiftLeft||keys.ShiftRight);I.turn=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0)}
function place(){
  if(P.dbg){const[p,y,t,f]=P.dbg;cam.position.copy(toW(...p));cam.rotation.set(t*Math.PI/180,-y*Math.PI/180,0);cam.fov=2*Math.atan(.5/(f*cam.aspect))*180/Math.PI;cam.updateProjectionMatrix();return}
  if(!run){arr.idle(step);return}
  if(photo.on){photo.update(step,keys,sx,sy);return}
  if(arr.on){if(!arr.place(step))arrived();return}
  const v=P.view;cam.position.copy(toW(v.x,v.y,v.z));cam.rotation.set(v.pitch,v.yaw-Math.PI/2,v.roll)}
const v1=new T.Vector3(),v2=new T.Vector3(),cq=new T.Quaternion(),c2=new T.Quaternion(),ce=new T.Euler(0,0,0,'YXZ'),cp0=new T.Vector3(),cvel=new T.Vector3(),ease=t=>{t=Math.max(0,Math.min(1,t));return t*t*t*(t*(6*t-15)+10)},TK=.72,TL=.66; // seconds until the grip is closed, seconds to lift
function glide(g,dt){const k=1-Math.exp(-dt*7);P.x+=(g.x-P.x)*k;P.y+=(g.y-P.y)*k}
function held(dt){ // cup in the hand: it follows the head, but looks at the floor or the ceiling leave it where an arm can be
  H.update(dt,P);const p=P.view.pitch,m=Math.max(-.55,Math.min(.45,p)),h=[...H.pos],hw=Math.tan(cam.fov*Math.PI/360)*cam.aspect*.43;h[0]*=Math.min(1,Math.max(.3,(hw-.105)/.172))*(1-H.k)+H.k;h[1]-=.34*ease((1-P.zoom)*2)+.30*ease(leave/.75);
  cq.setFromEuler(ce.set(m+(p-m)*H.k,P.view.yaw-Math.PI/2,P.view.roll));cupG.position.set(...h).applyQuaternion(cq).add(cam.position);
  cupG.quaternion.setFromEuler(ce.set(0,P.yaw-Math.PI/2,0)).multiply(cq.setFromEuler(ce.set(...H.rot)));HD.liquid.rotation.set(-Math.PI/2+H.liquid[0]-H.rot[0]*.55*(H.sipping?1:0),H.liquid[1],0)}
function hand(dt,mode,k,at,stand){HD.update(dt,{stand,cam,yaw:P.yaw,pitch:P.pitch,mode,k,at,sun:pipe?.sunShadow})}
function cup(dt){
  if(leave>0&&!drink){leave+=dt;if(leave>.8){leave=0;cupG.visible=false}else{held(dt);cupG.updateMatrixWorld();hand(dt,'hold');return}}
  if(tap&&(tap.t+=dt/.95)<1&&tap.at&&!P.seat){glide(tap.g,dt);hand(dt,'tap',tap.t,tap.at)}else{tap=null;if(drink?.s!=='hold')hand(dt,'none',0,null,drink?.s==='ready')}
  if(!drink||drink.s==='brew'){cupG.visible=false;if(drink&&(drink.t-=dt)<=0){drink.s='ready';A?.bell();life.order(drink.n,true);people?.ready?.();goal(`${drink.n} ready. Pick it up at the counter, next to the glass fridge.`)}return}
  cp0.copy(cupG.position);const p=L.points.pickup,p0=toW(p[0],p[1],p[2]);if(take&&Math.hypot(P.x-p[0],P.y-p[1])>1.5){take=null;H.hide()}
  if(drink.s==='ready'){cupG.position.copy(p0);cupG.quaternion.setFromEuler(ce.set(0,-.55,0));HD.liquid.rotation.set(-Math.PI/2,0,0);cvel.set(0,0,0)}
  else{held(dt);if(!drink){cupG.updateMatrixWorld();hand(dt,'hold');return} // the last sip has just ended
    if(take){const t0=take.t;take.t+=dt;const u=ease((take.t-TK)/TL),q=take.want*ease(take.t/.6)*(1-ease((take.t-TK)/TL));P.pitch+=q-take.tilt;take.tilt=q;if(take.t<TK+.1)glide(take.g,dt);if(t0<TK&&take.t>=TK)A?.cup();
      v2.copy(p0).lerp(cupG.position,u);v2.y+=.05*Math.sin(Math.PI*Math.min(1,u*1.4))*(u<.72?1:0);cupG.position.copy(v2);c2.setFromEuler(ce.set(0,-.55,0));cupG.quaternion.copy(c2.slerp(cupG.quaternion,u));if(take.t>TK+TL)take=null}
    if(cupG.visible&&dt>0)cvel.copy(cupG.position).sub(cp0).divideScalar(dt).clampLength(0,3)}
  cupG.visible=true;cupG.updateMatrixWorld();if(drink.s==='hold')take?hand(dt,'take',take.t,null,take.t<TK):hand(dt,'hold');life.setCup(v1.set(0,.09,0).applyMatrix4(cupG.matrixWorld),drink.left/4*(H.sipping?.5:1),cvel)}
let step=0;const arrived=()=>{$('hud').classList.add('on');goal('Order a warm drink at the screens near the entrance.')};
export function frame(dt){time+=dt;step=dt;if(run){if(panel()||photo.on)Object.assign(P.input,{f:0,r:0,turn:0});else move(dt);if((take&&take.t<TK)||(tap&&tap.t<.6))Object.assign(P.input,{f:0,r:0,turn:0});P.update(dt);A.update(dt,P.view)}P.zoom+=(P.zt-P.zoom)*Math.min(1,dt*9);const f=2*Math.atan(Math.tan((cam.aspect<1?78:62)*Math.PI/360)*(photo?.on?photo.fov:P.zoom))*180/Math.PI;if(Math.abs(f-cam.fov)>.001){cam.fov=f;cam.updateProjectionMatrix()}
  place();cam.updateMatrixWorld();cup(dt);U.sunV.value.copy(W.sun).transformDirection(cam.matrixWorldInverse);people?.update(dt,run?{x:P.view.x,y:P.view.y,eye:P.view.z}:{x:99,y:99,eye:1.6},cam);life.update(dt,run?{x:P.view.x,y:P.view.y,eye:P.view.z,yaw:P.yaw}:null);
  P.sk=(P.sk||0)+((P.seat?1:0)-(P.sk||0))*Math.min(1,dt*4);
  if(photo?.on){HD.arm.visible=false;if(drink?.s==='hold')cupG.visible=false}
  if(run){inter=arr.on||photo.on?null:find();$('act').classList.toggle('on',!!inter);$('dot').classList.toggle('hit',!!inter);if(inter){const t=(touch?'':'E  ')+inter.t;if($('act').textContent!==t)$('act').textContent=t}}
  pipe.render(dt,{zoom:photo?.on?1:P.zoom,seat:P.sk,held:(drink?.s==='hold'&&!(take&&take.t<TK))||leave?.62:0,cut:!!P.dbg&&!dt})}
function loop(now){requestAnimationFrame(loop);if(document.hidden){pipe.pause();return}const dt=pipe.tick(now);if(dt)frame(dt)}
(async()=>{const ST=createStart();try{
  const early=fetch('level.json').then(r=>r.json()).then(l=>loadPeople({renderer:R,level:l,light:{U:LU,GLSL:LGLSL},quality:touch?0:2}));early.catch(()=>{});
  const D=await load(p=>ST.at(p*.62),gfx?gfx-1:guessQuality(R.getContext(),touch));
  L=D.L;await ST.step(.64);W=build(scene,D,R.capabilities.getMaxAnisotropy(),gfx?gfx-1:guessQuality(R.getContext(),touch));W.groups.floor=W.groups.arch.filter(m=>m.userData.m==='floor');makeCup();
  {let t=performance.now(),i=0;const X=Object.values(D.tex);if(!touch)await Promise.all(Object.entries(D.tex).map(async([k,x])=>{if(k==='vol'||!(x.image instanceof HTMLImageElement)||!x.flipY)return;try{const b=await createImageBitmap(x.image,{imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'none'});x.userData.small=await createImageBitmap(b,{resizeWidth:128,resizeHeight:128,resizeQuality:'high',premultiplyAlpha:'none',colorSpaceConversion:'none'});x.image=b;x.flipY=false}catch{}})); // unpacked beside the main thread, so the start screen keeps moving
    for(const x of X){R.initTexture(x);i++;if(x.image instanceof ImageBitmap){const{width,height}=x.image;x.image.close();x.image={width,height,small:x.userData.small}}if(performance.now()-t>30){await ST.step(.64+.10*i/X.length,.12);t=performance.now()}}} // pictures to the graphics card in small portions
  P=Object.assign(new Player(L,{calm}),{zoom:1,zt:1});arr=createArrival({P,cam,toW,calm,tall:()=>cam.aspect<1});L.spawn=arr.end;P.place(...arr.end);A=createAudio({level:L});P.on={step:(f,v,s)=>A.step(f,v,s),sit:()=>A.sit(),stand:()=>A.stand()};
  // reflections for everything but the floor: one light probe per room
  const warm=async()=>{ // all shaders at once, on every core, before the first picture needs them (same kind of target as the probes and the main pass, so nothing is compiled twice)
    const t=new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType}),tm=R.toneMapping;R.toneMapping=T.NoToneMapping;R.setRenderTarget(t);await R.compileAsync(scene,cam);R.setRenderTarget(null);R.toneMapping=tm;t.dispose()}
  const Lt=createLight(R,W,L,D.tex,{quality:gfx?gfx-1:guessQuality(R.getContext(),touch)});Lt.addCaster(cupG);
  await ST.step(.76,1.2);await warm();await ST.step(.82,.5);
  scene.environment=probes(R,scene,W,[cupG]);
  // the people: their seats are taken, and nobody walks through them
  await ST.step(.87,.4);people=await early;scene.add(people.group);await ST.step(.90,.3);Lt.addCaster(people.casters);L.circles.push(...people.colliders);{const t=new Set(people.seats);L.seats=L.seats.filter((_,i)=>!t.has(i))}
  life=createLife(scene,cam,L,U,{renderer:R,world:W,calm});
  pipe=createPipeline(R,scene,cam,{trace:async()=>{const plain=new Map(W.mats.map(m=>[m,m.fragmentShader]));return(await import('./rt.js')).createRT(R,scene,{world:W,level:L,U,people,plain,settled:()=>typeof ultraAll==='function'?ultraAll():ultraTex()})},world:W,U,light:Lt,sun:W.sun,maxLit:L.maxLit,touch,dust:false,quality:gfx?gfx-1:undefined,onQuality:n=>{gfxAuto=n;life.setQuality(n);ultraTex();W.setQuality?.(n)}});gfxAuto=gfx?guessQuality(R.getContext(),touch):pipe.quality;pipe.fixed=gfx>0;life.setQuality(pipe.quality);ultraTex();addEventListener('resize',size);if(pipe.quality>2){ultraAt=v=>ST.say('Loading Ultra',v);ultraAt(0);await Promise.race([ultraAll(),new Promise(r=>setTimeout(r,60000))]);ultraAt=null}size();photo=createPhoto({cam,cv,P,toW,field:life.field,shot:()=>frame(.001),onClose:()=>{cv.focus();lock()}});$('phb').onclick=()=>{arr.stop();document.exitPointerLock?.();photo.open();cv.focus()};
  A.setCrowd(.42,talkers(people,L));// where the guests sit is where the talk comes from
  await ST.step(.96,1);await warm();await ST.step(.99,.6);frame(.016);{const id=arr.idle;for(const s of[.12,.28,.42,.56,.7,.85,1,0]){arr.idle=()=>arr.peek(s);frame(.001);await new Promise(r=>setTimeout(r,0))}arr.idle=id;pipe.cut()} // the whole way once behind the start picture: everything reaches the card before it is needed
  frame(.016);requestAnimationFrame(loop);await ST.ready();$('go').disabled=false;$('go').focus();A.prepare();
  const CAMS={wide:[[2.6,.6,1.62],-28,-3,.62],counter:[[-.2,3.4,1.6],4,-4,.75],lounge:[[-2.6,2.0,1.6],-112,-5,.62],garden:[[-10.6,.4,1.6],-72,-4,.6],table:[[.05,-.18,1.12],-8,-42,1],entrance:[[.8,4.6,1.62],28,-2,.62],lamps:[[-.6,-.2,1.5],8,22,.62],kitchen:[[-3.9,4.4,1.6],12,-3,.62]};
  const shoot=async(names=Object.keys(CAMS),w=1280,h=720,n=24)=>{pipe.setSize(w,h,1);for(const c of names){P.dbg=CAMS[c]||P.dbg;frame(0);for(let i=1;i<n;i++)frame(.016);const b=await new Promise(r=>cv.toBlob(r));await fetch('/save/'+c+'.png',{method:'POST',body:b})}P.dbg=null;size();return names.length};
  if(location.hostname==='localhost')Object.assign(window,{__g:{Lt,scene,shoot,CAMS,U,P,L,W,R,pipe,scene,cam,frame,keys,life,people,A,H,setQA:async n=>{__g.setQ(n);await ultraAll();return utx&&(await utx).state},setQ:n=>{pipe.setQuality(n);life.setQuality(n);ultraTex()},find,push:(x,y,r)=>push(L,x,y,r),HD,get take(){return take},get tap(){return tap},get drink(){return drink},get inter(){return inter},order,use,get arr(){return arr},get photo(){return photo}}})
}catch(e){console.error(e);ST.fail()}})();
