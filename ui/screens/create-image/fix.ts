import {css,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as k} from '../../../shared/i18n.js';
import {engineDown} from '../../../shared/comfy-engine.js';
import {composerJobEnvironment} from '../../../shared/composer-job-environments.js';
import {imageFileTarget,imageOutputFiles} from '../../../shared/image-draft.js';
import {clothesReplaced,placePhrase,placeSaid,stepName} from '../../../shared/spoken-edit.js';
import {imageActive,type ImageSession} from '../../data/create-image.ts';
import {selectedAsset,type ChooseAsset} from '../../data/creation-context.ts';
import {ENGINE_NAMES,FixTools,fixRequest,trailOf,type Origin,type Source} from '../../data/image-fix.ts';
import {FixPicture} from './fix-picture.ts';
import '../../parts/word-menu/word-menu.ts';

const tops=()=>[k('흰 셔츠로','a white shirt'),k('검은 가죽 재킷으로','a black leather jacket')];
const HINTS:Record<string,()=>string[]>={
  hair:()=>[k('아주 짧게','make it very short'),k('백금발로','platinum blond')],
  eyes:()=>[k('금색 테 안경을 씌워 줘','put gold-rimmed glasses on')],
  face:()=>[k('살짝 미소 짓게','a slight smile'),k('활짝 웃게','a big laugh')],
  body:tops,top:tops,
  bottom:()=>[k('청바지로','blue jeans'),k('검은 슬랙스로','black slacks')],
  bg:()=>[k('밤 도시가 보이는 창가로','a window over a city at night'),k('짙은 초록 벽으로','a deep green wall')],
  hat:()=>[k('벗겨 줘','take it off')],glasses:()=>[k('벗겨 줘','take them off'),k('선글라스로','sunglasses')],shoes:()=>[k('흰 운동화로','white sneakers')],
};
// What is said without pointing has its place too, so the light moves only there.
const spot=(step:{place:string;words:string})=>step.place||placeSaid(step.words);
const korean=()=>k(true,false) as boolean;
/** The part in words: the noun, and the ending the words after it ask for. */
const named=(place:string,words='')=>{const phrase=placePhrase(place,words,korean()),cut=korean()?/(을|를|에)$/.exec(phrase)?.[0]||'':'';return [cut?phrase.slice(0,-cut.length):phrase,cut]};
type Shown={key:string;url:string;origin:Origin|null;job:string;source?:Source};
type Host={session:()=>ImageSession;root:()=>ShadowRoot;save:()=>void;repaint:()=>void;report:(e:unknown)=>void;elsewhere:()=>boolean;usable:()=>boolean;
  again:()=>void;canRepeat:()=>boolean;finish:()=>{label:string;run:()=>Promise<void>}|null;leave:()=>void;hub:(environmentId:string)=>void;chooseAsset?:ChooseAsset;character:()=>object|null};

// Changing the picture on the stage by saying it. The box under it is about that picture: the part the hand rests on is lit,
// a press puts it into the sentence, and the order of changes stands as words that can be looked at and gone back to.
export class ImageFix{
  words='';
  private place='';
  private near='';
  private painting=false;
  private search?:Promise<void>;
  private going=false;
  /** What the change under way was asked with, to be put back when it does not come to anything. */
  private asked?:{words:string;borrowed?:{source:Source;url:string};step:{from:string;words:string;place:string}};
  private borrowed?:{source:Source;url:string};
  private finding='';
  private press?:{x:number;y:number};
  private peek:string|null=null;
  private rolled=0;
  private can?:Awaited<ReturnType<FixTools['catalog']>>;
  private canFor='';
  private lookTimer?:number;
  private pictures=new Map<string,FixPicture>();
  private searched=new Set<string>();
  private sources=new Map<string,Promise<Source>>();
  private host:Host;
  constructor(host:Host){this.host=host}
  private get s(){return this.host.session()}
  private get fix(){return this.s.work.fix}
  private get tools(){return new FixTools(this.s.work,this.s.fetcher,this.s.signal)}

