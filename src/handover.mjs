// Independent handover acceptance for dark-watch shifts.
//
// This module never trusts the bench's in-memory pixels alone: it decodes
// the receiver's uploaded 24×18 PNG RGBA (canvas in the browser, the local
// PNG codec in the real run script) and re-derives
//   * the total flux and signed y first moment from rows/cols 0–16 gray
//     values,
//   * the capture-order axis positions from rows 1–3 / column 11+x,
//   * the real track signs from rows 6–8 / column 12+y,
//   * the shift number and exposure sequence stamped on row 17.
// It then binds those independent readings to the reopened shift archive.
// A same-total mirrored image, a same-value image from another shift, a
// wrong-tick or misplaced ruler are contradictions; transparent key pixels
// are "awaiting evidence", never a pass.
import {observe} from './moment.mjs';
import {readFooter,tickColors,width,height} from './receipt.mjs';
import {DUTY_SPEC} from './watch.mjs';

export const SLOT={CAMERA:'camera',RULER:'ruler'};
export const STATUS={VERIFIED:'verified',PENDING:'pending',CONTRADICTS:'contradicts',MISSING:'missing'};
export const VERDICT={ACCEPTED:'accepted',REJECTED:'rejected',PENDING:'pending',INCOMPLETE:'incomplete'};

const px=(image,x,y)=>{const i=(y*image.width+x)*4;return [image.data[i],image.data[i+1],image.data[i+2],image.data[i+3]];};
const sameColor=(cell,color)=>cell[3]===255&&cell[0]===color[0]&&cell[1]===color[1]&&cell[2]===color[2];
const coord=(x,y)=>`(${x},${y})`;

function scanTransparent(image){
  const missing=[];
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
    if(px(image,x,y)[3]===0)missing.push(coord(x,y));
  }
  return missing;
}

function dimensionCheck(image){
  if(!image||image.width!==width||image.height!==height){
    return {ok:false,detail:`Native original must be ${width}×${height} (got ${image?.width}×${image?.height}).`};
  }
  return {ok:true};
}

function footerChecks(image,state,frame,checks,contradictions,missing){
  const footer=readFooter(image.data);
  if(footer.transparent){
    for(const col of [18,20,21,22,23])if(px(image,col,17)[3]===0)missing.push(coord(col,17));
    checks.push({id:'footer',ok:false,blocked:true,detail:'Footer stamp cells are transparent; shift number and exposure order await the opaque original.'});
    return footer;
  }
  const shiftOk=footer.shiftNo===state.shiftNo;
  const seqOk=footer.seq===frame.number;
  checks.push({id:'footer-shift',ok:shiftOk,detail:shiftOk?`Row 17 last-four columns decode shift ${footer.shiftNo}.`:`Shift stamp ${footer.shiftNo} does not match archive shift ${state.shiftNo}.`});
  checks.push({id:'footer-seq',ok:seqOk,detail:seqOk?`Row 17 column 18 decodes exposure sequence ${footer.seq}.`:`Exposure sequence stamp ${footer.seq} does not match frame ${frame.number}.`});
  if(!shiftOk)contradictions.push(`班号不符：图片第17行末四列解码为 ${footer.shiftNo}，班档为 ${state.shiftNo}（同值的另一班也必须退）。`);
  if(!seqOk)contradictions.push(`曝光序不符：(17,18)=${footer.seq}，应为第 ${frame.number} 次曝光。`);
  return footer;
}

