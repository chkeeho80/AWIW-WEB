import { getLocale, koEn as L } from '../../../shared/i18n.js';
import type { ImageTable } from '../../data/library-table.ts';

export const H = 150, GAP = 18, ISLAND_GAP = 230, ROW_GAP = 330;
export const clamp = (x:number,a:number,b:number) => Math.min(b,Math.max(a,x));
export const ease = (t:number) => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t+2,3)/2;
export const arrangements = ['time','model','folder','shape'] as const;
export type Arrangement = typeof arrangements[number];
export type View = {x:number; y:number; k:number};
export type Box = {x0:number; y0:number; x1:number; y1:number};
export type Picture = { i:number; x:number; y:number; w:number; px:number; py:number; gone?:boolean; hit:boolean; /** Lit for what it means, not for its letters. */ near?:boolean };
type Label = { key:string; title:string; sub?:string; order:string };
type Group = Label & {
  x:number; y:number; w:number; h:number;
  units:Picture[]; rows:Picture[][];
};
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export const modelTitle = (name:string) => name.replace(/(^|[\s.])([a-z])/g, (_, lead, letter) => lead + letter.toUpperCase());

export function pictureDay(seconds:number){
  const d=new Date(seconds*1000), m=d.getMonth(), day=d.getDate(), y=d.getFullYear();
  return L(`${y}년 ${m+1}월 ${day}일`, `${months[m]} ${day}, ${y}`);
}
export function modelLabel(data:ImageTable,i:number){
  return modelTitle(data.models[data.model[i]]||'') || L('모델 정보 없음','No model recorded');
}

function groupOf(data:ImageTable, i:number, by:Arrangement): Label {
  switch (by) {
    case 'model': {
      const name=data.models[data.model[i]];
      return {key:'m'+data.model[i],title:modelLabel(data,i),
        order:name?'0'+name.toLocaleLowerCase():'1'};
    }
    case 'folder': {
      const name = data.folders[data.folder[i]].split(' / ').slice(0,2).join(' / ');
      return {key:'f'+name,title:name,order:name.toLocaleLowerCase()};
    }
    case 'shape': {
      const ratio = (data.w[i]||1)/(data.h[i]||1);
      const order = ratio > 1.15 ? '1' : ratio < .87 ? '0' : '2';
      return {key:'s'+order, order, title:order==='1'?L('가로','Landscape'):order==='0'?L('세로','Portrait'):L('정사각','Square')};
    }
    case 'time': {
      const d = new Date(data.t[i]*1000), y=d.getFullYear(), m=d.getMonth();
      return {key:y+'-'+m,title:getLocale()==='ko'? (m+1)+'월':months[m],sub:String(y),order:String(9e15-new Date(y,m).getTime())};
    }
  }
}

// World coordinates are independent of canvas density and page zoom.
export class Camera {
  view: View = {x:0,y:0,k:1};
  width = 1;
  height = 1;
  world = {w:1,h:1};
  groups: Group[] = [];
  units: Picture[] = [];
  readonly data:ImageTable;
  favorites: Set<number>;
  by: Arrangement = 'time';
  constructor(data:ImageTable) {
    this.data = data;
    this.favorites = new Set(data.favorite);
    this.units = data.ids.map((_,i) => ({i,x:0,y:0,px:0,py:0,hit:true,
      w:Math.round(H*clamp((data.w[i]||1)/(data.h[i]||1),.6,1.9))}));
  }

  layout(by: Arrangement) {
    this.by = by;
    const map = new Map<string,Group>();
    for (const unit of this.units) {
      const label = groupOf(this.data,unit.i,by);
      const group:Group = map.get(label.key) ?? {...label,x:0,y:0,w:0,h:0,units:[],rows:[[]]};
      if (!group.units.length) map.set(label.key,group);
      group.units.push(unit);
      unit.px = unit.x;
      unit.py = unit.y;
    }
    this.groups = [...map.values()].sort((a,b) => a.order<b.order?-1:a.order>b.order?1:0);
    let area = 0;
    for(const g of this.groups){
      const sum = g.units.reduce((s,u) => s+(u.w+GAP)*(H+GAP),0);
      g.w = clamp(Math.sqrt(sum*1.75),460,1e6);
      let x = 0;
      for(const u of g.units){
        if (x && x+u.w > g.w) { x=0; g.rows.push([]); }
        u.x=x; u.y=(g.rows.length-1)*(H+GAP);
        g.rows.at(-1)!.push(u);
        x+=u.w+GAP;
      }
      g.h=(g.rows.length-1)*(H+GAP)+H;
      area+=(g.w+ISLAND_GAP)*(g.h+ROW_GAP);
    }
    const limit = Math.sqrt(area*(this.width/Math.max(300,this.height-140))*1.08);
    let x=0,y=0,h=0,w=0;
    for(const g of this.groups){
      if (x && x+g.w>limit) {x=0;y+=h+ROW_GAP;h=0;}
      g.x=x; g.y=y;
      for(const u of g.units){ u.x+=x; u.y+=y; }
      w=Math.max(w,x+g.w); x+=g.w+ISLAND_GAP; h=Math.max(h,g.h);
    }
    this.world = {w,h:y+h};
  }

