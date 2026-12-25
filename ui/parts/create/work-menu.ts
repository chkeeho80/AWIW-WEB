import { css, html, nothing } from 'lit';
import { reviewChip } from '../reminique/review-chip.ts';
import { pairStar } from '../reminique/pair-style.ts';
import { renameInPlace } from '../../../shared/rename-in-place.js';
import { getLocale, koEn } from '../../../shared/i18n.js';
import { tabTitle, workText as label } from '../../../shared/creation-text.js';

type Row = {id:string; title:string; savedAt?:string; updatedAt:string;saveKind?:string};
type Command = 'new'|'open'|'choose'|'activate'|'delete'|'duplicate'|'save'|'close'|'retry'|'dismiss';
type Works = {
  tabs():Row[]; list(query:string):Row[]; current():Row|undefined; getActiveId():string; blocked():boolean; titleBlocked?():boolean;
  getSaveStatus():{phase:string;message:string;canRetry:boolean;recoveredCount?:number};
  readonly listing:boolean;
  browser?:{title:string;switchLabel:string;trash:boolean;toggle:()=>unknown;close:()=>void;actions:(id:string)=>ReturnType<typeof html>[];error:string};
  savedLabel?:string;
  hideTools?:boolean;
  tools?():ReturnType<typeof html>;
  shortcuts?():ReturnType<typeof html>;
  action(command:Command,id?:string):Promise<unknown>;
  rename(title:string):Promise<unknown>;
  fail(reason:unknown):void;
};

