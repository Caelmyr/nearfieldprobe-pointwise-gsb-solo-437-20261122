import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {csv} from '../src/archive.mjs';
import {centroid,observe} from '../src/moment.mjs';
import {expose} from '../src/star.mjs';
import {encodePng,decodePng} from '../src/png.mjs';
import {
  openWatch,watchStartLong,watchStep,watchShort,
  saveWatch,loadWatch,replayWatch,preliminaryReport,
  legacyCurve,legacyCurveCsv,DUTY_SPEC,
} from '../src/watch.mjs';
import {
  camera as ordinaryCamera,ruler as ordinaryRuler,
  watchCamera,watchRuler,readFooter,STAMP,
} from '../src/receipt.mjs';
import {acceptHandover,verifyCamera,verifyRuler,STATUS,VERDICT} from '../src/handover.mjs';

const laneY={north:-2,south:2};
const runOrientation=(no,lane)=>{
  let state=openWatch({shiftNo:no,duty:'orientation',lane});
  state=watchStartLong(state);
  state=watchStep(state,1);
  return watchStep(state,1);
};
const runPhotometry=(no,lane)=>watchShort(openWatch({shiftNo:no,duty:'photometry',lane}));
const pngImage=bytes=>decodePng(encodePng({width:24,height:18,data:bytes}));
const cellAt=(image,x,y)=>{const i=(y*image.width+x)*4;return [image.data[i],image.data[i+1],image.data[i+2],image.data[i+3]];};
const stampedPair=(state,frame)=>[
  pngImage(watchCamera(frame,{shiftNo:state.shiftNo,seq:frame.number})),
  pngImage(watchRuler(frame,{shiftNo:state.shiftNo,seq:frame.number})),
];

test('legacy curve | both real roots give the identical 21-point total curve',()=>{
  const rows=legacyCurve();
  assert.equal(rows.length,21);
  for(const row of rows){
    const north=observe(expose(row.x,laneY.north));
    const south=observe(expose(row.x,laneY.south));
    assert.equal(north.flux,south.flux);
    assert.equal(row.flux,north.flux);
  }
  assert.equal(rows.find(r=>r.x===-10).flux,6621);
  assert.equal(rows.find(r=>r.x===10).flux,6621);
  assert.equal(rows.find(r=>r.x===0).flux,5856);
  assert.deepEqual([rows.find(r=>r.x===0).northMomentY,rows.find(r=>r.x===0).southMomentY],[1474,-1474]);
  const text=legacyCurveCsv(rows);
  assert.equal(text.split('\n')[0],'x,total_light');
  assert.match(text,/^0,5856$/m);
  assert.ok(!/moment|y/i.test(text.split('\n')[0]),'the legacy handover curve carries total light only');
});

test('photometry post | real median short gives 5856 and the true signed residual moment',()=>{
  for(const [lane,sign] of [['north',1],['south',-1]]){
    const state=runPhotometry(lane==='north'?'0441':'0442',lane);
    assert.equal(state.status,'complete');
    assert.equal(state.exposures.length,1);
    const frame=state.exposures[0];
    assert.equal(frame.type,'single');
    assert.deepEqual(frame.samples,[{x:0,y:laneY[lane]}]);
    const measure=observe(frame.pixels);
    assert.equal(measure.flux,5856);
    assert.equal(measure.y,sign*1474);
    assert.equal(centroid(frame.pixels).y,measure.y/5856);
    assert.notEqual(centroid(frame.pixels).y,laneY[lane],'centroid comes from measured moment/flux, not the disk track sign');
    const [cam,rul]=stampedPair(state,frame);
    const verdict=acceptHandover({state,camera:cam,ruler:rul});
    assert.equal(verdict.verdict,VERDICT.ACCEPTED,JSON.stringify(verdict.reasons));
    assert.equal(verdict.centroid.y,sign*1474/5856);
    assert.equal(verdict.slots.camera.status,STATUS.VERIFIED);
    assert.equal(verdict.slots.ruler.status,STATUS.VERIFIED);
  }
});