/** Verify an uploaded star-camera original against one archived frame. */
export function verifyCamera({state,frame,image}){
  const checks=[];const contradictions=[];const missing=[];
  const dim=dimensionCheck(image);
  if(!dim.ok)return {role:SLOT.CAMERA,status:STATUS.CONTRADICTS,checks:[{id:'dimensions',ok:false,detail:dim.detail}],contradictions:[dim.detail],missing:[],measurements:null,footer:null};
  checks.push({id:'dimensions',ok:true,detail:`${width}×${height} native camera original.`});

  missing.push(...scanTransparent(image));
  footerChecks(image,state,frame,checks,contradictions,missing);

  // Independent re-measurement of rows 0–16 / cols 0–16 gray values.
  const decoded=new Array(17*17);
  const mismatchSamples=[];const nonGray=[];let mismatchCount=0;
  for(let y=0;y<17;y++)for(let x=0;x<17;x++){
    const index=y*17+x;
    const [r,g,b,a]=px(image,x,y);
    decoded[index]=r;
    const expected=frame.pixels[index];
    if(a===0)continue; // counted as missing evidence
    if(r!==g||g!==b)nonGray.push(coord(x,y));
    if(!(r===expected&&g===expected&&b===expected&&a===255)){
      mismatchCount++;
      if(mismatchSamples.length<12)mismatchSamples.push(`${coord(x,y)}: decoded RGBA=[${r},${g},${b},${a}] expected gray ${expected}`);
    }
  }
  const measured=observe(decoded);
  const archived=observe(frame.pixels);
  checks.push({id:'star-window',ok:nonGray.length===0,detail:nonGray.length?'Non-grayscale cells in the 17×17 star window: '+nonGray.slice(0,6).join(' '):'Rows 0–16 and columns 0–16 are exact grayscale values.'});
  checks.push({id:'pixel-values',ok:mismatchCount===0,detail:mismatchCount?`${mismatchCount} pixel mismatch(es); first: ${mismatchSamples.join(' | ')}`:'Every original gray cell matches the archived accumulated pixels.'});
  checks.push({id:'flux-moment',ok:measured.flux===archived.flux&&measured.x===archived.x&&measured.y===archived.y,detail:`Decoded totals flux=${measured.flux}, momentX=${measured.x}, momentY=${measured.y}; archive flux=${archived.flux}, momentY=${archived.y}.`});

  const spec=DUTY_SPEC[state.duty];
  const groundFlux=spec.flux;
  const groundY=spec.momentY[state.lane];
  const groundOk=measured.flux===groundFlux&&measured.y===groundY;
  checks.push({id:'ground-truth',ok:groundOk,detail:`Real ${state.duty} ${state.lane} protocol requires flux=${groundFlux} and signed residual y moment=${groundY}; decoded gives flux=${measured.flux}, y=${measured.y}.`});
  if(!groundOk)contradictions.push(`相机原灰值的总量/有号矩与真实${spec.label}（${state.lane}）不符：解码 flux=${measured.flux}, y=${measured.y}，应为 ${groundFlux}/${groundY}。`);
  if(nonGray.length)contradictions.push('相机星窗存在非灰值像元，不能作为逐原像灰值证据。');
  if(mismatchCount)contradictions.push(`相机原图有 ${mismatchCount} 处灰值与班档逐像不符。`);

  const centroidY=measured.flux?measured.y/measured.flux:null;
  const status=contradictions.length?STATUS.CONTRADICTS:missing.length?STATUS.PENDING:STATUS.VERIFIED;
  return {role:SLOT.CAMERA,status,checks,contradictions,missing:[...new Set(missing)],measurements:{...measured,centroidY},footer:readFooter(image.data)};
}

