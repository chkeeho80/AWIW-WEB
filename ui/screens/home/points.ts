import {waveformLines} from '../../../shared/gallery-audio-waveforms.js';

/** Where the galaxy's particles come from and where they land: x, y and the colour there. */
export type Point=readonly [x:number,y:number,colour:string];
type Box={x:number;y:number;w:number;h:number};
const COUNT=2400;

function pixels(w:number,h:number,paint:(g:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(w);canvas.height=Math.ceil(h);
  const g=canvas.getContext('2d',{willReadFrequently:true})!;
  paint(g);
  return {data:g.getImageData(0,0,canvas.width,canvas.height).data,w:canvas.width,h:canvas.height};
}
/** The strokes of a sentence written in the middle of x, y. */
export function textPoints(text:string,x:number,y:number,font:string,width:number,height:number){
  const {data,w,h}=pixels(width,height,g=>{g.font=font;g.textAlign='center';g.textBaseline='middle';g.fillText(text,x,y);});
  const points:[number,number][]=[];
  for(let py=0;py<h;py+=3)for(let px=0;px<w;px+=3)if(data[(py*w+px)*4+3]!>140)points.push([px,py]);
  return points.length?points:[[width/2,height/2] as [number,number]];
}
/** A picture (or a video's first frame) as evenly spaced dots in its own colours. */
export function imagePoints(image:CanvasImageSource,box:Box):Point[]{
  const step=Math.max(3,Math.round(Math.sqrt(box.w*box.h/COUNT)));
  const {data,w,h}=pixels(box.w,box.h,g=>g.drawImage(image,0,0,box.w,box.h));
  const points:Point[]=[];
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
    const i=(y*w+x)*4;
    points.push([box.x+x,box.y+y,`rgb(${data[i]},${data[i+1]},${data[i+2]})`]);
  }
  return points;
}
/** Dots spread evenly along the lines of a sound, most of them on the bright line, so the lines read as lines. */
export function soundPoints(peaks:number[],box:Box,colour:string):Point[]{
  const share=[.56,.26,.18];
  return waveformLines(peaks,box.w,box.h,.9,24).flatMap(({points},n)=>{
    const line=points as [number,number][],lengths=[0];
    for(let i=1;i<line.length;i++)lengths.push(lengths[i-1]!+Math.hypot(line[i]![0]-line[i-1]![0],line[i]![1]-line[i-1]![1]));
    const total=lengths.at(-1)!,count=Math.round(COUNT*share[n]!);
    let j=1;
    return Array.from({length:count},(_,k):Point=>{
      const at=k/(count-1)*total;
      while(j<line.length-1&&lengths[j]!<at)j++;
      const [ax,ay]=line[j-1]!,[bx,by]=line[j]!,f=(at-lengths[j-1]!)/(lengths[j]!-lengths[j-1]!||1);
      return [box.x+ax+(bx-ax)*f,box.y+ay+(by-ay)*f,colour];
    });
  });
}
