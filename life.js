// life.js: everything that moves by itself. Snow, dust in the sun, steam, swaying plants and lamps, order screens, wall clock, glass mist, birds.
//
//   const life = createLife(scene, camera, level, U, {renderer, world, calm})   // after build() and after the light probes are made
//   life.update(dt, player)            player: {x,y,eye,yaw} in plan metres (only used for breath on the glass)
//   life.setQuality(0|1|2)
//   life.noReflect                     meshes to hide in the floor mirror pass
//   life.brew(seconds)                 steam at the coffee machine while a drink is made
//   life.setCup(worldPos|null, strength, worldVelocity)   steam of the cup in the player's hand
//   life.order(text|null, ready)       writes the player's order on the screens
//   life.sun = {map, matrix}           depth seen from the sun, rendered once; free to reuse for light shafts
//   life.mugs                          every mug standing on a table: [x,y,z] (three coordinates, y = rim)
//
// SWAY PATCH (plants: groups veg + ph plants; lamps: groups furn + prop). Each affected mesh gets a 4-byte attribute `sway`:
//   x = how far this vertex leans with its plant, y = how far it hangs below the ceiling (lamps), z = phase, w = leaf flutter.
// The material's onBeforeCompile is wrapped, never replaced: the original runs first, then one line is added after `#include <begin_vertex>`.
// So any other patch still works as long as it keeps that include. Movement is under 8 mm: a depth or normal pre-pass with its own
// material can ignore it, or call life.swayMaterial(material) to move in the same way.
import * as T from 'three';
const V3=(x,y,z)=>new T.Vector3(x,y,z),rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const GLSL_OUT='\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

// ---- tiling noise, 2 octave sets, made once in about 10 ms
function noiseTex(n=128){
  const r=rng(7),d=new Uint8Array(n*n*4),lay=(per)=>{const g=Float32Array.from({length:per*per},()=>r());return(x,y)=>{const u=x*per,v=y*per,i=Math.floor(u),j=Math.floor(v),f=u-i,h=v-j,a=f*f*(3-2*f),b=h*h*(3-2*h),q=(p,s)=>g[(p%per)+(s%per)*per];return(q(i,j)*(1-a)+q(i+1,j)*a)*(1-b)+(q(i,j+1)*(1-a)+q(i+1,j+1)*a)*b}};
  const L=[0,1,2,3].map(()=>[4,8,16,32].map(lay));
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)for(let c=0;c<4;c++){let s=0,a=.5;for(const f of L[c]){s+=a*f(x/n,y/n);a*=.5}d[(y*n+x)*4+c]=Math.max(0,Math.min(255,(s/.9375-.5)*1.7*255+127))}
  const t=new T.DataTexture(d,n,n);t.wrapS=t.wrapT=T.RepeatWrapping;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t}

// ---- signed distance to the outline of the floor (metres, positive inside), from the floor meshes themselves
function roomField(floor,pad=17,cell=.2){
  const lo=[1e9,1e9],hi=[-1e9,-1e9],tri=[];
  for(const m of floor){const p=m.geometry.attributes.position,ix=m.geometry.index.array;for(const i of ix){const x=p.getX(i),z=p.getZ(i);tri.push(x,z);lo[0]=Math.min(lo[0],x);lo[1]=Math.min(lo[1],z);hi[0]=Math.max(hi[0],x);hi[1]=Math.max(hi[1],z)}}
  const ox=lo[0]-pad,oz=lo[1]-pad,w=Math.ceil((hi[0]-lo[0]+2*pad)/cell),h=Math.ceil((hi[1]-lo[1]+2*pad)/cell),ins=new Uint8Array(w*h);
  for(let t=0;t<tri.length;t+=6){const[ax,az,bx,bz,cx,cz]=tri.slice(t,t+6),e=(x0,z0,x1,z1,x,z)=>(x1-x0)*(z-z0)-(z1-z0)*(x-x0),s=Math.sign(e(ax,az,bx,bz,cx,cz))||1;
    const i0=Math.floor((Math.min(ax,bx,cx)-ox)/cell),i1=Math.ceil((Math.max(ax,bx,cx)-ox)/cell),j0=Math.floor((Math.min(az,bz,cz)-oz)/cell),j1=Math.ceil((Math.max(az,bz,cz)-oz)/cell);
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const x=ox+(i+.5)*cell,z=oz+(j+.5)*cell;if(e(ax,az,bx,bz,x,z)*s>=-1e-6&&e(bx,bz,cx,cz,x,z)*s>=-1e-6&&e(cx,cz,ax,az,x,z)*s>=-1e-6)ins[j*w+i]=1}}
  const dt=v=>{const D=new Float32Array(w*h);for(let i=0;i<D.length;i++)D[i]=ins[i]===v?0:1e6;const g=(i,j,k)=>{if(i>=0&&j>=0&&i<w&&j<h)return D[j*w+i]+k;return 1e6};
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){const o=j*w+i;D[o]=Math.min(D[o],g(i-1,j,1),g(i,j-1,1),g(i-1,j-1,1.414),g(i+1,j-1,1.414))}
    for(let j=h-1;j>=0;j--)for(let i=w-1;i>=0;i--){const o=j*w+i;D[o]=Math.min(D[o],g(i+1,j,1),g(i,j+1,1),g(i+1,j+1,1.414),g(i-1,j+1,1.414))}return D};
  const A=dt(0),B=dt(1),S=new Float32Array(w*h),H=new Uint16Array(w*h);for(let i=0;i<S.length;i++){S[i]=(A[i]-B[i])*cell;H[i]=T.DataUtils.toHalfFloat(S[i])}
  const tex=new T.DataTexture(H,w,h,T.RedFormat,T.HalfFloatType);tex.minFilter=tex.magFilter=T.LinearFilter;tex.needsUpdate=true;
  return{tex,rect:new T.Vector4(ox,oz,1/(w*cell),1/(h*cell)),at:(x,z)=>{const i=Math.floor((x-ox)/cell),j=Math.floor((z-oz)/cell);return i<0||j<0||i>=w||j>=h?-99:S[j*w+i]}}}

