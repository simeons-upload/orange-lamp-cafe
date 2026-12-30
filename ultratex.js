// Close-up surfaces for graphics level Ultra only. game.js imports this file the first time Ultra is chosen; nothing here is loaded or run on other levels.
//   set(on,{R,scene,cam,W,L}) -> promise. on: fetch ultra/*.ktx2, unpack, send to the card one by one, compile the new shaders beside the running game, then change every material in one step.
//   off: put the old shaders back and free pictures and programs. A material whose files are missing, or whose shader no longer has the hooks below, simply stays as it was.
// Pictures (tools: lab/ultratex/tools/build_tex.py, ktx.py): <n>_c colour, BC7 | <n>_d data, BC5: r roughness (or tone, .5 = 1), g height | <n>_n normal x,y, BC5. KTX2 with ZLIB levels, opened by the browser itself.
import * as T from 'three';
// ---------------------------------------------------------------- which material gets what
// k kind  t pictures  c 1: own colour, 0: one colour with tone, -1: keep the old picture  w metres per tile  h depth in metres (relief that is walked through by the ray)  b bump  o hollows darker  r roughness offset, or the roughness itself when tone
// The mean colour of the normal picture is measured when Ultra is switched on and the new one is scaled to it, so colours are decided in blender/mats.py and web/tex alone.
// ch paint chips  f cloth rim  v variance of the slopes (becomes roughness far away)
const FAB={k:4,c:0},WD={k:3,c:1,h:0},PL={k:2,t:'plaster',c:-1,w:1.6,b:1.5,o:0,r:.10,v:.002},PT={k:7,t:'paint',c:-2,w:.30,b:.5,o:0,r:0,v:.001,ch:.25},CH={...PT,w:.30,b:.38,ch:.5,x:1},TP={...PT,w:.35,b:.04,ch:.07},MT={...PT,b:.12,ch:.03},ST={k:6,t:'steel',c:-3,w:.22,b:.26,o:0,r:0,v:.002},LF={k:13,t:'leather',c:-2,w:.10,b:1.3,o:.6,r:0,v:.004};
const KIND0={floor:{k:1,t:'floor',c:1,w:2.8,b:1.5,o:.5,r:0,v:.002},
  table:{...WD,t:'table',w:.9,b:.8,o:.10,r:.012,v:.002},tedge:{...WD,t:'table',w:.9,b:.8,o:.10,r:.012,v:.002},oak:{...WD,t:'oak',w:1.4,b:.8,o:.12,r:.006,v:.004},
  leather:{k:5,t:'leather',c:1,w:.55,h:.0007,n:8,b:1.15,o:.55,r:0,v:.010},topw:{k:8,t:'stone',c:1,w:.55,b:1,o:0,r:-.01,v:.0005},
  steel:ST,steelb:ST,traym:ST,pink:PL,peach:PL,green:{...PL,b:.45},soffit:PL,rib:CH,black:MT,blackmat:MT,frame:MT,pinktop:TP,greentop:TP,machine:MT,
  ring:{...FAB,t:'felt',w:.40,h:.0009,n:6,b:1.1,o:.35,r:.93,f:.35,v:.01},rug:{...FAB,t:'rug',w:.272,h:.0085,b:1.,o:.6,r:.95,f:.18,v:.10},
  velvet:{...FAB,t:'velvet',w:.40,b:1,o:.25,r:.86,f:.35,v:.02},terracotta:{k:11,t:'terra',c:2,w:.40,b:1.2,o:.35,r:0,v:.004},
  leafg:LF,leafo:LF,leafo2:LF,petal:LF,petal2:LF,atlasf:{k:12,h:.0011}};
