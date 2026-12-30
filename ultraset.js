// ultraset.js: dense models for graphics level 3 (Ultra): food, bottles, cups, espresso machine, plants, street. Files: ultra/set.json, ultra/set.bin, ultra/atlas*.webp
// They stand exactly where the normal ones stand. A chunk of level.json with `nk` draws only its first nk indices while Ultra is on: the rest is what the dense models replace.
//   const u=createUltraSet({R,scene,cam,W,L,life}); u.set(q===3)   call it whenever the level changes; the normal models stay until everything is ready, and stay for good if a file fails
import * as T from 'three';
import {loadExtra} from './world.js';
import {detail} from './reflect.js';
// the dense plants move with the draught like the normal ones: same phase and same foot height, read back from the nearest normal plant (life.js wrote them into `sway`)
function swayFrom(veg,cell=.2){const g=new Map();for(const m of veg){const s=m.geometry.attributes.sway,p=m.geometry.attributes.position;if(!s)continue;for(let i=0;i<p.count;i++){const a=s.array[i*4]/255;if(a<=.02||a>=1)continue;const k=Math.round(p.getX(i)/cell)+','+Math.round(p.getZ(i)/cell);if(!g.has(k))g.set(k,[p.getY(i)-2.3*Math.pow(a,2/3),s.array[i*4+2]])}}
  return m=>{const p=m.geometry.attributes.position,n=p.count,o=new Uint8Array(n*4),lf=/^atlasv/.test(m.userData.m)?255:0;for(let i=0;i<n;i++){const x=Math.round(p.getX(i)/cell),z=Math.round(p.getZ(i)/cell);let c=g.get(x+','+z);for(let r=1;!c&&r<4;r++)for(let a=-r;!c&&a<=r;a++)for(let b=-r;!c&&b<=r;b++)c=g.get((x+a)+','+(z+b));if(!c)continue;const h=Math.max(0,p.getY(i)-c[0])/2.3;o[i*4]=255*Math.min(1,Math.pow(h,1.5));o[i*4+2]=c[1];o[i*4+3]=lf*Math.min(1,h*4)}m.geometry.setAttribute('sway',new T.BufferAttribute(o,4,true))}}
export function createUltraSet({R,scene,cam,W,L,life,onReady}){
  let want=false,busy=null,ms=null,own=[],mats=[];const normal=['prop','veg','ph'].flatMap(g=>W.groups[g]).filter(m=>m.userData.nk!==undefined);
  const swap=on=>{for(const m of normal)on?m.geometry.setDrawRange(0,m.userData.nk):m.geometry.setDrawRange(0,Infinity);if(ms)for(const m of ms)m.visible=on};
  const free=()=>{swap(false);if(ms)for(const m of ms){scene.remove(m);m.geometry.dispose()}for(const m of mats){m.dispose();const i=W.mats.indexOf(m);if(i>=0)W.mats.splice(i,1)}for(const k of own){W.tex[k]?.dispose();delete W.tex[k]}W.forget?.(mats);ms=null;own=[];mats=[]};
  const wait=()=>new Promise(r=>setTimeout(r,0));
  async function load(){
    const x=await loadExtra('ultra/set',L,W.tex,W.maxAniso);own=x.own;const n=W.mats.length;ms=[];let t=performance.now(),sw=null;
    for(const c of x.chunks){const m=W.add(c,x.B);m.visible=false;ms.push(m);if(c.g==='veg'&&life?.swayMaterial){(sw??=swayFrom(W.groups.veg))(m);life.swayMaterial(m.material)}if(performance.now()-t>6){await wait();t=performance.now()}} // a few milliseconds at a time: the game keeps running
    mats=W.mats.slice(n);detail(mats,3);for(const k of own){R.initTexture(W.tex[k]);await wait()}
    // compile and upload before the swap, so that nothing stops when they appear
    const g=new T.Scene();g.environment=scene.environment;for(const m of ms){const q=new T.Mesh(m.geometry,m.material);q.matrixAutoUpdate=false;q.frustumCulled=false;g.add(q)}
    const rt=new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType}),was=R.getRenderTarget();R.setRenderTarget(rt);const c=R.compileAsync(g,cam);R.setRenderTarget(was);await c;rt.dispose()}
  const api={get on(){return !!ms&&want},get loading(){return !!busy},meshes:()=>ms,
    async set(v){want=!!v;if(busy)return busy;if(!want){if(ms)free();return}
      if(ms){swap(true);return}
      busy=(async()=>{try{await load();if(want){swap(true);onReady?.()}else free()}catch(e){console.warn('Ultra models',e);free()}finally{busy=null}})();return busy}};
  return api}