// ---- depth from the sun, once: tells dust and steam whether the sun reaches them
function sunDepth(R,scene,world){
  const cam=new T.OrthographicCamera(-15,15,7.5,-7.5,1,70);const c=V3(-5.5,1.6,-5);cam.position.copy(world.sun).multiplyScalar(35).add(c);cam.lookAt(c);cam.updateMatrixWorld();
  const inv=cam.matrixWorldInverse,b=new T.Box3();for(const x of[-17,6.2])for(const y of[0,4])for(const z of[-13,3])b.expandByPoint(V3(x,y,z).applyMatrix4(inv));
  Object.assign(cam,{left:b.min.x,right:b.max.x,bottom:b.min.y,top:b.max.y,near:Math.max(.5,-b.max.z-12),far:-b.min.z+1});cam.updateProjectionMatrix();
  const rt=new T.WebGLRenderTarget(2048,1024,{type:T.HalfFloatType,format:T.RedFormat,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  const om=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'void main(){gl_FragColor=vec4(gl_FragCoord.z,0.,0.,1.);}'});
  const G=world.groups,keep=new Set([...G.arch,...G.furn,...G.prop,...G.veg,...G.ph].filter(m=>!m.material.transparent)),was=[];scene.traverse(o=>{if(o.isMesh||o.isPoints||o.isSprite){was.push([o,o.visible]);if(!keep.has(o))o.visible=false}});
  const pt=R.getRenderTarget(),cc=R.getClearColor(new T.Color()),ca=R.getClearAlpha(),au=R.info.autoReset,bg=scene.background,ov=scene.overrideMaterial;scene.background=null;scene.overrideMaterial=om;R.setClearColor(0xffffff,1);R.setRenderTarget(rt);R.clear();R.render(scene,cam);R.setRenderTarget(pt);R.setClearColor(cc,ca);scene.overrideMaterial=ov;scene.background=bg;was.forEach(([o,v])=>o.visible=v);om.dispose();
  return{map:rt.texture,rt,matrix:new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse)}}

// ---- plan clusters of vertices (used to find plants and lamps without a list)
function clusters(meshes,test,cell=.12){
  const g=new Map();for(const m of meshes){const p=m.geometry.attributes.position.array;for(let i=0;i<p.length;i+=3){if(!test(p[i],p[i+1],p[i+2]))continue;const k=Math.round(p[i]/cell)+','+Math.round(p[i+2]/cell);let c=g.get(k);if(!c)g.set(k,c={x:Math.round(p[i]/cell),z:Math.round(p[i+2]/cell),lo:1e9,hi:-1e9,id:-1});c.lo=Math.min(c.lo,p[i+1]);c.hi=Math.max(c.hi,p[i+1])}}
  const out=[];for(const c of g.values()){if(c.id>=0)continue;const id=out.length,q=[c],o={lo:1e9,hi:-1e9,x0:1e9,x1:-1e9,z0:1e9,z1:-1e9,id};c.id=id;while(q.length){const a=q.pop();o.lo=Math.min(o.lo,a.lo);o.hi=Math.max(o.hi,a.hi);o.x0=Math.min(o.x0,a.x*cell);o.x1=Math.max(o.x1,a.x*cell);o.z0=Math.min(o.z0,a.z*cell);o.z1=Math.max(o.z1,a.z*cell);
      for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const n=g.get((a.x+i)+','+(a.z+j));if(n&&n.id<0){n.id=id;q.push(n)}}}o.x=(o.x0+o.x1)/2;o.z=(o.z0+o.z1)/2;o.ph=(Math.sin(o.x*12.9+o.z*78.2)*43758.5)%1;o.ph-=Math.floor(o.ph);out.push(o)}
  return{list:out,of:(x,z)=>out[g.get(Math.round(x/cell)+','+Math.round(z/cell))?.id]}}

// ---- the pages of the order screens, drawn once
const MENU=[['Flat white','3.20','#c98a55'],['Cappuccino','3.00','#e59a92'],['Espresso','2.20','#3a2a22'],['Hot cocoa','3.40','#8a3b2c'],['Cinnamon bun','2.80','#d98b3f']];
function drawPages(cv,ord){
  const g=cv.getContext('2d'),W=512,H=824,disp='Shrikhand,Georgia,serif',txt='Figtree,"Segoe UI",system-ui,sans-serif';g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,cv.width,cv.height);g.textBaseline='alphabetic';
  const page=(i,bg)=>{g.setTransform(1,0,0,1024/H,i*W,0);g.beginPath();g.fillStyle=bg;g.fillRect(0,0,W,H)},t=(s,x,y,f,c,al='left')=>{g.font=f;g.fillStyle=c;g.textAlign=al;g.fillText(s,x,y)},rr=(x,y,w,h,r,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()};
  const mug=(x,y,s,body,liq)=>{g.save();g.translate(x,y);g.scale(s,s);g.strokeStyle=body;g.lineWidth=13;g.beginPath();g.ellipse(74,4,30,34,0,-1.7,1.7);g.stroke();g.fillStyle=body;g.beginPath();g.moveTo(-72,-52);g.lineTo(72,-52);g.bezierCurveTo(72,20,62,66,34,72);g.lineTo(-34,72);g.bezierCurveTo(-62,66,-72,20,-72,-52);g.fill();g.fillStyle='#6d4a35';g.beginPath();g.ellipse(0,-52,72,17,0,0,7);g.fill();g.fillStyle=liq;g.beginPath();g.ellipse(0,-50,64,12.5,0,0,7);g.fill();g.restore()};
  const curl=(x,y,s,c)=>{g.strokeStyle=c;g.lineCap='round';for(const k of[-1,0,1]){g.lineWidth=9*s;g.beginPath();g.moveTo(x+k*42*s,y);g.bezierCurveTo(x+k*42*s-34*s,y-44*s,x+k*42*s+34*s,y-74*s,x+k*42*s,y-(k?112:138)*s);g.stroke()}};
  // 0 menu
  page(0,'#fbeee2');rr(0,0,W,168,0,'#173f34');t('Order here',34,108,`58px ${disp}`,'#fff3e4');t('Touch a drink to begin',36,144,`500 22px ${txt}`,'#b9d0c4');
  MENU.forEach(([n,p,c],i)=>{const y=190+i*118;rr(24,y,464,104,20,'#ffffff');rr(38,y+14,76,76,16,c+'33');mug(74,y+54,.40,c,i===2?'#1d120d':'#a86b3f');t(n,134,y+62,`700 31px ${txt}`,'#231a16');t('€ '+p,470,y+62,`500 27px ${txt}`,'#7a5a49','right')});
  // 1 winter special
  page(1,'#e8641b');g.fillStyle='#f58a3c';g.beginPath();g.arc(256,430,214,0,7);g.fill();g.fillStyle='#ffb469';g.beginPath();g.arc(256,430,150,0,7);g.fill();curl(250,330,.95,'#fff3e4');mug(246,452,1.5,'#fff3e4','#b9794a');
  t('Winter',256,92,`78px ${disp}`,'#fff3e4','center');t('breakfast',256,158,`62px ${disp}`,'#fff3e4','center');t('Flat white and a warm bun',256,706,`700 31px ${txt}`,'#fff3e4','center');rr(176,730,160,58,29,'#173f34');t('€ 5.20',256,770,`700 31px ${txt}`,'#fff3e4','center');
  // 2 cocoa
  page(2,'#f0b5ad');g.fillStyle='#173f34';for(let i=0;i<9;i++){const a=i/9*6.283;g.save();g.translate(256+Math.cos(a)*170,440+Math.sin(a)*170);g.rotate(a);g.beginPath();g.ellipse(0,0,62,34,0,0,7);g.fill();g.restore()}g.fillStyle='#f8d6cf';g.beginPath();g.arc(256,440,152,0,7);g.fill();curl(250,356,.8,'#ffffff');mug(248,462,1.25,'#8a3b2c','#5a2418');g.fillStyle='#fff';for(const[x,y]of[[214,396],[250,388],[284,397]]){g.beginPath();g.roundRect(x-15,y-13,30,24,8);g.fill()}
  t('Hot cocoa',256,110,`72px ${disp}`,'#173f34','center');t('two marshmallows, always',256,158,`500 27px ${txt}`,'#173f34','center');rr(176,712,160,58,29,'#173f34');t('€ 3.40',256,752,`700 31px ${txt}`,'#fff3e4','center');
  // 3 orders
  page(3,'#173f34');t('Your order',34,104,`56px ${disp}`,'#fff3e4');const R=(y,h,a,l,c)=>{t(h,36,y,`700 25px ${txt}`,'#9fc2b2');l.forEach((s,i)=>{rr(24,y+18+i*88,464,76,18,c);t(s[0],48,y+67+i*88,`700 34px ${txt}`,a);t(s[1],466,y+66+i*88,`500 26px ${txt}`,a,'right')})};
  R(172,'Ready at the counter','#173f34',ord?.ready?[[ord.text,'Yours'],['No. 39','Cappuccino']]:[['No. 38','Espresso'],['No. 39','Cappuccino']],'#fff3e4');R(412,'Being made','#fff3e4',(ord&&!ord.ready?[[ord.text,'Yours']]:[['No. 43','Hot cocoa']]).concat([['No. 40','Flat white'],['No. 41','Flat white'],['No. 42','Cocoa']]).slice(0,4),'#24574a');g.setTransform(1,0,0,1,0,0)}

