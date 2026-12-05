import {side} from './star.mjs';
export const width=24,height=18;
const base=Object.freeze([21,30,46,255]);
// Capture-order colours: first teal, second amber, third lavender.
export const tickColors=Object.freeze([[105,194,173,255],[226,159,96,255],[186,146,206,255]]);
const ticks=tickColors;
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

// ---------------------------------------------------------------------------
// Dark-watch handover footer.
//
// Row 17 is outside the 17×17 star camera window (rows/columns 0–16) and
// outside the ruler marking rows 1–3 / 6–8, so the shift ledger stamps
// never occupy an ordinary original-pixel cell.
//   (17, 18)          actual exposure sequence number (raw gray byte)
//   (17, 20..23)      four decimal digits of the new shift number
//   (17, 19)          navy paper separator
// Both the star camera original and the independent axis ruler carry the
// same stamps so a received image can be bound to exactly one shift and
// one exposure order.
export const STAMP=Object.freeze({row:17,seqCol:18,noCols:Object.freeze([20,21,22,23]),separatorCol:19});
export function normalizeShiftNo(shiftNo){
  const text=String(shiftNo??'').trim();
  if(!/^\d{1,4}$/.test(text))throw new RangeError('Shift number must be one to four decimal digits.');
  return text.padStart(4,'0');
}
function stampFooter(bytes,{shiftNo,seq}){
  const digits=normalizeShiftNo(shiftNo).split('').map(Number);
  const sequence=Number(seq);
  if(!Number.isInteger(sequence)||sequence<1||sequence>255)throw new RangeError('Exposure sequence must be a positive byte.');
  const put=(col,gray)=>{
    const i=(STAMP.row*width+col)*4;
    bytes[i]=gray&0xff;bytes[i+1]=gray&0xff;bytes[i+2]=gray&0xff;bytes[i+3]=255;
  };
  put(STAMP.seqCol,sequence);
  STAMP.noCols.forEach((col,k)=>put(col,digits[k]));
  return bytes;
}
/** Stamped star camera original for one completed watch exposure. */
export function watchCamera(frame,meta){return stampFooter(camera(frame),meta);}
/** Stamped independent axis/track ruler for one completed watch exposure. */
export function watchRuler(frame,meta){return stampFooter(ruler(frame),meta);}
/** Read the footer stamps from flat RGBA bytes (browser canvas or codec). */
export function readFooter(data){
  const at=col=>{const i=(STAMP.row*width+col)*4;return [data[i],data[i+1],data[i+2],data[i+3]];};
  const seqCell=at(STAMP.seqCol);
  const digitCells=STAMP.noCols.map(at);
  const transparent=seqCell[3]===0||digitCells.some(c=>c[3]===0);
  const shiftNo=digitCells.map(c=>c[0]).join('');
  return {
    seq:seqCell[3]===0?null:seqCell[0],
    shiftNo:transparent?null:shiftNo,
    digits:digitCells.map(c=>c[0]),
    transparent,
  };
}
