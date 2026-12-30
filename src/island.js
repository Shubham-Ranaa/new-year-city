import * as THREE from 'three';
import { UNIT_GEOMETRY, instanceStatic, renderableStats } from './instancing.js';
import { applyProceduralPattern, cachedProceduralPatterns } from './proceduralTextures.js';

const materials = new Map();
function material(color, options = {}) {
  const key = `${color}:${JSON.stringify(options)}`;
  if (!materials.has(key)) {
    const { pattern, ...params } = options;
    const created = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...params });
    if (pattern) {
      created.userData.proceduralPattern = pattern;
      applyProceduralPattern(created, pattern);
    }
    materials.set(key, created);
  }
  return materials.get(key);
}
function mesh(geometry, mat, parent, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, mat);
  object.position.set(x, y, z); object.castShadow = true; object.receiveShadow = true;
  parent.add(object); return object;
}
function box(parent, width, height, depth, mat, x = 0, y = 0, z = 0) {
  const object = mesh(UNIT_GEOMETRY.box(), mat, parent, x, y, z);
  object.scale.set(width, height, depth); return object;
}
function cylinder(parent, top, bottom, height, mat, x = 0, y = 0, z = 0, segments = 16) {
  const object = mesh(UNIT_GEOMETRY.cylinder(top, bottom, segments), mat, parent, x, y, z);
  object.scale.set(bottom, height, bottom); return object;
}
function sphere(parent, radius, mat, x = 0, y = 0, z = 0, detail = 1) {
  const object = mesh(UNIT_GEOMETRY.sphere(detail), mat, parent, x, y, z);
  object.scale.setScalar(radius); return object;
}
function groupAt(parent, x, z, rotation = 0) {
  const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = rotation; parent.add(group); return group;
}
let randomSeed = 1729;
function random() { randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0; return randomSeed / 4294967296; }

function makeSign(parent, title, subtitle, x, z, rotation = 0) {
  const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = 230;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#183844'; ctx.fillRect(0, 0, 768, 230);
  ctx.strokeStyle = '#ceae79'; ctx.lineWidth = 3; ctx.strokeRect(16, 16, 736, 198);
  ctx.textAlign = 'center'; ctx.fillStyle = '#f8debb'; ctx.font = '50px Georgia'; ctx.fillText(title, 384, 108);
  ctx.fillStyle = '#aebec1'; ctx.font = '18px sans-serif'; ctx.fillText(subtitle, 384, 160);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const group = groupAt(parent, x, z, rotation);
  cylinder(group, 0.07, 0.1, 2.3, material('#654a32', { pattern: 'wood' }), -2.3, 1.15); cylinder(group, 0.07, 0.1, 2.3, material('#654a32', { pattern: 'wood' }), 2.3, 1.15);
  mesh(new THREE.PlaneGeometry(5, 1.5), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.87, side: THREE.DoubleSide }), group, 0, 2.1, 0);
  return group;
}

function makeClockFace(parent, x, y, z, rotation) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#182e46'; ctx.beginPath(); ctx.arc(256, 256, 245, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#eac48b'; ctx.lineWidth = 8; ctx.stroke();
  for (let i = 0; i < 12; i += 1) {
    const a = i / 12 * Math.PI * 2;
    const outer = 215, inner = i % 3 === 0 ? 181 : 198;
    ctx.strokeStyle = i % 3 === 0 ? '#f9ddb0' : '#bda47d'; ctx.lineWidth = i % 3 === 0 ? 6 : 3;
    ctx.beginPath(); ctx.moveTo(256 + Math.sin(a) * inner, 256 - Math.cos(a) * inner); ctx.lineTo(256 + Math.sin(a) * outer, 256 - Math.cos(a) * outer); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Group(); face.position.set(x, y, z); face.rotation.y = rotation; parent.add(face);
  mesh(new THREE.PlaneGeometry(4.5, 4.5), new THREE.MeshBasicMaterial({ map: texture, transparent: true }), face);
  const hour = new THREE.Group(); hour.position.z = 0.035; hour.userData.excludeInstancing = true; face.add(hour);
  box(hour, 0.17, 1.37, 0.04, new THREE.MeshBasicMaterial({ color: '#f8deb1' }), 0, 0.57);
  const minute = new THREE.Group(); minute.position.z = 0.065; minute.userData.excludeInstancing = true; face.add(minute);
  box(minute, 0.1, 1.95, 0.04, new THREE.MeshBasicMaterial({ color: '#ffe5b9' }), 0, 0.86);
  return { hour, minute };
}

