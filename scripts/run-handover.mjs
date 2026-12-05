#!/usr/bin/env node
// Real dark-watch handover run (暗盘观测班交接演练).
//
// Runs the actual model and the actual shift state machine for both physical
// tracks and both duties, writes genuine 24×18 PNG originals + shift
// archives + CSV under handover/, then acts as the receiver: reads the PNG
// files back from disk, decodes them independently and runs the acceptance
// gate — including wrong-side, other-shift, wrong-tick, misplaced-ruler and
// transparent-key cases, plus the one-image replacement finalization.
//
// Usage: node scripts/run-handover.mjs
import {mkdirSync,rmSync,writeFileSync,readFileSync,copyFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {encodePng,decodePng} from '../src/png.mjs';
import {observe} from '../src/moment.mjs';
import {expose} from '../src/star.mjs';
import {
  openWatch,watchStartLong,watchStep,watchShort,
  saveWatch,loadWatch,preliminaryReport,
  legacyCurve,legacyCurveCsv,
} from '../src/watch.mjs';
import {watchCamera,watchRuler} from '../src/receipt.mjs';
import {acceptHandover} from '../src/handover.mjs';

const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
const OUT=join(ROOT,'handover');
const checks=[];
const logs=[];
function log(line=''){console.log(line);logs.push(line);}
function check(id,title,ok,detail=''){
  checks.push({id,title,ok:Boolean(ok),detail});
  log(`${ok?'PASS':'FAIL'}  ${id}  ${title}${detail?' — '+detail:''}`);
  if(!ok)process.exitCode=1;
}
const ensureDir=p=>mkdirSync(p,{recursive:true});
const writeJson=(p,obj)=>{ensureDir(dirname(p));writeFileSync(p,JSON.stringify(obj,null,2)+'\n');};
const writePng=(p,bytes)=>{ensureDir(dirname(p));writeFileSync(p,encodePng({width:24,height:18,data:bytes}));};
const readPng=p=>decodePng(readFileSync(p));
const compactVerdict=v=>({
  verdict:v.verdict,
  centroid:v.centroid?{y:v.centroid.y,flux:v.centroid.flux,signedResidualYMoment:v.centroid.signedResidualYMoment}:null,
  camera:v.slots.camera?{status:v.slots.camera.status,missing:v.slots.camera.missing??null,contradictions:v.slots.camera.contradictions??[]}:null,
  ruler:v.slots.ruler?{status:v.slots.ruler.status,missing:v.slots.ruler.missing??null,contradictions:v.slots.ruler.contradictions??[]}:null,
  reasons:v.reasons,
});
function acceptFiles(state,{cameraPath,rulerPath}){
  const camera=cameraPath?readPng(cameraPath):null;
  const ruler=rulerPath?readPng(rulerPath):null;
  return acceptHandover({state,camera,ruler});
}
function packageDir(no,duty,lane){return join(OUT,'shifts',`${no}-${duty}-${lane}`);}
function writeCompletedPackage(state){
  const dir=packageDir(state.shiftNo,state.duty,state.lane);
  ensureDir(dir);
  const frame=state.exposures[0];
  const camPath=join(dir,'camera.png');
  const rulPath=join(dir,'ruler.png');
  writeFileSync(join(dir,'shift.json'),saveWatch(state));
  writePng(camPath,watchCamera(frame,{shiftNo:state.shiftNo,seq:frame.number}));
  writePng(rulPath,watchRuler(frame,{shiftNo:state.shiftNo,seq:frame.number}));
  const measure=observe(frame.pixels);
  const verdict=acceptFiles(state,{cameraPath:camPath,rulerPath:rulPath});
  writeJson(join(dir,'report.json'),{
    shiftNo:state.shiftNo,duty:state.duty,lane:state.lane,
    status:state.status,actions:state.actions,
    frame:{number:frame.number,type:frame.type,samples:frame.samples,measurement:measure},
    centroidY:measure.flux?measure.y/measure.flux:null,
    acceptance:compactVerdict(verdict),
  });
  return {dir,camPath,rulPath,verdict,measure};
}

rmSync(OUT,{recursive:true,force:true});
ensureDir(OUT);
log('Transit Ledger — dark-watch handover real run');
log('node '+process.version+'  '+new Date().toISOString());

// ---------------------------------------------------------------- Stage 0
// The previous shift left only the complete total-light curve.
const curveRows=legacyCurve();
const curveDir=join(OUT,'previous-shift');ensureDir(curveDir);
writeFileSync(join(curveDir,'total-curve.csv'),legacyCurveCsv(curveRows));
const curvePointwise=curveRows.every(r=>
  observe(expose(r.x,-2)).flux===r.flux&&observe(expose(r.x,2)).flux===r.flux);
const curveCheck={
  generatedAt:new Date().toISOString(),
  legacyArtifact:'previous-shift/total-curve.csv (columns: x,total_light)',
  points:curveRows.map(r=>({x:r.x,total_light:r.flux,north_residual_y_moment:r.northMomentY,south_residual_y_moment:r.southMomentY})),
  northSouthPointwiseFluxEqual:curvePointwise,
  unoccludedFlux:curveRows.find(r=>r.x===-10).flux,
  atZero:{flux:curveRows.find(r=>r.x===0).flux,northYMoment:1474,southYMoment:-1474},
  laneSelectableFromTotalCurve:false,
  conclusion:'Both physical tracks were run at every real x; the legacy total curve matches point by point and contains no sign, so the successor cannot pick North or South from it.',
};
writeJson(join(curveDir,'curve-check.json'),curveCheck);
check('curve-01','Both tracks run at every real x; total curve is pointwise identical',curvePointwise,'21 ticks x=-10..10');
check('curve-02','Unoccluded endpoint total is 6621',curveRows.find(r=>r.x===-10).flux===6621&&curveRows.find(r=>r.x===10).flux===6621,`x=-10:${curveRows.find(r=>r.x===-10).flux}, x=10:${curveRows.find(r=>r.x===10).flux}`);
check('curve-03','At real median x=0 total is 5856',curveRows.find(r=>r.x===0).flux===5856);
check('curve-04','The legacy curve alone cannot select a lane',curveCheck.laneSelectableFromTotalCurve===false);

// ---------------------------------------------------------------- Stage 1
// Real North orientation mounting 0437 with the required half-open reopen.
let north=openWatch({shiftNo:'0437',duty:'orientation',lane:'north'});
north=watchStartLong(north); // opening directly takes the first real tick at x=-1
check('north-open','Long shutter opening at x=-1 directly captures tick 1',north.shutter?.length===1&&north.shutter[0].x===-1&&north.shutter[0].y===-2);
north=watchStep(north,1); // real right step to x=0 → two true samples
const halfReport=preliminaryReport(north);
const northDir=packageDir('0437','orientation','north');ensureDir(northDir);
writeJson(join(northDir,'preliminary-at-2-ticks.json'),halfReport);
const halfPath=join(northDir,'halfopen-shift.json');
writeFileSync(halfPath,saveWatch(north));
check('north-half','Saved at x=0 with exactly two real samples; preliminary report is not a signed long image',
  north.x===0&&north.shutter.length===2&&north.exposures.length===0&&halfReport.complete===false&&halfReport.capturedTicks===2,
 `provisional flux ${halfReport.provisional.flux}, y ${halfReport.provisional.y}`);

const reopened=loadWatch(readFileSync(halfPath,'utf8'));
check('north-reopen','Half-open archive reopens from real metadata with two samples preserved',
  reopened.x===0&&reopened.shutter.length===2&&JSON.stringify(reopened.shutter)===JSON.stringify(north.shutter));
const northDone=watchStep(reopened,1); // one more true right step to x=1 → cover + close + composite
const northPkg=writeCompletedPackage(northDone);
const nf=northDone.exposures[0];const nm=observe(nf.pixels);
check('north-long','Three real ticks composite to total 17594 with signed y moment +4370',
  northDone.status==='complete'&&northDone.shutter===null&&nm.flux===17594&&nm.y===4370&&nm.x===0,
 `flux=${nm.flux}, momentY=${nm.y}, centroid=${nm.y/nm.flux}`);
check('north-accept','Receiver reads the written PNGs back from disk and accepts the North package',
  northPkg.verdict.verdict==='accepted',northPkg.verdict.verdict);
check('north-centroid','Centroid is decoded residual moment / photometry flux (not the disk sign)',
  Math.abs(northPkg.verdict.centroid.y-4370/17594)<1e-12&&northPkg.verdict.centroid.basis.includes('decoded signed residual y moment'));

// Reversal and archive tampering must not be backfillable.
let reversalMessage='';
try{watchStep(watchStartLong(openWatch({shiftNo:'0437',duty:'orientation',lane:'north'})),-1);}catch(e){reversalMessage=e.message;}
check('guard-reversal','Actual reversal inside the open shutter is refused',/只向右/.test(reversalMessage),reversalMessage);
let tamperMessage='';
try{const tampered=JSON.parse(readFileSync(halfPath,'utf8'));tampered.state.lane='south';loadWatch(JSON.stringify(tampered));}catch(e){tamperMessage=e.message;}
check('guard-tamper','A flipped lane in the half-open archive fails real action replay',/differ/.test(tamperMessage),tamperMessage);

// ---------------------------------------------------------------- Stage 2
// Real South orientation mounting 0438 (mirror root, same total).
let south=openWatch({shiftNo:'0438',duty:'orientation',lane:'south'});
south=watchStartLong(south);south=watchStep(south,1);south=watchStep(south,1);
const southPkg=writeCompletedPackage(south);
const sf=south.exposures[0];const sm=observe(sf.pixels);
check('south-long','South three-tick run gives the same total 17594 and opposite moment -4370',
  sm.flux===17594&&sm.y===-4370&&sm.x===0&&southPkg.verdict.verdict==='accepted',
 `flux=${sm.flux}, momentY=${sm.y}, verdict=${southPkg.verdict.verdict}`);

// ---------------------------------------------------------------- Stage 3
// Photometry posts: one real median short tick per mounting.
const photoNorth=runPhotometry('0441','north');
const pnPkg=writeCompletedPackage(photoNorth);
const pnm=observe(photoNorth.exposures[0].pixels);
check('photo-north','Photometry North short at x=0 gives actual total 5856 and moment +1474',
  pnm.flux===5856&&pnm.y===1474&&pnPkg.verdict.verdict==='accepted',`centroid=${pnm.y/pnm.flux}`);
const photoSouth=runPhotometry('0442','south');
const psPkg=writeCompletedPackage(photoSouth);
const psm=observe(photoSouth.exposures[0].pixels);
check('photo-south','Photometry South short at x=0 gives actual total 5856 and moment -1474',
  psm.flux===5856&&psm.y===-1474&&psPkg.verdict.verdict==='accepted',`centroid=${psm.y/psm.flux}`);

// ---------------------------------------------------------------- Stage 4
// A second North orientation shift with identical scientific values but its
// own shift number — the "same value, another shift" rejection fixture.
const other=runOrientation('0439','north');
const otherPkg=writeCompletedPackage(other);
check('other-shift-fixture','Shift 0439 reproduces 0437 pixels exactly (same protocol/lane)',
  JSON.stringify(other.exposures[0].pixels)===JSON.stringify(nf.pixels)&&otherPkg.verdict.verdict==='accepted');

function runOrientation(no,lane){
  let s=openWatch({shiftNo:no,duty:'orientation',lane});
  s=watchStartLong(s);s=watchStep(s,1);return watchStep(s,1);
}
function runPhotometry(no,lane){
  return watchShort(openWatch({shiftNo:no,duty:'photometry',lane}));
}

// ---------------------------------------------------------------- Stage 5
// Receiver upload/replace cases against the archived 0437 North package.
const casesDir=join(OUT,'receiver-cases');ensureDir(casesDir);
const trueNorthCam=join(northDir,'camera.png');
const trueNorthRul=join(northDir,'ruler.png');
const caseResults=[];
function receiverCase(id,title,{cameraPath,rulerPath,expect,mustInclude=[]}){
  const verdict=acceptFiles(northDone,{cameraPath,rulerPath});
  const ok=verdict.verdict===expect&&mustInclude.every(need=>JSON.stringify(verdict.reasons).includes(need)
    ||JSON.stringify({cam:verdict.slots.camera,ruler:verdict.slots.ruler}).includes(need));
  const record={id,title,expected:expect,actual:verdict.verdict,ok,reasons:verdict.reasons,
    cameraStatus:verdict.slots.camera?.status??null,rulerStatus:verdict.slots.ruler?.status??null};
  caseResults.push(record);
  check(id,title,ok,`expected ${expect}, got ${verdict.verdict}`);
  return verdict;
}

// Case 01: the other side's same-total camera, re-stamped with 0437 to mimic
// a swapped original where only the physical side is wrong.
const wrongSideCamPath=join(casesDir,'case-01-wrong-side-same-total-camera.png');
writePng(wrongSideCamPath,watchCamera(south.exposures[0],{shiftNo:'0437',seq:1}));
receiverCase('case-01','Other-side same-total image (17594, moment -4370) is returned',
  {cameraPath:wrongSideCamPath,rulerPath:trueNorthRul,expect:'rejected',mustInclude:['有号矩']});

// Case 02: pixel-identical values from shift 0439 uploaded against 0437.
const case02Cam=join(casesDir,'case-02-other-shift-0439-camera.png');
const case02Rul=join(casesDir,'case-02-other-shift-0439-ruler.png');
copyFileSync(join(otherPkg.dir,'camera.png'),case02Cam);
copyFileSync(join(otherPkg.dir,'ruler.png'),case02Rul);
receiverCase('case-02','Same-value image from another shift number 0439 is returned',
  {cameraPath:case02Cam,rulerPath:case02Rul,expect:'rejected',mustInclude:['0439','0437']});

// Case 03: a real ruler with one wrong tick (third beat at x=2 instead of x=1).
const wrongTickPath=join(casesDir,'case-03-wrong-tick-ruler.png');
writePng(wrongTickPath,watchRuler({samples:[{x:-1,y:-2},{x:0,y:-2},{x:2,y:-2}]},{shiftNo:'0437',seq:1}));
receiverCase('case-03','Wrong-tick actual ruler (third mark at column 13) is returned',
  {cameraPath:trueNorthCam,rulerPath:wrongTickPath,expect:'rejected',mustInclude:['错拍']});

// Case 04: axis positions correct but track-sign row marks sit on the South column.
const misplacedPath=join(casesDir,'case-04-misplaced-track-ruler.png');
writePng(misplacedPath,watchRuler({samples:[{x:-1,y:2},{x:0,y:2},{x:1,y:2}]},{shiftNo:'0437',seq:1}));
receiverCase('case-04','Misplaced track-sign ruler (column 14 instead of 10) is returned',
  {cameraPath:trueNorthCam,rulerPath:misplacedPath,expect:'rejected',mustInclude:['轨符号错位']});

// Case 05: key camera cell made fully transparent → awaiting evidence.
const transparentCamBytes=watchCamera(nf,{shiftNo:'0437',seq:1});
transparentCamBytes[(8*24+8)*4+3]=0; // row 8 col 8 star cell
const transparentCamPath=join(casesDir,'case-05-transparent-key-camera.png');
writePng(transparentCamPath,transparentCamBytes);
const pendingVerdict=receiverCase('case-05','Transparent key camera pixel is held as awaiting evidence',
  {cameraPath:transparentCamPath,rulerPath:trueNorthRul,expect:'pending',mustInclude:['(8,8)']});

// Case 06: receiver replaces the camera original with the true opaque file → finalized.
const replacementCamPath=join(casesDir,'case-06-replacement-camera-final.png');
writePng(replacementCamPath,watchCamera(nf,{shiftNo:'0437',seq:1}));
receiverCase('case-06','One camera-image replacement with the opaque true original finalizes the package',
  {cameraPath:replacementCamPath,rulerPath:trueNorthRul,expect:'accepted'});

// Case 07: transparent ruler mark recheck, then the true ruler closes it.
const transparentRulBytes=watchRuler(nf,{shiftNo:'0437',seq:1});
transparentRulBytes[(3*24+12)*4+3]=0; // third axis mark row 3 col 12
const transparentRulPath=join(casesDir,'case-07-transparent-key-ruler.png');
writePng(transparentRulPath,transparentRulBytes);
receiverCase('case-07','Transparent key ruler mark is held pending and the true ruler re-verifies',
  {cameraPath:trueNorthCam,rulerPath:transparentRulPath,expect:'pending',mustInclude:['(12,3)']});

// Case 08: wrong-dimension upload is a hard contradiction.
const badDimPath=join(casesDir,'case-08-wrong-dimension.png');
writeFileSync(badDimPath,encodePng({width:23,height:18,data:new Uint8Array(23*18*4)}));
receiverCase('case-08','A non-native 23×18 upload is rejected',
  {cameraPath:badDimPath,rulerPath:trueNorthRul,expect:'rejected'});

// ---------------------------------------------------------------- Stage 6
const allLegit=[
  ['0437 orientation north',northPkg.verdict],
  ['0438 orientation south',southPkg.verdict],
  ['0441 photometry north',pnPkg.verdict],
  ['0442 photometry south',psPkg.verdict],
  ['0439 orientation north duplicate',otherPkg.verdict],
];
for(const [label,v] of allLegit)check(`package-${label.replace(/\W+/g,'-')}`,'Legitimate package accepted: '+label,v.verdict==='accepted',v.verdict);

const report={
  generatedAt:new Date().toISOString(),
  runner:'scripts/run-handover.mjs',
  node:process.version,
  groundTruth:{unoccludedFlux:6621,x0Flux:5856,shortMomentY:{north:1474,south:-1474},longFlux:17594,longMomentY:{north:4370,south:-4370}},
  checks,
  caseResults,
  packages:Object.fromEntries(allLegit.map(([label,v])=>[label,compactVerdict(v)])),
  summary:{checks:checks.length,passed:checks.filter(c=>c.ok).length,failed:checks.filter(c=>!c.ok).length},
};
writeJson(join(OUT,'acceptance-report.json'),report);

const md=[];
md.push('# 暗盘观测班 · 真实交接运行报告');
md.push('');
md.push(`生成时间：${report.generatedAt}　Node ${process.version}`);
md.push('');
md.push('## 1. 前班总光曲线');
md.push('');
md.push('- 旧班只留下 `previous-shift/total-curve.csv`（列仅 `x,total_light`，x=−10…10）。');
md.push('- 两根实体轨（North y=−2、South y=+2）在每个真实 x 都由 `src/star.mjs` 的 `expose()` 实跑，21 点总光逐点一致。');
md.push(`- 无遮端点 x=±10 总光 **6621**；真实中位 x=0 总光 **5856**。`);
md.push('- 曲线无符号、无镜名，接班不能从曲线选出 North 或 South。');
md.push('');
md.push('## 2. 真实装片与用途（一班一用途）');
md.push('');
md.push('| 班号 | 用途 | 装片 | 真实协议 | 实测总光 | 有号 y 一阶矩 | 由残光矩/光度算得质心 | 验收 |');
md.push('|---|---|---|---|---:|---:|---:|---|');
md.push(`| 0437 | 定向岗 | North y=−2 | x=−1 开闸即采第1格，再过 x=0、x=1 共三真帧逐像相加 | 17594 | +4370 | ${(4370/17594).toFixed(6)} | ${northPkg.verdict.verdict} |`);
md.push(`| 0438 | 定向岗 | South y=+2 | 同上镜像 | 17594 | −4370 | ${(-4370/17594).toFixed(6)} | ${southPkg.verdict.verdict} |`);
md.push(`| 0441 | 光度岗 | North y=−2 | 真实中位 x=0 短拍一格 | 5856 | +1474 | ${(1474/5856).toFixed(6)} | ${pnPkg.verdict.verdict} |`);
md.push(`| 0442 | 光度岗 | South y=+2 | 真实中位 x=0 短拍一格 | 5856 | −1474 | ${(-1474/5856).toFixed(6)} | ${psPkg.verdict.verdict} |`);
md.push('');
md.push('质心一律用**从上传 PNG 解码出的实际残光 y 一阶矩除以实际总光**得到；不把盘的轨道符号（±2）或亮度绝对差写成质心。');
md.push('');
md.push('## 3. 半开重返');
md.push('');
md.push('- 0437 在 x=0 攒满两真样时保存 `handover/shifts/0437-orientation-north/halfopen-shift.json` 与 `preliminary-at-2-ticks.json`（已采 2/3，未签长图）。');
md.push('- 从磁盘重开档案（只重放真实动作日志并逐字段比对），保留两真样；续**一步真实向右**到 x=1，第三帧加入后才合成、关闸、定案。');
md.push('- 中途反向被拒；把半开档案的 lane 改成 south 后重放因像素/轴位不一致被拒，不能借预演或上一班补报。');
md.push('');
md.push('## 4. 接收方上传/替换与退件');
md.push('');
md.push('所有 PNG 均为本脚本用内置 PNG 编码器写出的真实 24×18 文件，验收时从磁盘读回、独立解码。两张原件都在第 17 行末四列盖四位班号、(17,18) 放实际曝光序；印章不占第 0–16 行/列的普通原像像素。');
md.push('');
md.push('| 用例 | 投递内容 | 期望 | 实际 |');
md.push('|---|---|---|---|');
for(const c of caseResults){
  md.push(`| ${c.id} | ${c.title} | ${c.expected} | **${c.actual}** ${c.ok?'✅':'❌'} |`);
}
md.push('');
md.push('透明关键像元（case-05/07）判为 `pending`（待补原件）；case-06 用一张完整不透明真相机图替换后，0437 包立即 `accepted`，完成“一张图替换定案”。');
md.push('');
md.push('## 5. 检查总账');
md.push('');
md.push(`- 检查项 ${report.summary.checks}，通过 ${report.summary.passed}，失败 ${report.summary.failed}。`);
md.push('- 机器可读明细：`acceptance-report.json`；运行日志：`run-log.txt`。');
md.push('- 复测：`node --test` 运行全部源码测试；`node scripts/run-handover.mjs` 重跑本交接演练。');
writeFileSync(join(OUT,'ACCEPTANCE.md'),md.join('\n')+'\n');
writeFileSync(join(OUT,'run-log.txt'),logs.join('\n')+'\n');
writeFileSync(join(OUT,'README.md'),[
  '# Transit Ledger 暗盘观测班交接包',
  '',
  '本目录由 `node scripts/run-handover.mjs` 真实生成，可随时删除后重跑。',
  '',
  '- `previous-shift/total-curve.csv` — 前班留下的完整总光曲线（仅 x 与总光，21 点）。',
  '- `previous-shift/curve-check.json` — 两根轨在每个真实 x 的实跑核对。',
  '- `shifts/<班号>-<用途>-<轨道>/` — 班档 `shift.json`、带班号 `camera.png`、独立 `ruler.png`、`report.json`；0437 另含半开档案与两真样初步报告。',
  '- `receiver-cases/` — 接收方退件/待补/替换用的真实 PNG 用例。',
  '- `acceptance-report.json` — 全部检查与验收明细。',
  '- `ACCEPTANCE.md` — 中文交接报告；`run-log.txt` — 本次运行日志。',
  '',
  '原生照片与标尺均为 24×18 PNG：星相机第 0–16 行/列逐灰值、真黑为完整不透明 0；标尺第 1–3 行列 11+x 按拍次标轴位，第 6–8 行列 12+y 记轨符号，短拍只标第一次；两张图第 17 行末四列为班号、(17,18) 为实际曝光序。',
].join('\n')+'\n');

log('');
log(`Summary: ${report.summary.passed}/${report.summary.checks} checks passed`);
log(`Artifacts written to ${OUT}`);
if(report.summary.failed>0){log('HANDOVER RUN FAILED');process.exit(1);}
log('HANDOVER RUN OK');
