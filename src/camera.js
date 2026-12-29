import * as THREE from 'three';
import { PLACEHOLDER_PHOTOS } from './content.js';
import { heartLayout, validatePhotoManifest } from './heartPhotos.js';

export async function loadPhotoSources() {
  try {
    const response=await fetch('./photos/manifest.json');if(!response.ok)return PLACEHOLDER_PHOTOS;
    const items=validatePhotoManifest(await response.json());
    return items.length?items:PLACEHOLDER_PHOTOS;
  }catch{return PLACEHOLDER_PHOTOS;}
}

export async function loadPhotoTextures(sources) {
  const loader=new THREE.TextureLoader();
  return Promise.all(sources.map(async(source,index)=>{
    try{
      const texture=await loader.loadAsync(source.src);texture.colorSpace=THREE.SRGBColorSpace;
      return {texture,aspect:(texture.image.width||4)/(texture.image.height||3),source};
    }catch{return makePlaceholder(index);}
  }));
}

export function makePlaceholder(index=0) {
  const labels=['For every laugh.','Your little magic.','My favourite hello.','Our kind of forever.','You + me.','One lovely evening.','The little things.','My favourite person.','To a thousand more.'];
  const canvas=document.createElement('canvas');canvas.width=900;canvas.height=620;
  const ctx=canvas.getContext('2d');
  const palettes=[['#cba995','#42525f'],['#bc9fa9','#354d60'],['#ccbda0','#516570'],['#9da6ac','#394157']];
  const palette=palettes[index%4];const gradient=ctx.createLinearGradient(0,0,900,620);gradient.addColorStop(0,palette[0]);gradient.addColorStop(1,palette[1]);ctx.fillStyle=gradient;ctx.fillRect(0,0,900,620);
  ctx.globalAlpha=0.1;for(let i=0;i<40;i++){ctx.fillStyle='#ffecce';ctx.beginPath();ctx.arc((i*277)%900,(i*139)%620,1+i%4,0,Math.PI*2);ctx.fill();}
  ctx.globalAlpha=0.18;ctx.strokeStyle='#ffe9c8';ctx.lineWidth=1;ctx.beginPath();ctx.arc(750,165,210,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(750,165,235,0,Math.PI*2);ctx.stroke();
  ctx.globalAlpha=0.8;ctx.font='100px Georgia';ctx.fillStyle='#ffe7cb';ctx.textAlign='center';ctx.fillText('♡',450,315);
  ctx.globalAlpha=1;ctx.fillStyle='#fff0dd';ctx.font='italic 47px Georgia';ctx.fillText(labels[index%labels.length],450,430);
  ctx.fillStyle='#f5d6b3';ctx.font='14px sans-serif';ctx.letterSpacing='7px';ctx.fillText(`A PLACE FOR OUR MEMORY  ${String(index+1).padStart(2,'0')}`,450,540);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  return {texture,aspect:900/620,source:PLACEHOLDER_PHOTOS[index%PLACEHOLDER_PHOTOS.length]};
}

export class HeartPhotos {
  constructor(scene,sources,settings={}){this.scene=scene;this.sources=sources;this.settings=settings;this.group=new THREE.Group();this.group.visible=false;scene.add(this.group);this.cards=[];this.elapsed=0;this.active=false;}
  async start(){const portrait=window.innerWidth<window.innerHeight;this.group.visible=true;this.group.position.set(portrait?3:12,portrait?34:33,-12);
    this.activeToken=(this.activeToken??0)+1;const token=this.activeToken;this.elapsed=0;this.active=true;
    this.group.clear();this.cards=[];
    const textures=await loadPhotoTextures(this.sources);
    if(!this.active||token!==this.activeToken){textures.forEach(({texture})=>texture.dispose());return;}
    const points=heartLayout(textures.length,portrait?0.67:1.42);
    textures.forEach(({texture,aspect},index)=>{
      const width=portrait?3.5:5.7,height=width/aspect;
      const mat=new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:0.06,side:THREE.DoubleSide,depthWrite:false,fog:false,toneMapped:false});
      const card=new THREE.Mesh(new THREE.PlaneGeometry(width,height),mat);
      card.userData.target=new THREE.Vector3(points[index].x,points[index].y,0);
      card.position.set(Math.sin(index*2.4)*27,-15,(index%3)*6);card.scale.setScalar(0.2);card.userData.origin=card.position.clone();
      this.group.add(card);this.cards.push(card);
    });
  }
  update(dt,camera,reducedMotion=false){
    if(!this.active)return;this.elapsed+=dt;
    const seconds=reducedMotion ? 30 : this.elapsed;
    this.cards.forEach((card,index)=>{
      const amount=Math.min(1,Math.max(0,(seconds-index*0.16)/3.8));const smooth=amount*amount*(3-2*amount);
      card.position.copy(card.userData.origin).lerp(card.userData.target,smooth);
      card.scale.setScalar(0.2+0.8*smooth);card.quaternion.copy(camera.quaternion);
      card.material.opacity=0.06+0.94*smooth;
    });
  }
  stop(){this.activeToken=(this.activeToken??0)+1;this.active=false;this.group.visible=false;this.group.traverse((object)=>{object.material?.map?.dispose();object.material?.dispose();object.geometry?.dispose();});this.group.clear();this.cards=[];}
  dispose(){this.stop();this.group.removeFromParent();}
}

export function downloadPhoto(blob) {
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`our-little-moment-${new Date().toISOString().replaceAll(':','-').slice(0,19)}.png`;
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}

export class CameraMode {
  constructor(engine,actorPosition){this.engine=engine;this.target=actorPosition.clone();this.target.y=Math.max(1.2,this.target.y);const offset=engine.camera.position.clone().sub(this.target);this.distance=THREE.MathUtils.clamp(offset.length(),3,35);this.yaw=Math.atan2(offset.x,offset.z);this.pitch=THREE.MathUtils.clamp(Math.asin(offset.y/this.distance),-0.55,1.15);this.target.add(engine.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3));}
  update(dt,movement,drag,vertical=0){
    this.yaw-=drag.x;this.pitch=THREE.MathUtils.clamp(this.pitch+drag.y,-0.6,1.16);this.distance=THREE.MathUtils.clamp(this.distance+drag.zoom,1.6,55);
    const forward=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    this.target.addScaledVector(forward,-movement.y*dt*12).addScaledVector(right,movement.x*dt*12);
    this.target.x=THREE.MathUtils.clamp(this.target.x,-130,130);this.target.z=THREE.MathUtils.clamp(this.target.z,-130,145);this.target.y=THREE.MathUtils.clamp(this.target.y+vertical*dt*5,0.8,45);
    const horizontal=Math.cos(this.pitch)*this.distance;
    this.engine.camera.position.copy(this.target).add(new THREE.Vector3(Math.sin(this.yaw)*horizontal,Math.sin(this.pitch)*this.distance,Math.cos(this.yaw)*horizontal));
    this.engine.camera.lookAt(this.target);this.engine.camera.fov=50;this.engine.camera.updateProjectionMatrix();
  }
  async capture(){
    this.engine.render();
    const blob=await new Promise((resolve)=>this.engine.renderer.domElement.toBlob(resolve,'image/png'));
    if(!blob||blob.size<100)throw new Error('The browser could not read this frame. A fresh render is required.');
    return blob;
  }
}
