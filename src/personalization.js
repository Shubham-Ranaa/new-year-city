import { CONTENT } from './content.js';
import { clamp } from './worldMath.js';

export async function loadContent(url='./letter.json'){
  try{
    const response=await fetch(url);
    if(!response.ok)throw new Error('Letter not found');
    const data=await response.json();
    if(!Array.isArray(data.lines)||data.lines.length<1||data.lines.length>30)throw new Error('Letter lines must be a bounded array.');
    const normalize=(values)=>values.map((line)=>({text:String(typeof line==='string'?line:line.text).slice(0,600),pauseMs:Number.isFinite(line.pauseMs)?clamp(line.pauseMs,0,10000):550}));
    const lines=normalize(data.lines);
    const englishLines=Array.isArray(data.englishLines)&&data.englishLines.length===lines.length?normalize(data.englishLines):lines;
    return {...data,lines,englishLines};
  }catch{
    return {title:'A little something for you',lines:['Dear Shubhiii,','You make every little place feel like home.','Thank you for all our little moments.','Happy New Year. I love you.','Always yours,'],signature:CONTENT.sender};
  }
}

export async function loadPersonalization(url='./island-config.json'){
  try{
    const response=await fetch(url);if(!response.ok)throw new Error('Optional names configuration unavailable.');
    const data=await response.json();const text=(value,fallback,length=60)=>typeof value==='string'&&value.trim()?value.trim().slice(0,length):fallback;
    return {...CONTENT,title:text(data.title,CONTENT.title),girlfriend:text(data.girlfriend,CONTENT.girlfriend,45),sender:text(data.signature,CONTENT.sender,45),intro:text(data.intro,CONTENT.tagline,280)};
  }catch{return {...CONTENT};}
}

export function applyPersonalization(root,ui,content){
  root.title=content.title;
  root.getElementById('loading-title').textContent=content.title;
  root.querySelectorAll('.wordmark b').forEach((el)=>{el.textContent=content.title;});
  const welcome=root.getElementById('welcome-title');
  if(welcome){const name=root.createElement('em');name.textContent=`${content.girlfriend},`;welcome.replaceChildren('Hi ',name,root.createElement('br'),root.documentElement.lang==='hi'?'ye tumhare liye hai.':'this one is for you.');}
  for(const [id,value] of [['finale-title',`${root.documentElement.lang==='hi'?'Naya Saal Mubarak ho':'Happy New Year'}, ${content.girlfriend}`],['finale-sender',`— ${content.sender}, with love.`]]){const el=root.getElementById(id);if(el)el.textContent=value;}
  const letterGirlfriend=root.getElementById('letter-recipient');if(letterGirlfriend)letterGirlfriend.value=content.girlfriend;
  const letterName=root.getElementById('letter-signature');if(letterName)letterName.value=content.sender;
  const ticket=root.querySelector('#character-screen .eyebrow');if(ticket)ticket.textContent=`FOR YOU, ${content.girlfriend.toUpperCase()}, WITH LOVE`;
  if(ui)ui.names=content;
}
