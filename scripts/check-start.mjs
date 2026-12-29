import { chromium } from '@playwright/test';
const browser = await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
const page=await browser.newPage({viewport:{width:960,height:640}});
page.on('pageerror',e=>console.log('PAGEERROR',e.stack));
page.on('console',msg=>{if(['error','warning'].includes(msg.type()))console.log('CONSOLE',msg.type(),msg.text());});
page.on('requestfailed',r=>console.log('REQUEST_FAILED',r.url(),r.failure()));
page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url());});
await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
try{
await page.waitForFunction(()=>document.querySelector('#start-button')?.disabled===false||!document.querySelector('#boot-error')?.hidden,null,{timeout:40000});
}catch(e){console.log('TIMEOUT');}
console.log('RESULT',await page.evaluate(()=>({ready:document.querySelector('#start-button')?.disabled===false,error:document.querySelector('#boot-error')?.textContent,loading:document.querySelector('#loading-status')?.textContent,state:window.__island?.getState(),characterExists:!!document.querySelector('#character-select'),characters:document.querySelector('#character-select')?.outerHTML,settings:document.querySelector('#settings-form')?.innerHTML.slice(0,3000),ids:[...document.querySelectorAll('[id]')].map(el=>el.id),scripts:[...document.scripts].map(s=>s.src)})));
await page.screenshot({path:'test-results/current-start.png'});
await browser.close();
