// Live ray tracing for Ultra (q=3). Rays leave every shiny pixel at half the picture size, run through a box tree of the whole café (ultra/rt.bin, made by tools/bvh.mjs)
// and take the light of what they hit from a "light store": every surface photographed once with its own material and baked light. So one ray carries full bounced light,
// off-screen things are reflected too, and any change to materials or baked light is followed without touching this file.
//   const rt=createRT(R,scene,{world,level,U,people,extra});  await rt.load();  rt.frame(camera,w,h,{jumped});  rt.dispose()
// Results for the material shaders (shared uniforms U, see INTERFACE.md): uRtC light and the surface the ray left from, uRtS size, uRtOn.
import * as T from 'three';
const NW=2048,TW=4096,PC=13,HF=T.HalfFloatType,V=(x=0,y=0)=>new T.Vector2(x,y),val=v=>({value:v});
// ONE NUMBER for speed. 1 = a ray for every pixel that shines. .75 = matte surfaces (floor, wood) get one for every second pixel and share it, steel and glass keep all. Below that small things and panes far away go back to the usual reflections first; the floor always keeps its rays
export const RAYS_FOR=.75;
export const chunkSum=L=>{let h=2166136261;for(const c of L.chunks)for(const n of[c.nv,c.ni,c.vl,c.il]){h^=n;h=Math.imul(h,16777619)}return h>>>0}; // does the tree belong to this geometry?
export const solid=(c,d)=>c.g!=='glass'&&!d.glass&&!/_glass$/.test(c.m); // light goes through glass
// ------------------------------------------------------------------ shaders
const HEAD=`precision highp float;precision highp int;precision highp sampler2D;precision highp usampler2D;precision highp sampler2DArray;\n#define sat(x) clamp(x,0.,1.)\n`;
const VS=`in vec3 position;out vec2 v;void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
const OCT=`highp uint pk4(vec4 c){uvec4 u=uvec4(clamp(c,0.,1.)*255.+.5);return u.x|u.y<<8|u.z<<16|u.w<<24;}vec4 up4(highp uint u){return vec4(uvec4(u,u>>8,u>>16,u>>24)&255u)/255.;}
vec2 octE(vec3 d){d/=abs(d.x)+abs(d.y)+abs(d.z);return d.y>=0.?d.xz:(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);}
vec3 octD(vec2 o){vec3 d=vec3(o.x,1.-abs(o.x)-abs(o.y),o.y);if(d.y<0.)d.xz=(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);return normalize(d);}\n`;
// surface of a pixel: x normal, y flat normal, z depth in metres (0 = nothing), w roughness | how much of the reflection can be seen
const GB=OCT+`uniform usampler2D tG;uniform mat4 uInv;uniform vec3 uEye,uFwd;uniform ivec2 uUsed;
struct Sf{vec3 P,N,G,V;float z,ro,w;};
vec3 at(ivec2 p,float z){vec4 q=uInv*vec4((vec2(p)+.5)/vec2(uUsed)*2.-1.,1.,1.);vec3 d=q.xyz/q.w-uEye;return uEye+d*(z/dot(d,uFwd));}
Sf surf(ivec2 p){uvec4 g=texelFetch(tG,p,0);Sf s;s.z=uintBitsToFloat(g.z);s.P=at(p,s.z);s.N=octD(unpackSnorm2x16(g.x));s.G=octD(unpackSnorm2x16(g.y));vec4 m=up4(g.w);s.ro=m.x;s.w=m.y;s.V=normalize(uEye-s.P);return s;}\n`;
const TRACE=`uniform usampler2D tN,tA,tU;uniform sampler2D tT;uniform sampler2DArray tM;
uvec4 nd(uint i){return texelFetch(tN,ivec2(i&${NW-1}u,i>>${Math.log2(NW)}),0);}vec4 tr(uint i){return texelFetch(tT,ivec2(i&${TW-1}u,i>>${Math.log2(TW)}),0);}
uvec4 ta(uint i){return texelFetch(tA,ivec2(i&${TW-1}u,i>>${Math.log2(TW)}),0);}uvec4 tu(uint i){return texelFetch(tU,ivec2(i&${NW-1}u,i>>${Math.log2(NW)}),0);}
vec2 uvAt(uvec4 a,vec2 b){return unpackHalf2x16(a.x)*(1.-b.x-b.y)+unpackHalf2x16(a.y)*b.x+unpackHalf2x16(a.z)*b.y;}
#define SW(a,b) if(tn[a]>tn[b]){float q=tn[a];tn[a]=tn[b];tn[b]=q;uint r=lk[a];lk[a]=lk[b];lk[b]=r;}
bool trace(vec3 o,vec3 d,float tm,bool any,out float T,out uint id,out vec2 uv){
  vec3 iv=1./(abs(d)+1e-9)*mix(vec3(-1.),vec3(1.),greaterThanEqual(d,vec3(0.)));uint S[32];float D[32];int sp=0;uint cur=0u;T=tm;id=0xffffffffu;uv=vec2(0.);const uvec4 sh=uvec4(0u,8u,16u,24u);
  for(int it=0;it<400;it++){
    if((cur&0x80000000u)!=0u){uint c=(cur>>27)&15u,f=(cur&0x7ffffffu)*3u;
      for(uint k=0u;k<c;k++){uint b=f+k*3u;vec4 v0=tr(b);vec3 e1=tr(b+1u).xyz,e2=tr(b+2u).xyz,p=cross(d,e2);float dt=dot(e1,p);vec3 s=o-v0.xyz;float i=1./dt,u=dot(s,p)*i;vec3 q=cross(s,e1);float v=dot(d,q)*i,t=dot(e2,q)*i;
        if(u>=0.&&v>=0.&&u+v<=1.&&t>0.&&t<T){if(v0.w>0.){uvec4 a=tu(ta(b/3u).w>>8);if(textureLod(tM,vec3(uvAt(a,vec2(u,v)),float(a.w)),1.).a<.45)continue;}T=t;id=b/3u;uv=vec2(u,v);if(any)return true;}}
    }else{uint b=cur*4u;uvec4 n0=nd(b),lk=nd(b+1u),n2=nd(b+2u),n3=nd(b+3u);vec3 sc=uintBitsToFloat(((uvec3(n0.w,n0.w>>8,n0.w>>16)&255u)-1u)<<23)*iv,og=(uintBitsToFloat(n0.xyz)-o)*iv;
      vec4 ax=vec4((n2.xxxx>>sh)&255u)*sc.x+og.x,bx=vec4((n2.wwww>>sh)&255u)*sc.x+og.x,ay=vec4((n2.yyyy>>sh)&255u)*sc.y+og.y,by=vec4((n3.xxxx>>sh)&255u)*sc.y+og.y,az=vec4((n2.zzzz>>sh)&255u)*sc.z+og.z,bz=vec4((n3.yyyy>>sh)&255u)*sc.z+og.z;
      vec4 tn=max(max(min(ax,bx),min(ay,by)),max(min(az,bz),vec4(0.))),tf=min(min(max(ax,bx),max(ay,by)),min(max(az,bz),vec4(T)));tn=mix(vec4(1e30),tn,vec4(lessThanEqual(tn,tf*1.00001))*vec4(notEqual(lk,uvec4(0u))));
      SW(0,1)SW(2,3)SW(0,2)SW(1,3)SW(1,2)
      if(sp<29){if(tn.w<1e29){S[sp]=lk.w;D[sp++]=tn.w;}if(tn.z<1e29){S[sp]=lk.z;D[sp++]=tn.z;}if(tn.y<1e29){S[sp]=lk.y;D[sp++]=tn.y;}}
      if(tn.x<1e29){cur=lk.x;continue;}
    }
    for(;;){if(sp==0)return id!=0xffffffffu;cur=S[--sp];if(D[sp]<T)break;}
  }return id!=0xffffffffu;}
// the light store
uniform sampler2D tVx,tSky;uniform sampler2DArray tLm;uniform vec3 uSky;uniform float uCone,uLd;
vec3 vx(uint i){return texelFetch(tVx,ivec2(i&2047u,i>>11),0).rgb;}
vec3 sky(vec3 d,float l){return textureLod(tSky,vec2(atan(d.z,d.x)*.15915494+.5,1.-acos(clamp(d.y,-1.,1.))*.31830989),l).rgb*uSky;}
vec3 light(uint id,vec2 b,float w){uvec4 a=ta(id);uint k=a.w&3u;if(k==1u){vec2 u=unpackUnorm2x16(a.x)*(1.-b.x-b.y)+unpackUnorm2x16(a.y)*b.x+unpackUnorm2x16(a.z)*b.y;return textureLod(tLm,vec3(u,float((a.w>>3)&31u)),clamp(log2(w*uLd),0.,3.)).rgb;}
  vec3 c=vx(a.x)*(1.-b.x-b.y)+vx(a.y)*b.x+vx(a.z)*b.y;if(k==2u){uvec4 t=tu(a.w>>8);vec3 e1=tr(id*3u+1u).xyz;float m=length(unpackHalf2x16(t.y)-unpackHalf2x16(t.x))/max(length(e1),1e-4);c*=textureLod(tM,vec3(uvAt(t,b),float(t.w)),clamp(log2(w*m*float(textureSize(tM,0).x)),0.,8.)).rgb;}return c;}