// names used by the new furniture (lab/furn); a dense twin is called <name>~u and gets the same
const AS={rugp:'rug',leatherc:'leather',leathers:'leather',velvetb:'velvet',cushg:'velvet',cusho:'velvet',oakw:'oak',tablea:'table',tableb:'table',table2:'table',steeld:'steel',powder:'black'},KIND=new Proxy(KIND0,{get:(o,n)=>{n=String(n).replace(/~u$/,'');return o[AS[n]||n]}});
// ---------------------------------------------------------------- shader hooks: [text in world.js, what comes instead]. $ is the old text
const DECL=`uniform sampler2D tXC,tXD,tXN;uniform vec4 uXP[3];uniform vec3 uXM;
float xLod(vec2 dx,vec2 dy,sampler2D t){vec2 s=vec2(textureSize(t,0));dx*=s;dy*=s;return max(.25*log2(max(dot(dx,dx)*dot(dy,dy),1e-12)),0.);}
#if XK==6
#define XTM .5
#define XST 1.6
#define XFI .16
#define XFR .10
float xvn(vec2 p){vec2 i=floor(p),f=p-i;f*=f*(3.-2.*f);vec4 h=fract(sin(mod(vec4(i.x,i.x+1.,i.x,i.x+1.),289.)*12.9898+mod(vec4(i.y,i.y,i.y+1.,i.y+1.),289.)*78.233)*43758.5453);return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);}
#endif
void main(){`;
const SURF=`
  vec3 s=vec3(.50196,.50196,1.);float xh=.5,xao=1.,xva=0.,xl=0.;vec2 xb=vec2(0.),xd=vec2(.5),xp=vec2(um.x,-um.y)/XS,xdx=dFdx(xp),xdy=dFdy(xp);xl=xLod(xdx,xdy,tXD);
#ifdef XN
  // walk along the line of sight through the relief until it is below the surface. The steps never depend on time, so nothing swims or settles; far away the height picture itself becomes flat
  if(xl<6.){vec2 st=-vec2(dot(V,Tn),-dot(V,Bn))/max(dot(V,G),.16)*(XH/XS);float d=0.,h1=1.,h0=1.,q=1./float(XN);
    for(int i=0;i<XN;i++){d+=q;h0=h1;h1=textureLod(tXD,xp+st*d,xl).g;if(1.-d<=h1)break;}
    float a1=h1-(1.-d),a0=max(1.-d+q-h0,1e-4);d-=q*clamp(a1/(a1+a0),0.,1.);
    xp+=st*d;um=vec2(xp.x,-xp.y)*XS;}
#endif
  xd=textureGrad(tXD,xp,xdx,xdy).rg;xb=(textureGrad(tXN,xp,xdx,xdy).rg-.50196)*2.*XB;xh=xd.g;
  xao=clamp(1.+(xh-textureLod(tXD,xp,xl+4.).g)*XO,.35,1.3);xva=2.*XV*smoothstep(0.,4.,xl);
#if XC==1
  c=vec4(textureGrad(tXC,xp,xdx,xdy).rgb*uXM,1.);s.b=xd.r+XR;
#elif XC==2
  c=vec4(textureGrad(tXC,xp,xdx,xdy).rgb*uXM,1.);s.b=(xd.r+XR)/uP.x;
#elif XC==0
  c=vec4(uXM*2.*xd.r,1.);s.b=XR+(.6-xh)*.05;
#if XK==9
  {vec3 hc=textureLod(tC,vec2(xp.x,-xp.y),max(xl,1.)).rgb;const vec3 k=vec3(.3,.59,.11);c.rgb=hc*(dot(c.rgb,k)/max(dot(hc,k),1e-3));} // each strand keeps the hue it has in the picture of the other levels
#endif
#elif XC==-1
  s.b=xd.r+XR;
#elif XC==-3
  c.rgb*=2.*xd.g;s.b=xd.r;xao=1.; // steel: r roughness, g tone
#endif
#if XK==1
  s.b=.5+xd.r*2.4-.754;
#endif
`;
const LUM=`
  vec3 s=texture2D(tD,u).rgb;float xao=1.,xva=0.;vec2 xb=(s.xy-.50196)*2.*uP.z;
  { // food: the photo itself says where crust, crumb and seeds stand up. Slope from its brightness, measured over at least one pixel so that it cannot flicker
    vec2 e=max(fwidth(u)*.75,.75/vec2(textureSize(tC,0)));vec3 k=vec3(.3,.59,.11);float l0=dot(c.rgb,k),lx=dot(texture2D(tC,u+vec2(e.x,0.)).rgb-texture2D(tC,u-vec2(e.x,0.)).rgb,k),ly=dot(texture2D(tC,u+vec2(0.,e.y)).rgb-texture2D(tC,u-vec2(0.,e.y)).rgb,k),de=dot(px,q1);
    vec3 g=((q1*ux.x+q0*uy.x)*lx/(2.*e.x)+(q1*ux.y+q0*uy.y)*ly/(2.*e.y))*XH/(abs(de)>1e-14?de:1e-14);float gl=length(g);g*=min(1.,.75/max(gl,1e-5));xb-=vec2(dot(g,Tn),dot(g,Bn));xao=clamp(1.+(l0-dot(textureLod(tC,u,textureQueryLodX(u)+3.).rgb,k))*.5,.7,1.15);}`;
