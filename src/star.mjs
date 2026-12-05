export const radius=8, side=17;
export const grid=Object.freeze(Array.from({length:side*side},(_,index)=>{
  const x=index%side-radius,y=Math.floor(index/side)-radius;
  const r2=x*x+y*y;
  return Object.freeze({x,y,light:r2<=radius*radius?65-r2:0});
}));
export function expose(x,y){
  return grid.map(cell=>(cell.x-x)**2+(cell.y-y)**2<=4?0:cell.light);
}