// the guests as capsules: two texels each (end A + radius, end B + height in the picture strip), one row per guest, texel 0 = ball around the guest
uniform sampler2D tPe,tPc;uniform int uPn;
float cap(vec3 o,vec3 d,vec3 a,vec3 b,float r){vec3 ba=b-a,oa=o-a;float bb=dot(ba,ba),bd=dot(ba,d),bo=dot(ba,oa),rd=dot(d,oa),oo=dot(oa,oa),A=bb-bd*bd,B=bb*rd-bo*bd,C=bb*oo-bo*bo-r*r*bb,h=B*B-A*C;
  if(h>=0.){float t=(-B-sqrt(h))/max(A,1e-7),y=bo+t*bd;if(y>0.&&y<bb)return t;vec3 oc=y<=0.?oa:o-b;B=dot(d,oc);C=dot(oc,oc)-r*r;h=B*B-C;if(h>0.)return-B-sqrt(h);}return-1.;}
bool folk(vec3 o,vec3 d,inout float T,out vec4 c){bool f=false;int R=0;float y=0.;for(int i=0;i<uPn;i++){vec4 s=texelFetch(tPe,ivec2(0,i),0);vec3 q=s.xyz-o;float m=dot(q,d),e=dot(q,q)-m*m;if(e>s.w*s.w||m<-s.w||m-s.w>T)continue;
    for(int k=0;k<${PC};k++){vec4 a=texelFetch(tPe,ivec2(1+k*2,i),0),b=texelFetch(tPe,ivec2(2+k*2,i),0);if(a.w<=0.)continue;float t=cap(o,d,a.xyz,b.xyz,a.w);if(t>.002&&t<T){T=t;f=true;R=i;vec3 h=o+d*t;y=h.y;}}}
  c=f?texture(tPc,vec2((y-texelFetch(tPe,ivec2(${PC*2+1},R),0).x)*texelFetch(tPe,ivec2(${PC*2+1},R),0).y,(float(R)+.5)/float(max(uPn,1)))):vec4(0.);return f;}
`;
const RND=`uniform float uFr;float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void frameOf(vec3 N,out vec3 X,out vec3 Y){X=normalize(abs(N.y)<.9?cross(N,vec3(0.,1.,0.)):cross(N,vec3(1.,0.,0.)));Y=cross(N,X);}\n`;
// one ray over the gloss lobe (GGX, visible normals). o0 light + distance, o1 direction + density
// one target only: with two the driver compiles the shader a second time at its first picture, 0.47 s of standing still. x,y colour and distance, z direction, w how likely it was
const RAYS=HEAD+GB+RND+TRACE+`uniform float uSkip;layout(location=0)out highp uvec4 o0;
// the rays of every second pixel (a chessboard that changes sides each picture) stand in the left half, the others in the right one: matte surfaces can go without the second half (uSkip)
void main(){ivec2 p=ivec2(gl_FragCoord.xy);int hw=(uUsed.x+1)>>1,b2=p.x>=hw?1:0;p.x=(p.x-b2*hw)*2+((p.y+b2+int(uFr))&1);if(p.x>=uUsed.x){o0=uvec4(0u);return;}uvec4 g=texelFetch(tG,p,0);o0=uvec4(0u);if(((g.w>>8)&255u)==0u||g.z==0u)return;Sf s=surf(p);float al=max(s.ro*s.ro,.0015);if(b2==1&&s.ro>uSkip)return;vec2 fc=vec2(p)+.5+5.588238*uFr;
  vec3 X,Y;frameOf(s.N,X,Y);vec3 v=normalize(vec3(al*dot(s.V,X),al*dot(s.V,Y),max(dot(s.V,s.N),.02))),t1=v.z<.9999?normalize(cross(vec3(0.,0.,1.),v)):vec3(1.,0.,0.),t2=cross(v,t1);
  float r=sqrt(ign(fc)*.93),ph=6.2831853*ign(fc.yx+vec2(47.3,11.9)),a=r*cos(ph),b=r*sin(ph),k=.5*(1.+v.z);b=(1.-k)*sqrt(1.-a*a)+k*b;vec3 h=a*t1+b*t2+sqrt(max(0.,1.-a*a-b*b))*v;h=normalize(vec3(al*h.x,al*h.y,max(h.z,0.)));
  vec3 H=X*h.x+Y*h.y+s.N*h.z,L=reflect(-s.V,H);float gl=dot(L,s.G);if(gl<.01)L=normalize(L+s.G*(.02-gl));
  float t;uint id;vec2 uv;bool hit=trace(s.P+s.G*(.0012+s.z*.0006),L,200.,false,t,id,uv);vec4 pc;vec3 c;if(folk(s.P+s.G*.004,L,t,pc))c=pc.rgb;else if(hit)c=light(id,uv,(s.z*uCone+t*(uCone+al*.7)));else{c=sky(L,log2(1.+al*300.));t=90.;}
  float nh=max(dot(s.N,H),0.),D=nh*nh*(al*al-1.)+1.;D=al*al/(3.14159*D*D);c=min(max(c,vec3(0.)),vec3(24.));o0=uvec4(packHalf2x16(c.rg),packHalf2x16(vec2(c.b,t)),packSnorm2x16(octE(L)),floatBitsToUint(max(D,1e-6)));}`;
// window and cabinet panes: one clean mirror ray each, moved about inside its pixel so that the frame filter smooths the edges
const PANES=HEAD+GB+RND+TRACE+`uniform usampler2D tS;layout(location=0)out vec4 o0;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);uvec4 g=texelFetch(tG,p,0);o0=vec4(0.);float zs=uintBitsToFloat(texelFetch(tS,p,0).z);if(g.z==0u||((g.w>>8)&255u)==0u)return;Sf s=surf(p);if(zs>0.&&zs<s.z-.01)return;vec3 X,Y;frameOf(s.V,X,Y);vec2 fc=gl_FragCoord.xy+5.588238*uFr,j=vec2(ign(fc),ign(fc.yx+17.7))-.5;
  vec3 P=s.P+s.G*.0015,L=reflect(-normalize(s.V+(X*j.x+Y*j.y)*uCone),s.N);float t;uint id;vec2 uv;bool hit=trace(P,L,200.,false,t,id,uv);vec4 pc;vec3 c;if(folk(P,L,t,pc))c=pc.rgb;else if(hit)c=light(id,uv,(s.z+t)*uCone);else c=sky(L,1.);o0=vec4(min(max(c,vec3(0.)),vec3(24.)),1.);}`;
// neighbours share their rays: each is weighed by how well it fits this pixel's own lobe, so contact stays sharp while the noise drops
const SHARE=HEAD+GB+RND+`uniform highp usampler2D tR;uniform float uPx;layout(location=0)out vec4 o0;
uvec4 ry(ivec2 k){int hw=(uUsed.x+1)>>1;return texelFetch(tR,ivec2((k.x>>1)+((k.x+k.y+int(uFr))&1)*hw,k.y),0);}
ivec2 side(ivec2 k){k.x^=1;return min(k,uUsed-1);} // the pixel next to it has a ray
vec4 col(uvec4 r){return vec4(unpackHalf2x16(r.x),unpackHalf2x16(r.y));}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);uvec4 g=texelFetch(tG,p,0);o0=vec4(0.);if(((g.w>>8)&255u)==0u||g.z==0u)return;Sf s=surf(p);float al=max(s.ro*s.ro,.0015),a2=al*al;uvec4 r0=ry(p);if(r0.w==0u)r0=ry(side(p));vec4 c0=col(r0);
  float R=clamp(al*uPx*(c0.a/(c0.a+s.z))*.9,1.,TAPR),an=6.2831853*ign(gl_FragCoord.xy+5.588238*uFr+31.7);vec3 sm=vec3(0.);float W=0.,tt=0.;
  for(int i=0;i<TAPS;i++){vec2 q=vec2(0.);if(i>0){float r=sqrt((float(i)-.3)/float(TAPS-1))*R,t=an+float(i)*2.39996;q=vec2(cos(t),sin(t))*r;}ivec2 k=clamp(p+ivec2(floor(q+.5)),ivec2(0),uUsed-1);uvec4 rq=ry(k);if(rq.w==0u){k=side(k);rq=ry(k);if(rq.w==0u)continue;}vec4 c=col(rq);vec3 rd=vec3(unpackSnorm2x16(rq.z),uintBitsToFloat(rq.w));
    uvec4 h=texelFetch(tG,k,0);float z=uintBitsToFloat(h.z);vec3 Q=at(k,z);if(abs(dot(Q-s.P,s.G))>.004+s.z*.003)continue;vec3 N2=octD(unpackSnorm2x16(h.x));if(dot(N2,s.N)<.93-al*.5)continue;
    vec3 L=octD(rd.xy);if(c.a<80.)L=normalize(Q+L*c.a-s.P);vec3 H=normalize(L+s.V);float nl=dot(s.N,L);if(nl<=0.)continue;float nh=max(dot(s.N,H),0.),D=nh*nh*(a2-1.)+1.;D=a2/(3.14159*D*D);float w=min(D/max(rd.z,1e-4),4.)*(i==0?1.:.9);float l=max(c.r,max(c.g,c.b));w=w+1e-4;sm+=c.rgb/(1.+l)*w;tt+=c.a*w;W+=w;}
  if(W<=0.){float l=max(c0.r,max(c0.g,c0.b));o0=vec4(c0.rgb/(1.+l),c0.a);return;}o0=vec4(sm/W,tt/W);}`; // kept tone-compressed until the end
// over time: follow the surface and the mirrored thing behind it, take the older picture that fits, reject what was not there
const TIME=HEAD+GB+`uniform usampler2D tGp;uniform sampler2D tC,tH;uniform mat4 uPrev;uniform vec3 uPe,uPf;uniform float uCut,uMaxN;uniform vec2 uHs;layout(location=0)out vec4 o0;
vec4 hist(vec2 u,vec3 P,vec3 N,out float ok){vec2 f=u*vec2(uUsed)-.5;ivec2 b=ivec2(floor(f));f-=vec2(b);vec4 s=vec4(0.);float W=0.;ok=0.;if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.))))return s;float zw=dot(P-uPe,uPf);
  for(int i=0;i<4;i++){ivec2 k=ivec2(i&1,i>>1),q=b+k;if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,uUsed)))continue;uvec4 g=texelFetch(tGp,q,0);float z=uintBitsToFloat(g.z);if(z<=0.||abs(z-zw)>.012*zw+.004)continue;if(dot(octD(unpackSnorm2x16(g.y)),N)<.9)continue;vec4 h=texelFetch(tH,q,0);if(h.a<=0.)continue;float w=(k.x==1?f.x:1.-f.x)*(k.y==1?f.y:1.-f.y);s+=h*w;W+=w;}
  if(W>.05){ok=W;s/=W;}return s;}
