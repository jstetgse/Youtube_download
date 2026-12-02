import { writeFileSync } from 'node:fs';
const size = 256;
const bitmap = Buffer.alloc(40 + size * size * 4 + size * (size / 8));
bitmap.writeUInt32LE(40);
bitmap.writeInt32LE(size, 4);
bitmap.writeInt32LE(size * 2, 8);
bitmap.writeUInt16LE(1, 12);
bitmap.writeUInt16LE(32, 14);
const points = [[24,66],[44,66],[55,42],[72,86],[85,55],[94,66],[104,66]];
function distance(x,y,[ax,ay],[bx,by]){
  const dx=bx-ax,dy=by-ay;
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
  return Math.hypot(x-ax-t*dx,y-ay-t*dy);
}
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const offset=40+((size-1-y)*size+x)*4;
  const corner=Math.hypot(Math.max(0,Math.abs(x/2-63.5)-43),Math.max(0,Math.abs(y/2-63.5)-43));
  if(corner>20) continue;
  const stripe=points.slice(1).some((p,i)=>distance(x/2,y/2,points[i],p)<3.6);
  bitmap.set(stripe?[255,255,255,255]:[91,107,14,255],offset);
}
const header=Buffer.alloc(22);header.writeUInt16LE(1,2);header.writeUInt16LE(1,4);
header.writeUInt16LE(1,10);header.writeUInt16LE(32,12);
header.writeUInt32LE(bitmap.length,14);header.writeUInt32LE(22,18);
writeFileSync('assets/icon.ico',Buffer.concat([header,bitmap]));
