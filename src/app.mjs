import {csv,load,report,save} from './archive.mjs';
import {centroid} from './moment.mjs';
import {bound,mount} from './rail.mjs';
import {camera,height,inspect,ruler,width} from './receipt.mjs';
import {live,move,snapshot,startLong} from './shutter.mjs';
import {initWatchDesk} from './watch-ui.mjs';
const $=id=>document.getElementById(id);
let current=mount('north');
const element=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node;};
function show(id,text,bad=false){$(id).textContent=text;$(id).dataset.error=bad;}
const selected=()=>$('view').value==='live'?live(current):current.exposures[Number($('view').value)];
function paint(canvas,bytes){canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes),width,height),0,0);}
function render(){
  const keep=$('view').value;
  $('view').replaceChildren(new Option('Live image','live'),...current.exposures.map((frame,i)=>new Option(`Photo ${frame.number} · ${frame.type}`,String(i))));
  if([...$('view').options].some(option=>option.value===keep))$('view').value=keep;
  const frame=selected(), measure=report(frame), center=centroid(frame.pixels);
  show('position',`Axis ${current.x}`);show('flux',measure.flux);show('moment',measure.y);show('centroid',center?center.y.toFixed(4):'Undefined');
  paint($('image'),camera(frame));paint($('ruler'),ruler(frame));
  $('rail').replaceChildren(...Array.from({length:2*bound+1},(_,i)=>{
    const marker=element('span');marker.dataset.current=i-bound===current.x;marker.title=String(i-bound);return marker;
  }));
  $('left').disabled=Boolean(current.shutter)||current.x===-bound;$('right').disabled=current.x===bound;
  $('mount').disabled=Boolean(current.shutter);$('long').disabled=Boolean(current.shutter)||current.x>bound-2||current.exposures.length>=50;
  $('single').disabled=Boolean(current.shutter)||current.exposures.length>=50;
  for(const id of ['png','scale','receipt'])$(id).disabled=frame.number===0;
  show('shutter',current.shutter?`Shutter open · ${current.shutter.length} / 3 actual ticks`:'Shutter closed');
}
function act(fn,text){try{current=fn();render();show('notice',text);}catch(error){show('notice',error.message,true);}}
function file(id,action){$(id).onchange=async event=>{
  const source=event.target.files[0];event.target.value='';if(!source)return;
  try{await action(source);}catch(error){show('audit',error.message,true);}
};}
function send(name,blob){
  const link=element('a');link.href=URL.createObjectURL(blob);link.download=`transit-ledger-${name}`;
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
function write(name,data,type){send(name,new Blob([data],{type}));}
function png(name,drawing){
  const canvas=element('canvas');canvas.width=width;canvas.height=height;
  paint(canvas,drawing(selected()));canvas.toBlob(blob=>send(name,blob),'image/png');
}
function writeAndSelect(fn,text){
  const count=current.exposures.length;act(fn,text);
  if(current.exposures.length>count){$('view').value=String(current.exposures.length-1);render();}
}
$('mount').onclick=()=>act(()=>{$('view').value='live';return mount($('track').value,$('origin').valueAsNumber);},'Original track and rail origin mounted.');
$('left').onclick=()=>act(()=>{$('view').value='live';return move(current,-1);},'One true step left.');
$('right').onclick=()=>writeAndSelect(()=>{$('view').value='live';return move(current,1);},'One true step right.');
$('single').onclick=()=>writeAndSelect(()=>snapshot(current),'Actual one-tick exposure recorded.');
$('long').onclick=()=>act(()=>{$('view').value='live';return startLong(current);},'Three-tick shutter opened and first real exposure added.');
$('view').onchange=render;
$('png').onclick=()=>png('star.png',camera);$('scale').onclick=()=>png('ruler.png',ruler);
$('csv').onclick=()=>write('exposures.csv',csv(current),'text/csv');$('receipt').onclick=()=>write('exposure.json',JSON.stringify(report(selected()),null,2)+'\n','application/json');
$('save').onclick=()=>write('shift.json',save(current),'application/json');
file('open',async input=>{
  current=load(await input.text());$('track').value=current.lane;$('origin').value=current.initial;$('view').value='live';render();show('audit','Original Transit Ledger shift reopened.');
});
file('verify',async input=>{
  const frame=selected();if(frame.number===0)throw new RangeError('Select an actual captured exposure.');
  const image=await createImageBitmap(input);
  try{
    if(image.width!==width||image.height!==height)throw new RangeError('Use a native 24×18 original.');
    const canvas=element('canvas');canvas.width=width;canvas.height=height;
    const context=canvas.getContext('2d');context.drawImage(image,0,0);
    const expected=($('role').value==='camera'?camera:ruler)(frame);
    const message=inspect(expected,context.getImageData(0,0,width,height).data);show('audit',message,message.includes('contradicts'));
  }finally{image.close();}
});
render();
initWatchDesk();