function makeTower(root) {
  const tower = groupAt(root, 0, -7);
  const stone = material('#d4c4a4', { pattern: 'stone' }); const lightStone = material('#e9d6b4', { pattern: 'stone' }); const roof = material('#274455', { pattern: 'roof' }); const gold = material('#d9b779', { metalness: 0.42, roughness: 0.45, pattern: 'metal' });
  cylinder(tower, 3.8, 4.1, 0.55, stone, 0, 0.27, 0, 8);
  box(tower, 4.6, 10.3, 4.6, stone, 0, 5.4);
  for (const x of [-2.05, 2.05]) for (const z of [-2.05, 2.05]) cylinder(tower, 0.22, 0.29, 10.4, lightStone, x, 5.4, z, 8);
  box(tower, 5.2, 0.38, 5.2, lightStone, 0, 10.25);
  box(tower, 5.15, 4.55, 5.15, roof, 0, 12.7);
  const clockFaces = [
    makeClockFace(tower, 0, 12.7, 2.61, 0), makeClockFace(tower, 0, 12.7, -2.61, Math.PI),
    makeClockFace(tower, 2.61, 12.7, 0, Math.PI / 2), makeClockFace(tower, -2.61, 12.7, 0, -Math.PI / 2),
  ];
  box(tower, 5.6, 0.3, 5.6, gold, 0, 15.13);
  const spire = cylinder(tower, 0, 4.2, 5.5, roof, 0, 18, 0, 4); spire.rotation.y = Math.PI / 4;
  cylinder(tower, 0, 0.14, 2.0, gold, 0, 21.1, 0, 6);
  sphere(tower, 0.22, gold, 0, 22.1, 0, 1);
  for (let floor = 0; floor < 3; floor += 1) {
    const windowMat = material('#f7c987', { emissive: '#ffbe73', emissiveIntensity: 1.9, roughness: 0.4 });
    box(tower, 1.05, 1.8, 0.08, windowMat, 0, 2.0 + floor * 2.6, 2.34);
  }
  const light = new THREE.PointLight('#ffd396', 12, 27, 2); light.position.set(0, 10, 4); tower.add(light);
  return { tower, clockFaces };
}

function makeHouse(root, colliders, { x, z, width: w, depth: d, height: h, color, roof = '#784e4b', rotation = 0, shop = false }) {
  const house = groupAt(root, x, z, rotation);
  const walls = material(color, { pattern: 'plaster' }); const trim = material('#ead9b9', { pattern: 'plaster' }); const roofMat = material(roof, { pattern: 'roof' }); const warm = material('#f6cc86', { emissive: '#ffbd72', emissiveIntensity: 1.75, roughness: 0.45 });
  box(house, w, h, d, walls, 0, h / 2);
  const roofMesh = cylinder(house, 0, Math.max(w, d) * 0.75, 2.4, roofMat, 0, h + 1.17, 0, 4); roofMesh.rotation.y = Math.PI / 4; roofMesh.scale.z *= d / w;
  for (const side of [-1, 1]) {
    box(house, 1.15, 1.4, 0.08, trim, side * w * 0.26, h - 1.35, d / 2 + 0.025);
    box(house, 0.91, 1.17, 0.1, warm, side * w * 0.26, h - 1.34, d / 2 + 0.08);
    box(house, 0.07, 1.18, 0.06, trim, side * w * 0.26, h - 1.34, d / 2 + 0.14);
    box(house, 0.91, 0.06, 0.06, trim, side * w * 0.26, h - 1.34, d / 2 + 0.14);
  }
  box(house, 1.25, 2.05, 0.08, material('#415866', { pattern: 'wood' }), 0, 1.02, d / 2 + 0.06);
  sphere(house, 0.055, material('#dcba73', { metalness: 0.6 }), 0.4, 1.03, d / 2 + 0.14, 0);
  box(house, w + 0.13, 0.18, d + 0.13, trim, 0, h - 0.2, 0);
  box(house, 0.68, 2.0, 0.78, walls, w * 0.3, h + 1.65, -d * 0.14);
  if (shop) {
    box(house, w * 0.92, 0.16, 1.8, material('#d9ab87', { pattern: 'plaster' }), 0, 2.72, d / 2 + 0.73).rotation.x = 0.11;
    for (let i = -2; i <= 2; i += 1) box(house, w / 7, 0.025, 1.81, trim, i * w / 5.4, 2.82, d / 2 + 0.74).rotation.x = 0.11;
    box(house, w * 0.72, 0.52, 0.11, roofMat, 0, 3.48, d / 2 + 0.09);
  }
  const swapped = Math.abs(Math.sin(rotation)) > 0.6;
  colliders.push({ x, z, width: swapped ? d : w, depth: swapped ? w : d, type: 'box' });
  return house;
}

