// Frame pipeline of the café: mirror -> scene (jittered) -> half-res light shafts + contact AO -> TAA -> bloom / eye adaptation / DoF -> grade -> FSR 1 -> screen
// The upscaler (EASU, RCAS) is ported from AMD FidelityFX Super Resolution 1.0, MIT licence:
//   Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
//   and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission
//   notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
import * as T from 'three';
import {LU,GLSL as SUNG} from './light.js';
import {detail} from './reflect.js';

// ------------------------------------------------------------------ quality tiers
// mp: most internal pixels (millions); dpr: cap for the canvas; min: lowest internal scale; refl: mirror width in px
export const TIERS=[
  {mp:.62,dpr:1.25,min:.45,refl:0,  shafts:0,ao:0,dof:0,bloom:4,rs:2,ssr:0},
  {mp:1.7,dpr:1.5, min:.62,refl:480,shafts:7,ao:6,dof:1,bloom:5,rs:2,ssr:7},
  {mp:8.4,dpr:2,   min:.60,refl:1280,shafts:12,ao:10,dof:1,bloom:6,rs:4,ssr:18},
  // Ultra, only by choice: full resolution always, small screens are drawn larger and scaled down (ss), 30 fps is allowed
  {mp:8.4,dpr:3,   min:1,refl:2048,shafts:28,ao:22,dof:1,bloom:6,rs:4,ssr:44,ss:1.5,floor:30}];
export function guessQuality(gl,touch=false){
  const e=gl.getExtension('WEBGL_debug_renderer_info'),n=String((e&&gl.getParameter(e.UNMASKED_RENDERER_WEBGL))||gl.getParameter(gl.RENDERER)||'');
  if(touch||/swiftshader|llvmpipe|software|basic render|mali|adreno|powervr/i.test(n))return 0;
  const m=/apple m(\d+)( (?:pro|max|ultra))?/i.exec(n);if(m)return m[2]||+m[1]>=4?2:1;
  if(/apple/i.test(n))return 1;                                    // Safari only says "Apple GPU"
  if(/(rtx|radeon rx|arc a\d|arc b\d|gtx 1[06]\d0|gtx 9[78]0|quadro rtx)/i.test(n))return 2;
  if(/intel/i.test(n)&&!/iris|arc|xe/i.test(n))return 0;
  return 1}

// ------------------------------------------------------------------ frame governor: holds the frame rate by changing the internal scale
// No WebGL in here, so it can be tested on its own (see test_governor.mjs).
export const FLOOR=48; // frames per second the picture may cost; faster chips still run at the full refresh rate
export class Governor{
  constructor({min=.5,max=1,start}={}){this.min=min;this.max=max;this.scale=start??max;this.hz=0;this.div=1;this.iv=[];this.win=[];this.gpu=0;this.calm=0;this.back=6;this.hold=0;this.probe=0;this.fail=0;this.cpu=0;this.last=0;this.next=0;this.lower=false}
  limits(min,max){this.min=min;this.max=max;this.scale=Math.min(max,Math.max(min,this.scale))}
  reset(){this.last=0;this.win.length=0;this.hold=.6}
  // call at every animation frame; returns seconds since the last drawn frame, or 0 when this refresh should be skipped (120 Hz screens that cannot be held)
  tick(now){
    if(!this.last){this.last=this.drawn=now;return 1/60}
    const d=now-this.last;this.last=now;
    if(d>250){this.drawn=now;this.reset();this.last=now;return 1/60}     // background tab, breakpoint, laptop lid
    this.iv.push(d);if(this.iv.length>=90){const s=this.iv.slice().sort((a,b)=>a-b),p=1000/s[Math.floor(s.length*.2)];this.iv.length=0;
      const hz=[60,72,75,90,100,120,144,165,240].reduce((a,b)=>Math.abs(b-p)<Math.abs(a-p)?b:a);if(Math.abs(hz-p)/hz<.08&&(!this.hz||hz>=this.hz||++this.slow>3)){this.slow=0;if(hz!==this.hz){this.hz=hz;this.div=1;this.ceil=0}}}
    if(this.div>1&&++this.skip<this.div)return 0;this.skip=0;
    const dt=now-this.drawn;this.drawn=now;this.push(dt);return Math.min(.05,dt/1000)}
  sample(ms){this.gpu=this.gpu?this.gpu*.88+Math.min(ms,this.gpu*1.6)*.12:ms}   // milliseconds on the graphics chip, one spike does not count much
  set(s){this.gpu*=(s/this.scale)**2;this.scale=s}
  get target(){return Math.max(1000/(this.floor||FLOOR),1000*this.div/(this.hz||60))}
  push(dt){
    const t=this.target,s=dt/1000;if(this.hold>0){this.hold-=s;return}
    this.win.push(dt);this.calm+=s;if(this.win.length<30)return;
    const miss=Math.max(0,this.win.reduce((a,b)=>a+b,0)/this.win.length/t-.93);this.win.length=0;this.lower=false;
    const g=this.gpu,load=g?g/t:0;                                  // timer query known: load is exact; else 0
    const slow=miss>.12||load>1;
    if(slow){
      if(this.cpu>t*.75&&load<.7){this.fail++;if(this.fail>2){this.fail=0;this.lower=true}return}   // the processor is the limit: fewer pixels would not help
      if(this.probe){this.back=Math.min(90,this.back*2);this.probe=0}  // the last step up was too much: wait longer before the next try
      this.calm=0;
      if(this.scale<=this.min+.001){
        if(this.div===1&&this.hz>=100){this.div=Math.floor(this.hz/60);this.hold=.3;return}
        if(++this.fail>2){this.fail=0;this.lower=true}return}
      if(this.div===1&&this.hz>=100&&this.scale<this.max*.80){this.div=Math.floor(this.hz/60);this.gpu=0;this.hold=.3;return} // rather a steady 60 than a soft 120
      const k=g?Math.sqrt(Math.max(.5,.82/load)):.92;this.set(Math.max(this.min,this.scale*Math.min(.95,Math.max(.8,k))));this.hold=.25;return}
    this.fail=0;if(this.probe&&this.calm>2.5){this.probe=0;this.back=Math.max(6,this.back*.8)}
    if(this.scale<this.max-.001&&this.calm>(g?1.2:this.back)&&(!g||load<.74)){this.set(Math.min(this.max,this.scale*(g?Math.min(1.05,Math.sqrt(.82/load)):1.05)));this.calm=0;this.probe=1;this.hold=.1}
  }}

// ------------------------------------------------------------------ shaders
const VS=`in vec3 position;out vec2 v;void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
const HEAD=`precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DShadow;in vec2 v;\n#define sat(x) clamp(x,0.,1.)\n`;
// The temporal history is kept tone-compressed, so one bright window pixel cannot outvote its neighbours
const TC=`vec3 comp(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}vec3 unco(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),.002);}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}\n`;
const LIN=`uniform vec2 uNF;float lin(float d){return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));}\n`;