  clear(){this.empty();this.pictures.clear();this.searched.clear();this.sources.clear();this.can=undefined;this.canFor='';this.finding='';this.press=undefined;clearTimeout(this.lookTimer)}
  /** The sentence starts over. */
  private empty(){this.words=this.place=this.near='';this.painting=false;this.borrowed=undefined;this.peek=null}

  private pictureOf(id:string):Shown|null{
    const {work,jobs}=this.s;
    if(!id){const {root}=this.fix;return root?{key:'root',url:root.url,origin:null,job:'',source:root}:null}
    const job=jobs.find(row=>row.promptId===id),files=imageOutputFiles(job),file=files[id===work.selectedId?work.file:0]||files[0];
    if(!job||!file)return null;
    const {environmentId:sourceEnvironmentId,promptId,fileIndex}=imageFileTarget(composerJobEnvironment(work,id),job,file);
    return {key:promptId+':'+fileIndex,url:file.url,origin:{promptId,fileIndex,...(sourceEnvironmentId===work.environmentId?{}:{sourceEnvironmentId})},job:id};
  }
  /** The change under way, with the picture it is made to. */
  get making(){
    const {selected,dispatching}=this.s,{asked}=this;
    if(dispatching&&asked)return {step:asked.step,picture:this.pictureOf(asked.step.from)};
    const step=selected&&this.fix.steps[selected.promptId];
    return step&&imageActive(selected)?{step,picture:this.pictureOf(step.from)}:null;
  }
  /** The picture on the stage. */
  get shown(){return this.host.elsewhere()?null:this.pictureOf(this.s.work.selectedId)}
  /** The box is about the picture, not about the words a new one is made from. */
  get on(){return !this.host.elsewhere()&&!this.fix.writing&&(!!this.making||!!this.shown)}
  /** The picture a change was made to, under the one that came of it. */
  get before(){const step=this.fix.steps[this.s.work.selectedId];return step?this.pictureOf(step.from)?.url||'':''}
  /** Words are there to go back from, to the picture. */
  get waiting(){return !!this.fix.writing&&!!this.shown&&!this.s.busy}
  private get engines(){return this.can?.editing?.spokenEngines||[]}
  private get engine(){const {engine}=this.fix;return engine&&this.engines.includes(engine)?engine:this.engines[0]||''}
  private get held(){const now=this.shown;return now?this.pictures.get(now.key):undefined}

