// Loads the baked café (cafe.bin geometry, light maps or per-vertex light, level.json) and shades it.
// One shader family for everything: 'lm' light map | 'v' vertex light | floor | glass | outside. Materials differ only by uniforms, so there are few program switches.
// HOW TO ADD A MATERIAL: put it in blender/mats.py. Keys the browser uses (all optional):
//   c colour  t colour texture  d packed surface data (<name>_d.webp from tools/scans.py: normal xy + roughness)  n,r separate normal/roughness (Poly Haven models)
//   s metres per tile baked into the UVs  w metres per tile wanted on screen, number or [across,along] (no rebake needed)
//   rough roughness, or a multiplier when d/r is there  m metal  k bump strength  e emission [r,g,b,strength]  glass opacity  alpha cut-out  two two-sided
//   g grain picture for close looks (g_wood, g_leather, g_felt, g_cement, g_plaster; made by tools/scans.py): mt metres per tile, micro its bump (1 = as measured), gt its colour, gr its gloss
//   micro fine grain bump 0..1  mt metres per grain tile  print finger prints  scuff scuffs, stains, dust  wear worn edges  (defaults below in DEF)
//   sheen cloth rim light  coat lacquer layer 0..1  brush brushed metal 0..1  leaf light through leaves  shade light through lamp cloth (1) or on its lining (2)  liq coloured liquid in glass
import * as T from 'three';
import {MeshoptDecoder as D} from './lib/meshopt_decoder.module.js';
import {SR,SSR_GLSL,detail} from './reflect.js';
const PI=Math.PI,sun=new T.Vector3(.599,.342,.724).normalize(); // direction to the sun: same as in the bake
// Reflection probes in plan metres: position, box min, box max, zone. Level.json may bring its own list as L.probes.
const PROBES=[[[.4,1.3,1.5],[-6.2,-2.4,0],[4.6,8.4,4],0],[[3.4,6.3,1.6],[-3.5,-.5,0],[5.8,12.4,4],0],[[-6,-.4,1.4],[-9.95,-2.85,0],[1.6,4.2,4],0],[[-3.6,5.2,1.5],[-6.3,-2.6,0],[4.6,10.2,4],0],[[.1,8,1.6],[-5.4,-1,0],[5.8,10.4,4],0],[[-13.2,.4,1.5],[-16.6,-2.3,0],[-10,4.4,4],1]];
const NP=PROBES.length,MIPS=7,PSZ=512,V3=(n,f)=>Array.from({length:n},(_,i)=>f(i)),v3=a=>new T.Vector3(a[0],a[2],-a[1]);
export const U={reflMap:{value:null},reflMat:{value:new T.Matrix4()},reflOn:{value:0},sunV:{value:new T.Vector3()},texel:{value:new T.Vector2()},polish:{value:.32},floorF:{value:.14},frame:{value:0},uGl:{value:new T.Vector4(1.1,.62,1.7,.13)},sunW:{value:sun},
  uPr:{value:null},uPp:{value:V3(NP,()=>new T.Vector3())},uPa:{value:V3(NP,()=>new T.Vector3())},uPb:{value:V3(NP,()=>new T.Vector3())},uPs:{value:V3(NP,()=>new T.Vector4(.6,0,0,0))},uOn:{value:0},dbg:{value:0},...SR};
const LO=typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches,half=i=>{const c=document.createElement('canvas');c.width=i.width>>1;c.height=i.height>>1;c.getContext('2d').drawImage(i,0,0,c.width,c.height);return c}; // phones and tablets: 2048 pictures at half size
const DEF={gt:1,gr:1,micro:.25,mt:.12,print:0,scuff:.12,wear:0,sheen:0,coat:0,brush:0,leaf:0,shade:0,liq:0,k:1};
// ---------------------------------------------------------------- surface data -> texture with its own mip levels; bumps that shrink below a pixel become roughness
function pack(jobs){ // runs in a worker. jobs: [{blob,ch}] ; 'stack' = grey squares on top of each other
  const get=async b=>{const i=await createImageBitmap(b,{colorSpaceConversion:'none',premultiplyAlpha:'none'}),k=jobs.lo&&i.width>1024?2:1,c=new OffscreenCanvas(i.width/k,i.height/k),g=c.getContext('2d',{willReadFrequently:true});g.drawImage(i,0,0,c.width,c.height);return g.getImageData(0,0,c.width,c.height)};
  return(async()=>{const im=await Promise.all(jobs.b.map(get)),st=jobs.stack,w=im[0].width,h=st?im[0].height/st:im[0].height,n=w*h,A=im[0].data,B=im[1]?.data,bw=im[1]?.width||0,bh=im[1]?.height||0;
    let x=new Float32Array(n),y=new Float32Array(n),z=new Float32Array(n),r=new Float32Array(n),a=new Float32Array(n);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){const o=(h-1-j)*w+i,s=(j*w+i)*4;let X,Y,Q,E=255; // rows are turned over: v points up
      if(st){X=A[s];Y=A[s+n*4];Q=A[s+n*8];if(st>3)E=A[s+n*12]}else{X=A[s];Y=A[s+1];Q=B?B[(((j*bh/h)|0)*bw+((i*bw/w)|0))*4+1]:255}
      X=X/127.5-1;Y=Y/127.5-1;const zz=Math.sqrt(Math.max(.05,1-X*X-Y*Y));x[o]=X;y[o]=Y;z[o]=zz;r[o]=st>3?Q/255:(Q/255)**4;a[o]=E/255}
    const out=[];let W=w,H=h;for(;;){const m=W*H,d=new Uint8Array(m*4);
      for(let i=0;i<m;i++){const l=Math.sqrt(x[i]*x[i]+y[i]*y[i]+z[i]*z[i])||1;d[i*4]=x[i]/l*127.5+128;d[i*4+1]=y[i]/l*127.5+128;d[i*4+2]=st>3?r[i]*255+.5:Math.sqrt(Math.sqrt(Math.min(1,r[i]+2*Math.max(0,1-l))))*255+.5;d[i*4+3]=a[i]*255+.5}
      out.push({data:d,width:W,height:H});if(W===1&&H===1)break;const w2=Math.max(1,W>>1),h2=Math.max(1,H>>1),k=w2*h2,q=[x,y,z,r,a].map(s=>{const t=new Float32Array(k);for(let j=0;j<h2;j++)for(let i=0;i<w2;i++){const p=j*(H>1?2:1)*W+i*(W>1?2:1),e=W>1?1:0,f=H>1?W:0;t[j*w2+i]=(s[p]+s[p+e]+s[p+f]+s[p+e+f])*.25}return t});[x,y,z,r,a]=q;W=w2;H=h2}
    return out})()}
