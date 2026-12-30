// The people of the café: skinned guests and baristas, lit by light baked for each of them.
// const people=await loadPeople({renderer,level,size:1024});scene.add(people.group);  each frame: people.update(dt,{x,y,eye},cam)
// people.order() when the player orders, people.ready() when the drink stands on the counter: the barista looks up, nods, pours
// with light.js:  loadPeople({...,light:{U:LU,GLSL}});Lt.addCaster(people.casters)   people then take sun and air light from the room itself and throw moving shadows on everything
// people.seats = taken seat indexes, people.colliders = [[x,y,r],...] in plan metres
import * as T from 'three';
import {MeshoptDecoder as D} from './lib/meshopt_decoder.module.js';
const PB=84,TW=PB*3+16,LO=[-1.3,-1.6,-.1],EX=[2.6,2.6,2.2]; // bones per person, texels per row, box of the packed positions
// ------------------------------------------------ shaders
const VS=`precision highp float;precision highp int;
in vec4 aPos;in vec4 aMeta;in vec2 aUv;in vec4 aNor;in vec4 aBone;in vec4 aWgt;in vec4 aLit;
uniform highp sampler2D bones;
out vec3 vUv;out vec2 vD;out vec3 vN;out vec3 vW;out vec4 vL;flat out vec3 vK;out vec3 c0;out vec3 c1;out vec3 c2;out vec3 c3;out vec3 c4;out vec3 c5;
ROOMV
#define B(i) texelFetch(bones,ivec2(i,row),0)
void main(){int row=int(aMeta.w+.5);vec3 p=aPos.xyz*vec3(${EX.map(x=>x.toFixed(2))})+vec3(${LO.map(x=>x.toFixed(2))});
 vec4 a=vec4(0.),b=vec4(0.),c=vec4(0.);for(int k=0;k<4;k++){float w=aWgt[k];if(w>0.){int i=int(aBone[k]+.5)*3;a+=B(i)*w;b+=B(i+1)*w;c+=B(i+2)*w;}}
 vec4 q=vec4(p,1.);vec3 s=vec3(dot(a,q),dot(b,q),dot(c,q)),n=aNor.xyz;n=vec3(dot(a.xyz,n),dot(b.xyz,n),dot(c.xyz,n));
 vec4 w=modelMatrix*vec4(s,1.);vW=w.xyz;vN=mat3(modelMatrix)*n;vUv=vec3(aUv,aMeta.x);vD=aMeta.y>1.5&&aMeta.y<2.5?aUv*2.-vec2(row%2,(row%4)/2):aUv; // the back of the head shares its colour layer with three others
vL=vec4(aLit.rgb*aLit.rgb*2.,aLit.a);
 // aMeta: colour layer, kind, data layer, person
 vK=vec3(aMeta.y,aMeta.z,aMeta.w);const int o=${PB*3};vec4 l0=B(o);float h=clamp((w.y-l0.w)/(B(o+6).w-l0.w),0.,1.);
 c0=mix(l0.rgb,B(o+6).rgb,h);c1=mix(B(o+1).rgb,B(o+7).rgb,h);c2=mix(B(o+2).rgb,B(o+8).rgb,h);c3=mix(B(o+3).rgb,B(o+9).rgb,h);c4=mix(B(o+4).rgb,B(o+10).rgb,h);c5=mix(B(o+5).rgb,B(o+11).rgb,h);
#ifdef ROOM
 vec3 h0=c0,h1=c1,h2=c2,h3=c3,h4=c4,h5=c5;c0=airLight(vW,vec3(1.,0.,0.));c1=airLight(vW,vec3(-1.,0.,0.));c2=airLight(vW,vec3(0.,0.,-1.));c3=airLight(vW,vec3(0.,0.,1.));c4=airLight(vW,vec3(0.,1.,0.));c5=airLight(vW,vec3(0.,-1.,0.));{vec3 y=vec3(.3,.59,.11);float o6=dot(h0+h1+h2+h3+h4+h5,y)*1.15,a6=dot(c0+c1+c2+c3+c4+c5,y),f=max(0.,1.-a6/max(o6,1e-4));c0+=h0*f;c1+=h1*f;c2+=h2*f;c3+=h3*f;c4+=h4*f;c5+=h5*f;float u=1.14;c0*=u;c1*=u;c2*=u;c3*=u;c4*=u;c5*=u;} // near walls the grid of air light can be too dark: never far below the light baked for this very person
#endif

 gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS=`precision highp float;precision highp int;precision highp sampler2DArray;
in vec3 vUv;in vec2 vD;in vec3 vN;in vec3 vW;in vec4 vL;flat in vec3 vK;in vec3 c0;in vec3 c1;in vec3 c2;in vec3 c3;in vec3 c4;in vec3 c5;
uniform sampler2DArray col;uniform sampler2DArray dat;uniform vec3 sun;uniform vec3 sunE;uniform float gain;
out vec4 o;
uniform sampler2DArray bod;uniform sampler2DArray mic;uniform float frame;uniform float fine;
ROOMF
// BADNUM: a zero vector stays zero here, normalize() would give an invalid number
vec3 nz3(vec3 v){return v*inversesqrt(max(dot(v,v),1e-16));}
vec3 six(vec3 n){vec3 q=n*n;return (n.x>0.?c0:c1)*q.x+(n.z<0.?c2:c3)*q.z+(n.y>0.?c4:c5)*q.y;}
// the long soft sheen the windows put on hair
vec3 sheen(vec3 T,vec3 N,vec3 V,float fr,vec3 A,float ao){vec3 y=vec3(.2126,.7152,.0722),D=nz3(vec3(dot(c0-c1,y),.35*dot(c4+c5,y)+.02,dot(c3-c2,y)));float t=dot(T,nz3(D+V));return(six(D)*pow(max(1.-t*t,0.),14.)*max(dot(N,D)*.6+.4,0.)+six(reflect(-V,N))*fr*.5)*ao*(A*1.2+.045);}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.14159*d*d);}
void main(){int k=int(vK.x+.5);vec4 t=texture(col,vUv);if(k==0)t=texture(bod,vUv);vec3 V=nz3(cameraPosition-vW),vn=dot(vN,vN)>1e-8?nz3(vN):V,N=vn,A=t.rgb;float al=1.;
#ifdef HAIR
 float mip=log2(max(length(dFdx(vUv.xy)),length(dFdy(vUv.xy)))*1024.+1e-6);al=t.a*(1.+max(mip,0.)*.18);al=smoothstep(.10,.72,al);
 // single hairs: a hair thinner than a pixel stays as a share of that pixel; only truly half covered pixels are broken up, and only a little
 float dn=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*mod(frame,32.),vec2(.06711056,.00583715))));al=clamp(al+(dn-.5)*mix(.9,.35,fine)*al*(1.-al)*2.,0.,1.);if(al<.10)discard;
