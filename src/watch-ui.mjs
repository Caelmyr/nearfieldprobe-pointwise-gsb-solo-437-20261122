// Browser glue for the Dark-watch handover desk (暗盘观测班交接台).
// All science and acceptance logic lives in the pure modules
// (watch.mjs / handover.mjs / receipt.mjs); this file only wires controls,
// canvas rendering and file uploads. It is safe to import under Node
// because no DOM access happens at module scope.
import {csv} from './archive.mjs';
import {camera,ruler,watchCamera,watchRuler} from './receipt.mjs';
import {
  openWatch,watchStartLong,watchStep,watchShort,
  saveWatch,loadWatch,preliminaryReport,liveWatch,
} from './watch.mjs';
import {acceptHandover} from './handover.mjs';

const $=id=>document.getElementById(id);
let state=null;
// Independently received/replaced originals: {image:{width,height,data},name}
const slots={camera:null,ruler:null};
let lastAccept=null;

function paint(canvas,bytes){
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes),24,18),0,0);
}
function download(name,blob){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
function textDownload(name,text,type='application/json'){
  download(name,new Blob([text],{type}));
}
function note(message,bad=false){const node=$('w-audit');node.textContent=message;node.dataset.error=String(bad);}
function notice(message,bad=false){const node=$('w-notice');node.textContent=message;node.dataset.error=String(bad);}
function status(message,bad=false){const node=$('w-status');node.textContent=message;node.dataset.error=String(bad);}
function act(fn,okText){
  try{state=fn();slots.camera=null;slots.ruler=null;lastAccept=null;render();notice(okText);note('');}
  catch(error){notice(error.message,true);}
}

function frame(){return state&&state.status==='complete'?state.exposures[0]:null;}

function render(){
  $('w-shot').disabled=!state||state.duty!=='photometry'||state.status!=='active'||state.exposures.length>0;
  $('w-long').disabled=!state||state.duty!=='orientation'||state.status!=='active'||Boolean(state.shutter)||state.exposures.length>0;
  $('w-step').disabled=!state||state.duty!=='orientation'||!state.shutter;
  $('w-prelim').disabled=!state;
  const done=Boolean(frame());
  for(const id of ['w-cam-png','w-rul-png','w-csv','w-save','w-download-report','w-accept'])$(id).disabled=!done;

  const imageCanvas=$('w-image'),rulerCanvas=$('w-ruler');
  const f=frame();
  if(f){
    const meta={shiftNo:state.shiftNo,seq:f.number};
    paint(imageCanvas,watchCamera(f,meta));
    paint(rulerCanvas,watchRuler(f,meta));
    const m=preliminaryReport(state);
    const flux=f.pixels.reduce((a,v)=>a+v,0);
    let my=0;f.pixels.forEach((v,i)=>{my+=v*((Math.floor(i/17))-8);});
    $('w-metrics').innerHTML='';
    for(const [dt,dd] of [['班号',state.shiftNo],['用途',m.dutyLabel],['装片',`${state.lane} (y=${state.lane==='north'?-2:2})`],['总光',String(flux)],['有号 y 矩',String(my)],['质心 y',(my/flux).toFixed(6)]]){
      const dtNode=document.createElement('dt');dtNode.textContent=dt;
      const ddNode=document.createElement('dd');ddNode.textContent=dd;
      $('w-metrics').append(dtNode,ddNode);
    }
    status(`班 ${state.shiftNo} · ${m.dutyLabel} · ${state.lane} · 已完工（${f.type}，${f.samples.length} 真拍）。可导出带班号原件并接收上传验收。`);
  }else if(state){
    const live=liveWatch(state);
    paint(imageCanvas,camera(live));
    paint(rulerCanvas,ruler(live));
    const p=preliminaryReport(state);
    $('w-metrics').innerHTML='';
    for(const [dt,dd] of [['班号',state.shiftNo],['用途',p.dutyLabel],['装片',`${state.lane} (y=${p.laneY})`],['当前轴位',`x=${state.x}`],['已采真格',`${p.capturedTicks} / ${p.requiredTicks}`],['状态',p.complete?'完工':'快门进行中，未成图不签']]){
      const dtNode=document.createElement('dt');dtNode.textContent=dt;
      const ddNode=document.createElement('dd');ddNode.textContent=dd;
      $('w-metrics').append(dtNode,ddNode);
    }
    status(p.note);
  }else{
    paint(imageCanvas,new Array(24*18*4).fill(0).map((_,i)=>i%4===3?255:21));
    paint(rulerCanvas,new Array(24*18*4).fill(0).map((_,i)=>i%4===3?255:(i%4===0?21:i%4===1?30:46)));
    $('w-metrics').innerHTML='<dt>状态</dt><dd>未开班</dd>';
  }
}

async function decodeUpload(file){
  const bitmap=await createImageBitmap(file);
  try{
    if(bitmap.width!==24||bitmap.height!==18)throw new RangeError('原生照片必须是 24×18 PNG。');
    const canvas=document.createElement('canvas');canvas.width=24;canvas.height=18;
    const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
    const data=new Uint8Array(ctx.getImageData(0,0,24,18).data);
    return {image:{width:24,height:18,data},name:file.name};
  }finally{bitmap.close();}
}

function runAcceptance(){
  if(!state||state.status!=='complete'){note('本班尚未完工，不能签定案图；初步进度只看已采次数。',true);return null;}
  const result=acceptHandover({state,
    camera:slots.camera?slots.camera.image:null,
    ruler:slots.ruler?slots.ruler.image:null});
  lastAccept=result;
  const box=$('w-report');box.hidden=false;box.textContent=JSON.stringify(result,null,2);
  const parts=[`验收结论：${result.verdict}`];
  if(result.centroid)parts.push(`质心 y=${result.centroid.y.toFixed(6)}（实测残光矩 ${result.centroid.signedResidualYMoment} / 总光 ${result.centroid.flux}）`);
  if(result.slots.camera)parts.push(`相机原件：${result.slots.camera.status}`);
  if(result.slots.ruler)parts.push(`轴尺原件：${result.slots.ruler.status}`);
  if(result.reasons.length)parts.push('；'+result.reasons.join(' '));
  note(parts.join('　'),result.verdict==='rejected');
  return result;
}

export function initWatchDesk(){
  $('w-open').addEventListener('click',()=>{
    if(state&&state.status!=='complete'&&!window.confirm('当前暗盘班尚未完工，开班将清空内存进度（请先“保存班档 JSON”）。继续？'))return;
    try{
      state=openWatch({shiftNo:$('w-no').value, duty:$('w-duty').value, lane:$('w-lane').value});
      slots.camera=null;slots.ruler=null;lastAccept=null;
      $('w-report').hidden=true;
      render();note('新暗盘班已开。一班只接一项用途；轨道以真实装片为准。');notice('开班完成，等待本班规定的真实拍法。');
    }catch(error){notice(error.message,true);}
  });
  $('w-shot').addEventListener('click',()=>act(()=>watchShort(state),'光度岗：x=0 真实短拍一格已记录。'));
  $('w-long').addEventListener('click',()=>act(()=>watchStartLong(state),'定向岗：长快门已在 x=−1 开启，第一格已实际采集。'));
  $('w-step').addEventListener('click',()=>act(()=>watchStep(state,1),'已真实向右一步。'));
  $('w-prelim').addEventListener('click',()=>{
    if(!state)return;
    textDownload(`watch-${state.shiftNo}-preliminary.json`,JSON.stringify(preliminaryReport(state),null,2)+'\n');
    note('初步报告已下载：只写明真实已采格数与临时累计，不签未成长图。');
  });
  $('w-save').addEventListener('click',()=>{if(state)textDownload(`watch-${state.shiftNo}-shift.json`,saveWatch(state));});
  $('w-csv').addEventListener('click',()=>{if(state)textDownload(`watch-${state.shiftNo}.csv`,csv(state),'text/csv');});
  $('w-cam-png').addEventListener('click',()=>{
    const f=frame();if(!f)return;
    const canvas=document.createElement('canvas');canvas.width=24;canvas.height=18;
    paint(canvas,watchCamera(f,{shiftNo:state.shiftNo,seq:f.number}));
    canvas.toBlob(blob=>download(`watch-${state.shiftNo}-camera.png`,blob),'image/png');
  });
  $('w-rul-png').addEventListener('click',()=>{
    const f=frame();if(!f)return;
    const canvas=document.createElement('canvas');canvas.width=24;canvas.height=18;
    paint(canvas,watchRuler(f,{shiftNo:state.shiftNo,seq:f.number}));
    canvas.toBlob(blob=>download(`watch-${state.shiftNo}-ruler.png`,blob),'image/png');
  });
  $('w-download-report').addEventListener('click',()=>{
    const result=runAcceptance();
    if(result)textDownload(`watch-${state.shiftNo}-acceptance.json`,JSON.stringify(result,null,2)+'\n');
  });
  $('w-accept').addEventListener('click',runAcceptance);
  $('w-openfile').addEventListener('change',async event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;
    try{
      state=loadWatch(await file.text());
      $('w-no').value=state.shiftNo;$('w-duty').value=state.duty;$('w-lane').value=state.lane;
      slots.camera=null;slots.ruler=null;lastAccept=null;$('w-report').hidden=true;
      render();note(`暗盘班 ${state.shiftNo}（${state.duty}/${state.lane}）已从真实动作元数据重开。`);
    }catch(error){note(error.message,true);}
  });
  const bindUpload=(id,role,canvasId)=>{
    $(id).addEventListener('change',async event=>{
      const file=event.target.files[0];event.target.value='';if(!file)return;
      try{
        const decoded=await decodeUpload(file);
        slots[role]=decoded;
        paint($(canvasId),decoded.image.data);
        note(`已接收并替换${role==='camera'?'相机原图':'独立轴尺原图'}：${file.name}。点“定案验收”核对。`);
        if(state&&state.status==='complete')runAcceptance();
      }catch(error){note(error.message,true);}
    });
  };
  bindUpload('w-cam-file','camera','w-image');
  bindUpload('w-rul-file','ruler','w-ruler');
  render();
}
