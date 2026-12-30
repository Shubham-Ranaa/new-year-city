import * as THREE from 'three';
import { clamp } from './worldMath.js';

// The sea is a ring around the island: the hull stays off the beaches and inside
// the outer sailing limit. The only exception is the dock bay where the boat waits.
export const BOAT_WATER = Object.freeze({ minRadius: 111, maxRadius: 132 });
const DOCK_BAY = Object.freeze({ x: 5, halfWidth: 3.7, zMin: 101, zMax: 112 });

export function stepBoat(state, movement, dt) {
  const heading=state.heading-movement.x*dt*0.83*(0.55+Math.min(1,Math.abs(state.speed)/2));
  const throttle=-movement.y;
  const speed=clamp((state.speed+throttle*dt*2.8)*Math.pow(0.65,dt),-2,6);
  const desired={x:state.x+Math.sin(heading)*speed*dt,z:state.z+Math.cos(heading)*speed*dt};
  const radius=Math.hypot(desired.x,desired.z);
  const inDockBay=Math.abs(desired.x-DOCK_BAY.x)<DOCK_BAY.halfWidth&&desired.z>=DOCK_BAY.zMin&&desired.z<=DOCK_BAY.zMax;
  if(radius>BOAT_WATER.maxRadius)return {x:state.x,z:state.z,heading,speed:0};
  if(radius<BOAT_WATER.minRadius&&!inDockBay)return {x:state.x,z:state.z,heading,speed:0};
  return {x:desired.x,z:desired.z,heading,speed};
}

export class BoatRide {
  constructor(characters, island) {this.characters=characters;this.island=island;this.boat=island.boat;}
  enter(){
    this.characters.externalMotion=true;this.state={x:5,z:104,heading:0,speed:0};this.elapsed=0;
    this.boat.group.position.set(5,-0.18,104);this.boat.group.rotation.set(0,0,0);
    const holders=[this.characters.player.holder,this.characters.companion.holder];
    this.holderParents=holders.map((holder)=>holder.parent??null);
    holders.forEach((holder)=>this.boat.group.add(holder));
    this.place();this.characters.player.play('sit');this.characters.companion.play('sit');
  }
  place(){
    // The holders already inherit the boat's transform; keep seat positions local.
    this.characters.player.holder.position.set(-0.51,0.68,-0.9);
    this.characters.companion.holder.position.set(0.51,0.68,-0.9);
    this.characters.player.holder.rotation.set(0,0,0);
    this.characters.companion.holder.rotation.set(0,0,0);
  }
  update(dt,movement,settings={},orbit={}){
    this.elapsed+=dt;this.state=stepBoat(this.state,movement,dt);this.place();
    const boat=this.boat.boat??this.boat.group;
    boat.position.set(this.state.x,-0.18+Math.sin(this.elapsed*1.8)*0.045,this.state.z);
    boat.rotation.y=this.state.heading;boat.rotation.z=Math.sin(this.elapsed*1.3)*0.012;
    this.boat.wake.visible=Math.abs(this.state.speed)>0.15;
    this.boat.wake.material.opacity=0.09+Math.abs(this.state.speed)/6*0.08;
    Object.values(this.characters.actors).forEach((a)=>a.mixer.update(dt));
    const forward=new THREE.Vector3(Math.sin(this.state.heading),0,Math.cos(this.state.heading));
    const target=new THREE.Vector3(this.state.x,1.1,this.state.z).addScaledVector(forward,1.4);
    // Free-look chase camera: defaults directly behind the boat, but drag orbits
    // all the way around the bow even while sailing at full speed.
    const yaw=this.state.heading+Math.PI+(Number.isFinite(orbit.yaw)?orbit.yaw:0);
    const pitch=Math.min(1.2,Math.max(-0.35,0.389+(Number.isFinite(orbit.pitch)?orbit.pitch:0)));
    const zoom=Math.min(1.8,Math.max(0.55,Number.isFinite(orbit.zoom)?orbit.zoom:1));
    const distance=11.35*zoom;
    const position=target.clone().add(new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(distance));
    return {position,target,fov:54};
  }
  exit(){
    this.characters.detach();this.boat.wake.visible=false;
    const holders=[this.characters.player.holder,this.characters.companion.holder];
    holders.forEach((holder,index)=>{const parent=this.holderParents?.[index];if(parent)parent.add(holder);});
    this.holderParents=null;
    this.characters.player.holder.position.set(1.9,0.27,99);
    this.characters.companion.holder.position.set(0.7,0.27,96.5);
    this.characters.player.holder.rotation.set(0,0,0);this.characters.companion.holder.rotation.set(0,0,0);
    this.characters.player.play('roam');this.characters.companion.play('roam');
    this.boat.group.position.set(5,-0.18,104);this.boat.group.rotation.set(0,0,0);
  }
}
