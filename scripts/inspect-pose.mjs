import fs from 'node:fs/promises';
import * as THREE from 'three';
import { loadCharacters } from '../src/characters.js';
const manifest=JSON.parse(await fs.readFile('public/models/manifest.json','utf8'));
globalThis.self=globalThis;
globalThis.ProgressEvent=class extends Event { constructor(type,init={}){super(type);this.lengthComputable=init.lengthComputable??false;this.loaded=init.loaded??0;this.total=init.total??0;} };
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
const NativeRequest=globalThis.Request;
globalThis.Request=class extends NativeRequest {
  constructor(input, options){super(typeof input==='string'?new URL(input,'http://127.0.0.1:5173/').href:input,options);}
};
const nativeFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=async(url,options)=>{const absolute=new URL(url instanceof NativeRequest?url.url:url,'http://127.0.0.1:5173/').href;console.log('FETCH',absolute);return nativeFetch(absolute,options);};
const scene=new THREE.Scene();const actors=await loadCharacters(new THREE.Scene());
const v=new THREE.Vector3();
function bounds(actor) {
  actor.holder.updateMatrixWorld(true);
  const result={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
  actor.model.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    const p=o.geometry.attributes.position;
    const step=Math.max(1,Math.floor(p.count/1500));
    for(let i=0;i<p.count;i+=step){o.getVertexPosition(i,v);v.applyMatrix4(o.matrixWorld);for(const [axis,index] of [['x',0],['y',1],['z',2]]){result.min[index]=Math.min(result.min[index],v[axis]);result.max[index]=Math.max(result.max[index],v[axis]);}}
  });
  result.height=result.max[1]-result.min[1];return result;
}
for(const id of ['girl','boy']){
  const actor=actors[id];
  const samples=[];
  for(const pose of ['roam','walk','sit']){
    actor.play(pose,0);
    for(const seconds of [0,0.1,0.5,1.5]){
      actor.mixer.update(seconds);scene.updateMatrixWorld(true);
      const bone=actor.model.getObjectByName('Bip01_Pelvis');
      samples.push({pose,seconds,modelQuaternion:actor.model.quaternion.toArray(),pelvisPosition:bone.position.toArray(),pelvisQuaternion:bone.quaternion.toArray(),bounds:bounds(actor)});
    }
  }
  console.log(JSON.stringify({id,scale:actor.model.scale.toArray(),position:actor.model.position.toArray(),bones:actor.bones.length,samples},null,2));
}
