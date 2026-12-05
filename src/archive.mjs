import {observe} from './moment.mjs';
import {mount} from './rail.mjs';
import {move,snapshot,startLong} from './shutter.mjs';
const operations={move:(s,a)=>move(s,a.direction),single:snapshot,long:startLong};
export function replay(saved){
  if(!Array.isArray(saved?.actions)||saved.actions.length>500)throw new RangeError('Use an original Transit Ledger shift.');
  const state=saved.actions.reduce((s,a)=>{
    if(!Object.hasOwn(operations,a?.type))throw new RangeError('Unrecognized rail or camera action.');
    return operations[a.type](s,a);
  },mount(saved.lane,saved.initial));
  if(Object.keys(state).length!==Object.keys(saved).length||Object.keys(state).some(k=>JSON.stringify(state[k])!==JSON.stringify(saved[k])))throw new RangeError('Original axis, shutter, or photons differ from replay.');
  return state;
}
export const save=state=>JSON.stringify({schema:'transit-ledger@1',state},null,2)+'\n';
export function load(doc){
  const packet=JSON.parse(doc);if(packet?.schema!=='transit-ledger@1')throw new RangeError('Open a Transit Ledger shift.');return replay(packet.state);
}
export function report(frame){const {number,type,samples}=frame;return {number,type,samples,...observe(frame.pixels)};}
export function csv(state){
  const header='exposure,type,first_x,last_x,y,ticks,flux,moment_x,moment_y';
  return [header,...state.exposures.map(frame=>{
    const {number,type,samples,flux,x,y}=report(frame);
    return [number,type,samples[0].x,samples.at(-1).x,samples[0].y,samples.length,flux,x,y].join(',');
  })].join('\n')+'\n';
}