const LOW=`uniform sampler2D tDepth;uniform sampler2DShadow tSun;uniform ivec2 uUsed;uniform mat4 uInvVP,uSunM;uniform vec3 uEye,uSunD,uB0,uB1;uniform vec2 uProj;uniform float uAO;out vec4 o;
${LIN}
float dz(ivec2 p){return texelFetch(tDepth,clamp(p,ivec2(0),uUsed-1),0).r;}
vec3 vp(ivec2 p,float z){vec2 n=(vec2(p)+.5)/vec2(uUsed)*2.-1.;return vec3(n/uProj*z,z);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy)*2;float d=dz(p),z=lin(d);ivec2 b=ivec2(gl_FragCoord.xy)&3;
  float dit=(float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.)[b.x+b.y*4]+.5)/16.;
  vec4 w=uInvVP*vec4((vec2(p)+.5)/vec2(uUsed)*2.-1.,d*2.-1.,1.);vec3 P=w.xyz/w.w,D=P-uEye;float L=length(D);D/=L;float s=0.;
#if SHAFTS>0
  vec3 a=(uB0-uEye)/D,c=(uB1-uEye)/D,m0=min(a,c),m1=max(a,c);float t0=max(max(m0.x,max(m0.y,m0.z)),0.),t1=min(min(m1.x,min(m1.y,m1.z)),L);
  if(t1>t0){float dt=(t1-t0)/float(SHAFTS);for(int i=0;i<SHAFTS;i++){vec3 q=uEye+D*(t0+(float(i)+dit)*dt);vec4 h=uSunM*vec4(q,1.);s+=texture(tSun,h.xyz)*exp(-.03*(t0+float(i)*dt));}
    float mu=dot(D,uSunD),g=.62;s*=dt*(.2+.8*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.5);}
#endif
  float ao=1.;
#if AO>0
  if(d<1.&&z<14.){ // small contact shade: 25 cm reach, obscurance of the points around
    vec3 C=vp(p,z);ivec2 e=ivec2(2,0);float l=lin(dz(p-e)),r=lin(dz(p+e)),u=lin(dz(p+e.yx)),n=lin(dz(p-e.yx));
    vec3 dx=abs(l-z)<abs(r-z)?C-vp(p-e,l):vp(p+e,r)-C,dy=abs(n-z)<abs(u-z)?C-vp(p-e.yx,n):vp(p+e.yx,u)-C,N=normalize(cross(dy,dx));if(dot(N,C)>0.)N=-N;
    float R=min(.25*uProj.y*.5*float(uUsed.y)/z,float(uUsed.y)*.12),k=0.,ph=dit*6.2832;
    for(int i=0;i<AO;i++){float f=(float(i)+.5+dit*.5)/float(AO),t=ph+float(i)*2.39996;ivec2 q=p+ivec2(vec2(cos(t),sin(t))*f*R+.5);vec3 V=vp(q,lin(dz(q)))-C;float vv=dot(V,V);k+=max(0.,dot(V,N)-.012*z*.25-.004)/(vv+.0025)*sat(1.-vv/.0625);}
    ao=max(0.,1.-k*uAO*.16/float(AO));ao=mix(ao,1.,sat((z-8.)/6.));}
#endif
  o=vec4(s,ao,z,1.);}`;

const BLUR=`uniform sampler2D tLow;uniform ivec2 uUsed;out vec4 o;void main(){ivec2 p=ivec2(gl_FragCoord.xy);float z=texelFetch(tLow,p,0).z;vec3 a=vec3(0.);
  for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec3 s=texelFetch(tLow,clamp(p+ivec2(x,y),ivec2(0),uUsed-1),0).xyz;float w=1./(1.+abs(s.z-z)*60./z)+1e-4;a+=vec3(s.xy,1.)*w;}o=vec4(a.xy/a.z,z,1.);}`;

const TAA=`uniform sampler2D tCur,tDepth,tHist,tLow,tLowP;uniform vec2 uLowPrev;uniform ivec2 uUsed,uLowUsed;uniform vec2 uHUsed,uHSize,uJit;uniform mat4 uInvVP,uCurVP,uPrevVP;uniform float uReset,uHeld;uniform vec3 uSunC;out vec4 o;
${TC}${LIN}
vec3 yc(vec3 c){return vec3(c.r*.25+c.g*.5+c.b*.25,c.r*.5-c.b*.5,-c.r*.25+c.g*.5-c.b*.25);}
vec3 rgb(vec3 c){float t=c.x-c.z;return vec3(t+c.y,c.x+c.z,t-c.y);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),hi=uUsed-1;vec2 uv=gl_FragCoord.xy/vec2(uUsed);
  // nearest depth in a cross, so edges carry their own motion
  float d=texelFetch(tDepth,p,0).r,d0=d;ivec2 q=p;for(int i=0;i<4;i++){ivec2 k=clamp(p+ivec2(i&1,i>>1)*2-1,ivec2(0),hi);float e=texelFetch(tDepth,k,0).r;if(e<d){d=e;q=k;}}
#if LOWRES
  float z=lin(d0);vec2 lp=gl_FragCoord.xy*.5-.5,lf=fract(lp);ivec2 li=ivec2(floor(lp));vec3 la=vec3(0.);
  for(int i=0;i<4;i++){ivec2 k=ivec2(i&1,i>>1);vec3 s=texelFetch(tLow,clamp(li+k,ivec2(0),uLowUsed-1),0).xyz;float w=((k.x==1?lf.x:1.-lf.x)*(k.y==1?lf.y:1.-lf.y)+.02)/(1e-3+abs(s.z-z)/z);la+=vec3(s.xy,1.)*w;}la.xy/=la.z;
  vec3 add=uSunC*la.x;float ao=la.y;
#else
  vec3 add=vec3(0.);float ao=1.;
#endif
  vec3 m=vec3(0.),m2=vec3(0.),cur=vec3(0.);float ws=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 c=yc(comp(max(texelFetch(tCur,clamp(p+ivec2(x,y),ivec2(0),hi),0).rgb,vec3(0.))*ao+add));m+=c;m2+=c*c;vec2 r=vec2(x,y)-uJit;float w=exp(-2.29*dot(r,r));cur+=c*w;ws+=w;}
  cur/=ws;m/=9.;vec3 sg=sqrt(max(m2/9.-m*m,vec3(0.)));
  vec4 w=uInvVP*vec4((vec2(q)+.5)/vec2(uUsed)*2.-1.,d*2.-1.,1.);vec4 a=uCurVP*w,b=uPrevVP*w;vec2 vel=(a.xy/a.w-b.xy/b.w)*.5;if(uHeld>0.&&lin(d)<uHeld)vel=vec2(0.);
  vec2 hu=uv-vel;float px=length(vel*vec2(uUsed));
  if(uReset>.5||any(lessThan(hu,vec2(0.)))||any(greaterThan(hu,vec2(1.)))){o=vec4(rgb(cur),1.);return;}
  // sharp (Catmull-Rom, 5 taps) history
  vec2 hp=hu*uHUsed,c1=floor(hp-.5)+.5,f=hp-c1,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;vec2 s=1./uHSize,lo=.5*s,hh=(uHUsed-.5)*s,p0=clamp((c1-1.)*s,lo,hh),p3=clamp((c1+2.)*s,lo,hh),p12=clamp((c1+w2/w12)*s,lo,hh);
  vec4 h=vec4(texture(tHist,vec2(p12.x,p0.y)).rgb,1.)*(w12.x*w0.y)+vec4(texture(tHist,vec2(p0.x,p12.y)).rgb,1.)*(w0.x*w12.y)+vec4(texture(tHist,p12).rgb,1.)*(w12.x*w12.y)+vec4(texture(tHist,vec2(p3.x,p12.y)).rgb,1.)*(w3.x*w12.y)+vec4(texture(tHist,vec2(p12.x,p3.y)).rgb,1.)*(w12.x*w3.y);
  vec3 H=yc(max(h.rgb/h.a,vec3(0.)));
  // pull the history into the colours around this pixel (no ghosts); tighter while moving
  float gm=mix(1.6,1.05,sat(px*.5));vec3 dv=H-m,u=abs(dv)/(sg*gm+1e-4);float mu=max(u.x,max(u.y,u.z));vec3 Hc=mu>1.?m+dv/mu:H;
  float al=mix(.06,.12,sat(px/6.));al=mix(al,.22,sat((mu-1.)*.25)*sat(px));
#if LOWRES
  {ivec2 c=ivec2(hu*uLowPrev),l=ivec2(uLowPrev)-1;float mn=1e9,mx=0.;for(int i=0;i<9;i++){float e=texelFetch(tLowP,clamp(c+ivec2(i%3-1,i/3-1),ivec2(0),l),0).z;mn=min(mn,e);mx=max(mx,e);}
   float bad=max(smoothstep(1.02,1.06,b.w/(mx+.01)),smoothstep(1.02,1.06,mn/(b.w+.01)));if(uHeld>0.&&lin(d)<uHeld)bad=0.;al=max(al,.55*bad*sat(mu*1.5-.6));}
#endif
 al=max(al,.9*sat(1.-texelFetch(tCur,p,0).a)); // moving particles (life.js) are not averaged over time
  o=vec4(max(rgb(mix(Hc,cur,al)),vec3(0.)),1.);}`;