vec4 cat(vec2 u){vec2 S=vec2(uUsed),q=u*S,c=floor(q-.5)+.5,f=q-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;vec2 p0=(c-1.)*uHs,p3=(c+2.)*uHs,p12=(c+w2/w12)*uHs,hi=(S-.5)*uHs,lo=.5*uHs;p0=clamp(p0,lo,hi);p3=clamp(p3,lo,hi);p12=clamp(p12,lo,hi);
  vec4 h=texture(tH,vec2(p12.x,p0.y))*(w12.x*w0.y)+texture(tH,vec2(p0.x,p12.y))*(w0.x*w12.y)+texture(tH,p12)*(w12.x*w12.y)+texture(tH,vec2(p3.x,p12.y))*(w3.x*w12.y)+texture(tH,vec2(p12.x,p3.y))*(w12.x*w3.y);return h/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y);}
vec2 prj(vec3 P){vec4 q=uPrev*vec4(P,1.);return q.w>.02?q.xy/q.w*.5+.5:vec2(-9.);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);uvec4 g=texelFetch(tG,p,0);o0=vec4(0.);if(((g.w>>8)&255u)==0u||g.z==0u)return;Sf s=surf(p);vec4 c=texelFetch(tC,p,0);vec3 m=vec3(0.),m2=vec3(0.);float n=0.,tm=0.;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){if(abs(x)+abs(y)>3)continue;ivec2 k=clamp(p+ivec2(x,y),ivec2(0),uUsed-1);uvec4 h=texelFetch(tG,k,0);if(((h.w>>8)&255u)==0u)continue;if(abs(uintBitsToFloat(h.z)-s.z)>.03*s.z+.01||dot(octD(unpackSnorm2x16(h.y)),s.G)<.9)continue;vec4 a=texelFetch(tC,k,0);m+=a.rgb;m2+=a.rgb*a.rgb;tm+=a.a;n+=1.;}
  m/=n;tm/=n;vec3 sg=sqrt(max(m2/n-m*m,vec3(0.)));
  if(uCut<.5){float k0,k1=0.;vec2 u0=prj(s.P),u1=u0;vec4 h=hist(u0,s.P,s.G,k0);if(k0>.98)h.rgb=max(cat(u0).rgb,vec3(0.));
    // a mirrored thing moves over the surface: look it up where its mirror image stood
    vec3 I=s.P-s.V*tm;u1=prj(I);float mir=1.-smoothstep(.10,.45,s.ro);vec4 h1=vec4(0.);
    if(k0>0.){ivec2 q=ivec2(u1*vec2(uUsed));if(all(greaterThanEqual(q,ivec2(0)))&&all(lessThan(q,uUsed))){uvec4 gg=texelFetch(tGp,q,0);vec4 w=vec4(0.);if(((gg.w>>8)&255u)!=0u&&dot(octD(unpackSnorm2x16(gg.y)),s.G)>.97&&abs(float((gg.w)&255u)/255.-s.ro)<.12){h1=cat(u1);k1=1.;}}
      vec3 d0=abs(h.rgb-m)/(sg+.02),d1=abs(h1.rgb-m)/(sg+.02);if(k1>0.&&(dot(d1,vec3(1.))<dot(d0,vec3(1.))*mix(1.,1.6,mir)))h.rgb=h1.rgb;
      float N=min(h.a+1.,uMaxN),gm=mix(1.1,1.7,smoothstep(.1,.35,s.ro));vec3 H=clamp(h.rgb,m-sg*gm-.004,m+sg*gm+.004);float d=length(H-h.rgb)/(length(sg)+.02);N=max(1.,N*(1.-.55*sat(d)));o0=vec4(mix(H,c.rgb,1./N),N);return;}}
  o0=vec4(mix(c.rgb,m,.7),1.);}`;
// last pass, not fed back: wide lobes are smoothed over the surface, tight ones stay as they are. Leaves tone compression
// light and the surface it belongs to in ONE picture: the café's own materials are close to the limit of 16. x,w light, y bumped normal, z depth (0 = no ray), upper half of w flat normal
const LAST=HEAD+GB+`uniform sampler2D tC,tD;uniform float uPx;layout(location=0)out highp uvec4 o0;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);uvec4 g=texelFetch(tG,p,0);o0=uvec4(0u);if(((g.w>>8)&255u)==0u||g.z==0u)return;Sf s=surf(p);vec4 c=texelFetch(tC,p,0);vec2 tt=vec2(0.);for(int i=0;i<5;i++){float d=texelFetch(tD,clamp(p+(i==0?ivec2(0):i<3?ivec2(i*4-6,0):ivec2(0,i*4-14)),ivec2(0),uUsed-1),0).a;if(d>0.)tt+=vec2(d,1.);}float t=tt.x/max(tt.y,1.),al=s.ro*s.ro,R=min(al*uPx*(t/(t+s.z))*.45,5.)*mix(1.6,1.,sat(c.a/12.));vec3 a=c.rgb;float W=1.;
  if(R>.6)for(int i=0;i<8;i++){float an=float(i)*.7853982+float((p.x+p.y)&1)*.39,r=R*(i%2==0?1.:.5);ivec2 k=clamp(p+ivec2(floor(vec2(cos(an),sin(an))*r+.5)),ivec2(0),uUsed-1);uvec4 h=texelFetch(tG,k,0);if(((h.w>>8)&255u)==0u)continue;vec3 Q=at(k,uintBitsToFloat(h.z));if(abs(dot(Q-s.P,s.G))>.004+s.z*.003||dot(octD(unpackSnorm2x16(h.x)),s.N)<.95-al)continue;float w=i%2==0?.5:.8;a+=texelFetch(tC,k,0).rgb*w;W+=w;}
  a/=W;a/=max(1.-max(a.r,max(a.g,a.b)),.03);vec2 fn=unpackSnorm2x16(g.y);
  o0=uvec4(packHalf2x16(a.rg),g.x,g.z,(packHalf2x16(vec2(a.b,0.))&65535u)|(uint(int(round(fn.x*127.))+128)<<16)|(uint(int(round(fn.y*127.))+128)<<24));}`;
const GROW=HEAD+`uniform sampler2D tS;in vec2 v;out vec4 o;void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(tS,0)-1;vec4 c=texelFetch(tS,p,0);if(c.a>0.){o=vec4(c.rgb,1.);return;}vec4 s=vec4(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec4 t=texelFetch(tS,clamp(p+ivec2(x,y),ivec2(0),m),0);if(t.a>0.)s+=vec4(t.rgb,1.);}o=s.a>0.?vec4(s.rgb/s.a,1.):vec4(0.);}`;
const COPYA=HEAD+`uniform sampler2D tS;uniform float uAl;in vec2 v;out vec4 o;void main(){o=texture(tS,v);o.rgb=min(max(o.rgb,vec3(0.)),vec3(500.));if(uAl<.5)o.a=1.;}`;

// ------------------------------------------------------------------ worker: triangles in tree order
function pack(m){const{id,src,NW,TW}=m,N=id.length,P=new Float32Array(N*9),At=new Uint32Array(N*4);let k=0;const st=new Uint32Array(src.length+1);src.forEach((s,i)=>{st[i]=k;const p=s.p,ix=s.ix;for(let j=0;j<ix.length;j++){const q=ix[j]*3;P[k*9+(j%3)*3]=p[q];P[k*9+(j%3)*3+1]=p[q+1];P[k*9+(j%3)*3+2]=p[q+2];if(j%3===2)k++}});st[src.length]=k;if(k!==N)throw new Error('triangles '+k+' of '+N);
  const f=new Float32Array(1),u=new Uint32Array(f.buffer),half=v=>{f[0]=v;const x=u[0],s=(x>>>16)&0x8000,e=((x>>>23)&255)-112;return e<=0?s:e>30?s|0x7bff:s|e<<10|((x&0x7fffff)+0x1000>>>13)},of=new Uint32Array(N);src.forEach((s,i)=>of.fill(i,st[i],st[i+1]));
  const H=Math.ceil(N*3/TW),F=new Float32Array(TW*H*4),uvs=[];let nu=0;
  for(let i=0;i<N;i++){const g=id[i],o=i*12,s9=g*9,S=src[of[g]],j=(g-st[of[g]])*3,a=S.ix[j],b=S.ix[j+1],c=S.ix[j+2],w=i*4;for(let q=0;q<3;q++){F[o+q]=P[s9+q];F[o+4+q]=P[s9+3+q]-P[s9+q];F[o+8+q]=P[s9+6+q]-P[s9+q]}F[o+3]=S.cut?1:0;
    let ui=0;if(S.uv){ui=nu++;const q=[a,b,c].map(v=>[S.uv[v*2]*S.su[0],S.uv[v*2+1]*S.su[1]]),fx=Math.floor(Math.min(q[0][0],q[1][0],q[2][0])),fy=Math.floor(Math.min(q[0][1],q[1][1],q[2][1]));uvs.push(...q.map(v=>(half(v[0]-fx)|half(v[1]-fy)<<16)>>>0),S.tl)}
    if(S.lm){At[w]=S.lm[a*2]|S.lm[a*2+1]<<16;At[w+1]=S.lm[b*2]|S.lm[b*2+1]<<16;At[w+2]=S.lm[c*2]|S.lm[c*2+1]<<16;At[w+3]=(1|S.ll<<3|ui<<8)>>>0}else{At[w]=S.base+a;At[w+1]=S.base+b;At[w+2]=S.base+c;At[w+3]=((S.tex?2:0)|ui<<8)>>>0}}
  const Au=new Uint32Array(TW*Math.ceil(N/TW)*4);Au.set(At);const Uu=new Uint32Array(NW*Math.max(1,Math.ceil(nu/NW))*4);Uu.set(uvs);return{F,Au,Uu}}
const inWorker=(m,tr)=>new Promise((ok,no)=>{const u=URL.createObjectURL(new Blob([`const pack=${pack};onmessage=e=>{try{const r=pack(e.data);postMessage(r,[r.F.buffer,r.Au.buffer,r.Uu.buffer])}catch(x){postMessage({err:String(x)})}}`],{type:'text/javascript'})),w=new Worker(u),end=()=>{w.terminate();URL.revokeObjectURL(u)};w.onmessage=e=>{end();e.data.err?no(new Error(e.data.err)):ok(e.data)};w.onerror=e=>{end();no(new Error(e.message))};w.postMessage(m,tr)});

export function createRT(R,scene,{world:W,level:L,U,people,extra=null,base='ultra/',plain=null,settled=null}={}){
  const noG=U.uRtPg.value,gl=R.getContext(),junk=[],keep=o=>(junk.push(o),o),G=W.groups;let ready=false,dead=false;
  const tri=keep(new T.BufferGeometry());tri.setAttribute('position',new T.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));const quad=new T.Mesh(tri),qs=new T.Scene(),qc=new T.OrthographicCamera(-1,1,1,-1,0,1);quad.frustumCulled=false;qs.add(quad);qs.matrixWorldAutoUpdate=false;
  const draw=(m,t,w,h,layer=0,mip=0)=>{quad.material=m;if(t){t.viewport.set(0,0,w??t.width,h??t.height);t.scissorTest=false}R.setRenderTarget(t,layer,mip);R.render(qs,qc)};
  const mk=(fs,u,d={},extraOpt={})=>keep(new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:VS,fragmentShader:fs,uniforms:u,defines:d,depthTest:false,depthWrite:false,blending:T.NoBlending,...extraOpt}));
  const data=(a,w,h,int)=>{const t=keep(new T.DataTexture(a,w,h,int?T.RGBAIntegerFormat:T.RGBAFormat,int?T.UnsignedIntType:T.FloatType));if(int)t.internalFormat='RGBA32UI';t.needsUpdate=true;t.onUpdate=()=>{t.image={data:null,width:w,height:h}};return t};
  const S={tG:val(null),uInv:val(new T.Matrix4()),uEye:val(new T.Vector3()),uFwd:val(new T.Vector3()),uUsed:val(V()),uFr:val(0),uPx:val(1),tN:val(null),tT:val(null),tA:val(null),tU:val(null),tM:val(null),tVx:val(null),tSky:val(null),tLm:val(null),uSky:val(new T.Vector3(1,1,1)),uCone:val(.0005),uLd:val(100),tPe:val(null),tPc:val(null),uPn:val(0)};
  const mRay=mk(RAYS,{...S,uSkip:val(9)}),mShare=mk(SHARE,{...S,tR:val(null)},{TAPS:9,TAPR:'14.'}),mTime=mk(TIME,{...S,tGp:val(null),tC:val(null),tH:val(null),uPrev:val(new T.Matrix4()),uPe:val(new T.Vector3()),uPf:val(new T.Vector3()),uCut:val(1),uMaxN:val(20),uHs:val(V())}),mPane=mk(PANES,{...S,tG:val(null),tS:val(null)}),mLast=mk(LAST,{...S,tC:val(null),tD:val(null)});
  const list=[];for(const k of Object.keys(G))if(Array.isArray(G[k]))for(const m of G[k])if(m.userData?.nv&&!list.includes(m))list.push(m); // every chunk mesh
  // life.js gives a few meshes (order screens) a material of its own: for those the café's first material is read
  const matOf=m=>{if(m.material.uniforms?.tC)return m.material;const c=m.userData,k=c.lit==='lm'?'LM':c.lit==='v'?'VL':'';return W.mats.find(x=>x.name===c.m&&x.userData.zone===c.z&&(!k||k in x.defines))};
  // ---------------- the light store: each surface photographed once from straight above with its own shader
  const cut1=s=>s.replaceAll('cameraPosition-p)','vec3(0.,1.,0.))').replaceAll('sunFace(vP)','1.').replaceAll('cameraPosition','(vP+normalize(vN)*1.5)').replaceAll('!gl_FrontFacing','false').replace(/discard;/g,';');
  function shotMat(m,kind,tex){const u={...m.uniforms,uTexel:val(V()),uBase:val(0),capLod:val(0)};const d={...m.defines};delete d.SSR;delete d.HQ;delete d.CUT;delete d.RT_REFL;let v=m.vertexShader,f=cut1(plain?.get(m)??m.fragmentShader); // Ultra surfaces rewrite these shaders while we load: the store always reads the plain ones
   
    const pos=kind==='lm'?'gl_Position=vec4(uv1*2.-1.,0.,1.);':'{int q=gl_VertexID+int(uBase+.5);gl_Position=vec4((vec2(q&2047,q>>11)+.5)*uTexel*2.-1.,0.,1.);gl_PointSize=1.;}';
    v='uniform vec2 uTexel;uniform float uBase;\n'+v.replace(/gl_Position\s*=\s*projectionMatrix[^;]*;/,pos);if(!v.includes(pos))return null;f='uniform float capLod;\n'+(tex?f.replace(/vec4 c=texture2D\(tC,u\);/,'vec4 c=vec4(1.);'):kind==='v'?f.replace(/vec4 c=texture2D\(tC,u\);/,'vec4 c=textureLod(tC,u,capLod);'):f);
    return keep(new T.ShaderMaterial({name:'store_'+m.name,vertexShader:v,fragmentShader:f,uniforms:u,defines:d,side:T.DoubleSide,depthTest:false,depthWrite:false,blending:T.NoBlending}))}
  // big data pictures go to the card in pieces of 4 MB, one per picture: 59 MB of corners at once was a stop of 0.5 s
  async function send(t){const{width:w,height:h}=t.image,up=t.onUpdate,n=Math.max(1,Math.floor(4e6/(w*16)));t.onUpdate=null;for(let y=0;y<h;y+=n){for(let k=y;k<Math.min(h,y+n);k++)t.addUpdateRange(k*w*4,w*4);t.needsUpdate=true;const c0=performance.now();R.initTexture(t);slow('send',c0);gl.flush();await breathe();if(dead)return}t.onUpdate=up;up?.()}
  const twin=o=>{const c=new o.constructor(o.geometry,o.material);c.receiveShadow=o.receiveShadow;c.castShadow=o.castShadow;return c}; // clone() would copy the whole userData through text
  const linked=ms=>{for(const m of ms){const p=R.properties.get(m).currentProgram?.program;if(p&&!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error('shader '+m.name+' does not compile: '+(gl.getAttachedShaders(p)||[]).map(x=>gl.getShaderInfoLog(x)).join(' ').slice(0,300)+(gl.getProgramInfoLog(p)||'').slice(0,300))}}; // rather no rays than black ones
  const breathe=()=>new Promise(r=>{let d=0;const f=()=>{if(!d++)r()};requestAnimationFrame(()=>setTimeout(f,0));setTimeout(f,40)}); // one slice of work per picture
  // the driver finishes a shader only when something is drawn with it: draw every one once, out of view, one per picture
  const wc=new T.PerspectiveCamera();wc.position.set(0,5000,0);wc.up.set(0,0,1);wc.lookAt(0,9000,0);wc.updateMatrixWorld();
  const late=[],slow=(n,t)=>{if(globalThis.__rtTest)gl.getError(); // tests only: wait for the driver, so that the right step gets the blame
    const d=performance.now()-t;if(d>40)late.push([n,Math.round(d)])};
  async function warm(s,t){const L=[...s.children],seen=new Set();for(const o of L)o.visible=false;for(const o of L){if(dead)return;const pr=R.properties.get(o.material).currentProgram;if(pr&&seen.has(pr))continue;seen.add(pr);o.visible=true;const t0=R.getRenderTarget(),ac=R.autoClear,c0=performance.now();R.autoClear=false;R.setRenderTarget(t);R.render(s,wc);slow(o.material.name,c0);R.setRenderTarget(t0);R.autoClear=ac;o.visible=false;await breathe()}}
  let tOn=0; // when the rays came on: they fade in over half a second, once
  const T0=performance.now(),times={},lap=n=>{times[n]=Math.round(performance.now()-T0)};
  async function load(target){
    const buf=await(async()=>{const r=await fetch(base+'rt.bin');if(!r.ok)throw new Error('rt.bin '+r.status);const b=await r.blob(),h=new Uint8Array(await b.slice(0,2).arrayBuffer());return h[0]===0x1f?new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():b.arrayBuffer()})();
    const h=new Uint32Array(buf,0,4),nn=h[1],N=h[2];if(h[0]!==0x52544231||h[3]!==chunkSum(L))throw new Error('rt.bin belongs to another version of the café: run tools/bvh.mjs');
    const nodes=new Uint32Array(NW*Math.ceil(nn*4/NW)*4);nodes.set(new Uint32Array(buf,16,nn*16));const id=new Uint32Array(buf.slice(16+nn*64,16+nn*64+N*4));
    lap('file');// what each chunk needs
    const src=[],lmT=[],texT=[],items=[];let base_=0,c1=performance.now();for(const c of L.chunks){const d=L.mats[c.m];if(!solid(c,d))continue;if(performance.now()-c1>6){await breathe();c1=performance.now();if(dead)return}const m=list.find(m=>m.userData===c);if(!m)throw new Error('no mesh for a chunk');const mo=matOf(m);if(!mo)throw new Error('cannot read the material of '+c.m);const un=mo.uniforms,g=m.geometry,p=g.attributes.position.array,ix=g.index.array,s={p:p.slice(),ix:ix.slice()};
      let el=0,ul=0,k=0;const uv=g.attributes.uv.array,su=[un.uU.value.x,un.uU.value.y];for(let i=0;i<ix.length;i+=3*Math.max(1,ix.length/900|0)){const a=ix[i],b=ix[i+1];el+=Math.hypot(p[a*3]-p[b*3],p[a*3+1]-p[b*3+1],p[a*3+2]-p[b*3+2]);ul+=Math.hypot((uv[a*2]-uv[b*2])*su[0],(uv[a*2+1]-uv[b*2+1])*su[1]);k++}el/=k;ul/=k;
      const img=un.tC.value,w=img?.image?.width||1,tl=()=>{let i=texT.indexOf(img);if(i<0){i=texT.length;texT.push(img)}return i},lm=c.lit==='lm'&&g.attributes.uv1;s.cut='CUT'in(mo.defines||{});s.tex=!lm&&w>1&&el>.03;if(s.cut||s.tex){s.uv=uv.slice();s.su=su;s.tl=tl()}
      if(lm){s.lm=g.attributes.uv1.array.slice();const q=un.tL.value;let i=lmT.indexOf(q);if(i<0){i=lmT.length;lmT.push(q)}s.ll=i}else{s.base=base_;base_+=c.nv}
      items.push({m,mo,s,lod:Math.max(0,Math.log2(Math.max(1,ul*w*.7)))});src.push(s)}
    const tr=[id.buffer];for(const s of src)for(const a of[s.p,s.ix,s.uv,s.lm])if(a)tr.push(a.buffer);const slim=src.map(s=>({...s}));const r=await inWorker({id,src:slim,NW,TW},tr);if(dead)return;
    lap('packed');
    S.tN.value=data(nodes,NW,nodes.length/4/NW,1);await send(S.tN.value);if(dead)return;await breathe();S.tT.value=data(r.F,TW,r.F.length/4/TW);await send(S.tT.value);if(dead)return;await breathe();S.tA.value=data(r.Au,TW,r.Au.length/4/TW,1);await send(S.tA.value);if(dead)return;S.tU.value=data(r.Uu,NW,r.Uu.length/4/NW,1);await send(S.tU.value);if(dead)return;await breathe();
    lap('uploaded');// pictures of the few flat things that need them (posters, street) and leaf shapes
    const ts=1024,aT=keep(new T.WebGLArrayRenderTarget(ts,ts,Math.max(1,texT.length),{type:HF,depthBuffer:false,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping}));aT.texture.wrapS=aT.texture.wrapT=T.RepeatWrapping;const cp=mk(COPYA,{tS:val(null),uAl:val(1)});
    // the picture keeps running between the slices: every slice puts the renderer back as it found it
    let kept=null;const cl=new T.Color(),enter=()=>{kept=[R.toneMapping,R.getRenderTarget(),R.autoClear,U.reflOn?.value,R.getClearAlpha()];R.getClearColor(cl);R.toneMapping=T.NoToneMapping;R.autoClear=false;if(U.reflOn)U.reflOn.value=0;R.setClearColor(0,0)},leave=()=>{if(!kept)return;R.toneMapping=kept[0];R.setRenderTarget(kept[1]);R.autoClear=kept[2];if(U.reflOn)U.reflOn.value=kept[3];R.setClearColor(cl,kept[4]);kept=null},pause=async()=>{leave();gl.flush();await breathe();enter()};let sl=0;const slice=async()=>{if(performance.now()-sl>5){await pause();sl=performance.now()}};enter();try{
    const mips=t=>{const q=R.properties.get(t.texture).__webglTexture;R.state.bindTexture(gl.TEXTURE_2D_ARRAY,q);gl.generateMipmap(gl.TEXTURE_2D_ARRAY)};
    for(let i=0;i<texT.length;i++){cp.uniforms.tS.value=texT[i];draw(cp,aT,ts,ts,i);await slice();if(dead)return}S.tM.value=aT.texture;
    lap('pictures');// compile the store shaders on every core, without stopping the page
    const VW=2048,VH=Math.ceil(base_/VW),vRT=keep(new T.WebGLRenderTarget(VW,Math.max(1,VH),{type:HF,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false})),mats=new Map(),st=new T.Scene();st.matrixWorldAutoUpdate=false;
    for(const it of items){const lm=!!it.s.lm||it.s.ll!==undefined,k=it.mo.uuid+lm+it.s.tex;let q=mats.get(k);if(!q)mats.set(k,q=shotMat(it.mo,lm?'lm':'v',it.s.tex));if(!q)throw new Error('cannot read the material '+it.mo.name);const g=it.m.geometry;let o;if(lm)o=new T.Mesh(g,q);else{const pg=new T.BufferGeometry();for(const n in g.attributes)pg.setAttribute(n,g.attributes[n]);pg.setDrawRange(0,it.m.userData.nv);o=new T.Points(pg,q)}o.frustumCulled=false;o.matrixAutoUpdate=false;o.visible=true;it.o=o;st.add(o)}
    const cc=new T.PerspectiveCamera();R.setRenderTarget(vRT);{const kids=[...st.children],seen=new Set(),ws=[];for(const o of kids){const k=o.material.uuid+o.type;if(seen.has(k))continue;seen.add(k);const b=new T.Scene();b.add(twin(o));R.setRenderTarget(vRT);const c0=performance.now();ws.push(R.compileAsync(b,cc));slow('store '+o.material.name,c0);if(performance.now()-sl>6){await pause();sl=performance.now();if(dead)return}}leave();await Promise.all(ws);enter()}linked(mats.values());lap('store shaders');for(const o of st.children)o.visible=false;if(dead)return;
    
    R.setRenderTarget(vRT);R.clear();const seenP=new Set(),one=(it,t)=>{const u=it.o.material.uniforms;u.uBase.value=it.s.base||0;u.uTexel.value.set(1/VW,1/VRTH);u.capLod.value=it.lod;it.o.material.uniformsNeedUpdate=true;it.o.visible=true;R.setRenderTarget(t);R.render(st,cc);it.o.visible=false;const pr=R.properties.get(it.o.material).currentProgram;if(!seenP.has(pr)){seenP.add(pr);sl=-1e9}};const VRTH=vRT.height;
    for(const it of items)if(it.s.ll===undefined){one(it,vRT);await slice();if(dead)return}S.tVx.value=vRT.texture;await pause();
    const res=Math.min(4096,Math.max(1024,...lmT.map(t=>t.image?.width||0))),A=[0,1].map(()=>new T.WebGLRenderTarget(res,res,{type:HF,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false})),lmA=keep(new T.WebGLArrayRenderTarget(res,res,Math.max(1,lmT.length),{format:T.RGBFormat,type:T.UnsignedInt101111Type,depthBuffer:false,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:false}));const grow=mk(GROW,{tS:val(null)});
    for(let i=0;i<lmT.length;i++){R.setRenderTarget(A[0]);R.clear();for(const it of items)if(it.s.ll===i){one(it,A[0]);await slice();if(dead)return}for(let k=0;k<6;k++){grow.uniforms.tS.value=A[k&1].texture;draw(grow,A[1-(k&1)]);if(k&1)await pause()}cp.uniforms.tS.value=A[0].texture;cp.uniforms.uAl.value=0;draw(cp,lmA,res,res,i);await pause()}
    let c2=performance.now();mips(lmA);slow('light map sizes',c2);await pause();c2=performance.now();mips(aT);slow('picture sizes',c2);await pause();if(dead)return;S.tLm.value=lmA.texture;S.uLd.value=res/12;A.forEach(t=>t.dispose());
    lap('store');
    if(G.sky){S.tSky.value=G.sky.material.map;S.uSky.value.set(...G.sky.material.color.toArray())}
    c2=performance.now();await folkInit(pause);slow('guests',c2);if(dead)return;for(const it of items)if(it.o.isPoints)it.o.geometry.dispose();for(const m of mats.values())m.dispose();
    api.info={triangles:N,nodes:nn,vertices:base_,lightMaps:lmT.length,lightMapSize:res,pictures:texT.length,MB:Math.round((nodes.byteLength+r.F.byteLength+r.Au.byteLength+r.Uu.byteLength+VW*VRTH*8+res*res*4*1.33*lmT.length+ts*ts*8*1.33*texT.length)/1e6)};
    }finally{leave()}if(dead)return;await Promise.race([settled?.(),new Promise(r=>setTimeout(r,60000))]);lap('surfaces in');if(dead)return;await prep();lap('ray shaders');await wire(target);if(dead)return;lap('swapped');if(target)await rehearse(target.width,target.height);if(dead)return;lap('ready');api.info.ms=times;api.info.slow=late;tOn=performance.now();ready=!dead}
  // ---------------- what the rays start from: normal, roughness, depth of all solid surfaces at half size, with the bumps of the real materials
  const gm=new Map(),gList=[],swap=[];
  function gMat(m){const a='ro=sqrt(a);',i=m.fragmentShader.indexOf(a),d={...m.defines};delete d.SSR;delete d.HQ;delete d.RT_REFL;delete d.THICK;if(i<0)return null;const head=m.fragmentShader.slice(0,i+a.length),open=(head.match(/^\s*#if/gm)||[]).length-(head.match(/^\s*#endif/gm)||[]).length; // the cut may sit inside an #if of someone else's: close it at the end
    const f='layout(location=0) out highp uvec4 oG;uniform vec2 uRtF;uniform vec3 uRtK;\n'+OCT+head+`
  float w=0.,rr=ro;vec3 Nr=N;float fz=pow(1.-nv,5.);