let pool=null;const packer=j=>{if(pool===null)try{const u=URL.createObjectURL(new Blob([`const pack=${pack};onmessage=async e=>{try{const o=await pack(e.data.j);postMessage({i:e.data.i,o},o.map(m=>m.data.buffer))}catch(x){postMessage({i:e.data.i,x:String(x)})}}`],{type:'text/javascript'}));
    pool={n:0,w:V3(Math.min(4,Math.max(1,(navigator.hardwareConcurrency||4)-2)),()=>{const w=new Worker(u);w.q={};w.onmessage=e=>{const{i,o,x}=e.data;x?w.q[i][1](x):w.q[i][0](o);delete w.q[i]};w.onerror=e=>{for(const i in w.q)w.q[i][1](e.message)};return w})}}catch{pool=0}
  if(!pool)return pack(j);const w=pool.w[pool.n++%pool.w.length],i=pool.n;return new Promise((a,b)=>{w.q[i]=[a,b];w.postMessage({i,j})}).catch(()=>pack(j))};
const surf=async(names,stack)=>{const b=await Promise.all(names.map(async n=>(await fetch('tex/'+n+'.webp')).blob())),m=await packer({b,stack,lo:LO}),t=new T.DataTexture(m[0].data,m[0].width,m[0].height,T.RGBAFormat);t.mipmaps=m;t.generateMipmaps=false;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.wrapS=t.wrapT=T.RepeatWrapping;t.needsUpdate=true;t.onUpdate=()=>{t.mipmaps=t.mipmaps.map(q=>({data:null,width:q.width,height:q.height}))};return t};
const dkey=d=>d.d?d.d+'_d':d.n?d.n+'+'+(d.r||''):null;
export async function load(progress){
  const L=await(await fetch('level.json')).json(),names=new Set(['sky']),data=new Map([['detail',()=>surf(['detail'],4)]]);
  for(const c of L.chunks){const d=L.mats[c.m];if(d.t)names.add(d.t);if(d.g&&!data.has(d.g))data.set(d.g,()=>surf([d.g],4));const k=dkey(d);if(k&&!data.has(k))data.set(k,()=>d.d?surf([k],3):surf([d.n,d.r].filter(Boolean),0))}
  for(const k in L.lm)names.add('lm_'+k);
  let done=0;const total=names.size+data.size+4,tick=n=>progress((done+=n)/total),tex={};
  const bin=(async()=>{const r=await fetch('cafe.bin'),rd=r.body.getReader(),parts=[];let n=0,p=0;for(;;){const{value,done:e}=await rd.read();if(e)break;parts.push(value);n+=value.length;const q=Math.min(4,n/1.2e6);tick(q-p);p=q}
    let blob=new Blob(parts);const h=new Uint8Array(await blob.slice(0,2).arrayBuffer());
    if(h[0]===0x1f&&h[1]===0x8b)return new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());return new Uint8Array(await blob.arrayBuffer())})();
  const tl=new T.TextureLoader();
  await Promise.all([...[...names].map(async n=>{const t=await tl.loadAsync('tex/'+n+'.webp');t.flipY=true;t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;if(LO&&t.image.width>1024&&!/^(lm_|sky)/.test(n))t.image=half(t.image);tex[n]=t;tick(1)}),...[...data].map(async([k,f])=>{tex[k]=await f();tick(1)})]);
  if(pool)pool.w.forEach(w=>w.terminate());pool=null;
  const B=await bin;await D.ready;return{L,tex,B};
}
// ---------------------------------------------------------------- shaders
const VS=`varying vec3 vP,vN;varying vec2 vU;
#ifdef LM
attribute vec2 uv1;varying vec2 vL;
#elif defined(VL)
attribute vec3 lit;varying vec3 vL;
#endif
#ifdef FLOOR
uniform mat4 reflMat;varying vec4 vR;
#endif
void main(){
#include <begin_vertex>
  vec4 p=vec4(transformed,1.);vec3 n=normal; // life.js adds its sway after begin_vertex: keep that line and never name a uniform uT or uSway here
#ifdef USE_INSTANCING
  p=instanceMatrix*p;n=mat3(instanceMatrix)*n;
#endif
  p=modelMatrix*p;vP=p.xyz;vN=mat3(modelMatrix)*n;vU=uv;
#ifdef LM
  vL=uv1;
#elif defined(VL)
  vL=lit*lit;
#endif
#ifdef FLOOR
  vR=reflMat*p;
#endif
  gl_Position=projectionMatrix*viewMatrix*p;}`;
