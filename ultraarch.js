// ultraarch.js: dense building parts for graphics level 3 (Ultra): felt rings with sewn seams, spiral ducts, track lights, window seals, wooden battens of the counter, lamps. Files: ultra/arch.json + ultra/arch.bin
//   const a=createUltraArch({R,scene,cam,W,L,life}); a.set(q===3)   whenever the level changes. Returns a promise. Nothing is fetched below Ultra
// They stand where the normal ones stand. A chunk of level.json with `uk` draws only its first uk indices while they are shown. The normal parts stay until everything is ready, and for good if a file fails
import * as T from 'three';
import {detail} from './reflect.js';
import {MeshoptDecoder as D} from './lib/meshopt_decoder.module.js';
export function createUltraArch({R,scene,cam,W,L,life,base='ultra/arch'}){
  let want=false,busy=null,ms=null,mats=[];const stats={state:'off',tris:0,mb:0,ms:0},normal=Object.values(W.groups).filter(Array.isArray).flat().filter(m=>m.userData.uk!==undefined);
  const wait=()=>new Promise(r=>setTimeout(r,0)),swap=on=>{for(const m of normal)m.geometry.setDrawRange(0,on?m.userData.uk:Infinity);if(ms)for(const m of ms)m.visible=on};
  const free=s=>{swap(false);if(ms)for(const m of ms){scene.remove(m);const g=W.groups[m.userData.g],i=g.indexOf(m);if(i>=0)g.splice(i,1);m.geometry.dispose()}for(const m of mats){m.dispose();const i=W.mats.indexOf(m);if(i>=0)W.mats.splice(i,1)}W.forget?.(mats);ms=null;mats=[];stats.state=s||'off';stats.tris=0};
  // hanging lamps swing a little (life.js): a dense lamp takes the phase of the normal one in the same place
  function sway(list){const at=new Map(),C=.07,k=(x,z)=>Math.round(x/C)*4096+Math.round(z/C);
    for(const m of normal){const s=m.geometry.attributes.sway;if(!s)continue;const p=m.geometry.attributes.position.array,ix=m.geometry.index.array,a=s.array;for(let j=m.userData.uk;j<ix.length;j++){const i=ix[j];if(a[i*4+1]&&!a[i*4]){const q=k(p[i*3],p[i*3+2]),l=at.get(q);if(!l||p[i*3+1]<l[1])at.set(q,[a[i*4+2],p[i*3+1]])}}}
    if(!at.size||!life?.swayMaterial)return;
    for(const m of list){if(/^(ring|ringt|frame|ductb|rib|ribu|rubber|exit|led)$/.test(m.userData.m))continue;const p=m.geometry.attributes.position.array,n=p.length/3,a=new Uint8Array(n*4);let any=false; // every mesh of a swinging material needs the attribute, also where it stays zero
      for(let i=0;i<n;i++){const y=p[i*3+1];if(y<1.85||y>4)continue;let f=null;for(let dx=-1;dx<2&&!f;dx++)for(let dz=-1;dz<2;dz++){f=at.get(k(p[i*3]+dx*C,p[i*3+2]+dz*C));if(f)break}if(!f||y<f[1]-.05)continue;a[i*4+1]=255*(4-y)/4;a[i*4+2]=f[0];any=true}
      m.geometry.setAttribute('sway',new T.BufferAttribute(a,4,true));m.userData.sw=any}
    const on=new Set(list.filter(m=>m.userData.sw).map(m=>m.material));for(const q of on)life.swayMaterial(q)}
  async function load(){const t0=performance.now(),j=await fetch(base+'.json').then(r=>{if(!r.ok)throw Error(base+'.json '+r.status);return r.json()}),r=await fetch(base+'.bin');if(!r.ok)throw Error(base+'.bin '+r.status);
    const B=new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());await D.ready;if(!want)return;
    if(!normal.length)throw Error('the level has no uk marks');for(const c of j.chunks)if(!L.mats[c.m]){if(!j.mats?.[c.m])throw Error('no material '+c.m);L.mats[c.m]=j.mats[c.m]}
    const n=W.mats.length;ms=[];let t=performance.now();
    for(const c of j.chunks){const m=W.add({...c,k:'uv'},B);m.visible=false;ms.push(m);stats.tris+=c.ni/3;if(performance.now()-t>6){await wait();t=performance.now();if(!want)return}} // a few milliseconds at a time: the game keeps running
    mats=W.mats.slice(n);sway(ms);detail(mats,3);
    // compile and upload before the swap, so that nothing stops when they appear
    const g=new T.Scene();g.environment=scene.environment;for(const m of ms){const q=new T.Mesh(m.geometry,m.material);q.matrixAutoUpdate=false;q.frustumCulled=false;g.add(q)}
    const rt=new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType}),was=R.getRenderTarget();R.setRenderTarget(rt);const c=R.compileAsync(g,cam);R.setRenderTarget(was);await c;rt.dispose();stats.mb=B.length/1e6;stats.ms=Math.round(performance.now()-t0)}
  return{stats,get on(){return !!ms&&want},meshes:()=>ms,
    async set(v){want=!!v;if(busy)return busy;if(!want){if(ms)free();return}if(ms)return;
      return busy=(async()=>{stats.state='loading';stats.tris=0;try{await load();if(want){swap(true);stats.state='on'}else free()}catch(e){console.warn('Ultra building parts: '+e.message);free('failed')}finally{busy=null}})()}}}