  // ---------- what the picture holds ----------
  private sourceOf(shown:Shown){
    const env=this.s.work.environmentId,key=env+'/'+shown.key;
    let source=this.sources.get(key);
    if(!source){
      source=shown.source?.environmentId===env?Promise.resolve(shown.source):this.tools.source(shown.origin||{sourceId:shown.source!.id,sourceEnvironmentId:shown.source!.environmentId} as never);
      source.catch(()=>this.sources.delete(key));this.sources.set(key,source);
    }
    return source;
  }
  private async readCatalog(){
    const env=this.s.work.environmentId;
    if(!env||this.canFor===env||engineDown(env))return;
    this.canFor=env;
    try{const can=await this.tools.catalog();if(this.canFor===env){this.can=can;if(!can)this.canFor='';this.host.repaint()}}catch(e){this.canFor='';this.host.report(e)}
  }
  /** The parts of the picture are looked for once the hand comes to it or to the box, and never while something is being made. */
  private look(){
    const {shown,s}=this;
    if(!shown||this.finding||this.searched.has(shown.key)||s.busy||engineDown(s.work.environmentId)||!this.can?.selection?.places)return;
    clearTimeout(this.lookTimer);
    this.lookTimer=window.setTimeout(()=>void this.find(shown).catch(e=>this.host.report(e)),220);
  }
  private async hold(shown:Shown){
    const source=await this.sourceOf(shown);
    let picture=this.pictures.get(shown.key);
    if(!picture)this.pictures.set(shown.key,picture=new FixPicture(source));
    return picture;
  }
  private find(shown:Shown){return this.search??=this.lookOver(shown).finally(()=>{this.search=undefined})}
  private async lookOver(shown:Shown){
    if(this.finding||this.s.busy||this.shown?.key!==shown.key)return;
    const {tools}=this;
    this.finding=shown.key;this.searched.add(shown.key);this.host.repaint();
    try{
      const picture=await this.hold(shown);
      await picture.addAll(await tools.places(picture.source),tools.signal);
    }catch(e){if(!tools.signal.aborted){this.searched.delete(shown.key);throw e}}
    finally{
      if(this.finding===shown.key){
        this.finding='';const {press}=this;this.press=undefined;this.host.repaint();
        if(press&&this.shown?.key===shown.key)void this.take(press.x,press.y);
      }
    }
  }
  private async take(x:number,y:number){
    const {shown,held}=this;if(!shown)return;
    const name=held?.at(x,y)||'';
    // A second press on the background, or any press where no part is known, asks for the thing under it.
    if(name&&!(name==='bg'&&this.place==='bg'))return this.choose(name);
    if(this.s.busy||!this.can?.selection?.available)return;
    const {tools}=this;
    this.finding=shown.key;this.host.repaint();
    try{
      const picture=await this.hold(shown),{source}=picture,mask=await tools.pick(source,Math.min(source.width-1,Math.round(x*source.width)),Math.min(source.height-1,Math.round(y*source.height)));
      if(mask&&this.shown?.key===shown.key){await picture.add('mark',mask.url,tools.signal);this.mark=mask.id;this.choose('mark')}
    }catch(e){if(!tools.signal.aborted)this.host.report(e)}
    finally{this.finding='';this.host.repaint()}
  }
  private mark='';

