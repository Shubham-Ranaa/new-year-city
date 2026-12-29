import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const files=['Female_Party_01.low.glb','Business_Male_02.low.glb','rocketbox-anims-female.glb','rocketbox-anims-male.glb'];
for(const file of files){
  const buffer=await readFile(resolve('public/models',file));
  if(buffer.readUInt32LE(0)!==0x46546c67||buffer.readUInt32LE(12)>buffer.length)throw new Error(`Invalid GLB: ${file}`);
  const json=JSON.parse(buffer.subarray(20,20+buffer.readUInt32LE(12)).toString('utf8'));
  const joints=json.skins?.[0]?.joints?.map((index)=>json.nodes[index]?.name)??[];
  const clips=json.animations?.map((clip)=>clip.name)??[];
  console.log(JSON.stringify({file,bytes:buffer.length,nodes:json.nodes?.length,meshes:json.meshes?.length,joints:joints.length,clipCount:clips.length,clips,firstNodes:json.nodes?.slice(0,9),firstJoints:joints.slice(0,15)},null,2));
}
