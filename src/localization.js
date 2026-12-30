import { CONTENT } from './content.js';

export const UI_COPY = {
  hi: {
    'start-button': 'Hamari kahani shuru karein ↗', resume: 'Hamari kahani aage badhaayein →',
    'continue-button': 'Mere saath chalo →', 'skip-trailer': 'Intro skip karein ↗', 'choose-boy': 'Boy ke roop mein chuno', 'choose-girl': 'Girl ke roop mein chuno',
    'character-title': 'Apna character chuno', 'character-subtitle': 'Chinta mat karo — kabhi bhi dono ke beech switch kar sakte ho.',
    'map-caption': 'HAMARA CHHOTA SA ISLAND', 'location-label': 'Ek chhota si duniya. Zindagi bhar ki hum.',
    'guide-title': 'Chalo, ghoomte hain.', 'help-title': 'Thodi si madad', 'settings-title': 'Hamari pasand',
    'settings-close': 'Island par wapas ↗', 'settings-title-short': 'Apna game', 'exit-photo': 'Photo mode se bahar', 'gallery-button': 'Hamari yaadein',
    'open-settings': 'Settings', 'open-help': 'Controls aur madad', 'language-label': 'Language / Bhasha',
    'boat-guide':'Boat: joystick ya W / S speed ke liye; direction ke liye A / D.', 'balloon-guide':'Balloon: W A S D / arrows se aage–peeche aur left–right; R / Q se upar–neeche. Ya screen ke six buttons hold karo.', 'bike-guide':'Bicycle: W / S ya joystick se pedal aur brake; A / D se turn. Drag se camera ghoomao.',
    'memory-guide':'Hamari photos: shuffle karo', 'games-wander-guide':'WASD / arrows se chalo. Mouse drag se camera ghoomao.',
    'settings-intro':'Music, controls aur graphics — apne hisaab se.', 'guide-controls':'Chalne ke liye',
    'guide-interact':'Cheezon ke paas', 'guide-camera':'Photo mode', 'guide-pov':'Nazariya badlo',
    'guide-keyboard':'Keyboard / camera', 'guide-touch':'Touch controls', 'guide-note':'Har jagah camera available hai. Menu se Midnight preview dekha ja sakta hai.',
    'memory-text':'Hamari yaadein', 'ticket-kicker':'TUMHARE LIYE, SHUBHIII, PYAAR SE', 'credits':'= Made with love, by SHUBHAM',
  },
  en: {
    'start-button':'Begin our story ↗', resume:'Continue our story →', 'continue-button':'Come away with me →', 'skip-trailer':'Skip the intro ↗',
    'choose-boy':'Play as Boy', 'choose-girl':'Play as Girl', 'character-title':'Choose your character', 'character-subtitle':"Don't worry — you can switch between us anytime.",
    'map-caption':'OUR LITTLE ISLAND', 'location-label':'A little island. A lifetime of us.',
    'guide-title':"Let's wander.", 'help-title':'A little help', 'settings-title':'Make it yours', 'settings-close':'Back to our island ↗',
    'settings-title-short':'Your game', 'exit-photo':'Exit photo mode', 'gallery-button':'Our memories', 'open-settings':'Settings', 'open-help':'Controls & help',
    'language-label':'Language / Bhasha', 'boat-guide':'Boat: joystick or W / S for speed; A / D to turn.', 'balloon-guide':'Balloon: WASD / arrows for forward–back and left–right; R / Q for up–down. Or hold the six on-screen buttons.', 'bike-guide':'Bicycle: W / S or the joystick to pedal and brake; A / D to turn. Drag to look around.',
    'memory-guide':'Our photos: shuffle your private capture gallery', 'games-wander-guide':'Move with WASD / arrows. Drag to look around.', 'settings-intro':'Music, controls and graphics, just how you like them.',
    'guide-controls':'To move', 'guide-interact':'Nearby things', 'guide-camera':'Photo mode', 'guide-pov':'Change perspective', 'guide-keyboard':'Keyboard / camera', 'guide-touch':'Touch controls',
    'guide-note':'The camera is available anywhere. A clearly labelled Midnight preview is in Settings.', 'memory-text':'Our memories',
    'ticket-kicker':'FOR YOU, SHUBHIII, WITH LOVE', 'credits':'Made with love, by SHUBHAM',
  },
};