function makeTrees(root) {
  const positions = [];
  for (let i = 0; i < 54; i += 1) {
    const a = random() * Math.PI * 2, r = 60 + random() * 29;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if ((Math.abs(x) < 10 && z > 73) || Math.hypot(x + 14, z - 86) < 8) continue;
    positions.push({ x, z, s: 0.8 + random() * 0.5 });
  }
  for (const [x,z] of [[-21,29],[-28,32],[-43,25],[-44,0],[-51,-14],[25,32],[34,25],[37,16],[39,-14],[24,-37],[-19,-39],[-32,-32]]) positions.push({x,z,s:0.9+random()*0.5});
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.19, 0.34, 3.4, 7), material('#644d35', { pattern: 'wood' }), positions.length);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.8, 1), material('#416657', { pattern: 'foliage' }), positions.length);
  const tops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.3, 1), material('#60806a', { pattern: 'foliage' }), positions.length);
  const transform = new THREE.Object3D(); const color = new THREE.Color();
  positions.forEach(({x,z,s}, i) => {
    transform.position.set(x,1.7*s,z); transform.scale.set(s,s,s); transform.rotation.y=random()*Math.PI; transform.updateMatrix(); trunk.setMatrixAt(i,transform.matrix);
    transform.position.set(x,4.15*s,z); transform.scale.set(s,1.1*s,s); transform.updateMatrix(); crowns.setMatrixAt(i,transform.matrix);
    crowns.setColorAt(i,color.setHSL(0.34+random()*0.045,0.19+random()*0.12,0.29+random()*0.1));
    transform.position.set(x+0.35*s,5.23*s,z); transform.scale.set(s,0.98*s,s); transform.updateMatrix(); tops.setMatrixAt(i,transform.matrix);
    tops.setColorAt(i,color.setHSL(0.33+random()*0.04,0.2,0.38+random()*0.06));
  });
  for (const object of [trunk,crowns,tops]) { object.castShadow = true; object.receiveShadow = true; root.add(object); }
}

function makeFlowers(root) {
  const count = 150;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.095, 0), material('#e3b0a7'), count);
  const dummy = new THREE.Object3D(); const color = new THREE.Color();
  for (let i=0;i<count;i+=1) {
    const center=i%2===0?{x:15,z:6}:{x:-34,z:16};
    const a=random()*Math.PI*2,r=5.2+random()*3.9;
    dummy.position.set(center.x+Math.cos(a)*r,0.21,center.z+Math.sin(a)*r);
    dummy.scale.set(1+random(),0.7+random(),1+random()); dummy.updateMatrix();flowers.setMatrixAt(i,dummy.matrix);
    color.set(['#e4ad94','#f4d99d','#bf9eb4','#dcf0d0'][i%4]);flowers.setColorAt(i,color);
  }
  root.add(flowers);
}

