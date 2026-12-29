import { test, expect } from '@playwright/test';

const browserOptions={args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox']};
const gameState=(page)=>page.evaluate(()=>window.__island?.getState());
async function waitMode(page,mode){await expect.poll(async()=>(await gameState(page))?.mode,{timeout:45000}).toBe(mode);}
async function ready(page){await page.goto('/');await expect(page.getByTestId('start')).toBeEnabled({timeout:90000});await page.getByTestId('start').click();await waitMode(page,'roam');}
async function travel(page,spot,activity){await page.locator(`[data-travel="${spot}"]:visible`).first().click();await expect(page.getByTestId('interact')).toBeVisible({timeout:45000});await page.getByTestId('interact').click();await expect.poll(async()=>(await gameState(page))?.activity,{timeout:45000}).toBe(activity);}
async function leave(page){await page.getByTestId('activity-primary').click();await waitMode(page,'roam');}
async function shot(page,name){await page.screenshot({path:`test-results/screenshots/${name}.png`});}

test.describe('mobile-first game and local memories',()=>{
    test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  test('touch layout, activities, bilingual settings, saved photos and reset',async({page})=>{
    test.setTimeout(420000);
    await page.setDefaultTimeout(60000);
    const context=page.context();
    await context.addInitScript(()=>{
      if(!localStorage.getItem('our-new-year-island:v1'))localStorage.setItem('our-new-year-island:v1',JSON.stringify({version:1,hasSelected:true,selected:'girl',introSeen:true,pov:'third',position:{x:0,y:0,z:38},settings:{language:'hi',music:0.55,effects:0.8,sensitivity:1,joystickSize:1,quality:'low',muted:true,reducedMotion:false}}));
    });
    await page.setViewportSize({width:390,height:844});
    const errors=[];
    await page.addInitScript(()=>{window.addEventListener('unhandledrejection',event=>console.error('UNHANDLED_REJECTION',event.reason?.stack||event.reason));});
    page.on('pageerror',(error)=>{errors.push(error.message);console.error('PAGE_ERROR',error.stack);});
    page.on('console',(message)=>{if(message.type()==='error')console.error('CONSOLE',message.text());});
    await page.setDefaultTimeout(60000);
    await ready(page);
    await page.locator('#pov-button').tap();
    expect((await gameState(page)).pov).toBe('first');
    await page.locator('#pov-button').tap();
    expect((await gameState(page)).pov).toBe('third');
    await page.locator('#help-button').tap();await expect(page.locator('#help-dialog')).toBeVisible();
    await shot(page,'mobile-06-help');await page.locator('#help-close').tap();
    await page.locator('#settings-button').tap();
    await page.locator('#language').selectOption('en');
    await expect(page.locator('#settings-dialog h1,#settings-dialog h2')).first().toContainText('Make it yours');
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('our-new-year-island:v1')).settings.language)).toBe('en');
    await shot(page,'mobile-07-settings');
    await page.locator('#language').selectOption('hi');
    await expect(page.locator('#settings-dialog h1,#settings-dialog h2')).first().toContainText('Hamari pasand');
    await shot(page,'mobile-08-settings-hi');
    await page.locator('#character-select').selectOption('boy');
    await expect.poll(async()=>(await gameState(page)).character).toBe('boy');
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('our-new-year-island:v1')).selected)).toBe('boy');
    await page.locator('#character-select').selectOption('girl');
    await expect.poll(async()=>(await gameState(page)).character).toBe('girl');
    await page.locator('#settings-dialog button[value="close"]').tap();

    await travel(page,'boat','boat');
    const boat=await gameState(page);
    await page.keyboard.down('w');await page.waitForTimeout(1300);await page.keyboard.up('w');
    await shot(page,'mobile-09-boat');await leave(page);

    await travel(page,'bench','bench');
    await expect(page.locator('#letter-scene')).toBeVisible({timeout:45000});
    await expect(page.locator('#letter-lines p').first()).toContainText('Shubhiii',{timeout:45000});
    await shot(page,'mobile-10-letter');
    await page.locator('#letter-reveal').tap();
    await expect(page.locator('#letter-close')).toBeVisible({timeout:30000});
    await page.locator('#letter-close').tap();await waitMode(page,'roam');

    await travel(page,'balloon','balloon');
    for(const id of ['balloon-forward','balloon-back','balloon-left','balloon-right','activity-up','activity-down'])await expect(page.locator(`#${id}`)).toBeVisible();
    expect((await gameState(page)).balloon?.altitude).toBe(0);
    await page.waitForTimeout(600);
    expect((await gameState(page)).balloon?.altitude).toBe(0);
    await page.locator('#activity-up').dispatchEvent('pointerdown',{pointerId:1,pointerType:'touch',isPrimary:true,buttons:1});
    await expect.poll(async()=>(await gameState(page)).balloon?.altitude,{timeout:20000}).toBeGreaterThan(0.3);
    await page.locator('#activity-up').dispatchEvent('pointerup',{pointerId:1,pointerType:'touch',isPrimary:true});
    await shot(page,'mobile-11-balloon');await leave(page);
    await waitMode(page,'roam');
    await expect(page.locator('#activity-hud')).toBeHidden();

    await travel(page,'dance','dance');await page.waitForTimeout(500);await shot(page,'mobile-12-dance');await leave(page);

    await page.locator('#camera-button').tap();await waitMode(page,'photo');
    const downloadEvent=page.waitForEvent('download');await page.getByTestId('shutter').tap();
    expect((await downloadEvent).suggestedFilename()).toMatch(/\.png$/);
    await page.locator('#close-photo').tap();await waitMode(page,'roam');
    await page.locator('#gallery-button').tap();await expect(page.locator('#gallery-dialog')).toBeVisible();
    await expect(page.locator('#gallery-content img')).toHaveCount(1);
    await page.reload();await page.getByTestId('start').click();await waitMode(page,'roam');
    await page.locator('#gallery-button').tap();
    await expect(page.locator('#gallery-content img')).toHaveCount(1);
    await page.locator('#gallery-close').tap();
    await page.locator('#settings-button').tap();
    page.once('dialog',(dialog)=>dialog.accept());
    await page.locator('#reset-save').tap();
    await page.getByTestId('start').waitFor({state:'visible',timeout:90000});
    expect(await page.evaluate(()=>localStorage.getItem('our-new-year-island:v1'))).not.toBeNull();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('our-new-year-island:v1')).hasSelected)).toBe(false);
    await page.getByTestId('start').click();
    await page.getByTestId('skip-trailer').click();
    await page.getByTestId('select-girl').click();await waitMode(page,'roam');
    await page.locator('#settings-button').tap();await page.locator('#language').selectOption('en');
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('our-new-year-island:v1')).settings.language)).toBe('en');
    expect(errors).toEqual([]);
    test.info().annotations.push({type:'platform',description:'Chromium mobile viewport/touch emulation; not a physical-device performance measurement.'});
  });
});
