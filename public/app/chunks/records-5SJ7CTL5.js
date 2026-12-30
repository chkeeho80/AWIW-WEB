import{a as it}from"./chunk-WBJXNJB4.js";import{b as et}from"./chunk-P5V5MZWQ.js";import{a as J,b as P}from"./chunk-QYM4G5GO.js";import{a as z}from"./chunk-6WK3TBDB.js";import"./chunk-ZUZV5KDR.js";import{a as tt}from"./chunk-3D4TNQSZ.js";import{a as A,c as w,d as U,e as K}from"./chunk-OMMK72TZ.js";import{a as Q,d as o,i as I}from"./chunk-KKWXFMDU.js";import"./chunk-CM2AUCRV.js";import{a as B,b as a,e as d,h as X,i as _,j as Z}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var rt=t=>"/api/activity?"+t,st=t=>"/api/activity/"+encodeURIComponent(t),ot=t=>AbortSignal.any([t,AbortSignal.timeout(15e3)]);function H(t){return K({initial:w(),read:U(t,15e3),delay:()=>6e3,pauseWhenHidden:!0})}function nt(t,e,i){let r=new URLSearchParams;for(let n of["scope","domain","status","from","since","to","until","sourceKind","sourceId","actorKind","clientId","taskPeriod","id","q"]){if(!t.has(n))continue;let l=t.get(n);if(t.getAll(n).length!==1||!l&&n!=="q"||n==="id"&&!/^[a-f0-9]{32}$/.test(l))return null;n!=="id"&&n!=="q"&&r.set(n,l)}if(i.length>120)return null;let s=r.size>0;return r.set("view",e&&s?"tasks":"history"),r.set("presentation","none"),r.set("limit","500"),i.trim()&&r.set("q",i.trim()),{query:r,scoped:s}}function at(t){let e=null,i=K({initial:{...w(),before:e},read:async(r,s)=>{let n=e;e=null;let l=new URLSearchParams(t);return n&&l.set("before",n),{...await U(rt(l),15e3)(w(),s),before:n}},pauseWhenHidden:!0,delay:()=>6e3});return{subscribe:i.subscribe,nudge:i.nudge,more(r){e=r,i.nudge()}}}var lt=()=>H("/api/activity?view=tasks&status=attention&limit=3&presentation=none"),dt=()=>H("/api/activity?view=tasks&status=paused&limit=1&presentation=none"),ct=()=>H("/api/canvas/boards");function pt(t,e){return"/api/canvas/boards/"+encodeURIComponent(t.id)+"/files/"+encodeURIComponent(t.film.fileId)+"#t="+e}async function ut(t,e,i){let r=new URLSearchParams(t);return r.set("id",e),r.set("limit","1"),(await I(rt(r),{signal:ot(i)})).items[0]}var L=new Map;async function ht(t,e){let i=L.get(t);return i&&await i.catch(()=>{}),e.throwIfAborted(),I(st(t)+"?view=records",{signal:ot(e)})}function ft(t,e){if(!e.revision||L.has(t))return null;let i=I(st(t)+"/control?view=summary",{body:{action:e.action,expectedControl:e.revision},signal:AbortSignal.timeout(3e4)}).finally(()=>L.delete(t));return L.set(t,i),i}var x=40,S=()=>Q()==="ko",G=()=>S()?"ko-KR":"en-GB",g=t=>t.target===t.titleEn||t.target===t.titleKo?"":t.target||"",y=t=>(S()?t.titleKo:t.titleEn)||t.titleEn||t.titleKo||"",$=t=>t.replace(/^External AI · |^외부 AI · |^AWIW · |^Canvas · /,""),E=t=>Date.parse(t.finishedAt||t.updatedAt||t.createdAt),N=t=>["failed","partial","interrupted"].includes(t.status)||t.phase==="action-required";function h(t){return new Date(t).toLocaleTimeString(G(),{hour:"2-digit",minute:"2-digit",hour12:!1})}function gt(t){let e=Math.max(0,Math.floor((Date.now()-Date.parse(t))/1e3)),i=Math.floor(e/60),r=s=>String(s).padStart(2,"0");return(i>=60?Math.floor(i/60)+":"+r(i%60):i)+":"+r(e%60)}function k(t){return{complete:o("done","완료"),failed:o("failed","실패"),partial:o("partly done","일부만 됨"),interrupted:o("interrupted","끊김"),canceled:o("canceled","취소됨"),running:o("running","진행 중"),queued:o("waiting","대기 중"),paused:o("paused","멈춤")}[t.status]||t.status}var mt=t=>new Date(t).toDateString();function D(t){let e=new Date(t),i=new Date,r=new Date;return r.setDate(i.getDate()-1),{main:e.toDateString()===i.toDateString()?o("Today","오늘"):e.toDateString()===r.toDateString()?o("Yesterday","어제"):e.toLocaleDateString(G(),{month:"short",day:"numeric"}),full:e.toLocaleDateString(G(),{month:"long",day:"numeric",weekday:"short"})}}function V(t){return t.domain==="mcp"?"ai":t.domain==="assets"&&t.action==="scan"||t.domain==="comfy"&&t.action==="launch"||/check/i.test(t.action)?"auto":"mine"}function St(t,e){return e==="bad"?JSON.stringify([e,t.domain,t.action,t.titleEn,t.status]):e==="ai"?"ai:"+t.target:e==="auto"?e:t.domain==="comfy"&&t.action==="execution"?"make":t.domain+"/"+t.action}function O(t,e,i,r,s){let n=[],l=new Map,c=0,f=1/0;for(let p of[...t].sort((u,m)=>E(m)-E(u))){let u=E(p),m=V(p),T=N(p);if(T&&c++,f=Math.min(f,u),i==="bad"?!T:i!=="all"&&i!==m)continue;let j=T?"bad":m,M=mt(u)+":"+St(p,j),C=l.get(M);if(C&&C.from-u<18e5)C.rows.push(p),C.from=u;else{let Y={key:M,kind:j,rows:[p],at:u,from:u};l.set(M,Y),n.push(Y)}}if(i==="all"||i==="mine"){let p=r.trim().toLowerCase();for(let u of e){let m=Date.parse(u.updatedAt);!u.film?.fileId||!m||(p?!u.name?.toLowerCase().includes(p):s&&m<f)||n.push({key:"film:"+u.id,kind:"mine",rows:[],film:u,at:m,from:m})}}let b=[];for(let p of n.sort((u,m)=>m.at-u.at)){let u=mt(p.at);b.at(-1)?.key!==u&&b.push({key:u,at:p.at,groups:[]}),b.at(-1).groups.push(p)}return{days:b,groups:n,problems:c}}function vt(t){if(t.film)return{main:o("Film","영화")+" “"+(t.film.name||o("Film","영화"))+"”"};let e=t.rows[0],i=t.rows.length,r=new Map;for(let c of t.rows)r.set(y(c),(r.get(y(c))||0)+1);let s=[...r].sort((c,f)=>f[1]-c[1]).slice(0,3).map(([c,f])=>$(c)+(f>1?" "+f:"")).join(", "),n=h(t.from)+"–"+h(t.at),l=$(y(e))+(i>1?" "+i:"");return t.kind==="auto"?{main:o("Done on its own "+i+" — ","자동으로 한 일 "+i+" — ")+s}:t.kind==="ai"?{main:o((e.target||"An outside AI")+" used the app",(e.target||"외부 AI")+"가 앱을 불렀어요"),sub:o(i+" time"+(i>1?"s":""),i+"번"),tag:o("outside AI","외부 AI")}:t.kind==="bad"?{main:l,sub:[i>1?"":g(e),k(e)].filter(Boolean).join(" · ")}:e.domain==="comfy"&&e.action==="execution"?{main:o("Made "+i+" time"+(i>1?"s":""),"만들기 "+i+"번"),sub:s+(i>1?" · "+n:"")}:{main:l,sub:i>1?n:g(e)}}function bt(t,e,i){if(!t||!e.nextCursor||!t.items.length)return e;let r=new Set(t.items.map(l=>l.id)),s=e.items.filter(l=>r.has(l.id));if(t.nextCursor&&t.items.length<=e.items.length&&!t.items.slice(s.length).some(l=>i?.has(l.id)))return e;if(!s.length||s.some((l,c)=>l.id!==t.items[c].id))return null;let n=e.items.concat(t.items.slice(s.length));return e.total-n.length!==t.total-t.items.length?null:{items:n,total:e.total,nextCursor:t.nextCursor}}function v(t,e){return a`<p class="msg is-bad" role="alert">${t}
    ${e?a`<button @click=${e}>${o("Try again","다시 시도")}</button>`:d}</p>`}var q=()=>a`<p class="wait" role="status">${o("Reading…","읽는 중…")}</p>`;function yt(t,e){let i=t.slots.get(e.id);if(i?.failed)return v(i.failed,()=>t.load(e));let r=i?.item;return r?r.controls.map(s=>a`<button data-rd-control=${s.action} ?disabled=${t.disabled(r)}
    @click=${()=>t.act(r,s)}>${(S()?s.labelKo:s.labelEn)||s.labelEn||s.action}</button>`):d}function At(t){let e=h(Date.parse(t.startedAt||t.createdAt))+(t.finishedAt?" – "+h(Date.parse(t.finishedAt)):""),i=[{label:o("State","상태"),value:k(t)},{label:o("When","시간"),value:e}];g(t)&&i.push({label:o("For","대상"),value:g(t)});for(let r of t.detail.facts||[])r.value!=null&&r.value!==""&&i.push({label:(S()?r.labelKo:r.labelEn)||r.labelEn||"",value:String(r.value)});return t.progress&&i.push({label:o("Progress","진행"),value:t.progress.completed+" / "+t.progress.total}),et(i,"—")}function W(t,e){let i=t.slots.get(e.id);if(i?.failed)return v(i.failed,()=>t.load(e));let r=i?.item;if(!r)return q();let s=r.detail,n=(S()?s.messageKo:s.messageEn)||s.message,l=(s.errors||[]).map(c=>typeof c=="string"?c:c?.target&&c.message?c.target+" · "+c.message:c?.message).filter(Boolean);return a`${At(r)}
    ${n?a`<p class="msg">${n}</p>`:d}
    ${l.map(c=>a`<p class="msg is-bad">${c}</p>`)}
    <div class="go">${yt(t,e)}
      ${r.route?a`<a href=${r.route}>${o("Open where it was done","한 곳 열기")}</a>`:d}</div>`}function zt(t,e){let i=t.work?.primary?t.work.percent:J(e),r=e.startedAt||e.createdAt,s=(t.work?.total||0)-1;return a`<h2>${$(y(e))}</h2>
    <p>${V(e)==="auto"?o("Automatic · ","자동 · "):d}${g(e)?$(g(e)):k(e)}${e.status!=="running"&&g(e)?" · "+k(e):d}${e.status==="paused"?a`<time>${o("since ","")}${D(Date.parse(r)).main}${o("","부터")}</time>`:a`<time data-rd-clock=${r}>${gt(r)}</time>`}</p>
    ${i==null&&e.status==="paused"?d:a`<div class=${i==null?"bar is-open":"bar"} role="progressbar" aria-label=${y(e)} aria-valuenow=${i??d}>
      <span style=${i==null?d:"width:"+i+"%"}></span></div>`}
    <div class="acts">${e.route?a`<a href=${e.route}>${o("Open","열기")}</a>`:d}
      ${yt(t,e)}${s>0?a`<span>${o(s+" more after it","그 뒤에 기다리는 일 "+s)}</span>`:d}</div>`}function xt(t){let e=t.current,i=t.needs.data?.items||[],r=t.work?.stale||t.waiting.error,s=!t.work||!t.work.primary&&!t.waiting.data||!t.needs.data,n=!e&&!i.length&&!r&&!t.needs.error;return a`<section class=${n?"now is-still":"now"}><small>${o("Now","지금")}</small>
    ${e?zt(t,e):n?s?q():a`<p>${o("Nothing is running.","돌아가는 일이 없어요.")}</p>`:d}
    ${r?v(o("Work status delayed.","작업 상태 갱신이 지연되고 있어요.")+(t.work?.observedAt?" "+h(t.work.observedAt):""),()=>t.retry()):d}
    ${t.needs.error?v(o("Could not refresh problems.","문제 목록을 갱신하지 못했어요.")+(t.lastNeeds?" "+h(t.lastNeeds):""),()=>t.retry()):d}
    ${z(i,l=>l.id,l=>a`<div class="need"><span>${$(y(l))}${g(l)?" — "+g(l):""} · ${k(l)}</span>
      <button data-rd-jump=${l.id} ?disabled=${!!t.needs.error} @click=${()=>{t.choose("bad"),t.find(l.id)}}>${o("See it","자세히")}</button></div>`)}
  </section>`}function wt(t,e,i){let r=n=>{try{it(e.id)}catch{n.preventDefault(),t.warn(o("Cannot select this film.","영화를 선택하지 못했어요."))}},s=o("Open the film","영화 열기");return i===void 0?a`<a href="#director/canvas" @click=${r}>${s}</a>`:a`<a class="shot" href="#director/canvas" @click=${r} aria-label=${s+" "+e.name+" "+i+o("s","초")}>
    <video @error=${n=>{n.currentTarget.hidden=!0}}
      @loadeddata=${n=>{n.currentTarget.hidden=!1}} .muted=${!0} playsinline loop preload="metadata" src=${pt(e,i)}
      @mouseenter=${n=>{Z()||n.currentTarget.play().catch(()=>{})}}
      @mouseleave=${n=>n.currentTarget.pause()}></video><span>${s}</span></a>`}function Ct(t,e){let i=t.offset(e),r=Math.min(i+x,e.rows.length);return a`<div class="rows">
    ${z(e.rows.slice(i,r),s=>s.id,s=>{let n=t.selected.has(s.id);return a`<div class=${"row"+(n?" is-open":"")+(N(s)?" is-bad":"")}>
        <button data-id=${s.id} data-rd-row=${s.id} aria-expanded=${n} @click=${()=>t.toggleRow(e,s.id)}>
          <time>${h(E(s))}</time><b>${$(y(s))}</b><span>${g(s)}</span><i>${k(s)}</i>
        </button>${n?a`<div class="in">${W(t,s)}</div>`:d}</div>`})}
    ${e.rows.length>x?a`<div class="go">
      <button ?disabled=${!i} @click=${()=>t.toggle(e,i-x)}>${o("Previous","이전")}</button>
      <span>${i+1}–${r} / ${e.rows.length}</span>
      <button ?disabled=${r===e.rows.length} @click=${()=>t.toggle(e,r)}>${o("Next","다음")}</button></div>`:d}</div>`}function It(t,e,i){let r=!!t.anchor(e),s=vt(e),n=e.film,l=e.rows.length===1;return a`<div class=${"it is-"+(e.kind==="auto"?"quiet":e.kind)+(r?" is-open":"")} style=${"--i:"+Math.min(i,10)}>
    <time>${h(e.at)}</time><button class="h" data-rd-open=${n?e.key:"g:"+e.rows[0].id} data-id=${l?e.rows[0].id:d} aria-expanded=${r} @click=${()=>t.toggle(e)}>
      <b>${s.main}</b>${s.tag?a`<span class="tag">${s.tag}</span>`:d}${s.sub?a`<em>${s.sub}</em>`:d}</button>
    ${n?a`<div class="shots">${[1.5,9,17,25].map(c=>wt(t,n,c))}</div>`:d}
    ${r?a`<div class="in">${n?a`<div class="go">${wt(t,n)}</div>`:l?W(t,e.rows[0]):Ct(t,e)}</div>`:d}</div>`}function $t(t){return t.pinned?a`<section class="pin"><small>${o("Located record","찾은 기록")}</small><h3 tabindex="-1" data-id=${t.pinned.id}>${y(t.pinned)} · ${D(E(t.pinned)).full}</h3>
    ${W(t,t.pinned)}</section>`:d}function kt(t){return a`${z(t.list.days,e=>e.key,e=>{let i=D(e.at);return a`<section class="day"><h3>${i.main}<small>${i.full}</small></h3>
        ${z(e.groups,r=>r.film?r.key:r.rows.at(-1).id,(r,s)=>It(t,r,s))}</section>`})}`}var Pt=()=>o("Check the record filters.","기록 조회 조건을 확인해 주세요."),R=class{view="all";text="";scoped=!1;params;tasks;work=null;page=null;historyError="";moreError="";gap=!1;adding=!1;needs=w();waiting=w();films=w();list=O([],[],"all","",!1);pinned;linkError="";finding=!1;linkId="";opened=new Set;selected=new Set;slots=new Map;busy=new Set;notice="";focus="";rise=!0;lastFilms=0;lastNeeds=0;paint;subscriptions=[];reader;stopList;stopPaused;query;initialView;lastHistory=0;findAbort;alive=!0;attention=lt();holds=dt();movies=ct();constructor(e,i,r){this.params=e,this.tasks=i;let s=e.get("scope");s==="mcp-calls"&&(this.view="ai"),s==="folder-sync-failures"&&(this.view="bad"),this.initialView=this.view,this.text=e.get("q")||"",this.paint=r}start(){this.search(this.text)}watchOverview(){if(this.scoped||this.subscriptions.length)return;let e=i=>{if(!i)return;let r=this.current;this.work=i,!i.primary&&!i.stale&&!this.stopPaused?this.stopPaused=this.holds.subscribe(n=>{this.waiting=n,this.sync()}):i.primary&&this.stopPaused&&(this.stopPaused(),this.stopPaused=void 0,this.waiting=w());let s=this.current;s&&(r?.id!==s.id||r.status!==s.status)&&this.drop(s.id),this.sync()};this.subscriptions.push(this.movies.subscribe(i=>{i.error||(this.lastFilms=Date.now()),this.films=i,this.regroup()}),this.attention.subscribe(i=>{i.error||(this.lastNeeds=Date.now()),this.needs=i,this.paint()}),P.subscribe(e)),e(P.get())}get current(){return this.work?.primary||this.waiting.data?.items[0]}get showNow(){return!this.scoped&&this.view==="all"&&!this.text.trim()&&!!this.query}get withFilms(){return!this.scoped&&(this.view==="all"||this.view==="mine")}get ready(){return!!this.historyError||!!this.page&&(!this.withFilms||!!this.films.data||!!this.films.error)}get stale(){return!!this.historyError||this.gap}regroup(){this.list=O(this.page?.items||[],this.films.data?.items||[],this.view,this.text,!!this.page?.nextCursor);let e=this.pinned?.id,i=e&&this.list.groups.find(r=>r.rows.some(s=>s.id===e));if(i){for(let r of i.rows)this.opened.delete(r.id);this.focus=e,this.opened.add(e),this.selected.add(e),this.pinned=void 0}this.sync()}resetFocus(){this.findAbort?.abort(),this.findAbort=void 0,this.finding=!1,this.pinned=void 0,this.linkError="",this.focus=""}search(e){this.text=e,this.notice="",this.stopList?.(),this.reader=void 0,this.lastHistory=0,this.adding=!1,this.resetFocus(),this.page=null,this.gap=!1,this.moreError="",this.historyError="";let i=nt(this.params,this.tasks,e);if(this.query=i?.query,this.scoped=!!i?.scoped,!i){this.historyError=Pt(),this.regroup();return}this.regroup(),this.watchOverview();let r=this.reader=at(i.query),s=!1;this.stopList=r.subscribe(({data:n,error:l,before:c})=>{if(this.gap)return;let f=this.page;if(c){if(this.adding=!1,this.moreError=l?.message||"",n&&this.page){let b=new Map(this.page.items.map(p=>[p.id,p]));for(let p of n.items)b.set(p.id,p);this.page={...n,items:[...b.values()]}}s&&(s=!1,r.nudge())}else{if(this.adding){s=!0;return}if(this.historyError=l?.message||"",n&&!l){let b=bt(f,n,this.opened);b?(this.page=b,this.lastHistory=Date.now()):this.gap=!0}}this.regroup(),f&&!c&&!this.stale&&this.pinned&&!this.findAbort&&this.find(this.linkId,this.pinned)}),this.restoreLink()}restoreLink(){let e=this.params.get("id");e&&this.view===this.initialView&&this.text===(this.params.get("q")||"")&&this.find(e)}choose(e){let i=e!==this.view;i&&this.resetFocus(),this.view=e,this.notice="",this.rise=!0,this.regroup(),i&&this.restoreLink()}async find(e,i){if(!this.query)return;i||(this.resetFocus(),this.linkId=e,this.finding=!0,this.paint());let r=this.findAbort=new AbortController,s=()=>!r.signal.aborted&&(!i||i===this.pinned);try{let n=await ut(this.query,e,r.signal);if(!s())return;this.pinned=n,n?(this.selected.add(n.id),i||(this.focus=n.id)):this.linkError=o("Record not found in this selection.","이 범위에서 기록을 찾을 수 없어요.")}catch(n){s()&&(this.pinned=void 0,this.linkError=A(n).message)}finally{r.signal.aborted||(this.findAbort=void 0,this.finding=!1,this.regroup())}}more(){!this.reader||!this.page?.nextCursor||this.adding||this.stale||(this.adding=!0,this.moreError="",this.paint(),this.reader.more(this.page.nextCursor))}anchor(e){return e.film?this.opened.has(e.key)?e.key:"":e.rows.find(i=>this.opened.has(i.id))?.id||""}offset(e){let i=e.rows.findIndex(r=>this.opened.has(r.id));return i<0?0:Math.floor(i/x)*x}toggle(e,i){let r=this.anchor(e)&&i===void 0;for(let s of e.rows)this.opened.delete(s.id);if(e.film&&this.opened.delete(e.key),!r){let s=e.film?e.key:e.rows[i??0].id;this.opened.add(s),e.rows.length===1&&this.selected.add(s)}i!==void 0&&(this.focus=e.rows[i].id),this.sync()}toggleRow(e,i){if(this.selected.has(i))this.selected.delete(i);else{for(let r of e.rows)this.opened.delete(r.id);this.opened.add(i),this.selected.add(i)}this.sync()}drop(e){this.slots.get(e)?.controller.abort(),this.slots.delete(e)}sync(){if(!this.alive)return;let e=new Map;for(let r of this.list.groups){if(r.film||!this.anchor(r))continue;let s=this.offset(r);for(let n of r.rows.slice(s,s+x))(r.rows.length===1||this.selected.has(n.id))&&e.set(n.id,n)}this.pinned&&e.set(this.pinned.id,this.pinned);let i=this.showNow&&!this.work?.stale?this.current:void 0;i&&!e.has(i.id)&&e.set(i.id,i);for(let r of this.slots.keys())e.has(r)||this.drop(r);for(let r of e.values()){let s=this.slots.get(r.id),n=s&&r!==this.work?.primary&&s.updatedAt!==r.updatedAt;!this.busy.has(r.id)&&(!s||n||s.version!==this.version(r))&&this.load(r)}this.paint()}version(e){let i=this.work?.primary,r=i?.id===e.id?i:e;return[r.status,r.phase,r.observationStatus].join("/")}warn(e){this.notice=e,this.paint()}load(e){this.drop(e.id);let i={controller:new AbortController,version:this.version(e),updatedAt:e.updatedAt};this.slots.set(e.id,i);let r=i.controller.signal;ht(e.id,r).then(s=>{r.aborted||(s.id!==e.id?(i.failed=o("This record has moved. Refresh the list.","기록 연결이 바뀌었어요. 다시 불러와 주세요."),this.reader?.nudge()):!Array.isArray(s.controls)||s.controls.some(n=>!/^[a-f0-9]{24}$/.test(n.revision))?i.failed=o("The available actions could not be verified.","동작을 확인할 수 없어요. 다시 불러와 주세요."):i.item=s)}).catch(s=>{r.aborted||(i.failed=A(s).message)}).finally(()=>{r.aborted||this.paint()}),this.paint()}async act(e,i){if(!this.alive||this.busy.has(e.id)||this.slots.get(e.id)?.item!==e||this.disabled(e))return;let r=ft(e.id,i);if(r){this.busy.add(e.id),this.notice="",this.paint();try{(await r)?.requested===!1&&(this.notice=o("No action was requested. Check the current state.","요청이 실행되지 않았어요. 현재 상태를 확인해 주세요."))}catch(s){this.notice=A(s).status===409?o("This task changed. Check the new action.","작업 상태가 바뀌었어요. 다시 확인해 주세요."):o("Check the task before trying again. ","다시 시도하기 전에 작업을 확인해 주세요. ")+A(s).message}finally{this.busy.delete(e.id),this.alive&&(this.drop(e.id),this.retry(),this.sync())}}}disabled(e){let i=this.current?.id===e.id;return this.work?.stale&&["running","queued","paused"].includes(e.status)?!0:this.busy.has(e.id)||e.observationStatus==="disconnected"||(i?!!this.work?.stale||!this.work?.primary&&!!this.waiting.error||this.current?.status!==e.status:this.stale)}retry(){this.gap||!this.query?this.search(this.text):this.reader?.nudge(),this.attention.nudge(),this.holds.nudge(),P.nudge(),this.films.error&&this.movies.nudge()}dispose(){this.alive=!1,this.stopList?.(),this.stopPaused?.();for(let e of this.subscriptions)e();this.resetFocus();for(let e of this.slots.keys())this.drop(e)}};var Et=B`
  :host {
    position:relative; flex:1; min-height:0; min-width:0;
    --dim:color-mix(in srgb,var(--color-ink) 50%,transparent);
    --faint:color-mix(in srgb,var(--color-ink) 30%,transparent);
    --hair:color-mix(in srgb,var(--color-ink) 9%,transparent);
    --gutter:210px; --sticky:96px;
  }
  .flow {
    position:absolute; inset:0; overflow-y:auto; scrollbar-width:none; scroll-padding-block:var(--sticky) 12px;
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
`;function Lt(t,e){let i=[["all",o("Everything","전부")],["mine",o("What I made","내가 만든 것")],["ai",o("What an outside AI did","외부 AI가 한 일")],["bad",o("Problems","문제")]],r=o("Find — a name, file or folder","찾기 — 이름, 파일, 폴더");return a`<header class="top"><h1>${o("RECORDS","RECORDS · 기록")}</h1>
    <div class="words">${i.map(([s,n])=>a`<button data-rd-filter=${s} aria-pressed=${t.view===s}
      class=${t.view===s?"is-on":""} @click=${()=>t.choose(s)}>${n}${s==="bad"&&t.list.problems?a`<i title=${o("In the loaded records","불러온 기록 중")}>${t.list.problems}</i>`:d}</button>`)}</div>
    <input class="find" data-rd-find aria-label=${r} maxlength="120" placeholder=${r}
      title=${o("Search records, messages and film titles","기록과 오류 메시지, 영화 이름 검색")}
      .value=${t.text} @input=${e} @compositionend=${e}></header>`}function Dt(t){if(!t.params.size)return d;let e={"comfy-model-downloads":o("ComfyUI model downloads","ComfyUI 모델 받기"),"comfy-updates":o("ComfyUI updates","ComfyUI 업데이트"),"comfy-nodes":o("ComfyUI custom nodes","ComfyUI 커스텀 노드"),"comfy-runtime":o("ComfyUI start and stop","ComfyUI 실행"),"folder-scans":o("Folder scans","폴더 확인"),"model-files":o("Model files","모델 파일 정리"),"prompt-ai":o("Prompt AI","프롬프트 AI"),"music-ai":o("Music AI","음악 AI"),"civitai-downloads":o("Civitai downloads","Civitai 받기"),"folder-sync-failures":o("Folder sync issues","폴더 동기화 실패"),"mcp-calls":o("AI connections","AI 연결 실행"),assets:o("Assets","자산"),comfy:"ComfyUI",civitai:"Civitai",prompts:o("Prompts","프롬프트"),mcp:o("AI connections","AI 연결 실행")},i=[...t.params].filter(([r])=>r!=="id"&&r!=="q"&&!(r==="domain"&&t.params.has("scope"))).map(([,r])=>e[r]||r);return a`<div class="scope">${i.length?a`<span>${o("Showing","조회 범위")} · ${i.join(" · ")}</span>`:d}
    <a href=${t.tasks?"#tasks/all":"#activity/all"}>${o("All records","전체 기록 보기")}</a></div>`}function qt(t){let e=t.page,i=t.withFilms,r=!t.ready,s=e&&!t.list.groups.length&&!t.pinned&&!t.finding&&!t.stale&&!r&&!(i&&t.films.error),n=e?.total?.toLocaleString(),l=t.text.trim()?o(n+" matching records","일치하는 기록 "+n+"건"):o(n+" records in all","전체 "+n+"건");return a`${Dt(t)}
    ${t.notice?v(t.notice):d}
    ${t.historyError?v((e?o("Last updated ","마지막 확인 ")+h(t.lastHistory)+" · ":o("Cannot read records. ","기록을 읽지 못했어요. "))+t.historyError,()=>t.retry()):d}
    ${t.gap?v(o("History has changed. Reload from the start.","기록 순서가 달라졌어요. 처음부터 다시 불러와 주세요."),()=>t.retry()):d}
    ${i&&t.films.error?v(o("Cannot refresh films.","영화 목록을 갱신하지 못했어요.")+(t.lastFilms?" "+h(t.lastFilms):""),()=>t.retry()):d}
    ${t.linkError?v(t.linkError,()=>t.find(t.linkId)):d}
    ${t.showNow?xt(t):d}
    ${t.finding||r?q():d}
    ${$t(t)}
    ${r?d:kt(t)}
    ${s?a`<p class="none">${e.nextCursor?o("No matches on these days.","불러온 기간에는 일치하는 기록이 없어요."):t.text.trim()?o("Nothing matches your search.","찾는 말과 맞는 기록이 없어요."):t.view==="bad"?o("No problems.","문제가 없어요."):o("Nothing here yet.","아직 아무것도 없어요.")}</p>`:d}
    ${t.moreError?v(t.moreError,()=>t.more()):d}
    <p class="end">${e?.nextCursor?a`<button data-rd-more ?disabled=${t.adding||t.stale} @click=${()=>t.more()}>
      ${t.adding?o("Reading…","읽는 중…"):o("Earlier days","더 지난 날 보기")}</button>`:d}
      ${e?.total?a`<span>${l}</span>`:d}</p>`}var F=class extends X{static styles=[_,tt,Et];state;timer;debounce;risen;open(e,i){this.state=new R(e,i,()=>this.requestUpdate()),this.state.start()}disconnectedCallback(){window.clearInterval(this.timer),window.clearTimeout(this.debounce),window.clearTimeout(this.risen),this.state.dispose(),super.disconnectedCallback()}input=e=>{window.clearTimeout(this.debounce);let i=e.target.value;i!==this.state.text&&(this.debounce=window.setTimeout(()=>this.state.search(i),180))};updated(){let e=this.state,i=this.renderRoot,r=i.querySelector("[data-rd-clock]");r&&this.timer===void 0?this.timer=window.setInterval(()=>{document.hidden||this.requestUpdate()},1e3):!r&&this.timer!==void 0&&(window.clearInterval(this.timer),this.timer=void 0);let s=i.querySelector(".flow");if(e.rise&&e.ready&&(s.scrollTop=0,e.rise=!1,this.rise(s)),e.focus){let n=i.querySelector('[data-id="'+CSS.escape(e.focus)+'"]');n&&(e.focus="",n.focus({preventScroll:!0}),n.scrollIntoView({block:"center"}))}}rise(e){window.clearTimeout(this.risen),e.classList.remove("is-rising"),e.offsetHeight,e.classList.add("is-rising"),this.risen=window.setTimeout(()=>e.classList.remove("is-rising"),1500)}render(){return a`<div class="flow"><div class="glow"></div><div class="wrap">${Lt(this.state,this.input)}
      <div class="body">${qt(this.state)}</div></div></div>`}};customElements.define("awiw-records",F);function pe(){let t;return{mount(e,i,r){t=new F,t.open(r,i==="tasks"),e.replaceChildren(t)},unmount(){t?.remove(),t=void 0}}}export{pe as createRecordsWorkspace};
