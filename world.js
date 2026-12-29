// Loads the baked café: geometry (cafe.bin), light (lightmaps or per-vertex) and materials (level.json)
import * as T from 'three';
import {MeshoptDecoder as D} from './lib/meshopt_decoder.module.js';
const PI=Math.PI,sun=new T.Vector3(.599,.342,.724).normalize(); // direction to the sun: same as in the bake
export const U={reflMap:{value:null},reflMat:{value:new T.Matrix4()},reflOn:{value:0},sunV:{value:new T.Vector3()},texel:{value:new T.Vector2()},polish:{value:.5},frame:{value:0}};
export async function load(progress){
  const L=await(await fetch('level.json')).json(),names=new Set(['sky']);
  for(const c of L.chunks){const m=L.mats[c.m];for(const k of 'tnr')if(m[k])names.add(m[k])}
  for(const k in L.lm)names.add('lm_'+k);
  let done=0;const total=names.size+4,tick=n=>progress((done+=n)/total),tex={};
  const bin=(async()=>{const r=await fetch('cafe.bin'),rd=r.body.getReader(),parts=[];let n=0,p=0;for(;;){const{value,done:e}=await rd.read();if(e)break;parts.push(value);n+=value.length;const q=Math.min(4,n/1.2e6);tick(q-p);p=q}
    let blob=new Blob(parts);const h=new Uint8Array(await blob.slice(0,2).arrayBuffer());
    if(h[0]===0x1f&&h[1]===0x8b)return new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());return new Uint8Array(await blob.arrayBuffer())})();
  const tl=new T.TextureLoader();
  await Promise.all([...names].map(async n=>{const t=await tl.loadAsync('tex/'+n+'.webp');tex[n]=t;tick(1)}));
  const B=await bin;await D.ready;return{L,tex,B};
}
const patch=(m,o)=>{ // baked light replaces three's own ambient; reflections are dimmed where little light arrives
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,{sunV:U.sunV});if(o.refl)Object.assign(s.uniforms,{reflMap:U.reflMap,reflMat:U.reflMat,reflOn:U.reflOn,texel:U.texel,polish:U.polish,frame:U.frame});
    if(o.lit==='v')s.vertexShader='attribute vec3 lit;varying vec3 vLit;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vLit=lit*lit;');
    if(o.refl)s.vertexShader='uniform mat4 reflMat;varying vec4 vRefl;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n vRefl=reflMat*modelMatrix*vec4(transformed,1.);');
    s.fragmentShader='uniform vec3 sunV;\n'+(o.lit==='v'?'varying vec3 vLit;\n':'')+(o.refl?'uniform sampler2D reflMap;uniform float reflOn,polish,frame;uniform vec2 texel;varying vec4 vRefl;\n':'')+s.fragmentShader.replace('#include <lights_fragment_maps>',`
      vec3 bk=${o.lit==='v'?`vLit*${(o.max*PI).toFixed(4)}`:o.lit==='lm'?'texture2D(lightMap,vLightMapUv).rgb*lightMapIntensity':'vec3('+(o.flat||1).toFixed(3)+')'};
      irradiance+=bk;
      float lum=dot(bk,vec3(.3,.59,.11)),occ=clamp(lum*.55+.10,0.,1.);
      ${o.refl?'material.roughness*=polish;':''}
      vec3 env=vec3(.35,.31,.28);
      #if defined(USE_ENVMAP)&&defined(ENVMAP_TYPE_PMREM)
      env=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness);
      #endif
      ${o.refl?`// polished floor: the mirror image (post.js) is sharp where things touch the floor and softens with their height (alpha of reflMap)
        float rr=material.roughness;vec2 ru=vRefl.xy/vRefl.w;float vd=length(vViewPosition),sn=max(dot(geometryViewDir,normalize(vNormal)),.06),hh=min(textureLod(reflMap,ru,2.5).a,4.),tr=hh/sn;
        vec2 rs=vec2(textureSize(reflMap,0));float cone=rr*rr*.62*tr/(vd+tr)+.0015,lod=clamp(log2(cone*rs.y*.55),0.,5.),ph=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*frame,vec2(.06711056,.00583715))));vec3 rc=vec3(0.);
        for(int i=0;i<5;i++){float a=float(i)*2.39996+ph,r=sqrt((float(i)+.5)/5.)*cone;rc+=min(textureLod(reflMap,ru+vec2(cos(a)*rs.y/rs.x,sin(a)*1.8)*r,lod).rgb,vec3(6.));}
        env=mix(env,rc/5.,reflOn);occ=mix(occ,1.,reflOn);`:''}
      radiance+=env*occ;
      float sm=smoothstep(${o.lit==='v'?'2.6,5.0':'2.4,4.6'},lum);
      if(sm>0.){float nl=max(dot(geometryNormal,sunV),0.);vec3 gl=BRDF_GGX(sunV,geometryViewDir,geometryNormal,material)*vec3(11.,9.1,6.8)*nl*sm;reflectedLight.directSpecular+=gl/(1.+max(gl.r,max(gl.g,gl.b))*.35);}`)};
  m.customProgramCacheKey=()=>JSON.stringify([o.lit,o.refl||0,o.flat||0,o.max||0])};
