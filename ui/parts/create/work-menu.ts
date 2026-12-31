import {css,html,nothing} from 'lit';
import {ref} from 'lit/directives/ref.js';
import {reviewChip} from '../reminique/review-chip.ts';
import {pairStar} from '../reminique/pair-style.ts';
import {renameInPlace} from '../../../shared/rename-in-place.js';
import {koEn} from '../../../shared/i18n.js';
import {isDefaultWorkTitle,tabTitle,workText as label} from '../../../shared/creation-text.js';
import {workFace} from './work-wall.ts';
import type {WallHost,WallWork,WorkWall} from './work-wall.ts';
import {composerWorks} from '../../data/composer-works.ts';
import type {Known} from '../../data/composer-works.ts';

type Row={id:string;title:string;savedAt?:string;updatedAt:string;saveKind?:string;snapshot?:{jobIds?:string[]}};
type Command='new'|'open'|'choose'|'delete'|'duplicate'|'save'|'retry'|'dismiss';
type Works={
  list(query:string):Row[];current():Row|undefined;getActiveId():string;blocked():boolean;titleBlocked?():boolean;
  /** Something was made in it, or it was kept on purpose. Otherwise it is only writing that was left off. */
  isMade(row:Row):boolean;
  getSaveStatus():{phase:string;message:string;canRetry:boolean;recoveredCount?:number};
  readonly listing:boolean;
  trash?:WallHost['trash'];
  /** What is removed goes to a trash, and comes back from there. */
  bringBack?(id:string):Promise<unknown>;
  hideTools?:boolean;
  tools?():ReturnType<typeof html>;
  shortcuts?():ReturnType<typeof html>;
  action(command:Command,id?:string):Promise<unknown>;
  rename(title:string,id?:string):Promise<unknown>;
  fail(reason:unknown):void;
};
type Kind={
  /** The sentence of a work nothing was made in yet. */
  sentence:(row:Row)=>string;
  /** What the works are known by: asked from the server for the kinds it keeps, or said by the screen itself. */
  kind?:string;known?:(row:Row)=>Known|undefined;
  /** What a new one is called, when it is not "New work". */
  fresh?:()=>string;
};
type Note={text:string;undo:()=>void;end:()=>void};
const k=koEn,STEP=8,WAIT=6000;
/** Writing left off with nothing written: only its settings were changed. */
const words=(text:string)=>text&&!isDefaultWorkTitle(text)?text:k('글 없이 설정만','Settings only');

/** The name and the works of a Create or Edit screen: the pill at the top, the strip at the left and the wall they open.
    The document owner, including Video or Character Studio, supplies actions and rows; nothing of a work is kept here. */
/** A try that ended without a result. */
export const stopped=(job?:{status?:string}|null)=>/^(failed|cancell?ed|interrupted)$/.test(job?.status||'');

