// Dark-disk observation shift (暗盘观测班).
//
// A watch shift accepts exactly one duty:
//   photometry  (光度岗): one real short tick at the true median x=0,
//                reporting actual total light while keeping the two
//                mirrored tracks ambiguous at the total-curve level.
//   orientation  (定向岗): open a three-tick shutter at real x=-1; the
//                opening action captures the first tick immediately, then
//                two real right steps pass x=0 and x=1; only the third
//                measured tick composites and closes the shutter.
//
// The mounted lane (north y=-2 / south y=+2) is real metadata from the mount
// action and is independently corroborated by the camera's signed residual
// moment and the ruler's row 6-8 track marks. It is never inferred from the
// old total-light curve, which is identical for both roots at every x.
import {lanes} from './rail.mjs';
import {composite} from './star.mjs';
import {observe} from './moment.mjs';
import {normalizeShiftNo} from './receipt.mjs';

export const WATCH_SCHEMA='transit-dark-watch@1';
export const DUTY=Object.freeze({PHOTOMETRY:'photometry',ORIENTATION:'orientation'});
export const DUTY_SPEC=Object.freeze({
  photometry:Object.freeze({
    label:'光度岗', startX:0, ticks:1, xs:Object.freeze([0]),
    flux:5856, momentY:Object.freeze({north:1474,south:-1474}),
  }),
  orientation:Object.freeze({
    label:'定向岗', startX:-1, ticks:3, xs:Object.freeze([-1,0,1]),
    flux:17594, momentY:Object.freeze({north:4370,south:-4370}),
  }),
});
export const LANE_Y=Object.freeze({north:lanes.north,south:lanes.south});

const knownKeys=['schema','kind','shiftNo','duty','lane','initial','x','actions','exposures','shutter','status'];

function tickSample(lane,x){return {x,y:LANE_Y[lane]};}
function commitFrame(state,type,samples){
  const frame={number:state.exposures.length+1,type,duty:state.duty,samples,pixels:composite(samples)};
  return [...state.exposures,frame];
}

/** Open a new duty-scoped watch shift. Orientation starts with a closed
 *  shutter at its protocol start tick; call watchStartLong to capture the
 *  first real tick immediately. Photometry waits for watchShort at x=0. */
export function openWatch({shiftNo,duty,lane}={}){
  const no=normalizeShiftNo(shiftNo);
  if(!Object.hasOwn(DUTY_SPEC,duty))throw new RangeError('暗盘班只接 photometry（光度岗）或 orientation（定向岗）一项用途。');
  if(!Object.hasOwn(LANE_Y,lane))throw new RangeError('装片轨道必须是 north（y=-2）或 south（y=+2）。');
  const spec=DUTY_SPEC[duty];
  return {
    schema:WATCH_SCHEMA,
    kind:'dark-watch',
    shiftNo:no,
    duty,
    lane,
    initial:spec.startX,
    x:spec.startX,
    actions:[],
    exposures:[],
    shutter:null,
    status:'active',
  };
}

function assertActive(state){
  if(state?.schema!==WATCH_SCHEMA||state.kind!=='dark-watch')throw new RangeError('这不是暗盘观测班档案。');
  if(state.status==='complete')throw new RangeError('本班用途已完工定案，不能再追加实拍。');
}

/** Photometry post: exactly one real one-tick short exposure at x=0. */
export function watchShort(state){
  assertActive(state);
  if(state.duty!==DUTY.PHOTOMETRY)throw new RangeError('定向岗使用三拍长快门，不走短拍。');
  if(state.shutter)throw new RangeError('快门未闭合，不能短拍。');
  if(state.exposures.length>0)throw new RangeError('光度岗一班只接一次中位短拍。');
  if(state.x!==DUTY_SPEC.photometry.startX)throw new RangeError('光度岗只能在真实中位 x=0 短拍。');
  const samples=[tickSample(state.lane,0)];
  const exposures=commitFrame(state,'single',samples);
  return {
    ...state,
    exposures,
    status:'complete',
    actions:[...state.actions,{type:'short',x:0,number:1}],
  };
}

/** Orientation post: open the three-tick shutter at real x=-1 and take
 *  the first measurement in the same action. */
export function watchStartLong(state){
  assertActive(state);
  if(state.duty!==DUTY.ORIENTATION)throw new RangeError('光度岗只做一格短拍，不开三拍长快门。');
  if(state.shutter)throw new RangeError('长快门已经开着，不能重复开启。');
  if(state.exposures.length>0)throw new RangeError('定向班已经有完工长图。');
  if(state.x!==DUTY_SPEC.orientation.startX)throw new RangeError('定向岗必须在真实 x=-1 开启长快门。');
  const shutter=[tickSample(state.lane,state.x)];
  return {
    ...state,
    shutter,
    actions:[...state.actions,{type:'long-open',x:state.x,ticks:1}],
  };
}

/** One real adjacent rail step while the orientation shutter is open.
 *  Only rightward steps matching the -1 → 0 → 1 protocol are accepted. */
