import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:720,height:640}});
page.setDefaultTimeout(90000);
page.on('console',message=>{if(['error','warning'].includes(message.type()))console.log('CONSOLE',message.type(),message.text());});
page.on('crash',()=>console.log('PAGE_CRASH'));
try {
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#start-button')?.disabled===false);
  await page.getByTestId('start').click();
  await page.getByTestId('continue').click();
  await page.getByTestId('skip-trailer').click();
  await page.evaluate(()=>localStorage.setItem('our-new-year-island:v1',JSON.stringify({version:1,hasSelected:false,introSeen:false,selected:'boy',position:{x:20,y:0,z:88},pov:'third',settings:{quality:'low',language:'en',muted:true,reducedMotion:false}})));
  await page.getByTestId('select-boy').click();
  await page.waitForFunction(()=>{const s=window.__island?.getState();return s?.mode==='roam'&&s.character==='boy';});
  const state=await page.evaluate(()=>window.__island.getState());
  await fs.writeFile('test-results/male-water-after.json',JSON.stringify(state,null,2));
  console.log('MALE_AFTER',JSON.stringify({mode:state.mode,character:state.character,position:state.position,wading:state.wading,camera:state.camera,boy:state.rig.boy,girl:state.rig.girl},null,2));
  await page.screenshot({path:'test-results/screenshots/male-water-after.png',timeout:90000});
  assert.equal(state.wading,true,'the test must actually exercise water-side rendering');
  assert.equal(state.rig.boy.modelRotation[0],0,'male must remain upright');
  assert.ok(state.rig.boy.head[1]>state.rig.boy.pelvis[1]+0.45,'head must remain above the pelvis in world space');
  await page.locator('#settings-button').click();
  await page.locator('#character-select').selectOption('girl');
  await page.locator('#settings-dialog').evaluate(dialog=>dialog.close());
  const girl=await page.evaluate(()=>window.__island.getState());
  assert.equal(girl.rig.boy.modelRotation[0],0);
  assert.equal(girl.rig.boy.modelRotation[2],0);
  await page.locator('#settings-button').click();
  await page.locator('#character-select').selectOption('boy');
  await page.locator('#settings-dialog').evaluate(dialog=>dialog.close());
  const restored=await page.evaluate(()=>window.__island.getState());
  assert.equal(restored.rig.boy.modelRotation[0],0);
  assert.equal(restored.rig.boy.modelRotation[2],0);
  console.log('MALE_VALIDATION_PASSED',JSON.stringify({wadingRotation:state.rig.boy.modelRotation,headY:state.rig.boy.head[1],pelvisY:state.rig.boy.pelvis[1],switchRotation:restored.rig.boy.modelRotation}));
} catch(error) {
  console.log('STATE_AT_FAILURE',JSON.stringify(await page.evaluate(()=>({state:window.__island?.getState?.(),screen:document.querySelector('#screen-loading')?.textContent?.trim(),startDisabled:document.querySelector('#start-button')?.disabled,dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.id)})),null,2));
  await page.screenshot({path:'test-results/screenshots/male-validation-failure.png',timeout:45000}).catch(()=>{});
  throw error;
} finally {
  await browser.close();
}