test('orientation post | opening captures -1 then real right steps finish the long frame',()=>{
  for(const [lane,sign] of [['north',1],['south',-1]]){
    const state=runOrientation(lane==='north'?'0437':'0438',lane);
    const frame=state.exposures[0];
    assert.equal(frame.type,'long');
    assert.deepEqual(frame.samples,[{x:-1,y:laneY[lane]},{x:0,y:laneY[lane]},{x:1,y:laneY[lane]}]);
    const measure=observe(frame.pixels);
    assert.deepEqual([measure.flux,measure.x,measure.y],[17594,0,sign*4370]);
    assert.equal(centroid(frame.pixels).y,sign*4370/17594);
    assert.deepEqual(state.actions.map(a=>a.type),['long-open','step','step']);
    assert.deepEqual(state.actions.slice(1).map(a=>a.x),[0,1]);
    const [cam,rul]=stampedPair(state,frame);
    const verdict=acceptHandover({state,camera:cam,ruler:rul});
    assert.equal(verdict.verdict,VERDICT.ACCEPTED,JSON.stringify(verdict.reasons));
    assert.equal(verdict.centroid.y,sign*4370/17594);
  }
});

test('half-open | two real samples at x=0 save and reopen then one true step completes',()=>{
  const half=watchStep(watchStartLong(openWatch({shiftNo:'0437',duty:'orientation',lane:'north'})),1);
  assert.equal(half.x,0);
  assert.equal(half.shutter.length,2);
  assert.deepEqual(half.shutter,[{x:-1,y:-2},{x:0,y:-2}]);
  assert.equal(half.exposures.length,0);
  const progress=preliminaryReport(half);
  assert.equal(progress.capturedTicks,2);
  assert.equal(progress.requiredTicks,3);
  assert.equal(progress.complete,false);
  assert.deepEqual([progress.provisional.flux,progress.provisional.y],[11725,2922]);
  assert.equal(progress.certifiedExposure,null);

  const dir=mkdtempSync(join(tmpdir(),'watch-half-'));
  const path=join(dir,'halfopen-shift.json');
  writeFileSync(path,saveWatch(half));
  const restored=loadWatch(readFileSync(path,'utf8'));
  assert.equal(restored.shutter.length,2);
  assert.equal(restored.x,0);
  assert.deepEqual(restored.shutter,half.shutter);

  const finished=watchStep(restored,1);
  assert.equal(finished.status,'complete');
  assert.equal(finished.shutter,null);
  assert.equal(finished.exposures.length,1);
  assert.deepEqual(finished.exposures[0].samples,[{x:-1,y:-2},{x:0,y:-2},{x:1,y:-2}]);
  assert.deepEqual(finished.exposures[0],runOrientation('0437','north').exposures[0]);
  assert.deepEqual(loadWatch(saveWatch(finished)).exposures[0].pixels,finished.exposures[0].pixels);
});

test('archive | flipping lane or pixels breaks replay; foreign schema is refused',()=>{
  const state=runOrientation('0437','north');
  const doc=JSON.parse(saveWatch(state));
  doc.state.lane='south';
  assert.throws(()=>loadWatch(JSON.stringify(doc)),/differ from the real action replay/);
  const tampered=JSON.parse(saveWatch(state));
  tampered.state.exposures[0].pixels[0]+=3;
  assert.throws(()=>replayWatch(tampered.state),/differ/);
  assert.throws(()=>loadWatch('{"schema":"transit-ledger@1"}'),/dark-watch/);
  assert.throws(()=>loadWatch('{"schema":"transit-dark-watch@1","state":{}}'),/metadata/);
});

test('protocol | reversal, duty mixing, duplicate shots and bad mounts are blocked',()=>{
  const open=()=>openWatch({shiftNo:'0437',duty:'orientation',lane:'north'});
  assert.throws(()=>watchStep(watchStartLong(open()),-1),/只向右/);
  assert.throws(()=>watchShort(open()),/定向岗/);
  assert.throws(()=>watchStartLong(openWatch({shiftNo:'0441',duty:'photometry',lane:'north'})),/光度岗/);
  const photo=runPhotometry('0441','north');
  assert.throws(()=>watchShort(photo),/完工/);
  const long=watchStartLong(open());
  assert.throws(()=>watchStartLong(long),/已经开着/);
  const done=runOrientation('0437','north');
  assert.throws(()=>watchStep(done,1),/完工/);
  assert.throws(()=>openWatch({shiftNo:'0437',duty:'spectroscopy',lane:'north'}),/一项用途/);
  assert.throws(()=>openWatch({shiftNo:'0437',duty:'orientation',lane:'east'}),/装片轨道/);
  assert.throws(()=>openWatch({shiftNo:'12345',duty:'orientation',lane:'north'}),/Shift number/);
  assert.equal(openWatch({shiftNo:437,duty:'photometry',lane:'south'}).shiftNo,'0437');
});

