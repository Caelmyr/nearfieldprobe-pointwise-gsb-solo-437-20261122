import {bound,lanes,verifyStep} from './rail.mjs';
import {expose,grid} from './star.mjs';
const maxRecords=50;
const log=(state,act,values)=>({...state,...values,actions:[...state.actions,act]});
function sample(state,x){return {x,y:lanes[state.lane]};}
function image(samples){
  const split=samples.map(({x,y})=>expose(x,y));
  return grid.map((_,index)=>split.reduce((light,pixels)=>light+pixels[index],0));
}
function commit(state,type,samples){
  return [...state.exposures,{number:state.exposures.length+1,type,samples,pixels:image(samples)}];
}
function canPhotograph(state){
  if(state.shutter)throw new RangeError('Finish the open shutter first.');
  if(state.exposures.length===maxRecords)throw new RangeError('This shift has 50 captured exposures.');
}
export function snapshot(state){
  canPhotograph(state);
  return log(state,{type:'single'},{exposures:commit(state,'single',[sample(state,state.x)])});
}
export function startLong(state){
  canPhotograph(state);
  if(state.x>bound-2)throw new RangeError('The shutter needs room for two further physical ticks.');
  return log(state,{type:'long'},{shutter:[sample(state,state.x)]});
}
export function move(state,direction){
  const x=verifyStep(state,direction);
  if(!state.shutter)return log(state,{type:'move',direction},{x});
  const samples=[...state.shutter,sample(state,x)];
  if(samples.length===3)return log(state,{type:'move',direction},{x,shutter:null,exposures:commit(state,'long',samples)});
  return log(state,{type:'move',direction},{x,shutter:samples});
}
export function live(state){const samples=[sample(state,state.x)];return {number:0,type:'preview',samples,pixels:image(samples)};}