export class WorkMenu{
  private offer?:HTMLElement;
  private works?:Works;
  private known:Record<string,Known>={};
  private asked='';
  private asking=false;
  /** Removed on screen; really removed when the note that can take it back has gone. */
  private leaving=new Set<string>();
  private note?:Note;
  private noteTimer?:number;
  private again?:number;
  private tries=0;
  /** The hand-pressed save last answered, and whether its answer still stands. */
  private saved={at:'',said:false};
  private room=0;
  private bar?:HTMLElement;
  private repaint:()=>void;
  private about:Kind;
  constructor(repaint:()=>void,about:Kind){this.repaint=repaint;this.about=about}
  showOffer=(offer?:HTMLElement,review?:{idea:string;token:string})=>{
    if(this.offer===offer)return;
    if(offer&&review){
      const chip=reviewChip(review.idea,review.token);
      if(chip)offer.insertBefore(chip,offer.lastChild);
    }
    this.offer=offer;this.repaint();
  };
  private hold=(element?:Element)=>{if(element)this.bar=element as HTMLElement};
  private get root(){return this.bar?.getRootNode() as ShadowRoot|undefined}
  private get wall(){return this.root?.querySelector<WorkWall>('awiw-work-wall')}
  get open(){return !!this.wall?.open}
  private rows(query=''){return this.works!.list(query).filter(row=>!this.leaving.has(row.id))}
  /** An empty new work is open, or one whose words were all taken out again: there is nothing to leave for another new one. */
  private get blank(){
    const row=this.works!.current();if(!row||!this.rows().some(one=>one.id===row.id))return true;
    const text=this.about.sentence(row);return !this.isWork(row)&&(!text||isDefaultWorkTitle(text));
  }
  private made(query=''){return this.rows(query).filter(this.isWork)}
  private isWork=(row:Row)=>this.works!.isMade(row)&&!this.of(row)?.unmade;
  private of=(row:Row)=>this.about.known?.(row)??this.known[row.id];
  /** Asked again whenever a work got or lost a result. */
  private learn(done:unknown){
    // A result just made is taken into the Library a moment later: asked for again until then, but not for ever.
    const {kind}=this.about;if(!kind||this.asking)return;
    const key=this.rows().filter(row=>this.works!.isMade(row)).map(row=>row.id+(row.snapshot?.jobIds?.length||0)).join()+'|'+done;
    if(key===this.asked)return;
    this.asking=true;
    void composerWorks.faces(kind).then(known=>{
      this.known=known;this.asked=key;clearTimeout(this.again);
      this.tries=[...Object.values(known)].some(one=>one.waiting)?this.tries+1:0;
      if(this.tries&&this.tries<=8)this.again=window.setTimeout(()=>{this.asked='';this.repaint()},2500);
    },()=>{this.asked=key}).finally(()=>{this.asking=false;this.repaint()});
  }
  private get newName(){return this.about.fresh?.()||k('새 작업','New work')}
  private act=(name:Command,id?:string)=>this.works!.action(name,id).catch(this.works!.fail);
  private say(text:string,undo:()=>void,end=()=>{}){
    this.endNote();
    this.note={text,undo,end};
    this.noteTimer=window.setTimeout(()=>{this.endNote();this.repaint()},WAIT);this.repaint();
  }
  private endNote(){clearTimeout(this.noteTimer);const note=this.note;this.note=undefined;note?.end()}
  /** The screen closes: what was removed goes now. */
  leave(){this.endNote();clearTimeout(this.again);for(const other of this.root?.querySelectorAll<HTMLElement>('main>[inert]')||[])other.inert=false}
  private undo=()=>{clearTimeout(this.noteTimer);const note=this.note;this.note=undefined;note?.undo();this.repaint()};
  /** A new work. Words that were being written stay among the writing left off, and can be taken straight back. */
  fresh=async()=>{
    const id=this.works!.getActiveId(),wrote=!this.blank&&!this.isWork(this.works!.current()!);
    if(await this.act('new')===false||!wrote)return;
    this.say(k('쓰던 글은 “쓰다 만 글”에 뒀어요','What you were writing is kept under “left unfinished”'),()=>void this.act('choose',id));
  };
  private remove=async(id:string,text:string)=>{
    const works=this.works!;
    // The open work gives its place to a new one first.
    if(id===works.getActiveId()&&await this.act('new')===false)return;
    this.endNote();
    if(works.bringBack){
      if(await this.act('delete',id)!==false)this.say(text,()=>void works.bringBack!(id).then(this.repaint,works.fail));
      return;
    }
    this.leaving.add(id);
    this.say(text,()=>{this.leaving.delete(id)},()=>{void this.act('delete',id).then(()=>{this.leaving.delete(id);this.repaint()})});
  };
  private host:WallHost={
    made:()=>[],started:()=>[],current:()=>'',blocked:()=>false,seat:()=>undefined,open:async()=>false,fresh:()=>void this.fresh(),
    rename:(id,title)=>this.works!.rename(title,id).then(()=>this.repaint(),this.works!.fail),
    remove:(id,title)=>void this.remove(id,this.works!.bringBack?k(`“${title}”을(를) 휴지통으로 옮겼어요`,`“${title}” moved to trash`):k(`“${title}” 작업을 지웠어요. 만든 것은 라이브러리에 남아 있어요`,`“${title}” deleted. What it made stays in the Library`)),
    newName:'',discard:id=>void this.remove(id,k('글을 버렸어요','Writing discarded')),kept:false,listing:false,
  };
  private wallHost(works:Works){
    return Object.assign(this.host,{
      made:(query:string)=>(works.trash?.open?works.list(query):this.made(query)).map(row=>({id:row.id,title:row.title,at:row.savedAt||row.updatedAt,known:this.of(row)}) as WallWork),
      started:(query:string)=>this.rows(query).filter(row=>!this.isWork(row)&&row.id!==works.getActiveId()).map(row=>({id:row.id,text:words(this.about.sentence(row))})),
      current:()=>works.getActiveId(),blocked:()=>works.blocked(),seat:this.seat,trash:works.trash,kept:!!works.bringBack,newName:this.newName,listing:works.listing,
      open:(id:string)=>this.act('choose',id),
    });
  }
  private seat=(id:string)=>{
    const root=this.root,find=(query:string)=>root?.querySelector<HTMLElement>(query)?.getBoundingClientRect();
    const strip=id===''?find('.strip-new:not([data-idle])')||find('[data-cwb-pill]'):find(`.strip-work[data-work="${CSS.escape(id)}"] :is(img,awiw-sound-shape,.no-face)`);
    return strip||(id===this.works?.getActiveId()?find('main :is(.result,[data-work-picture])')||find('[data-cwb-pill] :is(img,awiw-sound-shape,.no-face)'):undefined);
  };
  private toggle=(on?:boolean)=>{
    const opening=on??!this.open;
    if(opening)void this.act('open');
    else this.works?.trash?.open&&this.works.trash.toggle();
    this.wall?.show(opening);
  };
  private focus(event:KeyboardEvent){
    const menu=event.currentTarget as HTMLElement;
    const buttons=Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const index=buttons.indexOf(event.target as HTMLButtonElement);
    const to=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      event.key==='ArrowUp'?(index-1+buttons.length)%buttons.length:event.key==='ArrowDown'?(index+1)%buttons.length:null;
    if(to!==null&&buttons[to]){event.preventDefault();buttons[to].focus()}
  }
  /** Only a save pressed by hand is answered; saving by itself says nothing. */
  private answer(at:string){
    if(!at||at===this.saved.at||Date.now()-Date.parse(at)>15000)return;
    this.saved={at,said:true};
    setTimeout(()=>{if(this.saved.at===at){this.saved.said=false;this.repaint()}},2200);
  }
  /** `done` changes whenever a try of this work ended, with a result or without one (`stopped`). */
  view(works:Works,readOnly=false,done:unknown=''){
    this.works=works;this.learn(done);
    const current=works.current(),id=works.getActiveId(),locked=works.blocked(),status=works.getSaveStatus(),made=!!current&&this.isWork(current);
    this.answer(status.phase==='saved'&&current?.saveKind==='manual'&&current.savedAt||'');
    // Recovered copies are a note to read when wanted, behind a small mark; only trouble speaks up by itself.
    const recovered=status.phase!=='error'&&!!status.recoveredCount;
    const titleLocked=works.titleBlocked?.()??locked;
    const dismiss=(event:Event)=>(event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]')?.hidePopover();
    const item=(key:Command,title:string,icon:string)=>html`<button ?disabled=${locked||readOnly} @click=${(e:Event)=>{dismiss(e);void this.act(key)}}>
      <span aria-hidden="true">${icon}</span>${title}</button>`;
    const face=made?this.of(current!)?.faces[0]:undefined;
    return html`<header class="work-bar" ${ref(this.hold)} ?data-wall=${this.open}>
      <div class="work-title"><button data-cwb-pill aria-expanded=${this.open} ?disabled=${titleLocked} title=${k('작업 모두 보기','See all works')} @click=${()=>this.toggle()}>
        <i class="work-face">${workFace(face)}</i><strong ?data-writing=${!this.open&&!made&&!this.blank}>${this.open?k('모든 작업','All works'):made?tabTitle(current!.title):this.blank?this.newName:words(this.about.sentence(current!))}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
        ${recovered?html`<button class="work-note" aria-label=${label('recoveryDetails')} title=${label('recoveryDetails')} popovertarget="work-note">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3M10 6.4v.1"/></svg></button>`:nothing}</div>
      ${recovered?html`<aside class="work-menu work-list" id="work-note" popover="auto"><p role="status">${status.message}</p>
        <button @click=${(e:Event)=>{dismiss(e);void this.act('dismiss')}}>${k('확인했어요','Got it')}</button></aside>`:nothing}
      ${status.message&&!recovered?html`<span class="work-alert" role="status">${status.message}
        ${status.canRetry?html`<button @click=${()=>this.act('retry')}>${k('다시 시도','Retry')}</button>`:nothing}</span>`:nothing}
      ${this.saved.said?html`<span class="work-saved" role="status">${k('저장했어요','Saved')}</span>`:nothing}
      ${works.hideTools?nothing:html`<div class="work-tools">
        ${works.shortcuts?.()}
        <button aria-label=${k('작업 메뉴','Work menu')} popovertarget="work-actions">···</button>
      </div>`}
      ${status.message?nothing:this.offer??nothing}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${titleLocked||!id||readOnly} @click=${(e:Event)=>{dismiss(e);
          renameInPlace(this.root!.querySelector<HTMLElement>('[data-cwb-pill]'),{value:current?.title,label:label('name'),onKeep:next=>{if(works.getActiveId()===id)void works.rename(next).catch(works.fail)}})}}>${label('rename')}</button>
        ${works.tools?works.tools():html`${item('duplicate',label('duplicate'),'⎘')}${item('save',label('save'),'↓')}`}
      </aside>
    </header>
    <awiw-work-wall .host=${this.wallHost(works)} .stamp=${{}} @awiw-wall=${this.repaint}></awiw-work-wall>
    ${this.note?html`<div class="work-undo" role="status"><span>${this.note.text}</span><button @click=${this.undo}>${k('되돌리기','Undo')}</button></div>`:nothing}`;
  }
  allButton(){return html`<button class="strip-all" @click=${()=>this.toggle(true)}>${k('전체 보기','See all')} · ${this.made().length}</button>`}
  /** The strip at the left: a new work, what this one made (`own`), then the other works by what they made last, as many as fit.
      Sounds stand there by name; pictures and clips speak for themselves. */
  strip(works:Works,own:unknown,named=false){
    this.works=works;
    // A work whose results are gone says nothing as a picture; it stands on the wall.
    const others=this.made().filter(row=>row.id!==works.getActiveId()&&(named||!this.of(row)||this.of(row)!.faces.length)),locked=works.blocked();
    return html`<button class="strip-new" ?data-idle=${this.blank} ?disabled=${locked} @click=${this.fresh}>${k('＋ 새 작업','＋ New work')}</button>
      <div class="strip-own">${own}</div>
      <div class="strip-works" ?data-named=${named} ${ref(this.measure)}>${others.slice(0,this.room).map(row=>{const title=tabTitle(row.title);
        return html`<button class="strip-work" data-work=${row.id} title=${title} aria-label=${title} ?disabled=${locked} @click=${()=>this.act('choose',row.id)}>${workFace(this.of(row)?.faces[0])}${named?html`<b>${title}</b>`:nothing}</button>`})}</div>
      ${this.allButton()}`;
  }
  private measured?:ResizeObserver;
  private measure=(element?:Element)=>{
    this.measured?.disconnect();this.measured=undefined;
    // It is not on the page yet at this moment.
    if(element)queueMicrotask(()=>element.isConnected&&this.watch(element as HTMLElement));
  };
  private watch(list:HTMLElement){
    const rail=list.parentElement!;
    const fit=()=>{
      const step=(list.querySelector<HTMLElement>('.strip-work')?.offsetHeight||(list.dataset.named===undefined?rail.clientWidth:44))+STEP;
      const room=Math.max(0,Math.floor((rail.clientHeight-list.offsetTop-34)/step));
      if(room!==this.room){this.room=room;this.repaint()}
    };
    this.measured?.disconnect();this.measured=new ResizeObserver(fit);this.measured.observe(rail);
    for(const child of rail.children)if(child!==list)this.measured.observe(child);
    fit();
  }
}

export const workStyles=css`
  ${pairStar}
  :host {--work-inset:20px}
  @media (min-width:721px) and (min-height:860px){
    :host {--work-inset:69px}
  }
  .work-bar { position:absolute; top:16px; left:var(--work-inset); right:20px; display:flex; align-items:center; justify-content:space-between; gap:12px; z-index:var(--layer-work-bar); pointer-events:none; }
  .work-bar>* { pointer-events:auto }
  .work-title,.work-tools,.work-menu,.rwc-offer { background:color-mix(in srgb,var(--create-surface) 74%,transparent); color:var(--create-paper); border:1px solid var(--create-line); border-radius:var(--radius-12); box-shadow:var(--shadow-create-float); padding:2px; backdrop-filter:blur(24px) }
  .work-title button,.work-tools button,.work-menu button,.rwc-offer button {display:flex; align-items:center; gap:8px; padding-inline:11px; height:32px; font-size:var(--font-size-create-body);border-radius:var(--radius-8)}
  [data-cwb-pill] {anchor-name:--work-pill}
  .work-title strong {max-width:30vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:var(--weight-medium)}
  .work-title [data-writing] {max-width:220px;color:var(--create-muted)}
  .work-title {display:flex;align-items:center}
  .work-title [data-cwb-pill] {height:38px;padding-inline:4px 12px;gap:10px}
  .work-title svg {transition:rotate var(--duration-slow) var(--ease-motion)}
  [data-wall] .work-title svg {rotate:180deg}
  [data-wall]>:not(.work-title,.work-alert) {display:none}
  .work-face {flex:none;width:30px;height:30px;border-radius:var(--radius-8);overflow:hidden}
  :is(.work-face,.strip-work)>:is(img,video,.no-face,awiw-sound-shape) {display:block;width:100%;height:100%;object-fit:cover}
  .work-face .no-face,.strip-new {background:var(--wall-sheet)}
  .strip-work {background:var(--create-surface)}
  .work-undo {position:absolute;z-index:var(--layer-work-undo);top:24px;left:50%;translate:-50% 0;display:flex;gap:18px;max-width:46%;font-size:var(--font-size-15);font-weight:var(--weight-medium)}
  .work-undo span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .work-undo button {flex:none;color:var(--color-accent)}
  /* The strip at the left: a new work, this one's results, then the other works by what they made last. */
  .work-strip {position:absolute;text-align:start;z-index:var(--layer-create-settings);left:var(--work-inset);top:70px;bottom:10px;display:flex;flex-direction:column;gap:8px;width:min(11cqw,104px)}
  .work-strip:has(>[data-named]) {width:min(17cqw,176px)}
  .strip-new {flex:none;height:42px;border-radius:var(--radius-10);text-align:center;font-size:var(--font-size-create-body);font-weight:var(--weight-medium)}
  .strip-new[data-idle] {height:0;margin-bottom:-8px;opacity:0;visibility:hidden}
  .strip-new:hover:enabled {filter:brightness(1.35)}
  .strip-own {flex:0 1 auto;display:flex;flex-direction:column;gap:8px;min-height:0;max-height:64%;padding:2px;margin:-2px;overflow:hidden auto;scrollbar-width:none}
  .strip-own:not(:empty) {margin-bottom:14px}
  .strip-works {flex:none;display:flex;flex-direction:column;gap:8px}
  .strip-work {flex:none;width:100%;aspect-ratio:1;border-radius:var(--radius-10);overflow:hidden;filter:brightness(.82);transition:filter var(--duration-fast)}
  .strip-work:hover:enabled {filter:none}
  .strip-works[data-named] .strip-work {display:flex;align-items:center;gap:10px;height:44px;aspect-ratio:auto;padding:0 8px 0 0;filter:none}
  [data-named] .strip-work:hover {background:var(--create-line)}
  [data-named] .strip-work>:first-child {flex:none;width:44px;border-radius:var(--radius-8)}
  [data-named] .strip-work .no-face {display:none}
  [data-named] .strip-work>b:last-child {padding-inline-start:10px}
  [data-named] .strip-work>:not(.no-face)+b {padding:0}
  .strip-work b {min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:var(--font-size-13);font-weight:500;color:var(--create-muted)}
  .strip-all {flex:none;padding:4px 0;text-align:start;font-size:var(--font-size-12);font-weight:var(--weight-medium);color:var(--create-paper);opacity:.72}
  .strip-all:hover {opacity:1}
  /* Renaming in place (shared/rename-in-place.js): the name becomes a soft filled field of the same height. */
  .cwb-rename {all:unset;box-sizing:border-box;height:32px;min-width:220px;max-width:min(520px,40vw);padding:0 14px;border-radius:var(--radius-8);background:color-mix(in srgb,var(--create-paper) 10%,transparent);color:var(--create-paper);font-size:var(--font-size-create-body);font-weight:var(--weight-medium)}
  .cwb-rename:focus {outline:1px solid color-mix(in srgb,var(--color-accent) 55%,transparent);outline-offset:-1px}
  .rwc-offer {position:absolute;right:0;top:calc(100% + 8px);display:flex;align-items:center;gap:4px;max-width:min(100%,460px)}
  .rwc-apply,.rwc-variation {min-width:0}
  @keyframes cwb-rename-in {from {opacity:0;scale:.97}}
  @keyframes composer-work-menu-in {from {opacity:0;translate:0 -4px;scale:.97}}
  @container style(--motion:full) {
    .strip-new {transition:height .45s var(--ease-motion),margin .45s var(--ease-motion),opacity .3s,filter .2s,visibility .45s}
    .work-menu:popover-open,.rwc-offer {animation:composer-work-menu-in var(--duration-fast) var(--ease-motion)}
    .work-undo {animation:composer-work-menu-in var(--duration-base) var(--ease-motion)}
    .cwb-rename {animation:cwb-rename-in .25s var(--ease-motion)}
  }
  .rwc-apply span {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rwc-apply strong {white-space:nowrap;color:var(--color-accent)}
  .rwc-variation {max-width:35%;color:var(--create-paper);background:var(--create-panel);font-size:var(--font-size-create-compact);border-radius:var(--radius-8)}
  .rwc-dismiss {flex:none}

  .work-alert {position:absolute;top:calc(100% + 8px);left:0;max-width:min(480px,72%);padding:7px 12px;border-radius:var(--radius-8);background:var(--create-panel);font-size:var(--font-size-create-compact);overflow-wrap:anywhere}
  .work-alert button {margin-left:10px;color:var(--color-accent)}
  .work-saved {align-self:center;padding-inline:14px;font-size:var(--font-size-create-compact);font-weight:var(--weight-medium);color:var(--create-muted)}
  .work-title .work-note {padding-inline:9px;color:var(--create-muted)}
  .work-menu p {margin:6px 10px 10px;line-height:1.5;word-break:keep-all;font-size:var(--font-size-create-compact)}
  .work-tools {display:flex;align-items:center;gap:8px;padding:3px}
  .work-tools button {width:32px;justify-content:center;letter-spacing:.12em;font-weight:700}
  .work-menu {position:fixed; inset:60px auto auto; margin:0; width:min(340px,80vw);padding:8px;max-height:65vh; overflow:auto;background:color-mix(in srgb,var(--create-surface) 94%,transparent);box-shadow:var(--shadow-create-dock)}
  .work-list {position-anchor:--work-pill;left:anchor(left)}
  .more-actions {right:20px;width:200px}
  .work-menu button {padding:0 10px;height:40px;font-size:var(--font-size-create-compact);font-weight:600;gap:10px}
  .work-menu>button {width:100%}
  .work-menu button span {font-size:var(--font-size-18);width:16px}
  .work-bar button:hover {background:var(--create-line)}
`;