test('receipt | row-17 footer carries shift number and exposure order without touching old pixels',()=>{
  const state=runOrientation('0437','north');
  const frame=state.exposures[0];
  const stamped=watchCamera(frame,{shiftNo:'0437',seq:frame.number});
  assert.deepEqual(cellAt({width:24,height:18,data:stamped},STAMP.seqCol,STAMP.row),[1,1,1,255]);
  assert.deepEqual(STAMP.noCols.map(c=>stamped[(STAMP.row*24+c)*4]),[0,4,3,7]);
  assert.deepEqual(cellAt({width:24,height:18,data:stamped},STAMP.separatorCol,STAMP.row),[21,30,46,255]);
  assert.deepEqual(cellAt({width:24,height:18,data:stamped},0,17),[21,30,46,255]);
  assert.deepEqual(readFooter(stamped),{seq:1,shiftNo:'0437',digits:[0,4,3,7],transparent:false});

  // The ordinary unstamped originals keep every old pixel and gain no class marks.
  const oldCam=ordinaryCamera(frame);
  const oldRul=ordinaryRuler(frame);
  for(let y=0;y<17;y++)for(let x=0;x<17;x++){
    const i=(y*24+x)*4;
    assert.deepEqual([stamped[i],stamped[i+1],stamped[i+2],stamped[i+3]],[oldCam[i],oldCam[i+1],oldCam[i+2],oldCam[i+3]]);
  }
  for(const col of [18,19,20,21,22,23]){
    const i=(17*24+col)*4;
    assert.deepEqual([oldCam[i],oldCam[i+1],oldCam[i+2],oldCam[i+3]],[21,30,46,255]);
    assert.deepEqual([oldRul[i],oldRul[i+1],oldRul[i+2],oldRul[i+3]],[21,30,46,255]);
  }
  // Ruler marking cells (rows 0–16) are identical between ordinary and stamped versions.
  const stampedRul=watchRuler(frame,{shiftNo:'0437',seq:1});
  for(let y=0;y<17;y++)for(let x=0;x<24;x++){
    const i=(y*24+x)*4;
    assert.deepEqual([stampedRul[i],stampedRul[i+1],stampedRul[i+2],stampedRul[i+3]],[oldRul[i],oldRul[i+1],oldRul[i+2],oldRul[i+3]]);
  }
  // A real PNG round trip preserves the stamped file exactly.
  const png=encodePng({width:24,height:18,data:stamped});
  const decoded=decodePng(png);
  assert.equal(decoded.width,24);assert.equal(decoded.height,18);
  assert.deepEqual(Array.from(decoded.data),Array.from(stamped));
});

test('handover | mirrored same-total image wearing the target stamp is rejected',()=>{
  const north=runOrientation('0437','north');
  const south=runOrientation('0438','south');
  const targetFrame=north.exposures[0];
  const southCamAsNorth=pngImage(watchCamera(south.exposures[0],{shiftNo:'0437',seq:1}));
  const correctRuler=pngImage(watchRuler(targetFrame,{shiftNo:'0437',seq:1}));
  const verdict=acceptHandover({state:north,camera:southCamAsNorth,ruler:correctRuler});
  assert.equal(verdict.verdict,VERDICT.REJECTED);
  assert.equal(verdict.slots.camera.status,STATUS.CONTRADICTS);
  assert.ok(verdict.reasons.some(r=>r.includes('有号矩')||r.includes('符号')));
  // Total alone was identical (17594) — the signed independent evidence decides.
  assert.equal(verdict.slots.camera.measurements.flux,17594);
  assert.equal(verdict.slots.camera.measurements.y,-4370);
});

test('handover | pixel-identical values from another shift number are rejected by the stamp',()=>{
  const north=runOrientation('0437','north');
  const other=runOrientation('0439','north');
  assert.deepEqual(other.exposures[0].pixels,north.exposures[0].pixels);
  const [cam,rul]=stampedPair(other,other.exposures[0]);
  const verdict=acceptHandover({state:north,camera:cam,ruler:rul});
  assert.equal(verdict.verdict,VERDICT.REJECTED);
  assert.ok(verdict.reasons.some(r=>r.includes('0439')&&r.includes('0437')));
});