#ifdef PANE
  w=length(cameraPosition-vP)<uRtK.y?1.:0.;rr=.04;
#elif defined(FLOOR)
  w=1.;Nr=normalize(G+(N-G)*.3);rr=mix(.3,ro,.4)*uRtF.y; // the resin coat on top is smoother than the concrete under it
#else
  if(uF.w>0.){Nr=normalize(G+(N-G)*.35);rr=.16+pr*.35+sc*.4;w=length(cameraPosition-vP)<uRtK.z?1.:0.;}
  else if(max(me,0.)>.2){w=ro<.68&&uTr.w<=0.&&length(cameraPosition-vP)<uRtK.x&&length(fwidth(G))<3.5*length(fwidth(vP))?1.:0.;Nr=normalize(G+(N-G)*.3);} // brushed steel and small round things (kettle, tap) keep probe and screen rays: their detail is finer than this picture
  else{float k=.04+.96*fz*(1.-ro);w=ro<.6&&k*(G.y>.7?2.2:1.)*smoothstep(uRtK.x,uRtK.x*.74,length(cameraPosition-vP))>.05?1.:0.;}
#endif
  oG=uvec4(packSnorm2x16(octE(Nr)),packSnorm2x16(octE(G)),floatBitsToUint(-(viewMatrix*vec4(vP,1.)).z),pk4(vec4(rr,w,0.,0.)));}
