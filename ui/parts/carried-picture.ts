import {motionReduced} from './base.ts';

// A video that goes on from one page to the next: its picture stays where it was while the pages change, and then moves
// to its place on the new page. With "Reduce motion" on only the watched time goes along.
let carried:{picture?:HTMLCanvasElement;time:number;late:number}|undefined;

export function dropCarried(){
  clearTimeout(carried?.late);carried?.picture?.remove();carried=undefined;
}
export function carryPicture(video:HTMLVideoElement|null){
  dropCarried();
  if(!video?.videoWidth)return;
  carried={time:video.currentTime,late:window.setTimeout(dropCarried,12000)};
  if(motionReduced())return;
  const at=video.getBoundingClientRect(),picture=document.createElement('canvas');
  const fit=Math.min(at.width/video.videoWidth,at.height/video.videoHeight),width=video.videoWidth*fit,height=video.videoHeight*fit;
  picture.width=video.videoWidth;picture.height=video.videoHeight;
  picture.getContext('2d')?.drawImage(video,0,0);
  Object.assign(picture.style,{position:'fixed',left:at.left+(at.width-width)/2+'px',top:at.top+(at.height-height)/2+'px',width:width+'px',height:height+'px',
    pointerEvents:'none',borderRadius:'var(--radius-8)',zIndex:'var(--layer-carried)',viewTransitionName:'awiw-carried'});
  picture.setAttribute('aria-hidden','true');
  document.body.append(picture);carried.picture=picture;
}
/** Sets the carried picture down on `place`; says how far the video had been watched, or nothing when none was carried. */
export function landPicture(place:Element,duration:number){
  if(!carried)return;
  const {picture,time}=carried,to=place.getBoundingClientRect();
  if(!picture||!to.width){dropCarried();return time}
  const from=picture.getBoundingClientRect();
  const mine=carried,done=()=>{if(carried===mine)dropCarried()};
  picture.animate([{transformOrigin:'0 0',transform:'none'},{transformOrigin:'0 0',offset:.86,opacity:1,
    transform:`translate(${to.left-from.left}px,${to.top-from.top}px) scale(${to.width/from.width},${to.height/from.height})`},
  {transformOrigin:'0 0',opacity:0,transform:`translate(${to.left-from.left}px,${to.top-from.top}px) scale(${to.width/from.width},${to.height/from.height})`}],
  {duration,easing:'cubic-bezier(.2,.85,.2,1)',fill:'forwards'}).finished.then(done,done);
  return time;
}
