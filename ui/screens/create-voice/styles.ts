import {css} from 'lit';

export const voiceStyles=css`
  main {container-type:size;--stage-wash: radial-gradient(42% 56% at 36% 6%,color-mix(in srgb,var(--voice-tint) 23%,transparent),transparent 80%),
    radial-gradient(42% 60% at 72% 24%,color-mix(in srgb,var(--voice-glow) 14%,transparent),transparent 86%),
    radial-gradient(65% 54% at 54% 36%,color-mix(in srgb,var(--create-mint) 7%,transparent),transparent 76%);--voice-tint:var(--voice-sohee);--voice-glow:var(--voice-sohee-glow)}
  [data-color="ryan"] {--voice-tint:var(--voice-ryan);--voice-glow:var(--voice-ryan-glow)}
  [data-color="aiden"] {--voice-tint:var(--voice-aiden);--voice-glow:var(--voice-aiden-glow)}
  [data-color="ono_anna"] {--voice-tint:var(--voice-ono_anna);--voice-glow:var(--voice-ono_anna-glow)}
  [data-color="vivian"] {--voice-tint:var(--voice-vivian);--voice-glow:var(--voice-vivian-glow)}
  [data-color="serena"] {--voice-tint:var(--voice-serena);--voice-glow:var(--voice-serena-glow)}
  [data-color="uncle_fu"] {--voice-tint:var(--voice-uncle_fu);--voice-glow:var(--voice-uncle_fu-glow)}
  [data-color="dylan"] {--voice-tint:var(--voice-dylan);--voice-glow:var(--voice-dylan-glow)}
  [data-color="eric"] {--voice-tint:var(--voice-eric);--voice-glow:var(--voice-eric-glow)}
  [data-color="listen"] {--voice-tint:var(--voice-listen);--voice-glow:var(--voice-listen-glow)}
  [data-color="character"] {--voice-tint:var(--voice-character);--voice-glow:var(--voice-character-glow)}
  [data-color="clone"] {--voice-tint:var(--voice-clone);--voice-glow:var(--voice-clone-glow)}
  .studio {position:relative;min-height:0;text-align:center}
  .modes {margin-left:calc(var(--stage-offset,0px) / 2);display:flex;position:absolute;top:17px;left:50%;transform:translateX(-50%);padding:5px;border-radius:var(--radius-12);border:1px solid var(--create-line);background:var(--color-on-accent)}
  .modes button,.way-select {font-size:var(--font-size-13);font-weight:600;white-space:nowrap}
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
  .ways span {font-size:var(--font-size-studio-hint);color:var(--create-muted);letter-spacing:.05em}
  .ways b {font-size:var(--font-size-studio-kind);font-weight:600;line-height:1.3}
  .ways button {border-radius:var(--radius-24)}
  .ways em {height:2px;width:22px;transform:scaleX(.2)}
  .ways [aria-pressed=true],.ways button:hover,.people button:hover {color:var(--voice-tint)}
  .ways button:hover:enabled {background:color-mix(in srgb,var(--voice-tint) 6%,transparent);transform:translateY(-3px)}
  .ways [aria-pressed=true] em {transform:none;background:currentColor;box-shadow:var(--shadow-glow-mark)}
  .ways p,.people {font-size:var(--font-size-13)}
  .ways i {height:46px;width:46px;display:grid;place-items:center;border-radius:var(--radius-pill);color:var(--voice-tint);background:color-mix(in srgb,var(--voice-tint) 9%,transparent)}
  .listen button {width:250px}
  .starters,.row,.people,.filters,.voices,.center,.notice,.dock footer,.hint {display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
  .starters {margin-top:34px;gap:8px 22px;font-size:var(--font-size-13);color:var(--create-muted)}
  .starters button {padding-bottom:4px;border-bottom:1px solid var(--create-line)}
  .starters button:hover,.row button:hover,a {color:var(--voice-tint)}
  .people {margin-top:34px;color:var(--create-muted);gap:20px}
  .people button {display:grid;gap:6px}
  img {width:64px;height:64px;border-radius:var(--radius-pill);object-fit:cover}
  .people img {width:110px;height:110px}
  .takes {width:min(960px,100%);display:grid;grid-template-columns:minmax(0,1fr);gap:clamp(8px,1.6cqh,16px);margin:auto}
  .scene:has(.takes) {padding-bottom:12px}
  .takes header {display:flex;align-items:center;justify-content:space-between;gap:14px;text-align:start;overflow-wrap:anywhere}
  .signature {width:clamp(38px,7cqh,70px);flex:none;color:var(--voice-tint);filter:drop-shadow(0 0 8px var(--voice-glow))}
  .takes header span {margin-left:auto;max-width:42%;font-size:var(--font-size-13);text-align:end;color:var(--create-muted)}
  .playback {--wave-color:var(--voice-tint);--wave-height:clamp(60px,12cqh,116px)}
  .dictation {width:min(820px,100%);--wave-height:clamp(32px,5cqh,56px);--wave-color:var(--voice-listen)}
  .takes h2 {margin:0;font-size:var(--font-size-28)}
  .takes textarea {line-height:1.65;resize:vertical;min-height:110px}
  .takes audio {width:100%;max-width:100%;height:38px}
  .row audio {width:260px}
  .sound {display:grid;gap:6px}
  .transport {display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center}
  [data-wave="voice"] {grid-column:1/-1;grid-row:1}
  .transport button {display:grid;place-items:center;border-radius:var(--radius-pill)}
  [data-voice-play] {width:clamp(38px,5cqh,56px);aspect-ratio:1;background:var(--create-paper);color:var(--color-on-accent);font-size:var(--font-size-18)}
  [data-voice-mute] {width:36px;height:36px;color:var(--create-paper);background:var(--create-line)}
  [data-voice-play] {font-size:var(--font-size-22)}
  .takes p {margin-inline:auto}
  .subtitles p {min-height:1.6em;line-height:1.6;max-height:3.2em;overflow:auto}
  .caption {font-size:var(--font-size-18);color:var(--create-paper);font-weight:600}
  .dock progress {width:90px;accent-color:var(--color-accent)}
  .cast {width:min(850px,100%);gap:6px}
  .candidate {display:flex;gap:12px;align-items:center;padding:5px;border-block-end:1px solid var(--create-line);text-align:start}
  .candidate video {max-width:42%;height:clamp(56px,10cqh,100px)}
  .candidate>div {flex:1}
  .row,.choices,.hint {font-size:var(--font-size-create-compact);color:var(--create-muted)}
  .scene>.row {margin-top:18px}
  .row button,.candidate button,.hint button,.notice button,.filters button,.takes>button {padding:6px 10px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  .history {position:absolute;left:var(--work-inset);top:70px;bottom:0;display:flex;flex-direction:column;width:130px;overflow:auto;gap:2px;scrollbar-width:thin}
  .dock {--stage-height:calc(100cqh - 126px);padding-bottom:6px}
  .prompt {font-size:var(--font-size-studio-text);line-height:24px}
  .run:disabled {background:var(--create-line);color:var(--create-muted)}
  .way-select {field-sizing:content;border-radius:var(--radius-pill);height:30px;padding:0 7px;flex-shrink:0}
  .dock footer {flex-wrap:nowrap;justify-content:flex-end;margin:4px 8px 0;gap:2px}
  .status {min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--create-muted);font-size:var(--font-size-create-compact);margin-right:6px}
  .status[data-error],.warn {color:var(--create-warning)}
  .hint {margin:6px 16px 0;min-height:32px;max-width:none;justify-content:flex-end}
  .hint span {margin-right:auto}
  .hint button {height:28px;padding-block:0}
  .chips span {font-size:var(--font-size-create-compact);white-space:nowrap;border-radius:var(--radius-pill);background:var(--create-line);padding:5px 10px;color:var(--create-muted)}
  .choices {display:grid;gap:20px;padding:12px 0 24px}
  .choices label,.reference {display:grid;gap:6px}
  .choices textarea {resize:vertical;width:100%;background:color-mix(in srgb,var(--create-paper) 4%,transparent)}
  [data-section=delivery] {padding-inline:22px}
  .choices audio {max-width:100%}
  .center {gap:20px}
  .center label {text-align:center;font-size:var(--font-size-studio-hint)}
  .speakers h3 {text-align:center;font-size:var(--font-size-12);margin:6px auto 14px}
  .warn {padding:2px 8px;border-radius:var(--radius-pill);font-size:var(--font-size-11);background:color-mix(in srgb,var(--create-warning) 12%,transparent)}
  .center select {field-sizing:content;border-radius:var(--radius-pill);font-size:var(--font-size-13);font-weight:600;height:32px;background:color-mix(in srgb,var(--create-paper) 6%,var(--create-panel))}
  .notice {justify-content:flex-start;flex-wrap:wrap}
  .filters {margin-bottom:12px}
  .voices {gap:8px;flex-wrap:nowrap;overflow-x:auto;justify-content:safe center;scrollbar-width:thin;padding-bottom:5px}
  .voices article:not([data-selected=true]) button:hover {color:var(--voice-tint)}
  .voices article {position:relative;background:color-mix(in srgb,var(--create-paper) 4%,transparent);border-radius:var(--radius-12);border:1px solid var(--create-line);flex:0 0 88px;display:grid;text-align:center;padding:4px}
  .voices [data-selected=true],.filters [aria-pressed=true] {background:color-mix(in srgb,var(--color-accent) 12%,transparent);border-color:var(--color-accent);color:var(--color-accent)}
  .voices button {display:grid;place-content:center;gap:3px;min-height:32px;font-size:var(--font-size-12)}
  .sample {width:32px;justify-self:center;margin-block:4px;border-radius:var(--radius-pill);background:var(--create-line)}
  .voices small {font-size:var(--font-size-10);letter-spacing:0;color:var(--create-muted)}
  summary {cursor:pointer}
  pre,details {overflow-wrap:anywhere;white-space:pre-wrap;max-width:100%}
  .signature rect {transform-box:fill-box;transform-origin:center}
  .sample[data-waiting]::after {content:'';width:14px;height:14px;border:1.5px solid var(--create-line);border-top-color:var(--color-accent);border-radius:var(--radius-pill)}
  @container style(--motion:full){
    main {transition:--voice-tint .9s ease,--voice-glow .9s ease}
    .ways button,.ways em {transition:background-color .35s,color .35s,transform .45s var(--ease-motion)}
    .intro,.takes {animation:rise .6s var(--ease-motion)}
    .candidate {animation:rise .5s var(--ease-motion) backwards}
    .candidate:nth-of-type(2) {animation-delay:.06s}
    .candidate:nth-of-type(3) {animation-delay:.12s}
    .candidate[data-status=running]>div,.intro[data-live] h2 {animation:wait 1.8s ease-in-out infinite}
    .subtitles p {animation:rise .45s var(--ease-motion)}
    /* a voice's own bars move while it speaks or is being made */
    [data-speaking] .signature rect {animation:speak 1.1s ease-in-out calc(var(--i)*-.37s) infinite alternate}
    .sample[data-waiting]::after {animation:turn .8s linear infinite}
  }
  @keyframes speak {from {transform:scaleY(.35)}}
  @keyframes wait {50% {opacity:.5}}
  @keyframes turn {to {rotate:1turn}}
  @container (height < 840px){
    .scene {--line-height:64px}
    .cast img {width:44px;height:44px}
    .takes textarea {height:106px;min-height:72px}
    .starters {margin-top:22px}
    .ways {margin-top:26px}
    h2 {font-size:var(--font-size-create-sheet)}
  }
  @container (width < 1240px){
    .scroll:has(+.history) .scene {width:calc(100% - 28px)}
    .scroll:has(+.history) {left:calc(var(--work-inset) + 136px)}
    .ways button {padding-inline:12px}
  }
  @container (width < 1010px){.scene {width:calc(100% - 28px)}}
  @container (width < 650px){
    .modes {top:60px;margin-left:0}
    .scroll {top:104px}
    .scroll:has(+.history) {bottom:66px;left:0}
    .history {top:auto;inset-inline:10px;height:60px;width:auto;flex-direction:row}
    .history button {width:auto;min-width:90px;max-width:200px}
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
