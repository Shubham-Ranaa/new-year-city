import * as THREE from 'three';

const SHOTS = [
  { duration:12,from:[145,44,160],to:[96,30,120],target:[0,0,8] },
  { duration:10,from:[-42,26,42],to:[31,23,28],target:[0,7,-7] },
  { duration:12,from:[11,6,53],to:[-11,5,58],target:[0,2,39] },
  { duration:10,from:[23,7,116],to:[14,4,107],target:[-14,1,86] },
];

export class Trailer {
  constructor(engine, onFinish) {this.engine=engine;this.onFinish=onFinish;this.elapsed=0;this.done=false;this.duration=44;this.active=true;this.stop=this.stop.bind(this);}
  start(){document.getElementById('skip-trailer').addEventListener('click',this.stop);}
  update(dt,ui,reducedMotion=false){
    if(!this.active)return;
    this.elapsed+=Math.min(dt,1);
    const progress=Math.min(this.elapsed/this.duration,1);
    let t=this.elapsed,index=0;while(index<SHOTS.length-1&&t>SHOTS[index].duration){t-=SHOTS[index].duration;index+=1;}
    const shot=SHOTS[index];const fraction=Math.min(1,t/shot.duration);const smooth=fraction*fraction*(3-2*fraction);
    this.engine.camera.position.fromArray(shot.from).lerp(new THREE.Vector3().fromArray(shot.to),smooth);
    this.engine.camera.lookAt(new THREE.Vector3().fromArray(shot.target));
    ui.updateTrailer(reducedMotion?0:Math.min(0.999,progress));
    if(this.elapsed>=this.duration)this.stop();
  }
  stop(){if(this.done)return;this.done=true;this.active=false;document.getElementById('skip-trailer').removeEventListener('click',this.stop);this.onFinish();}
  dispose(){this.active=false;document.getElementById('skip-trailer').removeEventListener('click',this.stop);}
}
