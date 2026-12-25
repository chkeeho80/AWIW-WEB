// The ratios of a blend as cells: every way to share ten parts between two models is one cell of a line, among three one of a
// triangle. They bloom out of a small mark on the page and go back into it. They swell under the hand like glass over them, and light
// runs from the cell to the models, as thick as their shares. A cell not drawn yet is only the light of its models.
import {blendCells,BLEND_PARTS,cellKey} from '../../../shared/model-blend.js';
import {motionReduced} from '../base.ts';
import {zoomOf} from '../side-menu.ts';

type Point={x:number;y:number};
type Cell={shares:number[];key:string;three:number[];out:number;at:number};
type Look={
  /** The address of a cell's picture, or nothing while it is not drawn. */
  picture(key:string):string|undefined;
  /** Where the cells come from and go back to. */
  mark():Element|null;
};
const TEXT=66,SHOWN=320,CORNERS=[[BLEND_PARTS,0,0],[0,BLEND_PARTS,0],[0,0,BLEND_PARTS]];
/** Small copies: sixty-six whole pictures would be drawn down again in every frame. */
const copies=new Map<string,ImageBitmap|null>();
function small(url:string,ready:()=>void){
  const had=copies.get(url);
  if(had!==undefined)return had;
  copies.set(url,null);
  const image=new Image();
  image.onload=()=>void createImageBitmap(image,{resizeHeight:SHOWN,resizeQuality:'medium'}).then(copy=>{copies.set(url,copy);ready()},()=>copies.delete(url));
  image.onerror=()=>copies.delete(url);
  image.src=url;
  if(copies.size>264){const [old,copy]=copies.entries().next().value!;copy?.close();copies.delete(old)}
  return null;
}
const channels=(colour:string)=>[1,3,5].map(at=>parseInt(colour.trim().slice(at,at+2),16));
const ease=(at:number)=>1-(1-at)**3;

export class BlendField{
  near:number[]|null=null;
  held:number[]|null=null;
  /** Where the pointer is: the glass goes with it, so that what swells is what lies under it. */
  hand:Point|null=null;
  private look:Look;
  private canvas?:HTMLCanvasElement;
  private field?:HTMLElement;
  private cells:Cell[]=[];
  private count=0;
  private drawn:{shares:number[];x:number;y:number;radius:number}[]=[];
  private glass={x:0,y:0,power:0};
  private since=new Map<string,number>();
  private tones:number[][]=[];
  private frame=0;
  private last=0;
  private place={left:0,top:0,wide:0,high:0};
  private size=new ResizeObserver(()=>this.wake());
  constructor(look:Look){this.look=look}
  /** After each drawing of the screen: the canvas over the whole page, and the field in it while the cells are out. */
  stand(canvas:HTMLCanvasElement|null,field:HTMLElement|null,count:number){
    if(canvas&&canvas!==this.canvas){this.canvas=canvas;this.tones=[]}
    if(field!==(this.field??null)){this.size.disconnect();this.field=field??undefined;if(field){this.size.observe(field);this.size.observe(canvas!)}}
    if(count!==this.count){
      const now=performance.now(),known=new Map(this.cells.map(cell=>[cell.three.join(),cell]));
      const next=count<2?[]:blendCells(count).map(shares=>{
        const three=[...shares,0].slice(0,3),had=known.get(three.join()),step=(BLEND_PARTS-Math.max(...three))*95+(three.every(share=>share%2===0)?0:260);
        known.delete(three.join());
        return {shares,key:cellKey(shares),three,out:had?.out??0,at:had?.at??now+120+step};
      });
      // The ones no longer asked for go back into the mark, and are gone then.
      this.cells=[...next,...[...known.values()].filter(cell=>cell.out>0).map(cell=>({...cell,at:Infinity}))];
      this.count=count;
    }
    this.wake();
  }
  stop(){cancelAnimationFrame(this.frame);this.frame=0;this.size.disconnect()}
  wake=()=>{if(this.canvas)this.frame||=requestAnimationFrame(this.tick)};

