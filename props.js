// Filled bottles and real glass (owner: props). Hooks in world.js: propsVS(VS), propsFS(FS), setupProps(L), propsSun(...), ...PR in the shared uniforms, defines BOTTLE and THICK.
// BOTTLE: the outer glass is the only surface that is drawn. Its outline is known (blender/props.py -> level.json btl), so the shader follows the bent view ray through the drink to the far wall,
//   the foot, the surface of the liquid or the back of the label, and takes colour away by the length of the way. Opaque, writes depth, no second pass, no copy of the picture.
//   Sun: how much of it reaches a bottle is read from the baked light of its sunny side; the shader then lets it shine through the drink.
// THICK: glass with a modelled wall (tumblers, domes, panes). At q=3 reflect.js takes over (ULTRA), so this part is only compiled without it.
import * as T from 'three';
export const PR={uBt:{value:null}};
// Drinks, tuned in the finished room. Per product of level.json btl (order of blender/props.py): light left after 60 mm (rgb), cloudiness, colour of the cloud (rgb). null = as built.
const DR=[[.5,.2,.02,1100,.46,.130,.007],[.84,.54,.12,80,.40,.180,.018],[.80,.10,.17,95,.35,.024,.045],[.6,.4,.03,1100,.53,.200,.008],[.36,.52,.14,420,.050,.115,.014],[.30,.005,.008,1,.20,.008,.011],[.66,.19,.016,1.2,.33,.090,.008],[.13,.022,.006,.5,.08,.022,.008],null,null,[.74,.055,.007,2.5,.45,.050,.007],
  [.93,.62,.16,0,.5,.3,.1],[.60,.19,.024,0,.5,.3,.1],[.31,.10,.024,0,.5,.3,.1],[.54,.030,.050,0,.5,.3,.1],[.46,.14,.036,0,.5,.3,.1],[.5,.05,.02,900,.33,.018,.008],[.3,.4,.06,700,.115,.145,.024]];
const SUN=new T.Vector3(.599,.342,.724).normalize();let D=null,Wd=0,N0=0; // same direction as in world.js
export function setupProps(L){const b=L.btl;PR.uBt.value?.dispose();PR.uBt.value=null;if(!b)return;const n=N0=b.i.length,w=Wd=Math.max(n,b.p.length,1),h=10;D=new Float32Array(w*h*4);
  b.i.forEach((o,i)=>{D.set([o[0],o[1],o[2],o[3]],i*4);D.set([o[4],o[5],o[6],o[7]],(w+i)*4)});b.p.forEach((o,i)=>o.forEach((r,j)=>D.set(r,((3+j)*w+i)*4)));
  for(let i=0;i<n;i++)D[(2*w+i)*4+3]=.90+.18*Math.abs(Math.sin(i*12.9898+b.i[i][3]*78.233)*43758.5453%1); // no two bottles are filled alike
  if(b.p.length===DR.length)DR.forEach((r,i)=>{if(!r)return;const o=(5*w+i)*4,q=(6*w+i)*4;for(let k=0;k<3;k++){D[o+k]=-Math.log(r[k])/.060;D[q+k]=r[4+k]}D[o+3]=r[3]});
  const t=new T.DataTexture(D,w,h,T.RGBAFormat,T.FloatType);t.needsUpdate=true;PR.uBt.value=t}
