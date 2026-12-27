import {css,html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn} from '../../../shared/i18n.js';
import {normalizeName} from '../../../shared/composer-lora-assets.js';
import {imageOutputFiles} from '../../../shared/image-draft.js';
import {thumbnail} from '../../data/reminique.js';
import type {Earlier,EarlierWorks,UsedSettings} from '../../data/image-assistance.ts';
import type {ImageSession} from '../../data/create-image.ts';
import {imageProgress} from '../../parts/create/generation-progress.ts';
import {motionReduced} from '../../parts/base.ts';
import {imageActive,imageText as tr} from '../../data/create-image.ts';

type Host={
  session:()=>ImageSession;works:()=>EarlierWorks;root:()=>ShadowRoot;repaint:()=>void;drawn:()=>Promise<unknown>;save:()=>void;
  report:(e:unknown)=>void;toast:(text:string)=>void;names:(files:string[])=>string[];
  /** Something else has the stage or the composer. */
  covered:()=>boolean;usable:()=>boolean;
  /** Start from this picture. */
  start:(id:string)=>void;
};
type Box={x:number;y:number;w:number;h:number};
const page=3,grown=1.24,margin=28;
const same=(a:string,b:string)=>normalizeName(a).split('/').pop()===normalizeName(b).split('/').pop();

/** Reminique's earlier pictures beside the sheet or the result: they float up when the writing pauses, and their settings can be used or compared. */
export class EarlierPictures{
  private host:Host;
  private from:Earlier[]=[];
  private at=0;
  private shown:(Earlier&{ratio:number})[]=[];
  private on='';
  private going=false;
  private busy=false;
  private turned=0;
  private leave?:number;
  private boxes=new Map<string,Box>();
  private undo?:{work:ImageSession['work'];draft:Partial<ImageSession['draft']>;kept:boolean};
  private compare?:{work:ImageSession['work'];item:Earlier;settings:UsedSettings};
  /** The two results are shown together until one of them is opened. */
  together=false;
  constructor(host:Host){this.host=host}
  get comparing(){return this.compare?.work===this.host.session().work?this.compare:undefined}
  get other(){return this.comparing?.settings}
  get runLabel(){return this.comparing?koEn('두 장 만들기','Create both'):''}
  clear(){clearTimeout(this.leave);this.from=this.shown=[];this.on='';this.at=0;this.going=false;this.compare=this.undo=undefined;this.together=false}
  /** The pictures go; what was chosen from them stays. */
  private away(){
    clearTimeout(this.leave);this.on='';this.host.works().clear();
    if(!this.shown.length||motionReduced()){this.from=this.shown=[];this.host.repaint();return}
    this.going=true;this.from=[];this.host.repaint();
    window.setTimeout(()=>{if(this.going){this.going=false;this.shown=[];this.host.repaint()}},340);
  }
  release(){
    if(this.shown.length&&!this.going){this.away();return true}
    if(!this.comparing)return false;
    this.compare=undefined;this.host.repaint();return true;
  }
  made(){this.together=!!this.comparing;this.compare=this.undo=undefined;this.from=this.shown=[];this.host.works().clear()}

  /** New pictures are put up once they have loaded, so that none is seen filling in. */
  before(){
    const {items}=this.host.works();
    if(!items.length&&this.from.length&&!this.going)this.away();
    if(items.length&&items!==this.from&&!this.host.covered()&&!this.comparing){this.from=items;void this.show(0)}
  }
  private async show(at:number){
    const {from}=this,rows=from.slice(at,at+page);
    const ready=await Promise.all(rows.map(async item=>{
      const image=new Image();image.src=thumbnail(item.id);
      try{await image.decode();return {...item,ratio:image.naturalWidth/image.naturalHeight}}catch{return undefined}
    }));
    if(from!==this.from)return;
    this.at=at;this.going=false;this.on='';
    this.shown=ready.filter(row=>row!==undefined);
    this.host.repaint();
  }
  private more(by:number){
    if(this.from.length<=page||this.busy)return;
    const last=Math.floor((this.from.length-1)/page),next=(this.at/page+by+last+1)%(last+1);
    void this.show(next*page);
  }
  private pick(id:string){clearTimeout(this.leave);if(this.going||this.on===id)return;this.on=id;this.host.repaint()}
  private drop(){clearTimeout(this.leave);this.leave=window.setTimeout(()=>{if(!this.busy){this.on='';this.host.repaint()}},260)}

