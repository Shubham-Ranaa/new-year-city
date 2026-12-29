import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { moveCircle } from './worldMath.js';

const CLIP_NAMES = { roam:'idle', walk:'walk', run:'walk', jump:'idle', sit:'sit_chair_idle', ride:'idle', dance:'idle_breathe', wave:'wave', swim:'idle_breathe' };
const tempDirection = new THREE.Vector3();

function cleanClip(clip, pelvis) {
  // Keep vertical hip movement for genuine sitting; discard locomotion drift only.
  const tracks=clip.tracks.filter((track)=>!track.name.endsWith('.position')||track.name==='Bip01_Pelvis.position').map((track)=>{
    if(track.name!=='Bip01_Pelvis.position')return track;
    const values=Float32Array.from(track.values);const referenceY=values[1];
    for(let i=0;i<values.length;i+=3){values[i]=pelvis?.position.x??values[i];values[i+1]=(pelvis?.position.y??referenceY)+values[i+1]-referenceY;values[i+2]=pelvis?.position.z??values[i+2];}
    return new THREE.VectorKeyframeTrack(track.name,Array.from(track.times),Array.from(values));
  });
  return new THREE.AnimationClip(clip.name,clip.duration,tracks);
}

export async function loadCharacters(scene,onProgress=()=>{}){
  const manifest=await fetch('./models/manifest.json').then((response)=>{
    if(!response.ok)throw new Error('Character manifest could not be loaded');return response.json();
  });
  const loader=new GLTFLoader();loader.setMeshoptDecoder(MeshoptDecoder);
  let completed=0;const trackProgress=()=>{completed+=1;onProgress(completed/4*0.18);};
  const animationSets={};
  await Promise.all(Object.entries(manifest.animations).map(async([gender,url])=>{
    const gltf=await loader.loadAsync(url);animationSets[gender]=gltf.animations;trackProgress();
  }));
  const actors={};
  await Promise.all(Object.entries(manifest.characters).map(async([id,entry])=>{
    const gltf=await loader.loadAsync(entry.model);trackProgress();
    const model=gltf.scene;
    const rawHeight=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
    model.scale.setScalar((id==='girl'?1.66:1.82)/rawHeight);
    model.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(model);const center=bounds.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(center.x,bounds.min.y,center.z));
    model.traverse((object)=>{
      if(object.isMesh||object.isSkinnedMesh){
        object.castShadow=true;object.receiveShadow=true;object.frustumCulled=false;
        if(object.material?.map)object.material.map.colorSpace=THREE.SRGBColorSpace;
      }
    });
    const holder=new THREE.Group();holder.add(model);holder.position.set(id==='girl'?2:-2,0,25);holder.name=`character-${id}`;scene.add(holder);
    const mixer=new THREE.AnimationMixer(model);
    const clips=(animationSets[entry.skeleton]??[]).map((clip)=>cleanClip(clip,model.getObjectByName('Bip01_Pelvis')));
    const clipMap=new Map(clips.map((clip)=>[clip.name,clip]));const actions=new Map();const bones=[];
    model.traverse((object)=>{if(object.isBone)bones.push(object);});
    const actor={
      id,holder,model,mixer,clips,clipMap,actions,bones,activeAction:null,pose:null,
      play(name='roam',fade=0.2){
        if(actor.pose===name)return;actor.pose=name;
        const clip=clipMap.get(CLIP_NAMES[name]??name)??clipMap.get('idle');if(!clip)return;
        let action=actions.get(clip.name);
        if(!action){action=mixer.clipAction(clip);actions.set(clip.name,action);}
        const previous=actor.activeAction;
        action.enabled=true;action.reset();action.setLoop(THREE.LoopRepeat,Infinity);action.play();
        action.setEffectiveTimeScale(name==='run'?1.4:1);action.setEffectiveWeight(1);action.fadeIn(fade);
        if(previous&&previous!==action)previous.fadeOut(fade);actor.activeAction=action;
      },
    };
    actors[id]=actor;actor.play('roam',0);
  }));
  if(!actors.girl?.clips.length||!actors.boy?.clips.length)throw new Error('Required character animation clips are missing');
  return actors;
}