export function createLife(scene,camera,level,U,{renderer:R,world:W,calm=false}={}){
  const G=W.groups,floor=G.arch.filter(m=>m.userData.m==='floor'),field=roomField(floor),noise=noiseTex(),sunMap=sunDepth(R,scene,W),r=rng(11);
  const u={uT:{value:0},uPx:{value:900},uNoise:{value:noise},uSun:{value:W.sun},uSunMap:{value:sunMap.map},uSunMat:{value:sunMap.matrix},uField:{value:field.tex},uRect:{value:field.rect},uSway:{value:calm?0:1}};
  // point sizes follow whatever size the scene is really drawn at
  const v4=new T.Vector4(),px=(ren,_s,cam)=>{ren.getCurrentViewport(v4);u.uPx.value=v4.w*cam.projectionMatrix.elements[5]*.5};
  const SUN=`uniform sampler2D uSunMap;uniform mat4 uSunMat;float sunAt(vec3 p){vec3 q=(uSunMat*vec4(p,1.)).xyz;return step(q.z-.0012,texture2D(uSunMap,q.xy).r);}\n`;
  // Moving, see-through things write 1 - opacity into the alpha channel of the frame. A temporal filter can read it to know that these pixels must not be averaged with older frames.
  const react=m=>{const add=m.blending===T.AdditiveBlending,pre=m.blendSrc===T.OneFactor;m.blending=T.CustomBlending;m.blendSrc=add||pre?T.OneFactor:T.SrcAlphaFactor;m.blendDst=add?T.OneFactor:T.OneMinusSrcAlphaFactor;m.blendSrcAlpha=T.ZeroFactor;m.blendDstAlpha=T.OneMinusSrcAlphaFactor};
  const own=[],add=(o,ord)=>{if(o.material.isShaderMaterial&&o.material.transparent)react(o.material);o.frustumCulled=false;o.matrixAutoUpdate=false;o.renderOrder=ord;scene.add(o);own.push(o);return o};

  // ================ glass panels: where the snow starts and where the mist sits
  const panels=[];for(const m of G.glass){const p=m.geometry.attributes.position,ix=m.geometry.index.array;for(let i=0;i+5<ix.length;i+=6){let lo=V3(1e9,1e9,1e9),hi=V3(-1e9,-1e9,-1e9),A=null,B=null,md=0;const v=[...new Set(ix.subarray(i,i+6))].map(k=>V3().fromBufferAttribute(p,k));for(const a of v){lo.min(a);hi.max(a);for(const b of v){const d=Math.hypot(a.x-b.x,a.z-b.z);if(d>md){md=d;A=a;B=b}}}if(!A||md<.2)continue;
      const d=V3(B.x-A.x,0,B.z-A.z).normalize(),n=V3(-d.z,0,d.x),c=V3((A.x+B.x)/2,0,(A.z+B.z)/2);if(field.at(c.x+n.x*.6,c.z+n.z*.6)<field.at(c.x-n.x*.6,c.z-n.z*.6))n.negate();panels.push({a:V3(A.x,0,A.z),d,n,L:md,lo:lo.y,hi:hi.y})}}

  // ================ snow: every flake falls in its own column that lies wholly outside, so it can never enter
  const SN=[2000,5000,9000],sN=SN[2],sp=new Float32Array(sN*3),sq=new Float32Array(sN*4),tl=panels.reduce((s,p)=>s+p.L,0);
  for(let i=0,k=0;i<sN&&k<sN*30;k++){let s=r()*tl,P=panels[0];for(const p of panels){P=p;if(s<p.L)break;s-=p.L}const d=.55+15.5*Math.pow(r(),1.7),x=P.a.x+P.d.x*s-P.n.x*d+(r()-.5)*d*.7,z=P.a.z+P.d.z*s-P.n.z*d+(r()-.5)*d*.7,f=field.at(x,z);if(f>-.5||f<-17)continue;
    sp.set([x,4.4+d*.55,z],i*3);sq.set([r(),.55+r()*.55,.007+.009*r()*r(),r()*6.28],i*4);i++}
  const sg=new T.BufferGeometry();sg.setAttribute('position',new T.BufferAttribute(sp,3));sg.setAttribute('q',new T.BufferAttribute(sq,4));
  const snow=add(new T.Points(sg,new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,vertexShader:`attribute vec4 q;uniform float uT,uPx;varying float vA;varying vec3 vC;varying vec2 vR;void main(){vC=mix(vec3(1.22,1.25,1.32),vec3(4.2,4.1,4.0),step(.52,fract(q.w*7.3)));vec3 p=position;float H=p.y+.25,t=uT*q.y;p.y=p.y-mod(q.x*H+t,H);
    p.x+=.16*sin(uT*.55+q.w)+.05*sin(uT*1.7+q.w*3.1);p.z+=.13*cos(uT*.47+q.w*1.7)+.05*cos(uT*1.4+q.w*2.3);
    vec4 v=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*v;float s=q.z*2.*uPx/-v.z;float m=max(s,2.1);vA=min(1.,s*s/(m*m)*1.25)*.9;gl_PointSize=min(m*1.35,42.);float a=q.w+uT*(q.x-.5)*2.;vR=vec2(cos(a),sin(a));}`,
    fragmentShader:`varying float vA;varying vec3 vC;varying vec2 vR;void main(){vec2 c=gl_PointCoord*2.-1.;c=vec2(dot(c,vR),dot(c,vec2(-vR.y,vR.x)));c.x*=1.22;float a=smoothstep(1.,.25,length(c)+.12*sin(atan(c.y,c.x)*5.));gl_FragColor=vec4(vC,a*vA);${GLSL_OUT}}`})),2);snow.onBeforeRender=px;

  // ================ dust: a box of motes that travels with the eye; only motes the sun reaches are drawn
  const DN=[300,800,1600],dg=new T.BufferGeometry(),dp=new Float32Array(DN[2]*3),dq=new Float32Array(DN[2]*4);for(let i=0;i<DN[2];i++){dp.set([r(),r(),r()],i*3);dq.set([r()-.5,r()-.5,r()*r(),r()*6.28],i*4)}
  dg.setAttribute('position',new T.BufferAttribute(dp,3));dg.setAttribute('q',new T.BufferAttribute(dq,4));
  const dust=add(new T.Points(dg,new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,blending:T.AdditiveBlending,vertexShader:SUN+`attribute vec4 q;uniform float uT,uPx;uniform sampler2D uField;uniform vec4 uRect;uniform vec3 uSun;varying float vA;void main(){const vec3 B=vec3(5.6,3.9,5.6);
    vec3 dr=vec3(q.x,.35*q.y-.10,q.y)*.055*uT+vec3(sin(uT*.31+q.w),.6*sin(uT*.23+q.w*2.),cos(uT*.27+q.w*1.3))*.09;vec3 o=vec3(cameraPosition.x,1.95,cameraPosition.z);vec3 p=o+(fract(position+(dr-o)/B)-.5)*B;
    vec4 v=modelViewMatrix*vec4(p,1.);float d=-v.z;gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;vA=0.;
    if(d>.4&&texture2D(uField,(p.xz-uRect.xy)*uRect.zw).r>.12&&sunAt(p)>.5){vec3 e=normalize(p-cameraPosition);float c=dot(e,uSun),hg=.51/pow(1.49-1.4*c,1.5);
      float s=(.00045+.00085*q.z)*2.*uPx/d,m=max(s,.0016*uPx);gl_Position=projectionMatrix*v;gl_PointSize=min(m*2.,14.);
      vA=min(.13,(.25+.75*s*s/(m*m))*.05*(.25+5.*hg)) /* faint, and only bright when looking towards the sun */*(.55+.45*sin(uT*(1.+q.z*2.)+q.w*5.))*smoothstep(.4,1.1,d)*min(1.,3.5/s)*smoothstep(3.6,2.2,length(p.xz-o.xz)*1.25);}}`,
    fragmentShader:`varying float vA;void main(){vec2 c=gl_PointCoord*2.-1.;float a=smoothstep(1.,.0,length(c));gl_FragColor=vec4(vec3(1.25,1.05,.80)*a*vA,min(1.,a*vA));${GLSL_OUT}}`})),7);dust.onBeforeRender=px;

  // ================ steam: one upright card per source; rising, folding sheets of vapour from warped noise, lit by the sun map
  const rims=G.prop.filter(m=>m.userData.m==='mugrim'),mugs=[];for(const m of rims){const p=m.geometry.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i);if(y>1.25)continue;let c=mugs.find(c=>Math.hypot(c.x/c.n-x,c.z/c.n-z)<.06);if(!c)mugs.push(c={x:0,z:0,y:0,n:0});c.x+=x;c.z+=z;c.y=Math.max(c.y,y);c.n++}}
  const M=mugs.map(c=>[c.x/c.n,c.y,c.z/c.n]),P=level.points||{},machine=P.machineSteam||[[-.236,7.08,1.07],[.418,7.27,1.07]],pot=P.potSteam||[[-2.99,8.646,1.09]];
  const src=[];M.forEach((m,i)=>{if((i*7+3)%5<3)src.push({p:V3(m[0],m[1]-.016,m[2]),w:.085,h:.24,s:.62+.38*r()})});for(const q of pot)src.push({p:V3(q[0],q[2],-q[1]),w:.30,h:.85,s:.75});const iM=src.length;for(const q of machine)src.push({p:V3(q[0],q[2]-.05,-q[1]),w:.22,h:.62,s:0});const iC=src.length;src.push({p:V3(0,-9,0),w:.085,h:.21,s:0});
  const nS=src.length,sgm=new T.InstancedBufferGeometry(),pl=new T.PlaneGeometry(1,1,1,7);pl.translate(0,.5,0);sgm.index=pl.index;sgm.setAttribute('position',pl.attributes.position);sgm.setAttribute('uv',pl.attributes.uv);
  const aP=new T.InstancedBufferAttribute(new Float32Array(nS*4),4),aS=new T.InstancedBufferAttribute(new Float32Array(nS*4),4),aB=new T.InstancedBufferAttribute(new Float32Array(nS*2),2);src.forEach((s,i)=>{aP.setXYZW(i,s.p.x,s.p.y,s.p.z,s.s);aS.setXYZW(i,s.w,s.h,r()*17,i<iC&&i>=iM?2.6:1)});aP.setUsage(T.DynamicDrawUsage);aB.setUsage(T.DynamicDrawUsage);sgm.setAttribute('aP',aP);sgm.setAttribute('aS',aS);sgm.setAttribute('aB',aB);sgm.instanceCount=nS;
  const steam=add(new T.Mesh(sgm,new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,vertexShader:SUN+`attribute vec4 aP,aS;attribute vec2 aB;uniform float uT;uniform vec3 uSun;varying vec2 vU;varying vec4 vS;varying float vL;void main(){float y=uv.y,dst=distance(cameraPosition,aP.xyz),k=aP.w*smoothstep(aS.y*42.,aS.y*22.,dst);vU=uv;vS=vec4(k,aS.z,aS.w,smoothstep(.10,.34,dst));
    vec3 b=normalize(vec3(cameraPosition.z-aP.z,0.,aP.x-cameraPosition.x)+1e-5);vec3 c=aP.xyz+vec3(0.,y*aS.y,0.);c.xz+=aB*y*y+vec2(sin(uT*.7+aS.z+y*3.),cos(uT*.53+aS.z*2.+y*2.4))*.09*aS.y*y*y;
    vec3 p=c+b*position.x*aS.x*(1.+1.35*y);vec3 e=normalize(c-cameraPosition);float g=dot(e,uSun);vL=sunAt(c)*(.75+3.2*.51/pow(1.49-1.4*g,1.5));gl_Position=k>.004?projectionMatrix*viewMatrix*vec4(p,1.):vec4(2.,2.,2.,1.);}`,
    fragmentShader:`uniform sampler2D uNoise;uniform float uT;varying vec2 vU;varying vec4 vS;varying float vL;void main(){float y=vU.y,x=(vU.x-.5)*2.,t=uT*vS.z;vec2 q=vec2(x*.16*(1.+y)+vS.y,y*.34+vS.y*1.7);
      vec2 w=texture2D(uNoise,q*.75+vec2(.013*t,-.085*t)).rg-.5;vec2 a=q+w*vec2(.30,.16)*(.35+y);float n=texture2D(uNoise,a*vec2(1.25,.8)-vec2(0.,.155*t)).b,f=texture2D(uNoise,a*vec2(2.7,1.3)+vec2(.02*t,-.235*t)).a;
      float sheet=1.-abs(n-.5)*4.6;sheet=max(sheet,0.);sheet*=sheet;float d=sheet*(.45+.9*f)+.20*smoothstep(.35,.85,f);
      float r=x+w.x*1.5*y,e=exp(-r*r*(3.4-1.5*y))*smoothstep(1.,.62,abs(x))*smoothstep(0.,.09,y)*pow(1.-y,1.35);float A=clamp(d*e*vS.x*.62,0.,.75)*vS.w;
      vec3 c=vec3(.92,.88,.84)*.62+vec3(1.25,1.05,.82)*vL;gl_FragColor=vec4(c*A,A);${GLSL_OUT}gl_FragColor.a=A;}`})),7.5);
  // what is in the mugs
  const lg=new T.CircleGeometry(.0402,28).rotateX(-Math.PI/2),liq=add(new T.InstancedMesh(lg,new T.MeshStandardMaterial({roughness:.16,color:'#ffffff'}),Math.max(1,M.length)),0);liq.count=M.length;{const o=new T.Object3D(),cols=['#4a2817','#a8703f','#3a1e12','#b67f50','#5b2a1c'];M.forEach((m,i)=>{o.position.set(m[0],m[1]-.016-.006*r(),m[2]);o.updateMatrix();liq.setMatrixAt(i,o.matrix);liq.setColorAt(i,new T.Color(cols[i%5]))})}liq.computeBoundingSphere();liq.frustumCulled=true;

  // ================ plants and lamps
  const isPlant=m=>/plant|pachira|calathea|fern/.test(m.userData.m)&&!/pot$/.test(m.userData.m),leaf=m=>/leaf|leaves|petal|calathea|fern/.test(m.userData.m),veg=[...G.veg,...G.ph.filter(isPlant)],top=4;
  const hook='\n transformed.xz+=(sway.x*.0085*vec2(sin(uT*.62+sway.z*6.28),cos(uT*.51+sway.z*9.4))+sway.y*.0105*vec2(sin(uT*.83+sway.z*6.28),cos(uT*.74+sway.z*11.)))*uSway;\n transformed+=sway.w*.0013*uSway*sin(uT*vec3(1.9,2.3,1.6)+position.zxy*7.+sway.z*6.28);\n';
  const done=new Set(),swayMaterial=m=>{if(done.has(m))return;done.add(m);const f=m.onBeforeCompile,k=m.customProgramCacheKey;m.onBeforeCompile=function(s,ren){f.call(this,s,ren);s.uniforms.uT=u.uT;s.uniforms.uSway=u.uSway;s.vertexShader='attribute vec4 sway;uniform float uT,uSway;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>'+hook)};m.customProgramCacheKey=function(){return k.call(this)+'|sway'};m.needsUpdate=true};
  const plants=clusters(veg,()=>true);
  for(const m of veg){const p=m.geometry.attributes.position.array,n=p.length/3,a=new Uint8Array(n*4),lf=leaf(m)?255:0;for(let i=0;i<n;i++){const c=plants.of(p[i*3],p[i*3+2]),h=Math.max(0,p[i*3+1]-c.lo)/2.3;a[i*4]=255*Math.min(1,Math.pow(h,1.5));a[i*4+2]=255*c.ph;a[i*4+3]=lf*Math.min(1,h*4)}m.geometry.setAttribute('sway',new T.BufferAttribute(a,4,true));swayMaterial(m.material)}
  const hang=(ms,seed,rad)=>{const L=clusters(ms.filter(seed),(x,y)=>y>1.85,.1).list;for(const l of L)for(const o of L)if(o.id<l.id&&Math.hypot(o.x-l.x,o.z-l.z)<.9)l.ph=o.ph;let c=0;
    for(const m of ms){const p=m.geometry.attributes.position.array,n=p.length/3;let a=null;for(let i=0;i<n;i++){const y=p[i*3+1];if(y<1.85||y>top)continue;let b=null,bd=rad;for(const l of L){const d=Math.hypot(Math.max(l.x0-p[i*3],0,p[i*3]-l.x1),Math.max(l.z0-p[i*3+2],0,p[i*3+2]-l.z1));if(d<bd&&y>l.lo-.09){bd=d;b=l}}if(!b)continue;a??=new Uint8Array(n*4);a[i*4+1]=255*(top-y)/top;a[i*4+2]=255*b.ph;c++}if(a){m.geometry.setAttribute('sway',new T.BufferAttribute(a,4,true));swayMaterial(m.material)}}return L.length};
  const lamps=hang(G.furn,m=>/^drumy?$/.test(m.userData.m),.06)+hang(G.prop,m=>m.userData.m==='bulb',.27);
  // a patched material that also serves meshes without the attribute reads zeros there: they stay still

  // ================ order screens
  const cv=document.createElement('canvas');cv.width=2048;cv.height=1024;drawPages(cv);const stx=new T.CanvasTexture(cv);stx.colorSpace=T.SRGBColorSpace;stx.anisotropy=8;stx.wrapS=T.ClampToEdgeWrapping;
  document.fonts?.load?.('40px Shrikhand').then(()=>Promise.all(['500','700'].map(w=>document.fonts.load(w+' 24px Figtree')))).then(()=>{drawPages(cv,ord);stx.needsUpdate=true}).catch(()=>{});let ord=null;
  const uF={value:-1},sm=new T.MeshStandardMaterial({color:'#0a0a0b',roughness:.2,emissive:'#ffffff',emissiveMap:stx,emissiveIntensity:1.12});
  sm.onBeforeCompile=s=>{s.uniforms.uT=u.uT;s.uniforms.uF=uF;s.vertexShader='attribute float scr;varying float vScr;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vScr=scr;');
    s.fragmentShader='uniform float uT,uF;varying float vScr;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',`{vec2 q=vEmissiveMapUv;float id=floor(vScr+.5),T_=uT/7.+id*.37+id,k=floor(T_),sl=smoothstep(.90,1.,fract(T_)),pg=mod(k,4.);if(uF>-.5){pg=uF;sl=0.;}
      vec2 dx=dFdx(q)*vec2(.25,1.),dy=dFdy(q)*vec2(.25,1.);float cut=step(1.,q.x+sl),pp=mod(pg+cut,4.),x=q.x+sl-cut,y=q.y;
      if(pp>.5&&pp<2.5)x+=.010*sin(y*38.-uT*2.4)*smoothstep(.58,.64,y)*smoothstep(.80,.72,y)*smoothstep(.34,.40,x)*smoothstep(.62,.56,x);
      vec3 e=textureGrad(emissiveMap,vec2((clamp(x,.002,.998)+pp)*.25,y),dx,dy).rgb;
      if(pp<.5){float row=mod(floor(uT*.42+id*2.),5.),yy=(1.-y)*824.,y0=190.+row*118.,in_=step(y0,yy)*step(yy,y0+104.)*step(.047,x)*step(x,.953),ft=fract(uT*.42+id*2.);e=mix(e,e*vec3(1.,.86,.66),in_*smoothstep(0.,.12,ft)*smoothstep(1.,.8,ft));}
      totalEmissiveRadiance*=e;}`)};sm.customProgramCacheKey=()=>'life-screen';
  const scr=G.prop.filter(m=>m.userData.m==='screen');for(const m of scr){const n=m.geometry.attributes.position.count,a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=i>>2;m.geometry.setAttribute('scr',new T.BufferAttribute(a,1));m.material=sm}

  // ================ wall clock: the model's own hands are cut out and turned to local time
  let clock=null;try{const m=G.ph.find(m=>m.userData.m==='ph_wall_clock');if(m)clock=makeClock(m,scene)}catch(e){console.warn('clock',e)}

  // ================ mist at the foot of the cold glass, and breath on it
  const mv=[],mu=[],ml=[],mi=[];for(const p of panels){const o=mv.length/3,y0=p.lo+.03,y1=y0+.85;for(const[s,y]of[[.03,y0],[p.L-.03,y0],[p.L-.03,y1],[.03,y1]]){mv.push(p.a.x+p.d.x*s+p.n.x*.012,y,p.a.z+p.d.z*s+p.n.z*.012);mu.push(s-.03,y-y0);ml.push(p.L-.06,(o*.37)%7)}mi.push(o,o+1,o+2,o,o+2,o+3)}
  const mg=new T.BufferGeometry();mg.setAttribute('position',new T.Float32BufferAttribute(mv,3));mg.setAttribute('uv',new T.Float32BufferAttribute(mu,2));mg.setAttribute('q',new T.Float32BufferAttribute(ml,2));mg.setIndex(mi);
  const mist=add(new T.Mesh(mg,new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:'attribute vec2 q;varying vec2 vU,vQ;void main(){vU=uv;vQ=q;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform sampler2D uNoise;varying vec2 vU,vQ;void main(){vec4 a=texture2D(uNoise,vU*.9+vQ.y),b=texture2D(uNoise,vU*vec2(9.,7.)+vQ.y*3.);float e=min(vU.x,vQ.x-vU.x),f=exp(-vU.y*(7.5-3.*a.r))*.85+exp(-e*(26.-14.*a.g))*exp(-vU.y*2.6)*.6;f*=smoothstep(.85,.55,vU.y);
      float A=f*(.42+.5*a.b);A*=.9+.2*b.r;A=clamp(A,0.,.6);if(A<.004)discard;gl_FragColor=vec4(vec3(1.12,1.17,1.24),A);${GLSL_OUT}}`})),5.5);
  const uB={value:0},bm=new T.Mesh(new T.PlaneGeometry(.34,.30),new T.ShaderMaterial({uniforms:{...u,uB},transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform sampler2D uNoise;uniform float uB;varying vec2 vU;void main(){vec2 c=(vU-.5)*2.;float n=texture2D(uNoise,vU*.6).r-.5,m=texture2D(uNoise,vU*3.).g,l=length(c)+n*.5,A=smoothstep(.30+.55*uB,.05,l)*uB*(.62+.3*m);gl_FragColor=vec4(vec3(1.0,1.05,1.12),A);${GLSL_OUT}}`}));bm.renderOrder=5.6;bm.visible=false;scene.add(bm);own.push(bm);

  // ================ birds: now and then a small flock crosses the park
  const BN=9,bg=new T.InstancedBufferGeometry(),wing=[0,0,.07, 0,0,-.09, .17,0,.0,  .17,0,.0, 0,0,-.09, .36,0,-.10, 0,0,.07, -.17,0,.0, 0,0,-.09,  -.17,0,.0, -.36,0,-.10, 0,0,-.09, .028,0,.10, -.028,0,.10, 0,-.02,-.20, 0,.025,.17, .028,0,.06, -.028,0,.06];
  bg.setAttribute('position',new T.Float32BufferAttribute(wing,3));const bq=new Float32Array(BN*4);for(let i=0;i<BN;i++)bq.set([(r()-.5)*5.5,(r()-.5)*1.8,-Math.abs(i-4)*.8+(r()-.5)*1.4,r()*6.28],i*4);bg.setAttribute('q',new T.InstancedBufferAttribute(bq,4));bg.instanceCount=BN;
  const uBp={value:V3()},uBd={value:V3(1,0,0)},birds=add(new T.Mesh(bg,new T.ShaderMaterial({uniforms:{...u,uBp,uBd},side:T.DoubleSide,vertexShader:`attribute vec4 q;uniform float uT;uniform vec3 uBp,uBd;void main(){float bt=fract(uT*.13+q.w),fl=sin(uT*21.+q.w*7.)*smoothstep(.05,.15,bt)*smoothstep(.72,.62,bt);vec3 p=position*1.0;p.y+=abs(p.x)*(fl*1.05+.10);p.x*=1.-.18*abs(fl);vec3 s=vec3(uBd.z,0.,-uBd.x);
    vec3 o=uBp+s*q.x+uBd*q.z+vec3(0.,q.y+.25*sin(uT*.9+q.w)-.35*smoothstep(.62,.95,bt),0.);gl_Position=projectionMatrix*viewMatrix*vec4(o+s*p.x+uBd*p.z+vec3(0.,p.y,0.),1.);}`,fragmentShader:`void main(){gl_FragColor=vec4(.42,.40,.41,1.);${GLSL_OUT}}`})),1);birds.visible=false;let bt=9,bs=0;const mid=panels.reduce((s,p)=>s.add(V3(p.a.x,0,p.a.z)),V3()).multiplyScalar(1/Math.max(1,panels.length)),outN=panels.reduce((s,p)=>s.sub(p.n),V3()).normalize();

  // ================ per frame
  let hold=0,time=0,brewT=0,breath=0,bph=0,q=2;const bend=V3();
  const api={noReflect:own.filter(o=>o!==liq),mugs:M,sun:sunMap,field,swayMaterial,uniforms:u,parts:{snow,dust,steam,liq,mist,birds,bm},info:{plants:plants.list.length,lamps,panels:panels.length,mugs:M.length,clock:!!clock},
    setQuality(n){n=Math.min(2,n);q=n;sg.setDrawRange(0,SN[n]);dg.setDrawRange(0,DN[n]);mist.visible=n>0;birds.userData.on=true;u.uSway.value=calm?0:1},
    brew(s){brewT=s;},
    order(text,ready=false){if(text){uF.value=3;hold=7}ord=text?{text,ready}:null;drawPages(cv,ord);stx.needsUpdate=true},
    showPage(n=-1){uF.value=n},
    setCup(p,s=1,v){if(!p){if(aP.getW(iC)!==0){aP.setW(iC,0);aP.needsUpdate=true}return}aP.setXYZW(iC,p.x,p.y-.012,p.z,s);aP.needsUpdate=true;if(v){bend.lerp(v,.12);aB.setXY(iC,-bend.x*.10,-bend.z*.10);aB.needsUpdate=true}},
    startBirds(){bt=0},
    update(dt,pl){time+=dt;u.uT.value=time;if(hold>0&&(hold-=dt)<=0)uF.value=-1;
      if(brewT>0||aP.getW(iM)>.002){brewT=Math.max(0,brewT-dt);const t=brewT>0?1:0;for(let i=0;i<machine.length;i++){const s=aP.getW(iM+i);aP.setW(iM+i,s+(t*(i?1.0:.55)*(.8+.2*Math.sin(time*3+i))-s)*Math.min(1,dt*(t?3.5:.9)))}aP.needsUpdate=true}
      clock?.(dt);
      if(!calm){if(birds.visible){bs+=dt/11;const s=bs*2-1;uBp.value.copy(mid).addScaledVector(outN,34).addScaledVector(uBd.value,s*46);uBp.value.y=10.5+1.2*Math.sin(s*2.2);if(bs>=1){birds.visible=false;bt=35+Math.random()*50}}else if((bt-=dt)<0){birds.visible=true;bs=0;const k=Math.random()<.5?1:-1;uBd.value.set(-outN.z*k,0,outN.x*k)}}
      // breath: fog grows on the pane while the face is close to it
      if(pl&&mist.visible){let b=null,bd=.62;const x=pl.x,z=-pl.y,fx=Math.cos(pl.yaw),fz=-Math.sin(pl.yaw);for(const p of panels){const ax=x-p.a.x,az=z-p.a.z,s=ax*p.d.x+az*p.d.z,d=ax*p.n.x+az*p.n.z;if(s>.17&&s<p.L-.17&&d>0&&d<bd&&-(fx*p.n.x+fz*p.n.z)>.75){bd=d;b=[p,s]}}
        bph+=dt*1.55;if(b){breath=Math.min(1,breath+dt*.55*Math.max(0,Math.sin(bph)));if(!bm.visible||bm.position.distanceTo(V3(b[0].a.x+b[0].d.x*b[1],pl.eye-.1,b[0].a.z+b[0].d.z*b[1]))>.45){if(breath<.25||!bm.visible){const[p,s]=b;bm.position.set(p.a.x+p.d.x*s+p.n.x*.014,pl.eye-.10,p.a.z+p.d.z*s+p.n.z*.014);bm.rotation.y=Math.atan2(p.n.x,p.n.z)}else breath=Math.max(0,breath-dt*.8)}}
        breath=Math.max(0,breath-dt*(b?.05:.22));uB.value=breath;bm.visible=breath>.01}}};
  api.setQuality(2);return api}