// bloom: a quarter-size start (16 pixels per output pixel), then dual filter down and up. alpha carries log luminance for the eye
const PRE=`uniform sampler2D tSrc;uniform vec2 uS,uTx;uniform float uTh;out vec4 o;${TC}
void main(){vec2 u=v*uS;vec4 a=vec4(0.);float l=0.;for(int i=0;i<4;i++){vec3 c=unco(texture(tSrc,min(u+(vec2(i&1,i>>1)*2.-1.)*uTx,uS-uTx*.5)).rgb);c=min(c,vec3(24.));float y=luma(c);l+=log2(max(y,.004));float k=max(0.,y-uTh);k=k*k/(k+1.5);float w=1./(1.+y);a+=vec4(c*k/max(y,1e-3),1.)*w;}o=vec4(a.rgb/a.a,l*.25);}`;
const DOWN=`uniform sampler2D tSrc;uniform vec2 uTx;out vec4 o;void main(){o=texture(tSrc,v)*.5;for(int i=0;i<4;i++)o+=texture(tSrc,v+(vec2(i&1,i>>1)*2.-1.)*uTx)*.125;}`;
const UP=`uniform sampler2D tSrc,tAdd;uniform vec2 uTx;uniform float uK;out vec4 o;void main(){vec3 a=vec3(0.);for(int i=0;i<4;i++){vec2 k=vec2(i&1,i>>1)*2.-1.;a+=texture(tSrc,v+k*uTx).rgb*2.;a+=texture(tSrc,v+(i<2?vec2(k.x,0.):vec2(0.,k.x))*uTx*2.).rgb;}o=vec4(texture(tAdd,v).rgb*(1.-uK)+a/12.*uK,1.);}`;
// one pixel that remembers the eye: r = exposure stops, g = focus distance
const EYE=`uniform sampler2D tSrc,tOld,tDepth;uniform ivec2 uUsed;uniform vec4 uA;uniform float uFocus;out vec4 o;${LIN}
void main(){float s=0.,w=0.;for(int y=0;y<6;y++)for(int x=0;x<8;x++){vec2 u=(vec2(x,y)+.5)/vec2(8.,6.),c=u-.5;float k=exp(-dot(c,c)*3.5);s+=texture(tSrc,u).a*k;w+=k;}
  float ev=clamp((uA.x-s/w)*uA.y,-uA.z,uA.z),z=1e9;for(int i=0;i<9;i++){vec2 k=vec2(i%3-1,i/3-1)*.012+.5;z=min(z,lin(texelFetch(tDepth,ivec2(k*vec2(uUsed)),0).r));}if(uFocus>0.)z=uFocus;z=min(z,60.);
  vec4 h=texelFetch(tOld,ivec2(0),0);float a=uA.w<0.?1.:1.-exp(-uA.w*(ev<h.r?2.2:1.1)),b=uA.w<0.?1.:1.-exp(-uA.w*7.);o=vec4(mix(h.r,ev,a),1./mix(1./max(h.g,.05),1./z,b),0.,1.);}`;

// uDk: x nearest focus distance, y part of the range that stays perfectly sharp, z how much things in front of the focus may blur
const COC=`uniform float uDof;uniform vec3 uDk;float coc(float z,float f){float c=(1./max(f,uDk.x)-1./z)*uDof;return clamp(c>0.?max(c-uDk.y,0.):min(c+uDk.y,0.)*uDk.z,-1.,1.);}\n`;
const DOFA=`uniform sampler2D tSrc,tDepth,tEye;uniform ivec2 uUsed;uniform vec2 uS,uFull;out vec4 o;${LIN}${COC}${TC}
void main(){float f=texelFetch(tEye,ivec2(0),0).g;ivec2 p=ivec2(gl_FragCoord.xy)*2;float z=min(lin(texelFetch(tDepth,min(p,uUsed-1),0).r),lin(texelFetch(tDepth,min(p+1,uUsed-1),0).r));o=vec4(texture(tSrc,min(gl_FragCoord.xy*2.*uFull,uS-uFull*.5)).rgb,coc(z,f)*.5+.5);}`;
const DOFB=`uniform sampler2D tSrc;uniform vec2 uS,uTx;uniform float uRad;out vec4 o;void main(){vec2 u=min(gl_FragCoord.xy*uTx,uS-uTx*.5);vec4 c=texture(tSrc,u);float cc=c.a*2.-1.;vec3 a=c.rgb;float w=1.,nr=0.;
  for(int i=0;i<28;i++){float r=sqrt((float(i)+.7)/28.),t=float(i)*2.39996;vec4 s=texture(tSrc,clamp(u+vec2(cos(t),sin(t))*r*uRad*uTx,uTx,uS-uTx));float sc=s.a*2.-1.,k=sc>cc?min(abs(sc),max(abs(cc),0.)):abs(sc);if(sc<0.)k=-sc;float g=smoothstep(r-.12,r+.06,k);g*=1.+dot(s.rgb,vec3(1.5));a+=s.rgb*g;w+=g;nr+=sc<0.?smoothstep(r-.12,r+.06,-sc):0.;}
  o=vec4(a/w,max(sqrt(clamp(nr/10.,0.,1.)),smoothstep(.04,.25,abs(cc))));}`;

const GRADE=`uniform sampler2D tSrc,tBloom,tEye,tDof;uniform vec2 uS,uDs,uDt;uniform float uExp,uBloom,uCon,uPiv,uSat,uChr,uVig,uBlk,uAspect;uniform vec3 uCool,uWarm;uniform vec4 uLk,uLs;out vec4 o;${TC}
vec3 agx(vec3 c){const mat3 R=mat3(.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956),I=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859),
   O=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405),Q=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187);
  c=I*(R*c);c=sat((log2(max(c,1e-10))+12.47393)/16.5);c=sat((c-uPiv)*uCon+uPiv); // the look: contrast around middle grey, before the film curve, so highlights and blacks roll off instead of clipping
  vec3 x2=c*c,x4=x2*x2;c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
  c=O*c;return sat(Q*pow(max(c,vec3(0.)),vec3(2.2)));}
void main(){vec3 c=texture(tSrc,v*uS).rgb;
#if DOF
  vec2 du=v*uDs;vec4 d=vec4(0.);for(int i=0;i<4;i++)d+=texture(tDof,min(du+(vec2(i&1,i>>1)*2.-1.)*uDt*.7,uDs-uDt*.5))*.25;c=mix(c,d.rgb,d.a);
#endif
  c=unco(c);
#if BLOOM
  c+=texture(tBloom,v).rgb*uBloom;
#endif
  vec2 q=(v-.5)*vec2(uAspect,1.);float vg=1.-uVig*smoothstep(.25,1.25,dot(q,q)*1.6);
  c*=uExp*exp2(texelFetch(tEye,ivec2(0),0).r)*vg;c=agx(max(mix(vec3(luma(c)),c,uChr),0.));float l=luma(c);
  c=max(c*exp2(uLk.x),0.);l=luma(c)+1e-5;
  { // contrast on brightness only, so colours do not shift; whites roll off above the knee and stay under paper white: snow and stone keep their texture
    float y=uLk.z*pow(l/uLk.z,uLk.y),kn=uLs.y,tp=uLs.z;if(y>kn)y=kn+(tp-kn)*(1.-exp(-(y-kn)/(tp-kn)));vec3 t=c*(y/l);float m=max(t.r,max(t.g,t.b));if(m>1.)t=mix(vec3(y),t,(1.-y)/max(m-y,1e-4));c=t;l=y;}
  c=max(mix(vec3(l),c,uSat*uLs.x),0.);float g=smoothstep(.08,.55,l);c*=mix(vec3(1.-uLk.w*.6,1.,1.+uLk.w*.9),vec3(1.+uLk.w*.55,1.,1.-uLk.w),g);c=min(c*mix(uCool,uWarm,smoothstep(.02,.55,l)),1.);        // a hint of cool in the shade, neutral-warm in the light
  c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));c=c*(1.-uBlk)+uBlk;
  o=vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1.);}`;