  private like(item:Earlier){
    const {draft}=this.host.session();
    return same(item.base,draft.modelName)&&item.loras.length===draft.loras.length&&item.loras.every(name=>draft.loras.some(row=>same(row.name,name)));
  }
  private how(item:Earlier){
    const loras=item.loras.length?'LoRA '+this.host.names(item.loras).join(', '):koEn('LoRA 없이','No LoRA');
    return [item.steps&&koEn(`${item.steps}단계`,`${item.steps} steps`),item.cfg&&'CFG '+item.cfg,item.sampler,loras].filter(Boolean).join(' · ');
  }
  private notes(item:Earlier){
    const {missing,count}=item;
    return [count>1&&koEn(`같은 글로 ${count}장`,`${count} from the same words`),
      !item.ready?koEn('이 모델은 지금 없어요','This model is not here now'):missing.length?koEn(`LoRA ${missing.length}개는 지금 없어 빼고 만들어요`,`Made without ${missing.length} LoRA${missing.length>1?'s':''} no longer here`):
        item.byName&&koEn('이름이 같은 파일로 만들어요','Uses the file with the same name')].filter(Boolean).join(' · ');
  }
  private async take(item:Earlier,then:(settings:UsedSettings)=>Promise<void>){
    const s=this.host.session();
    if(this.busy||!this.host.usable())return;
    this.busy=true;this.host.repaint();
    try{
      const used=await this.host.works().settings(s,item);
      if(s.signal.aborted)return;
      if(!used){this.host.toast(koEn('지금은 이 설정을 가져올 수 없어요. ComfyUI가 켜져 있는지 확인해 주세요.','These settings cannot be used now. Check that ComfyUI is on.'));return}
      if(used.absent.length)this.host.toast(koEn(`그때 쓴 ${used.absent.join(', ')}은(는) 이 ComfyUI에 없어 기본값으로 바꿨어요.`,`${used.absent.join(', ')} is not in this ComfyUI, so the default is used.`));
      await then(used.settings);
    }catch(e){this.host.report(e)}
    finally{this.busy=false;this.host.repaint()}
  }
  private use(item:Earlier){
    return this.take(item,async settings=>{
      const {work}=this.host.session(),{draft}=work,before:Record<string,unknown>={};
      for(const key of [...Object.keys(settings),'blend','fromCell'])before[key]=structuredClone(draft[key as keyof typeof draft]);
      this.undo={work,draft:before,kept:work.preserveModelSelection};
      await this.fly(item.id,'.how .chips');
      Object.assign(draft,structuredClone(settings),{generation:{...settings.generation,seed:draft.generation.seed}});
      delete draft.modelPrompt;
      work.preserveModelSelection=true;
      const chips=[...this.host.root().querySelectorAll<HTMLElement>('.how .chips button')],was=chips.map(chip=>chip.textContent);
      this.compare=undefined;this.away();this.host.save();await this.host.drawn();
      for(const [i,chip] of chips.entries())if(chip.textContent!==was[i])chip.classList.add('earlier-lit');
      window.setTimeout(()=>chips.forEach(chip=>chip.classList.remove('earlier-lit')),2200);
    });
  }
  private back(){
    const {undo}=this;this.undo=undefined;
    if(!undo||undo.work!==this.host.session().work)return;
    const {draft}=undo.work,{seed}=draft.generation;
    Object.assign(draft,undo.draft);draft.generation.seed=seed;
    for(const key of ['blend','fromCell'] as const)if(draft[key]===undefined)delete draft[key];
    undo.work.preserveModelSelection=undo.kept;this.host.save();
  }
  private both(item:Earlier){
    return this.take(item,async settings=>{
      await this.fly(item.id,'.stage');
      this.compare={work:this.host.session().work,item,settings};this.together=false;this.away();
    });
  }
  /** The picture itself goes to where it is used. */
  private async fly(id:string,to:string){
    const root=this.host.root(),picture=root.querySelector<HTMLElement>(`.earlier figure[data-id="${CSS.escape(id)}"] .pic`),goal=root.querySelector(to);
    if(!picture||!goal||motionReduced())return;
    const a=picture.getBoundingClientRect(),b=goal.getBoundingClientRect(),ghost=picture.cloneNode(true) as HTMLElement;
    const main=root.querySelector('main')!,o=main.getBoundingClientRect(),z=o.width/main.offsetWidth;
    ghost.className='earlier-fly';
    Object.assign(ghost.style,{left:(a.x-o.x)/z+'px',top:(a.y-o.y)/z+'px',width:a.width/z+'px',height:a.height/z+'px'});
    main.append(ghost);picture.style.visibility='hidden';
    const x=(b.x+b.width/2-a.x-a.width/2)/z,y=(b.y+b.height/2-a.y-a.height/2)/z;
    try{await ghost.animate({transform:['none',`translate(${x}px,${y}px) scale(.18)`],opacity:[1,1,0]},{duration:620,easing:'cubic-bezier(.5,0,.2,1)'}).finished}finally{ghost.remove()}
  }

