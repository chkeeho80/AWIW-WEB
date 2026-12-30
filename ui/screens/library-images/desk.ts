import {Camera, H, clamp, ease, type Arrangement, type Picture, type View, type Box} from './camera.ts';
import {Tiles} from './tiles.ts';
import type {ImageTable} from '../../data/library-table.ts';

export class Desk {
  readonly camera:Camera;
  readonly tiles:Tiles;
  readonly canvas:HTMLCanvasElement;
  private readonly observer:ResizeObserver;
  private readonly life=new AbortController();
  private frame=0;
  private settle=0;
  private shifting?:number;
  private flight?:{start:number; duration:number; step:(t:number)=>void; done?:()=>void};
  private drag?:{x:number;y:number;cx:number;cy:number;moved:boolean;area:boolean};
  private open:(unit:Picture)=>void;
  private wall:()=>void;
  onPick?:(units:Picture[],single:boolean)=>void;
  picking=false;
  onResize?:()=>void;
  onBack?:(fly:boolean)=>void;
  /** The opened picture is pressed. */
  onLarge?:()=>void;

  constructor(canvas:HTMLCanvasElement, data:ImageTable, open:(unit:Picture)=>void, wall:()=>void){
    this.open=open;
    this.wall=wall;
    this.canvas=canvas;
    const root=canvas.parentElement!;
    const c=this.camera=new Camera(data);
    c.width=root.clientWidth;
    c.height=root.clientHeight;
    c.layout('time');
    c.view=c.near();
    this.tiles=new Tiles(canvas,c,this.schedule);
    this.observer=new ResizeObserver(()=>{
      if(!root.clientWidth||!root.clientHeight)return;
      c.width=root.clientWidth;
      c.height=root.clientHeight;
      this.tiles.resize();
      this.onResize?.();
    });
    this.observer.observe(root);
    const {signal}=this.life;
    canvas.addEventListener('wheel',this.wheel,{signal,passive:false});
    canvas.addEventListener('pointerdown',this.press,{signal});
    canvas.addEventListener('pointermove',this.move,{signal});
    canvas.addEventListener('pointerup',this.release,{signal});
    canvas.addEventListener('pointercancel',()=>{this.drag=undefined;this.tiles.area=undefined;this.schedule();canvas.style.cursor='';},{signal});
    canvas.addEventListener('pointerleave',()=>{this.tiles.hover=undefined;this.schedule();},{signal});
    this.schedule();
  }

  get moving(){return !!(this.drag||this.flight||this.shifting!==undefined);}

  dispose(){
    this.life.abort();
    this.tiles.dispose();
    this.observer.disconnect();
    window.clearTimeout(this.settle);
    cancelAnimationFrame(this.frame);
  }

  schedule=()=>{
    if(!this.frame&&!this.life.signal.aborted)this.frame=requestAnimationFrame(this.draw);
  };

  private draw=(now:number)=>{
    this.frame=0;
    const f=this.flight;
    if(f){
      const t=clamp((now-f.start)/f.duration,0,1);
      f.step(t);
      if(t===1){this.flight=undefined; f.done?.();}
    }
    const t=this.shifting===undefined?1:clamp((now-this.shifting)/950,0,1);
    if(t===1)this.shifting=undefined;
    this.tiles.draw(ease(t),!!this.flight);
    if(this.flight||t<1)this.schedule();
  };

  fly(to:View, duration=900, arc=true, done?:()=>void){
    this.flight={start:performance.now(),duration,step:this.camera.flight(to,arc),done};
    this.schedule();
  }

  arrange(by:Arrangement, box?:Box){
    this.camera.layout(by);
    this.tiles.hover=undefined;
    this.shifting=performance.now();
    this.tiles.invalidate();
    this.fly(this.camera.fit(box),950,false);
  }

