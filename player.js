// player.js: how it feels to walk, look, sit and hold a cup. No three.js needed; everything is in plan metres (x right, y forward, z up) and radians.
//
//   const P = new Player(level, {calm})            calm = prefers-reduced-motion: no bob, sway, lean or breathing
//   P.input.f / .r (-1..1), .run, .turn (-1..1)    set every frame
//   P.look(dx, dy, gain)                           raw mouse pixels, applied at once: no smoothing, no lag
//   P.update(dt)                                   moves the body and fires the events below
//   P.view                                         {x,y,z,yaw,pitch,roll}: put this on the camera
//   P.sit(seat) / P.stand()                        P.seat is set while sitting (also while on the way down)
//   P.on.step(foot, speed, soft)  P.on.sit()  P.on.seated()  P.on.stand()  P.on.stood()
//   const C = new HeldCup({calm}); C.update(dt,P); C.pos [x,y,z] in camera space, C.rot [x,y,z] on top of an upright cup, C.liquid [x,z] tilt of the surface
//   C.sip(cb) starts a sip (2.6 s), cb.lips() when the cup reaches the mouth, cb.done() when it is back down; C.sipping
const clamp=(v,a,b)=>v<a?a:v>b?b:v,sm=t=>{t=clamp(t,0,1);return t*t*(3-2*t)},jerk=t=>{t=clamp(t,0,1);return t*t*t*(t*(6*t-15)+10)},TAU=Math.PI*2;
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

