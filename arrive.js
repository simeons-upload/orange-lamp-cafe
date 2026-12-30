// arrive.js: the first minute. Start screen (picture first, sun comes in as the files arrive), then one slow camera move that ends at the player's eyes.
//
//   const S=createStart()              S.at(p,sec)  progress 0..1, `sec` = how long the way there may take on screen; S.ready() shows the live room; S.fail()
//   const A=createArrival({P,cam,toW,calm,wide:()=>bool})
//   A.idle(dt)  camera on the start screen     A.go()  start the move     A.on  true while it runs     A.skip()  hand over to the player now
//   A.place(dt) camera during the move, exactly P.view at its end
//
// TO CHANGE THE MOVE: only the numbers in ROUTE and START. Plan metres (x right, y forward, z up), yaw in degrees clockwise from +y.
// After a change of ROUTE, light or furniture near the start: node tools/poster.mjs web   (makes web/start/*.webp again, so that picture and room match)
import * as T from 'three';
export const START={x:2.6,y:2.1,yaw:-28,pitch:-4};                       // where the player stands when the move ends
export const START_TALL={x:2.6,y:2.4,yaw:-28,pitch:-8};                  // the same on a phone held upright: nearer to the table with the cups, so the lower half is not bare floor
export const ROUTE={
  wide:{from:[-1.95,-.75,2.25],yaw:14,pitch:-4,via:[[-.75,-.28,2.2],[.6,.25,2.1],[1.7,.85,2],[2.28,1.38,1.86]],sec:7.6},   // from behind the big lamp, past the tree and the yellow lamps
  tall:{from:[-1.95,-.75,2.05],yaw:-2,pitch:6,via:[[-.75,-.28,2.05],[.6,.25,2.02],[1.7,.85,1.96],[2.28,1.38,1.84]],sec:7.6}}; // phones held upright: the lamp is above, the room below
const D=Math.PI/180,KEY='cafe-arrived',$=i=>document.getElementById(i);
const s3=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)},s5=t=>{t=Math.max(0,Math.min(1,t));return t*t*t*(t*(6*t-15)+10)};
// way covered over time: soft start, long even middle, long soft landing
const N=240,WAY=(()=>{const a=[0];for(let i=1;i<=N;i++){const t=(i-.5)/N;a.push(a[i-1]+s5(t/.34)*s5((1-t)/.52))}return a.map(v=>v/a[N])})(),way=t=>{t=Math.max(0,Math.min(1,t))*N;const i=Math.min(N-1,Math.floor(t));return WAY[i]+(WAY[i+1]-WAY[i])*(t-i)};
export const seen=()=>{try{return sessionStorage.getItem(KEY)==='1'}catch{return false}};

