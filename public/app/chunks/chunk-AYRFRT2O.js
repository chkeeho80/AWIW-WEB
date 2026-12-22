import{a as H,b as d,e as p}from"./chunk-WCJ3225F.js";import{a as W,c as v,e as h,f as M}from"./chunk-5X7LX6OG.js";h("composerWork",{en:{unmodified:"Autosaves when you start editing"},ko:{unmodified:"편집을 시작하면 자동 저장돼요"}});h("composerWork",{en:{createImage:"Image generation",editImage:"AI image editing",basicImage:"Basic editing & color",video:"Video",prompt:"Prompt",durationSeconds:"{seconds} s",tagsFormat:"Tags",naturalFormat:"Natural language",finalStage:"Final",draftStage:"Draft"},ko:{createImage:"이미지 생성",editImage:"AI 이미지 편집",basicImage:"기본 편집·후보정",video:"영상",prompt:"프롬프트",durationSeconds:"{seconds}초",tagsFormat:"태그",naturalFormat:"자연어",finalStage:"최종본",draftStage:"초안"}});h("composerWork",{en:{works:"Open works",new:"New work",open:"Open saved work",close:"Close {title}",untitled:"Untitled work",save:"Save work",saved:"Work saved",saving:"Saving…",rename:"Rename work",name:"Work name",duplicate:"Duplicate work",copy:"{title} — copy",cancel:"Cancel",confirm:"Save",empty:"No saved works yet.",busy:"Finish or stop the current task before changing works.",limit:"Close a work tab before opening another.",countLimit:"This kind already keeps {count} works. Delete some before making another.",error:"Work could not be saved",recovery:"This browser has unsaved changes from another version. Your work is preserved here.",loading:"Loading works…",mode:"Work mode",more:"Work actions",savedAt:"Last saved {time}",invalidName:"Enter a work name.",unavailable:"Work storage is unavailable. Your changes have not been saved.",tooLarge:"This work is too large for recovery storage.",image:"Image work",music:"Music work",voice:"Voice work",motion:"Motion work",radio:"Radio work"},ko:{works:"열린 작업",new:"새 작업",open:"저장한 작업 열기",close:"{title} 탭 닫기",untitled:"이름 없는 작업",save:"작업 저장",saved:"작업을 저장했어요",saving:"저장 중…",rename:"작업 이름 변경",name:"작업 이름",duplicate:"작업 복제",copy:"{title} — 복사본",cancel:"취소",confirm:"저장",empty:"저장한 작업이 없어요.",busy:"현재 작업을 완료하거나 중단한 후 작업을 전환하세요.",limit:"다른 작업 탭을 닫은 후 여세요.",countLimit:"이 종류의 작업이 이미 {count}개 있어요. 새로 만들기 전에 몇 개를 삭제해 주세요.",error:"작업을 저장하지 못했어요",recovery:"다른 버전에서 변경된 내용이 있어요. 현재 작업은 이 브라우저에 보존되어 있어요.",loading:"작업 불러오는 중…",mode:"작업 방식",more:"작업 메뉴",savedAt:"마지막 저장 {time}",invalidName:"작업 이름을 입력하세요.",unavailable:"저장 공간을 사용할 수 없어요. 변경 내용이 저장되지 않았어요.",tooLarge:"복구 저장 공간에 담기에는 작업이 너무 커요.",image:"이미지 작업",music:"음악 작업",voice:"음성 작업",motion:"동작 따라하기 작업",radio:"라디오 작업"}});h("composerWork",{en:{autosaved:"Autosaved",manualSaved:"Saved manually",search:"Search works",deleteWork:"Delete {title}",savedListHelp:"Includes automatically saved drafts.",deletedHelp:"Restore a deleted work here. Generated assets stay in your library.",noDeleted:"No deleted works.",noMatches:"No works match your search.",deleted:"Work deleted",restored:"Work restored",deleteFailed:"Work could not be deleted",restoreFailed:"Work could not be restored"},ko:{autosaved:"자동 저장",manualSaved:"직접 저장",search:"작업 검색",deleteWork:"{title} 삭제",savedListHelp:"자동 저장된 초안도 포함돼요.",deletedHelp:"삭제한 작업을 여기서 복원할 수 있어요. 생성된 자산은 보관함에 유지돼요.",noDeleted:"삭제한 작업이 없어요.",noMatches:"검색 조건에 맞는 작업이 없어요.",deleted:"작업을 삭제했어요",restored:"작업을 복원했어요",deleteFailed:"작업을 삭제하지 못했어요",restoreFailed:"작업을 복원하지 못했어요"}});h("composerWork",{en:{pending:"Unsaved changes",retry:"Retry saving",recoveredCopy:"{title} — recovered",recovered:"Both versions are preserved. {count} recovered work(s) are available in Open saved work.",recoveryDetails:"Work save details",saveStatus:"Work save status",mergeLimit:"Both versions are preserved: your drafts in this browser and the other works on the server. There are too many saved works to combine them automatically."},ko:{pending:"저장하지 않은 변경 내용",retry:"다시 저장",recoveredCopy:"{title} — 복구본",recovered:"두 버전을 모두 보존했어요. 저장한 작업 열기에서 복구본 {count}개를 확인할 수 있어요.",recoveryDetails:"작업 저장 안내",saveStatus:"작업 저장 상태",mergeLimit:"현재 초안은 이 브라우저에, 다른 작업은 서버에 보존되어 있어요. 저장한 작업이 너무 많아 자동으로 합칠 수 없어요."}});h("composerWork",{en:{more:"Work options",savedShort:"Saved",pendingShort:"Saving soon",savingShort:"Saving…"},ko:{more:"작업 메뉴",savedShort:"저장됨",pendingShort:"곧 저장",savingShort:"저장 중…"}});var a=(s,e)=>M("composerWork."+s,e),I=new Set(["Untitled work","이름 없는 작업"]),R=s=>!s||I.has(String(s).trim()),S=s=>R(s)?a("untitled"):s;function A(s,{value:e="",label:u="",maxLength:l=160,onKeep:m}={}){if(!s||!s.getClientRects().length||s.previousElementSibling?.classList.contains("cwb-rename"))return!1;let o=s.ownerDocument.createElement("input");o.className="cwb-rename",o.maxLength=l,o.value=e,u&&o.setAttribute("aria-label",u),s.style.display="none",s.before(o),o.focus(),o.select();let g=!1,i=r=>{if(g)return;g=!0;let n=o.value.trim().slice(0,l);o.remove(),s.style.removeProperty("display"),r&&n&&n!==e&&m?.(n)};return o.addEventListener("keydown",r=>{r.isComposing||(r.key==="Enter"?(r.preventDefault(),i(!0)):r.key==="Escape"&&(r.preventDefault(),r.stopPropagation(),i(!1)))}),o.addEventListener("blur",()=>i(!0)),!0}var D=class{query="";finding=!1;offer;showOffer=e=>{this.offer!==e&&(this.offer=e,this.repaint())};repaint;describe;focus(e){let u=e.currentTarget,l=Array.from(u.querySelectorAll("button:enabled")),m=l.indexOf(e.target),o=e.key==="Home"?0:e.key==="End"?l.length-1:e.key==="ArrowUp"?(m-1+l.length)%l.length:e.key==="ArrowDown"?(m+1)%l.length:null;o!==null&&l[o]&&(e.preventDefault(),l[o].focus())}constructor(e,u){this.repaint=e,this.describe=u}view(e,u=!0,l=!1,m="image"){let o=e.current(),g=e.getActiveId(),i=e.blocked(),r=e.getSaveStatus(),n=e.browser,k=e.titleBlocked?.()??i,f=e.savedLabel||g&&(r.phase==="pending"?v("저장 대기","Pending"):r.phase==="saving"?a("saving"):r.phase==="saved"?v("저장됨","Saved"):""),w=(t,c)=>e.action(t,c).catch(e.fail),T=t=>t.closest("[popover]")?.hidePopover(),L=(t,c)=>{let y=t.currentTarget;T(y);let x=y.getRootNode();if(c==="rename-work"&&n&&A(x.querySelector("[data-cwb-pill]"),{value:o?.title,label:a("name"),onKeep:$=>{e.getActiveId()===g&&e.rename($).catch(e.fail)}}))return;let b=x.querySelector("#"+c);if(b.showModal(),c==="find-work")this.finding=!0,this.repaint(),b.querySelector("input")?.focus(),w("open");else{let $=b.querySelector("input");$.value=o?.title||"",$.select()}},E=(t,c,y,x)=>d`<button ?disabled=${i||l&&(t==="save"||t==="duplicate")}
      @click=${b=>{T(b.currentTarget),w(t,x)}}>
      <span aria-hidden="true">${y}</span>${c}</button>`;return d`<header class="work-bar" data-composer-workbar=${m}>
      <div class="work-title"><button data-cwb-pill popovertarget="open-works" ?disabled=${k}>
        <strong>${S(o?.title)}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
      ${f?d`<small role="status" class="work-state" ?data-pending=${r.phase!=="saved"}>${f}</small>`:p}</div>
      <aside class="work-menu work-list" id="open-works" popover="auto" @keydown=${this.focus}>
        <h4>${a("works")}</h4>
        ${e.tabs().map(t=>d`<div class="work-row">
          <button ?disabled=${i} aria-pressed=${t.id===g} @click=${c=>{T(c.currentTarget),w("activate",t.id)}}>${S(t.title)}</button>
          <button ?disabled=${i} aria-label=${a("close",{title:t.title})} @click=${()=>w("close",t.id)}>×</button></div>`)}
        <hr>${E("new",a("new"),"＋")}
        <button @click=${t=>L(t,"find-work")}><svg viewBox="0 0 20 20" width="16" height="16"><path d="M2 15V4h6l2 2h6v3H6l-2 7h12l2-7h-2" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="1.5"/></svg>${a("open")}</button>
      </aside>
      ${r.message?d`<span class="work-alert" role="status">${r.message}
        ${r.canRetry?d`<button @click=${()=>w("retry")}>${v("다시 시도","Retry")}</button>`:r.phase==="recovered"?d`<button @click=${()=>w("dismiss")}>×</button>`:p}</span>`:p}
      ${e.hideTools?p:d`<div class="work-tools">
        ${e.shortcuts?.()}
        <button aria-label=${v("작업 메뉴","Work menu")} popovertarget="work-actions">···</button>
      </div>`}
      ${r.message?p:this.offer??p}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${k||!g||l} @click=${t=>L(t,"rename-work")}>${a("rename")}</button>
        ${e.tools?e.tools():d`${E("duplicate",a("duplicate"),"⎘")}${E("save",a("save"),"↓")}`}
      </aside>
      <dialog class="work-dialog" id="rename-work" aria-label=${a("rename")}>
        <form @submit=${async t=>{t.preventDefault();let c=t.currentTarget;await e.rename(c.querySelector("input").value).catch(e.fail)&&c.closest("dialog")?.close()}}>
          <label>${a("name")}<input maxlength="160" required></label>
          <button type="button" @click=${t=>t.currentTarget.closest("dialog")?.close()}>${a("cancel")}</button>
          <button class="primary">${a("confirm")}</button>
        </form>
      </dialog>
      <dialog class="work-dialog" id="find-work" aria-label=${n?.title||a("open")} @close=${()=>{this.finding=!1,n&&(this.query="",n.close()),this.repaint()}}>
        <form method="dialog" class="work-row"><strong>${n?.title||a("open")}</strong>
          ${n?d`<button type="button" data-switch-trash ?disabled=${i} @click=${n.toggle}>${n.switchLabel}</button>`:p}<button aria-label=${a("cancel")}>×</button></form>
        <input type="search" autofocus .value=${this.query} placeholder=${v("작업 찾기","Find a work")}
          @input=${t=>{this.query=t.target.value,this.repaint()}}>
        ${e.listing?a("loading"):p}
        ${n?.error?d`<p role="alert">${n.error}</p>`:p}
        ${this.finding&&!(n&&e.listing)?this.rows(e,w,u):p}
      </dialog>
    </header>`}rows(e,u,l){let m=e.list(this.query),o=e.browser,g=new Intl.DateTimeFormat(W(),{dateStyle:"medium",timeStyle:"short"});return m.length?m.map(i=>{let r=this.describe(i),n=Date.parse(i.savedAt||i.updatedAt);return d`<div class="work-row record">
      <button ?disabled=${e.blocked()||o?.trash} @click=${async k=>{let f=k.currentTarget.closest("dialog");await u("choose",i.id)&&f?.close()}}><strong>${S(i.title)}</strong>
        <small>${a(i.saveKind==="manual"?"manualSaved":"autosaved")} · ${Number.isFinite(n)?g.format(n):""}</small>
        <span>${r.metadata}</span><span>${r.summary}</span></button>
      ${o?.trash?o.actions(i.id):l?d`<button ?disabled=${e.blocked()} @click=${()=>{confirm(v("휴지통으로 옮길까요? ","Move to trash? ")+i.title)&&u("delete",i.id)}}>${v("휴지통","Trash")}</button>`:p}
    </div>`}):a("empty")}},K=H`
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
  .rwc-offer {position:absolute;right:0;top:calc(100% + 8px);display:flex;align-items:center;gap:4px;max-width:min(100%,460px)}
  .rwc-apply,.rwc-variation {min-width:0}
  .rwc-apply span {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rwc-apply strong {white-space:nowrap;color:var(--color-accent)}
  .rwc-variation {max-width:35%;color:var(--create-paper);background:var(--create-panel);font-size:var(--font-size-create-compact);border-radius:var(--radius-8)}
  .rwc-dismiss {flex:none}

  .work-alert {position:absolute;top:calc(100% + 8px);left:0;max-width:min(480px,72%);padding:7px 12px;border-radius:var(--radius-8);background:var(--create-panel);font-size:var(--font-size-create-compact);overflow-wrap:anywhere}
  .work-alert button {margin-left:10px;color:var(--color-accent)}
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
`;export{a,R as b,D as c,K as d};
