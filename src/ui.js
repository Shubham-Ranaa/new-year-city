import { CONTENT, SPOTS } from './content.js';
import { clamp, worldToMap } from './worldMath.js';
import { ACTIVITY_COPY } from './localization.js';
import { applyPersonalization } from './personalization.js';
import { REACTIONS, REACTION_ORDER, reactionLabel } from './reactions.js';
import { CHAT_QUICK } from './chat.js';

const text=(node,value)=>{if(node)node.textContent=value;};
const LABELS={
  hi:{settings:'Hamari pasand',help:'Thodi si madad',settingsDone:'Island par wapas',closePhoto:'Hamare paas wapas',framing:'Framing chhupao',gallery:'Hamari yaadein',galleryEmpty:'Abhi photos nahi. Ek pyaara sa ginte hue pal ka intezaar hai.',preview:'Hamari midnight dekhein ✦',replay:'Intro phir se dekhein',reset:'Meri duniya reset karein',music:'Music',sounds:'Chhoti awaazein',sensitivity:'Camera sensitivity',joystick:'Joystick size',details:'Graphics quality',language:'Language',map:'Island ka naksha',mute:'Saari awaazein band karein',gentle:'Movement aur effects dheere rakhein',character:'Character badlein',guides:[['Chalo, ghoomte hain','Left joystick / WASD se chalo. Doosri taraf drag karke camera ghoomao.'],['Har pal mein saath','Glowing spot ke paas jao ya island map se ek jagah chuno.'],['Is pal ko sambhalo','C / Capture se camera kholo. Photos sirf is device par rahengi.'],['Apni nazariyon se dekho','V / POV view badalta hai. Settings mein Boy aur Girl switch karen.'],['Balloon udao','Aage–peeche aur left–right ke liye WASD / arrows; upar–neeche ke liye R / Q. Ya screen ke chhe buttons hold karo.']]},
  en:{settings:'Make it yours',help:'A little help',settingsDone:'Back to our island',closePhoto:'Back to us',framing:'Hide framing',gallery:'Our memories',galleryEmpty:'No photos yet. Somewhere out there, a lovely little moment is waiting.',preview:'Preview our midnight ✦',replay:'Replay our intro',reset:'Reset my little world',music:'Music',sounds:'Little sounds',sensitivity:'Look sensitivity',joystick:'Joystick size',details:'Little details',language:'Language',map:'Island map',mute:'Mute all sound',gentle:'Keep movement & effects gentle',character:'Play as',guides:[['Take a wander','Left joystick / WASD. Drag the other side to look around.'],['Do it together','Walk near a glowing spot or choose a place on the island map.'],['Keep the moment','C / Capture opens your camera. Photos stay on this device.'],['See through each other’s eyes','V / POV changes your view. Switch Boy or Girl in Settings.'],['Fly the balloon','Hold WASD / arrows for forward–back and left–right; R rises and Q lowers. Or hold the six on-screen flight buttons.']]},
};
const PLACES={hi:{boat:'Harbour',bench:'Hamara letter',balloon:'Balloon',dance:'Dance',tower:'Clocktower',bike:'Bicycle'},en:{boat:'Harbour',bench:'Our letter',balloon:'Balloon',dance:'Dance',tower:'Clocktower',bike:'Bicycle'}};
const PHRASES={hi:{boat:'A little harbour moment. Just for us.',balloon:'Duniya neeche. Bas hum dono upar.',dance:'Sirf ye gaana. Sirf hum.',bike:'Do pedal, thodi si hawa. Saath saath.'},en:{boat:'A little harbour moment. Just for us.',balloon:'A sky-high moment. Just for us.',dance:'Just this song. Just us.',bike:'Two pedals and a little breeze. Together.'}};
const FLIGHT_COPY={hi:{group:'Balloon udaan controls',direction:'Direction',height:'Height',forward:'Aage',back:'Peeche',left:'Left',right:'Right',up:'Upar',down:'Neeche'},en:{group:'Balloon flight controls',direction:'Direction',height:'Height',forward:'Forward',back:'Back',left:'Left',right:'Right',up:'Up',down:'Down'}};
const FLIGHT_HINTS={forward:'W / ↑',back:'S / ↓',left:'A / ←',right:'D / →',up:'R',down:'Q'};
const FLIGHT_IDS={forward:'balloon-forward',back:'balloon-back',left:'balloon-left',right:'balloon-right',up:'activity-up',down:'activity-down'};

