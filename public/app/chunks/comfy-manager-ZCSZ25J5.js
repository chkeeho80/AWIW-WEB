import{a as se,d as le}from"./chunk-ENY7R5P6.js";import"./chunk-OT3GLARE.js";import{a as re,c as Qe}from"./chunk-HFG2UMLY.js";import"./chunk-TWS3ZDZ5.js";import{a as j}from"./chunk-PBMMDD2N.js";import"./chunk-ZUZV5KDR.js";import{a as ie}from"./chunk-3D4TNQSZ.js";import{a as J,b as O,c as te,d as oe,e as ae,g as ne}from"./chunk-U3NBVQH5.js";import{a as E,e as k,f as Ze,i as _}from"./chunk-O57KXFUW.js";import"./chunk-CM2AUCRV.js";import{a as y,b as r,e as c,h as z,i as R,k as w}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var F=(t,e)=>`/api/comfy/environments/${encodeURIComponent(t)}/${e}`,$=ne(t=>ae({initial:te(),read:oe(F(t,"management?includeCompletedOutput=0")),delay:()=>null})),N=ne(t=>ae({initial:te(),read:oe(F(t,"jobs?includeCompletedOutput=0")),delay:()=>3e3,pauseWhenHidden:!0})),G=ne(t=>ae({initial:te(),read:oe(F(t,"recovery-backups")),delay:({data:e})=>e?.measuring||e?.removing?2500:null})),A=(t,e,o,a)=>_(F(t,e),{body:o,signal:a});async function et(t){let e=await A(t,"update-check",{});return $(t).nudge(),e}var ce=(t,e)=>A(t,"review",e);async function de(t,e,o=!1){let a=await A(t,"apply",{planId:e,...o?{stopRuntime:!0}:{}});return N(t).nudge(),a}async function pe(t,e){let o=await A(t,"cancel-job",{jobId:e});return N(t).nudge(),o}var tt=(t,e,o)=>A(t,"registry",{query:e},o),ot=(t,e,o)=>_(F(t,`registry/${encodeURIComponent(e)}/versions`),{signal:o}),Re=(t,e,o,a)=>_(F(t,`registry/${encodeURIComponent(e)}/versions/${encodeURIComponent(o)}`),{signal:a}),at=(t,e,o)=>_(F(t,`nodes/${encodeURIComponent(e)}/changes`),{signal:o});async function nt(t,e){let o=await A(t,"recovery-backups/prune",{ids:e});return G(t).nudge(),o}async function it(t,e){let o=await A(t,"recovery-backups/purge-node",{jobId:e});return G(t).nudge(),$(t).nudge(),o}var Lt=new Set(["core-update","nodes-update","git-update"]),Ht=new Set(["node-registry-install","node-git-install","node-local-install","node-enable","node-disable","node-remove","node-restore","node-dependencies"]);function S(t){return Lt.has(t?.kind??"")?"updates":Ht.has(t?.kind??"")?"custom-nodes":t?.kind==="launch"||t?.kind==="install"?"launcher":t?.kind==="console"||t?.kind==="diagnostic"?"console":null}var f=t=>t.status==="running"||t.status==="queued";function Se(t){let e=Array.isArray(t.changes)?t.changes:[],o=t.trackedChanges||e.filter(l=>!l.startsWith("?? ")),a=t.untrackedChanges||e.filter(l=>l.startsWith("?? ")),i=t.trackedDirty===!0||o.length>0,s=typeof t.trackedDirty=="boolean"||Array.isArray(t.trackedChanges),d=!!(t.dirty&&!i&&!s&&(!e.length||t.changesTruncated));return{tracked:o,untracked:a,modified:i,unclassified:d}}var Ue=["all","enabled","disabled","reviewStatus"],Dt=t=>{let e=Se(t);return e.modified||e.unclassified||!!(t.linked||t.conflict)};function Ce(t,e="",o="all"){let a=e.trim().toLowerCase();return t.filter(i=>(o==="all"||o==="enabled"&&!i.disabled||o==="disabled"&&i.disabled||o==="reviewStatus"&&Dt(i))&&[i.name,i.remote,i.id,i.path].some(s=>String(s||"").toLowerCase().includes(a)))}var lt=t=>Object.fromEntries(Ue.map(e=>[e,Ce(t,"",e).length]));function he(t){let e=String(t||"").trim();return e?/^(https?:|ssh:|git@|github\.com\/)/i.test(e)?"git":/^[a-z]:[\\/]|^[\\/~]/i.test(e)?"local":"name":""}function ct(t,e,o){let a=he(e),i=Ce(t,a==="name"?e:"",o);return i.length||a!=="name"?i:Ce(t,"",o)}var Ie=t=>t?.sourceKind==="registry"?"registry":t?.sourceKind==="git"||t?.git?"git":"local",dt=t=>t.sourceKind==="registry"?{text:"Registry"}:t.linked?{key:"nodeLinkedFolder"}:t.git||t.sourceKind==="git"?{text:"Git"}:{key:"local"};function ge(t){try{let e=new URL(t?.remote??"");return e.host+e.pathname.replace(/\.git$/,"")}catch{return t?.remote||t?.path||""}}function Ne(t){try{let e=new URL(t??"");return["http:","https:"].includes(e.protocol)&&!e.username&&!e.password?e.href:""}catch{return""}}var me=t=>/^anythingwhatiwant$/i.test(String(t.name||t.id||"")),Pe=t=>Array.isArray(t.includedNodes)?t.includedNodes:Array.isArray(t.nodeTypes)?t.nodeTypes:null,Me=t=>typeof t=="string"?t:t.display_name||t.name||t.comfy_node_name||t.id||"";function W(t,e){let o=/^[a-f0-9]{7,64}$/i.test(e||"")?String(e):"";return{version:t||"",hash:o,short:o.slice(0,8)}}function Fe(t){let e=Se(t),o=[];return t.conflict&&o.push({label:"nodeNameConflict",help:"conflict",warning:!0}),t.linked&&o.push({label:"nodeLinkedFolder",help:"linked",warning:!1}),e.modified?o.push({label:"nodeModifiedFiles",help:"nodeModifiedHelp",warning:!0}):e.unclassified?o.push({label:"nodeFileReview",help:"nodeFileReviewHelp",warning:!0}):e.untracked.length&&o.push({label:"nodeAdditionalFiles",help:"nodeAdditionalHelp",warning:!1}),o}function pt(t){let e=Se(t),o=!!(t.git&&!t.branch),a=e.modified?"nodeModifiedHelp":e.unclassified?"nodeFileReviewHelp":e.untracked.length?"nodeAdditionalHelp":"";return{help:a,detached:o,warning:e.modified||e.unclassified||o,show:!!a||o,files:e}}function ut(t,e,o,a=1){let d=(t-e)/a+o*40+20,l=Math.exp(-(d*d)/14112);return{transform:`translateY(${(.95*84*1.2533*Math.tanh(1.2*d/(84*1.4142))).toFixed(1)}px) scale(${(1+.95*l).toFixed(3)})`,opacity:(.38+.62*Math.exp(-(d*d)/(2*260*260))).toFixed(2),z:String(Math.round(l*10))}}function Ae(t,e){let o=Math.sin(t*12.9898+e*78.233)*43758.5453;return o-Math.floor(o)}function ht(t,e){if(e!=="git")return String(t||"").trim().replace(/[\\/]+$/,"").split(/[\\/]/).at(-1)||"";try{let o=new URL(t.trim());if(o.protocol!=="https:"||o.username||o.password||o.search||o.hash||!["github.com","gitlab.com","codeberg.org"].includes(o.hostname))return"";let a=o.pathname.replace(/\/+$/,"").slice(1).split("/").map(decodeURIComponent);return a.length<2||o.hostname!=="gitlab.com"&&a.length!==2||a.includes("-")||a.some(i=>!i||i==="."||i===".."||/[\\/\u0000-\u001f]/.test(i))?"":a.at(-1).replace(/\.git$/i,"")}catch{return""}}function gt(t){return typeof t=="string"&&t.length>0&&t.length<=180&&/^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_. -]*$/u.test(t)&&!/^[. ]|[. ]$|[\\/:*?"<>|\u0000-\u001f]/.test(t)&&!t.includes("..")&&!/\.disabled$/i.test(t)&&!/^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(t)}function Et(t,e){let o=ht(t,e);return gt(o)?o:""}function Te({root:t="",customNodesPath:e="",source:o="",kind:a="git",name:i="",nodes:s=[]}={}){let d=/^[a-z]:[\\/]|^\\/i.test(e||t)?"\\":"/",l=(I,D)=>I.replace(/[\\/]+$/,"")+d+D,p=e||(t?l(t,"custom_nodes"):""),u=Et(o,a),m=i.trim()||u,v=gt(m),h=p&&v?l(p,m):"",b=I=>I.replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase(),H=b(p)+"/",ze=!!(h&&s.some(I=>{let D=b(I.path||l(p,I.id||""));return D.startsWith(H)?D.slice(H.length).replace(/^\.disabled\//,"").replace(/\.disabled$/,"")===m.toLowerCase():!1}));return{base:p,inferred:u,name:m,path:h,valid:!!(p&&o.trim()&&v&&ht(o,a)),collision:ze}}var mt=(t,e)=>t==="git"&&/^github\.com\//i.test(e)?"https://"+e:e,Ot={canReview:!0,canApply:!0,blocker:null},fe=(...t)=>t.find(Boolean)??Ot,x=t=>t.canReview!==!1,q=t=>t.canApply!==!1&&!t.blocker,K=(t,e)=>t.canStopForUpdate===!0&&S(e)==="updates"&&!q(t),rt={runtime_transition:"runtimeMoving",runtime_changed:"runtimeChanged",update_readiness_unavailable:"runtimeUnchecked"};function ve(t,e,o,a=!1){let i=t.blocker;if(!i&&t.canApply!==!1)return a?{ready:!0,message:"",messageKey:"readyToApply",go:""}:null;let s=i?.kind,d=t.canStopForUpdate===!0&&(S(e)==="updates"||!e&&o==="updates"),l=i?.code==="generation_busy"?"generationBeforeUpdate":K(t,e)?"stopAndUpdateHelp":d?"runtimeCanStopForUpdate":t.runtime?.owned===!1?"externalRuntimeBeforeUpdate":rt[i?.code??""]?rt[i?.code??""]:i?.code&&i.code!=="runtime_running"&&i.message?"":"runtimePrerequisite",p=l?"":i?.message??"",[u,m]=i?.code==="generation_busy"?["generationBeforeUpdate",""]:s==="runtime"?[l,p]:s==="console"?["consolePrerequisite",""]:s==="management"?["managementPrerequisite",""]:i?.message?["",i.message]:["applyUnavailable",""];return{ready:!1,message:m,messageKey:u,go:s==="runtime"&&!d?"launcher":s==="console"?"console":""}}var Gt=t=>t?.kind||(String(t?.description||"").match(/^(node-[a-z-]+):/)||[])[1]||"",Wt={"node-disable":"rvDisable","node-enable":"rvEnable","node-remove":"rvRemove","node-restore":"rvRestore","node-dependencies":"rvDeps"};function Be(t){let e=Wt[Gt(t)];return!t||!e?null:{key:e,name:t.name||t.nodeName||String(t.description||"").replace(/^[a-z-]+:\s*/i,"")}}var qt=new Set(["This changes the package folder name. Restart ComfyUI to reload its node catalog.","The package is moved to a recoverable backup folder. Models and Python packages are preserved."]),ft=t=>(t.warnings||[]).filter(e=>!(Be(t)&&qt.has(String(e)))),vt=t=>[...t.dependencyFiles||[],...(t.targets||[]).flatMap(e=>(e.dependencyFiles||[]).map(o=>({...o,path:`${e.name}/${o.path}`})))];function be(t){let e=p=>/^v?\d+\.\d+(?:\.|$)/.test(p||"")?p:null,o=t.installedVersion??e(t.installed),a=t.latestVersion??e(t.latest),i=t.installedRevision||t.localHead||t.head||(o?null:t.installed),s=t.latestRevision||t.commit||(a?null:t.latest),d=W(o,i),l=W(a,s);return{installed:d,latest:l,moves:!!(a||s)&&(a!==o||s!==i)}}var Y=t=>t?.availability||t?.state||"unknown",P=t=>!!t&&Y(t)==="available"&&(t.canReview??t.state==="available"),T=t=>t.state==="excluded"?"excluded":t.state==="failed"?"failed":Y(t),Vt={not_git:"reasonLocalSource",git_metadata_invalid:"reasonCheckoutIncomplete",git_unavailable:"reasonGitUnavailable",git_inspection_failed:"reasonCheckoutUnchecked",linked_directory:"nodeLinkedFolder",detached_head:"reasonDetachedShort",not_tracking_origin:"reasonTrackingShort",non_official_core:"reasonUnofficialShort",diverged:"reasonDivergedShort",version_unknown:"reasonVersionUnknownShort",check_failed:"reasonCheckFailedShort",local_changes:"nodeModifiedFiles"},_t={not_git:"reasonNotGit",git_metadata_invalid:"reasonGitMetadata",git_unavailable:"reasonGitUnavailable",git_inspection_failed:"reasonGitInspection",linked_directory:"reasonLinked",detached_head:"reasonDetached",not_tracking_origin:"reasonUpstream",non_official_core:"reasonUnofficial",diverged:"reasonDiverged",version_unknown:"reasonUnknown",check_failed:"reasonCheckFailed"},Jt={metadata:"gitStepMetadata","repository-root":"gitStepRoot",head:"gitStepHead",branch:"gitStepBranch","source-changes":"gitStepChanges",origin:"gitStepOrigin"};function ye(t,e=!1){if(!t)return[];let o=P(t)&&!!t.untrackedChanges?.length&&!t.trackedChanges?.length;if(e){if(o)return[{key:"reasonAdditionalPreserved"}];let p=Vt[t.reasonCode??""];return p?[{key:p}]:t.remoteCheck?.status==="failed"?[{key:"reasonCheckFailedShort"}]:t.message?[{key:"reasonDetails"}]:[]}let a=t.reasonCode!=="check_failed"&&t.remoteCheck?.status==="failed"?[{key:"reasonRemoteCheckFailed"},...t.remoteCheck.message?[{text:String(t.remoteCheck.message).slice(0,800)}]:[]]:[];if(t.reasonCode==="local_changes")return[{key:t.trackedChanges?.length?"trackedBlocker":"localFilesBlocker"},...a];if(o)return[{key:"untrackedPreserved"}];let i=_t[t.reasonCode??""],s=t.gitInspection?.state==="verified"||t.reasonCode==="not_git"?"":t.gitInspection?.detail||"",d=Jt[t.gitInspection?.operation??""];if(!i)return[...t.message?[{text:t.message}]:[],...a];let l=s?[...d?[{key:d}]:[],{text:String(s).slice(0,800)}]:t.reasonCode==="check_failed"&&t.message?[{text:t.message}]:[];return[{key:i},...l,...a]}var ue=t=>({tracked:(t?.trackedChanges??[]).map(e=>typeof e=="string"?e:e?.path||e?.name||JSON.stringify(e)),untracked:(t?.untrackedChanges??[]).map(e=>typeof e=="string"?e:e?.path||e?.name||JSON.stringify(e))});function Le(t){let e=t.check??null,o=e?.rows??[],a=o.find(h=>h.id==="core"),i=e?o.filter(h=>h.id!=="core"):(t.nodes??[]).map(h=>({...h,installed:h.version||h.head?.slice(0,12),installedVersion:h.version||null,installedRevision:h.head||null,state:"unknown"})),s=i.filter(h=>!["excluded","failed"].includes(T(h))).sort((h,b)=>Number(P(b))-Number(P(h))),d=i.filter(h=>["excluded","failed"].includes(T(h))),l=h=>P(h)||ye(h).length>0||ue(h).tracked.length+ue(h).untracked.length>0,p=s.length>6,u=p?s.filter(l):s,m=p?s.filter(h=>!l(h)):[],v=i.filter(P);return{check:e,core:a,all:i,loud:u,calm:m,omitted:d,available:v,coreMoves:P(a),installedCore:a?.installed||t.core?.version||t.core?.head?.slice(0,12)||"—",latestCore:a?.latest||"—",current:i.filter(h=>T(h)==="current").length}}function bt(t=[],e="Frontend"){let o=a=>t.find(i=>a.test(i.name??""))?.version;return[["Python",o(/^python$/i)],["PyTorch",o(/^torch$/i)],[e,o(/^comfyui_frontend_package$/i)],["Attention",o(/sageattention/i)]].filter(([,a])=>a).map(([a,i])=>({name:a,version:i}))}var C=(t,e)=>{let o=Math.sin(t*12.9898+e*78.233)*43758.5453;return o-Math.floor(o)};function He(t){let e=[];if(!t.length){for(let l=0;l<32;l++){let p=5.5+C(l,6)*7;e.push({id:"",up:!1,off:!1,own:!0,f:(l/32).toFixed(4),t:(8+Math.pow(C(l,3),1.3)*40).toFixed(1),d:p.toFixed(2),dl:(-C(l,7)*p).toFixed(2)})}return e}let o=Math.max(1,Math.min(6,Math.round(32/t.length))),a=o>1?.7:0,i=Math.max(t.length*o+Math.max(t.length-1,0)*a,11.5),s=0,d=0;for(let{id:l,up:p=!1,off:u=!1}of t){for(let m=0;m<o;m++,d++,s++){let v=u?36+C(d,1)*22:p?2+C(d,2)*7:5+Math.pow(C(d,3),1.4)*30,h=p?3+C(d,4)*1.8:u?9+C(d,5)*7:4.6+C(d,6)*6.5;e.push({id:l,up:p,off:u,own:!1,f:(s/i).toFixed(4),t:v.toFixed(1),d:h.toFixed(2),dl:(-C(d,7)*h).toFixed(2)})}s+=a}return e}var yt=t=>/\bv?(\d+\.\d+\.\d+)\b/.exec(t||"")?.[1]??"";function De(t,e,o){let{owned:a,visible:i}=B(t,"updates",e,!0),s=new Set(i.map(p=>p.id)),d=a.filter(p=>!f(p)).slice(0,9).map(p=>({job:p,shown:s.has(p.id),version:yt(p.name)})),l=[...new Set(d.map(p=>p.version).filter(p=>p&&p!==o))].slice(0,5);return{past:d,earlier:l}}var ke=t=>t>=1024**3?`${(t/1024**3).toFixed(1)} GB`:`${Math.max(1,Math.round(t/1024**2))} MB`;function kt(t,e){let o=s=>s.every(d=>d.bytes!==null)?ke(s.reduce((d,l)=>d+(l.bytes||0),0)):"",a=t.map(s=>({row:s,version:yt(s.name),mark:s.keep?"backupsKeep":s.removable?e.has(s.id)?"backupsWillGo":"backupsStays":"backupsInUse"})),i=t.filter(s=>e.has(s.id));return{marked:a,total:o(t),chosen:i,chosenSize:o(i)}}function B(t,e,o,a=!1){let i=[...t].reverse(),s=i.filter(u=>S(u)===e),d=s.filter(f),l=s.find(u=>u.id===o.selected),p=d.length?d:l?[l]:s.filter(u=>o.followed.has(u.id)&&!o.dismissed.has(u.id)).slice(0,1);if(a&&!o.historyClosed&&!p.length){let u=s.find(m=>!o.dismissed.has(m.id));u&&p.push(u)}return{ordered:i,owned:s,live:d,visible:p}}var we=(t,e)=>{let o=new Map(t.map(a=>[a.id,a.status]));return e.some(a=>o.get(a.id)!==a.status&&!f(a))},st={"stopping-runtime":"stageStoppingRuntime","backing-up-environment":"stageBackup","checking-dependencies-before":"stageDependenciesBefore","checking-dependencies-after":"stageDependenciesAfter","installing-package":"stageInstalling",restoring:"stageRestoring"};function Ee(t){if(!f(t))return null;let e=/^updating-(\d+)-of-(\d+)$/.exec(t.stage||"");return e?{key:"stageUpdating",values:{current:e[1],total:e[2]}}:st[t.stage??""]?{key:st[t.stage??""]}:t.stage?{key:"",text:t.stage}:null}function Oe(t,e){let o=Date.parse(t?.startedAt||t?.createdAt||"");if(!Number.isFinite(o))return"";let a=Math.max(0,Math.floor((e-o)/1e3)),i=s=>String(s).padStart(2,"0");return a>=3600?`${Math.floor(a/3600)}:${i(Math.floor(a/60)%60)}:${i(a%60)}`:`${Math.floor(a/60)}:${i(a%60)}`}function wt(t=[]){let e=new Set(t.filter(o=>o.kind==="node-restore"&&o.status==="complete").map(o=>o.target));return t.filter(o=>o.kind==="node-remove"&&o.status==="complete"&&o.backup&&!o.purgedAt&&!e.has(o.backup))}var xt=(t,e)=>t.filter(o=>o.target===e.path||o.name===e.name||o.nodeNames?.includes(e.name)).slice(-6).reverse();function Ge(t){let e=t.publisher;return typeof e=="string"?e:e?.name&&e?.id&&e.name!==e.id?`${e.name} (${e.id})`:e?.id||e?.name||""}function We(t){try{let e=new URL(t.repository??"");return e.host+e.pathname.replace(/\.git\/?$/,"").replace(/\/$/,"")}catch{return t.repository||""}}var $t=t=>(Array.isArray(t)?t:t.nodes||t.items||[]).slice(0,30),xe=t=>t?.status==="NodeVersionStatusActive"&&!t.deprecated,zt=(t,e)=>!!(t&&t.nodeId===e&&t.readOnly===!0&&Array.isArray(t.trackedChanges)&&Array.isArray(t.untrackedChanges)&&typeof t.patch=="string"&&typeof t.patchComplete=="boolean"&&Array.isArray(t.blockers)),qe=t=>!!t.patch&&!t.patchTruncated&&t.patchComplete===!0,Rt=t=>/^(?:diff|index|---|\+\+\+|@@)/.test(t)?"header":t.startsWith("+")?"added":t.startsWith("-")?"removed":"context",Ct=t=>`${String(t).replace(/[^\p{L}\p{N}._-]/gu,"-").slice(0,100)||"node"}-local-changes.patch`;k("comfyManager",{en:{sourceLocalFolder:"Local folder",sourceUnverified:"Unverified",reviewSourceChanges:"Review changes",sourceDetachedShort:"Pinned revision · no tracking branch",sourceReviewTitle:"Local source changes",sourceLoading:"Reading local changes…",sourceReadError:"Could not read these local changes.",sourceInvalidReceipt:"The local source response does not match the selected package.",sourceTrackedFiles:"Tracked files",sourceUntrackedFiles:"Untracked files",sourceNoFiles:"No local file changes.",sourcePatch:"Tracked-file patch",sourceNoPatch:"No tracked-file diff to display.",sourceDownloadPatch:"Save patch",sourcePatchScope:"The patch contains tracked-file changes. Untracked files are listed separately and are not included.",sourcePatchUnavailable:"A complete patch cannot be exported for this source.",sourcePatchTruncated:"This preview was truncated. Saving an incomplete patch is disabled.",sourceBlockedTitle:"Automatic update is blocked",sourceLocalChangesBlocker:"Local edits must be preserved or merged before an automatic update.",sourceDetachedBlocker:"This revision is pinned without a tracking branch. Automatic updates need a tracking branch.",sourceRecoveryReview:"Review move to recovery",sourceRecoveryHelp:"Moving to recovery preserves the complete package folder. It is optional and does not reinstall or discard these edits.",sourceRecoveryUnavailable:"Moving this package is unavailable.",sourceStopFirst:"Stop the environment in Launcher before reviewing a move to recovery.",sourceMissingNode:"The selected package is no longer in this environment."},ko:{sourceLocalFolder:"로컬 폴더",sourceUnverified:"미확인",reviewSourceChanges:"변경 검토",sourceDetachedShort:"고정 리비전 · 추적 브랜치 없음",sourceReviewTitle:"로컬 소스 변경",sourceLoading:"로컬 변경을 읽는 중…",sourceReadError:"로컬 변경을 읽지 못했어요.",sourceInvalidReceipt:"선택한 패키지와 로컬 소스 응답이 일치하지 않아요.",sourceTrackedFiles:"추적 파일",sourceUntrackedFiles:"미추적 파일",sourceNoFiles:"로컬 변경 파일이 없어요.",sourcePatch:"추적 파일 패치",sourceNoPatch:"표시할 추적 파일 차이가 없어요.",sourceDownloadPatch:"패치 저장",sourcePatchScope:"패치에는 추적 파일의 변경만 포함됩니다. 미추적 파일은 목록에만 표시되며 포함되지 않아요.",sourcePatchUnavailable:"이 소스에서는 완전한 패치를 내보낼 수 없어요.",sourcePatchTruncated:"차이 미리보기가 잘렸어요. 불완전한 패치 저장은 비활성화됩니다.",sourceBlockedTitle:"자동 업데이트 제한",sourceLocalChangesBlocker:"자동 업데이트 전에 로컬 변경을 보존하거나 병합해야 해요.",sourceDetachedBlocker:"추적 브랜치 없이 특정 리비전에 고정되어 있어요. 자동 업데이트에는 추적 브랜치가 필요합니다.",sourceRecoveryReview:"복구 폴더로 이동 검토",sourceRecoveryHelp:"복구 폴더로 이동하면 패키지 폴더 전체를 보존합니다. 선택 사항이며 재설치하거나 변경을 버리는 동작이 아니에요.",sourceRecoveryUnavailable:"이 패키지는 복구 폴더로 옮길 수 없어요.",sourceStopFirst:"복구 폴더로 이동을 검토하려면 먼저 런처에서 환경을 중지하세요.",sourceMissingNode:"선택한 패키지가 이 환경에 더 이상 없어요."}});k("comfyManager",{en:{reasonLocalSource:"Local source · no Git checkout",reasonCheckoutIncomplete:"Incomplete Git checkout",reasonCheckoutUnchecked:"Git inspection failed",reasonDetachedShort:"Detached checkout",reasonTrackingShort:"Different tracking source",reasonUnofficialShort:"Unofficial core source",reasonDivergedShort:"Branches diverged",reasonVersionUnknownShort:"Version not confirmed",reasonCheckFailedShort:"Update check failed",reasonAdditionalPreserved:"Additional files · preserved",reasonDetails:"View reason",verificationScope:"Verification scope",completeWarningsShort:"Complete · warnings",startupBehavior:"Startup behavior"},ko:{reasonLocalSource:"로컬 소스 · Git 없음",reasonCheckoutIncomplete:"Git 정보 불완전",reasonCheckoutUnchecked:"Git 확인 실패",reasonDetachedShort:"브랜치 연결 없음",reasonTrackingShort:"추적 출처가 다름",reasonUnofficialShort:"비공식 본체 소스",reasonDivergedShort:"브랜치 변경이 갈라짐",reasonVersionUnknownShort:"버전 확인 전",reasonCheckFailedShort:"업데이트 확인 실패",reasonAdditionalPreserved:"추가 파일 · 보존",reasonDetails:"사유 보기",verificationScope:"검사 범위",completeWarningsShort:"완료 · 경고",startupBehavior:"시작 시 적용"}});k("comfyManager",{en:{checkFeatures:"Check features"},ko:{checkFeatures:"기능 지원 확인"}});k("comfyManager",{en:{usePackage:"Use",customNodeTitle:"Custom nodes",coreTitle:"ComfyUI core",frontend:"Frontend",notChecked:"Not checked",notes:"Notes",excludedUpdates:"Not included in this update",noMatchingUpdates:"No packages in this view.",selectedCount:"{count} selected",lastOperation:"Last operation",previousOperations:"Previous operations",dependencyNewCount:"New conflicts",dependencyExistingCount:"Existing conflicts",dependencyResolvedCount:"Resolved",awiwNodes:"AWIW nodes",awiwPackHelp:"Bundled with AWIW. Review source files and recovery before updating.",bundleVersion:"Bundled version",packInspect:"View node pack",packLoaded:"Loaded",packMissing:"Not installed",packPresent:"Present"},ko:{usePackage:"사용",customNodeTitle:"커스텀 노드",coreTitle:"ComfyUI 본체",frontend:"프런트엔드",notChecked:"확인 전",notes:"메모",excludedUpdates:"업데이트에서 빠진 것",noMatchingUpdates:"이 조건에 맞는 패키지가 없어요.",selectedCount:"{count}개 선택",lastOperation:"마지막 작업",previousOperations:"이전 작업",dependencyNewCount:"새로 생긴 충돌",dependencyExistingCount:"남은 기존 충돌",dependencyResolvedCount:"해결",awiwNodes:"AWIW 전용 노드",awiwPackHelp:"앱에 포함된 노드예요. 업데이트 전에 변경 파일과 복구 위치를 검토하세요.",bundleVersion:"앱에 포함된 버전",packInspect:"전용 노드 확인",packLoaded:"불러옴",packMissing:"설치 안 됨",packPresent:"파일 있음"}});k("comfyManager",{en:{stopAndUpdate:"Stop ComfyUI & update",stopAndUpdateHelp:"This stops the ComfyUI session started by AWIW, then applies this update. ComfyUI stays stopped afterwards; start it in Launcher when needed.",runtimeCanStopForUpdate:"ComfyUI is running without active generation. Review the update to stop ComfyUI and apply it here.",generationBeforeUpdate:"Generation is running, queued or being prepared. Wait for it to finish before stopping ComfyUI and updating.",externalRuntimeBeforeUpdate:"ComfyUI is running outside AWIW. Stop it in its own launcher before applying the update.",stageStoppingRuntime:"Stopping ComfyUI before the update",liveProgress:"Update in progress",elapsed:"Elapsed {time}",waitingCommandOutput:"Waiting for command output…",inventoryAfterUpdate:"Installed package details will refresh when this operation finishes.",progressReconnecting:"Could not refresh update progress. Reconnecting… The last known stage and output remain below.",activityHistory:"Activity history",currentOperation:"Current operation",operationResult:"Operation result",closeResult:"Close result",outputInActivity:"Full output and earlier results are available in Activity history.",recoverablePackages:"Recoverable packages ({count})",purgeNode:"Delete for good",purgeWarn:"This cannot be undone",purgeYes:"Delete",purging:"Deleting…",purgeDone:"Deleted for good",recoverableHelp:"Restore a package that was moved to recovery. Review the destination before applying.",registryPublisher:"Publisher",registryId:"Registry ID",registrySearchStart:"Search for packages published to Comfy Registry. This does not search all GitHub repositories.",registrySearching:"Searching Comfy Registry for “{query}”…",registrySearchFailed:"Could not complete the Registry search for “{query}”. Try again.",registryNoResults:"No published Registry packages found for “{query}”. A GitHub repository may exist without a Registry listing.",registryResultCount:"Registry results for “{query}”: {count}",registryResults:"Search results",detectedNodesFolder:"Custom nodes folder",installDestination:"Will be installed in",installDestinationHelp:"Detected from the selected ComfyUI environment. To use another installation, select its environment above.",enterRepositoryFirst:"Enter a repository URL to preview its folder.",chooseSourceFirst:"Choose a node source folder to preview its destination.",installFolderExists:"An installed or disabled node already uses this folder name. Use that node or choose another name; existing files will not be overwritten.",invalidFolderName:"Enter a single folder name without path separators, reserved names, or trailing dots.",browseSource:"Browse…",chooseNodeSource:"Choose a custom-node source folder",customizeFolderName:"Change folder name (optional)",optionalFolderName:"Custom folder name",automaticFolderNameHelp:"Leave this empty to use the repository or source folder name. This changes the new node folder name, not the ComfyUI installation path.",invalidInstallSource:"Enter a valid repository URL or source folder and a valid destination folder name.",registryChooseResult:"Select a result to check its publisher, repository, and published versions."},ko:{stopAndUpdate:"ComfyUI 중지 후 업데이트",stopAndUpdateHelp:"AWIW에서 실행한 ComfyUI를 중지한 뒤 업데이트합니다. 업데이트가 끝나도 중지 상태로 유지되며, 필요할 때 런처에서 다시 시작하세요.",runtimeCanStopForUpdate:"ComfyUI가 실행 중이지만 진행 중인 생성은 없어요. 업데이트 검토 창에서 ComfyUI를 중지하고 바로 업데이트할 수 있어요.",generationBeforeUpdate:"생성이 진행·대기 중이거나 준비 중이에요. 작업이 끝난 뒤 ComfyUI를 중지하고 업데이트할 수 있어요.",externalRuntimeBeforeUpdate:"AWIW 밖에서 실행한 ComfyUI예요. 실행한 프로그램에서 직접 중지한 뒤 업데이트를 적용하세요.",stageStoppingRuntime:"업데이트를 위해 ComfyUI 중지 중",liveProgress:"업데이트 진행 중",elapsed:"경과 {time}",waitingCommandOutput:"명령 출력을 기다리는 중…",inventoryAfterUpdate:"설치된 패키지 정보는 현재 작업이 끝나면 갱신합니다.",progressReconnecting:"진행 상태를 가져오지 못해 다시 연결 중입니다. 아래에는 마지막으로 확인한 단계와 출력을 표시합니다.",activityHistory:"활동 기록",currentOperation:"현재 작업",operationResult:"작업 결과",closeResult:"결과 닫기",outputInActivity:"전체 출력과 이전 결과는 활동 기록에서 확인할 수 있어요.",recoverablePackages:"복원할 수 있는 패키지 ({count})",purgeNode:"완전히 지우기",purgeWarn:"되돌릴 수 없어요",purgeYes:"지우기",purging:"지우는 중…",purgeDone:"완전히 지웠어요",recoverableHelp:"복구 폴더로 옮긴 패키지를 복원할 수 있어요. 적용 전에 복원 위치를 확인하세요.",registryPublisher:"게시자",registryId:"레지스트리 ID",registrySearchStart:"Comfy Registry에 게시된 패키지를 검색해요. GitHub 전체 저장소를 검색하는 기능은 아니에요.",registrySearching:"Comfy Registry에서 “{query}” 검색 중…",registrySearchFailed:"“{query}” 레지스트리 검색을 완료하지 못했어요. 다시 시도하세요.",registryNoResults:"“{query}”에 해당하는 게시된 레지스트리 패키지를 찾지 못했어요. GitHub 저장소가 있어도 레지스트리에는 등록되지 않았을 수 있어요.",registryResultCount:"“{query}” 레지스트리 검색 결과 {count}개를 표시해요.",registryResults:"검색 결과",detectedNodesFolder:"커스텀 노드 폴더",installDestination:"설치 예정 경로",installDestinationHelp:"선택한 ComfyUI 환경에서 자동으로 확인한 경로예요. 다른 설치에 넣으려면 위에서 해당 환경을 선택하세요.",enterRepositoryFirst:"저장소 주소를 입력하면 설치할 폴더를 보여줘요.",chooseSourceFirst:"가져올 노드 폴더를 선택하면 설치할 경로를 보여줘요.",installFolderExists:"설치되었거나 비활성화된 노드가 같은 폴더 이름을 사용하고 있어요. 해당 노드를 사용하거나 이름을 바꾸세요. 기존 파일은 덮어쓰지 않아요.",invalidFolderName:"경로 구분자·예약 이름·끝의 마침표 없이 폴더 이름 하나만 입력하세요.",browseSource:"찾아보기…",chooseNodeSource:"가져올 커스텀 노드 폴더 선택",customizeFolderName:"폴더 이름 변경 (선택)",optionalFolderName:"사용할 폴더 이름",automaticFolderNameHelp:"비워두면 저장소 또는 원본 폴더의 이름을 사용해요. 새 노드 폴더의 이름만 바꾸며 ComfyUI 설치 경로는 바꾸지 않아요.",invalidInstallSource:"올바른 저장소 주소 또는 원본 폴더와 설치 폴더 이름을 확인하세요.",registryChooseResult:"검색 결과를 선택하면 게시자, 저장소와 게시된 버전을 확인할 수 있어요."}});k("comfyManager",{en:{nodeNameConflict:"Name conflict",nodeLinkedFolder:"Linked folder",nodeModifiedFiles:"Modified source files",nodeAdditionalFiles:"Additional local files",nodeAdditionalFilesOnly:"Additional files only",nodeSourceUnchanged:"No source changes",nodeFileReview:"File changes to review",nodeEnabledHelp:"Enabled for ComfyUI startup. This does not confirm that the node loaded successfully.",nodeDisabledHelp:"Disabled for the next ComfyUI startup. Restart ComfyUI to apply enable or disable changes.",nodeModifiedHelp:"Source files differ from the installed Git revision. This is not a load-error diagnosis. Preserve or resolve these edits before updating.",nodeAdditionalHelp:"Additional files are present, such as caches, build files or personal files. Their presence alone does not indicate a broken node or block an update.",nodeFileReviewHelp:"Local changes were detected, but their type is not known. Refresh the installed information to inspect them.",updateHistory:"Update history",nodeHistory:"Node management history",otherHistory:"Other operations",activeUpdateElsewhere:"An update is in progress. Its progress and results are in Updates.",viewUpdates:"View Updates",versionNotDeclared:"Version not provided",updateTo:"Update to",sameVersionUpdate:"New changes are available under the same version number.",updateNotChecked:"Not checked",stageInstalling:"Installing the package",dependencyBaselineRecorded:"Dependency baseline recorded",dependencyBaselineHelp:"This records the environment before changes. A comparison with the updated environment has not completed.",recoveryNotNeeded:"No package or source changes were applied. No environment restoration was needed.",completeWithWarnings:"Completed with existing warnings",operationFailed:"Operation failed",failureReason:"Failure reason",commandLog:"Command output",emptyCommandLog:"No command output was recorded.",stageBackup:"Creating a Python recovery copy",stageDependenciesBefore:"Checking dependencies before changes",stageDependenciesAfter:"Comparing dependencies after changes",stageRestoring:"Restoring the previous environment",stageUpdating:"Updating package {current} of {total}",dependencyResult:"Dependency verification",dependencyPassed:"Dependency check passed",dependencyWarning:"Existing dependency conflicts remain",dependencyFailed:"New or changed dependency conflicts",dependencyUnverified:"Dependency verification incomplete",dependencyPassedHelp:"No new dependency conflicts were found. Workflow execution has not been tested.",dependencyWarningHelp:"These conflicts were present before this operation and are unchanged. They do not fail the update. Workflow execution has not been tested.",dependencyFailedHelp:"The comparison found conflicts that were not identical before this operation. These changes were not accepted; check the recovery result below.",dependencyUnverifiedBefore:"The dependency check could not establish a reliable baseline. Package installation and source updates did not proceed.",dependencyUnverifiedAfter:"The dependency check could not verify the changed environment. It was not accepted as successful; check the recovery result below.",dependencyIntroduced:"New or changed conflicts ({count})",dependencyUnchanged:"Unchanged existing conflicts ({count})",dependencyResolved:"Resolved during this attempt ({count})",dependencyBaseline:"Conflicts recorded before changes ({count})",dependencyLegacy:"This operation has no dependency comparison record. Its output is available in Activity history, but it cannot tell us whether a conflict existed before the operation.",recoveryUnconfirmed:"The operation ended before its recovery status was confirmed. Inspect the command output before trying again.",recoveryReady:"The recovery copy is ready.",recoveryRestored:"Restored the previous source and Python environment within this operation’s recovery scope.",recoveryBlocked:"Recovery needs attention. Inspect the failure reason and command output before trying again.",recoveryRetained:"Recovery files have been kept for this operation.",recoveryPreparing:"Preparing recovery files."},ko:{nodeNameConflict:"이름 중복",nodeLinkedFolder:"연결된 폴더",nodeModifiedFiles:"소스 파일 변경",nodeAdditionalFiles:"추가 로컬 파일",nodeAdditionalFilesOnly:"추가 파일만 있음",nodeSourceUnchanged:"소스 변경 없음",nodeFileReview:"파일 변경 확인 필요",nodeEnabledHelp:"ComfyUI 시작 시 불러올 수 있도록 활성화된 상태예요. 실제로 정상 로드됐다는 뜻은 아니에요.",nodeDisabledHelp:"다음 ComfyUI 시작 시 불러오지 않도록 비활성화된 상태예요. 활성화·비활성화 변경은 ComfyUI를 다시 시작하면 반영돼요.",nodeModifiedHelp:"설치된 Git 버전과 다른 소스 변경이 있어요. 로딩 오류를 뜻하지는 않으며, 업데이트 전에 변경 내용을 보존하거나 정리해야 해요.",nodeAdditionalHelp:"캐시·빌드 파일이나 개인 파일 같은 추가 파일이 있어요. 추가 파일이 있다는 것만으로 노드에 문제가 있거나 업데이트가 막히지는 않아요.",nodeFileReviewHelp:"로컬 변경이 감지됐지만 종류를 확인하지 못했어요. 설치 정보를 새로고침해 확인하세요.",updateHistory:"업데이트 기록",nodeHistory:"노드 관리 기록",otherHistory:"그 밖의 작업",activeUpdateElsewhere:"업데이트가 진행 중이에요. 진행 상황과 결과는 업데이트 화면에서 확인할 수 있어요.",viewUpdates:"업데이트 보기",versionNotDeclared:"버전 정보 없음",updateTo:"업데이트 대상",sameVersionUpdate:"버전 번호는 같지만 새로운 변경 사항이 있어요.",updateNotChecked:"확인 전",stageInstalling:"패키지 설치 중",dependencyBaselineRecorded:"변경 전 의존성을 기록했어요",dependencyBaselineHelp:"변경 전 환경을 기록한 결과예요. 변경 후 환경과의 비교는 완료되지 않았어요.",recoveryNotNeeded:"패키지와 소스 변경을 적용하지 않아 환경을 복구할 필요가 없었어요.",completeWithWarnings:"완료 · 기존 경고 있음",operationFailed:"작업 실패",failureReason:"실패 원인",commandLog:"명령 실행 기록",emptyCommandLog:"기록된 명령 출력이 없어요.",stageBackup:"Python 환경 복구본 만드는 중",stageDependenciesBefore:"변경 전 의존성 확인 중",stageDependenciesAfter:"변경 후 의존성 비교 중",stageRestoring:"이전 환경으로 복구 중",stageUpdating:"패키지 업데이트 중 · {current}/{total}",dependencyResult:"의존성 검증",dependencyPassed:"의존성 검사 통과",dependencyWarning:"기존 의존성 충돌이 남아 있어요",dependencyFailed:"새로 생기거나 달라진 의존성 충돌",dependencyUnverified:"의존성 검증을 완료하지 못했어요",dependencyPassedHelp:"새로운 의존성 충돌은 없어요. 실제 워크플로 실행까지 검사한 것은 아니에요.",dependencyWarningHelp:"작업 전부터 있었고 달라지지 않은 충돌이에요. 이 문제만으로 업데이트를 실패 처리하지 않아요. 실제 워크플로 실행까지 검사한 것은 아니에요.",dependencyFailedHelp:"작업 전과 같지 않은 충돌을 발견했어요. 변경을 정상 완료로 처리하지 않았으며, 아래에서 복구 결과를 확인할 수 있어요.",dependencyUnverifiedBefore:"의존성 검사가 제대로 끝나지 않아 비교 기준을 확보하지 못했어요. 패키지 설치와 소스 업데이트는 진행하지 않았어요.",dependencyUnverifiedAfter:"변경된 환경의 의존성을 검증하지 못해 정상 완료로 처리하지 않았어요. 아래에서 복구 결과를 확인하세요.",dependencyIntroduced:"새로 생기거나 달라진 충돌 ({count})",dependencyUnchanged:"변경 없이 남아 있는 기존 충돌 ({count})",dependencyResolved:"이번 시도에서 해결된 충돌 ({count})",dependencyBaseline:"변경 전에 기록한 충돌 ({count})",dependencyLegacy:"이 작업에는 의존성 비교 기록이 없어요. 전체 출력은 활동 기록에서 확인할 수 있지만, 충돌이 작업 전부터 있었는지는 이 기록만으로 판단할 수 없어요.",recoveryUnconfirmed:"복구 상태를 확인하기 전에 작업이 끝났어요. 다시 시도하기 전에 명령 실행 기록을 확인하세요.",recoveryReady:"복구본을 준비했어요.",recoveryRestored:"이번 작업의 복구 범위에 있는 소스와 Python 환경을 이전 상태로 복원했어요.",recoveryBlocked:"복구에 확인이 필요해요. 다시 시도하기 전에 실패 원인과 명령 실행 기록을 확인하세요.",recoveryRetained:"이번 작업의 복구 파일을 보관하고 있어요.",recoveryPreparing:"복구 파일을 준비하고 있어요."}});k("comfyManager",{en:{status:"Status",installed:"Installed nodes",install:"Install nodes",refresh:"Refresh local",check:"Check updates",checking:"Checking…",search:"Search installed names or repositories",all:"All",enabled:"Enabled",disabled:"Disabled",reviewStatus:"Needs review",empty:"No matching packages.",noRoot:"Register a local installation in Launcher to manage its packages.",noEnvironment:"Select a ComfyUI environment first.",detail:"Package details",select:"Select a package to inspect its source and actions.",repository:"Repository",revision:"Revision",location:"Folder",dependencies:"Dependency files",source:"Source",version:"Version",clean:"Clean checkout",dirty:"Local changes",conflict:"An enabled and disabled package share this name. Resolve the collision before enabling.",linked:"Linked package: inspect only.",enable:"Enable",disable:"Disable",remove:"Move to recovery",restore:"Restore package",dependencyInstall:"Install requirements",registry:"Comfy Registry",git:"Git repository",local:"Local folder",query:"Package name or keyword",chooseVersion:"Choose a published version",exactVersion:"Exact version",published:"Published package",included:"Included nodes",unavailable:"Unavailable",inactive:"This version is inactive or deprecated.",reviewInstall:"Review installation",repositoryUrl:"Repository URL",folderName:"Package folder name",sourceFolder:"Source folder",script:"Run the package’s install.py if present",scriptHelp:"Review shows whether this script exists. It runs package code in the selected Python environment.",review:"Review changes",apply:"Apply reviewed changes",cancel:"Cancel",close:"Close",target:"Target",commands:"Planned commands",warnings:"Before applying",backup:"Recovery point",jobs:"Recent operations",noJobs:"No operations yet.",retry:"Try again",waiting:"Working…",updateTitle:"ComfyUI and custom-node updates",updateHelp:"Check the official stable ComfyUI release and the tracked branch of installed Git packages.",checked:"Checked {time}",unchecked:"Check updates to see available versions.",available:"Update available",current:"Up to date",ahead:"Newer than stable",unknown:"Update status unknown",excluded:"Excluded",failed:"Check failed",coreUpdate:"Review stable Core update",selectedUpdates:"Review {count} selected updates",selectAvailable:"Select available nodes",clearSelection:"Clear selection",fromTo:"{from} → {to}",componentTitle:"Detected runtime components",componentHelp:"Local presence only. Component compatibility is preserved through the selected environment.",activity:"Operation output",complete:"Complete",running:"Running",queued:"Queued",canceled:"Canceled",interrupted:"Interrupted",stopped:"Stopped",retained:"Recovery retained",restored:"Restored",blocked:"Recovery needs attention",progress:"Stage",copied:"Copied",truncated:"Only the first 512 packages are shown.",receipt:"Installed from Comfy Registry",downloadSize:"Archive size",packageHelp:"Published Registry versions are downloaded directly; choosing one does not switch to Git.",requirementsHelp:"Dependency changes use a dedicated Python recovery copy. Model files and outputs are preserved.",detailsUnavailable:"The package node list could not be retrieved.",startCheck:"Check available versions",restoredNotice:"The package list updates automatically when operations finish.",error:"Unable to complete the action",history:"History",ready:"Ready",package:"Package",update:"Review update",stable:"Official stable",sourceChanges:"Changed files",selectVersion:"View version",recoveryScope:"Recovery covers this installation’s Python environment and tracked source. Package scripts can have effects outside those folders."},ko:{status:"상태",installed:"설치된 노드",install:"노드 설치",refresh:"로컬 새로고침",check:"업데이트 확인",checking:"확인 중…",search:"설치된 이름 또는 저장소 검색",all:"전체",enabled:"활성",disabled:"비활성",reviewStatus:"확인 필요",empty:"조건에 맞는 패키지가 없습니다.",noRoot:"런처에서 로컬 설치 환경을 등록하면 패키지를 관리할 수 있습니다.",noEnvironment:"먼저 ComfyUI 실행 환경을 선택하세요.",detail:"패키지 상세",select:"패키지를 선택하면 소스와 작업을 확인할 수 있습니다.",repository:"저장소",revision:"리비전",location:"폴더",dependencies:"의존성 파일",source:"설치 소스",version:"버전",clean:"로컬 변경 없음",dirty:"로컬 변경 있음",conflict:"활성·비활성 패키지의 이름이 겹칩니다. 활성화 전에 충돌을 해결하세요.",linked:"링크된 패키지는 정보만 확인할 수 있습니다.",enable:"활성화",disable:"비활성화",remove:"복구 폴더로 이동",restore:"패키지 복원",dependencyInstall:"의존성 설치",registry:"Comfy Registry",git:"Git 저장소",local:"로컬 폴더",query:"패키지 이름 또는 키워드",chooseVersion:"게시된 버전을 선택하세요",exactVersion:"정확한 버전",published:"게시된 패키지",included:"포함된 노드",unavailable:"사용 불가",inactive:"활성 상태가 아니거나 지원 중단된 버전입니다.",reviewInstall:"설치 검토",repositoryUrl:"저장소 URL",folderName:"패키지 폴더 이름",sourceFolder:"원본 폴더",script:"패키지에 install.py가 있으면 실행",scriptHelp:"검토 화면에서 스크립트 존재 여부를 확인합니다. 선택한 Python 환경에서 패키지 코드를 실행합니다.",review:"변경 검토",apply:"검토한 변경 적용",cancel:"취소",close:"닫기",target:"대상",commands:"실행할 명령",warnings:"적용 전 확인",backup:"복구 지점",jobs:"최근 작업",noJobs:"아직 작업이 없습니다.",retry:"다시 시도",waiting:"처리 중…",updateTitle:"ComfyUI·커스텀 노드 업데이트",updateHelp:"ComfyUI 공식 안정 버전과 설치된 Git 패키지의 추적 브랜치를 확인합니다.",checked:"{time} 확인",unchecked:"업데이트를 확인하면 새 버전이 표시됩니다.",available:"업데이트 있음",current:"최신 상태",ahead:"안정 버전보다 최신",unknown:"업데이트 상태 확인 불가",excluded:"대상 제외",failed:"확인 실패",coreUpdate:"ComfyUI 안정 버전 업데이트 검토",selectedUpdates:"선택한 {count}개 업데이트 검토",selectAvailable:"업데이트 가능한 노드 선택",clearSelection:"선택 해제",fromTo:"{from} → {to}",componentTitle:"감지된 런타임 구성요소",componentHelp:"로컬 설치 여부를 표시합니다. 선택한 환경의 호환성을 유지하며 변경합니다.",activity:"작업 출력",complete:"완료",running:"실행 중",queued:"대기 중",canceled:"취소됨",interrupted:"중단됨",stopped:"종료됨",retained:"복구 지점 보관",restored:"복원됨",blocked:"복구 확인 필요",progress:"단계",copied:"복사됨",truncated:"처음 512개 패키지만 표시합니다.",receipt:"Comfy Registry에서 설치됨",downloadSize:"아카이브 크기",packageHelp:"레지스트리에 게시된 정확한 버전을 직접 설치합니다. Git 설치로 전환하지 않습니다.",requirementsHelp:"의존성 변경 전에 전용 Python 환경의 복구본을 만듭니다. 모델과 출력 파일은 보존합니다.",detailsUnavailable:"포함된 노드 목록을 가져오지 못했습니다.",startCheck:"새 버전 확인",restoredNotice:"작업이 끝나면 패키지 목록이 자동으로 갱신됩니다.",error:"작업을 완료하지 못했습니다",history:"기록",ready:"준비됨",package:"패키지",update:"업데이트 검토",stable:"공식 안정 버전",sourceChanges:"변경 파일",selectVersion:"버전 확인",recoveryScope:"복구 범위는 이 설치 환경의 Python과 Git 추적 소스입니다. 패키지 스크립트는 다른 폴더에도 영향을 줄 수 있습니다."}});k("comfyManager",{en:{preservedLocalFiles:"Local files to preserve ({count})",untrackedPreservationHelp:"These are additional local files, not edits to tracked source. They stay in place. Review checks whether the update would overwrite any of them.",untrackedPreserved:"Additional local files stay in place. You can review this update; only files that conflict with the update will block it."},ko:{preservedLocalFiles:"보존할 로컬 파일 ({count})",untrackedPreservationHelp:"추적 소스를 수정한 것이 아니라 로컬에 추가한 파일이에요. 그대로 보존하며, 업데이트가 덮어쓰는 파일과 충돌하는지 검토할 때 확인해요.",untrackedPreserved:"추가한 로컬 파일은 그대로 보존해요. 업데이트 내용을 확인할 수 있으며, 실제로 덮어쓰기 충돌이 있는 파일만 적용을 막아요."}});k("comfyManager",{en:{dependencies:"Dependencies",workingTree:"Source changes"},ko:{dependencies:"의존성",workingTree:"소스 변경 상태"}});k("comfyManager",{en:{packageCount:"{count} of {total} installed packages"},ko:{packageCount:"설치된 패키지 {total}개 중 {count}개"}});k("comfyManager",{en:{reasonGitMetadata:"The Git checkout metadata is incomplete or points to another repository.",reasonGitUnavailable:"Git could not be found. Install Git or make it available to AWIW, then check again.",reasonGitInspection:"AWIW could not inspect this Git checkout. The details below explain which check failed.",reasonRemoteCheckFailed:"The remote update check also failed.",gitStepMetadata:"Checkout metadata",gitStepRoot:"Repository location",gitStepHead:"Installed revision",gitStepBranch:"Current branch",gitStepChanges:"Source changes",gitStepOrigin:"Origin repository",refreshInstalled:"Refresh installed info",installedVersion:"Installed version",latestStable:"Latest stable",checkCoreFirst:"Check updates to compare this installation with the latest stable release.",coreUpdate:"Review ComfyUI update",selectedUpdates:"Update selected ({count})",selectAvailable:"Select all",availableNodes:"Available node updates ({count})",currentNodes:"Up to date or newer ({count})",otherNodes:"Other installed nodes ({count})",noAvailableUpdates:"No node updates are currently ready for review.",selectUpdate:"Select {name} for update",advancedUpdateOptions:"Advanced update options",preparingReview:"Preparing the update review and recovery plan…",applying:"Starting the reviewed operation…",runtimePrerequisite:"ComfyUI is running. You can review updates now; stop ComfyUI in Launcher before applying them.",consolePrerequisite:"A console command is using this environment. Finish or stop it in Console before applying changes.",managementPrerequisite:"Another installation operation is active. Wait for it to finish before applying more changes.",applyUnavailable:"Changes cannot be applied yet. Refresh the prerequisites below.",goLauncher:"Go to Launcher",goConsole:"Go to Console",readyToApply:"The environment is ready to apply these reviewed changes.",refreshReadiness:"Refresh prerequisites",reviewTargets:"Update targets ({count})",localFiles:"Local files to review ({count})",trackedFiles:"Modified tracked source files",untrackedFiles:"Untracked local files",untrackedHelp:"These files are not tracked by Git. Their presence does not mean that tracked ComfyUI source files were modified.",filesTruncated:"Only part of the local file list is shown.",trackedBlocker:"Tracked source files have local changes. Preserve or resolve these changes before updating.",untrackedBlocker:"Untracked local files are present. Review the files below; automatic source updates are paused to preserve them.",localFilesBlocker:"Local files need to be reviewed and preserved before updating.",reasonNotGit:"This installation has no Git checkout to update.",reasonLinked:"This package is a linked directory. AWIW does not update its external source.",reasonDetached:"This checkout is not on a branch. Select the intended branch before updating.",reasonUpstream:"This branch does not track an origin branch. Its update target cannot be determined.",reasonUnofficial:"This checkout is not linked to the official ComfyUI repository. An official stable update cannot be applied here.",reasonDiverged:"Local and remote changes have diverged. Resolve the Git history before updating.",reasonUnknown:"The installed version could not be compared with the remote version.",reasonCheckFailed:"The update check could not finish.",diverged:"Diverged history"},ko:{reasonGitMetadata:"Git 체크아웃 정보가 불완전하거나 다른 저장소를 가리키고 있어요.",reasonGitUnavailable:"Git 실행 파일을 찾지 못했어요. Git을 설치하거나 AWIW에서 사용할 수 있게 한 뒤 다시 확인하세요.",reasonGitInspection:"이 Git 체크아웃을 확인하지 못했어요. 아래 내용에서 실패한 확인 단계를 볼 수 있어요.",reasonRemoteCheckFailed:"원격 업데이트 확인도 실패했어요.",gitStepMetadata:"체크아웃 정보",gitStepRoot:"저장소 위치",gitStepHead:"설치된 리비전",gitStepBranch:"현재 브랜치",gitStepChanges:"소스 변경 상태",gitStepOrigin:"origin 저장소",refreshInstalled:"설치 정보 새로고침",installedVersion:"설치된 버전",latestStable:"최신 안정 버전",checkCoreFirst:"업데이트를 확인하면 설치된 버전과 최신 안정 버전을 비교할 수 있어요.",coreUpdate:"ComfyUI 업데이트 검토",selectedUpdates:"선택한 항목 업데이트 ({count})",selectAvailable:"전체 선택",availableNodes:"업데이트 가능한 노드 ({count})",currentNodes:"최신 상태 또는 더 새로운 버전 ({count})",otherNodes:"그 외 설치된 노드 ({count})",noAvailableUpdates:"현재 업데이트를 검토할 수 있는 노드가 없어요.",selectUpdate:"{name} 업데이트 선택",advancedUpdateOptions:"고급 업데이트 옵션",preparingReview:"업데이트 내용과 복구 계획을 준비하고 있어요…",applying:"검토한 작업을 시작하고 있어요…",runtimePrerequisite:"ComfyUI가 실행 중이에요. 업데이트 내용은 지금 검토할 수 있으며, 적용하기 전에는 런처에서 ComfyUI를 중지하세요.",consolePrerequisite:"콘솔 명령이 이 환경을 사용 중이에요. 변경을 적용하기 전에 콘솔에서 명령을 마치거나 중지하세요.",managementPrerequisite:"다른 설치 작업이 진행 중이에요. 작업이 끝난 뒤 다음 변경을 적용하세요.",applyUnavailable:"아직 변경을 적용할 수 없어요. 아래에서 적용 조건을 다시 확인하세요.",goLauncher:"런처로 이동",goConsole:"콘솔로 이동",readyToApply:"검토한 변경을 적용할 수 있는 상태예요.",refreshReadiness:"적용 조건 다시 확인",reviewTargets:"업데이트 대상 ({count})",localFiles:"확인할 로컬 파일 ({count})",trackedFiles:"수정된 Git 추적 소스 파일",untrackedFiles:"Git에서 추적하지 않는 로컬 파일",untrackedHelp:"Git에서 관리하지 않는 파일이에요. 이 파일들이 있다는 것만으로 ComfyUI의 추적 소스가 수정되었다는 의미는 아니에요.",filesTruncated:"로컬 파일 목록의 일부만 표시하고 있어요.",trackedBlocker:"Git 추적 소스에 로컬 변경이 있어요. 변경을 보존하거나 정리한 뒤 업데이트하세요.",untrackedBlocker:"Git에서 추적하지 않는 로컬 파일이 있어요. 파일을 보존하기 위해 자동 소스 업데이트를 보류했으니 아래 목록을 확인하세요.",localFilesBlocker:"업데이트 전에 로컬 파일을 확인하고 보존해야 해요.",reasonNotGit:"이 설치에는 업데이트할 Git 저장소가 없어요.",reasonLinked:"외부 폴더로 연결된 패키지예요. AWIW는 연결된 외부 소스를 업데이트하지 않아요.",reasonDetached:"현재 체크아웃이 브랜치에 속하지 않아요. 사용할 브랜치를 지정한 뒤 업데이트하세요.",reasonUpstream:"현재 브랜치가 origin의 브랜치를 추적하지 않아 업데이트 대상을 확인할 수 없어요.",reasonUnofficial:"공식 ComfyUI 저장소에 연결된 체크아웃이 아니어서 공식 안정 버전을 적용할 수 없어요.",reasonDiverged:"로컬과 원격의 변경 이력이 갈라져 있어요. Git 이력을 정리한 뒤 업데이트하세요.",reasonUnknown:"설치된 버전과 원격 버전을 비교하지 못했어요.",reasonCheckFailed:"업데이트 확인을 완료하지 못했어요.",diverged:"변경 이력 충돌"}});k("comfyManager",{en:{upTitle:"Updates",backupsSummary:"Recovery copies {count} · {size}",backupsClose:"Back to earlier work",backupsTitle:"Recovery copies",backupsHelp:"Before each update AWIW copies the whole ComfyUI Python environment. If the update fails, it is put back from this copy at once. Copies of finished updates are not used again; the newest one stays just in case.",backupsMeasuring:"measuring…",backupsKeep:"Stays · newest",backupsInUse:"In use",backupsWillGo:"Remove",backupsStays:"Stays",backupsFree:"Removing {count} frees {size}.",backupsPickNone:"Choose the copies to remove.",backupsRemove:"Remove",backupsRemovingNow:"Removing…",backupsRemoving:"Removing {count} · {size} being freed",nxFind:"Find or bring in",nxPlaceholder:"Name, GitHub address or folder path",nxFindRegistry:"Find “{query}” in Comfy Registry",nxKindGit:"Bring in from a Git repository",nxKindLocal:"Bring in from a folder on this PC",nxHint:"Type a name to find it among these nodes or in Comfy Registry. Paste a GitHub address or a folder path to bring a node in.",nxAll:"All nodes",nxOn:"On",nxOff:"Off",nxCanDo:"What you can do",rvDisable:"Turn off {name}",rvDisableHelp:"ComfyUI stops loading this node from its next start. Nothing is deleted, and you can turn it on again here.",rvDisableGo:"Turn off",rvEnable:"Turn on {name}",rvEnableHelp:"ComfyUI loads this node again from its next start.",rvEnableGo:"Turn on",rvRemove:"Move {name} to recovery",rvRemoveHelp:"The whole folder leaves ComfyUI and moves to the AWIW recovery folder. Models and Python packages stay as they are. You can bring it back from Recoverable packages.",rvRemoveGo:"Move to recovery",rvRestore:"Restore {name}",rvRestoreHelp:"The folder returns from recovery to the custom nodes folder.",rvRestoreGo:"Restore",rvDeps:"Install what {name} requires",rvDepsHelp:"The packages this node lists are installed into the Python of this ComfyUI.",rvDepsGo:"Install",upReading:"Reading what is installed…",upOnBase:"{count} resting on the core",upCoreKind:"the base every node rests on",upCalmChecked:"{count} up to date",upCalmUnchecked:"{count} more · not checked yet",upShowNames:"Names",upPast:"Earlier work · newest first",upSummary:"What the check found",upSumNodes:"{available} to update · {current} current · {excluded} left out"},ko:{upTitle:"업데이트",backupsSummary:"되돌리기용 백업 {count}개 · {size}",backupsClose:"이전 작업으로",backupsTitle:"되돌리기용 백업",backupsHelp:"업데이트할 때마다 AWIW가 ComfyUI 실행 환경(Python)을 통째로 복사해 둬요. 업데이트가 실패하면 그 자리에서 이 사본으로 되돌려요. 끝난 업데이트의 사본은 다시 쓰이지 않아요. 가장 최근 것 하나는 만일을 위해 남겨요.",backupsMeasuring:"크기 재는 중…",backupsKeep:"남김 · 가장 최근",backupsInUse:"사용 중",backupsWillGo:"지움",backupsStays:"남김",backupsFree:"{count}개를 지우면 {size}가 비어요.",backupsPickNone:"지울 백업을 고르세요.",backupsRemove:"지우기",backupsRemovingNow:"지우는 중…",backupsRemoving:"{count}개 지우는 중 · {size} 비우는 중",nxFind:"찾거나 새로 얹기",nxPlaceholder:"이름, GitHub 주소, 폴더 경로",nxFindRegistry:"Comfy Registry에서 “{query}” 찾기",nxKindGit:"Git 저장소에서 얹기",nxKindLocal:"이 PC의 폴더에서 얹기",nxHint:"이름을 치면 설치된 노드와 Comfy Registry에서 찾아요. GitHub 주소나 폴더 경로를 붙여 넣으면 새 노드를 얹을 수 있어요.",nxAll:"전체 노드",nxOn:"켜져 있어요",nxOff:"꺼져 있어요",nxCanDo:"할 수 있는 일",rvDisable:"{name} 끄기",rvDisableHelp:"다음에 ComfyUI를 켤 때부터 이 노드를 불러오지 않아요. 지워지는 것은 없고, 여기서 다시 켤 수 있어요.",rvDisableGo:"끄기",rvEnable:"{name} 켜기",rvEnableHelp:"다음에 ComfyUI를 켤 때부터 이 노드를 다시 불러와요.",rvEnableGo:"켜기",rvRemove:"{name} 복구 폴더로 옮기기",rvRemoveHelp:"폴더가 통째로 ComfyUI에서 빠져 AWIW 복구 폴더로 옮겨져요. 모델과 Python 패키지는 그대로 남고, 복원할 수 있는 패키지에서 되돌릴 수 있어요.",rvRemoveGo:"복구 폴더로 옮기기",rvRestore:"{name} 복원",rvRestoreHelp:"복구 폴더에 있던 폴더가 커스텀 노드 폴더로 돌아와요.",rvRestoreGo:"복원",rvDeps:"{name}에 필요한 것 설치",rvDepsHelp:"이 노드가 적어 둔 패키지를 이 ComfyUI의 Python에 설치해요.",rvDepsGo:"설치",upReading:"설치된 내용을 읽고 있어요…",upOnBase:"본체 위에 얹힌 것 {count}개",upCoreKind:"모든 노드가 올라앉은 바닥",upCalmChecked:"최신 {count}개",upCalmUnchecked:"그 밖의 {count}개 · 아직 확인 전",upShowNames:"이름 보기",upPast:"지난 작업 · 최근 순",upSummary:"확인한 것",upSumNodes:"올릴 것 {available}개 · 최신 {current}개 · 빠진 것 {excluded}개"}});k("comfyManager",{en:{jobCore:"Update ComfyUI to {name}",jobPackages:"Update custom nodes · {name}",jobRequirements:"Install the requirements of {name}",jobInstall:"Install {name}",runtimeMoving:"ComfyUI is starting or stopping. Updates can be applied when it is done.",runtimeChanged:"The ComfyUI session has changed. Check again before updating.",runtimeUnchecked:"What ComfyUI is working on could not be checked, so nothing will be stopped. Try again in a moment."},ko:{jobCore:"ComfyUI {name} 업데이트",jobPackages:"커스텀 노드 {name}개 업데이트",jobRequirements:"{name}의 필요한 패키지 설치",jobInstall:"{name} 설치",runtimeMoving:"ComfyUI가 켜지거나 꺼지는 중이에요. 끝나면 업데이트할 수 있어요.",runtimeChanged:"ComfyUI 실행이 바뀌었어요. 업데이트하기 전에 다시 확인해 주세요.",runtimeUnchecked:"ComfyUI가 하던 일을 확인하지 못해서 아무것도 끄지 않았어요. 잠시 뒤 다시 해 주세요."}});var n=(t,e)=>Ze(`comfyManager.${t}`,e),jt=[[/^Update ComfyUI to official stable v?(.+)$/,"jobCore"],[/^Update (\d+) selected custom-node package/,"jobPackages"],[/^Install reviewed requirements for (.+)$/,"jobRequirements"],[/^Install (.+)$/,"jobInstall"]];function U(t=""){for(let[e,o]of jt){let a=e.exec(t);if(a)return n(o,{name:a[1]})}return t}var Kt=t=>`#activity/all?domain=comfy&scope=${t==="updates"?"comfy-updates":"comfy-nodes"}`,Yt=t=>r`<span class="pill" data-status=${t}>${n(t)}</span>`,Xt={restored:"recoveryRestored",blocked:"recoveryBlocked",retained:"recoveryRetained",preparing:"recoveryPreparing",copying:"stageBackup",ready:"recoveryReady","not-needed":"recoveryNotNeeded"};function Zt(t,e){let o=t.dependencyCheck;if(!o)return t.status==="failed"&&["core-update","nodes-update","git-update","node-registry-install","node-dependencies"].includes(t.kind??"")?r`<p class="small">${n("dependencyLegacy")}</p>`:c;let a=o.status==="checking"&&!f(t)?"unverified":["checking","passed","warning","failed","unverified"].includes(o.status??"")?o.status:"unverified",i=o.phase==="before"&&["passed","warning"].includes(a),s=i?n("dependencyBaselineRecorded"):a==="checking"?n(o.phase==="before"?"stageDependenciesBefore":"stageDependenciesAfter"):n("dependency"+a[0].toUpperCase()+a.slice(1)),d=i?"dependencyBaselineHelp":a==="warning"?"dependencyWarningHelp":a==="failed"?"dependencyFailedHelp":a==="unverified"?o.phase==="before"?"dependencyUnverifiedBefore":"dependencyUnverifiedAfter":a==="passed"?"dependencyPassedHelp":"",l=p=>Array.isArray(o[p])?o[p]:[];return r`<section class="dependency" data-status=${i?"checking":a} aria-label=${n("dependencyResult")}><strong>${s}</strong>
    ${d?r`<details><summary>${n("verificationScope")}</summary><p>${n(d)}</p></details>`:c}
    ${!i&&o.phase==="after"?r`<div class="counts" data-leaf=${e}>${[["introduced","dependencyNewCount"],["unchanged","dependencyExistingCount"],["resolved","dependencyResolvedCount"]].map(([p,u])=>r`<span data-conflicts=${p}><small>${n(u)}</small> <b>${l(p).length}</b></span>`)}</div>`:c}</section>`}function Qt(t){if(!t.recovery&&!t.backup)return c;let e=!f(t)&&["preparing","copying","ready"].includes(t.recovery??"")?"recoveryUnconfirmed":Xt[t.recovery??""],o=t.recovery?e?n(e):t.recovery:n("backup");return r`<div class="recovery" ?data-blocked=${t.recovery==="blocked"}>${t.backup?r`<details><summary>${o}</summary><code>${t.backup}</code></details>`:r`<span>${o}</span>`}</div>`}var Ve=new Set,eo=(t,e)=>{e?Ve.add(t):Ve.delete(t)};function to(t,e){let o=t.status==="complete"&&t.dependencyCheck?.status==="warning"&&t.dependencyCheck?.phase==="after",a=o?"completeWithWarnings":t.status==="failed"?"operationFailed":t.status,i=Ee(t),s=f(t)?Oe(t,e.now):"",d=["dependency_conflicts","dependency_check_unverified"].includes(t.errorCode??"")&&t.dependencyCheck&&t.recovery!=="blocked";return r`<details class="job" data-job=${t.id} data-leaf=${e.leaf} ?open=${!Ve.has(t.id)} @toggle=${l=>eo(t.id,!l.currentTarget.open)}>
    <summary><strong>${U(t.name)}</strong><span class="pill" data-status=${o?"warning":t.status} title=${n(a)}>${n(o?"completeWarningsShort":a)}</span>
      ${f(t)?c:r`<button type="button" class="bare close" aria-label=${n("closeResult")} title=${n("closeResult")} ?disabled=${e.busy} @click=${l=>{l.preventDefault(),e.close(t.id)}}>×</button>`}</summary>
    ${f(t)&&e.leaf==="updates"?St(t,e.now):i?r`<p class="stage" role="status">${n("progress")}: ${i.key?n(i.key,i.values):i.text}${s?r` · ${n("elapsed",{time:s})}`:c}</p>`:c}
    ${Zt(t,e.leaf)}
    ${t.error&&!d?r`<details class="error"><summary>${n("failureReason")}</summary><pre>${t.error}</pre></details>`:c}
    ${Qt(t)}
    ${f(t)?r`<details class="log" ?open=${e.leaf==="updates"}><summary>${n("commandLog")}</summary><pre role="log">${t.output||n(e.leaf==="updates"?"waitingCommandOutput":"emptyCommandLog")}</pre></details>`:c}
    ${t.canCancel&&f(t)?r`<button type="button" class="bare act" ?disabled=${e.busy} @click=${()=>e.cancel(t.id)}>${n("cancel")}</button>`:c}
  </details>`}function St(t,e){let o=t?Ee(t):null,a=t?Oe(t,e):"",i=o?o.key?n(o.key,o.values):o.text:n(t?t.status==="queued"?"queued":"waiting":"applying");return r`<div class="progress"><div><span role="status">${i}</span>${a?r`<span class="time">${n("elapsed",{time:a})}</span>`:c}</div>
    <progress aria-label=${n("liveProgress")}></progress></div>`}function L(t){let{owned:e,visible:o}=B(t.jobs,t.leaf,t.view,!0),a=new Set(o.map(s=>s.id)),i=e.filter(s=>!a.has(s.id));return r`<header class="history-head" data-leaf=${t.leaf}><h3>${n("lastOperation")}</h3>
      <a class="go" title=${n("outputInActivity")} href=${Kt(t.leaf)}>${n("activityHistory")}</a></header>
    ${t.reconnecting?r`<p class="reconnecting" role="status">${n("progressReconnecting")}</p>`:c}
    ${o.map(s=>to(s,t))}${t.admitting&&!o.some(f)?St(null,t.now):c}
    ${i.length&&t.leaf!=="updates"?r`<section class="previous" aria-label=${n("previousOperations")}>${i.slice(0,8).map(s=>r`
      <button type="button" class="bare" aria-pressed=${String(t.view.selected===s.id)} @click=${()=>t.pick(s.id)}>
        <span title=${U(s.name)}>${U(s.name)}</span><span class="stamp">${Yt(s.status)}${s.startedAt?r`<time datetime=${s.startedAt}>${new Date(s.startedAt).toLocaleDateString(E())}</time>`:c}</span></button>`)}</section>`:e.length?c:r`<p class="none">${n("noJobs")}</p>`}`}var $e=y`
  .history-head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 10px; }
  .history-head h3 { margin-bottom: 0; }
  .history-head a { margin-left: auto; font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color var(--duration-fast); }
  .history-head a:hover { color: var(--color-ink); }
  .job > summary::-webkit-details-marker { display: none; }
  .job > summary { list-style: none; cursor: default; position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; padding-right: 28px; }
  .job > summary strong { flex-basis: 100%; font-size: var(--font-size-18); font-weight: var(--weight-bold); letter-spacing: -.015em; line-height: 1.3; color: var(--color-ink); overflow-wrap: anywhere; }
  .job .close { position: absolute; right: 0; top: 2px; width: 20px; height: 20px; text-align: center; font-size: var(--font-size-16); line-height: 20px; color: var(--color-ink-subtle); opacity: .5; transition: opacity var(--duration-fast); }
  .job .close:hover { opacity: 1; }
  .pill { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .pill:is([data-status=enabled], [data-status=current], [data-status=complete]) { color: var(--color-success); }
  .pill:is([data-status=available], [data-status=warning], [data-status=running], [data-status=queued]) { color: var(--color-attention); }
  .pill[data-status=failed] { color: var(--color-danger); }
  .job :is(p, dl, code, pre, .dependency, .recovery) { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .job :is(code, pre) { margin: 0; font-family: var(--font-family-mono); font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-subtle); word-break: break-all; white-space: pre-wrap; }
  .job details > summary { list-style: none; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .job details > summary::-webkit-details-marker { display: none; }
  .job .log pre { max-height: 220px; overflow: auto; }
  .job .dependency strong { display: block; font-weight: var(--weight-medium); color: var(--color-ink); }
  .job .counts { display: flex; gap: 14px; }
  .counts small { font: inherit; }
  .job .recovery { margin-top: 4px; }
  .job .recovery[data-blocked] { color: var(--color-danger); }
  .job .act { margin-top: 8px; font-size: var(--font-size-14); color: var(--color-node-git); }
  /* Updates: a larger title, the conflict counts as big numbers under their names, and the live bar (old .upx rules) */
  .history-head[data-leaf=updates] { margin-bottom: 18px; }
  .job[data-leaf=updates] > summary { padding-right: 0; }
  .job[data-leaf=updates] > summary strong { font-size: var(--font-size-22); }
  .job[data-leaf=updates] .close { position: static; width: 14px; height: 14px; font-size: var(--font-size-14); line-height: 14px; opacity: 1; }
  .job[data-leaf=updates] .dependency { margin-top: 18px; }
  .job[data-leaf=updates] .dependency strong { font-size: var(--font-size-16); font-weight: var(--weight-medium); }
  .job[data-leaf=updates] .recovery { margin-top: 10px; }
  @media (max-width: 1400px) { .job[data-leaf=updates] > summary strong { font-size: var(--font-size-18); } }
  .counts[data-leaf=updates] { gap: 28px; margin: 14px 0 8px; }
  .counts[data-leaf=updates] small { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .counts[data-leaf=updates] small { line-height: 1.5; }
  .counts[data-leaf=updates] b { display: block; line-height: 1; font-size: var(--font-size-28); font-weight: 650; font-variant-numeric: tabular-nums; color: var(--color-ink); }
  .counts[data-leaf=updates] [data-conflicts=introduced] b { color: var(--color-success); }
  .counts[data-leaf=updates] [data-conflicts=unchanged] b { color: var(--color-attention); }
  .progress { margin-top: 16px; }
  .progress > div { display: flex; justify-content: space-between; gap: 12px; font-size: var(--font-size-14); color: var(--color-ink); }
  .progress .time { font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-muted); }
  progress { appearance: none; display: block; width: 100%; height: 3px; margin-top: 10px; border: 0; border-radius: var(--radius-4);
    background: linear-gradient(90deg, transparent, var(--color-accent), transparent) 0 0 / 40% 100% no-repeat, linear-gradient(var(--color-line), var(--color-line)); animation: run 1.5s linear infinite; }
  progress::-webkit-progress-bar, progress::-webkit-progress-value { background: transparent; }
  @keyframes run { from { background-position: -40% 0, 0 0; } to { background-position: 140% 0, 0 0; } }
  :host-context([data-motion=reduced]) progress { animation: none; }
  .reconnecting { padding-bottom: 10px; font-size: var(--font-size-13); color: var(--color-attention); }
  .previous { margin-top: 12px; }
  .previous button { display: flex; gap: 12px; align-items: baseline; width: 100%; padding: 4px 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .previous button:hover, .previous button[aria-pressed=true] { color: var(--color-ink); }
  .previous button::before { content: ''; flex: none; align-self: center; width: 5px; height: 5px; border-radius: 50%; background: currentcolor; opacity: .7; }
  .previous button > span:first-child { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .stamp { display: flex; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .none { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
`,Ut=y`
  @container (min-height: 1300px) {
    .job > summary strong { font-size: var(--font-size-22); }
    .pill, .previous button, .stamp, .job details > summary { font-size: var(--font-size-16); }
  }
`;var V=y`
  h3, h4, p, dl, dd, dt, ul { margin: 0; padding: 0; font: inherit; }
  ul { list-style: none; }
  /* plain buttons: no look of their own (zero weight, so each kind below sets its own) */
  :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
  :where(button.bare:disabled) { opacity: .35; cursor: default; }
  a { color: inherit; text-decoration: none; }
  .go::after { content: ' →'; }
  .working { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); margin: 0; padding: 6px 16px; border-radius: var(--radius-16); background: var(--color-line); font-size: var(--font-size-13); color: var(--color-ink); }
  /* a failure stands at the right of the top line; pressing it puts it away */
  .failure { position: absolute; right: var(--top-edge); top: 24px; max-width: min(760px, 48%); margin: 0;
    color: var(--color-danger); font-size: var(--font-size-14); line-height: 1.5; text-align: right; cursor: pointer; animation: nx-open .4s var(--e); }
  .failure::after { content: '  ×'; color: var(--color-ink-faint); }
  @media (max-width: 1400px) { .failure { max-width: 44%; font-size: var(--font-size-13); } }
  @keyframes nx-open { from { opacity: 0; transform: translateY(14px); } }
`,It=y`
  :host {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-stage); color: var(--color-ink); isolation: isolate; font-size: var(--font-size-14); line-height: 1.5;
    --e: cubic-bezier(.2, .8, .2, 1);
    /* the inset of the top line and the room for the side column, by page width (old @media max-width:1400px) */
    --edge: 56px; --side: min(500px, 30cqw); --wall-left: 150px; --wall-gap: 330px; --wall-room: 190px; --wall-fill: 46cqh;
    --top-edge: max(56px, calc(50% - 1020px + 56px)); --top-left: var(--top-edge); --rows-left: var(--wall-left);
  }
  @media (max-width: 1400px) { :host { --edge: 36px; --wall-left: 120px; --wall-gap: 190px; --wall-room: 180px; --wall-fill: 40cqh; } }
  /* The app's floating side menu: the top line and the names stand clear of it (old src/sidebar-island.css: 84px, 198px). */
  @media (min-width: 721px) and (min-height: 860px) { :host { --top-left: 84px; } }
  @media (min-width: 1401px) and (min-height: 860px) { :host { --rows-left: 198px; } }
  /* Painted in page order (no z-index): the light, the names and the side, the top line, then the busy and failure lines. */
  .bg { position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(900px 700px at 18% 60%, var(--color-nodes-light-1), transparent 70%), radial-gradient(700px 600px at 85% 10%, var(--color-nodes-light-2), transparent 70%); }

  /* the top line: the screen's name, the environment, the filters */
  .top { position: absolute; left: var(--top-left); right: var(--top-edge); top: 26px;
    display: flex; gap: 22px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  @media (max-width: 1400px) { .top { gap: 14px; } }
  .top > b { flex: none; color: var(--color-ink); font-weight: var(--weight-medium); white-space: nowrap; }
  .filters { flex: none; display: flex; gap: 18px; margin-left: 14px; transition: opacity var(--duration-base); }
  .filters button { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; transition: color var(--duration-fast); }
  .filters button:hover, .filters button[aria-pressed=true] { color: var(--color-ink); }
  .filters small { margin-left: 5px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }

  /* the wall of names */
  .work { position: absolute; top: 0; bottom: 0; left: 50%; width: min(100%, 2040px); transform: translateX(-50%); container-type: size; }
  .wall, .side { --fs: clamp(var(--font-size-wall-min), min(calc(var(--wall-fill) / (var(--n) + 1.4)), calc((100cqw - var(--wall-gap) - var(--side)) / (var(--len) * .6))), var(--font-size-wall-max)); }
  .wall { position: absolute; inset: 84px 0 0 0; transition: filter .5s, opacity .5s; }
  .rows { height: 100%; overflow-y: auto; scrollbar-width: none; padding: 8cqh 0 26cqh var(--rows-left);
    mask: linear-gradient(transparent, var(--color-ink) 9%, var(--color-ink) 80%, transparent); }
  .row { position: relative; display: flex; align-items: baseline; gap: 22px; width: max-content; max-width: calc(100cqw - var(--wall-room) - var(--side)); padding: 5px 0;
    --o: var(--color-node-local); --c: var(--o); }
  .row[data-source=git] { --o: var(--color-node-git); }
  .row[data-source=registry] { --o: var(--color-violet); }
  .row[data-review] { --c: var(--color-attention); }
  :host([data-enter]) .row { animation: nx-in .7s var(--e) both; animation-delay: calc(var(--i) * 55ms); }
  @keyframes nx-in { from { opacity: 0; transform: translateY(18px); } }
  .name { min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-align: start; cursor: pointer; }
  .name strong { display: block; font-size: var(--fs); font-weight: var(--weight-bold); letter-spacing: -.035em; line-height: 1.12; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: letter-spacing .45s var(--e);
    background: linear-gradient(100deg, var(--color-ink) 0 42%, var(--color-glow-warm) 48%, var(--c) 50%, var(--color-glow-warm) 52%, var(--color-ink) 58% 100%);
    background-size: 260% 100%; background-position: 130% 0; background-clip: text; -webkit-text-fill-color: transparent; }
  .row:hover .name strong { letter-spacing: -.02em; animation: nx-sweep 2.6s linear infinite; }
  @keyframes nx-sweep { from { background-position: 130% 0; } to { background-position: -130% 0; } }
  .meta { display: flex; gap: 14px; align-items: baseline; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .meta .version { font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-muted); }
  .meta .origin { color: var(--o); opacity: .92; }
  .meta .origin::before { content: ''; display: inline-block; width: 14px; height: 2px; margin-right: 7px; vertical-align: middle; border-radius: var(--radius-4); background: currentcolor; }
  .meta .flag { color: var(--color-attention); }
  .meta .awiw { color: var(--color-ink); }
  /* the line before the name: a switch; light runs along it while the node is on */
  .pw { position: absolute; right: calc(100% + 18px); top: 50%; width: 96px; height: 22px; transform: translateY(-50%); }
  @media (max-width: 1400px) { .pw { width: 72px; } }
  .pw::before { content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: linear-gradient(90deg, transparent, var(--c)); opacity: .55; transition: opacity .4s; }
  .pw::after { content: ''; position: absolute; top: 50%; left: 0; width: 34px; height: 3px; margin-top: -1.5px; border-radius: var(--radius-4);
    background: linear-gradient(90deg, transparent, var(--c) 70%, var(--color-glow-warm)); filter: drop-shadow(0 0 6px var(--c));
    animation: nx-run var(--pd, 2.8s) linear infinite; animation-delay: var(--dl, 0s); }
  @keyframes nx-run { from { left: -10px; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } to { left: 66px; opacity: 0; } }
  .pw:hover::before { opacity: 1; }
  .pw:disabled { opacity: 1; }
  .row[data-off] .name strong { animation: none; background: none; -webkit-text-fill-color: transparent; -webkit-text-stroke: 1px var(--color-ink-faint); }
  .row[data-off] .pw::after { animation: none; opacity: 0; }
  .row[data-off] .pw::before { opacity: .18; background: var(--color-ink); }
  .row[data-off] .meta { opacity: .6; }
  .empty { font-size: var(--font-size-20); font-weight: var(--weight-light); color: var(--color-ink-subtle); }
  /* the app's "reduce motion": the light stands still and names arrive at once */
  :host-context([data-motion=reduced]) :is(.row, .row:hover .name strong, .reading, .one) { animation: none; }
  :host-context([data-motion=reduced]) .pw::after { animation: none; left: 30px; }
  /* many nodes: one strip that swells where the pointer is */
  :host([data-many]) .rows { padding-top: 19cqh; padding-bottom: 34cqh; }
  :host([data-many]) .strip { position: relative; height: calc(var(--n) * 40px); --fs: var(--font-size-28); }
  :host([data-many]) .row { position: absolute; left: 0; top: calc(var(--k) * 40px); height: 40px; align-items: center; padding: 0; animation: none; transform-origin: left center; will-change: transform; }
  @media (max-width: 1400px) {
    .row { flex-direction: column; align-items: flex-start; gap: 0; padding: 4px 0 8px; }
    .meta { font-size: var(--font-size-12); }
    .pw { top: calc(var(--fs) * .56 + 4px); }
    :host([data-many]) .row { flex-direction: row; align-items: center; gap: 16px; padding: 0; }
    :host([data-many]) .pw { top: 50%; }
  }

  /* the right side: find and bring in, what was taken out, the last operation */
  .side { position: absolute; right: calc(var(--edge) + 16px); top: 19cqh; bottom: 0; width: calc(var(--side) + 12px); margin-right: -6px; padding: 0 6px 60px; scroll-padding-block: 8px; overflow-y: auto; scrollbar-width: none; transition: opacity .4s; }
  @media (max-width: 1400px) { :host { --side: min(340px, 32cqw); } .side { right: 36px; } }
  h4.label, .history-head h3 { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); margin-bottom: 14px; }
  .find { display: block; width: 100%; height: 64px; padding: 0 24px; border: 0; outline: 0; border-radius: var(--radius-16); appearance: none;
    background: var(--color-line); color: var(--color-ink); font-family: var(--font-family-ui); font-size: var(--font-size-13); line-height: 1; transition: background var(--duration-fast); }
  .find:focus { background: var(--color-line-strong); }
  .find::placeholder { color: var(--color-ink-faint); }
  .find::-webkit-search-cancel-button { display: none; }
  @media (max-width: 1400px) { .find { height: 52px; padding: 0 18px; font-size: var(--font-size-16); border-radius: var(--radius-16); } }
  .lime { display: inline-flex; align-items: center; height: 46px; margin-top: 14px; padding: 0 22px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent);
    font-size: var(--font-size-14); font-weight: var(--weight-bold); transition: transform .3s var(--e), filter var(--duration-fast); }
  .lime:hover:not(:disabled) { transform: translateY(-2px); filter: brightness(1.06); }
  .lime.wide { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 46px; }
  .hint { margin-top: 14px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
  .link { display: inline-block; font-size: var(--font-size-14); color: var(--color-node-git); }
  .link:hover { color: var(--color-ink); }
  .browse { margin-top: 10px; }
  .kind { display: flex; gap: 16px; align-items: baseline; margin-top: 16px; font-size: var(--font-size-14); color: var(--color-node-git); }
  .kind .browse { margin-left: auto; margin-top: 0; }
  .input-row { display: flex; gap: 12px; align-items: flex-end; margin-top: 14px; }
  .input-row label { flex: 1; }
  .soft { height: 46px; padding: 0 16px; border-radius: var(--radius-12); background: var(--color-line); font-size: var(--font-size-14); white-space: nowrap; }
  label.field { display: block; }
  label.field > span { display: block; margin: 10px 0 6px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  label.field input { display: block; width: 100%; height: 46px; padding: 0 16px; border: 0; outline: 0; border-radius: var(--radius-12); appearance: none;
    background: var(--color-line); color: var(--color-ink); font-family: var(--font-family-ui); font-size: var(--font-size-14); line-height: 1; }
  details.more { margin-top: 16px; }
  details.more > summary { list-style: none; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color var(--duration-fast); }
  details.more > summary::-webkit-details-marker { display: none; }
  details.more > summary:hover { color: var(--color-ink); }
  details.more p { margin-top: 8px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-subtle); }
  /* where the new node will go: only the line and the full path (the folder and the help are for screen readers' order only) */
  .destination { display: grid; margin-top: 18px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .destination > :is(span:first-child, code, p:not(.path-error)) { display: none; }
  .destination strong { margin-top: 4px; font-family: var(--font-family-mono); font-size: var(--font-size-14); line-height: 1.55; font-weight: var(--weight-regular); color: var(--color-ink); word-break: break-all; }
  .path-error { margin-top: 8px; font-size: var(--font-size-14); color: var(--color-danger); }
  form > .lime { margin-top: 22px; }
  .state { margin-top: 16px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .packages { margin-top: 6px; max-height: 36cqh; overflow-y: auto; scrollbar-width: none; }
  .packages button { display: block; width: 100%; padding: 8px 0; }
  .packages strong { display: block; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.25; color: var(--color-ink-muted); transition: color var(--duration-fast); overflow-wrap: anywhere; }
  .packages button:hover strong { color: var(--color-ink); }
  .packages small { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .package { margin-top: 16px; }
  .package-head { display: flex; gap: 14px; align-items: baseline; }
  .package-head h3 { flex: 1; min-width: 0; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.2; overflow-wrap: anywhere; }
  .package-head button { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .intro { margin-top: 8px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
  .package-facts { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 5px 14px; margin-top: 12px; font-size: var(--font-size-13); }
  .package-facts dt { color: var(--color-ink-subtle); }
  .package-facts dd { color: var(--color-ink); word-break: break-all; }
  .versions { margin-top: 14px; }
  .versions > span { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); margin-bottom: 6px; }
  .versions > div { display: flex; flex-wrap: wrap; gap: 4px 16px; max-height: 92px; overflow-y: auto; scrollbar-width: none; }
  .versions button { font: var(--font-size-14) var(--font-family-mono); color: var(--color-ink-subtle); padding: 3px 0; transition: color var(--duration-fast); }
  .versions button:hover:not(:disabled) { color: var(--color-ink); }
  .versions button[aria-pressed=true] { color: var(--color-node-git); }
  .versions small { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }
  .version-info { margin-top: 12px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .version-info summary { color: var(--color-ink-subtle); cursor: pointer; }
  .package-actions { display: flex; gap: 16px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .package-actions .lime { margin-left: auto; }
  .check { display: flex; gap: 8px; align-items: center; margin-top: 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .away { margin-top: 7cqh; }
  .away-row { display: flex; gap: 16px; align-items: baseline; padding: 5px 0; }
  .away-row > span { min-width: 0; margin-right: auto; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.03em; -webkit-text-stroke: 1px var(--color-ink-faint); color: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  @media (max-width: 1400px) { .away-row > span { font-size: var(--font-size-18); } }
  .away-row button { font-size: var(--font-size-13); color: var(--color-node-git); white-space: nowrap; }
  .away-row button.ask { color: var(--color-ink-muted); }
  .away-row button.purge, .away-row em { color: var(--color-danger); }
  .away-row em { font-size: var(--font-size-13); font-style: normal; white-space: nowrap; }
  .last { margin-top: 6cqh; }
  .more-line { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: baseline; margin-top: 5cqh; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .more-line strong { font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  .more-line small { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); margin-left: 6px; }
  .more-line p { flex-basis: 100%; font-size: var(--font-size-13); }

  /* one node, opened where it stands */
  :host([data-open]) .wall { filter: blur(9px); opacity: .22; pointer-events: none; }
  :host([data-open]) :is(.side, .filters) { opacity: 0; pointer-events: none; }
  .one { position: absolute; inset: 0; padding: 17cqh 120px 40px var(--wall-left); overflow-y: auto; scrollbar-width: none; animation: nx-open .5s var(--e); }
  @media (max-width: 1400px) { .one { padding: 15cqh 48px 30px 120px; } }
  .back { position: absolute; left: var(--edge); top: 84px; font-size: var(--font-size-13); color: var(--color-ink-muted); transition: color var(--duration-fast); }
  .back:hover { color: var(--color-ink); }
  .one h3.title { --title: min(var(--font-size-node-title-max), calc((100cqw - 300px) / (var(--len) * .6))); font-size: var(--title);
    font-weight: var(--weight-bold); letter-spacing: -.05em; line-height: 1; white-space: nowrap; color: var(--color-ink); }
  .one[data-off] h3.title { -webkit-text-stroke: 1.5px var(--color-ink-faint); color: transparent; }
  .one { --o: var(--color-node-local); }
  .one[data-source=git] { --o: var(--color-node-git); }
  .one[data-source=registry] { --o: var(--color-violet); }
  .switch-line { display: flex; align-items: center; gap: 18px; margin-top: 26px; }
  .sw { position: relative; flex: none; width: 74px; height: 38px; border-radius: var(--radius-pill); background: var(--color-line-strong); transition: background var(--duration-base); }
  .sw::after { content: ''; position: absolute; left: 5px; top: 5px; width: 28px; height: 28px; border-radius: 50%; background: var(--color-ink-muted);
    transition: transform .35s var(--e), background var(--duration-base), box-shadow var(--duration-base); }
  .sw[aria-checked=true] { background: color-mix(in srgb, var(--o) 24%, transparent); color: var(--o); }
  .sw[aria-checked=true]::after { transform: translateX(36px); background: var(--o); box-shadow: var(--shadow-glow-wide); }
  .switch-line b { font-size: var(--font-size-20); font-weight: var(--weight-medium); white-space: nowrap; }
  .switch-line small { font-size: var(--font-size-14); line-height: 1.5; color: var(--color-ink-muted); max-width: 560px; }
  .body { display: grid; grid-template-columns: minmax(0, 560px) minmax(0, 420px); gap: 90px; margin-top: 54px; }
  @media (max-width: 1400px) { .body { gap: 44px; margin-top: 36px; } }
  .facts { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 9px 18px; font-size: var(--font-size-16); line-height: 1.5; }
  .facts dt { font-size: var(--font-size-14); color: var(--color-ink-subtle); }
  .facts dd { color: var(--color-ink); word-break: break-all; }
  .facts code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.5; }
  .facts a { color: var(--color-node-git); }
  .notice, .source-help { margin-top: 22px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); max-width: 540px; }
  .notice, .source-help.warning { color: var(--color-attention); }
  .change-actions { display: flex; gap: 16px; align-items: baseline; margin-top: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .change-actions button { font-size: var(--font-size-14); color: var(--color-ink); }
  .included { margin-top: 24px; }
  .included h4 { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); margin-bottom: 8px; }
  .included span { display: inline-block; margin: 0 12px 4px 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .does .actions button, .own button.act { display: block; padding: 9px 0; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink); transition: color var(--duration-fast), transform .3s var(--e); }
  .does .actions button:hover:not(:disabled), .own button.act:hover:not(:disabled) { transform: translateX(8px); }
  .does .run { margin-top: 18px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); max-width: 420px; }
  .does .run button { margin-left: 8px; font-size: var(--font-size-14); color: var(--color-node-git); }
  .own { margin-top: 30px; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .own strong { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); }
  .own .act { flex-basis: 100%; }
  .node-history { margin-top: 30px; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .node-history > div { display: flex; gap: 12px; align-items: baseline; padding: 2px 0; }
  .node-history a { display: inline-block; margin-top: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }

  /* while the installation is being read */
  .reading, .wait-error { position: absolute; left: var(--wall-left); top: 22cqh; }
  .reading { font-size: var(--font-size-28); font-weight: var(--weight-light); color: var(--color-ink); animation: nx-breathe 2.6s ease-in-out infinite; }
  @media (max-width: 1400px) { .reading { font-size: var(--font-size-22); } }
  @keyframes nx-breathe { 0%, 100% { opacity: .38; } 50% { opacity: .9; } }
  .wait-error { max-width: 560px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); }

  /* tall pages: the names and the side column sit in the middle (old @container min-height:1300px) */
  @container (min-height: 1300px) {
    :host(:not([data-many])) .rows { padding-top: calc(50cqh - 84px - var(--n) * (var(--fs) * 1.12 + 10px) / 2 - 3cqh); }
    :host(:not([data-many])) .side { top: calc(50cqh - var(--n) * (var(--fs) * 1.12 + 10px) / 2 - 3cqh); }
    .one { padding-top: calc(50cqh - 330px); }
    h4.label, .history-head h3 { font-size: var(--font-size-14); }
    .find { height: 76px; font-size: var(--font-size-28); border-radius: var(--radius-24); padding: 0 28px; }
    .hint, .browse .link, .kind { font-size: var(--font-size-16); }
    .away-row > span { font-size: var(--font-size-28); }
    .away-row button, .history-head a { font-size: var(--font-size-16); }
    .meta { font-size: var(--font-size-16); }
    .meta .version { font-size: var(--font-size-14); }
  }
`;var _e=class extends z{static properties={items:{attribute:!1},current:{attribute:!1},open:{state:!0}};pick=()=>{};constructor(){super(),this.items=[],this.current=null,this.open=!1}static styles=[R,V,y`
    :host { display: inline-block; position: relative; flex: none; font-size: var(--font-size-13); color: inherit; white-space: nowrap; }
    .name { font-size: var(--font-size-13); color: inherit; }
    .name:disabled { opacity: 1; }
    .list { position: absolute; left: -14px; top: calc(100% + 8px); display: grid; gap: 2px; min-width: 220px; padding: 10px 14px;
      border-radius: var(--radius-16); background: var(--color-raised-2); backdrop-filter: blur(18px); }
    .list button { padding: 6px 0; font-size: var(--font-size-13); color: var(--color-ink-muted); text-align: left; white-space: nowrap;
      transition: color var(--duration-fast), transform var(--duration-fast); }
    .list button:hover { color: var(--color-ink); transform: translateX(3px); }
    .list button[aria-pressed=true] { color: var(--color-accent); }
  `];connectedCallback(){super.connectedCallback(),document.addEventListener("pointerdown",this.outside)}disconnectedCallback(){super.disconnectedCallback(),document.removeEventListener("pointerdown",this.outside)}outside=e=>{this.open&&!e.composedPath().includes(this)&&(this.open=!1)};choose(e){this.open=!1,e!==this.current?.id&&this.pick(e)}render(){let e=this.items.length>1;return r`<button type="button" class="bare name" aria-expanded=${String(this.open)} ?disabled=${!e} @click=${()=>{this.open=!this.open}}>${this.current?.name||"ComfyUI"}${e?" ▾":""}</button>
      ${e&&this.open?r`<span class="list">${this.items.map(o=>r`<button type="button" class="bare" aria-pressed=${String(o.id===this.current?.id)} @click=${()=>this.choose(o.id)}>${o.name||o.id}</button>`)}</span>`:c}`}};customElements.define("awiw-comfy-env-picker",_e);var Nt=(t,e)=>{let o=W(t,e);return`${o.version||n("versionNotDeclared")}${o.short?` (${o.short})`:""}`};function X(t,e,o,a,i){let s=ve(t,e,o,a);if(!s)return c;if(s.ready)return r`<p class="ready">${n("readyToApply")}</p>`;let d=s.messageKey?n(s.messageKey):s.message;return r`<div class="notice" role="status" title=${d}><span>${d}</span>${s.go?r`
    <button type="button" class="bare link go" @click=${()=>i(s.go)}>${n(s.go==="launcher"?"goLauncher":"goConsole")}</button>`:c}</div>`}var Je=class extends z{static properties={plan:{attribute:!1},operation:{attribute:!1},leaf:{},busy:{type:Boolean},error:{}};constructor(){super(),this.plan=null,this.operation={},this.leaf="custom-nodes",this.busy=!1,this.error=""}static styles=[R,ie,y`
    :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
    .link { color: var(--color-node-git); }
    .go::after { content: ' →'; }
    .ready { margin: 0 0 12px; color: var(--color-success); }
    .notice { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 12px; color: var(--color-attention); }
    .error { margin: 0 0 12px; color: var(--color-attention); }
    h3 { margin: 10px 0 12px; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.15; overflow-wrap: anywhere; }
    :host([plain]) h3 { font-size: var(--font-size-36); }
    .what { margin: 0 0 18px; font-size: var(--font-size-16); line-height: 1.6; color: var(--color-ink); }
    .small, code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .small { margin: 0 0 8px; }
    h4 { margin: 16px 0 6px; font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .12em; color: var(--color-ink-subtle); }
    ul { margin: 14px 0; padding: 0 0 0 18px; color: var(--color-ink-muted); }
    ul:empty { display: none; }
    .warn { color: var(--color-attention); }
    details { margin: 8px 0; }
    pre { margin: 6px 0; max-height: 220px; overflow: auto; font-family: var(--font-family-mono); font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
    footer { display: flex; align-items: center; justify-content: flex-end; gap: var(--spacing-24); margin-top: var(--spacing-24); }
    footer .first { margin-right: auto; }
  `];render(){let e=this.plan;if(!e)return r`<awiw-dialog></awiw-dialog>`;let o=Be(e),a=vt(e),i=this.operation,s=q(i)||K(i,e),d=K(i,e)?n("stopAndUpdate"):o?n(`${o.key}Go`):n("apply");return this.toggleAttribute("plain",!!o),r`<awiw-dialog open heading=${o?"":n("review")} close-label=${n("close")} size=${o?"small":"normal"} ?busy=${this.busy}
        @awiw-close=${l=>{l.stopPropagation(),w(this,"review-close",{})}}>
      <slot></slot>
      ${X(i,e,this.leaf,!0,l=>w(this,"review-go",{where:l}))}
      ${this.error?r`<p class="error" role="alert">${this.error}</p>`:c}
      <h3>${o?n(o.key,{name:o.name}):U(e.description)}</h3>
      ${o?r`<p class="what">${n(`${o.key}Help`)}</p>`:r`<p class="small">${n("target")}: ${e.destination||e.target||e.root}</p>`}
      ${e.archiveSha256?r`<p class="small">${n("exactVersion")}: ${e.version} · ${((e.archiveBytes??0)/1024**2).toFixed(1)} MiB</p><code>SHA-256 ${e.archiveSha256}</code>`:c}
      ${e.targets?.length?r`<h4>${n("reviewTargets",{count:e.targets.length})}</h4>${e.targets.map(l=>{let p=be(l);return r`<details><summary>${l.name} · ${Nt(l.installedVersion,l.installedRevision)}${p.moves?` → ${Nt(l.latestVersion,l.latestRevision)}`:""}</summary><pre>${(l.changed||[]).join(`
`)}</pre></details>`})}`:c}
      ${a.length||e.dependencies?.length?r`<details><summary>${n("dependencies")}</summary>
        ${e.dependencies?.length?r`<pre>${e.dependencies.join(`
`)}</pre>`:c}
        ${a.map(l=>r`<strong>${l.path}</strong><pre>${l.text}</pre>`)}</details>`:c}
      <ul>${ft(e).map(l=>r`<li>${l}</li>`)}</ul>
      ${e.runInstallScript||e.targets?.some(l=>l.runInstallScript)?r`<p class="warn">${n("recoveryScope")}</p>`:c}
      <details><summary>${n("commands")}</summary><pre>${(e.commands||[]).map(l=>l.join(" ")).join(`
`)}</pre></details>
      <footer>
        <button type="button" class="word first" ?disabled=${this.busy} @click=${()=>w(this,"review-refresh",{})}>${n("refreshReadiness")}</button>
        <button type="button" class="word" @click=${()=>w(this,"review-close",{})}>${n("cancel")}</button>
        <button type="button" class="primary" ?disabled=${this.busy||!s} @click=${()=>w(this,"review-apply",{planId:e.id,stopRuntime:K(i,e)})}>${d}</button>
      </footer>
    </awiw-dialog>`}};customElements.define("awiw-comfy-review",Je);var Pt={local_changes:"sourceLocalChangesBlocker",detached_head:"sourceDetachedBlocker"},je=class extends z{static properties={nodeId:{attribute:!1},name:{},receipt:{attribute:!1},loading:{type:Boolean},error:{},present:{type:Boolean},canRemove:{type:Boolean},operation:{attribute:!1}};constructor(){super(),this.nodeId="",this.name="",this.receipt=null,this.loading=!1,this.error="",this.present=!0,this.canRemove=!1,this.operation={}}static styles=[R,ie,y`
    :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
    :where(button.bare:disabled) { opacity: .35; cursor: default; }
    .go::after { content: ' →'; }
    .link { color: var(--color-node-git); }
    .body { display: grid; grid-template-columns: minmax(0, 300px) minmax(0, 1fr); gap: 40px; height: min(520px, calc(100dvh - 300px)); }
    @media (max-width: 1400px) { .body { grid-template-columns: minmax(0, 230px) minmax(0, 1fr); gap: 26px; } }
    aside { min-height: 0; overflow-y: auto; scrollbar-width: none; }
    dl { display: grid; grid-template-columns: 80px minmax(0, 1fr); gap: 6px 12px; margin: 0; font-size: var(--font-size-14); }
    dt { color: var(--color-ink-subtle); }
    dd { margin: 0; color: var(--color-ink); }
    code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); overflow-wrap: anywhere; }
    section { margin-top: 22px; }
    h3 { margin: 0 0 6px; font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .12em; color: var(--color-ink-subtle); }
    h3 small { margin-left: 6px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-muted); }
    ul { margin: 0; padding: 0; list-style: none; }
    li { padding: 2px 0; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
    .blockers li { color: var(--color-attention); }
    .diff { min-height: 0; display: flex; flex-direction: column; margin: 0; }
    .diff header { display: flex; align-items: baseline; gap: 16px; }
    .diff header button { margin-left: auto; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    pre { flex: 1; min-height: 0; margin: 4px 0 0; padding: 16px 18px; border-radius: var(--radius-16); background: var(--color-line); outline: 0;
      font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; scrollbar-width: thin; }
    [data-diff=header] { color: var(--color-node-git); }
    [data-diff=added] { color: var(--color-success); }
    [data-diff=removed] { color: var(--color-danger); }
    .note, .muted { margin: 8px 0 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    .error { color: var(--color-attention); }
    footer { display: flex; align-items: center; gap: 28px; margin-top: 18px; }
    @media (max-width: 1400px) { footer { flex-wrap: wrap; gap: 12px 24px; } }
    .next { flex: 1; min-width: 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
    .next p { margin: 0; }
    .notice { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--color-attention); }
    .ready { margin: 0; color: var(--color-success); }
    .actions { display: flex; align-items: center; gap: 24px; }
  `];save(){let e=this.receipt;if(!e||!qe(e))return;let o=document.createElement("a");o.href=URL.createObjectURL(new Blob([e.patch],{type:"text/x-diff;charset=utf-8"})),o.download=Ct(e.name||this.name||e.nodeId),o.click(),setTimeout(()=>URL.revokeObjectURL(o.href),1e3)}recoveryNotice(){return this.canRemove?q(this.operation)?c:this.operation.blocker?.kind==="runtime"?r`<div class="notice"><span>${n("sourceStopFirst")}</span>
      <button type="button" class="bare link go" @click=${()=>w(this,"review-go",{where:"launcher"})}>${n("goLauncher")}</button></div>`:X(this.operation,null,"custom-nodes",!1,e=>w(this,"review-go",{where:e})):r`<p>${n("sourceRecoveryUnavailable")}</p>`}files(e,o,a){return r`<section><h3>${n(e)} <small>${a?o.length:n("sourceUnverified")}</small></h3>${o.length?r`<ul>${o.map(i=>r`<li><code>${i}</code></li>`)}</ul>`:c}</section>`}body(e){let o=e.sourceKind==="git",a=e.trackedChanges,i=e.untrackedChanges,s=e.blockers.map(l=>({code:l.code,text:Pt[l.code]?n(Pt[l.code]):l.message||l.code})),d=e.patchUnavailableReason||n(e.patchTruncated||e.changesTruncated?"sourcePatchTruncated":e.patchComplete===!1?"sourcePatchUnavailable":"sourcePatchScope");return r`<div class="body"><aside>
        <dl><dt>${n("revision")}</dt><dd><code title=${e.head||""}>${e.head?.slice(0,12)||"—"}</code></dd>
          <dt>${n("source")}</dt><dd>${o?e.branch||n("sourceDetachedShort"):n("sourceLocalFolder")}</dd></dl>
        ${this.files("sourceTrackedFiles",a,o)}${this.files("sourceUntrackedFiles",i,o)}
        ${o&&!a.length&&!i.length?r`<p class="muted">${n("sourceNoFiles")}</p>`:c}
        ${s.length?r`<section class="blockers"><h3>${n("sourceBlockedTitle")}</h3><ul>${s.map(l=>r`<li data-blocker=${l.code}>${l.text}</li>`)}</ul></section>`:c}
      </aside>
      <section class="diff"><header><h3>${n("sourcePatch")}</h3><button type="button" class="bare" @click=${()=>w(this,"source-refresh",{})}>${n("refresh")}</button></header>
        ${e.patch?r`<pre tabindex="0" aria-label=${n("sourcePatch")}>${e.patch.split(`
`).map((l,p)=>r`${p?`
`:""}<span data-diff=${Rt(l)}>${l}</span>`)}</pre>`:r`<p class="muted">${n("sourceNoPatch")}</p>`}
        <p class="note">${d}</p></section></div>`}render(){let e=this.receipt,o=this.operation,a=!!(e&&this.present);return r`<awiw-dialog open size="wide" heading=${`${n("sourceReviewTitle")} · ${e?.name||this.name||this.nodeId}`} close-label=${n("close")}
        @awiw-close=${i=>{i.stopPropagation(),w(this,"source-close",{})}}>
      ${this.loading?r`<p class="muted" role="status">${n("sourceLoading")}</p>`:this.error?r`<p class="error" role="alert">${this.error}</p><button type="button" class="word" @click=${()=>w(this,"source-refresh",{})}>${n("refresh")}</button>`:e?this.body(e):c}
      <footer><div class="next"><p>${n("sourceRecoveryHelp")}</p>${this.recoveryNotice()}</div>
        <div class="actions">
          <button type="button" class="word" ?disabled=${!a||!e||!qe(e)} @click=${()=>this.save()}>${n("sourceDownloadPatch")}</button>
          <button type="button" class="word" ?disabled=${!a||!(this.canRemove&&x(o)&&q(o))} @click=${()=>w(this,"source-recovery",{})}>${n("sourceRecoveryReview")}</button>
          <button type="button" class="primary" ?disabled=${!a||!e?.canUpdate||!x(o)} @click=${()=>w(this,"source-update",{})}>${n("update")}</button>
        </div></footer>
    </awiw-dialog>`}};customElements.define("awiw-comfy-source",je);var oo=()=>({git:{source:"",name:"",advanced:!1},local:{source:"",name:"",advanced:!1}}),Z=class extends z{static properties={context:{attribute:!1},management:{state:!0},jobs:{state:!0},operation:{state:!0},busy:{state:!0},failure:{state:!0},filter:{state:!0},search:{state:!0},kind:{state:!0},drafts:{state:!0},opened:{state:!0},registry:{state:!0},pkg:{state:!0},version:{state:!0},script:{state:!0},plan:{state:!0},source:{state:!0},purgeAsk:{state:!0},picking:{state:!0},view:{state:!0},now:{state:!0},pack:{state:!0},packOpen:{state:!0}};static styles=[R,V,It,$e,Ut];leave=new AbortController;stops=[];lensY=null;entered=!1;clock=0;constructor(){super(),this.management={data:null,error:null},this.jobs=[],this.operation=null,this.busy="",this.failure="",this.filter="all",this.search="",this.kind="",this.drafts=oo(),this.opened="",this.registry={state:"idle",query:"",results:[]},this.pkg=null,this.version=null,this.script=!1,this.plan=null,this.source=null,this.purgeAsk="",this.picking=!1,this.view={selected:"",followed:new Set,dismissed:new Set,historyClosed:!1},this.now=Date.now(),this.pack=null,this.packOpen=!1}get environmentId(){return this.context.environment()?.id??""}connectedCallback(){super.connectedCallback(),this.leave.signal.aborted&&(this.leave=new AbortController);let e=this.environmentId;this.stops=[$(e).subscribe(o=>{this.management=o,o.data&&(this.operation=o.data.operation??this.operation,o.data.jobs&&(this.jobs=o.data.jobs))}),N(e).subscribe(({data:o})=>{if(!o)return;let a=o.jobs??[];we(this.jobs,a)&&!a.some(f)&&$(e).nudge(),this.jobs=a,o.operation&&(this.operation=o.operation)}),se(e).subscribe(({data:o})=>{this.pack=o})],document.addEventListener("keydown",this.onKey),this.clock=window.setInterval(()=>{this.jobs.some(f)&&(this.now=Date.now())},1e3)}disconnectedCallback(){super.disconnectedCallback();for(let e of this.stops)e();this.stops=[],this.leave.abort(),clearInterval(this.clock),document.removeEventListener("keydown",this.onKey)}onKey=e=>{e.key==="Escape"&&this.opened&&!this.plan&&!this.source&&(this.opened="")};get op(){return fe(this.operation,this.plan?.operation,this.management.data?.operation)}async run(e,o){if(this.busy)return;let a=this.leave.signal;this.busy=e,this.failure="";try{await o(a)}catch(i){!a.aborted&&!O(i)&&(this.failure=J(i).message||n("error"))}finally{a.aborted||(this.busy="")}}async reviewPlan(e){x(this.op)&&await this.run("preparingReview",async o=>{let a=await ce(this.environmentId,{...e,runInstallScript:this.script});o.aborted||(this.plan=a,a.operation&&(this.operation=a.operation))})}async applyPlan(e,o){let a=this.plan,i=S(a);await this.run("applying",async s=>{let d=await de(this.environmentId,e,o);s.aborted||(d?.id&&(this.view={...this.view,followed:new Set([...this.view.followed,d.id]),historyClosed:!1},this.jobs=[...this.jobs.filter(l=>l.id!==d.id),d],f(d)&&(this.operation={...this.op,canReview:!1,canApply:!1,blocker:{kind:"management"}})),this.plan=null,this.context.toast(n("running")),i==="updates"?this.context.navigate("comfy","updates"):$(this.environmentId).nudge())})}refreshReadiness(){N(this.environmentId).nudge()}async searchFor(e){this.registry={state:"searching",query:e,results:[]},this.pkg=null,this.version=null,this.script=!1,await this.run("waiting",async o=>{try{let a=$t(await tt(this.environmentId,e,o));!o.aborted&&this.registry.query===e&&(this.registry={state:"complete",query:e,results:a})}catch(a){throw!o.aborted&&this.registry.query===e&&(this.registry={...this.registry,state:"failed"}),a}})}async openPackage(e){this.pkg=null,this.version=null,this.script=!1,await this.run("waiting",async o=>{let a=await ot(this.environmentId,e,o);if(o.aborted)return;this.pkg=a;let i=a.versions.find(xe)??a.versions[0];i&&(this.version=await Re(this.environmentId,e,i.version,o))})}async pickVersion(e){let o=this.pkg?.node.id;o&&await this.run("waiting",async a=>{let i=await Re(this.environmentId,o,e,a);!a.aborted&&this.pkg?.node.id===o&&(this.version=i)})}async openSource(e){if(this.plan||this.busy)return;if(!this.nodes.some(a=>a.id===e)){this.context.toast(n("sourceMissingNode"));return}let o=this.leave.signal;this.source={nodeId:e,loading:!0,receipt:null,error:""};try{let a=await at(this.environmentId,e,o);if(o.aborted||this.source?.nodeId!==e)return;if(!zt(a,e))throw new Error(n("sourceInvalidReceipt"));this.source={nodeId:e,loading:!1,receipt:a,error:""}}catch(a){if(o.aborted||O(a)||this.source?.nodeId!==e)return;this.source={nodeId:e,loading:!1,receipt:null,error:a.message||n("sourceReadError")}}}async browse(){if(!(this.busy||this.picking)){this.picking=!0;try{let e=await this.context.chooseFolder({initialPath:this.drafts.local.source||this.management.data?.root||"",title:n("chooseNodeSource"),signal:this.leave.signal});if(this.leave.signal.aborted||!e)return;this.kind="local",this.drafts={...this.drafts,local:{...this.drafts.local,source:e}},this.search=e}finally{this.leave.signal.aborted||(this.picking=!1)}}}async purge(e){await this.run("purging",async o=>{await it(this.environmentId,e),!o.aborted&&(this.purgeAsk="",this.context.toast(n("purgeDone"),{kind:"success"}))})}typed(e){this.search=e;let o=he(e.trim());o==="git"||o==="local"?(this.kind=o,this.drafts={...this.drafts,[o]:{...this.drafts[o],source:mt(o,e.trim())}}):this.kind="",this.renderRoot.querySelector(".rows")?.scrollTo({top:0})}submitInstall(e){if(e.preventDefault(),this.busy||this.picking||!this.kind)return;let o=this.kind,a=this.drafts[o],i=a.source.trim(),s=Te({...this.management.data,kind:o,source:i,name:a.name,nodes:this.nodes});if(!s.valid||s.collision){this.failure=n(s.collision?"installFolderExists":"invalidInstallSource");return}this.reviewPlan({kind:o==="git"?"node-git-install":"node-local-install",[o==="git"?"repository":"source"]:i,...a.name.trim()?{name:a.name.trim()}:{}})}get nodes(){return this.management.data?.nodes??[]}lens(){let e=this.renderRoot.querySelector(".rows"),o=this.renderRoot.querySelector(".strip");if(!this.hasAttribute("data-many")||!e||!o)return;let a=e.getBoundingClientRect(),i=this.lensY??a.top+a.height*.4,s=e.currentCSSZoom??1,d=o.getBoundingClientRect().top;o.querySelectorAll(".row").forEach((l,p)=>{let u=ut(d,i,p,s);l.style.transform=u.transform,l.style.opacity=u.opacity,l.style.zIndex=u.z})}updated(){this.lens()}flags(e){return Fe(e).map(o=>r`<span class=${o.warning?"flag":""} title=${n(o.help)}>${n(o.label)}</span>`)}versionText(e,o){let a=W(e,o),i=a.version||n("versionNotDeclared");return r`<span title=${i+(a.hash?` · ${n("revision")}: ${a.hash}`:"")}>${a.version?i:c}${a.short?r` <span>(${a.short})</span>`:c}</span>`}origin(e){let o=dt(e);return r`<span class="origin">${o.key?n(o.key):o.text}</span>`}toggle(e,o){let a=e.capabilities??{},i=e.disabled?"enable":"disable";return r`<button type="button" role="switch" class="bare ${o}" aria-checked=${String(!e.disabled)} aria-label=${`${n(i)} ${e.name}`} title=${n(i)}
      ?disabled=${!!this.busy||!x(this.op)||!a[e.disabled?"canEnable":"canDisable"]}
      @click=${()=>this.reviewPlan({kind:`node-${i}`,name:e.id})}></button>`}row(e,o){let a=Fe(e).some(s=>s.warning&&s.label!=="nodeNameConflict"),i=Pe(e);return r`<div class="row" data-source=${Ie(e)} ?data-off=${e.disabled} ?data-review=${a}
        style=${`--i:${Math.min(o,16)};--k:${o};--pd:${(2.2+Ae(o,3)*1.8).toFixed(2)}s;--dl:-${(Ae(o,2)*4).toFixed(2)}s`}>
      ${this.toggle(e,"pw")}
      <button type="button" class="name" title=${ge(e)} @click=${()=>{this.opened=e.id}}><strong>${e.name}</strong></button>
      <span class="meta"><span class="version">${this.versionText(e.version,e.head)}</span>${this.origin(e)}
        ${i?r`<span>${n("included")} ${i.length}</span>`:c}
        ${me(e)?r`<span class="awiw">${n("awiwNodes")}</span>`:c}
        ${this.flags(e)}${e.disabled?r`<span>${n("disabled")}</span>`:c}</span>
    </div>`}packCard(){let e=this.pack,o=String(e?.state??"unknown"),a=!!e&&o!=="unknown",i=String(e?.installedVersion??""),s=String(e?.bundleVersion??""),d=a&&e?.runtime==="running"&&e?.loaded===!0,l=e?.checking?"waiting":o==="update-available"?"available":d?"packLoaded":o==="missing"?"packMissing":a?"packPresent":"notChecked",p=[i,s&&s!==i?`→ ${s}`:""].filter(Boolean).join(" "),u=String(e?.reason??"");return r`<strong>${n("awiwNodes")}${p?r` <small>${p}</small>`:c}</strong>${u?r`<p title=${u}>${u}</p>`:c}
      <span class="pill" data-status=${d?"complete":""} title=${n("awiwPackHelp")}>${n(l)}</span>
      <button type="button" class="bare act" @click=${()=>{this.packOpen=!0}}>${n("packInspect")}</button>`}readinessLine(){let e=ve(this.op,null,"custom-nodes");if(!e)return c;let o=e.messageKey?n(e.messageKey):e.message;return r`<span>${o}</span>${e.go?r`<button type="button" class="bare go" @click=${()=>this.context.navigate("comfy",e.go)}>${n(e.go==="launcher"?"goLauncher":"goConsole")}</button>`:c}`}detail(e){let o=e.capabilities??{},a=pt(e),i=Pe(e),s=xt(this.jobs,e),d=Ne(e.remote),l=a.files;return r`<div class="one" data-source=${Ie(e)} ?data-off=${e.disabled}
        @click=${p=>{p.target===p.currentTarget&&(this.opened="")}}>
      <button type="button" class="bare back" @click=${()=>{this.opened=""}}>← ${n("nxAll")}</button>
      <h3 class="title">${e.name}</h3>
      <div class="switch-line">${this.toggle(e,"sw")}<b>${n(e.disabled?"nxOff":"nxOn")}</b><small>${n(e.disabled?"nodeDisabledHelp":"nodeEnabledHelp")}</small></div>
      <div class="body"><div>
        <dl class="facts">
          ${e.remote?r`<dt>${n("repository")}</dt><dd>${d?r`<a href=${d} target="_blank" rel="noopener noreferrer">${ge(e)}</a>`:ge(e)}</dd>`:c}
          ${e.version||e.head||e.branch?r`<dt>${n("revision")}</dt><dd>${this.versionText(e.version,e.head)}${e.branch?` · ${e.branch}`:""}</dd>`:c}
          <dt>${n("source")}</dt><dd>${this.origin(e)}</dd>
          <dt>${n("location")}</dt><dd><code>${e.path}</code></dd>
          ${e.dependencies?.length?r`<dt>${n("dependencies")}</dt><dd>${e.dependencies.join(", ")}</dd>`:c}
        </dl>
        ${e.conflict?r`<p class="notice">${n("conflict")}</p>`:c}
        ${e.linked?r`<p class="notice">${n("linked")}</p>`:c}
        ${a.show?r`<section class="source-help ${a.warning?"warning":""}">${a.help?r`<p>${n(a.help)}</p>`:c}
          ${l.tracked.length||l.untracked.length?r`<details class="more"><summary>${n(l.tracked.length?"localFiles":"preservedLocalFiles",{count:l.tracked.length+l.untracked.length})}</summary>
            ${l.tracked.length?r`<p>${n("trackedFiles")}</p><p>${l.tracked.join(`
`)}</p>`:c}
            ${l.untracked.length?r`<p>${n("untrackedFiles")} · ${n("untrackedPreservationHelp")}</p><p>${l.untracked.join(`
`)}</p>`:c}
            ${e.changesTruncated?r`<p>${n("filesTruncated")}</p>`:c}</details>`:c}
          <div class="change-actions"><button type="button" class="bare go" @click=${()=>this.openSource(e.id)}>${n("reviewSourceChanges")}</button>${a.detached?r`<span>${n("sourceDetachedShort")}</span>`:c}</div></section>`:c}
        ${i?r`<section class="included"><h4>${n("included")} <small>${i.length}</small></h4><div>${i.map(p=>r`<span>${Me(p)}</span>`)}</div></section>`:e.registryId?r`<section class="included"><button type="button" class="bare link" @click=${()=>{this.opened="",this.openPackage(e.registryId)}}>${n("published")}</button></section>`:c}
      </div><div class="does">
        <h4 class="label">${n("nxCanDo")}</h4>
        <div class="actions">
          ${o.canUpdate?r`<button type="button" class="bare" ?disabled=${!!this.busy} @click=${()=>this.reviewPlan({kind:"git-update",name:e.id})}>${n("update")}</button>`:c}
          ${e.dependencies?.includes("requirements.txt")?r`<button type="button" class="bare" ?disabled=${!!this.busy||!!e.linked} @click=${()=>this.reviewPlan({kind:"node-dependencies",name:e.id})}>${n("dependencyInstall")}</button>`:c}
          <button type="button" class="bare" ?disabled=${!!this.busy||!o.canRemove} @click=${()=>this.reviewPlan({kind:"node-remove",name:e.id})}>${n("remove")}</button>
        </div>
        <div class="run">${this.readinessLine()}</div>
        ${me(e)?r`<div class="own">${this.packCard()}</div>`:c}
        ${s.length?r`<section class="node-history"><h4 class="label">${n("history")}</h4>${s.map(p=>r`<div><span>${p.name}</span><span class="pill" data-status=${p.status}>${n(p.status)}</span></div>`)}
          <a class="go" title=${n("outputInActivity")} href="#activity/all?domain=comfy&scope=comfy-nodes">${n("activityHistory")}</a></section>`:c}
      </div></div>
    </div>`}registryView(){let e=this.pkg;if(e){let i=e.node,s=this.version?.version,d=xe(s),l=Ne(i.repository);return r`<section class="package" aria-label=${n("detail")}>
        <div class="package-head"><h3>${i.name||i.id}</h3><button type="button" class="bare" @click=${()=>{this.pkg=null,this.version=null}}>${n("close")}</button></div>
        <p class="intro">${i.description||""}</p>
        <dl class="package-facts"><dt>${n("registryPublisher")}</dt><dd>${Ge(i)||"—"}</dd><dt>${n("registryId")}</dt><dd>${i.id}</dd>
          <dt>${n("repository")}</dt><dd>${l?r`<a href=${l} target="_blank" rel="noopener noreferrer">${We(i)}</a>`:i.repository||"—"}</dd></dl>
        <div class="versions"><span>${n("exactVersion")}</span><div>${e.versions.map(p=>r`<button type="button" class="bare" aria-pressed=${String(s?.version===p.version)} ?disabled=${!!this.busy}
          @click=${()=>this.pickVersion(p.version)}>${p.version}${xe(p)?c:r`<small> · ${n("unavailable")}</small>`}</button>`)}</div></div>
        ${s?r`<div class="version-info">${s.changelog?r`<p>${s.changelog}</p>`:c}
          <p>${n("dependencies")}: ${(s.dependencies||[]).join(", ")||"—"}</p>${d?c:r`<p class="notice">${n("inactive")}</p>`}
          <details><summary>${n("included")} (${this.version?.includedNodes?.length||0})</summary>${this.version?.includedNodesUnavailable?r`<p>${n("detailsUnavailable")}</p>`:r`<ul>${(this.version?.includedNodes||[]).map(p=>r`<li>${Me(p)}</li>`)}</ul>`}</details>
          <label class="check"><input type="checkbox" .checked=${j(this.script)} @change=${p=>{this.script=p.target.checked}}>${n("script")}</label>
          <p>${n("scriptHelp")}</p></div>
          <div class="package-actions"><span>${n("exactVersion")}: <strong>${s.version}</strong></span>
            <button type="button" class="bare lime" ?disabled=${!d||!!this.busy} @click=${()=>this.reviewPlan({kind:"node-registry-install",nodeId:i.id,version:s.version})}>${n("reviewInstall")}</button></div>`:c}
      </section>`}let o=this.registry;if(o.state==="idle")return c;let a=o.state==="searching"?"registrySearching":o.state==="failed"?"registrySearchFailed":o.results.length?"registryResultCount":"registryNoResults";return r`<p class="state" role="status">${n(a,{query:o.query,count:o.results.length})}</p>
      <div class="packages" aria-label=${n("registryResults")}>${o.results.map(i=>r`<button type="button" class="bare" ?disabled=${!!this.busy} @click=${()=>this.openPackage(i.id)}>
        <strong>${i.name||i.id}</strong><small>${[Ge(i),i.id].filter(Boolean).join(" · ")}</small>
        ${i.repository?r`<small>${We(i)}</small>`:c}<small>${i.description||""}</small></button>`)}</div>`}installForm(){let e=this.kind,o=this.drafts[e],a=e==="git",i=Te({...this.management.data,kind:e,source:o.source,name:o.name,nodes:this.nodes}),s=l=>{this.drafts={...this.drafts,[e]:{...o,...l}}},d=!!this.search.trim();return r`<form @submit=${l=>this.submitInstall(l)}>
      ${d?c:r`<div class="input-row"><label class="field"><span>${n(a?"repositoryUrl":"sourceFolder")}</span>
        <input .value=${j(o.source)} autocomplete="off" spellcheck="false" @input=${l=>s({source:l.target.value})}></label>
        ${a?c:r`<button type="button" class="bare soft" ?disabled=${this.picking} @click=${()=>this.browse()}>${n("browseSource")}</button>`}</div>`}
      <details class="more" ?open=${o.advanced} @toggle=${l=>s({advanced:l.target.open})}><summary>${n("customizeFolderName")}</summary>
        <label class="field"><span>${n("optionalFolderName")}</span><input .value=${j(o.name)} placeholder=${i.inferred} maxlength="180" autocomplete="off" spellcheck="false"
          @input=${l=>s({name:l.target.value})}></label><p>${n("automaticFolderNameHelp")}</p></details>
      <div class="destination" aria-live="polite"><span>${n("detectedNodesFolder")}</span><code>${i.base||"—"}</code><span>${n("installDestination")}</span>
        <strong>${i.path||n(a?"enterRepositoryFirst":"chooseSourceFirst")}</strong><p>${n("installDestinationHelp")}</p>
        ${i.collision?r`<p class="path-error" role="alert">${n("installFolderExists")}</p>`:o.name.trim()&&!i.path?r`<p class="path-error" role="alert">${n("invalidFolderName")}</p>`:c}</div>
      <button class="bare lime" ?disabled=${!!this.busy||this.picking||!i.valid||i.collision}>${n("reviewInstall")}</button>
    </form>`}bring(){let e=this.search.trim(),o=he(e),a=o==="name"?"":o||this.kind,i=r`<form @submit=${s=>{s.preventDefault(),o==="name"&&!this.busy&&this.searchFor(e)}}>
      <input type="search" class="find" placeholder=${n("nxPlaceholder")} aria-label=${n("nxFind")} .value=${j(this.search)} autocomplete="off" spellcheck="false"
        @input=${s=>this.typed(s.target.value)}>
      ${o==="name"?r`<button class="bare lime wide" ?disabled=${!!this.busy}>${n("nxFindRegistry",{query:e})}</button>`:c}</form>`;return a==="git"||a==="local"?r`${i}<p class="kind">${n(a==="git"?"nxKindGit":"nxKindLocal")}${a==="local"&&o?r` <span class="browse"><button type="button" class="bare link go" ?disabled=${!!this.busy||this.picking} @click=${()=>this.browse()}>${n("browseSource")}</button></span>`:c}</p>${this.installForm()}`:r`${i}${o?c:r`<p class="hint">${n("nxHint")}</p><div class="browse"><button type="button" class="bare link go" ?disabled=${this.picking} @click=${()=>this.browse()}>${n("browseSource")}</button></div>`}${this.registryView()}`}away(e){let o=wt(e),a=!x(this.op);return o.length?r`<section class="away"><h4 class="label">${n("recoverablePackages",{count:o.length})}</h4>${o.map(i=>r`<div class="away-row"><span title=${i.name}>${i.name}</span>
      ${this.purgeAsk===i.id?r`<em>${n("purgeWarn")}</em><button type="button" class="bare purge" ?disabled=${a||!!this.busy} @click=${()=>this.purge(i.id)}>${n("purgeYes")}</button>
        <button type="button" class="bare ask" @click=${()=>{this.purgeAsk=""}}>${n("cancel")}</button>`:r`<button type="button" class="bare" ?disabled=${a||!!this.busy} @click=${()=>this.reviewPlan({kind:"node-restore",jobId:i.id})}>${n("restore")}</button>
        <button type="button" class="bare ask" ?disabled=${a} @click=${()=>{this.purgeAsk=i.id}}>${n("purgeNode")}</button>`}</div>`)}</section>`:c}windows(){let e=this.source,o=e?this.nodes.find(a=>a.id===e.nodeId):void 0;return r`${this.plan?r`<awiw-comfy-review .plan=${this.plan} .operation=${this.op} leaf="custom-nodes" ?busy=${!!this.busy} error=${this.failure}
        @review-close=${()=>{this.plan=null}} @review-refresh=${()=>this.refreshReadiness()}
        @review-apply=${a=>this.applyPlan(a.detail.planId,a.detail.stopRuntime)}
        @review-go=${a=>{this.plan=null,this.context.navigate("comfy",a.detail.where)}}>${this.board(!0)}</awiw-comfy-review>`:c}
      ${e?r`<awiw-comfy-source .nodeId=${e.nodeId} name=${o?.name??e.nodeId} .receipt=${e.receipt} ?loading=${e.loading} error=${e.error}
        ?present=${!!o} .canRemove=${!!o?.capabilities?.canRemove} .operation=${this.op}
        @source-close=${()=>{this.source=null}} @source-refresh=${()=>this.openSource(e.nodeId)}
        @source-recovery=${()=>{this.source=null,this.reviewPlan({kind:"node-remove",name:e.nodeId})}}
        @source-update=${()=>{this.source=null,this.reviewPlan({kind:"git-update",name:e.nodeId})}}
        @review-go=${a=>{this.source=null,this.context.navigate("comfy",a.detail.where)}}></awiw-comfy-source>`:c}
      ${this.packOpen?le(this.environmentId,this.context,()=>{this.packOpen=!1}):c}`}board(e=!1){let o="custom-nodes";if(e){let{live:a}=B(this.jobs,S(this.plan)||o,this.view);return a.length?r`<div>${L({...this.boardActions(),jobs:a,leaf:o})}</div>`:c}return L({...this.boardActions(),jobs:this.jobs,leaf:o})}boardActions(){return{view:this.view,now:this.now,busy:!!this.busy,close:e=>{this.view={selected:"",dismissed:new Set([...this.view.dismissed,e]),historyClosed:!0,followed:new Set(this.jobs.filter(f).map(o=>o.id))}},cancel:e=>{this.run("waiting",async o=>{await pe(this.environmentId,e),o.aborted||this.refreshReadiness()})},pick:e=>{let o=new Set(this.view.dismissed);o.delete(e),this.view={...this.view,selected:e,historyClosed:!1,dismissed:o}}}}render(){let e=this.management,o=e.data,a=this.context.environment(),i=(h=c)=>r`<header class="top"><b>${n("customNodeTitle")}</b>${a?r`<awiw-comfy-env-picker class="env" .items=${this.context.environments()} .current=${a} .pick=${b=>this.context.select(b)}></awiw-comfy-env-picker>`:c}${h}</header>`;if(!o)return r`<div class="bg" aria-hidden="true"></div><div class="work"><section class="wall">${e.error?r`<div class="wait-error" role="alert">${e.error.message}</div>`:r`<p class="reading" role="status">${n("upReading")}</p>`}</section></div>${i()}`;let s=this.nodes,d=ct(s,this.search,this.filter),l=lt(s);this.opened&&!s.some(h=>h.id===this.opened)&&(this.opened="");let p=s.find(h=>h.id===this.opened),u=d.length>12,m=Math.max(10,...d.map(h=>String(h.name||"").length));this.toggleAttribute("data-open",!!p),this.toggleAttribute("data-many",u),this.toggleAttribute("data-enter",!this.entered),this.entered=!0;let v=this.jobs.some(h=>f(h)&&S(h)==="updates");return r`<div class="bg" aria-hidden="true"></div>
      <div class="work" style=${`--n:${d.length};--len:${m}`}>
        <section class="wall" ?inert=${!!p}>
          <div class="rows" @pointermove=${h=>{this.lensY=h.clientY,this.lens()}} @pointerleave=${()=>{this.lensY=null,this.lens()}} @scroll=${()=>this.lens()}>
            <div class="strip">${d.length?d.map((h,b)=>this.row(h,b)):r`<p class="empty">${n("empty")}</p>`}</div></div>
        </section>
        <aside class="side" ?inert=${!!p}>
          <h4 class="label">${n("nxFind")}</h4>${this.bring()}
          ${this.away(this.jobs)}
          <section class="last">${v?r`<p class="notice" role="status">${n("activeUpdateElsewhere")} <button type="button" class="bare link go" @click=${()=>this.context.navigate("comfy","updates")}>${n("viewUpdates")}</button></p>`:c}
            ${this.board()}</section>
          ${s.some(me)?c:r`<footer class="more-line">${this.packCard()}</footer>`}
        </aside>
        ${p?this.detail(p):c}
      </div>
      ${i(r`<div class="filters">${Ue.map(h=>r`<button type="button" class="bare" aria-pressed=${String(this.filter===h)} @click=${()=>{this.filter=h}}>${n(h)} <small>${l[h]}</small></button>`)}</div>`)}
      ${this.busy?r`<p class="working" role="status">${n(this.busy)}</p>`:c}
      ${this.failure&&!this.plan?r`<p class="failure" role="alert" @click=${()=>{this.failure=""}}>${this.failure}</p>`:c}
      ${this.windows()}`}};customElements.define("awiw-comfy-nodes",Z);var Mt=y`
  :host {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-stage); color: var(--color-ink); isolation: isolate; font-size: var(--font-size-14); line-height: 1.5;
    --e: cubic-bezier(.2, .85, .2, 1);
    /* the picture's width and where the words start, by page width (old --px and --lab) */
    --px: 300px; --lab: 640px; --figure-left: 60px; --edge: 56px; --stack-left: 60px;
    --top-edge: max(56px, calc(50% - 1020px + 56px)); --top-left: var(--top-edge);
  }
  /* The app's floating side menu: the top line and the picture stand clear of it (old src/sidebar-island.css: 84px). */
  @media (min-width: 721px) and (min-height: 860px) { :host { --top-left: 84px; --figure-left: 84px; } }
  @media (max-width: 1700px) { :host { --px: 230px; --lab: 470px; } }
  @media (max-width: 1400px) { :host { --px: 170px; --lab: 340px; --figure-left: 36px; --edge: 36px; --stack-left: 36px; --top-edge: 36px; --top-left: 36px; } }
  /* On a very wide page the picture and the words stand in the middle of it. */
  @media (min-width: 2300px) { :host { --figure-left: calc(50% - 848px); --stack-left: calc(50% - 872px); } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .link { color: var(--color-node-git); transition: color .2s; }
  .link:hover:not(:disabled) { color: var(--color-ink); }
  .pill { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .pill:is([data-status=current], [data-status=complete], [data-status=loaded]) { color: var(--color-updates-loaded); }
  .pill:is([data-status=available], [data-status=warning], [data-status=running], [data-status=queued]) { color: var(--color-attention); }
  .pill[data-status=failed] { color: var(--color-danger); }
  pre { margin: 6px 0 0; max-height: 200px; overflow: auto; font: var(--font-size-12) var(--font-family-mono); line-height: 1.6; color: var(--color-ink-muted); white-space: pre-wrap; word-break: break-all; }
  details > summary { list-style: none; cursor: pointer; }
  details > summary::-webkit-details-marker { display: none; }

  /* Painted in page order (no z-index): the light, the picture, the words, the top line, the buttons, the busy line. */
  .bg { position: absolute; inset: 0; pointer-events: none; background: var(--backdrop-updates); }
  .bg::after { content: ''; position: absolute; inset: 0; background: var(--backdrop-updates-found); opacity: 0; transition: opacity 1.2s; }
  :host([data-found]) .bg::after { opacity: 1; }
  .beam { position: absolute; left: calc(var(--figure-left) + var(--px) - 240px); width: 480px; top: -10%; bottom: -10%; pointer-events: none; background: var(--beam-updates); filter: blur(46px); animation: breathe 7s ease-in-out infinite; }
  @keyframes breathe { 50% { opacity: .55; transform: scaleX(1.12); } }
  .work { position: absolute; inset: 0; container-type: size; }
  .stage { --pt: clamp(96px, 13cqh, 150px); position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none;
    mask-image: linear-gradient(transparent 50px, var(--color-stage) 120px, var(--color-stage) calc(100% - 170px), transparent calc(100% - 70px)); }
  /* only where the page has height to spare do the words start level with the top of the picture */
  @container (min-height: 1300px) { .stage { --pt: calc(50cqh - 333px); } }
  .stack { display: grid; grid-template-columns: minmax(320px, 460px) minmax(280px, 520px); column-gap: 64px; align-content: start; justify-content: start;
    box-sizing: border-box; min-height: 100%; margin-left: var(--stack-left); padding: var(--pt) 64px 190px var(--lab); }
  @media (max-width: 1700px) { .stack { column-gap: 48px; padding-right: 48px; } }
  @media (max-width: 1400px) { .stack { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 32px; padding-right: 36px; } }
  .cola, .colb { min-width: 0; }
  .colb { align-self: start; position: sticky; top: calc(var(--pt) - 6px); display: flex; flex-direction: column; max-height: calc(100cqh - var(--pt) - 130px); margin: -6px -6px 0; padding: 6px 6px 0; overflow: hidden; }

  /* the core: its kind, the version in big numbers, the runtime facts, what to do */
  .core { padding: 0 0 8px; }
  .kind { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; }
  .kind h3 { font-size: var(--font-size-13); font-weight: 500; letter-spacing: .16em; text-transform: uppercase; color: var(--color-violet); }
  .kind > span:not(.pill) { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .big { display: flex; align-items: baseline; gap: 18px; margin: 2px 0 6px; }
  .big dd { font-size: var(--font-size-version); font-weight: 760; letter-spacing: -.05em; line-height: 1; color: var(--color-updates-core-light); font-variant-numeric: tabular-nums; white-space: nowrap; }
  @media (max-width: 1700px) { .big dd { font-size: var(--font-size-version-mid); } }
  @media (max-width: 1400px) { .big dd { font-size: var(--font-size-version-small); } }
  .big > span { font-size: var(--font-size-44); font-weight: var(--weight-bold); color: var(--color-attention); }
  .big > div + span + div dd { font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.04em; color: var(--color-attention); }
  .facts { display: flex; flex-wrap: wrap; gap: 2px 18px; font-size: var(--font-size-13); }
  .facts > div { display: flex; gap: 6px; align-items: baseline; }
  .facts small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts span { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-ink-muted); }
  .core-action { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; margin-top: 12px; }
  .core-action:empty { display: none; }
  .core-action .notice { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: baseline; max-width: 540px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .core-action .ready { font-size: var(--font-size-13); color: var(--color-success); }
  .core-go { display: inline-flex; align-items: center; height: 44px; padding: 0 24px; border: 0; border-radius: var(--radius-pill); cursor: pointer;
    background: var(--color-accent); color: var(--color-on-accent); font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-bold); transition: transform .3s var(--e), filter .3s; }
  .core-go:hover:not(:disabled) { transform: scale(1.04); filter: brightness(1.06); }
  .core-go:disabled { opacity: .4; cursor: default; }
  .core-evidence { margin-top: 8px; max-width: 560px; }
  .core-evidence > summary { font-size: var(--font-size-13); color: var(--color-attention); }
  .core-evidence > p { padding-top: 6px; font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); }
  .first { margin-top: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .support { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 22px; margin-top: 14px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .awiw { display: inline-flex; align-items: baseline; gap: 10px; }
  .awiw strong { font-size: var(--font-size-13); font-weight: 500; color: var(--color-ink-muted); }
  .awiw small { margin-left: 4px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }
  .awiw .link { font-size: var(--font-size-13); }
  .components > summary { font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color .2s; }
  .components > summary:hover { color: var(--color-ink); }
  .components > summary::after { content: '+'; margin-left: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .components[open] > summary::after { content: '−'; }
  .components[open] { flex-basis: 100%; }
  .components dl { padding: 8px 0 4px; }
  .components dl > div { display: flex; align-items: baseline; gap: 12px; padding: 3px 0; font-size: var(--font-size-13); }
  .components dt { flex: 0 1 auto; min-width: 0; color: var(--color-ink-muted); }
  .components dd { flex: none; font: var(--font-size-13) var(--font-family-mono); color: var(--color-updates-soft); }
  .components dd:empty { display: none; }
  .components dd + dd { font-family: inherit; color: var(--color-attention); }

  /* earlier updates under the core; their recovery copies open in the same place */
  .past { margin-top: 30px; }
  .past h4 { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 2px 16px; box-sizing: border-box; min-height: 34px; padding-bottom: 6px; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-ink-subtle); }
  .past h4 > span { flex: none; }
  .old { display: flex; align-items: center; gap: 4px 16px; box-sizing: border-box; width: 100%; min-height: 52px; padding: 8px 0; overflow: hidden; opacity: .75; text-align: left; transition: opacity .4s; }
  .old:nth-of-type(n+3) { opacity: .5; }
  .old:nth-of-type(n+6) { opacity: .32; }
  .old:hover, .old[aria-pressed=true], .old:focus-visible { opacity: 1; }
  .old strong { flex: none; max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-updates-soft); font-variant-numeric: tabular-nums; transition: color .3s; }
  .old[aria-pressed=true] strong { color: var(--color-ink); }
  .old time { flex: none; font-size: var(--font-size-13); font-variant-numeric: tabular-nums; color: var(--color-ink-muted); white-space: nowrap; }
  .old .pill { flex: none; }
  .old small { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .keep-toggle { flex: none; margin-left: auto; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .04em; color: var(--color-ink-muted); transition: color .3s; }
  .keep-toggle:hover, .keep-toggle:focus-visible { color: var(--color-ink); }
  .keep-toggle[aria-expanded=true]::before { content: '←'; margin-right: 8px; }
  .keep-help, .keep-note { margin: 4px 0 14px; max-width: 440px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-muted); }
  .keep-note { color: var(--color-updates-keep); }
  .old.bak { opacity: 1; animation: bak-in .5s cubic-bezier(.2, .8, .2, 1) both; }
  .old.bak:disabled { cursor: default; }
  .bak em { flex: none; font-style: normal; font-size: var(--font-size-13); letter-spacing: .04em; color: var(--color-ink-subtle); transition: color .3s; }
  .bak b { flex: none; margin-left: auto; font: var(--font-size-14) var(--font-family-mono); font-weight: 500; color: var(--color-updates-soft); font-variant-numeric: tabular-nums; transition: color .3s, opacity .3s; }
  .bak[data-mark=backupsWillGo] :is(strong, b) { color: var(--color-ink-muted); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--color-updates-keep) 60%, transparent); }
  .bak[data-mark=backupsWillGo] em { color: var(--color-updates-keep); }
  .bak[data-mark=backupsKeep] strong { color: var(--color-ink); }
  .bak[data-mark=backupsKeep] em { color: var(--color-updates-kept); }
  .bak:not(:disabled):hover strong { color: var(--color-ink); }
  @keyframes bak-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .keep-act { display: flex; align-items: center; gap: 20px; margin: 18px 0 0; padding-top: 16px; border-top: 1px solid var(--color-line); }
  .keep-act p { flex: 1; font-size: var(--font-size-14); color: var(--color-updates-soft); }
  .keep-go { flex: none; padding: 10px 22px; border: 0; border-radius: var(--radius-pill); cursor: pointer; font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-medium);
    background: color-mix(in srgb, var(--color-updates-keep) 15%, transparent); color: var(--color-updates-keep-ink); transition: background .25s, color .25s; }
  .keep-go:not(:disabled):hover, .keep-go:focus-visible { background: color-mix(in srgb, var(--color-updates-keep) 25%, transparent); color: var(--color-ink); }
  .keep-go:disabled { background: var(--color-line); color: var(--color-ink-subtle); cursor: default; }

  /* the custom nodes: a heading, the offered and speaking ones as rows, the quiet and left-out ones folded */
  .nodes { flex: 0 1 auto; min-height: 110px; overflow: hidden auto; scrollbar-width: none; margin: -6px -6px 0; padding: 6px 6px 26px; scroll-padding-block: 8px 30px; mask: linear-gradient(var(--color-stage) calc(100% - 30px), transparent); }
  .zone { display: flex; align-items: baseline; gap: 14px; height: 38px; }
  .zone h3 { font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-node-git); }
  .zone small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .selection { display: flex; gap: 14px; }
  .selection button { font-size: var(--font-size-13); color: var(--color-ink-muted); transition: color .2s; }
  .selection button:hover { color: var(--color-ink); }
  .row { box-sizing: border-box; display: flex; align-items: center; flex-wrap: nowrap; gap: 4px 16px; min-width: 0; transition: opacity .25s; }
  .row:has(details[open]) { flex-wrap: wrap; }
  .row.node { min-height: 44px; flex-wrap: wrap; gap: 0 12px; padding: 5px 0; }
  .row.line { min-height: 30px; flex-wrap: wrap; gap: 0 12px; padding: 3px 0; }
  .nodes[data-dim] .row:not([data-hot]) { opacity: .4; }
  .pick { display: flex; align-items: center; gap: 12px; flex: 0 1 auto; min-width: 0; max-width: 100%; cursor: pointer; }
  .pick input { appearance: none; flex: none; width: 16px; height: 16px; margin: 0; border-radius: var(--radius-pill); box-shadow: var(--shadow-ring-faint); cursor: pointer; transition: background .3s, box-shadow .3s; }
  .pick input:checked { background: var(--color-attention); box-shadow: var(--shadow-updates-pick); }
  .pick input:disabled { visibility: hidden; width: 0; margin-right: -12px; }
  .main { display: flex; align-items: baseline; gap: 12px; min-width: 0; max-width: 100%; }
  .main strong { flex: 0 1 auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-18); font-weight: var(--weight-medium); letter-spacing: -.01em; }
  .main small, .origin { display: none; }
  .line .main strong { font-size: var(--font-size-14); font-weight: 500; color: var(--color-updates-soft); }
  .versions { flex: none; font: var(--font-size-14) var(--font-family-mono); color: var(--color-ink-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .line .versions { font-size: var(--font-size-13); }
  .versions .unnamed { font-family: var(--font-family-ui); }
  .arrow { margin: 0 8px; color: var(--color-attention); }
  .arrow ~ .identity { color: var(--color-attention); }
  .versions .note { margin-left: 10px; font: var(--font-size-12) var(--font-family-ui); color: var(--color-ink-subtle); }
  .note-col { flex: none; min-width: 0; max-width: 100%; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .note-col:has(details[open]) { flex-basis: 100%; }
  .evidence > summary { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; font-size: var(--font-size-13); color: var(--color-attention); }
  .evidence > summary span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .evidence .chev { flex: none; filter: invert(1); }
  .evidence:is([data-state=current], [data-state=unknown]) > summary { color: var(--color-ink-muted); }
  .evidence > div { max-width: 560px; padding: 6px 0 12px; font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); }
  .local { margin-top: 6px; }
  .local summary { font-size: var(--font-size-13); color: var(--color-node-git); }
  .local h4 { margin-top: 8px; font-size: var(--font-size-12); font-weight: 500; color: var(--color-ink-subtle); }
  .small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .calm, .omitted { margin-top: 14px; }
  :is(.calm, .omitted) > summary { display: flex; align-items: baseline; gap: 14px; height: 34px; }
  .calm > summary strong { font-size: var(--font-size-16); font-weight: var(--weight-medium); color: var(--color-updates-soft); }
  .omitted > summary h4 { font-size: var(--font-size-14); font-weight: 500; color: var(--color-ink-muted); }
  .omitted > summary small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  :is(.calm, .omitted) > summary::after { content: '+'; color: var(--color-ink-subtle); }
  :is(.calm, .omitted)[open] > summary::after { content: '−'; }
  .lines { display: grid; min-width: 0; overflow: hidden; margin-inline: -6px; padding: 2px 6px 12px; }
  .empty { padding: 10px 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }

  /* the last operation, with a fixed place under the node list */
  .side { flex: 0 0 auto; max-height: 58%; overflow-y: auto; scrollbar-width: none; margin: 8px -6px 0; padding: 6px; scroll-padding-block: 8px; }
  .history-head h3 { margin-bottom: 18px; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-ink-muted); }

  /* the top line: the screen's name, the environment, when it was checked, what the check found */
  .top { position: absolute; left: var(--top-left); right: var(--top-edge); top: 26px; display: flex; gap: 22px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .top > b { flex: none; font-size: var(--font-size-14); font-weight: var(--weight-medium); color: var(--color-ink); white-space: nowrap; }
  .top > small { flex: none; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .env { color: var(--color-updates-soft); }
  .found { min-width: 0; margin-left: auto; overflow: hidden; text-align: right; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-13); color: var(--color-updates-soft); }
  .found .c { color: var(--color-violet); }
  .found .n { color: var(--color-node-git); }
  .found em { font-style: normal; color: var(--color-attention); }
  .found i { margin: 0 10px; font-style: normal; color: var(--color-ink-subtle); }
  @media (max-width: 1400px) { .top { gap: 14px; } .top > small { display: none; } .found i { margin: 0 7px; } }

  /* the actions at the bottom right */
  .act { position: absolute; right: var(--edge); bottom: 44px; display: flex; align-items: center; gap: 16px; }
  .act > div { max-width: 330px; font-size: var(--font-size-13); line-height: 1.6; text-align: right; color: var(--color-ink-subtle); }
  .act > div small { font-size: inherit; }
  .act > div strong { display: block; font-weight: 500; color: var(--color-ink-muted); }
  .act > button { display: inline-flex; align-items: center; height: 56px; padding: 0 30px; border: 0; border-radius: var(--radius-pill); cursor: pointer;
    background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-16); font-weight: var(--weight-medium); transition: transform .3s var(--e), filter .3s; }
  .act > button.primary { background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); }
  .act > button:hover:not(:disabled) { transform: scale(1.04); filter: brightness(1.06); }
  .act > button:disabled { opacity: .45; cursor: default; }
  @media (max-width: 1400px) { .act { bottom: 30px; } .act > div { display: none; } .act > button { height: 48px; padding: 0 24px; } }
  .script { position: relative; display: inline-flex; align-items: center; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); cursor: pointer; white-space: nowrap; }
  .script input { position: absolute; opacity: 0; pointer-events: none; }
  .script i { position: relative; display: block; flex: none; width: 34px; height: 20px; border-radius: var(--radius-pill); background: var(--color-line-strong); transition: background .25s; }
  .script i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--color-updates-soft); transition: transform .25s var(--e), background .25s; }
  .script input:checked + i { background: color-mix(in srgb, var(--color-accent) 33%, transparent); }
  .script input:checked + i::after { transform: translateX(14px); background: var(--color-accent); }
  .script input:focus-visible + i { outline: var(--focus-outline); outline-offset: var(--focus-gap); }

  /* while the installation is read: one quiet line where the version will stand */
  .reading { margin: 14px 0 0; font-size: var(--font-size-28); font-weight: var(--weight-light); letter-spacing: -.01em; line-height: 1.25; color: var(--color-updates-core-light); animation: reading 2.6s ease-in-out infinite; }
  @media (max-width: 1400px) { .reading { font-size: var(--font-size-22); } }
  @keyframes reading { 0%, 100% { opacity: .38; } 50% { opacity: .9; } }
  .wait-error { max-width: 460px; margin: 14px 0 16px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); }
  :host-context([data-motion=reduced]) :is(.beam, .reading, .old.bak) { animation: none; }
  :host-context([data-motion=reduced]) * { transition: none; }
`;function Ke(t){return r`<div class="figure" ?data-dim=${!!t.hot} aria-hidden="true"><span class="col"><i></i></span>
    ${t.strands.map(e=>r`<span class="str" data-id=${e.id} ?data-off=${e.off} ?data-up=${e.up} ?data-own=${e.own}
      ?data-picked=${e.up&&t.picked.has(e.id)} ?data-hot=${!!t.hot&&e.id===t.hot}
      style=${`--f:${e.f};--t:${e.t}%;--d:${e.d}s;--dl:${e.dl}s`}><b></b></span>`)}
    ${t.coreMoves?r`<span class="tick next" style="top:9%">${t.latest}</span>`:c}
    <span class="tick now" style="top:22%">${t.installed}</span>
    ${t.earlier.map((e,o)=>r`<span class="tick" style=${`top:${34+o*10}%;opacity:${(.8-o*.13).toFixed(2)}`}>${e}</span>`)}</div>`}var Ft=y`
  .figure { position: absolute; left: var(--figure-left); top: 50%; width: calc(var(--px) * 2); height: clamp(420px, 62%, 640px); transform: translateY(-52%); pointer-events: none; }
  .col { position: absolute; left: 30%; top: 6%; bottom: 16%; width: 14px; border-radius: var(--radius-8); background: var(--column-updates); box-shadow: var(--shadow-updates-column); transition: background .8s; }
  :host([data-core-found]) .col { background: var(--column-updates-found); }
  .col i { position: absolute; inset: 0; border-radius: var(--radius-8); overflow: hidden; mask: linear-gradient(transparent, var(--color-stage) 22%, var(--color-stage) 78%, transparent); }
  .col i::before, .col i::after { content: ''; position: absolute; left: -40%; right: -40%; height: 210px; top: 100%; background: var(--glow-updates-rise); animation: rise 7s linear infinite; }
  .col i::after { height: 130px; opacity: .7; animation-delay: -3.4s; }
  @keyframes rise { from { top: 100%; } to { top: -210px; } }
  .str { --c: var(--color-node-git); position: absolute; display: block; top: var(--t); bottom: 16%; left: calc(30% + 30px + var(--f) * var(--px)); width: 14px; transition: opacity .3s;
    mask: linear-gradient(transparent, var(--color-stage) 20%, var(--color-stage) 80%, transparent); }
  .str::before { content: ''; position: absolute; left: 6px; width: 2px; top: 0; bottom: 0; border-radius: var(--radius-4); color: var(--c); background: var(--c); opacity: .62; box-shadow: var(--shadow-updates-strand); transition: opacity .3s; }
  .str b { position: absolute; left: 0; right: 0; height: 150px; top: 100%; animation: rise var(--d) linear infinite; animation-delay: var(--dl);
    background: var(--glow-updates-tip), linear-gradient(var(--color-updates-tail), var(--c) 30%, transparent) 50% 10px / 2px 140px no-repeat; }
  .str[data-off] { --c: var(--color-updates-off); }
  .str[data-off]::before { opacity: .3; box-shadow: none; }
  .str[data-off] b { opacity: .45; }
  .str[data-up] { --c: var(--color-attention); }
  .str[data-up]::before { left: 5px; width: 4px; opacity: .55; box-shadow: var(--shadow-updates-strand-up); }
  .str[data-up][data-picked]::before { opacity: .95; }
  .str[data-up] b { background: var(--glow-updates-tip-up), linear-gradient(var(--color-updates-tail), var(--c) 30%, transparent) 50% 10px / 4px 140px no-repeat; }
  .str[data-own] { --c: var(--color-violet); }
  .str[data-own]::before { opacity: .42; }
  .figure[data-dim] .str:not([data-hot]) { opacity: .28; }
  .tick { position: absolute; left: calc(30% - 96px); width: 84px; text-align: right; font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-subtle); transform: translateY(-50%); white-space: nowrap; }
  .tick::after { content: ''; position: absolute; left: calc(100% + 4px); top: 50%; width: 8px; height: 1px; background: var(--color-ink-faint); }
  .tick.now { color: var(--color-updates-core-light); font-size: var(--font-size-14); }
  .tick.next { color: var(--color-attention); }
  :host-context([data-motion=reduced]) .col i::before, :host-context([data-motion=reduced]) .col i::after, :host-context([data-motion=reduced]) .str b { animation: none; }
`;var Ye=t=>r`<span class="pill" data-status=${t}>${n(t)}</span>`,Xe=t=>t.map(e=>e.key?n(e.key):e.text).join(" "),Q=class extends z{static properties={context:{attribute:!1},management:{state:!0},jobs:{state:!0},operation:{state:!0},busy:{state:!0},failure:{state:!0},picked:{state:!0},script:{state:!0},plan:{state:!0},view:{state:!0},now:{state:!0},pack:{state:!0},packOpen:{state:!0},backups:{state:!0},backupsOpen:{state:!0},backupPick:{state:!0},pruning:{state:!0},hot:{state:!0},jobsError:{state:!0}};static styles=[R,V,Mt,Ft,$e];leave=new AbortController;stops=[];clock=0;lookedFor="";constructor(){super(),this.management={data:null,error:null},this.jobs=[],this.operation=null,this.busy="",this.failure="",this.picked=new Set,this.script=!1,this.plan=null,this.view={selected:"",followed:new Set,dismissed:new Set,historyClosed:!1},this.now=Date.now(),this.pack=null,this.packOpen=!1,this.backups=null,this.backupsOpen=!1,this.backupPick=new Set,this.pruning=!1,this.hot="",this.jobsError=!1}get environmentId(){return this.context.environment()?.id??""}connectedCallback(){super.connectedCallback(),this.leave.signal.aborted&&(this.leave=new AbortController);let e=this.environmentId;this.stops=[$(e).subscribe(o=>{this.management=o,o.data&&(this.operation=o.data.operation??this.operation,o.data.jobs&&(this.jobs=o.data.jobs)),this.meetRelease(e)}),re(e).subscribe(()=>this.meetRelease(e)),N(e).subscribe(({data:o,error:a})=>{if(this.jobsError=!!a,!o)return;let i=o.jobs??[];we(this.jobs,i)&&!i.some(f)&&($(e).nudge(),re(e).nudge()),this.jobs=i,o.operation&&(this.operation=o.operation)}),se(e).subscribe(({data:o})=>{this.pack=o}),G(e).subscribe(({data:o})=>{if(!o)return;this.backups=o;let a=new Set(this.backupRows.filter(i=>i.removable).map(i=>i.id));this.backupPick=new Set([...this.backupPick].filter(i=>a.has(i)))})],this.clock=window.setInterval(()=>{this.jobs.some(f)&&(this.now=Date.now())},1e3)}disconnectedCallback(){super.disconnectedCallback();for(let e of this.stops)e();this.stops=[],this.leave.abort(),clearInterval(this.clock)}get op(){return fe(this.operation,this.plan?.operation,this.management.data?.operation)}get backupRows(){return this.backups?.backups??[]}async run(e,o){if(this.busy)return;let a=this.leave.signal;this.busy=e,this.failure="";try{await o(a)}catch(i){!a.aborted&&!O(i)&&(this.failure=J(i).message||n("error"))}finally{a.aborted||(this.busy="")}}meetRelease(e){let o=re(e).get().data,a=this.management.data;!o?.available||!o.latest||!a||this.lookedFor===o.latest||this.busy||!x(this.op)||(this.lookedFor=o.latest,Qe(e,o.latest),Le(a).latestCore!==o.latest&&this.check())}check(){this.run("checking",async e=>{await et(this.environmentId),e.aborted||(this.picked=new Set)})}async reviewPlan(e){x(this.op)&&await this.run("preparingReview",async o=>{let a=await ce(this.environmentId,{...e,runInstallScript:this.script});o.aborted||(this.plan=a,a.operation&&(this.operation=a.operation))})}async applyPlan(e,o){let a=S(this.plan);await this.run("applying",async i=>{let s=await de(this.environmentId,e,o);i.aborted||(s?.id&&(this.view={...this.view,followed:new Set([...this.view.followed,s.id]),historyClosed:!1},this.jobs=[...this.jobs.filter(d=>d.id!==s.id),s],f(s)&&(this.operation={...this.op,canReview:!1,canApply:!1,blocker:{kind:"management"}})),this.plan=null,this.picked=new Set,this.context.toast(n("running")),a==="custom-nodes"?this.context.navigate("comfy","custom-nodes"):$(this.environmentId).nudge())})}toggleBackups(){this.backupsOpen=!this.backupsOpen,this.backupsOpen&&(this.backupPick=new Set(this.backupRows.filter(e=>e.removable).map(e=>e.id)),G(this.environmentId).nudge())}async prune(){if(this.pruning||!this.backupPick.size)return;let e=this.leave.signal,o=[...this.backupPick];this.pruning=!0;try{let a=await nt(this.environmentId,o);if(e.aborted)return;this.backupPick=new Set,a&&typeof a=="object"&&(this.backups=a)}catch(a){!e.aborted&&!O(a)&&(this.context.toast(J(a).message||n("error")),G(this.environmentId).nudge())}finally{e.aborted||(this.pruning=!1)}}boardActions(){return{view:this.view,now:this.now,busy:!!this.busy,close:e=>{this.view={selected:"",dismissed:new Set([...this.view.dismissed,e]),historyClosed:!0,followed:new Set(this.jobs.filter(f).map(o=>o.id))}},cancel:e=>{this.run("waiting",async o=>{await pe(this.environmentId,e),o.aborted||N(this.environmentId).nudge()})},pick:e=>{let o=new Set(this.view.dismissed);o.delete(e),this.view={...this.view,selected:e,historyClosed:!1,dismissed:o}}}}board(e=!1){let o="updates",{live:a}=B(this.jobs,e&&S(this.plan)||o,this.view);return e?a.length?r`<div>${L({...this.boardActions(),jobs:a,leaf:o})}</div>`:c:L({...this.boardActions(),jobs:this.jobs,leaf:o,admitting:this.busy==="applying"&&!a.length,reconnecting:a.length>0&&this.jobsError})}versions(e){let{installed:o,latest:a,moves:i}=be(e),s=i&&o.version&&o.version===a.version,d=l=>r`<span class=${l.version||l.short?"identity":"identity unnamed"}>${l.version||l.short||n("versionNotDeclared")}</span>`;return r`<span class="versions">${d(o)}${i?r`<span class="arrow">→</span>${d(a)}`:c}${s?r`<span class="note">${n("sameVersionUpdate")}</span>`:c}</span>`}evidence(e,o){let a=ye(e),i=ue(e),s=i.tracked.length+i.untracked.length;if(!a.length&&!s)return null;let d=s?r`<details class="local"><summary>${n(i.tracked.length?"localFiles":"preservedLocalFiles",{count:s})}</summary>
      ${i.tracked.length?r`<h4>${n("trackedFiles")}</h4><pre>${i.tracked.join(`
`)}</pre>`:c}
      ${i.untracked.length?r`<h4>${n("untrackedFiles")}</h4><p class="small">${n("untrackedPreservationHelp")}</p><pre>${i.untracked.join(`
`)}</pre>`:c}
      ${e?.changesTruncated?r`<p class="small">${n("filesTruncated")}</p>`:c}</details>`:c,l=Xe(ye(e,!0))||n("reasonDetails");return o==="core"?r`<details class="core-evidence"><summary>${l}</summary><p>${Xe(a)}</p>${d}</details>`:r`<details class="evidence" data-state=${T(e)}><summary><span>${l}</span><img class="chev" src="/public/icons/chevron-down.svg" alt="" width="12" height="12"></summary><div><p>${Xe(a)}</p>${d}</div></details>`}row(e,o,a){let i=P(e),s=this.picked.has(e.id),d=this.evidence(e,"row");return r`<div class="row ${a?"node":"line"}" data-id=${e.id} data-state=${T(e)} ?data-hot=${this.hot===e.id}
        @pointerenter=${()=>{this.hot=e.id}} @pointerleave=${()=>{this.hot===e.id&&(this.hot="")}}>
      <label class="pick"><input type="checkbox" aria-label=${n("selectUpdate",{name:e.name})} .checked=${s} ?disabled=${!!this.busy||!x(this.op)||!i}
        @change=${l=>{let p=new Set(this.picked);l.target.checked?p.add(e.id):p.delete(e.id),this.picked=p}}>
        <span class="main"><strong title=${e.name}>${e.name}</strong></span></label>
      ${this.versions(e)}
      <span class="note-col">${d??Ye(o?T(e):"updateNotChecked")}</span></div>`}packLine(){let e=this.pack,o=String(e?.state??"unknown"),a=!!e&&o!=="unknown",i=String(e?.installedVersion??""),s=String(e?.bundleVersion??""),d=a&&e?.runtime==="running"&&e?.loaded===!0,l=o==="update-available"?"available":d?"packLoaded":o==="missing"?"packMissing":a?"packPresent":"notChecked",p=[i,s&&s!==i?`→ ${s}`:""].filter(Boolean).join(" ");return r`<span class="awiw"><strong>${n("awiwNodes")}${p?r` <small>${p}</small>`:c}</strong>
      <span class="pill" data-status=${d?"loaded":""} title=${n("awiwPackHelp")}>${n(l)}</span>
      <button type="button" class="bare link" @click=${()=>{this.packOpen=!0}}>${n("packInspect")}</button></span>`}past(e){let{past:o}=De(this.jobs,this.view,e),a=this.backupRows,i=this.backups?.removing;if(!o.length&&!a.length&&!i)return c;let s=kt(a,this.backupPick),d=this.backupsOpen&&(a.length>0||!!i),l=a.length||i?r`<button type="button" class="bare keep-toggle" aria-expanded=${String(this.backupsOpen)} @click=${()=>this.toggleBackups()}>
      ${this.backupsOpen?n("backupsClose"):n("backupsSummary",{count:a.length,size:s.total||n("backupsMeasuring")})}</button>`:c,p=d?r`<p class="keep-help">${n("backupsHelp")}</p>
      ${i?r`<p class="keep-note" role="status">${n("backupsRemoving",{count:i.count,size:ke(i.bytes)})}</p>`:c}
      ${s.marked.map(({row:u,version:m,mark:v})=>{let h=u.createdAt?new Date(u.createdAt).toLocaleDateString(E()):"";return r`<button type="button" class="bare old bak" data-mark=${v} aria-pressed=${String(this.backupPick.has(u.id))} ?disabled=${!u.removable||this.pruning} title=${u.name||h}
          @click=${()=>{let b=new Set(this.backupPick);b.has(u.id)?b.delete(u.id):b.add(u.id),this.backupPick=b}}>
          <strong>${m||h}</strong><time datetime=${u.createdAt??""}>${h}</time><em>${n(v)}</em><b>${u.bytes===null?"…":ke(u.bytes)}</b></button>`})}
      <div class="keep-act"><p>${s.chosen.length?n("backupsFree",{count:s.chosen.length,size:s.chosenSize||n("backupsMeasuring")}):n("backupsPickNone")}</p>
        <button type="button" class="keep-go" ?disabled=${!s.chosen.length||this.pruning||!!this.backups?.busy} @click=${()=>this.prune()}>${n(this.pruning?"backupsRemovingNow":"backupsRemove")}</button></div>`:o.map(({job:u,shown:m,version:v})=>r`<button type="button" class="bare old" aria-pressed=${String(m)} title=${U(u.name)} @click=${()=>this.boardActions().pick(u.id)}>
          <strong>${v||U(u.name)}</strong>${u.startedAt?r`<time datetime=${u.startedAt}>${new Date(u.startedAt).toLocaleDateString(E())}</time>`:c}${Ye(u.status)}${v?r`<small>${U(u.name)}</small>`:c}</button>`);return r`<section class="past" ?data-keep=${d}><h4><span>${n(d?"backupsTitle":"upPast")}</span>${l}</h4>${p}</section>`}windows(){return r`${this.plan?r`<awiw-comfy-review .plan=${this.plan} .operation=${this.op} leaf="updates" ?busy=${!!this.busy} error=${this.failure}
        @review-close=${()=>{this.plan=null}} @review-refresh=${()=>N(this.environmentId).nudge()}
        @review-apply=${e=>this.applyPlan(e.detail.planId,e.detail.stopRuntime)}
        @review-go=${e=>{this.plan=null,this.context.navigate("comfy",e.detail.where)}}>${this.board(!0)}</awiw-comfy-review>`:c}
      ${this.packOpen?le(this.environmentId,this.context,()=>{this.packOpen=!1}):c}`}waiting(e){return r`<div class="bg" aria-hidden="true"></div><div class="beam" aria-hidden="true"></div>
      <div class="work">${Ke({strands:He([]),installed:"",latest:"",coreMoves:!1,earlier:[],picked:this.picked,hot:""})}
        <section class="stage"><div class="stack"><div class="cola"><section class="core"><div class="kind"><h3>${n("coreTitle")}</h3><span>${n("upCoreKind")}</span></div>
          ${e?r`<div class="wait-error" role="alert">${e}</div><button type="button" class="bare link" @click=${()=>$(this.environmentId).nudge()}>${n("retry")}</button>`:r`<p class="reading" role="status">${n(this.jobs.some(f)?"inventoryAfterUpdate":"upReading")}</p>`}</section></div>
          <div class="colb"><aside class="side">${L({...this.boardActions(),jobs:this.jobs,leaf:"updates"})}</aside></div></div></section></div>
      <header class="top"><b>${n("upTitle")}</b></header>`}render(){let e=this.management.data;if(this.toggleAttribute("data-found",!1),this.toggleAttribute("data-core-found",!1),!e)return r`${this.waiting(this.management.error?.message??"")}${this.windows()}`;let o=Le(e),{check:a,core:i,all:s,loud:d,calm:l,omitted:p,available:u,coreMoves:m,installedCore:v,latestCore:h}=o,b=this.op,H=x(b),ze=bt(e.components,n("frontend")),I=e.components??[],D=[...[...d,...l].map(g=>({id:g.id,up:P(g)})),...p.map(g=>({id:g.id,off:!0}))],{earlier:At}=De(this.jobs,this.view,v),M=!!a;this.toggleAttribute("data-found",m||u.length>0),this.toggleAttribute("data-core-found",m);let Tt=g=>this.context.navigate("comfy",g),Bt=this.evidence(i,"core");return r`<div class="bg" aria-hidden="true"></div><div class="beam" aria-hidden="true"></div>
      <div class="work">
        ${Ke({strands:He(D),installed:v,latest:h,coreMoves:m,earlier:At,picked:this.picked,hot:this.hot})}
        <section class="stage"><div class="stack">
          <div class="cola">
            <section class="core">
              <div class="kind"><h3>${n("coreTitle")}</h3><span>${n("upCoreKind")}</span>${i?Ye(Y(i)):c}</div>
              <dl class="big"><div><dt class="sr">${n("installedVersion")}</dt><dd>${v}</dd></div>${m?r`<span aria-hidden="true">→</span><div><dt class="sr">${n("latestStable")}</dt><dd>${h}</dd></div>`:c}</dl>
              <div class="facts">${ze.map(g=>r`<div><small>${g.name}</small><span title=${g.version}>${g.version}</span></div>`)}</div>
              <div class="core-action">${X(b,null,"updates",!1,Tt)}
                ${m?r`<button type="button" class="core-go" ?disabled=${!H||!!this.busy} @click=${()=>this.reviewPlan({kind:"core-update"})}>${n("coreUpdate")}</button>`:c}</div>
              ${Bt??(M?c:r`<p class="first">${n("checkCoreFirst")}</p>`)}
              <div class="support">${this.packLine()}
                ${I.length?r`<details class="components"><summary>${n("componentTitle")}</summary><dl>${I.map(g=>r`<div><dt>${g.name}</dt><dd>${g.version||"—"}</dd><dd>${g.status&&g.status!=="installed"?g.status:""}</dd></div>`)}</dl></details>`:c}</div>
            </section>
            ${this.past(v)}
          </div>
          <div class="colb">
            <section class="nodes" ?data-dim=${!!this.hot} ?data-long=${d.length+l.length+p.length>8}>
              <header class="zone"><h3>${n("customNodeTitle")}</h3><small>${n("upOnBase",{count:s.length})}</small>
                <span class="selection">${u.length&&H?r`<button type="button" class="bare" @click=${()=>{this.picked=new Set(u.map(g=>g.id))}}>${n("selectAvailable")}</button>`:c}
                  ${this.picked.size?r`<button type="button" class="bare" @click=${()=>{this.picked=new Set}}>${n("clearSelection")}</button>`:c}</span></header>
              ${d.map(g=>this.row(g,M,!0))}
              ${l.length?r`<details class="calm" open><summary><strong>${n(M?"upCalmChecked":"upCalmUnchecked",{count:l.length})}</strong></summary><div class="lines">${l.map(g=>this.row(g,M,!1))}</div></details>`:c}
              ${p.length?r`<details class="omitted" open><summary><h4>${n("excludedUpdates")}</h4><small>${p.length}</small></summary><div class="lines">${p.map(g=>this.row(g,M,!1))}</div></details>`:c}
              ${s.length?c:r`<p class="empty">${n(M?"noMatchingUpdates":"unchecked")}</p>`}
            </section>
            <aside class="side">${this.board()}</aside>
          </div>
        </div></section>
      </div>
      <header class="top"><b>${n("upTitle")}</b><awiw-comfy-env-picker class="env" .items=${this.context.environments()} .current=${this.context.environment()} .pick=${g=>this.context.select(g)}></awiw-comfy-env-picker><small>${a?.checkedAt?n("checked",{time:new Date(a.checkedAt).toLocaleString(E())}):n("unchecked")}</small>
        ${a?r`<p class="found"><span class="c">${n("coreTitle")}</span> ${m?r`${v} → <em>${h}</em>`:n(i?Y(i):"updateNotChecked")}<i>·</i><span class="n">${n("customNodeTitle")}</span> ${n("upSumNodes",{available:u.length,current:o.current,excluded:p.length})}</p>`:c}</header>
      <footer class="act"><div>${this.picked.size?r`<strong>${n("selectedCount",{count:this.picked.size})}</strong>`:c}<small>${n("requirementsHelp")}</small></div>
        ${this.picked.size?r`          <label class="script" title=${n("scriptHelp")}><input type="checkbox" .checked=${this.script} @change=${g=>{this.script=g.target.checked}}><i aria-hidden="true"></i><span>${n("script")}</span></label>
          <button type="button" class="primary" ?disabled=${!H||!!this.busy} @click=${()=>this.reviewPlan({kind:"nodes-update",names:[...this.picked]})}>${n("selectedUpdates",{count:this.picked.size})}</button>`:c}
        <button type="button" class=${M?"":"primary"} ?disabled=${this.busy==="checking"} @click=${()=>this.check()}>${n(this.busy==="checking"?"checking":"check")}</button></footer>
      ${this.busy?r`<p class="working" role="status">${n(this.busy)}</p>`:c}
      ${this.failure&&!this.plan?r`<p class="failure" role="alert" @click=${()=>{this.failure=""}}>${this.failure}</p>`:c}
      ${this.windows()}`}};customElements.define("awiw-comfy-updates",Q);var ee=null;function xa(t,e){if(ao(),e.leaf==="updates"){let o=new Q;o.context=e,ee=o}else{let o=new Z;o.context=e,ee=o}t.replaceChildren(ee)}function ao(){ee?.remove(),ee=null}export{xa as mount,ao as unmount};
