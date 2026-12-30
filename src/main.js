import './styles.css';
import './polish.css';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { createIsland } from './island.js';
import { loadCharacters, CharacterController } from './characters.js';
import { Controls } from './controls.js';
import { UI } from './ui.js';
import { CONTENT, SPOTS } from './content.js';
import { SaveStore, sanitizeSave } from './save.js';
import { nearestSpot, clamp } from './worldMath.js';
import { Trailer } from './trailer.js';
import { IslandAudio } from './audio.js';
import { BoatRide } from './boat.js';
import { BalloonRide } from './balloon.js';
import { BikeRide } from './bike.js';
import { LetterScene } from './letter.js';
import { DanceScene } from './dance.js';
import { MidnightClock, nightfallTarget, requestedNightfallOverride } from './tower.js';
import { Fireworks } from './fireworks.js';
import { HeartPhotos, CameraMode, downloadPhoto, loadPhotoSources } from './camera.js';
import { PhotoStore } from './photoStore.js';
import { loadContent, loadPersonalization, applyPersonalization } from './personalization.js';
import { ReactionSystem, REACTION_ORDER, REACTIONS, isReactionKind } from './reactions.js';
import { IslandParticles, requestedParticlesMode } from './particles.js';
import { ChatSystem } from './chat.js';
import { RealtimeClient } from './realtime.js';
import { partnerActor, roomCodeFromUrl, shareLink } from './realtimeProtocol.js';
import { IslandIK, setIKEnabled } from './ik.js';
import { displacementDiagnostics, setDisplacement } from './proceduralTextures.js';

const TRAVEL = {
  tower: { x: 0, y: 0, z: 0.5 }, dance: { x: 15, y: 0, z: 10.2 },
  boat: { x: 2, y: 0.27, z: 100 }, bench: { x: -14, y: 0, z: 83.4 }, balloon: { x: -34, y: 0, z: 12.5 },
  bike: { x: 0, y: 0, z: 42 },
};

class IslandGame {
  constructor() {
    this.ui=new UI();this.store=new SaveStore();this.save=this.store.load();this.settings=this.save.settings;
    this.mode='loading';this.ready=false;this.activity=null;this.photo=null;this.previewing=false;this.finale=false;
    this.cameraYaw=0;this.cameraPitch=0.22;this.cameraDistance=5.8;this.activityOrbit={yaw:0,pitch:0,zoom:1};this.pov=this.save.pov;this.elapsed=0;this.elapsedSave=0;
    this.metrics={frames:0,started:performance.now(),fps:0};this.lastMetric=performance.now();this.personalPhotos=[];this.flightPress={};this.reactions=null;this.chat=null;
    this.realtime=null;this.liveOpen=false;this.liveAutoTried=false;this.remoteTypingTimer=null;this.chatInputTyping=false;
  }

  async init() {
    try {
      this.engine=createScene(document.getElementById('app'),this.settings);
      this.controls=new Controls(this.engine.renderer.domElement,document.getElementById('joystick'),document.getElementById('joystick-knob'));
      this.controls.apply(this.settings);this.ui.applyLanguage(this.settings.language);
      this.ui.setProgress(0.14,'Lighting a thousand little lights…');
      this.island=createIsland(this.engine.scene);
      this.names=await loadPersonalization();applyPersonalization(document,this.ui,this.names);this.ui.applyLanguage(this.settings.language);
      this.ui.setProgress(0.37,'Bringing my two favourite people…');
      const actors=await loadCharacters(this.engine.scene,(fraction)=>this.ui.setProgress(0.4+fraction,'Dressing for New Year’s Eve…'));
      this.actors=actors;this.realisticCharacters=Object.values(actors).every((actor)=>actor.clips.length>0);
      this.ui.setProgress(0.82,'Writing a little something from the heart…');
      this.photoStore=new PhotoStore();
      this.letterData=await loadContent();this.personalPhotos=await loadPhotoSources();
      this.audio=new IslandAudio();this.audio.apply(this.settings);this.ui.fillSettings(this.settings);
      this.fireworks=new Fireworks(this.engine.scene);
      this.particles=new IslandParticles({scene:this.engine.scene,renderer:this.engine.renderer,quality:this.settings.quality,mode:requestedParticlesMode()});
      this.hearts=new HeartPhotos(this.engine.scene,this.personalPhotos,this.settings);
      this.clock=new MidnightClock(this.island.clockFaces,{onMidnight:({preview})=>this.startFinale(preview)});
      this.bind();
      this.engine.renderer.setAnimationLoop(()=>this.frame());
      this.ready=true;this.ui.ready(this.save.introSeen&&this.save.hasSelected);
      this.exposeDiagnostics();
    } catch (error) {
      console.error(error);
      this.ui.$('boot-error').textContent='The island could not start. Please use a current browser with WebGL enabled, then reload.';
      this.ui.$('boot-error').hidden=false;this.ui.$('loading-status').textContent='Something needs another try.';
      if(!this.actors)this.realisticCharacters=false;
    }
  }