function makeStreetLights(root) {
  const post = material('#33464e', { metalness: 0.5, roughness: 0.6, pattern: 'metal' });
  const glow = material('#ffdea8', { emissive: '#ffc379', emissiveIntensity: 3.1, roughness: 0.3 });
  for(let i=0;i<18;i+=1){
    const a=i/18*Math.PI*2,r=38.5;const x=Math.cos(a)*r,z=Math.sin(a)*r;
    const lamp=groupAt(root,x,z);cylinder(lamp,0.06,0.11,4.1,post,0,2.05,0,7);
    box(lamp,0.62,0.07,0.07,post,0.25,4.09);
    sphere(lamp,0.19,glow,0.54,3.93,0,1);
    cylinder(lamp,0.32,0.1,0.23,post,0.54,4.19,0,8);
  }
  for(const [x,z] of [[-14,85],[4,88],[-34,14],[15,12]]){
    const light=new THREE.PointLight('#ffca83',6,13,2);light.position.set(x,3.8,z);root.add(light);
  }
}

function makeDock(root) {
  const wood = material('#8a6448', { pattern: 'wood' }); const trim = material('#b59469', { pattern: 'wood' });
  for(let i=0;i<23;i+=1){box(root,5.2,0.2,0.88,wood,0.5,0.14,82+i*1.15);box(root,5.25,0.04,0.045,trim,0.5,0.27,82.4+i*1.15);}
  for(const x of [-2,3])for(let i=0;i<6;i+=1){cylinder(root,0.17,0.2,2.4,wood,x,-0.45,84+i*4.4,8);sphere(root,0.21,trim,x,0.79,84+i*4.4,0);}
  for(const x of [-1.8,3.2]){
    const pole=groupAt(root,x,96);cylinder(pole,0.055,0.08,3.3,material('#33464e', { pattern: 'metal' }),0,1.75,0,6);
    sphere(pole,0.23,material('#ffdea8',{emissive:'#ffc47e',emissiveIntensity:3.2}),0,3.43,0,1);
  }
}

function makeBench(root) {
  const bench=groupAt(root,-14,86.9);
  const wood=material('#9d7150',{pattern:'wood'}),iron=material('#354c51',{metalness:0.4,pattern:'metal'});
  for(let i=0;i<4;i+=1){box(bench,3.8,0.11,0.18,wood,0,0.73,-0.32+i*0.22);box(bench,3.8,0.14,0.11,wood,0,1.04+i*0.22,-0.48);}
  for(const x of [-1.48,1.48]){box(bench,0.12,0.72,0.79,iron,x,0.35);box(bench,0.11,1.25,0.12,iron,x,1.0,-0.5);box(bench,0.18,0.08,0.88,wood,x,1.18,0.0);}
  const envelope=groupAt(root,-14,84.3);box(envelope,0.45,0.035,0.28,material('#fff0cf'),0,0.05,0);
  cylinder(envelope,0.19,0.22,0.66,material('#d4bc8d',{pattern:'wood'}),0,0.31,0,12);
  return bench;
}

