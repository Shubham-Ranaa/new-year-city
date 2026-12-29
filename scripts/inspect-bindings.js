import fs from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PropertyBinding } from 'three';

globalThis.self=globalThis;
globalThis.createImageBitmap=async ()=>({width:1,height:1,close(){}});

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const gender of ['female','male']) {
  const source=await fs.readFile(`public/models/rocketbox-anims-${gender}.glb`);
  const rig=await loader.parseAsync(source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength),'');
  console.log(`LIBRARY ${gender}: ${rig.animations.length} tracks summary`);
  const pose=rig.animations.find(c=>c.name==='idle');
  console.log(JSON.stringify({duration:pose.duration, trackCount:pose.tracks.length,types:Object.fromEntries(['position','quaternion','scale'].map(type=>[type,pose.tracks.filter(t=>t.name.endsWith('.'+type)).length])),samples:pose.tracks.slice(0,6).map(track=>({name:track.name,values:Array.from(track.values.slice(0,8))}))},null,2));
  const names=[];rig.scene.traverse(o=>{if(o.isBone)names.push(o.name)});
  console.log('LIBRARY BONES',JSON.stringify(names.slice(0,10)));
}
const source=await fs.readFile('public/models/Business_Male_02.low.glb');
const rig=await loader.parseAsync(source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength),'');
const names=[];rig.scene.traverse(o=>{if(o.isBone)names.push(o.name)});
console.log('MODEL BONES',JSON.stringify(names.slice(0,10)));
const animations=await loader.parseAsync((await fs.readFile('public/models/rocketbox-anims-male.glb')).buffer.slice(0),'');
const idle=animations.animations.find(c=>c.name==='idle');
const matched=idle.tracks.filter(track=>names.includes(PropertyBinding.parseTrackName(track.name).nodeName));
console.log('MATCHING TRACKS',matched.length,'OF',idle.tracks.length);
console.log('UNMATCHED',idle.tracks.filter(track=>!names.includes(PropertyBinding.parseTrackName(track.name).nodeName)).map(track=>track.name));
console.log('MODEL ROOT',rig.scene.children.map(o=>({name:o.name,position:o.position.toArray(),scale:o.scale.toArray()})));
process.exit(0);
