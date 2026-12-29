import * as THREE from 'three';

export class DanceScene {
  constructor(characters,scene){this.characters=characters;this.scene=scene;this.elapsed=0;this.active=false;this.petals=[];}
  enter(){
    this.characters.externalMotion=true;this.elapsed=0;this.active=true;
    this.characters.player.play('dance');this.characters.companion.play('dance');
    if(!this.group)this.makePetals();this.group.visible=true;
  }
  makePetals(){
    this.group=new THREE.Group();this.scene.add(this.group);
    const textureCanvas=document.createElement('canvas');textureCanvas.width=textureCanvas.height=64;
    const ctx=textureCanvas.getContext('2d');ctx.fillStyle='#ffd8e0';ctx.font='55px Georgia';ctx.textAlign='center';ctx.fillText('♡',32,52);
    const texture=new THREE.CanvasTexture(textureCanvas);texture.colorSpace=THREE.SRGBColorSpace;
    for(let i=0;i<16;i+=1){const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,opacity:0.55,depthWrite:false}));sprite.position.set(10+Math.random()*10,1+Math.random()*3,1+Math.random()*10);sprite.scale.setScalar(0.3+Math.random()*0.28);this.group.add(sprite);this.petals.push({sprite,seed:i*1.8});}
  }
  update(dt,settings={}){
    if(!this.active)return;
    this.elapsed+=dt;const gentle=settings.reducedMotion;this.elapsedMotion=(this.elapsedMotion??0)+(gentle?dt*0.2:dt);
    const t=this.elapsedMotion;
    const center=new THREE.Vector3(15,0.24,6);const gap=0.62;
    this.characters.player.holder.position.copy(center).add(new THREE.Vector3(-gap,Math.sin(t*2)*0.024,0));
    this.characters.player.holder.rotation.set(0,Math.PI/2+Math.sin(t*0.65)*0.1,0);
    this.characters.companion.holder.position.copy(center).add(new THREE.Vector3(gap,Math.sin(t*2+1)*0.024,0));
    this.characters.companion.holder.rotation.set(0,-Math.PI/2+Math.sin(t*0.65)*0.1,0);
    Object.values(this.characters.actors).forEach((a)=>{
      a.mixer.update(dt);a.model.rotation.z=Math.sin(t*1.4)*(a.id==='girl'?0.035:-0.035);
      const arms=a.bones.filter((bone)=>/upperarm|shoulder/i.test(bone.name));
      arms.slice(0,2).forEach((arm,index)=>{arm.rotateX((index?1:-1)*0.12);});
    });
    this.petals.forEach(({sprite,seed},i)=>{sprite.position.y=1+((t*0.3+seed)%4);sprite.position.x=15+Math.sin(t*0.35+seed)*5;sprite.material.opacity=0.3+0.2*Math.sin(t*0.4+i);});
    const angle=(gentle?0.4:t*0.11);
    return {position:new THREE.Vector3(15+Math.sin(angle)*10,3.4+Math.sin(t*0.18)*0.2,6+Math.cos(angle)*10),target:new THREE.Vector3(15,1,6),fov:51};
  }
  exit(){
    this.active=false;if(this.group)this.group.visible=false;
    this.characters.detach();this.characters.player.holder.position.set(14.3,0,12);this.characters.companion.holder.position.set(16.1,0,12.4);
    this.characters.player.holder.rotation.y=0;this.characters.companion.holder.rotation.y=0;
    this.characters.player.model.rotation.set(0,0,0);this.characters.companion.model.rotation.set(0,0,0);
    this.characters.player.play('roam');this.characters.companion.play('roam');
  }
  dispose(){this.group?.removeFromParent();}
}
