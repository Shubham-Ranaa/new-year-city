import * as THREE from 'three';

const MAX=850;
const vertex=`
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  varying vec3 vColor;
  varying float vAlpha;
  void main(){
    vColor=aColor;vAlpha=aAlpha;
    vec4 mv=modelViewMatrix*vec4(position,1.0);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(aSize*220.0/-mv.z,1.0,18.0);
  }
`;
const fragment=`
  varying vec3 vColor;
  varying float vAlpha;
  void main(){
    float d=length(gl_PointCoord-0.5)*2.0;
    if(d>1.0)discard;
    float alpha=(1.0-smoothstep(0.05,1.0,d))*vAlpha;
    // HDR output: additive particles exceed 1.0 in linear light so bloom picks
    // them up; OutputPass tone maps them back into a soft bright glow.
    gl_FragColor=vec4(vColor*2.6,alpha);
  }
`;

export class Fireworks {
  constructor(scene){this.scene=scene;this.particles=Array.from({length:MAX},()=>({age:99,life:1,position:[0,0,0],velocity:[0,0,0],color:[1,1,1]}));this.cursor=0;this.elapsed=0;this.spawnTimer=0;this.active=false;
    this.geometry=new THREE.BufferGeometry();this.geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(MAX*3),3));this.geometry.setAttribute('aColor',new THREE.BufferAttribute(new Float32Array(MAX*3),3));this.geometry.setAttribute('aAlpha',new THREE.BufferAttribute(new Float32Array(MAX),1));this.geometry.setAttribute('aSize',new THREE.BufferAttribute(new Float32Array(MAX),1));
    this.material=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending});
    this.points=new THREE.Points(this.geometry,this.material);this.points.frustumCulled=false;this.points.renderOrder=5;scene.add(this.points);
  }
  burst(position,color='#ffc08e',count=56,spread=1,heart=false){
    const tint=new THREE.Color(color);
    for(let i=0;i<count;i+=1){
      const p=this.particles[this.cursor];this.cursor=(this.cursor+1)%MAX;
      const theta=i/count*Math.PI*2;const phi=heart?Math.PI/2:Math.acos(1-2*(i+0.5)/count);
      let x=Math.sin(phi)*Math.cos(theta),y=Math.cos(phi),z=Math.sin(phi)*Math.sin(theta);
      if(heart){x=16*Math.pow(Math.sin(theta),3)/16;y=(13*Math.cos(theta)-5*Math.cos(2*theta)-2*Math.cos(3*theta)-Math.cos(4*theta))/16;z*=0.08;}
      p.position=[position.x,position.y,position.z];p.velocity=[x*spread*(heart?12:9),y*spread*(heart?11:9),z*spread*(heart?1.7:9)];p.color=[tint.r,tint.g,tint.b];p.age=0;p.life=1.8+Math.random()*1.4;
    }
  }
  start(){this.active=true;this.elapsed=0;this.spawnTimer=0;}
  update(dt,reducedMotion=false,quality='low'){
    if(this.active){
      this.elapsed+=dt;this.spawnTimer+=dt;
      const rate=reducedMotion?2.1:quality==='high'?0.52:0.85;
      if(this.spawnTimer>rate){this.spawnTimer=0;const a=this.elapsed*1.7;this.burst(new THREE.Vector3(Math.sin(a)*29,30+Math.sin(a*0.8)*13,-20-Math.sin(a*0.54)*18),['#ffd38a','#eaa2c5','#a4d7dc','#ffa986'][Math.floor(this.elapsed)%4],quality==='high'?90:52,reducedMotion?0.65:1);}
      if(this.elapsed>3&&Math.floor(this.elapsed*1.5)!==Math.floor((this.elapsed-dt)*1.5)&&this.elapsed%4<1)this.burst(new THREE.Vector3(14,36,-37),'#ffdab9',65,1,true);
    }
    const positions=this.geometry.attributes.position.array,colors=this.geometry.attributes.aColor.array,alphas=this.geometry.attributes.aAlpha.array,sizes=this.geometry.attributes.aSize.array;
    let count=0;
    for(const p of this.particles){
      if(p.age>=p.life)continue;p.age+=dt;if(p.age>=p.life)continue;
      p.position[0]+=p.velocity[0]*dt;p.position[1]+=p.velocity[1]*dt;p.position[2]+=p.velocity[2]*dt;p.velocity[1]-=3.7*dt;
      const drag=Math.pow(0.77,dt);p.velocity[0]*=drag;p.velocity[1]*=drag;p.velocity[2]*=drag;
      const slot=count*3;positions[slot]=p.position[0];positions[slot+1]=p.position[1];positions[slot+2]=p.position[2];colors[slot]=p.color[0];colors[slot+1]=p.color[1];colors[slot+2]=p.color[2];alphas[count]=Math.max(0,1-p.age/p.life);sizes[count]=0.55+1.2*(1-p.age/p.life);count+=1;
    }
    this.geometry.setDrawRange(0,count);for(const name of ['position','aColor','aAlpha','aSize'])this.geometry.attributes[name].needsUpdate=true;
  }
  stop(){this.active=false;}
  dispose(){this.points.removeFromParent();this.geometry.dispose();this.material.dispose();}
}
