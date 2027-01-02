import {css} from 'lit';

export const musicStylesheet=css`
  main {--stage-wash:var(--music-wash);--tint:var(--music-light);container-type:size}
  :is([data-tint=ballad],[data-tint=indie],[data-tint=folk]) {--tint:var(--music-blue)}
  :is([data-tint=rock],[data-tint=rnb],[data-tint=hiphop]) {--tint:var(--music-rock)}
  :is([data-tint=dream],[data-tint=dance]) {--tint:var(--music-dream)}
  :is([data-tint=synth],[data-tint=acoustic],[data-tint=country],[data-tint=jazz]) {--tint:var(--music-light)}
  .studio {container-type:size;position:relative;display:grid;place-items:center;align-content:center;margin-left:var(--stage-offset,0px);padding:28px 20px 0;min-height:0}
  .studio:has(>.page:not([hidden])) {align-content:end;padding-bottom:16px}
  .pens {display:flex;padding:2px;border-radius:var(--radius-12);border:1px solid var(--create-line);background:color-mix(in srgb,var(--color-on-accent) 60%,transparent)}
  .pens button {display:flex;align-items:center;justify-content:center;gap:6px;height:26px;min-width:42px;font-size:var(--font-size-12);border-radius:var(--radius-8);color:var(--create-muted)}
  .pens [aria-pressed=true] {background:var(--create-surface);color:var(--create-paper);font-weight:600}
  .album {width:min(1120px,90cqw);display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);align-items:center;gap:clamp(60px,8cqw,120px)}
  .turntable {width:min(100%,460px,100cqh - 90px);position:relative;aspect-ratio:1;justify-self:end;filter:drop-shadow(0 32px 28px var(--music-label-core))}
  .vinyl {position:absolute;inset:0;display:grid;place-items:center;border-radius:var(--radius-pill);background:var(--music-vinyl);box-shadow:var(--shadow-music-disc)}
  .label {width:34%;aspect-ratio:1;border-radius:var(--radius-pill);display:grid;place-items:center;position:relative;font-size:var(--font-size-10);font-weight:700;letter-spacing:.12em;text-transform:uppercase;padding-top:12%;color:color-mix(in srgb,var(--music-label-core) 66%,transparent);background:radial-gradient(circle at 35% 28%,color-mix(in srgb,var(--tint) 60%,var(--create-paper)),var(--tint) 62%,color-mix(in srgb,var(--tint) 65%,var(--music-label-core)))}
  .label::after {content:'';position:absolute;inset:46%;background:var(--music-label-core);border-radius:var(--radius-pill)}
  .arm {position:absolute;top:-5%;left:94%;width:22%;color:var(--music-arm);fill:currentColor;transform-origin:50% 6%;transition:transform 1.1s cubic-bezier(.3,.7,.2,1)}
  .arm circle:first-child {fill:var(--create-surface)}
  /* While a song is made the needle comes down on the record, and the record turns fast under a glowing label. */
  [data-spinning] .arm {transform:rotate(29deg)}
  /* The needle stands over the groove of the story under the pointer (plan.ts gives both). */
  [data-aim] .arm {transform:rotate(var(--needle))}
  .grooves {position:absolute;inset:0}
  .grooves i {position:absolute;inset:calc(50% - (var(--r) + .023)*100%);border-radius:var(--radius-pill);border:1px solid color-mix(in srgb,var(--create-paper) 7%,transparent);transition:background .5s,box-shadow .5s}
  .grooves [data-on] {background:radial-gradient(closest-side,transparent calc(100% - 4.8%/(var(--r) + .023)),color-mix(in srgb,var(--tint) 46%,transparent));box-shadow:var(--shadow-music-groove)}
  .gleam,.label::before {position:absolute;inset:0;border-radius:var(--radius-pill)}
  .gleam {background:conic-gradient(transparent 0 8%,color-mix(in srgb,var(--tint) 24%,transparent) 12%,transparent 18% 50%,color-mix(in srgb,var(--create-iris) 15%,transparent) 62%,transparent 68%)}
  .label::before {content:'';background:conic-gradient(transparent 0 30%,color-mix(in srgb,var(--create-paper) 24%,transparent) 38%,transparent 46%)}
  .turntable .sheen {border-radius:var(--radius-pill)}
  @container style(--motion:full){
    .turntable {transform:perspective(1300px) rotateX(calc(8deg + var(--tilt-x,0deg))) rotateY(calc(-10deg + var(--tilt-y,0deg)));transition:transform .7s var(--ease-motion),--tint .6s}
    .turntable[data-lit] {transition:transform .18s linear,--tint .6s}
    .gleam,.label::before {animation:spin 9s linear infinite}
    [data-spinning] :is(.gleam,.label::before),[data-spinning] .label::before {animation-duration:1.8s}
    [data-spinning] .label {animation:warm 1.8s ease-in-out infinite}
  }
  @keyframes warm {50% {box-shadow:var(--shadow-music-label)}}
  @keyframes spin {to {transform:rotate(1turn)}}
  /* Beside the record: the stories, the chosen one, or its lyrics. */
  .beside {min-width:0;max-width:540px;display:grid;gap:18px;align-content:center}
  .beside h1 {margin:0;font-size:var(--font-size-create-prompt);font-weight:600;color:var(--create-muted)}
  .tracks {--room:calc(var(--font-size-music-pen)*1.6);list-style:none;margin:0 0 0 -18px;padding:0 0 var(--room);transition:padding .5s var(--ease-motion)}
  .tracks:has(.track:is(:hover,:focus-visible)) {padding-bottom:0}
  .track {display:grid;grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:0 10px;width:100%;padding:10px 18px;text-align:left;transition:translate .5s var(--ease-motion)}
  .track b {font-size:var(--font-size-music-title);font-weight:700;letter-spacing:-.04em;line-height:1.25;color:color-mix(in srgb,var(--create-paper) 74%,transparent);transition:color .3s}
  .track>span {white-space:nowrap;color:var(--create-muted);font-size:var(--font-size-13);opacity:0;transition:opacity .3s}
  .track q {grid-column:1/-1;color:var(--tint);font:var(--font-size-music-pen)/0 var(--font-family-notebook);opacity:0;transition:line-height .5s var(--ease-motion),opacity .35s}
  :is(.track,.title,.tips) q {quotes:none}
  .tracks:is(:hover,:focus-within) b {color:color-mix(in srgb,var(--create-paper) 34%,transparent)}
  .tracks .track:is(:hover,:focus-visible) {translate:10px 0}
  .tracks .track:is(:hover,:focus-visible) b {color:var(--create-paper)}
  .track:is(:hover,:focus-visible)>span {opacity:1}
  .track:is(:hover,:focus-visible) q {line-height:1.6;opacity:1}
  .then {display:flex;flex-wrap:wrap;gap:10px 24px;color:var(--create-muted);font-size:var(--font-size-create-add)}
  .then button {transition:color var(--duration-fast)}
  .then button:hover:enabled {color:var(--create-paper)}
  .then button[data-main] {color:var(--tint);font-weight:700}
  .title h2 {margin:0 0 10px;font-size:var(--font-size-music-story);line-height:1.22;letter-spacing:-.045em;word-break:keep-all;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
  .title q,.verse {font:var(--font-size-music-pen) var(--font-family-notebook);line-height:1.5}
  .title q {color:var(--tint)}
  .verse {display:block;width:100%;text-align:left;color:color-mix(in srgb,var(--create-paper) 80%,transparent);max-height:min(330px,100cqh - 230px);overflow:hidden;mask:linear-gradient(var(--create-paper) 62%,transparent)}
  .verse span {display:block;transition:color .5s}
  .verse:hover {color:var(--create-paper)}
  [data-singing] .verse span {color:color-mix(in srgb,var(--create-paper) 46%,transparent)}
  @container style(--motion:full){
    .track,.title,.verse span {animation:rise .7s var(--ease-motion) backwards;animation-delay:calc(var(--n,0)*70ms)}
    [data-singing] .verse span {animation:sing 9s linear infinite;animation-delay:calc(var(--n)*.9s)}
  }
  @keyframes sing {0%,9% {color:var(--tint)} 14%,100% {color:color-mix(in srgb,var(--create-paper) 46%,transparent)}}
  .player {width:min(470px,100%);min-width:0}
  .player h2 {font-size:var(--font-size-music-title);font-weight:700;letter-spacing:-.04em;margin:0;line-height:1.22}
  p {margin:0;overflow-wrap:anywhere}
  .player p {font-size:var(--font-size-create-body);color:var(--create-dim);line-height:1.6;margin:16px 0 18px}
  .work-strip {left:calc(var(--work-inset) - var(--stage-offset,0px))}
  .mark {flex:none;display:flex;align-items:center;justify-content:center;gap:2.5px;width:34px;height:34px;border-radius:var(--radius-10);background:linear-gradient(160deg,color-mix(in srgb,var(--music-light) 20%,var(--create-surface)),var(--create-surface) 70%);border:1px solid color-mix(in srgb,var(--music-light) 24%,transparent)}
  .mark i {width:3px;border-radius:var(--radius-pill);background:linear-gradient(var(--music-light),var(--music-dream))}
  @keyframes level {to {transform:scaleY(.4)}}
  @container style(--motion:full){.mark[data-busy] i {animation:level .6s ease-in-out infinite alternate}.mark i:nth-child(2n) {animation-delay:-.4s}}
  .beside-take {position:absolute;right:22px;top:50%;translate:0 -50%;display:grid;gap:8px}
  .beside-take hr {width:100%;margin:0;border:0;border-top:1px solid var(--create-line)}
  .beside-take :is(button,a) {display:grid;place-items:center;width:34px;height:34px;border-radius:var(--radius-8);border:1px solid var(--create-line);background:var(--create-surface);color:var(--create-paper);transition:background var(--duration-fast)}
  .beside-take :is(button,a):hover {background:var(--create-line)}
  .player {overflow:auto;max-height:calc(100cqh - 90px);scrollbar-width:thin}
  .marks {position:relative;height:24px;margin-top:12px}
  .marks span {position:absolute;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:2px 5px;font-size:var(--font-size-11);color:var(--create-dim);border-left:1px solid var(--create-line)}
  .marks [data-current] {color:var(--tint)}
  .transport {display:flex;align-items:center;gap:14px;margin:10px 0}
  .transport button {display:grid;place-items:center;width:46px;aspect-ratio:1;flex:none;border-radius:var(--radius-pill);background:var(--tint);color:var(--music-label-core)}
  .player dl {display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 14px;line-height:1.6}
  .player dt {color:var(--create-dim)}
  .player dd {margin:0;overflow-wrap:anywhere}
  .player details p {white-space:pre-wrap}
  progress {appearance:none;display:block;width:100%;height:3px;border:0;border-radius:var(--radius-pill);overflow:hidden;background:var(--create-line)}
  progress::-webkit-progress-bar {background:transparent}
  progress::-webkit-progress-value {background:var(--tint);border-radius:var(--radius-pill)}
  .transport input {width:82px;flex:none;margin-left:auto}
  audio[data-source] {width:100%;height:42px;color-scheme:dark}
  .actions {display:flex;gap:8px;flex-wrap:wrap}
  .actions button {font-size:var(--font-size-create-compact);color:var(--create-paper);padding:7px 10px;border-radius:var(--radius-8);background:var(--create-surface)}
  .actions button:hover {background:var(--create-line)}
  .player details {color:var(--create-muted);font-size:var(--font-size-create-compact);margin-top:8px}
  .player summary {cursor:pointer;padding:9px 4px}
  /* The composer: a word nobody chose by hand is quieter. */
  .dock {--box-light:var(--tint)}
  .sentence {padding-right:18px}
  .phrase[data-free] {--dial-tint:color-mix(in srgb,var(--create-paper) 72%,transparent)}
  .maker {align-self:center;flex:none;font-size:var(--font-size-create-how);color:var(--create-muted);white-space:nowrap}
  .maker a {color:var(--create-paper);text-decoration:none;transition:color var(--duration-fast)}
  .maker a:hover {color:var(--create-mint)}
  .page>.maker {justify-self:start}
  .dock[data-resting] .fold {display:none}
  .tools .next {color:var(--create-paper)}
  .tips q {color:var(--tint);font:var(--font-size-music-tag) var(--font-family-notebook);line-height:1.4}
  .tips [aria-pressed=true] b {color:var(--create-word)}
  .pair .slider {width:170px;white-space:nowrap}
  .repaint {display:grid;gap:12px;padding-block:6px 14px;color:var(--create-muted)}
  .repaint .pair {gap:26px}
  [data-wave] {width:100%;min-width:0}
  .album[data-take] {display:flex;justify-content:center;width:min(1000px,100cqw - 556px)}
  .album[data-take] .player {width:100%}
  [data-line] {display:grid;flex:1;justify-items:center;gap:6px;text-align:center;min-width:0;overflow-wrap:anywhere;font-size:var(--font-size-18)}
  [data-line] b {font-size:var(--font-size-12);color:var(--create-muted);letter-spacing:.12em}

  /* The notebook stands over the middle of the composer, below the name of the work. */
  .page {width:min(820px,92cqw);height:calc(100cqh - 36px);transform:translateX(calc(var(--stage-offset,0px)/-2));min-height:0;display:grid;grid-template-rows:28px minmax(0,1fr) auto;gap:14px}
  .page header {display:flex;align-items:center;gap:8px;font-size:var(--font-size-12);color:var(--create-muted)}
  .page header button {padding:4px 12px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  .page header span {margin-left:auto}
  .page details {color:var(--create-muted);font-size:var(--font-size-create-compact)}
  .page summary {cursor:pointer}
  .page details p {white-space:pre-line;margin-top:6px}
  .paper {position:relative;background:var(--music-note-page);box-shadow:var(--shadow-create-sheet);border-radius:var(--radius-12);padding:56px 30px 20px 85px;min-height:0;overflow:hidden;--ink-font:var(--font-family-notebook);--ink-size:var(--font-size-music-pen)}
  .paper[data-font=plain] {--ink-font:var(--font-family-ui);--ink-size:var(--font-size-18);--music-rule:var(--music-rule-plain)}
  .paper:not(:focus-within) {transform:perspective(1300px) rotateX(calc(var(--tilt-x,0deg)*.57)) rotateY(calc(var(--tilt-y,0deg)*.55));transition:transform var(--duration-base)}
  .paper::before {content:'';position:absolute;inset:0 auto 0 67px;border-left:1px solid var(--music-note-margin)}
  .pens {position:absolute;top:12px;right:14px}
  .pens [data-cm-notebook-font=pen] {min-width:60px;font-family:var(--font-family-notebook);font-size:var(--font-size-music-tag)}
  .sheet {position:relative;overflow:hidden;height:100%}
  .sheet textarea,.ink {width:100%;font:var(--ink-size)/var(--music-rule) var(--ink-font);padding:0;margin:0;border:none;white-space:pre-wrap;overflow-wrap:break-word;letter-spacing:normal;tab-size:4}
  .sheet textarea {scrollbar-width:none;position:absolute;inset:0;resize:none;display:block;height:100%;background:transparent;color:transparent;caret-color:var(--create-paper);outline:none}
  .sheet textarea::placeholder {color:transparent}
  .ink {pointer-events:none;min-height:100%;background:repeating-linear-gradient(transparent 0 calc(var(--music-rule) - 1px),var(--music-note-line) 0 var(--music-rule))}
  .ink.is-placeholder {color:var(--create-dim)}
  .ink i {font-style:normal}
  .cm-lyric-section {color:var(--music-blue);font-weight:700;font-size:var(--font-size-11);font-family:var(--font-family-ui);line-height:normal;letter-spacing:.14em;text-transform:uppercase}
  .cm-lyric-section[data-kind=chorus] {color:var(--music-rock)}
  .cm-lyric-section[data-kind=bridge] {color:var(--music-dream)}
  .cm-lyric-section[data-kind=outro] {color:var(--music-light)}
  .cm-lyric-caret {display:inline-block;width:0;height:1.35em;margin-right:-1.5px;border-left:1.5px solid currentColor;vertical-align:-.3em}
  @keyframes ink {from {color:var(--tint);text-shadow:0 0 9px currentColor}}
  @keyframes caret {50% {border-color:transparent}}
  @container style(--motion:full){
    .ink i {animation:ink .8s ease-out var(--cm-ink,0s) both}
    .cm-lyric-caret {animation:caret 1.06s steps(1) infinite}
  }
  .sheet .is-caret-on-label {caret-color:transparent}
  /* The takes stand in the corner of the record: it makes room for them. */
  @container (max-width:1500px){
    .album:not([data-take]):has(~.work-strip .rail-result) {width:min(1120px,100cqw - 350px);gap:clamp(48px,5cqw,90px)}
  }
  @container (max-width:1150px){
    .album[data-take] {width:calc(100% - 300px);transform:translateX(50px)}
    .beside-take {right:12px}
  }
  @container (max-height:520px){.track {padding-block:5px} .beside {gap:10px}}
  /* What finds no room is hidden but keeps its place in the page: with display:none Chrome plays the entering motion again and again. */
  @container (max-height:420px){.tracks li:nth-child(n+4),.beside .then {position:absolute;visibility:hidden}}
  /* On a record this small the name no longer fits its label. */
  @container (max-height:300px){.label {font-size:0}}
  @container (max-height:300px){.page header,.page details {display:none} .page {height:100cqh;grid-template-rows:minmax(0,1fr)}}
  @container (max-height:250px){.beside {position:absolute;visibility:hidden} .album {grid-template-columns:1fr} .turntable {justify-self:center}}
  /* The unfolded settings leave no room: the stage waits behind them. */
  @container (max-height:210px){.studio>* {visibility:hidden}}
  @container (max-width:800px){
    .album,.album[data-take] {grid-template-columns:1fr;gap:12px;width:min(90%,470px);transform:none}
    .album:not([data-take]) .turntable {display:none}
    .paper {padding-left:28px;padding-right:14px}
    .paper::before {left:17px}
    .page header {overflow-x:auto;white-space:nowrap}
  }
`;
