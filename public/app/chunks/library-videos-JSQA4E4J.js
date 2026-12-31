import{a as st,b as nt}from"./chunk-NXV3X4RV.js";import{a as lt,b as ct}from"./chunk-GLWVH5K7.js";import"./chunk-VK3RYMMS.js";import"./chunk-SDZEOPYF.js";import{c as ot,d as at}from"./chunk-TZGPH2N7.js";import{b as it,d as rt}from"./chunk-K2A227NX.js";import"./chunk-5FLQ637J.js";import{a as et}from"./chunk-6P5NE7T5.js";import"./chunk-7U3IVLM4.js";import{a as tt}from"./chunk-ECCSK5Y6.js";import{b as O}from"./chunk-4XUUS66U.js";import{f as J,p as Q}from"./chunk-6LIPBWPK.js";import"./chunk-4ENEC42Q.js";import"./chunk-GJSXV3GU.js";import{a as G}from"./chunk-YKIT6LHS.js";import{a as K}from"./chunk-WVHJVW3G.js";import{a as _}from"./chunk-PWNUPZGK.js";import"./chunk-6WK3TBDB.js";import"./chunk-ZUZV5KDR.js";import{a as Z}from"./chunk-WW3FRFBH.js";import{a as V,c as o}from"./chunk-NQ2OD2AA.js";import"./chunk-CM2AUCRV.js";import{a as Y,b as c,e as y,g as M,i as X}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var A=a=>(a=Math.round(a||0),a>=60?Math.floor(a/60)+":"+String(a%60).padStart(2,"0"):"0:"+String(a).padStart(2,"0")),q=a=>{let t=new Date(a.modified||0);return t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0")};function H(a){let[t,e,i]=a.split("-").map(Number),r=new Date,s=Math.round((+new Date(r.getFullYear(),r.getMonth(),r.getDate())-+new Date(t,e-1,i))/864e5);if(s===0)return o("오늘","Today");if(s===1)return o("어제","Yesterday");let p=V()==="ko",d=p?`${e}월 ${i}일`:new Date(t,e-1,i).toLocaleDateString("en",{month:"short",day:"numeric"});return t===r.getFullYear()?d:p?`${t}년 ${d}`:`${d}, ${t}`}var dt=a=>[...a.width&&a.height?[A(a.duration),a.width+"×"+a.height,a.hasAudio?o("소리 있음","with sound"):o("소리 없음","silent")]:[],[a.sourceName,...String(a.folder||"").split(/[\\/]/).filter(Boolean).slice(-2)].filter(Boolean).slice(-2).join(" › ")].filter(Boolean).join(" · ");function U(a){let t=(a?.metadata?.positive||a?.videoGeneration?.settings?.prompt||"").trim();return{models:(a?.relations||[]).map(i=>({r:i,t:tt(i)})).map(({r:i,t:r})=>({key:i.referenceKey||"",mine:!!i.userLink,link:!!(i.canLink&&i.referenceKey&&(!r.local||i.userLink)),id:r.local?.id||"",name:r.local?.name||i.reference?.name?.split(/[\\/]/).pop()?.replace(/\.\w+$/,"")||""})).filter(i=>i.name),prompt:t}}function ht(a,t,e,i,r,s,p){let d=e.indexOf(a),{models:f,prompt:n}=U(t),{openWorkflow:g,openEdit:v,openSettings:h,openModel:l,sendVideo:u,openMotion:b,openPrompt:k}=i,w=m=>m.air||m.url||m.versionId||m.modelId||m.hash||m.hashes?.length,W=(t||a).availability==="missing",gt=t?.availability==="available"&&t?.videoGeneration?.kind!=="video-edit"&&t?.videoGeneration?.settings&&Object.keys(t.videoGeneration.settings).length,R=new Set((t?.collections||[]).map(m=>typeof m=="string"?m:m.id)),S=[...new Set([...t?.annotation?.tags||[],...(t?.originalMetadata||t?.metadata)?.tags||[]].filter(m=>typeof m=="string"&&m.trim()))],F=String(t?.annotation?.notes||"").trim(),vt=t?.metadata?.workflow?"workflow":t?.metadata?.promptGraph?"graph":"",bt=t?c`${r.length?c`<section>
      <h4>${o("컬렉션","Collections")}</h4>
      <div class="lr-words">${r.map(m=>c`<button type="button" class="${R.has(m.id)?"is-now":""}" data-lr-act="collect" data-id="${m.id}" ?disabled=${s} title="${R.has(m.id)?o("누르면 뺍니다","Click to take out"):o("누르면 넣습니다","Click to add")}">${R.has(m.id)?"✓ ":""}${m.name}</button>`)}</div>
      </section>`:""}
      <section>
      <h4>${o("태그와 메모","Tags and notes")}${p?"":c`<button type="button" class="lr-link" data-lr-act="note-edit">${S.length||F?o("고치기","Edit"):o("적기","Add")}</button>`}</h4>
        ${p?c`<form class="lr-note-form" data-lr-note-form>
      <input name="tags" autocomplete="off" maxlength="4000" value="${(t.annotation?.tags||[]).join(", ")}" placeholder="${o("태그 · 쉼표로 나눠 적어요","Tags · separate with commas")}">
      <textarea name="notes" rows="3" maxlength="32768" placeholder="${o("메모","Notes")}" .value=${t.annotation?.notes||""}></textarea>
      <div>
      <button type="submit" class="lr-link" ?disabled=${s}>${o("저장","Save")}</button>
      <button type="button" data-lr-act="note-cancel">${o("그만두기","Cancel")}</button>
      </div>
      </form>`:S.length||F?c`${S.length?c`<p class="lr-tags">${S.map(m=>c`<span>${m}</span>`)}</p>`:""}${F?c`<p class="lr-notes">${F}</p>`:""}`:c`<p class="lr-none">${o("아직 적은 것이 없어요.","Nothing written yet.")}</p>`}</section>
      <section>
      <h4>${o("파일","File")}</h4>
      <p class="lr-path">${t.path||t.relativePath||t.file||""}</p>
      <div class="lr-words">${t.availability==="available"&&t.videoUrl?c`<a href="${t.videoUrl}" download="${t.file||""}">${o("내려받기","Download")}</a>`:""}${vt&&g?c`<button type="button" data-lr-act="flow">${o("워크플로 열기","Open workflow")}</button>`:""}</div>
      </section>`:"",z=(m,yt,xt,wt=!1)=>c`<button type="button" class="lr-do${wt?" is-main":""}" data-lr-act="${m}">
      <b>${yt}</b>
      <span>${xt}</span>
      <i>→</i>
      </button>`;return c`<header>
      <small>${H(q(a))}${d>=0?" · "+(d+1).toLocaleString()+" / "+e.length.toLocaleString():""}${d>=0?c`<span class="lr-big-steps">
      <button type="button" data-lr-act="big-prev" aria-label="${o("이전 영상","Previous")}" ?disabled=${d===0}>‹</button>
      <button type="button" data-lr-act="big-next" aria-label="${o("다음 영상","Next")}" ?disabled=${d>=e.length-1}>›</button>
      </span>`:""}</small>
      <h2>${a.name||a.file||""}</h2>
      <p>${dt(a)}</p>
      </header>
      ${W?c`<p class="lr-gone">
      <b>${o("파일이 없어요","The file is gone")}</b>${o("이 영상 파일은 지워졌거나 폴더에서 사라졌어요. 라이브러리에는 기록만 남아 있어서 편집하거나 다른 화면으로 보낼 수 없어요. 아래 ‘남은 기록 지우기’로 기록도 지울 수 있어요.","This video file was deleted or left its folder. Only its library record is left, so it cannot be edited or sent to other screens. Remove record below clears the record too.")}</p>`:c`<nav class="lr-dos">${v?z("edit",o("편집으로","Edit"),o("편집 화면에서 열어요","Opens in the editor"),!0):""}${u?z("send",o("이어서 만들기","Continue in Create"),o("만들기로 보내 이어서 만들어요","Sends it to Create to carry on from it")):""}${b?z("motion",o("동작 따라하기에 쓰기","Use as motion"),o("동작 화면의 참고 영상으로 써요","Becomes the reference video in Motion")):""}${gt&&h?z("reuse",o("같은 설정으로 만들기","Make with these settings"),o("쓴 모델과 값을 만들기에 불러와요","Brings its models and values into Create")):""}${z("reminique",o("레미니크","Reminique"),o("연결된 작업과 자료 보기","See linked work and assets"))}</nav>`}
      ${t?.damaged?c`<p class="lr-gone"><b>${it()}</b></p>`:""}
      ${n?c`<section>
      <h4>${o("프롬프트","Prompt")}<button type="button" class="lr-link" data-lr-act="copy">${o("복사","Copy")}</button>
      </h4>
      <p class="lr-prompt">${n}</p>${k?c`<button type="button" class="lr-link" data-lr-act="prompt">${o("이 프롬프트로 이미지 만들기","Make an image with this prompt")}</button>`:""}</section>`:t&&!t.damaged?c`<section>
      <h4>${o("프롬프트","Prompt")}</h4>
      <p class="lr-none">${o("이 영상에는 만든 정보가 남아 있지 않아요.","No generation details are saved in this video.")}</p>
      </section>`:""}
      ${f.length?c`<section>
      <h4>${o("쓴 모델","Models used")}${(t?.generationReferences||t?.metadata?.references||[]).some(w)?c`<button type="button" class="lr-link" data-lr-act="resolve" ?disabled=${s}>${o("다시 확인","Check again")}</button>`:""}</h4>
      <div class="lr-models">${f.map(m=>c`<div class="lr-model">${m.id&&l?c`<button type="button" data-lr-model="${m.id}">${m.name}</button>`:c`<span title="${o("내 모델과 이어지지 않았어요","Not linked to one of your models")}">${m.name}</span>`}${m.link?c`<button type="button" class="lr-model-do" data-lr-act="find-model" data-id="${m.key}" ?disabled=${s}>${m.mine?o("연결 바꾸기","Change link"):o("찾아 잇기","Find and link")}</button>`:""}${m.mine?c`<button type="button" class="lr-model-do" data-lr-act="unlink-model" data-id="${m.key}" ?disabled=${s}>${o("연결 풀기","Unlink")}</button>`:""}</div>`)}</div>
      </section>`:""}
      ${bt}
      <footer>
      <button type="button" class="${a.favorite?"is-loved":""}" data-lr-act="love">${a.favorite?"♥ "+o("즐겨찾기 해제","Unfavourite"):"♡ "+o("즐겨찾기","Favourite")}</button>${W?c`<button type="button" data-lr-act="record" class="is-risky" title="${o("파일은 이미 없어요. 라이브러리에 남은 기록만 지웁니다","The file is already gone. Only its library record is removed")}">${o("남은 기록 지우기","Remove record")}</button>`:c`<button type="button" data-lr-act="move">${o("옮기기","Move")}</button>
      <button type="button" data-lr-act="delete" class="is-risky">${o("지우기…","Delete…")}</button>`}</footer>`}function pt(a,t,e,i){let r=t.indexOf(a),{openEdit:s,sendVideo:p}=e,{prompt:d,models:f}=U(i);return c`<small>${H(q(a))} · ${(r+1).toLocaleString()} / ${t.length.toLocaleString()}</small>
      <div class="lr-cap-text">
      <h2>${a.name||a.file||""}</h2>
      <p>${dt(a)}</p>
      </div>
      <div class="lr-cap-more">${d?c`<p class="lr-cap-prompt">${d}</p>`:y}${f.length?c`<p class="lr-cap-models">${o("쓴 모델","Made with")} · ${f.slice(0,3).map(n=>n.name).join(", ")}${f.length>3?" +"+(f.length-3):""}</p>`:y}</div>
      <div class="lr-acts">
      <button type="button" class="is-main" data-lr-act="big">${o("크게 보기","Open")}</button>${a.availability==="missing"?c`<span class="lr-cap-gone">${o("파일 없음 · 기록만 남음","File gone · record only")}</span>`:c`${s?c`<button type="button" data-lr-act="edit">${o("편집으로","Edit")}</button>`:""}${p?c`<button type="button" data-lr-act="send">${o("이어서 만들기","Continue in Create")}</button>`:""}`}<button type="button" class="is-quiet${a.favorite?" is-loved":""}" data-lr-act="love" aria-label="${o("즐겨찾기","Favourite")}">${a.favorite?"♥":"♡"}</button>
      </div>`}var $=1500,L=1.5,T=32,P=10,kt=452,x=(a,t,e)=>Math.max(t,Math.min(e,a)),D=a=>x((a.width||9)/(a.height||16),.5,1.9),N=a=>a.replace("-",". "),ft=a=>o(a.toLocaleString()+"개",a.toLocaleString()+(a===1?" video":" videos"));function B(a){let t=new Map,e=new Map,i=[],r=[],s=[];for(let n of a){let g=q(n);t.has(g)||t.set(g,[]),t.get(g).push(n)}let p=0;function d(n,g,v=-1){let h={day:n,width:g,n:v,left:p,mid:p+g/2};r.push(h),v>=0&&i.push(h),p+=g+P}let f=[];for(let[n,g]of t){let v=n.slice(0,7),h={key:n,month:v,list:g,name:H(n),from:i.length};s.push(h),d(h,190),e.has(v)||e.set(v,[]);for(let l of g)e.get(v).push(l),f.push(l),d(h,Math.round(430*D(l)),i.length)}return{days:s,frames:i,cells:r,months:e,order:f,nearest:n=>$t(i,n)}}function mt(a,t){let e=0,i=a.length;for(;e<i;){let r=e+i>>1;a[r].left+a[r].width<t?e=r+1:i=r}return e}function $t(a,t){let e=Math.min(mt(a,t),a.length-1);return e>0&&Math.abs(a[e-1].mid-t)<Math.abs(a[e].mid-t)?e:Math.max(0,e)}var E=a=>{a.target.style.visibility=a.type==="error"?"hidden":""},I=class{data=B([]);index=-1;root;stage;strip;ribbon;bar;dot;tip;scale=1;width=0;grow=1;pos=0;goal=0;speed=0;lift=0;raised=!1;running=0;idle=0;pause=0;wheelAt=0;wheelFrom=0;start=-1;end=-1;drag;focus;stopped;toggle;get current(){return this.data.order[this.index]}get moving(){return!!this.drag||this.pos!==this.goal}constructor(t,e,i,r,s,p){this.root=t,this.focus=i,this.stopped=r,this.toggle=s;let d=h=>t.querySelector(".lr-"+h);this.stage=d("stage"),this.strip=d("frames"),this.ribbon=d("ribbon"),this.bar=d("all"),this.dot=d("now"),this.tip=d("tip");let f=[];for(let h=-Math.ceil($*L/T)*T;h<=$*L+T;h+=T){let l=h/$;f.push(c`<i style=${"transform:rotateY("+l.toFixed(5)+"rad) translate3d(-17px,0,"+$+"px);--dim:"+Math.max(.2,Math.cos(l)**1.6).toFixed(3)}></i>`)}M(f,this.ribbon);let n={signal:e};e.addEventListener("abort",()=>{clearTimeout(this.idle),clearTimeout(this.pause),cancelAnimationFrame(this.running)},{once:!0}),t.addEventListener("wheel",h=>{if(r()||!this.data.frames.length||h.target.closest(".lr-top"))return;let l=Math.abs(h.deltaX)>Math.abs(h.deltaY)?h.deltaX:h.deltaY;if(h.preventDefault(),!!l){if(this.speed=0,h.deltaMode||Math.abs(l)>=40){let u=performance.now();this.shift(Math.sign(l)*(u-this.wheelAt<70?2:1)),this.wheelAt=u;return}this.idle||(this.wheelFrom=this.data.nearest(this.goal)),this.goal=this.limit(this.goal+l*1.7),this.run(),clearTimeout(this.idle),this.idle=window.setTimeout(()=>{let u=this.data.nearest(this.goal);u===this.wheelFrom&&Math.abs(this.goal-this.data.frames[u].mid)>24&&(u+=Math.sign(l)),this.center(u)},150)}},{signal:e,passive:!1}),this.stage.addEventListener("pointerdown",h=>{h.button||!h.target.closest(".lr-cell")||(this.stopWheel(),this.stage.setPointerCapture(h.pointerId),this.drag={timeline:!1,x:h.clientX,time:performance.now(),distance:0,speed:0})},n),this.stage.addEventListener("pointermove",h=>{let l=this.drag;if(!l||l.timeline)return;let u=(h.clientX-l.x)/this.scale,b=performance.now();l.speed=-u*16/Math.max(1,b-l.time),l.x=h.clientX,l.time=b,l.distance+=Math.abs(u),l.distance>4&&(this.toggle(!1),this.goal=this.pos=this.limit(this.pos-u),this.run())},n),this.stage.addEventListener("pointerup",h=>{let l=this.drag;if(this.drag=void 0,!(!l||l.timeline))if(l.distance<=4){let u=t.getRootNode().elementFromPoint(h.clientX,h.clientY)?.closest(".lr-cell");if(!u)return;let b=Number(u.dataset.lrDay??u.dataset.lrN);!u.dataset.lrDay&&b===this.index&&Math.abs(this.pos-this.goal)<2?p():this.center(b)}else this.speed=x(l.speed,-140,140),Math.abs(this.speed)<=.3?this.shift(0):this.run()},n),this.stage.addEventListener("pointercancel",()=>{this.drag=void 0,this.shift(0)},n);let g=h=>{let l=this.bar.getBoundingClientRect(),u=(h.clientX-l.left)/l.width,b=this.data.frames,k=x(Math.floor(u*b.length),0,b.length-1),w=b[k]?.day;w&&(this.drag?.timeline&&this.center(k),M(c`<b>${w.name}</b>${N(w.month)} · ${ft(w.list.length)}`,this.tip),this.tip.style.left=x(u*this.bar.clientWidth,60,this.bar.clientWidth-60)+"px",this.tip.classList.add("is-on"))};this.bar.addEventListener("pointerdown",h=>{h.button||(this.drag={timeline:!0},this.bar.setPointerCapture(h.pointerId),g(h))},n),this.bar.addEventListener("pointermove",g,n);let v=()=>{this.drag=void 0,this.run()};this.bar.addEventListener("pointerup",v,n),this.bar.addEventListener("pointercancel",v,n),this.bar.addEventListener("pointerleave",()=>{this.drag||this.tip.classList.remove("is-on")},n)}stopWheel(){this.speed=0,clearTimeout(this.idle),this.idle=0}limit(t){let e=this.data.frames;return e.length?x(t,e[0].mid,e[e.length-1].mid):0}shift(t){this.center(this.data.nearest(this.goal)+t)}day(t){let{days:e,frames:i}=this.data,r=i[this.data.nearest(this.goal)];if(!r)return;let s=r.day;this.center(t<0&&r.n>s.from?s.from:e[x(e.indexOf(s)+t,0,e.length-1)].from)}center(t,e=!1){this.stopWheel();let i=this.data.frames,r=i[x(t,0,i.length-1)];this.goal=r?.mid??0,e&&(this.pos=this.goal),this.run()}run(){this.running||(this.running=requestAnimationFrame(this.tick))}steps=1;tick=()=>{this.running=0;let t=0;for(let e=0;e<this.steps;e++)t+=this.advance();this.steps=Math.max(1,t),this.paint(),t&&this.run()};advance(){if(!this.drag||this.drag.timeline){Math.abs(this.speed)>.3&&(this.goal=this.limit(this.goal+this.speed),this.speed*=.94,Math.abs(this.speed)<=.3&&this.shift(0));let e=this.goal-this.pos;this.pos+=Math.abs(e)<.4?e:e*(this.drag?.3:.16)}let t=this.raised?1:0;return this.lift+=(t-this.lift)*(t<this.lift?.45:.2),Math.abs(t-this.lift)<.004&&(this.lift=t),(Math.abs(this.pos-this.goal)>=1.5||this.drag)&&(this.raised=!1),this.lift!==(this.raised?1:0)?2:+(this.goal!==this.pos||Math.abs(this.speed)>.3)}reset(t,e){this.data=t,this.start=this.end=this.index=-1,this.center(t.order.findIndex(i=>i.id===e),!0),this.layout(),t.frames.length||(M(y,this.strip),this.focus(),this.toggle(!1))}layout(){let t=this.root.clientHeight;this.scale=x(t/1080,.55,1.7),this.width=this.root.clientWidth/this.scale,this.grow=t>=900?1.3:1.15,this.stage.style.transform="scale("+this.scale+")",this.stage.style.width=this.width+"px",this.ribbon.parentElement.style.perspectiveOrigin=this.width/2+"px 452px",this.root.querySelector(".lr-glow").style.left=this.width/2+"px",this.root.querySelector(".lr-cap").style.top=Math.round((452+215*this.grow+28)*this.scale)+"px",this.paint()}refresh(){this.start=-1,this.paint()}paint(){let{cells:t,frames:e,order:i}=this.data;if(!e.length)return;let r=$*L+300,s=mt(t,this.pos-r),p=s;for(;p<t.length&&t[p].left<this.pos+r;)p++;let d=this.data.nearest(this.pos),f=e[d],n=d!==this.index;(s!==this.start||p!==this.end)&&(this.start=s,this.end=p,this.toggle(!1),M(t.slice(s,p).map(h=>{let l=i[h.n];return c`<div class=${"lr-cell"+(l?"":" is-lead")} data-lr-day=${l?y:h.day.from} data-lr-n=${l?h.n:y} style=${"width:"+(h.width+P)+"px"}>
        ${l?c`<div class=${"lr-fr"+(l.availability&&l.availability!=="available"?" is-gone":"")} style=${"width:"+h.width+"px"}>
          <img draggable="false" decoding="async" src=${l.thumbnailUrl||""} alt="" @load=${E} @error=${E}>${l.duration?c`<span class="lr-len">${A(l.duration)}</span>`:y}${l.favorite?c`<span class="lr-heart">♥</span>`:y}</div>`:c`<div class="lr-lead"><b>${h.day.name}</b><span>${ft(h.day.list.length)}</span></div>`}</div>`}),this.strip));let g=this.lift*f.width*(this.grow-1)/2;for(let h=s;h<p;h++){let l=t[h],u=l===f,b=this.strip.children[h-s],k=(l.mid-this.pos+(u?0:Math.sign(l.mid-f.mid)*g))/$;if(b.classList.toggle("is-on",u),b.style.visibility=Math.abs(k)>L?"hidden":"",Math.abs(k)>L)continue;let w=u?1+this.lift*(this.grow-1):1;b.style.transform=`translate3d(${(this.width/2).toFixed(1)}px,${kt}px,${-$}px) rotateY(${k.toFixed(4)}rad) translate3d(${(-(l.width+P)/2*w).toFixed(1)}px,0,${($+1+(u?this.lift*40:0)).toFixed(1)}px)${w>1.001?" scale("+w.toFixed(4)+")":""}`,b.style.setProperty("--dim",Math.max(.22,Math.cos(k)**1.6).toFixed(3))}this.ribbon.style.transform=`translate3d(${(this.width/2).toFixed(1)}px,452px,-1500px) rotateY(${(-((this.pos%T+T)%T)/$).toFixed(5)}rad)`,this.dot.style.left=((d+.5)/e.length*100).toFixed(3)+"%",n&&(this.index=d,this.toggle(!1),this.focus(f.day.list[d-f.day.from]));let v=Math.abs(this.pos-this.goal)<1.5&&!this.drag;this.root.querySelector(".lr-cap").classList.toggle("is-on",v),v?(this.pause||(this.pause=window.setTimeout(()=>{this.stopped()?this.pause=0:(this.raised=!0,this.run())},440)),this.stopped()||this.toggle(!0)):(clearTimeout(this.pause),this.pause=0,this.raised&&(this.raised=!1,this.run()))}};var ut=Y`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; }
  .library-reel{ --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; overflow:hidden; color:var(--color-table-ink); background:radial-gradient(1200px 700px at 50% 42%,var(--color-reel-1) 0,var(--color-reel-2) 70%); user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }

  .lr-where{position:relative;top:11px;}
  .lr-top{ position:absolute; left:0; right:0; top:0; height:84px; display:flex; align-items:center; padding:0 44px 0 var(--library-edge,44px); z-index:var(--layer-letter-more); pointer-events:none; }
  .lr-top>*{ pointer-events:auto; }
  .lr-empty .lr-link{ margin-top:14px; font-size:var(--font-size-13-5); }
  .lr-find{ position:absolute; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:10px; width:460px; height:46px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-reel-3); backdrop-filter:blur(18px); box-shadow:var(--shadow-reel-4); color:var(--color-table-dim); transition:width .45s var(--ease),color .3s; }
  .lr-find svg{ flex:none; width:16px; height:16px; }
  .lr-find:focus-within{ width:560px; color:var(--color-library-accent); }
  .lr-find input{ flex:1; min-width:0; height:44px; padding:0; background:none; border:0; border-radius:0; outline:0; box-shadow:none; font:inherit; font-size:var(--font-size-13); color:var(--color-library-title); }
  .lr-find input::placeholder{ color:var(--color-table-faint); }
  .lr-find input::-webkit-search-cancel-button{ display:none; }
  .lr-count{ font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .lr-tools{ margin-left:auto; display:flex; gap:6px; }
  .lr-tools button{ height:36px; padding:0 16px; border-radius:var(--radius-pill); font-size:var(--font-size-13); color:var(--color-table-folder); transition:background .2s,color .2s; }
  .lr-tools button:hover{ background:var(--color-reel-5); color:var(--color-table-white); }

  .lr-stage{ position:absolute; left:0; top:0; height:1080px; transform-origin:0 0; touch-action:none; }
  .lr-glow{ position:absolute; top:452px; width:1300px; height:760px; margin:-380px 0 0 -650px; background:center/cover no-repeat; filter:blur(120px) saturate(1.5); opacity:.38; transition:background-image .5s; pointer-events:none; }

  /* The mirrored film fades here: a gradient inside the reflection itself costs the browser about 17 ms in every frame. */
  .lr-fade{ position:absolute; inset:0; mask-image:linear-gradient(var(--color-search-video) 747px,var(--color-reel-6) 753px,transparent 932px); }
  .lr-film{ position:absolute; left:0; top:0; width:100%; height:747px; perspective:2300px; -webkit-box-reflect:below 6px; }
  .lr-ribbon,.lr-frames{ position:absolute; left:0; top:0; transform-style:preserve-3d; }
  .lr-ribbon{ pointer-events:none; }
  .lr-ribbon i{ --dim:1; position:absolute; left:0; top:-241px; width:34px; height:482px; transform-origin:0 50%; background:var(--color-reel-7); backface-visibility:hidden; }
  .lr-ribbon i::before,.lr-ribbon i::after{ content:""; position:absolute; left:10px; width:14px; height:10px; border-radius:var(--radius-2); background:var(--color-table-key-hover); opacity:var(--dim); }
  .lr-ribbon i::before{ top:8px; }.lr-ribbon i::after{ bottom:8px; }
  .lr-cell{ --dim:1; position:absolute; left:0; top:-241px; height:482px; transform-origin:0 50%; cursor:grab; will-change:transform; backface-visibility:hidden; }
  .lr-cell:active{ cursor:grabbing; }
  .lr-cell.is-on{ cursor:pointer; }
  .lr-fr{ position:absolute; left:5px; top:26px; height:430px; border-radius:var(--radius-envelope); overflow:hidden; background:var(--color-reel-8); }
  .lr-fr img,.lr-fr video{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; -webkit-user-drag:none; }
  .lr-fr img{ filter:brightness(var(--dim)) saturate(calc(.55 + var(--dim) * .45)); }
  .lr-fr video{ opacity:0; transition:opacity .4s; }
  .lr-fr video.is-ready{ opacity:1; }
  .lr-fr.is-gone img{ opacity:.25; }
  .lr-cell:not(.is-on):hover .lr-fr img{ filter:brightness(calc(var(--dim) + .22)) saturate(1); }
  .lr-cell.is-on .lr-fr{ box-shadow:var(--shadow-reel-9); }

  .is-big .lr-cell.is-on{ opacity:0; }
  .is-big .lr-cap,.is-big .lr-all,.is-big .lr-hint,.is-big .lr-top{ opacity:0; pointer-events:none; transition:opacity .3s; }
  .lr-cell.is-on .lr-fr img{ filter:none; }
  .lr-len{ position:absolute; right:10px; bottom:10px; padding:2px 8px; border-radius:var(--radius-pill); font-size:var(--font-size-12); font-variant-numeric:tabular-nums; background:var(--color-reel-10); color:var(--color-library-title); }
  .lr-heart{ position:absolute; left:12px; top:10px; font-size:var(--font-size-search-text); color:var(--color-library-accent); text-shadow:0 1px 6px var(--color-search-video); }
  .lr-cell:not(.is-on) .lr-len,.lr-cell:not(.is-on) .lr-heart{ display:none; }
  .lr-lead{ position:absolute; inset:26px 0; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:10px; font-size:var(--font-size-16); color:var(--color-table-dim); text-align:center; opacity:calc(.25 + var(--dim) * .75); }
  .lr-lead b{ font-size:var(--font-size-28); font-weight:300; color:var(--color-table-ink); line-height:1.25; max-width:170px; }

  .lr-cap{ position:absolute; left:0; right:0; display:flex; flex-direction:column; align-items:center; gap:0; z-index:var(--layer-letter-gutter); opacity:0; transform:translateY(8px); transition:opacity .3s,transform .4s var(--ease); pointer-events:none; }
  .lr-cap.is-on{ opacity:1; transform:none; pointer-events:auto; }
  .lr-cap h2,.lr-cap p{ text-shadow:0 2px 14px var(--color-search-video); }
  .lr-cap-more{ display:flex; flex-direction:column; align-items:center; gap:5px; max-width:760px; }
  .lr-cap-more:not(:empty){ margin-bottom:12px; }
  .lr-cap .lr-cap-prompt{ margin:0; font-size:var(--font-size-13); line-height:1.55; color:var(--color-table-skip); text-align:center; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .lr-cap .lr-cap-models{ margin:0; max-width:100%; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-cap.is-tight .lr-cap-prompt{ -webkit-line-clamp:1; }
  .lr-cap.is-tight .lr-cap-models,.lr-cap.is-tighter .lr-cap-more{ display:none; }
  .lr-cap small{ font-size:var(--font-size-12); color:var(--color-library-accent); font-variant-numeric:tabular-nums; }
  .lr-cap-text{ min-width:0; text-align:center; margin:4px 0 10px; }
  .lr-cap h2{ margin:0 auto; font-size:var(--font-size-21); font-weight:400; max-width:640px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lr-cap p{ margin:4px 0 0; font-size:var(--font-size-search-file); color:var(--color-table-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lr-acts{ display:flex; flex:none; align-items:center; gap:8px; }
  .lr-acts button{ height:38px; padding:0 18px; border-radius:var(--radius-pill); font-size:var(--font-size-13-5); color:var(--color-table-ink); background:var(--color-reel-5); white-space:nowrap; transition:background .2s,color .2s; }
  .lr-acts button:hover{ background:var(--color-table-key-hover); }
  .lr-acts button.is-main{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .lr-acts button.is-main:hover{ background:var(--color-reel-11); }
  .lr-acts button.is-quiet{ width:38px; padding:0; background:none; font-size:var(--font-size-news-list); color:var(--color-table-loading); }
  .lr-acts button.is-quiet:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .lr-acts button.is-loved{ color:var(--color-library-accent); }
  .lr-hint{ position:absolute; left:var(--library-edge,44px); bottom:14px; margin:0; padding:6px 12px; border-radius:var(--radius-pill); font-size:var(--font-size-studio-hint); color:var(--color-table-faint); background:var(--color-reel-12); z-index:var(--layer-4); white-space:nowrap; }
  @media (max-height:900px){.lr-hint{ display:none; }}
  .lr-more{ display:none; }.is-more .lr-more{ display:inline; color:var(--color-table-dim); }
  .lr-loading,.lr-empty{ position:absolute; left:0; right:0; top:42%; text-align:center; margin:0; color:var(--color-table-dim); font-size:var(--font-size-14); }
  .lr-loading{ display:none; }.is-loading .lr-loading{ display:block; }
  .lr-empty{ display:none; }.is-empty .lr-empty{ display:block; }
  .lr-empty h3{ margin:0 0 8px; font-size:var(--font-size-22); font-weight:300; color:var(--color-library-title); }
  .lr-empty p{ margin:0 auto; max-width:520px; line-height:1.6; }
  .is-empty .lr-all,.is-empty .lr-hint,.is-loading .lr-all,.is-loading .lr-hint,.is-empty .lr-stage,.is-loading .lr-stage{ display:none; }

  .lr-all{ position:absolute; left:max(150px,16%); right:max(150px,16%); bottom:44px; height:48px; z-index:var(--layer-letter-format); cursor:pointer; touch-action:none; }
  .lr-segs{ position:absolute; left:0; right:0; top:18px; height:8px; }
  .lr-segs i{ position:absolute; top:0; bottom:0; min-width:1px; border-radius:var(--radius-1); background:var(--color-reel-13); box-shadow:var(--shadow-reel-14); transition:background .2s; }
  .lr-all:hover .lr-segs i{ background:var(--color-reel-15); }
  .lr-months span{ position:absolute; top:33px; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); white-space:nowrap; font-variant-numeric:tabular-nums; }
  .lr-now{ position:absolute; top:8px; width:3px; height:28px; margin-left:-1.5px; border-radius:var(--radius-2); background:var(--color-library-accent); box-shadow:var(--shadow-reel-16); pointer-events:none; }
  .lr-tip{ position:absolute; bottom:46px; transform:translateX(-50%); padding:6px 13px; border-radius:var(--radius-pill); background:var(--color-reel-17); box-shadow:var(--shadow-reel-18); font-size:var(--font-size-12); color:var(--color-table-loading); white-space:nowrap; opacity:0; pointer-events:none; transition:opacity .15s; }
  .lr-tip.is-on{ opacity:1; }
  .lr-tip b{ margin-right:8px; font-weight:500; color:var(--color-library-title); }

  .lr-far{ position:absolute; left:0; right:0; top:84px; bottom:0; z-index:var(--layer-letter-menu); background:var(--color-reel-2); opacity:0; pointer-events:none; transform:scale(1.04); transition:opacity .35s,transform .45s var(--ease); }
  .lr-far.is-on{ opacity:1; pointer-events:auto; transform:none; }
  .lr-far-in{ position:absolute; inset:0; overflow-y:auto; padding:8px 44px 90px var(--library-edge,44px); scrollbar-width:thin; scrollbar-color:var(--color-reel-19) transparent; }
  .lr-far h3{ margin:26px 0 10px; font-size:var(--font-size-20); font-weight:300; color:var(--color-library-title); font-variant-numeric:tabular-nums; }
  .lr-far h3:first-child{ margin-top:4px; }
  .lr-far h3 span{ margin-left:10px; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-far-tiles{ display:flex; flex-wrap:wrap; gap:3px; }
  .lr-far-tiles button{ position:relative; height:108px; flex:none; border-radius:var(--radius-4); overflow:hidden; background:var(--color-reel-8); transition:transform .2s,box-shadow .2s; }
  .lr-far-tiles img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lr-far-tiles button:hover{ transform:scale(1.12); box-shadow:var(--shadow-reel-20); z-index:var(--layer-curate-veil); }
  .lr-float{ position:absolute; border-radius:var(--radius-14); overflow:hidden; background:var(--color-search-video); box-shadow:var(--shadow-reel-21); opacity:0; pointer-events:none; transition:opacity .2s; z-index:var(--layer-letter-gutter); }
  .lr-float.is-on{ opacity:1; }
  .lr-float video{ width:100%; height:100%; object-fit:cover; display:block; }

  .lr-big{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; align-items:center; justify-content:center; gap:64px; padding:60px; background:radial-gradient(60% 95% at 78% 50%,var(--color-reel-22) 0,var(--color-reel-23) 100%); backdrop-filter:blur(10px); opacity:0; pointer-events:none; transition:opacity .35s; }
  .lr-big.is-on{ opacity:1; pointer-events:auto; }
  .lr-big-screen{ flex:none; display:flex; }
  .lr-big-screen video{ display:block; border-radius:var(--radius-10); background:var(--color-search-video); box-shadow:var(--shadow-reel-24); transform-origin:50% 50%; }
  .lr-big-side{ flex:none; width:min(380px,30%); max-height:100%; display:flex; flex-direction:column; gap:26px; overflow-y:auto; scrollbar-width:none; user-select:text; text-shadow:0 1px 10px var(--color-reel-10); transform:translateX(-28px); opacity:0; transition:transform .7s var(--ease) .16s,opacity .5s .16s; }
  .lr-big.is-on .lr-big-side{ transform:none; opacity:1; }
  .lr-big-side header small{ display:flex; align-items:center; font-size:var(--font-size-12); color:var(--color-library-accent); font-variant-numeric:tabular-nums; }
  .lr-big-steps{ margin-left:auto; display:flex; gap:2px; }
  .lr-big-steps button{ width:30px; height:30px; border-radius:var(--radius-50pct); font-size:var(--font-size-studio-kind); line-height:1; color:var(--color-table-loading); transition:background .2s,color .2s; }
  .lr-big-steps button:hover{ background:var(--color-reel-25); color:var(--color-table-white); }
  .lr-big-steps button:disabled{ opacity:.25; pointer-events:none; }
  .lr-big-side h2{ margin:8px 0 6px; font-size:var(--font-size-wall-min); font-weight:300; line-height:1.25; overflow-wrap:anywhere; }
  .lr-big-side header p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-dim); line-height:1.5; }
  .lr-big-side h4{ display:flex; align-items:center; justify-content:space-between; margin:0 0 8px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }

  .lr-dos{ display:flex; flex-direction:column; }
  .lr-do{ position:relative; display:block; width:100%; padding:11px 34px 11px 0; text-align:left; border-top:1px solid var(--color-reel-26); transition:padding .35s var(--ease); }
  .lr-do:last-child{ border-bottom:1px solid var(--color-reel-26); }
  .lr-do:hover{ padding-left:8px; padding-right:26px; }
  .lr-do b{ display:block; font-size:var(--font-size-search-text); font-weight:400; color:var(--color-library-title); transition:color .2s; }
  .lr-do span{ display:block; margin-top:2px; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-do i{ position:absolute; right:4px; top:50%; transform:translateY(-50%); font-style:normal; font-size:var(--font-size-search-text); color:var(--color-reel-27); transition:color .2s; }
  .lr-do.is-main b,.lr-do:hover b,.lr-do:hover i{ color:var(--color-library-accent); }
  .lr-prompt{ margin:0; max-height:176px; overflow-y:auto; font-size:var(--font-size-13-5); line-height:1.65; color:var(--color-reel-28); white-space:pre-wrap; scrollbar-width:none; -webkit-mask-image:linear-gradient(var(--color-search-video) calc(100% - 28px),transparent); mask-image:linear-gradient(var(--color-search-video) calc(100% - 28px),transparent); padding-bottom:20px; }
  .lr-none{ margin:0; font-size:var(--font-size-13); color:var(--color-table-faint); }
  .lr-cap-gone{ align-self:center; padding:0 6px; font-size:var(--font-size-search-file); color:var(--color-reel-29); }
  .lr-gone{ margin:0; padding:2px 0 0; font-size:var(--font-size-13); line-height:1.6; color:var(--color-table-loading); }
  .lr-gone b{ display:block; margin-bottom:4px; font-size:var(--font-size-14); font-weight:600; color:var(--color-reel-29); }
  .lr-link{ font-size:var(--font-size-search-file); letter-spacing:0; color:var(--color-library-accent); }
  .lr-link:hover{ color:var(--color-table-white); }
  .lr-models{ display:flex; flex-direction:column; align-items:flex-start; gap:5px; }
  .lr-models span,.lr-models button{ max-width:100%; font-size:var(--font-size-13-5); color:var(--color-reel-28); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .2s; }
  .lr-models button:hover{ color:var(--color-library-accent); }

  .lr-big-side{ padding-bottom:34px; -webkit-mask-image:linear-gradient(var(--color-search-video) calc(100% - 34px),transparent); mask-image:linear-gradient(var(--color-search-video) calc(100% - 34px),transparent); }
  .lr-model{ display:flex; align-items:baseline; gap:14px; max-width:100%; }
  .lr-model>span,.lr-model>button:first-child{ min-width:0; }
  .lr-models .lr-model-do{ flex:none; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-models .lr-model-do:hover{ color:var(--color-library-accent); }
  .lr-models button:disabled{ opacity:.4; pointer-events:none; }
  .lr-words{ display:flex; flex-wrap:wrap; gap:6px 18px; }
  .lr-words button,.lr-words a{ font-size:var(--font-size-13-5); color:var(--color-reel-28); text-decoration:none; transition:color .2s; }
  .lr-words button:hover,.lr-words a:hover,.lr-words button.is-now{ color:var(--color-library-accent); }
  .lr-words button:disabled{ opacity:.4; pointer-events:none; }
  .lr-tags{ display:flex; flex-wrap:wrap; gap:4px 14px; margin:0 0 6px; font-size:var(--font-size-13-5); color:var(--color-reel-28); }
  .lr-tags span::before{ content:"#"; color:var(--color-table-faint); }
  .lr-notes{ margin:0; font-size:var(--font-size-13-5); line-height:1.65; color:var(--color-reel-28); white-space:pre-wrap; }
  .lr-path{ margin:0 0 8px; font-size:var(--font-size-search-file); line-height:1.55; color:var(--color-table-dim); overflow-wrap:anywhere; }
  .lr-note-form{ display:flex; flex-direction:column; gap:8px; }
  .lr-note-form input,.lr-note-form textarea{ width:100%; box-sizing:border-box; border:0; border-radius:var(--radius-10); background:var(--color-reel-5); box-shadow:none; outline:0; font:inherit; font-size:var(--font-size-13-5); color:var(--color-library-title); text-shadow:none; }
  .lr-note-form input{ height:40px; padding:0 14px; }
  .lr-note-form textarea{ min-height:84px; padding:10px 14px; line-height:1.6; resize:vertical; }
  .lr-note-form input:focus,.lr-note-form textarea:focus{ background:var(--color-table-pick-hover); }
  .lr-note-form div{ display:flex; gap:18px; }
  .lr-note-form div button{ font-size:var(--font-size-13); color:var(--color-table-loading); }
  .lr-note-form div .lr-link{ color:var(--color-library-accent); }
  .lr-big-side footer{ display:flex; gap:20px; }
  .lr-big-side footer button{ font-size:var(--font-size-search-file); color:var(--color-table-dim); transition:color .2s; }
  .lr-big-side footer button:hover{ color:var(--color-table-white); }
  .lr-big-side footer button.is-loved{ color:var(--color-library-accent); }
  .lr-big-side footer button.is-risky:hover{ color:var(--color-reel-29); }
  @media (max-height:760px){.lr-big{ gap:44px; padding:36px; }.lr-big-side{ gap:18px; }.lr-prompt{ max-height:110px; }}

  @media (max-width:1500px){.lr-find{ width:300px; left:46%; }.lr-find:focus-within{ width:340px; }.lr-tools button{ padding:0 11px; }}

  .lr-tools .lr-choose{ display:none; }
  .library-reel:has(.lr-far.is-on) .lr-tools .lr-choose{ display:block; }
  .is-choosing .lr-tools .lr-choose{ color:var(--color-library-accent); }
  .lr-far-month{ margin-left:18px; font-size:var(--font-size-search-file); display:none; }
  .is-choosing .lr-far-month{ display:inline; }
  .is-choosing .lr-far-tiles button:hover{ transform:none; box-shadow:none; }
  .is-choosing.has-chosen .lr-far-tiles button:not(.is-chosen) img{ opacity:.38; }
  .lr-far-tiles img{ transition:opacity .2s; }
  .lr-far-tiles button.is-chosen::after{ content:"✓"; position:absolute; right:5px; top:5px; width:20px; height:20px; border-radius:var(--radius-50pct); background:var(--color-library-accent); color:var(--color-reel-30); font-size:var(--font-size-12); font-weight:700; line-height:20px; text-align:center; }
  .is-choosing .lr-far-in{ padding-bottom:150px; }
  .lr-sel{ position:absolute; left:0; right:0; bottom:0; z-index:var(--layer-studio-words); padding:70px 44px 26px var(--library-edge,44px); background:linear-gradient(transparent,var(--color-reel-31) 55%); opacity:0; transform:translateY(12px); pointer-events:none; transition:opacity .3s,transform .45s var(--ease); }
  .is-choosing .lr-sel{ opacity:1; transform:none; }
  .lr-sel-line{ display:flex; flex-wrap:wrap; align-items:baseline; gap:8px 26px; pointer-events:auto; }
  .lr-sel-line b{ margin-right:10px; font-size:var(--font-size-news-list); font-weight:300; color:var(--color-library-title); font-variant-numeric:tabular-nums; }
  .lr-sel-line button{ font-size:var(--font-size-14); color:var(--color-reel-28); transition:color .2s; }
  .lr-sel-line button:hover,.lr-sel-line button.is-now{ color:var(--color-library-accent); }
  .lr-sel-line button.is-risky:hover{ color:var(--color-reel-29); }
  .lr-sel-line button:disabled{ opacity:.35; pointer-events:none; }
  .lr-sel-line button[data-lr-act="sel-clear"]{ margin-left:auto; color:var(--color-table-faint); }
  .lr-sel-menu{ display:flex; flex-wrap:wrap; align-items:baseline; gap:6px 24px; margin-bottom:16px; pointer-events:auto; }
  .lr-sel-menu h4{ flex-basis:100%; margin:0 0 4px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }
  .lr-sel-menu p{ margin:0; font-size:var(--font-size-13); color:var(--color-table-dim); }
  .lr-sel-menu button{ font-size:var(--font-size-search-text); color:var(--color-library-title); transition:color .2s; }
  .lr-sel-menu button:hover{ color:var(--color-library-accent); }

  .is-folders .lr-cap,.is-folders .lr-all,.is-folders .lr-hint,.is-folders .lr-top{ opacity:0; pointer-events:none; transition:opacity .3s; }
`;var j,C=class extends ct{static styles=[X,ut,rt,lt,ot,at,st];media="video";film;root;far=!1;visited=!1;active;leaving;search;notes=new Map;playTimer=0;hoverTimer=0;noteTimer=0;exitTimer=0;releaseTimer=0;closing=!1;viewer=0;resize=new ResizeObserver(()=>{this.film.layout(),this.fit()});get(t){return this.root.querySelector(t)}selected(){return this.active?.item.id||this.film?.current?.id}occupied(){return this.far||!!this.active||this.film.moving}present(t,e){let i=B(t);if(this.shown=i.order,this.query&&this.setFar(!1),this.picking){let r=new Set(t.map(s=>s.id));for(let s of this.chosen)r.has(s)||this.chosen.delete(s)}this.film.reset(i,e),this.requestUpdate()}firstUpdated(){this.root=this.renderRoot.querySelector(".library-reel"),this.film=new I(this.root,this.signal,this.focusFrame,()=>this.far||!!this.active||this.covered,this.play,()=>this.open(this.film.current)),document.addEventListener("keydown",this.key,{signal:this.signal}),this.resize.observe(this.root),this.start(j)}disconnectedCallback(){j=this.selected()||j,this.viewer++,this.resize.disconnect();for(let t of[this.playTimer,this.hoverTimer,this.noteTimer,this.exitTimer,this.releaseTimer])clearTimeout(t);this.search?.stop(),this.keepNotes(this.active?.record),this.root?.querySelectorAll("video").forEach(t=>{t.pause(),t.removeAttribute("src"),t.load()}),super.disconnectedCallback()}updated(){G(this,this.active?.item.id),this.film?.paint(),this.fit()}fit(){let t=this.get(".lr-cap"),e=this.get(".lr-all");t.classList.remove("is-tight","is-tighter");for(let s of["is-tight","is-tighter"])t.getBoundingClientRect().bottom>e.getBoundingClientRect().top+4&&t.classList.add(s);let i=this.get(".lr-big-screen video"),r=this.active?.item;if(i&&r){let s=(r.width||9)/(r.height||16),p=this.root.clientWidth,d=Math.max(160,Math.min(this.root.clientHeight*.8,(p-184-Math.min(380,p*.3))/s));i.style.height=Math.round(d)+"px",i.style.width=Math.round(d*s)+"px"}}focusFrame=t=>{this.get(".lr-glow").style.backgroundImage=t?.thumbnailUrl?"url("+JSON.stringify(t.thumbnailUrl)+")":"",this.requestUpdate(),clearTimeout(this.noteTimer),t&&!this.notes.has(t.id)&&(this.noteTimer=window.setTimeout(async()=>{try{let e=await O(t.id,this.signal);this.notes.size>=128&&this.notes.delete(this.notes.keys().next().value),this.notes.set(t.id,e),this.film.current===t&&this.requestUpdate()}catch{}},500))};play=t=>{if(!t){clearTimeout(this.playTimer),this.playTimer=0,this.root.querySelectorAll(".lr-fr video").forEach(e=>{e.pause(),e.remove()});return}this.get(".lr-fr video")||(clearTimeout(this.playTimer),this.playTimer=window.setTimeout(()=>{let e=this.get(".lr-cell.is-on .lr-fr:not(.is-gone)"),i=this.film.current;if(!e||!i?.videoUrl||this.occupied()||this.covered){this.playTimer=0;return}let r=document.createElement("video");r.muted=r.loop=r.playsInline=!0,r.oncanplay=()=>r.classList.add("is-ready"),r.src=i.videoUrl,e.append(r),r.play().catch(()=>{})},300))};setFar(t){t&&!this.shown.length||(this.far=t,this.visited||=t,this.hover(),this.play(!1),t||this.select(!1),this.requestUpdate(),t&&this.updateComplete.then(()=>{let e=this.film.data.frames[this.film.index]?.day.month,i=this.get('[data-lr-month="'+e+'"]');this.get(".lr-far-in").scrollTop=i?i.offsetTop-8:0}))}hover(t,e){clearTimeout(this.hoverTimer);let i=this.get(".lr-float"),r=i.querySelector("video");i.classList.remove("is-on"),r.pause(),!(!t||!e?.videoUrl||this.picking)&&(this.hoverTimer=window.setTimeout(()=>{let s=i.offsetParent||this.root,p=t.getBoundingClientRect(),d=s.getBoundingClientRect(),f=_(s),n=Math.round(420*x(this.root.clientHeight/1080,.55,1.7)),g=n*D(e),v=(p.top-d.top)/f;Object.assign(i.style,{width:g+"px",height:n+"px",left:x((p.left-d.left+p.width/2)/f-g/2,16,d.width/f-g-16)+"px",top:(v>n+110?v-n-12:(p.bottom-d.top)/f+12)+"px"}),r.poster=e.thumbnailUrl||"",r.src=e.videoUrl,r.play().catch(()=>{}),i.classList.add("is-on")},160))}overview(){return c`<div class=${"lr-far"+(this.far?" is-on":"")} ?inert=${!this.far} @mouseleave=${()=>this.hover()}>
      <div class="lr-far-in">${this.visited?[...this.film.data.months].map(([t,e])=>c`
        <h3 data-lr-month=${t}>${N(t)}<span>${o(e.length+"개",e.length+" videos")}</span><button class="lr-link lr-far-month" @click=${()=>this.mark(e,!e.every(i=>this.chosen.has(i.id)))}>${o("이 달 모두","Whole month")}</button></h3>
        <div class="lr-far-tiles">${e.map(i=>c`<button data-lr-far=${i.id} class=${this.chosen.has(i.id)?"is-chosen":""} style=${"aspect-ratio:"+D(i)}
          @mouseenter=${r=>this.hover(r.currentTarget,i)} @mouseleave=${()=>this.hover()}
          @click=${r=>{let s=this.shown.indexOf(i);this.picking?this.choose(s,r.shiftKey):(this.setFar(!1),this.film.center(s,!0))}}>
          <img loading="lazy" decoding="async" src=${i.thumbnailUrl||""} alt="" @load=${E} @error=${E}></button>`)}</div>`):y}</div>
      <div class="lr-float"><video muted loop playsinline></video></div><div class="lr-sel">${this.selection()}</div></div>`}layer(t){this.setFar(!1),super.layer(t)}async openById(t){let e=++this.viewer;try{let i=await this.direct(t);if(e!==this.viewer)return;let r=this.shown.indexOf(i);r>=0&&this.film.center(r,!0),this.open(i,!0)}catch(i){e===this.viewer&&(this.fail(Z(i).status===404?new Error(o("이 영상은 지금 라이브러리에 없어요","This video is not in the library now")):i),this.context.onDetailChange?.(null,{replace:!0}))}}fly(t){let e=this.get(".lr-big-screen video"),i=this.get(".lr-cell.is-on .lr-fr")?.getBoundingClientRect();if(!e||!i?.width)return;let r=e.getBoundingClientRect(),s=this.root.getBoundingClientRect().width/this.root.clientWidth;if(!r.width)return;let p={transform:`translate(${(i.left+i.width/2-r.left-r.width/2)/s}px,${(i.top+i.height/2-r.top-r.height/2)/s}px) scale(${i.width/r.width},${i.height/r.height})`},d={transform:"none"};e.animate(t?[d,p]:[p,d],{duration:t?380:620,easing:"cubic-bezier(.22,.9,.24,1)",fill:t?"forwards":"none"})}async open(t,e=!1){if(!t)return;this.keepNotes(this.active?.record),this.viewer++,clearTimeout(this.exitTimer),clearTimeout(this.releaseTimer),this.closing=!1,this.leaving=void 0,this.play(!1),this.search?.stop(),this.search=void 0;let i=!this.active,r={item:t,busy:!1,editing:!1,collections:[]};if(this.active=r,this.requestUpdate(),e||this.context.onDetailChange?.({type:"video",id:t.id}),await this.updateComplete,this.active!==r||this.signal.aborted)return;i&&this.fly(!1);let s=this.get(".lr-big video");s.play().catch(()=>{this.active===r&&(s.muted=!0,s.play().catch(()=>{}))});try{let[p,d]=await Promise.all([O(t.id,this.signal),J("video",this.signal).catch(()=>[])]);if(this.active!==r)return;r.record=p,r.collections=d,this.requestUpdate()}catch(p){this.active===r&&!this.signal.aborted&&this.fail(p)}}dismiss(t=!1){this.viewer++,this.active&&(this.keepNotes(this.active.record),this.fly(!0),this.get(".lr-big video")?.pause(),this.search?.stop(),this.search=void 0,this.leaving=this.active,this.active=void 0,this.closing=!0,this.releaseTimer=window.setTimeout(()=>{this.leaving=void 0,this.requestUpdate()},300),this.exitTimer=window.setTimeout(()=>{this.closing=!1,this.requestUpdate()},330),t||this.context.onDetailChange?.(null),this.requestUpdate())}step(t){let e=this.active?this.shown.indexOf(this.active.item):-1;e>=0&&this.shown[e+t]&&(this.film.center(e+t),this.open(this.shown[e+t]))}key=t=>{if(t.defaultPrevented||this.renderRoot.querySelector("dialog[open]")||document.querySelector("dialog[open]"))return;let e=t.composedPath()[0]?.matches?.("input,textarea,[contenteditable]");if(t.key==="Escape"){if(this.escapeLayer()){t.preventDefault();return}this.active?.editing?(this.active.editing=!1,this.requestUpdate()):this.active?this.dismiss():this.far?this.setFar(!1):e&&(this.get(".lr-find input").value="",this.find(""));return}if(!(e||this.covered)){if(this.active){t.key==="ArrowRight"&&this.step(1),t.key==="ArrowLeft"&&this.step(-1);return}if(t.key.toLowerCase()==="z")return this.setFar(!this.far);if(!(this.far||!this.shown.length)){switch(t.key){case"ArrowRight":this.film.shift(1);break;case"ArrowLeft":this.film.shift(-1);break;case"ArrowUp":this.film.day(-1);break;case"ArrowDown":this.film.day(1);break;case"Home":this.film.center(0);break;case"End":this.film.center(this.shown.length-1);break;case"Enter":this.open(this.film.current);break;default:return}t.preventDefault()}}};async link(t,e){if(!(this.active!==t||!t.record||t.busy)){t.busy=!0,this.requestUpdate();try{t.record=await Q(t.record,e),this.notes.set(t.item.id,t.record)}finally{t.busy=!1,this.requestUpdate()}}}async save(t){t.preventDefault();let e=this.active,i=e?.record;!i||!e||e.busy||await this.saveNotes(i,t.target,()=>e.editing=!1)}async action(t){let e=t.target,i=e.closest("[data-lr-act]"),r=i?.dataset.lrAct,s=i?.dataset.id||"",p=this.context,d=this.active,f=d?.item||this.film.current,n=d?.record;if(!f)return;let g={assetId:f.id,name:f.file||f.name},v=U(n).prompt,h=e.closest("[data-lr-model]")?.dataset.lrModel;if(h)return p.openModel?.(h);if(!r){d&&e.matches(".lr-big,.lr-big-screen")&&this.dismiss();return}try{switch(r){case"big":return this.open(f);case"big-close":return this.dismiss();case"big-prev":case"big-next":return this.step(r==="big-prev"?-1:1);case"edit":return p.openEdit?.(g);case"send":return p.sendVideo?.({...g,mediaType:"video"});case"motion":return p.openMotion?.({...g,mediaType:"video",asset:n||f});case"reuse":{let l=n?.videoGeneration;return l?.settings?p.openSettings?.({...g,environmentId:l.environmentId,promptId:l.promptId,fileIndex:l.fileIndex,settings:structuredClone(l.settings)}):void 0}case"reminique":return this.get(".lr-big video")?.pause(),p.openReminique({id:f.id,signal:this.signal});case"love":await this.love(f),this.film.refresh();return;case"prompt":return p.openPrompt?.({positive:v,negative:n?.metadata?.negative||"",source:f.file,sourceReference:{type:"gallery",id:f.id}});case"copy":await navigator.clipboard.writeText(v),p.toast?.(o("프롬프트를 복사했어요","Prompt copied"));return;case"flow":return n?.metadata?p.openWorkflow?.({name:n.name,workflow:n.metadata.workflow||n.metadata.promptGraph,format:n.metadata.workflow?"comfy-ui":"comfy-api",source:{type:"gallery",id:n.id}}):void 0;case"move":case"delete":case"record":return this.fileAction(r,[n||f])}if(!d||!n||d.busy)return;if(r==="note-edit"||r==="note-cancel")d.editing=r==="note-edit",this.requestUpdate(),await this.updateComplete,this.get(".lr-note-form input")?.focus();else if(r==="collect"){d.busy=!0,this.requestUpdate();try{await this.toggleCollection(n,s)}finally{d.busy=!1,this.requestUpdate()}}else if(r==="resolve"||r==="unlink-model")await this.link(d,r==="resolve"?{action:"resolve"}:{action:"unlink",referenceKey:s});else if(r==="find-model"){let l=n.relations?.find(u=>u.canLink&&u.referenceKey===s);if(!l)return;this.search=new nt({key:s,name:l.reference.name,close:()=>{this.search?.stop(),this.search=void 0,this.requestUpdate()},open:p.openModel,preview:p.previewUrl,submit:u=>this.link(d,u),update:this.updateView}),this.requestUpdate()}}catch(l){this.fail(l)}}empty(){let t=this.filters.current;return this.error?c`<h3>${o("영상을 불러오지 못했어요","The videos could not be read")}</h3><p>${this.error}</p>`:this.shown.length?"":this.query?c`<h3>${o("찾는 영상이 없어요","Nothing matches")}</h3>
      <p>${o("다른 말로 찾아 보세요. 프롬프트가 남아 있지 않은 영상은 파일 이름으로만 찾을 수 있어요.","Try other words. Videos without a saved prompt can only be found by file name.")}</p>`:t.view!=="all"||t.format?c`<h3>${o("여기에 맞는 영상이 없어요","Nothing here")}</h3>
      <p>${this.filters.label}</p>
      <button type="button" class="lr-link" @click=${()=>this.filters.choose()}>${o("전체 영상 보기","Show all videos")}</button>`:c`<h3>${o("아직 영상이 없어요","No videos yet")}</h3>
      <p>${o("영상을 만들거나, 위의 폴더에서 영상이 든 폴더를 추가하면 여기에 줄지어 놓여요.","Make a video, or add a folder of videos under Folders above, and they will line up here.")}</p>`}render(){let t=this.film,e=t?.current,i=t?.data.days||[],r=this.shown.length||1,s=this.active||this.leaving,p="",d=-1,f=["library-reel",this.loading&&"is-loading",!this.loading&&!this.shown.length&&"is-empty",this.morePages&&"is-more",this.covered&&"is-folders",this.picking&&"is-choosing",this.chosen.size&&"has-chosen",(s||this.closing)&&"is-big",this.filters.label&&"is-picked"];return c`<div class=${f.filter(Boolean).join(" ")}>
      <header class="lr-top">${this.headerTitle(o("라이브러리 · 영상","Library · Videos"),"lr-where")}
      <label class="lr-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg><input type="search" @input=${n=>{n.isComposing||this.find(n.target.value)}} @compositionend=${n=>this.find(n.target.value)} autocomplete="off" spellcheck="false" placeholder="${o("장면, 프롬프트, 파일 이름으로 찾기","Find by scene, prompt or file name")}"><span class="lr-count">${this.searchCount}</span></label>
      <div class="lr-tools">
      <button class="lr-choose" data-lr-act="choose" @click=${()=>{this.far||this.setFar(!0),this.hover(),this.select(!this.picking)}}>${this.picking?o("고르기 끝","Done choosing"):o("고르기","Choose")}</button>
      <button data-lr-act="folders" @click=${()=>this.layer(!1)}>${o("폴더","Folders")}</button>
      <button data-lr-act="far" @click=${()=>this.setFar(!this.far)}>${this.far?o("가까이 보기","Near view"):o("멀리 보기","Far view")}</button></div></header>
      <div class="lr-stage"><div class="lr-glow" ></div>
      <div class="lr-fade"><div class="lr-film"><div class="lr-ribbon"></div><div class="lr-frames"></div></div></div></div>
      <div class="lr-cap" @click=${this.action}>${e?pt(e,this.shown,this.context,this.notes.get(e.id)):y}</div>
      <div class="lr-all"><div class="lr-segs">${i.map(n=>c`<i style=${"left:"+n.from/r*100+"%;width:"+n.list.length/r*100+"%"}></i>`)}</div>
      <div class="lr-months">${i.map(n=>{if(n.month===p)return y;p=n.month;let g=n.from/r;return d>=0&&g-d<.09?y:(d=g,c`<span style=${"left:"+g*100+"%"}>${N(n.month)}</span>`)})}</div><i class="lr-now"></i><div class="lr-tip"></div></div>
      <p class="lr-hint">${o("휠, 끌기, ← → · 필름 넘기기　　↑ ↓ · 날짜 넘기기　　아래 줄 끌기 · 처음부터 끝까지　　Z · 멀리 보기","Wheel, drag, ← → · run the film　　↑ ↓ · days　　Drag the line below · start to end　　Z · far view")}<span class="lr-more">${o("　　나머지 영상을 읽는 중…","　　reading the rest…")}</span></p>
      <div class="lr-empty">${this.empty()}</div><p class="lr-loading">${o("영상을 불러오는 중…","Bringing your videos…")}</p>
      ${this.overview()}
      <div class=${"lr-big"+(this.active?" is-on":"")} ?inert=${!this.active} @click=${this.action} @submit=${this.save}>
        ${s?K(s.item.id,c`<div class="lr-big-screen"><video controls loop playsinline poster=${s.item.thumbnailUrl||""} src=${s.item.videoUrl||y}></video></div>
          <aside class="lr-big-side">${ht(s.item,s.record,this.shown,this.context,s.collections,s.busy||this.noteBusy,s.editing)}</aside>
          <button class="lr-big-close" data-lr-act="big-close" aria-label=${o("닫기","Close")}>✕</button>`):y}
      </div>${this.folders.view()}${this.filters.view()}${this.fileWindows()}${this.search?.view()}
    </div>`}};customElements.define("awiw-library-videos",C);var{mount:re,unmount:oe}=et(C);export{re as mount,oe as unmount};
