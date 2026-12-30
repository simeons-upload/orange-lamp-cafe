// Direct sun and the light in the air. Everything that bounces is baked (blender/bake.py); the sun itself is drawn here, so its edges are sharp and every bump catches it.
//   const Lt=createLight(R,W,L,tex,{quality})   once, after world.js build() and BEFORE probes(), so reflections contain the sun
//   Lt.dress(material)      people, hands, held cup, any MeshStandard/PhysicalMaterial: gets the room's light at its own place + the sun with shadows. Call once, before its first frame
//   Lt.addCaster(object3D)  this object (skinned too) throws a moving shadow in the sun. Lt.removeCaster(object3D)
//   Lt.update(scene)        once per frame, before the picture is drawn. Draws moving shadows only when there are casters
//   Lt.setQuality(q)        samples per pixel. The map size is chosen once from the first quality
//   Lt.at(x,y,z)            [r,g,b] average light at a point (three's axes), for anything on the CPU side: steam, dust, exposure
// For your own shader: add GLSL (needs vec3 positions in three's world axes), spread LU into the uniforms, then
//   vec3 e=airLight(P,N);                       light that arrives at a surface at P facing N, already divided by pi: colour * e is the answer
//   float s=sunShade(P,G,gl_FragCoord.xy);      0 shade .. 1 sun, soft edge that widens with distance. G = the smooth normal
//   s*=sunFace(P);                              for closed solid things (not leaves)
//   colour*sunC*max(dot(N,sunW),0.)*s           sun on a matt surface;   specular: sunC*pi*brdf*max(dot(N,sunW),0.)*s
import * as T from 'three';
const v=x=>({value:x});
export const LU={sunW:v(new T.Vector3(.599,.342,.724).normalize()),sunC:v(new T.Vector3(4.77,3.82,2.77)),sunT:v(null),sunR:v(null),sunM:v(new T.Matrix4()),sunK:v(new T.Vector4()),sunS:v(new T.Vector4(.0052,0,8,0)),sunQ:v(new T.Vector4(5,4,1,0)),dynT:v(null),airA:v(null),airG:v(null),airLo:v(new T.Vector3()),airSt:v(new T.Vector4(1,1,1,1)),frame:v(0),amb:v(1)};
// sunK: one texel in metres, depth range in metres, tiles across, tiles down.   sunS: tangent of the sun's radius, moving shadows on/off, samples, map width in texels
// textureGrad, not textureLod: on Direct3D the latter becomes a gradient instruction, and then no pixel can skip the filter
export const GLSL=`uniform vec3 sunW,sunC;uniform float amb;uniform highp sampler2DShadow sunT,dynT;uniform highp sampler2D sunR;uniform mat4 sunM;uniform vec4 sunK,sunS,sunQ;uniform highp sampler3D airA,airG;uniform vec3 airLo;uniform vec4 airSt;
// 0 where the real face looks away from the sun: thin shells with bent normals must not catch sun from behind (not for leaves)
float sunFace(vec3 p){vec3 g=cross(dFdx(p),dFdy(p));return smoothstep(-.22,-.04,dot(g,sunW)*sign(dot(g,cameraPosition-p))*inversesqrt(max(dot(g,g),1e-20)));}
float sunShade(vec3 p,vec3 G,vec2 fc){
  if(dot(G,sunW)<-.12)return 0.;
  vec3 h=(sunM*vec4(p+G*sunK.x*1.1,1.)).xyz;if(any(lessThan(h.xy,vec2(.002)))||any(greaterThan(h.xy,vec2(.998))))return 1.;
  vec4 t=texelFetch(sunR,ivec2(h.xy*sunK.zw),0);float z=h.z-.0012/sunK.y,s=1.;
  if(z>t.r){ // something may stand between here and the sun
    if(z>t.g)return 0.;
    // how far away is it? the shadow edge widens with that distance
    float b=0.,n=0.,an=6.2832*fract(52.9829189*fract(dot(fc+5.588238*frame,vec2(.06711056,.00583715))));vec2 cs=vec2(cos(an),sin(an));mat2 rot=mat2(cs,-cs.y,cs.x);
    if(sunQ.x>0.)for(int i=0;i<5;i++){float a=float(i)*1.5708;vec2 o=i==4?vec2(0.):rot*vec2(cos(a),sin(a))*1.4;vec2 k=texelFetch(sunR,ivec2(h.xy*sunK.zw+o),0).ba,w=step(k,vec2(z-.010/sunK.y));b+=dot(k,w);n+=w.x+w.y;}
    float d=n>0.?(z-b/n)*sunK.y:sunQ.x>0.?0.:min((z-t.r)*sunK.y,2.5),r=clamp(d*sunS.x,sunK.x*1.25,1.8*sunK.x*sunS.w/sunK.z);
    // lean the comparison with the surface, so flat ground never shades itself
    vec3 X=vec3(sunM[0].x,sunM[1].x,sunM[2].x),Y=vec3(sunM[0].y,sunM[1].y,sunM[2].y),Z=vec3(sunM[0].z,sunM[1].z,sunM[2].z);vec2 sc=vec2(length(X),length(Y));float iz=length(Z);
    vec2 gr=-vec2(dot(G,X)/sc.x,dot(G,Y)/sc.y)/min(dot(G,Z)/iz,-.10)*iz;float c=0.;int N=int(sunS.z);
    for(int i=0;i<N;i++){float a=float(i)*2.39996;vec2 o=rot*vec2(cos(a),sin(a))*sqrt((float(i)+.5)/sunS.z)*r;c+=textureGrad(sunT,vec3(h.xy+o*sc,z+clamp(dot(o,gr),-.15/sunK.y,.15/sunK.y)),vec2(0.),vec2(0.));}
    s=c/sunS.z;}
  if(sunS.y>0.&&s>0.){vec2 e=1./vec2(textureSize(dynT,0));if(sunQ.y>1.){float c=0.;for(int i=0;i<4;i++)c+=textureGrad(dynT,vec3(h.xy+(vec2(i&1,i>>1)*1.6-.8)*e,z-.01/sunK.y),vec2(0.),vec2(0.));s*=c*.25;}else s*=textureGrad(dynT,vec3(h.xy,z-.01/sunK.y),vec2(0.),vec2(0.));}
  return s*smoothstep(-.12,.06,dot(G,sunW));}
vec3 airLight(vec3 p,vec3 n){vec3 c=((vec3(p.x,-p.z,p.y)-airLo)/airSt.xyz+.5)/vec3(textureSize(airA,0));vec3 a=textureLod(airA,c,0.).rgb,g=(textureLod(airG,c,0.).rgb*255.-128.)*(1.5/127.);return a*a*airSt.w*amb*max(1.+dot(g,n),.05);}
`;
const depthTex=(a,b)=>{const d=new T.DepthTexture(a,b,T.UnsignedShortType);d.compareFunction=T.LessEqualCompare;d.minFilter=d.magFilter=T.LinearFilter;if(a===1)d.needsUpdate=true;return d};
export function createLight(R,W,L,tex,{quality=2}={}){
  const gl=R.getContext(),G=W.groups,V=()=>new T.Vector3();
  LU.amb.value=L.ambient??1;
  if(L.sun){LU.sunC.value.fromArray(L.sun.e);const d=L.sun.d;LU.sunW.value.set(d[0],d[2],-d[1]).normalize()}
  // ---------------- light in the air: two small 3D textures
  let cpu=null;const vol3=(a,x,y,z)=>{const t=new T.Data3DTexture(a,x,y,z);t.format=T.RGBAFormat;t.minFilter=t.magFilter=T.LinearFilter;t.unpackAlignment=1;t.needsUpdate=true;return t};
  if(L.vol&&tex.vol){const{n,lo,st,m}=L.vol,im=tex.vol.image,c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);const d=g.getImageData(0,0,c.width,c.height).data,k=n[0]*n[1]*n[2]*4;
    LU.airA.value=vol3(new Uint8Array(d.slice(0,k)),...n);LU.airG.value=vol3(new Uint8Array(d.slice(k,2*k)),...n);LU.airLo.value.fromArray(lo);LU.airSt.value.set(...st,m);cpu={n,lo,st,m,d:d.slice(0,k)}}
  else{LU.airA.value=vol3(new Uint8Array([160,155,150,255]),1,1,1);LU.airG.value=vol3(new Uint8Array([128,150,128,255]),1,1,1)}
  // ---------------- sun map of everything that never moves, drawn once
  const S=LU.sunW.value,box=new T.Box3(),list=[];for(const k of['arch','furn','prop','veg','ph'])for(const m of G[k]||[])if(!m.material.transparent){if(k==='arch'){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox)}list.push(m)}
  box.min.y=Math.max(box.min.y,-.05);const cam=new T.OrthographicCamera(-1,1,1,-1,0,1),c=box.getCenter(V()),b2=new T.Box3(),q=V();cam.position.copy(c).addScaledVector(S,40);cam.lookAt(c);cam.updateMatrixWorld();
  for(let i=0;i<8;i++)b2.expandByPoint(q.set(i&1?box.min.x:box.max.x,i&2?box.min.y:box.max.y,i&4?box.min.z:box.max.z).applyMatrix4(cam.matrixWorldInverse));
  const w=b2.max.x-b2.min.x+.3,h=b2.max.y-b2.min.y+.3,NX=1024,VY=1.6,NY=Math.ceil(NX*h/w*VY/8)*8,sizeOf=q=>Math.min(q>2?16384:q>1?8192:q?4096:2048,R.capabilities.maxTextureSize),cx=(b2.min.x+b2.max.x)/2,cy=(b2.min.y+b2.max.y)/2,hh=w*NY/NX/2/VY;
  Object.assign(cam,{left:cx-w/2,right:cx+w/2,bottom:cy-hh,top:cy+hh,near:Math.max(.1,-b2.max.z-.3),far:-b2.min.z+.3});cam.updateProjectionMatrix();
  const bias=new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),range=cam.far-cam.near;LU.sunM.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  const target=(a,b)=>{const t=new T.WebGLRenderTarget(a,b,{type:T.UnsignedByteType,format:T.RedFormat,depthBuffer:true,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false});t.depthTexture=depthTex(a,b);return t};
  const DV=`varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`,solid=new T.ShaderMaterial({vertexShader:DV,fragmentShader:'void main(){gl_FragColor=vec4(1.);}',side:T.DoubleSide}),cuts=new Map();
  const depthMat=m=>{const p=m.userData.plain;if(!(p&&p.map&&p.alphaTest>0))return solid;if(!cuts.has(p.map))cuts.set(p.map,new T.ShaderMaterial({vertexShader:DV,fragmentShader:'uniform sampler2D t;varying vec2 u;void main(){if(texture2D(t,u).a<.45)discard;gl_FragColor=vec4(1.);}',uniforms:{t:v(p.map)},side:T.DoubleSide}));return cuts.get(p.map)};
  let sun=null,t1=null,size=0;
  const draw=want=>{if(want===size)return;const til=want/NX,still=new T.Scene();for(const m of list){const o=new T.Mesh(m.geometry,depthMat(m.material));o.matrixAutoUpdate=false;o.matrix.copy(m.matrixWorld);o.matrixWorld.copy(m.matrixWorld);still.add(o)}
  const rt0=R.getRenderTarget(),ac=R.autoClear,old=[sun,t1];R.autoClear=true;sun=target(want,til*NY);R.setRenderTarget(sun);cam.layers.set(0);R.render(still,cam);
  // tiles: r,g nearest and farthest depth in the surrounding 5x7 tiles (full sun or full shade is known from one look), b,a the tile's own
  const id=R.properties.get(sun.depthTexture).__webglTexture,cmp=on=>{R.state.bindTexture(gl.TEXTURE_2D,id);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,on?gl.COMPARE_REF_TO_TEXTURE:gl.NONE);for(const k of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,on?gl.LINEAR:gl.NEAREST);R.state.unbindTexture()};
  const F=gl.getExtension('EXT_color_buffer_float')?T.FloatType:T.HalfFloatType,tile=()=>new T.WebGLRenderTarget(NX,NY,{type:F,format:T.RGBAFormat,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false}),t0=tile(),qc=new T.OrthographicCamera(),qs=new T.Scene(),qm=new T.Mesh(new T.PlaneGeometry(2,2));qm.frustumCulled=false;qs.add(qm);t1=tile();
  const pass=(fs,t,out)=>{qm.material=new T.ShaderMaterial({vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`uniform highp sampler2D t;void main(){ivec2 p=ivec2(gl_FragCoord.xy);float a=1.,b=0.;${fs}}`,uniforms:{t:v(t)},depthTest:false,depthWrite:false,blending:T.NoBlending});R.setRenderTarget(out);R.render(qs,qc);qm.material.dispose()};
  cmp(false);pass(`for(int y=0;y<${til};y++)for(int x=0;x<${til};x++){float d=texelFetch(t,p*${til}+ivec2(x,y),0).r;a=min(a,d);b=max(b,d);}gl_FragColor=vec4(a,b,a,b);`,sun.depthTexture,t0);cmp(true);
  pass(`vec2 o=texelFetch(t,p,0).ba;for(int y=-3;y<=3;y++)for(int x=-2;x<=2;x++){vec2 k=texelFetch(t,clamp(p+ivec2(x,y),ivec2(0),ivec2(${NX-1},${NY-1})),0).rg;a=min(a,k.x);b=max(b,k.y);}gl_FragColor=vec4(a,b,o);`,t0.texture,t1);
  t0.dispose();qm.geometry.dispose();solid.dispose();for(const m of cuts.values())m.dispose();cuts.clear();R.setRenderTarget(rt0);R.autoClear=ac;LU.sunT.value=sun.depthTexture;LU.sunR.value=t1.texture;size=want;LU.sunK.value.set(w/size,range,NX,NY);LU.sunS.value.w=size;for(const t of old)t?.dispose();if(api)api.map=sun};
  let api=null;draw(sizeOf(quality));LU.dynT.value=depthTex(1,1);
  // ---------------- Ultra: sharper light maps, fetched only now, swapped in when all are ready, thrown away when the player leaves Ultra. Any trouble: the normal ones stay
  let level=quality,ul=null;
  const ultra=on=>{if(!on){const u=ul;ul=null;u?.maps?.dispose();return}if(ul||!L.lmKey)return;const u=ul={};import('./ultralight.js').then(m=>m.loadUltra(R,W,L)).then(m=>{if(!m)return;if(ul!==u){m.dispose();return}u.maps=m;m.on();u.on=true}).catch(e=>console.warn('ultra light maps not loaded, the normal ones stay:',e.message))};
  // ---------------- moving shadows: same view, smaller map, drawn again every frame while somebody is in it
  let dyn=null;const cast=new Set(),black=new T.MeshBasicMaterial({color:0,side:T.DoubleSide});
  api={U:LU,map:sun,camera:cam,box,casters:cast,
    addCaster(o){cast.add(o)},removeCaster(o){cast.delete(o)},
    update(scene){ // casters are drawn from the scene itself through layer 3, so skins, morphs and instances work unchanged
      let n=0;for(const o of cast)if(o.visible)o.traverseVisible(m=>{if(m.isMesh){m.layers.enable(3);n++}});if(!n){LU.sunS.value.y=0;return}
      const dw=level>2?4096:level>1?2048:1024;if(dyn&&dyn.width!==dw){dyn.dispose();dyn=null}if(!dyn)dyn=target(dw,Math.round(dw*NY/NX));LU.dynT.value=dyn.depthTexture;
      const a=R.autoClear,t=R.getRenderTarget(),ov=scene.overrideMaterial,bg=scene.background;scene.overrideMaterial=black;scene.background=null;cam.layers.set(3);R.autoClear=true;R.setRenderTarget(dyn);R.render(scene,cam);scene.overrideMaterial=ov;scene.background=bg;R.setRenderTarget(t);R.autoClear=a;LU.sunS.value.y=1},
    setQuality(q){level=q;LU.sunS.value.z=[4,8,14,24][q]??14;LU.sunQ.value.set(q>0?5:0,q>1?4:1,q>1?1:0,0);draw(q>2?sizeOf(3):sizeOf(Math.min(quality,2)));ultra(q>2)},
    get ultra(){return ul?.on?'on':ul?'loading':'off'},
    at(x,y,z){if(!cpu)return[.6,.58,.55];const{n,lo,st,m,d}=cpu,c=[x,-z,y].map((p,i)=>Math.max(0,Math.min(n[i]-1,Math.round((p-lo[i])/st[i])))),o=(c[2]*n[1]*n[0]+c[1]*n[0]+c[0])*4;return[0,1,2].map(i=>(d[o+i]/255)**2*m)},
    dress(m,{bounce=1}={}){if(m.userData.lit)return m;m.userData.lit=1;const old=m.onBeforeCompile,key=m.customProgramCacheKey.bind(m);m.onBeforeCompile=(s,r)=>{old.call(m,s,r);Object.assign(s.uniforms,LU,{uBounce:v(bounce)});
        s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>','#include <project_vertex>\n{vec4 q=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nvWp=(modelMatrix*q).xyz;}');
        s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vWp;uniform float uBounce,frame;\n'+GLSL).replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
          { vec3 wn=inverseTransformDirection(normal,viewMatrix),wg=inverseTransformDirection(nonPerturbedNormal,viewMatrix),al=airLight(vWp,wn)*uBounce;irradiance=al*PI;
            #if defined(USE_ENVMAP)&&defined(STANDARD)
            iblIrradiance=vec3(0.);radiance*=clamp(dot(al,vec3(.33))*1.5,.12,1.);
            #endif
            float sv=sunFace(vWp)*sunShade(vWp,wg,gl_FragCoord.xy);if(sv>0.){IncidentLight dl;dl.direction=normalize((viewMatrix*vec4(sunW,0.)).xyz);dl.color=sunC*PI*sv;dl.visible=true;RE_Direct(dl,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);} }`)};
      m.customProgramCacheKey=()=>key()+'|light';m.needsUpdate=true;return m},
    dispose(){ultra(false);for(const t of[sun,t1,dyn])t?.dispose()}};
  api.setQuality(quality);return api}
