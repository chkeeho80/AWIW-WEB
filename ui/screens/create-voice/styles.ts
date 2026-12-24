import {css} from 'lit';

export const voiceStyles=css`
  main {container-type:size;--stage-wash: radial-gradient(42% 56% at 36% 6%,color-mix(in srgb,var(--voice-tint) 23%,transparent),transparent 80%),
    radial-gradient(42% 60% at 72% 24%,color-mix(in srgb,var(--voice-glow) 14%,transparent),transparent 86%),
    radial-gradient(65% 54% at 54% 36%,color-mix(in srgb,var(--create-mint) 7%,transparent),transparent 76%);--voice-tint:var(--voice-plain);--voice-glow:var(--voice-tint)}
  [data-color="listen"] {--voice-tint:var(--voice-listen);--voice-glow:var(--voice-listen-glow)}
  [data-color="character"] {--voice-tint:var(--voice-character);--voice-glow:var(--voice-character-glow)}
  .studio {position:relative;min-height:0;text-align:center}
  .modes {margin-left:calc(var(--stage-offset,0px) / 2);display:flex;position:absolute;top:17px;left:50%;transform:translateX(-50%);padding:5px;border-radius:var(--radius-12);border:1px solid var(--create-line);background:var(--color-on-accent)}
  .modes button {font-size:var(--font-size-13);font-weight:600;white-space:nowrap}
  .modes button {border-radius:var(--radius-8);padding:0 16px;height:26px;color:var(--create-muted)}
  .modes [aria-pressed=true] {color:var(--create-paper);background:var(--create-line)}
  .scroll {position:absolute;inset:56px 0 12px;overflow:auto;scrollbar-width:thin;display:flex}
  .scene {width:min(1180px,calc(100% - 324px));margin:auto;padding-bottom:56px;min-width:0}
  canvas[data-voice-line]:not([hidden]) {display:block;width:100%;height:var(--line-height,190px)}
  .scroll[inert] {filter:blur(7px) brightness(.42)}
  .studio:has(.listen) .scene {padding-bottom:72px}
  .intro {display:flex;flex-direction:column;align-items:center}
  h2,p {margin:0}
  :is(.intro,.dock) small {color:var(--color-accent);font-size:var(--font-size-12);font-weight:650;letter-spacing:.15em;line-height:14px}
  .intro small {margin-top:18px}
  h2 {font-size:var(--font-size-voice-title);line-height:1.15;font-weight:600;letter-spacing:-.015em;margin:15px 0 14px}
  p {font-size:var(--font-size-voice-help);line-height:1.6;color:var(--create-muted);max-width:580px;word-break:keep-all;overflow-wrap:anywhere;text-wrap:pretty}
  .ways {display:flex;justify-content:center;width:100%;margin-top:40px;gap:12px}
  .ways button {position:relative;padding:16px 26px 18px;display:flex;flex-direction:column;align-items:center;width:330px;min-width:0;gap:9px;color:color-mix(in srgb,var(--create-paper) 73%,transparent)}
  .ways button+button::before {content:"";position:absolute;left:-6px;top:0;bottom:0;width:1px;background:linear-gradient(transparent,var(--create-line),transparent)}
  .ways b {font-size:var(--font-size-studio-kind);font-weight:600;line-height:1.3}
  .ways button {border-radius:var(--radius-24)}
  .ways button:hover,.people button:hover {color:var(--voice-tint)}
  .ways button:hover:enabled {background:color-mix(in srgb,var(--voice-tint) 6%,transparent);transform:translateY(-3px)}
  .ways p,.people {font-size:var(--font-size-13)}
  .ways i {height:46px;width:46px;display:grid;place-items:center;border-radius:var(--radius-pill);color:var(--voice-tint);background:color-mix(in srgb,var(--voice-tint) 9%,transparent)}
  .listen button {width:250px}
  .row,.people,.center,.notice,.dock footer,.hint {display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
  .people {margin-top:34px;color:var(--create-muted);gap:20px}
  .people button {display:grid;gap:6px}
  img {width:64px;height:64px;border-radius:var(--radius-pill);object-fit:cover}
  .people img {width:110px;height:110px}
  .takes {width:min(960px,100%);display:grid;grid-template-columns:minmax(0,1fr);gap:clamp(8px,1.6cqh,16px);margin:auto}
  .scene:has(.takes) {padding-bottom:12px}
  .dictation {width:min(820px,100%);--wave-height:clamp(32px,5cqh,56px);--wave-color:var(--voice-listen)}
  .takes h2 {margin:0;font-size:var(--font-size-28)}
  .takes textarea {line-height:1.65;resize:vertical;min-height:110px}
  .takes audio {width:100%;max-width:100%;height:38px}
  .row button:hover {color:var(--voice-tint)}
  .cast .row audio {width:260px}
  .sound {display:grid;gap:6px}
  .takes p {margin-inline:auto}
  .dock progress {width:90px;accent-color:var(--color-accent)}
  .cast {width:min(850px,100%);gap:6px}
  .candidate {display:flex;gap:12px;align-items:center;padding:5px;border-block-end:1px solid var(--create-line);text-align:start}
  .candidate video {max-width:42%;height:clamp(56px,10cqh,100px)}
  .candidate>div {flex:1}
  .row,.choices,.hint {font-size:var(--font-size-create-compact);color:var(--create-muted)}
  .scene>.row {margin-top:18px}
  .row button,.candidate button,.hint button,.notice button,.takes>button {padding:6px 10px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  /* ---- a line and the voices that say it */
  .speak {position:relative;width:min(1560 * var(--voice-u),100% - 28px);height:calc(780 * var(--voice-u));margin:0 auto;overflow-y:clip;flex:none;word-break:keep-all;--lane-left:max(104px,150 * var(--voice-u));--lane-right:max(214px,290 * var(--voice-u))}
  .speak>* {position:absolute;inset-inline:0}
  [data-state=voices] {height:calc(800 * var(--voice-u))}
  .line {top:calc(46 * var(--voice-u));height:calc(230 * var(--voice-u));display:grid;place-items:center;cursor:text}
  [data-state=voices] .line {top:calc(24 * var(--voice-u));height:calc(170 * var(--voice-u))}
  .say {font-size:var(--say);line-height:1.28;text-wrap:balance;font-weight:500}
  .say span {display:inline-block;white-space:nowrap}
  .say i {display:inline-block;font-style:normal;will-change:transform}
  .say [data-ahead] {opacity:.32}
  .say[data-empty] {color:var(--create-muted)}
  .parts {position:absolute;bottom:0;display:flex;gap:6px}
  .parts button {width:calc(30 * var(--voice-u));height:18px;background:linear-gradient(currentColor,currentColor) center/100% 2px no-repeat;color:color-mix(in srgb,var(--create-paper) 24%,transparent)}
  .parts [aria-current=true] {color:var(--voice-tint)}
  .dials {top:calc(306 * var(--voice-u));font-size:var(--font-size-voice-turn);font-weight:600;color:color-mix(in srgb,var(--create-paper) 46%,transparent)}
  [data-state=voices] .dials {top:calc(206 * var(--voice-u));font-size:var(--font-size-voice-turn-small)}
  .turn {display:flex;justify-content:center;align-items:center;gap:.3em;height:3.15em;white-space:nowrap}
  [data-state=voices] .turn {height:1.75em}
  .dials b,.flip {color:var(--voice-tint);font-weight:600}
  .flip:hover {text-decoration:underline 2px;text-underline-offset:.24em}
  .own {line-height:1.4;color:var(--voice-tint);text-wrap:balance;max-width:82%;margin:0 auto;padding-top:.9em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;cursor:text}
  .turn+.own {padding-top:0}
  [data-state=voices] .own {-webkit-line-clamp:2;padding-top:.2em}
  .dial {position:relative;height:1.3em;touch-action:none}
  .dial button {position:absolute;left:50%;top:0;translate:-50% calc(var(--away) * 1.02em);scale:.72;opacity:0;pointer-events:none;white-space:nowrap;line-height:1.3;color:var(--create-paper)}
  .dial [data-away="0"] {scale:1;opacity:1;color:var(--voice-tint);pointer-events:auto}
  .dial [data-away="1"] {opacity:.14}
  .dial:not(:hover,:focus-within) [data-away="1"][data-wide],.turn:has(.dial:hover) .dial:not(:hover) [data-away="1"],[data-state=voices] .dial:not(:hover) [data-away="1"] {opacity:0}
  .dial:is(:hover,:focus-within) [data-away="1"] {opacity:.6;pointer-events:auto}
  .dial[data-open] [data-away="0"] {text-decoration:underline 2px;text-underline-offset:.24em}
  .picks {top:calc(646 * var(--voice-u));display:flex;flex-wrap:wrap;justify-content:center;align-content:start;gap:calc(10 * var(--voice-u)) calc(30 * var(--voice-u));font-size:var(--font-size-voice-pick);color:var(--create-muted)}
  [data-state=voices] .picks {top:calc(716 * var(--voice-u));max-height:calc(84 * var(--voice-u));overflow:hidden}
  .picks button:hover:enabled {color:var(--create-paper);translate:0 -3px}
  .picks [aria-pressed=true] {color:var(--voice-tint);font-weight:700}
  .field {top:calc(324 * var(--voice-u));height:calc(372 * var(--voice-u))}
  .field canvas {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .lane {position:absolute;inset-inline:0;display:grid;grid-template-columns:var(--lane-left) minmax(0,1fr) var(--lane-right);align-items:center;text-align:start;color:var(--create-paper)}
  .hear {position:absolute;inset:0;border-radius:var(--radius-12)}
  .lane>:is(b,i) {pointer-events:none}
  .lane>b {font-size:var(--font-size-voice-34);font-weight:300;color:var(--lane,var(--create-muted));white-space:nowrap}
  .lane small {display:inline-block;vertical-align:middle;max-width:calc(100% - 1.6em);overflow:hidden;text-overflow:ellipsis;margin-left:8px;font-size:var(--font-size-voice-note);font-weight:500;color:var(--create-muted)}
  .lane[data-status=failed] small {max-width:none;overflow:visible}
  .does {position:relative;grid-column:3;justify-self:end;display:flex;align-items:center;gap:16px;font-size:var(--font-size-13);color:var(--create-muted);opacity:.8}
  .lane:is(:hover,:focus-within,[data-on]) .does {opacity:1}
  .does button:hover:enabled,.lane:is(:hover,[data-on]) .use {color:var(--lane)}
  .use {font-weight:600}
  [data-some] .lane:not([data-on],:hover) {opacity:.42}
  .write {display:grid;grid-template-columns:66px minmax(0,1fr);align-items:start;margin:10px 20px 0;color:var(--create-muted);font-size:var(--font-size-create-compact);line-height:32px}
  .write .prompt {margin:0;width:100%;min-height:32px;padding:4px 0}
  .write+.write {margin-top:4px;padding-top:4px;border-top:1px solid color-mix(in srgb,var(--create-line) 60%,transparent)}
  .how {width:100%;resize:none;field-sizing:content;border:none;outline:none;background:transparent;padding:4px 0;min-height:32px;max-height:104px;line-height:24px;scrollbar-width:thin;font-size:var(--font-size-studio-text);color:var(--create-muted)}
  .how[data-own] {color:var(--create-paper)}
  .dock footer .chips {flex:0 1 auto;padding:0;overflow:visible;min-width:0}
  .chip {display:flex;align-items:center;height:30px;padding:0 12px;border-radius:var(--radius-pill);font-size:var(--font-size-create-compact);white-space:nowrap;background:color-mix(in srgb,var(--create-paper) 7%,transparent);border:1px solid color-mix(in srgb,var(--create-paper) 8%,transparent)}
  .chip:hover {background:var(--create-line)}
  .sent {flex:1;min-width:0;text-align:start;padding:0 8px;font-size:var(--font-size-12);line-height:1.45;color:var(--create-muted);display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
  .sent:hover {-webkit-line-clamp:4}
  .sent b {font-weight:600;color:color-mix(in srgb,var(--create-paper) 72%,transparent)}
  .prepare {flex:none;height:30px;padding:0 12px;border-radius:var(--radius-pill);font-size:var(--font-size-create-compact);color:var(--create-warning);border:1px solid var(--create-line)}
  .dock[data-resting] {width:min(720px,100% - 56px);display:flex;align-items:center}
  .dock[data-resting] .write:first-child {flex:1;min-width:0;margin-top:0;grid-template-columns:minmax(0,1fr)}
  .dock[data-resting] .hint {flex:1;min-width:0;margin-top:0;flex-wrap:nowrap}
  .dock[data-resting] :is(.write>span,.directing,.chips,.sent) {display:none}
  .choices h3 {margin:0;font-size:var(--font-size-13)}
  .choices .row {justify-content:flex-start}
  .output {display:grid;grid-template-columns:minmax(0,1fr);gap:14px;overflow-wrap:anywhere}
  .output label {display:grid;grid-template-columns:150px minmax(0,1fr);align-items:center;gap:12px}
  .output input[type=number] {width:130px}
  .history {position:absolute;left:var(--work-inset);top:70px;bottom:0;display:flex;flex-direction:column;width:130px;overflow:auto;gap:2px;scrollbar-width:thin}
  .dock {--stage-height:calc(100cqh - 126px);width:min(1040px,100% - 56px);padding-bottom:8px}
  .prompt {font-size:var(--font-size-studio-text);line-height:24px}
  .run:disabled {background:var(--create-line);color:var(--create-muted)}
  .dock footer {flex-wrap:nowrap;justify-content:flex-end;margin:8px 8px 0 12px;gap:6px}
  .status {min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--create-muted);font-size:var(--font-size-create-compact);margin-right:6px}
  .status[data-error],.warn {color:var(--create-warning)}
  .hint {margin:6px 16px 0;min-height:32px;max-width:none;justify-content:flex-end}
  .hint span {margin-right:auto}
  .hint button {height:28px;padding-block:0}
  .chips span {font-size:var(--font-size-create-compact);white-space:nowrap;border-radius:var(--radius-pill);background:var(--create-line);padding:5px 10px;color:var(--create-muted)}
  .choices {display:grid;grid-template-columns:minmax(0,1fr);gap:20px;padding:12px 0 24px}
  .choices label,.reference {display:grid;gap:6px}
  .choices textarea {resize:vertical;width:100%;background:color-mix(in srgb,var(--create-paper) 4%,transparent)}
  .center {gap:20px}
  .center label {text-align:center;font-size:var(--font-size-studio-hint)}
  .warn {padding:2px 8px;border-radius:var(--radius-pill);font-size:var(--font-size-11);background:color-mix(in srgb,var(--create-warning) 12%,transparent)}
  .center select {field-sizing:content;border-radius:var(--radius-pill);font-size:var(--font-size-13);font-weight:600;height:32px;background:color-mix(in srgb,var(--create-paper) 6%,var(--create-panel))}
  .notice {justify-content:flex-start;flex-wrap:wrap}
  awiw-word-menu p {margin:8px 10px 6px}
  summary {cursor:pointer}
  pre,details {overflow-wrap:anywhere;white-space:pre-wrap;max-width:100%}
  @container style(--motion:full){
    main {transition:--voice-tint .9s ease,--voice-glow .9s ease}
    .ways button {transition:background-color .35s,color .35s,transform .45s var(--ease-motion)}
    .speak>:not(.field) {transition:top .8s var(--ease-motion),height .8s var(--ease-motion),font-size .8s var(--ease-motion)}
    .say {transition:font-size .8s var(--ease-motion),letter-spacing .6s var(--ease-motion),font-weight .6s var(--ease-motion)}
    .say i {transition:opacity .25s}
    .dial {transition:width .4s var(--ease-motion)}
    .dial button {transition:translate .45s var(--ease-motion),opacity .35s,color .3s,scale .45s var(--ease-motion)}
    .picks button {transition:color .25s,translate .35s var(--ease-motion);animation:rise .45s var(--ease-motion) both;animation-delay:calc(var(--i) * 14ms)}
    .field {animation:rise .7s var(--ease-motion)}
    .lane {transition:opacity .5s,top .7s var(--ease-motion),height .7s var(--ease-motion)}
    .does {transition:opacity .25s}
    .dock {transition:width var(--duration-slow) var(--ease-motion)}
    .lane:is([data-status=queued],[data-status=running]) small {animation:wait 1.8s ease-in-out infinite}
    .intro,.takes {animation:rise .6s var(--ease-motion)}
    .candidate {animation:rise .5s var(--ease-motion) backwards}
    .candidate:nth-of-type(2) {animation-delay:.06s}
    .candidate:nth-of-type(3) {animation-delay:.12s}
    .candidate[data-status=running]>div,.intro[data-live] h2 {animation:wait 1.8s ease-in-out infinite}
  }
  @keyframes wait {50% {opacity:.5}}
  @container (height < 840px){
    .scene {--line-height:64px}
    .cast img {width:44px;height:44px}
    .takes textarea {height:106px;min-height:72px}
    .ways {margin-top:26px}
    h2 {font-size:var(--font-size-create-sheet)}
  }
  @container (width < 1240px){
    .scroll:has(+.history) .scene {width:calc(100% - 28px)}
    .scroll:has(+.history) {inset-inline:calc(var(--work-inset) + 136px)}
    .ways button {padding-inline:12px}
  }
  @container (width < 1010px){
    .scroll:has(+.history) {bottom:66px;inset-inline:0}
    .history {top:auto;inset-inline:10px;height:60px;width:auto;flex-direction:row}
    .history button {width:auto;min-width:90px;max-width:200px}
    [data-state] {display:flex;flex-direction:column;gap:26px;height:auto;min-height:100%;padding-block:18px 12px}
    [data-state] :is(.line,.dials,.picks) {position:relative;top:0;height:auto;max-height:none;flex:none}
    [data-state] .field {position:relative;top:0;flex:1;min-height:260px}
    [data-state] .turn {flex-wrap:wrap;height:auto;row-gap:.3em}
    .turn+.turn {margin-top:.5em}
    .dial:not(:hover,:focus-within) [data-away="1"] {opacity:0}
    .does {gap:8px}
    .scene {width:calc(100% - 28px)}
  }
  @container (width < 650px){
    .modes {top:60px;margin-left:0}
    .scroll {top:104px}
    .ways {margin-top:18px;flex-wrap:wrap}
    .ways button {width:auto;flex:1;min-width:132px}
    .ways b {font-size:var(--font-size-16)}
    .dock {width:calc(100% - 20px);margin-bottom:8px}
    .dock footer button {flex-shrink:0}
    .run {width:auto;padding-inline:15px}
    .center {gap:8px}
    .scene {padding-bottom:12px}
  }
`;
