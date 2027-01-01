import {koEn as L} from '../../../shared/i18n.js';
import {sheetURL, type ImageTable} from '../../data/library-table.ts';
import {readBitmap} from '../../data/library-media.ts';
import {Camera, clamp, H, GAP, ROW_GAP, ISLAND_GAP, type Picture} from './camera.ts';
import {countText as number} from '../../parts/library/title.ts';

type Want = {index:number; full:boolean; d:number};
type Tile = {bitmap:ImageBitmap; full:boolean; used:number};
const CELL=16, budget=56e6;

function palette(canvas:HTMLCanvasElement){
  const css=getComputedStyle(canvas);
  const token=(name:string)=>css.getPropertyValue(name).trim();
  return {lime:token('--color-library-accent'),dark:token('--color-table-dark'),hover:token('--color-table-hover'),back:token('--color-table-tile-back'),
    selected:token('--color-table-selected'),badge:token('--color-table-badge'),year:token('--color-table-year'),group:token('--color-table-group'),family:token('--font-family-table-group')};
}

/** A table generation owns its sheets and bitmaps. Retiring it invalidates every pending decode. */
export class Tiles {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ink: ReturnType<typeof palette>;
  private readonly camera: Camera;
  private readonly schedule: () => void;
  private readonly stop=new AbortController();
  private readonly thumbs=new Map<number,Tile>();
  private readonly pending=new Set<number>();
  private readonly failed=new Map<number,number>();
  private wanted:Want[]=[];
  private pixels=0;
  private frame=0;
  private sheets:HTMLImageElement[]=[];
  private sheetVersion?:ImageTable['tiles']['version'];
  private snap?:HTMLCanvasElement;
  private dpr=1;
  hover?:Picture;
  selected=new Set<number>();
  area?:{x:number;y:number;w:number;h:number};
  focus?:Picture;
  searching=false;

  constructor(canvas:HTMLCanvasElement, camera:Camera, schedule:()=>void){
    this.camera=camera;
    this.ctx=canvas.getContext('2d')!;
    this.ink=palette(canvas);
    this.schedule=schedule;
    this.resize();
    this.loadSheets(camera.data.tiles.version);
  }
  resize(){
    const {canvas}=this.ctx, {width,height}=this.camera;
    this.dpr=Math.min(2,window.devicePixelRatio||1)*(canvas.parentElement!.getBoundingClientRect().width/width);
    canvas.width=Math.round(width*this.dpr);
    canvas.height=Math.round(height*this.dpr);
    this.invalidate();
  }
  invalidate(){ this.snap=undefined; this.schedule(); }
  reuse(previous:Tiles,index:Map<string,number>){
    for(const [i,tile] of previous.thumbs){
      const next=index.get(previous.camera.data.ids[i]);
      if(next===undefined)continue;
      this.thumbs.set(next,{...tile,used:0});
      this.pixels+=tile.bitmap.width*tile.bitmap.height;
      previous.thumbs.delete(i);
    }
  }

  dispose(){
    this.stop.abort();
    this.sheets=[];
    this.wanted=[];
    this.snap=undefined;
    for(const entry of this.thumbs.values())entry.bitmap.close();
    this.thumbs.clear();
  }
  loadSheets(version:ImageTable['tiles']['version']){
    if(version===this.sheetVersion)return;
    this.sheetVersion=version;
    const {data}=this.camera;
    for(let page=0;page<data.sheets;page++){
      const img=new Image();
      img.decoding='async';
      img.onload=()=>{
        if(this.stop.signal.aborted||version!==this.sheetVersion)return;
        this.sheets[page]=img;
        this.invalidate();
      };
      img.src=sheetURL(data.key,page,version);
    }
  }
  private release(key:number){
    const tile=this.thumbs.get(key);
    if(!tile)return;
    this.pixels-=tile.bitmap.width*tile.bitmap.height;
    tile.bitmap.close();
    this.thumbs.delete(key);
  }
  private pump(){
    while(this.pending.size<6 && this.wanted.length){
      const {index,full}=this.wanted.shift()!, have=this.thumbs.get(index);
      if(this.pending.has(index)||(have&&(have.full||!full))||(this.failed.get(index)||0)>performance.now()) continue;
      this.pending.add(index);
      const {signal}=this.stop;
      readBitmap(this.camera.data.ids[index],full,signal).then(bitmap=>{
        if(signal.aborted){ bitmap.close();return; }
        this.release(index);
        this.thumbs.set(index,{bitmap,full,used:this.frame});
        this.pixels+=bitmap.width*bitmap.height;
        if(this.pixels>budget)for(const [i,t] of [...this.thumbs].sort((a,b)=>a[1].used-b[1].used)){
          if(this.pixels<=budget*.8||t.used>=this.frame-2)break;
          this.release(i);
        }
        this.schedule();
      }).catch(()=>{if(!signal.aborted)this.failed.set(index,performance.now()+6000);})
        .finally(()=>{ this.pending.delete(index); if(!signal.aborted)this.pump(); });
    }
  }

