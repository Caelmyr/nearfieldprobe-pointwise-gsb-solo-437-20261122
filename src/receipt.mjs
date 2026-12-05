import {side} from './star.mjs';
export const width=24,height=18;
const base=Object.freeze([21,30,46,255]);
const ticks=Object.freeze([[105,194,173,255],[226,159,96,255],[186,146,206,255]]);
function blank(){return Array.from({length:width*height},()=>base);}
export function camera(exposure){
  const pixels=blank();
  exposure.pixels.forEach((value,i)=>{pixels[Math.floor(i/side)*width+i%side]=[value,value,value,255];});
  return pixels.flat();
}
export function ruler(exposure){
  const pixels=blank();
  exposure.samples.forEach(({x,y},i)=>{
    pixels[(i+1)*width+x+11]=ticks[i];
    pixels[(i+6)*width+12+y]=ticks[i];
  });
  return pixels.flat();
}
export function inspect(expected,raw){
  if(raw.length!==expected.length)throw new RangeError('Use a native 24×18 original.');
  let pending=false;
  for(let i=0;i<expected.length;i+=4){
    if(raw[i+3]===0){pending=true;continue;}
    if(expected.slice(i,i+4).some((value,index)=>raw[i+index]!==value))return 'Native evidence contradicts this exposure.';
  }
  return pending?'Awaiting original pixels.':'Native exposure evidence verified.';
}
