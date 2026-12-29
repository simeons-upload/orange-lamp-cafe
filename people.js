// The people of the café: skinned guests and baristas, lit by light baked for each of them.
// const people=await loadPeople({renderer,level,size:1024});scene.add(people.group);  each frame: people.update(dt,{x,y,eye},cam)
// people.seats = taken seat indexes, people.colliders = [[x,y,r],...] in plan metres
import * as T from 'three';
import {MeshoptDecoder as D} from './lib/meshopt_decoder.module.js';
const PB=84,TW=PB*3+16,LO=[-1.3,-1.6,-.1],EX=[2.6,2.6,2.2]; // bones per person, texels per row, box of the packed positions
// ------------------------------------------------ shaders
const VS=`precision highp float;precision highp int;
in vec4 aPos;in vec4 aMeta;in vec2 aUv;in vec4 aNor;in vec4 aBone;in vec4 aWgt;in vec4 aLit;
uniform highp sampler2D bones;
out vec3 vUv;out vec2 vD;out vec3 vN;out vec3 vW;out vec4 vL;flat out vec3 vK;out vec3 c0;out vec3 c1;out vec3 c2;out vec3 c3;out vec3 c4;out vec3 c5;
#define B(i) texelFetch(bones,ivec2(i,row),0)
void main(){int row=int(aMeta.w+.5);vec3 p=aPos.xyz*vec3(${EX.map(x=>x.toFixed(2))})+vec3(${LO.map(x=>x.toFixed(2))});
 vec4 a=vec4(0.),b=vec4(0.),c=vec4(0.);for(int k=0;k<4;k++){float w=aWgt[k];if(w>0.){int i=int(aBone[k]+.5)*3;a+=B(i)*w;b+=B(i+1)*w;c+=B(i+2)*w;}}
 vec4 q=vec4(p,1.);vec3 s=vec3(dot(a,q),dot(b,q),dot(c,q)),n=aNor.xyz;n=vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n));
 vec4 w=modelMatrix*vec4(s,1.);vW=w.xyz;vN=mat3(modelMatrix)*n;vUv=vec3(aUv,aMeta.x);vD=aMeta.y>1.5&&aMeta.y<2.5?aUv*2.-vec2(row%2,(row%4)/2):aUv; // the back of the head shares its colour layer with three others
vL=vec4(aLit.rgb*aLit.rgb*2.,aLit.a);
 // aMeta: colour layer, kind, data layer, person
 vK=vec3(aMeta.y,aMeta.z,aMeta.w);const int o=${PB*3};vec4 l0=B(o);float h=clamp((w.y-l0.w)/(B(o+6).w-l0.w),0.,1.);
 c0=mix(l0.rgb,B(o+6).rgb,h);c1=mix(B(o+1).rgb,B(o+7).rgb,h);c2=mix(B(o+2).rgb,B(o+8).rgb,h);c3=mix(B(o+3).rgb,B(o+9).rgb,h);c4=mix(B(o+4).rgb,B(o+10).rgb,h);c5=mix(B(o+5).rgb,B(o+11).rgb,h);
 gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS=`precision highp float;precision highp int;precision highp sampler2DArray;
in vec3 vUv;in vec2 vD;in vec3 vN;in vec3 vW;in vec4 vL;flat in vec3 vK;in vec3 c0;in vec3 c1;in vec3 c2;in vec3 c3;in vec3 c4;in vec3 c5;
uniform sampler2DArray col;uniform sampler2DArray dat;uniform vec3 sun;uniform vec3 sunE;uniform float gain;
out vec4 o;
uniform sampler2DArray bod;uniform sampler2DArray mic;uniform float frame;
vec3 amb(vec3 n){vec3 q=n*n;return (n.x>0.?c0:c1)*q.x+(n.z<0.?c2:c3)*q.z+(n.y>0.?c4:c5)*q.y;}
// the long soft sheen the windows put on hair
vec3 sheen(vec3 T,vec3 N,vec3 V,float fr,vec3 A,float ao){vec3 y=vec3(.2126,.7152,.0722),D=normalize(vec3(dot(c0-c1,y),.35*dot(c4+c5,y)+.02,dot(c3-c2,y)));float t=dot(T,normalize(D+V));return(amb(D)*pow(max(1.-t*t,0.),14.)*max(dot(N,D)*.6+.4,0.)+amb(reflect(-V,N))*fr*.5)*ao*(A*1.2+.045);}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.14159*d*d);}
void main(){int k=int(vK.x+.5);vec4 t=texture(col,vUv);if(k==0)t=texture(bod,vUv);vec3 V=normalize(cameraPosition-vW),N=normalize(vN),A=t.rgb;float al=1.;
#ifdef HAIR
 float mip=log2(max(length(dFdx(vUv.xy)),length(dFdy(vUv.xy)))*1024.+1e-6);al=t.a*(1.+max(mip,0.)*.18);al=smoothstep(.16,.78,al);
 // single hairs: the edge is dithered a little differently every frame and the temporal filter turns that into real softness
 float dn=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*mod(frame,32.),vec2(.06711056,.00583715))));al=clamp(al+(dn-.5)*.55,0.,1.);if(al<.25)discard;
