// photo.js: photo mode. Hides the interface, frees the camera inside the room, mild zoom, saves the picture. Key P or the Photo button; Escape or P closes.
//   const F=createPhoto({cam,cv,P,toW,field,touch,shot,onClose});  F.open()  F.close()  F.on  F.look(dx,dy,k)  F.zoom(f)  F.update(dt,keys,sx,sy)  F.save()
const $=i=>document.getElementById(i),cl=(v,a,b)=>v<a?a:v>b?b:v;
export function createPhoto({cam,cv,P,toW,field,shot,onClose}){
  let on=false,x=0,y=0,z=1.6,yaw=0,pit=0,vx=0,vy=0,vz=0,f=1,ft=1;const bar=$('photo');
  const free=(a,b)=>field.at(a,-b)>.32; // metres to the outer walls
  const api={get on(){return on},get fov(){return f},
    open(){if(on)return;const v=P.view;x=v.x;y=v.y;z=v.z;yaw=v.yaw;pit=v.pitch;vx=vy=vz=0;f=ft=1;on=true;document.body.classList.add('photo');bar.hidden=false},
    close(){if(!on)return;on=false;document.body.classList.remove('photo');bar.hidden=true;onClose?.()},
    look(dx,dy,k){yaw-=dx*k*(.35+.65*f);pit=cl(pit-dy*k*(.35+.65*f),-1.45,1.45)},zoom(k){ft=cl(ft*k,.38,1.15)},
    update(dt,K,sx,sy){const F=(K.KeyW||K.ArrowUp?1:0)-(K.KeyS||K.ArrowDown?1:0)-sy,R=(K.KeyD||K.ArrowRight?1:0)-(K.KeyA||K.ArrowLeft?1:0)+sx,H=(K.KeyR||K.Space?1:0)-(K.KeyC?1:0),c=Math.cos(yaw),s=Math.sin(yaw),q=1-Math.exp(-dt*4.5),v=K.ShiftLeft?2:.9; // slow and soft, like a camera on a slider
      vx+=((F*c+R*s)*v-vx)*q;vy+=((F*s-R*c)*v-vy)*q;vz+=(H*.6-vz)*q;f+=(ft-f)*(1-Math.exp(-dt*7));if(free(x+vx*dt,y))x+=vx*dt;else vx=0;if(free(x,y+vy*dt))y+=vy*dt;else vy=0;z=cl(z+vz*dt,.35,3);
      cam.position.copy(toW(x,y,z));cam.rotation.set(pit,yaw-Math.PI/2,0)},
    save(){shot();cv.toBlob(b=>{if(!b)return;const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='orange-lamp-cafe.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)},'image/png')}};
  $('phs').onclick=()=>{api.save();cv.focus()};$('phx').onclick=()=>api.close();return api}