`+'#endif\n'.repeat(open);
    return keep(new T.ShaderMaterial({name:'rtG_'+m.name,glslVersion:T.GLSL3,vertexShader:m.vertexShader,fragmentShader:f,uniforms:m.uniforms,defines:d,side:m.side,forceSinglePass:true,transparent:false,depthWrite:true,depthTest:true,blending:T.NoBlending}))}
  const cover=keep(new T.ShaderMaterial({name:'rtCover',glslVersion:T.GLSL3,side:T.DoubleSide,blending:T.NoBlending,vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'layout(location=0) out highp uvec4 oG;void main(){oG=uvec4(0u,0u,floatBitsToUint(1./gl_FragCoord.w),0u);}'})); // matt walls and seats only hide what is behind them
  const gc=new T.PerspectiveCamera();gc.matrixAutoUpdate=false;gc.matrixWorldAutoUpdate=false;gc.layers.set(5);const pList=[];
  async function prep(){for(const m of list){const d=L.mats[m.userData.m];const mo=matOf(m),pane=mo&&'PANE'in mo.defines;if(!pane&&(!solid(m.userData,d)||mo.transparent))continue;const shiny=pane||!('BOTTLE'in mo.defines)&&('SSR'in mo.defines||'FLOOR'in mo.defines);if(!shiny&&(!/arch|furn/.test(m.userData.g)||'CUT'in mo.defines))continue; // small matt things cost more to draw than the few rays they would save
      const key=shiny?mo:'cover';let q=gm.get(key);if(!q)gm.set(key,q=shiny?gMat(mo):cover);if(!q)throw new Error('no anchor in '+mo.name);m.layers.enable(pane?6:5);(pane?pList:gList).push([m,q])}
    const s=new T.Scene();for(const[m,q]of[...gList,...pList]){const o=new T.Mesh(m.geometry,q);o.frustumCulled=false;o.matrixAutoUpdate=false;s.add(o)}alloc(64,36);const t0=R.getRenderTarget();{const seen=new Set(),ws=[];let c1=performance.now();for(const o of s.children){if(seen.has(o.material))continue;seen.add(o.material);const b=new T.Scene();b.add(twin(o));R.setRenderTarget(gB[0]);const c0=performance.now();ws.push(R.compileAsync(b,gc,scene));R.setRenderTarget(t0);slow('surface '+o.material.name,c0);if(performance.now()-c1>6){await breathe();c1=performance.now();if(dead)return}}await Promise.all(ws)}linked(gm.values());{const seen=new Set();for(const o of[...s.children])if(seen.has(o.material))s.remove(o);else seen.add(o.material)}await warm(s,gB[0]);if(dead)return;for(const m of[mRay,mShare,mTime,mLast,mPane]){quad.material=m;R.setRenderTarget(m===mRay?rays:m===mTime?his[0]:m===mShare?mid:m===mPane?pOut:out);const w=R.compileAsync(qs,qc);R.setRenderTarget(t0);await w}linked([mRay,mShare,mTime,mLast,mPane]);s.clear();
    // a compiled shader is finished by the driver only when it first draws: one tiny picture through each, one per frame, so the first real one is not a stop
    S.tG.value=gB[0].texture;S.uUsed.value.set(64,36);const U1=[[mRay,rays,{}],[mShare,mid,{tR:rays.texture}],[mTime,his[0],{tC:mid.texture,tH:his[1].texture,tGp:gB[1].texture}],[mLast,out,{tC:his[0].texture,tD:mid.texture}],[mPane,pOut,{tG:gP.texture,tS:gB[0].texture}]];
    for(const[m,t,u]of U1){if(dead)return;for(const k in u)m.uniforms[k].value=u[k];const r0=R.getRenderTarget(),ac=R.autoClear;R.autoClear=false;const c0=performance.now();draw(m,t,64,36);slow('pass '+U1.findIndex(x=>x[0]===m),c0);R.setRenderTarget(r0);R.autoClear=ac;gl.flush();await breathe()}}
  // the café's own shaders with the lines that read the rays: compiled beside the running picture, then swapped in at once, so nothing stands still
  let readers=[];const spare=[],findReaders=()=>W.mats.filter(m=>m.defines&&m.fragmentShader.includes('RT_REFL')&&('SSR'in m.defines||'FLOOR'in m.defines||'PANE'in m.defines));
  async function wire(target,again=0){readers=findReaders();const seenFs=readers.map(m=>m.fragmentShader),s=new T.Scene(),use=new Map(readers.map(m=>[m,new Map()]));
    // the same material may be on plain, instanced and skinned meshes, and each kind is a shader of its own
    scene.traverse(o=>{const u=o.isMesh&&use.get(o.material);if(u)u.set([o.type,!!o.isInstancedMesh,!!o.isSkinnedMesh,!!o.isBatchedMesh,!!o.instanceColor,!!o.morphTargetInfluences,Object.keys(o.geometry.attributes).sort()].join(),o)});
    for(const m of readers)for(const o of use.get(m).values()){const q=new T.ShaderMaterial({name:m.name,vertexShader:m.vertexShader,fragmentShader:m.fragmentShader,uniforms:m.uniforms,defines:{...m.defines,RT_REFL:1},side:m.side,transparent:m.transparent,forceSinglePass:m.forceSinglePass,depthWrite:m.depthWrite,blending:m.blending,premultipliedAlpha:m.premultipliedAlpha,alphaToCoverage:m.alphaToCoverage,vertexColors:m.vertexColors,glslVersion:m.glslVersion,extensions:m.extensions});q.onBeforeCompile=m.onBeforeCompile;q.customProgramCacheKey=m.customProgramCacheKey;spare.push(q); // life.js adds its sway there: without it the copy is another shader and the real one compiles in plain sight
    const x=o.clone(false);x.material=q;x.visible=true;x.frustumCulled=false;x.matrixAutoUpdate=false;x.layers.set(0);x.onBeforeRender=x.onAfterRender=()=>{};s.add(x)}
    // handed to the driver two at a time, one pair per picture: all at once was a stop of 0.4 s
    const kids=[...s.children],ws=[];for(let i=0;i<kids.length;i+=2){const b=new T.Scene();b.add(...kids.slice(i,i+2));const t0=R.getRenderTarget(),c0=performance.now();if(target)R.setRenderTarget(target);ws.push(R.compileAsync(b,gc,scene));R.setRenderTarget(t0);slow('hand over '+kids[i].material.name,c0);await breathe();if(dead)return}
    await Promise.all(ws);lap('café shaders');s.add(...kids);const c1=performance.now();linked(spare);slow('check',c1);await breathe();await warm(s,target||null);s.clear();if(dead)return;if(again<3&&readers.some((m,i)=>m.fragmentShader!==seenFs[i]))return wire(target,again+1);for(const[i,m]of readers.entries()){m.defines.RT_REFL=1;m.needsUpdate=true;if(i%8===7){await breathe();if(dead)return}}} // the ray lines are off (uRtOn 0) until all are in, so the picture does not change
  // ---------------- guests
  let pe=null,ends=[];
  async function folkInit(pause){const ppl=people?.people;if(!ppl?.length||!people.uniforms?.bones)return;const bn=people.uniforms.bones.value,TWp=bn.image.width,n=Math.min(ppl.length,24);pe={tex:keep(new T.DataTexture(new Float32Array((PC*2+2)*n*4),PC*2+2,n,T.RGBAFormat,T.FloatType)),ppl:ppl.slice(0,n),bn,TWp};S.tPe.value=pe.tex;S.uPn.value=n;
    // a strip of colours from head to foot, seen in the light they really stand in
    const strip=keep(new T.WebGLRenderTarget(16,n,{type:HF,depthBuffer:false,generateMipmaps:false})),shot=new T.WebGLRenderTarget(48,96,{type:HF,depthBuffer:true}),cam=new T.OrthographicCamera(-.75,.75,1.95,-.05,.1,6),sq=mk(HEAD+`uniform sampler2D tS;out vec4 o;void main(){float x=(floor(gl_FragCoord.x)+.5)/16.;vec4 s=vec4(0.);for(int j=0;j<7;j++)for(int i=0;i<48;i++){vec4 c=texelFetch(tS,ivec2(i,clamp(int(x*96.)+j-3,0,95)),0);if(c.a>.5)s+=vec4(min(c.rgb,vec3(3.)),1.);}o=s.a>0.?vec4(s.rgb/s.a,1.):vec4(.25,.23,.22,1.);}`,{tS:val(null)}),sc=new T.Scene();sc.matrixWorldAutoUpdate=false;const cl=new T.Color(),ca=R.getClearAlpha();R.getClearColor(cl);R.setClearColor(0,0);
    for(const[i,o]of pe.ppl.entries()){if(i%3===2){await pause();if(dead)return}const pa=o.mesh.parent,v=o.mesh.visible,fc=o.mesh.frustumCulled;sc.add(o.mesh);o.mesh.visible=true;o.mesh.frustumCulled=false;o.mesh.matrixWorld.copy(o.mesh.matrix);const f=o.p.face;cam.position.set(o.p.x+Math.cos(f)*2.4,0,-(o.p.y+Math.sin(f)*2.4));cam.lookAt(o.p.x,0,-o.p.y);cam.updateMatrixWorld();R.setRenderTarget(shot);R.clear();R.render(sc,cam);pa.add(o.mesh);o.mesh.visible=v;o.mesh.frustumCulled=fc;sq.uniforms.tS.value=shot.texture;quad.material=sq;strip.viewport.set(0,i,16,1);strip.scissor.set(0,i,16,1);strip.scissorTest=true;R.setRenderTarget(strip);R.render(qs,qc)}
    strip.scissorTest=false;R.setClearColor(cl,ca);shot.dispose();S.tPc.value=strip.texture}
  // capsules: [bone, bone, radius]. Joint = skin matrix times where the bone sat in the scan
  const B=(a,b,r,x=0)=>[a,b,r,x],CAP=[B(0,2,.150),B(2,3,.155),B(3,4,.115),B(4,5,.062),B(5,5,.105,.09),B(35,36,.052),B(36,37,.042),B(54,55,.052),B(55,56,.042),B(72,73,.082),B(73,74,.056),B(76,77,.082),B(77,78,.056)];
  const jo=(bd,s,w,i,o)=>{const x=s[i*10+4],y=s[i*10+5],z=s[i*10+6],q=w+i*12;o[0]=bd[q]*x+bd[q+1]*y+bd[q+2]*z+bd[q+3];o[1]=bd[q+4]*x+bd[q+5]*y+bd[q+6]*z+bd[q+7];o[2]=bd[q+8]*x+bd[q+9]*y+bd[q+10]*z+bd[q+11]},ja=[0,0,0],jb=[0,0,0];
  function folkUpdate(){if(!pe)return;const A=pe.tex.image.data,bd=pe.bn.image.data,Wd=(PC*2+2)*4;pe.ppl.forEach((o,r)=>{const w=o.i*pe.TWp*4,b=r*Wd,e=o.mesh.matrix.elements;const put=(k,p,v)=>{A[k]=e[0]*p[0]+e[4]*p[1]+e[8]*p[2]+e[12];A[k+1]=e[1]*p[0]+e[5]*p[1]+e[9]*p[2]+e[13];A[k+2]=e[2]*p[0]+e[6]*p[1]+e[10]*p[2]+e[14];A[k+3]=v};
      let x0=1e9,y0=1e9,z0=1e9,x1=-1e9,y1=-1e9,z1=-1e9;CAP.forEach(([i,j,rd,up],k)=>{jo(bd,o.s,w,i,ja);jo(bd,o.s,w,j,jb);if(up){ja[2]+=up*.6;jb[2]+=up*1.35}const q=b+4+k*8;put(q,ja,rd);put(q+4,jb,0);for(const s of[q,q+4]){x0=Math.min(x0,A[s]-rd);x1=Math.max(x1,A[s]+rd);y0=Math.min(y0,A[s+1]-rd);y1=Math.max(y1,A[s+1]+rd);z0=Math.min(z0,A[s+2]-rd);z1=Math.max(z1,A[s+2]+rd)}});
      A[b]=(x0+x1)/2;A[b+1]=(y0+y1)/2;A[b+2]=(z0+z1)/2;A[b+3]=Math.hypot(x1-x0,y1-y0,z1-z0)/2;A[b+(PC*2+1)*4]=-.05;A[b+(PC*2+1)*4+1]=.5});pe.tex.needsUpdate=true}
  // ---------------- targets
  let gB=[],rays=null,mid=null,his=[],out=null,gP=null,pOut=null,aw=0,ah=0,fr=0,uw0=0,uh0=0;const prev=new T.Matrix4(),pE=new T.Vector3(),pF=new T.Vector3(),vp=new T.Matrix4(),near={minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,depthBuffer:false};
  const drop=()=>{for(const t of[...gB,rays,mid,...his,out,gP,pOut])t?.dispose();gB=[];his=[];rays=mid=out=gP=pOut=null};
  function alloc(w,h,slowly){drop();aw=w;ah=h;const G3=[0,1,2].map(()=>{const t=new T.WebGLRenderTarget(w,h,{...near,format:T.RGBAIntegerFormat,type:T.UnsignedIntType,depthBuffer:true});t.texture.internalFormat='RGBA32UI';return t});gB=G3.slice(0,2);gP=G3[2];pOut=new T.WebGLRenderTarget(w,h,{...near,type:HF,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
    rays=new T.WebGLRenderTarget(w+2,h,{...near,format:T.RGBAIntegerFormat,type:T.UnsignedIntType});rays.texture.internalFormat='RGBA32UI';mid=new T.WebGLRenderTarget(w,h,{...near,type:HF});his=[0,1].map(()=>new T.WebGLRenderTarget(w,h,{...near,type:HF,minFilter:T.LinearFilter,magFilter:T.LinearFilter}));out=new T.WebGLRenderTarget(w,h,{...near,format:T.RGBAIntegerFormat,type:T.UnsignedIntType});out.texture.internalFormat='RGBA32UI';fr=0;const L=[...G3,rays,mid,...his,out,pOut];if(!slowly)for(const t of L)R.initRenderTarget(t);return L}
  // everything the first picture with rays needs, made and used once at full size, a little per picture and out of sight
  async function rehearse(w,h){const c=new T.PerspectiveCamera(62,w/h,.05,200);c.position.set(0,1.6,-3);c.lookAt(0,1,-6);c.updateMatrixWorld();c.matrixWorldInverse.copy(c.matrixWorld).invert();c.updateProjectionMatrix();
    for(const t of alloc(Math.ceil(w/2),Math.ceil(h/2),true)){const r0=R.getRenderTarget(),c0=performance.now();R.initRenderTarget(t);R.setRenderTarget(r0);slow('target',c0);gl.flush();await breathe();if(dead)return}
    for(let k=1;k<=6;k++){const c0=performance.now();frame(c,w,h,{jumped:true,upto:k});slow('rehearsal '+k,c0);gl.flush();await breathe();if(dead)return}fr=0}
  // ---------------- one frame. camera before the sub-pixel shift, so a still picture never drifts; w,h = used size of the picture
  function frame(camera,w,h,{jumped=false,mark=()=>{},end=()=>{},upto=9}={}){
    if(!ready&&upto===9){if(U.uRtOn)U.uRtOn.value=0;return false}const hw=Math.ceil(w/2),hh=Math.ceil(h/2);if(!out||aw<hw||ah<hh||aw>hw*1.6)alloc(hw,hh);if(uw0!==hw||uh0!==hh){uw0=hw;uh0=hh;fr=0}
    const ac=R.autoClear,rt0=R.getRenderTarget(),bg=scene.background;fr++;folkUpdate();
    gc.matrixWorld.copy(camera.matrixWorld);gc.matrixWorldInverse.copy(camera.matrixWorldInverse);gc.projectionMatrix.copy(camera.projectionMatrix);gc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    gB.reverse();mark('rt surface');swap.length=0;const all=[...gList,...pList];for(const[m,q]of all){swap.push(m.material);m.material=q}const t=gB[0],cl=new T.Color(),ca=R.getClearAlpha();R.getClearColor(cl);R.setClearColor(0,0);R.autoClear=true;for(const[t,l]of[[gB[0],5],[gP,6]]){t.viewport.set(0,0,hw,hh);t.scissor.set(0,0,hw,hh);t.scissorTest=true;gc.layers.set(l);R.setRenderTarget(t);R.render(scene,gc)}R.setClearColor(cl,ca);all.forEach(([m],i)=>m.material=swap[i]);R.autoClear=false;end();
    vp.multiplyMatrices(gc.projectionMatrix,gc.matrixWorldInverse);S.uInv.value.copy(vp).invert();const e=gc.matrixWorld.elements;S.uEye.value.set(e[12],e[13],e[14]);S.uFwd.value.set(-e[8],-e[9],-e[10]).normalize();S.uUsed.value.set(hw,hh);S.uFr.value=fr%64;S.tG.value=t.texture;const pp=gc.projectionMatrix.elements[5];S.uPx.value=pp*hh*.5;S.uCone.value=2/(pp*hh);
    const done=()=>{U.uRtOn.value=0;R.setRenderTarget(rt0);R.autoClear=ac;return false};if(upto<2)return done();mark('rt rays');draw(mRay,rays,(hw+1>>1)*2,hh);end();if(upto<3)return done();mark('rt share');mShare.uniforms.tR.value=rays.texture;draw(mShare,mid,hw,hh);end();
    const u=mTime.uniforms;mark('rt time');u.tC.value=mid.texture;u.tH.value=his[1].texture;u.tGp.value=gB[1].texture;u.uPrev.value.copy(prev);u.uPe.value.copy(pE);u.uPf.value.copy(pF);u.uCut.value=jumped||fr<3?1:0;u.uHs.value.set(1/aw,1/ah);draw(mTime,his[0],hw,hh);end();
    if(upto<4)return done();mark('rt last');mLast.uniforms.tC.value=his[0].texture;mLast.uniforms.tD.value=mid.texture;draw(mLast,out,hw,hh);end();
    if(upto<5)return done();if(pList.length){mark('rt glass');mPane.uniforms.tG.value=gP.texture;mPane.uniforms.tS.value=t.texture;draw(mPane,pOut,hw,hh);end()}
    if(upto<9)return done();prev.copy(vp);pE.copy(S.uEye.value);pF.copy(S.uFwd.value);U.uRtC.value=out.texture;U.uRtPc.value=pOut.texture;U.uRtPg.value=gP.texture;U.uRtS.value.set(hw/aw,hh/ah,1/aw,1/ah);U.uRtOn.value=Math.min(1,(performance.now()-tOn)/500);his.reverse();
    R.setRenderTarget(rt0);R.autoClear=ac;return true}
  const share=v=>{v=Math.min(1,Math.max(0,v));mRay.uniforms.uSkip.value=v>.75?9:.08;v=Math.min(1,v/.75);U.uRtK.value.set(3.5+8*v,v>=1?99:5+20*v,v>=1?99:3.5+12*v)};share(RAYS_FOR);
  const api={load,frame,set share(v){share(v)},get ready(){return ready},info:null,debug:{get gB(){return gB},get rays(){return rays},get mid(){return mid},get out(){return out},get his(){return his},S,mRay,mShare,mTime,mLast},
    dispose(){dead=true;ready=false;for(const m of readers)if(m.defines.RT_REFL){delete m.defines.RT_REFL;m.needsUpdate=true}for(const m of spare)m.dispose();U.uRtOn.value=0;U.uRtPc.value=null;U.uRtC.value=U.uRtPg.value=noG;drop();for(const m of list)m.layers.disable(5),m.layers.disable(6);for(const o of junk)o.dispose()}};
  return api}