#endif
 float gl=.25,sk=0.;
 if(vK.y<200.){vec4 d=texture(dat,vec3(vD,vK.y));vec2 b=(d.xy*2.-1.)*1.15;gl=d.z;sk=smoothstep(.45,.85,d.w);
  vec3 dx=dFdx(vW),dy=dFdy(vW);vec2 ux=dFdx(vD),uy=dFdy(vD);vec3 r1=cross(dy,N),r2=cross(N,dx),X=r1*ux.x+r2*uy.x,Y=r1*ux.y+r2*uy.y;float m=max(dot(X,X),dot(Y,Y));
  
  // pores on skin, threads on cloth
  vec3 mi=texture(mic,vec3(vD*(k==0?mix(34.,58.,sk):k==1?17.:34.),sk>.5?0.:1.)).rgb;float mk=k==0||sk>.5?1.:0.;b=vec2(b.x,-b.y)+(mi.xy-.502)*2.*mk*mix(.55,.42,sk);b.y=-b.y;A*=1.+(mi.z-.5)*mk*mix(.34,.22,sk);
  if(m>0.)N=normalize(N+(X*b.x-Y*b.y)*inversesqrt(m));}
 vec3 L=sun,H=normalize(L+V),R=reflect(-V,N);float nl=dot(N,L),nv=max(dot(N,V),.001),nh=max(dot(N,H),0.),fr=pow(1.-nv,5.),vis=vL.a;
 vec3 r=max(vL.rgb,vec3(.55*sk*(1.-smoothstep(1.,1.2,vW.y)))); // fingers resting on a table were baked black
 float ao=clamp(dot(r,vec3(.333))*1.35,0.,1.);
 // skin: light creeps past the terminator, red the furthest
 vec3 w=mix(vec3(0.),vec3(.34,.13,.06),sk);vec3 df=clamp((vec3(nl)+w)/(1.+w),0.,1.);df=mix(df,df*df*(3.-2.*df),sk*.25);
 vec3 E=amb(N)*r;E=mix(E,E*vec3(1.05,.985,.95)+amb(-N)*r*vec3(.05,.015,.008),sk);
 // skin and hair keep their drawing in full sun, and the shade side is a touch lighter and less orange than the walls make it
 vec3 sE=sunE*mix(1.,.50,sk);A=mix(A,mix(A,vec3(dot(A,vec3(.3,.59,.11))),.20)*1.04,sk);E*=mix(1.12,1.38,sk);
 vec3 c=A*(E+sE*df*vis);
 float f0=.028,ro=mix(.82,.42,gl);vec3 sp=vec3(0.);
 if(k==0||k==1||k==2){ro=mix(ro,mix(.62,.36,gl),sk);float a=ro*ro;sp=sunE*max(nl,0.)*vis*min(ggx(nh,a)*(f0+(1.-f0)*pow(1.-max(dot(V,H),0.),5.))*.8/(4.*max(nv,.25)),1.4);
  sp+=amb(R)*ao*ao*(f0*mix(1.,1.5,sk)+fr*.35*(1.-ro))*(1.-ro*.55);
  // cloth: short fibres catch light at grazing angles
  c+=(1.-sk)*A*amb(N)*r*pow(1.-nv,3.)*.55;
  if(k!=0&&sk<.99){float hf=1.-sk;c+=hf*E*.010;sp+=hf*sheen(normalize(vec3(0.,1.,0.)-N*N.y+vec3(1e-4)),N,V,fr,A,ao);}}
#ifdef HAIR
 {vec3 Tn=normalize(cross(N,cross(vec3(0.,1.,0.),N))+vec3(0.,.0001,0.));float th=dot(Tn,H),s=pow(max(1.-th*th,0.),40.);sp=(sunE*vis*max(nl*.7+.3,0.)*.10+amb(R)*ao*.42)*s*(A*2.4+.13);sp+=sheen(Tn,N,V,fr,A,ao);c=c*1.12+A*amb(R)*ao*.12;c+=A*sunE*vis*pow(max(dot(-V,L),0.),6.)*.35;}
#else
 if(k==4){ // eyes: darker under the lid, one crisp wet highlight from the brightest side
  vec3 y=vec3(.2126,.7152,.0722),D=normalize(vec3(dot(c0-c1,y),max(dot(c4-c5,y),0.)*.6+.25*dot(c0+c1+c2+c3,y)*.4+.02,dot(c3-c2,y)));c*=.74;
  float q=max(dot(R,D),0.);sp=(amb(D)*(smoothstep(.93,.985,q)*.55+pow(q,24.)*.05)+sunE*vis*smoothstep(.985,.997,dot(R,L))*2.)*min(ao*1.6,1.)+amb(R)*ao*(.02+fr*.3);}
 if(k==5){sp=amb(R)*ao*(.035+fr*.4)*.8+sunE*max(nl,0.)*vis*ggx(nh,.12)*.012;}
 if(k==6){c=A*.75+c*.05;sp=amb(R)*ao*(.03+fr*.5);}