/** circle of radius r at (px,py) pushed out of every collider; skip(kind,index) leaves one out */
export function push(L,px,py,r,skip){
  for(let n=0;n<3;n++){let k=0;
    for(const[x,y,q]of L.circles){if(skip?.('c',k++))continue;const dx=px-x,dy=py-y,d=Math.hypot(dx,dy),m=q+r;if(d<m&&d>1e-6){px=x+dx/d*m;py=y+dy/d*m}}
    k=0;for(const[x,y,hx,hy,a]of L.boxes){if(skip?.('b',k++))continue;const c=Math.cos(a),s=Math.sin(a),dx=px-x,dy=py-y;let u=dx*c+dy*s,v=-dx*s+dy*c;const cu=clamp(u,-hx,hx),cw=clamp(v,-hy,hy),ex=u-cu,ey=v-cw,d=Math.hypot(ex,ey);
      if(d<r){if(d>1e-6){u=cu+ex/d*r;v=cw+ey/d*r}else if(hx-Math.abs(u)<hy-Math.abs(v))u=(u<0?-1:1)*(hx+r);else v=(v<0?-1:1)*(hy+r);px=x+u*c-v*s;py=y+u*s+v*c}}
    for(const[ax,ay,bx,by]of L.walls){const dx=bx-ax,dy=by-ay,t=clamp(((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy),0,1),ex=px-ax-dx*t,ey=py-ay-dy*t,d=Math.hypot(ex,ey),m=r+.05;if(d<m&&d>1e-6){px=ax+dx*t+ex/d*m;py=ay+dy*t+ey/d*m}}}
  return[px,py]}

/** way from (x,y) to a seat [sx,sy,face,eye,out]: around the furniture, then in from a free side. Returns {pts,len,entry} or null */
export function seatPath(L,x,y,s){
  const[sx,sy,face,,out]=s,own=new Set();L.circles.forEach(([a,b,q],i)=>{if(Math.hypot(a-sx,b-sy)<Math.max(q,.12))own.add('c'+i)});L.boxes.forEach(([a,b,hx,hy,r],i)=>{const c=Math.cos(r),n=Math.sin(r),dx=sx-a,dy=sy-b;if(Math.abs(dx*c+dy*n)<hx+.02&&Math.abs(-dx*n+dy*c)<hy+.02)own.add('b'+i)});
  const skip=(k,i)=>own.has(k+i);let best=null;
  for(const o of[out,out*.8,out*1.2])for(const d of[180,150,-150,120,-120,90,-90,65,-65,50,-50,38,-38,0]){const a=face+d*Math.PI/180,ax=sx+Math.cos(a)*o,ay=sy+Math.sin(a)*o,[qx,qy]=push(L,ax,ay,.2);if(Math.hypot(qx-ax,qy-ay)>.04)continue;
    // the last stretch must be clear of everything but the seat itself
    let clear=0;for(let i=1;i<8;i++){const t=i/8,px=ax+(sx-ax)*t,py=ay+(sy-ay)*t,[gx,gy]=push(L,px,py,.10,skip);clear=Math.max(clear,Math.hypot(gx-px,gy-py))}if(clear>.05)continue;
    // straight walk to that spot: how much is in the way
    let hit=0;const D=Math.hypot(ax-x,ay-y),n=Math.max(2,Math.ceil(D/.08));for(let i=1;i<n;i++){const t=i/n,px=x+(ax-x)*t,py=y+(ay-y)*t,[gx,gy]=push(L,px,py,.18);hit+=Math.hypot(gx-px,gy-py)}const cost=D+hit*2.5+(Math.abs(d)<60?.15:0);if(!best||cost<best.cost)best={cost,ax,ay}}
  if(!best)best={ax:x,ay:y};
  // walk the free part with collisions on, so the path bends around corners
  const pts=[[x,y]];let px=x,py=y;for(let i=0;i<80;i++){const dx=best.ax-px,dy=best.ay-py,d=Math.hypot(dx,dy);if(d<.05)break;const st=Math.min(d,.06),[gx,gy]=push(L,px+dx/d*st,py+dy/d*st,.19);if(Math.hypot(gx-px,gy-py)<.008)break;px=gx;py=gy;pts.push([px,py])}
  const entry=pts.length-1,m=10,[ex,ey]=pts[entry];for(let i=1;i<=m;i++)pts.push([ex+(sx-ex)*i/m,ey+(sy-ey)*i/m]);
  for(let k=0;k<4;k++)for(let i=1;i<pts.length-1;i++){const a=pts[i-1],b=pts[i],c=pts[i+1];const nx=(a[0]+2*b[0]+c[0])/4,ny=(a[1]+2*b[1]+c[1])/4,r=i<=entry?.17:.10,[gx,gy]=push(L,nx,ny,r,skip);b[0]=gx;b[1]=gy}
  const acc=[0];for(let i=1;i<pts.length;i++)acc.push(acc[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
  return{pts,acc,len:acc[acc.length-1],entry:acc[entry]}}
const along=(p,d)=>{const{pts,acc}=p;let i=1;while(i<acc.length-1&&acc[i]<d)i++;const t=clamp((d-acc[i-1])/Math.max(1e-6,acc[i]-acc[i-1]),0,1),a=pts[i-1],b=pts[i];return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]};

export class Player{
  constructor(level,{calm=false,walk=1.65,run=2.95,eye=1.64}={}){Object.assign(this,{L:level,calm,walkV:walk,runV:run,stand0:eye,x:0,y:0,yaw:0,pitch:-.02,vx:0,vy:0,phase:0,seat:null,busy:null,on:{},zoom:1,speed:0,yawRate:0,pitchRate:0,ax:0,ay:0});
    this.input={f:0,r:0,run:false,turn:0};this.view={x:0,y:0,z:eye,yaw:0,pitch:0,roll:0};this.h=eye;this.amp=0;this.lean=0;this.t=0;this.py=this.yaw;this.pp=this.pitch;this.nod=0;this.dip=0;this.dipV=0}
  place(x,y,yaw,pitch=-.02){Object.assign(this,{x,y,yaw,pitch,vx:0,vy:0,py:yaw,pp:pitch})}
  look(dx,dy,k=.0021){if(Math.abs(dx)>400||Math.abs(dy)>400)return; // some browsers send one wild jump when the pointer is locked
    k*=this.zoom<1?.35+.65*this.zoom:1;this.yaw-=dx*k;this.pitch=clamp(this.pitch-dy*k,-1.45,1.45)}
  foot(speed,soft=0){this.side=!this.side;this.on.step?.(this.side?1:0,speed,soft);if(!this.calm&&!soft)this.dipV-=.028*Math.min(1.5,speed/1.65)}
  sit(s){if(this.busy||this.seat===s)return;const p=seatPath(this.L,this.x,this.y,s);this.seat=s;this.path=p;this.vx=this.vy=0;
    // turning always takes the short way; what the mouse adds meanwhile is kept
    this.busy={t:0,T:clamp(p.entry/1.1+1.15,1.3,2.8),dir:1,h0:this.h,h1:s[3],turn:wrap(s[2]-this.yaw),tilt:-.10-this.pitch,k:0,d:0};this.on.sit?.()}
  rise(){if(!this.seat||this.busy)return;const p=this.path;this.busy={t:0,T:1.2,dir:-1,h0:this.h,h1:this.stand0,turn:0,tilt:0,k:0,d:0};this.on.stand?.()}
  update(dt){this.t+=dt;const I=this.input;if(this.busy)this.#seatMove(dt);else if(this.seat){if(Math.hypot(I.f,I.r)>.3)this.rise();this.#still(dt)}else this.#walk(dt);
    this.yawRate+=(wrap(this.yaw-this.py)/Math.max(dt,1e-4)-this.yawRate)*(1-Math.exp(-dt*22));this.pitchRate+=((this.pitch-this.pp)/Math.max(dt,1e-4)-this.pitchRate)*(1-Math.exp(-dt*22));this.py=this.yaw;this.pp=this.pitch;this.#eyes(dt)}
  #still(dt){this.amp*=Math.exp(-dt*8);this.speed=0;this.ax=this.ay=0}
  #walk(dt){const I=this.input;this.yaw-=I.turn*dt*1.8;let f=I.f,r=I.r;const l=Math.hypot(f,r);if(l>1){f/=l;r/=l}
    const top=(I.run?this.runV:this.walkV)*(f<-.1?.72:1)*(Math.abs(r)>.7&&Math.abs(f)<.3?.86:1),c=Math.cos(this.yaw),s=Math.sin(this.yaw),tx=(f*c+r*s)*top,ty=(f*s-r*c)*top,v0=Math.hypot(this.vx,this.vy);
    // a body needs a moment to get going, and a shorter one to stop
    const tau=l<.05?.105:this.vx*tx+this.vy*ty<0?.13:.17,k=1-Math.exp(-dt/tau),ox=this.x,oy=this.y,pvx=this.vx,pvy=this.vy;this.vx+=(tx-this.vx)*k;this.vy+=(ty-this.vy)*k;if(l<.05&&v0<.03)this.vx=this.vy=0;
    const n=Math.max(1,Math.ceil(Math.hypot(this.vx,this.vy)*dt/.05));for(let i=0;i<n;i++)[this.x,this.y]=push(this.L,this.x+this.vx*dt/n,this.y+this.vy*dt/n,.22);
    const mx=this.x-ox,my=this.y-oy,d=Math.hypot(mx,my),v=dt>0?d/dt:0;if(dt>0&&v<Math.hypot(this.vx,this.vy)-.02){const q=1-Math.exp(-dt*14);this.vx+=(mx/dt-this.vx)*q;this.vy+=(my/dt-this.vy)*q} // walls take the speed away, so the head stops nodding when you lean on one
    this.ax+=((this.vx-pvx)/Math.max(dt,1e-4)-this.ax)*(1-Math.exp(-dt*18));this.ay+=((this.vy-pvy)/Math.max(dt,1e-4)-this.ay)*(1-Math.exp(-dt*18));
    this.speed+=(v-this.speed)*(1-Math.exp(-dt*12));if(v0<.08&&v>.02&&this.amp<.05)this.phase=Math.floor(this.phase)+.42; // first step comes soon after the start
    const len=.62+.105*Math.min(3.2,Math.max(.6,v)),p0=this.phase;this.phase+=d/len;if(!this.rest&&Math.floor(this.phase)!==Math.floor(p0)){this.foot(v);this.armed=1}this.moved=(this.moved||0)+d;
    if(this.armed&&v<.22&&this.phase%1>.22){this.armed=0;this.foot(.5,1);this.rest=Math.ceil(this.phase)}if(this.rest){if(l>.05)this.rest=0;else this.phase+=(this.rest-this.phase)*(1-Math.exp(-dt*9))} // the other foot comes to rest beside the first
    const want=clamp(v/this.walkV,0,1.45);this.amp+=(want-this.amp)*(1-Math.exp(-dt*(want>this.amp?7:9)));this.h+=(this.stand0-this.h)*(1-Math.exp(-dt*6))}
  #seatMove(dt){const b=this.busy,p=this.path;b.t+=dt;const u=b.t/b.T,k=jerk(u),dk=k-b.k;b.k=k;this.yaw+=b.turn*dk;this.pitch=clamp(this.pitch+b.tilt*dk,-1.45,1.45);
    const total=b.dir>0?p.len:p.len-Math.max(0,p.entry-.02),d=total*k,go=d-b.d;b.d=d;[this.x,this.y]=along(p,b.dir>0?d:p.len-d);
    const low=b.dir>0?sm((u-(1-.72/b.T))/(.72/b.T)):sm(u/.72);this.h=b.h0+(b.h1-b.h0)*low;this.nod=(this.calm?0:1)*Math.sin(Math.PI*low)*(b.dir>0?-.085:-.11);
    const v=go/Math.max(dt,1e-4);this.speed=v;const walking=b.dir>0?d<p.entry:k>.55,p0=this.phase;if(walking){this.phase+=go/.6;if(Math.floor(this.phase)!==Math.floor(p0))this.foot(v,v<.8?1:0)}this.amp+=((walking?clamp(v/this.walkV,0,1):0)-this.amp)*(1-Math.exp(-dt*7));
    if(u>=1){this.nod=0;this.busy=null;if(b.dir>0)this.on.seated?.();else{this.seat=null;this.foot(.6,1);this.on.stood?.()}}}
  #eyes(dt){const w=this.view,a=this.calm?0:this.amp,ph=this.phase*TAU,br=this.calm?0:1;
    // lowest exactly when a foot lands (whole phase), sideways over the standing foot, tiny roll with it
    const up=a*(-.0105*Math.cos(ph)-.0016*Math.cos(2*ph)),side=a*.0085*Math.sin(ph/2),roll=a*.0026*Math.sin(ph/2);
    this.dipV+=(-this.dip*260-this.dipV*26)*dt;this.dip+=this.dipV*dt;this.dip=clamp(this.dip,-.012,.006);
    const lat=(this.vx*Math.sin(this.yaw)-this.vy*Math.cos(this.yaw)),target=this.calm?0:clamp(-this.yawRate*(.35+Math.min(1.4,this.speed))*.0032,-.013,.013)-clamp(lat*.0042,-.009,.009);this.lean+=(target-this.lean)*(1-Math.exp(-dt*5.5));
    const breathe=br*(Math.sin(this.t*1.45)*.0021+Math.sin(this.t*.61+1)*.0009)*(1-Math.min(1,a)),c=Math.cos(this.yaw),s=Math.sin(this.yaw),fwd=(this.busy?-this.nod*.55:0)+(this.calm?0:clamp((this.ax*c+this.ay*s)*-.0016,-.010,.010));
    w.x=this.x+s*side+c*fwd;w.y=this.y-c*side+s*fwd;w.z=this.h+up+this.dip+breathe;w.yaw=this.yaw;w.pitch=clamp(this.pitch+this.nod+a*.0014*Math.cos(ph+.6)+br*Math.sin(this.t*.73)*.0007+(this.sipPitch||0),-1.5,1.5);w.roll=this.lean+roll;this.up=up;this.sideX=side}
}
Player.prototype.stand=Player.prototype.rise;