  bind(){
    this.ui.on('start-button','click',async()=>{
      await this.audio.unlock();await this.audio.startMusic();await this.audio.startAmbient();
      if(this.save.hasSelected)this.beginRoam();else this.setMode('welcome');
    });
    this.ui.on('continue-button','click',()=>this.startTrailer());
    this.ui.on('skip-trailer','click',()=>this.trailer?.stop());
    for(const id of ['girl','boy'])this.ui.on(`select-${id}`,'click',()=>this.selectCharacter(id));
    this.ui.on('interact-button','click',()=>this.interact());
    this.ui.on('pov-button','click',()=>this.togglePOV());
    this.ui.on('camera-button','click',()=>this.enterPhoto());this.ui.on('close-photo','click',()=>this.closePhoto());
    this.ui.on('shutter-button','click',()=>this.capture());this.ui.on('clean-photo','change',(event)=>document.body.classList.toggle('clean-photo',event.target.checked));
    this.ui.on('jump-button','click',()=>this.controls.press('jump'));
    document.querySelectorAll('[data-travel]').forEach((button)=>button.addEventListener('click',()=>this.travel(button.dataset.travel)));
    for(const button of document.querySelectorAll('[data-reaction]'))button.addEventListener('click',()=>this.react(button.dataset.reaction));
    this.ui.on('chat-toggle','click',()=>this.toggleChat());
    this.ui.on('chat-close','click',()=>{this.chat?.close();this.setLocalTyping(false);});
    this.ui.on('chat-form','submit',(event)=>{event.preventDefault();const input=this.ui.$('chat-input');if(this.sendChat(input?.value??'')&&input)input.value='';});
    for(const button of document.querySelectorAll('[data-chat-quick]'))button.addEventListener('click',()=>this.sendChat(button.dataset.chatQuick||button.textContent));
    this.ui.on('chat-input','input',()=>this.notifyChatTyping());
    this.ui.on('live-button','click',()=>this.toggleLive());
    this.ui.on('live-close','click',()=>this.closeLive());
    this.ui.on('live-create','click',()=>this.createLiveRoom());
    this.ui.on('live-join-form','submit',(event)=>{event.preventDefault();this.joinLiveRoom(this.ui.$('live-code')?.value??'');});
    this.ui.on('live-copy','click',()=>this.copyLiveInvite());
    this.ui.on('live-retry','click',()=>this.realtime?.retry());
    this.ui.on('live-leave','click',()=>this.leaveLiveRoom());
    this.ui.on('settings-button','click',()=>this.openDialog('settings-dialog'));
    this.ui.on('help-button','click',()=>this.openDialog('help-dialog'));
    this.ui.on('help-close','click',()=>this.ui.$('help-dialog').close());
    this.ui.on('gallery-button','click',()=>this.openGallery());this.ui.on('gallery-close','click',()=>this.ui.$('gallery-dialog').close());
    this.ui.on('finale-photos','click',()=>this.openGallery());this.ui.on('finale-return','click',()=>this.returnFromFinale());
    this.ui.on('activity-primary','click',()=>this.activityPrimary());this.ui.on('activity-camera','click',()=>this.enterPhoto());
    for(const [id,action]of[['balloon-forward','forward'],['balloon-back','back'],['balloon-left','left'],['balloon-right','right'],['activity-up','up'],['activity-down','down']])this.bindFlightButton(id,action);
    for(const id of['music-volume','effects-volume','camera-sensitivity','joystick-size','graphics-quality','language','mute-toggle','reduced-motion'])this.ui.on(id,'input',()=>this.applySettings());
    this.ui.on('midnight-preview','click',()=>this.previewMidnight());
    this.ui.on('character-select','change',(event)=>{
      if(!['girl','boy'].includes(event.target.value)||this.mode!=='roam'||this.finale||this.previewing){event.target.value=this.characters?.activeId??this.save.selected;return;}
      if(this.realtime?.hasRoom){event.target.value=this.characters?.activeId??this.save.selected;this.ui.toast(this.ui.language==='hi'?'Live room mein character switch nahi hoga — pehle room chhodo.':'Character cannot change inside a live room — leave the room first.');return;}
      this.reactions?.cancel();this.chat?.cancel();this.characters.switch(event.target.value,this.pov);this.save=this.store.update({selected:event.target.value});
      this.ui.toast(event.target.value==='girl'?`${this.names.girlfriend} ki nazariya se. Every little light is yours.`:`Shubham ki nazariya se. The island is yours.`);
      this.saveProgress();
    });
    this.ui.on('replay-trailer','click',()=>{this.ui.$('settings-dialog').close();this.returnFromFinale(false);this.startTrailer();});
    this.ui.on('reset-save','click',async()=>{
      if(!this.ui.confirm('Reset progress, settings, and browser-saved captures? Downloaded PNGs and personal photo files stay untouched.'))return;
      const button=this.ui.$('reset-save');button.disabled=true;
      try{await this.photoStore?.clear();this.store.reset();location.reload();}
      catch(error){console.error(error);button.disabled=false;this.ui.toast('Could not clear the local gallery. Close other copies of this game and try again.',5500);}
    });
    for(const id of['settings-dialog','gallery-dialog','help-dialog'])this.ui.on(id,'close',()=>this.restoreControls());
    this.keyHandler=(event)=>{
      if(event.key!=='Escape'||event.repeat)return;
      if(document.querySelector('dialog[open]'))return;
      if(this.chat?.isOpen()){this.chat.close();this.setLocalTyping(false);return;}
      if(this.liveOpen){this.closeLive();return;}
      if(this.mode==='photo')this.closePhoto();
      else if(this.activity==='bench')this.rides?.letter?.close();
      else if(this.activity)this.exitActivity();
      else if(this.previewing){this.clock.stopPreview();this.previewing=false;this.setMode('roam');}
      else if(this.mode==='trailer')this.trailer?.stop();
    };
    window.addEventListener('keydown',this.keyHandler);
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)this.saveProgress();
      else if(this.audio?.context&&this.mode!=='loading')this.audio.context.resume().catch(()=>{});
    });
    window.addEventListener('pagehide',()=>this.saveProgress());
  }

  bindFlightButton(id,action){
    const button=this.ui.$(id);
    const flash=(ms)=>{button.classList.add('is-pressed');setTimeout(()=>{if(!this.controls.activityFlight.has(action))button.classList.remove('is-pressed');},ms);};
    const stop=(allowTap=false)=>{
      const started=this.flightPress[action];this.flightPress[action]=null;
      this.controls.setFlight(action,false);button.classList.remove('is-pressed');
      if(allowTap&&this.activity==='balloon'&&started!==undefined&&started!==null&&performance.now()-started<200){
        this.controls.nudgeFlight(action,130);flash(140);
      }
    };
    this.ui.on(id,'pointerdown',(event)=>{
      if(event.pointerType==='mouse'&&event.button!==0)return;
      event.preventDefault();if(event.isTrusted)event.currentTarget.setPointerCapture?.(event.pointerId);
      if(!this.controls.activityFlight.has(action))this.flightPress[action]=performance.now();
      this.controls.setFlight(action,true);button.classList.add('is-pressed');
    });
    this.ui.on(id,'pointerup',()=>stop(true));
    this.ui.on(id,'lostpointercapture',()=>stop(false));
    this.ui.on(id,'pointercancel',()=>stop(false));
    this.ui.on(id,'click',(event)=>{
      if(event.detail!==0||this.activity!=='balloon')return;
      this.controls.nudgeFlight(action,240);flash(250);
    });
  }
  selectCharacter(id){this.save=this.store.update({selected:id,hasSelected:true,introSeen:true});this.beginRoam();}
  startTrailer(){
    this.ui.$('settings-dialog')?.close();this.exitActivity(false);this.mode='trailer';this.ui.setScreen('trailer');this.controls.setContext('menu');
    this.trailer?.dispose();this.trailer=new Trailer(this.engine,()=>{this.save=this.store.update({introSeen:true});this.setMode('character');this.trailer=null;});this.trailer.start();
  }
  setMode(mode){this.mode=mode;this.ui.setScreen(mode);this.controls.setContext(mode==='roam'||mode==='photo'||mode==='activity'?mode:'menu');if(mode==='roam')this.ui.prompt(null);}
  async beginRoam(){
    if(!this.characters){
      this.characters=new CharacterController(this.actors,this.save.selected,this.island,this.save.position);
    }else{
      if(this.characters.activeId!==this.save.selected)this.characters.switch(this.save.selected);
      this.characters.player.holder.position.set(this.save.position.x,0,this.save.position.z);
    }
    this.reactions??=new ReactionSystem({characters:this.characters,camera:this.engine.camera,ui:this.ui,audio:this.audio});
    this.ik??=new IslandIK(this.characters);
    this.reactions.attach(this.characters);this.reactions.setCamera(this.engine.camera);
    this.reactions.onPerform=(actorId,spec,role)=>{const actor=this.characters?.actors?.[actorId];if(!actor||!this.particles)return;const holder=actor.holder.position;this.particles.burst(spec.id,{x:holder.x,y:holder.y+(actorId==='girl'?1.85:2.02),z:holder.z},{role});};
    this.chat??=new ChatSystem({characters:this.characters,camera:this.engine.camera,ui:this.ui,audio:this.audio,getLanguage:()=>this.ui.language});
    this.chat.attach(this.characters);this.chat.setCamera(this.engine.camera);
    this.realtime??=new RealtimeClient({handlers:{onStatus:(snapshot)=>this.onLiveStatus(snapshot),onJoined:(room)=>this.onLiveJoined(room),onLeft:()=>this.onLiveLeft(),onPeer:(peer)=>this.onLivePeer(peer),onChat:(message)=>this.onLiveChat(message),onTyping:(payload)=>this.onLiveTyping(payload),onReaction:(payload)=>this.onLiveReaction(payload),onError:(error)=>this.onLiveError(error)}});
    // Keep our bicycle parked in the world, ready to ride whenever we walk past.
    this.rides=this.rides??{};this.rides.bike??=new BikeRide(this.characters,this.island);
    this.pov=this.save.pov;this.characters.setPOV(this.pov);this.cameraYaw=0;this.cameraPitch=0.24;this.cameraDistance=5.8;
    this.updateFollowCamera(1,{x:0,y:0,zoom:0});
    this.setMode('roam');this.ui.setLocation(CONTENT.tagline);this.ui.$('character-select').value=this.save.selected;this.ui.toast(`Welcome home, ${this.save.selected==='girl'?this.names.girlfriend:'Shubham'}. The whole little island is yours.`);
    if(innerWidth>760&&!this.save.introSeen)this.ui.toast('WASD to wander · drag to look · E to make a memory',5500);
    this.save=this.store.update({introSeen:true,hasSelected:true,selected:this.save.selected});
    this.ready=true;
    this.autoJoinFromLink();
  }
  react(kind){
    if(!isReactionKind(kind)||!this.characters||!this.reactions)return null;
    if(this.mode!=='roam'||this.previewing||this.finale||this.activity||this.travelState)return null;
    if(document.querySelector('dialog[open]'))return null;
    if(this.realtime?.paired)return this.sendLiveReaction(kind);
    if(this.reactions.active)this.reactions.cancel();
    const exchange=this.reactions.send(kind);
    if(exchange){this.controls?.pressed?.delete?.('jump');try{navigator.vibrate?.(12);}catch{/* haptics optional */}}
    return exchange;
  }
  sendLiveReaction(kind){
    if(this.reactions.active)this.reactions.cancel();
    const spec=REACTIONS[kind];const senderId=this.characters.activeId;const recipientId=partnerActor(senderId);
    this.characters.performReaction(senderId,kind,{duration:1.9});
    this.reactions.spawnFloat(senderId,spec,'send');
    this.realtime?.sendReaction(kind);
    this.ui.reactionEvent({phase:'send',kind,senderId,recipientId,glyph:spec.glyph});
    this.controls?.pressed?.delete?.('jump');try{navigator.vibrate?.(12);}catch{/* haptics optional */}
    return {kind,senderId,recipientId,live:true};
  }
  chatAllowed(){
    if(!this.characters||!this.chat)return false;
    if(this.mode!=='roam'||this.previewing||this.finale||this.activity||this.travelState)return false;
    return !document.querySelector('dialog[open]');
  }
  toggleChat(){
    if(!this.chatAllowed())return;
    const opening=!this.chat.isOpen();
    if(opening&&this.liveOpen)this.closeLive();
    this.chat.toggle();
    if(!this.chat.isOpen())this.setLocalTyping(false);
  }
  sendChat(raw){
    if(!this.chatAllowed())return null;
    const paired=Boolean(this.realtime?.paired);
    const message=this.chat.send(raw,{autoReply:!paired});
    if(message){
      if(paired)this.realtime.sendChat(message.text);
      this.setLocalTyping(false);
      this.controls?.pressed?.delete?.('jump');try{navigator.vibrate?.(8);}catch{/* haptics optional */}
    }
    return message;
  }
  notifyChatTyping(){
    if(!this.chatAllowed())return;
    const input=this.ui.$('chat-input');
    this.setLocalTyping(Boolean(input&&input.value.trim().length>0&&this.chat?.isOpen()));
  }
  setLocalTyping(typing){
    const value=Boolean(typing);
    if(this.chatInputTyping===value)return;
    this.chatInputTyping=value;
    if(this.realtime?.paired)this.realtime.setTyping(value);
  }
  liveAllowed(){
    if(!this.characters||!this.realtime)return false;
    if(this.mode!=='roam'||this.previewing||this.finale||this.activity||this.travelState)return false;
    return !document.querySelector('dialog[open]');
  }
  liveInviteLink(){const code=this.realtime?.code;return code?shareLink(location.origin,location.pathname,code):'';}
  toggleLive(){
    if(this.liveOpen){this.closeLive();return;}
    if(!this.liveAllowed())return;
    this.openLive();
  }
  openLive(){
    if(this.chat?.isOpen()){this.chat.close();this.setLocalTyping(false);}
    this.liveOpen=true;this.ui.setLiveOpen(true);
    this.ui.renderLive({...this.realtime?.snapshot(),link:this.liveInviteLink()});
  }
  closeLive(){this.liveOpen=false;this.ui.setLiveOpen(false);}
  createLiveRoom(){
    if(!this.liveAllowed())return;
    this.realtime.createRoom(this.characters.activeId);
  }
  joinLiveRoom(raw){
    if(!this.liveAllowed())return null;
    const code=(raw??'').trim();
    const pending=this.realtime.joinRoom(code,this.characters.activeId);
    pending.then((response)=>{if(response?.ok){const input=this.ui.$('live-code');if(input)input.value='';}});
    return pending;
  }
  async copyLiveInvite(){
    const link=this.liveInviteLink();if(!link)return;
    const hi=this.ui.language==='hi';
    try{
      await navigator.clipboard.writeText(link);
      this.ui.toast(hi?'Link copy ho gaya ♥ partner ko bhej do.':'Link copied ♥ send it to your partner.');
    }catch{
      const input=this.ui.$('live-link');
      if(input){input.focus();input.select();try{document.execCommand('copy');this.ui.toast(hi?'Link copy ho gaya ♥':'Link copied ♥');}catch{this.ui.toast(hi?'Link select hai — copy kar lo.':'Link is selected — copy it.');}}
    }
  }
  leaveLiveRoom(){
    this.realtime?.leave();
    this.characters?.setRemotePartner(false);
    this.clearRemoteTyping();
    this.setLocalTyping(false);
    if(roomCodeFromUrl(location.search)){try{history.replaceState(null,'',location.pathname);}catch{/* URL cleanup is optional */}}
    this.ui.toast(this.ui.language==='hi'?'Room chhod diya. Akele mode mein wapas.':'Left the room. Back to solo.');
  }
  liveToast(message,ms){if(!this.liveOpen)this.ui.toast(message,ms);}
  autoJoinFromLink(){
    if(this.liveAutoTried)return;
    const code=roomCodeFromUrl(location.search);
    if(!code)return;
    this.liveAutoTried=true;
    this.joinLiveRoom(code);
  }
  clearRemoteTyping(){clearTimeout(this.remoteTypingTimer);this.remoteTypingTimer=null;this.ui.setChatTyping(null);}
  onLiveStatus(snapshot){
    this.ui.renderLive({...snapshot,link:this.liveInviteLink()});
  }
  onLiveJoined({code,actor,partner,rejoined}){
    if(!this.characters)return;
    if(actor&&this.characters.activeId!==actor){
      this.reactions?.cancel();this.chat?.cancel();this.setLocalTyping(false);
      this.characters.switch(actor,this.pov);
      this.save=this.store.update({selected:actor});
      const select=this.ui.$('character-select');if(select)select.value=actor;
      this.saveProgress();
    }
    this.characters.setRemotePartner(true);
    if(partner)this.chat?.cancelPending();
    this.ui.renderLive({...this.realtime.snapshot(),link:this.liveInviteLink()});
    const hi=this.ui.language==='hi';const name=partner?this.ui.reactionName(partner):'';
    if(partner&&!rejoined)this.liveToast(hi?`Room ${code} — ${name} ${partner==='girl'?'aa gayi':'aa gaya'} ♥`:`Room ${code} — ${name} joined you ♥`);
    else if(!partner&&!rejoined)this.liveToast(hi?`Room ${code} ban gaya — code ya link partner ko bhejo.`:`Room ${code} is ready — send the code or link to your partner.`,4200);
    else if(rejoined)this.liveToast(hi?'Live room se phir jud gaye ♥':'Reconnected to the live room ♥');
  }
  onLiveLeft(){
    this.characters?.setRemotePartner(false);this.clearRemoteTyping();this.setLocalTyping(false);
    this.ui.renderLive({...this.realtime?.snapshot(),code:null,partner:null,link:''});
    this.liveToast(this.ui.language==='hi'?'Room band ho gaya — akele mode mein wapas.':'The room closed — back to solo.');
  }
  onLivePeer({joined,actor}){
    if(!this.characters)return;
    const hi=this.ui.language==='hi';const name=actor?this.ui.reactionName(actor):'';
    this.clearRemoteTyping();
    if(joined){
      this.characters.setRemotePartner(true);this.chat?.cancelPending();
      this.audio?.effect?.('bell');
      this.liveToast(hi?(actor==='girl'?`${name} aa gayi ♥ — ab saath khelo!`:`${name} aa gaya ♥ — ab saath khelo!`):`${name} is here ♥ — play together!`,4200);
    }else{
      this.characters.setRemotePartner(false);this.setLocalTyping(false);
      this.liveToast(hi?(actor==='girl'?`${name} chali gayi… room code se dobara aa sakti hai.`:`${name} chala gaya… room code se dobara aa sakta hai.`):`${name} left… they can rejoin with the same code.`,4200);
    }
    this.ui.renderLive({...this.realtime?.snapshot(),link:this.liveInviteLink()});
  }
  onLiveChat(message){
    if(!this.chat||!this.characters||!message)return;
    this.clearRemoteTyping();
    this.chat.receive(message.text,{fromId:message.from});
  }
  onLiveTyping({actor,typing}){
    if(!actor)return;
    if(typing){this.ui.setChatTyping(actor);clearTimeout(this.remoteTypingTimer);this.remoteTypingTimer=setTimeout(()=>this.ui.setChatTyping(null),4500);}
    else this.clearRemoteTyping();
  }
  onLiveReaction({actor,kind}){
    const spec=REACTIONS[kind];if(!spec||!this.characters||!actor)return;
    this.characters.performRemoteReaction(actor,kind,{duration:1.9});
    this.reactions?.spawnFloat(actor,spec,'reply');
    this.audio?.effect?.(spec.sound);
    this.ui.reactionEvent({phase:'send',kind,senderId:actor,recipientId:this.characters.activeId,glyph:spec.glyph});
  }
  onLiveError({error}){
    const hi=this.ui.language==='hi';
    const copy={
      invalid_code:hi?'Code 4 akshar ka hona chahiye.':'The code should be 4 characters.',
      not_found:hi?'Ye room code nahi mila — dobara check karo.':'That room code was not found — check it again.',
      full:hi?'Ye room already bhar chuka hai.':'That room is already full.',
      busy:hi?'Abhi bahut saare rooms khule hain — thodi der baad try karo.':'Too many rooms right now — try again shortly.',
      timeout:hi?'Live server se connection nahi hua — phir try karo.':'Could not reach the live server — try again.',
      unreachable:hi?'Live server se connection nahi ho raha.':'The live server is not reachable.',
    }[error];
    if(copy)this.ui.toast(copy,4200);
  }
  updateRealtime(dt){
    const realtime=this.realtime;if(!realtime||!this.characters||!realtime.paired)return;
    const step=realtime.remoteStep(dt);
    if(step)this.characters.applyRemoteState(step,dt);
    const actor=this.characters.player;const position=actor.holder.position;
    realtime.tick(dt,{x:position.x,y:position.y,z:position.z,heading:this.characters.heading,pose:actor.pose,activity:this.activity||''});
  }
  setActivity(kind){
    if(this.activity&&this.activity!==kind)this.exitActivity();
    this.reactions?.cancel();this.chat?.cancel();this.activity=kind;this.rides=this.rides??{};
    if(!this.rides[kind]){
      const constructors={boat:()=>new BoatRide(this.characters,this.island),balloon:()=>new BalloonRide(this.characters,this.island),bike:()=>new BikeRide(this.characters,this.island),bench:()=>new LetterScene(this.characters,this.ui,this.audio,this.letterData,{onClose:()=>this.exitActivity()}),dance:()=>new DanceScene(this.characters,this.engine.scene)};
      this.rides[kind]=constructors[kind]();
    }
    // Activities are re-entered, but entered exactly once per transition.
    this.activityOrbit={yaw:0,pitch:0,zoom:1};
    this.rides[kind].enter();
    this.setMode('activity');this.ui.showActivity(kind);this.ui.prompt(null);this.audio.effect('tap');
    this.save=this.store.update({discovered:{...this.save.discovered,[kind==='bench'?'letter':kind]:true}});
    if(kind!=='bench')this.ui.toast(this.ui.activityCaption(kind));
  }
  interact(){
    if(!this.spot||this.mode!=='roam')return;
    if(this.spot.action==='clock')this.previewMidnight();else this.setActivity(this.spot.action);
  }
  activityPrimary(){
    if(this.activity==='balloon'){
      if(this.rides.balloon.landing)return;
      this.controls.clearFlight();this.ui.releaseFlightButtons();this.rides.balloon.land();
      this.ui.$('activity-detail').textContent=this.ui.language==='hi'?'Dheere se apne chhote island par wapas…':'Gently back to my little island…';
    }else if(this.activity==='bench')this.rides.letter.close();
    else this.exitActivity();
  }
  exitActivity(playSound=true){
    if(!this.activity)return;
    const previous=this.activity;const ride=this.rides?.[previous];
    if(previous==='bench'){if(this.finale)ride.detach();else ride.dispose();}else ride?.exit();
    if(this.rides&&previous!=='bike')delete this.rides[previous];this.activity=null;this.pendingLetterStart=0;this.ui.hideActivity();this.ui.$('letter-scene').hidden=true;
    if(!this.finale)this.setMode('roam');if(playSound)this.audio.effect('tap');
  }
  restoreControls(){
    if(!this.controls)return;
    if(this.mode==='photo')this.controls.setContext('photo');
    else if(this.mode==='activity'&&this.activity!=='bench')this.controls.setContext('activity');
    else if(this.mode==='roam'&&!this.previewing&&!this.finale&&!this.travelState)this.controls.setContext('roam');
    else this.controls.setContext('menu');
  }
  openDialog(id){this.controls?.setContext('menu');this.ui.releaseFlightButtons();if(id==='settings-dialog'){this.ui.fillSettings(this.settings);this.ui.$('character-select').value=this.characters?.activeId??this.save.selected;}this.ui.$(id).showModal();}
  applySettings(){
    this.save=this.store.update({settings:this.ui.readSettings()});this.settings=this.save.settings;
    this.engine.applyQuality(this.settings);this.controls.apply(this.settings);this.audio.apply(this.settings);this.ui.applyLanguage(this.settings.language);
    this.particles?.setQuality(this.settings.quality);
    if(this.hearts)this.hearts.settings=this.settings;
  }
  togglePOV(){
    if(this.mode!=='roam'||this.previewing)return;
    this.pov=this.pov==='third'?'first':'third';this.characters.setPOV(this.pov);this.save=this.store.update({pov:this.pov});
    this.ui.toast(this.pov==='first'?'Through your eyes. ':'A little view of us. ',2200);
  }
  travel(id){
    if(!this.characters||this.travelState)return;
    this.reactions?.cancel();this.chat?.cancel();
    if(this.mode==='photo')this.closePhoto();if(this.activity)this.exitActivity(false);
    if(this.previewing){this.clock.stopPreview();this.previewing=false;}
    this.controls.setContext('menu');this.travelState={id,elapsed:0,moved:false};this.ui.travel(true);
  }
  updateTravel(dt){
    const travel=this.travelState;if(!travel)return;travel.elapsed+=dt;
    if(travel.elapsed>=0.32&&!travel.moved){
      const position=TRAVEL[travel.id];this.characters.detach();this.characters.player.holder.position.set(position.x,position.y,position.z);
      this.characters.companion.holder.position.set(position.x+1.25,position.y,position.z+1.2);
      this.characters.player.play('roam');this.characters.companion.play('roam');this.cameraYaw=0;travel.moved=true;
    }
    if(travel.elapsed>=1.3){this.travelState=null;this.ui.travel(false);this.restoreControls();this.saveProgress();}
  }
  enterPhoto(){
    if(!this.characters||this.previewing||this.finale||this.activity==='bench'||this.travelState)return;
    if(this.mode==='photo')return;
    this.reactions?.cancel();this.chat?.cancel();
    this.photoReturnMode=this.mode;
    this.ui.$('activity-hud').hidden=true;this.mode='photo';this.ui.setScreen('photo');this.ui.photoMode(true);this.controls.setContext('photo');
    const source=this.characters.player.holder.position;this.photo=new CameraMode(this.engine,source);
    this.ui.toast('Drag to frame · scroll to zoom · WASD to fly · Q / R for height',3400);
  }
  closePhoto(){
    if(this.mode!=='photo')return;this.photo=null;this.ui.photoMode(false);document.body.classList.remove('clean-photo');this.ui.$('clean-photo').checked=false;
    if(this.photoReturnMode==='activity'&&this.activity){this.mode='activity';this.ui.setScreen('activity');this.ui.showActivity(this.activity);this.controls.setContext('activity');}
    else{this.setMode('roam');}
  }
  async capture(){
    if(!this.photo||this.capturing)return;this.capturing=true;this.ui.$('shutter-button').disabled=true;
    try{
      const blob=await this.photo.capture();downloadPhoto(blob);
      this.photoStore??=new PhotoStore();
      let persisted=true;
      try{await this.photoStore.save(blob);}catch{persisted=false;}
      this.audio.effect('shutter');this.ui.$('flash').classList.remove('flash');void this.ui.$('flash').offsetWidth;this.ui.$('flash').classList.add('flash');
      this.ui.toast(persisted?'A little forever. Photo saved in your gallery & downloads.':'Photo downloaded. This browser cannot keep it in the gallery after reload.',4800);
    }catch(error){console.error(error);this.ui.toast('This moment needs one more try. Your browser could not save the photo.',4500);}
    finally{this.capturing=false;this.ui.$('shutter-button').disabled=false;}
  }
  async openGallery(){
    this.photoStore??=new PhotoStore();const photos=await this.photoStore.list();const grid=this.ui.$('gallery-content');
    grid.replaceChildren();
    for(const item of photos){
      const url=item.src;
      const figure=document.createElement('figure');figure.className='gallery-item';
      const image=document.createElement('img');image.src=url;image.alt='A captured moment on our New Year island';image.loading='lazy';
      const link=document.createElement('a');link.href=url;link.download=`our-little-moment-${new Date(item.createdAt).toISOString().replaceAll(':','-').slice(0,19)}.png`;link.textContent='↓ Save';link.ariaLabel='Download this photo';
      const time=document.createElement('time');time.dateTime=new Date(item.createdAt).toISOString();time.textContent='· a little forever';
      figure.append(image,link,time);grid.append(figure);
    }
    this.ui.$('gallery-empty').hidden=photos.length>0;this.openDialog('gallery-dialog');
  }
  async previewMidnight(){
    if(!this.ready||this.previewing||this.finale)return;
    this.reactions?.cancel();this.chat?.cancel();
    this.ui.$('settings-dialog').close();if(this.mode==='photo')this.closePhoto();if(this.activity)this.exitActivity(false);
    this.previewing=true;this.clock.startPreview();this.controls.setContext('menu');this.ui.$('hud').hidden=false;this.ui.toast('A little preview of our midnight…');
  }
  async startFinale(preview=false){
    if(this.finale)return;
    this.reactions?.cancel();this.chat?.cancel();
    if(this.activity)this.exitActivity(false);if(this.mode==='photo')this.closePhoto();
    this.finale=true;this.previewing=preview;this.finaleElapsed=0;this.controls.setContext('menu');this.ui.setScreen('finale');this.ui.finale(true);
    this.ui.$('countdown-banner').hidden=true;this.ui.$('finale-title').textContent=`${document.documentElement.lang==='hi'?'Naya Saal Mubarak ho':'Happy New Year'}, ${this.names.girlfriend}`;
    this.fireworks.start();this.hearts.settings=this.settings;
    try{await this.hearts.start();}catch(error){console.error(error);this.ui.toast('The night is still ours. Photos will appear when the memory files are ready.');}
    this.audio.effect('bell');this.audio.effect('heart');
    if(!preview)this.save=this.store.update({finaleSeen:true});
  }
  returnFromFinale(show=true){
    if(this.finale){this.finale=false;this.fireworks.stop();this.hearts.stop();this.clock.stopPreview();this.previewing=false;this.ui.finale(false);if(show){this.setMode('roam');this.ui.toast('New year. Same favourite person.');}}
    else if(this.previewing){this.clock.stopPreview();this.previewing=false;this.setMode('roam');}
  }
  updateFollowCamera(dt,movement){
    this.cameraYaw-=movement.x;this.cameraPitch=clamp(this.cameraPitch+movement.y,-0.05,0.9);this.cameraDistance=clamp(this.cameraDistance+movement.zoom,3.4,10.5);
    const playerPosition=this.characters.player.holder.position;
    const target=playerPosition.clone();target.y+=this.pov==='first'?1.57:1.28;
    let offset=new THREE.Vector3(Math.sin(this.cameraYaw)*Math.cos(this.cameraPitch),Math.sin(this.cameraPitch),Math.cos(this.cameraYaw)*Math.cos(this.cameraPitch)).multiplyScalar(this.pov==='first'?0.06:this.cameraDistance);
    if(this.pov!=='first'){
      for(let i=1;i<=24;i+=1){const point=target.clone().addScaledVector(offset,i/24);if(this.island.colliders.some((wall)=>{if(wall.type==='circle')return Math.hypot(point.x-wall.x,point.z-wall.z)<wall.radius+0.16&&point.y<17;return point.x>wall.x-wall.width/2&&point.x<wall.x+wall.width/2&&point.z>wall.z-wall.depth/2&&point.z<wall.z+wall.depth/2&&point.y<8;})){offset.multiplyScalar((i-1)/24);break;}}
    }
    const cameraPosition=target.clone().add(offset);
    if(this.settings.reducedMotion)this.engine.camera.position.copy(cameraPosition);else this.engine.camera.position.lerp(cameraPosition,Math.min(1,dt*6));
    this.engine.camera.lookAt(target);this.engine.camera.fov=this.pov==='first'?61:54;this.engine.camera.updateProjectionMatrix();
  }
  update(dt){
    this.updateTravel(dt);
    const pause=!!document.querySelector('dialog[open]');if(pause)return;
    if(this.mode==='trailer'){this.trailer?.update(dt,this.ui,this.settings.reducedMotion);return;}
    if(this.mode==='roam'&&this.characters&&!this.previewing&&!this.travelState){
      for(const [index,kind] of REACTION_ORDER.entries())if(this.controls.consume(`react${index+1}`))this.react(kind);
      this.reactions?.update(dt);this.chat?.update(dt);this.updateRealtime(dt);
      const movement=this.controls.movement();
      if(this.controls.consume('jump'))this.characters.jump();
      this.characters.update(dt,movement,this.cameraYaw,this.settings);this.ik?.update(dt);this.updateFollowCamera(dt,this.controls.cameraDelta());
      this.spot=nearestSpot(this.characters.player.holder.position.x,this.characters.player.holder.position.z,SPOTS);
      this.ui.prompt(this.spot);this.spot?this.ui.setLocation(this.spot.label):this.ui.setLocation(CONTENT.tagline);
      if(this.controls.consume('action'))this.interact();
      if(this.controls.consume('pov'))this.togglePOV();
    }
    if(this.mode==='activity'){
      const ride=this.rides?.[this.activity];if(!ride)return;
      const movement=this.controls.movement();const drag=this.controls.cameraDelta();
      const orbit=this.activityOrbit??(this.activityOrbit={yaw:0,pitch:0,zoom:1});
      orbit.yaw-=drag.x;orbit.pitch=clamp(orbit.pitch+drag.y,-0.75,0.9);orbit.zoom=clamp(orbit.zoom+drag.zoom,0.55,1.8);
      if(this.activity==='boat')this.shot=ride.update(dt,movement,this.settings,orbit);
      if(this.activity==='balloon'){this.shot=ride.update(dt,movement,this.settings,orbit);this.ui.setHeight(this.shot?.altitude??0);if(this.shot?.completed){this.exitActivity();return;}}
      if(this.activity==='bike'){this.shot=ride.update(dt,movement,this.settings,orbit);this.ui.setHeight?.(clamp(Math.abs(this.shot?.speed??0)/9.2,0,1));}
      if(this.activity==='bench'){
        if(this.pendingLetterStart===0&&ride.active){this.pendingLetterStart=1.2;ride.update(dt,this.controls);}else if(!ride.active&&this.pendingLetterStart>0){this.pendingLetterStart-=dt;ride.update(dt,this.controls);if(this.pendingLetterStart<=0){ride.beginTyping();this.controls.setContext('menu');}}else{ride.update(dt,this.controls);}
        this.shot=ride.camera();
      }
      if(this.activity==='dance')this.shot=ride.update(dt,this.settings);
      if(this.shot)this.applyShot(dt,this.shot);
    }
    if(this.mode==='photo'){
      this.photo?.update(dt,this.controls.movement(),this.controls.cameraDelta(),this.controls.movement().vertical);
    }
    if(this.previewing&&!this.finale){const p=new THREE.Vector3(Math.sin(this.elapsed*0.055)*26,8,Math.cos(this.elapsed*0.055)*26-7);this.applyShot(dt,{position:p,target:new THREE.Vector3(0,10,-7),fov:48});}
    if(this.finale&&this.ready){this.finaleElapsed+=Math.min(0.5,dt);
    const portrait=window.innerWidth<window.innerHeight;this.applyShot(dt,{position:new THREE.Vector3(portrait?3:4,portrait?25:24,portrait?67:66),target:new THREE.Vector3(portrait?3:0,portrait?33:33,-12),fov:portrait?58:54});}
    if(this.controls.consume('camera')){if(this.mode==='photo')this.closePhoto();else this.enterPhoto();}
    if(this.characters&&['roam','activity'].includes(this.mode)){this.elapsedSave+=dt;if(this.elapsedSave>2){this.elapsedSave=0;this.saveProgress();}}
  }
  applyShot(dt,shot){
    const smooth=this.settings.reducedMotion?1:Math.min(1,dt*3.5);
    this.engine.camera.position.lerp(shot.position,smooth);this.engine.camera.lookAt(shot.target);
    if(this.engine.camera.fov!==shot.fov){this.engine.camera.fov=shot.fov;this.engine.camera.updateProjectionMatrix();}
  }
  saveProgress(){if(!this.characters||this.finale)return;this.save=this.store.update({selected:this.characters.activeId,position:this.characters.positions(),pov:this.pov,hasSelected:true});}
  frame(){
    const now=performance.now();this.lastFrame??=now;
    const rawDt=Math.max(0,(now-this.lastFrame)/1000);this.lastFrame=now;
    const dt=Math.min(0.1,rawDt);this.elapsed+=Math.min(rawDt,0.5);
    const fall=nightfallTarget(new Date());const override=requestedNightfallOverride();
    const environmentNight=override??fall.night;
    const targetNight=this.finale?Math.max(0.93,environmentNight):this.mode==='trailer'?0.42:environmentNight;
    this.nightfall={...fall,night:environmentNight,override:override!==null,target:targetNight};
    this.engine.update(dt,this.elapsed,targetNight,this.settings.reducedMotion);
    if(!this.characters)Object.values(this.actors??{}).forEach((a)=>a.mixer.update(Math.min(rawDt,0.5)));
    if(this.ready)this.update(dt);
    if(this.characters)this.ui.map(this.characters.actorPositions(),this.characters.activeId);
    const timeState=this.clock?.update(rawDt,{finaleSeen:!this.characters||this.save.finaleSeen,finaleActive:this.finale,enabled:!!this.characters})??{isCountingDown:false};
    this.ui.setCountdown(timeState.seconds??0,(timeState.isCountingDown&&!this.finale&&this.ready)??false);
    if(this.fireworks)this.fireworks.update(Math.min(rawDt,0.5),this.settings.reducedMotion,this.settings.quality);
    if(this.particles)this.particles.update(Math.min(rawDt,0.5),this.elapsed,this.engine.night??0.58,this.settings.reducedMotion,this.settings.quality);
    if(this.hearts?.active)this.hearts.update(Math.min(rawDt,0.5),this.engine.camera,this.settings.reducedMotion);
    this.engine.render(dt);
    this.metrics.frames++;if(now-this.lastMetric>1500){this.metrics.fps=Math.round(this.metrics.frames*1000/(now-this.lastMetric));this.metrics.frames=0;this.lastMetric=now;}
  }
  exposeDiagnostics(){
    window.__islandDebug=this;window.__islandDebug.setDisplacement=setDisplacement;window.__islandDebug.setIK=setIKEnabled;
    window.__island=Object.freeze({
      getState:()=>({ready:this.ready,mode:this.mode,activity:this.activity,character:this.characters?.activeId??this.save.selected,pov:this.pov,position:this.characters?.positions()??this.save.position,reaction:this.reactions?.debug()??null,chat:this.chat?.debug()??null,live:this.realtime?.debug()??null,companion:this.characters?.companion?{x:this.characters.companion.holder.position.x,y:this.characters.companion.holder.position.y,z:this.characters.companion.holder.position.z,heading:this.characters.companion.holder.rotation.y,pose:this.characters.companion.pose,reaction:this.characters.companion.reaction?.kind??null,remotePartner:this.characters.remotePartner}:null,personalPhotoCount:this.personalPhotos.length,realisticCharacters:this.realisticCharacters,realClips:this.actors?Object.fromEntries(Object.entries(this.actors).map(([id,a])=>[id,a.clips.map((c)=>c.name)])):{},finale:this.finale,previewing:this.previewing,photoCount:this.hearts?.cards.length??0,heartTargetDistance:Math.max(0,...(this.hearts?.cards??[]).map(card=>card.position.distanceTo(card.userData.target))),finaleElapsed:this.finaleElapsed??0,fps:this.metrics.fps,drawCalls:this.engine.renderStats.sceneCalls,triangles:this.engine.renderStats.sceneTriangles,gc:this.performance,postfx:this.engine.postfx,shadows:this.engine.shadows,ibl:this.engine.ibl,water:this.engine.water,atmosphere:this.engine.atmosphere,nightfall:this.nightfall?{...this.nightfall,current:this.engine.night}:null,particles:this.particles?.diagnostics()??null,balloon:this.activity==='balloon'&&this.rides?.balloon?{x:this.rides.balloon.x,z:this.rides.balloon.z,altitude:this.rides.balloon.altitude,landing:this.rides.balloon.landing}:null,bike:this.activity==='bike'&&this.rides?.bike?{x:this.rides.bike.state.x,z:this.rides.bike.state.z,heading:this.rides.bike.state.heading,speed:this.rides.bike.state.speed,steer:this.rides.bike.state.steer,lean:this.rides.bike.state.lean,wheelSpin:this.rides.bike.state.wheelSpin}:null,orbit:this.activityOrbit??null,instancing:this.island?.instancing??null,trees:this.island?.trees?.totals??null,ik:this.ik?.diagnostics()??null,displacement:displacementDiagnostics(),render:{calls:this.engine.renderStats.sceneCalls,triangles:this.engine.renderStats.sceneTriangles,points:this.engine.renderStats.scenePoints,lines:this.engine.renderStats.sceneLines,totalCalls:this.engine.renderStats.totalCalls,totalTriangles:this.engine.renderStats.totalTriangles,postCalls:this.engine.renderStats.postCalls,postTriangles:this.engine.renderStats.postTriangles,geometries:this.engine.renderer.info.memory.geometries,textures:this.engine.renderer.info.memory.textures},rig:this.actors?Object.fromEntries(Object.entries(this.actors).map(([id,a])=>[id,{clip:a.activeAction?.getClip().name??null,time:a.activeAction?.time??0,weight:a.activeAction?.getEffectiveWeight()??0,running:a.activeAction?.isRunning()??false,tracks:a.activeAction?.getClip().tracks.length??0,position:a.holder.position.toArray(),parent:a.holder.parent?.name||a.holder.parent?.type||null,modelRotation:a.model.rotation.toArray().slice(0,3),pelvis:a.model.getObjectByName('Bip01_Pelvis')?.getWorldPosition(new THREE.Vector3()).toArray(),head:a.model.getObjectByName('Bip01_Head')?.getWorldPosition(new THREE.Vector3()).toArray(),bone:a.bones[0]&&{name:a.bones[0].name,rotation:a.bones[0].rotation.toArray().slice(0,3)}}])):{},wading:this.characters?.wading??false,externalMotion:this.characters?.externalMotion??false,camera:{position:this.engine.camera.position.toArray(),rotation:this.engine.camera.rotation.toArray().slice(0,3),fov:this.engine.camera.fov},modeDt:this.lastFrame}),
    });
  }
}

const game=new IslandGame();
game.init();
