import { clamp } from './worldMath.js';

export class Controls {
  constructor(canvas, joystick, knob) {
    canvas.tabIndex=0;
    this.canvas=canvas;this.joystick=joystick;this.knob=knob;this.context='menu';
    this.keys=new Set();this.pressed=new Set();this.pointer=null;this.joystickPointer=null;
    this.axis={x:0,y:0};this.drag={x:0,y:0};this.zoom=0;this.settings={sensitivity:0.9,joystickSize:1};
    this.listeners=[];this.activityVertical=0;this.activityFlight=new Set();this.activityNudges=new Map();
    this.listen(window,'keydown',(event)=>this.keyDown(event));
    this.listen(window,'keyup',(event)=>{this.keys.delete(event.code);});
    this.listen(window,'blur',()=>this.clear());
    this.listen(document,'visibilitychange',()=>{if(document.hidden)this.clear();});
    this.listen(canvas,'pointerdown',(event)=>this.cameraDown(event));
    this.listen(window,'pointermove',(event)=>this.pointerMove(event));
    this.listen(window,'pointerup',(event)=>this.pointerUp(event));
    this.listen(window,'pointercancel',(event)=>this.pointerUp(event));
    this.listen(canvas,'wheel',(event)=>{if(this.context==='menu')return;event.preventDefault();this.zoom+=event.deltaY*0.007;},{passive:false});
    this.listen(joystick,'pointerdown',(event)=>this.joystickDown(event));
    this.listen(canvas,'contextmenu',(event)=>event.preventDefault());
  }
  listen(target,type,callback,options){target.addEventListener(type,callback,options);this.listeners.push(()=>target.removeEventListener(type,callback,options));}
  setContext(context){this.context=context;this.axis={x:0,y:0};this.keys.clear();this.pressed.clear();this.drag={x:0,y:0};this.pointer=null;this.clearFlight();this.resetJoystick();}
  apply(settings){this.settings={...this.settings,...settings};this.joystick.style.transform=`scale(${settings.joystickSize})`;this.joystick.style.transformOrigin='bottom left';}
  isEditable(event){return event.target instanceof HTMLElement&&(event.target.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName)||(event.target.tagName==='BUTTON'&&['Space','Enter'].includes(event.code)));}
  keyDown(event){
    if(this.isEditable(event)||event.ctrlKey||event.metaKey||event.altKey)return;
    if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyE','KeyC','KeyV','Digit1','Digit2','Digit3','Digit4'].includes(event.code)&&this.context!=='menu')event.preventDefault();
    if(event.repeat)return;
    this.keys.add(event.code);
    const mapping={KeyE:'action',Space:'jump',KeyC:'camera',KeyV:'pov',Digit1:'react1',Digit2:'react2',Digit3:'react3',Digit4:'react4'};
    if(mapping[event.code]&&this.context!=='menu')this.pressed.add(mapping[event.code]);
  }
  press(action){this.pressed.add(action);}
  consume(action){const has=this.pressed.has(action);this.pressed.delete(action);return has;}
  movement(){
    if(this.context!=='roam'&&this.context!=='activity'&&this.context!=='photo')return {x:0,y:0,vertical:0,run:false};
    let x=this.axis.x,y=this.axis.y;
    const now=performance.now();
    const nudged=(action)=>{
      const nudge=this.activityNudges.get(action);
      if(!nudge)return false;
      if(nudge.pending){nudge.pending=false;return true;}
      if(nudge.until>now)return true;
      this.activityNudges.delete(action);return false;
    };
    const flight=(action)=>this.activityFlight.has(action)||nudged(action);
    if(this.keys.has('KeyA')||this.keys.has('ArrowLeft'))x-=1;
    if(this.keys.has('KeyD')||this.keys.has('ArrowRight'))x+=1;
    if(this.keys.has('KeyW')||this.keys.has('ArrowUp'))y-=1;
    if(this.keys.has('KeyS')||this.keys.has('ArrowDown'))y+=1;
    if(flight('left'))x-=1;if(flight('right'))x+=1;if(flight('forward'))y-=1;if(flight('back'))y+=1;
    let vertical=this.activityVertical;
    if(this.keys.has('KeyQ'))vertical-=1;
    if(this.keys.has('KeyR'))vertical+=1;
    if(flight('up'))vertical+=1;if(flight('down'))vertical-=1;
    vertical=clamp(vertical,-1,1);
    const length=Math.hypot(x,y);if(length>1){x/=length;y/=length;}
    return {x,y,vertical,run:this.keys.has('ShiftLeft')||this.keys.has('ShiftRight')||length>0.96};
  }
  joystickDown(event){
    if(['menu','letter','photo'].includes(this.context))return;
    event.preventDefault();event.stopPropagation();
    this.joystickPointer=event.pointerId;this.joystick.setPointerCapture?.(event.pointerId);this.updateJoystick(event);
  }
  updateJoystick(event){
    const rect=this.joystick.getBoundingClientRect();const max=(rect.width/2)*0.56;
    let x=event.clientX-rect.left-rect.width/2,y=event.clientY-rect.top-rect.height/2;
    const length=Math.hypot(x,y);if(length>max){x=x/length*max;y=y/length*max;}
    this.axis={x:x/max,y:y/max};
    const inverse=1/this.settings.joystickSize;
    this.knob.style.transform=`translate(${x*inverse}px,${y*inverse}px)`;
  }
  cameraDown(event){
    if(['menu','letter'].includes(this.context)||event.button!==0)return;
    // The joystick handles its own touches and stops propagation, so any drag
    // that reaches the canvas (mouse or touch, on any side) is a camera look.
    this.pointer={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};this.canvas.setPointerCapture?.(event.pointerId);event.preventDefault();
  }
  pointerMove(event){
    if(event.pointerId===this.joystickPointer){event.preventDefault();this.updateJoystick(event);return;}
    if(!this.pointer||this.pointer.id!==event.pointerId)return;
    const dx=event.clientX-this.pointer.x,dy=event.clientY-this.pointer.y;
    this.pointer.x=event.clientX;this.pointer.y=event.clientY;this.pointer.moved=true;
    this.drag.x+=dx*0.0042*this.settings.sensitivity;this.drag.y+=dy*0.0035*this.settings.sensitivity;
  }
  pointerUp(event){
    if(event.pointerId===this.joystickPointer){this.joystickPointer=null;this.resetJoystick();}
    if(this.pointer?.id===event.pointerId){this.pointer=null;}
  }
  cameraDelta(){const delta={...this.drag,zoom:this.zoom};this.drag={x:0,y:0};this.zoom=0;return delta;}
  resetJoystick(){this.axis={x:0,y:0};this.knob.style.transform='translate(0,0)';}
  clear(){this.keys.clear();this.pressed.clear();this.pointer=null;this.joystickPointer=null;this.clearFlight();this.resetJoystick();}
  setVertical(value){this.activityVertical=clamp(value,-1,1);}
  setFlight(action,active=true){if(active){this.activityNudges.delete(action);this.activityFlight.add(action);}else this.activityFlight.delete(action);}
  nudgeFlight(action,ms=240){this.activityNudges.set(action,{until:performance.now()+Math.max(0,ms),pending:true});}
  clearFlight(){this.activityFlight?.clear();this.activityNudges?.clear();this.activityVertical=0;}
  dispose(){this.listeners.forEach((off)=>off());this.clear();}
}