/** Verify an uploaded independent axis ruler against one archived frame. */
export function verifyRuler({state,frame,image}){
  const checks=[];const contradictions=[];const missing=[];
  const dim=dimensionCheck(image);
  if(!dim.ok)return {role:SLOT.RULER,status:STATUS.CONTRADICTS,checks:[{id:'dimensions',ok:false,detail:dim.detail}],contradictions:[dim.detail],missing:[],decoded:null,footer:null};
  checks.push({id:'dimensions',ok:true,detail:`${width}×${height} native ruler original.`});

  missing.push(...scanTransparent(image));
  footerChecks(image,state,frame,checks,contradictions,missing);

  const samples=frame.samples;
  const expectedMarks=new Set();
  const axisDecoded=[];const signDecoded=[];
  samples.forEach((sample,i)=>{
    const color=tickColors[i];
    const ax={x:11+sample.x,y:i+1};
    const sg={x:12+sample.y,y:6+i};
    expectedMarks.add(`${ax.x},${ax.y}`);expectedMarks.add(`${sg.x},${sg.y}`);
    const axCell=px(image,ax.x,ax.y);
    if(axCell[3]===0){missing.push(coord(ax.x,ax.y));}
    else if(!sameColor(axCell,color)){
      contradictions.push(`轴位错拍：第${i+1}拍行${ax.y}列${ax.x}（x=${sample.x}）应为拍次色 [${color.join(',')}]，实得 [${axCell.join(',')}]。`);
      checks.push({id:`axis-${i}`,ok:false,detail:`Axis mark order ${i+1} at row ${ax.y} col ${ax.x} is wrong.`});
    }else{
      axisDecoded.push({order:i+1,row:ax.y,col:ax.x,x:sample.x,color});
      checks.push({id:`axis-${i}`,ok:true,detail:`Axis order ${i+1}: row ${ax.y}, col ${ax.x} = rail x=${sample.x} in capture-order colour.`});
    }
    const sgCell=px(image,sg.x,sg.y);
    if(sgCell[3]===0){missing.push(coord(sg.x,sg.y));}
    else if(!sameColor(sgCell,color)){
      contradictions.push(`轨符号错位：第${i+1}拍行${sg.y}列${sg.x}（y=${sample.y}）应为拍次色 [${color.join(',')}]，实得 [${sgCell.join(',')}]。`);
      checks.push({id:`sign-${i}`,ok:false,detail:`Track-sign mark order ${i+1} at row ${sg.y} col ${sg.x} is wrong.`});
    }else{
      signDecoded.push({order:i+1,row:sg.y,col:sg.x,y:sample.y,color});
      checks.push({id:`sign-${i}`,ok:true,detail:`Track sign order ${i+1}: row ${sg.y}, col ${sg.x} = sky y=${sample.y} (${sample.y===-2?'North':'South'}).`});
    }
  });

  // Every capture-order colour pixel must be one of the expected marks;
  // this catches a wrong-tick or shifted ruler even when a mark landed
  // elsewhere on the sheet.
  const unexpected=[];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const cell=px(image,x,y);
    const order=tickColors.findIndex(color=>sameColor(cell,color));
    if(order!==-1&&!expectedMarks.has(`${x},${y}`)){
      unexpected.push({x,y,order:order+1,cell});
    }
  }
  checks.push({id:'no-extra-marks',ok:unexpected.length===0,detail:unexpected.length?`${unexpected.length} tick-colour mark(s) outside the archived positions: ${unexpected.slice(0,6).map(m=>`${coord(m.x,m.y)}#${m.order}`).join(' ')}`:'All capture-order marks sit exactly on the archived row/column positions.'});
  if(unexpected.length)contradictions.push(`实际尺存在错位/错拍色标：${unexpected.slice(0,6).map(m=>`${coord(m.x,m.y)}（第${m.order}拍色）`).join('，')}。`);

  // For a one-tick photometry ruler the expected set contains only the
  // first teal axis mark (row 1) and the first track-sign mark (row 6);
  // the unexpected-mark scan above rejects any later-order colour.
  const status=contradictions.length?STATUS.CONTRADICTS:missing.length?STATUS.PENDING:STATUS.VERIFIED;
  return {role:SLOT.RULER,status,checks,contradictions,missing:[...new Set(missing)],decoded:{axis:axisDecoded,signs:signDecoded,unexpected},footer:readFooter(image.data)};
}

export function evaluateImage(kind,args){
  return kind===SLOT.RULER?verifyRuler(args):verifyCamera(args);
}

/** Full receiver decision for one shift package. The two originals are
 *  uploaded and replaced independently; null means the slot is absent. */
export function acceptHandover({state,camera=null,ruler=null}={}){
  const base={
    schema:'transit-dark-watch-accept@1',
    shiftNo:state?.shiftNo??null,
    duty:state?.duty??null,
    lane:state?.lane??null,
    generatedAt:new Date().toISOString(),
    slots:{camera:null,ruler:null},
    crossChecks:[],
    centroid:null,
    verdict:VERDICT.INCOMPLETE,
    reasons:[],
  };
  if(!state||state.kind!=='dark-watch'){
    base.verdict=VERDICT.REJECTED;base.reasons.push('No reopened dark-watch shift archive.');return base;
  }
  if(state.status!=='complete'||state.exposures.length!==1){
    base.verdict=VERDICT.INCOMPLETE;
    base.reasons.push(`班未完工：已采 ${state.shutter?.length??0}/${DUTY_SPEC[state.duty]?.ticks??0} 格；未成的长图不签定案。`);
    return base;
  }
  const frame=state.exposures[0];
  base.frame={number:frame.number,type:frame.type,samples:frame.samples};

  const cam=camera?verifyCamera({state,frame,image:camera}):{role:SLOT.CAMERA,status:STATUS.MISSING,checks:[],contradictions:[],missing:[],measurements:null};
  const rul=ruler?verifyRuler({state,frame,image:ruler}):{role:SLOT.RULER,status:STATUS.MISSING,checks:[],contradictions:[],missing:[],decoded:null};
  base.slots.camera=cam;base.slots.ruler=rul;

  if(cam.measurements){
    base.centroid={
      y:cam.measurements.centroidY,
      flux:cam.measurements.flux,
      signedResidualYMoment:cam.measurements.y,
      basis:'centroid = decoded signed residual y moment / decoded total photometry flux',
    };
  }

  // Cross-slot and metadata consistency: the sign claimed by the archive
  // mount must agree with BOTH the camera's signed moment and the ruler's
  // independently decoded track columns. Total light alone never selects it.
  const laneY={north:-2,south:2}[state.lane];
  const cross=[];
  if(cam.measurements){
    const momentOppositeTrack=Math.sign(cam.measurements.y)===-Math.sign(laneY)&&cam.measurements.y!==0;
    cross.push({id:'camera-sign-vs-mount',ok:momentOppositeTrack,detail:`Camera residual y moment ${cam.measurements.y} sits opposite the mounted track y=${laneY}.`});
    if(!momentOppositeTrack)base.reasons.push('相机有号矩符号与装片轨道不一致，不能按总光或镜名定边。');
  }
  if(rul.decoded){
    const rulerYs=rul.decoded.signs.map(s=>s.y);
    const rulerOk=rulerYs.length===frame.samples.length&&rulerYs.every(y=>y===laneY);
    cross.push({id:'ruler-sign-vs-mount',ok:rulerOk,detail:`Ruler track marks decode y=${JSON.stringify(rulerYs)}; mounted lane ${state.lane} is y=${laneY}.`});
    if(!rulerOk)base.reasons.push('独立轴尺第6–8行轨符号与班档装片不一致。');
    const rulerXs=rul.decoded.axis.map(a=>a.x);
    const axisOk=JSON.stringify(rulerXs)===JSON.stringify(frame.samples.map(s=>s.x));
    cross.push({id:'ruler-axis-vs-protocol',ok:axisOk,detail:`Ruler axis row positions decode x=${JSON.stringify(rulerXs)}; protocol expects ${JSON.stringify(frame.samples.map(s=>s.x))}.`});
    if(!axisOk)base.reasons.push('独立轴尺行位与真实实拍拍次对不上。');
  }
  base.crossChecks=cross;
  if(cross.some(c=>!c.ok))base.reasons.push('跨件一致性核对未通过（若有关键透明像元，结论应为待补而非退件）。');

  for(const slot of [cam,rul]){
    if(slot.status===STATUS.CONTRADICTS)base.reasons.push(...slot.contradictions);
    if(slot.status===STATUS.MISSING)base.reasons.push(`${slot.role} 原图尚未上传。`);
    if(slot.status===STATUS.PENDING)base.reasons.push(`${slot.role} 有关键透明像元待补：${slot.missing.slice(0,10).join(' ')}${slot.missing.length>10?' …':''}`);
  }

  // Hard contradictions from opaque decoded evidence always reject.
  // Missing/transparent slots stay pending (never a pass, never a false
  // contradiction); cross checks only finalize when both originals are
  // fully verified and agree with the reopened archive.
  if(cam.status===STATUS.CONTRADICTS||rul.status===STATUS.CONTRADICTS){
    base.verdict=VERDICT.REJECTED;
  }else if(cam.status===STATUS.MISSING||rul.status===STATUS.MISSING
    ||cam.status===STATUS.PENDING||rul.status===STATUS.PENDING){
    base.verdict=VERDICT.PENDING;
  }else if(cam.status===STATUS.VERIFIED&&rul.status===STATUS.VERIFIED&&cross.every(c=>c.ok)){
    base.verdict=VERDICT.ACCEPTED;
  }else{
    base.verdict=VERDICT.PENDING;
  }
  return base;
}
