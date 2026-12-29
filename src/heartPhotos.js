export function heartPoint(t, scale = 1) {
  return {
    x:16*Math.pow(Math.sin(t),3)*scale,
    y:(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))*scale,
  };
}

export function heartLayout(count, scale = 1) {
  if(!Number.isInteger(count)||count<1||count>100)throw new RangeError('Photo count must be an integer between 1 and 100');
  return Array.from({length:count},(_,index)=>heartPoint(index/count*Math.PI*2,scale));
}

export function validatePhotoManifest(value) {
  if(!Array.isArray(value))return [];
  const seen=new Set();
  return value.filter((item)=>{
    if(!item||typeof item.src!=='string'||!(item.src.startsWith('/photos/')||item.src.startsWith('./photos/'))||item.src.includes('..')||seen.has(item.src))return false;
    if(!/\.(jpe?g|png|webp|avif)$/i.test(item.src))return false;
    seen.add(item.src);return true;
  }).slice(0,12).map((item)=>({src:item.src,alt:typeof item.alt==='string'?item.alt.slice(0,160):'One of our memories',placeholder:false}));
}
