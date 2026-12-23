import {css} from 'lit';

export const musicStylesheet=css`
  main {--stage-wash:var(--music-wash);--tint:var(--music-light);container-type:size}
  [data-tint=ballad] {--tint:var(--music-blue)}
  [data-tint=rock] {--tint:var(--music-rock)}
  [data-tint=dream] {--tint:var(--music-dream)}
  [data-tint=synth] {--tint:var(--music-light)}
  .studio {display:grid;grid-template-rows:76px minmax(0,1fr);min-height:0}
  .studio:has(+[data-expanded]) {filter:blur(5px) brightness(.45)}
  .faces,.pens {display:flex;padding:3px;align-self:center;justify-self:center;border-radius:var(--radius-12);border:1px solid var(--create-line);background:color-mix(in srgb,var(--color-on-accent) 60%,transparent)}
  .faces button,.pens button {display:flex;align-items:center;justify-content:center;gap:6px;height:30px;min-width:73px;font-size:var(--font-size-13);border-radius:var(--radius-8);color:var(--create-muted)}
  .faces svg {width:15px}
  .faces [aria-pressed=true],.pens [aria-pressed=true] {background:var(--create-surface);color:var(--create-paper);font-weight:600}
  .listening {position:relative;display:grid;place-items:center;min-height:0;padding:0 0 18px;overflow:auto}
  .album {width:min(1000px,calc(100% - 556px));display:grid;grid-template-columns:1fr 1.2fr;align-items:center;gap:clamp(48px,4cqw,70px)}
  .turntable {width:min(100%,442px);position:relative;aspect-ratio:1;justify-self:end;filter:drop-shadow(0 32px 28px var(--music-label-core))}
  .vinyl {position:absolute;inset:0;display:grid;place-items:center;border-radius:var(--radius-pill);background:var(--music-vinyl);box-shadow:var(--shadow-music-disc)}
  .label {width:34%;aspect-ratio:1;border-radius:var(--radius-pill);display:grid;place-items:center;position:relative;font-size:var(--font-size-10);font-weight:700;letter-spacing:.12em;text-transform:uppercase;padding-top:12%;color:color-mix(in srgb,var(--music-label-core) 66%,transparent);background:radial-gradient(circle at 35% 28%,color-mix(in srgb,var(--tint) 60%,var(--create-paper)),var(--tint) 62%,color-mix(in srgb,var(--tint) 65%,var(--music-label-core)))}
  .label::after {content:'';position:absolute;inset:46%;background:var(--music-label-core);border-radius:var(--radius-pill)}
  .arm {position:absolute;top:-5%;left:94%;width:22%;color:var(--music-arm);fill:currentColor;transform-origin:50% 6%;transition:transform 1.1s cubic-bezier(.3,.7,.2,1)}
  .arm circle:first-child {fill:var(--create-surface)}
  /* While a song is made the needle comes down on the record, and the record turns fast under a glowing label. */
  [data-spinning] .arm {transform:rotate(29deg)}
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
  .welcome,.player {width:min(470px,100%);min-width:0}
  .welcome h1,.player h2 {font-size:var(--font-size-music-title);font-weight:700;letter-spacing:-.04em;margin:0;line-height:1.22}
  p {margin:0;overflow-wrap:anywhere}
  .welcome p,.player p {font-size:var(--font-size-create-body);color:var(--create-dim);line-height:1.6;margin:16px 0 18px}
  .start {display:grid;width:100%;grid-template-columns:24px 1fr;align-items:center;text-align:left;gap:3px 12px;min-height:80px;padding:16px 19px;border-radius:var(--radius-16);border:1px solid var(--create-line);background:color-mix(in srgb,var(--create-paper) 4%,transparent);transition:background var(--duration-fast)}
  .start+.start {margin-top:10px}
  .start svg {grid-row:span 2;width:22px;height:22px}
  .start b {font-size:var(--font-size-create-prompt)}
  .start small {display:block;font-size:var(--font-size-12);color:var(--create-dim)}
  .welcome .ideas {margin:18px 0;justify-content:flex-start}
  .ideas i,.welcome footer::before {display:inline-block;width:8px;height:8px;background:var(--tint);border-radius:var(--radius-pill);color:var(--tint);box-shadow:var(--shadow-create-dot)}
  .ideas [aria-pressed=true] {color:var(--tint);border-color:currentColor}
  .welcome footer {font-size:var(--font-size-11);font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--create-dim)}
  .welcome footer::before {content:'';background:currentColor;margin-right:7px;box-shadow:none}
  .rail {position:absolute;left:var(--work-inset);top:-6px;max-height:100%;width:236px;display:grid;grid-template-columns:minmax(0,1fr);gap:2px;overflow:auto;scrollbar-width:none;padding-bottom:24px}
  .mark {flex:none;display:flex;align-items:center;justify-content:center;gap:2.5px;width:34px;height:34px;border-radius:var(--radius-10);background:linear-gradient(160deg,color-mix(in srgb,var(--music-light) 20%,var(--create-surface)),var(--create-surface) 70%);border:1px solid color-mix(in srgb,var(--music-light) 24%,transparent)}
  .mark i {width:3px;border-radius:var(--radius-pill);background:linear-gradient(var(--music-light),var(--music-dream))}
  @keyframes level {to {transform:scaleY(.4)}}
  @container style(--motion:full){.mark[data-busy] i {animation:level .6s ease-in-out infinite alternate}.mark i:nth-child(2n) {animation-delay:-.4s}}
  .tools {position:absolute;right:22px;top:50%;translate:0 -50%;display:grid;gap:8px}
  .tools hr {width:100%;margin:0;border:0;border-top:1px solid var(--create-line)}
  .tools :is(button,a) {display:grid;place-items:center;width:34px;height:34px;border-radius:var(--radius-8);border:1px solid var(--create-line);background:var(--create-surface);color:var(--create-paper);transition:background var(--duration-fast)}
  .tools :is(button,a):hover {background:var(--create-line)}
  .player {overflow:auto;max-height:calc(100cqh - 255px)}
  .marks {position:relative;height:24px;margin-top:12px}
  .marks span {position:absolute;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:2px 5px;font-size:var(--font-size-11);color:var(--create-dim);border-left:1px solid var(--create-line)}
  .marks [data-current] {color:var(--tint)}
  .transport {display:flex;align-items:center;gap:14px;margin:10px 0}
  .transport button {display:grid;place-items:center;width:46px;aspect-ratio:1;flex:none;border-radius:var(--radius-pill);background:var(--tint);color:var(--music-label-core)}
  .player dl {display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 14px;line-height:1.6}
  .player dt {color:var(--create-dim)}
  .player dd {margin:0;overflow-wrap:anywhere}
  .player details p,.writer article p {white-space:pre-wrap}
  progress {width:100%;accent-color:var(--tint)}
  .writing-tools {margin:14px 0;font-size:var(--font-size-12);color:var(--create-muted)}
  .writing-tools summary {cursor:pointer}
  .transport input {width:82px;flex:none;margin-left:auto}
  audio[data-source] {width:100%;height:42px;color-scheme:dark}
  .actions {display:flex;gap:8px;flex-wrap:wrap}
  .actions button,.actions a,details button,.writer article button,dialog button {font-size:var(--font-size-create-compact);color:var(--create-paper);padding:7px 10px;border-radius:var(--radius-8);background:var(--create-surface);text-decoration:none}
  .start:hover,.story:hover,.actions button:hover,dialog button:hover {background:var(--create-line)}

  .dock {--stage-height:calc(100cqh - 126px)}
  .idea-field {display:flex;align-items:center;gap:7px}
  .idea-field input {flex:1;min-width:0;height:38px;border:none;border-radius:var(--radius-12);font-size:var(--font-size-13);padding-inline:12px}
  .dock>.idea-field {margin:3px 16px 1px}
  .dock>.idea-field input {background:transparent;padding:0;font-size:var(--font-size-create-prompt)}
  .pin {width:24px;color:var(--create-dim);font-size:var(--font-size-14)}
  .pin[aria-pressed=true] {color:var(--color-accent)}
  .buttons {display:flex;align-items:center;gap:6px;padding:0 8px 6px 12px}
  .status {flex:1;min-width:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--create-muted);font-size:var(--font-size-create-compact)}
  .run:disabled {background:var(--create-line);color:var(--create-dim);opacity:1}
  .settings {padding:0 14px 16px;font-size:var(--font-size-13)}
  .primary-choices {display:grid;grid-template-columns:repeat(5,minmax(0,1fr));margin:12px 0 28px;text-align:center}
  .primary-choices>div {min-height:64px}
  .primary-choices small,.pick span,.settings header,.writer header {display:block;color:var(--create-muted);font-size:var(--font-size-11);font-weight:600;margin-bottom:5px}
  .primary-choices>div+div {border-left:1px solid var(--create-line)}
  [data-section=length] button,[data-cm-field=steps] {background:transparent;border:none;font-size:var(--font-size-create-sheet);font-weight:700}
  .primary-choices .tick input {appearance:none;border-radius:var(--radius-pill);width:34px;height:18px;padding:2px;background:var(--create-line);border:none}
  .primary-choices .tick input::after {content:'';display:block;width:14px;height:14px;background:var(--create-paper);border-radius:var(--radius-pill)}
  .primary-choices .tick input:checked {background:var(--color-accent)}
  .primary-choices .tick input:checked::after {transform:translateX(16px);background:var(--color-on-accent)}
  .primary-choices .tick {font-size:var(--font-size-18);font-weight:600;line-height:38px}
  .tick input {vertical-align:middle;width:18px;height:18px;margin-inline:6px}
  .missing {color:var(--create-warning);font-size:var(--font-size-11)}
  .row {display:flex;gap:22px;justify-content:center;flex-wrap:wrap;text-align:center;margin:20px 0 30px}
  .pick select,.columns select {border-radius:var(--radius-pill);max-width:150px}
  .columns {display:grid;grid-template-columns:1fr 1fr;gap:48px;margin-bottom:14px}
  .columns>div {min-width:0}
  header,.settings header,.writer header {display:flex;align-items:center;justify-content:space-between;min-height:28px}
  .settings header button,.writer header button {font-size:var(--font-size-18)}
  .columns textarea {height:64px}
  .columns textarea,.writer textarea {display:block;width:100%;resize:vertical;margin-top:8px}
  .settings>details {border-top:1px solid var(--create-line)}
  details {color:var(--create-muted);font-size:var(--font-size-create-compact);margin-top:8px}
  summary {cursor:pointer;padding:9px 4px}
  details label,.repaint {display:inline-flex;align-items:center;gap:12px;margin:6px;flex-wrap:wrap}
  .repaint {display:flex}
  [data-wave] {width:100%;min-width:0}
  .album[data-finished] {display:flex;justify-content:center}
  .album[data-finished] .player {width:100%}
  [data-line] {display:grid;flex:1;justify-items:center;gap:6px;text-align:center;min-width:0;overflow-wrap:anywhere;font-size:var(--font-size-18)}
  [data-line] b {font-size:var(--font-size-12);color:var(--create-muted);letter-spacing:.12em}

  .lyrics {min-height:0}
  .writing {height:100%;display:grid;grid-template-columns:minmax(0,1fr) 294px;gap:62px;padding:18px 24px 11px}
  .page {width:min(100%,648px);height:100%;min-height:0;justify-self:center;display:grid;grid-template-rows:28px minmax(0,1fr) auto;gap:14px}
  .page header {justify-content:flex-start;gap:7px;font-size:var(--font-size-12);color:var(--create-dim)}
  .page header button {padding:4px 12px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  .page header span {margin-left:auto}
  .paper {position:relative;background:var(--music-note-page);box-shadow:var(--shadow-create-sheet);border-radius:var(--radius-12);padding:56px 30px 20px 85px;min-height:0;overflow:hidden;--ink-font:var(--font-family-notebook);--ink-size:var(--font-size-music-pen)}
  .paper[data-font=plain] {--ink-font:var(--font-family-ui);--ink-size:var(--font-size-18);--music-rule:var(--music-rule-plain)}
  .paper:not(:focus-within) {transform:perspective(1300px) rotateX(calc(var(--tilt-x,0deg)*.57)) rotateY(calc(var(--tilt-y,0deg)*.55));transition:transform var(--duration-base)}
  .intro {display:none}
  .story {transition:transform var(--duration-base)}
  .story small {display:block;overflow:hidden;max-height:0;color:var(--create-muted);transition:max-height var(--duration-base)}
  .story:is(:hover,:focus-visible,[aria-pressed=true]) small {max-height:38px}
  .story[aria-pressed=true] {border-color:var(--tint)}
  .paper::before {content:'';position:absolute;inset:0 auto 0 67px;border-left:1px solid var(--music-note-margin)}
  .pens {position:absolute;top:12px;right:14px;padding:2px}
  .pens button {min-width:42px;height:26px;font-size:var(--font-size-12)}
  [data-cm-notebook-font=pen] {font-family:var(--font-family-notebook);font-size:var(--font-size-music-tag)}
  .sheet {position:relative;overflow:hidden;height:100%}
  .sheet textarea,.ink {width:100%;font:var(--ink-size)/var(--music-rule) var(--ink-font);padding:0;margin:0;border:none;white-space:pre-wrap;overflow-wrap:break-word;letter-spacing:normal;tab-size:4}
  .sheet textarea {position:absolute;inset:0;resize:none;display:block;height:100%;background:transparent;color:transparent;caret-color:var(--create-paper);outline:none;scrollbar-width:thin}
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
  .writer {overflow:auto;min-width:0;scrollbar-width:thin;padding:10px 12px 24px 0}
  .writer h2 {font-size:var(--font-size-22);letter-spacing:-.03em;margin:0 0 15px}
  .writer article,.story {display:block;text-align:left;padding:10px 13px;margin:9px 0;width:100%;border-radius:var(--radius-16);border:1px solid var(--create-line);background:color-mix(in srgb,var(--create-paper) 4%,transparent);min-height:72px;overflow-wrap:anywhere}
  .story q {display:block;color:var(--tint);font:var(--font-size-music-tag) var(--font-family-notebook)}
  .write {font-weight:600;padding:8px 18px;color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);border:1px solid color-mix(in srgb,var(--color-accent) 40%,transparent);border-radius:var(--radius-12);margin-top:6px}
  .writer p:not(.intro),.writer label {display:block;color:var(--create-muted);font-size:var(--font-size-12);margin:10px 0 20px}
  @media (min-width:721px) and (min-height:860px){
    .faces {transform:translateX(31px)}
    .album {width:min(978px,calc(100% - 624px));grid-template-columns:1fr 1.07fr;transform:translateX(35px)}
    .listening {padding-bottom:22px}
    .writing {grid-template-columns:minmax(0,850px) 380px;justify-content:center;gap:0;padding-inline:52px 0}
    .writer {padding-inline:34px 4px}
    .writer[data-welcome] {display:flex;flex-direction:column;justify-content:safe center;align-items:flex-start}
    .writer[data-welcome]>* {flex-shrink:0}
    .writer header {width:100%;margin:4px 0 11px}
    .writer h2 {font-size:var(--font-size-music-heading);line-height:1.5;margin-bottom:12px}
    .page {margin-inline-end:32px}
    .writer .intro {display:block;font-size:var(--font-size-14);margin:0 0 18px;line-height:1.5;font-weight:400;color:var(--create-dim);text-wrap:pretty}
    .writer .story {padding:13px 15px;min-height:80px;margin:0 0 9px}
    .story q {margin-top:4px}
    .story:hover,.story:focus-visible {transform:translateX(4px)}
  }
  @container (max-width:1150px){
    .album {width:calc(100% - 340px);grid-template-columns:1fr 1.5fr;transform:translateX(-35px)}
    .rail {width:138px}
    .rail .mark {display:none}
    .tools {right:12px}
    .writing {gap:22px;grid-template-columns:minmax(0,1fr) 260px}
  }
  @container (max-width:800px){
    .album {grid-template-columns:1fr;gap:12px;width:min(90%,470px);transform:none}
    .turntable {width:130px;justify-self:center}
    .listening {display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:16px}
    .rail {position:static;width:95%;display:flex;flex-wrap:wrap;flex-shrink:0}
    .tools {position:static;translate:none;display:flex;flex-shrink:0}
    .tools hr {display:none}
    .writing {grid-template-columns:1fr;grid-template-rows:minmax(330px,1fr) auto;overflow:auto;padding-inline:10px}
    .paper {padding-left:28px;padding-right:14px}
    .paper::before {left:17px}
    .writer {overflow:visible;padding:0 10px}
    .primary-choices,.columns {grid-template-columns:1fr 1fr;gap:10px}
    .page header {overflow-x:auto;white-space:nowrap}
    .dock {width:calc(100% - 16px)}
  }
  @container (max-width:550px){
    .studio {grid-template-rows:104px minmax(0,1fr)}
    .faces {align-self:end;margin-bottom:6px;transform:none}
    .columns {grid-template-columns:1fr}
    .run {width:102px}
  }
`;