  // ---------- the sentence ----------
  private field(){return this.host.root().querySelector<HTMLTextAreaElement>('.fix-words')}
  private choose(name:string,turn=0){
    if(name!=='paint'&&this.place==='paint'){this.painting=false;this.held?.wipe('paint')}
    this.place=name;this.rolled=turn;this.host.repaint();
    if(!turn)this.field()?.focus({preventScroll:true});
  }
  private roll(way:number){
    const names=['hair','eyes','glasses','face','hat','top','body','bottom','shoes','bg'].filter(name=>this.held?.has(name));
    if(names.length)this.choose(names[(names.indexOf(this.place)+way+names.length)%names.length],way);
  }
  /** Escape takes back one thing at a time. */
  release(){
    if(!this.on||this.making)return false;
    if(this.painting||this.place){this.painting=false;this.held?.wipe('paint');this.place=''}
    else if(this.borrowed)this.borrowed=undefined;
    else return false;
    this.host.repaint();return true;
  }
  private get ready(){return !!this.engine&&!this.s.submissionBlocked&&!this.s.running&&!this.s.loading&&(!!this.words.trim()||!!this.borrowed&&!!this.place)}
  private async go(){
    const {shown,s}=this;if(!shown||this.going||!this.ready||!this.host.usable())return;
    this.going=true;this.peek=null;
    const words=this.words.trim(),{place,borrowed,engine}=this;
    try{
      // New clothes are drawn where the old ones were taken off, so both pictures have to be looked over first.
      if(this.can?.selection?.places&&clothesReplaced({place,words,borrowed:!!borrowed})){
        if(this.finding||!this.searched.has(shown.key))await this.find(shown);
        if(borrowed)await this.tools.places(borrowed.source);
      }
      const {source}=await this.hold(shown),painted=place==='paint'?this.held?.painted():'';
      if(this.shown?.key!==shown.key||!this.ready)return;
      const body=fixRequest({engine,words,place:['mark','paint'].includes(place)?'':place,whole:!!this.fix.whole,source,borrowed:borrowed?.source,characterContext:this.host.character(),
        ...(place==='mark'?{mask:{maskId:this.mark}}:painted?{mask:{maskDataUrl:painted}}:{})});
      const step={from:shown.job,words:words||`${k('가져온','Borrowed')} ${named(place)[0].replace(/^the /,'')}`,place};
      this.asked={words,borrowed,step};
      if(await s.change(body,step)){this.borrowed=undefined;this.words='';this.place='';this.painting=false;this.near=''}
    }catch(e){this.host.report(e)}
    finally{this.going=false}
    this.host.repaint();
  }
  private async stop(){await this.s.stop()}
  // A change that was stopped or failed leaves the picture and the sentence as they were.
  private settle(){
    const {s,fix}=this,{work,selected:job}=s,step=job&&fix.steps[job.promptId];
    if(!step||!job||imageActive(job)||job.status==='complete'||s.canceling)return;
    const id=job.promptId,why=job.status==='failed'||job.status==='error'?job.error:'';
    delete fix.steps[id];fix.tip=fix.steps[step.from]?step.from:'';
    work.jobIds=work.jobIds.filter(row=>row!==id);s.jobs=s.jobs.filter(row=>row.promptId!==id);
    work.selectedId=step.from;work.file=0;this.words=this.asked?.words??step.words;this.borrowed=this.asked?.borrowed;this.asked=undefined;this.place=['mark','paint'].includes(step.place)&&!this.held?.has(step.place)?'':step.place;
    if(why)s.error=typeof why==='string'?why:k('고치지 못했어요','The change could not be made');
    this.host.save();
  }
  private async borrow(){
    const {signal}=this.s,choice=await this.host.chooseAsset?.({mediaType:'image',words:key=>key==='assetsDescription'?k('이 사진의 옷이나 머리, 물건을 지금 그림으로 가져옵니다','Clothes, hair or a thing in it are taken into the picture you have open'):key==='useThis'?k('여기서 가져오기','Take from this one'):undefined});
    const asset=choice&&selectedAsset(choice,'image');if(!asset||signal.aborted)return;
    const source=await this.tools.source({assetId:asset.id});
    if(!signal.aborted){this.borrowed={source,url:'/api/gallery/images/'+encodeURIComponent(asset.id)+'/thumbnail'};this.host.repaint();this.field()?.focus()}
  }
  private step(id:string){
    const {s}=this;if(s.busy)return;
    this.empty();s.peek=undefined;s.work.selectedId=id;s.work.file=0;this.host.save();
  }
  /** Back to the words a new picture is made from, and from them to this picture again. */
  write(on:boolean){this.empty();if(on)this.fix.writing=true;else delete this.fix.writing;this.host.save()}