function makeClock(m,scene){
  const gl=scene.children.find(o=>o.userData?.m==='ph_wall_clock_glass'),L_=m.geometry.attributes.lit,Lg=gl?.geometry.attributes.lit;
  if(gl&&L_&&Lg){ // the bake saw a solid disc in front of the dial, so everything behind it came out black: give it the light of the disc
    const a=[0,0,0];for(let i=0;i<Lg.count;i++)for(let c=0;c<3;c++)a[c]+=Lg.getComponent(i,c)/Lg.count;for(let i=0;i<L_.count;i++)if(L_.getX(i)+L_.getY(i)+L_.getZ(i)<(a[0]+a[1]+a[2])*.62)L_.setXYZ(i,a[0]*.96,a[1]*.96,a[2]*.96);(L_.data||L_).needsUpdate=true;
    if(!gl.material.transparent){Object.assign(gl.material,{transparent:true,opacity:.10,depthWrite:false,side:T.FrontSide});gl.material.needsUpdate=true;gl.renderOrder=6}}
  const g=m.geometry,p=g.attributes.position,ix=g.index.array,n=p.count,par=Int32Array.from({length:n},(_,i)=>i),f=i=>{while(par[i]!==i)i=par[i]=par[par[i]];return i},key=new Map();
  for(let i=0;i<n;i++){const k=p.getX(i).toFixed(4)+p.getY(i).toFixed(4)+p.getZ(i).toFixed(4);if(key.has(k))par[f(i)]=f(key.get(k));else key.set(k,i)}for(let i=0;i<ix.length;i+=3){par[f(ix[i])]=f(ix[i+1]);par[f(ix[i+1])]=f(ix[i+2])}
  const C=new Map();for(let i=0;i<n;i++){const r=f(i);let c=C.get(r);if(!c)C.set(r,c={v:[],b:new T.Box3()});c.v.push(i);c.b.expandByPoint(V3().fromBufferAttribute(p,i))}
  const all=[...C.values()],hub=all.map(c=>({c,s:c.b.getSize(V3()).length()})).filter(o=>o.s<.03&&o.c.v.length>=30).sort((a,b)=>a.s-b.s)[0];if(!hub)return null;const O=hub.c.b.getCenter(V3());
  // widest horizontal axis of the dial gives the plane of the clock
  const dial=all.sort((a,b)=>b.v.length-a.v.length)[0],pts=dial.v.map(i=>V3().fromBufferAttribute(p,i).sub(dial.b.getCenter(V3())));let sxx=0,sxz=0,szz=0;for(const v of pts){sxx+=v.x*v.x;sxz+=v.x*v.z;szz+=v.z*v.z}const a=.5*Math.atan2(2*sxz,sxx-szz),X=V3(Math.cos(a),0,Math.sin(a)),N=V3(-X.z,0,X.x);if(N.dot(O.clone().sub(dial.b.getCenter(V3())))<0)N.negate();X.crossVectors(V3(0,1,0),N); // X = right as seen by the reader
  const hands=[];for(const c of all){if(c===dial||c.v.length>220||c.v.length<12)continue;let tip=null,L=0,near=1;for(const i of c.v){const v=V3().fromBufferAttribute(p,i).sub(O),x=v.dot(X),y=v.y,l=Math.hypot(x,y);near=Math.min(near,l);if(l>L){L=l;tip=[x,y]}}if(near<.03&&L>.06&&L<.17&&c.b.getSize(V3()).length()<.24)hands.push({v:c.v,L,a:Math.atan2(tip[0],tip[1])})}
  if(hands.length!==3)return null;const sec=hands.sort((a,b)=>b.v.length-a.v.length)[0],[hr,mn]=hands.slice(1).sort((a,b)=>a.L-b.L),set=[[hr,0],[mn,1],[sec,2]],map=new Map();let k=0;for(const[h,i]of set)for(const v of h.v)map.set(v,[k++,i]);
  const hg=new T.BufferGeometry(),pos=new Float32Array(k*3),loc=new Float32Array(k*3),id=new Uint8Array(k),idx=[];for(const[v,[j,i]]of map){const q=V3().fromBufferAttribute(p,v).sub(O),x=q.dot(X),y=q.y,z=q.dot(N),t=set[i][0].a,c=Math.cos(t),s=Math.sin(t);loc.set([x*c-y*s,x*s+y*c,z+i*.0004],j*3);id[j]=i}
  for(const nm in g.attributes){if(nm==='position')continue;const at=g.attributes[nm],A=new Float32Array(k*at.itemSize);for(const[v,[j]]of map)for(let c=0;c<at.itemSize;c++)A[j*at.itemSize+c]=at.getComponent(v,c);hg.setAttribute(nm,new T.BufferAttribute(A,at.itemSize))}
  for(let i=0;i<ix.length;i+=3)if(map.has(ix[i])){idx.push(map.get(ix[i])[0],map.get(ix[i+1])[0],map.get(ix[i+2])[0]);ix[i+1]=ix[i+2]=ix[i]}g.index.needsUpdate=true;hg.setIndex(idx);const at=new T.BufferAttribute(pos,3);at.setUsage(T.DynamicDrawUsage);hg.setAttribute('position',at);
  const h=new T.Mesh(hg,m.material);h.matrixAutoUpdate=false;h.renderOrder=m.renderOrder;scene.add(h);let shown=-1,since=0;
  const put=()=>{const d=new Date(),S=d.getSeconds(),ms=d.getMilliseconds()/1000,k_=Math.min(1,ms/.16),tick=S-1+k_+Math.sin(k_*Math.PI)*.22,mi=d.getMinutes()+S/60,ho=d.getHours()%12+mi/60,an=[ho/12,mi/60,tick/60].map(v=>v*Math.PI*2);const cs=an.map(Math.cos),sn=an.map(Math.sin);
    for(let j=0;j<k;j++){const i=id[j],x=loc[j*3],y=loc[j*3+1],z=loc[j*3+2],rx=x*cs[i]+y*sn[i],ry=-x*sn[i]+y*cs[i];pos[j*3]=O.x+X.x*rx+N.x*z;pos[j*3+1]=O.y+ry;pos[j*3+2]=O.z+X.z*rx+N.z*z}at.needsUpdate=true;return ms<.2};
  put();h.geometry.computeBoundingSphere();h.geometry.boundingSphere.radius=.3;return dt=>{since+=dt;const s=Math.floor(Date.now()/1000);if(s!==shown||since<.25){if(s!==shown){shown=s;since=0}put()}}}
