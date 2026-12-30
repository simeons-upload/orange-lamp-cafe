// Screen-space reflections for every shiny surface, traced inside the material shader.
// A ray is followed through LAST frame's picture (post.js hands over: half-size colour with mip levels, half-size linear depth, last camera). So there is no extra geometry pass,
// each surface keeps its own roughness, and a reflection can show another reflection. Where the picture has no answer the box-projected probes of world.js stay.
import * as T from 'three';
const noG=new T.DataTexture(new Uint32Array(4),1,1,T.RGBAIntegerFormat,T.UnsignedIntType);noG.internalFormat='RGBA32UI';noG.needsUpdate=true; // stands in until the rays are ready
export const SR={uSrC:{value:null},uSrZ:{value:null},uSrM:{value:new T.Matrix4()},uSrS:{value:new T.Vector4(1,1,1,1)},uSrP:{value:new T.Vector4(0,1,0,0)},uSrN:{value:16},uSrT:{value:.055},uRtC:{value:noG},uRtPc:{value:null},uRtPg:{value:noG},uRtS:{value:new T.Vector4(1,1,1,1)},uRtOn:{value:0},uRtF:{value:new T.Vector2(1.25,.32)},uRtM:{value:.4},uRtK:{value:new T.Vector3(11.5,99,99)}};
// uSrS: used part of colour (xy) and depth (zw). uSrP: x strength 0..1, y half-size pixels per metre at 1 m, z highest mip, w noise frame. uSrN steps, uSrT how strong a reflection must be to be worth a ray
export const SSR_GLSL=`
#ifdef HQ
#define SRB 6
#else
#define SRB 4
#endif
uniform sampler2D uSrC;uniform highp sampler2D uSrZ;uniform mat4 uSrM;uniform vec4 uSrS,uSrP;uniform int uSrN;uniform float uSrT;
float srIgn(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float srZ(vec2 n){return textureLod(uSrZ,(n*.5+.5)*uSrS.zw,0.).z;}
// one ray: xy place in the picture, z length over depth (for the blur), w confidence
vec4 srTrace(vec3 P,vec3 R,vec3 G,float n0){vec4 no=vec4(0.);
  vec3 E=cameraPosition-P;float vd=length(E),back=1.-smoothstep(.30,.75,dot(R,E)/vd);if(back<=0.||dot(R,G)<=0.)return no; // rays that come back at the viewer would need the far side of things
  vec4 a=uSrM*vec4(P+G*(.002+vd*.0010),1.),d=uSrM*vec4(R,0.);float T=5.;
  if(d.w<0.)T=min(T,(a.w-.1)/-d.w);
  vec4 q=vec4(d.x-d.w,-d.x-d.w,d.y-d.w,-d.y-d.w),m=vec4(a.w-a.x,a.w+a.x,a.w-a.y,a.w+a.y); // stop at the border of the picture
  if(any(lessThan(m,vec4(0.))))return no;
  vec4 mq=mix(vec4(99.),m/max(q,vec4(1e-6)),step(vec4(1e-6),q));T=min(T,min(min(mq.x,mq.y),min(mq.z,mq.w)));
  vec4 b=a+d*T;vec3 s0=vec3(a.xy,1.)/a.w,ds=vec3(b.xy,1.)/b.w-s0;
  float dn=1./float(uSrN),f0=0.,f=0.,z=0.,w=0.,wp=a.w;bool ok=false,fr=true; // fr: the ray was in front of everything at the last step. Coming out from behind one thing is not a hit on the next
  for(int i=0;i<uSrN;i++){float x=(float(i)+n0)*dn;f=x*(.25+.75*x);vec3 s=s0+ds*f;w=1./s.z;z=srZ(s.xy);float e=w-z;
    if(e>.0015*z+.001){if(fr&&e<.05+max(abs(w-wp)*1.3,.02*z)){ok=true;break;}fr=false;}else fr=true;f0=f;wp=w;}
  if(!ok)return no;
  float lo=f0,hi=f;for(int i=0;i<SRB;i++){float c=(lo+hi)*.5;vec3 s=s0+ds*c;float k=step(srZ(s.xy)+.0008*z+.0005,1./s.z);hi=mix(hi,c,k);lo=mix(c,lo,k);}
  vec3 s=s0+ds*hi;w=1./s.z;z=srZ(s.xy);if(w-z>.02+.006*z)return no;
  {vec3 l=s0+ds*lo;if(srZ(l.xy)-1./l.z>.02+.006*z+2.*abs(w-1./l.z))return no;} // a surface is close on both sides of the crossing; the edge of something in front of a far wall is not a hit
  vec2 u=s.xy*.5+.5,g=smoothstep(vec2(0.),vec2(.07,.10),min(u,1.-u));float t=length(vec3(s.xy*w,w)-a.xyw)/max(length(d.xyw),1e-4);
  return vec4(u,t/w,g.x*g.y*back*(1.-smoothstep(4.,5.,t)));}
// one ray scattered over the gloss lobe (GGX, visible normals); the temporal filter of post.js adds them up over the frames. rgb is already weighted with the confidence in a
vec4 srGather(vec3 P,vec3 N,vec3 V,vec3 G,float ro){vec4 o=vec4(0.);if(uSrP.x<=0.)return o;float al=max(ro*ro,.002);vec2 fc=gl_FragCoord.xy+5.588238*uSrP.w;
  vec3 X=normalize(abs(N.y)<.9?cross(N,vec3(0.,1.,0.)):cross(N,vec3(1.,0.,0.))),Y=cross(N,X),v=normalize(vec3(al*dot(V,X),al*dot(V,Y),max(dot(V,N),.02))),t1=v.z<.9999?normalize(cross(vec3(0.,0.,1.),v)):vec3(1.,0.,0.),t2=cross(v,t1);
  float q=smoothstep(.2,.5,ro),r=srIgn(fc)*mix(.5,.12,q),ph=6.2831853*srIgn(fc.yx+vec2(47.3,11.9)),n=srIgn(fc+vec2(113.5,71.3));r=sqrt(r);
    float a=r*cos(ph),b=r*sin(ph),s=.5*(1.+v.z);b=(1.-s)*sqrt(1.-a*a)+s*b;vec3 h=a*t1+b*t2+sqrt(max(0.,1.-a*a-b*b))*v;h=normalize(vec3(al*h.x,al*h.y,max(h.z,0.)));
    vec3 H=X*h.x+Y*h.y+N*h.z;vec4 k=srTrace(P,reflect(-V,H),G,n);if(k.w<=0.)return o;
    float l=clamp(log2(max(al*mix(.7,1.,q)*k.z*uSrP.y,.5)),0.,uSrP.z);vec2 px=exp2(l)/vec2(textureSize(uSrC,0));vec3 c=textureLod(uSrC,clamp(k.xy*uSrS.xy,px*.5,uSrS.xy-px*.5),l).rgb;
    o+=vec4(min(c/max(1.-max(c.r,max(c.g,c.b)),.03),vec3(9.)),1.)*k.w;
  return o*uSrP.x;}
`;
// traced reflections (rt.js, Ultra only): the four nearest half-size results, weighed by how well their surface fits this pixel
export const RT_GLSL=`
uniform highp usampler2D uRtC;uniform vec4 uRtS;uniform float uRtOn,uRtM;uniform vec2 uRtF;uniform vec3 uRtK;float rtFar(float d,float k){return 1.-smoothstep(.8,.98,d/k);} // uRtF: strength and roughness of the seal on the floor
vec3 rtN(vec2 o){vec3 d=vec3(o.x,1.-abs(o.x)-abs(o.y),o.y);if(d.y<0.)d.xz=(1.-abs(d.zx))*vec2(d.x>=0.?1.:-1.,d.z>=0.?1.:-1.);return normalize(d);}
vec4 rtGet(vec3 N,vec3 G){if(uRtOn<=0.)return vec4(0.);float z=1./gl_FragCoord.w;vec2 q=gl_FragCoord.xy*.5-.5;ivec2 b=ivec2(floor(q)),mx=ivec2(uRtS.xy/uRtS.zw+.5)-1;vec2 f=q-vec2(b);vec4 s=vec4(0.);float W=1e-5,W0=1e-5;
  for(int i=0;i<16;i++){ivec2 k=ivec2(i&3,i>>2)-1;vec2 e=abs(vec2(k)-f);if(max(e.x,e.y)>=1.6)continue;ivec2 p=clamp(b+k,ivec2(0),mx);uvec4 g=texelFetch(uRtC,p,0);if(g.z==0u)continue;vec3 c=vec3(unpackHalf2x16(g.x),unpackHalf2x16(g.w).x);float dz=abs(uintBitsToFloat(g.z)-z)/z;
    float w=exp(-2.2*dot(e,e));W0+=w;w*=1./(1.+dz*dz*4e5)*pow(max(dot(rtN(unpackSnorm2x16(g.y)),N),0.),64.)*max(dot(rtN((vec2(uvec2(g.w>>16,g.w>>24)&255u)-128.)/127.),G)*5.-4.,0.);s.rgb+=c*w;W+=w;}
  return W<.002?vec4(0.):vec4(s.rgb/W,smoothstep(.02,.35,W/W0)*uRtOn);} // a: how sure, low on thin round things that are smaller than a half-size pixel
uniform sampler2D uRtPc;uniform highp usampler2D uRtPg; // panes
vec4 rtPane(vec3 G){if(uRtOn<=0.)return vec4(0.);float z=1./gl_FragCoord.w;vec2 q=gl_FragCoord.xy*.5-.5;ivec2 b=ivec2(floor(q)),mx=ivec2(uRtS.xy/uRtS.zw+.5)-1;vec2 f=q-vec2(b);vec4 s=vec4(0.);float W=1e-5;
  for(int i=0;i<4;i++){ivec2 k=ivec2(i&1,i>>1),p=clamp(b+k,ivec2(0),mx);uvec4 g=texelFetch(uRtPg,p,0);vec4 c=texelFetch(uRtPc,p,0);if(c.a<=0.||abs(uintBitsToFloat(g.z)-z)>.05*z||dot(rtN(unpackSnorm2x16(g.y)),G)<.9)continue;float w=(k.x==1?f.x:1.-f.x)*(k.y==1?f.y:1.-f.y)+1e-3;s+=c*w;W+=w;}
  return W<.01?vec4(0.):vec4(s.rgb/W,uRtOn);}
`;
// what each quality level compiles: 2 = traced reflections on everything shiny, brushed streaks, second window pane; 1 = traced reflections on lacquered tops only; 0 = probes only
export function detail(mats,q){for(const m of mats){const d=m.defines;if(d&&m.uniforms?.tWn&&!!d.WORN!==q>0){q>0?d.WORN=1:delete d.WORN;m.needsUpdate=true}if(!d||!('ssr'in m.userData))continue;const s=q>1?m.userData.ssr>0:q>0&&m.userData.ssr>1,h=q>1;
  if(!!d.SSR!==s||!!d.HQ!==h){s?d.SSR=1:delete d.SSR;h?d.HQ=1:delete d.HQ;m.needsUpdate=true}}}