  private geometry(){
    const {left,top,wide,high}=this.place,gap=Math.min(wide/11.1,(high-2*TEXT)/(BLEND_PARTS*.866+2.9),74);
    return {gap,middle:left+wide/2,from:top+(high-BLEND_PARTS*gap*.866)/2};
  }
  private home=(three:number[],{gap,middle,from}:ReturnType<BlendField['geometry']>):[number,number]=>[middle+(three[2]-three[1])*gap/2,from+(BLEND_PARTS-three[0])*gap*.866];
  /** A place on the page, in the canvas's own pixels: the app draws itself enlarged in large windows. */
  private inside(x:number,y:number):Point{const box=this.canvas!.getBoundingClientRect(),zoom=zoomOf(this.canvas!);return {x:(x-box.left)/zoom,y:(y-box.top)/zoom}}
  /** The cell under the pointer. While one is held the glass rests on it and the others stand aside: then it is what is seen there.
   *  Otherwise the glass comes to the hand itself, and the cell whose own place is nearest is the one it will show. */
  at(event:MouseEvent){
    const {x,y}=this.inside(event.clientX,event.clientY);
    this.hand={x,y};
    if(this.held)return this.drawn.find(cell=>Math.hypot(cell.x-x,cell.y-y)<cell.radius*.95)?.shares??null;
    const g=this.geometry();let found:number[]|null=null,least=g.gap*.66;
    for(const {shares,three,at} of this.cells){if(at===Infinity)continue;const [cx,cy]=this.home(three,g),far=Math.hypot(cx-x,cy-y);if(far<least){least=far;found=shares}}
    return found;
  }
  private tick=(time:number)=>{
    this.frame=0;
    const past=Math.min(.05,(time-this.last)/1000||.016);this.last=time;
    if(this.draw(time,past))this.wake();else this.last=0;
  };
  private draw(now:number,past:number){
    const {canvas,field,glass}=this,still=motionReduced();
    if(!canvas?.isConnected)return false;
    if(!this.cells.length){canvas.width=canvas.height=0;this.drawn=[];glass.power=0;return false}
    const wide=canvas.clientWidth,high=canvas.clientHeight,fine=Math.min(2,devicePixelRatio*zoomOf(canvas)),pen=canvas.getContext('2d')!;
    if(!wide||!high)return false;
    if(field){const box=field.getBoundingClientRect(),zoom=zoomOf(canvas),{x,y}=this.inside(box.left,box.top);this.place={left:x,top:y,wide:box.width/zoom,high:box.height/zoom}}
    if(!this.tones.length){const style=getComputedStyle(canvas);this.tones=['first','second','third'].map(name=>channels(style.getPropertyValue('--blend-'+name)))}
    if(canvas.width!==Math.round(wide*fine)||canvas.height!==Math.round(high*fine)){canvas.width=Math.round(wide*fine);canvas.height=Math.round(high*fine)}
    pen.setTransform(fine,0,0,fine,0,0);pen.clearRect(0,0,wide,high);
    const g=this.geometry(),{gap}=g,cell=this.held??this.near,three=cell&&[...cell,0].slice(0,3),aim=three&&(!this.held&&this.hand?[this.hand.x,this.hand.y]:this.home(three,g));
    const share=still?1:1-Math.exp(-past*11),mark=this.look.mark()?.getBoundingClientRect(),from=mark?this.inside(mark.left+mark.width/2,mark.top+mark.height/2):{x:wide/2,y:high};
    let moving=Math.abs((aim?1:0)-glass.power)>.002;
    glass.power+=((aim?1:0)-glass.power)*share;
    if(aim){
      if(glass.power<.06||!glass.x)[glass.x,glass.y]=aim;
      moving||=Math.hypot(aim[0]-glass.x,aim[1]-glass.y)>.2;
      glass.x+=(aim[0]-glass.x)*share;glass.y+=(aim[1]-glass.y)*share;
    }
    const rows=[];
    for(const one of this.cells){
      one.out=one.at===Infinity?still?0:Math.max(0,one.out-past/.42):still?1:now>one.at?Math.min(1,one.out+past/.62):one.out;
      if(one.out<1)moving=true;
      if(!one.out)continue;
      const [x,y]=this.home(one.three,g),dx=x-glass.x,dy=y-glass.y,far=Math.hypot(dx,dy)||1,q=far/gap,near=Math.exp(-q*q/2.6)*glass.power,push=.8*gap*glass.power*q*Math.exp(-q*q/9);
      const come=ease(one.out),arc=Math.sin(Math.PI*come)*-42,X=x+dx/far*push,Y=y+dy/far*push;
      rows.push({one,near,x:from.x+(X-from.x)*come+arc*.5,y:from.y+(Y-from.y)*come+arc,radius:gap/Math.sqrt(3)*.95*(1+1.25*near)*(.15+.85*come)});
    }
    this.cells=this.cells.filter(one=>one.at!==Infinity||one.out>0);
    rows.sort((a,b)=>a.near-b.near);
    this.drawn=rows.map(({one,x,y,radius})=>({shares:one.shares,x,y,radius})).reverse();
    const own=cell&&cellKey(cell),near=this.near&&cellKey(this.near);
    for(const {one,near:swell,x,y,radius} of rows){
      const mine=one.key===own,said=mine||one.key===near,url=this.look.picture(one.key),image=url?small(url,this.wake):null;
      if(mine)this.beams(pen,one.three,g,x,y);
      if(image&&!this.since.has(url!))this.since.set(url!,now);
      const come=image?still?1:Math.min(1,(now-this.since.get(url!)!)/450):0,shown=Math.min(1,one.out*1.4);
      if(image&&come<1)moving=true;
      // What lies under the cell is taken away first: swollen cells overlap, and both pictures and light let it show through.
      this.hexagon(pen,x,y,radius);pen.globalCompositeOperation='destination-out';pen.fillStyle='black';pen.fill();pen.globalCompositeOperation='source-over';
      if(come<1){
        const light=(said?.6:(.2+.3*swell)*(this.held?.55:1))*shown;
        pen.fillStyle=`rgb(${[0,1,2].map(at=>Math.round(one.three.reduce((sum,part,model)=>sum+part/BLEND_PARTS*this.tones[model][at],0))).join(' ')} / ${light})`;
        pen.fill();
      }
      if(image&&come){
        pen.save();pen.clip();
        pen.globalAlpha=ease(come)*shown*(said?1:this.held?.42:this.near?.55+.45*swell:1);
        const scale=Math.max(radius*2.6/image.height,radius*1.9/image.width),w=image.width*scale,h=image.height*scale;
        pen.drawImage(image,x-w/2,y-h*.45,w,h);pen.restore();
      }
    }
    if(field)this.words(field,g);
    return moving||this.cells.length>0&&!field;
  }
  /** The names and shares stand at the corners of what is out. */
  private words(field:HTMLElement,g:ReturnType<BlendField['geometry']>){
    [...field.querySelectorAll<HTMLElement>('.corner')].forEach((word,i)=>{
      const [x,y]=this.home(CORNERS[i],g),{left,top,wide}=this.place,w=word.offsetWidth;
      word.style.transform=`translate(${Math.max(-8,Math.min(wide-w+8,x-left-w/2))}px,${y-top+(i?g.gap*1.05:-g.gap*1.05-word.offsetHeight)}px)`;
    });
  }
  private hexagon(pen:CanvasRenderingContext2D,x:number,y:number,radius:number){
    pen.beginPath();
    for(let side=0;side<6;side++){const turn=Math.PI/3*side+Math.PI/6;pen.lineTo(x+radius*Math.cos(turn),y+radius*Math.sin(turn))}
    pen.closePath();
  }
  private beams(pen:CanvasRenderingContext2D,three:number[],g:ReturnType<BlendField['geometry']>,fromX:number,fromY:number){
    if(this.glass.power<.02)return;
    pen.save();pen.lineCap='round';pen.shadowBlur=18;pen.globalAlpha=this.glass.power*.9;
    CORNERS.forEach((corner,model)=>{
      if(!three[model])return;
      const [x,y]=this.home(corner,g);
      pen.strokeStyle=pen.shadowColor=`rgb(${this.tones[model].join(' ')})`;pen.lineWidth=1+three[model]*(this.count>2?.8:.25);
      pen.beginPath();pen.moveTo(fromX,fromY);pen.lineTo(x,y);pen.stroke();
    });
    pen.restore();
  }
}

/** The next cell in the direction of an arrow key, or null at the edge. A line of two models runs up and down. */
export function stepCell(from:number[],key:string):number[]|null{
  const two=from.length===2,up=two?[1,-1]:from[1]?[1,-1,0]:[1,0,-1],down=two?[-1,1]:from[1]>from[2]?[-1,0,1]:[-1,1,0];
  const by=({ArrowUp:up,ArrowDown:down,ArrowLeft:two?down:[0,1,-1],ArrowRight:two?up:[0,-1,1]} as Record<string,number[]>)[key],to=by&&from.map((part,at)=>part+by[at]);
  return to?.every(part=>part>=0)?to:null;
}