export function propsSun(p,nr,uv,lt,maxLit){if(!D||!lt)return;const a=new Float32Array(N0*4),A=new Float32Array(N0*2); // sun on the lower and the upper half of each bottle, 0..1
  for(let i=0;i<uv.length/2;i++){const id=Math.round(uv[i*2]);if(id<0||id>=N0)continue;{const h=lt[i*4+1]/255;A[id*2]+=Math.min(h*h*maxLit,1.3);A[id*2+1]++}const f=(nr[i*4]*SUN.x+nr[i*4+1]*SUN.y+nr[i*4+2]*SUN.z)/127;if(f<.35)continue;const h=lt[i*4+1]/255,l=h*h*maxLit,o=((3+0)*Wd+D[(Wd+id)*4]);
    const k=p[i*3+1]-D[id*4+2]>D[o*4+2]*.8?2:0;a[id*4+k]+=Math.min(1,Math.max(0,(l-.7)/(1.4*f+.2)))*f;a[id*4+k+1]+=f}
  for(let i=0;i<N0;i++){const s=a[i*4+1]?a[i*4]/a[i*4+1]:0,u=a[i*4+3]?a[i*4+2]/a[i*4+3]:s;D[(2*Wd+i)*4]=a[i*4+1]?s:u;D[(2*Wd+i)*4+1]=u;D[(2*Wd+i)*4+2]=A[i*2]/Math.max(A[i*2+1],1)}
  PR.uBt.value.needsUpdate=true}
const V_=['vA','vB','vC','p0','p1','p2','p3','p4','p5','p6'],DECL=V_.map(n=>`flat varying vec4 ${n};`).join('');
export const propsVS=s=>`#ifdef BOTTLE
uniform highp sampler2D uBt;${DECL}
#endif
`+s.replace('gl_Position=',`
#ifdef BOTTLE
  {int id=int(uv.x+.5);vA=texelFetch(uBt,ivec2(id,0),0);vB=texelFetch(uBt,ivec2(id,1),0);vC=texelFetch(uBt,ivec2(id,2),0);int q=int(vB.x+.5);${V_.slice(3).map((n,i)=>`${n}=texelFetch(uBt,ivec2(q,${i+3}),0);`).join('')}}
#endif
  gl_Position=`);
const PRE=`
  vec3 E=cameraPosition-vP,V=normalize(E),N=normalize(vN);
  vec3 w=vec3(1e-4,0.,0.);ivec2 id=uZ.xx;for(int i=uZ.x;i<uZ.y;i++){vec3 d=(vP-uPp[i])*vec3(1.,.5,1.);float k=1./(dot(d,d)+.6);if(k>w.x){w=vec3(k,w.xy);id=ivec2(i,id.x);}else if(k>w.y){w=vec3(w.x,k,w.y);id.y=i;}else if(k>w.z)w.z=k;}
  float w0=w.x-w.z+1e-5,w1=max(w.y-w.z,0.);w1/=w0+w1;w0=1.-w1;vec4 sh=uPs[id.x]*w0+uPs[id.y]*w1;
#ifdef VL
  vec3 B=vL*uL;
#else
  vec3 B=vec3(sh.x+dot(sh.yzw,N));
#endif
  float lu=dot(B,vec3(.3,.59,.11)),sm=smoothstep(.8,1.55,lu),am=max(sh.x+dot(sh.yzw,N),.05),occ=clamp(lu/am,0.,1.);vec3 Bt=mix(vec3(1.),B/max(lu,.02),.6);
  vec3 gx=dFdx(vN),gy=dFdy(vN);float va=min(.35*(dot(gx,gx)+dot(gy,gy)),.2),px=length(dFdx(vP))+length(dFdy(vP));`;
