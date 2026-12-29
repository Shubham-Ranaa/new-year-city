import { chromium } from '@playwright/test';

const browser = await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page = await browser.newPage();
page.on('pageerror',error=>console.error('PAGE ERROR',error.message));
page.on('console',message=>{if(message.type()==='error'||message.type()==='warning')console.log(message.type(),message.text())});
await page.addInitScript(()=>localStorage.setItem('our-new-year-island:v1',JSON.stringify({version:1,hasSelected:true,selected:'girl',position:{x:0,y:0,z:25},visited:['opening','trailer','selection','roam'],settings:{quality:'low',muted:true}})));
await page.goto('http://127.0.0.1:5173/');
await page.waitForFunction(()=>window.__island?.getState().ready,{timeout:90000});
console.log('FULL STATE',JSON.stringify(await page.evaluate(()=>window.__island.getState()),null,2));
console.log('LIVE RIG',JSON.stringify(await page.evaluate(async()=>{
  const THREE=await import('/node_modules/three/build/three.module.js');
  const {loadCharacters}=await import('/src/characters.js');
  const actors=await loadCharacters(new THREE.Scene());
  const actor=actors.boy;
  const sample=(name)=>{const bone=actor.model.getObjectByName(name);return {name,rotation:bone?.rotation.toArray().slice(0,3),position:bone?.position.toArray()};};
  const before={pelvis:sample('Bip01_Pelvis'),arm:sample('Bip01_R_UpperArm'),spine:sample('Bip01_Spine')};
  actor.play('walk',0);actor.mixer.update(2.5);
  const binding=actor.activeAction._propertyBindings[0]?.binding;
  return {before,after:{pelvis:sample('Bip01_Pelvis'),arm:sample('Bip01_R_UpperArm'),spine:sample('Bip01_Spine')},time:actor.activeAction.time,weight:actor.activeAction.getEffectiveWeight(),binding:binding&&{node:binding.node?.name,path:binding.path,parsedPath:binding.parsedPath},root:actor.model.scale.toArray(),sourceBones:actor.bones.length};
}),null,2));
await page.screenshot({path:'test-results/screenshots/rig-current.png'});
await browser.close();