  private point(e:MouseEvent){
    const rect=this.canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*this.camera.width/rect.width,y:(e.clientY-rect.top)*this.camera.height/rect.height};
  }

  private wheel=(e:WheelEvent)=>{
    e.preventDefault();
    if(this.shifting!==undefined)return;
    if(this.tiles.focus){if(e.deltaY<=0)return;this.onBack?.(false);}
    this.flight=undefined;
    const c=this.camera,v=c.view;
    if(e.shiftKey)v.x-=e.deltaY||e.deltaX;
    else{
      if(e.deltaY>0&&v.k<=c.fit().k*1.02){this.wall();return;}
      const {x,y}=this.point(e);
      const k=clamp(v.k*Math.exp(-e.deltaY*(e.ctrlKey ? .012 : .0017)),.008,c.height*1.1/H);
      v.x=x-(x-v.x)*k/v.k;
      v.y=y-(y-v.y)*k/v.k;
      v.k=k;
    }
    c.keep();
    this.afterMove();
  };

  private afterMove(){
    this.schedule();
    clearTimeout(this.settle);
    this.settle=window.setTimeout(()=>{
      const c=this.camera;
      if(this.picking||this.drag||this.shifting!==undefined||this.flight||this.tiles.focus||H*c.view.k<=c.height*.6)return;
      const target=c.at(c.width/2,c.height/2);
      if(target?.hit)this.open(target);
    },260);
  }

  private press=(e:PointerEvent)=>{
    if(e.button)return;
    const {x,y}=this.point(e),v=this.camera.view;
    this.drag={x,y,cx:v.x,cy:v.y,moved:false,area:e.shiftKey&&!this.tiles.focus};
    if(this.canvas.hasPointerCapture(e.pointerId)||e.isTrusted)this.canvas.setPointerCapture(e.pointerId);
  };

  private move=(e:PointerEvent)=>{
    const {x,y}=this.point(e),d=this.drag;
    if(!d){
      const u=this.flight||this.shifting!==undefined?undefined:this.camera.at(x,y);
      if(u!==this.tiles.hover){this.tiles.hover=u;this.canvas.style.cursor=u?u===this.tiles.focus?'zoom-in':'pointer':'';this.schedule();}
      return;
    }
    if(this.tiles.focus)return;
    if(!d.moved&&Math.hypot(x-d.x,y-d.y)<5)return;
    d.moved=true;
    if(d.area){
      this.tiles.area={x:Math.min(x,d.x),y:Math.min(y,d.y),w:Math.abs(x-d.x),h:Math.abs(y-d.y)};
      this.schedule();return;
    }
    this.canvas.style.cursor='grabbing';
    this.flight=undefined;
    this.camera.view.x=d.cx+x-d.x;
    this.camera.view.y=d.cy+y-d.y;
    this.camera.keep();
    this.schedule();
  };

  private release=(e:PointerEvent)=>{
    const d=this.drag;
    this.drag=undefined;
    this.canvas.style.cursor='';
    const area=this.tiles.area;
    this.tiles.area=undefined;
    if(!d||this.shifting!==undefined){this.schedule();return;}
    if(area&&d.area){
      const v=this.camera.view,x=(area.x-v.x)/v.k,y=(area.y-v.y)/v.k;
      this.onPick?.(this.camera.units.filter(p=>p.hit&&p.x<x+area.w/v.k&&p.x+p.w>x&&p.y<y+area.h/v.k&&p.y+H>y),false);
      this.schedule();return;
    }
    if(d.moved){this.afterMove();return;}
    const {x,y}=this.point(e),u=this.camera.at(x,y);
    if(!this.tiles.focus&&(e.ctrlKey||e.metaKey||e.shiftKey||this.picking)){if(u?.hit)this.onPick?.([u],true);return;}
    if(!u&&this.tiles.focus)this.onBack?.(true);
    else if(u&&u===this.tiles.focus)this.onLarge?.();
    else if(u?.hit)this.open(u);
  };
}