  private sheet(ctx:CanvasRenderingContext2D,i:number,x:number,y:number,w:number,h:number){
    const n=this.camera.data.sheetCells, sheet=this.sheets[Math.floor(i/(n*n))];
    if (sheet)ctx.drawImage(sheet,i%n*CELL+.5,Math.floor(i/n)%n*CELL+.5,CELL-1,CELL-1,x,y,w,h);
    else {ctx.fillStyle=this.ink.back;ctx.fillRect(x,y,w,h);}
  }

  // Rebuild only when the layout, matches or sheet version changes.
  private overview(scale:number) {
    if(this.snap)return this.snap;
    const {world,units}=this.camera;
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(world.w*scale));
    canvas.height=Math.max(1,Math.ceil(world.h*scale));
    const ctx=canvas.getContext('2d')!;
    for(const u of units){
      if(u.gone)continue;
      ctx.globalAlpha=this.searching&&!u.hit ? .06 : 1;
      this.sheet(ctx,u.i,u.x*scale,u.y*scale,u.w*scale,H*scale);
    }
    return this.snap=canvas;
  }

  private framePicture(u:Picture,a:number,want:Want[]){
    if(u.gone)return;
    const ctx=this.ctx, {view:v,width,height,favorites}=this.camera;
    const x=(u.px+(u.x-u.px)*a)*v.k+v.x, y=(u.py+(u.y-u.py)*a)*v.k+v.y,w=u.w*v.k,h=H*v.k;
    if(x>width||y>height||x+w<0||y+h<0)return;
    const active=u===this.focus, entry=h>=26?this.thumbs.get(u.i):undefined;
    ctx.globalAlpha=this.focus?(active?1:.09):this.searching&&!u.hit ? .06 : 1;
    if(h>56){ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(8,h*.045));ctx.clip();}
    if(entry){
      entry.used=this.frame;
      const b=entry.bitmap,cw=Math.min(b.width,b.height*w/h),ch=Math.min(b.height,b.width*h/w);
      ctx.drawImage(b,(b.width-cw)/2,(b.height-ch)/2,cw,ch,x,y,w,h);
    }else this.sheet(ctx,u.i,x,y,w,h);
    if(h>56)ctx.restore();
    const full=h*this.dpr>190;
    if(h>=26&&ctx.globalAlpha>.5&&(!entry||(full&&!entry.full)))want.push({index:u.i,full,d:Math.abs(x+w/2-width/2)+Math.abs(y+h/2-height/2)});
    if(h>40&&favorites.has(u.i)&&!active){ctx.fillStyle=this.ink.lime;ctx.beginPath();ctx.arc(x+10,y+10,3.5,0,Math.PI*2);ctx.fill();}
    if(this.searching&&u.hit&&!u.near&&h>12&&!this.focus){ctx.strokeStyle=this.ink.lime;ctx.lineWidth=h>60?2:1;ctx.strokeRect(x-1,y-1,w+2,h+2);}
    if(this.hover===u&&!this.focus){ctx.strokeStyle=this.ink.hover;ctx.lineWidth=1.5;ctx.beginPath();ctx.roundRect(x-2,y-2,w+4,h+4,h>56?9:2);ctx.stroke();}
  }

  private selection(){
    const {ctx,ink,camera}=this,{view:v}=camera;
    ctx.save();
    ctx.strokeStyle=ink.lime;ctx.fillStyle=ink.lime;
    for(const index of this.selected){
      const p=camera.units[index],x=p.x*v.k+v.x,y=p.y*v.k+v.y,w=p.w*v.k,h=H*v.k;
      if(x>camera.width||y>camera.height||x+w<0||y+h<0)continue;
      ctx.fillStyle=ink.selected;ctx.fillRect(x,y,w,h);
      ctx.fillStyle=ink.lime;ctx.strokeStyle=ink.lime;ctx.lineWidth=h>60?2.5:1.5;
      ctx.strokeRect(x-1,y-1,w+2,h+2);
      if(h<=44)continue;
      const r=clamp(h*.07,9,13),cx=x+r+7,cy=y+r+7;
      ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle=ink.dark;ctx.lineWidth=2;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
      ctx.moveTo(cx-r*.42,cy+r*.02);ctx.lineTo(cx-r*.1,cy+r*.34);ctx.lineTo(cx+r*.44,cy-r*.3);ctx.stroke();
    }
    if(this.area){
      const {x,y,w,h}=this.area;
      ctx.globalAlpha=.1;ctx.fillRect(x,y,w,h);ctx.globalAlpha=1;
      ctx.strokeStyle=ink.lime;ctx.lineWidth=1;ctx.setLineDash([5,4]);ctx.strokeRect(x,y,w,h);
    }
    ctx.restore();
  }

  draw(a:number,flying:boolean){
    const {ctx,camera:c,dpr}=this, {view:v,width,height,world}=c, k=v.k;
    this.frame++;
    const want:Want[]=[];
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.imageSmoothingEnabled=a>=1;
    ctx.imageSmoothingQuality=H*k<12||flying||a<1?'low':'high';
    ctx.globalAlpha=1;
    const scale=Math.min(c.fit().k*2.2,8000/Math.max(1,world.w),8000/Math.max(1,world.h));
    if(a>=1&&!this.focus&&k<=scale*1.02){
      ctx.drawImage(this.overview(scale*dpr),v.x,v.y,world.w*k,world.h*k);
      const u=this.hover;
      if(u){ctx.strokeStyle=this.ink.hover;ctx.lineWidth=1.5;ctx.strokeRect(u.x*k+v.x-2,u.y*k+v.y-2,u.w*k+4,H*k+4);}
    }else if(a<1){
      for(const u of c.units)this.framePicture(u,a,want);
    }else{
      const top=-v.y/k,bottom=(height-v.y)/k,left=-v.x/k,right=(width-v.x)/k;
      for(const g of c.groups){
        if(g.x>right||g.x+g.w<left||g.y>bottom||g.y+g.h<top)continue;
        const start=Math.max(0,Math.floor((top-g.y-H)/(H+GAP)));
        const end=Math.min(g.rows.length-1,Math.floor((bottom-g.y)/(H+GAP)));
        for(let n=start;n<=end;n++)for(const u of g.rows[n]){
          if(u.x>right)break;
          if(u.x+u.w>=left&&u!==this.focus)this.framePicture(u,1,want);
        }
      }
      if(this.focus)this.framePicture(this.focus,1,want);
    }
    if(!this.focus&&a===1&& (this.selected.size||this.area))this.selection();
    this.labels(a);
    if(!flying&&a>=1&&want.length){
      this.wanted=want.sort((p,q)=>p.d-q.d).slice(0,260); this.pump();
    }else this.wanted=[];
  }

  private labels(a:number){
    const {ctx,ink}=this,{width:vw,height:vh,view:cam,groups:islands}=this.camera, k=cam.k;
    const LIME=ink.lime;
    const fit=(text:string,room:number)=>{
      if (ctx.measureText(text).width <= room) return text;
    let cut = text.length; while (cut > 1 && ctx.measureText(text.slice(0, cut) + '…').width > room) cut--;
    return text.slice(0, cut) + '…';
    };
    ctx.globalAlpha = this.focus ? .14 : a < 1 ? Math.abs(a - .5) * 2 : 1;
    // group names keep their size on screen however far away you are
    const big = clamp(170 * k + 14, 17, 34), small = clamp(big * .4, 11, 13);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const over = ROW_GAP * k < 64;
    for (const island of islands) {
      const sx = island.x * k + cam.x, sy = island.y * k + cam.y, iw = island.w * k, ih = island.h * k;
      if (sx > vw || sy - 70 > vh || sx + iw < 0 || sy + ih < 0) continue;
      const count = `${island.sub ? island.sub + ' · ' : ''}${L(`${number(island.units.length)}장`, number(island.units.length))}`;
      if (over) {
        // far away the name lies over the corner of its pile, so the piles can sit close together
        if (iw < 74 || ih < 34) continue;
        const size = clamp(iw * .09, 12, 19); ctx.font = `650 ${size}px ${ink.family}`;
        const title = fit(island.title, iw - 34), tw = ctx.measureText(title).width; ctx.font = `400 ${Math.max(10.5, size * .62)}px ${ink.family}`;
        const extra = tw + ctx.measureText(count).width + 44 < iw ? count : '', cw = extra ? ctx.measureText(extra).width + 8 : 0, ph = size * 1.75, px = sx + 5, py = Math.max(sy + 5, Math.min(84, sy + ih - ph - 5));
        ctx.fillStyle = ink.badge; ctx.beginPath(); ctx.roundRect(px, py, tw + cw + 26, ph, ph / 2); ctx.fill();
        ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(px + 11, py + ph / 2, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.textBaseline = 'middle'; ctx.fillStyle = ink.year; if (extra) ctx.fillText(extra, px + 26 + tw - 2, py + ph / 2 + .5);
        ctx.font = `650 ${size}px ${ink.family}`; ctx.fillStyle = ink.group; ctx.fillText(title, px + 19, py + ph / 2 + .5); ctx.textBaseline = 'alphabetic';
        continue;
      }
      const room = (island.w + ISLAND_GAP * .7) * k - 22; if (sy < -10 || room < 26) continue;
      ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(sx + 4, sy - small - big * .62 - 12, big > 26 ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = `650 ${big}px ${ink.family}`; ctx.fillStyle = ink.group; ctx.fillText(fit(island.title, room - 18), sx + 18, sy - small - 22);
      ctx.font = `400 ${small}px ${ink.family}`; ctx.fillStyle = ink.year;
      ctx.fillText(fit(`${island.sub ? island.sub + ' · ' : ''}${L(`${number(island.units.length)}장`, `${number(island.units.length)} pictures`)}`, room), sx + 1, sy - 12);
    }
    ctx.globalAlpha = 1;
  }
}