function makeDance(root) {
  const dance=groupAt(root,15,6);
  cylinder(dance,5.2,5.5,0.24,material('#927f6d',{pattern:'paving'}),0,0.04,0,48);
  cylinder(dance,4.8,4.85,0.035,material('#8d7158',{pattern:'wood'}),0,0.18,0,48);
  const glowMat=material('#e9bb87',{emissive:'#efb16c',emissiveIntensity:2.3});
  const edge=mesh(new THREE.TorusGeometry(4.93,0.05,8,64),glowMat,dance,0,0.21);edge.rotation.x=Math.PI/2;
  for(let i=0;i<12;i+=1){const a=i/12*Math.PI*2;sphere(dance,0.09,glowMat,Math.cos(a)*4.95,0.25,Math.sin(a)*4.95,0);}
  for(const [x,z]of[[-5,-5],[5,-5],[-5,5],[5,5]]){
    cylinder(dance,0.065,0.1,4.2,material('#465b55',{pattern:'metal'}),x,2.1,z,6);sphere(dance,0.13,glowMat,x,4.2,z,0);
  }
  const bulbPositions=[];
  for(let side=0;side<4;side+=1){
    const start=new THREE.Vector3(side<2?-5:5,4.12,side%2===0?-5:5);
    const end=new THREE.Vector3(side===1||side===2?-5:5,4.12,side>=2?5:-5);
    const positions=[];
    for(let i=0;i<=32;i+=1){const t=i/32;const p=start.clone().lerp(end,t);p.y-=Math.sin(t*Math.PI)*0.8;positions.push(p);if(i%2===0)bulbPositions.push(p);}
    const geometry=new THREE.BufferGeometry().setFromPoints(positions);dance.add(new THREE.Line(geometry,new THREE.LineBasicMaterial({color:'#bc9f76'})));
  }
  const bulbs=new THREE.InstancedMesh(new THREE.SphereGeometry(0.065,6,6),glowMat,bulbPositions.length);const dummy=new THREE.Object3D();
  bulbPositions.forEach((p,i)=>{dummy.position.copy(p);dummy.updateMatrix();bulbs.setMatrixAt(i,dummy.matrix);});dance.add(bulbs);
  const light=new THREE.PointLight('#ffd4a3',9,18,2);light.position.set(0,3.5,0);dance.add(light);
  makeSign(root,'Our Dance Spot','SLOW SONGS · ONLY US',15,12.5,Math.PI);
  return {group:dance,glowMat};
}

function makeBoat(root) {
  const boat=new THREE.Group();boat.position.set(5,-0.25,104);root.add(boat);
  const shape=new THREE.Shape();shape.moveTo(0,3.8);shape.bezierCurveTo(1.1,3,1.9,1.4,1.85,-2.6);shape.quadraticCurveTo(0,-3.05,-1.85,-2.6);shape.bezierCurveTo(-1.9,1.4,-1.1,3,0,3.8);
  const hullGeo=new THREE.ExtrudeGeometry(shape,{depth:0.5,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:0.08,bevelThickness:0.08});hullGeo.rotateX(-Math.PI/2);hullGeo.rotateY(Math.PI);
  mesh(hullGeo,material('#e6d8b8',{roughness:0.4,pattern:'plaster'}),boat,0,0.4);
  box(boat,2.5,0.12,4.7,material('#7f6249',{pattern:'wood'}),0,0.77,-0.15);
  box(boat,1.9,0.55,0.36,material('#f5e7ca',{pattern:'plaster'}),0,1.03,-1.3);
  box(boat,1.65,0.14,0.77,material('#967565',{pattern:'plaster'}),0,0.94,-0.96);
  box(boat,1.6,0.43,0.35,material('#f5e7ca',{pattern:'plaster'}),0,1.04,0.19);
  box(boat,1.6,0.14,0.65,material('#967565',{pattern:'plaster'}),0,0.94,0.5);
  const railMat=material('#b4c6c5',{metalness:0.7,roughness:0.25,pattern:'metal'});
  for(const x of [-1.47,1.47])for(const z of [-1.8,0.4,2])cylinder(boat,0.026,0.026,0.65,railMat,x,0.94,z,6);
  for(const x of [-1.47,1.47])box(boat,0.05,0.05,4.1,railMat,x,1.25,0.15);
  const lamp=material('#ffda9e',{emissive:'#ffc98c',emissiveIntensity:3.2});
  sphere(boat,0.18,lamp,0,1.12,2.2,0);
  const wake=mesh(new THREE.PlaneGeometry(2.7,5),new THREE.MeshBasicMaterial({color:'#b4e1df',transparent:true,opacity:0.13,depthWrite:false}),boat,0,-0.21,-4.7);wake.rotation.x=-Math.PI/2;wake.visible=false;wake.userData.excludeInstancing=true;
  return {group:boat,wake};
}

