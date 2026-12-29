import * as THREE from 'three';
import { clamp, clampBoat } from './worldMath.js';

export function stepBoat(state, movement, dt) {
  const heading=state.heading+movement.x*dt*0.83*(0.55+Math.min(1,Math.abs(state.speed)/2));
  const throttle=-movement.y;
  const speed=clamp((state.speed+throttle*dt*2.8)*Math.pow(0.65,dt),-2,6);
  const desired={x:state.x+Math.sin(heading)*speed*dt,z:state.z+Math.cos(heading)*speed*dt};
  const outer=clampBoat(desired);
  const maxRadius=132;
  if(outer.radius>maxRadius)return {x:state.x,z:state.z,heading,speed:0};
  const onJetty=Math.abs(outer.x-5)<3.7 && outer.z>=96 && outer.z<=105;
  if(outer.radius<103&&!onJetty)return {x:state.x,z:state.z,heading,speed:0};
  return {x:outer.x,z:outer.z,heading,speed};
}

export class BoatRide {
  constructor(characters, island) {this.characters=characters;this.island=island;this.boat=island.boat;}
  enter(){
    this.characters.externalMotion=true;this.state={x:5,z:104,heading:0,speed:0};this.elapsed=0;
    this.boat.group.position.set(5,-0.18,104);this.boat.group.rotation.set(0,0,0);
    this.place();this.characters.player.play('sit');this.characters.companion.play('sit');
  }
  place(){
    // The holders already inherit the boat's transform; keep seat positions local.
    this.characters.player.holder.position.set(-0.51,0.68,-0.9);
    this.characters.companion.holder.position.set(0.51,0.68,-0.9);
    this.characters.player.holder.rotation.set(0,0,0);
    this.characters.companion.holder.rotation.set(0,0,0);
  }
  update(dt,movement){
    this.elapsed+=dt;this.state=stepBoat(this.state,movement,dt);this.place();
    const boat=this.boat.boat??this.boat.group;
    boat.position.set(this.state.x,-0.18+Math.sin(this.elapsed*1.8)*0.045,this.state.z);
    boat.rotation.y=this.state.heading;boat.rotation.z=Math.sin(this.elapsed*1.3)*0.012;
    this.boat.wake.visible=Math.abs(this.state.speed)>0.15;
    this.boat.wake.material.opacity=0.09+Math.abs(this.state.speed)/6*0.08;
    Object.values(this.characters.actors).forEach((a)=>a.mixer.update(dt));
    const forward=new THREE.Vector3(Math.sin(this.state.heading),0,Math.cos(this.state.heading));
    return {position:new THREE.Vector3(this.state.x,5.5,this.state.z).addScaledVector(forward,-10.5),target:new THREE.Vector3(this.state.x,1.0,this.state.z).addScaledVector(forward,1.4),fov:54};
  }
  exit(){
    this.characters.detach();this.boat.wake.visible=false;
    this.characters.player.holder.position.set(1.9,0.27,99);
    this.characters.companion.holder.position.set(0.7,0.27,96.5);
    this.characters.player.play('roam');this.characters.companion.play('roam');
    this.boat.group.position.set(5,-0.18,104);this.boat.group.rotation.set(0,0,0);
  }
}
