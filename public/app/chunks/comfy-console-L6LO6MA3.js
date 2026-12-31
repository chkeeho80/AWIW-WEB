import{a as P}from"./chunk-47UKKKKJ.js";import{a as E}from"./chunk-3D4TNQSZ.js";import{a as h,b as z,e as S,g as T}from"./chunk-WW3FRFBH.js";import{a as k,e as $,f as I,k as g}from"./chunk-NQ2OD2AA.js";import{a as x,b as a,e as d,h as w,i as C}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var F=["starting","running","interrupting"],R=o=>`/api/comfy/environments/${encodeURIComponent(o)}/terminal`,c=o=>o.reply?.session&&o.reply.session.id===o.sessionId?o.reply.session:null;function A(o,e){let t=e.session,r=!!t&&t?.id===o.sessionId,n=r?o.output:"",i=r?o.cursor:null;return t?(n=t.outputIsDelta&&i===t.outputStart?n+t.output:t.output,n=n.slice(-(e.capabilities?.transcriptLimit||131072)),i=t.outputEnd):(n="",i=null),{reply:e,sessionId:t?.id??"",output:n,cursor:i,error:null}}async function O(o,e,t){let r=new URLSearchParams;e.sessionId&&r.set("sessionId",e.sessionId),e.sessionId&&e.cursor!=null&&r.set("after",String(e.cursor));try{return A(e,await g(R(o)+(r.size?`?${r}`:""),{signal:t}))}catch(n){if(z(n))throw n;let i=h(n);return e.sessionId&&i.status===404?O(o,{...e,sessionId:"",output:"",cursor:null},t):{...e,error:i}}}var f=T(o=>S({initial:{reply:null,sessionId:"",output:"",cursor:null,error:null},read:(e,t)=>O(o,e,t),delay:e=>F.includes(c(e)?.status??"")?650:3e3,pauseWhenHidden:!0}));function H(o,e){let t=f(o);t.set({...t.get(),sessionId:e,output:"",cursor:null,error:null}),t.nudge()}async function V(o,e){let t=f(o),r=t.get(),n={...r.sessionId?{sessionId:r.sessionId}:{},...e},i=await g(R(o),{body:n});t.set(A(t.get(),i)),t.nudge()}var D=x`
  :host {
    position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; container-type: size;
    background: var(--color-stage); color: var(--color-ink); line-height: 1.5;
  }
  h2, p, pre { margin: 0; font: inherit; }
  details > summary { list-style: none; cursor: pointer; }
  details > summary::-webkit-details-marker { display: none; }
  strong, b { font-weight: inherit; }
  .console button:disabled { opacity: .35; cursor: default; }

  .console { position: absolute; inset: 0; }
  .console::before {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(900px 600px at 50% 108%, color-mix(in srgb, var(--color-violet) 8%, transparent), transparent 70%),
      radial-gradient(700px 500px at 8% 0%, color-mix(in srgb, var(--color-info) 6%, transparent), transparent 70%);
  }

  /* sessions: words on the top line */
  .tabs { position: absolute; left: 64px; right: 64px; top: 30px; display: flex; align-items: baseline; gap: 26px; font-size: var(--font-size-14); color: var(--color-ink-subtle); white-space: nowrap; }
  /* The app's floating side menu: the top line stands clear of it. */
  @media (min-width: 721px) and (min-height: 860px) { .tabs { left: 84px; } }
  .tab-list { display: flex; align-items: baseline; gap: 26px; min-width: 0; margin: -4px; padding: 4px; overflow: hidden; }
  .tab { display: inline-flex; align-items: baseline; gap: var(--spacing-8); color: var(--color-ink-subtle); transition: color .2s; }
  .tab:hover, .tab[aria-pressed=true] { color: var(--color-ink); }
  .tab[aria-pressed=true] { font-weight: var(--weight-medium); }
  .tab i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-ink-faint); align-self: center; transition: background .3s, box-shadow .3s; }
  .tab:is([data-state=ready], [data-state=starting]) i { background: var(--color-accent); }
  .tab:is([data-state=running], [data-state=interrupting]) i { background: var(--color-accent); box-shadow: var(--shadow-glow-accent); }
  @container style(--motion:full) { .tab:is([data-state=running], [data-state=interrupting]) i { animation: beat 1.4s ease-in-out infinite; } }
  @keyframes beat { 50% { opacity: .35; } }
  .tab small { font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
  .tab:not([data-state=ended]):not([data-state=running]) small { display: none; }
  .removed { position: relative; font-size: var(--font-size-13); }
  .removed > summary { color: var(--color-ink-subtle); }
  .removed > summary:hover { color: var(--color-ink); }
  .removed > div { position: absolute; left: -18px; top: 30px; min-width: 296px; padding: 10px 18px; border-radius: var(--radius-16); background: var(--color-raised-2); box-shadow: var(--shadow-popover); }
  .removed-row { display: flex; justify-content: space-between; gap: 24px; padding: 7px 0; color: var(--color-ink); }
  .removed-row button { color: var(--color-accent); }
  .where { margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-family-mono); font-size: var(--font-size-12); color: var(--color-ink-subtle); }

  /* the column: what was said above, the line below */
  .column { position: absolute; left: 50%; top: 0; bottom: 0; width: min(1120px, calc(100% - 128px)); transform: translateX(-50%); }
  .flow {
    position: absolute; left: -24px; right: -6px; top: 84px; bottom: 252px; padding: 0 6px 6px 24px; scroll-padding-block: 8px; overflow: hidden auto; scrollbar-width: none;
    display: flex; flex-direction: column; mask: linear-gradient(transparent, var(--color-ink) 22%); transition: opacity .5s;
  }
  .flow::-webkit-scrollbar { display: none; }
  .console[data-stage=empty] .flow { opacity: 0; pointer-events: none; }
  .pad { flex: 1 0 60px; }
  .flow > :not(.pad) { flex: none; }
  .notice { padding: 6px 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); word-break: keep-all; }
  .divider { padding: 6px 0 10px; font-family: var(--font-family-mono); font-size: var(--font-size-12); color: var(--color-ink-faint); }
  .records-notice { padding: 6px 0; font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .legacy { padding: 6px 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .legacy > summary, .transcript > summary { font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .legacy > summary:hover, .transcript > summary:hover { color: var(--color-ink); }
  .transcript > summary { display: inline-block; padding: 10px 0 4px; }
  pre { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.75; color: var(--color-ink-muted); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  pre { --focus-gap: -2px; }

  .record { display: grid; grid-template-columns: minmax(0, auto) 1fr; column-gap: 14px; align-items: baseline; padding: 12px 0 6px 22px; margin-left: -24px; border-left: 2px solid transparent; transition: border-color .4s; }
  .record > header { grid-column: 1; grid-row: 1; display: flex; align-items: baseline; gap: 12px; min-width: 0; cursor: pointer; }
  .record code { font-family: var(--font-family-mono); font-size: var(--font-size-18); color: var(--color-ink); letter-spacing: -.01em; overflow-wrap: anywhere; user-select: text; transition: font-size .35s var(--ease-out), color .3s; }
  .record .state { font-size: var(--font-size-13); color: var(--color-accent); white-space: nowrap; }
  .record > footer { grid-column: 2; grid-row: 1; display: flex; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .record .exit[data-code="0"] { display: none; }
  .record > pre { grid-column: 1 / -1; grid-row: 2; margin-top: 6px; }
  .record[data-shut=true] > pre { display: none; }
  .record[data-shut=true] code { font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .record[data-shut=true] > header:hover code { color: var(--color-ink); }
  .record[data-state=running] { border-left-color: var(--color-accent); }
  .record:is([data-state=failed], [data-state=interrupted]) :is(code, .exit), .record[data-state=interrupted] .state { color: var(--color-danger); }
  .record[data-state=interrupted] .exit { display: none; }

  /* the one line */
  .bottom { position: absolute; left: 0; right: 0; top: calc(100% - 204px); transition: top .7s var(--ease-out), transform .7s var(--ease-out); }
  .console[data-stage=empty] .bottom { top: 50%; transform: translateY(-50%); }
  .hello, .hello-sub { height: 0; opacity: 0; overflow: hidden; transition: opacity .3s, height .5s var(--ease-out), margin .5s; }
  .hello { font-size: var(--font-size-greeting); font-weight: var(--weight-bold); letter-spacing: -.045em; line-height: 1.1; color: var(--color-ink); white-space: nowrap; }
  .hello-sub { font-size: var(--font-size-16); line-height: 24px; color: var(--color-ink-muted); word-break: keep-all; }
  .console[data-stage=empty] .hello { height: 1.1em; opacity: 1; margin-bottom: 14px; }
  .console[data-stage=empty] .hello-sub { height: 24px; opacity: 1; margin-bottom: 34px; }
  .follow { position: absolute; right: 28px; top: -34px; font-size: var(--font-size-13); color: var(--color-accent); }
  .console[data-stage=empty] .follow { display: none; }
  .error { position: absolute; left: 28px; right: 150px; top: -34px; font-size: var(--font-size-13); color: var(--color-danger); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .reply, .hint { position: absolute; left: 28px; top: -34px; display: flex; gap: 14px; align-items: baseline; font-size: var(--font-size-13); white-space: nowrap; overflow: hidden; }
  .reply { right: 160px; color: var(--color-violet); }
  .reply small { color: var(--color-ink-subtle); overflow: hidden; text-overflow: ellipsis; }
  .hint { right: 28px; color: var(--color-progress); }
  .hint b { color: var(--color-accent); font-weight: var(--weight-medium); }
  .hint:hover b { text-decoration: underline; }
  .bottom:has(.reply) .error, .bottom:has(.hint) :is(.follow, .error) { top: -58px; }

  .field { display: flex; align-items: center; gap: 14px; height: 72px; padding: 0 12px 0 28px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-line) 60%, transparent); transition: background .25s, box-shadow .25s; }
  .field:focus-within { background: var(--color-line); box-shadow: var(--shadow-ring-line); }
  .mark { font-family: var(--font-family-mono); font-size: var(--font-size-20); line-height: 1.5; color: var(--color-accent); transition: color .3s; }
  .mark::before { content: "›"; }
  .console[data-mode=reply] .mark { color: var(--color-violet); }
  .console[data-mode=reply] .mark::before { content: "↳"; }
  .console:is([data-mode=closed], [data-mode=wait]) .mark { color: var(--color-ink-faint); }
  .field input {
    flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--color-ink);
    font-family: var(--font-family-mono); font-size: var(--font-size-18); caret-color: var(--color-accent);
  }
  .console[data-mode=reply] .field input { caret-color: var(--color-violet); }
  .field input::placeholder { color: var(--color-ink-faint); font-family: var(--font-family-ui); font-size: var(--font-size-16); }
  .field button { display: inline-flex; align-items: center; justify-content: center; height: 48px; padding: 0 26px; border-radius: var(--radius-pill); font-size: var(--font-size-14); white-space: nowrap; transition: transform .3s var(--ease-out), background .3s, opacity .2s; }
  .open, .go { background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); }
  :is(.open, .go):hover:not(:disabled) { transform: scale(1.04); }
  .console[data-mode=reply] .go { background: var(--color-violet); }
  .stop { color: var(--color-danger); padding: 0 22px; }
  .stop:hover { background: color-mix(in srgb, var(--color-danger) 10%, transparent); }

  /* what you could say */
  .say { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 26px; margin: 20px 28px 0; min-height: 26px; font-size: var(--font-size-14); color: var(--color-ink-subtle); transition: opacity .3s; }
  .say-label { color: var(--color-ink-faint); }
  .say button { color: var(--color-ink-muted); transition: color .2s, transform .3s var(--ease-out); }
  .say button:hover:not(:disabled) { color: var(--color-ink); transform: translateY(-1px); }
  .saved { display: inline-flex; align-items: baseline; gap: 4px; }
  .say .use { color: var(--color-accent); }
  .say .drop { width: 16px; text-align: center; font-size: var(--font-size-16); line-height: 1; color: var(--color-ink-subtle); opacity: 0; transition: opacity .2s; }
  .saved:hover .drop, .drop:focus-visible { opacity: 1; }
  .say .drop:hover { color: var(--color-danger); }
  .say .save { color: var(--color-ink-subtle); }
  .console:is([data-mode=reply], [data-mode=wait]) .say { opacity: 0; pointer-events: none; }
  .foot { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 20px 28px 0; font-size: var(--font-size-12); color: var(--color-ink-faint); }
  .foot button { color: var(--color-ink-subtle); transition: color .2s; }
  .foot button:hover { color: var(--color-ink); }
  .help {
    position: absolute; right: 20px; bottom: calc(100% + 14px); width: min(520px, calc(100% - 40px)); padding: 20px 24px; border-radius: var(--radius-24);
    background: var(--color-raised-2); box-shadow: var(--shadow-popover); font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink);
  }
  .help > p + p { margin-top: 8px; }

  @container (max-width: 1100px) { .tabs { left: 36px; right: 36px; } .column { width: calc(100% - 72px); } .where { display: none; } }
  @container (max-height: 760px) { .flow { top: 70px; } .console[data-stage=empty] .hello-sub { margin-bottom: 24px; } }
  @container (min-height: 1300px) {
    .column { width: min(1400px, calc(100% - 128px)); }
    .tabs { font-size: var(--font-size-16); } .where { font-size: var(--font-size-14); } .hello-sub { font-size: var(--font-size-20); }
    .field { height: 86px; padding-left: 34px; } .field input { font-size: var(--font-size-22); } .field input::placeholder { font-size: var(--font-size-18); }
    .field button { height: 60px; padding: 0 32px; font-size: var(--font-size-18); }
    .say { font-size: var(--font-size-16); } .foot { font-size: var(--font-size-14); }
    .record code { font-size: var(--font-size-22); } .record[data-shut=true] code { font-size: var(--font-size-16); } pre { font-size: var(--font-size-16); }
    .bottom { top: calc(100% - 250px); } .flow { bottom: 280px; }
  }
`;$("comfyConsole",{en:{title:"Console",sessions:"Sessions",output:"Console output",hello:"Talk to ComfyUI’s Python",helloSub:"Install or remove packages and check versions here. ComfyUI does not have to be on.",often:"Often used",saveThis:"+ Save what I typed",backToNew:"↓ Back to the newest output",stopShort:"Stop",openSession:"Open a session",placeholder:"Type a command or pick one below",placeholderReply:"Running · if it asks something, answer here",placeholderWait:"Waiting for the shell…",placeholderClosed:"Open a session to type commands",otherPython:"As typed, this goes to this PC’s own Python, not ComfyUI’s.",useEnvPython:"Use ComfyUI’s Python",fullTranscript:"Full session transcript",legacyOutput:"Earlier session output",legacyHelp:"This output predates structured command records. Its command boundaries and exit codes are not inferred.",recordsDropped:"Earlier command records omitted ({count})",record_running:"Running",record_completed:"Completed",record_failed:"Failed",record_interrupted:"Interrupted",record_unknown:"Completion unconfirmed",unknownExit:"The shell did not report a verified command exit code.",commandExit:"Exit code {code}",commandDuration:"{seconds}s",recordTruncated:"Earlier output trimmed",replyMode:"Reply to running command",userPermissions:"Commands run with your local user permissions.",removeSession:"Remove session",endBeforeRemove:"End a session before removing it from this list.",removedSessions:"Removed sessions ({count})",restoreSession:"Restore",restoreSessionNamed:"Restore {name}",about:"About this console",description:"A persistent shell in this ComfyUI environment. Working folder and environment changes stay in this session.",limitation:"Line-based programs and interactive replies are supported. Full-screen terminal programs are not supported.",noSession:"Open a console session to run commands in the selected environment.",starting:"Starting",ready:"Ready",running:"Running command",interrupting:"Interrupting",ended:"Ended",end:"End session",copy:"Copy transcript",copied:"Transcript copied.",command:"Command",input:"Reply to running command",run:"Run command",sendInput:"Send input",commandHelp:"Enter to run · Up / Down for command history. Commands run with your local user permissions.",inputHelp:"Your reply goes to the running program. It is not saved in command history.",remove:"Remove saved command",python:"Python version",pythonPath:"Python executable",pip:"Pip version",packages:"Installed Python packages",templateHelp:"Templates and saved commands fill the input; they run only when you press Run.",error:"Console request failed.",endedHelp:"This transcript is retained. Open a new session to run commands.",truncated:"Earlier output was trimmed to keep this transcript bounded.",reset:"The shell restarted during an interrupt; its working folder was retained, but shell variables were reset."},ko:{title:"콘솔",sessions:"세션",output:"콘솔 출력",hello:"ComfyUI의 Python에게 말하기",helloSub:"패키지를 깔거나 지우고, 버전을 확인하는 곳이에요. ComfyUI가 꺼져 있어도 돼요.",often:"자주 쓰는 것",saveThis:"+ 지금 쓴 명령 저장",backToNew:"↓ 새 출력으로",stopShort:"멈추기",openSession:"세션 열기",placeholder:"명령을 쓰거나 아래에서 고르세요",placeholderReply:"실행 중이에요 · 무언가 물어보면 여기에 대답하세요",placeholderWait:"셸을 기다리는 중…",placeholderClosed:"세션을 열면 명령을 쓸 수 있어요",otherPython:"이대로 쓰면 ComfyUI가 아니라 이 PC의 다른 Python으로 가요.",useEnvPython:"ComfyUI의 Python으로 바꾸기",fullTranscript:"세션 전체 출력",legacyOutput:"이전 세션 출력",legacyHelp:"명령별 기록 기능 이전의 출력입니다. 명령 경계나 종료 코드를 추정하지 않습니다.",recordsDropped:"이전 명령 기록 {count}개 생략",record_running:"실행 중",record_completed:"완료",record_failed:"실패",record_interrupted:"중단됨",record_unknown:"완료 확인 안 됨",unknownExit:"셸이 확인된 명령 종료 코드를 보고하지 않았습니다.",commandExit:"종료 코드 {code}",commandDuration:"{seconds}초",recordTruncated:"이전 출력 일부 생략",replyMode:"실행 중인 명령에 응답",userPermissions:"명령은 이 PC의 현재 사용자 권한으로 실행됩니다.",removeSession:"세션 삭제",endBeforeRemove:"목록에서 삭제하려면 먼저 세션을 종료하세요.",removedSessions:"삭제한 세션 ({count})",restoreSession:"복구",restoreSessionNamed:"{name} 복구",about:"콘솔 사용 안내",description:"선택한 ComfyUI 환경에서 유지되는 셸입니다. 작업 폴더와 환경 변수 변경은 이 세션에 유지됩니다.",limitation:"줄 단위 명령과 실행 중 응답 입력을 지원합니다. 전체 화면 터미널 프로그램은 지원하지 않습니다.",noSession:"콘솔 세션을 열면 선택한 환경에서 명령을 실행할 수 있습니다.",starting:"시작 중",ready:"입력 가능",running:"명령 실행 중",interrupting:"중단 중",ended:"종료됨",end:"세션 종료",copy:"기록 복사",copied:"콘솔 기록을 복사했습니다.",command:"명령",input:"실행 중인 명령에 응답",run:"명령 실행",sendInput:"응답 보내기",commandHelp:"Enter로 실행 · 위/아래 화살표로 이전 명령. 명령은 현재 사용자 권한으로 실행됩니다.",inputHelp:"입력은 실행 중인 프로그램으로 전달되며 명령 기록에는 저장하지 않습니다.",remove:"저장한 명령 삭제",python:"Python 버전",pythonPath:"Python 실행 파일",pip:"Pip 버전",packages:"설치된 Python 패키지",templateHelp:"템플릿과 저장한 명령은 입력란에만 들어갑니다. 실행 버튼을 눌러야 실행됩니다.",error:"콘솔 요청을 처리하지 못했습니다.",endedHelp:"이 세션의 기록은 보관됩니다. 새 세션을 열면 명령을 실행할 수 있습니다.",truncated:"기록 크기 제한으로 오래된 출력 일부가 생략되었습니다.",reset:"중단 과정에서 셸이 다시 시작되었습니다. 작업 폴더는 유지됐지만 셸 변수는 초기화됐습니다."}});var s=(o,e)=>I(`comfyConsole.${o}`,e);var q=o=>!!(o&&o.status!=="ended");function M(o,e){if(!o||o.commandRecordsVersion!==1||!Array.isArray(o.commands)||!o.commands.length)return[];let t=[];o.commandsDropped&&t.push({kind:"dropped",key:"notice",count:o.commandsDropped}),String(o.legacyOutput||"").trim()&&t.push({kind:"legacy",key:"legacy",output:o.legacyOutput});let r=o.commands.filter(n=>n&&typeof n.id=="string"&&typeof n.command=="string");return r.forEach((n,i)=>{let l=e.get(`${o.id}/${n.id}`)??(i===r.length-1||n.status==="running");t.push({kind:"record",key:n.id,record:n,shut:!l})}),t}function B(o,e){let t=String(o||"").match(/^\s*(pip3?|python3?|py)(?:\.exe)?(?=\s|$)(.*)$/i);return t?L(e)+(/^pip/i.test(t[1])?" -m pip":"")+t[2]:""}var L=o=>o==="cmd.exe"?'"%AWIW_PYTHON%"':'"$AWIW_PYTHON"',U=["python","pythonPath","pip","packages"];function N(o,e){let t=L(e);return{python:`${t} --version`,pythonPath:`${t} -c "import sys; print(sys.executable)"`,pip:`${t} -m pip --version`,packages:`${t} -m pip list`}[o]}var _=(o="")=>o.split(/[\\/]/).filter(Boolean).slice(-3).join("\\");function W(o,e,t,r){let n=e??o.length,i=Math.max(0,Math.min(o.length,n+(r==="ArrowUp"?-1:1)));return{index:i,text:i===o.length?t:o[i]}}function K(o,e){let t=c(o),r=o.reply,n=r?.sessions??[],i=q(t),l=!!t?.canInput,b=!!(t&&t.commandRecordsVersion===1&&t.commands?.length),j={create:!!r&&!n.some(y=>y.canEnd),interrupt:!!t?.canInterrupt,end:!!t?.canEnd,"delete-session":t?.status==="ended",save:!!t?.canCommand,copy:!!o.output},p=[];return!t&&!o.sessionId&&r&&p.push("noSession"),(t?.restartCount??0)>0&&p.push("reset"),(t?.retainedFrom??0)>0&&p.push("truncated"),t?.status==="ended"&&p.push("endedHelp"),{session:t,sessions:n,removed:r?.removedSessions??[],saved:r?.savedCommands??[],shell:r?.capabilities?.shell??"",stage:!t||i&&!b&&!t.history?.length&&!t.currentCommand?"empty":"started",mode:l?"reply":t?.canCommand?"command":i?"wait":"closed",running:["running","interrupting"].includes(t?.status??""),structured:b,notices:p,enabled:y=>!e&&j[y],canType:!e&&!!(t?.canCommand||l),canInsert:!e&&!!t?.canCommand,placeholder:l?"placeholderReply":t?.canCommand?"placeholder":i?"placeholderWait":"placeholderClosed"}}var v=new Map,u=class extends w{static properties={context:{attribute:!1},value:{state:!0},busy:{state:!0},failure:{state:!0},follow:{state:!0},aboutOpen:{state:!0},typed:{state:!0},folds:{state:!0}};static styles=[C,E,D];stop=null;shownSession="";historyIndex=null;pendingInput="";onVisible=()=>{document.hidden||this.live?.nudge()};constructor(){super(),this.value={reply:null,sessionId:"",output:"",cursor:null,error:null},this.busy=!1,this.failure="",this.follow=!0,this.aboutOpen=!1,this.typed="",this.folds=new Map}get environmentId(){return this.context.environment()?.id??""}get live(){return this.environmentId?f(this.environmentId):null}draftKey(e){return`${this.environmentId}/${e}`}connectedCallback(){super.connectedCallback(),this.stop=this.live?.subscribe(e=>{this.value=e})??null,this.live&&(this.value=this.live.get()),document.addEventListener("visibilitychange",this.onVisible)}disconnectedCallback(){this.keepDraft(),this.stop?.(),this.stop=null,document.removeEventListener("visibilitychange",this.onVisible),super.disconnectedCallback()}get input(){return this.renderRoot.querySelector(".field input")}keepDraft(){this.shownSession&&this.input&&v.set(this.draftKey(this.shownSession),this.input.value)}willUpdate(e){e.has("value")&&this.value.sessionId!==this.shownSession&&(this.keepDraft(),this.shownSession=this.value.sessionId,this.typed=v.get(this.draftKey(this.shownSession))??"",this.historyIndex=null,this.pendingInput="",this.lineText=this.typed)}lineText=null;updated(){let e=this.input;if(e&&this.lineText!==null&&(e.value=this.lineText,this.lineText=null),this.follow){let t=this.renderRoot.querySelector(".flow");t&&(t.scrollTop=t.scrollHeight)}}async act(e){if(this.busy||!this.environmentId)return!1;this.busy=!0,this.failure="";try{return await V(this.environmentId,e),!0}catch(t){return this.failure=h(t).message||s("error"),!1}finally{this.busy=!1}}setLine(e){let t=this.input;t&&(t.value=e,this.typed=e,this.historyIndex=null,t.focus())}insert(e){c(this.value)?.canCommand&&!this.busy&&this.setLine(e)}async submit(e){e.preventDefault();let t=this.input,r=c(this.value),n=!!r?.canInput;if(!t)return;let i=t.value;if(!n&&!i.trim()||this.busy||!(n||r?.canCommand))return;t.value="",this.typed="",this.historyIndex=null,this.pendingInput="",v.set(this.draftKey(this.shownSession),""),await this.act(n?{action:"input",text:i}:{action:"command",command:i})||(t.value=i,this.typed=i),t.focus()}keydown(e){let t=c(this.value);if(!t?.canCommand||e.key!=="ArrowUp"&&e.key!=="ArrowDown"||!t.history?.length)return;e.preventDefault();let r=e.target;this.historyIndex===null&&(this.pendingInput=r.value);let n=W(t.history,this.historyIndex,this.pendingInput,e.key);this.historyIndex=n.index,r.value=n.text,this.typed=n.text}scrolled(e){let t=e.target;t.scrollHeight-t.clientHeight-t.scrollTop>32&&(this.follow=!1)}followAgain(){this.follow=!0}toggleCard(e){e.record.status!=="running"&&(this.folds=new Map(this.folds).set(`${this.value.sessionId}/${e.key}`,e.shut))}async copy(){await P(this.value.output)?this.context.toast(s("copied"),{kind:"success"}):(this.failure=s("error"),this.context.toast(s("error"),{kind:"error"}))}select(e){this.busy||!this.value.reply?.sessions.some(t=>t.id===e)||(this.keepDraft(),this.failure="",H(this.environmentId,e))}tabs(e){let t=this.context.environment(),r=[t?.name,e.shell,_(e.session?.cwd)].filter(Boolean).join(" · ");return a`<nav class="tabs" aria-label=${s("sessions")}>
      <div class="tab-list">${e.sessions.map(n=>a`<button type="button" class="tab" data-state=${n.status} aria-pressed=${String(n.id===this.value.sessionId)}
        title=${s(n.status)+(n.currentCommand?` · ${n.currentCommand}`:"")} ?disabled=${this.busy} @click=${()=>this.select(n.id)}>
        <i aria-hidden="true"></i><strong>${n.title}</strong><small>${s(n.status)}</small></button>`)}</div>
      ${e.removed.length?a`<details class="removed"><summary>${s("removedSessions",{count:e.removed.length})}</summary>
        <div>${e.removed.map(n=>a`<div class="removed-row"><span>${n.title}</span><button type="button" aria-label=${s("restoreSessionNamed",{name:n.title})}
          ?disabled=${this.busy} @click=${()=>{this.act({action:"restore-session",sessionId:n.id})}}>${s("restoreSession")}</button></div>`)}</div></details>`:d}
      <span class="where" title=${[e.session?.cwd,t?.python].filter(Boolean).join(`
`)}>${r}</span>
    </nav>`}card(e){if(e.kind==="dropped")return a`<p class="records-notice">${s("recordsDropped",{count:e.count})}</p>`;if(e.kind==="legacy")return a`<details class="legacy" title=${s("legacyHelp")}><summary>${s("legacyOutput")}</summary><pre>${e.output}</pre></details>`;let{record:t}=e,r=Number.isSafeInteger(t.exitCode),n=t.status==="running"?"":r?s("commandExit",{code:t.exitCode}):s(`record_${t.status}`),i=Number.isFinite(t.durationMs)&&t.durationMs>=0?s("commandDuration",{seconds:(t.durationMs/1e3).toFixed(1)}):"";return a`<article class="record" data-state=${t.status} data-shut=${String(e.shut)}>
      <header @click=${()=>this.toggleCard(e)}><code title=${[t.cwd,t.command].filter(Boolean).join(`
`)}>${t.command}</code>
        ${["running","interrupted"].includes(t.status)?a`<span class="state">${s(`record_${t.status}`)}</span>`:d}</header>
      ${t.output?a`<pre>${t.output}</pre>`:d}
      <footer>${n?a`<span class="exit" data-code=${r?String(t.exitCode):"unknown"} title=${t.status!=="running"&&t.exitCode==null?s("unknownExit"):""}>${n}</span>`:d}
        ${i?a`<span>${i}</span>`:d}${t.outputTruncated?a`<span>${s("recordTruncated")}</span>`:d}</footer>
    </article>`}flow(e){let t=e.session,r=e.notices.map(i=>s(i)).join(" "),n=[t?.createdAt?new Date(t.createdAt).toLocaleString(k()):"",e.shell,t?.cwd].filter(Boolean).join(" · ");return a`<div class="flow" @scroll=${this.scrolled}><div class="pad"></div>
      ${r?a`<p class="notice">${r}</p>`:d}
      <div class="divider">${n}</div>
      ${e.structured?a`<div class="records">${M(t,this.folds).map(i=>this.card(i))}</div>`:d}
      <details class="transcript" ?open=${!e.structured}><summary ?hidden=${!e.structured}>${s("fullTranscript")}</summary>
        <pre tabindex="0" role="log" aria-live="off" aria-label=${s("output")}>${this.value.output}</pre></details>
    </div>`}line(e){let t=e.mode==="reply",n=e.session?.canCommand?B(this.typed,e.shell):"",i=this.failure||this.value.error?.message||"";return a`<div class="bottom">
      <h2 class="hello">${s("hello")}</h2><p class="hello-sub">${s("helloSub")}</p>
      ${this.follow?d:a`<button type="button" class="follow" @click=${this.followAgain}>${s("backToNew")}</button>`}
      ${i?a`<p class="error" role="status">${i}</p>`:d}
      ${t?a`<div class="reply"><span>${s("replyMode")}</span><small>${s("inputHelp")}</small></div>`:d}
      ${n?a`<button type="button" class="hint" @click=${()=>this.setLine(n)}><span>${s("otherPython")}</span><b>${s("useEnvPython")}</b></button>`:d}
      <form class="field" @submit=${this.submit}><span class="mark" aria-hidden="true"></span>
        <input autocomplete="off" spellcheck="false" aria-label=${s(t?"input":"command")} placeholder=${s(e.placeholder)} ?disabled=${!e.canType}
          @input=${l=>{this.typed=l.target.value}} @keydown=${this.keydown}>
        ${e.enabled("interrupt")?a`<button type="button" class="stop" @click=${()=>{this.act({action:"interrupt"})}}>${s("stopShort")}</button>`:d}
        ${e.mode==="closed"&&e.enabled("create")?a`<button type="button" class="open" @click=${()=>{this.act({action:"create"})}}>${s("openSession")}</button>`:d}
        ${e.mode==="reply"||e.mode==="command"?a`<button type="submit" class="go" ?disabled=${!e.canType}>${s(t?"sendInput":"run")}</button>`:d}
      </form>
      <div class="say"><span class="say-label">${s("often")}</span>
        ${U.map(l=>a`<button type="button" ?disabled=${!e.canInsert} @click=${()=>this.insert(N(l,e.shell))}>${s(l)}</button>`)}
        ${e.saved.map(l=>a`<span class="saved"><button type="button" class="use" title=${l.command} ?disabled=${!e.canInsert} @click=${()=>this.insert(l.command)}>${l.name}</button><button type="button" class="drop" aria-label=${s("remove")} ?disabled=${this.busy} @click=${()=>{this.act({action:"delete-command",id:l.id})}}>×</button></span>`)}
        <button type="button" class="save" ?disabled=${!e.enabled("save")} @click=${()=>{let l=this.input?.value??"";l.trim()&&this.act({action:"save-command",command:l})}}>${s("saveThis")}</button>
      </div>
      <div class="foot"><span>${s("userPermissions")}</span>
        ${e.enabled("copy")?a`<button type="button" @click=${()=>{this.copy()}}>${s("copy")}</button>`:d}
        ${e.enabled("end")?a`<button type="button" @click=${()=>{this.act({action:"end"})}}>${s("end")}</button>`:d}
        ${e.enabled("delete-session")?a`<button type="button" title=${s("removeSession")} @click=${()=>{this.act({action:"delete-session"})}}>${s("removeSession")}</button>`:d}
        <button type="button" @click=${()=>{this.aboutOpen=!this.aboutOpen}}>${s("about")}</button>
      </div>
      ${this.aboutOpen?a`<div class="help">${["description","limitation","commandHelp","templateHelp"].map(l=>a`<p>${s(l)}</p>`)}</div>`:d}
    </div>`}render(){let e=K(this.value,this.busy);return a`<section class="console" data-stage=${e.stage} data-mode=${e.mode} data-running=${String(e.running)} aria-label=${s("title")}>
      <div class="column">${this.flow(e)}${this.line(e)}</div>${this.tabs(e)}
    </section>`}};customElements.define("awiw-comfy-console",u);var m=null;function ye(o,e){Y(),m=new u,m.context=e,o.replaceChildren(m)}function Y(){m?.remove(),m=null}export{ye as mount,Y as unmount};