export function watchStep(state,direction=1){
  assertActive(state);
  if(state.duty!==DUTY.ORIENTATION||!state.shutter)throw new RangeError('只有开启中的定向长快门可以真实步进。');
  if(direction!==1)throw new RangeError('暗盘定向班快门只向右推进；反向不能补报。');
  const expectedX=DUTY_SPEC.orientation.xs[state.shutter.length];
  if(expectedX===undefined)throw new RangeError('三次实测已经攒够，快门应已闭合。');
  if(state.x+1!==expectedX)throw new RangeError(`真实步进错位：下一拍必须到 x=${expectedX}。`);
  const x=state.x+1;
  const samples=[...state.shutter,tickSample(state.lane,x)];
  if(samples.length===DUTY_SPEC.orientation.ticks){
    const exposures=commitFrame(state,'long',samples);
    return {
      ...state,
      x,
      shutter:null,
      exposures,
      status:'complete',
      actions:[...state.actions,{type:'step',x,committed:true,number:1}],
    };
  }
  return {
    ...state,
    x,
    shutter:samples,
    actions:[...state.actions,{type:'step',x,committed:false}],
  };
}

/** Current real accumulation of an open shutter (preview only). */
export function liveWatch(state){
  const samples=state.shutter??[tickSample(state.lane,state.x)];
  return {number:0,type:'preview',duty:state.duty,samples,pixels:composite(samples)};
}

/** Honest preliminary report: how many ticks were REALLY captured, plus
 *  provisional metrics. Never certifies an unfinished long image. */
export function preliminaryReport(state){
  const spec=DUTY_SPEC[state.duty];
  const samples=state.shutter??state.exposures[0]?.samples??[];
  const pixels=samples.length?composite(samples):null;
  const measure=pixels?observe(pixels):{flux:0,x:0,y:0};
  return {
    schema:WATCH_SCHEMA,
    shiftNo:state.shiftNo,
    duty:state.duty,
    dutyLabel:spec.label,
    lane:state.lane,
    laneY:LANE_Y[state.lane],
    x:state.x,
    status:state.status,
    complete:state.status==='complete',
    capturedTicks:samples.length,
    requiredTicks:spec.ticks,
    samples,
    provisional:pixels?{...measure,centroidY:measure.flux?measure.y/measure.flux:null}:null,
    certifiedExposure:state.exposures.length?state.exposures[0].number:null,
    note:state.status==='complete'
      ?'本班用途已由三次/一次真拍完工，可导出带班号原件定案。'
      :'仅为初步进度：已采格数如上，未成的长图不签认证、不导出定案原件。',
  };
}

export function saveWatch(state){return JSON.stringify({schema:WATCH_SCHEMA,state},null,2)+'\n';}

const operations={
  short:(s)=>watchShort(s),
  'long-open':(s)=>watchStartLong(s),
  step:(s,a)=>watchStep(s,a.direction??1),
};

/** Reopen a watch archive by replaying ONLY its real action log from the
 *  mounted metadata, then require the replay to equal every stored field.
 *  A flipped lane, altered pixel or forged action cannot pass. */
export function replayWatch(saved){
  if(!saved||typeof saved!=='object')throw new RangeError('Use an original dark-watch shift archive.');
  const keys=Object.keys(saved);
  if(keys.length!==knownKeys.length||knownKeys.some(k=>!Object.hasOwn(saved,k))) {
    throw new RangeError('Dark-watch archive metadata is incomplete or unknown.');
  }
  let state=openWatch({shiftNo:saved.shiftNo,duty:saved.duty,lane:saved.lane});
  if(!Array.isArray(saved.actions)||saved.actions.length>500)throw new RangeError('Dark-watch action log is invalid.');
  for(const action of saved.actions){
    const apply=operations[action?.type];
    if(!apply)throw new RangeError('Unrecognized dark-watch action.');
    state=apply(state,action);
  }
  for(const key of knownKeys){
    if(JSON.stringify(state[key])!==JSON.stringify(saved[key])){
      throw new RangeError('Dark-watch axis, shutter or photons differ from the real action replay.');
    }
  }
  return state;
}

export function loadWatch(doc){
  const packet=JSON.parse(doc);
  if(packet?.schema!==WATCH_SCHEMA)throw new RangeError('Open a Transit Ledger dark-watch shift archive (transit-dark-watch@1).');
  return replayWatch(packet.state);
}

/** The previous shift left ONLY the complete total-light curve. Running
 *  both physical roots at every real x reproduces it point by point; the
 *  curve carries no lane sign and therefore cannot select a root. */
export function legacyCurve(){
  const rows=[];
  for(let x=-10;x<=10;x++){
    const north=observe(composite([tickSample('north',x)]));
    const south=observe(composite([tickSample('south',x)]));
    if(north.flux!==south.flux)throw new Error(`Legacy curve diverges at x=${x}: ${north.flux} vs ${south.flux}`);
    rows.push({x,flux:north.flux,northMomentY:north.y,southMomentY:south.y});
  }
  return rows;
}

/** The previous shift's handover remnant: a CSV with ONLY axis tick and
 *  total light — no lane, no signed moment, so it cannot choose a root. */
export function legacyCurveCsv(rows=legacyCurve()){
  return 'x,total_light\n'+rows.map(row=>`${row.x},${row.flux}`).join('\n')+'\n';
}
