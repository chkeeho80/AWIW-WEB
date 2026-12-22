import{a as _}from"./chunk-7L2XUTLR.js";import{b as Z}from"./chunk-I3QZAGU6.js";import{a as S,c as y,d as F,e as T}from"./chunk-Z54AJ7FY.js";import{a as A}from"./chunk-AL7KUEWP.js";import"./chunk-S3A26TQR.js";import"./chunk-CM2AUCRV.js";import{a as J}from"./chunk-WRU2PQJ6.js";import{a as B,b as a,e as d,h as Y,i as X,j as Q}from"./chunk-OLNI66LD.js";import{a as j,d as o,j as C}from"./chunk-5X7LX6OG.js";import"./chunk-VC46IEJQ.js";function tt(e){localStorage.setItem("awiw.director.canvas.v1",e)}var et=e=>"/api/activity?"+e,it=e=>"/api/activity/"+encodeURIComponent(e),rt=e=>AbortSignal.any([e,AbortSignal.timeout(15e3)]);function M(e){return T({initial:y(),read:F(e,15e3),delay:()=>6e3,pauseWhenHidden:!0})}function st(e,t,i){let r=new URLSearchParams;for(let n of["scope","domain","status","from","since","to","until","sourceKind","sourceId","actorKind","clientId","taskPeriod","id","q"]){if(!e.has(n))continue;let l=e.get(n);if(e.getAll(n).length!==1||!l&&n!=="q"||n==="id"&&!/^[a-f0-9]{32}$/.test(l))return null;n!=="id"&&n!=="q"&&r.set(n,l)}if(i.length>120)return null;let s=r.size>0;return r.set("view",t&&s?"tasks":"history"),r.set("presentation","none"),r.set("limit","500"),i.trim()&&r.set("q",i.trim()),{query:r,scoped:s}}function ot(e){let t=null,i=T({initial:{...y(),before:t},read:async(r,s)=>{let n=t;t=null;let l=new URLSearchParams(e);return n&&l.set("before",n),{...await F(et(l),15e3)(y(),s),before:n}},pauseWhenHidden:!0,delay:()=>6e3});return{subscribe:i.subscribe,nudge:i.nudge,more(r){t=r,i.nudge()}}}var nt=()=>M("/api/activity?view=tasks&status=attention&limit=3&presentation=none"),at=()=>M("/api/activity?view=tasks&status=paused&limit=1&presentation=none"),lt=()=>M("/api/canvas/boards");function dt(e,t){return"/api/canvas/boards/"+encodeURIComponent(e.id)+"/files/"+encodeURIComponent(e.film.fileId)+"#t="+t}async function ct(e,t,i){let r=new URLSearchParams(e);return r.set("id",t),r.set("limit","1"),(await C(et(r),{signal:rt(i)})).items[0]}var I=new Map;async function pt(e,t){let i=I.get(e);return i&&await i.catch(()=>{}),t.throwIfAborted(),C(it(e)+"?view=records",{signal:rt(t)})}function ut(e,t){if(!t.revision||I.has(e))return null;let i=C(it(e)+"/control?view=summary",{body:{action:t.action,expectedControl:t.revision},signal:AbortSignal.timeout(3e4)}).finally(()=>I.delete(e));return I.set(e,i),i}var w=40,E=()=>j()==="ko",U=()=>E()?"ko-KR":"en-GB",h=e=>(E()?e.titleKo:e.titleEn)||e.titleEn||e.titleKo||"",x=e=>e.replace(/^External AI · |^외부 AI · |^AWIW · |^Canvas · /,""),$=e=>Date.parse(e.finishedAt||e.updatedAt||e.createdAt),W=e=>["failed","partial","interrupted"].includes(e.status)||e.phase==="action-required";function f(e){return new Date(e).toLocaleTimeString(U(),{hour:"2-digit",minute:"2-digit",hour12:!1})}function ft(e){let t=Math.max(0,Math.floor((Date.now()-Date.parse(e))/1e3)),i=Math.floor(t/60),r=s=>String(s).padStart(2,"0");return(i>=60?Math.floor(i/60)+":"+r(i%60):i)+":"+r(t%60)}function k(e){return{complete:o("done","완료"),failed:o("failed","실패"),partial:o("partly done","일부만 됨"),interrupted:o("interrupted","끊김"),canceled:o("canceled","취소됨"),running:o("running","진행 중"),queued:o("waiting","대기 중"),paused:o("paused","멈춤")}[e.status]||e.status}var ht=e=>new Date(e).toDateString();function H(e){let t=new Date(e),i=new Date,r=new Date;return r.setDate(i.getDate()-1),{main:t.toDateString()===i.toDateString()?o("Today","오늘"):t.toDateString()===r.toDateString()?o("Yesterday","어제"):t.toLocaleDateString(U(),{month:"short",day:"numeric"}),full:t.toLocaleDateString(U(),{month:"long",day:"numeric",weekday:"short"})}}function K(e){return e.domain==="mcp"?"ai":e.domain==="assets"&&e.action==="scan"||e.domain==="comfy"&&e.action==="launch"||/check/i.test(e.action)?"auto":"mine"}function $t(e,t){return t==="bad"?JSON.stringify([t,e.domain,e.action,e.titleEn,e.status]):t==="ai"?"ai:"+e.target:t==="auto"?t:e.domain==="comfy"&&e.action==="execution"?"make":e.domain+"/"+e.action}function G(e,t,i,r,s){let n=[],l=new Map,c=0,m=1/0;for(let p of[...e].sort((u,g)=>$(g)-$(u))){let u=$(p),g=K(p),q=W(p);if(q&&c++,m=Math.min(m,u),i==="bad"?!q:i!=="all"&&i!==g)continue;let V=q?"bad":g,R=ht(u)+":"+$t(p,V),z=l.get(R);if(z&&z.from-u<18e5)z.rows.push(p),z.from=u;else{let O={key:R,kind:V,rows:[p],at:u,from:u};l.set(R,O),n.push(O)}}if(i==="all"||i==="mine"){let p=r.trim().toLowerCase();for(let u of t){let g=Date.parse(u.updatedAt);!u.film?.fileId||!g||(p?!u.name?.toLowerCase().includes(p):s&&g<m)||n.push({key:"film:"+u.id,kind:"mine",rows:[],film:u,at:g,from:g})}}let b=[];for(let p of n.sort((u,g)=>g.at-u.at)){let u=ht(p.at);b.at(-1)?.key!==u&&b.push({key:u,at:p.at,groups:[]}),b.at(-1).groups.push(p)}return{days:b,groups:n,problems:c}}function mt(e){if(e.film)return{main:o("Film","영화")+" “"+(e.film.name||o("Film","영화"))+"”"};let t=e.rows[0],i=e.rows.length,r=new Map;for(let c of e.rows)r.set(h(c),(r.get(h(c))||0)+1);let s=[...r].sort((c,m)=>m[1]-c[1]).slice(0,3).map(([c,m])=>x(c)+(m>1?" "+m:"")).join(", "),n=f(e.from)+"–"+f(e.at),l=x(h(t))+(i>1?" "+i:"");return e.kind==="auto"?{main:o("Done on its own "+i+" — ","자동으로 한 일 "+i+" — ")+s}:e.kind==="ai"?{main:o((t.target||"An outside AI")+" used the app",(t.target||"외부 AI")+"가 앱을 불렀어요"),sub:o(i+" time"+(i>1?"s":""),i+"번"),tag:o("outside AI","외부 AI")}:e.kind==="bad"?{main:l,sub:[i>1?"":t.target,k(t)].filter(Boolean).join(" · ")}:t.domain==="comfy"&&t.action==="execution"?{main:o("Made "+i+" time"+(i>1?"s":""),"만들기 "+i+"번"),sub:s+(i>1?" · "+n:"")}:{main:l,sub:i>1?n:t.target}}function gt(e,t,i){if(!e||!t.nextCursor||!e.items.length)return t;let r=new Set(e.items.map(l=>l.id)),s=t.items.filter(l=>r.has(l.id));if(e.nextCursor&&e.items.length<=t.items.length&&!e.items.slice(s.length).some(l=>i?.has(l.id)))return t;if(!s.length||s.some((l,c)=>l.id!==e.items[c].id))return null;let n=t.items.concat(e.items.slice(s.length));return t.total-n.length!==e.total-e.items.length?null:{items:n,total:t.total,nextCursor:e.nextCursor}}function v(e,t){return a`<p class="msg is-bad" role="alert">${e}
    ${t?a`<button @click=${t}>${o("Try again","다시 시도")}</button>`:d}</p>`}var P=()=>a`<p class="wait" role="status">${o("Reading…","읽는 중…")}</p>`;function bt(e,t){let i=e.slots.get(t.id);if(i?.failed)return v(i.failed,()=>e.load(t));let r=i?.item;return r?r.controls.map(s=>a`<button data-rd-control=${s.action} ?disabled=${e.disabled(r)}
    @click=${()=>e.act(r,s)}>${(E()?s.labelKo:s.labelEn)||s.labelEn||s.action}</button>`):d}function Et(e){let t=f(Date.parse(e.startedAt||e.createdAt))+(e.finishedAt?" – "+f(Date.parse(e.finishedAt)):""),i=[{label:o("State","상태"),value:k(e)},{label:o("When","시간"),value:t}];e.target&&i.push({label:o("For","대상"),value:e.target});for(let r of e.detail.facts||[])r.value!=null&&r.value!==""&&i.push({label:(E()?r.labelKo:r.labelEn)||r.labelEn||"",value:String(r.value)});return e.progress&&i.push({label:o("Progress","진행"),value:e.progress.completed+" / "+e.progress.total}),Z(i,"—")}function N(e,t){let i=e.slots.get(t.id);if(i?.failed)return v(i.failed,()=>e.load(t));let r=i?.item;if(!r)return P();let s=r.detail,n=(E()?s.messageKo:s.messageEn)||s.message,l=(s.errors||[]).map(c=>typeof c=="string"?c:c?.message).filter(Boolean);return a`${Et(r)}
    ${n?a`<p class="msg">${n}</p>`:d}
    ${l.map(c=>a`<p class="msg is-bad">${c}</p>`)}
    <div class="go">${bt(e,t)}
      ${r.route?a`<a href=${r.route}>${o("Open where it was done","한 곳 열기")}</a>`:d}</div>`}function St(e,t){let i=e.work?.primary?e.work.percent:_(t),r=t.startedAt||t.createdAt,s=(e.work?.total||0)-1;return a`<h2>${x(h(t))}</h2>
    <p>${K(t)==="auto"?o("Automatic · ","자동 · "):d}${t.target&&t.target!==h(t)?x(t.target):k(t)}${t.status!=="running"&&t.target&&t.target!==h(t)?" · "+k(t):d}<time data-rd-clock=${r}>${ft(r)}</time></p>
    ${i==null&&t.status==="paused"?d:a`<div class=${i==null?"bar is-open":"bar"} role="progressbar" aria-label=${h(t)} aria-valuenow=${i??d}>
      <span style=${i==null?d:"width:"+i+"%"}></span></div>`}
    <div class="acts">${t.route?a`<a href=${t.route}>${o("Open","열기")}</a>`:d}
      ${bt(e,t)}${s>0?a`<span>${o(s+" more after it","그 뒤에 기다리는 일 "+s)}</span>`:d}</div>`}function yt(e){let t=e.current,i=e.needs.data?.items||[],r=e.work?.stale||e.waiting.error,s=!e.work||!e.work.primary&&!e.waiting.data||!e.needs.data,n=!t&&!i.length&&!r&&!e.needs.error;return a`<section class=${n?"now is-still":"now"}><small>${o("Now","지금")}</small>
    ${t?St(e,t):n?s?P():a`<p>${o("Nothing is running.","돌아가는 일이 없어요.")}</p>`:d}
    ${r?v(o("Work status delayed.","작업 상태 갱신이 지연되고 있어요.")+(e.work?.observedAt?" "+f(e.work.observedAt):""),()=>e.retry()):d}
    ${e.needs.error?v(o("Could not refresh problems.","문제 목록을 갱신하지 못했어요.")+(e.lastNeeds?" "+f(e.lastNeeds):""),()=>e.retry()):d}
    ${A(i,l=>l.id,l=>a`<div class="need"><span>${x(h(l))}${l.target?" — "+l.target:""} · ${k(l)}</span>
      <button data-rd-jump=${l.id} ?disabled=${!!e.needs.error} @click=${()=>{e.choose("bad"),e.find(l.id)}}>${o("See it","자세히")}</button></div>`)}
  </section>`}function vt(e,t,i){let r=n=>{try{tt(t.id)}catch{n.preventDefault(),e.warn(o("Cannot select this film.","영화를 선택하지 못했어요."))}},s=o("Open the film","영화 열기");return i===void 0?a`<a href="#director/film" @click=${r}>${s}</a>`:a`<a class="shot" href="#director/film" @click=${r} aria-label=${s+" "+t.name+" "+i+o("s","초")}>
    <video @error=${n=>{n.currentTarget.hidden=!0}}
      @loadeddata=${n=>{n.currentTarget.hidden=!1}} .muted=${!0} playsinline loop preload="metadata" src=${dt(t,i)}
      @mouseenter=${n=>{Q()||n.currentTarget.play().catch(()=>{})}}
      @mouseleave=${n=>n.currentTarget.pause()}></video><span>${s}</span></a>`}function At(e,t){let i=e.offset(t),r=Math.min(i+w,t.rows.length);return a`<div class="rows">
    ${A(t.rows.slice(i,r),s=>s.id,s=>{let n=e.selected.has(s.id);return a`<div class=${"row"+(n?" is-open":"")+(W(s)?" is-bad":"")}>
        <button data-id=${s.id} data-rd-row=${s.id} aria-expanded=${n} @click=${()=>e.toggleRow(t,s.id)}>
          <time>${f($(s))}</time><b>${x(h(s))}</b><span>${s.target!==h(s)?s.target:""}</span><i>${k(s)}</i>
        </button>${n?a`<div class="in">${N(e,s)}</div>`:d}</div>`})}
    ${t.rows.length>w?a`<div class="go">
      <button ?disabled=${!i} @click=${()=>e.toggle(t,i-w)}>${o("Previous","이전")}</button>
      <span>${i+1}–${r} / ${t.rows.length}</span>
      <button ?disabled=${r===t.rows.length} @click=${()=>e.toggle(t,r)}>${o("Next","다음")}</button></div>`:d}</div>`}function zt(e,t,i){let r=!!e.anchor(t),s=mt(t),n=t.film,l=t.rows.length===1;return a`<div class=${"it is-"+(t.kind==="auto"?"quiet":t.kind)+(r?" is-open":"")} style=${"--i:"+Math.min(i,10)}>
    <time>${f(t.at)}</time><button class="h" data-rd-open=${n?t.key:"g:"+t.rows[0].id} data-id=${l?t.rows[0].id:d} aria-expanded=${r} @click=${()=>e.toggle(t)}>
      <b>${s.main}</b>${s.tag?a`<span class="tag">${s.tag}</span>`:d}${s.sub?a`<em>${s.sub}</em>`:d}</button>
    ${n?a`<div class="shots">${[1.5,9,17,25].map(c=>vt(e,n,c))}</div>`:d}
    ${r?a`<div class="in">${n?a`<div class="go">${vt(e,n)}</div>`:l?N(e,t.rows[0]):At(e,t)}</div>`:d}</div>`}function wt(e){return e.pinned?a`<section class="pin"><small>${o("Located record","찾은 기록")}</small><h3 tabindex="-1" data-id=${e.pinned.id}>${h(e.pinned)} · ${H($(e.pinned)).full}</h3>
    ${N(e,e.pinned)}</section>`:d}function xt(e){return a`${A(e.list.days,t=>t.key,t=>{let i=H(t.at);return a`<section class="day"><h3>${i.main}<small>${i.full}</small></h3>
        ${A(t.groups,r=>r.film?r.key:r.rows.at(-1).id,(r,s)=>zt(e,r,s))}</section>`})}`}var Ct=()=>o("Check the record filters.","기록 조회 조건을 확인해 주세요."),L=class{view="all";text="";scoped=!1;params;tasks;work=null;page=null;historyError="";moreError="";gap=!1;adding=!1;needs=y();waiting=y();films=y();list=G([],[],"all","",!1);pinned;linkError="";finding=!1;linkId="";opened=new Set;selected=new Set;slots=new Map;busy=new Set;notice="";focus="";rise=!0;lastFilms=0;lastNeeds=0;source;paint;subscriptions=[];reader;stopList;stopPaused;query;initialView;lastHistory=0;findAbort;alive=!0;attention=nt();holds=at();movies=lt();constructor(t,i,r,s){this.params=t,this.tasks=i;let n=t.get("scope");n==="mcp-calls"&&(this.view="ai"),n==="folder-sync-failures"&&(this.view="bad"),this.initialView=this.view,this.text=t.get("q")||"",this.source=r,this.paint=s}start(){this.search(this.text)}watchOverview(){this.scoped||this.subscriptions.length||this.subscriptions.push(this.movies.subscribe(t=>{t.error||(this.lastFilms=Date.now()),this.films=t,this.regroup()}),this.attention.subscribe(t=>{t.error||(this.lastNeeds=Date.now()),this.needs=t,this.paint()}),this.source.subscribe(t=>{let i=this.current;this.work=t,!t.primary&&!t.stale&&!this.stopPaused?this.stopPaused=this.holds.subscribe(s=>{this.waiting=s,this.sync()}):t.primary&&this.stopPaused&&(this.stopPaused(),this.stopPaused=void 0,this.waiting=y());let r=this.current;r&&(i?.id!==r.id||i.status!==r.status)&&this.drop(r.id),this.sync()}))}get current(){return this.work?.primary||this.waiting.data?.items[0]}get showNow(){return!this.scoped&&this.view==="all"&&!this.text.trim()&&!!this.query}get withFilms(){return!this.scoped&&(this.view==="all"||this.view==="mine")}get ready(){return!!this.historyError||!!this.page&&(!this.withFilms||!!this.films.data||!!this.films.error)}get stale(){return!!this.historyError||this.gap}regroup(){this.list=G(this.page?.items||[],this.films.data?.items||[],this.view,this.text,!!this.page?.nextCursor);let t=this.pinned?.id,i=t&&this.list.groups.find(r=>r.rows.some(s=>s.id===t));if(i){for(let r of i.rows)this.opened.delete(r.id);this.focus=t,this.opened.add(t),this.selected.add(t),this.pinned=void 0}this.sync()}resetFocus(){this.findAbort?.abort(),this.findAbort=void 0,this.finding=!1,this.pinned=void 0,this.linkError="",this.focus=""}search(t){this.text=t,this.notice="",this.stopList?.(),this.reader=void 0,this.lastHistory=0,this.adding=!1,this.resetFocus(),this.page=null,this.gap=!1,this.moreError="",this.historyError="";let i=st(this.params,this.tasks,t);if(this.query=i?.query,this.scoped=!!i?.scoped,!i){this.historyError=Ct(),this.regroup();return}this.regroup(),this.watchOverview();let r=this.reader=ot(i.query),s=!1;this.stopList=r.subscribe(({data:n,error:l,before:c})=>{if(this.gap)return;let m=this.page;if(c){if(this.adding=!1,this.moreError=l?.message||"",n&&this.page){let b=new Map(this.page.items.map(p=>[p.id,p]));for(let p of n.items)b.set(p.id,p);this.page={...n,items:[...b.values()]}}s&&(s=!1,r.nudge())}else{if(this.adding){s=!0;return}if(this.historyError=l?.message||"",n&&!l){let b=gt(m,n,this.opened);b?(this.page=b,this.lastHistory=Date.now()):this.gap=!0}}this.regroup(),m&&!c&&!this.stale&&this.pinned&&!this.findAbort&&this.find(this.linkId,this.pinned)}),this.restoreLink()}restoreLink(){let t=this.params.get("id");t&&this.view===this.initialView&&this.text===(this.params.get("q")||"")&&this.find(t)}choose(t){let i=t!==this.view;i&&this.resetFocus(),this.view=t,this.notice="",this.rise=!0,this.regroup(),i&&this.restoreLink()}async find(t,i){if(!this.query)return;i||(this.resetFocus(),this.linkId=t,this.finding=!0,this.paint());let r=this.findAbort=new AbortController,s=()=>!r.signal.aborted&&(!i||i===this.pinned);try{let n=await ct(this.query,t,r.signal);if(!s())return;this.pinned=n,n?(this.selected.add(n.id),i||(this.focus=n.id)):this.linkError=o("Record not found in this selection.","이 범위에서 기록을 찾을 수 없어요.")}catch(n){s()&&(this.pinned=void 0,this.linkError=S(n).message)}finally{r.signal.aborted||(this.findAbort=void 0,this.finding=!1,this.regroup())}}more(){!this.reader||!this.page?.nextCursor||this.adding||this.stale||(this.adding=!0,this.moreError="",this.paint(),this.reader.more(this.page.nextCursor))}anchor(t){return t.film?this.opened.has(t.key)?t.key:"":t.rows.find(i=>this.opened.has(i.id))?.id||""}offset(t){let i=t.rows.findIndex(r=>this.opened.has(r.id));return i<0?0:Math.floor(i/w)*w}toggle(t,i){let r=this.anchor(t)&&i===void 0;for(let s of t.rows)this.opened.delete(s.id);if(t.film&&this.opened.delete(t.key),!r){let s=t.film?t.key:t.rows[i??0].id;this.opened.add(s),t.rows.length===1&&this.selected.add(s)}i!==void 0&&(this.focus=t.rows[i].id),this.sync()}toggleRow(t,i){if(this.selected.has(i))this.selected.delete(i);else{for(let r of t.rows)this.opened.delete(r.id);this.opened.add(i),this.selected.add(i)}this.sync()}drop(t){this.slots.get(t)?.controller.abort(),this.slots.delete(t)}sync(){if(!this.alive)return;let t=new Map;for(let r of this.list.groups){if(r.film||!this.anchor(r))continue;let s=this.offset(r);for(let n of r.rows.slice(s,s+w))(r.rows.length===1||this.selected.has(n.id))&&t.set(n.id,n)}this.pinned&&t.set(this.pinned.id,this.pinned);let i=this.showNow&&!this.work?.stale?this.current:void 0;i&&!t.has(i.id)&&t.set(i.id,i);for(let r of this.slots.keys())t.has(r)||this.drop(r);for(let r of t.values()){let s=this.slots.get(r.id),n=s&&r!==this.work?.primary&&s.updatedAt!==r.updatedAt;!this.busy.has(r.id)&&(!s||n||s.version!==this.version(r))&&this.load(r)}this.paint()}version(t){let i=this.work?.primary,r=i?.id===t.id?i:t;return[r.status,r.phase,r.observationStatus].join("/")}warn(t){this.notice=t,this.paint()}load(t){this.drop(t.id);let i={controller:new AbortController,version:this.version(t),updatedAt:t.updatedAt};this.slots.set(t.id,i);let r=i.controller.signal;pt(t.id,r).then(s=>{r.aborted||(s.id!==t.id?(i.failed=o("This record has moved. Refresh the list.","기록 연결이 바뀌었어요. 다시 불러와 주세요."),this.reader?.nudge()):!Array.isArray(s.controls)||s.controls.some(n=>!/^[a-f0-9]{24}$/.test(n.revision))?i.failed=o("The available actions could not be verified.","동작을 확인할 수 없어요. 다시 불러와 주세요."):i.item=s)}).catch(s=>{r.aborted||(i.failed=S(s).message)}).finally(()=>{r.aborted||this.paint()}),this.paint()}async act(t,i){if(!this.alive||this.busy.has(t.id)||this.slots.get(t.id)?.item!==t||this.disabled(t))return;let r=ut(t.id,i);if(r){this.busy.add(t.id),this.notice="",this.paint();try{(await r)?.requested===!1&&(this.notice=o("No action was requested. Check the current state.","요청이 실행되지 않았어요. 현재 상태를 확인해 주세요."))}catch(s){this.notice=S(s).status===409?o("This task changed. Check the new action.","작업 상태가 바뀌었어요. 다시 확인해 주세요."):o("Check the task before trying again. ","다시 시도하기 전에 작업을 확인해 주세요. ")+S(s).message}finally{this.busy.delete(t.id),this.alive&&(this.drop(t.id),this.retry(),this.sync())}}}disabled(t){let i=this.current?.id===t.id;return this.work?.stale&&["running","queued","paused"].includes(t.status)?!0:this.busy.has(t.id)||t.observationStatus==="disconnected"||(i?!!this.work?.stale||!this.work?.primary&&!!this.waiting.error||this.current?.status!==t.status:this.stale)}retry(){this.gap||!this.query?this.search(this.text):this.reader?.nudge(),this.attention.nudge(),this.holds.nudge(),this.source.reload(),this.films.error&&this.movies.nudge()}dispose(){this.alive=!1,this.stopList?.(),this.stopPaused?.();for(let t of this.subscriptions)t();this.resetFocus();for(let t of this.slots.keys())this.drop(t)}};var kt=B`
  :host {
    position:relative; flex:1; min-height:0; min-width:0;
    --dim:color-mix(in srgb,var(--color-ink) 50%,transparent);
    --faint:color-mix(in srgb,var(--color-ink) 30%,transparent);
    --hair:color-mix(in srgb,var(--color-ink) 9%,transparent);
    --gutter:210px; --sticky:96px;
  }
  .flow {
    position:absolute; inset:0; overflow-y:auto; scrollbar-width:none; scroll-padding-top:var(--sticky);
    background:var(--color-records-stage); line-height:1.5; overflow-wrap:anywhere;
  }
  button {text-align:start;}
  a {color:inherit; text-decoration:none;}
  .glow {position:sticky; top:0; height:0; z-index:var(--layer-records-glow); pointer-events:none;}
  .glow::after {
    content:""; position:absolute; inset:0 0 auto; height:60vh;
    background:radial-gradient(900px 480px at 30% 0,color-mix(in srgb,var(--color-progress) 10%,transparent),transparent 70%);
  }
  .wrap {position:relative; width:min(1240px,100% - clamp(48px,9vw,180px)); margin:auto; padding:40px 0 160px;}
  .top {
    position:sticky; top:0; z-index:var(--layer-records-top); display:flex; flex-wrap:wrap; align-items:center;
    gap:12px 28px; padding:24px 0 18px; background:var(--color-records-stage);
  }
  .top::after {
    content:""; position:absolute; inset:100% 0 auto; height:34px;
    background:linear-gradient(var(--color-records-stage),transparent); pointer-events:none;
  }
  h1 {margin:0 auto 0 0; font-size:var(--font-size-15); font-weight:500; line-height:1.17; letter-spacing:.14em; color:var(--color-progress);}
  .words {display:flex; gap:24px; font-size:var(--font-size-16); color:var(--dim);}
  .words button {position:relative; padding:6px 0; transition:color var(--duration-fast);}
  .is-on {color:var(--color-ink);}
  .is-on::after {
    content:""; position:absolute; inset:auto 0 0; height:2px; border-radius:var(--radius-pill);
    background:var(--color-progress); animation:grow calc(var(--duration-base)*4/3) var(--ease-records) both;
  }
  @keyframes grow {from {transform:scaleX(0);}}
  i {font-style:normal;}
  .words i {color:var(--color-danger); margin-left:5px;}
  .find {
    height:42px; width:clamp(230px,16vw,280px); padding:0 18px; border:0; border-radius:var(--radius-pill);
    color:inherit; background:var(--color-records-field); font:inherit; font-size:var(--font-size-15);
  }
  .find:focus {outline:0; background:var(--hair);}
  .find::placeholder {color:var(--dim);}
  .scope,.acts,.go,.end {display:flex; flex-wrap:wrap; align-items:baseline; gap:8px 24px; font-size:var(--font-size-15);}
  .scope,.pin {padding:12px 0 30px;}
  .scope a,.go,.end button,.msg button {color:var(--color-progress);}
  .now {margin:34px 0 84px;}
  .is-rising .now {animation:rise calc(var(--duration-base) * 8/3) var(--ease-records) both;}
  .now small {display:block; margin-bottom:16px; font-size:var(--font-size-15); letter-spacing:.14em; color:var(--dim);}
  .is-still p {font-size:var(--font-size-24); color:var(--faint);}
  h2 {margin:0; font-size:var(--font-size-records-work); font-weight:650; letter-spacing:-.03em; line-height:1.12;}
  h2 + p {margin:12px 0 0; font-size:var(--font-size-21); color:color-mix(in srgb,var(--color-ink) 78%,transparent);}
  time {font-variant-numeric:tabular-nums;}
  p time {margin-left:12px; color:var(--color-records-work);}
  .bar {width:min(520px,100%); height:4px; margin-top:24px; border-radius:var(--radius-pill); background:var(--hair); overflow:hidden;}
  .bar span {display:block; height:100%; border-radius:inherit; background:var(--color-records-work); transition:width calc(var(--duration-base)*2);}
  .is-open[role=progressbar] span {width:34%; animation:travel var(--duration-breath) ease-in-out infinite;}
  :host-context([data-motion=reduced]) .bar span {animation:none;}
  @keyframes travel {from {transform:translateX(-100%);} to {transform:translateX(295%);}}
  .acts {margin-top:20px; color:var(--dim);}
  .need {display:flex; align-items:baseline; gap:14px; margin-top:30px; font-size:var(--font-size-18);}
  .need::before {content:""; width:8px; height:8px; flex:none; border-radius:var(--radius-pill); background:var(--color-danger); transform:translateY(-2px);}
  .need + .need {margin-top:12px;}
  .need button {flex:none; font-size:var(--font-size-15); color:var(--color-progress);}
  a:hover,button:enabled:hover {color:var(--color-ink);}
  .day {position:relative; padding-left:var(--gutter); margin-bottom:80px;}
  .day > h3 {
    position:sticky; top:var(--sticky); float:left; width:150px; margin:0 0 0 calc(-1 * var(--gutter));
    font-size:var(--font-size-30); font-weight:650; letter-spacing:-.02em; line-height:1.15;
  }
  h3 small {display:block; margin-top:6px; font-size:var(--font-size-14); font-weight:400; letter-spacing:0; color:var(--dim);}
  .day::before {
    content:""; position:absolute; left:calc(var(--gutter) - 32px); top:8px; bottom:-30px; width:1px;
    background:linear-gradient(var(--hair),var(--hair) 80%,transparent);
  }
  .it {position:relative; padding:0 0 42px 34px;}
  .is-rising .it {
    animation:rise calc(var(--duration-base)*7/3) var(--ease-records) calc(var(--i)*var(--duration-fast)/3) both;
  }
  @keyframes rise {from {opacity:0; transform:translateY(22px); filter:blur(6px);}}
  .it > time {position:absolute; left:-110px; top:4px; width:74px; text-align:right; font-size:var(--font-size-15); color:var(--dim);}
  .it::before {
    content:""; position:absolute; left:-35px; top:11px; width:7px; height:7px; border-radius:var(--radius-pill);
    background:var(--mark,var(--color-ink)); box-shadow:var(--shadow-records-mark);
  }
  .is-quiet {--mark:var(--faint); padding-bottom:28px;}
  .is-quiet::before {left:-34px; width:5px; height:5px;}
  .is-ai {--mark:var(--color-progress);}
  .is-bad {--mark:var(--color-danger);}
  .h {display:inline-block; max-width:100%; overflow-wrap:anywhere;}
  .h b {font-size:var(--font-size-24); font-weight:600; letter-spacing:-.01em; transition:color var(--duration-fast);}
  .h:hover b {color:var(--color-progress);}
  .h em {margin-left:12px; font-style:normal; font-size:var(--font-size-16); color:var(--dim);}
  .tag {display:inline-block; margin-left:10px; padding:2px 10px; border-radius:var(--radius-pill); background:var(--color-records-field); font-size:var(--font-size-13); color:var(--dim); vertical-align:3px;}
  .is-quiet b {font-size:var(--font-size-16); font-weight:400; color:var(--dim);}
  .is-quiet .h b::after {content:" ▾"; opacity:.5;}
  .shots {display:flex; gap:10px; margin-top:16px;}
  .shot {
    width:124px; min-width:0; aspect-ratio:124/220; border-radius:var(--radius-14); overflow:hidden;
    background:var(--color-records-film); transition:transform var(--duration-slow) var(--ease-records),box-shadow var(--duration-slow);
  }
  .shot:hover {transform:translateY(-8px) scale(1.03); box-shadow:var(--shadow-records-film);}
  video:not([hidden]) + span {display:none;}
  .shot span {display:grid; height:100%; place-items:center; color:var(--dim);}
  video {width:100%; height:100%; object-fit:cover; display:block;}
  .in {animation:reveal var(--duration-slow) var(--ease-records) both;}
  @keyframes reveal {from {opacity:0; transform:translateY(-8px);}}
  .facts {display:grid; grid-template-columns:min(130px,30%) minmax(0,1fr); gap:8px 20px; margin:18px 0 0; max-width:720px; font-size:var(--font-size-15);}
  .facts > div {display:contents;}
  dt {color:var(--dim);}
  dd {margin:0; color:color-mix(in srgb,var(--color-ink) 86%,transparent);}
  .msg {margin:14px 0 0; max-width:720px; font-size:var(--font-size-15); color:color-mix(in srgb,var(--color-ink) 80%,transparent);}
  .msg.is-bad,.is-bad i {color:var(--color-danger);}
  .go {margin-top:18px;}
  .rows {margin-top:12px; max-width:900px;}
  .row > button {
    display:grid; grid-template-columns:64px minmax(0,1.2fr) minmax(0,1fr) 90px; gap:18px;
    width:100%; padding:7px 12px; margin-left:-12px; border-radius:var(--radius-10);
    font-size:var(--font-size-15); color:var(--dim); transition:background var(--duration-fast);
  }
  .row > button:hover {background:var(--color-records-field);}
  .row b {font-weight:400; color:color-mix(in srgb,var(--color-ink) 84%,transparent);}
  .row b,.row span {white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}
  .row i {text-align:right;}
  .row .in {padding:0 0 16px 82px;}
  .wait {margin:12px 0 0; font-size:var(--font-size-15); color:var(--faint);}
  .none,.end {padding-left:calc(var(--gutter) + 34px); color:var(--faint);}
  .none {padding-top:60px; font-size:var(--font-size-22);}
  @media (max-width:1100px) {
    :host {--gutter:190px;}
    .day > h3 {width:100px; font-size:var(--font-size-24);}
    .it > time {left:-116px;}
    .words {gap:16px; font-size:var(--font-size-15);}
  }
  @media (max-width:900px) {
    :host {--gutter:80px; --sticky:146px;}
    .words {order:1; width:100%; flex-wrap:wrap;}
    .day > h3 {position:static; float:none; width:auto; padding-bottom:24px;}
    h3 small {display:inline; margin-left:12px;}
    .day::before {top:62px;}
    .it {padding-left:0;}
    .row > button {grid-template-columns:48px 1fr 72px; gap:8px;}
    .row span {grid-column:2; grid-row:2;}
    .row .in {padding-left:0;}
    .none,.end {padding-left:0;}
  }
`;function It(e,t){let i=[["all",o("Everything","전부")],["mine",o("What I made","내가 만든 것")],["ai",o("What an outside AI did","외부 AI가 한 일")],["bad",o("Problems","문제")]],r=o("Find — a name, file or folder","찾기 — 이름, 파일, 폴더");return a`<header class="top"><h1>${o("RECORDS","RECORDS · 기록")}</h1>
    <div class="words">${i.map(([s,n])=>a`<button data-rd-filter=${s} aria-pressed=${e.view===s}
      class=${e.view===s?"is-on":""} @click=${()=>e.choose(s)}>${n}${s==="bad"&&e.list.problems?a`<i title=${o("In the loaded records","불러온 기록 중")}>${e.list.problems}</i>`:d}</button>`)}</div>
    <input class="find" data-rd-find aria-label=${r} maxlength="120" placeholder=${r}
      title=${o("Search records, messages and film titles","기록과 오류 메시지, 영화 이름 검색")}
      .value=${e.text} @input=${t} @compositionend=${t}></header>`}function Pt(e){if(!e.params.size)return d;let t={"comfy-model-downloads":o("ComfyUI model downloads","ComfyUI 모델 받기"),"comfy-updates":o("ComfyUI updates","ComfyUI 업데이트"),"comfy-nodes":o("ComfyUI custom nodes","ComfyUI 커스텀 노드"),"comfy-runtime":o("ComfyUI start and stop","ComfyUI 실행"),"folder-scans":o("Folder scans","폴더 확인"),"model-files":o("Model files","모델 파일 정리"),"prompt-ai":o("Prompt AI","프롬프트 AI"),"music-ai":o("Music AI","음악 AI"),"civitai-downloads":o("Civitai downloads","Civitai 받기"),"folder-sync-failures":o("Folder sync issues","폴더 동기화 실패"),"mcp-calls":o("AI connections","AI 연결 실행"),assets:o("Assets","자산"),comfy:"ComfyUI",civitai:"Civitai",prompts:o("Prompts","프롬프트"),mcp:o("AI connections","AI 연결 실행")},i=[...e.params].filter(([r])=>r!=="id"&&r!=="q"&&!(r==="domain"&&e.params.has("scope"))).map(([,r])=>t[r]||r);return a`<div class="scope">${i.length?a`<span>${o("Showing","조회 범위")} · ${i.join(" · ")}</span>`:d}
    <a href=${e.tasks?"#tasks/all":"#activity/all"}>${o("All records","전체 기록 보기")}</a></div>`}function Lt(e){let t=e.page,i=e.withFilms,r=!e.ready,s=t&&!e.list.groups.length&&!e.pinned&&!e.finding&&!e.stale&&!r&&!(i&&e.films.error),n=t?.total?.toLocaleString(),l=e.text.trim()?o(n+" matching records","일치하는 기록 "+n+"건"):o(n+" records in all","전체 "+n+"건");return a`${Pt(e)}
    ${e.notice?v(e.notice):d}
    ${e.historyError?v((t?o("Last updated ","마지막 확인 ")+f(e.lastHistory)+" · ":o("Cannot read records. ","기록을 읽지 못했어요. "))+e.historyError,()=>e.retry()):d}
    ${e.gap?v(o("History has changed. Reload from the start.","기록 순서가 달라졌어요. 처음부터 다시 불러와 주세요."),()=>e.retry()):d}
    ${i&&e.films.error?v(o("Cannot refresh films.","영화 목록을 갱신하지 못했어요.")+(e.lastFilms?" "+f(e.lastFilms):""),()=>e.retry()):d}
    ${e.linkError?v(e.linkError,()=>e.find(e.linkId)):d}
    ${e.showNow?yt(e):d}
    ${e.finding||r?P():d}
    ${wt(e)}
    ${r?d:xt(e)}
    ${s?a`<p class="none">${t.nextCursor?o("No matches on these days.","불러온 기간에는 일치하는 기록이 없어요."):e.text.trim()?o("Nothing matches your search.","찾는 말과 맞는 기록이 없어요."):e.view==="bad"?o("No problems.","문제가 없어요."):o("Nothing here yet.","아직 아무것도 없어요.")}</p>`:d}
    ${e.moreError?v(e.moreError,()=>e.more()):d}
    <p class="end">${t?.nextCursor?a`<button data-rd-more ?disabled=${e.adding||e.stale} @click=${()=>e.more()}>
      ${e.adding?o("Reading…","읽는 중…"):o("Earlier days","더 지난 날 보기")}</button>`:d}
      ${t?.total?a`<span>${l}</span>`:d}</p>`}var D=class extends Y{static styles=[X,J,kt];state;timer;debounce;risen;open(t,i,r){this.state=new L(t,i,r,()=>this.requestUpdate()),this.state.start()}disconnectedCallback(){window.clearInterval(this.timer),window.clearTimeout(this.debounce),window.clearTimeout(this.risen),this.state.dispose(),super.disconnectedCallback()}input=t=>{if(window.clearTimeout(this.debounce),t.isComposing)return;let i=t.target.value;i!==this.state.text&&(this.debounce=window.setTimeout(()=>this.state.search(i),180))};updated(){let t=this.state,i=this.renderRoot,r=i.querySelector("[data-rd-clock]");r&&this.timer===void 0?this.timer=window.setInterval(()=>{document.hidden||this.requestUpdate()},1e3):!r&&this.timer!==void 0&&(window.clearInterval(this.timer),this.timer=void 0);let s=i.querySelector(".flow");if(t.rise&&t.ready&&(s.scrollTop=0,t.rise=!1,this.rise(s)),t.focus){let n=i.querySelector('[data-id="'+CSS.escape(t.focus)+'"]');n&&(t.focus="",n.focus({preventScroll:!0}),n.scrollIntoView({block:"center"}))}}rise(t){window.clearTimeout(this.risen),t.classList.remove("is-rising"),t.offsetHeight,t.classList.add("is-rising"),this.risen=window.setTimeout(()=>t.classList.remove("is-rising"),1500)}render(){return a`<div class="flow"><div class="glow"></div><div class="wrap">${It(this.state,this.input)}
      <div class="body">${Lt(this.state)}</div></div></div>`}};customElements.define("awiw-records",D);function de(e){let t;return{mount(i,r,s){t=new D,t.open(s,r==="tasks",e),i.replaceChildren(t)},unmount(){t?.remove(),t=void 0}}}export{de as createRecordsWorkspace};
