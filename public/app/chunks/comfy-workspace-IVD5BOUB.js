import{A as it,B as ve,C as ot,D as at,E as nt,F as st,G as lt,H as dt,I as ct,J as pt,K as be,L as ht,P as ut,a as Ae,b as Pe,c as Oe,d as We,e as qe,f as Ue,g as je,h as De,i as _e,j as ue,k as me,l as Be,m as Ve,n as Xe,o as Ye,p as Ge,q as Ke,r as B,s as Je,t as Qe,u as Ze,v as fe,w as et,x as ge,y as tt,z as rt}from"./chunk-RFAQ2VPL.js";import{a as ce,f as pe,g as He}from"./chunk-QATRA7O3.js";import{a as he,b as mt,c as ft,d as gt}from"./chunk-64SRJGIS.js";import{b as m,c as C,d as S,e as L,f as k,g as c}from"./chunk-CDU65L3V.js";import{b as Ne}from"./chunk-DECH2GGL.js";import"./chunk-ECCSK5Y6.js";import{a as Me}from"./chunk-TOJTSTZJ.js";import{f as K}from"./chunk-KZUIB7SY.js";import"./chunk-GT5XAACR.js";import"./chunk-YZQNVIQ7.js";import{a as Se,b as de,c as Fe,d as W}from"./chunk-SXBMQLJX.js";import"./chunk-MNZNJZA6.js";import{a as G,b as le}from"./chunk-C5XBFZNW.js";import"./chunk-MXYF2BCT.js";import{a as ie}from"./chunk-7X4YVSCT.js";import{a as N,b as l,c as _,e as u,h as H,i as P,k as M}from"./chunk-WCJ3225F.js";import"./chunk-5X7LX6OG.js";import"./chunk-VC46IEJQ.js";var we=new Set,Q=new Map,J=null,Pt=p=>{try{return new URL(p.dataset.source??"").origin}catch{return""}},Ot=p=>[...we].some(e=>p.source!==null&&e.contentWindow===p.source&&Pt(e)===p.origin);function vt(p){let e=p.data?.channel;if(!(typeof e!="string"||!Ot(p)))for(let t of[...Q.get(e)??[]])t(p)}function bt(p){let e=[...Q.values()].some(t=>t.size>0);e&&!J&&(J=p,p.addEventListener("message",vt)),!e&&J&&(J.removeEventListener("message",vt),J=null)}var oe={admit(p){we.add(p)},dismiss(p){we.delete(p)}};function V(p,e=globalThis.window){return{addEventListener(t,r){if(t!=="message")return;let i=Q.get(p)??new Set;i.add(r),Q.set(p,i),bt(e)},removeEventListener(t,r){t==="message"&&(Q.get(p)?.delete(r),bt(e))}}}var wt="awiw-comfy-workflow-import";var yt=p=>typeof p=="string"&&p.length>0&&p.length<=128;function xt({eventTarget:p=globalThis.window,onChange:e=()=>{},timeoutMs:t=3e4,probeTimeoutMs:r=1500,retryMs:i=750,recoveryMs:o=8e3,now:a=Date.now}={}){let d=new Map,s=null,f=!1,g=0,w=n=>n?.unref?.();function y(n){n.probe&&clearTimeout(n.probe.timer??void 0),n.probe=null}function T(n){clearTimeout(n.timer??void 0),clearTimeout(n.retry??void 0),n.timer=null,n.retry=null,y(n)}function $(n,h){let v=n.state;n.state=h,e(n.frame,h,v)}function z(n,h){T(n),h?$(n,{phase:h}):(n.attempt=null,$(n,null))}function A(n){if(clearTimeout(n.timer??void 0),n.state?.phase!=="loading"||n!==s)return;let h=n.attempt.deadline-a();if(h<=0){x(n);return}let v=n.attempt;n.timer=setTimeout(()=>{n.attempt===v&&n===s&&x(n,!1,!0)},h),w(n.timer)}function E(n,h=null){let v=n.attempt;if(!(!v||v.navigated||n!==s)){v.beforeSession=h,v.navigated=!0,y(n);try{n.frame.src=v.url}catch{z(n,"failed")}}}function b(n){let h=n.attempt;!h?.beforeSession||!n.session||n.session===h.beforeSession||n.state?.phase==="loading"&&a()<h.deadline||h.recoverySession!==n.session&&(h.recoverySession=n.session,h.recoveryUntil=a()+o)}function x(n,h=!1,v=!1){let I=n.attempt;if(!I||n!==s)return;y(n),clearTimeout(n.retry??void 0),n.retry=null,h||b(n);let R=!h&&(v||a()>=I.deadline),D=!h&&I.recoverySession===n.session&&a()<(I.recoveryUntil??0);if(!p?.addEventListener||!n.frame.contentWindow?.postMessage){h?E(n):R&&z(n,"failed");return}let Y=globalThis.crypto?.randomUUID?.()||`canvas-reload-${++g}`,re={requestId:Y,attempt:I,preflight:h,deadline:R,recovery:D,timer:null};n.probe=re,re.timer=setTimeout(()=>{n.probe===re&&(n.probe=null,h?E(n):(R||D&&n.state?.phase==="loading")&&z(n,"failed"))},D?Math.min(r,(I.recoveryUntil??0)-a()):r),w(re.timer);try{n.frame.contentWindow.postMessage({channel:wt,version:1,type:"discover",requestId:Y},n.origin)}catch{y(n),h?E(n):R&&z(n,"failed")}}function O(n,h,v){y(n);let I=n.attempt;if(I!==h.attempt||!I)return;let R=v.ok===!0&&yt(v.data?.sessionId)?v.data.sessionId:null;if(R&&(n.session=R),h.preflight){E(n,R);return}if(R&&I.beforeSession&&R!==I.beforeSession){z(n,null);return}if((h.recovery||n.state?.phase==="loading"&&!h.deadline)&&["workflow-loading","workflow-busy","no-workflow"].includes(v.error?.code??"")){let D=h.recovery?I.recoveryUntil??0:I.deadline,Y=D-a();if(Y<=0){n.state?.phase==="loading"&&z(n,"failed");return}n.retry=setTimeout(()=>{n.retry=null,n.attempt===I&&(a()<D?x(n):n.state?.phase==="loading"&&z(n,"failed"))},Math.min(i,Y)),w(n.retry);return}h.deadline&&z(n,R?"unconfirmed":"failed")}function te(n){let h=s;if(!h||n.source!==h.frame.contentWindow||n.origin!==h.origin)return;let v=n.data;if(!v||v.channel!==wt||v.version!==1)return;if(v.type==="ready"&&yt(v.sessionId)){h.session=v.sessionId;let R=h.attempt;R?.navigated&&R.beforeSession&&v.sessionId!==R.beforeSession&&x(h);return}let I=h.probe;v.type==="result"&&I&&v.requestId===I.requestId&&O(h,I,v)}function Ce(n){if(d.has(n))return;let h={frame:n,origin:new URL(n.dataset.source).origin,session:null,state:null,attempt:null,probe:null,timer:null,retry:null};h.load=()=>{let v=h.attempt;v?.navigated&&(v.sawLoad=!0,h===s&&(v.beforeSession?x(h):z(h,null)))},h.error=()=>{h.attempt?.navigated&&h===s&&z(h,"failed")},n.addEventListener("load",h.load),n.addEventListener("error",h.error),d.set(n,h)}function se(){for(let n of d.values())T(n);s=null,f&&p?.removeEventListener("message",te),f=!1}function Re(n){if(s?.frame===n||(se(),!n))return;Ce(n),s=d.get(n),p?.addEventListener&&(p.addEventListener("message",te),f=!0);let h=s,v=h.attempt;if(v&&(A(h),!h.probe)){if(!v.navigated){h.state?.phase==="loading"&&x(h,!0);return}if(v.sawLoad&&!v.beforeSession){z(h,null);return}v.beforeSession&&x(h)}}function Ht(n,h){Re(n);let v=d.get(n);!v||v.state?.phase==="loading"||(T(v),v.attempt={url:h,beforeSession:null,navigated:!1,sawLoad:!1,deadline:a()+t},$(v,{phase:"loading"}),A(v),x(v,!0))}function At(n){let h=d.get(n);h&&(h===s?se():T(h),n.removeEventListener("load",h.load),n.removeEventListener("error",h.error),d.delete(n))}return{track:Ce,activate:Re,suspend:se,begin:Ht,forget:At,state:n=>n&&d.get(n)?.state||null}}var ye=class extends H{static styles=N`
    :host { position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-base); }
    :host([hidden]) { display: none; }
    :host(:fullscreen) { flex: none; width: 100vw; height: 100dvh; }
    ::slotted(iframe) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; border: 0; }
    ::slotted(iframe[hidden]) { display: none; }
    ::slotted(:not(iframe)) { position: absolute; inset: 0; }
  `;render(){return l`<slot></slot>`}};customElements.define("awiw-comfy-canvas",ye);var q=new Map,xe=new Set,U=null,Wt=0,j=xt({eventTarget:V("awiw-comfy-workflow-import"),onChange:(p,e,t)=>{for(let r of xe)r(p,e,t)}}),F={take(p){let e=U??(U=document.createElement("awiw-comfy-canvas"));return e.isConnected||p(e),e.hidden=!1,e},hide(){U&&(U.hidden=!0)},frameOf:p=>q.get(p)??null,open(p,e,t){let r=q.get(p)??null;return r&&r.dataset.source!==e&&(j.forget(r),oe.dismiss(r),r.remove(),q.delete(p),r=null),!r&&U&&(r=document.createElement("iframe"),Object.assign(r,{className:"comfy-native-canvas",title:t,allowFullscreen:!0,referrerPolicy:"origin",src:e}),r.dataset.source=e,r.dataset.environment=p,j.track(r),oe.admit(r),U.prepend(r),q.set(p,r)),this.showOnly(p),r},showOnly(p){for(let[e,t]of q)t.hidden=e!==p},forget(p){let e=q.get(p);e&&(j.forget(e),oe.dismiss(e),e.remove(),q.delete(p))},reload(p){let e=new URL(p.dataset.source);e.searchParams.set("awiw_reload",`${Date.now()}-${++Wt}`),j.begin(p,e.href)},reloadState:p=>j.state(p),followReloads(p){return xe.add(p),()=>{xe.delete(p),j.suspend()}},watchReloadsOf:p=>j.activate(p),fullscreen:()=>U?.requestFullscreen()};var kt="awiw-comfy-execution",$t=1,qt=5e3,Ut=15e3,jt=["127.0.0.1","localhost","[::1]"],Dt={status:"disconnected",promptId:null,startedAt:null,endedAt:null,completed:0,total:null,percent:null,node:null,queueRemaining:null};function Et(p,e=window){let t=null,r="",i="",o=null,a=0,d=0,s=null,f,g=null,w=()=>p({snapshot:o,frozenAt:s});function y(E){if(!t?.contentWindow||!r||!i)return!1;try{return t.contentWindow.postMessage({channel:kt,version:$t,type:E,subscriptionId:i},r),!0}catch{return!1}}function T(){o?.status!=="disconnected"&&(s=Date.now(),o={...o??Dt,status:"disconnected"},w())}function $(E=!1){E&&(y("unsubscribe"),i=crypto.randomUUID(),o=null,a=0,d=Date.now(),s=null,w()),y("subscribe")||T()}let z=E=>{if(!t||E.source!==t.contentWindow||E.origin!==r)return;let b=E.data;if(!b||b.channel!==kt||b.version!==$t)return;if(b.type==="ready"){$();return}if(b.type!=="snapshot"||b.subscriptionId!==i||!_e(b.snapshot))return;let x=b.snapshot,O=o;o={status:x.status,promptId:x.promptId,startedAt:x.startedAt,endedAt:x.endedAt,completed:x.completed,total:x.total,percent:x.percent,queueRemaining:x.queueRemaining,node:x.node?{id:x.node.id,label:x.node.label,value:x.node.value,max:x.node.max,percent:x.node.percent}:null},a=Date.now(),o.status==="running"?s=null:(s===null||O?.status==="running"||O?.promptId!==o.promptId||O?.startedAt!==o.startedAt)&&(s=a),w()};function A(){y("unsubscribe"),clearInterval(f),f=void 0,g?.abort(),g=null,t&&e.removeEventListener("message",z),t=null,r="",i="",o=null,a=0,d=0,s=null}return{setFrame(E){if(E!==t&&(A(),w(),!!E)){try{let b=new URL(E.dataset.source||E.src);if(b.protocol!=="http:"||!jt.includes(b.hostname)||b.username||b.password)return;r=b.origin}catch{return}t=E,g=new AbortController,e.addEventListener("message",z),t.addEventListener("load",()=>$(!0),{signal:g.signal}),$(!0),f=setInterval(()=>{Date.now()-(a||d)>=Ut&&T(),y("subscribe")||T()},qt)}},stop:A}}var Tt=1,_t=()=>new DOMException("The workspace changed.","AbortError"),zt=p=>typeof p=="function"?p():p;function X({channel:p,eventTarget:e=V(p),timeoutMs:t=12e3,unavailableMessage:r="The ComfyUI workspace is unavailable.",failedMessage:i="The request failed."}){let o=null,a="",d=null,s=new Map,f=()=>Object.assign(new Error(zt(r)),{code:"bridge-unavailable"});function g(){for(let $ of s.values())clearTimeout($.timer),$.reject(_t());s.clear()}function w(){g(),d&&e.removeEventListener("message",d),d=null,o=null,a=""}function y($,z=()=>{}){w(),o=$,a=new URL($.dataset.source??"").origin;let A="";d=E=>{if(E.source!==o?.contentWindow||E.origin!==a)return;let b=E.data;if(!b||b.channel!==p||b.version!==Tt)return;if(b.type==="ready"&&typeof b.sessionId=="string"&&b.sessionId!==A){A=b.sessionId,z();return}if(b.type!=="result"||typeof b.requestId!="string")return;let x=s.get(b.requestId);x&&(s.delete(b.requestId),clearTimeout(x.timer),b.ok===!0&&b.data&&typeof b.data=="object"?x.resolve(b.data):x.reject(Object.assign(new Error(b.error?.message||zt(i)),{code:b.error?.code||"failed"})))},e.addEventListener("message",d)}function T($,z={}){let A=o?.contentWindow;return A?new Promise((E,b)=>{let x=crypto.randomUUID(),O=setTimeout(()=>{s.delete(x),b(f())},t);s.set(x,{resolve:E,reject:b,timer:O});try{A.postMessage({...z,channel:p,version:Tt,type:$,requestId:x},a)}catch(te){clearTimeout(O),s.delete(x),b(te)}}):Promise.reject(f())}return{connect:y,disconnect:w,cancel:g,request:T}}var Bt=["workflow-loading","no-workflow","workflow-busy"],ke=class extends H{static properties={payload:{attribute:!1},frame:{attribute:!1},connection:{},stage:{state:!0},error:{state:!0}};bridge=X({channel:"awiw-comfy-workflow-import",timeoutMs:3e4,unavailableMessage:()=>L("unavailable"),failedMessage:()=>L("failed")});epoch=0;attempted=!1;retryTimer;frameEvents=null;bound=null;constructor(){super(),this.payload=null,this.frame=null,this.connection="checking",this.stage="waiting",this.error=""}static styles=[P,N`
    :host { display: contents; }
    .strip { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; padding: 9px 12px; border-radius: var(--radius-8);
      background: var(--color-raised-2); font-size: var(--font-size-12); }
    span { min-width: 0; overflow-wrap: anywhere; }
    span[role=alert] { color: var(--color-danger); }
    div { display: flex; flex-wrap: wrap; flex: 0 0 auto; gap: 6px; }
    button { padding: 6px 9px; border-radius: var(--radius-pill); color: var(--color-ink); font-size: var(--font-size-11); }
    button:hover:not(:disabled) { background: var(--color-line); }
    @media (max-width: 800px) { .strip { align-items: flex-start; flex-direction: column; } }
  `];disconnectedCallback(){this.epoch++,clearTimeout(this.retryTimer),this.bridge.disconnect(),this.frameEvents?.abort(),this.frameEvents=null,this.bound=null,be(!1),this.payload&&M(this,"import-done",{}),super.disconnectedCallback()}willUpdate(e){e.has("stage")&&be(this.stage==="opening"),e.has("payload")&&this.payload&&(this.epoch++,clearTimeout(this.retryTimer),this.bridge.cancel(),this.attempted=!1,this.error="",this.stage="waiting",this.bound&&this.refresh()),e.has("frame")&&this.frame!==this.bound&&this.bindFrame(this.frame)}bindFrame(e){if(this.epoch++,clearTimeout(this.retryTimer),this.bridge.disconnect(),this.frameEvents?.abort(),this.frameEvents=null,this.bound=e,this.payload&&(this.attempted?this.fail({code:"unconfirmed"}):this.stage="waiting"),!e)return;let t=()=>{!this.payload||this.attempted||this.stage==="opening"||(this.stage="waiting",this.refresh())};this.bridge.connect(e,t),this.frameEvents=new AbortController,e.addEventListener("load",()=>{if(this.epoch++,clearTimeout(this.retryTimer),this.bridge.connect(e,t),!!this.payload){if(this.attempted){this.fail({code:"unconfirmed"});return}this.stage="waiting",this.refresh()}},{signal:this.frameEvents.signal}),this.payload&&!this.attempted&&this.refresh()}fail(e){let t=Ge(e.code,this.attempted);this.error=t?L(t):e.message||L("failed"),this.stage="error"}dismiss(){this.epoch++,clearTimeout(this.retryTimer),this.bridge.cancel(),this.attempted=!1,this.error="",this.stage="waiting",M(this,"import-done",{})}async refresh({automatic:e=!0,remaining:t=30}={}){let r=this.payload;if(!r||!this.isConnected||!this.bound||this.stage==="opening"||this.stage==="checking"||e&&this.attempted)return;let i=++this.epoch;clearTimeout(this.retryTimer),this.bridge.cancel(),this.error="",this.stage="checking";try{let o=await this.bridge.request("discover");if(i!==this.epoch)return;if(typeof o.sessionId!="string"||!o.sessionId||!Array.isArray(o.formats))throw Object.assign(new Error(L("unavailable")),{code:"bridge-unavailable"});if(!o.formats.includes(r.format))throw Object.assign(new Error(L("unsupported")),{code:"unsupported-format"});this.attempted=!0,this.stage="opening";let a=await this.bridge.request("apply",{sessionId:o.sessionId,name:r.name,format:r.format,workflow:r.workflow});if(i!==this.epoch)return;if(a.sessionId!==o.sessionId||a.status!=="opened"||a.format!==r.format||typeof a.workflowName!="string"||!a.workflowName.trim()||a.nodeCount!==r.nodeCount)throw Object.assign(new Error(L("unconfirmed")),{code:"unconfirmed"});this.dismiss(),M(this,"import-toast",{text:L("opened",{name:a.workflowName})})}catch(o){let a=o;if(i!==this.epoch||a.name==="AbortError")return;!this.attempted&&t>0&&Bt.includes(a.code??"")?(this.stage="waiting",this.retryTimer=setTimeout(()=>{i===this.epoch&&this.refresh({remaining:t-1})},250)):this.fail(a)}}download(){if(!this.payload)return;let e=new Blob([JSON.stringify(this.payload.workflow,null,2)],{type:"application/json"}),t=URL.createObjectURL(e),r=document.createElement("a");r.href=t,r.download="AWIW-workflow.json",r.click(),setTimeout(()=>URL.revokeObjectURL(t),1e3)}render(){let e=this.payload;if(!e)return u;let t=this.error||L(Ye(this.stage,!!this.bound,this.connection),{name:e.name}),r=this.stage==="opening";return l`<div class="strip"><span role=${this.error?"alert":"status"}>${t}</span><div>
      ${this.stage==="error"?l`<button type="button" @click=${()=>{this.attempted=!1,this.stage="waiting",this.refresh({automatic:!1})}}>${L(this.attempted?"openAgain":"retry")}</button>
        <button type="button" @click=${()=>M(this,"import-nodes",{})}>${L("nodes")}</button><button type="button" @click=${()=>this.download()}>${L("export")}</button>`:u}
      <button type="button" ?disabled=${r} @click=${()=>this.dismiss()}>${L("dismiss")}</button></div></div>`}};customElements.define("awiw-comfy-import",ke);var $e=class extends H{static properties={asset:{attribute:!1},frame:{attribute:!1},environmentId:{attribute:"environment-id"},environmentName:{attribute:"environment-name"},discovery:{state:!0},target:{state:!0},busy:{state:!0},status:{state:!0},error:{state:!0},receipt:{state:!0},strengthModel:{state:!0},strengthClip:{state:!0}};prepared=null;bridge=X({channel:"awiw-comfy-lora",timeoutMs:12e3,unavailableMessage:()=>k("unavailable"),failedMessage:()=>k("failed")});epoch=0;bound=null;frameEvents=null;constructor(){super(),this.asset=null,this.frame=null,this.environmentId="",this.environmentName="",this.discovery=null,this.target="",this.busy=!1,this.status="",this.error="",this.receipt=null,this.strengthModel="1",this.strengthClip="1"}static styles=[P,ie,N`
    :host { display: contents; }
    section { margin-top: 8px; padding: 12px 14px; border-left: 3px solid var(--color-accent); border-radius: var(--radius-8); background: var(--color-raised-2); white-space: normal; }
    .heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .heading > div { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; min-width: 0; }
    strong { font-size: var(--font-size-12); }
    .heading span { color: var(--color-ink-muted); font-size: var(--font-size-12); overflow-wrap: anywhere; }
    p { margin: 8px 0 0; font-size: var(--font-size-12); line-height: 1.5; }
    .muted { color: var(--color-ink-muted); }
    .error { color: var(--color-danger); }
    .success { color: var(--color-success); }
    .controls { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    label { display: flex; flex-direction: column; gap: 5px; min-width: 0; margin: 0; font-size: var(--font-size-11); }
    .target { flex: 1 1 250px; max-width: 520px; }
    .weight { flex: 0 0 90px; }
    :is(input, select) { box-sizing: border-box; width: 100%; min-width: 0; height: 36px; padding: 6px 8px; border: 0; border-radius: var(--radius-8); background: var(--color-raised-3); color: var(--color-ink); font: inherit; }
    button { min-height: 34px; padding: 6px 10px; border-radius: var(--radius-pill); font-size: var(--font-size-11); }
    button:not(.add):hover:not(:disabled) { background: var(--color-line); }
    .add { background: var(--color-accent); color: var(--color-on-accent); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  `];disconnectedCallback(){this.invalidate(),this.frameEvents?.abort(),this.frameEvents=null,this.bridge.disconnect(),this.bound=null,super.disconnectedCallback()}willUpdate(e){e.has("asset")&&this.asset&&(this.invalidate(),this.strengthModel="1",this.strengthClip="1",this.bound&&this.refresh()),e.has("frame")&&this.frame!==this.bound&&this.bindFrame(this.frame)}invalidate(){this.epoch++,this.bridge.cancel(),this.prepared=null,this.discovery=null,this.target="",this.busy=!1,this.receipt=null,this.error=""}bindFrame(e){if(this.frameEvents?.abort(),this.frameEvents=null,this.invalidate(),this.bound=e,!e){this.bridge.disconnect();return}let t=()=>{this.receipt||this.refresh()};this.bridge.connect(e,t),this.frameEvents=new AbortController,e.addEventListener("load",()=>{this.invalidate(),this.bridge.connect(e,t),this.refresh()},{signal:this.frameEvents.signal}),this.refresh()}async refresh(){let e=this.asset;if(!e||!this.isConnected||!this.environmentId||!this.bound)return;let t=++this.epoch;this.bridge.cancel(),this.busy=!0,this.status="checking",this.error="",this.receipt=null,this.prepared=null,this.discovery=null,this.target="";try{let[r,i]=await Promise.all([de(this.environmentId,{modelId:e.modelId}),this.bridge.request("discover")]);if(t!==this.epoch)return;if(!r.verified||!r.lora?.name)throw new Error(k("unverified"));if(!i.workflowToken||!i.sessionId||!Array.isArray(i.targets))throw new Error(k("unavailable"));this.prepared=r,this.discovery=i,this.target=i.targets.length===1?i.targets[0].targetId:i.targets.length===0?"new":""}catch(r){t===this.epoch&&!le(r)&&(this.error=r.code==="bridge-unavailable"?k("unavailable"):G(r).message||k("failed"))}finally{t===this.epoch&&(this.busy=!1)}}async apply(){let e=this.asset,t=this.prepared,r=this.discovery,i=this.target;if(this.busy||!e||!t||!r||!i||this.receipt)return;if(i!=="new"&&!r.targets.some(s=>s.targetId===i)){this.error=k("stale");return}let o=Number(this.strengthModel),a=Number(this.strengthClip);if(!this.strengthModel.trim()||!this.strengthClip.trim()||![o,a].every(s=>Number.isFinite(s)&&Math.abs(s)<=20)){this.error=k("invalidWeight");return}let d=this.epoch;this.busy=!0,this.status="sending",this.error="";try{let s=await de(this.environmentId,{modelId:e.modelId,fileRevision:t.fileRevision});if(d!==this.epoch)return;if(!s.verified||s.lora?.name!==t.lora.name||s.fileRevision!==t.fileRevision)throw new Error(k("changedFile"));let f=await this.bridge.request("apply",{sessionId:r.sessionId,workflowToken:r.workflowToken,...i==="new"?{create:!0}:{targetIds:[i]},lora:{...s.lora,strengthModel:o,strengthClip:a}});if(d!==this.epoch)return;let g=f.results;if(f.sessionId!==r.sessionId||f.workflowToken!==r.workflowToken||!Array.isArray(g)||g.length!==1||!g.every(y=>["added","already-present"].includes(y.status)))throw new Error(k("unconfirmed"));let w=g[0].targetId;if(i==="new"?f.created!==!0||typeof w!="string"||!w:f.created===!0||w!==i)throw new Error(k("unconfirmed"));this.receipt={duplicate:g.every(y=>y.status==="already-present")}}catch(s){d===this.epoch&&!le(s)&&(this.error=["stale-workflow","stale-target","stale-session"].includes(s.code??"")?k("stale"):G(s).message||k("failed"))}finally{d===this.epoch&&(this.busy=!1)}}render(){let e=this.asset;if(!e)return u;let t=!!(this.prepared&&this.discovery)&&!this.busy&&!this.receipt,r=this.discovery;return l`<section aria-label=${k("title")}><div class="heading"><div><strong>${k("title")}</strong><span>${e.name||e.file||e.modelId}</span></div>
        <button type="button" ?disabled=${this.busy} @click=${()=>{this.invalidate(),M(this,"lora-done",{})}}>${k("close")}</button></div>
      ${this.receipt?l`<p class="success" role="status">${k(this.receipt.duplicate?"duplicate":"added")}</p>${this.receipt.duplicate?u:l`<p class="muted">${k("undoHelp")}</p>`}`:l`
        <p class="muted">${this.environmentId?k("environment",{name:this.environmentName||"ComfyUI"}):k("noEnvironment")}${r?.workflowName?` · ${r.workflowName}`:""}</p>
        ${this.busy?l`<p role="status">${k(this.status||"checking")}</p>`:u}
        ${this.error?l`<p class="error" role="alert">${this.error}</p>`:u}
        ${r?l`<div class="controls">
            <label class="target"><span>${k("target")}</span><select ?disabled=${this.busy} @change=${i=>{this.target=i.target.value,this.error=""}}>
              <option value="" ?selected=${!this.target}>${k("chooseTarget")}</option>
              ${r.targets.map(i=>l`<option value=${i.targetId} ?selected=${this.target===i.targetId}>${i.title||"LoRA Studio"} · #${i.nodeId}${i.scope?` · ${i.scope}`:""}</option>`)}
              <option value="new" ?selected=${this.target==="new"}>${k("newNode")}</option></select></label>
            <label class="weight"><span>${k("modelWeight")}</span><input type="number" step="0.05" min="-20" max="20" .value=${this.strengthModel} ?disabled=${this.busy} @input=${i=>{this.strengthModel=i.target.value}}></label>
            <label class="weight"><span>${k("clipWeight")}</span><input type="number" step="0.05" min="-20" max="20" .value=${this.strengthClip} ?disabled=${this.busy} @input=${i=>{this.strengthClip=i.target.value}}></label>
            <button type="button" class="add" ?disabled=${!t||!this.target} @click=${()=>{this.apply()}}>${k(this.target==="new"?"createAndAdd":"add")}</button></div>
          <p class="muted">${k("preserve")}</p>`:u}
        ${this.busy?u:l`<div class="actions"><button type="button" @click=${()=>{this.refresh()}}>${k("refresh")}</button>
          <button type="button" @click=${()=>{location.hash="#assets/models?asset="+encodeURIComponent(e.modelId)}}>${k("backAssets")}</button></div>`}`}
    </section>`}};customElements.define("awiw-comfy-lora",$e);var Ee=(p,e,t,r)=>_`<g class="node"><rect x=${p} y=${e} width="260" height=${t} rx="14"/><path d="M${p+18} ${e+30}h109"/>
  ${Array.from({length:r},(i,o)=>_`<path class="row" d="M${p+18} ${e+62+o*26}h${o%2?130:177}"/>`)}</g>`,It=["M330 190C380 190 380 150 430 150","M330 230C380 230 380 420 430 420","M690 150C750 150 750 270 810 270","M690 420C750 420 750 330 810 330"],Lt=_`<svg class="art" viewBox="0 0 1180 620" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
  ${Ee(70,120,170,3)}${Ee(430,60,190,4)}${Ee(430,340,160,3)}
  <g class="node"><rect x="810" y="180" width="300" height="250" rx="14"/><path d="M828 210h126"/><rect class="pic" x="828" y="232" width="264" height="180" rx="8"/></g>
  ${It.map(p=>_`<path class="wire" d=${p}/>`)}
  ${It.map((p,e)=>_`<path class="light" style=${`--i:${e}`} pathLength="100" d=${p}/>`)}
</svg>`;var Ct=N`
  :host { display: block; pointer-events: none; color: var(--color-ink); container-type: size; }
  .off, .dock, awiw-question, awiw-comfy-node-pack, awiw-comfy-node-guide, awiw-comfy-check, awiw-comfy-templates { pointer-events: auto; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }

  /* The off scene */
  .off { position: absolute; inset: 0; overflow: hidden; background: var(--color-stage); color: var(--color-ink); text-align: left; }
  .off::before { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--backdrop-workspace-off); }
  .art {
    position: absolute; right: 2cqw; top: 50%; width: min(66cqw, 1320px); height: auto; transform: translateY(-52%); fill: none;
    -webkit-mask: var(--mask-workspace-art); mask: var(--mask-workspace-art); animation: rest 7s ease-in-out infinite;
  }
  .node rect { stroke: var(--color-workspace-node-line); stroke-width: 1.2; fill: var(--color-workspace-node-fill); transition: stroke .5s, opacity .6s; }
  .node path { stroke: var(--color-workspace-node-head); stroke-width: 2.4; stroke-linecap: round; }
  .node .row { stroke: var(--color-workspace-node-row); stroke-width: 8; }
  .node .pic { stroke: var(--color-workspace-pic-line); stroke-width: 1; fill: var(--color-violet); fill-opacity: .035; transition: fill-opacity 1.2s .5s, fill .8s; }
  .wire { stroke: var(--color-workspace-wire); stroke-width: 1.5; }
  .light {
    stroke: var(--color-violet); stroke-width: 2.6; stroke-linecap: round; stroke-dasharray: 16 84; stroke-dashoffset: 100; opacity: .34;
    filter: drop-shadow(0 0 6px var(--color-violet)); animation: run 9s linear infinite; animation-delay: calc(var(--i) * -2.1s); transition: stroke .5s, opacity .6s;
  }
  .off[data-state=checking] .light { opacity: .8; animation-duration: 3.2s; }
  .off[data-state=checking] .pic { fill-opacity: .09; }
  .off:has(.start:is(:hover, :focus-visible)) .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 2.2s; }
  .off:has(.start:hover) .node rect { stroke: var(--color-workspace-node-line-lit); }
  .off:has(.start:is(:hover, :focus-visible)) .pic { fill: var(--color-accent); fill-opacity: .2; }
  .off[data-state=starting] .art { animation: none; opacity: 1; }
  .off[data-state=starting] .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 1.8s; }
  .off[data-state=starting] .node rect { stroke: var(--color-workspace-node-line-warm); }
  .off[data-state=starting] .pic { fill: var(--color-accent); fill-opacity: .16; animation: warm 2.4s ease-in-out infinite; }

  .words { position: absolute; left: clamp(44px, 8cqw, 170px); top: 50%; transform: translateY(-54%); display: block; width: min(600px, calc(100cqw - 88px)); }
  .words > * { display: block; box-sizing: border-box; margin: 0; }
  h2 { font-size: var(--font-size-scene); font-weight: 740; letter-spacing: var(--tracking-display); line-height: 1.04; color: var(--color-ink); white-space: nowrap; word-break: keep-all; }
  .body { margin-top: 22px; max-width: 540px; font-size: var(--font-size-16); line-height: 1.65; color: var(--color-ink-muted); word-break: keep-all; }
  .note { margin-top: 12px; min-height: 21px; max-width: 460px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-violet); transition: color .3s; }
  .off[data-state=starting] .note { color: var(--color-accent); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: min(600px, 100%); }
  .ways { display: flex; align-items: center; gap: 28px; margin-top: 26px; }
  .ways button { box-sizing: border-box; font-size: var(--font-size-14); color: var(--color-ink-muted); white-space: nowrap; transition: color .2s, transform .35s var(--ease-out), filter .2s; }
  .ways button:hover { color: var(--color-ink); }
  .ways button:focus-visible { outline: 2px solid var(--color-ink-subtle); outline-offset: 4px; border-radius: var(--radius-pill); }
  .launcher::after { content: ' →'; }
  .ways .start { display: inline-flex; align-items: center; height: 58px; padding: 0 34px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-16); font-weight: var(--weight-bold); }
  .ways .start:hover { color: var(--color-on-accent); transform: scale(1.04); filter: brightness(1.06); }
  .with { margin-top: 18px; min-height: 20px; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); word-break: keep-all; }
  @container (max-width: 1100px) { .art { width: 78cqw; right: -6cqw; opacity: .6; } }
  @container (min-height: 1300px) {
    .words { width: min(760px, calc(100cqw - 88px)); }
    h2 { font-size: var(--font-size-scene-wide); }
    .body { font-size: var(--font-size-20); max-width: 680px; }
    .note, .with { font-size: var(--font-size-16); }
    .ways button { font-size: var(--font-size-16); }
    .ways .start { height: 70px; padding: 0 42px; font-size: var(--font-size-18); }
  }

  /* The bar */
  .dock {
    position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; width: max-content; max-width: calc(100% - 28px);
    box-sizing: border-box; padding: 8px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-raised-2) 96%, transparent); backdrop-filter: blur(18px);
    box-shadow: var(--shadow-dock); color: color-mix(in srgb, var(--color-ink) 86%, transparent); font-size: var(--font-size-14);
    transition: transform .5s var(--ease-out), opacity .3s, translate .5s var(--ease-out); animation: dock .6s var(--ease-out);
  }
  .off ~ .dock { opacity: 0; pointer-events: none; translate: 0 24px; }
  .dock :is(button, summary) {
    box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; padding: 9px 16px; border-radius: var(--radius-pill);
    color: inherit; font-size: var(--font-size-14); line-height: 1.3; cursor: pointer; transition: background .18s, color .18s, transform .3s var(--ease-out);
  }
  .dock :is(button, summary):hover { background: var(--color-line); color: var(--color-ink); transform: translateY(-2px); }
  .dock :is(button, summary):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .dock button:disabled { cursor: default; }
  .icon { display: block; width: 14px; height: 14px; flex: none; opacity: .7; background: currentColor; -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat; }
  .env { padding-left: 14px; }
  .env::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--color-accent); box-shadow: var(--shadow-glow-accent); animation: lamp 3s ease-in-out infinite; }
  .dock[data-lamp=off] .env::before { background: none; color: var(--color-ink-muted); box-shadow: var(--shadow-ring-current); animation: none; }
  .toolbar { display: flex; align-items: center; gap: 2px; }
  .dock .nodes { padding: 6px 12px; border-radius: var(--radius-8); font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-muted); }
  .dock .nodes:is([data-node-state=missing], [data-node-state=update-available], [data-node-state=unloaded]) { color: var(--color-progress); background: color-mix(in srgb, var(--color-progress) 11%, transparent); }
  .status { display: none; }
  .status:not([data-state=ready]) { display: block; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 10px; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-progress); }
  .status:is([data-state=reloadFailed], [data-state=reloadUnconfirmed]) { max-width: 280px; white-space: normal; }
  .timer { display: inline-flex; align-items: center; gap: 5px; color: var(--color-ink-muted); white-space: nowrap; font-size: var(--font-size-12); line-height: 1.25; font-variant-numeric: tabular-nums; }
  .timer svg { width: 15px; height: 15px; flex: none; }
  .timer > span { min-width: 5ch; }
  .timer[data-state=running] { color: var(--color-accent); }
  .actions { display: flex; order: 9; }
  .actions [hidden] { display: none; }
  .actions button { width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }
  nav { display: flex; align-items: center; gap: 2px; padding-left: 8px; border-left: 1px solid var(--color-line); }
  .dock .go { margin-right: 4px; padding: 9px 20px; background: var(--color-accent); color: var(--color-on-accent); font-weight: 650; }
  .dock .go:hover { background: var(--color-accent); color: var(--color-on-accent); filter: brightness(1.08); }
  .more-wrap { position: relative; }
  .dock .more { list-style: none; width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }
  .more::-webkit-details-marker { display: none; }
  .more-wrap[open] > .more { background: var(--color-line); color: var(--color-ink); }
  .more-body {
    position: absolute; right: -46px; bottom: calc(100% + 18px); display: grid; gap: 18px; width: 340px; max-height: 60vh; overflow: auto; box-sizing: border-box;
    padding: 22px 24px; border-radius: var(--radius-24); background: color-mix(in srgb, var(--color-raised-1) 96%, transparent); backdrop-filter: blur(18px);
    box-shadow: var(--shadow-dock-panel); animation: pop .35s var(--ease-out);
  }
  .more-body section { margin: 0; }
  .more-body h3 { margin: 0 0 8px; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  .more-body :is(p, small, dd, dt) { margin: 0; font-size: var(--font-size-13); line-height: 1.7; color: var(--color-ink-muted); }
  .more-body small { display: block; margin-top: 12px; }
  .more-body dl { display: grid; gap: 8px; margin: 0 0 12px; }
  .more-body dl div { display: flex; justify-content: space-between; gap: 12px; }
  .more-body dd { font-family: var(--font-family-mono); }
  /* The last check (old studio-comfy-workspace.css:35-36): a warning pill when it needs fixing, up to three lines in boxes. */
  .verdict { display: inline-block; margin-bottom: 8px; padding: 3px 8px; border-radius: var(--radius-pill); font-size: var(--font-size-11); line-height: 16px;
    color: var(--color-progress); background: color-mix(in srgb, var(--color-progress) 14%, transparent); }
  .verdict[data-valid=true] { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 14%, transparent); }
  .more-body .diagnostic { margin-top: 8px; padding: 9px; border: 1px solid var(--color-line); border-radius: var(--radius-8); background: var(--color-raised-2);
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .dock .pill { display: inline-flex; margin-top: 10px; padding: 7px 14px; background: var(--color-line); font-size: var(--font-size-13); color: var(--color-ink); }
  .dock .fold .icon { width: 19px; height: 19px; }
  .dock .fold { width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }

  .run[hidden] { display: none; }
  .run { display: grid; grid-template-rows: 2px 2px; gap: 1px; width: 100%; height: 5px; margin-top: 3px; }
  .rail { position: relative; height: 2px; overflow: hidden; background: var(--color-run-track); --run: var(--color-run); --sheen: var(--color-run-sheen); }
  .rail + .rail { --run: var(--color-run-node); --sheen: var(--color-run-node-sheen); }
  .rail > span { position: relative; display: block; height: 100%; overflow: hidden; background: var(--run); transition: width 420ms var(--ease-out); }
  .run[data-state=running] .rail > span::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 20%, var(--sheen) 50%, transparent 80%); transform: translateX(-100%); opacity: 0; animation: sheen 3.8s cubic-bezier(.4, 0, .2, 1) infinite; }
  .rail[data-indeterminate=true] > span { width: 100%; background: transparent; }
  .run[data-state=running] .rail[data-indeterminate=true] > span { width: 36%; background: linear-gradient(90deg, transparent, var(--run) 25%, var(--run) 75%, transparent); animation: wander 2.8s cubic-bezier(.4, 0, .2, 1) infinite; }
  .run[data-state=running] .rail[data-indeterminate=true] > span::after { content: none; }

  /* Folded: only the environment's lamp and name, and the arrow that brings the bar back. */
  .dock[data-folded=true] { padding: 6px; gap: 0; }
  .dock[data-folded=true] > :not(.env, .fold) { display: none; }
  .dock[data-folded=true] .env { padding: 8px 6px 8px 14px; }
  .dock[data-folded=true] .env span { max-width: 240px; overflow: hidden; text-overflow: ellipsis; }
  .dock[data-folded=true] .fold { width: auto; padding: 8px 10px; color: inherit; }
  .dock[data-folded=true] .fold .icon { rotate: 180deg; }

  awiw-question { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); width: min(720px, calc(100% - 56px)); }

  @media (max-width: 1560px) {
    .dock .nodes[data-node-state=ready] { display: none; }
    .dock :is(button, summary) { padding-inline: 13px; }
    .env span { max-width: 150px; overflow: hidden; text-overflow: ellipsis; }
  }
  @media (max-width: 1340px) {
    .dock { left: 76px; transform: none; animation: none; }
    .dock:not([data-folded=true]) .env span { display: none; }
    .dock:not([data-folded=true]) .env { padding: 9px 6px 9px 12px; }
  }
  :host-context([data-motion=reduced]) .rail > span, :host-context([data-motion=reduced]) .rail > span::after { animation: none; transition: none; }

  @keyframes rest { 0%, 100% { opacity: .72; } 50% { opacity: 1; } }
  @keyframes run { from { stroke-dashoffset: 100; } to { stroke-dashoffset: -100; } }
  @keyframes warm { 0%, 100% { fill-opacity: .1; } 50% { fill-opacity: .26; } }
  @keyframes dock { from { opacity: 0; transform: translate(-50%, 40px); } }
  @keyframes pop { from { opacity: 0; transform: translateY(12px) scale(.97); } }
  @keyframes lamp { 50% { opacity: .55; } }
  @keyframes sheen { 0%, 12% { transform: translateX(-100%); opacity: 0; } 28%, 68% { opacity: 1; } 88%, 100% { transform: translateX(100%); opacity: 0; } }
  @keyframes wander { 0% { transform: translateX(-100%); opacity: 0; } 20%, 80% { opacity: 1; } 100% { transform: translateX(280%); opacity: 0; } }
