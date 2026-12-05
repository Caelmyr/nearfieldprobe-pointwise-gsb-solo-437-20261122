import assert from 'node:assert/strict';
import test from 'node:test';
import {csv,load,replay,report,save} from '../src/archive.mjs';
import {centroid,observe} from '../src/moment.mjs';
import {lanes,mount,verifyStep} from '../src/rail.mjs';
import {camera,inspect,ruler} from '../src/receipt.mjs';
import {live,move,snapshot,startLong} from '../src/shutter.mjs';
import {expose,grid} from '../src/star.mjs';
const short=(lane,x=0)=>snapshot(mount(lane,x)).exposures[0];
const lengthy=lane=>move(move(startLong(mount(lane,-1)),1),1);
const pixel=(bytes,x,y)=>bytes.slice((y*24+x)*4,(y*24+x)*4+4);

test('star | all real mirrored rail positions give the same total flux',()=>{
  for(let x=-10;x<=10;x++)assert.equal(observe(expose(x,-2)).flux,observe(expose(x,2)).flux);
});
test('star | full radial image is brighter per pixel centrally',()=>{
  const base=expose(-10,-2), edge=expose(-8,-2), core=expose(0,-2);
  assert.deepEqual([observe(base).flux,observe(edge).flux,observe(core).flux],[6621,6561,5856]);
  assert.deepEqual([edge.filter((v,i)=>base[i]>v).length,core.filter((v,i)=>base[i]>v).length],[5,13]);
});
test('star | exactly the physical disk-radius equality is occluded',()=>{
  const light=expose(0,-2);assert.equal(light[8*17+8],0);assert.ok(light[9*17+8]);
});
test('star | radial field contains 197 positive pixels and opaque zero background',()=>assert.equal(grid.filter(c=>c.light>0).length,197));
test('star | opposed shadows are coordinate reflections with unchanged intensity',()=>{
  const a=expose(3,-2),b=expose(3,2);
  assert.ok(b.every((value,i)=>value===a[(16-Math.floor(i/17))*17+i%17]));
});

test('rail | actual north south lanes use signed sky positions',()=>assert.deepEqual(lanes,{north:-2,south:2}));
test('rail | adjacent step is necessary inside real track bounds',()=>{
  assert.equal(verifyStep(mount('north',-4),1),-3);
  assert.throws(()=>verifyStep(mount('north',-10),-1),RangeError);assert.throws(()=>verifyStep(mount('north'),2),RangeError);
});
test('rail | initial settings require an authentic lane and tick',()=>{
  assert.throws(()=>mount('east',0),RangeError);assert.throws(()=>mount('south',2.5),RangeError);assert.throws(()=>mount('south',11),RangeError);
});
test('rail | an open shutter permits no reversal',()=>assert.throws(()=>move(startLong(mount('north',-1)),-1),RangeError));
test('rail | physical rail moves do not alter frozen exposures',()=>{
  const state=snapshot(mount('south',0)), moved=move(state,1);
  assert.equal(moved.x,1);assert.strictEqual(moved.exposures,state.exposures);assert.equal(moved.exposures[0].samples[0].x,0);
});

test('shutter | every real tick contributes its own pixels to an exposure',()=>{
  const a=lengthy('north').exposures[0];assert.equal(report(a).flux,17594);assert.notEqual(report(a).flux,3*5856);
  assert.deepEqual(a.samples,[{x:-1,y:-2},{x:0,y:-2},{x:1,y:-2}]);
});
test('shutter | only the third actual tick completes a long exposure',()=>{
  const state=move(startLong(mount('north',-1)),1);
  assert.equal(state.shutter.length,2);assert.deepEqual(state.exposures,[]);assert.equal(move(state,1).exposures.length,1);
});
test('shutter | no short exposure or second open during the real shutter window',()=>{
  const state=startLong(mount('south'));assert.throws(()=>startLong(state),RangeError);assert.throws(()=>snapshot(state),RangeError);
});
test('shutter | a long shutter cannot open without room for two more ticks',()=>assert.throws(()=>startLong(mount('north',9)),RangeError));
test('shutter | live inspection never increments the capture registry',()=>{
  const state=startLong(mount('north',0));assert.equal(live(state).number,0);assert.equal(state.exposures.length,0);assert.equal(state.shutter.length,1);
});