export class HeldCup{
  constructor({calm=false}={}){this.calm=calm;this.o=[0,0,0];this.v=[0,0,0];this.pos=[.17,-.2,-.42];this.rot=[0,0,0];this.liquid=[0,0];this.lv=[0,0];this.s=-1;this.k=0;this.shown=0}
  get sipping(){return this.s>=0}
  sip(cb){if(this.s>=0)return false;this.s=0;this.cb=cb||{};this.l=0;return true}
  hide(){this.shown=0;this.s=-1}
  update(dt,P){dt=Math.min(dt,.04);this.shown+=(1-this.shown)*(1-Math.exp(-dt*5));const q=this.calm?.25:1;
    // the arm trails the body: turning, nodding and starting to walk leave the cup behind for a moment
    const c=Math.cos(P.yaw),s=Math.sin(P.yaw),af=P.ax*c+P.ay*s,ar=P.ax*s-P.ay*c,t=[clamp(P.yawRate*.011,-.032,.032)-clamp(ar*.0022,-.01,.01),clamp(-P.pitchRate*.010,-.022,.022)-(P.up||0)*.55,clamp(af*.0024,-.014,.014)];
    for(let i=0;i<3;i++){this.v[i]+=((t[i]*q-this.o[i])*110-this.v[i]*13.5)*dt;this.o[i]+=this.v[i]*dt}
    // close to a wall or a window the arm folds in, so the cup never goes through it
    let hit=1;const rx=c*.52+s*.17,ry=s*.52-c*.17;for(const[ax,ay,bx,by]of P.L.walls){const ex=bx-ax,ey=by-ay,q=rx*ey-ry*ex;if(Math.abs(q)<1e-9)continue;const t=((ax-P.x)*ey-(ay-P.y)*ex)/q,u=((ax-P.x)*ry-(ay-P.y)*rx)/q;if(t>0&&t<hit&&u>=0&&u<=1)hit=t}this.in=(this.in||0)+(Math.min(.29,(1-hit)*.62)-(this.in||0))*(1-Math.exp(-dt*12));
    // coffee: a pendulum of about 3 Hz, driven by the cup's own sideways push
    const dr=[(af*.018+this.v[2]*.5)*q,(-ar*.018-this.v[0]*.55-P.yawRate*.012)*q];for(let i=0;i<2;i++){this.lv[i]+=((dr[i]-this.liquid[i])*400-this.lv[i]*7)*dt;this.liquid[i]=clamp(this.liquid[i]+this.lv[i]*dt,-.12,.12)}
    let up=0,tip=0;if(this.s>=0){this.s+=dt;const u=this.s;up=jerk(u/.85)*(1-jerk((u-1.7)/.95));tip=sm((u-.72)/.42)*(1-sm((u-1.55)/.42));if(!this.l&&u>.95){this.l=1;this.cb.lips?.()}if(u>2.65){this.s=-1;this.cb.done?.()}}this.k=up;P.sipPitch=(this.calm?0:.045)*tip+(this.calm?0:-.02)*up*(1-tip);
    const w=this.shown,f=1-up*.75,ar_=Math.sin(Math.PI*up)*.02;this.pos=[(.172-this.in*.12)*(1-up)+.004*up+this.o[0]*f+ar_,-.212+.088*up-.012*tip+this.o[1]*f-(1-w)*.22-this.in*.16*(1-up),Math.min(-.15,-.43+.225*up+this.o[2]*f+this.in*(1-up))];
    this.rot=[tip*.82+up*.10-this.o[2]*1.6+this.o[1]*.8,-.55*(1-up)-.30*up-this.o[0]*2.2,-this.o[0]*2.4*f]}
}
