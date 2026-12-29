import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';

const labels=['For every laugh.','Your little magic.','My favourite hello.','Our kind of forever.','You + me.','One lovely evening.','The little things.','My favourite person.','To a thousand more.'];
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();
  await page.setViewportSize({width:900,height:620});
  await page.setContent('<meta charset="utf-8"><title>Original memory placeholders</title>');
  const files=await page.evaluate((labels)=>labels.map((label,index)=>{
    const canvas=document.createElement('canvas');canvas.width=900;canvas.height=620;
    const ctx=canvas.getContext('2d');
    const palette=[['#cba995','#42525f'],['#bc9fa9','#354d60'],['#ccbda0','#516570'],['#9da6ac','#394157']][index%4];
    const gradient=ctx.createLinearGradient(0,0,900,620);gradient.addColorStop(0,palette[0]);gradient.addColorStop(1,palette[1]);ctx.fillStyle=gradient;ctx.fillRect(0,0,900,620);
    ctx.globalAlpha=.09;for(let i=0;i<40;i++){ctx.fillStyle='#ffecce';ctx.beginPath();ctx.arc((i*277)%900,(i*139)%620,1+i%4,0,Math.PI*2);ctx.fill();}
    ctx.globalAlpha=.18;ctx.strokeStyle='#ffe9c8';ctx.lineWidth=1;ctx.beginPath();ctx.arc(750,165,210,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(750,165,235,0,Math.PI*2);ctx.stroke();
    ctx.globalAlpha=.8;ctx.font='100px Georgia';ctx.fillStyle='#ffe7cb';ctx.textAlign='center';ctx.fillText('♡',450,315);
    ctx.globalAlpha=1;ctx.fillStyle='#fff0dd';ctx.font='italic 47px Georgia';ctx.fillText(label,450,430);
    ctx.fillStyle='#f5d6b3';ctx.font='14px sans-serif';ctx.fillText(`A PLACE FOR OUR MEMORY  ${String(index+1).padStart(2,'0')}`,450,540);
    return canvas.toDataURL('image/webp',0.9).split(',')[1];
  }),labels);
  await Promise.all(files.map((data,index)=>fs.writeFile(`public/photos/memory-${String(index+1).padStart(2,'0')}.webp`,Buffer.from(data,'base64'))));
  console.log(`Generated ${files.length} original local placeholder photos (${(await Promise.all(files.map((_,i)=>fs.stat(`public/photos/memory-${String(i+1).padStart(2,'0')}.webp`)))).reduce((total,file)=>total+file.size,0)} bytes)`);
}finally{await browser.close();}