export function createArrival({P,cam,toW,calm=false,tall=()=>false}){
  const S=tall()?START_TALL:START,skipAll=calm||seen(),end=[S.x,S.y,P.stand0],yaw1=Math.PI/2-S.yaw*D;let R,curve,on=false,t=0,w=0,out=false,time=0,ox=0,oy=0,tx=0,ty=0,amp=0;
  const v=new T.Vector3(),q=new T.Quaternion(),q2=new T.Quaternion(),e=new T.Euler(0,0,0,'YXZ'),live=new T.Vector3();
  const set=()=>{const n=tall()?ROUTE.tall:ROUTE.wide;if(n===R)return;R=n;curve=new T.CatmullRomCurve3([R.from,...R.via,end].map(p=>toW(...p)),false,'centripetal');curve.arcLengthDivisions=300;curve.updateArcLengths()};
  if(!calm&&matchMedia('(hover:hover)').matches)addEventListener('pointermove',m=>{if(!on){tx=m.clientX/innerWidth*2-1;ty=m.clientY/innerHeight*2-1}},{passive:true});
  // the player's eyes; before the first step of the game they are not worked out yet
  const rest={x:S.x,y:S.y,z:P.stand0,yaw:yaw1,pitch:S.pitch*D,roll:0},eyes=()=>Math.hypot(P.view.x-P.x,P.view.y-P.y)<.6?P.view:rest;
  const pose=s=>{const E=eyes(); // s = 0 behind the lamp, 1 at the player's eyes
    curve.getPointAt(Math.min(1,s),v);live.copy(toW(E.x,E.y,E.z)).sub(toW(...end));v.addScaledVector(live,s);
    const y0=Math.PI/2-R.yaw*D,yaw=y0+(E.yaw-y0)*s,pit=R.pitch*D+(E.pitch-R.pitch*D)*s,k=1-s;
    v.x+=k*(ox*Math.sin(yaw)*.13+.012*amp*Math.sin(time*.31));v.z+=k*(ox*Math.cos(yaw)*.13);v.y+=k*(-oy*.05+.010*amp*Math.sin(time*.43)); // a few centimetres with the pointer, so the lamp stands free of the room
    cam.position.copy(v);cam.quaternion.setFromEuler(e.set(pit,yaw-Math.PI/2,E.roll*s))};
  return{get on(){return on},get t(){return t},get sec(){return R?.sec},end:[S.x,S.y,yaw1,S.pitch*D],
    idle(dt){set();time+=dt;if(skipAll){pose(1);return}amp=Math.min(1,amp+dt*.4);const k=1-Math.exp(-dt*2.2);ox+=((calm?0:tx)*amp-ox)*k;oy+=((calm?0:ty)*amp-oy)*k;pose(0)},
    /** camera at a point of the route, to draw everything once before the first visitor sees it */
    peek(s){set();pose(skipAll?1:s)},
    go(){set();try{sessionStorage.setItem(KEY,'1')}catch{}t=w=0;out=false;on=!skipAll;return on},
    skip(){if(on)out=true},stop(){on=false},
    place(dt){t+=dt/R.sec;const far=Math.hypot(P.x-S.x,P.y-S.y);if(far>.05)out=true;if(far>.9)t=1;pose(way(t)); // walking off ends it as well
      if(out){w+=dt/.55;const k=s5(w);v.copy(toW(P.view.x,P.view.y,P.view.z));cam.position.lerp(v,k);q2.setFromEuler(e.set(P.view.pitch,P.view.yaw-Math.PI/2,P.view.roll));cam.quaternion.slerp(q2,k);if(w>=1)on=false}
      if(t>=1)on=false;return on}}}

export function createStart(){
  const ray=$('ray'),inn=$('rayin'),bar=$('go').querySelector('i'),lab=$('go').querySelector('span'),box=$('start');let p=0,shown=0,raf=0,from=0,t0=0,ms=0;
  const text=()=>{const k=ms?Math.min(1,(performance.now()-t0)/ms):1;shown=from+(p-from)*k;lab.textContent=`Loading ${Math.min(99,Math.round(shown*100))}%`;raf=k<1?requestAnimationFrame(text):0};
  // the sweep runs on the compositor, so it stays smooth while the main thread builds the room
  const api={at(v,sec=.35){v=Math.max(p,Math.min(1,v));from=shown;p=v;t0=performance.now();ms=sec*1000;const tr=`transform ${sec}s linear`,x=(1-v)*160;for(const[el,s]of[[ray,`translate3d(${x}vw,0,0)`],[inn,`translate3d(${-x}vw,0,0)`],[bar,`scaleX(${v})`]])if(el){el.style.transition=tr;el.style.transform=s}if(!raf)text()},
    /** gives the browser a moment to draw before the next heavy step */
    async step(v,sec){api.at(v,sec);await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)))},
    async ready(){api.at(1,.5);await new Promise(r=>setTimeout(r,document.hidden?0:520));cancelAnimationFrame(raf);raf=0;lab.textContent='Walk in';document.body.classList.add('ready');if(box){box.classList.add('off');setTimeout(()=>box.remove(),1300)}},
    /** a second, named load (Ultra surfaces): its own real progress on the button, the room picture stays */
    say(name,v){cancelAnimationFrame(raf);raf=0;v=Math.max(0,Math.min(1,v));lab.textContent=`${name} ${Math.min(99,Math.round(v*100))}%`;if(bar){bar.style.transition='transform .25s linear';bar.style.transform=`scaleX(${v})`}},
    fail(){cancelAnimationFrame(raf);lab.textContent='Could not load the café'}};
  return api}
