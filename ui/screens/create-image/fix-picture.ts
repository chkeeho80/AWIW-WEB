import type {Place,Source} from '../../data/image-fix.ts';

// The parts of one picture as light: each is a white shape on a small canvas, so a press can be looked up and the part
// under the hand lit without touching the picture itself.
const LONG=720,AMBER='#ffd08a';
type Shape={canvas:HTMLCanvasElement;alpha:Uint8ClampedArray};
const sheet=(w:number,h:number)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const pen=(canvas:HTMLCanvasElement)=>canvas.getContext('2d',{willReadFrequently:true})!;

export class FixPicture{
  readonly width:number;
  readonly height:number;
  readonly source:Source;
  private shapes=new Map<string,Shape>();
  private last?:{x:number;y:number};
  brush:number;
  constructor(source:Source){
    const scale=Math.min(1,LONG/Math.max(source.width,source.height));
    this.source=source;this.width=Math.max(1,Math.round(source.width*scale));this.height=Math.max(1,Math.round(source.height*scale));
    this.brush=Math.round(Math.min(this.width,this.height)*.09);
  }
  /** From the smallest to the largest, as the server gives them: where two could be meant, the smaller one is. */
  get names(){return [...this.shapes.keys()].filter(name=>name!=='mark'&&name!=='paint')}
  has(name:string){return this.shapes.has(name)}
  async add(name:string,url:string,signal:AbortSignal){
    const image=new Image();image.src=url;await image.decode();signal.throwIfAborted();
    const canvas=sheet(this.width,this.height),p=pen(canvas);
    p.drawImage(image,0,0,this.width,this.height);
    const data=p.getImageData(0,0,this.width,this.height),{data:v}=data,alpha=new Uint8ClampedArray(v.length/4);
    for(let i=0;i<alpha.length;i++){alpha[i]=v[i*4+3]=v[i*4];v[i*4]=v[i*4+1]=v[i*4+2]=255}
    p.putImageData(data,0,0);this.shapes.set(name,{canvas,alpha});
  }
  addAll(places:Place[],signal:AbortSignal){return Promise.all(places.map(({name,mask})=>this.add(name,mask.url,signal))).then(()=>{
    // Loading ends in any order; the order of meaning is the server's.
    const shapes=new Map(places.map(({name})=>[name,this.shapes.get(name)!]));
    for(const own of ['mark','paint'])if(this.shapes.has(own))shapes.set(own,this.shapes.get(own)!);
    this.shapes=shapes;
  })}
  /** The part at a place in the picture, given from 0 to 1. */
  at(x:number,y:number){
    if(x<0||y<0||x>=1||y>=1)return '';
    const i=Math.floor(y*this.height)*this.width+Math.floor(x*this.width);
    return this.names.find(name=>this.shapes.get(name)!.alpha[i]>120)||'';
  }
  /** Everything but one part goes dark, and light runs along its edge. */
  light(canvas:HTMLCanvasElement,name:string,dark:number){
    const shape=this.shapes.get(name);
    if(!shape){delete canvas.dataset.on;return}
    canvas.width=this.width;canvas.height=this.height;
    const p=canvas.getContext('2d')!,edge=sheet(this.width,this.height),e=edge.getContext('2d')!;
    p.fillStyle=`rgb(6 6 9/${dark})`;p.fillRect(0,0,this.width,this.height);
    e.drawImage(shape.canvas,0,0);e.globalCompositeOperation='source-in';e.fillStyle=AMBER;e.fillRect(0,0,this.width,this.height);
    p.filter='blur(6px)';p.globalAlpha=.75;p.drawImage(edge,0,0);p.filter='blur(1.2px)';p.globalAlpha=1;
    for(const [x,y] of [[1.4,0],[-1.4,0],[0,1.4],[0,-1.4]])p.drawImage(edge,x,y);
    p.filter='none';p.globalCompositeOperation='destination-out';p.drawImage(shape.canvas,0,0);
    canvas.dataset.on='';
  }
  /** The part as a CSS mask, for the light that runs over it while it is being changed. */
  shape(name:string){const shape=this.shapes.get(name);return shape?`url(${shape.canvas.toDataURL()})`:''}

  // Painting by hand.
  dab(x:number,y:number,moving:boolean){
    let shape=this.shapes.get('paint');
    if(!shape){shape={canvas:sheet(this.width,this.height),alpha:new Uint8ClampedArray()};this.shapes.set('paint',shape)}
    const p=pen(shape.canvas),to={x:x*this.width,y:y*this.height},from=moving&&this.last||to;
    p.strokeStyle='#fff';p.lineCap='round';p.lineWidth=this.brush*2;p.beginPath();p.moveTo(from.x,from.y);p.lineTo(to.x+.1,to.y);p.stroke();this.last=to;
  }
  lift(){this.last=undefined}
  wipe(name:string){this.shapes.delete(name);this.last=undefined}
  resize(step:number){this.brush=Math.max(6,Math.min(this.height*.3,this.brush*(step<0?1.14:.88)))}
  /** What was painted, white on black in the size of the picture. */
  painted(){
    const shape=this.shapes.get('paint');if(!shape)return '';
    const full=sheet(this.source.width,this.source.height),p=full.getContext('2d')!;
    p.fillStyle='#000';p.fillRect(0,0,full.width,full.height);p.drawImage(shape.canvas,0,0,full.width,full.height);
    return full.toDataURL('image/png');
  }
}