export function createFallbackCharacters(scene){
  const result={};
  for(const [id,color]of[['girl','#e4beb0'],['boy','#819db6']]){
    const holder=new THREE.Group();holder.position.set(0,0,25);scene.add(holder);
    const model=new THREE.Group();holder.add(model);
    const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.28,0.78,4,8),new THREE.MeshStandardMaterial({color}));body.position.y=1.05;model.add(body);
    const head=new THREE.Mesh(new THREE.Mesh(new THREE.SphereGeometry(0.23,16,12),new THREE.MeshStandardMaterial({color:'#e5bb9a'})));head.position.y=1.67;model.add(head);
    result[id]={id,holder,model,pose:'roam',bones:[],mixer:{update(){},stopAllAction(){}},play(name){this.pose=name;},clips:[]};
  }
  return result;
}

export class CharacterController {
  constructor(actors,activeId,island,savePosition={x:0,z:38}){
    this.actors=actors;this.island=island;this.activeId=activeId;
    Object.values(actors).forEach((actor)=>{actor.holder.position.set(0,0,0);actor.holder.rotation.set(0,0,0);actor.model.rotation.set(0,0,0);});
    this.player=actors[activeId];this.companion=actors[activeId==='girl'?'boy':'girl'];
    this.player.holder.position.set(savePosition.x,savePosition.y??0,savePosition.z);
    this.companion.holder.position.set(savePosition.x+1.4,0,savePosition.z+1.2);
    this.heading=Math.PI;this.player.holder.rotation.y=this.heading;this.companion.holder.rotation.y=this.heading;
    this.jumpHeight=0;this.jumpVelocity=0;this.jumping=false;this.wading=false;this.elapsed=0;this.baseY=0;this.externalMotion=false;
  }
  switch(id,pov='third'){
    if(!this.actors[id]||id===this.activeId)return;
    const position=this.player.holder.position.clone();const heading=this.heading;
    this.activeId=id;this.player=this.actors[id];this.companion=this.actors[id==='girl'?'boy':'girl'];
    this.detach();
    this.player.holder.position.copy(position);this.player.holder.position.y=0;this.companion.holder.position.set(position.x+1.4,0,position.z+2);
    this.player.play('roam');this.companion.play('roam');
    this.heading=heading;this.player.holder.rotation.y=heading;this.companion.holder.rotation.y=heading;this.setPOV(pov);
  }
  setPOV(pov){
    Object.values(this.actors).forEach((actor)=>{
      actor.holder.visible=true;actor.holder.traverse((object)=>{if(/head|eye|hair|teeth/i.test(object.name))object.visible=true;});
    });
    this.player.holder.traverse((object)=>{if(/head|eye|hair|teeth/i.test(object.name))object.visible=pov!=='first';});
  }
  jump(){if(!this.jumping&&!this.externalMotion&&!this.wading){this.jumping=true;this.jumpHeight=0;this.jumpVelocity=6;this.player.play('jump');}}
  detach(){
    this.externalMotion=false;this.jumping=false;this.jumpHeight=0;this.jumpVelocity=0;this.baseY=0;this.wading=false;
    this.player.holder.rotation.x=0;this.companion.holder.rotation.x=0;
    this.player.model.rotation.set(0,0,0);this.companion.model.rotation.set(0,0,0);
  }
  placeCompanion(position,rotation=0){this.companion.holder.position.copy(position);this.companion.holder.rotation.set(0,rotation,0);}
  update(dt,movement,cameraYaw,settings={}){
    this.elapsed+=dt;
    if(this.externalMotion){Object.values(this.actors).forEach((actor)=>actor.mixer.update(dt));return;}
    const forward=tempDirection.set(-Math.sin(cameraYaw),0,-Math.cos(cameraYaw));
    const right=new THREE.Vector3(Math.cos(cameraYaw),0,-Math.sin(cameraYaw));
    const direction=new THREE.Vector3().addScaledVector(forward,-movement.y).addScaledVector(right,movement.x);
    if(direction.lengthSq()>0.005){
      direction.normalize();const speed=movement.run?6.2:3.9;
      const position=moveCircle(this.player.holder.position,{x:this.player.holder.position.x+direction.x*speed*dt,z:this.player.holder.position.z+direction.z*speed*dt},0.42,{colliders:this.island.colliders});
      this.player.holder.position.x=position.x;this.player.holder.position.z=position.z;
      const target=Math.atan2(direction.x,direction.z);const delta=Math.atan2(Math.sin(target-this.heading),Math.cos(target-this.heading));
      this.heading+=Math.min(1,dt*11)*delta;this.player.holder.rotation.y=this.heading;
      this.player.play(movement.run?'run':'walk');this.moving=true;
    }else if(!this.jumping){this.player.play('roam');this.moving=false;}
    if(this.jumping)this.updateJump(dt);
    const seaward=Math.hypot(this.player.holder.position.x,this.player.holder.position.z)>83&&!(Math.abs(this.player.holder.position.x-0.5)<3.2&&this.player.holder.position.z>81);
    this.wading=seaward&&!this.jumping;
    this.player.holder.position.y=this.baseY+(this.wading?-0.34:this.jumpHeight);
    // Wading only lowers the feet; keep the whole rig upright, not prone at 46 degrees.
    this.player.model.rotation.x=0;
    if(this.wading){this.player.play('swim');}else if(this.player.pose==='swim')this.player.play('roam');
    this.updateCompanion(dt);
    Object.values(this.actors).forEach((actor)=>actor.mixer.update(dt));
    if(this.wading){
      this.player.model.rotation.z=Math.sin(this.elapsed*2.8)*0.06;
      this.player.bones.filter((bone)=>/shoulder|upperarm|arm/i.test(bone.name)).slice(0,2).forEach((bone,index)=>bone.rotateZ(Math.sin(this.elapsed*3)*0.09*(index?1:-1)));
    }else this.player.model.rotation.z=0;
  }
  updateJump(dt){
    this.jumpHeight+=this.jumpVelocity*dt;this.jumpVelocity-=18*dt;
    if(this.jumpHeight<=0||this.jumpVelocity<-20){this.jumpHeight=0;this.jumpVelocity=0;this.jumping=false;if(this.player.pose==='jump')this.player.play('roam');}
  }
  updateCompanion(dt){
    const behind=new THREE.Vector3(-Math.sin(this.heading)*-1.65+Math.cos(this.heading)*1.2,0,-Math.cos(this.heading)*-1.65-Math.sin(this.heading)*1.2);
    const desired=this.player.holder.position.clone().add(behind);desired.y=0;
    const delta=desired.clone().sub(this.companion.holder.position);delta.y=0;const distance=delta.length();
    if(distance>15){this.companion.holder.position.copy(desired);this.companion.play('roam');return;}
    if(distance>1){
      const direction=delta.normalize();const speed=Math.min(6,distance*2.3);
      const position=moveCircle(this.companion.holder.position,{x:this.companion.holder.position.x+direction.x*speed*dt,z:this.companion.holder.position.z+direction.z*speed*dt},0.4,{colliders:this.island.colliders});
      this.companion.holder.position.x=position.x;this.companion.holder.position.z=position.z;
      this.companion.holder.rotation.y=Math.atan2(direction.x,direction.z);this.companion.play(distance>4?'run':'walk');
    }else this.companion.play('roam');
  }
  positions(){return {x:this.player.holder.position.x,y:this.player.holder.position.y,z:this.player.holder.position.z};}
  dispose(){Object.values(this.actors).forEach((actor)=>{actor.mixer.stopAllAction?.();actor.holder.removeFromParent();});}
}