  // ---------- the hand on the picture ----------
  private point(e:MouseEvent){const box=(e.currentTarget as HTMLElement).getBoundingClientRect(),zoom=(e.currentTarget as HTMLElement).currentCSSZoom||1;
    return {x:(e.clientX-box.left)/box.width,y:(e.clientY-box.top)/box.height,left:(e.clientX-box.left)/zoom,top:(e.clientY-box.top)/zoom}}
  private get awake(){return this.on&&!this.making&&!this.s.submissionBlocked&&!this.s.running}
  private follow(part:string,e:MouseEvent,size=0){
    const el=this.host.root().querySelector<HTMLElement>(part);if(!el)return;
    const {left,top}=this.point(e);
    el.style.translate=size?`${left-size/2}px ${top-size/2}px`:`${left+18}px ${top+14}px`;
    if(size)el.style.width=el.style.height=size+'px';
  }
  private ring(e:MouseEvent){const {held}=this;if(held)this.follow('.fix-ring',e,held.brush*2*(e.currentTarget as HTMLElement).offsetWidth/held.width)}
  private move=(e:PointerEvent)=>{
    if(!this.awake)return;
    const {x,y}=this.point(e),{held}=this;
    if(this.painting){this.ring(e);if(e.buttons&1)this.dab(e,true);return}
    this.look();this.follow('.fix-tag',e);
    const near=this.finding?'':held?.at(x,y)||(this.can?.selection?.available?'?':'');
    if(near!==this.near){this.near=near;this.host.repaint()}
  };
  private out=()=>{if(this.near){this.near='';this.host.repaint()}};
  private down=(e:PointerEvent)=>{
    if(!this.awake||e.button!==0)return;
    e.preventDefault();const {x,y}=this.point(e);
    if(this.painting){(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);this.dab(e,false);return}
    if(this.finding||this.can?.selection?.places&&this.shown&&!this.searched.has(this.shown.key)){this.press={x,y};this.look();return}
    void this.take(x,y);
  };
  private up=()=>this.held?.lift();
  private wheel=(e:WheelEvent)=>{if(!this.painting||!this.held)return;e.preventDefault();this.held.resize(e.deltaY);this.ring(e)};
  private dab(e:PointerEvent,moving:boolean){
    const {held}=this;if(!held)return;
    const {x,y}=this.point(e);held.dab(x,y,moving);
    if(this.place!=='paint'){this.place='paint';this.host.repaint()}else this.paintLight();
  }
  private async brush(){
    const {shown}=this;if(!shown)return;
    if(this.painting){this.painting=false;this.held?.wipe('paint');if(this.place==='paint')this.place='';this.host.repaint();return}
    try{await this.hold(shown);this.held?.wipe('paint');this.place='';this.painting=true;this.host.repaint()}catch(e){this.host.report(e)}
  }
  private paintLight(){
    const canvas=this.host.root().querySelector<HTMLCanvasElement>('.fix-light'),{making}=this;if(!canvas)return;
    const held=making?.picture?this.pictures.get(making.picture.key):this.held,name=making?spot(making.step):this.near&&this.near!=='?'?this.near:this.place;
    if(!held||!name)delete canvas.dataset.on;else held.light(canvas,name,making?.16:.5);
  }

  /** After each drawing of the screen. */
  updated(){
    if(this.on)void this.readCatalog();
    this.settle();this.paintLight();
  }