#endif
 float gl=.25,sk=0.;
 if(vK.y<200.){vec4 d=texture(dat,vec3(vD,vK.y));vec2 b=(d.xy*2.-1.)*1.15;gl=d.z;sk=smoothstep(.45,.85,d.w);
  vec3 dx=dFdx(vW),dy=dFdy(vW);vec2 ux=dFdx(vD),uy=dFdy(vD);vec3 r1=cross(dy,N),r2=cross(N,dx),X=r1*ux.x+r2*uy.x,Y=r1*ux.y+r2*uy.y;float m=max(dot(X,X),dot(Y,Y));
  
  // pores on skin, threads on cloth
  vec3 mi=texture(mic,vec3(vD*(k==0?mix(52.,58.,sk):k==1?17.:34.),sk>.5?0.:1.)).rgb;float mk=k==0||sk>.5?1.:0.;b=vec2(b.x,-b.y)+(mi.xy-.502)*2.*mk*mix(.42,.42,sk);b.y=-b.y;A*=1.+(mi.z-.5)*mk*mix(.26,.22,sk);
  if(m>1e-14)N=nz3(N+(X*b.x-Y*b.y)*inversesqrt(m));}
 vec3 N0=vn;
#ifdef HAIR
 if(dot(N0,V)<0.)N0=nz3(N0-V*dot(N0,V)*1.02);N=N0;
#endif
 vec3 L=sun,H=nz3(L+V),R=reflect(-V,N);float nl=dot(N,L),nv=clamp(dot(N,V),.001,1.),nh=max(dot(N,H),0.),fr=pow(1.-nv,5.),vis=vL.a;

#ifdef ROOM
 vis*=sunShade(vW,N0,gl_FragCoord.xy);
#endif
 vec3 r=vL.rgb;float ao=clamp(dot(r,vec3(.333))*1.35,0.,1.);
 // blood under the skin: creases and hollows glow instead of going black
 r=mix(r,pow(max(r,vec3(1e-3)),vec3(.70,.84,.92)),sk);
 // skin: light creeps past the terminator, red the furthest
 // each colour sees its own softness of the surface: red light has travelled furthest, so pores vanish in it, blue keeps them
 vec3 nls=vec3(dot(nz3(mix(N,N0,.80)),L),dot(nz3(mix(N,N0,.45)),L),nl);
 vec3 w=mix(vec3(0.),vec3(.36,.15,.07),sk);vec3 df=clamp((mix(vec3(nl),nls,sk)+w)/(1.+w),0.,1.);df=mix(df,df*df*(3.-2.*df),sk*.25);
 vec3 E=six(N)*r;
 if(sk>.01){vec3 Es=six(nz3(mix(N,N0,.75)))*r,Eb=six(-N0)*r;vec3 q=vec3(Es.r,mix(E.g,Es.g,.5),E.b)+Eb*vec3(.07,.022,.010);
  // the walls are pink and the lamps are warm, but an eye in this room has got used to that: skin keeps most of its own colour
  float l=dot(q,vec3(.25,.6,.15));q=mix(q,l*vec3(1.05,.995,.955),.62);E=mix(E,q,sk);}
 vec3 sE=sunE*mix(1.,.50,sk);
 {float l=dot(A,vec3(.3,.59,.11));A=mix(A,mix(A,vec3(l),.16)*vec3(.985,1.01,1.035)*1.05,sk);}E*=mix(1.12,1.34,sk);
 vec3 c=A*(E+sE*df*vis);
 float f0=.028,ro=mix(.82,.42,gl);vec3 sp=vec3(0.);
 if(k==0||k==1||k==2){ro=mix(ro,mix(.62,.36,gl),sk);float a=ro*ro;sp=sunE*max(nl,0.)*vis*min(ggx(nh,a)*(f0+(1.-f0)*pow(1.-clamp(dot(V,H),0.,1.),5.))*.8/(4.*max(nv,.25)),1.4);
  sp+=six(R)*ao*ao*(f0*mix(1.,1.5,sk)+fr*.35*(1.-ro))*(1.-ro*.55);
  // cloth: short fibres catch light at grazing angles
  c+=(1.-sk)*A*six(N)*r*pow(1.-nv,3.)*.55;
  // light from the windows behind wraps round the outline
  {float e=pow(1.-clamp(dot(N0,V),0.,1.),2.6);c+=(A*mix(.62,.80,sk)+.035)*six(nz3(N0*.7-V))*e*min(ao*1.5,1.);}
  if(k!=0&&sk<.99){float hf=1.-sk;c+=hf*(E*.010+A*(six(N0)*.30+(c0+c1+c2+c3+c4+c5)*.055)*(.35+.65*ao));sp+=hf*sheen(nz3(vec3(0.,1.,0.)-N*N.y+vec3(1e-4)),N,V,fr,A,ao);}}
#ifdef HAIR
 {vec3 Tn=nz3(cross(N0,cross(vec3(0.,1.,0.),N0))+vec3(0.,.0001,0.));float th=dot(Tn,H),s=pow(max(1.-th*th,0.),40.);sp=(sunE*vis*max(nl*.7+.3,0.)*.10+six(R)*ao*.42)*s*(A*2.4+.13);sp+=sheen(Tn,N,V,fr,A,ao);float edge=pow(1.-nv,1.5);
  // light from behind and from the sides creeps through the outer hairs; inside the volume it bounces from hair to hair and never goes black
  c=c*1.15+A*six(R)*ao*.15+A*(six(-V)*edge*.75+six(N0)*.30+(c0+c1+c2+c3+c4+c5)*.055)*(.35+.65*ao);c+=A*sunE*vis*pow(max(dot(-V,L),0.),6.)*.35;}
#else
 if(k==4){ // eyes: darker under the lid, one crisp wet highlight from the brightest side
  vec3 y=vec3(.2126,.7152,.0722),D=nz3(vec3(dot(c0-c1,y),max(dot(c4-c5,y),0.)*.6+.25*dot(c0+c1+c2+c3,y)*.4+.02,dot(c3-c2,y)));c*=.74;
  float q=max(dot(R,D),0.);sp=(six(D)*(smoothstep(.93,.985,q)*.55+pow(q,24.)*.05)+sunE*vis*smoothstep(.985,.997,dot(R,L))*2.)*min(ao*1.6,1.)+six(R)*ao*(.02+fr*.3);}
 if(k==5){float dk=mix(.3,1.,smoothstep(.02,.20,dot(A,vec3(.33))));sp=dk*(six(R)*ao*(.035+fr*.4)*.8+sunE*max(nl,0.)*vis*ggx(nh,.12)*.012);}
 if(k==6){c=A*.75+c*.05;sp=six(R)*ao*(.03+fr*.5);}
