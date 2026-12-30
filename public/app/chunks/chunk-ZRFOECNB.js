import{a as j}from"./chunk-Q4XQ5TBJ.js";import{a as Y}from"./chunk-AZBY7EV7.js";import{b as q}from"./chunk-GJSXV3GU.js";import{a as K,b as O}from"./chunk-MCCIM6GU.js";import{a as B}from"./chunk-PWNUPZGK.js";import{c as F}from"./chunk-GT5XAACR.js";import{a as U}from"./chunk-6WK3TBDB.js";import{a as D,c as z,e as v,f as E}from"./chunk-63V3DLIJ.js";import{a as k,b as l,c as N,e as h,h as A,i as I,j as W}from"./chunk-GWIM5YYE.js";v("composerWork",{en:{unmodified:"Autosaves when you start editing"},ko:{unmodified:"편집을 시작하면 자동 저장돼요"}});v("composerWork",{en:{createImage:"Image generation",editImage:"AI image editing",basicImage:"Basic editing & color",video:"Video",prompt:"Prompt",durationSeconds:"{seconds} s",tagsFormat:"Tags",naturalFormat:"Natural language",finalStage:"Final",draftStage:"Draft"},ko:{createImage:"이미지 생성",editImage:"AI 이미지 편집",basicImage:"기본 편집·후보정",video:"영상",prompt:"프롬프트",durationSeconds:"{seconds}초",tagsFormat:"태그",naturalFormat:"자연어",finalStage:"최종본",draftStage:"초안"}});v("composerWork",{en:{works:"Open works",new:"New work",open:"Open saved work",close:"Close {title}",untitled:"Untitled work",save:"Save work",saved:"Work saved",saving:"Saving…",rename:"Rename work",name:"Work name",duplicate:"Duplicate work",copy:"{title} — copy",cancel:"Cancel",confirm:"Save",empty:"No saved works yet.",busy:"Finish or stop the current task before changing works.",limit:"Close a work tab before opening another.",countLimit:"This kind already keeps {count} works. Delete some before making another.",error:"Work could not be saved",recovery:"This browser has unsaved changes from another version. Your work is preserved here.",loading:"Loading works…",mode:"Work mode",more:"Work actions",savedAt:"Last saved {time}",unavailable:"Work storage is unavailable. Your changes have not been saved.",tooLarge:"This work is too large for recovery storage.",image:"Image work",music:"Music work",voice:"Voice work",motion:"Motion work",radio:"Radio work"},ko:{works:"열린 작업",new:"새 작업",open:"저장한 작업 열기",close:"{title} 탭 닫기",untitled:"이름 없는 작업",save:"작업 저장",saved:"작업을 저장했어요",saving:"저장 중…",rename:"작업 이름 변경",name:"작업 이름",duplicate:"작업 복제",copy:"{title} — 복사본",cancel:"취소",confirm:"저장",empty:"저장한 작업이 없어요.",busy:"현재 작업을 완료하거나 중단한 후 작업을 전환하세요.",limit:"다른 작업 탭을 닫은 후 여세요.",countLimit:"이 종류의 작업이 이미 {count}개 있어요. 새로 만들기 전에 몇 개를 삭제해 주세요.",error:"작업을 저장하지 못했어요",recovery:"다른 버전에서 변경된 내용이 있어요. 현재 작업은 이 브라우저에 보존되어 있어요.",loading:"작업 불러오는 중…",mode:"작업 방식",more:"작업 메뉴",savedAt:"마지막 저장 {time}",unavailable:"저장 공간을 사용할 수 없어요. 변경 내용이 저장되지 않았어요.",tooLarge:"복구 저장 공간에 담기에는 작업이 너무 커요.",image:"이미지 작업",music:"음악 작업",voice:"음성 작업",motion:"동작 따라하기 작업",radio:"라디오 작업"}});v("composerWork",{en:{search:"Search works",noMatches:"No works match your search.",deleted:"Work deleted",restored:"Work restored",restoreFailed:"Work could not be restored"},ko:{search:"작업 검색",noMatches:"검색 조건에 맞는 작업이 없어요.",deleted:"작업을 삭제했어요",restored:"작업을 복원했어요",restoreFailed:"작업을 복원하지 못했어요"}});v("composerWork",{en:{pending:"Unsaved changes",retry:"Retry saving",recoveredCopy:"{title} — recovered",recovered:"Both versions are preserved. {count} recovered work(s) are available in Open saved work.",recoveryDetails:"Work save details",mergeLimit:"Both versions are preserved: your drafts in this browser and the other works on the server. There are too many saved works to combine them automatically."},ko:{pending:"저장하지 않은 변경 내용",retry:"다시 저장",recoveredCopy:"{title} — 복구본",recovered:"두 버전을 모두 보존했어요. 저장한 작업 열기에서 복구본 {count}개를 확인할 수 있어요.",recoveryDetails:"작업 저장 안내",mergeLimit:"현재 초안은 이 브라우저에, 다른 작업은 서버에 보존되어 있어요. 저장한 작업이 너무 많아 자동으로 합칠 수 없어요."}});v("composerWork",{en:{more:"Work options"},ko:{more:"작업 메뉴"}});var y=(r,t)=>E("composerWork."+r,t),Z=new Set(["Untitled work","이름 없는 작업"]),L=r=>!r||Z.has(String(r).trim()),S=r=>L(r)?y("untitled"):r;function R(r,{value:t="",label:e="",maxLength:i=160,onKeep:a}={}){if(!r||!r.getClientRects().length||r.previousElementSibling?.classList.contains("cwb-rename"))return!1;let o=r.ownerDocument.createElement("input");o.className="cwb-rename",o.maxLength=i,o.value=t,e&&o.setAttribute("aria-label",e),r.style.display="none",r.before(o),o.focus(),o.select();let s=!1,n=p=>{if(s)return;s=!0;let f=o.value.trim().slice(0,i);o.remove(),r.style.removeProperty("display"),p&&f&&f!==t&&a?.(f)};return o.addEventListener("keydown",p=>{p.isComposing||(p.key==="Enter"?(p.preventDefault(),n(!0)):p.key==="Escape"&&(p.preventDefault(),p.stopPropagation(),n(!1)))}),o.addEventListener("blur",()=>n(!0)),!0}var H="",tt=5,u=z,G=(r,t)=>r.toDateString()===t.toDateString();function et(r){let t=new Date(r),e=new Date;return Number.isFinite(t.getTime())?e.getTime()-t.getTime()<6e5?u("방금","Just now"):G(t,e)?u("오늘","Today"):G(t,new Date(e.getTime()-864e5))?u("어제","Yesterday"):t.toLocaleDateString(D()==="ko"?"ko-KR":"en-US",{month:"long",day:"numeric",...t.getFullYear()===e.getFullYear()?{}:{year:"numeric"}}):""}function $(r,t=!0){return r?r.media==="audio"?l`<awiw-sound-shape .url=${r.wave||""}></awiw-sound-shape>`:l`<img src=${r.thumb||r.url} alt="" loading="lazy" decoding="async" ?data-on=${t}>`:l`<i class="no-face" aria-hidden="true"></i>`}var C=class extends A{static properties={url:{attribute:!1},at:{attribute:!1}};peaks=[];constructor(){super(),this.url="",this.at=-1}static styles=[I,k`
    :host {display:block;width:100%;height:100%;background:var(--wall-sound)}
    svg {display:block;width:100%;height:100%}
    rect {transition:opacity var(--duration-fast)}
  `];willUpdate(t){if(!t.has("url")||!this.url)return;let e=this.url;this.peaks=[],this.style.color=`hsl(${[...e].reduce((i,a)=>(i*31+a.charCodeAt(0))%360,7)} 62% 70%)`,O(e).then(i=>{e===this.url&&(this.peaks=i,this.requestUpdate())}).catch(()=>{})}render(){let t=this.peaks.length;return l`<svg viewBox="0 0 ${Math.max(1,t)*4} 100" preserveAspectRatio="none" fill="currentColor">${this.peaks.map((e,i)=>{let a=5+e*62;return N`<rect x=${i*4+1} width="2" rx="1" y=${50-a/2} height=${a} opacity=${this.at<0?.45+.5*e:i/t<this.at?1:.3}></rect>`})}</svg>`}};customElements.define("awiw-sound-shape",C);var P=class extends A{static properties={host:{attribute:!1},stamp:{attribute:!1}};shown=!1;query="";hot;turn=0;heard=-1;at=0;aim=0;tiles=[];seats=new Map;frame=0;last=0;chosen="";quietUntil=0;leave;flip;closing;from;get open(){return this.shown}constructor(){super(),this.stamp=0}disconnectedCallback(){super.disconnectedCallback(),this.stop(),cancelAnimationFrame(this.frame),this.frame=0,clearTimeout(this.closing)}show(t=!this.shown){if(t!==this.shown){clearTimeout(this.closing),this.settle(),this.shown=t,this.quietUntil=performance.now()+(t?450:0),t?(this.from=this.getRootNode().activeElement,this.query="",this.at=this.aim=0,this.chosen="",this.seats.clear(),this.setAttribute("data-open","")):(this.removeAttribute("data-open"),this.closing=window.setTimeout(()=>{this.seats.clear(),this.tiles=[],this.requestUpdate()},W()?0:900),this.chosen||this.from?.focus());for(let e of this.parentElement?.children||[])e!==this&&!e.classList.contains("work-bar")&&(e.inert=t);this.dispatchEvent(new CustomEvent("awiw-wall",{detail:t})),this.requestUpdate(),this.updateComplete.then(()=>{this.wake(),t&&this.renderRoot.querySelector(".pic")?.focus({preventScroll:!0})})}}get columns(){return this.offsetWidth<900?3:tt}get lastRow(){return Math.max(0,Math.ceil(this.tiles.length/this.columns)-1)}get size(){let t=this.columns===3?1160:1920;return Math.min(this.offsetWidth/t,this.offsetHeight/1080)}willUpdate(){if(!this.shown||!this.host)return;let t=this.host.made(this.query),e=!this.query.trim()&&!this.host.trash?.open;this.tiles=[...e?[{id:H,ratio:1}]:[],...t.map(i=>{let a=i.known?.faces[0];return{id:i.id,work:i,ratio:!a||a.media==="audio"?1.25:Math.min(2.4,Math.max(.5,(a.width||1)/(a.height||1)))}})],this.aim=Math.min(this.aim,this.lastRow),this.hot!==void 0&&!this.tiles.some(i=>i.id===this.hot)&&this.settle()}updated(){this.wake()}wake(){!this.frame&&(this.shown||this.seats.size)&&(this.last=performance.now(),this.frame=requestAnimationFrame(this.step))}place(t,e){let i=this.columns,a=Math.floor(t/i),o=a-this.at,s=t%i-(i-1)/2,n=this.size,p=this.offsetWidth,f=this.offsetHeight,c=1/(1+.55*Math.max(o,-.9)),d=Math.min(1,Math.max(0,o)),x=300*c,g=x*Math.min(e,1);e>1&&(x=g/e);let b=o<0?672-o*560:672-282*o+29*o*o;return{x:p/2+(15+(s*336+(a%2?70:-20)*d)*c**.62)*n,y:f-(1080-b)*n,w:g*n,h:x*n,z:o,o:o<-.15?Math.max(0,1+(o+.15)*3):o>3.4?0:Math.max(.12,1-o*.17),b:Math.max(.42,1-o*.17)}}outside(t){let e=this.host.seat(t);if(!e?.width)return;let i=this.getBoundingClientRect(),a=B(this),o=e.width/a,s=e.height/a;return{x:(e.left-i.left)/a+o/2,y:(e.top-i.top)/a+s/2,w:o,h:s,o:1,b:1}}target(t,e){if(this.shown){let a=this.place(e,t.ratio);if(this.hot===void 0)return a;if(this.hot===t.id){let o=Math.max(1.1,318*this.size/a.h),s=a.h*o;return{...a,w:a.w*o,h:s,o:1,b:1,y:Math.max(s/2+76*this.size,a.y)}}return{...a,b:a.b*(Math.floor(this.tiles.findIndex(o=>o.id===this.hot)/this.columns)-this.at>.4?.24:.45)}}if(t.id===this.chosen){let a=Math.min(this.offsetHeight*.57,this.offsetWidth*.47/t.ratio);return{x:this.offsetWidth/2,y:this.offsetHeight*.37,w:a*t.ratio,h:a,o:1,b:1}}let i=this.seats.get(t.id);return this.outside(t.id)||{...i||this.place(e,t.ratio),o:0}}step=t=>{let e=Math.min(40,t-this.last)/16.7,i=W();this.last=t;let a=s=>i?1:1-s**e;this.at+=(this.aim-this.at)*a(.86),Math.abs(this.aim-this.at)<.001&&(this.at=this.aim);let o=this.at!==this.aim;for(let s of this.renderRoot.querySelectorAll(".tile")){let n=s.dataset.id,p=this.tiles.findIndex(w=>w.id===n),f=this.tiles[p];if(!f)continue;let c=this.target(f,p),d=this.seats.get(n);d||(d=t<this.quietUntil&&this.outside(n)||{...c,y:c.y+(i?0:30),o:0,b:.3},this.seats.set(n,d));let x=a(this.shown?.875-p%5*.006:.86);for(let w of["x","y","w","h","o","b"]){let M=c[w]-d[w];Math.abs(M)>(w==="o"||w==="b"?.004:.2)?(d[w]+=M*x,o=!0):d[w]=c[w]}d.z=c.z;let g=s.style,b=this.shown&&(c.z??9)<.35&&(c.z??9)>-.3;g.width=d.w+"px",g.height=d.h+"px",g.translate=`${d.x-d.w/2}px ${d.y-d.h/2}px`,g.opacity=String(d.o),g.visibility=d.o<.02?"hidden":"visible",g.setProperty("--dim",String(d.b)),g.pointerEvents=this.shown&&d.o>.3?"auto":"none",g.setProperty("--depth",String(this.hot===n?45:30-Math.round((c.z??4)*4))),g.setProperty("--said",this.shown&&(this.hot===n||this.hot===void 0&&b)?"1":b?".25":"0")}this.frame=o?requestAnimationFrame(this.step):0};warm(t){if(clearTimeout(this.leave),!this.shown||Math.abs(this.aim-this.at)>.02||this.hot===t||performance.now()<this.quietUntil)return;this.settle(),this.hot=t,this.turn=0;let e=this.tiles.find(i=>i.id===t)?.work?.known?.faces||[];e.length>1&&e[0].media==="image"&&!W()&&(this.flip=window.setInterval(()=>{this.turn=(this.turn+1)%e.length,this.requestUpdate()},1e3)),e[0]?.media==="audio"&&(this.flip=window.setTimeout(()=>this.hear(e[0].url),220)),this.requestUpdate()}audio;hear(t){let e=this.audio=new Audio(t);e.ontimeupdate=()=>{this.heard=e.duration?e.currentTime/e.duration:0,this.requestUpdate()},e.play().catch(()=>{})}stop(){clearInterval(this.flip),clearTimeout(this.flip),this.audio?.pause(),this.audio=void 0,this.heard=-1}settle(){clearTimeout(this.leave),this.stop(),this.hot!==void 0&&(this.hot=void 0,this.requestUpdate())}cool=()=>{clearTimeout(this.leave),this.leave=window.setTimeout(()=>{this.renderRoot.querySelector(".cwb-rename")||this.settle()},160)};async choose(t){if(!(performance.now()<this.quietUntil||this.host.blocked()||this.host.trash?.open&&t!==H)){if(t===H){this.chosen=t,this.show(!1),this.host.fresh();return}if(this.settle(),this.chosen=t,t===this.host.current()||await this.host.open(t)){this.show(!1);return}this.chosen=""}}wheel=t=>{let e=t.target.closest(".left");if(t.preventDefault(),e){e.querySelector("div").scrollLeft+=t.deltaY;return}this.settle(),this.aim=Math.max(0,Math.min(this.lastRow,this.aim+Math.sign(t.deltaY))),this.requestUpdate()};key=t=>{if(t.isComposing)return;if(t.key==="Escape"){t.preventDefault(),t.stopPropagation(),this.query?(this.query="",this.requestUpdate()):this.show(!1);return}let e={ArrowLeft:-1,ArrowRight:1,ArrowUp:this.columns,ArrowDown:-this.columns}[t.key],i=t.target.closest(".tile")?.dataset.id;if(!e||i===void 0||t.target.matches("input"))return;t.preventDefault();let a=this.tiles.findIndex(o=>o.id===i)+e;this.tiles[a]&&(this.aim=Math.floor(a/this.columns),this.requestUpdate(),this.updateComplete.then(()=>this.renderRoot.querySelector(`.tile[data-id="${this.tiles[a].id}"] .pic`)?.focus({preventScroll:!0})))};name(t,e,i){let a=i.currentTarget.closest(".tile").querySelector(".name");R(a,{value:e,label:u("이름","Name"),onKeep:o=>{this.host.rename(t,o)}})}tile({id:t,work:e}){if(!e)return l`<div class="tile" data-id=${H} @pointerenter=${()=>this.warm(t)} @pointerleave=${this.cool}>
      <button class="pic sheet" @click=${()=>this.choose(t)}><b><em>＋</em>${this.host.newName}</b></button></div>`;let{faces:i=[],count:a=0}=e.known||{},o=this.hot===t,s=i[0],n=S(e.title),p=this.host.trash?.open?this.host.trash:void 0,f=a>1?s?.media==="image"?u(`${a}장`,`${a} pictures`):u(`${a}개`,`${a} takes`):"";return l`<div class="tile" data-id=${t} ?data-hot=${o} @pointerenter=${()=>this.warm(t)} @pointerleave=${this.cool}>
      ${i.length>1&&s.media!=="audio"?l`<i class="behind">${$(i[1])}</i>`:h}
      <button class="pic" aria-label=${n} aria-current=${t===this.host.current()?"true":h} @focus=${()=>this.warm(t)} @click=${()=>this.choose(t)}>
        ${s?.media==="audio"?l`<awiw-sound-shape .url=${s.wave||""} .at=${o?this.heard:-1}></awiw-sound-shape>`:s?.media==="video"?l`${$(s)}${o?l`<video src=${s.url} muted loop autoplay playsinline></video>`:h}`:i.length?(o?i:i.slice(0,1)).map((c,d)=>$(c,d===(o?this.turn:0))):l`${$()}${e.known&&!e.known.waiting?l`<b class="bare">${u("남은 결과 없음","No result left")}</b>`:h}`}</button>
      <p><span class="name">${n}</span><small>${[et(e.at),f].filter(Boolean).join(" · ")}</small>
        <span class="acts">${p?p.actions(t):l`<button @click=${()=>this.choose(t)}>${u("열기","Open")}</button>
          <button @click=${c=>this.name(t,n,c)}>${u("이름 바꾸기","Rename")}</button>
          <button @click=${()=>{this.settle(),this.host.remove(t,n)}}>${this.host.kept?u("휴지통으로","Move to trash"):u("지우기","Delete")}</button>`}</span></p></div>`}render(){if(!this.host||!this.shown&&!this.seats.size)return h;let{host:t}=this,e=this.columns,i=(Math.floor(this.aim)-2)*e,a=(Math.floor(this.aim)+6)*e,o=this.shown&&!t.trash?.open?t.started(this.query):[];return l`<div class="ground"></div>
      <div class="field" @wheel=${this.wheel} @keydown=${this.key}>
        ${U(this.tiles.slice(Math.max(0,i),a),s=>s.id,s=>this.tile(s))}
        ${this.tiles.length||t.listing?h:l`<p class="none">${this.query.trim()?u("찾는 작업이 없어요","No work matches this"):u("비어 있어요","Nothing here")}</p>`}
        ${t.trash?.error?l`<p class="none" role="alert">${t.trash.error}</p>`:h}
        <header>${t.trash?l`<button class="switch" ?disabled=${t.blocked()} @click=${()=>{this.settle(),this.aim=0,t.trash.toggle()}}>${t.trash.label}</button>`:h}
          <input type="search" .value=${this.query} placeholder=${u("이름이나 쓴 글로 찾기","Find by name or words")} aria-label=${u("작업 찾기","Find a work")}
            @input=${s=>{this.query=s.target.value,this.aim=0,this.settle(),this.requestUpdate()}}></header>
        ${o.length?l`<section class="left"><h4>${u(`쓰다 만 글 ${o.length}`,`${o.length} left unfinished`)}</h4><div>${o.map(({id:s,text:n})=>l`<span>
          <button title=${n} ?disabled=${t.blocked()} @click=${()=>this.choose(s)}>${n}</button><button @click=${()=>t.discard(s)}>${u("버리기","Discard")}</button></span>`)}</div></section>`:h}
      </div>`}static styles=[I,k`
    :host {position:absolute;inset:0;z-index:var(--layer-work-wall);overflow:hidden;pointer-events:none;color:var(--create-paper)}
    :host([data-open]) {pointer-events:auto}
    button {all:unset;box-sizing:border-box;cursor:pointer}
    button:focus-visible {outline:var(--focus-outline);outline-offset:var(--focus-gap)}
    button:disabled {cursor:default}
    .ground {position:absolute;inset:0;background:var(--wall-light),var(--create-surface);opacity:0;transition:opacity var(--duration-slow) var(--ease-motion)}
    :host([data-open]) .ground {opacity:1}
    .field {position:absolute;inset:0}
    .tile {position:absolute;left:0;top:0;z-index:var(--depth)}
    .pic,.behind {position:absolute;inset:0;border-radius:var(--radius-10);overflow:hidden;background:var(--create-panel);filter:brightness(var(--dim,1))}
    .pic {box-shadow:var(--shadow-create-dock)}
    .pic :is(img,video),.behind img {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .pic img:not([data-on]) {opacity:0}
    .sheet {background:var(--wall-sheet)}
    .bare {position:absolute;inset:0;display:grid;place-content:center;font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-dim);opacity:var(--said,0)}
    .behind {opacity:0;filter:brightness(calc(var(--dim,1) * .5))}
    :host([data-open]) .behind {opacity:1;translate:5% -4%;rotate:2.4deg}
    :host([data-open]) [data-hot] .behind {translate:12% -7%;rotate:5deg}
    .sheet b {position:absolute;inset:0;display:grid;place-content:center;text-align:center;font-size:var(--font-size-20);font-weight:var(--weight-bold);opacity:0}
    :host([data-open]) .sheet b {opacity:1}
    .sheet em {font-style:normal;font-size:var(--font-size-28);font-weight:var(--weight-regular);line-height:1}
    .tile>p {position:absolute;left:2px;top:calc(100% + 13px);width:calc(100% + 6px);margin:0;opacity:var(--said,0);font-size:var(--font-size-16);font-weight:var(--weight-medium);line-height:1.4}
    .tile:not([data-hot])>p {pointer-events:none}
    .name,.tile small {display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    [data-hot]>p {min-width:230px}
    .tile small {margin-top:2px;font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-muted)}
    .acts {display:flex;gap:20px;padding-top:9px;opacity:0;white-space:nowrap;font-size:var(--font-size-14-5)}
    [data-hot] .acts {opacity:1}
    .acts button {color:var(--create-muted)}
    .acts button:first-child {color:var(--color-accent)}
    .acts button:hover {color:var(--create-paper)}
    .cwb-rename {all:unset;box-sizing:border-box;width:100%;height:32px;padding:0 12px;border-radius:var(--radius-8);background:var(--create-line)}
    header {position:absolute;z-index:var(--layer-9);top:16px;right:max(70px,3.6%);display:flex;align-items:center;gap:22px;opacity:0;translate:0 -8px}
    header input {all:unset;box-sizing:border-box;width:min(300px,30vw);height:42px;padding:0 18px;border-radius:var(--radius-12);background:var(--create-line);font-size:var(--font-size-15);font-weight:var(--weight-medium)}
    header input::placeholder {color:var(--create-muted)}
    header input:focus-visible {outline:1px solid var(--color-accent)}
    header input::-webkit-search-cancel-button {filter:grayscale(1)}
    .switch {font-size:var(--font-size-create-body);font-weight:var(--weight-medium);color:var(--create-muted)}
    .switch:hover {color:var(--create-paper)}
    .left {position:absolute;z-index:var(--layer-9);left:max(150px,7.8%);right:max(150px,7.8%);bottom:40px;display:flex;align-items:baseline;gap:34px;opacity:0;translate:0 24px}
    .left h4 {flex:none;margin:0;font-size:var(--font-size-15);font-weight:var(--weight-medium);color:var(--create-muted)}
    .left div {display:flex;gap:42px;flex:1;min-width:0;overflow:auto hidden;scrollbar-width:none;padding:4px 40px 4px 0;mask:linear-gradient(90deg,var(--create-paper) calc(100% - 90px),transparent)}
    .left span {flex:none;display:flex;align-items:baseline;gap:10px}
    .left button {white-space:nowrap}
    .left button:first-child {max-width:380px;overflow:hidden;text-overflow:ellipsis;font-size:var(--font-size-21);font-weight:var(--weight-medium);color:var(--create-muted)}
    .left button:first-child:hover {color:var(--create-paper)}
    .left button+button {font-size:var(--font-size-create-body);color:var(--create-muted);opacity:0}
    .left span:is(:hover,:focus-within) button+button {opacity:1}
    :host([data-open]) :is(header,.left) {opacity:1;translate:0 0}
    .none {position:absolute;inset:44% 0 auto;margin:0;text-align:center;font-size:var(--font-size-18);color:var(--create-muted)}
    @media (max-height:760px) {.left {bottom:18px}}
    @container style(--motion:full) {
      .pic img {transition:opacity .55s}
      :host([data-open]) .sheet b {transition:opacity .3s .22s}
      .behind {transition:translate .6s var(--ease-motion),rotate .6s var(--ease-motion),opacity .6s}
      .tile>p {transition:opacity .25s}
      .acts,.left button {transition:opacity .25s,color .2s}
      header,.left {transition:opacity .4s,translate .55s var(--ease-motion)}
      :host([data-open]) .left {transition-delay:.25s}
    }
  `]};customElements.define("awiw-work-wall",P);var m=z,it=8,at=6e3,J=r=>r&&!L(r)?r:m("글 없이 설정만","Settings only"),Et=r=>/^(failed|cancell?ed|interrupted)$/.test(r?.status||""),V=class{offer;works;known={};asked="";asking=!1;leaving=new Set;note;noteTimer;again;tries=0;saved={at:"",said:!1};room=0;bar;repaint;about;constructor(t,e){this.repaint=t,this.about=e}showOffer=(t,e)=>{if(this.offer!==t){if(t&&e){let i=j(e.idea,e.token);i&&t.insertBefore(i,t.lastChild)}this.offer=t,this.repaint()}};hold=t=>{t&&(this.bar=t)};get root(){return this.bar?.getRootNode()}get wall(){return this.root?.querySelector("awiw-work-wall")}get open(){return!!this.wall?.open}rows(t=""){return this.works.list(t).filter(e=>!this.leaving.has(e.id))}get blank(){let t=this.works.current();if(!t||!this.rows().some(i=>i.id===t.id))return!0;let e=this.about.sentence(t);return!this.isWork(t)&&(!e||L(e))}made(t=""){return this.rows(t).filter(this.isWork)}isWork=t=>this.works.isMade(t)&&!this.of(t)?.unmade;of=t=>this.about.known?.(t)??this.known[t.id];learn(t){let{kind:e}=this.about;if(!e||this.asking)return;let i=this.rows().filter(a=>this.works.isMade(a)).map(a=>a.id+(a.snapshot?.jobIds?.length||0)).join()+"|"+t;i!==this.asked&&(this.asking=!0,K.faces(e).then(a=>{this.known=a,this.asked=i,clearTimeout(this.again),this.tries=[...Object.values(a)].some(o=>o.waiting)?this.tries+1:0,this.tries&&this.tries<=8&&(this.again=window.setTimeout(()=>{this.asked="",this.repaint()},2500))},()=>{this.asked=i}).finally(()=>{this.asking=!1,this.repaint()}))}get newName(){return this.about.fresh?.()||m("새 작업","New work")}act=(t,e)=>this.works.action(t,e).catch(this.works.fail);say(t,e,i=()=>{}){this.endNote(),this.note={text:t,undo:e,end:i},this.noteTimer=window.setTimeout(()=>{this.endNote(),this.repaint()},at),this.repaint()}endNote(){clearTimeout(this.noteTimer);let t=this.note;this.note=void 0,t?.end()}leave(){this.endNote(),clearTimeout(this.again);for(let t of this.root?.querySelectorAll("main>[inert]")||[])t.inert=!1}undo=()=>{clearTimeout(this.noteTimer);let t=this.note;this.note=void 0,t?.undo(),this.repaint()};fresh=async()=>{let t=this.works.getActiveId(),e=!this.blank&&!this.isWork(this.works.current());await this.act("new")===!1||!e||this.say(m("쓰던 글은 “쓰다 만 글”에 뒀어요","What you were writing is kept under “left unfinished”"),()=>{this.act("choose",t)})};remove=async(t,e)=>{let i=this.works;if(!(t===i.getActiveId()&&await this.act("new")===!1)){if(this.endNote(),i.bringBack){await this.act("delete",t)!==!1&&this.say(e,()=>{i.bringBack(t).then(this.repaint,i.fail)});return}this.leaving.add(t),this.say(e,()=>{this.leaving.delete(t)},()=>{this.act("delete",t).then(()=>{this.leaving.delete(t),this.repaint()})})}};host={made:()=>[],started:()=>[],current:()=>"",blocked:()=>!1,seat:()=>{},open:async()=>!1,fresh:()=>{this.fresh()},rename:(t,e)=>this.works.rename(e,t).then(()=>this.repaint(),this.works.fail),remove:(t,e)=>{this.remove(t,this.works.bringBack?m(`“${e}”을(를) 휴지통으로 옮겼어요`,`“${e}” moved to trash`):m(`“${e}” 작업을 지웠어요. 만든 것은 라이브러리에 남아 있어요`,`“${e}” deleted. What it made stays in the Library`))},newName:"",discard:t=>{this.remove(t,m("글을 버렸어요","Writing discarded"))},kept:!1,listing:!1};wallHost(t){return Object.assign(this.host,{made:e=>(t.trash?.open?t.list(e):this.made(e)).map(i=>({id:i.id,title:i.title,at:i.savedAt||i.updatedAt,known:this.of(i)})),started:e=>this.rows(e).filter(i=>!this.isWork(i)&&i.id!==t.getActiveId()).map(i=>({id:i.id,text:J(this.about.sentence(i))})),current:()=>t.getActiveId(),blocked:()=>t.blocked(),seat:this.seat,trash:t.trash,kept:!!t.bringBack,newName:this.newName,listing:t.listing,open:e=>this.act("choose",e)})}seat=t=>{let e=this.root,i=o=>e?.querySelector(o)?.getBoundingClientRect();return(t===""?i(".strip-new:not([data-idle])")||i("[data-cwb-pill]"):i(`.strip-work[data-work="${CSS.escape(t)}"] :is(img,awiw-sound-shape,.no-face)`))||(t===this.works?.getActiveId()?i("main :is(.result,[data-work-picture])")||i("[data-cwb-pill] :is(img,awiw-sound-shape,.no-face)"):void 0)};toggle=t=>{let e=t??!this.open;e?this.act("open"):this.works?.trash?.open&&this.works.trash.toggle(),this.wall?.show(e)};focus(t){let e=t.currentTarget,i=Array.from(e.querySelectorAll("button:enabled")),a=i.indexOf(t.target),o=t.key==="Home"?0:t.key==="End"?i.length-1:t.key==="ArrowUp"?(a-1+i.length)%i.length:t.key==="ArrowDown"?(a+1)%i.length:null;o!==null&&i[o]&&(t.preventDefault(),i[o].focus())}answer(t){!t||t===this.saved.at||Date.now()-Date.parse(t)>15e3||(this.saved={at:t,said:!0},setTimeout(()=>{this.saved.at===t&&(this.saved.said=!1,this.repaint())},2200))}view(t,e=!1,i=""){this.works=t,this.learn(i);let a=t.current(),o=t.getActiveId(),s=t.blocked(),n=t.getSaveStatus(),p=!!a&&this.isWork(a);this.answer(n.phase==="saved"&&a?.saveKind==="manual"&&a.savedAt||"");let f=n.phase!=="error"&&!!n.recoveredCount,c=t.titleBlocked?.()??s,d=b=>b.currentTarget.closest("[popover]")?.hidePopover(),x=(b,w,M)=>l`<button ?disabled=${s||e} @click=${Q=>{d(Q),this.act(b)}}>
      <span aria-hidden="true">${M}</span>${w}</button>`,g=p?this.of(a)?.faces[0]:void 0;return l`<header class="work-bar" ${q(this.hold)} ?data-wall=${this.open}>
      <div class="work-title"><button data-cwb-pill aria-expanded=${this.open} ?disabled=${c} title=${m("작업 모두 보기","See all works")} @click=${()=>this.toggle()}>
        <i class="work-face">${$(g)}</i><strong ?data-writing=${!this.open&&!p&&!this.blank}>${this.open?m("모든 작업","All works"):p?S(a.title):this.blank?this.newName:J(this.about.sentence(a))}</strong><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
      </button>
        ${f?l`<button class="work-note" aria-label=${y("recoveryDetails")} title=${y("recoveryDetails")} popovertarget="work-note">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3M10 6.4v.1"/></svg></button>`:h}</div>
      ${f?l`<aside class="work-menu work-list" id="work-note" popover="auto"><p role="status">${n.message}</p>
        <button @click=${b=>{d(b),this.act("dismiss")}}>${m("확인했어요","Got it")}</button></aside>`:h}
      ${n.message&&!f?l`<span class="work-alert" role="status">${n.message}
        ${n.canRetry?l`<button @click=${()=>this.act("retry")}>${m("다시 시도","Retry")}</button>`:h}</span>`:h}
      ${this.saved.said?l`<span class="work-saved" role="status">${m("저장했어요","Saved")}</span>`:h}
      ${t.hideTools?h:l`<div class="work-tools">
        ${t.shortcuts?.()}
        <button aria-label=${m("작업 메뉴","Work menu")} popovertarget="work-actions">···</button>
      </div>`}
      ${n.message?h:this.offer??h}
      <aside id="work-actions" class="work-menu more-actions" popover="auto" @keydown=${this.focus}>
        <button ?disabled=${c||!o||e} @click=${b=>{d(b),R(this.root.querySelector("[data-cwb-pill]"),{value:a?.title,label:y("name"),onKeep:w=>{t.getActiveId()===o&&t.rename(w).catch(t.fail)}})}}>${y("rename")}</button>
        ${t.tools?t.tools():l`${x("duplicate",y("duplicate"),"⎘")}${x("save",y("save"),"↓")}`}
      </aside>
    </header>
    <awiw-work-wall .host=${this.wallHost(t)} .stamp=${{}} @awiw-wall=${this.repaint}></awiw-work-wall>
    ${this.note?l`<div class="work-undo" role="status"><span>${this.note.text}</span><button @click=${this.undo}>${m("되돌리기","Undo")}</button></div>`:h}`}allButton(){return l`<button class="strip-all" @click=${()=>this.toggle(!0)}>${m("전체 보기","See all")} · ${this.made().length}</button>`}strip(t,e,i=!1){this.works=t;let a=this.made().filter(s=>s.id!==t.getActiveId()&&(i||!this.of(s)||this.of(s).faces.length)),o=t.blocked();return l`<button class="strip-new" ?data-idle=${this.blank} ?disabled=${o} @click=${this.fresh}>${m("＋ 새 작업","＋ New work")}</button>
      <div class="strip-own">${e}</div>
      <div class="strip-works" ?data-named=${i} ${q(this.measure)}>${a.slice(0,this.room).map(s=>{let n=S(s.title);return l`<button class="strip-work" data-work=${s.id} title=${n} aria-label=${n} ?disabled=${o} @click=${()=>this.act("choose",s.id)}>${$(this.of(s)?.faces[0])}${i?l`<b>${n}</b>`:h}</button>`})}</div>
      ${this.allButton()}`}measured;measure=t=>{this.measured?.disconnect(),this.measured=void 0,t&&queueMicrotask(()=>t.isConnected&&this.watch(t))};watch(t){let e=t.parentElement,i=()=>{let a=(t.querySelector(".strip-work")?.offsetHeight||(t.dataset.named===void 0?e.clientWidth:44))+it,o=Math.max(0,Math.floor((e.clientHeight-t.offsetTop-34)/a));o!==this.room&&(this.room=o,this.repaint())};this.measured?.disconnect(),this.measured=new ResizeObserver(i),this.measured.observe(e);for(let a of e.children)a!==t&&this.measured.observe(a);i()}},Wt=k`
  ${Y}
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
  :is(.work-face,.strip-work)>:is(img,.no-face,awiw-sound-shape) {display:block;width:100%;height:100%;object-fit:cover}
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
`;v("createStage",{en:{settings:"Settings",allSettings:"All settings",closeSettings:"Close settings",randomSeed:"Random seed",seed:"Seed {seed}",sampling:"{steps} steps · CFG {cfg} · {sampler}",lora:"LoRA",avoid:"Avoid",finish:"Upscale {target}",wheelChanges:"Turn the wheel to change it",oneMore:"One more",noModel:"Choose a model",takes:"Takes",listen:"Listen",faces:"Stage view",upTo:"Up to {time}",planning:"{value} planning",format:"{format}"},ko:{settings:"설정",allSettings:"모든 설정",closeSettings:"설정 닫기",randomSeed:"랜덤 시드",seed:"시드 {seed}",sampling:"{steps} 스텝 · CFG {cfg} · {sampler}",lora:"LoRA",avoid:"피할 것",finish:"업스케일 {target}",wheelChanges:"휠로 바꾸기",oneMore:"한 장 더",noModel:"모델 선택",takes:"만든 결과",listen:"듣기",faces:"무대 보기",upTo:"최대 {time}",planning:"구성 {value}",format:"{format}"}});v("createStage",{en:{now:"Now",yesterday:"Yesterday",startTitle:"What shall we make?",sheetHelp:"Describe the picture below, or start from a photo",startPhoto:"Start from a photo",photoKind:"Only PNG, JPG and WebP photos can be read.",photoLarge:"Photos over 30MB cannot be read.",photoGone:"This picture file could not be read.",sheetSteps:"{steps} steps",ideaPortrait:"Portrait",ideaPlace:"Place",ideaStill:"Still life",ideaCharacter:"Character sheet",take:"Take {number}",play:"Play",pause:"Pause",intro:"intro",outro:"outro",sectionsEstimate:"Section places are estimated from the lyrics, not exact timing."},ko:{now:"지금",yesterday:"어제",startTitle:"무엇을 만들까요?",sheetHelp:"아래에 그림을 설명하거나 사진을 올려 시작해 보세요",startPhoto:"사진에서 시작",photoKind:"PNG, JPG, WebP 사진만 읽을 수 있어요.",photoLarge:"30MB보다 큰 사진은 읽을 수 없어요.",photoGone:"이 그림 파일을 읽을 수 없어요.",sheetSteps:"{steps}단계",ideaPortrait:"인물",ideaPlace:"장소",ideaStill:"정물",ideaCharacter:"캐릭터 시트",take:"테이크 {number}",play:"재생",pause:"일시정지",intro:"인트로",outro:"아웃트로",sectionsEstimate:"구간 위치는 가사 양으로 어림잡은 거예요. 정확한 타이밍은 아니에요."}});v("createStage",{en:{filmRolling:"Filming…",filmRollingHelp:"The take appears here when it is ready",filmTitle:"What shall we film?",filmHelp:"Describe the scene below, or add a starting image",filmReady:"Ready",filmNotReady:"Needs setup",filmChecking:"Checking models…",filmIdeas:"Starting ideas",filmIdea1:"Slow push-in portrait",filmIdea1Text:"A man in his thirties sits by a rainy cafe window at dusk, warm lamp light on his face; the camera slowly pushes in as he looks up.",filmIdea2:"Night street, tracking shot",filmIdea2Text:"A man in a dark coat walks down a wet neon street at night; the camera follows from behind at walking pace, reflections ripple on the ground.",filmIdea3:"Seaside town, drifting wide",filmIdea3Text:"A quiet seaside town at golden hour, white houses above the harbour; the camera drifts slowly sideways in a wide shot, soft film grain.",filmIdea4:"Product orbit",filmIdea4Text:"A ceramic coffee cup on a worn wooden table in morning window light; the camera orbits half a turn around it, steam rising."},ko:{filmRolling:"촬영 중…",filmRollingHelp:"완성되면 여기에 나타나요",filmTitle:"무엇을 찍을까요?",filmHelp:"아래에 장면을 적거나 시작 이미지를 넣어 보세요",filmReady:"준비됨",filmNotReady:"설정 필요",filmChecking:"모델 확인 중…",filmIdeas:"시작 아이디어",filmIdea1:"천천히 다가가는 인물",filmIdea1Text:"해 질 무렵 비 오는 카페 창가에 30대 남자가 앉아 있고 따뜻한 조명이 얼굴을 비춘다. 그가 고개를 드는 동안 카메라가 천천히 다가간다.",filmIdea2:"밤거리, 따라가는 카메라",filmIdea2Text:"어두운 코트를 입은 남자가 비에 젖은 네온 거리를 걷는다. 카메라가 걷는 속도로 뒤에서 따라가고 바닥에 반사광이 일렁인다.",filmIdea3:"바닷가 마을, 흐르는 와이드",filmIdea3Text:"황금빛 시간의 조용한 바닷가 마을, 항구 위로 흰 집들이 있다. 카메라가 넓은 화면으로 천천히 옆으로 흐르고 부드러운 필름 질감이 있다.",filmIdea4:"제품 한 바퀴",filmIdea4Text:"아침 창빛이 드는 낡은 나무 테이블 위 도자기 커피잔에서 김이 오른다. 카메라가 잔 주위를 반 바퀴 돈다."}});v("createStage",{en:{nbPen:"Handwriting",nbPlain:"Plain",nbSound:"Pen sound"},ko:{nbPen:"손글씨",nbPlain:"일반",nbSound:"펜 소리"}});v("createStage",{en:{},ko:{}});var T=(r,t)=>E("createStage."+r,t),ot=(r,t="")=>r===void 0||F(t)?"":T(r?"filmReady":"filmNotReady");function Ct(r,t,e=""){let i=ot(t,e);return l`<i class="model-ready" data-ready=${i?t:"unknown"}></i><strong title=${r}>${r}</strong>
    ${i?l`<span>${i}</span>`:h}`}var X=class{open=!1;turnedAt=0;origin;root;update;constructor(t,e){this.root=t,this.update=e}async show(t="",e){this.open||(this.origin=e||this.root.activeElement),this.open=!0,await this.update();let i=this.root.querySelector(".settings-pane"),a=t?i?.querySelector('[data-section="'+t+'"]'):null;a instanceof HTMLDetailsElement&&(a.open=!0),a?a.scrollIntoView({block:"nearest"}):i&&(i.scrollTop=0),i?.focus({preventScroll:!0})}close(){this.open=!1,this.update(),this.origin?.focus({preventScroll:!0})}pane(t){return l`<section class="settings-pane" role="region" aria-label=${T("settings")} tabindex="-1" ?hidden=${!this.open}>
      <header><strong>${T("settings")}</strong><button type="button" aria-label=${T("closeSettings")} @click=${()=>this.close()}>×</button></header>
      ${t}
    </section>`}fold(t){return l`<div class="fold" ?data-open=${this.open}><div>${this.pane(t)}</div></div>`}line(t,e){return l`<div class="how"><nav class="chips">
      ${t.map(({section:i,body:a,wheel:o,press:s})=>l`<button type="button" title=${o?T("wheelChanges"):h}
        @wheel=${o?{passive:!1,handleEvent:n=>{n.preventDefault(),!(n.timeStamp-this.turnedAt<90)&&(this.turnedAt=n.timeStamp,o(Math.sign(n.deltaY),n))}}:h}
        @click=${n=>s?s():this.show(i,n.currentTarget)}>${a}</button>`)}
      <button type="button" data-sf-all aria-expanded=${this.open} @click=${()=>this.open?this.close():this.show()}>${T("allSettings")}</button>
    </nav>${e}</div>`}},_=k`
  .model-ready {width:8px;height:8px;flex:none;border-radius:var(--radius-pill);color:var(--create-warning);background:currentColor;box-shadow:var(--shadow-create-dot)}
  .model-ready[data-ready=true] {color:var(--create-mint)}
  .model-ready[data-ready=unknown] {color:var(--create-muted);box-shadow:none}
`;var Ut=k`
  ${_}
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
`;function Bt(r){let t=r.currentTarget,e=t.getBoundingClientRect();t.style.setProperty("--at-x",r.clientX-e.left+"px"),t.style.setProperty("--at-y",r.clientY-e.top+"px")}export{y as a,L as b,Et as c,V as d,Wt as e,T as f,Ct as g,X as h,Ut as i,Bt as j};
