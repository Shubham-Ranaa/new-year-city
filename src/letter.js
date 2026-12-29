import * as THREE from 'three';

export function validateLetter(data) {
  if(!data||!Array.isArray(data.lines)||!data.lines.length||typeof data.signature!=='string')throw new Error('Letter must contain non-empty lines and a signature.');
  return data.lines.map((line)=>({text:String(line.text),pauseMs:Number.isFinite(line.pauseMs)?Math.max(0,Math.min(10000,line.pauseMs)):550}));
}

export function nextTypewriterIndex(text,time,msPerCharacter) {
  return Math.min(Array.from(text).length,Math.floor(Math.max(0,time)/(msPerCharacter/1000)));
}

export class LetterScene {
  constructor(characters,ui,audio,data,{onClose=()=>{}}={}){
    this.characters=characters;this.ui=ui;this.audio=audio;this.lines=validateLetter(data);this.data=data;this.onClose=onClose;this.active=false;this.completed=false;this.lineIndex=0;this.lineTime=0;this.typingMs=data.typingMs??32;
    this.close=this.close.bind(this);this.reveal=this.reveal.bind(this);
  }
  enter(){
    this.characters.externalMotion=true;this.elapsed=0;this.active=false;this.startTime=0;
    this.characters.player.holder.position.set(-14.67,0.27,86.65);this.characters.player.holder.rotation.set(0,0,0);
    this.characters.companion.holder.position.set(-13.33,0.27,86.65);this.characters.companion.holder.rotation.set(0,0,0);
    this.characters.player.play('sit');this.characters.companion.play('sit');
    this.characters.player.mixer.update(0);this.characters.companion.mixer.update(0);
    this.ui.resetLetter();this.ui.$('letter-scene').hidden=true;
    this.ui.on('letter-reveal','click',this.reveal);this.ui.on('letter-close','click',this.close);
  }
  beginTyping(){
    this.active=true;this.ui.$('letter-scene').hidden=false;
    this.progress={line:0,char:0,time:0,pause:false,finished:false};this.startLine();
  }
  startLine(){
    this.currentParagraph=this.ui.appendLetterLine('');this.currentParagraph.setAttribute('data-letter-line',String(this.progress.line));
    this.currentParagraph.firstChild.textContent='';
  }
  update(dt,controls){
    if(!this.active){controls.setContext('menu');Object.values(this.characters.actors).forEach((a)=>a.mixer.update(dt));return;}
    this.elapsed+=dt;Object.values(this.characters.actors).forEach((a)=>a.mixer.update(dt));
    if(this.progress.finished)return;
    this.progress.time+=dt;
    const line=this.lines[this.progress.line];
    if(!this.progress.pause){
      const next=nextTypewriterIndex(line.text,this.progress.time,this.typingMs);
      if(next!==this.progress.char){
        this.progress.char=next;this.currentParagraph.firstChild.textContent=Array.from(line.text).slice(0,next).join('');
        if(next%6===0)this.audio.effect('type');
      }
      if(next>=Array.from(line.text).length){this.progress.pause=true;this.progress.time=0;this.currentParagraph.querySelector('.typing-caret')?.remove();}
    }else if(this.progress.time>=line.pauseMs/1000){
      this.progress.line+=1;this.progress.time=0;this.progress.pause=false;
      if(this.progress.line<this.lines.length)this.startLine();
      else{this.progress.finished=true;this.ui.finishLetter(this.data.signOff,this.data.signature);}
    }
  }
  reveal(){
    if(!this.active)return;
    this.progress.finished=true;this.ui.resetLetter();this.lines.forEach((line)=>this.ui.appendLetterLine(line.text,true));
    this.ui.finishLetter(this.data.signOff,this.data.signature);
  }
  camera(){return {position:new THREE.Vector3(-18.3,3.2,81.9),target:new THREE.Vector3(-13,1.05,90),fov:48};}
  close(){
    this.active=false;this.completed=true;
    this.ui.off?.('letter-reveal','click',this.reveal);
    document.getElementById('letter-reveal').removeEventListener('click',this.reveal);document.getElementById('letter-close').removeEventListener('click',this.close);
    this.ui.$('letter-scene').hidden=true;
    this.characters.detach();this.characters.player.holder.position.set(-15.4,0,83.7);this.characters.companion.holder.position.set(-12.5,0,82.7);
    this.characters.player.play('roam');this.characters.companion.play('roam');this.onClose();
  }
  dispose(){document.getElementById('letter-reveal')?.removeEventListener('click',this.reveal);document.getElementById('letter-close')?.removeEventListener('click',this.close);}
}
