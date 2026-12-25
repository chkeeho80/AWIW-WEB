import{a as W}from"./chunk-N5Q2P7NC.js";import{a as C}from"./chunk-AZBY7EV7.js";import{c as M}from"./chunk-GT5XAACR.js";import{a as P,c as f,e as m,f as H}from"./chunk-O57KXFUW.js";import{a as b,b as d,e as c}from"./chunk-GWIM5YYE.js";m("composerWork",{en:{unmodified:"Autosaves when you start editing"},ko:{unmodified:"편집을 시작하면 자동 저장돼요"}});m("composerWork",{en:{createImage:"Image generation",editImage:"AI image editing",basicImage:"Basic editing & color",video:"Video",prompt:"Prompt",durationSeconds:"{seconds} s",tagsFormat:"Tags",naturalFormat:"Natural language",finalStage:"Final",draftStage:"Draft"},ko:{createImage:"이미지 생성",editImage:"AI 이미지 편집",basicImage:"기본 편집·후보정",video:"영상",prompt:"프롬프트",durationSeconds:"{seconds}초",tagsFormat:"태그",naturalFormat:"자연어",finalStage:"최종본",draftStage:"초안"}});m("composerWork",{en:{works:"Open works",new:"New work",open:"Open saved work",close:"Close {title}",untitled:"Untitled work",save:"Save work",saved:"Work saved",saving:"Saving…",rename:"Rename work",name:"Work name",duplicate:"Duplicate work",copy:"{title} — copy",cancel:"Cancel",confirm:"Save",empty:"No saved works yet.",busy:"Finish or stop the current task before changing works.",limit:"Close a work tab before opening another.",countLimit:"This kind already keeps {count} works. Delete some before making another.",error:"Work could not be saved",recovery:"This browser has unsaved changes from another version. Your work is preserved here.",loading:"Loading works…",mode:"Work mode",more:"Work actions",savedAt:"Last saved {time}",invalidName:"Enter a work name.",unavailable:"Work storage is unavailable. Your changes have not been saved.",tooLarge:"This work is too large for recovery storage.",image:"Image work",music:"Music work",voice:"Voice work",motion:"Motion work",radio:"Radio work"},ko:{works:"열린 작업",new:"새 작업",open:"저장한 작업 열기",close:"{title} 탭 닫기",untitled:"이름 없는 작업",save:"작업 저장",saved:"작업을 저장했어요",saving:"저장 중…",rename:"작업 이름 변경",name:"작업 이름",duplicate:"작업 복제",copy:"{title} — 복사본",cancel:"취소",confirm:"저장",empty:"저장한 작업이 없어요.",busy:"현재 작업을 완료하거나 중단한 후 작업을 전환하세요.",limit:"다른 작업 탭을 닫은 후 여세요.",countLimit:"이 종류의 작업이 이미 {count}개 있어요. 새로 만들기 전에 몇 개를 삭제해 주세요.",error:"작업을 저장하지 못했어요",recovery:"다른 버전에서 변경된 내용이 있어요. 현재 작업은 이 브라우저에 보존되어 있어요.",loading:"작업 불러오는 중…",mode:"작업 방식",more:"작업 메뉴",savedAt:"마지막 저장 {time}",invalidName:"작업 이름을 입력하세요.",unavailable:"저장 공간을 사용할 수 없어요. 변경 내용이 저장되지 않았어요.",tooLarge:"복구 저장 공간에 담기에는 작업이 너무 커요.",image:"이미지 작업",music:"음악 작업",voice:"음성 작업",motion:"동작 따라하기 작업",radio:"라디오 작업"}});m("composerWork",{en:{autosaved:"Autosaved",manualSaved:"Saved manually",search:"Search works",deleteWork:"Delete {title}",savedListHelp:"Includes automatically saved drafts.",deletedHelp:"Restore a deleted work here. Generated assets stay in your library.",noDeleted:"No deleted works.",noMatches:"No works match your search.",deleted:"Work deleted",restored:"Work restored",deleteFailed:"Work could not be deleted",restoreFailed:"Work could not be restored"},ko:{autosaved:"자동 저장",manualSaved:"직접 저장",search:"작업 검색",deleteWork:"{title} 삭제",savedListHelp:"자동 저장된 초안도 포함돼요.",deletedHelp:"삭제한 작업을 여기서 복원할 수 있어요. 생성된 자산은 보관함에 유지돼요.",noDeleted:"삭제한 작업이 없어요.",noMatches:"검색 조건에 맞는 작업이 없어요.",deleted:"작업을 삭제했어요",restored:"작업을 복원했어요",deleteFailed:"작업을 삭제하지 못했어요",restoreFailed:"작업을 복원하지 못했어요"}});m("composerWork",{en:{pending:"Unsaved changes",retry:"Retry saving",recoveredCopy:"{title} — recovered",recovered:"Both versions are preserved. {count} recovered work(s) are available in Open saved work.",recoveryDetails:"Work save details",saveStatus:"Work save status",mergeLimit:"Both versions are preserved: your drafts in this browser and the other works on the server. There are too many saved works to combine them automatically."},ko:{pending:"저장하지 않은 변경 내용",retry:"다시 저장",recoveredCopy:"{title} — 복구본",recovered:"두 버전을 모두 보존했어요. 저장한 작업 열기에서 복구본 {count}개를 확인할 수 있어요.",recoveryDetails:"작업 저장 안내",saveStatus:"작업 저장 상태",mergeLimit:"현재 초안은 이 브라우저에, 다른 작업은 서버에 보존되어 있어요. 저장한 작업이 너무 많아 자동으로 합칠 수 없어요."}});m("composerWork",{en:{more:"Work options",savedShort:"Saved",pendingShort:"Saving soon",savingShort:"Saving…"},ko:{more:"작업 메뉴",savedShort:"저장됨",pendingShort:"곧 저장",savingShort:"저장 중…"}});var l=(t,e)=>H("composerWork."+t,e),q=new Set(["Untitled work","이름 없는 작업"]),B=t=>!t||q.has(String(t).trim()),E=t=>B(t)?l("untitled"):t;function z(t,{value:e="",label:n="",maxLength:o=160,onKeep:p}={}){if(!t||!t.getClientRects().length||t.previousElementSibling?.classList.contains("cwb-rename"))return!1;let r=t.ownerDocument.createElement("input");r.className="cwb-rename",r.maxLength=o,r.value=e,n&&r.setAttribute("aria-label",n),t.style.display="none",t.before(r),r.focus(),r.select();let u=!1,i=s=>{if(u)return;u=!0;let v=r.value.trim().slice(0,o);r.remove(),t.style.removeProperty("display"),s&&v&&v!==e&&p?.(v)};return r.addEventListener("keydown",s=>{s.isComposing||(s.key==="Enter"?(s.preventDefault(),i(!0)):s.key==="Escape"&&(s.preventDefault(),s.stopPropagation(),i(!1)))}),r.addEventListener("blur",()=>i(!0)),!0}var D=class{query="";finding=!1;offer;showOffer=(e,n)=>{if(this.offer!==e){if(e&&n){let o=W(n.idea,n.token);o&&e.insertBefore(o,e.lastChild)}this.offer=e,this.repaint()}};repaint;describe;focus(e){let n=e.currentTarget,o=Array.from(n.querySelectorAll("button:enabled")),p=o.indexOf(e.target),r=e.key==="Home"?0:e.key==="End"?o.length-1:e.key==="ArrowUp"?(p-1+o.length)%o.length:e.key==="ArrowDown"?(p+1)%o.length:null;r!==null&&o[r]&&(e.preventDefault(),o[r].focus())}constructor(e,n){this.repaint=e,this.describe=n}view(e,n=!0,o=!1,p="image"){let r=e.current(),u=e.getActiveId(),i=e.blocked(),s=e.getSaveStatus(),v=s.phase!=="error"&&!!s.recoveredCount,g=e.browser,x=e.titleBlocked?.()??i,I=e.savedLabel||u&&(s.phase==="pending"?f("저장 대기","Pending"):s.phase==="saving"?l("saving"):s.phase==="saved"?f("저장됨","Saved"):""),w=(a,h)=>e.action(a,h).catch(e.fail),S=a=>a.closest("[popover]")?.hidePopover(),A=(a,h)=>{let $=a.currentTarget;S($);let T=$.getRootNode();if(h==="rename-work"&&g&&z(T.querySelector("[data-cwb-pill]"),{value:r?.title,label:l("name"),onKeep:L=>{e.getActiveId()===u&&e.rename(L).catch(e.fail)}}))return;let y=T.querySelector("#"+h);if(y.showModal(),h==="find-work")this.finding=!0,this.repaint(),y.querySelector("input")?.focus(),w("open");else{let L=y.querySelector("input");L.value=r?.title||"",L.select()}},R=(a,h,$,T)=>d`<button ?disabled=${i||o&&(a==="save"||a==="duplicate")}
      @click=${y=>{S(y.currentTarget),w(a,T)}}>
      <span aria-hidden="true">${$}</span>${h}</button>`;return d`<header class="work-bar" data-composer-workbar=${p}>
      <div class="work-title"><button data-cwb-pill popovertarget="open-works" ?disabled=${x}>
        <strong>${E(r?.title)}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
      ${I?d`<small role="status" class="work-state" ?data-pending=${s.phase!=="saved"}>${I}</small>`:c}
        ${v?d`<button class="work-note" aria-label=${l("recoveryDetails")} title=${l("recoveryDetails")} popovertarget="work-note">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3M10 6.4v.1"/></svg></button>`:c}</div>
      ${v?d`<aside class="work-menu work-list" id="work-note" popover="auto"><p role="status">${s.message}</p>
        <button @click=${a=>{S(a.currentTarget),w("dismiss")}}>${f("확인했어요","Got it")}</button></aside>`:c}
      <aside class="work-menu work-list" id="open-works" popover="auto" @keydown=${this.focus}>
        <h4>${l("works")}</h4>
        ${e.tabs().map(a=>d`<div class="work-row">
          <button ?disabled=${i} aria-pressed=${a.id===u} @click=${h=>{S(h.currentTarget),w("activate",a.id)}}>${E(a.title)}</button>
          <button ?disabled=${i} aria-label=${l("close",{title:a.title})} @click=${()=>w("close",a.id)}>×</button></div>`)}
        <hr>${R("new",l("new"),"＋")}
        <button @click=${a=>A(a,"find-work")}><svg viewBox="0 0 20 20" width="16" height="16"><path d="M2 15V4h6l2 2h6v3H6l-2 7h12l2-7h-2" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="1.5"/></svg>${l("open")}</button>
      </aside>
      ${s.message&&!v?d`<span class="work-alert" role="status">${s.message}
        ${s.canRetry?d`<button @click=${()=>w("retry")}>${f("다시 시도","Retry")}</button>`:c}</span>`:c}
      ${e.hideTools?c:d`<div class="work-tools">
        ${e.shortcuts?.()}
        <button aria-label=${f("작업 메뉴","Work menu")} popovertarget="work-actions">···</button>
      </div>`}
      ${s.message?c:this.offer??c}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${x||!u||o} @click=${a=>A(a,"rename-work")}>${l("rename")}</button>
        ${e.tools?e.tools():d`${R("duplicate",l("duplicate"),"⎘")}${R("save",l("save"),"↓")}`}
      </aside>
      <dialog class="work-dialog" id="rename-work" aria-label=${l("rename")}>
        <form @submit=${async a=>{a.preventDefault();let h=a.currentTarget;await e.rename(h.querySelector("input").value).catch(e.fail)&&h.closest("dialog")?.close()}}>
          <label>${l("name")}<input maxlength="160" required></label>
          <button type="button" @click=${a=>a.currentTarget.closest("dialog")?.close()}>${l("cancel")}</button>
          <button class="primary">${l("confirm")}</button>
        </form>
      </dialog>
      <dialog class="work-dialog" id="find-work" aria-label=${g?.title||l("open")} @close=${()=>{this.finding=!1,this.query="",g?.close(),this.repaint()}}>
        <form method="dialog" class="work-row"><strong>${g?.title||l("open")}</strong>
          ${g?d`<button type="button" data-switch-trash ?disabled=${i} @click=${g.toggle}>${g.switchLabel}</button>`:c}<button aria-label=${l("cancel")}>×</button></form>
        <input type="search" autofocus .value=${this.query} placeholder=${f("작업 찾기","Find a work")}
          @input=${a=>{this.query=a.target.value,this.repaint()}}>
        ${e.listing?l("loading"):c}
        ${g?.error?d`<p role="alert">${g.error}</p>`:c}
        ${this.finding&&!(g&&e.listing)?this.rows(e,w,n):c}
      </dialog>
    </header>`}rows(e,n,o){let p=e.list(this.query),r=e.browser,u=new Intl.DateTimeFormat(P(),{dateStyle:"medium",timeStyle:"short"});return p.length?p.map(i=>{let s=this.describe(i),v=Date.parse(i.savedAt||i.updatedAt);return d`<div class="work-row record">
      <button ?disabled=${e.blocked()||r?.trash} @click=${async g=>{let x=g.currentTarget.closest("dialog");await n("choose",i.id)&&x?.close()}}><strong>${E(i.title)}</strong>
        <small>${l(i.saveKind==="manual"?"manualSaved":"autosaved")} · ${Number.isFinite(v)?u.format(v):""}</small>
        <span>${s.metadata}</span><span>${s.summary}</span></button>
      ${r?.trash?r.actions(i.id):o?d`<button ?disabled=${e.blocked()} @click=${()=>{confirm(f("휴지통으로 옮길까요? ","Move to trash? ")+i.title)&&n("delete",i.id)}}>${f("휴지통","Trash")}</button>`:c}
    </div>`}):this.query.trim()?f("찾는 작업이 없어요.","No work matches this."):l("empty")}},ee=b`
  ${C}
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
`;m("createStage",{en:{settings:"Settings",allSettings:"All settings",closeSettings:"Close settings",randomSeed:"Random seed",seed:"Seed {seed}",sampling:"{steps} steps · CFG {cfg} · {sampler}",lora:"LoRA",avoid:"Avoid",finish:"Upscale {target}",polish:"Polish",wheelChanges:"Turn the wheel to change it",oneMore:"One more",noModel:"Choose a model",takes:"Takes",resultActions:"Result actions",listen:"Listen",lyricsFace:"Lyrics",faces:"Stage view",upTo:"Up to {time}",fromLyrics:"from lyrics",lyricsLanguage:"{language} lyrics",planning:"{value} planning",format:"{format}"},ko:{settings:"설정",allSettings:"모든 설정",closeSettings:"설정 닫기",randomSeed:"랜덤 시드",seed:"시드 {seed}",sampling:"{steps} 스텝 · CFG {cfg} · {sampler}",lora:"LoRA",avoid:"피할 것",finish:"업스케일 {target}",polish:"다듬기",wheelChanges:"휠로 바꾸기",oneMore:"한 장 더",noModel:"모델 선택",takes:"만든 결과",resultActions:"결과 작업",listen:"듣기",lyricsFace:"가사",faces:"무대 보기",upTo:"최대 {time}",fromLyrics:"가사 기준",lyricsLanguage:"{language} 가사",planning:"구성 {value}",format:"{format}"}});m("createStage",{en:{now:"Now",yesterday:"Yesterday",otherRecent:"Recent",otherRecentHelp:"From your other works",startTitle:"What shall we make?",sheetHelp:"Describe the picture below, or start from a photo",startPhoto:"Start from a photo",photoDrop:"Drop it here to start from this photo",photoKind:"Only PNG, JPG and WebP photos can be read.",photoLarge:"Photos over 30MB cannot be read.",photoGone:"This picture file could not be read.",sheetSteps:"{steps} steps",startReady:"{model} is ready",startNotReady:"{model} needs setup",startNoModel:"Choose a model in Settings",startRecent:"Recent results",startIdeas:"Start from an idea",openedWork:"Opened the work that made it",tookSettings:"Took the settings from that result",ideaPortrait:"Portrait",ideaPlace:"Place",ideaStill:"Still life",ideaCharacter:"Character sheet",railMore:"See all · {count} →",railLess:"Show less",take:"Take {number}",play:"Play",pause:"Pause",intro:"intro",outro:"outro",sectionsEstimate:"Section places are estimated from the lyrics, not exact timing.",songHelloTitle:"What song shall we make?",songHelloHelp:"Write lyrics or start from an idea, choose the sound below, then make the song.",songHelloLyrics:"Write lyrics",songHelloLyricsHelp:"Verse, chorus and bridge",songHelloIdea:"Start from a random idea",songHelloIdeaHelp:"Theme, hook and sound together"},ko:{now:"지금",yesterday:"어제",otherRecent:"최근",otherRecentHelp:"다른 작업에서 만든 결과",startTitle:"무엇을 만들까요?",sheetHelp:"아래에 그림을 설명하거나 사진을 올려 시작해 보세요",startPhoto:"사진에서 시작",photoDrop:"여기에 놓으면 이 사진으로 시작해요",photoKind:"PNG, JPG, WebP 사진만 읽을 수 있어요.",photoLarge:"30MB보다 큰 사진은 읽을 수 없어요.",photoGone:"이 그림 파일을 읽을 수 없어요.",sheetSteps:"{steps}단계",startReady:"{model} 준비됨",startNotReady:"{model} 준비 필요",startNoModel:"설정에서 모델을 고르세요",startRecent:"최근 결과",startIdeas:"아이디어로 시작",openedWork:"이 결과를 만든 작업을 열었어요",tookSettings:"그 결과의 설정을 가져왔어요",ideaPortrait:"인물",ideaPlace:"장소",ideaStill:"정물",ideaCharacter:"캐릭터 시트",railMore:"모두 보기 · {count}개 →",railLess:"접기",take:"테이크 {number}",play:"재생",pause:"일시정지",intro:"인트로",outro:"아웃트로",sectionsEstimate:"구간 위치는 가사 양으로 어림잡은 거예요. 정확한 타이밍은 아니에요.",songHelloTitle:"어떤 노래를 만들까요?",songHelloHelp:"가사를 쓰거나 아이디어로 시작하고, 아래에서 소리를 고른 뒤 만들어요.",songHelloLyrics:"가사 쓰기",songHelloLyricsHelp:"벌스·후렴·브리지",songHelloIdea:"랜덤 아이디어로 시작",songHelloIdeaHelp:"주제·후렴·소리를 한 번에"}});m("createStage",{en:{filmRolling:"Filming…",filmRollingHelp:"The take appears here when it is ready",filmTitle:"What shall we film?",filmHelp:"Describe the scene below, or add a starting image",filmReady:"Ready",filmNotReady:"Needs setup",filmChecking:"Checking models…",svtPlay:"Play",svtPause:"Pause",svtMute:"Sound off",svtUnmute:"Sound on",svtLoop:"Repeat",svtFull:"Full screen",svtSeek:"Position in the video",filmIdeas:"Starting ideas",filmIdea1:"Slow push-in portrait",filmIdea1Text:"A man in his thirties sits by a rainy cafe window at dusk, warm lamp light on his face; the camera slowly pushes in as he looks up.",filmIdea2:"Night street, tracking shot",filmIdea2Text:"A man in a dark coat walks down a wet neon street at night; the camera follows from behind at walking pace, reflections ripple on the ground.",filmIdea3:"Seaside town, drifting wide",filmIdea3Text:"A quiet seaside town at golden hour, white houses above the harbour; the camera drifts slowly sideways in a wide shot, soft film grain.",filmIdea4:"Product orbit",filmIdea4Text:"A ceramic coffee cup on a worn wooden table in morning window light; the camera orbits half a turn around it, steam rising."},ko:{filmRolling:"촬영 중…",filmRollingHelp:"완성되면 여기에 나타나요",filmTitle:"무엇을 찍을까요?",filmHelp:"아래에 장면을 적거나 시작 이미지를 넣어 보세요",filmReady:"준비됨",filmNotReady:"설정 필요",filmChecking:"모델 확인 중…",svtPlay:"재생",svtPause:"일시정지",svtMute:"소리 끄기",svtUnmute:"소리 켜기",svtLoop:"반복",svtFull:"전체 화면",svtSeek:"영상 위치",filmIdeas:"시작 아이디어",filmIdea1:"천천히 다가가는 인물",filmIdea1Text:"해 질 무렵 비 오는 카페 창가에 30대 남자가 앉아 있고 따뜻한 조명이 얼굴을 비춘다. 그가 고개를 드는 동안 카메라가 천천히 다가간다.",filmIdea2:"밤거리, 따라가는 카메라",filmIdea2Text:"어두운 코트를 입은 남자가 비에 젖은 네온 거리를 걷는다. 카메라가 걷는 속도로 뒤에서 따라가고 바닥에 반사광이 일렁인다.",filmIdea3:"바닷가 마을, 흐르는 와이드",filmIdea3Text:"황금빛 시간의 조용한 바닷가 마을, 항구 위로 흰 집들이 있다. 카메라가 넓은 화면으로 천천히 옆으로 흐르고 부드러운 필름 질감이 있다.",filmIdea4:"제품 한 바퀴",filmIdea4Text:"아침 창빛이 드는 낡은 나무 테이블 위 도자기 커피잔에서 김이 오른다. 카메라가 잔 주위를 반 바퀴 돈다."}});m("createStage",{en:{deckSounds:"Start from a sound",nbWriting:"Notebook writing",nbPen:"Handwriting",nbPlain:"Plain",nbSound:"Pen sound",nbPlaceholder:"Write the first line…",nbStartTitle:"Start the song",nbStartHelp:"Write straight into the notebook, or pick a story and let AI write a first draft.",nbStories:"Start from a story",nbOtherStories:"Other stories",nbAiDraft:"AI writes a draft",nbAiSetup:"Set up writing AI",nbStoryAi:"AI writes from this story",nbStoryTheme:"Use as the song idea",nbNeedsStory:"Pick a story or write a song idea below first.",nbAiNotReady:"Writing AI is not set up yet. Stories still fill in the song idea.",peekFrom:"Made in another work",peekTake:"Use these settings",peekClose:"Back"},ko:{deckSounds:"이 소리로 시작",nbWriting:"노트 글씨",nbPen:"손글씨",nbPlain:"일반",nbSound:"펜 소리",nbPlaceholder:"첫 줄을 써 보세요…",nbStartTitle:"노래를 시작해요",nbStartHelp:"노트에 바로 쓰거나, 이야기를 골라 AI와 함께 초안을 써요.",nbStories:"이야기로 시작",nbOtherStories:"다른 이야기",nbAiDraft:"AI가 초안 쓰기",nbAiSetup:"글쓰기 AI 설정",nbStoryAi:"이 이야기로 AI가 써요",nbStoryTheme:"노래 아이디어로 넣기",nbNeedsStory:"먼저 이야기를 고르거나 아래에 노래 아이디어를 적어 주세요.",nbAiNotReady:"글쓰기 AI가 아직 설정되지 않았어요. 이야기는 노래 아이디어로 들어가요.",peekFrom:"다른 작업에서 만든 결과예요",peekTake:"이 설정 가져오기",peekClose:"돌아가기"}});m("createStage",{en:{takesEmpty:"Nothing yet. What you make lands here."},ko:{takesEmpty:"아직 없어요. 만들면 여기에 쌓여요."}});var k=(t,e)=>H("createStage."+t,e),U=(t,e="")=>t===void 0||M(e)?"":k(t?"filmReady":"filmNotReady");function se(t,e,n=""){let o=U(e,n);return d`<i class="model-ready" data-ready=${o?e:"unknown"}></i><strong title=${t}>${t}</strong>
    ${o?d`<span>${o}</span>`:c}`}var N=class{open=!1;turnedAt=0;origin;root;update;constructor(e,n){this.root=e,this.update=n}async show(e="",n){this.open||(this.origin=n||this.root.activeElement),this.open=!0,await this.update();let o=this.root.querySelector(".settings-pane"),p=e?o?.querySelector('[data-section="'+e+'"]'):null;p instanceof HTMLDetailsElement&&(p.open=!0),p?p.scrollIntoView({block:"nearest"}):o&&(o.scrollTop=0),o?.focus({preventScroll:!0})}close(){this.open=!1,this.update(),this.origin?.focus({preventScroll:!0})}pane(e){return d`<section class="settings-pane" role="region" aria-label=${k("settings")} tabindex="-1" ?hidden=${!this.open}>
      <header><strong>${k("settings")}</strong><button type="button" aria-label=${k("closeSettings")} @click=${()=>this.close()}>×</button></header>
      ${e}
    </section>`}fold(e){return d`<div class="fold" ?data-open=${this.open}><div>${this.pane(e)}</div></div>`}line(e,n){return d`<div class="how"><nav class="chips">
      ${e.map(({section:o,body:p,wheel:r,press:u})=>d`<button type="button" title=${r?k("wheelChanges"):c}
        @wheel=${r?{passive:!1,handleEvent:i=>{i.preventDefault(),!(i.timeStamp-this.turnedAt<90)&&(this.turnedAt=i.timeStamp,r(Math.sign(i.deltaY),i))}}:c}
        @click=${i=>u?u():this.show(o,i.currentTarget)}>${p}</button>`)}
      <button type="button" data-sf-all aria-expanded=${this.open} @click=${()=>this.open?this.close():this.show()}>${k("allSettings")}</button>
    </nav>${n}</div>`}},F=b`
  .model-ready {width:8px;height:8px;flex:none;border-radius:var(--radius-pill);color:var(--create-warning);background:currentColor;box-shadow:var(--shadow-create-dot)}
  .model-ready[data-ready=true] {color:var(--create-mint)}
  .model-ready[data-ready=unknown] {color:var(--create-muted);box-shadow:none}
`;var pe=b`
  ${F}
  .dock {--prompt-line:36px;position:relative;width:min(1060px,100% - 56px);margin:0 auto 50px;container-type:inline-size;border-radius:var(--radius-create-box);background:color-mix(in srgb,var(--create-panel) 88%,transparent);box-shadow:var(--shadow-create-dock);backdrop-filter:blur(24px) saturate(1.2)}
  .dock[data-resting] {width:min(760px,100% - 56px);margin-bottom:22px}
  /* No frame: a line of light along the edge that follows the hand. */
  .dock::before {content:'';position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;background:radial-gradient(260px 120px at var(--at-x,50%) var(--at-y,0%),color-mix(in srgb,var(--box-light,var(--create-paper)) 62%,transparent),transparent 75%),var(--create-line);mask:linear-gradient(var(--create-paper) 0 0) content-box exclude,linear-gradient(var(--create-paper) 0 0)}
  .ask {display:flex;align-items:center;gap:12px;padding:16px 16px 0 28px}
  .dock[data-resting] .ask {padding-bottom:16px}
  .ask .prompt {flex:1;min-width:0;margin:0;padding:0;min-height:var(--prompt-line);font-size:var(--font-size-create-ask);font-weight:600;letter-spacing:-.02em;transition:max-height var(--duration-slow) var(--ease-motion),opacity var(--duration-base)}
  .ask .run {flex:none;width:auto;min-width:116px;height:48px;padding:0 26px;margin:0;font-size:var(--font-size-create-add);font-weight:700}
  .ask .run:disabled {background:color-mix(in srgb,var(--create-paper) 9%,transparent);color:color-mix(in srgb,var(--create-paper) 38%,transparent);opacity:1}
  .ask .stop {flex:none;padding:0 10px;color:var(--create-muted);font-size:var(--font-size-create-add)}
  .ask .stop:hover:enabled {color:var(--create-paper)}
  .fold {display:grid;grid-template-rows:0fr;visibility:hidden;opacity:0}
  .fold>div {overflow:hidden;min-height:0}
  .fold[data-open] {grid-template-rows:1fr;visibility:visible;opacity:1}
  .settings-pane {margin:1px 1px 0;border-radius:var(--radius-create-box) var(--radius-create-box) 0 0;max-height:calc(100cqh - 330px);overflow:auto;scrollbar-width:none;padding:8px 20px 24px;mask:linear-gradient(var(--create-paper) calc(100% - 32px),transparent)}
  .settings-pane:focus {outline:none}
  .settings-pane>header {position:sticky;top:-8px;z-index:var(--layer-create-settings);display:flex;height:44px;align-items:center;justify-content:space-between;margin:-8px 0 0;padding:0 8px;background:var(--create-panel)}
  .settings-pane>header button {font-size:var(--font-size-20);color:var(--create-muted)}
  .how {position:absolute;top:100%;left:0;right:0;display:flex;justify-content:center;gap:20px;height:44px;font-size:var(--font-size-create-how);color:var(--create-muted)}
  .how .chips {display:flex;align-items:center;gap:inherit;min-width:0;padding-inline:8px;margin-inline:-8px;overflow-x:auto;scrollbar-width:none}
  .how button {display:flex;align-items:center;align-self:center;gap:7px;height:28px;flex:none;white-space:nowrap;transition:color var(--duration-fast)}
  .how strong {font-weight:inherit;max-width:240px;overflow:hidden;text-overflow:ellipsis}
  .how button:is(:hover,[aria-expanded=true]) {color:var(--create-paper)}
  .dock[data-resting] .how {display:none}
  @container style(--motion:full){
    .dock {transition:width .75s var(--ease-motion)}
    .fold {transition:grid-template-rows .55s var(--ease-motion),opacity .35s,visibility .55s}
    .ask .run {transition:scale .35s var(--ease-motion)}
    .ask .run:hover:enabled {scale:1.04}
  }
`;function me(t){let e=t.currentTarget,n=e.getBoundingClientRect();e.style.setProperty("--at-x",t.clientX-n.left+"px"),e.style.setProperty("--at-y",t.clientY-n.top+"px")}export{l as a,B as b,D as c,ee as d,k as e,se as f,N as g,pe as h,me as i};