export class UI {
  constructor(){
    this.root=document;this.listeners=[];this.toastTimer=null;this.reactionTimer=null;this.progress=0;this.canResume=false;this.names=CONTENT;
    this.screens=['boot-screen','welcome-screen','trailer-screen','character-screen'];this.$=(id)=>document.getElementById(id);
    this.layoutMapPins();
  }
  on(id,event,handler){const el=this.$(id);if(!el)throw new Error(`Missing UI element #${id}`);el.addEventListener(event,handler);this.listeners.push(()=>el.removeEventListener(event,handler));return el;}
  setScreen(screen='roam'){
    this.screens.forEach((id)=>{this.$(id).hidden=true;});
    if(['loading','welcome','trailer','character'].includes(screen))this.$(`${screen==='loading'?'boot':screen}-screen`).hidden=false;
    this.$('hud').hidden=!['roam','activity','photo'].includes(screen);const dock=this.$('reaction-dock');if(dock)dock.hidden=screen!=='roam';if(screen!=='roam'){const chat=this.$('chat-panel');if(chat)chat.hidden=true;const toggle=this.$('chat-toggle');if(toggle){toggle.classList.remove('is-open');toggle.setAttribute('aria-expanded','false');}const live=this.$('live-panel');if(live)live.hidden=true;const liveButton=this.$('live-button');if(liveButton){liveButton.classList.remove('is-open');liveButton.setAttribute('aria-expanded','false');}document.body.classList.remove('is-chatting');}this.currentScreen=screen;document.body.dataset.screen=screen;
  }
  setProgress(amount,value){this.progress=clamp(amount,0,1);const bar=this.$('loading-progress');bar.setAttribute('aria-valuenow',Math.round(this.progress*100));bar.querySelector('span').style.width=`${this.progress*100}%`;if(value)text(this.$('loading-status'),value);}
  ready(canResume=false){this.canResume=canResume;this.$('start-button').disabled=false;this.setProgress(1,document.documentElement.lang==='en'?'Our little island is ready.':'Hamara chhota sa island taiyaar hai.');this.applyLanguage(this.language||document.documentElement.lang);}
  toast(message,ms=3400){clearTimeout(this.toastTimer);text(this.$('toast'),message);this.$('toast').hidden=false;this.toastTimer=setTimeout(()=>{this.$('toast').hidden=true;},ms);}
  prompt(spot){
    this.$('interact-prompt').hidden=!spot;document.body.classList.toggle('is-nearby',Boolean(spot));
    if(spot){const hi=this.language==='hi';text(this.$('interact-label'),hi?{clock:'Midnight dekhein',dance:'Saath dance karein',boat:'Boat par chalein',bench:'Baithkar letter padhein',balloon:'Balloon mein chalein',bike:'Bicycle chalao'}[spot.action]??spot.prompt:spot.prompt);text(this.$('interact-place'),spot.label);}
  }
  setLocation(value){if(value!==this.location){this.location=value;text(this.$('location-label'),value);}}
  layoutMapPins(){
    for(const button of this.root.querySelectorAll('.map-pin[data-travel]')){
      const spot=SPOTS[button.dataset.travel];if(!spot)continue;
      const point=worldToMap(spot);button.style.setProperty('--map-x',`${point.x}%`);button.style.setProperty('--map-y',`${point.y}%`);
    }
  }
  map(positions,activeId){
    if(!positions)return;
    for(const id of ['boy','girl']){
      const point=positions[id];if(!point)continue;
      const marker=this.$(`map-${id}`);if(!marker)continue;
      const {x,y}=worldToMap(point);marker.style.left=`${x}%`;marker.style.top=`${y}%`;marker.classList.toggle('is-active',id===activeId);
    }
    for(const item of this.root.querySelectorAll('.map-legend__item'))item.classList.toggle('is-active',item.dataset.character===activeId);
  }
  applyLanguage(language='hi'){
    const lang=language==='en'?'en':'hi';this.language=lang;document.documentElement.lang=lang;document.body.dataset.language=lang;
    const dict=LABELS[lang];text(this.$('map-title'),dict.map);text(this.$('settings-title'),dict.settings);text(this.$('help-title'),dict.help);text(this.$('settings-done'),`${dict.settingsDone} ↗`);text(this.$('letter-close'),lang==='hi'?'Hamari shaam par wapas →':'Back to our sunset →');text(this.$('letter-reveal'),lang==='hi'?'Poora letter padhein ↗':'Read it all ↗');text(this.$('finale-return'),lang==='hi'?'Hamare island par wapas ↗':'Back to our island ↗');
    text(this.$('close-photo'),`${dict.closePhoto} ×`);text(this.$('midnight-preview'),dict.preview);text(this.$('replay-trailer'),dict.replay);text(this.$('reset-save'),dict.reset);
    text(this.$('gallery-empty'),dict.galleryEmpty);text(this.$('gallery-dialog')?.querySelector('h2'),dict.gallery);text(this.$('finale-photos'),dict.gallery);
    text(this.$('start-button'),lang==='hi'?(this.canResume?'Hamari kahani aage badhaayein →':'Hamari kahani shuru karein ↗'):(this.canResume?'Continue our story →':'Begin our story ↗'));
    text(this.$('continue-button'),lang==='hi'?'Mere saath chalo →':'Come away with me →');text(this.$('skip-trailer'),lang==='hi'?'Intro skip karein ↗':'Skip the intro ↗');
    text(this.$('character-title'),lang==='hi'?'Apna character chuno':'Who are you today?');
    text(this.root.querySelector('#character-screen .lead'),lang==='hi'?'Aaj kiski nazariya se dekhna hai? Aap kabhi bhi switch kar sakte ho.':'Choose your view. You can always switch later.');
    text(this.root.querySelector('#character-screen .subtle'),lang==='hi'?'Ek device. Do nazariye. Hamesha saath.':'One device. Two points of view. Always together.');
    for(const [id,value]of[['select-boy',lang==='hi'?'Boy ke roop mein khelein':'Play as Boy'],['select-girl',lang==='hi'?`${this.names.girlfriend} ke roop mein khelein`:`Play as ${this.names.girlfriend}`]])text(this.root.querySelector(`#${id} strong`),value);
    const guides=this.root.querySelector('#help-content');guides.replaceChildren(...dict.guides.map(([title,copy],index)=>{const row=document.createElement('div');const icon=document.createElement('span');icon.textContent=['◎','♡','▣','◉','♧'][index];const p=document.createElement('p');const strong=document.createElement('strong');strong.textContent=title;const small=document.createElement('small');small.textContent=copy;p.append(strong,small);row.append(icon,p);return row;}));
    for(const [id,key]of[['music-volume','music'],['effects-volume','sounds'],['camera-sensitivity','sensitivity'],['joystick-size','joystick'],['graphics-quality','details'],['language','language']]){const label=this.root.querySelector(`label[for="${id}"]`);const node=[...label.childNodes].find((n)=>n.nodeType===3);if(node)node.textContent=`${dict[key]} `;}
    const characterLabel=this.root.querySelector('label[for="character-select"]');const characterText=[...characterLabel.childNodes].find((n)=>n.nodeType===3);if(characterText)characterText.textContent=`${dict.character} `;const select=this.$('character-select');select.options[0].text=this.names.girlfriend;select.options[1].text='Boy';text(this.root.querySelector('label[for="mute-toggle"] span'),dict.mute);text(this.root.querySelector('label[for="reduced-motion"] span'),dict.gentle);const cleanLabel=this.root.querySelector('.photo-clean-toggle');if(cleanLabel.lastChild?.nodeType===3)cleanLabel.lastChild.textContent=` ${dict.framing}`;
    text(this.$('explore-tip'),lang==='hi'?'Chalo, thoda saath ghoomte hain.':'Let’s wander into our next little memory.');
    for(const button of this.root.querySelectorAll('[data-travel]')){
      const place=button.dataset.travel;const label=PLACES[lang][place]??place;const visit=`${lang==='hi'?'Hamari jagah':'Visit'} ${label}`;
      if(button.classList.contains('map-pin'))button.dataset.label=label;else button.textContent=label;
      button.ariaLabel=visit;
    }
    const girlName=this.names?.girlfriend??CONTENT.girlfriend;
    text(this.$('map-girl-label'),girlName);text(this.$('map-boy-label'),'Boy');
    const girlMarker=this.$('map-girl');if(girlMarker)girlMarker.ariaLabel=lang==='hi'?`${girlName} ki live location`:`${girlName}'s live location`;
    const boyMarker=this.$('map-boy');if(boyMarker)boyMarker.ariaLabel=lang==='hi'?'Boy ki live location':"Boy's live location";
    this.applyReactionCopy(lang,girlName);
    this.applyChatCopy(lang,girlName);
    this.applyLiveCopy(lang);
    this.$('camera-button').disabled=this.mode==='photo'||Boolean(this.currentActivity);this.$('pov-button').disabled=this.$('camera-button').disabled;this.$('jump-button').disabled=this.$('camera-button').disabled;
    for(const [mode,textLabel]of[['roam',this.names.tagline],['photo',lang==='hi'?'Is pal ko hamesha ke liye':'Stay in this little moment.']])this.setLocation(textLabel);
    applyPersonalization(this.root,this,this.names);
    if(this.currentActivity)this.showActivity(this.currentActivity);if(this.trailerProgress!==undefined)this.updateTrailer(this.trailerProgress);
  }
  fillSettings(settings){for(const [id,value]of[['music-volume',settings.music],['effects-volume',settings.effects],['camera-sensitivity',settings.sensitivity],['joystick-size',settings.joystickSize],['graphics-quality',settings.quality],['language',settings.language]])this.$(id).value=value;this.$('mute-toggle').checked=settings.muted;this.$('reduced-motion').checked=settings.reducedMotion;this.applyLanguage(settings.language);}
  readSettings(){return {music:Number(this.$('music-volume').value),effects:Number(this.$('effects-volume').value),muted:this.$('mute-toggle').checked,sensitivity:Number(this.$('camera-sensitivity').value),joystickSize:Number(this.$('joystick-size').value),quality:this.$('graphics-quality').value,language:this.$('language').value,reducedMotion:this.$('reduced-motion').checked};}
  showActivity(activity){this.currentActivity=activity;const lang=this.language;const config=ACTIVITY_COPY[lang][activity]??ACTIVITY_COPY.en[activity];this.$('activity-hud').hidden=false;text(this.$('activity-kicker'),config[0]);text(this.$('activity-title'),config[1]);text(this.$('activity-detail'),config[2]);text(this.$('activity-primary'),config[3]);text(this.$('activity-camera'),lang==='hi'?'▣ Photo lein':'▣ Capture');this.applyFlightCopy();this.$('balloon-controls').hidden=activity!=='balloon';this.$('activity-meter').hidden=!['balloon','bike'].includes(activity);this.$('play-controls').style.display=['boat','bike'].includes(activity)?'flex':'none';for(const id of['pov-button','jump-button','camera-button'])this.$(id).disabled=true;document.body.dataset.activity=activity;}
  applyFlightCopy(){const copy=FLIGHT_COPY[this.language]??FLIGHT_COPY.en;text(this.$('flight-direction-label'),copy.direction);text(this.$('flight-height-label'),copy.height);const group=this.$('balloon-controls');if(group)group.ariaLabel=copy.group;for(const [action,id] of Object.entries(FLIGHT_IDS)){const button=this.$(id);if(!button)continue;text(button.querySelector('[data-flight-label]'),copy[action]);const hint=FLIGHT_HINTS[action];button.ariaLabel=`${copy[action]} (${hint})`;button.title=`${copy[action]} (${hint})`;}}
  releaseFlightButtons(){for(const button of this.root.querySelectorAll('.balloon-key.is-pressed'))button.classList.remove('is-pressed');}
  hideActivity(){this.currentActivity=null;this.$('activity-hud').hidden=true;this.$('balloon-controls').hidden=true;this.releaseFlightButtons();this.$('play-controls').style.display='';for(const id of['pov-button','jump-button','camera-button'])this.$(id).disabled=this.mode==='photo';document.body.dataset.activity='';}
  setHeight(fraction){this.$('activity-meter-fill').style.width=`${clamp(fraction,0,1)*100}%`;}
  setActivityMeter(fraction){this.setHeight(fraction);}
  photoMode(active){this.mode=active?'photo':'roam';this.$('photo-ui').hidden=!active;document.body.classList.toggle('is-photo',active);for(const id of['pov-button','jump-button','camera-button'])this.$(id).disabled=active;}
  finale(active){this.$('finale-screen').hidden=!active;this.$('hud').hidden=active;if(active)this.$('activity-hud').hidden=true;}
  setCountdown(seconds,visible){this.$('countdown-banner').hidden=!visible;const n=Math.max(0,Math.ceil(seconds));this.$('countdown-number').textContent=`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;}
  updateTrailer(progress){this.trailerProgress=progress;const stage=Math.min(3,Math.floor(progress*4));const c=this.names?.girlfriend??CONTENT.girlfriend;const entries=[['SOMEWHERE, AWAY FROM EVERYTHING','A little world. A lot of love.','And at the heart of it all — us.'],['EVERY LITTLE LIGHT, A REASON TO STAY','Here’s to us. And all our tomorrows.','There is nowhere else I would rather be.'],['THE BEST PART OF ANY PLACE','Is the person beside you.','My favourite memories are the ones with you.'],['ONE NIGHT. ONE ISLAND. ALWAYS US.',`For ${c}. With all my heart.`,`A little New Year surprise, from ${this.names?.sender??CONTENT.sender}.`]];if(this.trailerStage!==stage){this.trailerStage=stage;text(this.$('trailer-kicker'),entries[stage][0]);text(this.$('trailer-title'),entries[stage][1]);text(this.$('trailer-subtitle'),entries[stage][2]);}this.$('trailer-progress-fill').style.width=`${progress*100}%`;}
  resetLetter(){this.$('letter-lines').replaceChildren();this.$('letter-signature').hidden=true;}
  appendLetterLine(value,completed=false){const p=document.createElement('p');p.textContent=value;if(!completed){const caret=document.createElement('span');caret.className='typing-caret';caret.ariaHidden='true';p.append(caret);}this.$('letter-lines').append(p);return p;}
  finishLetter(signOff,signature){this.$('letter-signature').hidden=false;text(this.$('letter-signature').querySelector('span'),signOff);text(this.$('letter-signature').querySelector('strong'),signature);}
  travel(show){if(show){this.$('travel-overlay').hidden=false;this.$('travel-overlay').style.animation='none';void this.$('travel-overlay').offsetWidth;this.$('travel-overlay').style.animation='';}else this.$('travel-overlay').hidden=true;}
  confirm(message){return window.confirm(message);}
  reactionName(id){if(id==='girl')return this.names?.girlfriend??CONTENT.girlfriend;if(id==='boy'){const sender=this.names?.sender??'Shubham';return sender.charAt(0).toUpperCase()+sender.slice(1);}return '';}
  applyReactionCopy(lang,girlName=this.names?.girlfriend??CONTENT.girlfriend){
    const hi=lang==='hi';const dock=this.$('reaction-dock');if(!dock)return;
    dock.ariaLabel=hi?'Live reactions — dono ek dusre ko bhejein':'Live reactions — send to each other';
    text(this.$('reaction-title'),hi?'Live reactions':'Live reactions');
    for(const [index,id] of REACTION_ORDER.entries()){
      const button=this.$(`reaction-${id}`);if(!button)continue;const label=reactionLabel(id,lang);
      text(button.querySelector('[data-reaction-label]'),label);
      button.ariaLabel=hi?`${label} bhejein (${index+1})`:`Send ${label.toLowerCase()} (${index+1})`;
      button.title=hi?`${label} · ${index+1}`:`${label} · ${index+1}`;
    }
    const boyRaw=this.names?.sender??'Shubham';const boyName=boyRaw.charAt(0).toUpperCase()+boyRaw.slice(1);
    this.reactionCopy={hi,girlName,boyName};
  }
  reactionEvent(event){
    if(!event||!event.kind)return;const spec=REACTIONS[event.kind];if(!spec)return;
    const hi=this.reactionCopy?.hi??this.language==='hi';const girlName=this.reactionCopy?.girlName??this.names?.girlfriend??CONTENT.girlfriend;const boyName=this.reactionCopy?.boyName??this.reactionName('boy');
    const name=(id)=>id==='girl'?girlName:id==='boy'?boyName:'';
    const label=reactionLabel(event.kind,hi?'hi':'en');const glyph=event.glyph??spec.glyph;
    const sender=name(event.senderId);const recipient=name(event.recipientId);
    let copy='';
    if(event.phase==='send')copy=hi?`${sender} → ${recipient} · ${label} ${glyph}`:`${sender} → ${recipient} · ${label} ${glyph}`;
    else if(event.phase==='reply')copy=hi?`${recipient} ne live jawab diya · ${glyph} ${label}`:`${recipient} replied live · ${glyph} ${label}`;
    else if(event.phase==='return')copy=hi?`${sender} ne wapas bheja · ${glyph} ${label}`:`${sender} sent it back · ${glyph} ${label}`;
    else{copy='';}
    this.root.querySelectorAll('.reaction-button.is-live').forEach((button)=>button.classList.remove('is-live'));
    if(event.phase!=='settle')this.$(`reaction-${event.kind}`)?.classList.add('is-live');
    const status=this.$('reaction-status');if(!status)return;
    if(!copy){status.hidden=true;status.classList.remove('is-live');status.textContent='';return;}
    status.hidden=false;status.textContent=copy;status.classList.add('is-live');
    clearTimeout(this.reactionTimer);this.reactionTimer=setTimeout(()=>this.clearReactionStatus(),event.phase==='return'?760:1600);
  }
  clearReactionStatus(){
    clearTimeout(this.reactionTimer);this.reactionTimer=null;
    const status=this.$('reaction-status');if(status){status.hidden=true;status.classList.remove('is-live');status.textContent='';}
    this.root.querySelectorAll('.reaction-button.is-live').forEach((button)=>button.classList.remove('is-live'));
  }
  applyChatCopy(lang,girlName=this.names?.girlfriend??CONTENT.girlfriend){
    const hi=lang==='hi';const panel=this.$('chat-panel');if(!panel)return;
    const boyRaw=this.names?.sender??'Shubham';const boyName=boyRaw.charAt(0).toUpperCase()+boyRaw.slice(1);
    text(this.$('chat-title'),hi?'Live chat':'Live chat');
    const toggle=this.$('chat-toggle');
    if(toggle){toggle.ariaLabel=hi?'Live chat kholen':'Open live chat';toggle.title=hi?'Live chat kholen':'Open live chat';text(toggle.querySelector('[data-chat-label]'),'Chat');}
    const close=this.$('chat-close');if(close){close.ariaLabel=hi?'Chat band karein':'Close chat';close.title=hi?'Chat band karein':'Close chat';}
    const input=this.$('chat-input');if(input){input.placeholder=hi?'Kuch pyaara likho…':'Write something sweet…';input.ariaLabel=hi?'Sandeh likhein':'Message';}
    const send=this.$('chat-send');if(send){send.ariaLabel=hi?'Bhejo':'Send';send.title=hi?'Bhejo':'Send';}
    text(this.$('chat-empty'),hi?'Abhi koi baat nahi — pehla message tum bhejo ♥':'No words yet — send the first message ♥');
    const quick=CHAT_QUICK[hi?'hi':'en'];
    for(const [index,button] of [...this.root.querySelectorAll('[data-chat-quick]')].entries()){
      const value=quick[index]??button.textContent;button.textContent=value;button.dataset.chatQuick=value;button.ariaLabel=hi?`Bhejo: ${value}`:`Send: ${value}`;
    }
    this.chatCopy={hi,girlName,boyName};
  }
  setChatOpen(open){
    const panel=this.$('chat-panel');if(!panel)return;
    panel.hidden=!open;document.body.classList.toggle('is-chatting',open);
    const toggle=this.$('chat-toggle');if(toggle){toggle.classList.toggle('is-open',open);toggle.setAttribute('aria-expanded',String(open));}
    if(open){const input=this.$('chat-input');if(input){try{input.focus({preventScroll:true});}catch{input.focus();}}this.scrollChatToEnd();}
    else{const input=this.$('chat-input');input?.blur?.();}
  }
  appendChatMessage(message){
    const list=this.$('chat-messages');if(!list||!message)return;
    const empty=this.$('chat-empty');if(empty)empty.hidden=true;
    const row=document.createElement('div');row.className='chat-message';row.dataset.from=message.from;row.dataset.messageId=String(message.id);row.dataset.reply=message.reply?'true':'false';
    const who=document.createElement('span');who.className='chat-message__who';who.textContent=this.reactionName(message.from);
    const body=document.createElement('span');body.className='chat-message__text';body.textContent=message.text;
    row.append(who,body);list.append(row);
    while(list.querySelectorAll('.chat-message').length>24)list.querySelector('.chat-message')?.remove();
    this.scrollChatToEnd();
  }
  setChatTyping(actorId){
    const row=this.$('chat-typing');if(!row)return;
    if(!actorId){row.hidden=true;row.textContent='';return;}
    const hi=this.chatCopy?.hi??this.language==='hi';const name=this.reactionName(actorId);
    const girl=actorId==='girl';
    row.hidden=false;row.textContent=hi?`${name} ${girl?'likh rahi hai':'likh raha hai'}…`:`${name} is typing…`;
  }
  setChatUnread(count){
    const toggle=this.$('chat-toggle');if(!toggle)return;
    toggle.classList.toggle('has-unread',count>0);
    if(count>0)toggle.dataset.unread=String(count);else delete toggle.dataset.unread;
  }
  scrollChatToEnd(){const list=this.$('chat-messages');if(list)list.scrollTop=list.scrollHeight;}
  applyLiveCopy(lang=this.language){
    const hi=lang==='hi';
    const panel=this.$('live-panel');if(!panel)return;
    text(this.$('live-title'),hi?'Saath khelo':'Play together');
    const create=this.$('live-create');if(create)create.textContent=hi?'Room banao':'Create a room';
    const join=this.$('live-join');if(join)join.textContent='Join';
    const code=this.$('live-code');if(code){code.placeholder=hi?'Code':'Code';code.ariaLabel=hi?'Room code':'Room code';}
    const label=this.root.querySelector('.live-waiting__label');if(label)label.textContent=hi?'Room code — partner ko bhejo:':'Room code — send it to your partner:';
    const copy=this.$('live-copy');if(copy)copy.textContent=hi?'Link copy karo':'Copy link';
    const retry=this.$('live-retry');if(retry)retry.textContent=hi?'Phir try karo':'Try again';
    const leave=this.$('live-leave');if(leave)leave.textContent=hi?'Room chhodo':'Leave room';
    const hints=hi?['Ek room banao aur code (ya link) partner ko bhejo — dono ek hi island par, live.','Ab tum dono ek hi island par ho — saath ghoomo, chat karo, reactions bhejo.']:['Create a room and send the code (or link) to your partner — both of you on the same island, live.','You are both on the island now — wander, chat and send reactions together.'];
    this.root.querySelectorAll('.live-hint').forEach((hint,index)=>{hint.textContent=hints[index]??hint.textContent;});
    this.renderLive({},true);
  }
  renderLive(snapshot={}){
    const panel=this.$('live-panel');if(!panel)return;
    const next={status:'offline',code:null,actor:null,partner:null,link:'',...(this.liveState??{})};
    for(const [key,value]of Object.entries(snapshot))if(value!==undefined)next[key]=value;
    this.liveState=next;
    const hi=this.language==='hi';
    const {status,code,partner,link}=next;
    const partnerName=partner?this.reactionName(partner):'';
    let statusCopy='';
    if(status==='connecting')statusCopy=hi?'Room se jud rahe hain…':'Connecting to the room…';
    else if(status==='waiting')statusCopy=hi?'Room ready hai — partner ka intezaar…':'Room is ready — waiting for your partner…';
    else if(status==='paired')statusCopy=hi?`${partnerName} ke saath live ♥`:`Live with ${partnerName} ♥`;
    else if(status==='reconnecting')statusCopy=hi?'Connection phir se jud raha hai…':'Reconnecting…';
    else if(status==='unavailable')statusCopy=hi?'Live server se connection nahi ho raha — phir try karo.':'Could not reach the live server — try again.';
    else statusCopy=hi?'Akele khel rahe ho — room banao ya partner ka code daalo.':'Playing solo — create a room or enter your partner’s code.';
    text(this.$('live-status'),statusCopy);this.$('live-status').dataset.status=status;
    const showSolo=status==='offline'||(status==='unavailable'&&!code);
    const showWaiting=!showSolo&&status!=='paired';
    this.$('live-solo').hidden=!showSolo;
    this.$('live-waiting').hidden=!showWaiting;
    this.$('live-paired').hidden=status!=='paired';
    if(showWaiting){
      text(this.$('live-code-value'),code??'····');
      const linkInput=this.$('live-link');if(linkInput)linkInput.value=code?(link||''):'';
      const copy=this.$('live-copy');if(copy)copy.hidden=!code;
      const label=this.root.querySelector('.live-waiting__label');if(label)label.hidden=!code;
    }
    const partnerLine=this.$('live-partner');if(partnerLine){partnerLine.textContent=hi?(partner==='girl'?`${partnerName} aa gayi ♥`:`${partnerName} aa gaya ♥`):`${partnerName} is here ♥`;}
    const leave=this.$('live-leave');if(leave)leave.hidden=!(code||status==='connecting');
    const retry=this.$('live-retry');if(retry)retry.hidden=status!=='unavailable';
    const button=this.$('live-button');
    if(button){button.classList.toggle('is-paired',status==='paired');button.classList.toggle('is-waiting',['connecting','waiting','reconnecting','unavailable'].includes(status));button.classList.toggle('has-room',Boolean(code));button.title=statusCopy;button.ariaLabel=hi?`Saath khelo — ${statusCopy}`:`Play together — ${statusCopy}`;}
  }
  setLiveOpen(open){
    const panel=this.$('live-panel');if(!panel)return;
    panel.hidden=!open;document.body.classList.toggle('is-live-open',open);
    const button=this.$('live-button');if(button){button.classList.toggle('is-open',open);button.setAttribute('aria-expanded',String(open));}
    if(!open)this.$('live-code')?.blur?.();
  }
  dispose(){this.listeners.forEach((off)=>off());clearTimeout(this.toastTimer);clearTimeout(this.reactionTimer);}
  activityCaption(kind){return (PHRASES[this.language]??PHRASES.en)[kind]??'A little moment. Just for us.';}
}