export function build(scene,{L,tex,B},maxAniso){
  const mats={},groups={arch:[],furn:[],prop:[],veg:[],ph:[],out:[],glass:[]};
  for(const n in tex){const t=tex[n];t.flipY=true;t.anisotropy=maxAniso;t.wrapS=t.wrapT=T.RepeatWrapping}
  for(const k in L.lm){const t=tex['lm_'+k];t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.ClampToEdgeWrapping;t.channel=1;t.anisotropy=4}
  tex.sky.colorSpace=T.SRGBColorSpace;
  for(const n in L.mats){const m=L.mats[n];if(m.t&&tex[m.t])tex[m.t].colorSpace=T.SRGBColorSpace}
  const mat=c=>{const id=c.m+c.lit+c.g+c.z;if(mats[id])return mats[id];const d=L.mats[c.m];let m;
    if(c.g==='out')m=new T.MeshBasicMaterial({map:tex.snow,color:new T.Color(2.05,1.98,1.94)});
    else{m=new T.MeshStandardMaterial({color:d.c,roughness:d.rough??.5,metalness:d.m||0,map:d.t?tex[d.t]:null,normalMap:d.n?tex[d.n]:null,side:d.two||d.glass?T.DoubleSide:T.FrontSide});
      if(d.r){m.roughnessMap=tex[d.r]}
      if(d.n)m.normalScale.setScalar(d.k??1);
      if(d.alpha){m.alphaTest=.45}
      if(d.e){const e=d.e;if(d.t&&(c.m==='screen'||c.m==='exit')){m.emissiveMap=m.map;m.emissive.set(1,1,1)}else m.emissive.setRGB(e[0],e[1],e[2]);m.emissiveIntensity=e[3]}
      if(d.glass){m.transparent=true;m.opacity=d.glass;m.depthWrite=false;m.envMapIntensity=1.6}
      if(c.lit==='lm'){m.lightMap=tex['lm_'+c.g];m.lightMapIntensity=L.lm[c.g]*PI}
      patch(m,{lit:c.lit,refl:d.refl,max:L.maxLit,flat:2.4})}
    m.userData.zone=c.z;mats[id]=m;return m};
  for(const c of L.chunks){
    const vb=new Uint8Array(c.nv*20),ib=new Uint8Array(c.ni*4);D.decodeVertexBuffer(vb,c.nv,20,B.subarray(c.vo,c.vo+c.vl));D.decodeIndexBuffer(ib,c.ni,4,B.subarray(c.io,c.io+c.il));
    const u16=new Uint16Array(vb.buffer),i8=new Int8Array(vb.buffer),n=c.nv,p=new Float32Array(n*3),uv=new Float32Array(n*2),nr=new Int8Array(n*4),l2=c.lit==='lm'?new Uint16Array(n*2):null,lt=c.lit==='v'?new Uint8Array(n*4):null;
    for(let i=0;i<n;i++){const s=i*10,b=i*20;for(let k=0;k<3;k++)p[i*3+k]=c.lo[k]+u16[s+k]/65535*c.ext[k];nr[i*4]=i8[b+8];nr[i*4+1]=i8[b+9];nr[i*4+2]=i8[b+10];uv[i*2]=c.u0[0]+u16[s+6]/65535*c.ue[0];uv[i*2+1]=c.u0[1]+u16[s+7]/65535*c.ue[1];
      if(l2){l2[i*2]=u16[s+8];l2[i*2+1]=u16[s+9]}if(lt){lt[i*4]=vb[b+16];lt[i*4+1]=vb[b+17];lt[i*4+2]=vb[b+18]}}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('normal',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(nr,4),3,0,true));g.setAttribute('uv',new T.BufferAttribute(uv,2));
    if(l2)g.setAttribute('uv1',new T.BufferAttribute(l2,2,true));if(lt)g.setAttribute('lit',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(lt,4),3,0,true));
    g.setIndex(new T.BufferAttribute(n<65536?new Uint16Array(new Uint32Array(ib.buffer)):new Uint32Array(ib.buffer),1));
    const m=new T.Mesh(g,mat(c));m.matrixAutoUpdate=false;m.userData=c;if(c.g==='glass'||L.mats[c.m].glass)m.renderOrder=c.g==='glass'?5:6;scene.add(m);groups[c.g].push(m)}
  tex.sky.mapping=T.EquirectangularReflectionMapping;tex.sky.wrapT=T.ClampToEdgeWrapping;
  const sky=new T.Mesh(new T.SphereGeometry(180,64,32),new T.MeshBasicMaterial({map:tex.sky,side:T.BackSide,color:new T.Color(6.2,6.2,6.2),depthWrite:false,fog:false}));sky.scale.x=-1;sky.renderOrder=-1;
  { // same equirect convention as the bake: u = atan2(z,x)/2pi + .5
    const g=sky.geometry,p=g.attributes.position,u=g.attributes.uv;sky.scale.x=1;
    const idx=g.index?g.toNonIndexed():g,q=idx.attributes.position,w=new Float32Array(q.count*2);
    for(let i=0;i<q.count;i+=3){let a=[];for(let k=0;k<3;k++){const x=q.getX(i+k),y=q.getY(i+k),z=q.getZ(i+k);a.push(Math.atan2(z,x)/(2*PI)+.5);w[(i+k)*2+1]=1-Math.acos(Math.max(-1,Math.min(1,y/180)))/PI}
      const mx=Math.max(...a);for(let k=0;k<3;k++)w[(i+k)*2]=mx-a[k]>.5?a[k]+1:a[k]}
    idx.setAttribute('uv',new T.BufferAttribute(w,2));sky.geometry=idx}
  scene.add(sky);groups.sky=sky;return{groups,mats:Object.values(mats),sun}
}