  view(){
    if(!this.shown.length||this.host.covered())return nothing;
    const total=this.from.length,paging=total>page;
    return html`<div class="earlier" ?data-focus=${!!this.on} ?data-going=${this.going} role="group" aria-label=${koEn('비슷하게 만든 예전 그림','Similar earlier pictures')}
      @pointerleave=${()=>this.drop()} @focusout=${(e:FocusEvent)=>{if(!(e.currentTarget as Element).contains(e.relatedTarget as Node))this.drop()}}
      @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();if(e.timeStamp-this.turned<420)return;this.turned=e.timeStamp;this.more(Math.sign(e.deltaY)||1)}}}>
      <canvas aria-hidden="true"></canvas>
      ${keyed(this.shown[0].id,this.shown.map((item,i)=>this.picture(item,i)))}
      <button class="earlier-count" ?disabled=${!paging} title=${paging?koEn('다음 세 장','Next three'):nothing} @click=${()=>this.more(1)}>${
        this.at?koEn(`${this.at+1}–${this.at+this.shown.length} / ${total}장`,`${this.at+1}–${this.at+this.shown.length} of ${total}`):koEn(`비슷한 그림 ${total}장`,`${total} like this`)}</button>
    </div>`;
  }
  private picture(item:Earlier,i:number){
    const [name]=this.host.names([item.base]),on=this.on===item.id,off=this.busy||!this.host.usable();
    return html`<figure data-id=${item.id} ?data-on=${on} style=${styleMap({'--turn':String(i)})}
        @pointerenter=${()=>this.pick(item.id)} @pointerleave=${()=>this.drop()}>
        <button class="pic" aria-label=${koEn(`${name}로 만든 예전 그림`,`Earlier picture made with ${name}`)} @focus=${()=>this.pick(item.id)} @click=${()=>this.pick(item.id)}>
          <img src=${thumbnail(item.id)} alt=""></button></figure>
      ${on?html`<section class="earlier-say" aria-busy=${this.busy} @pointerenter=${()=>clearTimeout(this.leave)} @pointerleave=${()=>this.drop()}>
        <strong>${name}</strong><span>${this.how(item)}</span>${this.notes(item)?html`<small>${this.notes(item)}</small>`:nothing}
        <div>${item.ready?html`<button ?disabled=${off} @click=${()=>this.use(item)}>${koEn('이 설정으로 만들기','Use these settings')}</button>`:nothing}
          ${item.ready&&!this.like(item)&&this.host.session().ready?html`<button ?disabled=${off} @click=${()=>this.both(item)}>${koEn('둘 다 만들어 비교','Create both to compare')}</button>`:nothing}
          <button ?disabled=${off} @click=${()=>{this.away();this.host.start(item.id)}}>${koEn('이 그림에서 시작','Start from this picture')}</button></div>
      </section>`:nothing}`;
  }
  /** What stands at the end of the settings line after a choice. */
  trailing(){
    if(this.comparing)return html`<button type="button" class="earlier-back" @click=${()=>this.release()}>${koEn('비교 그만두기','Stop comparing')}</button>`;
    return this.undo?.work===this.host.session().work?html`<button type="button" class="earlier-back" @click=${()=>this.back()}>${koEn('되돌리기','Undo')}</button>`:nothing;
  }
  /** The two sheets the pictures will be made on. */
  sheets(now:string){
    const {item,settings}=this.comparing!,{draft:d}=this.host.session();
    const sheet=(model:string,steps:number,loras:string[])=>html`<div class="paper" style=${styleMap({'--aspect':String(d.width/d.height)})}>
      <div class="lights"><i></i><i></i><i></i></div><div class="copy"><h3>${model}</h3><p>${loras.length?'LoRA '+this.host.names(loras).join(', '):koEn('LoRA 없이','No LoRA')}</p></div>
      <footer><span>${d.width} × ${d.height}</span><span>${koEn(`${steps}단계`,`${steps} steps`)}</span></footer></div>`;
    return html`<div class="two">${sheet(now,d.generation.steps,d.loras.map(row=>row.name))}${sheet(this.host.names([item.base])[0],settings.generation.steps,settings.loras.map(row=>row.name))}</div>`;
  }
  private get pair(){const {work,jobs}=this.host.session(),ids=work.twos.find(two=>two.includes(work.selectedId));
    const pair=ids?.map(id=>jobs.find(job=>job.promptId===id));return pair?.every(Boolean)?pair as ImageSession['jobs']:undefined}
  get paired(){return !!this.pair}
  get beside(){return this.together&&this.paired}
  /** Both results beside each other. Pressing one opens it alone. */
  results(){
    const {pair}=this;
    if(!pair||!this.beside)return;
    const {work}=this.host.session();
    return html`<div class="two">${pair.map(job=>{
      const file=imageOutputFiles(job)[0],d=job.settings,name=this.host.names([d?.modelName||''])[0]||job.name||'';
      return html`<figure><button class="made" aria-label=${koEn(`${name} 결과 크게 보기`,`Open the ${name} result`)} @click=${()=>{work.selectedId=job.promptId;work.file=0;this.together=false;this.host.save()}}>
        ${file?keyed(file.url,html`<img src=${file.url} alt=${name}>`):html`<div class="paper" style=${styleMap({'--aspect':d?String(d.width/d.height):'1'})}><div class="lights"><i></i><i></i><i></i></div></div>`}</button>
        <figcaption><strong>${name}</strong><span>${d?this.how({steps:String(d.generation.steps),cfg:String(d.generation.cfg),sampler:d.generation.sampler,loras:d.loras.map(row=>row.name)} as Earlier):nothing}</span>
          ${job.error||(imageActive(job)?imageProgress(job,tr):nothing)}</figcaption></figure>`;
    })}</div>`;
  }