  at(px:number, py:number) {
    const x=(px-this.view.x)/this.view.k,y=(py-this.view.y)/this.view.k;
    for(const g of this.groups){
      if(x<g.x||x>g.x+g.w||y<g.y||y>g.y+g.h)continue;
      const row=g.rows[Math.floor((y-g.y)/(H+GAP))];
      if(!row||y-row[0].y>H)return;
      return row.find(u=> !u.gone && x>=u.x && x<=u.x+u.w);
    }
  }

  match(query:string, hits?:Set<string>, near?:Set<string>) {
    const q=query.toLocaleLowerCase(), extension=/^\.[a-z0-9]{2,5}$/.test(q);
    const scoped=q.startsWith('#')||q.startsWith('@');
    const d=this.data;
    const found:number[]=[];
    let box:Box|undefined,letters=0;
    for(const u of this.units){
      const i=u.i;
      if(u.gone)continue;
      u.hit = !q || (extension ? d.files[i].toLocaleLowerCase().endsWith(q)
        : q==='★' ? this.favorites.has(i)
        : !!hits?.has(d.ids[i]) || (!scoped && (d.files[i]+' '+d.models[d.model[i]]+' '+d.folders[d.folder[i]]).toLocaleLowerCase().includes(q)));
      u.near=!u.hit&&!!near?.has(d.ids[i]);u.hit||=u.near;
      if (!q || !u.hit) continue;
      found.push(i);if(!u.near)letters++;
      if(!box) box={x0:u.x,y0:u.y,x1:u.x+u.w,y1:u.y+H};
      else {
        box.x0=Math.min(box.x0,u.x); box.y0=Math.min(box.y0,u.y);
        box.x1=Math.max(box.x1,u.x+u.w); box.y1=Math.max(box.y1,u.y+H);
      }
    }
    return {box,found,letters};
  }

  fit(box?:Box,pad=70):View {
    const {width:vw,height:vh,world}=this;
    if (!box) { const k0 = clamp(Math.min((vw - 140) / world.w, (vh - 250) / world.h), .008, 1.6); box = { x0: 0, y0: -70 / k0, x1: world.w, y1: world.h }; }
    const w = Math.max(1, box.x1 - box.x0), h = Math.max(1, box.y1 - box.y0), k = clamp(Math.min((vw - pad * 2) / w, (vh - 120 - pad) / h), .008, 1.6);
    return { k, x: (vw - w * k) / 2 - box.x0 * k, y: 100 + (vh - 100 - 40 - h * k) / 2 - box.y0 * k };
  }

  keep() {
    const v=this.view;
    v.x=clamp(v.x,this.width*.35-this.world.w*v.k,this.width*.65);
    v.y=clamp(v.y,this.height*.4-this.world.h*v.k,this.height*.62);
  }

  near():View {
    const first=this.groups[0];
    if(!first)return this.fit();
    let count=0,w=0,h=0;
    for(const g of this.groups) {
      if(count>=40||g.y>first.y+1)break;
      w=g.x+g.w; h=Math.max(h,g.y+g.h); count+=g.units.length;
    }
    const k=clamp(Math.min((this.width-120)/w,(this.height-260)/h),.95,1.3);
    return {k,x:Math.max(60,(this.width-w*k)/2),y:190};
  }

  flight(to: View, arc:boolean) {
    const from={...this.view},cx=this.width/2,cy=this.height/2;
    const c0 = { x: (cx - from.x) / from.k, y: (cy - from.y) / from.k }, c1 = { x: (cx - to.x) / to.k, y: (cy - to.y) / to.k };
    const lift = arc ? clamp(Math.hypot(c1.x - c0.x, c1.y - c0.y) * Math.min(from.k, to.k) / 1400, 0, .62) : 0;
    return (t:number) => {
      const e=ease(t);
      const k=Math.exp(Math.log(from.k)+(Math.log(to.k)-Math.log(from.k))*e)*(1-lift*Math.sin(Math.PI*t));
      this.view=t===1?to:{k,x:cx-(c0.x+(c1.x-c0.x)*e)*k,y:cy-(c0.y+(c1.y-c0.y)*e)*k};
    };
  }
}
