export const bound=10;
export const lanes=Object.freeze({north:-2,south:2});
export function mount(lane,x=-10){
  if(!Object.hasOwn(lanes,lane)||!Number.isInteger(x)||x<-bound||x>bound)throw new RangeError('Select a track and an intact tick from −10 to 10.');
  return {lane,x,initial:x,actions:[],exposures:[],shutter:null};
}
export function verifyStep(state,dir){
  if((dir!==1&&dir!==-1)||state.x+dir<-bound||state.x+dir>bound)throw new RangeError('Choose an adjacent tick within the original rail.');
  if(state.shutter&&dir!==1)throw new RangeError('The long shutter only advances to the right.');
  return state.x+dir;
}