#endif
 // bright sun keeps its detail on people instead of burning out
 {float l=dot(c,vec3(.25,.6,.15)),kn=mix(.62,.30,sk),sf=mix(.75,.34,sk);if(l>kn)c*=(kn+(1.-exp(-(l-kn)/sf))*sf)/l;}
 o=vec4((c+sp)*gain,al);}`;
// ------------------------------------------------ small quaternion maths on flat arrays, order w x y z
const mul=(o,i,a,j,b,k)=>{const w=a[j],x=a[j+1],y=a[j+2],z=a[j+3],W=b[k],X=b[k+1],Y=b[k+2],Z=b[k+3];o[i]=w*W-x*X-y*Y-z*Z;o[i+1]=w*X+x*W+y*Z-z*Y;o[i+2]=w*Y-x*Z+y*W+z*X;o[i+3]=w*Z+x*Y-y*X+z*W};
const rot=(o,i,q,j,x,y,z)=>{const w=q[j],a=q[j+1],b=q[j+2],c=q[j+3],u=2*(b*z-c*y),v=2*(c*x-a*z),t=2*(a*y-b*x);o[i]=x+w*u+b*t-c*v;o[i+1]=y+w*v+c*u-a*t;o[i+2]=z+w*t+a*v-b*u};
const cl=(x,a,b)=>x<a?a:x>b?b:x,rnd=(a,b)=>a+Math.random()*(b-a),wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const hash=n=>{const s=Math.sin(n*127.1)*43758.5453;return s-Math.floor(s)},nz=(t,s)=>{const i=Math.floor(t),f=t-i,u=f*f*(3-2*f);return(hash(i+s*17)*(1-u)+hash(i+1+s*17)*u)*2-1};
export async function loadPeople({renderer,level,base='',quality=2,skip=[],progress}={}){
  const gl=renderer.getContext(),size=quality?1024:512,bs=quality>1?2048:size,ds=quality>1?1024:512,get=async u=>{const r=await fetch(base+u);if(!r.ok)throw new Error(u+' '+r.status);return r.blob()};
  const binP=(async()=>{const b=await get('people.bin'),h=new Uint8Array(await b.slice(0,2).arrayBuffer());return new Uint8Array(h[0]===0x1f&&h[1]===0x8b?await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await b.arrayBuffer())})();
  const[B]=await Promise.all([binP,D.ready]),dv=new DataView(B.buffer,B.byteOffset),jl=dv.getUint32(4,true),M=JSON.parse(new TextDecoder().decode(B.subarray(8,8+jl))),off=8+jl,N=M.people.length;
  const raw=r=>{const s=B.subarray(off+r.o,off+r.o+r.l);if(r.k==='r')return s.slice();const o=new Uint8Array(r.n*r.s);r.k==='i'?D.decodeIndexBuffer(o,r.n,r.s,s):D.decodeVertexBuffer(o,r.n,r.s,s);return o};
  // ---------------- textures: two arrays, filled image by image so nothing big is ever held in memory
  const mk=(n,s,fmt)=>{const t=gl.createTexture();renderer.state.activeTexture(gl.TEXTURE0);renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,t);gl.texStorage3D(gl.TEXTURE_2D_ARRAY,Math.log2(s)+1,fmt,s,s,n);const a=gl.getExtension('EXT_texture_filter_anisotropic');gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(a)gl.texParameterf(gl.TEXTURE_2D_ARRAY,a.TEXTURE_MAX_ANISOTROPY_EXT,4);const e=new T.ExternalTexture(t);e.userData={t};return e};
  const nCol=N+M.heads+2+M.hairs.length,col=mk(nCol,size,gl.SRGB8_ALPHA8),bod=mk(N,bs,gl.SRGB8_ALPHA8),dat=mk(3*N,ds,gl.RGBA8),mic=mk(2,256,gl.RGBA8);
  const put=(tex,l,s,src)=>{renderer.state.activeTexture(gl.TEXTURE0);renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,tex.userData.t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_ROW_LENGTH,0);gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,0);
    src instanceof Uint8ClampedArray?gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,l,s,s,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(src.buffer)):gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,l,s,s,1,gl.RGBA,gl.UNSIGNED_BYTE,src)};
  const bmp=async(f,w,h)=>{const b=await get('tex/people/'+f+'.webp');return createImageBitmap(b,{resizeWidth:w,resizeHeight:h,resizeQuality:'high',premultiplyAlpha:'none',colorSpaceConversion:'none'})};
  const px=(im,w,h)=>{const c=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):Object.assign(document.createElement('canvas'),{width:w,height:h}),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);im.close?.();return x.getImageData(0,0,w,h).data};
  let done=0;const jobs=[],job=f=>jobs.push(async()=>{await f();progress?.(++done/jobs.length)});
  M.people.forEach((p,i)=>{if(skip.includes(p.id))return;
    for(const[a,s,z]of[[bod,'_b',bs],[col,'_f',size]])job(async()=>{const b=await bmp(p.id+s,z,z);put(a,i,z,b);b.close()});
    for(const[k,s]of[[0,'_bd'],[1,'_fd'],[2,'_hd']])job(async()=>{const d=px(await bmp(p.id+s,ds*4,ds),ds*4,ds),o=new Uint8ClampedArray(ds*ds*4);for(let y=0;y<ds;y++)for(let x=0;x<ds;x++){const q=(y*ds+x)*4,r=y*ds*16;for(let c=0;c<4;c++)o[q+c]=d[r+(c*ds+x)*4]}put(dat,3*i+k,ds,o)})});
  for(let i=0;i<M.heads;i++)job(async()=>{const b=await bmp('heads'+i,size,size);put(col,N+i,size,b);b.close()});
  ['eyes','props'].forEach((n,i)=>job(async()=>{const b=await bmp(n,size,size);put(col,N+M.heads+i,size,b);b.close()}));
  M.hairs.forEach((h,i)=>{if(skip.includes(h))return;job(async()=>{const[a,b]=await Promise.all([bmp(h+'_o',size,size),bmp(h+'_oa',size,size)]),c=px(a,size,size),d=px(b,size,size);for(let q=0;q<c.length;q+=4)c[q+3]=d[q];put(col,N+M.heads+2+i,size,c)})});
  {const q=jobs.slice(),run=async()=>{for(let j;j=q.shift();)await j()};await Promise.all(Array.from({length:6},run))}
  // micro surface, made here: 0 skin (pores and fine lines), 1 cloth (threads)
  for(let l=0;l<2;l++){const n=256,h=new Float32Array(n*n),o=new Uint8ClampedArray(n*n*4),W=i=>(i+n)%n;let z=l+7;const r=()=>(z=z*16807%2147483647)/2147483647;
    if(l)for(let y=0;y<n;y++)for(let x=0;x<n;x++){const a=x/8,b=y/8,o1=(Math.floor(a)+Math.floor(b))%2,u=Math.sin(Math.PI*(a%1)),v=Math.sin(Math.PI*(b%1));h[y*n+x]=(o1?u*(.55+.45*v):v*(.55+.45*u))*.9+r()*.12}
    else{for(let i=0;i<n*n;i++)h[i]=.8+r()*.06;for(let i=0;i<1500;i++){const X=r()*n,Y=r()*n,s=1.6+r()*2.6,e=.6+r()*.8,d=.18+r()*.3;for(let y=-6;y<=6;y++)for(let x=-6;x<=6;x++){const q=(x*x*e+y*y/e)/(s*s);h[W(Math.floor(Y)+y)*n+W(Math.floor(X)+x)]-=d*Math.exp(-q*1.6)}}}
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){const g=(a,b)=>h[W(y+b)*n+W(x+a)],k=l?1.6:1.5,nx=(g(-1,0)-g(1,0))*k,ny=(g(0,-1)-g(0,1))*k,m=1/Math.hypot(nx,ny,1),q=(y*n+x)*4;o[q]=nx*m*127+128;o[q+1]=ny*m*127+128;o[q+2]=cl(l?h[y*n+x]*.55+.22:h[y*n+x]*.6+.12,0,1)*255;o[q+3]=255}put(mic,l,n,o)}
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,mic.userData.t);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.REPEAT);
  for(const t of[col,bod,dat,mic]){renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,t.userData.t);gl.generateMipmap(gl.TEXTURE_2D_ARRAY)}
  // ---------------- shared bone texture: one row per person, its light at the end of the row
  const bd=new Float32Array(TW*N*4),bones=new T.DataTexture(bd,TW,N,T.RGBAFormat,T.FloatType);bones.magFilter=bones.minFilter=T.NearestFilter;bones.needsUpdate=true;
  const S=M.sun,un={bones:{value:bones},col:{value:col},dat:{value:dat},bod:{value:bod},mic:{value:mic},frame:{value:0},sun:{value:new T.Vector3(S[0],S[2],-S[1])},sunE:{value:new T.Vector3(...M.sunE)},gain:{value:1}};
  const m0=new T.ShaderMaterial({glslVersion:T.GLSL3,vertexShader:VS,fragmentShader:FS,uniforms:un}),m1=new T.ShaderMaterial({glslVersion:T.GLSL3,vertexShader:VS,fragmentShader:FS,uniforms:un,defines:{HAIR:1},side:T.DoubleSide,alphaToCoverage:true});m1.forceSinglePass=true;
  const group=new T.Group();group.name='people';group.matrixAutoUpdate=false;
  const geo=(g,pi)=>{const v=raw(g.v),n=g.v.n,u=new Uint16Array(v.buffer),i8=new Int8Array(v.buffer),P=new Uint16Array(n*4),A=new Uint8Array(n*4),U=new Uint16Array(n*2),R=new Int8Array(n*4),Bn=new Uint8Array(n*4),W=new Uint8Array(n*4),L=new Uint8Array(n*4);
    for(let i=0;i<n;i++){const b=i*28,s=i*14,q=i*4;for(let k=0;k<3;k++){P[q+k]=Math.round((g.lo[k]+u[s+k]/65535*g.ext[k]-LO[k])/EX[k]*65535);R[q+k]=i8[b+12+k]}A[q]=v[b+6];A[q+1]=v[b+7];A[q+2]=v[b+15];A[q+3]=pi;U[i*2]=u[s+4];U[i*2+1]=u[s+5];for(let k=0;k<4;k++){Bn[q+k]=v[b+16+k];W[q+k]=v[b+20+k];L[q+k]=v[b+24+k]}}
    const G=new T.BufferGeometry(),at=(n_,a,s,norm)=>G.setAttribute(n_,new T.BufferAttribute(a,s,norm));at('aPos',P,4,true);at('aMeta',A,4,false);at('aUv',U,2,true);at('aNor',R,4,true);at('aBone',Bn,4,false);at('aWgt',W,4,true);at('aLit',L,4,true);
    G.setIndex(new T.BufferAttribute(new Uint16Array(new Uint32Array(raw(g.i).buffer)),1));G.addGroup(0,g.nt-g.nh,0);if(g.nh)G.addGroup(g.nt-g.nh,g.nh,1);G.boundingSphere=new T.Sphere(new T.Vector3(0,-.2,.85),1.15);return G};
  const clip=c=>c&&{K:c.K,var:c.var,q:new Int16Array(raw(c.q).buffer),root:new Float32Array(raw(c.root).buffer),c:new Float32Array(raw(c.c).buffer),m:c.m?new Float32Array(raw(c.m).buffer):null,p:c.p?new Float32Array(raw(c.p).buffer):null};
  const ix=Object.fromEntries(M.bones.map((n,i)=>[n,i])),par=M.par,NB=80,ppl=[];
  M.people.forEach((p,i)=>{if(skip.includes(p.id))return;const s=new Float32Array(raw(p.skel).buffer),g=p.lod.map(x=>geo(x,i)),mesh=new T.Mesh(g[1],[m0,m1]),a=p.face+Math.PI/2,c=Math.cos(a),n=Math.sin(a);
    mesh.matrixAutoUpdate=false;mesh.matrix.set(c,-n,0,p.x, 0,0,1,0, -n,-c,0,-p.y, 0,0,0,1);mesh.name=p.id;mesh.layers.enable(1);group.add(mesh);
    const o=(i*TW+PB*3)*4;for(let k=0;k<12;k++){bd.set(p.cube[k],o+k*4);bd[o+k*4+3]=k<6?p.z[0]:p.z[1]}
    ppl.push({p,i,mesh,g,s,ca:c,sa:n,clip:clip(p.clip),talk:clip(p.talk),t:rnd(0,p.clip.K/10),tt:rnd(0,9),tw:0,acc:0,phase:i,
      yaw:0,pit:0,vy:0,vp:0,ey:0,ep:0,blink:0,bt:rnd(1,4),look:p.phone?{phone:1}:null,lt:rnd(p.phone?3:.5,p.phone?6:3),cool:rnd(0,3),speak:0,jaw:0,smile:0,head:[0,0,1.6],hw:[p.x,p.y,1.3],n:i*31.7})});
  // ---------------- what the people take from the light on the floor: soft contact and long sun shadows, baked (people.floorShadow.visible=false once the room itself is baked with them)
  let floorShadow=null;if(M.floor){const[w,l,a0,sx,sy]=M.floor,V=[],U=[],I=[],G=new T.BufferGeometry(),tx=new T.TextureLoader().load(base+'tex/people/floor.webp');tx.colorSpace=T.SRGBColorSpace;tx.generateMipmaps=false;tx.minFilter=T.LinearFilter;
    for(const o of ppl){const q=V.length/3;for(const[u,v]of[[0,0],[1,0],[1,1],[0,1]]){const a=(u-.5)*w,b=v*l+a0;V.push(o.p.x-sy*a+sx*b,.007,-(o.p.y+sx*a+sy*b));U.push((o.i+(u*79+.5)/80)/N,1-v)}I.push(q,q+1,q+2,q,q+2,q+3)}
    G.setAttribute('position',new T.Float32BufferAttribute(V,3));G.setAttribute('uv',new T.Float32BufferAttribute(U,2));G.setIndex(I);
    floorShadow=new T.Mesh(G,new T.MeshBasicMaterial({map:tx,transparent:true,depthWrite:false,toneMapped:false,fog:false,side:T.DoubleSide,blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.ZeroFactor,blendDst:T.SrcColorFactor,blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
    floorShadow.renderOrder=4;floorShadow.name='people_floor';floorShadow.matrixAutoUpdate=false;group.add(floorShadow)}
  // ---------------- one person's pose
  const lq=new Float32Array(NB*4),lq2=new Float32Array(NB*4),gq=new Float32Array(PB*4),gp=new Float32Array(PB*3),rt=new Float32Array(3),q0=new Float32Array(4),q1=new Float32Array(4),q2=new Float32Array(4),v0=new Float32Array(3),v1=new Float32Array(3),ex=new Float32Array(3);
  const sample=(c,t,o,r)=>{const f=(t*10)%c.K,i=Math.floor(f),u=f-i,K=c.K+1,a=(i+c.K-1)%c.K,b=i,d=i+1,e=(i+2)%c.K,u2=u*u,u3=u2*u,A=-.5*u3+u2-.5*u,Bb=1.5*u3-2.5*u2+1,C=-1.5*u3+2*u2+.5*u,E=.5*u3-.5*u2,q=c.q;o.set(c.c);
    for(let v=0;v<c.var.length;v++){const s=v*K*4,j=c.var[v]*4,A0=s+a*4,B0=s+b*4,C0=s+d*4,E0=s+e*4,sa=q[A0]*q[B0]+q[A0+1]*q[B0+1]+q[A0+2]*q[B0+2]+q[A0+3]*q[B0+3]<0?-A:A,se=q[E0]*q[C0]+q[E0+1]*q[C0+1]+q[E0+2]*q[C0+2]+q[E0+3]*q[C0+3]<0?-E:E;let l=0;
      for(let k=0;k<4;k++){const x=q[A0+k]*sa+q[B0+k]*Bb+q[C0+k]*C+q[E0+k]*se;o[j+k]=x;l+=x*x}l=1/Math.sqrt(l);o[j]*=l;o[j+1]*=l;o[j+2]*=l;o[j+3]*=l}
    for(let k=0;k<3;k++)r[k]=c.root[a*3+k]*A+c.root[b*3+k]*Bb+c.root[d*3+k]*C+c.root[e*3+k]*E};
  const NECK=ix.Neck,HEAD=ix.Head,JAW=ix.MJaw,EYES=[ix.LEye,ix.REye],TOP=[ix.LEyeBlinkTop,ix.REyeBlinkTop],BOT=[ix.LEyeBlinkBottom,ix.REyeBlinkBottom],COR=[ix.LMouthCorner,ix.RMouthCorner],LIP=[ix.MBottomLip,ix.LMouthBottom,ix.RMouthBottom],BROW=[ix.LInnerEyebrow,ix.RInnerEyebrow,ix.MMiddleEyebrow,ix.LOuterEyebrow,ix.ROuterEyebrow];
  const yp=(o,y,p)=>{const a=Math.cos(y/2),b=Math.sin(y/2),c=Math.cos(p/2),d=Math.sin(p/2);o[0]=a*c;o[1]=a*d;o[2]=b*d;o[3]=b*c}; // turn by y about z, then nod by p about x (p>0 looks down)
  const move=(k,s,x,y,z)=>{rot(ex,0,gq,HEAD*4,0,0,0);const a=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q1,0,gq,a,q2,0);rot(v1,0,q1,0,x,y,z);gp[k*3]+=v1[0];gp[k*3+1]+=v1[1];gp[k*3+2]+=v1[2]};
  function pose(o){const s=o.s,p=o.p;sample(o.clip,o.t,lq,rt);
    if(o.talk&&o.tw>.001){const rx=rt[0],ry=rt[1],rz=rt[2],w=o.tw*o.tw*(3-2*o.tw)*(o.p.id==='pony'?.32:.6)/* the clips were recorded standing: at a table people gesture less */;sample(o.talk,o.tt,lq2,rt);for(let j=0;j<NB*4;j+=4){const d=lq[j]*lq2[j]+lq[j+1]*lq2[j+1]+lq[j+2]*lq2[j+2]+lq[j+3]*lq2[j+3]<0?-w:w;let l=0;for(let k=0;k<4;k++){const x=lq[j+k]*(1-w)+lq2[j+k]*d;lq[j+k]=x;l+=x*x}l=1/Math.sqrt(l);for(let k=0;k<4;k++)lq[j+k]*=l}rt[0]=rx+(rt[0]-rx)*w;rt[1]=ry+(rt[1]-ry)*w;rt[2]=rz+(rt[2]-rz)*w}
    const br=Math.sin(o.n+o.time*1.45)*.0045;
    for(let i=0;i<NB;i++){const q=par[i],j=i*4;if(q<0){for(let k=0;k<4;k++)gq[j+k]=lq[j+k];gp[0]=rt[0];gp[1]=rt[1];gp[2]=rt[2];continue}
      mul(gq,j,gq,q*4,lq,j);const b=i*10;rot(v0,0,gq,q*4,s[b+7],s[b+8],s[b+9]);gp[i*3]=gp[q*3]+v0[0];gp[i*3+1]=gp[q*3+1]+v0[1];gp[i*3+2]=gp[q*3+2]+v0[2];
      if(i===2||i===3){yp(q1,0,-br);mul(q2,0,q1,0,gq,j);gq.set(q2,j)}
      if(i===NECK||i===HEAD){ // where the clip alone would look
        if(i===NECK){mul(q0,0,gq,j,lq,HEAD*4);q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q1,0,q0,0,q2,0);rot(v0,0,q1,0,0,-1,0);o.by=Math.atan2(v0[0],-v0[1]);o.bp=Math.asin(cl(-v0[2],-1,1))}
        const f=i===NECK?.42:.58,yb=o.by;// nod about the axis across the face, turn about the vertical
        yp(q1,o.yaw*f,0);const h=o.pit*f/2,ax=yb+o.yaw*f;q2[0]=Math.cos(h);q2[1]=Math.sin(h)*Math.cos(ax);q2[2]=Math.sin(h)*Math.sin(ax);q2[3]=0;mul(q0,0,q2,0,q1,0);mul(q1,0,q0,0,gq,j);gq.set(q1,j)}
      if(i===EYES[0]||i===EYES[1]){const H=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q0,0,gq,H,q2,0);yp(q1,o.ey,o.ep);mul(q2,0,q0,0,q1,0);for(let k=0;k<4;k++)q1[k]=s[b+k];mul(gq,j,q2,0,q1,0)}
      if(i===JAW){const H=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q0,0,gq,H,q2,0);yp(q1,0,o.jaw-(p.id==='bari2'?.045:.012));mul(q2,0,q0,0,q1,0);for(let k=0;k<4;k++)q1[k]=s[b+k];mul(gq,j,q2,0,q1,0)}}
    // lids: rest a little lower than in the scan, follow the gaze, close on a blink
    const g=p.gap,lid=cl(.13+cl(o.ep,-.1,.45)*1.05+o.blink,-.05,1);
    for(const k of TOP)move(k,s,0,-.0016*Math.sin(lid*Math.PI)-.0004*lid,-g*lid*.97);for(const k of BOT)move(k,s,0,0,g*.10*o.blink);
    const sm=o.smile;COR.forEach((k,i)=>move(k,s,(i?-1:1)*(.0022*sm-.0018*o.oo),-.001*o.oo+.001*sm,.0026*sm));for(const k of BROW)move(k,s,0,0,o.brow*.0022);
    // write 3 x 4 matrices
    let w=o.i*TW*4;for(let i=0;i<NB;i++){const j=i*4,b=i*10;q2[0]=s[b];q2[1]=-s[b+1];q2[2]=-s[b+2];q2[3]=-s[b+3];mul(q1,0,gq,j,q2,0);w=mat(w,q1,0,s[b+4],s[b+5],s[b+6],gp[i*3],gp[i*3+1],gp[i*3+2])}
    for(const c of[o.clip.m,o.clip.p]){if(c)w=track(w,c,o.clip.K,o.t);else w=idm(w)}w=idm(w);idm(w);
    rot(v0,0,gq,HEAD*4,0,0,0);const hx=gp[HEAD*3],hy=gp[HEAD*3+1];o.head[0]=hx;o.head[1]=hy;o.head[2]=gp[HEAD*3+2]+.09;o.hw[0]=p.x+hx*o.ca-hy*o.sa;o.hw[1]=p.y+hx*o.sa+hy*o.ca;o.hw[2]=o.head[2]}
  const mat=(w,q,j,hx,hy,hz,px_,py,pz)=>{const a=q[j],x=q[j+1],y=q[j+2],z=q[j+3],r=[1-2*(y*y+z*z),2*(x*y-z*a),2*(x*z+y*a),2*(x*y+z*a),1-2*(x*x+z*z),2*(y*z-x*a),2*(x*z-y*a),2*(y*z+x*a),1-2*(x*x+y*y)];
    bd[w]=r[0];bd[w+1]=r[1];bd[w+2]=r[2];bd[w+3]=px_-(r[0]*hx+r[1]*hy+r[2]*hz);bd[w+4]=r[3];bd[w+5]=r[4];bd[w+6]=r[5];bd[w+7]=py-(r[3]*hx+r[4]*hy+r[5]*hz);bd[w+8]=r[6];bd[w+9]=r[7];bd[w+10]=r[8];bd[w+11]=pz-(r[6]*hx+r[7]*hy+r[8]*hz);return w+12};
  const idm=w=>{bd.fill(0,w,w+12);bd[w]=bd[w+5]=bd[w+10]=1;return w+12};
  const track=(w,c,K,t)=>{const f=(t*10)%K,i=Math.floor(f),u=f-i,a=i*7,b=a+7,z=[];let l=0;for(let k=0;k<7;k++){z[k]=c[a+k]+(c[b+k]-c[a+k])*u;if(k<4)l+=z[k]*z[k]}l=1/Math.sqrt(l);for(let k=0;k<4;k++)z[k]*=l;return mat(w,z,0,0,0,0,z[4],z[5],z[6])};
  // ---------------- where people look
  const by=Object.fromEntries(ppl.map(o=>[o.p.id,o])),PAIR={afro:'pony',pony:'afro'};let turn=0,turnT=3;
  const aim=(o,x,y,z)=>{const dx=x-o.hw[0],dy=y-o.hw[1],dz=z-o.hw[2]-.06,X=dx*o.ca+dy*o.sa,Y=-dx*o.sa+dy*o.ca;return[Math.atan2(X,-Y),-Math.atan2(dz,Math.hypot(X,Y))]};
  const near=(o,x,y,z)=>{const c=Math.cos(o.p.face),s=Math.sin(o.p.face);return[o.p.x+c*x-s*y,o.p.y+s*x+c*y,z]}; // x ahead of the seat, y to the left
  function choose(o){const p=o.p,r=Math.random();o.lt=rnd(1.6,5);
    if(PAIR[p.id]&&by[PAIR[p.id]]&&r<.74){o.look={who:by[PAIR[p.id]]};o.lt=rnd(2.2,6);return}
    if(p.type&&r<.82){o.look={at:near(o,.52,rnd(-.08,.08),p.table+rnd(.08,.18))};o.lt=rnd(1.5,5);return}
    if(p.book&&r<.88){const b=p.book;o.look={at:near(o,-b[1]+rnd(-.06,.06),b[0]*-1+rnd(-.1,.1),p.table)};o.lt=rnd(1.2,3.5);return}
    if(p.phone&&r<.85){o.look={phone:1};o.lt=rnd(3,9);return}
    if(p.pitcher&&r<.8){o.look={at:near(o,.37,0,1.08)};o.lt=rnd(2,6);return}
    if(r<.5){o.look=null;return} // as in the clip
    const a=rnd(-.9,.9);o.look={at:near(o,Math.cos(a)*3.5,Math.sin(a)*3.5,rnd(.9,1.75))}}
  const st={ms:0};let tick=0,time=0;const fr=new T.Frustum(),pm=new T.Matrix4(),sp=new T.Sphere();
  function think(o,dt,P){const p=o.p;o.time=time;o.t=(o.t+dt)%(o.clip.K/10);if(o.talk){o.tt=(o.tt+dt)%(o.talk.K/10);o.tw=cl(o.tw+(o.speak?dt:-dt)/.8,0,1)}
    // the player comes close: a glance, then back to their own things
    o.cool-=dt;const dx=P.x-o.hw[0],dy=P.y-o.hw[1],d=Math.hypot(dx,dy);let pa=null;
    if(d<3.2&&d>.3){pa=aim(o,P.x,P.y,P.eye);if(Math.abs(pa[0])<1.25){if(o.cool<0&&!(o.look&&o.look.player)){o.look={player:1};o.lt=rnd(1.1,2.4);o.cool=o.lt+rnd(5,13)}}else pa=null}
    if(o.look&&o.look.player&&!pa)o.lt=0;
    if((o.lt-=dt)<0)choose(o);
    // while the cup is up the head belongs to the clip, or the cup would meet the nose
    if(p.table&&o.clip.m&&o.clip.m[Math.floor(o.t*10+4)%o.clip.K*7+6]>p.table+.10){o.look=null;o.lt=.8}
    let ty=o.by||0,tp=o.bp||0,free=1;const L=o.look;if(L){free=0;const a=L.player?pa:L.who?aim(o,L.who.hw[0],L.who.hw[1],L.who.hw[2]+.06):L.phone&&o.clip.p?(()=>{const i=Math.floor(o.t*10)%o.clip.K*7,c=o.clip.p,X=c[i+4]-o.head[0],Y=c[i+5]-o.head[1],Z=c[i+6]-o.head[2]-.03;return[Math.atan2(X,-Y),-Math.atan2(Z,Math.hypot(X,Y))]})():aim(o,...L.at);if(a){ty=a[0];tp=a[1]}else free=1}
    // the head goes part of the way, slowly; the eyes jump there first and hold
    const wy=free?0:cl(wrap(ty-(o.by||0)),-1.05,1.05)*.80,wp=free?0:cl(tp-(o.bp||0),-.55,.55)*.62,k=22,c=8.6;o.vy+=((wy-o.yaw)*k-o.vy*c)*dt;o.vp+=((wp-o.pit)*k-o.vp*c)*dt;o.yaw+=o.vy*dt;o.pit+=o.vp*dt;
    if((o.st=(o.st||0)-dt)<0){o.st=rnd(.35,1.7);o.sx=rnd(-.045,.045);o.sy=rnd(-.03,.03)}
    const gy=free?o.sx*3:wrap(ty-(o.by||0)-o.yaw)+o.sx,gp_=free?.06+o.sy:tp-(o.bp||0)-o.pit+o.sy,e=1-Math.exp(-dt*26);const py=o.ey;o.ey+=(cl(gy,-.52,.52)-o.ey)*e;o.ep+=(cl(gp_,-.25,.42)-o.ep)*e;
    // blinks, more likely with a big eye movement
    o.bt-=dt;if(o.bt<0||(Math.abs(o.ey-py)>.10&&o.bt<2.5&&Math.random()<.12)){o.bt=Math.random()<.15?.32:rnd(2.2,6.2);o.bl=0}if(o.bl!==undefined){o.bl+=dt;const b=o.bl;o.blink=b<.07?b/.07:b<.11?1:b<.27?1-(b-.11)/.16:0;if(b>.27)o.bl=undefined}
    // speech: syllables, pauses between phrases
    let j=0,oo=0;if(o.speak){const f=nz(time*.55,o.i+3)>-.35?1:0,s=Math.abs(nz(time*5.2,o.i+9));j=f*s*.115;oo=f*Math.max(0,nz(time*3.1,o.i+5))}o.jaw+=(j-o.jaw)*Math.min(1,dt*20);o.oo=(o.oo||0)+(oo-(o.oo||0))*Math.min(1,dt*14);
    const sm=L&&L.player?.9:o.speak?.45+.4*nz(time*.3,o.i):PAIR[p.id]?.35:.10;o.smile+=(sm-o.smile)*Math.min(1,dt*3);const bw=(o.speak?.5*nz(time*.9,o.i+2)+.2:0)+(L&&L.player?.45:0);o.brow=(o.brow||0)+(bw-(o.brow||0))*Math.min(1,dt*6)}
  function update(dt,P,cam,all){const t0=performance.now();tick++;time+=dt;
    if((turnT-=dt)<0){turn=Math.random()<.12?-1:turn===0?1:0;turnT=turn<0?rnd(1,2.5):rnd(3,7.5);if(by.afro)by.afro.speak=turn===0?1:0;if(by.pony)by.pony.speak=turn===1?1:0}
    pm.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);fr.setFromProjectionMatrix(pm);const cx=cam.position.x,cy=-cam.position.z,cz=cam.position.y,zoom=cam.projectionMatrix.elements[5];let any=false;
    for(const o of ppl){const d=Math.hypot(cx-o.p.x,cy-o.p.y,cz-1),e=d/zoom*1.7;o.acc+=dt;sp.center.set(o.p.x,.85,-o.p.y);sp.radius=2;const vis=all||fr.intersectsSphere(sp);o.lod=o.lod===0?(e>4.6?1:0):(e<4.1?0:1);o.mesh.geometry=o.g[o.lod];
      const every=all?1:!vis?0:e<4.5?1:e<9?2:3;if(!every){if(o.acc>.4){think(o,Math.min(o.acc,.1),P);o.acc=0}continue}
      if((tick+o.phase)%every)continue;let a=Math.min(o.acc,.25);o.acc=0;while(a>0){const h=Math.min(a,.04);think(o,h,P);a-=h}pose(o);any=true}
    un.frame.value=(un.frame.value+1)%1024;if(any)bones.needsUpdate=true;st.ms=st.ms*.95+(performance.now()-t0)*.05}
  for(const o of ppl){o.lod=1;o.time=0;o.oo=o.brow=0;o.sx=o.sy=0;think(o,.02,{x:99,y:99,eye:1.6});pose(o);pose(o)}
  const colliders=ppl.map(o=>{const c=Math.cos(o.p.face),s=Math.sin(o.p.face),k=o.p.kind==='stand'?0:.08;return[o.p.x+c*k,o.p.y+s*k,o.p.kind==='stand'?.27:.30]});
  return{group,update,floorShadow,colliders,seats:ppl.map(o=>o.p.seat).filter(s=>s>=0),people:ppl,stats:st,uniforms:un,dispose(){for(const o of ppl)o.g.forEach(g=>g.dispose());m0.dispose();m1.dispose();bones.dispose();for(const t of[col,bod,dat,mic])gl.deleteTexture(t.userData.t)}}}