  // ---------- views ----------
  /** Over the picture: the light on its parts, what the hand is on, and the light that runs while a part is changed. */
  over(){
    if(!this.on)return nothing;
    const {making,near,painting}=this,held=making?.picture&&this.pictures.get(making.picture.key),beam=making?held?.shape(spot(making.step))||'none':'';
    const tag=this.finding?k('고칠 곳 찾는 중','Finding what can be changed'):near==='?'?k('누르면 고릅니다','Press to pick it'):near==='bg'&&this.place==='bg'?k('이 물건만','Only this thing'):near?named(near)[0]:'';
    const peek=this.peek===null?null:this.pictureOf(this.peek);
    return html`<div class="fix-over" ?data-paint=${painting} ?data-awake=${this.awake} @pointermove=${this.move} @pointerleave=${this.out} @pointerdown=${this.down} @pointerup=${this.up} @pointercancel=${this.up}
        @wheel=${{passive:false,handleEvent:this.wheel}} @click=${(e:Event)=>e.stopPropagation()}>
      ${peek?html`<img class="fix-peek" src=${peek.url} alt="">`:nothing}
      <canvas class="fix-light"></canvas>
      ${making?html`<div class="fix-beam" style=${styleMap({maskImage:beam})}></div>`:nothing}
      <span class="fix-tag" ?data-on=${!!tag&&!painting&&!making}>${tag}</span><i class="fix-ring"></i></div>`;
  }
  trail(){
    const {fix,s}=this,id=s.work.selectedId,trail=trailOf(fix,id);
    if(trail.length<2)return nothing;
    const at=trail.indexOf(id),from=Math.max(1,trail.length-6);
    return html`<nav class="fix-trail" aria-label=${k('고친 순서','Order of changes')} @pointerleave=${()=>{if(this.peek!==null){this.peek=null;this.host.repaint()}}}>
      ${trail.map((step,n)=>n&&n<from&&n!==at?nothing:html`${n?html`<i></i>`:nothing}<button type="button" aria-current=${n===at?'step':nothing} ?data-ahead=${n>at} ?disabled=${s.busy}
        title=${fix.steps[step]?.words||nothing} @pointerenter=${()=>{this.peek=n===at?null:step;this.host.repaint()}} @focus=${()=>{}} @click=${()=>{this.peek=null;this.step(step)}}>${n?stepName(fix.steps[step].words):k('처음 그림','First picture')}</button>`)}</nav>`;
  }
  box(){
    const {making,s}=this,place=making?making.step.place:this.place,words=making?making.step.words:this.words,[noun,ending]=place?named(place,words):[],{borrowed}=this,finish=this.host.finish();
    const list=place&&!words&&!borrowed&&!making?HINTS[place]?.()||[]:[];
    return html`<div class="fold fix-hints" ?data-open=${list.length>0}><div>${list.map((text,n)=>html`<button type="button" style=${styleMap({'--i':String(n)})} @click=${()=>{this.words=text;this.host.repaint();this.field()?.focus()}}>${text}</button>`)}</div></div>
      <div class="ask" ?data-making=${!!making}>
        ${borrowed?html`<button type="button" class="fix-from" title=${k('이 사진은 빼기','Leave this picture out')} @click=${()=>{this.borrowed=undefined;this.host.repaint()}}><img src=${borrowed.url} alt=${k('가져올 사진','The picture to take from')}></button>`:nothing}
        ${place?html`<div class="fix-place" role="spinbutton" tabindex=${making?-1:0} aria-label=${k('고칠 곳','What to change')} aria-valuetext=${noun!} title=${k('휠로 다른 곳','Wheel for another part')}
            @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();if(!making)this.roll(Math.sign(e.deltaY))}}}
            @keydown=${(e:KeyboardEvent)=>{const way=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;if(way&&!making){e.preventDefault();this.roll(way)}}}>
            ${keyed(place,html`<span class="fix-noun" data-turn=${this.rolled}>${noun}</span>`)}${ending}
            ${making?nothing:html`<button type="button" aria-label=${k('고칠 곳 빼기','Any part')} @click=${()=>{this.release();this.field()?.focus()}}>×</button>`}</div>`:nothing}
        <textarea class="prompt fix-words" rows="1" maxlength="8000" aria-label=${k('바꿀 내용','What to change')} ?readonly=${!!making||s.dispatching} .value=${live(words)}
          placeholder=${borrowed?place?k('이 사진의 것으로 바꿔요','taken from this picture'):k('이 사진에서 무엇을 가져올까요?','What should come from this picture?'):place?k('어떻게 바꿀까요?','how should it be?'):k('그림을 짚거나, 바꿀 것을 적어 주세요','Point at the picture, or say what to change')}
          @focus=${()=>this.look()} @input=${(e:Event)=>{this.words=(e.target as HTMLTextAreaElement).value;this.host.repaint()}}
          @keydown=${(e:KeyboardEvent)=>{
            if(e.isComposing)return;
            if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void this.go()}
            else if(e.key==='Backspace'&&!words&&place&&!making){e.preventDefault();this.release()}
          }}></textarea>
        ${making||words||place||borrowed?nothing:finish?html`<button type="button" class="fix-again fix-finish" @click=${()=>finish.run().catch(this.host.report)}>${finish.label}</button>`:!this.host.canRepeat()?nothing:html`<button type="button" class="fix-again" title=${k('처음 쓴 글로 새 그림을 만듭니다','Makes a new picture from the first words')} @click=${()=>this.host.again()}>${k('한 장 더','One more')}</button>`}
        ${making||s.running?html`<button type="button" class="run fix-stop" ?disabled=${s.canceling||s.dispatching||!s.stoppable} @click=${()=>this.stop().catch(this.host.report)}>${k('멈추기','Stop')}</button>`:
          html`<button type="button" class="run" ?disabled=${!this.ready} @click=${()=>void this.go()}>${s.dispatching?k('보내는 중','Sending'):k('고치기','Change')}</button>`}</div>`;
  }
  line(trailing:unknown){
    const {engines,engine,place,fix}=this,free=!this.s.busy,own=place==='mark'||place==='paint';
    return html`<div class="how"><nav class="chips">
      ${engines.length>1?html`<span class="fix-engine"><i class="model-ready" data-ready="true"></i><awiw-word-menu quiet .label=${ENGINE_NAMES[engine]} .value=${engine} ?disabled=${!free} .options=${engines.map(id=>({id,label:ENGINE_NAMES[id]}))}
        @awiw-pick=${(e:CustomEvent<{value:string}>)=>{fix.engine=e.detail.value;this.host.save()}}></awiw-word-menu></span>`:
        engine?html`<span class="fix-engine"><i class="model-ready" data-ready="true"></i>${ENGINE_NAMES[engine]}</span>`:
        this.can?html`<button type="button" class="fix-prepare" @click=${()=>this.host.hub(this.s.work.environmentId)}>${k('고치는 모델 준비하기','Get a model for changing')}</button>`:nothing}
      ${own?nothing:html`<button type="button" aria-pressed=${!fix.whole} ?disabled=${!free} title=${k('고친 곳 말고는 원래 그림 그대로 둡니다. 전체 분위기를 바꿀 때는 끄세요','Everything but the change stays as it was. Switch it off to change the whole mood')}
        @click=${()=>{if(fix.whole)delete fix.whole;else fix.whole=true;this.host.save()}}>${fix.whole?k('전체가 함께 바뀌게','Let all of it change'):k('나머지는 그대로','Keep the rest')}</button>`}
      <button type="button" aria-pressed=${this.painting} ?disabled=${!free} title=${k('붓으로 칠한 곳만 고칩니다. 휠로 붓 크기를 바꿉니다','Changes only what you paint. The wheel changes the brush')} @click=${()=>void this.brush()}>${k('칠해서 고르기','Paint the spot')}</button>
      ${this.host.chooseAsset?html`<button type="button" ?disabled=${!free} title=${k('그 사진의 옷이나 물건을 이 그림으로 가져옵니다','Takes clothes or a thing from that picture into this one')} @click=${()=>this.borrow().catch(this.host.report)}>${k('다른 사진에서 가져오기','Take from another picture')}</button>`:nothing}
      <button type="button" @click=${()=>this.host.leave()}>${k('처음 쓴 글로','To the first words')}</button></nav>${trailing}</div>`;
  }
}

