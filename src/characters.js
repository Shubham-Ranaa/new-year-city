import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { moveCircle } from './worldMath.js';
import { smoothRemoteState } from './realtimeProtocol.js';

const CLIP_NAMES = { roam:'idle', walk:'walk', run:'walk', jump:'idle', sit:'sit_chair_idle', ride:'idle', dance:'idle_breathe', wave:'wave', swim:'idle_breathe' };
export const REACTION_POSES = Object.freeze({ heart:'idle_look_around', smile:'talk', sparkle:'wave', dance:'dance' });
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
    // Rest-pose ankle height above the rig origin: the target offset foot IK
    // aims for on any ground surface (measured before any clip is applied).
    model.updateMatrixWorld(true);
    const restFoot=model.getObjectByName('Bip01_L_Foot');
    const ankleClearance=restFoot?Math.min(0.16,Math.max(0.05,restFoot.getWorldPosition(new THREE.Vector3()).y-holder.position.y)):0.09;
    const mixer=new THREE.AnimationMixer(model);
    const clips=(animationSets[entry.skeleton]??[]).map((clip)=>cleanClip(clip,model.getObjectByName('Bip01_Pelvis')));
    const clipMap=new Map(clips.map((clip)=>[clip.name,clip]));const actions=new Map();const bones=[];
    model.traverse((object)=>{if(object.isBone)bones.push(object);});
    const actor={
      id,holder,model,mixer,clips,clipMap,actions,bones,activeAction:null,pose:null,ankleClearance,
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
    this.jumpHeight=0;this.jumpVelocity=0;this.jumping=false;this.wading=false;this.elapsed=0;this.baseY=0;this.externalMotion=false;this.remotePartner=false;this.pov='third';
    // Solo by default: only the person holding this phone is on the island.
    this.player.holder.visible=true;this.companion.holder.visible=false;
  }
  /** Only the local player is shown while alone; the partner's character appears when they join live. */
  applyVisibility(){
    const pov=this.pov??'third';
    Object.values(this.actors).forEach((actor)=>{
      const isPlayer=actor===this.player;
      actor.holder.visible=isPlayer||this.remotePartner;
      actor.holder.traverse((object)=>{if(/head|eye|hair|teeth/i.test(object.name))object.visible=isPlayer?pov!=='first':true;});
    });
  }
  /** Live together: the other character is driven by the partner's phone and becomes visible. */
  setRemotePartner(enabled=true){
    const next=Boolean(enabled);
    if(this.remotePartner===next){this.applyVisibility();return;}
    this.remotePartner=next;
    const companion=this.companion;if(!companion)return;
    companion.reaction=null;companion.model.rotation.set(0,0,0);
    if(next){companion.holder.position.set(this.player.holder.position.x+1.4,0,this.player.holder.position.z+1.2);companion.holder.rotation.y=this.heading;companion.play('roam');}
    else companion.play('roam');
    this.applyVisibility();
  }
  /** Put the partner's character where their phone says they are, gliding between updates. */
  applyRemoteState(state,dt){
    if(!this.remotePartner||!state||!this.companion)return false;
    const companion=this.companion;
    const current={x:companion.holder.position.x,y:companion.holder.position.y,z:companion.holder.position.z,heading:companion.holder.rotation.y};
    const next=smoothRemoteState(current,state,dt);
    companion.holder.position.set(next.x,next.y,next.z);companion.holder.rotation.y=next.heading;
    if(!companion.reaction){const pose=state.pose||'roam';if(companion.pose!==pose)companion.play(pose);}
    return true;
  }
  /** A reaction sent from the partner's phone: plays on their character without freezing ours. */
  performRemoteReaction(id,kind,{duration=1.9}={}){
    const actor=this.actors[id];if(!actor)return false;
    actor.reaction={kind,elapsed:0,duration,remote:true};
    actor.play(REACTION_POSES[kind]??'idle_look_around',0.12);actor.model.rotation.set(0,0,0);
    return true;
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
    this.pov=pov??'third';
    this.applyVisibility();
  }
  jump(){if(!this.jumping&&!this.externalMotion&&!this.wading&&!this.reactionLocked()){this.jumping=true;this.jumpHeight=0;this.jumpVelocity=6;this.player.play('jump');}}
  detach(){
    this.externalMotion=false;this.jumping=false;this.jumpHeight=0;this.jumpVelocity=0;this.baseY=0;this.wading=false;
    Object.values(this.actors).forEach((actor)=>{actor.reaction=null;});
    this.player.holder.rotation.x=0;this.companion.holder.rotation.x=0;
    this.player.model.rotation.set(0,0,0);this.companion.model.rotation.set(0,0,0);
  }
  performReaction(id,kind,{duration=1.6}={}){
    const actor=this.actors[id];if(!actor)return false;
    const partner=this.actors[id==='girl'?'boy':'girl'];
    this.jumping=false;this.jumpHeight=0;this.jumpVelocity=0;
    actor.reaction={kind,elapsed:0,duration};
    actor.play(REACTION_POSES[kind]??'idle_look_around',0.12);
    if(partner&&this.remotePartner){
      const dx=partner.holder.position.x-actor.holder.position.x;const dz=partner.holder.position.z-actor.holder.position.z;
      if(Math.hypot(dx,dz)>0.001){const facing=Math.atan2(dx,dz);actor.holder.rotation.y=facing;if(id===this.activeId)this.heading=facing;}
    }
    actor.model.rotation.set(0,0,0);
    return true;
  }
  cancelReactions(){Object.values(this.actors).forEach((actor)=>{if(actor.reaction){actor.reaction=null;actor.model.rotation.set(0,0,0);actor.play('roam');}});}
  reactionLocked(){return Object.values(this.actors).some((actor)=>Boolean(actor.reaction)&&!actor.reaction.remote);}
  updateReactions(dt){
    for(const actor of Object.values(this.actors)){
      if(!actor.reaction)continue;
      actor.reaction.elapsed+=dt;
      if(actor.reaction.elapsed>=actor.reaction.duration){actor.reaction=null;actor.model.rotation.set(0,0,0);actor.play('roam');}
    }
  }
  applyReactionPoses(){
    for(const actor of Object.values(this.actors)){
      const reaction=actor.reaction;if(!reaction)continue;
      const t=reaction.elapsed;const energy=Math.min(1,t*6)*Math.min(1,(reaction.duration-t)*4+0.25);
      let rx=0,rz=0;
      if(reaction.kind==='heart'){rz=Math.sin(t*5)*0.045*energy;rx=Math.sin(t*2.5)*0.025*energy;}
      else if(reaction.kind==='smile'){rx=Math.sin(t*12)*0.055*energy;rz=Math.sin(t*6)*0.025*energy;}
      else if(reaction.kind==='sparkle'){rz=Math.sin(t*4)*0.035*energy;rx=Math.sin(t*2)*0.02*energy;}
      else if(reaction.kind==='dance'){rz=Math.sin(t*6.5)*0.09*energy;rx=Math.sin(t*3.2)*0.04*energy;}
      actor.model.rotation.x=rx;actor.model.rotation.z=rz;
    }
  }
  placeCompanion(position,rotation=0){this.companion.holder.position.copy(position);this.companion.holder.rotation.set(0,rotation,0);}
  update(dt,movement,cameraYaw,settings={}){
    this.elapsed+=dt;
    if(this.externalMotion){Object.values(this.actors).forEach((actor)=>actor.mixer.update(dt));return;}
    this.updateReactions(dt);
    const reacting=this.reactionLocked();
    if(!reacting){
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
    }else{
      this.moving=false;
      this.player.holder.position.y=this.baseY+(this.wading?-0.34:0);
    }
    Object.values(this.actors).forEach((actor)=>actor.mixer.update(dt));
    const anyReaction=Object.values(this.actors).some((actor)=>Boolean(actor.reaction));
    if(reacting||anyReaction)this.applyReactionPoses();
    if(!reacting){
      if(this.wading){
        this.player.model.rotation.z=Math.sin(this.elapsed*2.8)*0.06;
        this.player.bones.filter((bone)=>/shoulder|upperarm|arm/i.test(bone.name)).slice(0,2).forEach((bone,index)=>bone.rotateZ(Math.sin(this.elapsed*3)*0.09*(index?1:-1)));
      }else this.player.model.rotation.z=0;
    }
  }
  updateJump(dt){
    this.jumpHeight+=this.jumpVelocity*dt;this.jumpVelocity-=18*dt;
    if(this.jumpHeight<=0||this.jumpVelocity<-20){this.jumpHeight=0;this.jumpVelocity=0;this.jumping=false;if(this.player.pose==='jump')this.player.play('roam');}
  }
  positions(){return {x:this.player.holder.position.x,y:this.player.holder.position.y,z:this.player.holder.position.z};}
  actorPositions(){return Object.fromEntries(Object.entries(this.actors).map(([id,actor])=>[id,{x:actor.holder.position.x,y:actor.holder.position.y,z:actor.holder.position.z}]));}
  dispose(){Object.values(this.actors).forEach((actor)=>{actor.mixer.stopAllAction?.();actor.holder.removeFromParent();});}
}