// The document owner, including Video or Character Studio, supplies actions and rows.
// No snapshots are read or kept by the menu.
export class WorkMenu {
  private query='';
  private finding=false;
  private offer?:HTMLElement;
  showOffer=(offer?:HTMLElement,review?:{idea:string;token:string})=>{
    if(this.offer===offer)return;
    if(offer&&review){
      const chip=reviewChip(review.idea,review.token);
      if(chip)offer.insertBefore(chip,offer.lastChild);
    }
    this.offer=offer;this.repaint();
  };
  private repaint:()=>void;
  private describe:(row:Row)=>{metadata:string;summary:string};
  private focus(event:KeyboardEvent){
    const menu=event.currentTarget as HTMLElement;
    const buttons=Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const index=buttons.indexOf(event.target as HTMLButtonElement);
    const to=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      event.key==='ArrowUp'?(index-1+buttons.length)%buttons.length:event.key==='ArrowDown'?(index+1)%buttons.length:null;
    if(to!==null&&buttons[to]){event.preventDefault();buttons[to].focus()}
  }
  constructor(repaint:()=>void,describe:WorkMenu['describe']){this.repaint=repaint;this.describe=describe}
  view(works:Works, allowDelete=true,readOnly=false,surface='image'){
    const current=works.current(), id=works.getActiveId(), locked=works.blocked(), status=works.getSaveStatus();
    // Recovered copies are a note to read when wanted, behind a small mark; only trouble speaks up by itself.
    const note=status.phase!=='error'&&!!status.recoveredCount;
    const browser=works.browser;
    const titleLocked=works.titleBlocked?.()??locked;
    const saved=works.savedLabel||(id&&(status.phase==='pending'?koEn('저장 대기','Pending'):
      status.phase==='saving'?label('saving'):status.phase==='saved'?koEn('저장됨','Saved'):''));
    const act=(name:Command,key?:string)=>works.action(name,key).catch(works.fail);
    const dismiss=(button:HTMLElement)=>button.closest<HTMLElement>('[popover]')?.hidePopover();
    const open=(event:Event,name:string)=>{
      const button=event.currentTarget as HTMLElement;
      dismiss(button);
      const root=button.getRootNode() as ShadowRoot;
      if(name==='rename-work'&&browser&&renameInPlace(root.querySelector<HTMLElement>('[data-cwb-pill]'),{
        value:current?.title,label:label('name'),onKeep:(next:string)=>{if(works.getActiveId()===id)void works.rename(next).catch(works.fail)}
      }))return;
      const dialog=root.querySelector<HTMLDialogElement>('#'+name)!;
      dialog.showModal();
      if(name==='find-work'){
        this.finding=true;this.repaint();dialog.querySelector('input')?.focus();
        void act('open');
      }else{
        const input=dialog.querySelector('input')!;
        input.value=current?.title||'';input.select();
      }
    };
    const item=(key:Command,title:string,icon:string,workId?:string)=>html`<button ?disabled=${locked||readOnly&&(key==='save'||key==='duplicate')}
      @click=${(e:Event)=>{dismiss(e.currentTarget as HTMLElement);void act(key,workId)}}>
      <span aria-hidden="true">${icon}</span>${title}</button>`;
    return html`<header class="work-bar" data-composer-workbar=${surface}>
      <div class="work-title"><button data-cwb-pill popovertarget="open-works" ?disabled=${titleLocked}>
        <strong>${tabTitle(current?.title)}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
      ${saved?html`<small role="status" class="work-state" ?data-pending=${status.phase!=='saved'}>${saved}</small>`:nothing}
        ${note?html`<button class="work-note" aria-label=${label('recoveryDetails')} title=${label('recoveryDetails')} popovertarget="work-note">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3M10 6.4v.1"/></svg></button>`:nothing}</div>
      ${note?html`<aside class="work-menu work-list" id="work-note" popover="auto"><p role="status">${status.message}</p>
        <button @click=${(e:Event)=>{dismiss(e.currentTarget as HTMLElement);void act('dismiss')}}>${koEn('확인했어요','Got it')}</button></aside>`:nothing}
      <aside class="work-menu work-list" id="open-works" popover="auto" @keydown=${this.focus}>
        <h4>${label('works')}</h4>
        ${works.tabs().map(row=>html`<div class="work-row">
          <button ?disabled=${locked} aria-pressed=${row.id===id} @click=${(e:Event)=>{dismiss(e.currentTarget as HTMLElement);void act('activate',row.id)}}>${tabTitle(row.title)}</button>
          <button ?disabled=${locked} aria-label=${label('close',{title:row.title})} @click=${()=>act('close',row.id)}>×</button></div>`)}
        <hr>${item('new',label('new'),'＋')}
        <button @click=${(e:Event)=>open(e,'find-work')}><svg viewBox="0 0 20 20" width="16" height="16"><path d="M2 15V4h6l2 2h6v3H6l-2 7h12l2-7h-2" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="1.5"/></svg>${label('open')}</button>
      </aside>
      ${status.message&&!note?html`<span class="work-alert" role="status">${status.message}
        ${status.canRetry?html`<button @click=${()=>act('retry')}>${koEn('다시 시도','Retry')}</button>`:nothing}</span>`:nothing}
      ${works.hideTools?nothing:html`<div class="work-tools">
        ${works.shortcuts?.()}
        <button aria-label=${koEn('작업 메뉴','Work menu')} popovertarget="work-actions">···</button>
      </div>`}
      ${status.message?nothing:this.offer??nothing}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${titleLocked||!id||readOnly} @click=${(e:Event)=>open(e,'rename-work')}>${label('rename')}</button>
        ${works.tools?works.tools():html`${item('duplicate',label('duplicate'),'⎘')}${item('save',label('save'),'↓')}`}
      </aside>
      <dialog class="work-dialog" id="rename-work" aria-label=${label('rename')}>
        <form @submit=${async (event:SubmitEvent)=>{
          event.preventDefault();
          const form=event.currentTarget as HTMLFormElement;
          if(await works.rename(form.querySelector('input')!.value).catch(works.fail))form.closest('dialog')?.close();
        }}>
          <label>${label('name')}<input maxlength="160" required></label>
          <button type="button" @click=${(e:Event)=>(e.currentTarget as Element).closest('dialog')?.close()}>${label('cancel')}</button>
          <button class="primary">${label('confirm')}</button>
        </form>
      </dialog>
      <dialog class="work-dialog" id="find-work" aria-label=${browser?.title||label('open')} @close=${()=>{
        this.finding=false;this.query='';
        browser?.close();
        this.repaint();
      }}>
        <form method="dialog" class="work-row"><strong>${browser?.title||label('open')}</strong>
          ${browser?html`<button type="button" data-switch-trash ?disabled=${locked} @click=${browser.toggle}>${browser.switchLabel}</button>`:nothing}<button aria-label=${label('cancel')}>×</button></form>
        <input type="search" autofocus .value=${this.query} placeholder=${koEn('작업 찾기','Find a work')}
          @input=${(e:Event)=>{this.query=(e.target as HTMLInputElement).value;this.repaint()}}>
        ${works.listing?label('loading'):nothing}
        ${browser?.error?html`<p role="alert">${browser.error}</p>`:nothing}
        ${this.finding&&!(browser&&works.listing)?this.rows(works,act,allowDelete):nothing}
      </dialog>
    </header>`;
  }
  private rows(works:Works,act:(action:Command,id:string)=>Promise<unknown>,allowDelete:boolean){
    const rows=works.list(this.query),browser=works.browser;
    const date=new Intl.DateTimeFormat(getLocale(),{dateStyle:'medium',timeStyle:'short'});
    return rows.length?rows.map(row=>{
      const info=this.describe(row),when=Date.parse(row.savedAt||row.updatedAt);
      return html`<div class="work-row record">
      <button ?disabled=${works.blocked()||browser?.trash} @click=${async(e:Event)=>{
        const dialog=(e.currentTarget as Element).closest('dialog');
        if(await act('choose',row.id))dialog?.close();
      }}><strong>${tabTitle(row.title)}</strong>
        <small>${label(row.saveKind==='manual'?'manualSaved':'autosaved')} · ${Number.isFinite(when)?date.format(when):''}</small>
        <span>${info.metadata}</span><span>${info.summary}</span></button>
      ${browser?.trash?browser.actions(row.id):allowDelete?html`<button ?disabled=${works.blocked()} @click=${()=>{
        if(confirm(koEn('휴지통으로 옮길까요? ','Move to trash? ')+row.title))void act('delete',row.id);
      }}>${koEn('휴지통','Trash')}</button>`:nothing}
    </div>`}):this.query.trim()?koEn('찾는 작업이 없어요.','No work matches this.'):label('empty');
  }
}

export const workStyles=css`
  ${pairStar}
  :host {--work-inset:20px}
  @media (min-width:721px) and (min-height:860px){
    :host {--work-inset:69px}
  }
  .work-bar { position:absolute; top:16px; left:var(--work-inset); right:20px; display:flex; align-items:center; justify-content:space-between; gap:12px; z-index:var(--layer-create-toolbar); pointer-events:none; }
  .work-bar>* { pointer-events:auto }
  .work-title,.work-tools,.work-menu,.rwc-offer { background:color-mix(in srgb,var(--create-surface) 74%,transparent); color:var(--create-paper); border:1px solid var(--create-line); border-radius:var(--radius-12); box-shadow:var(--shadow-create-float); padding:2px; backdrop-filter:blur(24px) }
  .work-title button,.work-tools button,.work-menu button,.rwc-offer button {display:flex; align-items:center; gap:8px; padding-inline:11px; height:32px; font-size:var(--font-size-create-body);border-radius:var(--radius-8)}
  [data-cwb-pill] {anchor-name:--work-pill}
  .work-title strong {max-width:30vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:var(--weight-medium)}
  .work-title {display:flex;align-items:center}
  /* Renaming in place (shared/rename-in-place.js): the name becomes a soft filled field of the same height. */
  .cwb-rename {all:unset;box-sizing:border-box;height:32px;min-width:220px;max-width:min(520px,40vw);padding:0 14px;border-radius:var(--radius-8);background:color-mix(in srgb,var(--create-paper) 10%,transparent);color:var(--create-paper);font-size:var(--font-size-create-body);font-weight:var(--weight-medium)}
  .cwb-rename:focus {outline:1px solid color-mix(in srgb,var(--color-accent) 55%,transparent);outline-offset:-1px}
  .rwc-offer {position:absolute;right:0;top:calc(100% + 8px);display:flex;align-items:center;gap:4px;max-width:min(100%,460px)}
  .rwc-apply,.rwc-variation {min-width:0}
  @keyframes cwb-rename-in {from {opacity:0;scale:.97}}
  @keyframes composer-work-menu-in {from {opacity:0;translate:0 -4px;scale:.97}}
  @container style(--motion:full) {
    .work-menu:popover-open,.rwc-offer {animation:composer-work-menu-in var(--duration-fast) var(--ease-motion)}
    .cwb-rename {animation:cwb-rename-in .25s var(--ease-motion)}
  }
  .rwc-apply span {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rwc-apply strong {white-space:nowrap;color:var(--color-accent)}
  .rwc-variation {max-width:35%;color:var(--create-paper);background:var(--create-panel);font-size:var(--font-size-create-compact);border-radius:var(--radius-8)}
  .rwc-dismiss {flex:none}

  .work-alert {position:absolute;top:calc(100% + 8px);left:0;max-width:min(480px,72%);padding:7px 12px;border-radius:var(--radius-8);background:var(--create-panel);font-size:var(--font-size-create-compact);overflow-wrap:anywhere}
  .work-alert button {margin-left:10px;color:var(--color-accent)}
  .work-title .work-note {padding-inline:9px;color:var(--create-muted)}
  .work-menu p {margin:6px 10px 10px;line-height:1.5;word-break:keep-all;font-size:var(--font-size-create-compact)}
  .work-state {padding-inline:14px;border-left:1px solid var(--create-line);display:flex;align-items:center;gap:7px;color:var(--create-muted);font-size:var(--font-size-create-compact)}
  .work-state::before {content:"";width:6px;height:6px;border-radius:var(--radius-pill);background:var(--color-success)}
  .work-state[data-pending]::before {background:var(--color-accent)}
  .work-tools {display:flex;align-items:center;gap:8px;padding:3px}
  .work-tools button {width:32px;justify-content:center;letter-spacing:.12em;font-weight:700}
  .work-menu {position:fixed; inset:60px auto auto; margin:0; width:min(340px,80vw);padding:8px;max-height:65vh; overflow:auto;background:color-mix(in srgb,var(--create-surface) 94%,transparent);box-shadow:var(--shadow-create-dock)}
  .work-list {position-anchor:--work-pill;left:anchor(left)}
  .more-actions {right:20px;width:200px}
  .work-menu h4 {margin:5px 10px 13px;font-size:var(--font-size-11);color:var(--create-muted)}
  .work-menu hr {border:0;border-top:1px solid var(--create-line);margin:5px 0}
  .work-menu button,.work-row button {padding:0 10px;height:40px;font-size:var(--font-size-create-compact);font-weight:600;gap:10px}
  .work-menu>button {width:100%}
  .work-menu button span {font-size:var(--font-size-18);width:16px}
  .work-row {display:flex;align-items:center;justify-content:space-between;gap:6px}
  .work-row button:first-child {flex:1;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .work-bar button:hover,.work-row button[aria-pressed=true] {background:var(--create-line)}
  .work-row button[aria-pressed=true] {color:var(--color-accent)}
  .record {border-top:1px solid var(--create-line);content-visibility:auto;contain-intrinsic-block-size:auto 96px}
  .record button:first-child {height:auto;padding:10px;display:grid;gap:1px}
  .record span,.record small,.record strong {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .record small,.record span {color:var(--create-muted);font-weight:400}
  .work-dialog {color:var(--create-paper);border:1px solid var(--create-line);border-radius:var(--radius-12);box-shadow:var(--shadow-create-float);width:min(610px,85vw);padding:20px;max-height:75vh;background:var(--create-panel)}
  .work-dialog::backdrop {background:color-mix(in srgb,var(--color-on-accent) 64%,transparent)}
  .work-dialog input {width:100%;margin:12px 0}
`;