export const fixStyles=css`
  .dock[data-fix] {width:min(980px,100% - 56px);--box-light:var(--create-word)}
  .result-frame[data-before]>.result {background:var(--before) center/100% 100%}
  .fix-over {position:absolute;inset:0;border-radius:inherit;touch-action:none}
  .fix-over[data-awake] {cursor:crosshair}
  .fix-over[data-paint] {cursor:none}
  .fix-over>:is(img,canvas,.fix-beam) {position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;pointer-events:none}
  .fix-light {opacity:0;transition:opacity .28s}
  .fix-light[data-on] {opacity:1}
  .fix-tag {position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;font-size:var(--font-size-create-add);font-weight:700;letter-spacing:-.02em;text-shadow:var(--shadow-fix-tag);opacity:0;transition:opacity .2s}
  .fix-tag[data-on] {opacity:1}
  .fix-over:not(:hover) .fix-tag {opacity:0}
  .fix-ring {display:none;position:absolute;left:0;top:0;border-radius:var(--radius-pill);pointer-events:none;box-shadow:var(--shadow-fix-ring)}
  .fix-over[data-paint]:hover .fix-ring {display:block}
  .fix-beam {overflow:hidden;mask-size:100% 100%}
  .fix-beam::before {content:'';position:absolute;inset:-20%;background:var(--fix-beam);translate:0 0;opacity:.35}
  .fix-trail {position:absolute;left:0;right:0;bottom:calc(100% + 2px);display:flex;align-items:center;justify-content:center;height:36px;font-size:var(--font-size-create-add);color:var(--create-dim)}
  .fix-trail button {padding:4px 2px;white-space:nowrap;transition:color .25s,opacity .25s}
  .fix-trail button:hover:enabled {color:var(--create-paper)}
  .fix-trail [aria-current] {color:var(--create-paper);font-weight:680}
  .fix-trail [data-ahead] {opacity:.5}
  .fix-trail i {flex:0 1 26px;height:1px;margin:0 9px;background:var(--create-dim)}
  .fix-hints>div {display:flex;flex-wrap:wrap;gap:0 24px;padding-inline:28px;font-size:var(--font-size-create-choice);font-weight:600;letter-spacing:-.015em;color:var(--create-muted)}
  .fix-hints button {line-height:1.7;margin-top:14px;transition:color .2s,translate .35s var(--ease-motion)}
  .fix-hints button:hover {color:var(--create-word);translate:0 -2px}
  .fix-place {margin-right:-10px;flex:none;display:flex;align-items:center;height:36px;font-size:var(--font-size-create-ask);font-weight:500;letter-spacing:-.02em;color:var(--create-muted);cursor:ns-resize;touch-action:none}
  .fix-noun {color:var(--create-word);font-weight:680}
  .fix-place button {width:22px;margin-left:4px;color:var(--create-dim);opacity:0;transition:opacity .2s}
  .fix-place:is(:hover,:focus-within) button {opacity:1}
  .fix-from {flex:none;width:44px;height:44px;border-radius:var(--radius-12);overflow:hidden}
  .fix-from img {width:100%;height:100%;object-fit:cover;transition:opacity .2s}
  .fix-from:hover img {opacity:.45}
  .fix-again {flex:none;padding:0 10px;color:var(--create-muted);font-size:var(--font-size-create-add);font-weight:600}
  .fix-again:hover {color:var(--create-paper)}
  .fix-again.fix-finish {color:var(--color-accent)}
  .how .to-fix {color:var(--create-word)}
  .dock[data-fix] .ask {padding-bottom:16px}
  /* The words offered open into the space under the picture, so the picture keeps its size under the hand. */
  .dock[data-fix] {transition:margin-top var(--duration-slow) var(--ease-motion)}
  .dock[data-fix]:has(.fix-hints[data-open]) {margin-top:-45px}
  .ask>* {transition:opacity .3s}
  .ask[data-making]>:not(.run) {opacity:.45}
  .ask .run.fix-stop {background:color-mix(in srgb,var(--create-paper) 12%,transparent);color:var(--create-paper)}
  .fix-engine {display:flex;align-items:center;gap:7px;flex:none}
  .how [aria-pressed=true] {color:var(--create-word)}
  .how .fix-prepare {color:var(--create-warning)}
  @keyframes over-it {from {opacity:0}}
  @keyframes run-over {from {translate:-70% 0} to {translate:70% 0}}
  @keyframes come-in {from {opacity:0;translate:-10px 0}}
  @keyframes turn-down {from {translate:0 18px;opacity:0}}
  @keyframes turn-up {from {translate:0 -18px;opacity:0}}
  @container style(--motion:full){
    .result-frame[data-before]>.result {animation:none}
    .fix-peek {animation:over-it .3s}
    .fix-beam {animation:over-it .3s}
    .fix-beam::before {opacity:1;animation:run-over 1.35s infinite cubic-bezier(.45,0,.55,1)}
    .fix-trail button:last-child {animation:come-in .6s var(--ease-motion)}
    .fix-hints button {animation:rise .45s var(--ease-motion) backwards;animation-delay:calc(var(--i) * 30ms)}
    .fix-noun[data-turn="1"] {animation:turn-down .35s var(--ease-motion)}
    .fix-noun[data-turn="-1"] {animation:turn-up .35s var(--ease-motion)}
  }
`;
