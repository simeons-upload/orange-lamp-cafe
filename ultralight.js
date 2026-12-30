// Ultra light maps: loaded only when the player chooses Ultra (light.js imports this file then).
//   const u=await loadUltra(R,W,L)   -> {on(),off(),dispose(),bytes}   null when the files or the graphics card do not allow it
// web/ultra/light.json {key, lm:{group:scale}, size:{lm_<g>:pixels, ld_<g>:pixels}}; lm = colour, ld = direction (half size), cut into tiles of at most 4096: ultra/lm_<g>_<row><column>.webp. Same map layout as the normal ones, so only the pictures are exchanged.
// The pictures are small files, but plain they would fill the card's memory: they are packed to BC7 on the card itself, 1 byte a pixel instead of 4.
import * as T from 'three';
const VS=`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
const FS=`#version 300 es
precision highp float;precision highp int;precision highp usampler2D;uniform highp sampler2D t;uniform int lod;out uvec4 o;
int W[16]=int[16](0,4,9,13,17,21,26,30,34,38,43,47,51,55,60,64);
uvec4 B=uvec4(0u);int at=0;
void put(uint v,int n){int i=at>>5,s=at&31;B[i]|=v<<s;if(s+n>32)B[i+1]|=v>>(32-s);at+=n;}
void main(){ivec2 b=ivec2(gl_FragCoord.xy)*4,m=textureSize(t,lod)-1;vec3 c[16];vec3 a=vec3(0.);
 for(int i=0;i<16;i++){c[i]=texelFetch(t,min(b+ivec2(i&3,i>>2),m),lod).rgb*255.;a+=c[i];}a/=16.;
 float xx=0.,xy=0.,xz=0.,yy=0.,yz=0.,zz=0.;for(int i=0;i<16;i++){vec3 d=c[i]-a;xx+=d.x*d.x;xy+=d.x*d.y;xz+=d.x*d.z;yy+=d.y*d.y;yz+=d.y*d.z;zz+=d.z*d.z;}
 mat3 C=mat3(xx,xy,xz,xy,yy,yz,xz,yz,zz);vec3 v=vec3(xx,yy,zz)+vec3(1e-3);for(int i=0;i<6;i++){v=C*v;v/=max(max(abs(v.x),abs(v.y)),max(abs(v.z),1e-6));}
 float l=dot(v,v);v=l>1e-6?v/sqrt(l):vec3(.577);float lo=1e9,hi=-1e9;for(int i=0;i<16;i++){float q=dot(c[i]-a,v);lo=min(lo,q);hi=max(hi,q);}
 vec3 e0=clamp(a+v*lo,0.,255.),e1=clamp(a+v*hi,0.,255.);
 // end points: 7 bits a channel and one shared lowest bit; alpha is 255, so that bit is 1
 uvec3 q0=uvec3(clamp(floor((e0-1.)/2.+.5),0.,127.)),q1=uvec3(clamp(floor((e1-1.)/2.+.5),0.,127.));vec3 f0=vec3(q0*2u+1u),f1=vec3(q1*2u+1u),d=f1-f0;float dd=max(dot(d,d),1e-6);uint ix[16];
 for(int i=0;i<16;i++){float s=clamp(dot(c[i]-f0,d)/dd,0.,1.)*64.;int k=int(s*15./64.+.5);if(k>0&&abs(float(W[k-1])-s)<abs(float(W[k])-s))k--;if(k<15&&abs(float(W[k+1])-s)<abs(float(W[k])-s))k++;ix[i]=uint(k);}
 if(ix[0]>7u){uvec3 x=q0;q0=q1;q1=x;for(int i=0;i<16;i++)ix[i]=15u-ix[i];}
 put(64u,7);put(q0.r,7);put(q1.r,7);put(q0.g,7);put(q1.g,7);put(q0.b,7);put(q1.b,7);put(127u,7);put(127u,7);put(1u,1);put(1u,1);put(ix[0],3);for(int i=1;i<16;i++)put(ix[i],4);o=B;}`;
export async function loadUltra(R,W,L,base='ultra/'){
  const gl=R.getContext(),ext=gl.getExtension('EXT_texture_compression_bptc');if(!ext||!gl.getExtension('EXT_texture_compression_bptc'))return null;
  const get=async(f,k)=>{const r=await fetch(base+f);if(!r.ok)throw Error(f+' '+r.status);return r[k]()},J=await get('light.json','json');
  if(J.key!==L.lmKey)return null; // made for another layout of the light maps
  const sh=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(x));return x},pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,VS));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pr));
  const made=[],vao=gl.createVertexArray();let bytes=0;
  const pack=(out,im,ox,oy,srgb,levels)=>{const w=im.width,h=im.height,src=gl.createTexture(),fb=gl.createFramebuffer(),fmt=srgb?ext.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:ext.COMPRESSED_RGBA_BPTC_UNORM_EXT;
    R.resetState();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,src);R.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);R.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);R.state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);R.state.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,im);R.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,levels>1?gl.NEAREST_MIPMAP_NEAREST:gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);if(levels>1)gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindVertexArray(vao);gl.useProgram(pr);gl.uniform1i(gl.getUniformLocation(pr,'t'),0);for(const x of[gl.BLEND,gl.DEPTH_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.STENCIL_TEST])gl.disable(x);gl.colorMask(true,true,true,true);
    for(let l=0;l<levels;l++){const bw=(w>>l)/4,bh=(h>>l)/4,rt=gl.createTexture(),n=bw*bh*16,buf=gl.createBuffer();gl.bindTexture(gl.TEXTURE_2D,rt);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,bw,bh);gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,rt,0);
      gl.viewport(0,0,bw,bh);gl.bindTexture(gl.TEXTURE_2D,src);gl.uniform1i(gl.getUniformLocation(pr,'lod'),l);gl.drawArrays(gl.TRIANGLES,0,3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buf);gl.bufferData(gl.PIXEL_PACK_BUFFER,n,gl.STREAM_COPY);gl.readPixels(0,0,bw,bh,gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,buf);gl.bindTexture(gl.TEXTURE_2D,out);gl.compressedTexSubImage2D(gl.TEXTURE_2D,l,ox>>l,oy>>l,w>>l,h>>l,fmt,n,0);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);gl.deleteBuffer(buf);gl.deleteTexture(rt);bytes+=n}
    const er=gl.getError();gl.deleteFramebuffer(fb);gl.deleteTexture(src);R.resetState();if(er)throw Error('graphics card said '+er)};
  const whole=async(n,srgb,levels)=>{const S=J.size[n],k=Math.ceil(S/4096),t=S/k,out=gl.createTexture();made.push(out);R.resetState();gl.bindTexture(gl.TEXTURE_2D,out);gl.texStorage2D(gl.TEXTURE_2D,levels,srgb?ext.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:ext.COMPRESSED_RGBA_BPTC_UNORM_EXT,S,S);
    const f=(p,x)=>gl.texParameteri(gl.TEXTURE_2D,p,x),an=gl.getExtension('EXT_texture_filter_anisotropic');f(gl.TEXTURE_MIN_FILTER,levels>1?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);f(gl.TEXTURE_MAG_FILTER,gl.LINEAR);f(gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);f(gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(an)gl.texParameterf(gl.TEXTURE_2D,an.TEXTURE_MAX_ANISOTROPY_EXT,4);R.resetState();
    for(let y=0;y<k;y++)for(let x=0;x<k;x++){const i=await createImageBitmap(await get(`${n}_${y}${x}.webp`,'blob'),{colorSpaceConversion:'none',premultiplyAlpha:'none',imageOrientation:'flipY'});pack(out,i,x*t,S-(y+1)*t,srgb,levels);i.close();await new Promise(r=>setTimeout(r,20))} // one tile at a time: small pauses, little memory
    const x=new T.ExternalTexture(out);made.push(x);return x};
  const free=()=>{for(const x of made)x instanceof T.Texture?x.dispose():gl.deleteTexture(x);made.length=0;gl.deleteVertexArray(vao);gl.deleteProgram(pr)};
  try{const N={};for(const g in J.lm){N['lm_'+g]=await whole('lm_'+g,true,3);N['ld_'+g]=await whole('ld_'+g,false,2)}
    const old=new Map();return{bytes,
      on(){if(old.size)return;for(const m of W.mats){const u=m.uniforms;if(!u?.tLd?.value||!u.tL?.value)continue;const g=m.userData.lk;if(!N['lm_'+g])continue;old.set(m,[u.tL.value,u.tLd.value,u.uL.value]);u.tL.value=N['lm_'+g];u.tLd.value=N['ld_'+g];u.uL.value=J.lm[g]}},
      off(){for(const[m,[a,b,c]]of old){const u=m.uniforms;u.tL.value=a;u.tLd.value=b;u.uL.value=c}old.clear()},dispose(){this.off();free()}}
  }catch(e){free();throw e}
}