const HOOKS=[['void main(){',DECL],['vec4 c=texture2D(tC,u);',`
#if XC>=0
  vec4 c=vec4(1.);
#else
  $
#endif
`],
  ['vec3 s=texture2D(tD,u).rgb;',SURF],
  ['vec2 b=(s.xy-.50196)*2.*uP.z+',`vec2 b=xb+`],
  ['al=mix(al,min(vec3(.36,.325,.28)',`we*=.30; // edges worn by hands, not painted white
#if XK==3
  { // wood fibres lean in and out of the board: the light and dark bands trade places as one walks past
    vec3 fb=normalize(Bn+G*(xh-.5)*.55);float ch=dot(fb,normalize(V+N));al*=1.+clamp(ch,-.6,.6)*(xh-.5)*.55;ro+=(.5-xh)*.05;}
#elif XK==1 && !defined(XWEAR)
  { // people walk from the door to the counter and wait there: the seal is polished a little along the way
    float wd=9.;for(int i=0;i<3;i++){vec2 a=uXP[i].xy,q=uXP[i].zw-a,p=vP.xz-a;wd=min(wd,length(p-q*clamp(dot(p,q)/max(dot(q,q),1e-4),0.,1.)));}
    float wk=smoothstep(1.1,.15,wd+(ma.a-.4)*.5);s.b-=wk*.22;}
#elif XK==7
  {float cq=xd.r*XCH;
#ifdef XROOM
  cq=texture2D(tXD,vec2(vP.x*.77+vP.z*.63,vP.y+vP.x*.13)/XS).r*(1.-smoothstep(.6,.85,abs(G.y)));
#endif
  al=mix(al,vec3(.27,.155,.075)*(.8+.5*mi.b),cq*.5);ro+=cq*.25;} // chips show the wood
  {float ft=smoothstep(.22,.02,vP.y)*smoothstep(.42,.75,ma.a);ro+=ft*.18;al=mix(al,al*1.25+.012,ft*.6);} // shoes brush along the foot of it
#elif XK==6
  { // sheet metal in use: longer brush strokes between the fine ones, and a film that was wiped and dulls it in patches. All of it is zero on average, so colour and gloss of the metal stay
    bool fla=abs(G.y)>.7;vec3 hd=fla?vec3(1.,0.,0.):normalize(vec3(-G.z,0.,G.x));vec2 q=vec2(dot(vP,hd),fla?vP.z:vP.y);
    float st=texture2D(tXD,q.yx/vec2(1.1,1.9)).g+texture2D(tXD,q.yx/vec2(2.7,5.3)+.37).g-2.*XTM;
    vec2 w=q+(vec2(xvn(q*2.3+9.),xvn(q*2.7+4.))-.5)*.5;float fi=(xvn(w*vec2(2.2,3.4))-.5)*.9+(xvn(w*vec2(6.,9.)+3.)-.5)*.5+(xvn(q*vec2(9.,55.)+7.)-.5)*.35;
    float fw=smoothstep(14.,4.,cv);al*=1.+(st*XST-fi*XFI)*fw;ro+=(fi*XFR-st*.12)*fw;}
#elif XK==9
  al*=mix(.88,1.12,texture2D(tM,vP.xz*.9).a); // a rug is walked on: the pile lies this way and that
#endif
  $`],
  ['),.2),a=',`),.2)+xva,a=`],
  ['vec3 F0=mix(vec3(.04),al,me)',`B*=xao;
#if XK==4 || XK==9 || XK==5
  if(sm>.01&&xl<5.){ // the sun reaches a fibre only if nothing taller stands towards it
    float lz=max(dot(sunW,G),.12);vec2 ls=vec2(dot(sunW,Tn),-dot(sunW,Bn))/lz*(XH/XS);float oc=0.,g=(1.-xh)/6.;for(int i=1;i<=6;i++){float dh=g*(float(i)-.35);oc=max(oc,textureLod(tXD,xp+ls*dh,xl).g-xh-dh);}
    float sh2=1.-clamp(oc*XSH,0.,.75);
#ifdef XSUN
    Bs*=sh2*1.12;
#else
    B*=mix(1.,sh2*1.12,sm);
#endif
    sm*=sh2;}
#endif
  $`],
  ['vec3 sp=en*Fr*so*hz;',`so*=min(xao,1.);$`],
  ['if(uF.z>0.)col+=B*',`
#ifdef XF
  col+=XBB*(al*.75+.02)*XF*pow(1.-max(dot(G,V),0.),2.5)*(.35+xh)*1.2; // loose fibres stand out against the light
#endif
#if XK==13
  if(uTr.x>0.){float vn=mix(.72,1.18,xh);df*=mix(1.,vn,.5);col+=B*al*vec3(1.3,1.45,.4)*uTr.x*.10*vn*(1.-sm);} // cells of the leaf let light through, the net between them does not
#endif
  $`]];