function makeBalloon(root) {
  const balloon=new THREE.Group();balloon.position.set(-34,0,16);root.add(balloon);
  const wood=material('#a67b50',{pattern:'wood'}),trim=material('#dfb784',{pattern:'metal'}),rope=material('#d4bf9a');
  box(balloon,2.35,0.16,2.35,wood,0,0.13);
  for(const x of [-1.07,1.07])for(let i=0;i<5;i+=1)box(balloon,0.1,0.15,2.2,wood,x,0.33+i*0.2,0);
  for(const z of [-1.07,1.07])for(let i=0;i<5;i+=1)box(balloon,2.2,0.15,0.1,wood,0,0.33+i*0.2,z);
  for(const x of [-0.87,0.87])for(const z of [-0.87,0.87]){
    const from=new THREE.Vector3(x,1.2,z),to=new THREE.Vector3(x*2.4,7.7,z*2.4);
    const length=from.distanceTo(to);const r=cylinder(balloon,0.032,0.032,length,rope,(from.x+to.x)/2,(from.y+to.y)/2,(from.z+to.z)/2,5);
    r.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),to.clone().sub(from).normalize());
  }
  const palette=['#e6a98b','#ecd4a3','#ead6b8','#b87570','#e6a98b','#ecd4a3','#ead6b8','#b87570'];
  // One shared wedge geometry, rotated and tinted per instance: 8 panels, 1 draw call.
  const panels=new THREE.InstancedMesh(new THREE.SphereGeometry(4.2,12,12,0,Math.PI/4),material('#ffffff',{side:THREE.DoubleSide}),8);
  const panelTransform=new THREE.Object3D();const panelColor=new THREE.Color();
  panels.name='instances:balloon-gore';panels.castShadow=true;panels.receiveShadow=true;
  for(let i=0;i<8;i+=1){
    panelTransform.position.set(0,10.3,0);panelTransform.rotation.set(0,i*Math.PI/4,0);panelTransform.scale.set(1,1.22,1);panelTransform.updateMatrix();
    panels.setMatrixAt(i,panelTransform.matrix);panels.setColorAt(i,panelColor.set(palette[i]));
  }
  panels.instanceMatrix.needsUpdate=true;if(panels.instanceColor)panels.instanceColor.needsUpdate=true;balloon.add(panels);
  const ring=mesh(new THREE.TorusGeometry(0.66,0.13,8,16),trim,balloon,0,5.3);ring.rotation.x=Math.PI/2;
  // Burner flame is pushed above 1.0 in linear light so it blooms as a hot glow.
  const flameMat=new THREE.MeshBasicMaterial({color:'#ffca8a'});flameMat.color.multiplyScalar(2.6);
  const flame=mesh(new THREE.ConeGeometry(0.13,0.65,8),flameMat,balloon,0,5.7);flame.userData.excludeInstancing=true;
  return {group:balloon,flame};
}

function makeDistantIslands(root) {
  for(const [x,z,s]of[[-235,-135,48],[240,-220,35],[-260,140,22],[310,160,48]]){
    cylinder(root,0.4,s,12,material('#374f56',{pattern:'stone'}),x,-7,z,9);
    sphere(root,s*0.5,material('#354e51',{pattern:'stone'}),x-s*0.17,-2.5,z,1);
  }
}