const ACTIVITY_COPY = {
  hi: {
    boat:['SAATH, SAMUNDAR AUR THODA SUKOON.','Duniya ruk jaane do.','Joystick ya W / S se speed, A / D se direction.','Dock par wapas'],
    bike:['DO PEDAL, THODI SI HAWA.','Chalo thoda ghoom aayein.','Joystick ya W / S se pedal aur brake; A / D se turn. Drag se camera ghoomao.','Bicycle se utrein'],
    balloon:['SABSE PYAARA VIEW.','Upar hum dono.','Aage–peeche, left–right aur upar–neeche ke buttons dabakar hold karo. Chhodne par balloon wahin rukta hai.','Yahin land karein'],
    bench:['SHAAM, SAMUNDAR AUR KUCHH BAATEIN.','Dil ki baat, tumhare liye.','Ek letter jo main hamesha tumse kehna chahta tha.','Wapas saath chalein'],
    dance:['SIRF YE GAANA. SIRF HUM.','Ek dance, mere saath?','Koi steps yaad nahi rakhne. Bas saath raho.','Phir se ghoomte hain'],
  },
  en: {
    boat:['AFLOAT, TOGETHER.','Let the world wait.','Joystick or W / S for speed. Turn with A / D.','Return to dock'],
    bike:['TWO PEDALS, A LITTLE BREEZE.','Shall we go for a ride?','Pedal and brake with W / S or the joystick. Turn with A / D. Drag to look around.','Step off the bicycle'],
    balloon:['OUR FAVOURITE VIEW.','Up, up & away.','Hold Forward/Back, Left/Right and Up/Down to fly. Let go and the balloon stays still.','Land here'],
    bench:['SUNSET, AND A FEW WORDS.','Words from my heart.','A letter I always meant to write.','Back to our sunset'],
    dance:['JUST THIS SONG. JUST US.','May I have this dance?','No steps to get right. Just stay a little longer.','One more wander'],
  },
};

/** Only constant UI strings are replaced; never user-entered text or names injected as HTML. */
export function translateUI(lang='hi', names=CONTENT, root=document) {
  const text=UI_COPY[lang]??UI_COPY.en;
  for(const [id,value] of Object.entries(text)){
    if(['resume','settings-title-short','settings-intro','guide-controls','guide-interact','guide-camera','guide-pov','guide-keyboard','guide-touch','guide-note','memory-text','ticket-kicker','credits','balloon-guide','boat-guide','bike-guide'].includes(id))continue;
    const el=root.getElementById(id);if(el)el.textContent=value;
  }
  root.getElementById('settings-submit')?.setAttribute('aria-label',text['settings-close']);
  for(const [id,label] of [['open-settings','open-settings'],['open-help','open-help'],['gallery-button','gallery-button'],['pov-button','guide-pov']])root.getElementById(id)?.setAttribute('aria-label',text[label]??text['open-settings']);
  root.getElementById('open-help')?.setAttribute('title',text['open-help']);
  for(const [id,selector] of [['settings-title','#settings-dialog h1'],['help-title','#help-dialog h2'],['balloon-guide','[data-travel="balloon"]'],['boat-guide','[data-travel="boat"]'],['bike-guide','[data-travel="bike"]']]){
    const element=root.querySelector(selector);if(element && id.endsWith('guide'))element.title=text[id];
  }
  const settingsTitle=root.querySelector('#settings-dialog h1');if(settingsTitle)settingsTitle.textContent=text['settings-title'];
  root.documentElement.lang=lang;
  root.body.dataset.language=lang;
  root.querySelectorAll('[data-lang-en]').forEach((el)=>{el.textContent=el.dataset[lang==='hi'?'langHi':'langEn'];});
  root.querySelectorAll('[data-travel]').forEach((el)=>{
    const action=el.dataset.travel;const caption=ACTIVITY_COPY[lang]?.[action]?.[3];if(!caption)return;
    const node=[...el.childNodes].reverse().find((node)=>node.nodeType===3);if(node)node.textContent=` ${caption}`;
  });
  return text;
}

export async function loadContent() {
  try{
    const response=await fetch('./island-config.json');if(!response.ok)throw new Error('Optional content file not found');
    const data=await response.json();return {
      ...CONTENT,
      ...(typeof data.title==='string'?{title:data.title.trim().slice(0,60)||CONTENT.title}:{}),
      ...(typeof data.girlfriend==='string'?{girlfriend:data.girlfriend.trim().slice(0,45)||CONTENT.girlfriend}:{}),
      ...(typeof data.signature==='string'?{sender:data.signature.trim().slice(0,45)||CONTENT.sender}:{}),
      ...(typeof data.intro==='string'?{intro:data.intro.trim().slice(0,280)||CONTENT.tagline}:{}),
    };
  }catch{return {...CONTENT};}
}

export function applyContent(root,content=CONTENT){
  root.title=content.title;
  root.getElementById('loading-title').textContent=content.title;
  root.querySelectorAll('.wordmark b').forEach((el)=>{el.textContent=content.title;});
  const welcome=root.getElementById('welcome-title');
  if(welcome){const name=root.createElement('em');name.textContent=`${content.girlfriend},`;welcome.replaceChildren('Hi ',name,root.createElement('br'),'ye tumhare liye hai.');}
  for(const [id,value] of [['finale-title',`Happy New Year, ${content.girlfriend}`],['finale-sender',`— shubham, with love.`]])root.getElementById(id).textContent=value;
  root.querySelectorAll('[data-signature]').forEach((el)=>{el.textContent=content.sender;});
  root.querySelectorAll('[data-girlfriend]').forEach((el)=>{el.textContent=content.girlfriend;});
}

export { ACTIVITY_COPY };