test('handover | wrong-tick and track-misplaced rulers are returned',()=>{
  const state=runOrientation('0437','north');
  const frame=state.exposures[0];
  const cam=pngImage(watchCamera(frame,{shiftNo:'0437',seq:1}));
  const wrongTick=pngImage(watchRuler({samples:[{x:-1,y:-2},{x:0,y:-2},{x:2,y:-2}]},{shiftNo:'0437',seq:1}));
  let verdict=acceptHandover({state,camera:cam,ruler:wrongTick});
  assert.equal(verdict.verdict,VERDICT.REJECTED);
  assert.equal(verdict.slots.ruler.status,STATUS.CONTRADICTS);
  assert.ok(verdict.slots.ruler.contradictions.some(r=>r.includes('错拍')));

  const misplaced=pngImage(watchRuler({samples:[{x:-1,y:2},{x:0,y:2},{x:1,y:2}]},{shiftNo:'0437',seq:1}));
  verdict=acceptHandover({state,camera:cam,ruler:misplaced});
  assert.equal(verdict.verdict,VERDICT.REJECTED);
  assert.ok(verdict.slots.ruler.contradictions.some(r=>r.includes('轨符号错位')));

  // A ruler with the first short mark missing later orders is fine for a photo shift;
  // adding a lavender mark on a short ruler is an extra-mark contradiction.
  const photo=runPhotometry('0441','north');
  const pf=photo.exposures[0];
  const shortCam=pngImage(watchCamera(pf,{shiftNo:'0441',seq:1}));
  const tamperedShort=watchRuler(pf,{shiftNo:'0441',seq:1});
  const extraIndex=(7*24+10)*4; // row 7 col 10 would be a second track mark
  tamperedShort[extraIndex]=226;tamperedShort[extraIndex+1]=159;tamperedShort[extraIndex+2]=96;tamperedShort[extraIndex+3]=255;
  verdict=acceptHandover({state:photo,camera:shortCam,ruler:pngImage(tamperedShort)});
  assert.equal(verdict.verdict,VERDICT.REJECTED);
  assert.ok(verdict.slots.ruler.contradictions.some(r=>r.includes('错位/错拍')));
});

test('handover | transparent key pixels stay pending and an opaque replacement finalizes',()=>{
  const state=runOrientation('0437','north');
  const frame=state.exposures[0];
  const ruler=pngImage(watchRuler(frame,{shiftNo:'0437',seq:1}));
  const transparentCamBytes=watchCamera(frame,{shiftNo:'0437',seq:1});
  const key=(8*24+8)*4; // star cell row 8 col 8 (grid origin)
  transparentCamBytes[key+3]=0;
  const pendingCam=pngImage(transparentCamBytes);
  let verdict=acceptHandover({state,camera:pendingCam,ruler});
  assert.equal(verdict.verdict,VERDICT.PENDING);
  assert.equal(verdict.slots.camera.status,STATUS.PENDING);
  assert.ok(verdict.slots.camera.missing.includes('(8,8)'));

  // Transparent ruler mark is also awaiting evidence, not a contradiction.
  const transparentRulBytes=watchRuler(frame,{shiftNo:'0437',seq:1});
  const mark=(3*24+12)*4; // third axis mark row 3 col 12
  transparentRulBytes[mark+3]=0;
  verdict=acceptHandover({state,camera:pngImage(watchCamera(frame,{shiftNo:'0437',seq:1})),ruler:pngImage(transparentRulBytes)});
  assert.equal(verdict.verdict,VERDICT.PENDING);
  assert.equal(verdict.slots.ruler.status,STATUS.PENDING);

  // One replaced opaque camera closes the package.
  const finalCam=pngImage(watchCamera(frame,{shiftNo:'0437',seq:1}));
  verdict=acceptHandover({state,camera:finalCam,ruler});
  assert.equal(verdict.verdict,VERDICT.ACCEPTED);
});

test('handover | wrong dimensions and missing slots are not accepted',()=>{
  const state=runOrientation('0437','north');
  const frame=state.exposures[0];
  const bad={width:23,height:18,data:new Uint8Array(23*18*4)};
  const cam=verifyCamera({state,frame,image:bad});
  assert.equal(cam.status,STATUS.CONTRADICTS);
  const verdict=acceptHandover({state,camera:null,ruler:null});
  assert.equal(verdict.verdict,VERDICT.PENDING);
  assert.equal(verdict.slots.camera.status,STATUS.MISSING);
  const incomplete=watchStep(watchStartLong(openWatch({shiftNo:'0437',duty:'orientation',lane:'north'})),1);
  assert.equal(acceptHandover({state:incomplete}).verdict,VERDICT.INCOMPLETE);
});

test('csv | watch long records keep start, end, track y and signed measured moment',()=>{
  assert.match(csv(runOrientation('0437','north')),/^1,long,-1,1,-2,3,17594,0,4370$/m);
  assert.match(csv(runOrientation('0438','south')),/^1,long,-1,1,2,3,17594,0,-4370$/m);
  assert.match(csv(runPhotometry('0441','north')),/^1,single,0,0,-2,1,5856,0,1474$/m);
});

test('ui wiring | watch desk module imports cleanly in Node (browser entry is thin DOM glue)',async()=>{
  await import('../src/watch-ui.mjs');
});
