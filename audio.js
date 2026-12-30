// audio.js: the sound of the room. Spatial (HRTF), one big-room reverb, muffling behind walls. Nothing plays before start(), which must come from a click.
//
//   const A = createAudio({level, base:'audio/'});   A.preload()  optional, downloads the files early without making a sound
//   A.start()            inside the click handler
//   A.setMute(bool)      fades out, then stops the audio engine completely
//   A.update(dt, view)   view = Player.view {x,y,z,yaw,pitch} in plan metres
//   A.step(foot,speed,soft)  A.sit()  A.stand()  A.cup()  A.down()  A.sip()  A.stir()  A.bell()  A.door()  A.brew(seconds)
//   A.setCrowd(0..1, [[x,y,z],...])   how full the café is and where people sit and talk; with no people in view keep it near .4 and give no places
//   A.setMusic(0..1)      quiet trio from two ceiling speakers; off by default, its file is only downloaded when it is turned on
// Files: audio/manifest.json maps a sound name to one or more files (MP3: decodes in every browser). To use a real recording, replace the file or the entry.
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
export const PLACES={machine:[.19,6.84,1.25],bell:[1.06,6.79,1.0],kitchen:[-2.6,8.2,1.1],counter:[-1.2,6.4,1.0],door:[3.2,12.3,1.2],speakers:[[-1.6,3.0,3.75],[-7.0,.4,3.75]],fridge:[1.96,7.28,1.2],rug:[-7,-.3,1.75],glassX:null};
export function createAudio({level,base='audio/',context=null,places=PLACES}={}){
  let X=context,started=false,mute=false,master,comp,wet,fx,amb,man=null,raw={},buf={},pose={x:0,y:0,z:1.6,yaw:0,pitch:0},crowd=.4,talk=[],music=0,tick=0,nextLife=3,ready=null,susp=0;const bags={},live=new Set(),held=[],walls=level?.walls||[],loops={};
  const inside=walls; // every wall in the level stops sound; the arch and the open counter are gaps in that list, so sound comes through them
  const blocked=(a,b)=>{let n=0;for(const[x1,y1,x2,y2]of inside){const d1x=b[0]-a[0],d1y=b[1]-a[1],d2x=x2-x1,d2y=y2-y1,q=d1x*d2y-d1y*d2x;if(Math.abs(q)<1e-9)continue;const t=((x1-a[0])*d2y-(y1-a[1])*d2x)/q,u=((x1-a[0])*d1y-(y1-a[1])*d1x)/q;if(t>.02&&t<.98&&u>=0&&u<=1)n++}return Math.min(2,n)};
  const at=()=>X.currentTime,set=(p,v,tc=.12)=>p.setTargetAtTime(v,at(),tc),G=(v,to)=>{const g=X.createGain();g.gain.value=v;to&&g.connect(to);return g},F=(type,f,q=.7,to)=>{const b=X.createBiquadFilter();b.type=type;b.frequency.value=f;b.Q.value=q;to&&b.connect(to);return b};
  const decode=ab=>new Promise((ok,no)=>{const p=X.decodeAudioData(ab,ok,no);p?.then?.(ok,no)});
  // MP3 adds a little silence at both ends: cut it, so that steps land exactly on the beat of the walk
  function trim(b){const sr=b.sampleRate;let a=b.length,e=0;for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<d.length;i++)if(Math.abs(d[i])>.004){a=Math.min(a,i);break}for(let i=d.length-1;i>=0;i--)if(Math.abs(d[i])>.0008){e=Math.max(e,i);break}}a=Math.max(0,a-Math.round(sr*.001));if(e<=a)return b;const o=X.createBuffer(b.numberOfChannels,e-a,sr);for(let c=0;c<b.numberOfChannels;c++)o.copyToChannel(b.getChannelData(c).subarray(a,e),c);return o}
  // endless loop: the tail is blended into the head with equal power
  function loopable(b,xf=1.2){const sr=b.sampleRate,p=Math.round(sr*.06),k=Math.round(sr*Math.min(xf,b.duration*.2)),n=b.length-2*p-k,o=X.createBuffer(b.numberOfChannels,n,sr);for(let c=0;c<b.numberOfChannels;c++){const s=b.getChannelData(c),d=o.getChannelData(c);d.set(s.subarray(p,p+n));for(let i=0;i<k;i++){const t=i/k*Math.PI/2;d[i]=s[p+i]*Math.sin(t)+s[p+n+i]*Math.cos(t)}}return o}
  function impulse(t60=1.15,len=1.5){const sr=X.sampleRate,n=Math.round(sr*len),b=X.createBuffer(2,n,sr);let sd=9;const r=()=>{sd=sd*16807%2147483647;return sd/1073741823.5-1};
    for(let c=0;c<2;c++){const d=b.getChannelData(c);let l1=0,l2=0;for(let i=0;i<n;i++){const t=i/sr,w=r(),k=clamp(.62*Math.exp(-t*2.6),.06,.62);l1+=(w-l1)*k;l2+=(l1-l2)*.02;d[i]=(l1-l2)*Math.exp(-6.9*t/t60)*Math.min(1,t/.018)/Math.sqrt(k)}
      for(const[ms,g]of c?[[13,.5],[23,-.34],[37,.27],[52,.18]]:[[11,.52],[27,-.32],[33,.26],[59,.17]])d[Math.round(ms*sr/1000)]+=g*1.6}return b}
  const LAZY=new Set(['jazz']),LOOPS=new Set(['room','chatter','table','street','jazz']);
  async function load(){if(!man)man=await(await fetch(base+'manifest.json')).json();await Promise.all(Object.entries(man).filter(([k])=>!LAZY.has(k)||music>0).flatMap(e=>e[1]).map(async f=>{raw[f]??=fetch(base+f).then(r=>{if(!r.ok)throw Error(f+' '+r.status);return r.arrayBuffer()});}));}
  async function decodeAll(){await load();await Promise.all(Object.entries(man).filter(([k])=>!buf[k]&&(!LAZY.has(k)||music>0)).map(async([k,fs])=>{const L=await Promise.all(fs.map(async f=>{try{const b=await decode((await raw[f]).slice(0));return LOOPS.has(k)?loopable(b):trim(b)}catch(e){console.warn('sound',f,e);return null}}));buf[k]=L.filter(Boolean)}))}
  // never the same take twice in a row, never the same order
  function pick(k){const L=buf[k];if(!L?.length)return null;const b=bags[k]??={q:[],last:-1};if(!b.q.length){b.q=L.map((_,i)=>i);for(let i=b.q.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b.q[i],b.q[j]]=[b.q[j],b.q[i]]}if(L.length>1&&b.q[0]===b.last)b.q.push(b.q.shift())}b.last=b.q.shift();return L[b.last]}
  const panner=p=>{const n=X.createPanner();n.panningModel='HRTF';n.distanceModel='inverse';n.refDistance=1.3;n.rolloffFactor=1.05;n.maxDistance=40;if(n.positionX){n.positionX.value=p[0];n.positionY.value=p[2];n.positionZ.value=-p[1]}else n.setPosition(p[0],p[2],-p[1]);return n};
  /** one sound. pos = plan [x,y,z] or null for a sound at the player's own body */
  function play(k,{pos=null,gain=1,rate=1,when=0,offset=0,dur=0,send=.32,cut=0,pan=0,fade=.06}={}){if(!started||!X||(mute&&!context))return null;const b=pick(k);if(!b)return null;const t=at()+Math.max(0,when),s=X.createBufferSource();s.buffer=b;s.playbackRate.value=rate;const g=G(gain),lp=F('lowpass',cut||20000,.5);s.connect(g).connect(lp);let out=lp;
    if(pos){const n=blocked([pose.x,pose.y],pos);lp.frequency.value=Math.min(cut||20000,[20000,1500,700][n]);g.gain.value=gain*[1,.62,.4][n];const p=panner(pos);lp.connect(p);p.connect(fx);const w=G(send*g.gain.value/gain||0,wet);lp.connect(w)}
    else{const p=X.createStereoPanner?.();if(p){p.pan.value=pan;lp.connect(p);p.connect(fx)}else lp.connect(fx);lp.connect(G(send,wet))}
    if(dur){g.gain.setValueAtTime(g.gain.value,t);g.gain.setValueAtTime(g.gain.value,t+Math.max(0,dur-fade));g.gain.linearRampToValueAtTime(0,t+dur)}s.start(t,offset);if(dur)s.stop(t+dur+.02);live.add(s);s.onended=()=>{live.delete(s);try{s.disconnect();g.disconnect();lp.disconnect()}catch{}};return s}
  function loop(k,i,chain,offset=0){const L=buf[k];if(!L?.length)return null;const s=X.createBufferSource(),b=L[i%L.length];s.buffer=b;s.loop=true;s.connect(chain);const go=()=>s.dead||s.start(0,(offset*b.duration)%b.duration);started?go():held.push(go);return s}
  const placed=(pos,g0,send)=>{const lp=F('lowpass',18000,.5),g=G(0,lp),p=panner(pos),w=G(send,wet);lp.connect(p);lp.connect(w);p.connect(amb);return{in:g,lp,g,p,pos,g0}};
  function build(){
    comp=X.createDynamicsCompressor();comp.threshold.value=-12;comp.knee.value=10;comp.ratio.value=5;comp.attack.value=.004;comp.release.value=.18;comp.connect(X.destination);master=G(0,comp);fx=G(1,master);amb=G(1,master);
    const cv=X.createConvolver();cv.normalize=true;cv.buffer=impulse();wet=G(.9);wet.connect(cv);cv.connect(G(1.0,master));
    loops.roomG=G(0,amb);loop('room',0,loops.roomG);
    loops.streetLP=F('lowpass',420,.6,loops.streetG=G(0,amb));loop('street',0,loops.streetLP,Math.random());
    loops.bedLP=F('lowpass',2600,.4,loops.bedG=G(0,amb));loop('chatter',0,loops.bedLP,Math.random());
    loops.fridge=placed(places.fridge,.55,.05);loops.fridge.pre=F('lowpass',230,1.2,loops.fridge.in);loop('room',0,loops.fridge.pre,.4);
    // small ceiling speakers: no deep bass, no sparkle
    const hp=F('highpass',240,.7),pk=F('peaking',1800,.7),lp=F('lowpass',6200,.7);pk.gain.value=4;hp.connect(pk);pk.connect(lp);loops.sp=places.speakers.map(p=>{const e=placed(p,1,.5);lp.connect(e.in);return e});loops.jazzIn=hp;if(buf.jazz)loops.jazz=loop('jazz',0,hp,Math.random());
    set(master.gain,mute?0:.95,.5)}
  function talkers(){(loops.talk||[]).forEach(t=>{t.s.dead=1;try{t.s.stop()}catch{}t.p.disconnect();t.lp.disconnect()});loops.talk=talk.slice(0,4).map((p,i)=>{const e=placed(p,.5,.34);e.s=loop('table',i,e.in,Math.random());return e})}
  const api={
    preload:()=>load().catch(()=>{}),
    /** opens the (silent) sound device and unpacks the files while the start screen waits, so the click costs nothing */
    async prepare(){try{X??=new(globalThis.AudioContext||globalThis.webkitAudioContext)({latencyHint:'interactive'});await decodeAll();if(!loops.roomG){build();if(talk.length)talkers()}}catch(e){console.warn('audio',e)}},get ready(){return ready},get context(){return X},get running(){return started},
    start(){if(X&&started)return ready;X??=new(globalThis.AudioContext||globalThis.webkitAudioContext)({latencyHint:'interactive'});if(!context)X.resume?.();if(typeof document!=='undefined'&&!context)document.addEventListener('visibilitychange',()=>{if(document.hidden)X.suspend();else if(!mute)X.resume()});return ready=decodeAll().then(()=>new Promise(r=>setTimeout(r,120))).then(()=>{started=true;if(!loops.roomG){build();if(talk.length)talkers()}for(const f of held.splice(0))f()}).catch(e=>console.warn('audio',e))},
    setMute(m){mute=m;if(!X)return;clearTimeout(susp);if(m){if(master){master.gain.cancelScheduledValues(at());set(master.gain,0,.04)}for(const s of live)try{s.stop(at()+.2)}catch{}susp=setTimeout(()=>mute&&X.suspend(),260)}else{X.resume();if(master){master.gain.cancelScheduledValues(at());set(master.gain,.95,.15)}}},
    setCrowd(v,where){crowd=clamp(v,0,1);if(where){talk=where;if(loops.roomG&&buf.table)talkers()}},setMusic(v){music=clamp(v,0,1);if(music&&started&&!loops.jazz)decodeAll().then(()=>{loops.jazz??=loop('jazz',0,loops.jazzIn,Math.random())})},play,
    step(foot=0,speed=1.6,soft=0){const r=places.rug,rug=Math.hypot(pose.x-r[0],pose.y-r[1])<r[2],mat=pose.y>11.1&&pose.x>1.2,v=clamp(speed/1.65,.4,1.7);play(soft?'soft':'step',{gain:(soft?.26:.20+.17*v)*(rug?.5:mat?.62:1)*(.86+.28*Math.random()),rate:.93+.13*Math.random()+(foot?.015:0),pan:foot?.11:-.11,cut:rug?850:mat?1500:5200+1800*v,send:rug?.10:.26})},
    sit(){play('chair',{gain:.20,rate:.95+Math.random()*.1,when:.28,send:.3});play('sit',{gain:.42,when:.80,send:.16})},stand(){play('rise',{gain:.42,send:.16});play('chair',{gain:.13,rate:1.05,when:.35,send:.3})},
    cup:(pos=null)=>play('cup',{pos,gain:pos?.5:.2,rate:.96+Math.random()*.08}),down:(pos=null)=>play('down',{pos,gain:.32}),sip:()=>play('sip',{gain:.42,send:.05,rate:.95+Math.random()*.1}),stir:pos=>play('stir',{pos,gain:.35}),bell:()=>play('bell',{pos:places.bell,gain:.75,send:.4}),
    door(){play('door',{pos:places.door,gain:.7});api.open=2.6},
    /** a drink being made, fitted to the time the game takes for it */
    brew(sec=5.5){const p=places.machine,g=Math.min(1.7,sec*.26),e=sec*.33;play('knock',{pos:p,gain:.55,when:.05});play('grinder',{pos:p,gain:.42,when:.55,offset:.2,dur:g});play('espresso',{pos:p,gain:.55,when:.55+g+.1,offset:.0,dur:Math.max(1.6,sec-.65-g),fade:.25});play('steam',{pos:p,gain:.40,when:sec-e-.55,offset:.35,dur:e,fade:.2});play('cup',{pos:p,gain:.6,when:sec-.35})},
    update(dt,v){if(v)pose=v;if(!started||!X||(mute&&!context))return;const L=X.listener,cp=Math.cos(pose.pitch||0),fx_=Math.cos(pose.yaw)*cp,fy=Math.sin(pose.yaw)*cp,fz=Math.sin(pose.pitch||0),t=at()+.02;
      if(L.positionX){L.positionX.setTargetAtTime(pose.x,t,.02);L.positionY.setTargetAtTime(pose.z,t,.02);L.positionZ.setTargetAtTime(-pose.y,t,.02);L.forwardX.setTargetAtTime(fx_,t,.02);L.forwardY.setTargetAtTime(fz,t,.02);L.forwardZ.setTargetAtTime(-fy,t,.02);L.upX.value=0;L.upY.value=1;L.upZ.value=0}else{L.setPosition(pose.x,pose.z,-pose.y);L.setOrientation(fx_,fz,-fy,0,1,0)}
      if((tick-=dt)>0)return;tick=.16;api.open=Math.max(0,(api.open||0)-.16);const P=[pose.x,pose.y],garden=clamp((-9.6-pose.x)/1.2,0,1),back=clamp((pose.y-7.6)/1.6,0,1)*clamp((1.6-pose.x)/1.5,0,1);
      let gl=9;for(const[a,b,c,d]of walls){if(b>9.9&&d>9.9&&a<4)continue;const m=(b+d)/2;if(m>2&&a<4)continue;const dx=c-a,dy=d-b,u=clamp(((P[0]-a)*dx+(P[1]-b)*dy)/(dx*dx+dy*dy),0,1);gl=Math.min(gl,Math.hypot(P[0]-a-dx*u,P[1]-b-dy*u))}const near=clamp(1-(gl-.3)/3.2,0,1),op=Math.min(1,api.open);
      set(loops.roomG.gain,.34-.08*garden,.3);set(loops.streetG.gain,.10+.13*near+.45*op,op?.25:.4);set(loops.streetLP.frequency,300+260*near+4200*op,.25);
      set(loops.bedG.gain,crowd*.55*(1-.55*garden)*(1-.25*back),.35);set(loops.bedLP.frequency,3000-2000*garden-900*back,.35);
      const em=(e,g)=>{const n=blocked(P,e.pos);set(e.g.gain,g*[1,.6,.4][n],.2);set(e.lp.frequency,[16000,1400,700][n],.2)};em(loops.fridge,loops.fridge.g0);loops.sp.forEach(e=>em(e,.34*music));(loops.talk||[]).forEach(e=>em(e,.55*crowd));
      if((nextLife-=.16)<0){nextLife=3.5+Math.random()*8.5*(1.4-crowd);const r=Math.random(),j=()=>(Math.random()-.5)*1.6;if(r<.42)play('cup',{pos:[places.counter[0]+j(),places.counter[1]+j()*.5,1],gain:.30,rate:.94+.12*Math.random()});else if(r<.70)play('cutlery',{pos:r<.56?[places.kitchen[0]+j(),places.kitchen[1],1]:[-5.4+j(),4.9+j(),.8],gain:.24,rate:.95+.1*Math.random()});else if(r<.78)play('stir',{pos:[3.4+j(),4+j(),.8],gain:.22});else if(r<.85)play('knock',{pos:places.machine,gain:.28});else if(r<.92)play('steam',{pos:places.machine,gain:.17,dur:2+Math.random()*2.4,fade:.2});else if(r<.96)play('grinder',{pos:places.machine,gain:.17});else play('chair',{pos:[-4+j()*3,1+j(),0],gain:.25})}}};
  return api}
