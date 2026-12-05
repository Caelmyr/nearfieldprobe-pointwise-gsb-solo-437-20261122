import {grid} from './star.mjs';
export function observe(pixels){
  const out={flux:0,x:0,y:0};
  pixels.forEach((count,i)=>{
    out.flux+=count;out.x+=count*grid[i].x;out.y+=count*grid[i].y;
  });
  return out;
}
export function centroid(pixels){const {flux,x,y}=observe(pixels);return flux?{x:x/flux,y:y/flux}:null;}
