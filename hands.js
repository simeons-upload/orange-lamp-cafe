// hands.js: the player's right hand, knitted sleeve and stoneware mug.
//   const HD = createHands(R, U, aniso)            U = shared uniforms of world.js; everything hidden until its files have arrived
//   HD.cup (Group: mug + drink, handle at +x)      HD.arm (Group: skin + sleeve, world space)
//   HD.fill(texture)  HD.level(y)                  picture and height of the drink
//   HD.update(dt, S)                               S = {cam, yaw, pitch, mode:'none'|'take'|'hold'|'tap', k (0..1 of take / tap), at:Vector3 (tap), sun:pipe.sunShadow}
// The grip was solved offline: when held, hand = cup * grip, so fingers and handle always fit.
import * as T from 'three';
const v3=(a=0,b=0,c=0)=>new T.Vector3(a,b,c),cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),sm=(a,b,x)=>{x=cl((x-a)/(b-a));return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t;
const LIGHT=N=>`#define NP ${N}
uniform vec3 sunW;uniform highp sampler2DArray uPr;uniform vec3 uPp[NP],uPa[NP],uPb[NP];uniform vec4 uPs[NP];uniform float uOn,uSun;uniform highp sampler2DShadow tSun;uniform mat4 uSunM;
varying vec3 vP,vN,vT,vB;varying vec2 vU;varying vec4 vA;
vec2 oct(vec3 d){d/=abs(d.x)+abs(d.y)+abs(d.z);vec2 o=d.xz;if(d.y<0.)o=(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);return o*.5+.5;}
vec3 probe(int i,vec3 R,float r){vec3 p=clamp(vP,uPa[i]+.01,uPb[i]-.01),q=1./(R+vec3(equal(R,vec3(0.)))*1e-5),m=max((uPb[i]-p)*q,(uPa[i]-p)*q);float t=min(m.x,min(m.y,m.z));vec3 d=p+R*t-uPp[i];
  r*=mix(1.,clamp(t/length(d),.4,1.),1.-r);float l=min(r*(1.2-.2*r)*6.,6.),s=exp2(9.-l);return textureLod(uPr,vec3((oct(d)*(s-1.)+.5)/s,float(i)),l).rgb;}
ivec2 id;float w1;vec4 sh;
void pick(){vec3 w=vec3(1e-4,0.,0.);id=ivec2(0);for(int i=0;i<NP;i++){vec3 d=(vP-uPp[i])*vec3(1.,.5,1.);float k=1./(dot(d,d)+.6);if(k>w.x){w=vec3(k,w.xy);id=ivec2(i,id.x);}else if(k>w.y){w=vec3(w.x,k,w.y);id.y=i;}else if(k>w.z)w.z=k;}
  float a=w.x-w.z+1e-5;w1=max(w.y-w.z,0.);w1/=a+w1;sh=uPs[id.x]*(1.-w1)+uPs[id.y]*w1;}
vec3 env(vec3 R,float r){vec3 e=probe(id.x,R,r);if(w1>.02)e=mix(e,probe(id.y,R,r),w1);return e;}
float amb(vec3 N){return max(sh.x+dot(sh.yzw,N),.12*sh.x);}
vec3 tint(vec3 N){vec3 c=env(N,1.);return c/max(dot(c,vec3(.3,.59,.11)),.02);}
float ggx(float nh,float nv,float nl,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.14159*d*d)*.25/(mix(nl*nv*2.,nl+nv,a)*.5+1e-4)*nl;}
vec3 fres(float r,float nv,vec3 F0){vec4 e=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);vec2 ab=vec2(-1.04,1.04)*(min(e.x*e.x,exp2(-9.28*nv))*e.x+e.y)+e.zw;return F0*ab.x+ab.y;}
float so(float nv,float o,float a){return clamp(pow(nv+o,exp2(-16.*a-1.))-1.+o,0.,1.);}
float sunlit(){if(uSun<=0.)return 0.;vec4 h=uSunM*vec4(vP,1.);if(any(lessThan(h.xyz,vec3(0.)))||any(greaterThan(h.xyz,vec3(1.))))return 0.;vec2 t=.8/vec2(textureSize(tSun,0));float z=h.z-.0006;return(textureLod(tSun,vec3(h.xy+vec2(-t.x,-t.y),z),0.)+textureLod(tSun,vec3(h.xy+vec2(-t.x,t.y),z),0.)+textureLod(tSun,vec3(h.xy+vec2(t.x,-t.y),z),0.)+textureLod(tSun,vec3(h.xy+t,z),0.))*.25*uSun;}
uniform mat4 uCupI;uniform float uCup; // the mug's own shadow, worked out from its shape: on the fingers, and of the rim on the drink
float cupShade(float in_){if(uCup<=0.)return 1.;vec3 p=(uCupI*vec4(vP,1.)).xyz,l=mat3(uCupI)*sunW;if(in_>.5){float t=(.0905-p.y)/max(l.y,.02);return smoothstep(.0415,.034,length(p.xz+l.xz*t));}
  float t=-dot(p.xz,l.xz)/max(dot(l.xz,l.xz),1e-4);if(t<=0.)return 1.;float d=length(p.xz+l.xz*t),y=p.y+l.y*(t-.025);return 1.-(1.-smoothstep(.035,.047,d))*(1.-smoothstep(.080,.102,y))*uCup;}
const vec3 SUN=vec3(2.75,2.30,1.82),SUNS=vec3(11.,9.1,6.8);
`;
const SKINV=`uniform mat4 uB[18];uniform float uG,uPS;attribute vec4 corr,nh,tan,bi,bw,ao;varying vec3 vP,vN,vT,vB;varying vec2 vU;varying vec4 vA;
void main(){vec3 p=position*uPS+corr.xyz*.01*uG,n=mix(normal,nh.xyz,uG);mat4 m=uB[int(bi.x)]*bw.x+uB[int(bi.y)]*bw.y+uB[int(bi.z)]*bw.z+uB[int(bi.w)]*bw.w;vec4 w=m*vec4(p,1.);
  vP=w.xyz;vN=mat3(m)*n;vT=mat3(m)*tan.xyz;vB=cross(vN,vT);vU=uv;vA=vec4(mix(ao.y,ao.x,uG),ao.z*.03,0.,0.);gl_Position=projectionMatrix*viewMatrix*w;}`;
const SKINF=`uniform sampler2D tC,tD;
void main(){pick();vec3 V=normalize(cameraPosition-vP),G=normalize(vN),Tn=normalize(vT),Bn=normalize(vB);vec3 al=texture2D(tC,vU).rgb;vec4 d=texture2D(tD,vU);vec2 b=(d.xy-.50196)*2.;float va=clamp(d.w*.25-dot(b,b),0.,.2);
  vec3 N=normalize(G+(Tn*b.x+Bn*b.y)*1.5);float nv=max(dot(N,V),.03),o=vA.x,th=vA.y*1000.;
  // red light spreads far under the skin, blue hardly at all: each colour sees its own softened surface
  vec3 Nr=normalize(mix(G,N,.30)),Ng=normalize(mix(G,N,.62)),Nb=mix(G,N,.85);vec3 E=vec3(amb(Nr),amb(Ng),amb(Nb))*mix(vec3(1.),tint(G),.85),AO=pow(vec3(o),vec3(.62,.92,1.05));
  float s=sunlit()*cupShade(0.),s0=s;vec3 nl=vec3(dot(Nr,sunW),dot(Ng,sunW),dot(Nb,sunW)),wr=vec3(.30,.12,.07),dl=clamp((nl+wr)/(1.+wr),0.,1.);dl*=dl*.35+.65;s*=smoothstep(.22,.62,o+.25*nl.g);
  vec3 col=al*(E*AO+SUN*dl*s);
  // light that comes through thin flesh
  vec3 tr=exp(-th*vec3(.26,.72,1.05));float bl=clamp((dot(-G,sunW)+.35)/1.35,0.,1.);col+=tr*vec3(.95,.42,.28)*al*(SUN*bl*bl*smoothstep(.0,.25,o)*s0*1.2+vec3(amb(-G))*.35*AO);
  float ro=clamp(d.z,.2,1.),a=min(sqrt(pow(ro,4.)+va*.5),1.);ro=sqrt(a);vec3 R=reflect(-V,N),F=fres(ro,nv,vec3(.028));float q=so(nv,o,a)*clamp(1.+1.4*dot(R,G),0.,1.);
  col*=1.-F.g;col+=mix(env(R,ro),env(R,ro*.62),.22)*F*q;
  vec3 H=normalize(V+sunW);float nh=max(dot(N,H),0.),n2=max(dot(N,sunW),0.);vec3 sp=SUNS*(.028+.97*pow(1.-max(dot(V,H),0.),5.))*(ggx(nh,nv,n2,a)*.78+ggx(nh,nv,n2,a*.38)*.22)*s;col+=sp/(1.+sp.r*.18);
  gl_FragColor=vec4(col,1.);}`;
const WOOLV=`uniform mat4 uB[18];attribute vec4 tan,ao;varying vec3 vP,vN,vT,vB;varying vec2 vU;varying vec4 vA;
void main(){float k=ao.w;float e=smoothstep(.40,.60,ao.z);mat4 m=(uB[0]*(1.-k)+uB[1]*k)*(1.-e)+uB[17]*e;vec4 w=m*vec4(position*.6,1.);vP=w.xyz;vN=mat3(m)*normal;vT=mat3(m)*tan.xyz;vB=cross(vN,vT)*tan.w;vU=uv;vA=ao;gl_Position=projectionMatrix*viewMatrix*w;}`;
const WOOLF=`uniform sampler2D tC,tD;uniform vec3 uC1,uC2;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
void main(){pick();vec3 V=normalize(cameraPosition-vP),G=normalize(vN)*(gl_FrontFacing?1.:-1.),Tn=normalize(vT),Bn=normalize(vB);float c=smoothstep(.35,.65,vA.y);vec4 d=mix(texture2D(tC,vU),texture2D(tD,vU),c);vec2 b=(d.xy-.50196)*2.;
  vec3 N=normalize(G+(Tn*b.x+Bn*b.y)*1.5);float nv=max(dot(N,V),.03),ka=d.z*d.z,o=vA.x*(.18+.82*ka);
  // heather yarn: dark and light fibres twisted together, a slow drift from skein to skein
  float f=vn(vU*vec2(46.,150.)),g=vn(vU*vec2(17.,38.)+7.),h=vn(vU*vec2(150.,310.)),z=(gl_FrontFacing?1.:.45);vec3 al=mix(uC1,uC2,clamp(.42+(f-.5)*.42+(g-.5)*.30+(d.w-.5)*.6,0.,1.));al*=.88+.24*h;al*=.94+.12*vn(vU*vec2(3.,1.7));
  vec3 E=vec3(amb(normalize(mix(G,N,.8))))*mix(vec3(1.),tint(G),.85);float s=sunlit()*cupShade(0.)*smoothstep(.15,.5,o),nl=clamp((dot(N,sunW)+.18)/1.18,0.,1.);
  vec3 L=E*pow(vec3(o),vec3(.9))*z+SUN*nl*s;float rim=pow(1.-nv,3.);vec3 col=al*L+L*(al*.5+.035)*rim*.9*ka+env(reflect(-V,N),.95)*.018*o;
  gl_FragColor=vec4(col,1.);}`;
const MUGV=`uniform float uG;attribute vec4 tan,ao;varying vec3 vP,vN,vT,vB;varying vec2 vU;varying vec4 vA;varying float vY;
void main(){vec4 w=modelMatrix*vec4(position*.6,1.);vP=w.xyz;mat3 m=mat3(modelMatrix);vN=m*normal;vT=m*tan.xyz;vB=cross(vN,vT)*tan.w;vU=uv;vY=position.y*.6;vA=vec4(mix(ao.y,ao.x,uG),ao.zw,0.);gl_Position=projectionMatrix*viewMatrix*w;}`;
const MUGF=`uniform sampler2D tC,tD;uniform float uLv;uniform vec3 uLc;varying float vY;
void main(){pick();vec3 V=normalize(cameraPosition-vP),G=normalize(vN),Tn=normalize(vT),Bn=normalize(vB);vec3 al=texture2D(tC,vU).rgb;vec4 d=texture2D(tD,vU);vec2 b=(d.xy-.50196)*2.;float va=clamp(d.w*.25-dot(b,b),0.,.2);
  vec3 N=normalize(G+Tn*b.x+Bn*b.y);float nv=max(dot(N,V),.03),o=vA.x,ro=clamp(d.z,.07,1.),in_=vA.y;
  float fw=min((dot(dFdx(vN),dFdx(vN))+dot(dFdy(vN),dFdy(vN)))*.3,.05),a=min(sqrt(pow(ro,4.)+va*.4+fw),1.);ro=sqrt(a);
  float wet=in_*smoothstep(.007,.0,vY-uLv);al=mix(al,al*mix(vec3(1.),uLc,.75),wet); // the drink colours the glaze just above it
  vec3 AO=pow(vec3(o),mix(vec3(1.),1.-al*.55,.8)),E=amb(N)*mix(vec3(1.),tint(G),.85);float s=sunlit();float nl=max(dot(N,sunW),0.);s*=in_>.5?cupShade(1.):smoothstep(.2,.55,o+.3*nl);
  vec3 R=reflect(-V,N),F=fres(ro,nv,vec3(.045));float q=so(nv,o,a)*clamp(1.+1.4*dot(R,G),0.,1.)*mix(1.,.35,in_);
  vec3 col=al*(E*AO+SUN*nl*s)*(1.-F.g)+env(R,ro)*F*q;vec3 H=normalize(V+sunW);vec3 sp=SUNS*(.045+.95*pow(1.-max(dot(V,H),0.),5.))*ggx(max(dot(N,H),0.),nv,nl,a)*s;col+=sp/(1.+sp.r*.18);
  gl_FragColor=vec4(col,1.);}`;
const LIQV=`varying vec3 vP,vN,vT,vB;varying vec2 vU;varying vec4 vA;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;vT=vB=vec3(0.);vA=vec4(1.);vU=uv;gl_Position=projectionMatrix*viewMatrix*w;}`;
const LIQF=`uniform sampler2D tC;uniform float uLv;
void main(){pick();vec3 V=normalize(cameraPosition-vP),G=normalize(vN);vec2 c=vU*2.-1.;float r=length(c),dp=clamp((.0905-uLv)/.04,.3,2.),o=mix(1.-.30*dp,1.-.62*min(dp,1.4),smoothstep(.55,1.,r));vec3 al=texture2D(tC,vU).rgb;al=mix(vec3(dot(al,vec3(.3,.59,.11))),al,.80);
  vec3 N=normalize(G-vec3(c.x,0.,-c.y)*smoothstep(.90,1.,r)*.55);float l=dot(texture2D(tC,vU,2.).rgb,vec3(.33));N=normalize(N+vec3(dFdx(l),0.,dFdy(l))*.0);float nv=max(dot(N,V),.03);
  vec3 E=amb(N)*mix(vec3(1.),tint(G),.85);float s=sunlit()*cupShade(1.);vec3 R=reflect(-V,N);float ro=.16+.16*smoothstep(.45,.8,l);vec3 F=fres(ro,nv,vec3(.022));
  gl_FragColor=vec4(al*(E*pow(vec3(o),1.-al*.5)+SUN*max(dot(N,sunW),0.)*s)*(1.-F.g)+env(R,ro)*F*mix(.45,.9,nv),1.);}`;
// one pass per picture: three grey squares (normal x, normal y, roughness) -> rgba with the spread of the bumps in alpha, so far away bumps turn into roughness
function unpack(R,t,mode,aniso){const im=t.image,w=im.width,n=mode?4:3,h=im.height/n,rt=new T.WebGLRenderTarget(w,h,{depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,anisotropy:aniso,wrapS:T.RepeatWrapping,wrapT:mode?T.RepeatWrapping:T.ClampToEdgeWrapping});
  const m=new T.ShaderMaterial({uniforms:{t:{value:t}},depthTest:false,depthWrite:false,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`uniform sampler2D t;void main(){ivec2 p=ivec2(gl_FragCoord.xy);int h=${h};float x=texelFetch(t,p+ivec2(0,h*${n-1}),0).r,y=texelFetch(t,p+ivec2(0,h*${n-2}),0).r,r=texelFetch(t,p+ivec2(0,h*${n-3}),0).r;${mode?'float a=texelFetch(t,p,0).r;':'vec2 b=vec2(x,y)*2.-1.00392;float a=min(dot(b,b)*4.,1.);'}gl_FragColor=vec4(x,y,r,a);}`});
  const s=new T.Scene(),q=new T.Mesh(new T.PlaneGeometry(2,2),m),o=R.getRenderTarget(),tm=R.toneMapping,ac=R.autoClear;q.frustumCulled=false;s.add(q);R.toneMapping=T.NoToneMapping;R.setRenderTarget(rt);R.render(s,new T.OrthographicCamera());R.setRenderTarget(o);R.toneMapping=tm;R.autoClear=ac;m.dispose();q.geometry.dispose();t.dispose();return rt.texture}
export function createHands(R,U,aniso=8){
  const cup=new T.Group(),arm=new T.Group(),NP=U.uPp.value.length;cup.visible=arm.visible=false;
  const one=(r,g,b)=>{const t=new T.DataTexture(new Uint8Array([r,g,b,255]),1,1);t.needsUpdate=true;return t},grey=one(200,190,175),flat=one(128,128,128);
  const dt=new T.DepthTexture(1,1);dt.compareFunction=T.LessEqualCompare;const noSun=new T.WebGLRenderTarget(1,1,{depthTexture:dt});R.initRenderTarget?.(noSun);
  const sunT={value:dt},sunM={value:new T.Matrix4()},sunK={value:0},bones=Array.from({length:18},()=>new T.Matrix4()),cupI={value:new T.Matrix4()},cupK={value:0},uB={value:bones},uG={value:0};
  const mat=(vs,fs,u)=>new T.ShaderMaterial({vertexShader:vs,fragmentShader:LIGHT(NP)+fs,uniforms:{...U,tSun:sunT,uCupI:cupI,uCup:cupK,uSunM:sunM,uSun:sunK,uB,uG,...u}});
  const M={skin:mat(SKINV,SKINF,{tC:{value:grey},tD:{value:flat},uPS:{value:.25}}),wool:mat(WOOLV,WOOLF,{tC:{value:flat},tD:{value:flat},uC1:{value:new T.Color('#1d2733')},uC2:{value:new T.Color('#5d6f80')}}),
    mug:mat(MUGV,MUGF,{tC:{value:grey},tD:{value:flat},uLv:{value:.078},uLc:{value:new T.Color('#a9682f')}}),liq:mat(LIQV,LIQF,{tC:{value:grey},uLv:{value:.078}})};
  M.wool.side=T.DoubleSide;
  const liquid=new T.Mesh(new T.CircleGeometry(.0394,48),M.liq);liquid.rotation.x=-Math.PI/2;liquid.position.y=.078;cup.add(liquid);
  const spot=new T.Mesh(new T.PlaneGeometry(.26,.26),new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.CustomBlending,blendSrc:T.ZeroFactor,blendDst:T.OneMinusSrcAlphaFactor,blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,vertexShader:'varying vec2 u;void main(){u=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 u;void main(){float r=length(u),h=length(vec2(max(abs(u.x-.062)-.012,0.),u.y));float a=.80*exp(-max(r-.030,0.)*62.)+.22*exp(-max(r-.04,0.)*22.);a=max(a,.22*exp(-h*90.));gl_FragColor=vec4(0.,0.,0.,a*smoothstep(.13,.09,r));}'}));spot.rotation.x=-Math.PI/2;spot.position.y=.0012;spot.renderOrder=4;spot.visible=false;cup.add(spot);
  const drinks=[0,1,2,3].map(i=>Object.assign(new T.TextureLoader().load('tex/drink'+i+'.webp',t=>R.initTexture(t)),{colorSpace:T.SRGBColorSpace,anisotropy:aniso}));let rig=null,meshes={},ready=null;
  const A=(B,n,[ty,o,c,s,nm])=>new T.BufferAttribute(new({int16:Int16Array,int8:Int8Array,uint8:Uint8Array,uint16:Uint16Array,float32:Float32Array})[ty](B,o,c),s,!!nm);
  ready=(async()=>{const tl=new T.TextureLoader(),[bin,...tx]=await Promise.all([fetch('hands.bin').then(async r=>{const b=await r.arrayBuffer(),h=new Uint8Array(b,0,2);return h[0]===31&&h[1]===139?new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():b}),...['hand_c','hand_n','mug_c','mug_n','wool','rib'].map(n=>tl.loadAsync('tex/'+n+'.webp'))]);
    const n=new Uint32Array(bin,0,1)[0],J=JSON.parse(new TextDecoder().decode(new Uint8Array(bin,4,n))),D=bin.slice(4+n);rig=J.rig;
    const geo=k=>{const g=new T.BufferGeometry();for(const a in J[k])a==='index'?g.setIndex(A(D,a,J[k][a])):g.setAttribute(a,A(D,a,J[k][a]));return g};
    const col=t=>{t.colorSpace=T.SRGBColorSpace;t.anisotropy=aniso;t.wrapS=T.RepeatWrapping;R.initTexture(t);return t},dat=(t,m)=>{t.generateMipmaps=false;t.minFilter=t.magFilter=T.NearestFilter;return unpack(R,t,m,aniso)};
    M.skin.uniforms.tC.value=col(tx[0]);M.skin.uniforms.tD.value=dat(tx[1]);M.mug.uniforms.tC.value=col(tx[2]);M.mug.uniforms.tD.value=dat(tx[3]);M.wool.uniforms.tC.value=dat(tx[4],1);M.wool.uniforms.tD.value=dat(tx[5],1);M.skin.uniforms.uPS.value=rig.ps;
    meshes.mug=new T.Mesh(geo('mug'),M.mug);cup.add(meshes.mug);for(const[k,m]of[['skin',M.skin],['sleeve',M.wool]]){const o=meshes[k]=new T.Mesh(geo(k),m);o.frustumCulled=false;o.matrixAutoUpdate=false;arm.add(o)}
    prep()})();
  // ------------------------------------------------ rig
  let grip,gripI,B,Jt,neutral,wrist,L2=.255;const L1=.30,q=new Float32Array(25),Tb=Array.from({length:17},()=>new T.Matrix4());
  function prep(){const r=rig.R,t=rig.t;grip=new T.Matrix4().set(r[0],r[1],r[2],t[0],r[3],r[4],r[5],t[1],r[6],r[7],r[8],t[2],0,0,0,1);wrist=v3(...rig.wrist);neutral=v3(...rig.arm);Jt=rig.J.map(f=>f.map(p=>v3(...p)));B=rig.B.map(f=>f.map(b=>b.map(a=>v3(...a))));q.set(rig.poses.rest)}
  const ew=v3(),sw=v3(),up_=v3(),fo=v3(),ub=new T.Matrix4(),m1=new T.Matrix4(),m2=new T.Matrix4(),m3=new T.Matrix4(),root=new T.Matrix4(),q1=new T.Quaternion(),q2=new T.Quaternion(),q3=new T.Quaternion(),q4=new T.Quaternion(),a1=v3(),a2=v3(),a3=v3(),a4=v3(),a5=v3(),s1=v3(),UP=v3(0,1,0),X=v3(1,0,0);
  const about=(ax,an,p,o)=>{o.makeRotationAxis(ax,an);const e=o.elements;e[12]=p.x-(e[0]*p.x+e[4]*p.y+e[8]*p.z);e[13]=p.y-(e[1]*p.x+e[5]*p.y+e[9]*p.z);e[14]=p.z-(e[2]*p.x+e[6]*p.y+e[10]*p.z);return o};
  function fingers(){for(let f=0;f<5;f++){const k=f*5,[s,d,l]=B[f][0],p=Jt[f][0];Tb[2+f*3].copy(about(d,q[k+1],p,m1)).multiply(about(s,q[k],p,m2)).multiply(about(l,q[k+2],p,m3));for(let i=1;i<3;i++)Tb[2+f*3+i].copy(Tb[1+f*3+i]).multiply(about(B[f][i][0],q[k+2+i],Jt[f][i],m1))}}
  const tip=(f,o)=>o.copy(Jt[f][3]).applyMatrix4(Tb[4+f*3]);
  function limb(S){ // forearm towards an elbow that hangs from the shoulder, never bent further than a wrist can
    const c=Math.cos(S.yaw),s=Math.sin(S.yaw),e=S.cam.position; // plan yaw -> three: forward = (cos,0,-sin), right = (sin,0,cos)
    const w=a1.copy(wrist).applyMatrix4(root),sh=a2.set(e.x+s*.20-c*.13,e.y-.27,e.z+c*.20+s*.13),d=a3.copy(w).sub(sh);let l=d.length();const mx=(L1+L2)*.985;if(l>mx){sh.addScaledVector(d,(l-mx)/l);l=mx}d.copy(w).sub(sh).normalize();
    const x=(L1*L1-L2*L2+l*l)/(2*l),h=Math.sqrt(Math.max(0,L1*L1-x*x)),pole=a4.set(s*.55-c*.25,-1,c*.55+s*.25);pole.addScaledVector(d,-pole.dot(d)).normalize();sw.copy(sh);const el=sh.addScaledVector(d,x).addScaledVector(pole,h);
    ew.copy(el);const dir=el.sub(w).normalize();q1.setFromRotationMatrix(root).invert();dir.applyQuaternion(q1);q2.setFromUnitVectors(neutral,dir);const an=2*Math.acos(cl(Math.abs(q2.w))),mxA=.85;if(an>mxA){q3.identity();q3.slerp(q2,(mxA+(an-mxA)*.25)/an);q2.copy(q3)}
    m1.makeRotationFromQuaternion(q2);const E=m1.elements;E[12]=wrist.x-(E[0]*wrist.x+E[4]*wrist.y+E[8]*wrist.z);E[13]=wrist.y-(E[1]*wrist.x+E[5]*wrist.y+E[9]*wrist.z);E[14]=wrist.z-(E[2]*wrist.x+E[6]*wrist.y+E[10]*wrist.z);Tb[0].copy(m1);up_.copy(sw).sub(ew).normalize();fo.copy(neutral).applyQuaternion(q2).transformDirection(root);q3.setFromUnitVectors(fo,up_);ub.makeRotationFromQuaternion(q3);a5.copy(neutral).multiplyScalar(L2).add(wrist).applyMatrix4(m1).applyMatrix4(root);const U_=ub.elements;U_[12]=a5.x-(U_[0]*a5.x+U_[4]*a5.y+U_[8]*a5.z);U_[13]=a5.y-(U_[1]*a5.x+U_[5]*a5.y+U_[9]*a5.z);U_[14]=a5.z-(U_[2]*a5.x+U_[6]*a5.y+U_[10]*a5.z);bones[17].copy(ub).multiply(root).multiply(m1)}
  let time=0;
  const api={cup,arm,liquid,ready,M,get ok(){return !!rig},hold:.72,drink(i){this.fill(drinks[i],['#c08a58','#e2c49c','#8a5426','#6b3a22'][i])},fill(t,c){M.liq.uniforms.tC.value=t;if(c)M.mug.uniforms.uLc.value.set(c)},level(y){liquid.position.y=y;M.mug.uniforms.uLv.value=M.liq.uniforms.uLv.value=y},
    update(dt,S){const st=S.sun,tex=st?.texture;if(tex){sunT.value=tex;sunM.value.copy(st.matrix);sunK.value=1}else{sunT.value=dt_;sunK.value=0}
      spot.visible=!!S.stand;cupK.value=cup.visible&&!S.stand||S.mode==='take'?1:0;if(cupK.value)cupI.value.copy(cup.matrixWorld).invert();if(!rig||S.mode==='none'){arm.visible=false;uG.value=0;return}arm.visible=true;time+=dt;const P=rig.poses,k=S.k||0,c=Math.cos(S.yaw),s=Math.sin(S.yaw);
      let g=1;const w=n=>Math.sin(time*.9+n*1.7)*.5+Math.sin(time*.37+n*2.9)*.5;
      if(S.mode==='hold'){for(let i=0;i<25;i++)q[i]=P.hold[i];root.multiplyMatrices(cup.matrixWorld,grip)}
      else if(S.mode==='take'){ // k in seconds: come in open, close on the handle, then lift
        const a=sm(0,.52,k),b=sm(.46,.72,k);g=sm(.56,.74,k);for(let i=0;i<25;i++)q[i]=mix(mix(P.rest[i],P.reach[i],a),P.hold[i],b);
        // start low at the right of the body; the last stretch goes along the handle
        const e=1-a,p=1-b;m1.makeTranslation(.050*p,.006*p,.012*p);root.multiplyMatrices(cup.matrixWorld,m1).multiply(grip);a5.set(s*.16-c*.30,-.34,c*.16+s*.30).multiplyScalar(e*(1-.25*Math.sin(Math.PI*a)));root.elements[12]+=a5.x;root.elements[13]+=a5.y;root.elements[14]+=a5.z}
      else{ // tap: k 0..1, finger tip meets the point at .5
        g=0;for(let i=0;i<25;i++)q[i]=mix(P.rest[i],P.tap[i],sm(0,.3,k));const push=sm(.30,.47,k)*(1-sm(.53,.68,k)),e=1-sm(0,.42,k)+sm(.60,1,k);q[5]+=.05*push;fingers();tip(1,a1);
        // palm down, fingers forward and a little down, turned in
        a2.set(-c,0,s).multiplyScalar(.80).addScaledVector(UP,-.42).addScaledVector(a4.set(s,0,c),.42).normalize();a3.set(-s,0,-c).addScaledVector(UP,.35);a3.addScaledVector(a2,-a3.dot(a2)).normalize();a4.crossVectors(a2,a3);
        root.makeBasis(a3,a4,a2);a5.copy(a1).applyMatrix4(root);const f=.05*(1-push);root.setPosition(S.at.x-a5.x-c*f+(s*.14-c*.30)*e,S.at.y-a5.y+.012*(1-push)-.40*e,S.at.z-a5.z+s*f+(c*.14+s*.30)*e)}
      // living fingers: hardly visible, never still
      q[0]+=.012*w(0);q[5]+=.006*w(1);q[10]+=.005*w(2);q[15]+=.014*w(3);q[20]+=.03*w(4);q[23]+=.03*w(5);
      fingers();limb(S);uG.value=g;Tb[1].identity();for(let i=0;i<17;i++)bones[i].multiplyMatrices(root,Tb[i])}};
  // shaders ready before the cup is first seen: the game draws into a picture, not to the screen, so they must be built for one
  api.warm=async(cam,scene)=>{await ready;const rt=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType}),v=[cup.visible,arm.visible,spot.visible],o=R.getRenderTarget(),go=[];R.setRenderTarget(rt);for(const g of[arm,cup])go.push(R.compileAsync(g,cam,scene));R.setRenderTarget(o);await Promise.all(go);
    const s=new T.Scene(),ps=[cup.parent,arm.parent],q=R.getRenderTarget(),fc=[...cup.children].map(m=>[m,m.frustumCulled]);fc.forEach(a=>a[0].frustumCulled=false);cup.visible=arm.visible=spot.visible=true;R.setRenderTarget(rt);for(const g of[cup,arm])s.add(g);R.render(s,cam);ps.forEach((p,i)=>p?.add([cup,arm][i]));[cup.visible,arm.visible,spot.visible]=v;fc.forEach(a=>a[0].frustumCulled=a[1]);R.setRenderTarget(q);rt.dispose()};
  const dt_=dt;return api}