const EASU=`uniform sampler2D tSrc;uniform vec2 uIn,uOut;out vec4 o;
void tap(inout vec3 aC,inout float aW,vec2 off,vec2 dir,vec2 len,float lob,float clp,vec3 c){vec2 r=vec2(dot(off,dir),dot(off,vec2(-dir.y,dir.x)))*len;float d2=min(dot(r,r),clp),b=.4*d2-1.,a=lob*d2-1.;b*=b;a*=a;b=1.5625*b-.5625;float w=b*a;aC+=c*w;aW+=w;}
void edge(inout vec2 dir,inout float len,float w,float A,float B,float C,float D,float E){float dx=D-B,lx=sat(abs(dx)/max(max(abs(D-C),abs(C-B)),1e-5)),dy=E-A,ly=sat(abs(dy)/max(max(abs(E-C),abs(C-A)),1e-5));dir+=vec2(dx,dy)*w;len+=(lx*lx+ly*ly)*w;}
void main(){vec2 pp=gl_FragCoord.xy*uIn/uOut-.5,fp=floor(pp);pp-=fp;ivec2 i=ivec2(fp),hi=ivec2(uIn)-1;
#define G(x,y) texelFetch(tSrc,clamp(i+ivec2(x,y),ivec2(0),hi),0).rgb
#define L(c) dot(c,vec3(.5,1.,.5))
  vec3 b=G(0,-1),c=G(1,-1),e=G(-1,0),f=G(0,0),g=G(1,0),h=G(2,0),I=G(-1,1),j=G(0,1),k=G(1,1),l=G(2,1),n=G(0,2),q=G(1,2);
  float bL=L(b),cL=L(c),eL=L(e),fL=L(f),gL=L(g),hL=L(h),iL=L(I),jL=L(j),kL=L(k),lL=L(l),nL=L(n),qL=L(q);vec2 dir=vec2(0.);float len=0.;
  edge(dir,len,(1.-pp.x)*(1.-pp.y),bL,eL,fL,gL,jL);edge(dir,len,pp.x*(1.-pp.y),cL,fL,gL,hL,kL);edge(dir,len,(1.-pp.x)*pp.y,fL,iL,jL,kL,nL);edge(dir,len,pp.x*pp.y,gL,jL,kL,lL,qL);
  float r=dot(dir,dir);bool z=r<1./32768.;dir=z?vec2(1.,0.):dir/sqrt(r);len*=.5;len*=len;float st=1./max(abs(dir.x),abs(dir.y));vec2 l2=vec2(1.+(st-1.)*len,1.-.5*len);float lob=.5-.29*len,clp=1./lob;
  vec3 mn=min(min(f,g),min(j,k)),mx=max(max(f,g),max(j,k)),aC=vec3(0.);float aW=0.;
  tap(aC,aW,vec2(0,-1)-pp,dir,l2,lob,clp,b);tap(aC,aW,vec2(1,-1)-pp,dir,l2,lob,clp,c);tap(aC,aW,vec2(-1,1)-pp,dir,l2,lob,clp,I);tap(aC,aW,vec2(0,1)-pp,dir,l2,lob,clp,j);tap(aC,aW,vec2(0,0)-pp,dir,l2,lob,clp,f);tap(aC,aW,vec2(-1,0)-pp,dir,l2,lob,clp,e);
  tap(aC,aW,vec2(1,1)-pp,dir,l2,lob,clp,k);tap(aC,aW,vec2(2,1)-pp,dir,l2,lob,clp,l);tap(aC,aW,vec2(2,0)-pp,dir,l2,lob,clp,h);tap(aC,aW,vec2(1,0)-pp,dir,l2,lob,clp,g);tap(aC,aW,vec2(1,2)-pp,dir,l2,lob,clp,q);tap(aC,aW,vec2(0,2)-pp,dir,l2,lob,clp,n);
  o=vec4(min(mx,max(mn,aC/aW)),1.);}`;
const RCAS=`uniform sampler2D tSrc;uniform ivec2 uUsed;uniform float uSharp,uGrain,uT,uMv;out vec4 o;
#define G(x,y) texelFetch(tSrc,clamp(p+ivec2(x,y),ivec2(0),uUsed-1),0).rgb
float hash(uvec2 q){uint h=q.x*374761393u+q.y*668265263u;h=(h^(h>>13))*1274126177u;return float((h^(h>>16))&65535u)/65535.;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec3 b=G(0,-1),d=G(-1,0),e=G(0,0),f=G(1,0),h=G(0,1),mn=min(min(b,d),min(f,h)),mx=max(max(b,d),max(f,h));
  vec3 a=min(mn,e)/max(4.*mx,1e-4),c=(1.-max(mx,e))/min(4.*mn-4.,-1e-4),l=max(-a,c);float lb=max(-.1875,min(max(l.r,max(l.g,l.b)),0.))*min(uSharp*(1.+uMv),max(uSharp,1.));
  float bl=dot(b,vec3(.5,1.,.5)),dl=dot(d,vec3(.5,1.,.5)),el=dot(e,vec3(.5,1.,.5)),fl=dot(f,vec3(.5,1.,.5)),hl=dot(h,vec3(.5,1.,.5));float nz=sat(abs(.25*(bl+dl+fl+hl)-el)/max(max(max(bl,dl),max(el,max(fl,hl)))-min(min(bl,dl),min(el,min(fl,hl))),1e-4));lb*=1.-.5*nz;
  vec3 r=(lb*(b+d+f+h)+e)/(4.*lb+1.);float y=dot(r,vec3(.3,.59,.11)),t=floor(uT);uvec2 s=uvec2(p)+uvec2(t*37.,t*113.);float g=hash(s)+hash(s+7919u)-1.;
  o=vec4(r+g*uGrain*(1.-.65*y)*smoothstep(0.,.12,y),1.);}`;
const COPY=`uniform sampler2D tSrc;uniform vec2 uS;out vec4 o;void main(){o=texture(tSrc,v*uS);}`;

// cheap stand-in for baked materials in the mirror and the sun map: colour x baked light, no reflections, no normal maps. alpha = height above the floor
const MIRV=`varying vec3 vW,vN;varying vec2 vU,vU1;varying vec3 vL;varying float vH;
#ifdef VLIT
attribute vec3 lit;
#endif
void main(){vU=uv;vL=vec3(0.);vU1=vec2(0.);
#ifdef LMAP
 vU1=uv1;
#endif
#ifdef VLIT
 vL=lit*lit;
#endif
 vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normal;vH=w.y;gl_Position=projectionMatrix*viewMatrix*w;}`;
const MIRF=`uniform vec3 sunC,sunW;uniform highp sampler2DShadow sunT;uniform mat4 sunM;varying vec3 vW,vN;uniform sampler2D map,lmap;uniform vec3 color,emi;uniform float lk,cut;varying vec2 vU,vU1;varying vec3 vL;varying float vH;void main(){if(vH<-.02)discard;vec4 c=vec4(color,1.);vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;float nl=max(dot(n,sunW),0.);if(nl>0.)nl*=textureGrad(sunT,(sunM*vec4(vW+n*.02,1.)).xyz-vec3(0.,0.,.0002),vec2(0.),vec2(0.));vec3 q=sunC*nl;
#ifdef MAP
 c*=texture2D(map,vU);
#endif
#ifdef CUT
 if(c.a<cut)discard;
#endif
#ifdef LMAP
 c.rgb*=texture2D(lmap,vU1).rgb*lk+q;
#endif
#ifdef VLIT
 c.rgb*=vL*lk+q;
#endif
#ifdef FLAT
 c.rgb*=lk;
#endif
 gl_FragColor=vec4(c.rgb+emi,max(vH,0.));}`;