export function createIsland(scene) {
  const root=new THREE.Group();scene.add(root);const colliders=[];
  cylinder(root,107,117,3.3,material('#8b9171',{pattern:'grass'}),0,-2.05,0,96);
  const beach=cylinder(root,106.5,107,0.6,material('#d7bb8c',{pattern:'sand'}),0,-0.41,0,96);beach.receiveShadow=true;
  cylinder(root,101.5,104,0.25,material('#73836c',{pattern:'grass'}),0,-0.09,0,96);
  const square=cylinder(root,23,23.5,0.12,material('#bba892',{pattern:'paving'}),0,0.045,2,64);square.receiveShadow=true;
  const road=mesh(new THREE.RingGeometry(36.5,44,80),material('#a69c84',{pattern:'cobble'}),root,0,0.073,0);road.rotation.x=-Math.PI/2;
  const innerRoad=mesh(new THREE.PlaneGeometry(4.7,90),material('#a69c84',{pattern:'cobble'}),root,0,0.08,42);innerRoad.rotation.x=-Math.PI/2;
  const townRoad=mesh(new THREE.PlaneGeometry(90,3.7),material('#a69c84',{pattern:'cobble'}),root,0,0.083,-7);townRoad.rotation.x=-Math.PI/2;
  const {clockFaces}=makeTower(root);colliders.push({type:'circle',x:0,z:-7,radius:4.2});
  const houses=[
    {x:-18,z:-25,width:8,depth:7,height:7,color:'#c9927f',shop:true},
    {x:19,z:-27,width:9,depth:7,height:6.4,color:'#c1b08c',shop:true},
    {x:-27,z:-7,width:8,depth:7,height:5.8,color:'#aaaf9d',shop:true,rotation:Math.PI/2},
    {x:27,z:-6,width:8,depth:7,height:6.5,color:'#c2938e',rotation:-Math.PI/2},
    {x:-23,z:28,width:9,depth:7,height:6,color:'#b5a68d',rotation:Math.PI},
    {x:22,z:31,width:9,depth:8,height:6.5,color:'#a2b0ab',rotation:Math.PI},
    {x:-52,z:-32,width:9,depth:7,height:5.4,color:'#b9a58a'},
    {x:48,z:-32,width:8,depth:7,height:5.8,color:'#c4a388'},
    {x:55,z:7,width:8,depth:6,height:5.2,color:'#adaca0',rotation:-Math.PI/2},
    {x:-55,z:14,width:9,depth:7,height:5.7,color:'#bbaa93',rotation:Math.PI/2},
  ];
  houses.forEach((h)=>makeHouse(root,colliders,h));
  makeTrees(root);makeFlowers(root);makeStreetLights(root);makeDock(root);makeDistantIslands(root);
  const bench=makeBench(root);colliders.push({type:'box',x:-14,z:86.9,width:4.2,depth:0.35});
  const dance=makeDance(root);const boat=makeBoat(root);const balloon=makeBalloon(root);
  cylinder(root,4.75,5.1,0.25,material('#b5ab90',{pattern:'stone'}),-34,0.095,16,40);
  for(let i=0;i<8;i+=1){const a=i/8*Math.PI*2;const x=-34+Math.cos(a)*5.6,z=16+Math.sin(a)*5.6;cylinder(root,0.045,0.045,1.0,material('#967c57',{pattern:'wood'}),x,0.5,z,6);}
  makeSign(root,'Up, Up & Away','A DIFFERENT KIND OF VIEW',-34,9,0);
  makeSign(root,'A Letter For You','JUST A FEW WORDS FROM THE HEART',-19,83,0.35);
  // Static world meshes batch at the root. The boat and balloon batches stay
  // parented to their movable groups so their flight transforms carry them.
  const batchResults=[
    instanceStatic(root,{excludeSubtrees:[boat.group,balloon.group]}),
    instanceStatic(boat.group),
    instanceStatic(balloon.group),
  ];
  const instancing=batchResults.reduce((totals,result)=>{
    totals.batches+=result.batches;totals.instances+=result.instances;totals.collapsedMeshes+=result.collapsedMeshes;totals.skippedSingleMeshes+=result.skippedSingleMeshes;return totals;
  },{batches:0,instances:0,collapsedMeshes:0,skippedSingleMeshes:0,anchors:batchResults.length});
  instancing.renderables=renderableStats(root);
  instancing.materials={
    textured:[...new Set([...materials.values()].map((mat)=>mat.userData.proceduralPattern).filter(Boolean))],
    patternSets:cachedProceduralPatterns(),
  };
  return {
    root,colliders,boat,balloon,bench,clockFaces,dance,instancing,
    dockPosition:new THREE.Vector3(2,0.27,100),
    dancePosition:new THREE.Vector3(15,0.23,6),
    benchPosition:new THREE.Vector3(-14,0.75,86.65),
  };
}