`;var Rt=35e5,Te=class extends H{static properties={environmentId:{attribute:"environment-id"},text:{state:!0},busy:{state:!0},error:{state:!0},report:{state:!0}};revision=0;constructor(){super(),this.environmentId="",this.text="",this.busy=!1,this.error="",this.report=null}disconnectedCallback(){this.revision++,super.disconnectedCallback()}static styles=[P,ie,N`
    .help { margin: 0; color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 1.6; }
    label { display: grid; gap: var(--spacing-8); margin-top: var(--spacing-16); color: var(--color-ink-muted); font-size: var(--font-size-13); }
    input[type=file] { color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    input[type=file]::file-selector-button { margin-right: 14px; padding: 9px 18px; border: 0; border-radius: var(--radius-pill); background: var(--color-raised-2); color: var(--color-ink); font: inherit; font-size: var(--font-size-14); cursor: pointer; }
    input[type=file]::file-selector-button:hover { background: var(--color-raised-3); }
    textarea { box-sizing: border-box; width: 100%; min-height: 190px; resize: none; padding: 10px 14px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: var(--color-raised-2); color: var(--color-ink); font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; }
    textarea:focus-visible, input:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
    .error { margin: var(--spacing-16) 0 0; color: var(--color-danger); font-size: var(--font-size-14); }
    footer { display: flex; justify-content: flex-end; margin-top: var(--spacing-16); }
    .result { margin-top: var(--spacing-16); overflow-wrap: anywhere; }
    .wire { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 14px 12px; padding: 22px 0 30px; }
    .wire::before { content: ''; position: absolute; left: 0; right: 0; top: 34px; height: 2px; border-radius: var(--radius-4); opacity: .55;
      background: linear-gradient(90deg, var(--color-accent), var(--color-success), var(--color-info), var(--color-violet)); }
    .wire[data-state=invalid]::before { background: linear-gradient(90deg, var(--color-success), var(--color-danger)); }
    .wire i { position: relative; width: 26px; height: 26px; border-radius: var(--radius-8); background: var(--color-raised-3); box-shadow: var(--shadow-check-node);
      animation: mark var(--duration-slow) var(--ease-out) backwards; animation-delay: calc(var(--i) * 22ms); }
    .wire i[data-bad] { background: color-mix(in srgb, var(--color-danger) 18%, var(--color-raised-1)); box-shadow: var(--shadow-check-node-bad); }
    .wire b { position: absolute; left: 50%; top: 26px; translate: -50% 0; color: var(--color-danger); font-family: var(--font-family-mono); font-size: var(--font-size-11); font-weight: normal; white-space: nowrap; }
    .wire em { position: relative; padding: 0 6px; background: var(--color-raised-1); color: var(--color-ink-subtle); font-family: var(--font-family-mono); font-size: var(--font-size-12); font-style: normal; }
    @keyframes mark { from { opacity: 0; transform: translateX(-18px) scale(.6); } }
    h3 { margin: 0; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    h3[data-state=valid] { color: var(--color-accent); }
    h3[data-state=invalid] { color: var(--color-danger); }
    .result p { margin: 4px 0 0; color: var(--color-ink-muted); font-size: var(--font-size-14); }
    ul { display: grid; gap: var(--spacing-8); margin: 14px 0 0; padding: 16px 20px; list-style: none; border-radius: var(--radius-16); background: var(--color-raised-2); font-size: var(--font-size-14); }
    li strong { color: var(--color-danger); font-family: var(--font-family-mono); font-size: var(--font-size-13); font-weight: normal; }
    li small { display: block; color: var(--color-ink-subtle); }
    details { margin-top: 12px; }
    summary { color: var(--color-progress); font-size: var(--font-size-14); cursor: pointer; }
  `];edited(e){this.revision++,this.busy=!1,this.text=e,this.error="",this.report=null}async read(e){if(this.edited(this.text),!e)return;let t=this.revision;try{if(e.size>Rt)throw new Error(S("limit"));let r=await e.text();t===this.revision&&(this.text=r)}catch(r){t===this.revision&&(this.error=r.message)}}async check(){if(this.busy||!this.text.trim())return;let e=this.text,t=++this.revision,r=this.environmentId;this.error="",this.report=null;let i;try{if(new TextEncoder().encode(e).length>Rt)throw new Error(S("limit"));try{i=JSON.parse(e)}catch{throw new Error(S("parse"))}}catch(o){this.error=o.message;return}this.busy=!0;try{let o=await Se(r,i);t===this.revision&&this.isConnected&&r===this.environmentId&&(this.report=o,M(this,"check-result",{report:o,environmentId:r}))}catch(o){t===this.revision&&(this.error=G(o).message)}finally{t===this.revision&&(this.busy=!1)}}diagnostics(e){return l`<ul>${e.map(t=>l`<li>${t.nodeId===void 0?u:l`<strong>${t.nodeId}${t.input===void 0?"":` · ${t.input}`}</strong> · `}${t.message} <small>${t.code}</small></li>`)}</ul>`}result(e){let t=e.errors??[],r=e.warnings??[],i=Be(e),o=e.valid?"valid":"invalid";return l`<section class="result" aria-live="polite">
      ${i.total?l`<div class="wire" data-state=${o} aria-hidden="true">${Array.from({length:i.good},(a,d)=>l`<i style=${`--i:${d}`}></i>`)}${i.bad.map((a,d)=>l`<i data-bad style=${`--i:${i.good+d}`}><b>${a}</b></i>`)}${i.more?l`<em>+${i.more}</em>`:u}</div>`:u}
      <h3 data-state=${o}>${S(e.valid?"valid":"invalid")}</h3>
      <p>${S("summary",{nodes:Number(e.nodeCount)||0,errors:t.length,warnings:r.length})}</p>
      ${t.length?this.diagnostics(t):u}
      ${r.length?l`<details><summary>${S("warnings",{count:r.length})}</summary>${this.diagnostics(r)}</details>`:u}
      ${e.truncated?l`<p>${S("truncated")}</p>`:u}
      <p class="help">${S("scope")}</p></section>`}render(){return l`<awiw-dialog open size="small" heading=${S("title")} close-label=${S("close")} @awiw-close=${e=>{e.stopPropagation(),M(this,"check-close",{})}}>
      <p class="help">${S("help")}</p>
      <label>${S("file")}<input type="file" accept=".json,application/json" @change=${e=>{this.read(e.target.files?.[0])}}></label>
      <label>${S("json")}<textarea spellcheck="false" autofocus .value=${this.text} @input=${e=>this.edited(e.target.value)}></textarea></label>
      ${this.error?l`<p class="error" role="alert">${this.error}</p>`:u}
      <footer><button type="button" class="primary" ?disabled=${this.busy||!this.text.trim()} @click=${()=>{this.check()}}>${S(this.busy?"checking":"check")}</button></footer>
      ${this.report?this.result(this.report):u}
    </awiw-dialog>`}};customElements.define("awiw-comfy-check",Te);var Vt=["model","lora","size","prompt","sampler","save"],Xt=p=>String(p).split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt)$/i,""),Mt=p=>String(p).replaceAll("\\","/").toLowerCase(),ae=p=>p.target.valueAsNumber,ze=class extends H{static properties={environmentId:{attribute:"environment-id"},frame:{attribute:!1},form:{attribute:!1},host:{attribute:!1},stage:{state:!0},catalog:{state:!0},error:{state:!0},step:{state:!0},availability:{state:!0},revision:{state:!0},moving:{state:!0},fresh:{state:!0}};bridge=X({channel:"awiw-comfy-workflow",timeoutMs:2e4,unavailableMessage:()=>c("unavailable"),failedMessage:()=>c("failed")});generation=0;bound=null;frameEvents=null;timers=[];constructor(){super(),this.environmentId="",this.frame=null,this.stage="checkingConnection",this.catalog=null,this.error="",this.step="",this.availability="checking",this.revision=0,this.moving=!1,this.fresh=!0}get busy(){return this.stage==="opening"||this.stage==="preparing"}get rules(){return it(this.catalog,this.form)}changed(){this.revision++}static styles=[P,N`
    :host { --c1: var(--color-accent); --c2: var(--color-chain-size); --c3: var(--color-chain-prompt); --c4: var(--color-chain-sampler); --c5: var(--color-chain-save); --c6: var(--color-chain-lora); --c: var(--c1); }
    dialog { position: fixed; inset: auto 0 86px var(--sidebar-width, 0px); margin: 0; width: auto; max-width: none; height: auto; max-height: none; padding: 0 16px; border: 1px solid var(--color-chain-edge);
      border-radius: var(--radius-16); background: var(--color-raised-1); box-shadow: var(--shadow-chain-panel); overflow: visible; color: var(--color-ink); font-size: var(--font-size-14); line-height: 1.5; }
    dialog[open] { display: flex; flex-direction: row; flex-wrap: nowrap; justify-content: center; align-items: flex-end; gap: 10px; }
    dialog::backdrop { left: var(--sidebar-width, 0px); background: var(--color-chain-scrim); }
    :is(p, h3, dl, dd) { margin: 0; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
    button:disabled { opacity: .4; cursor: default; }
    :is(button, input, textarea, summary):focus-visible { outline: 2px solid var(--c); outline-offset: 2px; }
    .round { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; padding: 7px 14px; border-radius: var(--radius-pill); background: var(--color-line);
      font-size: var(--font-size-13); white-space: nowrap; transition: background .18s, translate .3s var(--ease-out); }
    .round:hover:not(:disabled) { background: var(--color-line-strong); }
    /* Close and ⟳ as the old app drew them: 40 px squares with a line; Close keeps its word (12 px, wider than the square). */
    .close, .again { order: 3; width: 40px; height: 40px; padding: 7px 11px; border: 1px solid var(--color-chain-button-edge); border-radius: var(--radius-8); background: var(--color-raised-2); }
    .close { font-size: var(--font-size-12); }
    .again { order: 0; padding: 0; font-size: var(--font-size-16); color: var(--color-ink-muted); box-shadow: var(--shadow-chain-ring); }
    footer { order: 2; display: flex; align-items: center; gap: 10px; }
    .create { height: 40px; padding: 0 20px; border: 1px solid transparent; border-radius: var(--radius-8); background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); font-size: var(--font-size-14); box-shadow: var(--shadow-chain-go); }
    .create:hover:not(:disabled) { background: var(--color-accent); filter: brightness(1.08); translate: 0 -2px; }
    .body { order: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
    .note { max-width: 460px; padding: 9px 14px; border-radius: var(--radius-12); background: var(--color-raised-2); box-shadow: var(--shadow-chain-ring), var(--shadow-chain-node); font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .note strong { color: var(--color-ink); }
    .note ul { margin: 6px 0 0; padding-left: 18px; }
    .warn { color: var(--color-progress); font-size: var(--font-size-12); }
    .error { color: var(--c5); font-size: var(--font-size-12); }
    .recovery { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .primary { background: var(--color-accent); color: var(--color-on-accent); }
    .help { font-size: var(--font-size-11); line-height: 1.5; color: var(--color-ink-subtle); }

    /* the nodes */
    .chain { position: relative; display: flex; align-items: flex-end; gap: 24px; }
    .chain::before { content: ''; position: absolute; left: 20px; right: 20px; bottom: 21px; height: 2px; opacity: .75; background: repeating-linear-gradient(90deg, var(--c1) 0 6px, transparent 6px 13px);
      background-size: 13px 2px; animation: dash .9s linear infinite; }
    .node { box-sizing: border-box; position: relative; display: block; min-width: 118px; max-width: 176px; padding: 7px 14px 8px; border: 1.5px solid var(--color-line-strong); border-radius: var(--radius-12);
      background: var(--color-raised-2); box-shadow: var(--shadow-chain-node); text-align: left; transition: width .5s var(--ease-out), max-width .5s var(--ease-out), border-color .25s, border-radius .25s, translate .3s var(--ease-out); }
    [data-step=model] { --c: var(--c1); } [data-step=lora] { --c: var(--c6); } [data-step=size] { --c: var(--c2); } [data-step=prompt] { --c: var(--c3); } [data-step=sampler] { --c: var(--c4); } [data-step=save] { --c: var(--c5); }
    .node::before, .node::after { content: ''; position: absolute; bottom: 16px; width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: var(--shadow-chain-dot); }
    .node::before { left: -6px; } .node::after { right: -6px; } .node:first-child::before { display: none; }
    .node small { display: flex; align-items: center; gap: 7px; font: var(--font-size-10) var(--font-family-mono); color: var(--color-ink-muted); text-transform: uppercase; }
    .node small::before { content: ''; width: 6px; height: 6px; border-radius: var(--radius-4); background: var(--c); }
    .node b { display: block; font-size: var(--font-size-14); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .2s; }
    .node b.moved { animation: value .32s var(--ease-out); }
    .node:hover { border-color: var(--c); }
    .node[aria-pressed=true] { max-width: 540px; border-color: var(--c); border-top-color: transparent; border-radius: 0 0 var(--radius-12) var(--radius-12); }
    .node[aria-pressed=true] b { color: var(--c); }
    .fresh :is(.node, footer .round, .close) { animation: rise .55s var(--ease-out) backwards; }
    .fresh .node:nth-child(2) { animation-delay: .06s; } .fresh .node:nth-child(3) { animation-delay: .12s; } .fresh .node:nth-child(4) { animation-delay: .18s; }
    .fresh .node:nth-child(5) { animation-delay: .24s; } .fresh .node:nth-child(6), .fresh footer .round { animation-delay: .3s; } .fresh .close { animation-delay: .34s; }

    /* the unfolded tray sits on its node */
    .tray { position: absolute; box-sizing: border-box; width: 320px; padding: 16px 16px 8px; border: 1.5px solid var(--c); border-bottom: 0; border-radius: var(--radius-12) var(--radius-12) 0 0;
      background: var(--color-raised-2); box-shadow: var(--shadow-chain-tray); }
    .tray[data-step=lora] { width: 400px; } .tray[data-step=size] { width: max-content; } .tray[data-step=prompt] { width: 420px; } .tray[data-step=sampler] { width: 350px; } .tray[data-step=save] { width: 340px; }
    .moving .tray { animation: grow .42s var(--ease-out); }
    .field { display: grid; gap: 5px; min-width: 0; position: relative; }
    .field > span, h3 { font: var(--font-size-10) var(--font-family-mono); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    :is(input:not([type=checkbox], [type=range]), textarea) { box-sizing: border-box; width: 100%; min-height: 32px; border: 0; border-radius: var(--radius-8); background: var(--color-line);
      color: var(--color-ink); font: inherit; font-size: var(--font-size-14); line-height: 1.5; padding: 5px 10px; outline: 0; appearance: textfield; }
    input::-webkit-inner-spin-button { display: none; }
    :is(input, textarea):focus { background: var(--color-line-strong); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chips button { padding: 4px 11px; border-radius: var(--radius-pill); background: var(--color-line); font-size: var(--font-size-12); color: var(--color-ink-muted); transition: background .18s; }
    .chips button:hover { background: var(--color-line-strong); }
    .chips button[aria-pressed=true] { background: color-mix(in srgb, var(--c) 24%, transparent); outline: 1.5px solid var(--c); outline-offset: -1.5px; color: var(--color-ink); }
    input[type=checkbox] { appearance: none; flex: none; width: 32px; height: 18px; margin: 0; border-radius: var(--radius-pill); background: var(--color-line-strong); position: relative; cursor: pointer; transition: background .25s; }
    input[type=checkbox]::before { content: ''; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--color-ink-muted); transition: translate .3s var(--ease-out); }
    input[type=checkbox]:checked { background: var(--c); }
    input[type=checkbox]:checked::before { translate: 14px 0; background: var(--color-ink); }
    input[type=checkbox]:disabled { opacity: .4; cursor: default; }
    .slide { grid-template-columns: 58px minmax(0, 1fr) 50px; align-items: center; gap: 10px; }
    .slide > input[type=number] { grid-column: 3; grid-row: 1; min-height: 28px; padding: 2px 4px; background: none; text-align: right; font-weight: var(--weight-bold); font-size: var(--font-size-16);
      font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
    .slide > input[type=range] { grid-column: 2; grid-row: 1; appearance: none; width: 100%; height: 26px; margin: 0; padding: 0; background: none; cursor: ew-resize; color: var(--c); }
    input[type=range]::-webkit-slider-runnable-track { height: 26px; background: repeating-linear-gradient(90deg, transparent 0 2px, var(--color-raised-2) 2px 7px) center / 100% 26px no-repeat,
      linear-gradient(90deg, var(--c) var(--p), var(--color-line-strong) var(--p)) center / 100% 10px no-repeat; transition: background-size .25s var(--ease-out); }
    input[type=range]:is(:hover, :active)::-webkit-slider-runnable-track { background-size: 100% 26px, 100% 16px; }
    input[type=range]::-webkit-slider-thumb { appearance: none; width: 4px; height: 22px; margin-top: 2px; border-radius: var(--radius-4); background: var(--color-ink); box-shadow: var(--shadow-chain-needle); transition: scale .2s var(--ease-out); }
    input[type=range]:active::-webkit-slider-thumb { scale: 1 1.15; }
    input[type=range]:disabled { opacity: .4; cursor: default; }
    .drop { position: relative; }
    .drop > summary { cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 8px; font-weight: var(--weight-bold); font-size: var(--font-size-16); color: var(--c); transition: translate .25s var(--ease-out); }
    .drop > summary::-webkit-details-marker { display: none; }
    .drop > summary::after { content: ''; width: 5px; height: 5px; border: solid var(--c); border-width: 0 1.5px 1.5px 0; rotate: 45deg; translate: 0 -2px; }
    .drop > summary:hover { translate: 3px 0; }
    .list { position: absolute; left: -12px; bottom: calc(100% + 8px); width: 300px; max-height: 190px; overflow: auto; scrollbar-width: thin; display: flex; flex-wrap: wrap; gap: 5px;
      padding: 12px; border-radius: var(--radius-12); background: var(--color-raised-3); box-shadow: var(--shadow-chain-list); animation: grow .3s var(--ease-out); }
    .list button { padding: 3px 10px; border-radius: var(--radius-pill); background: var(--color-line); font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink); }
    .list button:hover { background: var(--color-line-strong); }
    .list button[aria-pressed=true] { background: color-mix(in srgb, var(--c4) 20%, transparent); outline: 1.5px solid var(--c4); outline-offset: -1.5px; color: var(--color-ink); }

    /* model */
    .recipes { display: block; max-height: 216px; overflow: auto; scrollbar-width: none; margin-top: -4px; }
    .recipes button { display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 4px 0; font-size: var(--font-size-14); font-weight: 600; color: var(--color-ink-faint); text-align: left; transition: color .15s, translate .3s var(--ease-out); }
    .recipes button.ok { color: var(--color-ink-muted); }
    .recipes i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--c2); }
    .recipes button:not(.ok) i { background: none; box-shadow: var(--shadow-ring-faint); }
    .recipes button:hover { color: var(--color-ink); translate: 5px 0; }
    .recipes button[aria-pressed=true] { color: var(--c1); translate: 8px 0; }
    .recipes button[aria-pressed=true] i { background: var(--c1); box-shadow: var(--shadow-glow-accent); }
    .summary { display: block; margin-top: 10px; font: var(--font-size-11) var(--font-family-mono); line-height: 1.7; color: var(--color-ink-subtle); }
    .state { color: var(--color-ink-muted); }
    .components { display: grid; margin: 2px 0 6px; font: var(--font-size-11) var(--font-family-mono); line-height: 1.7; color: var(--color-ink-subtle); }
    .components > div { display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 8px; }
    .components dd { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-ink-muted); }
    .check { display: flex; align-items: center; gap: 10px; min-height: 30px; font-size: var(--font-size-13); color: var(--color-ink-muted); cursor: pointer; }
    .models { display: grid; gap: 8px; margin-top: 8px; }

    /* LoRA */
    .lora-empty { font-size: var(--font-size-12); color: var(--color-ink-muted); margin: 0 0 10px; }
    .lora-row { display: grid; grid-template-columns: minmax(0, 1fr) 132px 26px; gap: 2px 12px; align-items: center; padding: 0 0 10px; margin: 0 0 10px; box-shadow: var(--shadow-divider); }
    .lora-row.skipped { opacity: .5; }
    .lora-row > .slide { grid-column: 1 / 4; grid-row: 2; grid-template-columns: max-content minmax(0, 1fr) 44px; }
    .lora-title { grid-column: 1 / 3; grid-row: 1; display: grid; grid-template-columns: 42px minmax(0, 1fr); grid-template-rows: auto auto; gap: 0 12px; align-items: center; min-width: 0; }
    .lora-title :is(img, i) { grid-row: 1 / 3; width: 42px; height: 54px; border-radius: var(--radius-8); object-fit: cover; background: var(--color-line); display: block; }
    .lora-title b { font-size: var(--font-size-14); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; align-self: end; }
    .lora-title small { font-size: var(--font-size-11); color: var(--color-ink-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; align-self: start; }
    .lora-title b:last-child { grid-row: 1 / 3; align-self: center; }
    .swap { grid-column: 1; grid-row: 1; }
    .swap > button { box-sizing: border-box; position: relative; display: block; max-width: 330px; padding-right: 14px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: var(--font-size-14); font-weight: var(--weight-bold); color: var(--c); text-align: left; transition: translate .25s var(--ease-out); }
    .swap > button::after { content: ''; position: absolute; right: 2px; top: 7px; width: 5px; height: 5px; border: solid var(--c); border-width: 0 1.5px 1.5px 0; rotate: 45deg; }
    .swap > button:hover { translate: 3px 0; }
    .skip { grid-column: 2 / 4; grid-row: 1; justify-self: end; display: flex; align-items: center; gap: 8px; font-size: var(--font-size-12); color: var(--color-ink-muted); cursor: pointer; }
    .remove { grid-column: 3; grid-row: 1; justify-self: end; box-sizing: border-box; width: 24px; height: 24px; border-radius: 50%; rotate: 45deg; color: var(--color-ink-muted);
      background: linear-gradient(currentcolor, currentcolor) center / 10px 1.5px no-repeat, linear-gradient(currentcolor, currentcolor) center / 1.5px 10px no-repeat, var(--color-line); transition: background-color .18s; }
    .remove:hover { background-color: color-mix(in srgb, var(--c5) 33%, transparent); }
    .pick { display: inline-block; margin: 0 0 8px; font-size: var(--font-size-14); font-weight: var(--weight-bold); color: var(--c6); transition: translate .25s var(--ease-out); }
    .pick:hover:not(:disabled) { translate: 3px 0; }

    /* size */
    .shapes { display: flex; align-items: flex-end; gap: 12px; height: 84px; }
    .shapes button { display: block; transition: translate .3s var(--ease-out); }
    .shapes i { display: block; zoom: .55; border-radius: var(--radius-8); background: var(--color-line); transition: background .2s, box-shadow .2s; }
    .shapes button:hover { translate: 0 -3px; } .shapes button:hover i { background: var(--color-line-strong); }
    .shapes button[aria-pressed=true] i { background: color-mix(in srgb, var(--c2) 30%, transparent); outline: 3px solid var(--c2); outline-offset: -3px; }
    .resolution { display: flex; align-items: flex-end; gap: 22px; margin: 12px 0 6px; }
    .resolution > .field { width: 92px; }
    .resolution > .field > span { cursor: ew-resize; touch-action: none; }
    .resolution > .field + .field::before { content: '×'; position: absolute; left: -11px; bottom: 5px; translate: -50% 0; color: var(--color-ink-subtle); font-size: var(--font-size-16); }
    .resolution input { min-height: 36px; text-align: center; font-size: var(--font-size-20); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    .resolution input[aria-invalid=true] { box-shadow: var(--shadow-ring-faint); }
    /* prompt */
    .prompts { display: grid; gap: 8px; }
    .prompts textarea { height: 120px; resize: none; padding: 9px 12px; border-radius: var(--radius-8); }
    .prompts .field + .field textarea { height: 54px; }
    /* sampler */
    .generation { display: grid; gap: 4px; }
    .generation > .field { grid-template-columns: 58px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 32px; }
    .generation > .field.slide { grid-template-columns: 58px minmax(0, 1fr) 50px; }
    .generation > .field.seed { grid-template-columns: 58px minmax(0, 1fr) 28px; }
    .seed > input { font: var(--font-size-12) var(--font-family-mono); background: none; padding: 2px 0; }
    .dice { width: 28px; height: 28px; border-radius: var(--radius-8); display: grid; grid-template-columns: repeat(3, 4px); grid-template-rows: repeat(3, 4px); gap: 3px; place-content: center; transition: background .18s, rotate .5s var(--ease-out); }
    .dice i { width: 4px; height: 4px; border-radius: 50%; background: var(--color-ink-muted); }
    .dice i:nth-child(1) { grid-area: 1 / 1; } .dice i:nth-child(2) { grid-area: 1 / 3; } .dice i:nth-child(3) { grid-area: 2 / 2; } .dice i:nth-child(4) { grid-area: 3 / 1; } .dice i:nth-child(5) { grid-area: 3 / 3; }
    .dice:hover { background: color-mix(in srgb, var(--c4) 25%, transparent); rotate: 180deg; }
    .options { display: grid; margin-top: 8px; }
    .option { display: flex; align-items: center; gap: 10px; min-height: 30px; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .option strong { font-weight: var(--weight-medium); }
    .option:has(input:checked) strong { color: var(--color-ink); }
    .option.unavailable { opacity: .45; }
    .process { display: grid; gap: 4px; margin: 2px 0 8px 42px; }
    .flow-help { margin: 4px 0; font-size: var(--font-size-11); color: var(--color-ink-subtle); }
    /* save */
    .output { display: grid; gap: 8px; }
    .formats { display: flex; gap: 16px; margin: -4px 0 2px; }
    .formats button { font-size: var(--font-size-24); font-weight: var(--weight-bold); letter-spacing: -.02em; color: var(--color-ink-faint); transition: color .2s, translate .3s var(--ease-out); }
    .formats button:hover { color: var(--color-ink-muted); translate: 0 -2px; }
    .formats button[aria-pressed=true] { color: var(--c5); }
    .output .slide { grid-template-columns: max-content minmax(0, 1fr) 40px; gap: 14px; }
    .output .slide > span { white-space: nowrap; }
    .output > p { margin: 6px 0 2px; }
    @keyframes dash { to { background-position: 13px 0; } }
    @keyframes rise { from { opacity: 0; transform: translateY(46px) scale(.7); } }
    @keyframes grow { from { opacity: 0; clip-path: inset(100% 0 0 0); } to { clip-path: inset(-80px -80px 0 -80px); } }
    @keyframes value { from { transform: translateY(8px); opacity: .2; } }
    @media (max-width: 1500px) {
      dialog[open] { gap: 8px; padding: 0 10px; }
      .chain { gap: 12px; }
      .node { min-width: 72px; max-width: 86px; padding-inline: 9px; }
      .node b { font-size: var(--font-size-13); }
      .tray[data-step=prompt] { width: 320px; } .tray[data-step=sampler] { width: 330px; } .tray[data-step=lora] { width: 360px; }
      .create { padding: 0 14px; }
      .shapes { gap: 8px; height: 62px; } .shapes i { zoom: .38; }
    }
  `];firstUpdated(){this.renderRoot.querySelector("dialog").showModal(),this.timers.push(setTimeout(()=>{this.fresh=!1},1100)),this.refresh()}disconnectedCallback(){this.generation++,this.bridge.cancel(),this.frameEvents?.abort(),this.frameEvents=null,this.bridge.disconnect(),this.bound=null;for(let e of this.timers)clearTimeout(e);super.disconnectedCallback()}willUpdate(e){e.has("frame")&&this.frame!==this.bound&&this.bindFrame(this.frame,e.has("frame")&&this.hasUpdated)}updated(){this.place()}bindFrame(e,t){let r=this.stage==="opening";if(this.generation++,this.bridge.cancel(),this.frameEvents?.abort(),this.frameEvents=null,this.bound=e,!e){this.bridge.disconnect(),t&&(r?this.fail({message:c("unconfirmed")}):this.waitForConnection());return}let i=()=>{this.stage==="checking"&&this.refresh()};this.bridge.connect(e,i),this.frameEvents=new AbortController,e.addEventListener("load",()=>{let o=this.stage==="opening";this.generation++,this.bridge.cancel(),this.bridge.connect(e,i),o?this.fail({message:c("unconfirmed")}):this.refresh()},{signal:this.frameEvents.signal}),t&&(r?this.fail({message:c("unconfirmed")}):this.refresh())}close(){this.busy||(this.generation++,this.bridge.cancel(),M(this,"templates-close",{}))}fail(e,t=!1){this.error=t&&e.code==="bridge-unavailable"?c("unconfirmed"):["stale-catalog","stale-session"].includes(e.code??"")?c("stale"):e.code==="bridge-unavailable"?c("unavailable"):e.message||c("failed"),this.stage="error"}waitForConnection(){this.bridge.cancel(),this.catalog=null,this.error="",this.stage="connection"}async checkConnection(e){let t;try{t=await this.host.check()}catch{t="offline"}return e!==this.generation||!this.isConnected?!1:(this.availability=["ready","offline","stale","noEnvironment","unsupported","checking"].includes(t)?t:"offline",this.availability!=="ready"?(this.waitForConnection(),!1):!0)}async reportFailure(e,t,r=!1){await this.checkConnection(t)&&t===this.generation&&this.fail(e,r)}async refresh(){if(this.busy||!this.isConnected)return;let e=++this.generation;if(this.bridge.cancel(),this.stage="checkingConnection",this.error="",this.catalog=null,!!await this.checkConnection(e)){if(!this.bound){this.waitForConnection();return}this.stage="checking";try{let t=await this.bridge.request("discover");if(e!==this.generation)return;if(!rt(t))throw new Error(c("unavailable"));lt(t,this.form),this.catalog=t,this.stage="ready",this.changed()}catch(t){e===this.generation&&t.name!=="AbortError"&&await this.reportFailure(t,e)}}}async create(){let e=this.catalog,t=this.rules;if(!e||this.stage!=="ready"||this.availability!=="ready"||!ve(t,this.form))return;let r=this.generation;if(this.stage="preparing",!await this.checkConnection(r))return;if(!this.bound){this.waitForConnection();return}let i=ot(e,t,this.form);this.stage="opening",this.error="";try{let o=await this.bridge.request("apply",i.payload);if(r!==this.generation)return;if(!at(o,e,t,this.form,i))throw new Error(c("unconfirmed"));this.stage="ready",M(this,"templates-toast",{text:c("created",{name:String(o.workflowName)})}),M(this,"templates-close",{created:!0})}catch(o){r===this.generation&&o.name!=="AbortError"&&await this.reportFailure(o,r,!0)}}prepare(e){if(this.busy)return;this.generation++,this.bridge.cancel();let t=this.form.recipeId;M(this,"templates-prepare",{destination:e,bundleId:et[t]||this.rules.recipe?.modelHubBundleId||"",recipeId:t})}nodes(){let e=this.generation;this.host.nodesReady().then(t=>{t&&e===this.generation&&this.isConnected&&this.refresh()}).catch(t=>{e===this.generation&&this.isConnected&&this.fail(t)})}pickStep(e){this.step=this.step===e?"":e,this.moving=!0,this.timers.push(setTimeout(()=>{this.moving=!1},520))}set(e,t){this.form[e]=t,this.changed()}chooseRecipe(e){if(this.busy||!this.catalog)return;let t=this.form.recipeId!==e;this.form.recipeId=e,t&&nt(this.catalog,this.form),st(this.catalog,this.form),this.changed()}pickLora(e){let t=this.host.chooseLora,r=this.rules,i=r.recipe,o=this.form;if(!t||!this.environmentId)return;let a=e!==void 0&&!!o.loras[e];t({environmentId:this.environmentId,files:r.names("loras"),single:a,model:{label:i?.name??"",files:[...i?.modelSelection&&o.modelName?[o.modelName]:[],...(i?.components??[]).filter(d=>d.kind==="model"&&d.name).map(d=>d.name)]},selected:()=>o.loras.filter((d,s)=>!a||s!==e).map(d=>d.name),onAdd:d=>{if(!(!this.isConnected||!this.rules.names("loras").includes(d?.name)||o.loras.some((s,f)=>(!a||f!==e)&&Mt(s.name)===Mt(d.name)))){if(a)o.loras[e].name=d.name;else{if(o.loras.length>=64)return;o.loras.push({name:d.name,sourceName:"",title:d.displayName||"",sub:[d.version,d.base].filter(Boolean).join(" · "),previewUrl:d.previewUrl||"",strengthModel:1,strengthClip:1,skip:!1})}this.changed()}}})}place(){let e=this.renderRoot.querySelector(".chain");if(!e)return;for(let a of e.querySelectorAll(".node"))a.dataset.step!==this.step&&(a.style.width="");let t=this.step&&e.querySelector(`.node[data-step="${this.step}"]`),r=this.step&&e.querySelector(`.tray[data-step="${this.step}"]`);if(!t||!r)return;r.offsetWidth&&(t.style.width=`${r.offsetWidth}px`);let i=Date.now()+700,o=()=>{!t.isConnected||!r.isConnected||(r.style.left=`${t.offsetLeft}px`,r.style.bottom=`${e.offsetHeight-t.offsetTop}px`,Date.now()<i&&requestAnimationFrame(o))};o()}choices(e,t,r,i){let o=e.map(([a,d])=>l`<button type="button" aria-pressed=${String(a===t)} ?disabled=${i} @click=${s=>{r(a),s.currentTarget.closest("details")?.removeAttribute("open")}}>${d}</button>`);return e.length<=5?l`<div class="chips">${o}</div>`:l`<details class="drop"><summary>${e.find(([a])=>a===t)?.[1]??"—"}</summary><div class="list">${o}</div></details>`}slide(e,t,r,i,o,a={}){let[d,s,f]=r,g=Math.max(s,Number.isFinite(t)?t:s),w=Number.isFinite(t)?Math.round((t-d)/(g-d)*1e3)/10:0;return l`<label class="field slide"><span>${e}</span><input type="number" min=${a.min??d} max=${a.max??s} step=${f} .value=${Number.isFinite(t)?String(t):""} ?disabled=${o}
        aria-invalid=${a.invalid??"false"} @input=${y=>i(ae(y))}>
      <input type="range" aria-hidden="true" tabindex="-1" min=${d} max=${g} step=${f} .value=${String(Number.isFinite(t)?t:d)} ?disabled=${o} style=${`--p:${w}%`} @input=${y=>i(ae(y))}></label>`}notices(){let e=this.form.draft;if(!e)return u;let t=ct(e),r=t.length?l`<ul>${t.map(i=>{let o=[i.field,i.name,i.value].filter(a=>a!==void 0&&a!=="");return l`<li>${c(pt.has(i.code)?"notice_"+i.code:"notice_other")}${o.length?`: ${o.join(" · ")}`:""}</li>`})}</ul>`:u;return l`<section class="note" aria-label=${c("source")}><strong>${c("source")}: ${e.source?.file||e.name}</strong><p>${c("metadataReviewHelp")}</p>
      ${t.length>3?l`<details><summary>${c("sourceNoticeCount",{count:t.length})}</summary>${r}</details>`:r}</section>`}connectionView(){if(this.stage!=="connection"&&this.stage!=="checkingConnection")return u;let e=this.stage==="checkingConnection",t=this.availability;return l`<section class="note" role="status"><strong>${c(e?"connectionChecking":t==="noEnvironment"?"connectionMissing":t==="unsupported"?"connectionUnsupported":t==="ready"||t==="checking"?"connectionWaiting":"connectionOffline")}</strong><p>${c(this.form.draft?"connectionMetadataHelp":"connectionHelp")}</p>
      ${e?u:l`<div class="recovery"><button type="button" class="round primary" @click=${()=>this.prepare("launcher")}>${c("launcher")}</button></div>`}</section>`}modelTray(e,t){let r=e.recipe,i=this.form,o=this.catalog,a=r?.available&&(!r.modelSelection||e.modelNames.includes(i.modelName)),d=r?l`<div class="summary"><span class="state">${c(r.available?r.modelSelection?a?"modelSelected":"catalogChooseModel":"ready":"missing")}</span></div>
      ${r.available?u:l`<p class="error">${c(r.reasonCode||"missingHelp")}</p><div class="recovery">${r.reasonCode==="unsupported_runtime"?l`<button type="button" class="round" ?disabled=${t} @click=${()=>this.prepare("updates")}>${c("openUpdates")}</button>`:["missing_files","catalog_unavailable"].includes(r.reasonCode??"")?l`<button type="button" class="round" ?disabled=${t} @click=${()=>this.prepare("models")}>${c("prepareModels")}</button>`:u}</div>`}
      ${r.modelSelection?l`<div class="models">
          <div class="field"><span>${c("model")}</span>${this.choices(e.modelNames.map(s=>[s,s]),i.modelName,s=>this.set("modelName",s),t)}
            ${i.draft?.modelName&&!i.modelName?l`<small class="error">${c("unmatchedModel",{name:i.draft.modelName})}</small>`:u}</div>
          <div class="field"><span>${c("vae")}</span>${this.choices([["",c("checkpointVae")],...e.vaeNames.map(s=>[s,s])],i.vaeReviewed?i.vaeName:"__unresolved__",s=>{i.vaeName=s,i.vaeReviewed=!0,this.changed()},t)}
            ${i.vaeReviewed?u:l`<small class="error">${c("unmatchedModel",{name:i.draft?.vaeName??""})}</small>`}</div></div>
        <p class="help">${c("checkpointHelp",{family:r.id==="sd15-checkpoint"?"SD 1.5":"SDXL"})}</p>`:l`<dl class="components">${r.components.map(s=>l`<div><dt>${["model","clip","vae"].includes(s.kind??"")?c(s.kind):s.label}</dt><dd title=${s.name}>${s.name||c("notFound")}</dd></div>`)}</dl>
        ${e.fixedMatches?u:l`<label class="check"><input type="checkbox" .checked=${i.fixedModelAccepted} ?disabled=${t} @change=${s=>this.set("fixedModelAccepted",s.target.checked)}>${c("useTemplateModel",{name:i.draft?.modelName||c("notFound")})}</label>`}`}`:u;return l`<section class="tray" data-step="model"><div class="recipes">${o.recipes.map(s=>l`<button type="button" class=${s.available!==!1?"ok":""} aria-pressed=${String(s.id===i.recipeId)} ?disabled=${t} @click=${()=>this.chooseRecipe(s.id)}><i></i>${s.name}</button>`)}</div>
      ${d}</section>`}loraTray(e,t){let r=this.form,i=e.names("loras"),o=!!this.host.chooseLora;return l`<section class="tray" data-step="lora">${r.loras.some(a=>a.sourceName)?l`<p class="help">${c("loraReviewHelp")}</p>`:u}
      ${r.loras.length?u:l`<p class="lora-empty">${c(i.length?"loraEmpty":"loraNone")}</p>`}
      ${r.loras.map((a,d)=>l`<div class="lora-row ${a.skip?"skipped":""}">
        ${a.title?l`<div class="lora-title" title=${a.name}>${a.previewUrl?l`<img src=${a.previewUrl} alt="" loading="lazy">`:l`<i></i>`}<b>${a.title}</b>${a.sub?l`<small>${a.sub}</small>`:u}</div>`:l`<div class="field swap"><span>${a.sourceName||c("lora")}</span><button type="button" title=${a.name||c("chooseLora")} ?disabled=${t||a.skip||!o} @click=${()=>this.pickLora(d)}>${a.name?Xt(a.name):c("chooseLora")}</button></div>`}
        ${this.slide(c("strengthModel"),a.strengthModel,[0,2,.05],s=>{a.strengthModel=s,a.strengthClip=s,this.changed()},t||a.skip,{min:"-20",max:"20"})}
        ${a.sourceName?l`<label class="skip"><input type="checkbox" .checked=${a.skip} ?disabled=${t} @change=${s=>{a.skip=s.target.checked,this.changed()}}>${c("skipLora")}</label>`:l`<button type="button" class="remove" title=${c("loraRemove")} aria-label=${c("loraRemove")} ?disabled=${t} @click=${()=>{r.loras.splice(d,1),this.changed()}}></button>`}</div>`)}
      ${i.length&&o?l`<button type="button" class="pick" ?disabled=${t} @click=${()=>this.pickLora()}>${c("loraAdd")}</button>`:u}</section>`}sizeTray(e,t){let r=this.form,i=r.recommended,o=i?.origin,a=o==="generation"&&i?.exact?"recordedResolution":o==="default"?"defaultResolution":"recommendedResolution",d=[...i?[["recommended",c(a),i.width,i.height]]:[],...Qe.map(([w,y])=>{let[T,$]=w.split("x").map(Number);return[w,c(y),T,$]})],s=r.draft?.sourceWidth&&r.draft?.sourceHeight?`${r.draft.sourceWidth} × ${r.draft.sourceHeight}`:"",f=!B(r.width)||!B(r.height),g=w=>l`<label class="field"><span @pointerdown=${y=>this.drag(y,w,t)}>${c(w)}</span>
      <input type="number" min="512" max="2048" step="64" .value=${Number.isFinite(r[w])?String(r[w]):""} aria-invalid=${String(!B(r[w]))} ?disabled=${t} @input=${y=>this.set(w,ae(y))}></label>`;return l`<section class="tray" data-step="size"><div class="shapes">${d.map(([w,y,T,$])=>l`<button type="button" title=${`${y} · ${T} × ${$}`} aria-label=${`${y} · ${T} × ${$}`} aria-pressed=${String(e.resolution===w)} ?disabled=${t}
        @click=${()=>{r.width=T,r.height=$,this.changed()}}><i style=${`width:${Math.round(T/11)}px;height:${Math.round($/11)}px`}></i></button>`)}</div>
      <div class="resolution">${g("width")}${g("height")}</div>
      ${s?l`<p class="help">${c("sourceResolution",{size:s})}${o==="generation"&&i?.exact?` · ${c("recordedSizeHelp",{size:`${i.width} × ${i.height}`})}`:o!=="default"?` · ${c("recommendedSizeHelp")}`:""}</p>`:u}
      <p class=${f?"help error":"help"}>${c("sizeHelp")}</p></section>`}drag(e,t,r){if(r)return;e.preventDefault();let i=e.clientX,o=Number(this.form[t])||1024,a=s=>{let f=Math.min(2048,Math.max(512,o+Math.round((s.clientX-i)/8)*64));f!==this.form[t]&&this.set(t,f)},d=()=>{removeEventListener("pointermove",a),removeEventListener("pointerup",d)};addEventListener("pointermove",a),addEventListener("pointerup",d)}promptTray(e,t){let r=this.form,i=e.recipe;return l`<div class="tray prompts" data-step="prompt"><label class="field"><span>${c("prompt")}</span><textarea rows="3" maxlength="262144" placeholder=${c("promptHint")} .value=${r.prompt} ?disabled=${t} @input=${o=>this.set("prompt",o.target.value)}></textarea></label>
      ${e.extended||r.draft?l`<label class="field"><span>${c("negativePrompt")}</span><textarea rows="3" maxlength="262144" .value=${r.negativePrompt} ?disabled=${t} @input=${o=>this.set("negativePrompt",o.target.value)}></textarea>
        ${i?.supportsNegativePrompt===!1?l`<small class=${r.negativePrompt?"error":"help"}>${c(r.negativePrompt?"negativeUnsupported":"negativeUnused")}</small>`:u}</label>`:u}</div>`}samplerTray(e,t){let r=this.form,i=r.settings,o=e.recipe?e.extended?l`<div class="generation">
        <label class="field seed"><span>${c("seed")}</span><input type="number" min=${fe.seed.min} max=${fe.seed.max} step="1" .value=${Number.isFinite(i.seed)?String(i.seed):""} ?disabled=${t} @input=${d=>{i.seed=ae(d),this.changed()}}>
          <button type="button" class="dice" title=${c("chainDice")} aria-label=${c("chainDice")} ?disabled=${t} @click=${()=>{i.seed=Math.floor(Math.random()*4294967296),this.changed()}}><i></i><i></i><i></i><i></i><i></i></button></label>
        ${this.slide(c("steps"),i.steps,[1,60,1],d=>{i.steps=d,this.changed()},t,{min:"1",max:"1000"})}
        ${this.slide(c("cfg"),i.cfg,[0,15,.1],d=>{i.cfg=d,this.changed()},t,{min:"0",max:"100"})}
        ${["sampler","scheduler"].map(d=>{let s=e.names(`${d}s`),f=String(i[d]??"");return l`<div class="field"><span>${c(d+"Label")}</span>${this.choices(s.map(g=>[g,g]),f,g=>{i[d]=g,this.changed()},t)}
          ${f&&!s.includes(f)?l`<small class="error">${c("unmatchedSetting",{value:f})}</small>`:u}</div>`})}</div>`:r.draft?l`<p class="error">${c("metadataUnavailable")}</p><button type="button" class="round" ?disabled=${t} @click=${()=>this.nodes()}>${c("nodes")}</button>`:u:u,a=l`<div class="options">${Ze.map(d=>{let s=e.supports(d),f=r.choices[d.field]&&s;return l`<div><label class="option ${s?"":"unavailable"}"><input type="checkbox" .checked=${f} ?disabled=${t||!s} @change=${g=>{r.choices[d.field]=g.target.checked,d.id!=="multiline"&&(r.settingsRequested=!0),d.id==="upscale"&&r.choices.useUpscale&&!this.rules.upscaleSize&&(r.upscale.target="4k"),this.changed()}}><span><strong>${c(d.id)}</strong></span></label>
        ${f&&d.id==="refiner"?l`<div class="process">${this.slide(c("polishStrength"),r.refiner.strength,[0,2,.05],g=>{r.refiner.strength=g,this.changed()},t,{invalid:String(!Number.isFinite(r.refiner.strength)||r.refiner.strength<0||r.refiner.strength>2)})}<p class="help">${c("polishStrengthHelp")}</p></div>`:u}
        ${f&&d.id==="upscale"?this.upscaleChoice(e,t):u}</div>`})}</div><p class="flow-help">${c("advancedFlowHelp")}</p>`;return l`<section class="tray" data-step="sampler">${o}${a}</section>`}upscaleChoice(e,t){let r=this.form,i=e.upscaleSize,o=["2k","4k"].map(a=>{let d=B(r.width)&&B(r.height)?Je(r.width,r.height,a):null;return l`<button type="button" aria-pressed=${String(r.upscale.target===a)} ?disabled=${t||!d} @click=${()=>{r.upscale.target=a,this.changed()}}>${d?`${a.toUpperCase()} · ${d.width} × ${d.height}`:c("upscaleNotLarger",{target:a.toUpperCase()})}</button>`});return l`<div class="process"><div class="field"><span>${c("upscaleTarget")}</span><div class="chips">${o}</div></div>
      <p class=${i?"help":"help error"}>${i?c("upscaleSizeHelp",{width:i.width,height:i.height,longEdge:i.longEdge}):c("upscaleInvalid")}</p></div>`}saveTray(e,t){let r=this.form,i=r.output,o=t||!e.configurable,a=i.format==="png",d=()=>{r.settingsRequested=!0,this.changed()};return l`<section class="tray" data-step="save"><div class="output">
        <div class="formats">${[["png","PNG"],["jpeg","JPG"],["webp","WebP"]].map(([s,f])=>l`<button type="button" aria-pressed=${String(i.format===s)} ?disabled=${o} @click=${()=>{i.format=s,d()}}>${f}</button>`)}</div>
        ${a?this.slide(c("pngCompression"),i.pngCompression,[0,9,1],s=>{i.pngCompression=s,d()},o,{invalid:String(!e.validOutput)}):this.slide(c("imageQuality"),i.quality,[1,100,1],s=>{i.quality=s,d()},o,{invalid:String(!e.validOutput)})}
        <label class="check"><input type="checkbox" .checked=${i.embedWorkflow} ?disabled=${o} @change=${s=>{i.embedWorkflow=s.target.checked,d()}}><span>${c("embedWorkflow")}</span></label>
        <p class="help">${c(a?"pngCompressionHelp":"qualityHelp")}</p>${i.format==="jpeg"&&i.embedWorkflow?l`<p class="help">${c("jpegWorkflowHelp")}</p>`:u}
        ${e.configurable?u:l`<div class="recovery"><span class="help">${c("settingsUnavailable")}</span><button type="button" class="round" ?disabled=${t} @click=${()=>this.nodes()}>${c("nodes")}</button></div>`}</div></section>`}chainValue(e,t){let r=this.form,i=dt(r.settings),o=r.prompt.trim(),a=r.loras.filter(d=>!d.skip).length;return e==="model"?t.recipe?.name||c("chooseRecipe"):e==="lora"?a?c("loraCount",{count:a}):c("loraOff"):e==="size"?r.width&&r.height?`${r.width} × ${r.height}`:"—":e==="prompt"?o?o.slice(0,16)+(o.length>16?"…":""):c("chainEmpty"):e==="sampler"?i?c("generationSummary",i):c("recipeDefaults"):{png:"PNG",jpeg:"JPG",webp:"WebP"}[r.output.format]??"—"}chain(e,t){let r={model:()=>this.modelTray(e,t),lora:()=>this.loraTray(e,t),size:()=>this.sizeTray(e,t),prompt:()=>this.promptTray(e,t),sampler:()=>this.samplerTray(e,t),save:()=>this.saveTray(e,t)};return l`<div class="chain">${Vt.map(i=>l`<button type="button" class="node" data-step=${i} aria-pressed=${String(this.step===i)} @click=${()=>this.pickStep(i)}><small>${c("chain_"+i)}</small><b>${this.chainValue(i,e)}</b></button>`)}
      ${this.step?r[this.step]():u}</div>`}render(){this.revision;let e=this.rules,t=this.busy,r=this.stage==="connection"||this.stage==="checkingConnection",i=this.stage==="ready"&&this.availability==="ready"&&ve(e,this.form);return l`<dialog aria-label=${c(this.form.draft?"metadataTitle":"title")} class=${[this.fresh?"fresh":"",this.moving?"moving":""].join(" ")}
        @cancel=${o=>{o.preventDefault(),this.step?this.step="":this.close()}}
        @click=${o=>{o.target===o.currentTarget&&(this.step?this.step="":this.close())}}>
      <button type="button" class="round close" ?disabled=${t} @click=${()=>this.close()}>${c("close")}</button>
      <div class="body">${this.notices()}${this.connectionView()}
        ${this.error?l`<div class="note"><p class="error" role="alert">${this.error}</p>${this.form.draft?l`<div class="recovery"><button type="button" class="round" @click=${()=>this.nodes()}>${c("nodes")}</button><button type="button" class="round" @click=${()=>this.prepare("launcher")}>${c("launcher")}</button></div>`:u}</div>`:u}
        ${this.stage==="checking"?l`<p class="note" role="status">${c("checking")}</p>`:u}
        ${this.catalog?this.chain(e,t):u}
        ${t?l`<p class="note" role="status">${c(this.stage==="preparing"?"connectionChecking":"opening")}</p>`:u}</div>
      <footer><button type="button" class="round again" title=${c(r?"connectionRetry":"refresh")} aria-label=${c(r?"connectionRetry":"refresh")} ?disabled=${t||this.stage==="checking"||this.stage==="checkingConnection"} @click=${()=>{this.refresh()}}>⟳</button>
        ${r?u:l`<button type="button" class="round create" ?disabled=${!i} @click=${()=>{this.create()}}>${c("create")}</button>`}</footer>
    </dialog>`}};customElements.define("awiw-comfy-templates",ze);var ne={starting:!1,note:"",error:"",usual:0},St=new Map,Ft=p=>new Promise(e=>{let t=p.subscribe(r=>{t(),e(r)});p.nudge()}),Nt=!1,Ie=p=>l`<span class="icon" aria-hidden="true" style=${`--icon:url(/public/icons/${p}.svg)`}></span>`,Yt=l`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>`,Z=class extends H{static properties={context:{attribute:!1},connection:{state:!0},frame:{state:!0},reloading:{state:!0},start:{state:!0},presetName:{state:!0},pack:{state:!0},folded:{state:!0},report:{state:!0},now:{state:!0},packOpen:{state:!0},open:{state:!0},form:{state:!0},importing:{state:!0},lora:{state:!0},choosing:{state:!0},checked:{state:!0}};static styles=[P,Ct];stops=[];startStops=[];began=0;peeked=!1;presetWatched=!1;execution=Et(e=>{this.report=e},V("awiw-comfy-execution"));clockTimer;constructor(){super(),this.connection="checking",this.frame=null,this.reloading=null,this.start=ne,this.presetName=null,this.pack=null,this.folded=Nt,this.report={snapshot:null,frozenAt:null},this.now=Date.now(),this.packOpen=!1,this.open="",this.form=null,this.importing=null,this.lora=null,this.choosing=!1,this.checked=null}get environmentId(){return this.context.environment.id}connectedCallback(){super.connectedCallback();let e=this.context.environment;this.frame=F.frameOf(e.id),this.frame&&F.showOnly(e.id),this.packOpen=this.context.nodeTools,this.checked=St.get(e.id)??null,this.takeWaiting(),this.stops.push(F.followReloads((i,o,a)=>this.reloaded(i,o,a))),this.frame&&this.bindFrame(),this.stops.push(he(e.id).subscribe(({data:i})=>{this.pack=i}));let t="";try{if(e.hasToken)throw new Error("unsupported");t=Ae(e.url??"",location.href)}catch{this.connection="unsupported";return}this.stops.push(K(e.id).subscribe(i=>this.connected(i,t)));let r=()=>{document.hidden||K(e.id).nudge()};document.addEventListener("visibilitychange",r),this.stops.push(()=>document.removeEventListener("visibilitychange",r))}disconnectedCallback(){for(let e of this.stops)e();this.stops=[],this.stopStart(),this.execution.stop(),clearInterval(this.clockTimer),this.clockTimer=void 0,super.disconnectedCallback()}takeWaiting(){let e=ut(),t=W.get();e.workflow&&(this.importing=e.workflow),e.lora&&(this.lora=e.lora),t&&(W.set(null),(!t.environmentId||t.environmentId===this.environmentId)&&this.showTemplates(t.form)),e.form&&this.showTemplates(e.form)}showTemplates(e){this.form=e,this.open="templates"}async availability(){if(this.connection==="unsupported")return"unsupported";let e=await Ft(K(this.environmentId));return e.row?.connection==="connected"&&!e.error?"ready":"offline"}async nodesReady(){let e=await Ft(he(this.environmentId));return ft(e.data)?!0:(this.isConnected&&(this.packOpen=!0),!1)}templatesHost={check:()=>this.availability(),nodesReady:()=>this.nodesReady(),chooseLora:e=>this.context.chooseLora?.(e)};async newWorkflow(){let e=this.environmentId,t=await this.availability();!this.isConnected||e!==this.environmentId||t==="ready"&&!await this.nodesReady()||this.isConnected&&this.showTemplates(ge())}prepare(e){let t=this.form;W.set({name:t.draft?.source?.file||t.draft?.name||"",...e.destination==="launcher"?{}:{destination:e.destination},environmentId:this.environmentId,form:t}),this.open="",this.form=null,this.context.navigate("comfy",e.destination==="models"?Me({environmentId:this.environmentId,bundleId:e.bundleId,returnTo:"comfy/workspace"}):e.destination)}async fromPicture(){let e={useThis:m("pictureUse"),assetsDescription:m("pictureHelp")};await this.context.chooseAsset({mediaType:"image",workflowFilter:"present",words:t=>e[t],use:t=>this.usePicture(t)})}async usePicture(e){let t=this.environmentId;if(!e?.assetId||this.choosing)return!1;this.choosing=!0;try{let r=await Fe(e.assetId).catch(()=>null);if(!r||!this.isConnected||t!==this.environmentId)return!1;let i=Ke(r);if(i&&"workflow"in i){if(ht())return this.context.toast(L("busy")),!1;let o=Xe(i.workflow,L("untitled"));return o?(this.importing=o,!0):(this.context.toast(L("invalid"),{kind:"error"}),!1)}if(i){let o=tt(Ne(r));return o?(W.set(null),this.showTemplates(ge(o)),!0):(this.context.toast(c("invalidMetadata"),{kind:"error"}),!1)}return this.context.toast(m("pictureNoInfo")),null}finally{this.choosing=!1}}connected(e,t){if(!(!e.row&&!e.error)){if(e.row&&!e.error&&this.context.connectionChecked(e.row),e.row?.connection==="connected"&&!e.error){this.connection="ready",this.stopStart(),this.frame=F.open(this.environmentId,t,m("title")),this.bindFrame();return}this.connection=this.frame?"stale":"offline",this.frame||(this.readPreset(),this.peeked||(this.peeked=!0,this.peekStarting()))}}bindFrame(){F.watchReloadsOf(this.frame),this.reloading=F.reloadState(this.frame)?.phase??null,this.execution.setFrame(this.reloading==="loading"?null:this.frame)}reloaded(e,t,r){e===this.frame&&(this.reloading=t?.phase??null,t?.phase!=="loading"&&this.execution.setFrame(e),(r?.phase==="loading"||r&&t===null)&&this.context.toast(m(t?.phase==="failed"?"reloadFailed":t?.phase==="unconfirmed"?"reloadUnconfirmed":"reloaded")))}readPreset(){this.presetWatched||(this.presetWatched=!0,this.stops.push(ce(this.environmentId).subscribe(({options:e})=>{e&&(this.presetName=String(e.presets.find(t=>t.id===e.selectedPresetId)?.name??""))})))}launchOptions(){let e=ce(this.environmentId),t=e.get().options;return t?Promise.resolve(t):new Promise((r,i)=>{let o=e.subscribe(({options:a,error:d})=>{a?(o(),r(a)):d&&(o(),i(new Error(d.message)))});e.nudge()})}peekStarting(){let e=pe(this.environmentId),t=i=>{let o=i.runtime.state;(o==="starting"||o==="starting-slow")&&!this.start.starting&&!this.frame&&this.watchStart(Date.parse(i.runtime.startedAt??"")||Date.now())};if(e.get().loaded){t(e.get());return}let r=e.subscribe(i=>{i.loaded&&(r(),t(i))});this.stops.push(r)}async startHere(){if(this.start.starting)return;let e=this.environmentId;this.start={...ne,starting:!0};try{let t=await this.launchOptions();if(!this.isConnected||e!==this.environmentId)return;await He(e,{config:t.config,presetId:t.selectedPresetId}),this.isConnected&&this.start.starting&&this.watchStart(Date.now())}catch(t){this.isConnected&&(this.start={...ne,error:t.message||m("offFailed")})}}watchStart(e){this.stopStart(),this.began=e,this.start={...this.start,starting:!0,error:""};let t=pe(this.environmentId),r=()=>{let o=t.get(),a=Math.round((Date.now()-this.began)/1e3),d=Ue(o.logs.entries),s=je(o.history)||this.start.usual,f=m("offSeconds",{seconds:a})+(d?" · "+d:""),g=o.loaded?De(o.runtime.state,a):"wait";if(g==="failed"||g==="slow"){this.stopStart(),this.start={...ne,usual:s,error:m(g==="failed"?"offFailed":"offSlow")};return}g==="check"&&K(this.environmentId).nudge(),this.start={starting:!0,note:f,error:"",usual:s}},i=setInterval(r,1e3);this.startStops=[t.subscribe(()=>{}),()=>clearInterval(i)],r()}stopStart(){for(let e of this.startStops)e();this.startStops=[],this.start.starting&&(this.start={...this.start,starting:!1})}willUpdate(e){if(!e.has("report"))return;let t=this.report.snapshot?.status==="running";t&&!this.clockTimer&&(this.clockTimer=setInterval(()=>{this.now=Date.now()},1e3)),!t&&this.clockTimer&&(clearInterval(this.clockTimer),this.clockTimer=void 0),this.now=Date.now()}async askReload(){let e=this.frame;if(!e||this.reloading==="loading")return;await this.renderRoot.querySelector("awiw-question").ask()&&e===this.frame&&this.isConnected&&F.reloadState(e)?.phase!=="loading"&&(F.reload(e),this.bindFrame())}packHost={toast:e=>this.context.toast(e),navigate:(e,t)=>{t==="workspace"?this.askReload():this.context.navigate(e,t)}};fold(){Nt=this.folded=!this.folded}get readyFrame(){return this.reloading==="loading"?null:this.frame}lastCheck(){let e=Ve(this.checked);return l`<section><h3>${m("lastCheck")}</h3>${e?l`<span class="verdict" data-valid=${String(e.valid)}>${m(e.valid?"checkValid":"checkInvalid")}</span>
      <p>${m("checkCounts",{nodes:e.nodes,errors:e.errors,warnings:e.warnings})}</p>${e.lines.map(t=>l`<p class="diagnostic">${t}</p>`)}`:l`<p class="muted">${m("noCheck")}</p>`}<small>${m("checkScope")}</small></section>`}window(){let e=()=>{this.open=""};return this.open==="guide"?mt(e):this.open==="check"?l`<awiw-comfy-check environment-id=${this.environmentId} @check-close=${e}
      @check-result=${t=>{let r=structuredClone(t.detail.report);St.set(t.detail.environmentId,r),t.detail.environmentId===this.environmentId&&(this.checked=r)}}></awiw-comfy-check>`:this.open==="templates"&&this.form?l`<awiw-comfy-templates environment-id=${this.environmentId} .frame=${this.readyFrame} .form=${this.form} .host=${this.templatesHost}
      @templates-close=${()=>{this.open="",this.form=null}} @templates-toast=${t=>this.context.toast(t.detail.text)}
      @templates-prepare=${t=>this.prepare(t.detail)}></awiw-comfy-templates>`:u}offScene(){let e=We(this.connection,this.start),t=e.note==="start-note"?this.start.note:e.note==="start-error"?this.start.error:e.note?m(e.note):"",r=this.presetName===null?"":m(qe(this.presetName,this.start.starting),{name:this.presetName});return l`<section class="off" data-state=${e.state}>${Lt}<div class="words">
      <h2>${m(e.title)}</h2>
      <p class="body">${m(e.body,{seconds:this.start.usual})}</p>
      <p class="note" role="status">${t}</p>
      <div class="ways">${this.start.starting?u:l`<button type="button" class="start" @click=${()=>{this.startHere()}}>${m("offGo")}</button>`}
        <button type="button" class="launcher" @click=${()=>this.context.navigate("comfy","launcher")}>${m("offLauncher")}</button></div>
      <p class="with">${r}</p></div></section>`}runRails(){let e=this.report.snapshot,t=e?.node??null,r=e?.status??"waiting",i=(w,y,T)=>{let $=y!=null;return l`<div class="rail" role="progressbar" aria-label=${w} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${$?y:u}
        aria-valuetext=${$?C("percent",{value:me(y)}):C("unknownProgress")} data-indeterminate=${String(!$)} title=${T}><span style=${$?`width:${y}%`:u}></span></div>`},o=e?.total!==null&&e?.total!==void 0?C("nodeCount",{completed:e.completed,total:e.total}):e?.completed?C("completedNodes",{count:e.completed}):"",a=t&&t.value!==null&&t.max!==null?`${t.value} / ${t.max}`:"",d=w=>w!=null?C("percent",{value:me(w)}):C("unknownProgress"),s=`${C("elapsed")}: ${ue(e,this.now,this.report.frozenAt)||"—"}`,f=[C("workflow"),C(r),o,d(e?.percent)].filter(Boolean).join(" · "),g=[t?.label||C(r==="running"?"waitingNode":"currentNode"),a,d(t?.percent)].filter(Boolean).join(" · ");return l`<section class="run" data-state=${r} aria-label=${C("title")} ?hidden=${r!=="running"} title=${[f,g,s].join(`
`)}>
      ${i(C("workflow"),e?.percent,`${f} · ${s}`)}${i(C("currentNode"),t?.percent,g)}</section>`}dock(){let e=this.context.environment,t=Oe(this.connection,this.reloading),r=Pe(this.pack),i=this.connection==="unsupported"&&!this.reloading?m("unsupported"):m(t.key),o=ue(this.report.snapshot,this.now,this.report.frozenAt),a=this.report.snapshot?.status??"waiting",d=o?`${C("elapsed")}: ${o} · ${C(a)}`:"",s=this.pack??{},f=g=>typeof s[g]=="string"&&s[g]?String(s[g]):"";return l`<aside class="dock" aria-label=${m("workflowTools")} data-folded=${String(this.folded)} data-lamp=${t.state==="ready"?"on":"off"}>
      <button type="button" class="env" title=${m("launcher")} @click=${()=>this.folded?this.fold():this.context.navigate("comfy","launcher")}><span>${e.name}</span></button>
      <span class="toolbar">
        <button type="button" class="nodes" data-node-state=${r.state} title=${m(r.label)} aria-label=${m(r.label)} @click=${()=>{this.packOpen=!0}}>${m(r.label)}</button>
        <span class="status" role="status" data-state=${t.state} title=${i} aria-label=${i}>${i}</span>
        ${o?l`<span class="timer" role="timer" aria-live="off" data-state=${a} title=${d} aria-label=${d}>${Yt}<span>${o}</span></span>`:u}
        <span class="actions" role="group" aria-label=${m("canvasTools")}>
          <button type="button" class="reload" title=${m("reload")} aria-label=${m("reload")} ?hidden=${!this.frame} ?disabled=${this.reloading==="loading"} @click=${()=>{this.askReload()}}>${Ie("rotate-ccw")}</button>
          <button type="button" class="full" title=${m("fullscreen")} aria-label=${m("fullscreen")} ?hidden=${!this.frame} @click=${()=>F.fullscreen()?.catch(g=>this.context.toast(g.message))}>${Ie("square")}</button>
        </span>
        <awiw-comfy-import .payload=${this.importing} .frame=${this.readyFrame} connection=${this.connection} @import-done=${()=>{this.importing=null}}
          @import-toast=${g=>this.context.toast(g.detail.text)} @import-nodes=${()=>{this.packOpen=!0}}></awiw-comfy-import>
        <awiw-comfy-lora .asset=${this.lora} .frame=${this.readyFrame} environment-id=${this.environmentId} environment-name=${e.name} @lora-done=${()=>{this.lora=null}}></awiw-comfy-lora>
      </span>
      <nav>
        <button type="button" class="go" @click=${()=>{this.newWorkflow()}}>${m("dockNew")}</button>
        <button type="button" class="image" ?disabled=${this.choosing} @click=${()=>{this.fromPicture()}}>${m("dockFromImage")}</button>
        <button type="button" class="check" @click=${()=>{this.open="check"}}>${m("dockCheck")}</button>
        <button type="button" class="guide" @click=${()=>{this.open="guide"}}>${m("dockGuide")}</button>
      </nav>
      <details class="more-wrap"><summary class="more" title=${m("dockMore")} aria-label=${m("dockMore")}><span aria-hidden="true">⋯</span></summary>
        <div class="more-body">
          ${this.lastCheck()}
          <section><h3>${m("nodes")}</h3><dl><div><dt>${m("installedVersion")}</dt><dd>${f("installedVersion")||"—"}</dd></div><div><dt>${m("bundledVersion")}</dt><dd>${f("bundleVersion")||"—"}</dd></div></dl>
            ${f("reason")?l`<p>${f("reason")}</p>`:u}<button type="button" class="pill" @click=${()=>{this.packOpen=!0}}>${m("reviewNodes")}</button></section>
          <section><h3>${m("environmentExecutions")}</h3>${this.runRails()}</section>
        </div></details>
      <button type="button" class="fold" aria-expanded=${String(!this.folded)} title=${m(this.folded?"expandTools":"collapseTools")} aria-label=${m(this.folded?"expandTools":"collapseTools")} @click=${()=>this.fold()}>${Ie("chevron-down")}</button>
    </aside>`}render(){return l`${this.frame?u:this.offScene()}
      <awiw-question class="reload-question" text=${`${m("reloadConfirm")} ${m("reloadConfirmNative")}`} yes-label=${m("reload")} no-label=${m("cancelReload")}></awiw-question>
      ${this.dock()}
      ${this.window()}
      ${this.packOpen?gt(this.environmentId,this.packHost,()=>{this.packOpen=!1}):u}`}};customElements.define("awiw-comfy-workspace",Z);var ee=null,Le=null;function fi(p,e){Gt();let t=e.environment();if(!t)return;let r=F.take(e.placeCanvas);Le=e,e.pageClass("comfy-native-page",!0),ee=new Z,ee.context={environment:t,toast:e.toast,navigate:e.navigate,chooseAsset:e.chooseAsset,chooseLora:e.chooseLora,connectionChecked:e.connectionChecked,nodeTools:e.nodeTools},r.append(ee)}function Gt(){ee?.remove(),ee=null,F.hide(),Le?.pageClass("comfy-native-page",!1),Le=null}function gi(p){F.forget(p),W.get()?.environmentId===p&&W.set(null)}export{gi as forget,fi as mount,Gt as unmount};