test('moment | surviving photos shift light center opposite the physical silhouette',()=>{
  for(const lane of ['north','south']){
    const a=short(lane);assert.equal(observe(a.pixels).y,lane==='north'?1474:-1474);assert.equal(centroid(a.pixels).y,observe(a.pixels).y/5856);
  }
});
test('moment | real integrated north and south have opposite complete moments',()=>{
  assert.deepEqual(['north','south'].map(lane=>report(lengthy(lane).exposures[0]).y),[4370,-4370]);
});
test('moment | the untouched light field centers on the star',()=>assert.deepEqual(centroid(expose(-10,2)),{x:0,y:0}));
test('moment | a wholly dark observation cannot define a centroid',()=>assert.equal(centroid(grid.map(()=>0)),null));
test('moment | symmetric three tick integration fixes the x moment',()=>assert.equal(report(lengthy('south').exposures[0]).x,0));

test('receipt | mirrored equal flux originals cannot substitute for one another',()=>{
  const a=short('north'),b=short('south');assert.match(inspect(camera(a),camera(b)),/contradicts/);assert.match(inspect(ruler(a),ruler(b)),/contradicts/);
});
test('receipt | real star occlusion is opaque zero while transparent is pending',()=>{
  const a=short('north'),expected=camera(a),altered=[...expected];assert.deepEqual(pixel(expected,8,8),[0,0,0,255]);
  altered[(8*24+8)*4+3]=0;assert.match(inspect(expected,altered),/Awaiting/);
});
test('receipt | three real axes and lane ticks occupy independently readable rows',()=>{
  const rulerImage=ruler(lengthy('north').exposures[0]);assert.deepEqual(pixel(rulerImage,10,1),[105,194,173,255]);
  assert.deepEqual(pixel(rulerImage,12,3),[186,146,206,255]);assert.deepEqual(pixel(rulerImage,10,8),[186,146,206,255]);
});
test('receipt | camera original holds the actual accumulated pixel counts',()=>{
  const a=lengthy('south').exposures[0],image=camera(a);
  assert.equal(image.length,24*18*4);assert.equal(pixel(image,4,8)[0],a.pixels[8*17+4]);
});
test('receipt | verification differentiates known true originals from wrong dimensions',()=>{
  const image=camera(short('south'));assert.match(inspect(image,image),/verified/);assert.throws(()=>inspect(image,[]),RangeError);
});

test('archive | partial shutter reopens exactly two ticks and adds only the third',()=>{
  const state=move(startLong(mount('north',-1)),1),restored=load(save(state));assert.equal(restored.shutter.length,2);
  assert.deepEqual(move(restored,1),lengthy('north'));
});
test('archive | changing a frozen pixel cannot replay from the original rail',()=>{
  const state=lengthy('north');state.exposures[0].pixels[0]=3;assert.throws(()=>replay(state),/differ/);
});
test('archive | integrated CSV retains measured start, end and signed light',()=>assert.match(csv(lengthy('south')),/^1,long,-1,1,2,3,17594,0,-4370$/m));
test('archive | ordinary archive restores the earlier single exposure after rail changes',()=>{
  const state=move(snapshot(mount('south',0)),1);assert.deepEqual(load(save(state)).exposures[0],short('south'));
});
test('archive | preview and unknown schema cannot append fictional real capture',()=>{
  assert.equal(csv(mount('north')).trim().split('\n').length,1);assert.throws(()=>load('{"schema":"old"}'),/Open a Transit/);
});