const OCT=`vec2 oct(vec3 d){d/=abs(d.x)+abs(d.y)+abs(d.z);vec2 o=d.xz;if(d.y<0.)o=(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);return o*.5+.5;}
vec3 unoct(vec2 o){o=o*2.-1.;vec3 d=vec3(o.x,1.-abs(o.x)-abs(o.y),o.y);if(d.y<0.)d.xz=(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);return d;}
`;
const FS=OCT+`varying vec3 vP,vN;varying vec2 vU;
uniform sampler2D tC,tD,tM,tG;uniform vec2 uG;uniform vec3 uC,uE;uniform vec4 uP,uD,uF,uTr;uniform vec2 uU;uniform vec3 uK;uniform vec3 sunW;uniform vec4 uGl;
uniform highp sampler2DArray uPr;uniform vec3 uPp[${NP}],uPa[${NP}],uPb[${NP}];uniform vec4 uPs[${NP}];uniform ivec2 uZ;uniform float uOn;
#ifdef LM
uniform sampler2D tL;uniform float uL;varying vec2 vL;
#elif defined(VL)
uniform float uL;varying vec3 vL;
#endif
#ifdef FLOOR
uniform sampler2D reflMap;uniform float reflOn,polish,frame,floorF;varying vec4 vR;
#endif
#ifdef SSR
`+SSR_GLSL+`#endif
// box-projected reflection: the ray is followed to the wall of the probe's room, so reflections sit where they belong
vec3 probe(int i,vec3 R,float r){vec3 p=clamp(vP,uPa[i]+.01,uPb[i]-.01),q=1./(R+vec3(equal(R,vec3(0.)))*1e-5),m=max((uPb[i]-p)*q,(uPa[i]-p)*q);float t=min(m.x,min(m.y,m.z));vec3 d=p+R*t-uPp[i];
  r*=mix(1.,clamp(t/length(d),.4,1.),1.-r);float l=min(r*(1.2-.2*r)*6.,6.),s=exp2(9.-l);return textureLod(uPr,vec3((oct(d)*(s-1.)+.5)/s,float(i)),l).rgb;}
vec3 probe2(ivec2 id,float w1,vec3 R,float r){vec3 c=probe(id.x,R,r);return w1>.02?mix(c,probe(id.y,R,r),w1):c;}
float ggx(vec3 N,vec3 V,vec3 L,float a){vec3 H=normalize(V+L);float nh=max(dot(N,H),0.),nl=max(dot(N,L),0.),nv=max(dot(N,V),.01),a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI_*d*d)*.25/(mix(nl*nv*2.,nl+nv,a)*.5+1e-4)*nl;}
void main(){
  vec3 E=cameraPosition-vP,V=normalize(E),G=normalize(vN);bool bk=!gl_FrontFacing;if(bk)G=-G;
  vec2 u=vU*uU,um=vU*uK.x;
  vec4 c=texture2D(tC,u);
#ifdef CUT
  if(c.a<.45)discard;
#endif
  // tangent frame from the picture coordinates
  vec3 px=dFdx(vP),py=dFdy(vP),gx=dFdx(vN),gy=dFdy(vN);vec2 ux=dFdx(vU),uy=dFdy(vU);vec3 q1=cross(py,G),q0=cross(G,px),Tn=q1*ux.x+q0*uy.x,Bn=q1*ux.y+q0*uy.y;float dt=max(dot(Tn,Tn),dot(Bn,Bn)),iv=dt>0.?inversesqrt(dt):0.;Tn*=iv;Bn*=iv;
  vec3 s=texture2D(tD,u).rgb;vec4 mi=texture2D(tG,um*uD.y),ma=texture2D(tM,um*uD.z+vec2(.37,.11)); // grain close by; finger prints and scuffs at a larger scale
  vec2 b=(s.xy-.50196)*2.*uP.z+(mi.xy-.50196)*2.*uD.x;vec3 N=normalize(G+Tn*b.x+Bn*b.y);
  float nv=max(dot(N,V),.02),pr=ma.b*uD.w,sc=ma.a*uF.x*(.6+.8*max(G.y,0.));
  vec3 al=c.rgb*uC*mix(1.,mi.b*2.,uG.x);float ro=s.b*uP.x+(mi.b-.35)*uP.w+(mi.a-.5)*uG.y,me=uP.y;
  float cv=sqrt((dot(gx,gx)+dot(gy,gy))/max(dot(px,px)+dot(py,py),1e-9)); // curvature: bevelled edges are worn
  float we=uF.y*smoothstep(70.,190.,cv)*smoothstep(.0035,.0006,length(px)+length(py))*(.35+.9*ma.a+.3*mi.b);
  al=mix(al,min(vec3(.36,.325,.28),al*1.7+.02),min(sc*.75,1.)*(1.-me));al=mix(al,al*1.7+.035,clamp(we,0.,1.));
  ro=clamp(ro+pr*.30+sc*.35+we*.15,.045,1.);
#ifdef FLOOR
  // satin sealed concrete: trowel clouds of 1-2 m decide how glossy it is and shade the colour a little
  float cl=smoothstep(.12,.62,texture2D(tM,vP.xz*.21).a*.6+texture2D(tM,vP.zx*.083+.31).a*.55);
  ro=clamp(mix(.24,.46,cl)*(polish/.32)+(s.b*uP.x-.5)*.16+sc*.09,.12,1.);al*=mix(.93,.76,cl);
#endif
  // bumps and curves smaller than a pixel become roughness, so highlights never sparkle
  float va=min(.35*(dot(gx,gx)+dot(gy,gy)),.2),a=sqrt(min(ro*ro*ro*ro+va,1.));ro=sqrt(a);
  // reflection probes: the two that matter most here, faded so that a change of pair is never visible
  vec3 w=vec3(1e-4,0.,0.);ivec2 id=uZ.xx;for(int i=uZ.x;i<uZ.y;i++){vec3 d=(vP-uPp[i])*vec3(1.,.5,1.);float k=1./(dot(d,d)+.6);if(k>w.x){w=vec3(k,w.xy);id=ivec2(i,id.x);}else if(k>w.y){w=vec3(w.x,k,w.y);id.y=i;}else if(k>w.z)w.z=k;}
  float w0=w.x-w.z+1e-5,w1=max(w.y-w.z,0.);w1/=w0+w1;w0=1.-w1;vec4 sh=uPs[id.x]*w0+uPs[id.y]*w1;
  // baked light
#ifdef LM
  vec3 B=texture2D(tL,vL).rgb*uL;
#elif defined(VL)
  vec3 B=vL*uL;
#elif defined(OUTSIDE)
  vec3 B=vec3(.70,.75,.86)+vec3(1.15,.96,.76)*max(dot(N,sunW),0.)/.342;
#else
  vec3 B=vec3(sh.x+dot(sh.yzw,G));
#endif
  float lu=dot(B,vec3(.3,.59,.11)),sm=smoothstep(.8,1.55,lu),am=max(sh.x+dot(sh.yzw,G),.05);
#ifndef OUTSIDE
  { // the bake knows only the flat surface: bend its light by the bumps, using where light comes from (window side, sun)
    float ra=clamp((sh.x+dot(sh.yzw,N))/am,.4,1.8),rs=clamp((max(dot(N,sunW),0.)+.12)/(max(dot(G,sunW),0.)+.12),.2,2.2);B*=mix(ra,rs,sm);}
#endif
  vec3 F0=mix(vec3(.04),al,me),df=al*(1.-me);
#ifdef FLOOR
  F0=vec3(floorF); // sealed concrete: a coat of resin on top
#endif
  vec3 col=vec3(0.);
#ifndef GLASS
  // leaves: light that falls on one side shows, yellower, on the other
  if(uTr.x>0.){vec3 th=al*vec3(1.35,1.45,.45)*uTr.x;float bl=max(sh.x-dot(sh.yzw,N),0.)/am;df=bk?mix(df,th,.65):df;col+=B*th*(bk?0.:.30*bl)*(1.-sm);col+=al*vec3(1.5,1.6,.35)*uTr.x*pow(max(dot(-V,sunW),0.),3.)*lu*.5;}
  if(uTr.z>0.){ // bottle: clear glass skin, coloured drink inside; thin at the rim, deep in the middle
    vec3 Rf=refract(-V,N,.74),bg=probe(id.x,Rf,.22);float th=dot(N,V);vec3 tint=pow(max(uC,vec3(.004)),vec3(.6+1.*th));df=uC*uC*.25;vec3 gl=bg*tint*(.55+.45*min(lu/am,1.4));col+=mix(gl,vec3(lu*.5)+bg*.35,smoothstep(.10,.0,th)*.25)*uTr.z;}
#endif
  // specular occlusion: light in the bake against light in the room
  float o=clamp(lu/am,0.,1.),so=clamp(pow(nv+o,exp2(-16.*a-1.))-1.+o,0.,1.);so=mix(1.,so,uOn);
  vec3 N2=N,R;if(uTr.w>0.){vec3 t=normalize(cross(Bn,V)),an=normalize(cross(t,Bn));N2=normalize(mix(N,an,uTr.w*.55));} // brushed metal stretches reflections across the grain
  R=reflect(-V,N2);R=normalize(mix(R,N2,a*a*.6));float hz=clamp(1.+1.3*dot(R,G),0.,1.);hz*=hz;
  vec4 e4=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);vec2 ab=vec2(-1.04,1.04)*(min(e4.x*e4.x,exp2(-9.28*nv))*e4.x+e4.y)+e4.zw;vec3 Fr=F0*ab.x+ab.y;
  vec3 en=vec3(sh.x);if(uOn>0.){en=probe2(id,w1,R,ro);
#ifdef HQ
    if(uTr.w>0.){vec3 q=Tn*.16*uTr.w,r1=reflect(-V,normalize(N2+q)),r2=reflect(-V,normalize(N2-q));en=en*.4+.3*(probe2(id,w1,r1,ro)+probe2(id,w1,r2,ro));} // brushed metal: light is drawn out into streaks across the grain
#endif
   }
#ifdef SSR
  // what stands on or next to this surface, from last frame's picture (reflect.js); the probes fill the rest
  vec4 ss=vec4(0.);bool lac=uF.w>0.;vec3 Nc=lac?normalize(G+(N-G)*.35):N2;float rc=.16+pr*.35+sc*.4,kb=1.-smoothstep(.42,.62,ro);
  // only where it can be seen: metal, lacquer, tops that things stand on, and anything at a flat angle; never far away
  float vis=max(max(Fr.r,Fr.g),lac?(.04+.96*pow(1.-max(dot(Nc,V),0.),5.))*uF.w:0.)*(G.y>.7?2.2:1.)*smoothstep(11.,8.,length(E));
  if((lac||kb>0.)&&vis>uSrT){ss=srGather(vP,Nc,V,G,lac?rc:ro)*smoothstep(uSrT,uSrT*1.5,vis);en=en*(1.-ss.a*kb)+ss.rgb*kb;so=mix(so,1.,ss.a*kb);hz=mix(hz,1.,ss.a*kb);}
#endif
#ifdef FLOOR
  { // mirror picture of the room (post.js): sharp where things touch the floor, softer with their height (alpha of reflMap)
    // two groups of samples: a narrow one that keeps legs and feet crisp where they touch, a wide one for everything high up. Each sample knows its height, so a thin leg is not lost in the wall behind it
    float vd=length(E),sn=max(dot(V,G),.06),an=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*frame,vec2(.06711056,.00583715))));vec2 ru=vR.xy/vR.w+N.xz*.012,rs=vec2(textureSize(reflMap,0)),sq=vec2(rs.y/rs.x,1.8);
    float c0=ro*ro*.62*(.16/sn)/(vd+.16/sn)+.0009,h1=clamp(textureLod(reflMap,ru,3.).a,.5,3.2)/sn,c1=ro*ro*.62*h1/(vd+h1)+.0015,ld=clamp(log2(c1*rs.y*.5),0.,5.);vec3 a0=vec3(0.),a1=vec3(0.);float k0=0.,k1=1e-4;
#ifdef HQ
    const int NA=5,NB=6;
#else
    const int NA=3,NB=4;
#endif
    for(int i=0;i<NA;i++){float q=an+float(i)*2.39996;vec4 t=textureLod(reflMap,ru+vec2(cos(q),sin(q))*sq*sqrt((float(i)+.3)/float(NA))*c0,0.);float n=1.-smoothstep(.12,.75,t.a);a0+=min(t.rgb,vec3(6.))*n;k0+=n;}
    for(int i=0;i<NB;i++){float q=an*1.7+float(i)*2.39996;vec4 t=textureLod(reflMap,ru+vec2(cos(q),sin(q))*sq*sqrt((float(i)+.5)/float(NB))*c1,ld);float n=smoothstep(.05,.7,t.a)+.02;a1+=min(t.rgb,vec3(6.))*n;k1+=n;}
    vec3 rc=mix(a1/k1,a0/max(k0,1e-4),k0/float(NA));
    float near=k0/float(NA),fk=(floorF+(.8-floorF)*pow(1.-nv,3.5)+.07*near)*mix(1.15,.62,smoothstep(.2,.5,ro)); // resin over trowelled concrete; what the seal reflects no longer reaches the concrete, so dark legs darken it
    Fr=mix(Fr,vec3(fk),reflOn);en=mix(en,rc,reflOn);so=mix(so,max(so,.85),reflOn);df*=1.-Fr.g;}
#endif
  vec3 sp=en*Fr*so*hz;
  float sg=sm*ggx(N,V,sunW,max(a,.03));vec3 sl=vec3(11.,9.1,6.8)*(F0+(1.-F0)*.04)*sg;sl/=1.+max(sl.r,sl.g)*.18;sp+=sl;
  if(uF.w>0.){float fc=(.04+.96*pow(1.-max(dot(normalize(G+(N-G)*.35),V),0.),5.))*uF.w;
#ifndef SSR
    vec3 Nc=normalize(G+(N-G)*.35);float rc=.16+pr*.35+sc*.4;
#endif
    vec3 Rc=reflect(-V,Nc);vec3 cc=vec3(sh.x);if(uOn>0.)cc=probe2(id,w1,Rc,rc);
#ifdef SSR
    cc=cc*so*(1.-ss.a)+ss.rgb;
#endif
   
    float cg=sm*ggx(Nc,V,sunW,rc*rc);
#ifndef SSR
    cc*=so;
#endif
    sp=sp*(1.-fc)+cc*fc+vec3(11.,9.1,6.8)*.04*uF.w*cg/(1.+cg*.1);df*=1.-fc;} // lacquer
  if(uF.z>0.)col+=B*(al*.7+.05)*uF.z*pow(1.-nv,3.5); // cloth fibres catch light at the edge
  col+=B*df+sp;
#ifdef GLASS
  float th=min(1./max(abs(dot(G,V)),.12),6.),fg=.045+.955*pow(1.-nv,5.);
#ifdef PANE
  fg=1.-pow(1.-fg,2.6); // double glazing: four faces, most of them count
#ifdef HQ
  en=en*.58+.42*probe2(id,w1,reflect(-V,normalize(N+vec3(.007,.030,.007))),ro); // the second pane is never quite parallel: a faint copy beside every reflection
#endif
  en*=1.+uGl.x*smoothstep(1.2,4.5,max(en.r,en.g)); // lamps are clipped in the probe: give their mirror images back the strength of a bulb
#endif
  float hzg=pr*.10+sc*.10;
#ifdef PANE
  // nothing added on top of snow can be seen, so the pane mostly takes light away: a little absorption, mist at the cold bottom edge with runs in it, smears at hand height that show against the light
  float tow=pow(max(dot(-V,sunW),0.),4.),hand=smoothstep(.75,1.05,vP.y)*smoothstep(1.75,1.35,vP.y),run=texture2D(tM,vec2((vP.x+vP.z)*2.3,vP.y*.06)).a;
  float mist=smoothstep(.62,.12,vP.y+(ma.a-.5)*.30+(run-.5)*.35),smr=(ma.a*.05+hand*smoothstep(.45,.8,ma.b)*.16)*(.35+1.6*tow);
  hzg=clamp(mist*uGl.y+smr,0.,.8);
  vec3 gc=en*fg+sl+vec3(.92,.97,1.05)*uGl.z*hzg;float ga=clamp(uGl.w+fg*.5+hzg,0.,1.);gc+=vec3(.02,.05,.035)*uGl.w*uGl.z;
#else
  vec3 gc=en*fg+sl+B*hzg*.8;float ga=clamp(uK.y*(.35+.65*th*.5)+fg+hzg,0.,1.);
#endif
  gl_FragColor=vec4(gc+uC*B*uK.y*.25,ga);
#else
  vec3 em=uE;
  if(uK.z>1.5){float hh=vU.y*uTr.y,dz=.205-hh,rr=.30-hh,k=G.y<-.7?.00125/pow(rr*rr+.0075,1.5):.05/pow(.1+dz*dz,1.5);em*=min(k,2.6)*dot(c.rgb,vec3(.442));} // lamp lining: lit by the bulbs, by distance
  else if(uK.z>0.){ // lamp cloth: three bulbs behind it. Brightest where you look towards them, darker at the top and bottom, the weave shows
    float hh=vU.y*uTr.y;vec3 L=-G*.37+vec3(0.,.235-hh,0.);float d2=dot(L,L),f=pow(max(dot(-V,L)*inversesqrt(d2),0.),5.);float wv=dot(c.rgb,vec3(.333))/.754;em*=.137/d2*(.5+1.5*f)*wv*wv*uK.z*mix(.55,1.,smoothstep(0.,.02,hh)*smoothstep(.444,.424,hh));}
  gl_FragColor=vec4(col+em,1.);
#endif
}`.replaceAll('PI_','3.14159265');
export function build(scene,{L,tex,B},maxAniso,quality=1){
  const mats={},groups={arch:[],furn:[],prop:[],veg:[],ph:[],out:[],glass:[]},one=(r,g,b)=>{const t=new T.DataTexture(new Uint8Array([r,g,b,255]),1,1);t.needsUpdate=true;return t},white=one(255,255,255),plain=one(128,128,255);
  for(const n in tex)tex[n].anisotropy=Math.min(maxAniso,8);tex.detail.anisotropy=2;
  for(const k in L.lm){const t=tex['lm_'+k];t.wrapS=t.wrapT=T.ClampToEdgeWrapping;t.anisotropy=2;t.generateMipmaps=false;t.minFilter=T.LinearFilter}
  (L.probes||PROBES).slice(0,NP).forEach(([p,a,b],i)=>{U.uPp.value[i].copy(v3(p));const A=v3(a),B=v3(b);U.uPa.value[i].copy(A).min(B);U.uPb.value[i].copy(A).max(B)});
  const zone=z=>{const q=(L.probes||PROBES).slice(0,NP).map((p,i)=>p[3]===z?i:-1).filter(i=>i>=0);return q.length?new T.Vector2(q[0],q[q.length-1]+1):new T.Vector2(0,1)}; // probes of a zone stand together in the list
  const mat=c=>{const id=c.m+c.lit+c.g+c.z;if(mats[id])return mats[id];const d={...DEF,...L.mats[c.m]},out=c.g==='out';if(/_glass$/.test(c.m)&&!d.t)d.glass=.05; // clock glass: life.js lights the dial behind it
    
    const s=d.s||.45,w=Array.isArray(d.w)?d.w:[d.w||d.s||1,d.w||d.s||1],gl=!!d.glass,df={};const hq={ssr:0};if(gl)df.GLASS=1;if(c.g==='glass')df.PANE=1;else if(out)df.OUTSIDE=1;if(d.refl)df.FLOOR=1;if(d.alpha===2)df.CUT=1;if(c.lit==='lm')df.LM=1;if(c.lit==='v')df.VL=1;if(!out&&!d.refl&&!d.sheen&&!d.shade&&!d.leaf&&!d.liq&&(gl||d.coat||d.m||(d.rough??.5)<.6||/wood|oak|stone|leather/.test(d.d||''))){hq.ssr=d.coat?2:1}
    const e=d.e||[0,0,0,0],data=dkey(d),screen=c.m==='screen'||c.m==='exit';
    const un={...U,tC:{value:d.t?tex[d.t]:white},tD:{value:data?tex[data]:plain},tM:{value:tex.detail},tG:{value:d.g?tex[d.g]:tex.detail},uG:{value:new T.Vector2(d.g?d.gt:0,d.g?d.gr:0)},uC:{value:screen?new T.Color(e[3],e[3],e[3]):new T.Color(d.c)},uE:{value:screen?new T.Color(0,0,0):new T.Color(e[0],e[1],e[2]).multiplyScalar(e[3])},
      uP:{value:new T.Vector4(d.rough??(data?1:.5),d.m||0,data?d.k:0,d.g?0:d.micro*.12)},uD:{value:new T.Vector4(d.micro,1/d.mt,1/(d.mm||(d.print>.3?.42:1.7)),d.print)},uF:{value:new T.Vector4(d.scuff,d.wear,d.sheen,d.coat)},uTr:{value:new T.Vector4(d.leaf,s,d.liq,d.brush)},
      uU:{value:d.s?new T.Vector2(d.s/w[0],d.s/w[1]):new T.Vector2(1,1)},uK:{value:new T.Vector3(s,d.glass||0,d.shade)},uZ:{value:zone(c.z)},uL:{value:c.lit==='lm'?L.lm[c.g]:L.maxLit},tL:{value:c.lit==='lm'?tex['lm_'+c.g]:null}};
    const m=new T.ShaderMaterial({name:c.m,vertexShader:VS,fragmentShader:FS,uniforms:un,defines:df,side:d.two||gl?T.DoubleSide:T.FrontSide,forceSinglePass:true});
    if(gl){m.transparent=true;m.depthWrite=false;m.blending=T.CustomBlending;m.blendSrc=T.OneFactor;m.blendDst=T.OneMinusSrcAlphaFactor;m.blendSrcAlpha=T.ZeroFactor;m.blendDstAlpha=T.OneFactor}
    m.userData={zone:c.z,d,...hq};if(!out||d.t)m.userData.plain={uuid:m.uuid,isMeshStandardMaterial:true,transparent:gl,side:m.side,color:un.uC.value,map:d.t?tex[d.t]:null,alphaTest:d.alpha===2?.45:0,lightMap:c.lit==='lm'?tex['lm_'+c.g]:null,lightMapIntensity:c.lit==='lm'?L.lm[c.g]*PI:1,emissive:un.uE.value,emissiveIntensity:1}; // what post.js needs for its cheap mirror and sun-map versions
    mats[id]=m;return m};
  for(const c of L.chunks){
    const vb=new Uint8Array(c.nv*20),ib=new Uint8Array(c.ni*4);D.decodeVertexBuffer(vb,c.nv,20,B.subarray(c.vo,c.vo+c.vl));D.decodeIndexBuffer(ib,c.ni,4,B.subarray(c.io,c.io+c.il));
    const u16=new Uint16Array(vb.buffer),i8=new Int8Array(vb.buffer),n=c.nv,p=new Float32Array(n*3),uv=new Float32Array(n*2),nr=new Int8Array(n*4),l2=c.lit==='lm'?new Uint16Array(n*2):null,lt=c.lit==='v'?new Uint8Array(n*4):null;
    for(let i=0;i<n;i++){const s=i*10,b=i*20;for(let k=0;k<3;k++)p[i*3+k]=c.lo[k]+u16[s+k]/65535*c.ext[k];nr[i*4]=i8[b+8];nr[i*4+1]=i8[b+9];nr[i*4+2]=i8[b+10];uv[i*2]=c.u0[0]+u16[s+6]/65535*c.ue[0];uv[i*2+1]=c.u0[1]+u16[s+7]/65535*c.ue[1];
      if(l2){l2[i*2]=u16[s+8];l2[i*2+1]=u16[s+9]}if(lt){lt[i*4]=vb[b+16];lt[i*4+1]=vb[b+17];lt[i*4+2]=vb[b+18]}}
    if(L.mats[c.m].vary){ // every separate piece takes its own part of the picture: vertices in the same place or the same triangle belong together
      const ix=new Uint32Array(ib.buffer),f=new Uint32Array(n),at=new Map(),top=i=>{while(f[i]!==i)i=f[i]=f[f[i]];return i};for(let i=0;i<n;i++){const s=i*10,k=(u16[s]*65536+u16[s+1])*65536+u16[s+2],q=at.get(k);f[i]=q===undefined?i:q;if(q===undefined)at.set(k,i)}
      for(let i=0;i<ix.length;i+=3){const a=top(ix[i]);f[top(ix[i+1])]=a;f[top(ix[i+2])]=a}
      const at2=new Map();for(let i=0;i<n;i++){const r=top(i);let o=at2.get(r);if(!o){const h=Math.sin(p[r*3]*12.9898+p[r*3+1]*37.719+p[r*3+2]*78.233)*43758.5453,k=Math.sin(h)*24634.6345;at2.set(r,o=[h-Math.floor(h),k-Math.floor(k)])}uv[i*2]+=o[0]*3;uv[i*2+1]+=o[1]*3}}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('normal',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(nr,4),3,0,true));g.setAttribute('uv',new T.BufferAttribute(uv,2));
    if(l2)g.setAttribute('uv1',new T.BufferAttribute(l2,2,true));if(lt)g.setAttribute('lit',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(lt,4),3,0,true));
    g.setIndex(new T.BufferAttribute(n<65536?new Uint16Array(new Uint32Array(ib.buffer)):new Uint32Array(ib.buffer),1));
    const m=new T.Mesh(g,mat(c));m.matrixAutoUpdate=false;m.userData=c;if(m.material.transparent)m.renderOrder=c.g==='glass'?5:6;scene.add(m);groups[c.g].push(m)}
  tex.sky.mapping=T.EquirectangularReflectionMapping;tex.sky.wrapT=T.ClampToEdgeWrapping;
  const sky=new T.Mesh(new T.SphereGeometry(180,64,32),new T.MeshBasicMaterial({map:tex.sky,side:T.BackSide,color:new T.Color(6.2,6.2,6.2),depthWrite:false,fog:false}));sky.scale.x=-1;sky.renderOrder=-1;
  { // same equirect convention as the bake: u = atan2(z,x)/2pi + .5
    const g=sky.geometry,p=g.attributes.position,u=g.attributes.uv;sky.scale.x=1;
    const idx=g.index?g.toNonIndexed():g,q=idx.attributes.position,w=new Float32Array(q.count*2);
    for(let i=0;i<q.count;i+=3){let a=[];for(let k=0;k<3;k++){const x=q.getX(i+k),y=q.getY(i+k),z=q.getZ(i+k);a.push(Math.atan2(z,x)/(2*PI)+.5);w[(i+k)*2+1]=1-Math.acos(Math.max(-1,Math.min(1,y/180)))/PI}
      const mx=Math.max(...a);for(let k=0;k<3;k++)w[(i+k)*2]=mx-a[k]>.5?a[k]+1:a[k]}
    idx.setAttribute('uv',new T.BufferAttribute(w,2));sky.geometry=idx}
  scene.add(sky);groups.sky=sky;detail(Object.values(mats),quality);return{groups,mats:Object.values(mats),sun}
}
// ---------------------------------------------------------------- reflection probes, made once while loading: room -> cube -> blurred octahedral layers in one texture array
export function probes(R,scene,W,hide=[]){
  const off=[...W.groups.glass,...W.mats.length?hide:[]].filter(Boolean),was=off.map(o=>o.visible);off.forEach(o=>o.visible=false);
  const dummy=new T.DataTexture(new Uint8Array([90,80,70,255]),1,1);dummy.needsUpdate=true;const rm=U.reflMap.value,ro=U.reflOn.value;U.reflMap.value=dummy;U.reflOn.value=0;U.uOn.value=0;
  const tm=R.toneMapping,rt0=R.getRenderTarget();R.toneMapping=T.NoToneMapping;
  const cube=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter}),cc=new T.CubeCamera(.05,400,cube);
  const arr=new T.WebGLArrayRenderTarget(PSZ,PSZ,NP,{type:T.UnsignedInt101111Type,format:T.RGBFormat,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,depthBuffer:false});arr.texture.mipmaps=V3(MIPS,i=>({width:PSZ>>i,height:PSZ>>i}));
  const shp=new T.WebGLRenderTarget(32,32,{type:T.FloatType,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter}),px=new Float32Array(32*32*4);
  const q=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:{t:{value:cube.texture},sz:{value:1},ro:{value:0}},depthTest:false,depthWrite:false,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:OCT+`uniform samplerCube t;uniform float sz,ro;
    void main(){vec3 N=normalize(unoct(clamp((gl_FragCoord.xy-.5)/(sz-1.),0.,1.)));if(ro<0.){gl_FragColor=vec4(min(textureLod(t,N,3.).rgb,vec3(20.)),1.);return;}if(ro==0.){gl_FragColor=vec4(min(textureLod(t,N,0.).rgb,vec3(40.)),1.);return;}
      vec3 A=normalize(abs(N.y)<.9?cross(N,vec3(0.,1.,0.)):cross(N,vec3(1.,0.,0.))),C=cross(N,A),s=vec3(0.);float a=ro*ro,W=0.;
      for(int i=0;i<64;i++){float f=(float(i)+.5)/64.,p=float(i)*2.3999632,ct=sqrt((1.-f)/(1.+(a*a-1.)*f)),st=sqrt(1.-ct*ct);vec3 H=A*cos(p)*st+C*sin(p)*st+N*ct,L=2.*ct*H-N;float nl=dot(N,L);if(nl<=0.)continue;
        float d=ct*ct*(a*a-1.)+1.,pdf=a*a/(3.14159*d*d)*.25,l=max(.5*log2(1./(64.*pdf)/(12.566/393216.))+.7,0.);s+=min(textureLod(t,L,l).rgb,vec3(25.))*nl;W+=nl;}
      gl_FragColor=vec4(s/W,1.);}`})),qs=new T.Scene(),qc=new T.OrthographicCamera();q.frustumCulled=false;qs.add(q);const ac=R.autoClear;let env;
  for(let i=0;i<NP;i++){cc.position.copy(U.uPp.value[i]);cc.updateMatrixWorld();cc.update(R,scene);
    if(!i){const pm=new T.PMREMGenerator(R);env=pm.fromCubemap(cube.texture).texture;pm.dispose()}
    for(let m=0;m<MIPS;m++){const s=PSZ>>m;q.material.uniforms.sz.value=s;const l=m/6;q.material.uniforms.ro.value=m?3-Math.sqrt(9-5*l):0;arr.viewport.set(0,0,s,s);arr.scissor.set(0,0,s,s);R.setRenderTarget(arr,i,m);R.render(qs,qc)}
    q.material.uniforms.sz.value=32;q.material.uniforms.ro.value=-1;R.setRenderTarget(shp);R.render(qs,qc);R.readRenderTargetPixels(shp,0,0,32,32,px); // average light and the side it comes from
    let a=0,x=0,y=0,z=0,w=0;for(let j=0;j<32;j++)for(let k=0;k<32;k++){let u=k/31*2-1,v=j/31*2-1,h=1-Math.abs(u)-Math.abs(v);if(h<0){const t=u;u=(1-Math.abs(v))*(u>=0?1:-1);v=(1-Math.abs(t))*(v>=0?1:-1)}const n=Math.hypot(u,h,v),o=(j*32+k)*4,g=px[o]*.3+px[o+1]*.59+px[o+2]*.11,e=1/(n*n*n);a+=g*e;x+=g*u/n*e;y+=g*h/n*e;z+=g*v/n*e;w+=e}
    U.uPs.value[i].set(a/w,2*x/w,2*y/w,2*z/w)}
  R.setRenderTarget(rt0);R.toneMapping=tm;R.autoClear=ac;U.uPr.value=arr.texture;U.uOn.value=1;U.reflMap.value=rm;U.reflOn.value=ro;off.forEach((o,i)=>o.visible=was[i]);cube.dispose();shp.dispose();q.material.dispose();return env;
}
