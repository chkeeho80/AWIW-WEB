import{a as H}from"./chunk-EBTKSO2J.js";import{a as z,c as g,e as b,f as D}from"./chunk-O57KXFUW.js";import{a as M,b as l,e as d}from"./chunk-DC4J6RBV.js";b("composerWork",{en:{unmodified:"Autosaves when you start editing"},ko:{unmodified:"편집을 시작하면 자동 저장돼요"}});b("composerWork",{en:{createImage:"Image generation",editImage:"AI image editing",basicImage:"Basic editing & color",video:"Video",prompt:"Prompt",durationSeconds:"{seconds} s",tagsFormat:"Tags",naturalFormat:"Natural language",finalStage:"Final",draftStage:"Draft"},ko:{createImage:"이미지 생성",editImage:"AI 이미지 편집",basicImage:"기본 편집·후보정",video:"영상",prompt:"프롬프트",durationSeconds:"{seconds}초",tagsFormat:"태그",naturalFormat:"자연어",finalStage:"최종본",draftStage:"초안"}});b("composerWork",{en:{works:"Open works",new:"New work",open:"Open saved work",close:"Close {title}",untitled:"Untitled work",save:"Save work",saved:"Work saved",saving:"Saving…",rename:"Rename work",name:"Work name",duplicate:"Duplicate work",copy:"{title} — copy",cancel:"Cancel",confirm:"Save",empty:"No saved works yet.",busy:"Finish or stop the current task before changing works.",limit:"Close a work tab before opening another.",countLimit:"This kind already keeps {count} works. Delete some before making another.",error:"Work could not be saved",recovery:"This browser has unsaved changes from another version. Your work is preserved here.",loading:"Loading works…",mode:"Work mode",more:"Work actions",savedAt:"Last saved {time}",invalidName:"Enter a work name.",unavailable:"Work storage is unavailable. Your changes have not been saved.",tooLarge:"This work is too large for recovery storage.",image:"Image work",music:"Music work",voice:"Voice work",motion:"Motion work",radio:"Radio work"},ko:{works:"열린 작업",new:"새 작업",open:"저장한 작업 열기",close:"{title} 탭 닫기",untitled:"이름 없는 작업",save:"작업 저장",saved:"작업을 저장했어요",saving:"저장 중…",rename:"작업 이름 변경",name:"작업 이름",duplicate:"작업 복제",copy:"{title} — 복사본",cancel:"취소",confirm:"저장",empty:"저장한 작업이 없어요.",busy:"현재 작업을 완료하거나 중단한 후 작업을 전환하세요.",limit:"다른 작업 탭을 닫은 후 여세요.",countLimit:"이 종류의 작업이 이미 {count}개 있어요. 새로 만들기 전에 몇 개를 삭제해 주세요.",error:"작업을 저장하지 못했어요",recovery:"다른 버전에서 변경된 내용이 있어요. 현재 작업은 이 브라우저에 보존되어 있어요.",loading:"작업 불러오는 중…",mode:"작업 방식",more:"작업 메뉴",savedAt:"마지막 저장 {time}",invalidName:"작업 이름을 입력하세요.",unavailable:"저장 공간을 사용할 수 없어요. 변경 내용이 저장되지 않았어요.",tooLarge:"복구 저장 공간에 담기에는 작업이 너무 커요.",image:"이미지 작업",music:"음악 작업",voice:"음성 작업",motion:"동작 따라하기 작업",radio:"라디오 작업"}});b("composerWork",{en:{autosaved:"Autosaved",manualSaved:"Saved manually",search:"Search works",deleteWork:"Delete {title}",savedListHelp:"Includes automatically saved drafts.",deletedHelp:"Restore a deleted work here. Generated assets stay in your library.",noDeleted:"No deleted works.",noMatches:"No works match your search.",deleted:"Work deleted",restored:"Work restored",deleteFailed:"Work could not be deleted",restoreFailed:"Work could not be restored"},ko:{autosaved:"자동 저장",manualSaved:"직접 저장",search:"작업 검색",deleteWork:"{title} 삭제",savedListHelp:"자동 저장된 초안도 포함돼요.",deletedHelp:"삭제한 작업을 여기서 복원할 수 있어요. 생성된 자산은 보관함에 유지돼요.",noDeleted:"삭제한 작업이 없어요.",noMatches:"검색 조건에 맞는 작업이 없어요.",deleted:"작업을 삭제했어요",restored:"작업을 복원했어요",deleteFailed:"작업을 삭제하지 못했어요",restoreFailed:"작업을 복원하지 못했어요"}});b("composerWork",{en:{pending:"Unsaved changes",retry:"Retry saving",recoveredCopy:"{title} — recovered",recovered:"Both versions are preserved. {count} recovered work(s) are available in Open saved work.",recoveryDetails:"Work save details",saveStatus:"Work save status",mergeLimit:"Both versions are preserved: your drafts in this browser and the other works on the server. There are too many saved works to combine them automatically."},ko:{pending:"저장하지 않은 변경 내용",retry:"다시 저장",recoveredCopy:"{title} — 복구본",recovered:"두 버전을 모두 보존했어요. 저장한 작업 열기에서 복구본 {count}개를 확인할 수 있어요.",recoveryDetails:"작업 저장 안내",saveStatus:"작업 저장 상태",mergeLimit:"현재 초안은 이 브라우저에, 다른 작업은 서버에 보존되어 있어요. 저장한 작업이 너무 많아 자동으로 합칠 수 없어요."}});b("composerWork",{en:{more:"Work options",savedShort:"Saved",pendingShort:"Saving soon",savingShort:"Saving…"},ko:{more:"작업 메뉴",savedShort:"저장됨",pendingShort:"곧 저장",savingShort:"저장 중…"}});var a=(n,e)=>D("composerWork."+n,e),R=new Set(["Untitled work","이름 없는 작업"]),C=n=>!n||R.has(String(n).trim()),T=n=>C(n)?a("untitled"):n;function A(n,{value:e="",label:u="",maxLength:s=160,onKeep:v}={}){if(!n||!n.getClientRects().length||n.previousElementSibling?.classList.contains("cwb-rename"))return!1;let o=n.ownerDocument.createElement("input");o.className="cwb-rename",o.maxLength=s,o.value=e,u&&o.setAttribute("aria-label",u),n.style.display="none",n.before(o),o.focus(),o.select();let w=!1,i=r=>{if(w)return;w=!0;let m=o.value.trim().slice(0,s);o.remove(),n.style.removeProperty("display"),r&&m&&m!==e&&v?.(m)};return o.addEventListener("keydown",r=>{r.isComposing||(r.key==="Enter"?(r.preventDefault(),i(!0)):r.key==="Escape"&&(r.preventDefault(),r.stopPropagation(),i(!1)))}),o.addEventListener("blur",()=>i(!0)),!0}var I=class{query="";finding=!1;offer;showOffer=e=>{this.offer!==e&&(this.offer=e,this.repaint())};repaint;describe;focus(e){let u=e.currentTarget,s=Array.from(u.querySelectorAll("button:enabled")),v=s.indexOf(e.target),o=e.key==="Home"?0:e.key==="End"?s.length-1:e.key==="ArrowUp"?(v-1+s.length)%s.length:e.key==="ArrowDown"?(v+1)%s.length:null;o!==null&&s[o]&&(e.preventDefault(),s[o].focus())}constructor(e,u){this.repaint=e,this.describe=u}view(e,u=!0,s=!1,v="image"){let o=e.current(),w=e.getActiveId(),i=e.blocked(),r=e.getSaveStatus(),m=r.phase!=="error"&&!!r.recoveredCount,c=e.browser,f=e.titleBlocked?.()??i,L=e.savedLabel||w&&(r.phase==="pending"?g("저장 대기","Pending"):r.phase==="saving"?a("saving"):r.phase==="saved"?g("저장됨","Saved"):""),h=(t,p)=>e.action(t,p).catch(e.fail),x=t=>t.closest("[popover]")?.hidePopover(),W=(t,p)=>{let y=t.currentTarget;x(y);let $=y.getRootNode();if(p==="rename-work"&&c&&A($.querySelector("[data-cwb-pill]"),{value:o?.title,label:a("name"),onKeep:S=>{e.getActiveId()===w&&e.rename(S).catch(e.fail)}}))return;let k=$.querySelector("#"+p);if(k.showModal(),p==="find-work")this.finding=!0,this.repaint(),k.querySelector("input")?.focus(),h("open");else{let S=k.querySelector("input");S.value=o?.title||"",S.select()}},E=(t,p,y,$)=>l`<button ?disabled=${i||s&&(t==="save"||t==="duplicate")}
      @click=${k=>{x(k.currentTarget),h(t,$)}}>
      <span aria-hidden="true">${y}</span>${p}</button>`;return l`<header class="work-bar" data-composer-workbar=${v}>
      <div class="work-title"><button data-cwb-pill popovertarget="open-works" ?disabled=${f}>
        <strong>${T(o?.title)}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
      ${L?l`<small role="status" class="work-state" ?data-pending=${r.phase!=="saved"}>${L}</small>`:d}
        ${m?l`<button class="work-note" aria-label=${a("recoveryDetails")} title=${a("recoveryDetails")} popovertarget="work-note">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3M10 6.4v.1"/></svg></button>`:d}</div>
      ${m?l`<aside class="work-menu work-list" id="work-note" popover="auto"><p role="status">${r.message}</p>
        <button @click=${t=>{x(t.currentTarget),h("dismiss")}}>${g("확인했어요","Got it")}</button></aside>`:d}
      <aside class="work-menu work-list" id="open-works" popover="auto" @keydown=${this.focus}>
        <h4>${a("works")}</h4>
        ${e.tabs().map(t=>l`<div class="work-row">
          <button ?disabled=${i} aria-pressed=${t.id===w} @click=${p=>{x(p.currentTarget),h("activate",t.id)}}>${T(t.title)}</button>
          <button ?disabled=${i} aria-label=${a("close",{title:t.title})} @click=${()=>h("close",t.id)}>×</button></div>`)}
        <hr>${E("new",a("new"),"＋")}
        <button @click=${t=>W(t,"find-work")}><svg viewBox="0 0 20 20" width="16" height="16"><path d="M2 15V4h6l2 2h6v3H6l-2 7h12l2-7h-2" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="1.5"/></svg>${a("open")}</button>
      </aside>
      ${r.message&&!m?l`<span class="work-alert" role="status">${r.message}
        ${r.canRetry?l`<button @click=${()=>h("retry")}>${g("다시 시도","Retry")}</button>`:d}</span>`:d}
      ${e.hideTools?d:l`<div class="work-tools">
        ${e.shortcuts?.()}
        <button aria-label=${g("작업 메뉴","Work menu")} popovertarget="work-actions">···</button>
      </div>`}
      ${r.message?d:this.offer??d}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${f||!w||s} @click=${t=>W(t,"rename-work")}>${a("rename")}</button>
        ${e.tools?e.tools():l`${E("duplicate",a("duplicate"),"⎘")}${E("save",a("save"),"↓")}`}
      </aside>
      <dialog class="work-dialog" id="rename-work" aria-label=${a("rename")}>
        <form @submit=${async t=>{t.preventDefault();let p=t.currentTarget;await e.rename(p.querySelector("input").value).catch(e.fail)&&p.closest("dialog")?.close()}}>
          <label>${a("name")}<input maxlength="160" required></label>
          <button type="button" @click=${t=>t.currentTarget.closest("dialog")?.close()}>${a("cancel")}</button>
          <button class="primary">${a("confirm")}</button>
        </form>
      </dialog>
      <dialog class="work-dialog" id="find-work" aria-label=${c?.title||a("open")} @close=${()=>{this.finding=!1,this.query="",c?.close(),this.repaint()}}>
        <form method="dialog" class="work-row"><strong>${c?.title||a("open")}</strong>
          ${c?l`<button type="button" data-switch-trash ?disabled=${i} @click=${c.toggle}>${c.switchLabel}</button>`:d}<button aria-label=${a("cancel")}>×</button></form>
        <input type="search" autofocus .value=${this.query} placeholder=${g("작업 찾기","Find a work")}
          @input=${t=>{this.query=t.target.value,this.repaint()}}>
        ${e.listing?a("loading"):d}
        ${c?.error?l`<p role="alert">${c.error}</p>`:d}
        ${this.finding&&!(c&&e.listing)?this.rows(e,h,u):d}
      </dialog>
    </header>`}rows(e,u,s){let v=e.list(this.query),o=e.browser,w=new Intl.DateTimeFormat(z(),{dateStyle:"medium",timeStyle:"short"});return v.length?v.map(i=>{let r=this.describe(i),m=Date.parse(i.savedAt||i.updatedAt);return l`<div class="work-row record">
      <button ?disabled=${e.blocked()||o?.trash} @click=${async c=>{let f=c.currentTarget.closest("dialog");await u("choose",i.id)&&f?.close()}}><strong>${T(i.title)}</strong>
        <small>${a(i.saveKind==="manual"?"manualSaved":"autosaved")} · ${Number.isFinite(m)?w.format(m):""}</small>
        <span>${r.metadata}</span><span>${r.summary}</span></button>
      ${o?.trash?o.actions(i.id):s?l`<button ?disabled=${e.blocked()} @click=${()=>{confirm(g("휴지통으로 옮길까요? ","Move to trash? ")+i.title)&&u("delete",i.id)}}>${g("휴지통","Trash")}</button>`:d}
    </div>`}):this.query.trim()?g("찾는 작업이 없어요.","No work matches this."):a("empty")}},G=M`
  ${H}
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
`;export{a,C as b,I as c,G as d};