#endif
 // bright sun keeps its detail on people instead of burning out
 {float l=dot(c,vec3(.25,.6,.15)),kn=mix(.62,.30,sk),sf=mix(.75,.34,sk);if(l>kn)c*=(kn+(1.-exp(-(l-kn)/sf))*sf)/l;}
 o=vec4(clamp((c+sp)*gain,0.,40.),al);
 if(any(equal(floatBitsToUint(o.rgb)&uvec3(0x7f800000u),uvec3(0x7f800000u))))o.rgb=t.rgb*t.rgb*.5;}`;
// ------------------------------------------------ small quaternion maths on flat arrays, order w x y z
const mul=(o,i,a,j,b,k)=>{const w=a[j],x=a[j+1],y=a[j+2],z=a[j+3],W=b[k],X=b[k+1],Y=b[k+2],Z=b[k+3];o[i]=w*W-x*X-y*Y-z*Z;o[i+1]=w*X+x*W+y*Z-z*Y;o[i+2]=w*Y-x*Z+y*W+z*X;o[i+3]=w*Z+x*Y-y*X+z*W};
const rot=(o,i,q,j,x,y,z)=>{const w=q[j],a=q[j+1],b=q[j+2],c=q[j+3],u=2*(b*z-c*y),v=2*(c*x-a*z),t=2*(a*y-b*x);o[i]=x+w*u+b*t-c*v;o[i+1]=y+w*v+c*u-a*t;o[i+2]=z+w*t+a*v-b*u};
const cl=(x,a,b)=>x<a?a:x>b?b:x,rnd=(a,b)=>a+Math.random()*(b-a),wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const hash=n=>{const s=Math.sin(n*127.1)*43758.5453;return s-Math.floor(s)},nz=(t,s)=>{const i=Math.floor(t),f=t-i,u=f*f*(3-2*f);return(hash(i+s*17)*(1-u)+hash(i+1+s*17)*u)*2-1};
// ------------------------------------------------ rounder bodies for close views: edges that should bow (shoulders, sleeves, hoods, straps) get a new point on the curve
// a point is added only where the straight edge is further than `tol` metres from the curve, in the pose the person really has. g: arrays from geo(), M: the person's 3x4 matrices
function rounder(g,M,tol,passes=2){
  let{P,A,U,R,Bn,W,L,I,nh,n}=g;const hairAt=I.length-nh,H=I.slice(hairAt);let T=Array.from(I.subarray(0,hairAt));
  const mat=new Float64Array(12),bl=(v,B_,W_)=>{mat.fill(0);for(let k=0;k<4;k++){const w=W_[v*4+k]/255;if(w)for(let j=0,b=B_[v*4+k]*12;j<12;j++)mat[j]+=M[b+j]*w}};
  const gr=(a,m)=>{const o=new a.constructor(m);o.set(a);return o};
  for(let q=0;q<passes;q++){const X=new Float64Array(n*3),N=new Float64Array(n*3),wd=new Int32Array(n),mp=new Map(),S=[];
    for(let v=0;v<n;v++){bl(v,Bn,W);const x=P[v*4]/65535*EX[0]+LO[0],y=P[v*4+1]/65535*EX[1]+LO[1],z=P[v*4+2]/65535*EX[2]+LO[2],a=R[v*4]/127,b=R[v*4+1]/127,c=R[v*4+2]/127;for(let k=0;k<3;k++){X[v*3+k]=mat[k*4]*x+mat[k*4+1]*y+mat[k*4+2]*z+mat[k*4+3];N[v*3+k]=mat[k*4]*a+mat[k*4+1]*b+mat[k*4+2]*c}
      const l=1/(Math.hypot(N[v*3],N[v*3+1],N[v*3+2])||1);for(let k=0;k<3;k++)N[v*3+k]*=l;const key=Math.round(x*8000)+'_'+Math.round(y*8000)+'_'+Math.round(z*8000);let i=mp.get(key);if(i===undefined){mp.set(key,i=S.length/4);S.push(0,0,0,0)}wd[v]=i;S[i*4]+=N[v*3];S[i*4+1]+=N[v*3+1];S[i*4+2]+=N[v*3+2];S[i*4+3]++}
    // where the normals at one point disagree strongly there is a real crease: it stays as it is
    const hard=new Uint8Array(S.length/4);for(let i=0;i<hard.length;i++){const l=Math.hypot(S[i*4],S[i*4+1],S[i*4+2]);hard[i]=l/S[i*4+3]<.80?1:0;for(let k=0;k<3;k++)S[i*4+k]/=l||1}
    const ed=new Map(),mid=new Map(),add=[];
    const edge=(a,b)=>{let i=wd[a],j=wd[b];if(i>j)[i,j,a,b]=[j,i,b,a];const k=i*1048576+j;let e=ed.get(k);if(e===undefined){const kd=A[a*4+1];e=null;if(kd!==4&&kd!==6&&!(hard[i]&&hard[j])&&i!==j){let da=0,db=0;for(let c=0;c<3;c++){const d=X[b*3+c]-X[a*3+c];da+=d*S[i*4+c];db-=d*S[j*4+c]}if(hard[i])da=db;if(hard[j])db=da;const o=[0,0,0];let h=0;for(let c=0;c<3;c++){o[c]=-(da*S[(hard[i]?j:i)*4+c]+db*S[(hard[j]?i:j)*4+c])/8;h+=o[c]*o[c]}h=Math.sqrt(h);const len=Math.hypot(X[b*3]-X[a*3],X[b*3+1]-X[a*3+1],X[b*3+2]-X[a*3+2]);if(h>tol&&h<len*.22)e=o}ed.set(k,e)}return e};
    const point=(a,b)=>{const k=a<b?a*1048576+b:b*1048576+a;let i=mid.get(k);if(i===undefined){i=n+add.length;add.push([a,b,edge(a,b)]);mid.set(k,i)}return i};
    const T2=[];for(let t=0;t<T.length;t+=3){const a=T[t],b=T[t+1],c=T[t+2],e=[edge(a,b)&&1,edge(b,c)&&1,edge(c,a)&&1],s=(e[0]|0)+(e[1]|0)+(e[2]|0);if(!s){T2.push(a,b,c);continue}const v=[a,b,c];
      if(s===3){const x=point(a,b),y=point(b,c),z=point(c,a);T2.push(a,x,z,x,b,y,z,y,c,x,y,z)}
      else if(s===1){const r=e.indexOf(1),p=v[r],q_=v[(r+1)%3],o=v[(r+2)%3],m=point(p,q_);T2.push(p,m,o,m,q_,o)}
      else{const r=[0,1,2].find(k=>!e[k]),p=v[r],q_=v[(r+1)%3],o=v[(r+2)%3],m=point(q_,o),l=point(o,p);T2.push(l,m,o);const D=(x,y)=>(X[x*3]-X[y*3])**2+(X[x*3+1]-X[y*3+1])**2+(X[x*3+2]-X[y*3+2])**2;D(p,q_)>0;T2.push(p,q_,m,p,m,l)}}
    if(!add.length)break;const n2=n+add.length;P=gr(P,n2*4);A=gr(A,n2*4);U=gr(U,n2*2);R=gr(R,n2*4);Bn=gr(Bn,n2*4);W=gr(W,n2*4);L=gr(L,n2*4);
    add.forEach(([a,b,o],i)=>{const v=n+i,w=new Map();for(const s of[a,b])for(let k=0;k<4;k++)if(W[s*4+k])w.set(Bn[s*4+k],(w.get(Bn[s*4+k])||0)+W[s*4+k]);const l=[...w].sort((x,y)=>y[1]-x[1]).slice(0,4),t=l.reduce((x,y)=>x+y[1],0);let r=255;for(let k=l.length-1;k>=0;k--){Bn[v*4+k]=l[k][0];const z=k?Math.round(l[k][1]/t*255):r;W[v*4+k]=z;r-=z}
      for(let k=0;k<4;k++){A[v*4+k]=A[a*4+k];L[v*4+k]=(L[a*4+k]+L[b*4+k]+1)>>1}U[v*2]=(U[a*2]+U[b*2]+1)>>1;U[v*2+1]=(U[a*2+1]+U[b*2+1]+1)>>1;
      bl(v,Bn,W);const m=mat,x=[0,1,2].map(k=>(X[a*3+k]+X[b*3+k])/2+(o?o[k]:0)-m[k*4+3]),nn=[0,1,2].map(k=>N[a*3+k]+N[b*3+k]);
      const c00=m[5]*m[10]-m[6]*m[9],c01=m[6]*m[8]-m[4]*m[10],c02=m[4]*m[9]-m[5]*m[8],dt=1/(m[0]*c00+m[1]*c01+m[2]*c02),iv=[c00,m[2]*m[9]-m[1]*m[10],m[1]*m[6]-m[2]*m[5],c01,m[0]*m[10]-m[2]*m[8],m[2]*m[4]-m[0]*m[6],c02,m[1]*m[8]-m[0]*m[9],m[0]*m[5]-m[1]*m[4]].map(z=>z*dt);
      const y=[0,1,2].map(k=>iv[k*3]*x[0]+iv[k*3+1]*x[1]+iv[k*3+2]*x[2]),ny=[0,1,2].map(k=>iv[k*3]*nn[0]+iv[k*3+1]*nn[1]+iv[k*3+2]*nn[2]),nl=127/(Math.hypot(...ny)||1);for(let k=0;k<3;k++){P[v*4+k]=Math.max(0,Math.min(65535,Math.round((y[k]-LO[k])/EX[k]*65535)));R[v*4+k]=Math.round(ny[k]*nl)}});
    n=n2;T=T2}
  return{P,A,U,R,Bn,W,L,I:Uint32Array.from([...T,...H]),nh,n}}
export async function loadPeople({renderer,level,base='',quality=2,skip=[],progress,light=null}={}){
  const gl=renderer.getContext(),size=quality?1024:512,bs=quality>1?2048:size,ds=quality>1?1024:512,get=async u=>{const r=await fetch(base+u);if(!r.ok)throw new Error(u+' '+r.status);return r.blob()};
  const binP=(async()=>{const b=await get('people.bin'),h=new Uint8Array(await b.slice(0,2).arrayBuffer());return new Uint8Array(h[0]===0x1f&&h[1]===0x8b?await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await b.arrayBuffer())})();
  const[B]=await Promise.all([binP,D.ready]),dv=new DataView(B.buffer,B.byteOffset),jl=dv.getUint32(4,true),M=JSON.parse(new TextDecoder().decode(B.subarray(8,8+jl))),off=8+jl,N=M.people.length;
  const raw=r=>{const s=B.subarray(off+r.o,off+r.o+r.l);if(r.k==='r')return s.slice();const o=new Uint8Array(r.n*r.s);r.k==='i'?D.decodeIndexBuffer(o,r.n,r.s,s):D.decodeVertexBuffer(o,r.n,r.s,s);return o};
  // ---------------- textures: two arrays, filled image by image so nothing big is ever held in memory
  const mk=(n,s,fmt)=>{const t=gl.createTexture();renderer.state.activeTexture(gl.TEXTURE0);renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,t);gl.texStorage3D(gl.TEXTURE_2D_ARRAY,Math.log2(s)+1,fmt,s,s,n);const a=gl.getExtension('EXT_texture_filter_anisotropic');gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(a)gl.texParameterf(gl.TEXTURE_2D_ARRAY,a.TEXTURE_MAX_ANISOTROPY_EXT,4);const e=new T.ExternalTexture(t);e.userData={t};return e};
  const nCol=N+M.heads+2+M.hairs.length,col=mk(nCol,size,gl.SRGB8_ALPHA8),bod=mk(N,bs,gl.SRGB8_ALPHA8),dat=mk(3*N,ds,gl.RGBA8),mic=mk(2,256,gl.RGBA8);
  const put=(tex,l,s,src)=>{renderer.state.activeTexture(gl.TEXTURE0);renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,tex.userData.t);renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);renderer.state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT,4);renderer.state.pixelStorei(gl.UNPACK_ROW_LENGTH,0);renderer.state.pixelStorei(gl.UNPACK_SKIP_ROWS,0);renderer.state.pixelStorei(gl.UNPACK_SKIP_PIXELS,0);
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
  const S=M.sun,un={bones:{value:bones},col:{value:col},dat:{value:dat},bod:{value:bod},mic:{value:mic},frame:{value:0},fine:{value:1},sun:{value:new T.Vector3(S[0],S[2],-S[1])},sunE:{value:new T.Vector3(...M.sunE)},gain:{value:1}};
  // the room's own light (light.js), when it is there: air light in the vertex shader, sun with its sharp shadows in the pixel shader
  const G3=(light?.GLSL||'').replace(/texture2D\(/g,'texture('),air=/vec3 airLight\([\s\S]*$/.exec(G3)?.[0]||'',RV=light?(G3.replace(air,'').match(/uniform[^;]+;/g)||[]).flatMap(d=>{const m=/^uniform((?:\s+(?:highp|mediump|lowp))?\s+\w+)\s+([^;]+);$/.exec(d);return m?m[2].split(',').map(x=>x.trim()).filter(x=>new RegExp('\\b'+x.replace(/\W.*$/,'')+'\\b').test(air)).map(x=>`uniform${m[1]} ${x};`):[]}).join('')+'\n'+air:'',RF=light?G3.replace(/sunS\.y>0\./g,'false').replace(air,''):''; // their own shadow on themselves is baked per vertex, the moving map would only add stripes
  if(light)for(const k in light.U)if(k!=='frame')un[k]=light.U[k];if(light?.U.sunC)un.sunE=light.U.sunC;if(light?.U.sunW)un.sun=light.U.sunW;
  const df=light?{ROOM:1}:{},vs=VS.replace('ROOMV',RV),fs=FS.replace('ROOMF',RF),m0=new T.ShaderMaterial({glslVersion:T.GLSL3,vertexShader:vs,fragmentShader:fs,uniforms:un,defines:df}),m1=new T.ShaderMaterial({glslVersion:T.GLSL3,vertexShader:vs,fragmentShader:fs,uniforms:un,defines:{HAIR:1,...df},side:T.DoubleSide,alphaToCoverage:true});m1.forceSinglePass=true;
  const group=new T.Group();group.name='people';group.matrixAutoUpdate=false;
  const geo=(g,pi)=>{const v=raw(g.v),n=g.v.n,u=new Uint16Array(v.buffer),i8=new Int8Array(v.buffer),P=new Uint16Array(n*4),A=new Uint8Array(n*4),U=new Uint16Array(n*2),R=new Int8Array(n*4),Bn=new Uint8Array(n*4),W=new Uint8Array(n*4),L=new Uint8Array(n*4);
    for(let i=0;i<n;i++){const b=i*28,s=i*14,q=i*4;for(let k=0;k<3;k++){P[q+k]=Math.round((g.lo[k]+u[s+k]/65535*g.ext[k]-LO[k])/EX[k]*65535);R[q+k]=i8[b+12+k]}A[q]=v[b+6];A[q+1]=v[b+7];A[q+2]=v[b+15];A[q+3]=pi;U[i*2]=u[s+4];U[i*2+1]=u[s+5];for(let k=0;k<4;k++){Bn[q+k]=v[b+16+k];W[q+k]=v[b+20+k];L[q+k]=v[b+24+k]}}
    return{P,A,U,R,Bn,W,L,I:new Uint32Array(raw(g.i).buffer),nh:g.nh,n}};
  const mkG=({P,A,U,R,Bn,W,L,I,nh,n})=>{const G=new T.BufferGeometry(),at=(n_,a,s,norm)=>G.setAttribute(n_,new T.BufferAttribute(a,s,norm));at('aPos',P,4,true);at('aMeta',A,4,false);at('aUv',U,2,true);at('aNor',R,4,true);at('aBone',Bn,4,false);at('aWgt',W,4,true);at('aLit',L,4,true);
    G.setIndex(new T.BufferAttribute(n>65535?I:Uint16Array.from(I),1));G.addGroup(0,I.length-nh,0);if(nh)G.addGroup(I.length-nh,nh,1);G.boundingSphere=new T.Sphere(new T.Vector3(0,-.2,.85),1.15);return G};
  const clip=c=>c&&{K:c.K,var:c.var,q:new Int16Array(raw(c.q).buffer),root:new Float32Array(raw(c.root).buffer),c:new Float32Array(raw(c.c).buffer),m:c.m?new Float32Array(raw(c.m).buffer):null,p:c.p?new Float32Array(raw(c.p).buffer):null,r:c.r?new Float32Array(raw(c.r).buffer):null,s:c.s?new Float32Array(raw(c.s).buffer):null};
  const ix=Object.fromEntries(M.bones.map((n,i)=>[n,i])),par=M.par,NB=80,ppl=[];
  M.people.forEach((p,i)=>{if(skip.includes(p.id))return;const s=new Float32Array(raw(p.skel).buffer),ar=p.lod.map(x=>geo(x,i)),g=[quality>1?null:mkG(ar[0]),mkG(ar[1])],mesh=new T.Mesh(g[1],[m0,m1]),a=p.face+Math.PI/2,c=Math.cos(a),n=Math.sin(a);
    mesh.matrixAutoUpdate=false;mesh.matrix.set(c,-n,0,p.x, 0,0,1,0, -n,-c,0,-p.y, 0,0,0,1);mesh.name=p.id;mesh.layers.enable(1);group.add(mesh);
    const o=(i*TW+PB*3)*4;for(let k=0;k<12;k++){bd.set(p.cube[k],o+k*4);bd[o+k*4+3]=k<6?p.z[0]:p.z[1]}
    ppl.push({p,i,mesh,g,raw0:ar[0],s,ca:c,sa:n,clip:clip(p.clip),talk:clip(p.talk),act:clip(p.act),aw:0,at:0,ord:null,auto:rnd(14,30),nod:0,t:rnd(0,p.clip.K/10),tt:rnd(0,9),tw:0,acc:0,phase:i,
      yaw:0,pit:0,vy:0,vp:0,ey:0,ep:0,blink:0,bt:rnd(1,4),look:p.phone?{phone:1}:null,lt:rnd(p.phone?3:.5,p.phone?6:3),cool:rnd(0,3),speak:0,jaw:0,smile:0,head:[0,0,1.6],hw:[p.x,p.y,1.3],n:i*31.7})});
  // ---------------- shadows: the same bodies once more, seen only by the sun's camera (layer 3). They keep their own material under scene.overrideMaterial
  const casters=new T.Group();casters.name='people_casters';group.add(casters);
  const cv=VS.replace('ROOMV',''),cm=h=>{const m=new T.ShaderMaterial({glslVersion:T.GLSL3,vertexShader:cv,fragmentShader:'precision highp float;precision highp sampler2DArray;in vec3 vUv;uniform sampler2DArray col;out vec4 o;void main(){'+(h?'if(texture(col,vUv).a<.35)discard;':'')+'o=vec4(1.);}',uniforms:un,side:T.DoubleSide});m.allowOverride=false;return m},cms=[cm(0),cm(1)];
  for(const o of ppl){const m=new T.Mesh(o.g[1],cms);m.matrixAutoUpdate=false;m.matrix.copy(o.mesh.matrix);m.matrixWorldNeedsUpdate=true;m.layers.set(3);m.name=o.p.id+'_shadow';casters.add(m)}
  // ---------------- what the people take from the light on the floor: soft contact and long sun shadows, baked (people.floorShadow.visible=false once the room itself is baked with them)
  let floorShadow=null;if(M.floor){const[w,l,a0,sx,sy]=M.floor,V=[],U=[],I=[],G=new T.BufferGeometry(),tx=new T.TextureLoader().load(base+(light?'tex/people/floorc.webp':'tex/people/floor.webp'));tx.colorSpace=T.SRGBColorSpace;tx.generateMipmaps=false;tx.minFilter=T.LinearFilter;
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
  const NECK=ix.Neck,HEAD=ix.Head,JAW=ix.MJaw,EYES=[ix.LEye,ix.REye],TOP=[ix.LEyeBlinkTop,ix.REyeBlinkTop],BOT=[ix.LEyeBlinkBottom,ix.REyeBlinkBottom],COR=[ix.LMouthCorner,ix.RMouthCorner],LIP=[ix.MBottomLip,ix.LMouthBottom,ix.RMouthBottom],CHK=[ix.LCheek,ix.RCheek],BROW=[ix.LInnerEyebrow,ix.RInnerEyebrow,ix.MMiddleEyebrow,ix.LOuterEyebrow,ix.ROuterEyebrow];
  const yp=(o,y,p)=>{const a=Math.cos(y/2),b=Math.sin(y/2),c=Math.cos(p/2),d=Math.sin(p/2);o[0]=a*c;o[1]=a*d;o[2]=b*d;o[3]=b*c}; // turn by y about z, then nod by p about x (p>0 looks down)
  const move=(k,s,x,y,z)=>{rot(ex,0,gq,HEAD*4,0,0,0);const a=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q1,0,gq,a,q2,0);rot(v1,0,q1,0,x,y,z);gp[k*3]+=v1[0];gp[k*3+1]+=v1[1];gp[k*3+2]+=v1[2]};
  function pose(o){const s=o.s,p=o.p;sample(o.clip,o.t,lq,rt);
    const over=(c,t,w)=>{const rx=rt[0],ry=rt[1],rz=rt[2];sample(c,t,lq2,rt);for(let j=0;j<NB*4;j+=4){const d=lq[j]*lq2[j]+lq[j+1]*lq2[j+1]+lq[j+2]*lq2[j+2]+lq[j+3]*lq2[j+3]<0?-w:w;let l=0;for(let k=0;k<4;k++){const x=lq[j+k]*(1-w)+lq2[j+k]*d;lq[j+k]=x;l+=x*x}l=1/Math.sqrt(l);for(let k=0;k<4;k++)lq[j+k]*=l}rt[0]=rx+(rt[0]-rx)*w;rt[1]=ry+(rt[1]-ry)*w;rt[2]=rz+(rt[2]-rz)*w};
    if(o.talk&&o.tw>.001)over(o.talk,o.tt,o.tw*o.tw*(3-2*o.tw)*(o.p.id==='pony'?.32:.6)); // the clips were recorded standing: at a table people gesture less
    const aw=o.aw*o.aw*(3-2*o.aw);if(aw>.001)over(o.act,o.at,aw);
    const br=Math.sin(o.n+o.time*1.45)*.0045;
    for(let i=0;i<NB;i++){const q=par[i],j=i*4;if(q<0){for(let k=0;k<4;k++)gq[j+k]=lq[j+k];gp[0]=rt[0];gp[1]=rt[1];gp[2]=rt[2];continue}
      mul(gq,j,gq,q*4,lq,j);const b=i*10;rot(v0,0,gq,q*4,s[b+7],s[b+8],s[b+9]);gp[i*3]=gp[q*3]+v0[0];gp[i*3+1]=gp[q*3+1]+v0[1];gp[i*3+2]=gp[q*3+2]+v0[2];
      if(i===2||i===3){yp(q1,0,-br);mul(q2,0,q1,0,gq,j);gq.set(q2,j)}
      if(i===NECK||i===HEAD){ // where the clip alone would look
        if(i===NECK){mul(q0,0,gq,j,lq,HEAD*4);q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q1,0,q0,0,q2,0);rot(v0,0,q1,0,0,-1,0);o.by=Math.atan2(v0[0],-v0[1]);o.bp=Math.asin(cl(-v0[2],-1,1))}
        const f=i===NECK?.42:.58,yb=o.by;// nod about the axis across the face, turn about the vertical
        yp(q1,o.yaw*f,0);const h=(o.pit+o.nod)*f/2,ax=yb+o.yaw*f;q2[0]=Math.cos(h);q2[1]=Math.sin(h)*Math.cos(ax);q2[2]=Math.sin(h)*Math.sin(ax);q2[3]=0;mul(q0,0,q2,0,q1,0);mul(q1,0,q0,0,gq,j);gq.set(q1,j)}
      if(i===EYES[0]||i===EYES[1]){const H=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q0,0,gq,H,q2,0);yp(q1,o.ey,o.ep);mul(q2,0,q0,0,q1,0);for(let k=0;k<4;k++)q1[k]=s[b+k];mul(gq,j,q2,0,q1,0)}
      if(i===JAW){const H=HEAD*4;q2[0]=s[HEAD*10];q2[1]=-s[HEAD*10+1];q2[2]=-s[HEAD*10+2];q2[3]=-s[HEAD*10+3];mul(q0,0,gq,H,q2,0);yp(q1,0,o.jaw-(p.id==='bari2'?.045:.012));mul(q2,0,q0,0,q1,0);for(let k=0;k<4;k++)q1[k]=s[b+k];mul(gq,j,q2,0,q1,0)}}
    // lids: rest a little lower than in the scan, follow the gaze, close on a blink
    const g=p.gap,lid=cl((p.act?.03:.13)+cl(o.ep,-.1,.45)*(p.act?.8:1.05)+o.blink,-.05,1);
    for(const k of TOP)move(k,s,0,-.0016*Math.sin(lid*Math.PI)-.0004*lid,-g*lid*.97);for(const k of BOT)move(k,s,0,0,g*.10*o.blink);
    const sm=o.smile,big=p.act?1.55:1;COR.forEach((k,i)=>move(k,s,(i?-1:1)*(.0022*sm*big*big-.0018*o.oo),-.001*o.oo+.0014*sm*big,.0025*sm*big));if(p.act){CHK.forEach((k,i)=>move(k,s,(i?-1:1)*.0010*sm,-.0018*sm,.0030*sm));for(const k of BOT)move(k,s,0,0,.0007*sm)}
    BROW.forEach((k,i)=>move(k,s,0,0,o.brow*.0022+(p.act?(i<2?.0002:i<3?.0004:.0020):p.spare?(i<2?.0030:i<3?.0022:-.0004):0))); // the barista's scan frowns a little: outer brows up; the reader's looks cross: inner brows up
    // write 3 x 4 matrices
    let w=o.i*TW*4;for(let i=0;i<NB;i++){const j=i*4,b=i*10;q2[0]=s[b];q2[1]=-s[b+1];q2[2]=-s[b+2];q2[3]=-s[b+3];mul(q1,0,gq,j,q2,0);w=mat(w,q1,0,s[b+4],s[b+5],s[b+6],gp[i*3],gp[i*3+1],gp[i*3+2])}
    for(const k of['m','p','r','s']){const c=o.clip[k];if(c)w=track(w,c,o.clip.K,o.t,aw>.001?o.act[k]:null,o.act?.K,o.at,aw);else w=idm(w)}
    rot(v0,0,gq,HEAD*4,0,0,0);const hx=gp[HEAD*3],hy=gp[HEAD*3+1];o.head[0]=hx;o.head[1]=hy;o.head[2]=gp[HEAD*3+2]+.09;o.hw[0]=p.x+hx*o.ca-hy*o.sa;o.hw[1]=p.y+hx*o.sa+hy*o.ca;o.hw[2]=o.head[2]}
  const mat=(w,q,j,hx,hy,hz,px_,py,pz)=>{const a=q[j],x=q[j+1],y=q[j+2],z=q[j+3],r=[1-2*(y*y+z*z),2*(x*y-z*a),2*(x*z+y*a),2*(x*y+z*a),1-2*(x*x+z*z),2*(y*z-x*a),2*(x*z-y*a),2*(y*z+x*a),1-2*(x*x+y*y)];
    bd[w]=r[0];bd[w+1]=r[1];bd[w+2]=r[2];bd[w+3]=px_-(r[0]*hx+r[1]*hy+r[2]*hz);bd[w+4]=r[3];bd[w+5]=r[4];bd[w+6]=r[5];bd[w+7]=py-(r[3]*hx+r[4]*hy+r[5]*hz);bd[w+8]=r[6];bd[w+9]=r[7];bd[w+10]=r[8];bd[w+11]=pz-(r[6]*hx+r[7]*hy+r[8]*hz);return w+12};
  const idm=w=>{bd.fill(0,w,w+12);bd[w]=bd[w+5]=bd[w+10]=1;return w+12};
  const tk0=new Float32Array(7),tk1=new Float32Array(7),tkey=(c,K,t,z)=>{const f=(t*10)%K,i=Math.floor(f),u=f-i,a=i*7,b=a+7;for(let k=0;k<7;k++)z[k]=c[a+k]+(c[b+k]-c[a+k])*u};
  const track=(w,c,K,t,d,Kd,td,wd)=>{const z=tk0;tkey(c,K,t,z);if(d){tkey(d,Kd,td,tk1);const g=z[0]*tk1[0]+z[1]*tk1[1]+z[2]*tk1[2]+z[3]*tk1[3]<0?-1:1;for(let k=0;k<7;k++)z[k]+=(tk1[k]*(k<4?g:1)-z[k])*wd}
    let l=0;for(let k=0;k<4;k++)l+=z[k]*z[k];l=1/Math.sqrt(l);for(let k=0;k<4;k++)z[k]*=l;return mat(w,z,0,0,0,0,z[4],z[5],z[6])};
  // ---------------- where people look
  const by=Object.fromEntries(ppl.map(o=>[o.p.id,o])),PAIR={afro:'pony',pony:'afro'};let turn=0,turnT=3;
  const aim=(o,x,y,z)=>{const dx=x-o.hw[0],dy=y-o.hw[1],dz=z-o.hw[2]-.06,X=dx*o.ca+dy*o.sa,Y=-dx*o.sa+dy*o.ca;return[Math.atan2(X,-Y),-Math.atan2(dz,Math.hypot(X,Y))]};
  const near=(o,x,y,z)=>{const c=Math.cos(o.p.face),s=Math.sin(o.p.face);return[o.p.x+c*x-s*y,o.p.y+s*x+c*y,z]}; // x ahead of the seat, y to the left
  function choose(o){const p=o.p,r=Math.random();o.lt=rnd(1.6,5);
    if(PAIR[p.id]&&by[PAIR[p.id]]&&r<.74){o.look={who:by[PAIR[p.id]]};o.lt=rnd(2.2,6);return}
    if(p.act){ // the barista: mostly up and into the room, now and then down at the cloth
      const t=o.t;if(t>.4&&t<6.4?r<.42:r<.12){o.look={at:near(o,.40,rnd(-.36,-.18),.95)};o.lt=rnd(1,2.2);return}
      if(r<.62&&by.pony){const q=ppl[Math.floor(Math.random()*ppl.length)];if(q!==o){o.look={who:q};o.lt=rnd(1.5,3.2);return}}
      const a=rnd(-.8,.6);o.look={at:near(o,Math.cos(a)*4.5,Math.sin(a)*4.5,rnd(1.45,1.7))};o.lt=rnd(1.4,3.4);return}
    if(p.type&&r<.82){o.look={at:near(o,.52,rnd(-.08,.08),p.table+rnd(.08,.18))};o.lt=rnd(1.5,5);return}
    if(p.book&&r<.88){const b=p.book;o.look={at:near(o,-b[1]+rnd(-.06,.06),b[0]*-1+rnd(-.1,.1),p.table)};o.lt=rnd(1.2,3.5);return}
    if(p.phone&&r<.85){o.look={phone:1};o.lt=rnd(3,9);return}
    if(p.pitcher&&r<.8){o.look={at:near(o,.37,0,1.08)};o.lt=rnd(2,6);return}
    if(r<.5){o.look=null;return} // as in the clip
    const a=rnd(-.9,.9);o.look={at:near(o,Math.cos(a)*3.5,Math.sin(a)*3.5,rnd(.9,1.75))}}
  const st={ms:0};let tick=0,time=0;const fr=new T.Frustum(),pm=new T.Matrix4(),sp=new T.Sphere();
  // order: looks up, smiles and nods, puts the cloth aside, pours. Without a player he makes a cup for somebody else now and then
  const work=(o,dt)=>{const end=(o.act.K-1)/10;if(o.ord===null&&(o.auto-=dt)<0){o.ord=.9;o.auto=rnd(35,70)}
    if(o.ord!==null){const was=o.ord;o.ord+=dt;if(was<.9)o.nod=o.greet?.16*Math.sin(Math.PI*cl((o.ord-.25)/.6,0,1))**2:0;else o.nod=0;
      if(o.ord>.9){if(o.at<end){o.aw=Math.min(1,o.aw+dt/.45);if(o.aw>=1)o.t=.05;o.at=Math.min(end,o.at+dt*(o.aw<1?.25:1.08))}else if((o.aw-=dt/.5)<=0){o.aw=0;o.at=0;o.ord=null;o.greet=0}}}
    if(o.hi>0)o.hi-=dt};
  function think(o,dt,P){const p=o.p;o.time=time;if(o.act)work(o,dt);if(o.aw<1)o.t=(o.t+dt*(o.ord!==null?1-o.aw:1))%(o.clip.K/10);if(o.talk){o.tt=(o.tt+dt)%(o.talk.K/10);o.tw=cl(o.tw+(o.speak?dt:-dt)/.8,0,1)}
    // the player comes close: a glance, then back to their own things
    o.cool-=dt;const dx=P.x-o.hw[0],dy=P.y-o.hw[1],d=Math.hypot(dx,dy);let pa=null;
    if(d<(o.act&&(o.hi>0||o.greet)?9:3.2)&&d>.3){pa=aim(o,P.x,P.y,P.eye);if(Math.abs(pa[0])<1.25){if(o.cool<0&&!(o.look&&o.look.player)){o.look={player:1};o.lt=rnd(1.1,2.4);o.cool=o.lt+rnd(5,13)}}else pa=null}
    if(o.act){ // eyes on the milk while he pours, on the player when he takes the order and when it is done
      if(o.ord!==null&&o.at>.15&&o.at<4.7){o.look={at:near(o,.37,.05,1.10)};o.lt=.1}else if(pa&&(o.hi>0||o.greet&&o.ord!==null&&o.ord<.95)){if(Math.abs(pa[0])<1.4){o.look={player:1};o.lt=.3}}}
    if(o.look&&o.look.player&&!pa)o.lt=0;
    if((o.lt-=dt)<0)choose(o);
    // while the cup is up the head belongs to the clip, or the cup would meet the nose
    if(p.table&&o.clip.m&&o.clip.m[Math.floor(o.t*10+4)%o.clip.K*7+6]>p.table+.10){o.look=null;o.lt=.8}
    let ty=o.by||0,tp=o.bp||0,free=1;const L=o.look;if(L){free=0;const a=L.player?pa:L.who?aim(o,L.who.hw[0],L.who.hw[1],L.who.hw[2]+.06):L.phone&&o.clip.p?(()=>{const i=Math.floor(o.t*10)%o.clip.K*7,c=o.clip.p,X=c[i+4]-o.head[0],Y=c[i+5]-o.head[1],Z=c[i+6]-o.head[2]-.03;return[Math.atan2(X,-Y),-Math.atan2(Z,Math.hypot(X,Y))]})():aim(o,...L.at);if(a){ty=a[0];tp=a[1]}else free=1}
    // the head goes part of the way, slowly; the eyes jump there first and hold
    const wy=free?0:cl(wrap(ty-(o.by||0)),-1.05,1.05)*.80,wp=free?(p.phone?.34:0):cl(tp-(o.bp||0),-.55,.55)*.62,k=22,c=8.6;o.vy+=((wy-o.yaw)*k-o.vy*c)*dt;o.vp+=((wp-o.pit)*k-o.vp*c)*dt;o.yaw+=o.vy*dt;o.pit+=o.vp*dt;
    if((o.st=(o.st||0)-dt)<0){o.st=rnd(.35,1.7);o.sx=rnd(-.045,.045);o.sy=rnd(-.03,.03)}
    const gy=free?o.sx*3:wrap(ty-(o.by||0)-o.yaw)+o.sx,gp_=free?.06+o.sy:tp-(o.bp||0)-o.pit+o.sy,e=1-Math.exp(-dt*26);const py=o.ey;o.ey+=(cl(gy,-.52,.52)-o.ey)*e;o.ep+=(cl(gp_,-.25,.42)-o.ep)*e;
    // blinks, more likely with a big eye movement
    o.bt-=dt;if(o.bt<0||(Math.abs(o.ey-py)>.10&&o.bt<2.5&&Math.random()<.12)){o.bt=Math.random()<.15?.32:rnd(2.2,6.2);o.bl=0}if(o.bl!==undefined){o.bl+=dt;const b=o.bl;o.blink=b<.07?b/.07:b<.11?1:b<.27?1-(b-.11)/.16:0;if(b>.27)o.bl=undefined}
    // speech: syllables, pauses between phrases
    let j=0,oo=0;if(o.speak){const f=nz(time*.55,o.i+3)>-.35?1:0,s=Math.abs(nz(time*5.2,o.i+9));j=f*s*.115;oo=f*Math.max(0,nz(time*3.1,o.i+5))}o.jaw+=(j-o.jaw)*Math.min(1,dt*20);o.oo=(o.oo||0)+(oo-(o.oo||0))*Math.min(1,dt*14);
    const sm=L&&L.player?.9:o.speak?.45+.4*nz(time*.3,o.i):PAIR[p.id]?.35:p.act?(o.aw>.5?.42:.62):p.spare?.42:.20;o.smile+=(sm-o.smile)*Math.min(1,dt*3);const bw=(o.speak?.5*nz(time*.9,o.i+2)+.2:0)+(L&&L.player?.45:0);o.brow=(o.brow||0)+(bw-(o.brow||0))*Math.min(1,dt*6)}
  function update(dt,P,cam,all){const t0=performance.now();tick++;time+=dt;
    if((turnT-=dt)<0){turn=Math.random()<.12?-1:turn===0?1:0;turnT=turn<0?rnd(1,2.5):rnd(3,7.5);if(by.afro)by.afro.speak=turn===0?1:0;if(by.pony)by.pony.speak=turn===1?1:0}
    pm.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);fr.setFromProjectionMatrix(pm);const cx=cam.position.x,cy=-cam.position.z,cz=cam.position.y,zoom=cam.projectionMatrix.elements[5];let any=false;
    for(const o of ppl){const d=Math.hypot(cx-o.p.x,cy-o.p.y,cz-1),e=d/zoom*1.7;o.acc+=dt;sp.center.set(o.p.x,.85,-o.p.y);sp.radius=2;const vis=all||fr.intersectsSphere(sp);o.lod=o.lod===0?(e>4.6?1:0):(e<4.1?0:1);o.mesh.geometry=o.g[o.lod];
      const every=all?1:!vis?0:e<4.5?1:e<9?2:3;if(!every){if(o.acc>.4){think(o,Math.min(o.acc,.1),P);o.acc=0}continue}
      if((tick+o.phase)%every)continue;let a=Math.min(o.acc,.25);o.acc=0;while(a>0){const h=Math.min(a,.04);think(o,h,P);a-=h}pose(o);any=true}
    un.frame.value=(un.frame.value+1)%1024;if(any)bones.needsUpdate=true;st.ms=st.ms*.95+(performance.now()-t0)*.05}
  for(const o of ppl){o.lod=1;o.time=0;o.oo=o.brow=0;o.sx=o.sy=0;think(o,.02,{x:99,y:99,eye:1.6});pose(o);pose(o);
    if(quality>1){const r=rounder(o.raw0,bd.subarray(o.i*TW*4,o.i*TW*4+PB*12),.00035);o.g[0]=mkG(r)}o.raw0=null}
  const colliders=ppl.map(o=>{const c=Math.cos(o.p.face),s=Math.sin(o.p.face),k=o.p.kind==='stand'?0:.08;return[o.p.x+c*k,o.p.y+s*k,o.p.kind==='stand'?.27:.30]});
  const B2=by.bari2;return{group,casters,order(){if(!B2?.act)return;B2.hi=1.2;B2.greet=1;if(B2.ord===null){B2.ord=0;B2.at=0}},ready(){if(B2)B2.hi=2.6},update,floorShadow,colliders,seats:ppl.map(o=>o.p.seat).filter(s=>s>=0),people:ppl,stats:st,uniforms:un,dispose(){for(const o of ppl)o.g.forEach(g=>g.dispose());m0.dispose();m1.dispose();cms.forEach(m=>m.dispose());bones.dispose();for(const t of[col,bod,dat,mic])gl.deleteTexture(t.userData.t)}}}