const HELP=`
#ifndef BEHIND_OVERRIDE
vec3 behind(vec3 P,vec3 d,float r,ivec2 id){return uOn>0.?probe(id.x,d,r):vec3(uPs[id.x].x);} // what is seen along a bent ray: here the room's probe
#endif
`;
const BOT=`
vec3 toP(vec3 v){return vec3(v.x,-v.z,v.y);} // world -> plan axes, z up
vec3 toW(vec3 v){return vec3(v.x,v.z,-v.y);}
float wallR(float z){float t=clamp((z-p0.z)/(p0.w-p0.z),0.,1.);t=pow(t,p1.z);return mix(p0.x,p0.y,t*t*(3.-2.*t));}
float farT(vec2 p,vec2 d,float r){float a=max(dot(d,d),1e-6),b=dot(p,d),c=dot(p,p)-r*r;return(-b+sqrt(max(b*b-a*c,0.)))/a;}
void main(){`+PRE+`
  vec3 n=toP(N),d0=toP(-V),p=toP(vP)-vA.xyz,L=toP(sunW);float lev=p1.y+vB.y,hb=p1.x,z=p.z,rl=max(length(p.xy),1e-4),nv=clamp(dot(N,V),.02,1.);
  float clr=smoothstep(3.,.4,p2.x+p2.y+p2.z)*step(p2.w,5.),phi=atan(p.y,p.x)-vA.w+1.5707963;phi-=6.2831853*floor(phi/6.2831853+.5); // 0 = middle of the label
  vec3 alb=p3.rgb,sg=p2.rgb,SC=vec3(11.,9.1,6.8);float sc=p2.w,sun=mix(vC.x,vC.y,smoothstep(p4.y-.02,p4.y+.01,z));
  // cold bottles: a breath of mist and fine drops, more towards the foot
  float mist=vB.w;if(mist>0.){vec4 q=texture2D(tM,vec2(phi*.030,z)*9.),q2=texture2D(tM,vec2(phi*.030,z)*2.3+.4);float dr=smoothstep(.50,.72,q.a)*.5+.5*q2.a;mist*=(.35+.65*dr)*smoothstep(p1.w,.02,z);}
  float ro=sqrt(sqrt(min(pow(.05+.09*mist,4.)+va,1.))),aa=smoothstep(.0002,.0012,px),blur=.07+.10*aa+.12*mist;
  float F=.04+.96*pow(1.-nv,5.);
  vec3 col;vec3 Bs=B*mix(1.,(vC.z+.02)/(lu+.02),.72),lit=Bs*.62+Bt*(sh.x*.38)*mix(.45,1.,clamp(vC.z/max(sh.x,.05),0.,1.)); // the drink spreads the light, so most of it is the mean of the whole bottle // light inside the drink: from this side and from all around
  float far_=clamp(vB.z*1.18,0.,1.);lit/=1.+.30*far_*dot(lit,vec3(.3,.59,.11));vec3 nb=sc>5.?mix(p5.rgb,alb,.75)*Bt*sh.x*.25*mix(.4,1.,occ):mix(alb,exp(-sg*.028),.65)*(sh.x*.36+.05)*mix(.55,1.,occ); // clear drinks: daylight from the windows behind comes through the bottles further back
   // in a full shelf the next bottle stands behind
  if(n.z>.7&&z>hb+.01){ // surface of the drink, seen through the neck
    float f=.02+.98*pow(1.-clamp(-d0.z,0.,1.),5.);vec3 d=refract(d0,n,.746);float dp=min((lev-hb)/max(-d.z,.1),farT(p.xy,d.xy,p0.x)),e=smoothstep(.0035,.0,wallR(z)-rl-.0004);
    col=alb*lit*(1.-exp(-sc*dp))+vec3(.42,.40,.37)*Bt*sh.x*mix(.4,1.,occ)*exp(-(sg+sc*.35)*dp);col+=SC*.10*sun*exp(-sg*.02)*(sc>5.?alb:vec3(.6));
    col=mix(col,behind(vP,toW(reflect(d0,n)),.10,id),clamp(f+e*.12,0.,1.));gl_FragColor=vec4(col,1.);return;
  }
  if(z<=hb){ // the foot: solid glass, bends hard, picks up the drink above
    vec3 d=refract(d0,n,.66);float t=farT(p.xy,d.xy,rl);vec3 e=p+d*t,ne=vec3(normalize(e.xy),0.),x=refract(d,-ne,1.5);if(dot(x,x)<.1)x=reflect(d,-ne);
    col=behind(vP,toW(x),blur,id)*vec3(.78,.80,.75)*(d.z<-.25?.35:.75);vec3 up=exp(-sg*.045);col=mix(col,(sc>5.?alb*.8:up*.6)*lit,.68*smoothstep(0.,hb,z));col=mix(col,nb*.6,vB.z*.5);
    col+=SC*sun*up*vec3(.8,.9,.85)*pow(max(dot(x,L),0.),18.)*.5;
  }else if(z<lev){ // drink
    vec3 d=refract(d0,n,.746);float R=p0.x,t=farT(p.xy,d.xy,R);vec3 e=p+d*t;float re=wallR(e.z);if(re<R-.0005){t=farT(p.xy,d.xy,max(re,rl*.96));e=p+d*t;}
    float t0=1e3;bool fl=false;if(d.z<0.){t0=(hb-z)/d.z;fl=t0<t;}
    if(d.z>0.&&(lev-z)/d.z<t)e.z=2.*lev-e.z; // the surface seen from below is a mirror
    if(fl){t=t0;e=p+d*t;}
    vec3 bg,x=d;float la=atan(e.y,e.x)-vA.w+1.5707963,in1=0.;la-=6.2831853*floor(la/6.2831853+.5);vec3 ne=vec3(normalize(e.xy),0.);
    if(fl)bg=vec3(.42,.40,.37)*Bt*sh.x*mix(.25,.8,occ)*(1.+1.1*clr);
    else{x=refract(d,-ne,1.34);float tir=step(dot(x,x),.1);if(tir>.5)x=reflect(d,-ne);bg=behind(vP,toW(x),blur+.05,id)*mix(1.,.8,tir);
      bg+=SC*sun*(pow(max(dot(x,L),0.),90.)*2.2+pow(max(dot(x,L),0.),9.)*.16); // the sun itself, through the bottle
      bg=mix(bg,nb*(sc>5.?1.:.70+.95*smoothstep(-.35,1.,dot(normalize(x.xy+1e-5),normalize(L.xy)))),vB.z*(.55+.35*smoothstep(.0,.6,abs(d0.y)))*(1.-.8*clr)); // clear water: the bottle behind is clear too
      bg=mix(bg,mix(vec3(dot(bg,vec3(.3,.59,.11))),bg,.6)*vec3(.95,1.02,1.03)*(1.15+.95*smoothstep(-.2,.9,dot(normalize(x.xy+1e-5),normalize(L.xy)))),clr); // clear water gathers the light of the windows like a lens
      in1=smoothstep(.0,.0012,e.z-p4.x)*smoothstep(.0,.0012,p4.y-e.z)*smoothstep(.0,.04,p4.z-abs(la)); // the back of the label, lit through the paper
      vec3 go=toW(ne);float ao=max(sh.x+dot(sh.yzw,go),.03);bg=mix(bg,vec3(.80,.78,.72)*(Bt*(ao*.34*mix(.35,1.,occ)+lu*.18)+vec3(3.4,2.7,1.9)*sun*max(dot(ne,L),0.)*.30),in1);}
    if(p3.w>0.){float h=abs(p.x*d.y-p.y*d.x)/max(length(d.xy),1e-4),k=smoothstep(p3.w+.0004,p3.w-.0004,h),tt=-dot(p.xy,d.xy)/max(dot(d.xy,d.xy),1e-4);if(tt<t)bg=mix(bg,vec3(.42)*lit*exp(sg*(t-tt)*.8),k*.45);} // tube of the pump
    vec3 tr=exp(-(sg*(.35+1.*smoothstep(.62,1.,t/(2.*R)))+sc*.35)*t);float ds=1.-exp(-sc*t);
    float bo=vC.w*mix(1.22,.50,smoothstep(.70,1.,t/(2.*R)))*mix(.78,1.08,smoothstep(hb,lev,z));
    col=bg*tr+alb*lit*ds*bo; // the longer the way through the drink, the deeper its colour: dark in the middle and at the foot, light along the edges
    // sunlight that enters on the far side, colours itself on the way and is scattered towards the eye
    if(sun>.01){vec3 m=p+d*min(t*.45,min(.6/max(sc,1.),.03)),es;float ts=farT(m.xy,L.xy,R);es=m+L*ts;float ls=atan(es.y,es.x)-vA.w+1.5707963;ls-=6.2831853*floor(ls/6.2831853+.5);
      float free=1.-.85*smoothstep(-.004,.004,es.z-p4.x)*smoothstep(-.004,.004,p4.y-es.z)*smoothstep(-.06,.06,p4.z-abs(ls)),ct=max(dot(d,L),0.),ph=.10+.9*pow(ct,4.);
      col+=vec3(3.4,2.75,1.95)*sun*free*exp(-(sg+min(sc,60.)*.35)*ts)*(1.-exp(-(sc+.7)*t))*ph*mix(sqrt(max(alb,0.)),alb*1.25,min(sc/30.,1.))*1.6;}
    float men=smoothstep(.0022,.0,abs(z-lev));col=mix(col,col*.55+behind(vP,toW(reflect(d0,n)),.3,id)*.30,men*.6); // the drink climbs the glass a little: a dark line with a bright one
  }else{ // empty neck: two walls of glass, the drink's surface below
    float bh=abs(p.x*d0.y-p.y*d0.x)/max(length(d0.xy),1e-3)/rl,k=1.-p4.w/rl,fw=max(fwidth(bh),.02),band=smoothstep(k-fw,k+fw,bh);
    float t=farT(p.xy,d0.xy,rl),tl=d0.z<-.001?(lev-z)/d0.z:1e3;vec3 bg;
    if(tl<t){vec3 s=p+d0*tl;float f=.02+.98*pow(1.-clamp(-d0.z,0.,1.),5.);vec3 d=refract(d0,vec3(0.,0.,1.),.746);float dp=min((lev-hb)/max(-d.z,.1),farT(s.xy,d.xy,p0.x));
      bg=mix(alb*lit*(1.-exp(-sc*dp))+vec3(.5)*Bt*sh.x*.5*occ*exp(-(sg+sc*.35)*dp),behind(vP,toW(reflect(d0,vec3(0.,0.,1.))),.12,id),f);bg+=lit*.25*exp(-sg*.004)*smoothstep(.84,.97,length(s.xy)/(rl-p4.w))+vec3(3.4,2.75,1.95)*sun*.22*exp(-sg*.012)*(sc>5.?alb:vec3(.5));}
    else{vec3 e=p+d0*t,ne=vec3(normalize(e.xy),0.);bg=mix(behind(vP,toW(d0),blur,id),nb,vB.z*.75);bg+=behind(vP,toW(reflect(d0,-ne)),.12,id)*(.05+.9*pow(1.-abs(dot(d0,ne)),5.));}
    vec3 q=reflect(refract(d0,n,.66),n);col=mix(bg*p6.rgb*.90,behind(vP,toW(q),.16,id)*vec3(.50,.58,.55)+SC*sun*.10*pow(max(dot(q,L),0.),6.),band*.85);F=min(F*1.8,1.);
  }
  vec3 R=reflect(-V,N),en=uOn>0.?probe2(id,w1,R,ro):vec3(sh.x);float so=clamp(pow(nv+occ,exp2(-4.))-1.+occ,0.,1.);
  en*=smoothstep(.12,1.5,max(en.r,en.g))*mix(1.1,.8,vB.z); // clear window shapes instead of an even veil: other bottles and the case hide much of the room
  col=col*(1.-F)+en*F*mix(1.,so,.7);
  col=mix(col,min(B,vec3(sh.x*1.2))*.55+.02,mist*.045);
  float a=max(ro*ro,.012);vec3 sl=SC*.04*sm*ggx(N,V,sunW,a);sl/=1.+max(sl.r,sl.g)*.18;col+=sl;
  gl_FragColor=vec4(col,1.);
}`;
const THK=`
void main(){`+PRE+`
  bool bk=!gl_FrontFacing;if(bk){N=-N;gx=-gx;gy=-gy;}float nv=clamp(dot(N,V),.02,1.),cv=sqrt((dot(gx,gx)+dot(gy,gy))/max(dot(dFdx(vP),dFdx(vP))+dot(dFdy(vP),dFdy(vP)),1e-10));
  float so=clamp(vU.y,0.,1.),wl=float(THICK),s=sqrt(max(1.-nv*nv,0.)),k=1.-min(wl*cv,1.),fw=clamp(fwidth(s),.004,.3),band=max(smoothstep(k-fw,k+fw,s)*step(3.,cv),so); // rays that never reach the hollow stay in the glass and light it up
  float ro=sqrt(sqrt(min(.0000063+va,1.))),coat=wl>.0045&&wl<.0055?.26:1.,F=.04*coat+(1.-.04*coat)*pow(1.-nv,5.),F2=2.*F/(1.+F); // 5 mm = the coated panes of the cooler
  vec3 R=reflect(-V,N),en=uOn>0.?probe2(id,w1,R,ro):vec3(sh.x);en*=1.+uGl.x*smoothstep(1.2,4.5,max(en.r,en.g))*.6;if(coat<1.)en*=mix(.35,1.,smoothstep(.6,3.5,max(en.r,en.g)));
  float dm=wl>.0035&&wl<.0045?1.:0.,far=dm*smoothstep(1.5,5.,length(E));en*=1.+dm*(1.6+2.2*far)*smoothstep(.45,1.6,max(en.r,en.g)); // 4 mm = cake domes: windows and lamps draw clear lights on the curve
  vec3 d=refract(-V,N,.66),q=so>.5?refract(d,-reflect(-N,vec3(0.,1.,0.)),1.):reflect(d,N);vec3 bn=behind(vP,normalize(mix(q,-V,so*.45)),.14,id)*uC*mix(.62,.72,so);bn=mix(bn,vec3(dot(bn,vec3(.3,.59,.11)))*vec3(.94,1.,.98),.62*so);
  float ab=(1.-exp(-(.008+.105*pow(1.-nv,2.5)+uK.y*.25)/max(nv,.22)))*(1.-F2); // same loss as the plain glass of world.js
  float a=max(ro*ro,.012);vec3 sl=vec3(11.,9.1,6.8)*.04*sm*ggx(N,V,sunW,a);sl/=1.+max(sl.r,sl.g)*.18;
  float ma=texture2D(tM,vP.xz*1.3+vP.y*1.1).a*uF.x;
  vec3 c=en*F2+sl+B*ma*.05;float al=clamp(F2+ab+ma*.05,0.,1.);c+=uC*B*ab*.35;
  float rim=dm*max(band,.8*smoothstep(.80,.985,s))*(.35+.65*far)*(1.-.6*so);c+=vec3(.86,.92,.90)*Bt*(sh.x*.55+.10)*rim;al=max(al,.45*rim); // the thick edge catches the light of the whole room
  float bd=band*mix(.72,.86,so);c=c*(1.-bd*.5)+bn*bd*(1.+.5*dm);al=max(al,bd);
  gl_FragColor=vec4(c,clamp(al,0.,1.));
}`;
export const propsFS=s=>{const i=s.indexOf('void main(){'),f=t=>t.replaceAll('PI_','3.14159265');return`#ifdef BOTTLE
${DECL}
#endif
`+s.slice(0,i)+HELP+`
#ifdef BOTTLE
`+f(BOT)+`
#elif defined(THICK)&&!defined(ULTRA)
`+f(THK)+`
#else
`+s.slice(i)+`
#endif
`};