const FOOD=[HOOKS[0],['vec3 s=texture2D(tD,u).rgb;',LUM.replace('textureQueryLodX(u)','xLod(dFdx(u),dFdy(u),tC)')],HOOKS[3],HOOKS[5],['vec3 F0=mix(vec3(.04),al,me)','B*=xao;$'],HOOKS[7]];
const f=x=>{const s=String(x);return/[.e]/.test(s)?s:s+'.'};
function patch(fs,k,name){const food=k.k===12,at=fs.lastIndexOf('void main(){',fs.lastIndexOf('vec4 c=texture2D(tC,u);'));let o=fs.slice(Math.max(at,0));for(const[a,b]of food?FOOD:HOOKS){const i=o.indexOf(a);if(i<0||o.indexOf(a,i+1)>=0){console.warn('ultratex: hook not found, '+name+' stays as on High: '+a);return null}o=o.slice(0,i)+b.split('$').join(a)+o.slice(i+a.length)}
  const K=k.t==='rug'?9:k.k,d=(/\btWr\b/.test(fs)?'#define XWEAR 1\n':'')+(food?`#define XH ${f(k.h)}\n`:`#define XK ${K}\n#define XS ${f(k.w)}\n#define XB ${f(k.b)}\n#define XO ${f(k.o)}\n#define XR ${f(k.r)}\n#define XV ${f(k.v)}\n#define XC ${k.c}\n#define XCH ${f(k.ch||0)}\n${k.x?'#define XROOM 1\n':''}#define XH ${f(k.h||.0005)}\n#define XSH ${K===9?'2.6':'1.6'}\n${k.n?`#define XN ${k.n}\n`:''}${k.f?`#define XF ${f(k.f)}\n`:''}`);return d+(fs.includes('vec3 Bs=')?'#define XSUN 1\n#define XBB (B+Bs)\n':'#define XBB B\n')+fs.slice(0,Math.max(at,0))+o}
// ---------------------------------------------------------------- KTX2: header, levels, ZLIB. Cards without BC5/BC7 get plain pixels, one size smaller
const inflate=async b=>new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
async function ktx(n,sup,aniso,signal){const r=await fetch('ultra/'+n+'.ktx2',{signal});if(!r.ok)throw new Error('ultra/'+n+'.ktx2 '+r.status);const b=await r.arrayBuffer(),v=new DataView(b);if(v.getUint32(0)!==0xab4b5458)throw new Error(n+': not KTX2');
  const fmt=v.getUint32(12,true),w=v.getUint32(20,true),h=v.getUint32(24,true),c=v.getUint32(40,true),bc7=fmt===146,skip=sup?0:1,m=[];
  for(let i=skip;i<c;i++){const o=80+24*i,p=Number(v.getBigUint64(o,true)),l=Number(v.getBigUint64(o+8,true));let W=Math.max(1,w>>i),H=Math.max(1,h>>i),d=await inflate(new Uint8Array(b,p,l));if(!sup)d=plainPixels(d,W,H,bc7);m.push({data:d,width:W,height:H})}
  const t=sup?new T.CompressedTexture(m,m[0].width,m[0].height,bc7?T.RGBA_BPTC_Format:T.RED_GREEN_RGTC2_Format):new T.DataTexture(m[0].data,m[0].width,m[0].height,bc7?T.RGBAFormat:T.RGFormat);
  t.mipmaps=m;t.generateMipmaps=false;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=aniso;t.colorSpace=bc7?T.SRGBColorSpace:T.NoColorSpace;t.name='ultra '+n;t.needsUpdate=true;t.userData.mean=bc7?lin(plainPixels(sup?m[m.length-1].data:await inflate(new Uint8Array(b,Number(v.getBigUint64(80+24*(c-1),true)),Number(v.getBigUint64(88+24*(c-1),true)))),1,1,true)):[1,1,1];t.userData.bytes=m.reduce((a,q)=>a+q.data.length,0);
  t.onUpdate=()=>{t.mipmaps=t.mipmaps.map(q=>({data:null,width:q.width,height:q.height}));t.onUpdate=null};return t}
const lin=d=>[0,1,2].map(i=>{let a=0;for(let j=i;j<d.length;j+=4){const x=d[j]/255;a+=x<=.04045?x/12.92:((x+.055)/1.055)**2.4}return Math.max(a*4/d.length,.002)});
const means=new WeakMap(),meanOf=t=>{const i=t?.image;if(!i||i.data||!i.width)return[1,1,1];let m=means.get(t);if(!m){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(i.small||i,0,0,128,128);means.set(t,m=lin(g.getImageData(0,0,128,128).data))}return m};
function plainPixels(d,W,H,bc7){const ch=bc7?4:2,o=new Uint8Array(W*H*ch),bw=Math.max(1,W+3>>2),W4=[0,4,9,13,17,21,26,30,34,38,43,47,51,55,60,64],p=new Float32Array(8);
  for(let i=0;i<d.length/16;i++){const X=i%bw*4,Y=(i/bw|0)*4,put=(j,c,v)=>{const x=X+(j&3),y=Y+(j>>2);if(x<W&&y<H)o[(y*W+x)*ch+c]=v},bits=(a,n)=>{let v=0;for(let k=0;k<n;k++)v|=(d[i*16+(a+k>>3)]>>(a+k&7)&1)<<k;return v};
    if(bc7){const e=[];for(let c=0;c<3;c++)e.push(bits(7+14*c,7)*2+1,bits(14+14*c,7)*2+1);for(let j=0;j<16;j++){const q=W4[j?bits(64+4*j,4):bits(65,3)];for(let c=0;c<3;c++)put(j,c,(64-q)*e[c*2]+q*e[c*2+1]+32>>6);put(j,3,255)}}
    else for(let c=0;c<2;c++){const a=c*64;p[0]=bits(a,8);p[1]=bits(a+8,8);for(let j=2;j<8;j++)p[j]=((8-j)*p[0]+(j-1)*p[1])/7;for(let j=0;j<16;j++)put(j,c,p[bits(a+16+3*j,3)]+.5)}}
  return o}
// ---------------------------------------------------------------- on and off
let on=false,run=0,busy=null,stop=null,tex={},old=new Map(),undo=null;const wait=()=>new Promise(r=>setTimeout(r,0)),pic=()=>new Promise(r=>{let d=0;const f=()=>{if(!d++)r()};requestAnimationFrame(()=>setTimeout(f,0));setTimeout(f,40)}); // pic: one slice of work per picture
export const state={on:false,bytes:0,ms:0,left:[]};
const free=()=>{for(const k in tex)tex[k].dispose();tex={};state.bytes=0};
export function set(want,C){want=!!want;if(want===on)return busy||Promise.resolve();on=want;const id=++run;stop?.abort();stop=null;
  if(!want){undo?.();for(const[m,o]of old){m.fragmentShader=o.fs;for(const k of['tXC','tXD','tXN','uXP','uXM'])delete m.uniforms[k];m.needsUpdate=true}old.clear();free();state.on=false;return busy=Promise.resolve()}
  return busy=enter(id,C).catch(e=>{if(id===run){on=false;free();console.warn('Ultra surfaces not loaded, High ones stay: '+e.message)}})}
// where guests walk, in plan metres: door side, kiosk, pick-up, on to the seats
const way=L=>{const s=L?.spawn||[3,2.2],k=L?.points?.kiosk||[3.05,9.55],p=L?.points?.pickup||[1.06,6.8];return L?.ultraPath||[[s[0],s[1],k[0]-.15,k[1]-.9],[k[0]-.15,k[1]-.9,p[0]+.9,p[1]-.7],[p[0]+.9,p[1]-.7,-1.6,3.2]]};
async function enter(id,{R,scene,cam,W,L,at}){const t0=performance.now(),ac=stop=new AbortController(),X=R.extensions,sup=!!(X.has('EXT_texture_compression_bptc')&&X.has('EXT_texture_compression_rgtc')),an=Math.min(16,R.capabilities.getMaxAnisotropy()),every=()=>[...new Set([...W.mats,...Object.values(W.ultra?.mats||{})])],mats=every().filter(m=>KIND[m.name]&&m.fragmentShader&&!m.defines.GLASS),need=new Set(),got={},left=new Set();
  for(const m of mats){const k=KIND[m.name];if(k.t){need.add(k.t+'_d').add(k.t+'_n');if(k.c>0)need.add(k.t+'_c')}}
  const list=[...need];let i=0;const one=async()=>{while(i<list.length&&id===run){const n=list[i++];try{got[n]=await ktx(n,sup,an,ac.signal);at?.(Object.keys(got).length/list.length)}catch(e){if(id===run)console.warn('ultratex: '+e.message)}}};await Promise.all([one(),one(),one(),one()]);
  const drop=()=>{for(const k in got)got[k].dispose()};if(id!==run)return drop();
  for(const n in got){R.initTexture(got[n]);await wait();if(id!==run)return drop()} // one picture at a time, so that no frame waits for all of them
  // the new programs, compiled beside the running ones on throw-away materials with the same settings
  const P=way(L).map(a=>new T.Vector4(a[0],-a[1],a[2],-a[3])),jobs=[],cache=new Map(),tmp=new T.Scene(),by=new Map();
  scene.traverse(o=>{if(o.isMesh&&!Array.isArray(o.material)){let a=by.get(o.material);if(!a)by.set(o.material,a=[]);const key=[o.isInstancedMesh?1:0,o.isSkinnedMesh?1:0,Object.keys(o.geometry.attributes).join()].join();if(!a.some(q=>q.key===key))a.push({key,o})}});
  const make=m=>{const k=KIND[m.name],un={};if(k.t){const c=got[k.t+'_c'],d=got[k.t+'_d'],n=got[k.t+'_n'];if(!d||!n||k.c>0&&!c){left.add(m.name);return null}un.tXC={value:c||d};un.tXD={value:d};un.tXN={value:n};un.uXP={value:P};const a=meanOf(m.uniforms.tC?.value),q=k.c===1||k.c===2?c.userData.mean:[1,1,1];un.uXM={value:new T.Vector3(...a.map((v,i)=>v/q[i]))}}
    const key=m.name+m.fragmentShader.length;let fs=cache.get(key);if(fs===undefined)cache.set(key,fs=patch(m.fragmentShader,k,m.name));if(!fs){left.add(m.name);return null}return{m,fs,un}},can=m=>KIND[m.name]&&m.fragmentShader&&!m.defines.GLASS,
    put=({m,fs,un})=>{old.set(m,{fs:m.fragmentShader});Object.assign(m.uniforms,un);m.fragmentShader=fs;m.needsUpdate=true};
  for(const m of mats){const j=make(m);if(!j)continue;const{fs,un}=j;
    const q=new T.ShaderMaterial({name:m.name,vertexShader:m.vertexShader,fragmentShader:fs,uniforms:{...m.uniforms,...un},defines:{...m.defines},side:m.side,forceSinglePass:m.forceSinglePass,transparent:m.transparent,depthWrite:m.depthWrite});q.onBeforeCompile=m.onBeforeCompile;q.customProgramCacheKey=m.customProgramCacheKey;jobs.push({m,fs,un,q});
    for(const{o}of by.get(m)||[]){const e=o.isInstancedMesh?new T.InstancedMesh(o.geometry,q,1):new T.Mesh(o.geometry,q);if(e.isInstancedMesh&&o.instanceColor)e.instanceColor=o.instanceColor;e.receiveShadow=o.receiveShadow;e.castShadow=o.castShadow;tmp.add(e)}}
  const rt=new T.WebGLRenderTarget(4,4,{type:T.HalfFloatType}),keep=[R.getRenderTarget(),R.toneMapping];// a few at a time: all at once stopped the game for up to 0.4 s on the first visit. Then every one is drawn once out of sight, because the driver finishes a shader only at its first use
  R.toneMapping=keep[1];{const parts=[...tmp.children],ws=[],far=new T.PerspectiveCamera();far.position.set(0,5000,0);far.lookAt(0,9000,1);far.updateMatrixWorld();let c0=performance.now();const inRt=f=>{const r0=R.getRenderTarget(),tm=R.toneMapping,ac=R.autoClear;R.toneMapping=T.NoToneMapping;R.autoClear=false;R.setRenderTarget(rt);try{f()}finally{R.setRenderTarget(r0);R.toneMapping=tm;R.autoClear=ac}};
    const own=parts.map(o=>{const b=new T.Scene();o.frustumCulled=false;b.add(o);return b});
    for(const b of own){inRt(()=>ws.push(R.compileAsync(b,cam,scene)));if(performance.now()-c0>6){await pic();c0=performance.now();if(id!==run)break}}await Promise.all(ws);
    const seen=new Set(),g2=R.getContext();for(const b of own){if(id!==run)break;const p=R.properties.get(b.children[0].material).currentProgram;if(!p||seen.has(p)||!g2.getProgramParameter(p.program,g2.LINK_STATUS))continue;seen.add(p);inRt(()=>R.render(b,far));g2.flush();await pic()}}rt.dispose();
  const gl=R.getContext(),bad=new Set(R.info.programs.filter(p=>gl.isProgram(p.program)&&!gl.getProgramParameter(p.program,gl.LINK_STATUS)).map(p=>p.name)); // a shader this card refuses must never reach the screen
  if(id!==run){jobs.forEach(j=>j.q.dispose());return drop()}
  // everything is on the card: change all materials between two frames
  tex=got;let nPut=0;for(const{m,fs,un}of jobs){if(id!==run){jobs.forEach(j=>j.q.dispose());return}if(bad.has(m.name)){left.add(m.name);continue}put({m,fs,un});if(++nPut%8===0){await pic()}}if(id!==run)return
  // dense models of the Ultra level may arrive later (W.ultra.piece or W.add): they get the same surfaces before they are first drawn
  const late=m=>{if(old.has(m)||!can(m)||bad.has(m.name.replace(/~u$/,''))||left.has(m.name))return;const j=make(m);if(j)put(j)};every().forEach(late);
  const back=[];for(const[o,n]of[[W,'add'],[W.ultra,'piece']])if(o?.[n]){const f=o[n];o[n]=(...a)=>{const q=f(...a);if(q?.material)late(q.material);return q};back.push(()=>{o[n]=f})}undo=()=>{back.forEach(f=>f());undo=null}
  state.on=true;state.left=[...left];state.bytes=Object.values(got).reduce((a,t)=>a+t.userData.bytes,0);state.ms=Math.round(performance.now()-t0);state.files=Object.keys(got).length;state.native=sup;state.mats=old.size;
  setTimeout(()=>jobs.forEach(j=>j.q.dispose()),4000)} // the old throw-away materials hold the programs until the real ones have been drawn