// dust that only shows where the sun passes through the room
const DUSTV=`precision highp sampler2DShadow;uniform sampler2DShadow tSun;uniform mat4 uSunM;uniform float uT,uPx;varying float vA;void main(){vec3 p=position+vec3(sin(uT*.11+position.z*9.),sin(uT*.07+position.x*7.)*.6,cos(uT*.09+position.y*11.))*.16;vec4 h=uSunM*vec4(p,1.),m=viewMatrix*vec4(p,1.);
  float s=.0032*uPx/max(-m.z,.01);vA=texture(tSun,h.xyz)*min(1.,s*s/1.7)*smoothstep(.25,.8,-m.z)*(.6+.4*sin(uT*.9+position.x*40.));gl_PointSize=clamp(s,1.3,6.);gl_Position=vA<.004?vec4(2.,2.,2.,1.):projectionMatrix*m;}`;
const DUSTF=`varying float vA;void main(){vec2 c=gl_PointCoord*2.-1.;gl_FragColor=vec4(vec3(2.8,2.4,1.8)*vA*max(0.,1.-dot(c,c)),1.);}`;

// ------------------------------------------------------------------ pipeline
// opts: world {groups} from world.js, U (shared uniforms with reflMap/reflMat/reflOn), sun (Vector3, towards the sun), maxLit (level.json), quality, onQuality(q), bounds (Box3 of the rooms)
export function createPipeline(R,scene,camera,opts={}){
  const gl=R.getContext(),HF=T.HalfFloatType,U=opts.U||{},G=opts.world?.groups||{};
  gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float');
  const TQ=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const V=(x=0,y=0)=>new T.Vector2(x,y),tri=new T.BufferGeometry();tri.setAttribute('position',new T.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  const quad=new T.Mesh(tri),qs=new T.Scene(),qc=new T.OrthographicCamera(-1,1,1,-1,0,1);quad.frustumCulled=false;qs.add(quad);qs.matrixWorldAutoUpdate=false;qc.updateMatrixWorld();
  // uniforms shared by all passes
  const S={tDepth:{value:null},uUsed:{value:V()},uLowUsed:{value:V()},uS:{value:V(1,1)},uNF:{value:V()},uInvVP:{value:new T.Matrix4()},uCurVP:{value:new T.Matrix4()},uPrevVP:{value:new T.Matrix4()},tEye:{value:null},uDof:{value:0},uDk:{value:new T.Vector3(.6,.1,0)}};
  const look={uExp:{value:1.231},uBloom:{value:.055},uCon:{value:1.24},uPiv:{value:.615},uSat:{value:.97},uChr:{value:1.},uVig:{value:.16},uBlk:{value:.004},uAspect:{value:1},uCool:{value:new T.Vector3(.985,1.0,1.02)},uWarm:{value:new T.Vector3(1,1,1)},
    uTh:{value:3.2},uSunC:{value:new T.Vector3(1.,.86,.68).multiplyScalar(.0055)},uAO:{value:1.5},uLk:{value:new T.Vector4(0,1.,.2,.03)},uLs:{value:new T.Vector4(1.10,.55,.93,0)},uSharp:{value:.75},uGrain:{value:.016},eyeKey:-2.75,eyeGain:.22,eyeMax:.45};
  const mats=[],P=(fs,u,def={})=>{const m=new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:VS,fragmentShader:HEAD+fs,uniforms:u,defines:def,depthTest:false,depthWrite:false,blending:T.NoBlending});mats.push(m);return m};
  const val=v=>({value:v}),B0=new T.Vector3(),B1=new T.Vector3();
  const gu0=val(V()),mLow=P(LOW,{tDepth:S.tDepth,tSun:val(null),uUsed:S.uUsed,uInvVP:S.uInvVP,uSunM:val(new T.Matrix4()),uEye:val(new T.Vector3()),uSunD:val(new T.Vector3()),uB0:val(B0),uB1:val(B1),uProj:val(V()),uAO:look.uAO,uNF:S.uNF},{SHAFTS:0,AO:0}),
    mBlur=P(BLUR,{tLow:val(null),uUsed:S.uLowUsed}),
    mTaa=P(TAA,{tCur:val(null),tDepth:S.tDepth,tHist:val(null),tLow:val(null),tLowP:val(null),uLowPrev:val(V()),uUsed:S.uUsed,uLowUsed:S.uLowUsed,uHUsed:val(V()),uHSize:val(V()),uJit:val(V()),uInvVP:S.uInvVP,uCurVP:S.uCurVP,uPrevVP:S.uPrevVP,uReset:val(1),uHeld:val(0),uSunC:look.uSunC,uNF:S.uNF},{LOWRES:0}),
    mPre=P(PRE,{tSrc:val(null),uS:S.uS,uTx:val(V()),uTh:look.uTh}),mDown=P(DOWN,{tSrc:val(null),uTx:val(V())}),mUp=P(UP,{tSrc:val(null),tAdd:val(null),uTx:val(V()),uK:val(.6)}),
    mEye=P(EYE,{tSrc:val(null),tOld:val(null),tDepth:S.tDepth,uUsed:S.uUsed,uA:val(new T.Vector4()),uFocus:val(0),uNF:S.uNF}),
    mDofA=P(DOFA,{tSrc:val(null),tDepth:S.tDepth,tEye:S.tEye,uUsed:S.uUsed,uS:S.uS,uFull:val(V()),uNF:S.uNF,uDof:S.uDof,uDk:S.uDk}),mDofB=P(DOFB,{tSrc:val(null),uS:gu0,uTx:val(V()),uRad:val(8)}),
    gu={tSrc:val(null),tBloom:val(null),tEye:S.tEye,tDof:val(null),uS:S.uS,uDs:gu0,uDt:val(V()),uExp:look.uExp,uBloom:look.uBloom,uCon:look.uCon,uPiv:look.uPiv,uSat:look.uSat,uChr:look.uChr,uVig:look.uVig,uBlk:look.uBlk,uAspect:look.uAspect,uCool:look.uCool,uWarm:look.uWarm,uLk:look.uLk,uLs:look.uLs},
    mGrade=P(GRADE,gu,{DOF:0,BLOOM:1}),mGradeDof=P(GRADE,gu,{DOF:1,BLOOM:1}),
    mEasu=P(EASU,{tSrc:val(null),uIn:S.uUsed,uOut:val(V())}),mRcas=P(RCAS,{tSrc:val(null),uUsed:val(V()),uSharp:look.uSharp,uGrain:look.uGrain,uT:val(0),uMv:val(0)}),mCopy=P(COPY,{tSrc:val(null),uS:S.uS});
  const rt=(w,h,o={})=>new T.WebGLRenderTarget(Math.max(1,Math.round(w)),Math.max(1,Math.round(h)),{type:HF,depthBuffer:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,...o});
  let q=opts.quality??guessQuality(gl,opts.touch),tier=TIERS[q],main,hist=[],low=[],ldr,up,bl=[],dof=[],eye=[rt(1,1),rt(1,1)],refl=null,pyr=null,sunRT=null,cssW=1,cssH=1,dpr=1,outW=1,outH=1,aW=1,aH=1,frame=0,time=0,fresh=2;
  const gov=new Governor(),prevUsed=V(),lastP=new T.Vector3(1e9),lastD=new T.Vector3(),J=V(),v1=new T.Vector3(),v2=new T.Vector3(),vp=new T.Matrix4();
  const stats={q,scale:1,out:[0,0],internal:[0,0],gpu:0,cpu:0,hz:0,pass:{}};
  // ---------------- timing
  const free=[],wait=[];let prof=false,openQ=null,stamp=0;
  const tb=n=>{if(!TQ||openQ||api.timer===false)return;const x=free.pop()||gl.createQuery();gl.beginQuery(TQ.TIME_ELAPSED_EXT,x);openQ={x,n}};
  const te=()=>{if(!openQ)return;gl.endQuery(TQ.TIME_ELAPSED_EXT);wait.push(openQ);openQ=null};
  const poll=()=>{if(!TQ)return;const bad=gl.getParameter(TQ.GPU_DISJOINT_EXT);while(wait.length&&gl.getQueryParameter(wait[0].x,gl.QUERY_RESULT_AVAILABLE)){const w=wait.shift(),ms=gl.getQueryParameter(w.x,gl.QUERY_RESULT)/1e6;free.push(w.x);if(bad||ms>200)continue;
    if(w.n==='*'){gov.sample(ms);stats.gpu=gov.gpu}else{(stats.pass[w.n]||(stats.pass[w.n]=[])).push(ms)}}};
  const pass=(name,m,target,w,h)=>{ // one full-screen pass into the lower left w x h of target
    if(prof)tb(name);quad.material=m;if(target){target.viewport.set(0,0,w??target.width,h??target.height);target.scissor.copy(target.viewport);target.scissorTest=false}
    R.setRenderTarget(target);if(target)gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.COLOR_ATTACHMENT0]);R.render(qs,qc);if(prof)te()};
  // ---------------- cheap materials for the mirror and the sun map
  const cheap=new Map(),swap=[];
  function cheapFor(mesh){const m=mesh.material?.userData.plain||mesh.material,g=mesh.geometry;if(!m||Array.isArray(m)||m.transparent||mesh.isSkinnedMesh||mesh.isInstancedMesh||!(m.isMeshStandardMaterial||m.isMeshBasicMaterial))return null;
    const vl=!!g.attributes.lit,k=m.uuid+vl;let c=cheap.get(k);if(c)return c;const d={};if(m.map){d.MAP=1;if(m.alphaTest>0)d.CUT=1}let lk=1;
    if(m.lightMap&&g.attributes.uv1){d.LMAP=1;lk=m.lightMapIntensity/Math.PI}else if(vl){d.VLIT=1;lk=opts.maxLit||6}else if(m.isMeshStandardMaterial){d.FLAT=1;lk=2.4/Math.PI}
    if(d.LMAP&&m.lightMap.channel===1)d.USE_UV1=1;
    c=new T.ShaderMaterial({vertexShader:(d.LMAP?'attribute vec2 uv1;\n':'')+MIRV,fragmentShader:MIRF,defines:d,side:m.side,blending:T.NoBlending,uniforms:{sunC:LU.sunC,sunW:LU.sunW,sunT:LU.sunT,sunM:LU.sunM,map:val(m.map),lmap:val(m.lightMap),color:val(m.color),emi:val(m.emissive&&!m.emissiveMap?m.emissive.clone().multiplyScalar(m.emissiveIntensity):new T.Color(0)),lk:val(lk),cut:val(m.alphaTest)}});
    if(m.emissiveMap)c.uniforms.emi.value.setScalar(.25);delete c.defines.USE_UV1;cheap.set(k,c);return c}
  const useCheap=list=>{swap.length=0;for(const o of list){const c=cheapFor(o);if(c){swap.push(o,o.material);o.material=c}}},undo=()=>{for(let i=0;i<swap.length;i+=2)swap[i].material=swap[i+1];swap.length=0};
  // ---------------- mirror: everything on layer 1. Rooms and furniture by default; add your own with mesh.layers.enable(1)
  const mirror=new T.PerspectiveCamera(),bias=new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);mirror.layers.set(1);mirror.matrixAutoUpdate=true;
  const SMALL=new Set(opts.mirrorSkip||['bulb','exit','soil','rubber','plinth','ring','steelb']);let mList=[];
  function tag(){mList=[];for(const k of['arch','furn','veg','ph'])for(const m of G[k]||[]){const n=m.userData.m||'';if(n==='floor'||n==='rug'||SMALL.has(n))continue;if((k==='ph'||k==='veg')&&!/leaves|bark|leaf/.test(n))continue;m.layers.enable(1);mList.push(m)}
    if(G.sky){G.sky.layers.enable(1);mList.push(G.sky)}
    // early depth test: the floor (dearest material), then the outside, after everything that may cover them
    for(const m of G.floor||[])m.renderOrder=1;for(const m of G.out||[])m.renderOrder=2;if(G.sky)G.sky.renderOrder=3}
  function floorSeen(){v2.set(0,0,-1).applyQuaternion(camera.quaternion);const t=Math.tan(camera.fov*Math.PI/360),e=camera.matrixWorld.elements;for(const sx of[-1,1])for(const sy of[-1,1]){const y=-e[9]+sx*t*camera.aspect*e[1]+sy*t*e[5];if(y<-.02)return true}return false}
  function reflect(){
    if(!refl){if(U.reflOn)U.reflOn.value=0;return}U.reflOn.value=1;if(!floorSeen()&&!fresh)return;if(prof)tb('mirror');
    v1.setFromMatrixPosition(camera.matrixWorld);v2.set(0,0,-1).applyQuaternion(camera.quaternion).add(v1);mirror.position.set(v1.x,-v1.y,v1.z);mirror.up.set(0,1,0).applyQuaternion(camera.quaternion);mirror.up.y*=-1;mirror.up.negate();mirror.lookAt(v2.x,-v2.y,v2.z);
    mirror.near=camera.near;mirror.far=camera.far;mirror.projectionMatrix.copy(camera.projectionMatrix);mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);mirror.updateMatrixWorld();U.reflMat.value.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    useCheap(mList);const fl=G.floor||[];U.reflMap.value=null;R.setRenderTarget(refl);R.autoClear=true;R.render(scene,mirror);gl.invalidateFramebuffer(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT]);undo();U.reflMap.value=refl.texture;R.autoClear=false;if(prof)te()}
  // ---------------- sun map, drawn once
  const sunM=new T.Matrix4();
  function sunMap(){
    if(opts.light){if(sunRT!==opts.light.map){const l=opts.light;sunRT=l.map;B0.copy(l.box.min);B1.copy(l.box.max);B0.y=Math.max(B0.y,0);sunM.copy(LU.sunM.value);mLow.uniforms.tSun.value=LU.sunT.value;mLow.uniforms.uSunM.value.copy(sunM);mLow.uniforms.uSunD.value.copy(LU.sunW.value)}return} // light.js has drawn it already
    if(sunRT||!opts.sun||!G.arch)return;const size=q>1?2048:1536,box=opts.bounds||new T.Box3();if(!opts.bounds)for(const m of G.arch){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox)}B0.copy(box.min);B1.copy(box.max);B0.y=Math.max(B0.y,0);
    sunRT=rt(size,size/2,{type:T.UnsignedByteType,depthBuffer:true});sunRT.depthTexture=new T.DepthTexture(size,size/2,T.UnsignedIntType);sunRT.depthTexture.compareFunction=T.LessEqualCompare;sunRT.depthTexture.minFilter=sunRT.depthTexture.magFilter=T.LinearFilter;
    const s=opts.sun.clone().normalize(),c=box.getCenter(new T.Vector3()),cam=new T.OrthographicCamera(-1,1,1,-1,0,1);cam.position.copy(c).addScaledVector(s,40);cam.lookAt(c);cam.updateMatrixWorld();const b2=new T.Box3();for(let i=0;i<8;i++)b2.expandByPoint(v1.set(i&1?B0.x:B1.x,i&2?B0.y:B1.y,i&4?B0.z:B1.z).applyMatrix4(cam.matrixWorldInverse));
    Object.assign(cam,{left:b2.min.x-.2,right:b2.max.x+.2,bottom:b2.min.y-.2,top:b2.max.y+.2,near:.1,far:80});cam.updateProjectionMatrix();cam.layers.set(2);const list=[];for(const k of['arch','furn','veg','ph'])for(const m of G[k]||[])if(!m.material.transparent){m.layers.enable(2);list.push(m)}
    useCheap(list);const sides=new Map();for(const o of list){if(!sides.has(o.material)){sides.set(o.material,o.material.side);o.material.side=T.DoubleSide}}R.autoClear=true;R.setRenderTarget(sunRT);R.render(scene,cam);for(const[m,sd]of sides)m.side=sd;undo();R.autoClear=false;for(const m of list)m.layers.disable(2);
    sunM.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);sunM.elements[14]-=.0008;mLow.uniforms.tSun.value=sunRT.depthTexture;mLow.uniforms.uSunM.value.copy(sunM);mLow.uniforms.uSunD.value.copy(s)}
  let dust=null;function makeDust(){const n=900,p=new Float32Array(n*3),g=new T.BufferGeometry();for(let i=0;i<n;i++){p[i*3]=B0.x+Math.random()*(B1.x-B0.x);p[i*3+1]=.15+Math.random()*3.4;p[i*3+2]=B0.z+Math.random()*(B1.z-B0.z)}g.setAttribute('position',new T.BufferAttribute(p,3));
    dust=new T.Points(g,new T.ShaderMaterial({glslVersion:null,vertexShader:DUSTV,fragmentShader:DUSTF,uniforms:{tSun:mLow.uniforms.tSun,uSunM:mLow.uniforms.uSunM,uT:val(0),uPx:val(700)},transparent:true,blending:T.AdditiveBlending,depthWrite:false}));dust.frustumCulled=false;dust.renderOrder=7;scene.add(dust)}
  // ---------------- targets. Allocated once per window size; the governor only moves the used rectangle, so nothing is ever re-allocated while playing
  // ---------------- live ray tracing, only at Ultra
  let rt3=null;function traced(){if(q>2&&opts.trace&&!rt3){const me=rt3={ready:false};opts.trace().then(async x=>{if(rt3!==me){x.dispose();return}rt3=x;try{await x.load(main)}catch(e){console.warn('ray tracing off:',e.stack);x.dispose();x.failed=true}}).catch(e=>console.warn('ray tracing off:',e.message))}else if(q<3&&rt3){rt3.dispose?.();rt3=null}}
  const drop=()=>{for(const t of[main,...hist,...low,ldr,up,...bl.flat(),...dof,refl,pyr])t?.dispose();main?.depthTexture?.dispose();hist=[];low=[];bl=[];dof=[];refl=up=main=ldr=pyr=null};
  function alloc(){
    drop();tier=TIERS[q];if(opts.world?.mats)detail(opts.world.mats,q);dpr=Math.min(opts.dpr??(globalThis.devicePixelRatio||1),tier.dpr);if(tier.ss)dpr*=Math.max(1,Math.min(tier.ss,Math.sqrt(tier.mp*1e6/(cssW*cssH*dpr*dpr))));gov.floor=tier.floor;outW=Math.max(1,Math.round(cssW*dpr));outH=Math.max(1,Math.round(cssH*dpr));R.setPixelRatio(1);R.setSize(outW,outH,false);
    const mx=Math.min(1,Math.sqrt(tier.mp*1e6/(outW*outH)));aW=Math.ceil(outW*mx);aH=Math.ceil(outH*mx);gov.limits(Math.min(mx,Math.max(.4,tier.min*mx)),mx);if(gov.q!==q){gov.scale=mx;gov.q=q}gov.gpu=stats.gpu=0;gov.reset();
    main=rt(aW,aH,{depthBuffer:true,samples:api.samples??(aW*aH>4.2e6&&!tier.ss?2:tier.rs)});main.depthTexture=new T.DepthTexture(aW,aH,T.UnsignedIntType);S.tDepth.value=main.depthTexture;hist=[rt(aW,aH),rt(aW,aH)];
    const lo=tier.shafts||tier.ao;if(lo)low=[0,1,2].map(()=>rt(aW/2+1,aH/2+1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter}));mTaa.defines.LOWRES=lo?1:0;mTaa.needsUpdate=true;mLow.defines.SHAFTS=tier.shafts;mLow.defines.AO=tier.ao;mLow.needsUpdate=true;
    ldr=rt(aW,aH,{type:T.UnsignedByteType});if(mx<.999||tier.min<1)up=rt(outW,outH,{type:T.UnsignedByteType});
    let w=Math.max(8,Math.min(480,aW/4)),h=w*outH/outW;for(let i=0;i<tier.bloom;i++){bl.push([rt(w,h),i<tier.bloom-1?rt(w,h):null]);w/=2;h/=2}
    if(tier.dof)dof=[rt(aW/2+1,aH/2+1),rt(aW/2+1,aH/2+1)];
    if(tier.refl){const rw=Math.min(tier.refl,Math.round(aW*.6));refl=rt(rw,rw*outH/outW,{depthBuffer:true,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})}if(U.reflMap)U.reflMap.value=refl?.texture||null;
    if(U.uSrC){if(tier.ssr&&low.length)pyr=rt(aW/2,aH/2,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});U.uSrC.value=pyr?.texture||null;U.uSrN.value=tier.ssr;U.uSrT.value=q>1?.055:.09;U.uSrP.value.set(0,1,6,0)}
    traced();camera.aspect=outW/outH;camera.updateProjectionMatrix();look.uAspect.value=outW/outH;fresh=2;Object.assign(stats,{q,out:[outW,outH]})}
  const halton=(i,b)=>{let f=1,r=0;while(i>0){f/=b;r+=f*(i%b);i=Math.floor(i/b)}return r};
  // ---------------- one frame. state: {zoom 1..0.2, seat 0/1, focus metres or 0, held metres (things nearer than this move with the camera), cut true after a jump}
  function render(dt=1/60,st={}){
    const t0=performance.now();poll();time+=dt;frame++;const auto=R.autoClear,shadow=R.shadowMap.autoUpdate;R.shadowMap.autoUpdate=false;if(!prof&&frame%3===0&&wait.length<8)tb('*');
    camera.updateMatrixWorld();v1.setFromMatrixPosition(camera.matrixWorld);v2.set(0,0,-1).applyQuaternion(camera.quaternion);if(st.cut||v1.distanceTo(lastP)>.7||v2.dot(lastD)<.5)fresh=Math.max(fresh,1);lastP.copy(v1);lastD.copy(v2);
    if(U.frame)U.frame.value=frame%16;if(tier.shafts||opts.light)sunMap();opts.light?.update(scene);if(sunRT&&!dust&&opts.dust!==false)makeDust();if(dust)dust.visible=!!tier.shafts;reflect();
    const sc=st.scale||gov.scale,uw=Math.min(aW,Math.max(16,Math.round(outW*sc))),uh=Math.min(aH,Math.max(16,Math.round(outH*sc)));S.uUsed.value.set(uw,uh);S.uS.value.set(uw/aW,uh/aH);S.uNF.value.set(camera.near,camera.far);stats.scale=sc;stats.internal=[uw,uh];
    if(rt3?.ready)rt3.frame(camera,uw,uh,{jumped:!!fresh,mark:n=>{if(prof)tb(n)},end:()=>{if(prof)te()}});
    // sub-pixel shift of the whole image, a new one each frame
    const n=(frame%8)+1;J.set(halton(n,2)-.5,halton(n,3)-.5);const pe=camera.projectionMatrix.elements,p8=pe[8],p9=pe[9];S.uCurVP.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);if(fresh)S.uPrevVP.value.copy(S.uCurVP.value);pe[8]=p8-J.x*2/uw;pe[9]=p9-J.y*2/uh;camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if(dust){dust.material.uniforms.uT.value=time;dust.material.uniforms.uPx.value=pe[5]*uh*.5}
    if(pyr){const o=U.uSrP.value;o.x=fresh||api.ssr===false?0:1;o.w=frame%16}
    if(prof)tb('scene');main.viewport.set(0,0,uw,uh);main.scissor.set(0,0,uw,uh);main.scissorTest=true;R.setRenderTarget(main);R.autoClear=true;R.render(scene,camera);R.autoClear=false;if(prof)te();
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);S.uInvVP.value.copy(vp).invert();const px=pe[0],py=pe[5];pe[8]=p8;pe[9]=p9;camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if(low.length){low=[low[0],low[2],low[1]];mTaa.uniforms.tLowP.value=low[2].texture;mTaa.uniforms.uLowPrev.value.copy(S.uLowUsed.value);const lw=Math.ceil(uw/2),lh=Math.ceil(uh/2);S.uLowUsed.value.set(lw,lh);mLow.uniforms.uEye.value.copy(v1);mLow.uniforms.uProj.value.set(px,py);pass('shafts+ao',mLow,low[0],lw,lh);mBlur.uniforms.tLow.value=low[0].texture;pass('shafts+ao blur',mBlur,low[1],lw,lh);mTaa.uniforms.tLow.value=low[1].texture}
    const h0=hist[0],h1=hist[1],tu=mTaa.uniforms;tu.tCur.value=main.texture;tu.tHist.value=h0.texture;tu.uHUsed.value.copy(prevUsed);tu.uHSize.value.set(aW,aH);tu.uJit.value.copy(J);tu.uReset.value=fresh?1:0;tu.uHeld.value=st.held||0;pass('taa',mTaa,h1,uw,uh);hist=[h1,h0];prevUsed.set(uw,uh);{let m=0;if(!fresh)for(const k of[-1,1]){const e=camera.matrixWorld.elements,w=[0,1,2].map(i=>e[12+i]-e[8+i]*3+e[i]*k+e[4+i]*k*.6),n=M=>{const a=M.elements,h=a[3]*w[0]+a[7]*w[1]+a[11]*w[2]+a[15];return[0,1].map(i=>(a[i]*w[0]+a[i+4]*w[1]+a[i+8]*w[2]+a[i+12])/h*.5*(i?uh:uw))},a=n(S.uCurVP.value),b=n(S.uPrevVP.value);m=Math.max(m,Math.hypot(a[0]-b[0],a[1]-b[1]))}const u=mRcas.uniforms.uMv,t=Math.min(m/6,1)*(api.moveSharp??.28);u.value+=(t-u.value)*(fresh?1:t<u.value?api.moveFall??.07:.35)}
    S.uPrevVP.value.copy(S.uCurVP.value);const img=h1.texture;
    // half-size copy with mip levels: next frame's reflections (reflect.js) read it together with the half-size depth
    if(pyr){const pw=Math.max(1,Math.floor(uw/2)),ph=Math.max(1,Math.floor(uh/2));mCopy.uniforms.tSrc.value=img;pass('ssr colour',mCopy,pyr,pw,ph);U.uSrM.value.copy(S.uCurVP.value);U.uSrZ.value=low[1].texture;U.uSrS.value.set(pw/pyr.width,ph/pyr.height,uw/2/low[1].width,uh/2/low[1].height);U.uSrP.value.y=py*ph*.5;U.uSrP.value.x=0}
    // bloom and the eye
    {const n=bl.length;if(prof)tb('bloom');const was=prof;prof=false;mPre.uniforms.tSrc.value=img;mPre.uniforms.uTx.value.set(1/aW,1/aH);pass('',mPre,bl[0][0]);for(let i=1;i<n;i++){const s=bl[i-1][0];mDown.uniforms.tSrc.value=s.texture;mDown.uniforms.uTx.value.set(1/s.width,1/s.height);pass('',mDown,bl[i][0])}
      let s=bl[n-1][0];for(let i=n-2;i>=0;i--){mUp.uniforms.tSrc.value=s.texture;mUp.uniforms.tAdd.value=bl[i][0].texture;mUp.uniforms.uTx.value.set(.5/s.width,.5/s.height);pass('',mUp,bl[i][1]);s=bl[i][1]}gu.tBloom.value=s.texture;
      const e=mEye.uniforms;e.tSrc.value=bl[n-1][0].texture;e.tOld.value=eye[0].texture;e.uA.value.set(look.eyeKey,look.eyeGain,look.eyeMax,fresh?-1:dt);e.uFocus.value=st.focus||0;pass('',mEye,eye[1]);eye.reverse();S.tEye.value=eye[0].texture;prof=was;if(prof)te()}
    // depth of field: only with the zoom or in a seat
    const zf=1-Math.min(1,st.zoom??1),ds=st.dof??Math.max(zf*1.15,(st.seat||0)*.30);S.uDk.value.set(.62-.5*zf,.10*(1-zf),zf);let g=mGrade;if(tier.dof&&ds>.03){S.uDof.value=ds*.55;const dw=Math.ceil(uw/2),dh=Math.ceil(uh/2);gu0.value.set(uw*.5/dof[0].width,uh*.5/dof[0].height);gu.uDt.value.set(1/dof[0].width,1/dof[0].height);mDofA.uniforms.uFull.value.set(1/aW,1/aH);mDofA.uniforms.tSrc.value=img;pass('dof',mDofA,dof[0],dw,dh);mDofB.uniforms.tSrc.value=dof[0].texture;mDofB.uniforms.uTx.value.set(1/dof[0].width,1/dof[0].height);mDofB.uniforms.uRad.value=uh*.011;pass('dof',mDofB,dof[1],dw,dh);gu.tDof.value=dof[1].texture;g=mGradeDof}
    gu.tSrc.value=img;pass('grade',g,ldr,uw,uh);let src=ldr,sw=uw,sh=uh;
    if(uw!==outW||uh!==outH){mEasu.uniforms.tSrc.value=ldr.texture;mEasu.uniforms.uOut.value.set(outW,outH);pass('easu',mEasu,up);src=up;sw=outW;sh=outH}
    const ru=mRcas.uniforms;ru.tSrc.value=src.texture;ru.uUsed.value.set(sw,sh);ru.uT.value=(frame*7)%64;pass('rcas+grain',mRcas,null);
    if(!prof)te();R.autoClear=auto;R.shadowMap.autoUpdate=shadow;if(fresh)fresh--;
    stats.cpu=stats.cpu*.9+(performance.now()-t0)*.1;gov.cpu=stats.cpu;stats.hz=gov.hz;stats.frames=(stats.frames||0)+1;
    if(gov.lower){gov.lower=false;if(q>0&&!opts.fixed&&!api.fixed){setQuality(q-1);opts.onQuality?.(q)}}}
  function setSize(w,h,d){cssW=w;cssH=h;opts.dpr=d;alloc()}
  function setQuality(n){n=Math.max(0,Math.min(TIERS.length-1,n|0));if(n===q&&main)return;q=n;opts.light?.setQuality(q);alloc()}
  tag();
  const api={get rt(){return rt3},render,setSize,setQuality,tag,look,stats,gov,fixed:false,timer:true,samples:undefined,sunShadow:{get texture(){return sunRT?.depthTexture},matrix:sunM},get quality(){return q},
    tick:now=>gov.tick(now),pause:()=>gov.reset(),cut:()=>{fresh=2},
    profile(on){prof=on;stats.pass={};if(!on)stats.gpu=0},report(){poll();const o={};let s=0;for(const k in stats.pass){const p=stats.pass[k].sort((a,b)=>a-b),per=k==='dof'?2:1;o[k]=+(p[p.length*.3|0]*per).toFixed(3);s+=o[k]}o.total=+s.toFixed(3);return o},
    debug:{get eye(){return eye[0]},get main(){return main},get low(){return low},get sun(){return sunRT},get refl(){return refl},get hist(){return hist},get bl(){return bl},mirrorList:()=>mList},
    dispose(){drop();if(dust){scene.remove(dust);dust.geometry.dispose();dust.material.dispose()}for(const t of[...eye,sunRT])t?.dispose();for(const m of[...mats,...cheap.values()])m.dispose();tri.dispose()}};
  return api}