  updated(){
    const main=this.host.root().querySelector<HTMLElement>('main'),layer=main?.querySelector<HTMLElement>('.earlier');
    if(!main||!layer||this.going){main?.style.removeProperty('--earlier-shrink');return}
    this.place(main,layer);
    const canvas=layer.querySelector('canvas')!;
    if(!canvas.dataset.lit&&!motionReduced()){canvas.dataset.lit='';this.light(main,canvas)}
  }
  private star(main:HTMLElement){
    const star=document.querySelector('.rmc-star'),o=main.getBoundingClientRect(),z=o.width/main.offsetWidth,r=star?.getBoundingClientRect();
    return r?.width?{x:(r.x+r.width/2-o.x)/z,y:(r.y+r.height/2-o.y)/z,r:r.width/2/z}:{x:main.offsetWidth-45,y:main.offsetHeight*.62,r:40};
  }
  /** One picture on the left and two on the right, in the room the sheet or the result leaves. A wide result steps back a little. */
  private place(main:HTMLElement,layer:HTMLElement){
    const stage=main.querySelector<HTMLElement>('.stage')!,object=stage.querySelector<HTMLElement>('.paper-wrap,.result-frame'),rail=stage.querySelector<HTMLElement>('.work-strip')!;
    const W=main.offsetWidth,top=66,bottom=main.querySelector<HTMLElement>('.dock')!.offsetTop-14,star=this.star(main),count=layer.querySelector<HTMLElement>('.earlier-count')!;
    const middle=stage.offsetLeft+(object?object.offsetLeft+object.offsetWidth/2:stage.offsetWidth/2),reach=(object?.offsetWidth??0)/2;
    const left=stage.offsetLeft+rail.offsetLeft+rail.offsetWidth+16,right=W-Math.max(star.x>W/2?W-star.x+star.r:0,24)-12,tools=62;
    const room=Math.min(280,W*.17);
    const shrink=Math.max(.6,Math.min(1,Math.min(middle-left-room-margin,right-room-tools-margin-middle)/(reach||1)))*.965;
    main.style.setProperty('--earlier-shrink',shrink.toFixed(3));
    // The words stand beside the star; the pictures keep to the larger part above or below them.
    const starRight=star.x>W/2,line=Math.max(top,Math.min(bottom-30,star.y-count.offsetHeight/2));
    const above:[number,number]=[top,line-12],below:[number,number]=[line+count.offsetHeight+12,bottom];
    const larger=above[1]-above[0]>=below[1]-below[0]?above:below,roomy=larger[1]-larger[0]>=(bottom-top)*.62;
    const beside=(is:boolean):[number,number]=>!is?[top,bottom]:roomy?larger:[top,bottom-count.offsetHeight-12];
    Object.assign(count.style,{top:(roomy?line:bottom-count.offsetHeight)+'px',left:starRight?'':star.x+star.r+10+'px',right:starRight?W-star.x+star.r+10+'px':''});
    const sides={left:{x:left,w:middle-reach*shrink-margin-left,y:beside(!starRight)},right:{x:middle+(reach+tools)*shrink,w:right-middle-(reach+tools)*shrink,y:beside(starRight)}};
    const wide=(side:keyof typeof sides)=>sides[side].w>=110,n=this.shown.length;
    const first=n>1&&wide('left')?1:0,lefts=wide('right')?this.shown.slice(0,first):this.shown,rights=wide('right')?this.shown.slice(first):[];
    this.boxes.clear();
    for(const [side,rows] of [['left',lefts],['right',rights]] as const){
      const {x,w,y:[y0,y1]}=sides[side],slot=(y1-y0-18*(rows.length-1))/(rows.length||1);
      rows.forEach((row,i)=>{
        const h=Math.min(Math.min(w,W*.205)/row.ratio,slot,main.offsetHeight*.31),width=h*row.ratio,free=w-width,spare=slot-h;
        this.boxes.set(row.id,{x:x+free*(side==='left'?.22:rows.length>1&&i?.4:.85),y:y0+(slot+18)*i+spare*(side==='left'?.36:rows.length===1?.4:i?.55:.4),w:width,h});
        const figure=layer.querySelector<HTMLElement>(`figure[data-id="${CSS.escape(row.id)}"]`)!,box=this.boxes.get(row.id)!;
        Object.assign(figure.style,{left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'});
        figure.dataset.side=side;
        if(this.on===row.id)this.enlarge(figure,box,sides[side].x,w,top,bottom,layer.querySelector<HTMLElement>('.earlier-say')!);
      });
    }
  }
  private enlarge(figure:HTMLElement,box:Box,x:number,w:number,top:number,bottom:number,say:HTMLElement){
    // The words are as wide as their picture where their three actions fit on one line.
    say.style.width=Math.max(Math.min(350,w),Math.min(w,box.w*grown))+'px';
    const text=say.offsetHeight+16,scale=Math.max(1,Math.min(grown,w/box.w,(bottom-top-text)/box.h)),bw=box.w*scale,bh=box.h*scale;
    const within=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
    const bx=within(box.x-(bw-box.w)/2,x,Math.max(x,x+w-Math.max(bw,say.offsetWidth))),by=within(box.y-(bh-box.h)/2,top,bottom-text-bh);
    figure.style.setProperty('--ox',bx+bw/2-box.x-box.w/2+'px');figure.style.setProperty('--oy',by+bh/2-box.y-box.h/2+'px');figure.style.setProperty('--grow',String(scale));
    Object.assign(say.style,{left:bx+'px',top:by+bh+16+'px'});
  }
  /** Light runs from the star to each picture, and gathers around the star. */
  private light(main:HTMLElement,canvas:HTMLCanvasElement){
    const c=canvas.getContext('2d')!,began=performance.now(),tint=getComputedStyle(canvas).color;
    let glow=0;
    const frame=(t:number)=>{
      if(!canvas.isConnected)return;
      const W=main.offsetWidth,H=main.offsetHeight,k=Math.min(devicePixelRatio,1920/W);
      if(canvas.width!==Math.round(W*k)||canvas.height!==Math.round(H*k)){canvas.width=Math.round(W*k);canvas.height=Math.round(H*k)}
      c.setTransform(k,0,0,k,0,0);c.clearRect(0,0,W,H);c.globalCompositeOperation='lighter';c.fillStyle=tint;
      glow+=((this.going?0:this.on?.35:1)-glow)*.05;
      const star=this.star(main),halo=c.createRadialGradient(star.x,star.y,0,star.x,star.y,star.r*2);
      halo.addColorStop(0,tint);halo.addColorStop(1,'transparent');
      c.globalAlpha=glow*.28;c.fillStyle=halo;c.fillRect(star.x-star.r*2,star.y-star.r*2,star.r*4,star.r*4);c.fillStyle=tint;
      const reach=Math.min(1,(t-began)/1100);
      [...this.boxes.values()].forEach((box,i)=>{
        const x=box.x+box.w/2,y=box.y+box.h*.62,mx=(star.x+x)/2,my=x<star.x-W*.4?Math.max(y,star.y)+H*.13:y+H*.12;
        for(let j=0;j<120;j++){
          const u=j/120;if(u>reach)break;
          const px=(1-u)**2*star.x+2*u*(1-u)*mx+u*u*x,py=(1-u)**2*star.y+2*u*(1-u)*my+u*u*y;
          const pulse=Math.max(0,1-Math.abs((t/3800+i*.31)%1-u)*9);
          c.globalAlpha=glow*Math.sin(Math.PI*u)*(.1+pulse*.75);c.beginPath();
          c.arc(px+Math.sin(j*1.7+t/900)*2.4,py+Math.cos(j*2.3+t/1100)*2.4,.8+pulse*1.5,0,7);c.fill();
        }
      });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

export const earlierStyles=css`
  .stage>:is(.paper-wrap,.result-frame) {scale:var(--earlier-shrink,1);transition:scale 1.2s var(--ease-motion),filter .6s}
  main:has(.earlier[data-focus]) .stage>:is(.paper-wrap,.result-frame) {filter:brightness(.58)}
  .stage>.ideas {transition:opacity .4s}
  main:has(.earlier[data-focus]) .stage>.ideas {opacity:0}
  .earlier {position:absolute;inset:0;pointer-events:none}
  .earlier canvas {position:absolute;inset:0;width:100%;height:100%;color:var(--syn-color-9deaff);transition:opacity .34s}
  .earlier figure {position:absolute;margin:0;pointer-events:auto;opacity:.92;transform:perspective(1500px) rotateY(var(--lean,-14deg));transition:opacity .45s,filter .45s,transform .6s var(--ease-motion)}
  .earlier figure[data-side=left] {--lean:15deg;--come:420px}
  .earlier .pic {display:block;width:100%;height:100%;padding:0;overflow:hidden;border-radius:var(--radius-10);
    mask:linear-gradient(90deg,transparent,currentColor var(--feather) calc(100% - var(--feather)),transparent) intersect,linear-gradient(transparent,currentColor var(--feather) calc(100% - var(--feather)),transparent);transition:--feather .5s}
  .earlier img {display:block;width:100%;height:100%;object-fit:cover}
  .earlier[data-focus] figure:not([data-on]) {opacity:.12;filter:blur(3px)}
  .earlier figure[data-on] {opacity:1;transform:perspective(1500px) translate(var(--ox),var(--oy)) scale(var(--grow))}
  .earlier figure[data-on] .pic {--feather:0%}
  .earlier[data-going] :is(figure,canvas,.earlier-count) {opacity:0;pointer-events:none}
  .earlier-say {position:absolute;pointer-events:auto;text-shadow:0 0 14px var(--color-on-accent)}
  .earlier-say strong {display:block;font-size:var(--font-size-20);line-height:1.35;overflow-wrap:anywhere}
  .earlier-say :is(span,small) {display:block;margin-top:5px;font-size:var(--font-size-14);line-height:1.5;color:var(--create-muted);overflow-wrap:anywhere}
  .earlier-say div {display:flex;flex-wrap:wrap;gap:2px 22px;margin-top:10px;font-weight:var(--weight-bold);font-size:var(--font-size-create-body)}
  .earlier-say button {padding:4px 0;white-space:nowrap;transition:color var(--duration-fast)}
  .earlier-say button:first-child {color:var(--color-accent)}
  .earlier-say button:hover:enabled {color:var(--syn-color-c0fff0)}
  .earlier-count {position:absolute;pointer-events:auto;padding:4px 0;font-size:var(--font-size-create-body);font-weight:var(--weight-medium);white-space:nowrap;color:var(--syn-color-c0fff0);text-shadow:0 0 14px var(--color-on-accent);transition:opacity .3s}
  .earlier-count:disabled {opacity:1;cursor:default}
  .earlier-count:hover:enabled {color:var(--color-accent)}
  .earlier[data-focus] .earlier-count {opacity:0;pointer-events:none}
  .earlier-fly {position:absolute;overflow:hidden;padding:0;border-radius:var(--radius-10);pointer-events:none}
  .earlier-fly img {width:100%;height:100%;object-fit:cover}
  .how .earlier-back {color:var(--syn-color-9df5e4);font-weight:var(--weight-bold)}
  .how button.earlier-lit {color:var(--syn-color-9df5e4);text-shadow:0 0 18px currentColor}
  .two {display:flex;align-items:center;justify-content:center;gap:clamp(18px,3cqw,44px);width:100%;min-height:0}
  .two .paper {--height:min(50vh,540px,calc(40cqw / var(--aspect)),max(80px,100cqh - 120px))}
  /* A sheet still waiting is as large as the picture that will take its place. */
  .two figure .paper {--height:max(80px,min(calc(42cqw / var(--aspect)),100cqh - 190px))}
  .two .copy h3 {overflow-wrap:anywhere}
  .two figure {margin:0;display:grid;gap:14px;justify-items:center;min-width:0;text-align:center}
  .two .made {padding:0;border-radius:var(--radius-8);cursor:zoom-in;transition:scale .4s var(--ease-motion)}
  .two .made:hover {scale:1.012}
  .two .made img {display:block;max-width:42cqw;max-height:max(80px,100cqh - 190px);border-radius:var(--radius-8)}
  .two figcaption {display:grid;justify-items:center;gap:4px;font-size:var(--font-size-create-body);line-height:1.5;color:var(--create-muted);max-width:42cqw;overflow-wrap:anywhere}
  .two figcaption strong {color:var(--create-paper);font-size:var(--font-size-create-prompt)}
  @keyframes earlier-come {from {opacity:0;filter:blur(18px) saturate(.5);transform:perspective(1500px) translate3d(var(--come,-420px),120px,-420px) rotateY(var(--lean,-14deg))}}
  @keyframes earlier-drift {from {transform:scale(1.04) translate(-.8%,.4%)} to {transform:scale(1.09) translate(.9%,-.7%)}}
  @keyframes earlier-bob {from {translate:0 -5px} to {translate:0 7px}}
  @keyframes earlier-word {from {opacity:0;translate:14px 0}}
  @container style(--motion:full) {
    .earlier figure {animation:earlier-come 1.6s calc(.2s + var(--turn) * .28s) var(--ease-motion) backwards}
    .earlier .pic {animation:earlier-bob 9s calc(var(--turn) * -3s) ease-in-out infinite alternate}
    .earlier img {animation:earlier-drift 16s ease-in-out infinite alternate}
    .earlier-count {animation:earlier-word .8s .5s var(--ease-motion) backwards}
    .earlier-say {animation:rise .4s var(--ease-motion)}
    .two .made img {animation:settle 1s var(--ease-motion)}
  }
`;
