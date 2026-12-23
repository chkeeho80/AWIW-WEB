import {brushMask,displayMask} from '../../../shared/image-edit-mask.js';
import {imageEditorPoint} from '../../../shared/image-edit-draft.js';
type Source={width:number;height:number};
type Point={x:number;y:number};
type Selection={source:Source;tool:string;brushSize:number;maskDataUrl:string;points:(Point&{label:number})[];wholeImage?:boolean};
function fitted(box:Pick<HTMLElement,'clientWidth'|'clientHeight'>,size:Source){
  const scale=Math.min(box.clientWidth/size.width,box.clientHeight/size.height);
  const width=scale*size.width,height=scale*size.height;
  return {left:(box.clientWidth-width)/2,top:(box.clientHeight-height)/2,width,height};
}
export class SelectionMask{
  private last?:Point;
  private read=0;
  private drawn=false;
  private undo:string[]=[];
  private raw=document.createElement('canvas');
  private remember(value:string){
    this.undo.push(value||'');if(this.undo.length>12)this.undo.shift();
  }
  private display(el:HTMLCanvasElement,a:Selection){
    a.wholeImage=displayMask(this.raw,el.getContext('2d')!).wholeImage;
  }
  fill(el:HTMLCanvasElement,a:Selection,all:boolean){
    this.remember(a.maskDataUrl);
    const ctx=this.raw.getContext('2d')!;
    ctx.fillStyle=all?'white':'black';ctx.fillRect(0,0,el.width,el.height);
    this.display(el,a);return all?this.raw.toDataURL():'';
  }
  private snapshot(el:HTMLCanvasElement){
    const ctx=el.getContext('2d')!;
    // Only erasure can leave a previously painted mask entirely black.
    for(let y=0;y<el.height;y+=128){
      const bytes=ctx.getImageData(0,y,el.width,Math.min(128,el.height-y)).data;
      for(let i=0;i<bytes.length;i+=4)if(bytes[i])return el.toDataURL();
    }
    return '';
  }
  async load(el:HTMLCanvasElement,a:Selection){
    const own=++this.read;
    this.last=undefined;this.undo=[];a.wholeImage=false;
    el.width=this.raw.width=a.source.width;el.height=this.raw.height=a.source.height;
    const ctx=this.raw.getContext('2d')!;
    ctx.fillStyle='black';ctx.fillRect(0,0,el.width,el.height);
    if(!a.maskDataUrl)return;
    const image=new Image();image.src=a.maskDataUrl;await image.decode();
    if(own===this.read&&image.width===el.width&&image.height===el.height){ctx.drawImage(image,0,0);this.display(el,a)}
  }
  // The ring follows the pointer at the brush's real size on the picture; null when the pointer is off the picture.
  private ring(e:MouseEvent,a:Selection){
    const el=e.currentTarget as HTMLCanvasElement;
    const outer=el.getBoundingClientRect(),rect=fitted({clientWidth:outer.width,clientHeight:outer.height},a.source);
    const point=imageEditorPoint(e,{...rect,left:outer.left+rect.left,top:outer.top+rect.top},a.source);
    const cursor=el.parentElement!.querySelector<HTMLElement>('.brush')!;
    cursor.hidden=!point||!['paint','erase'].includes(a.tool);
    const scale=el.clientWidth/outer.width;
    cursor.style.left=(e.clientX-outer.left)*scale+'px';
    cursor.style.top=(e.clientY-outer.top)*scale+'px';
    cursor.style.width=a.brushSize*rect.width/a.source.width*scale+'px';
    return point;
  }
  resize(e:WheelEvent,a:Selection){
    if(!['paint','erase'].includes(a.tool)||!e.deltaY)return false;
    e.preventDefault();
    a.brushSize=Math.max(4,Math.min(240,a.brushSize+(e.deltaY<0?6:-6)));
    this.ring(e,a);return true;
  }
  stroke(e:PointerEvent,a:Selection,segment:(points:Selection['points'])=>void,save:(url:string)=>void){
    const el=e.currentTarget as HTMLCanvasElement;
    if(e.type==='pointerup'||e.type==='pointercancel'||e.type==='lostpointercapture'){
      if(this.last&&this.drawn){this.display(el,a);save(a.tool==='erase'?this.snapshot(this.raw):this.raw.toDataURL())}
      this.last=undefined;this.drawn=false;return;
    }

    const point=this.ring(e,a);
    if(!point)return;
    if(e.type==='pointerdown'){
      if(e.button!==0||!e.isPrimary)return;
      if(['include','exclude'].includes(a.tool)){
        segment([...a.points,{...point,label:a.tool==='include'?1:0}]);return;
      }
      el.setPointerCapture(e.pointerId);this.last=point;
      this.remember(a.maskDataUrl);
    }
    if(!this.last||!el.hasPointerCapture(e.pointerId))return;
    brushMask(this.raw.getContext('2d')!,el.getContext('2d')!,a.tool,a.brushSize,point,this.last);
    this.last=point;this.drawn=true;
  }
  async revert(el:HTMLCanvasElement,a:Selection){
    const url=this.undo.pop();if(url===undefined)return;
    const ctx=this.raw.getContext('2d')!;
    if(!url){ctx.fillStyle='black';ctx.fillRect(0,0,el.width,el.height)}
    else{
      const image=new Image();image.src=url;await image.decode();ctx.drawImage(image,0,0);
    }
    this.display(el,a);return url;
  }
}
