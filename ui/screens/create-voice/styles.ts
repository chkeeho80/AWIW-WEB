import {css} from 'lit';

export const voiceStyles=css`
  main {container-type:size;--voice-tint:var(--voice-plain);--voice-glow:var(--voice-tint);--dial-tint:var(--create-word);--rail:236px;
    --stage-wash:radial-gradient(46% 60% at 50% 74%,color-mix(in srgb,var(--voice-glow) 15%,transparent),transparent 78%),radial-gradient(40% 46% at 34% 4%,color-mix(in srgb,var(--voice-tint) 17%,transparent),transparent 80%)}
  [data-color=listen] {--voice-tint:var(--color-accent);--voice-glow:var(--color-accent)}
  [data-color=character] {--voice-tint:var(--motion-warm);--voice-glow:var(--motion-warm)}
  p,h2 {margin:0}
  .studio {position:relative;min-height:0}
  .stage {position:absolute;inset:0;overflow:hidden;container-type:size;text-align:center}
  .stage>canvas {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  /* The line of light does not run through the names of the earlier works. */
  .stage:has(~.rail)>canvas {mask:linear-gradient(90deg,transparent 200px,var(--create-paper) 330px)}
  .sides {position:absolute;top:22px;left:50%;translate:-50%;display:flex;gap:28px;font-size:var(--font-size-create-add);font-weight:620}
  .sides button {height:30px;white-space:nowrap;color:var(--create-muted);transition:color var(--duration-base)}
  .sides :is([aria-pressed=true],button:hover:enabled) {color:var(--create-paper)}
  .rail {position:absolute;left:var(--work-inset);top:70px;max-height:calc(100% - 70px);width:150px;display:grid;grid-template-columns:minmax(0,1fr);gap:2px;overflow:auto;scrollbar-width:none;padding-bottom:24px}

  /* ---- a line and the voices that say it */
  .spoken {position:absolute;inset-inline:max(15%,var(--rail));top:calc(92 * var(--voice-u));height:calc(250 * var(--voice-u));display:grid;place-items:center;cursor:text;word-break:keep-all}
  [data-state=voices] .spoken {top:calc(76 * var(--voice-u));height:calc(150 * var(--voice-u))}
  .say {font-size:var(--font-size-voice-say-0);line-height:1.3;text-wrap:balance}
  .say[data-long="1"] {font-size:var(--font-size-voice-say-1)}
  .say[data-long="2"] {font-size:var(--font-size-voice-say-2)}
  .say[data-long="3"] {font-size:var(--font-size-voice-say-3)}
  [data-state=voices] .say {font-size:var(--font-size-voice-take-0)}
  [data-state=voices] .say[data-long="1"] {font-size:var(--font-size-voice-take-1)}
  [data-state=voices] .say[data-long="2"] {font-size:var(--font-size-voice-take-2)}
  [data-state=voices] .say[data-long="3"] {font-size:var(--font-size-voice-take-3)}
  .say span {display:inline-block;white-space:nowrap}
  .say i {display:inline-block;font-style:normal;will-change:transform}
  .say [data-ahead] {opacity:.32}
  .say[data-empty] {color:var(--create-muted)}
  .parts {position:absolute;bottom:0;display:flex;gap:6px}
  .parts button {width:30px;height:18px;background:linear-gradient(currentColor,currentColor) center/100% 2px no-repeat;color:color-mix(in srgb,var(--create-paper) 24%,transparent)}
  .parts [aria-current=true] {color:var(--voice-tint)}
  /* the voices to begin with, riding on the ribbon */
  .riders {position:absolute;inset:0;touch-action:none;cursor:grab;mask:linear-gradient(90deg,transparent 215px,var(--create-paper) 330px calc(100% - 240px),transparent calc(100% - 90px))}
  .riders:active {cursor:grabbing}
  .riders>button {position:absolute;left:0;top:0;white-space:nowrap;color:var(--create-muted);font-size:var(--font-size-voice-rider);padding:10px 14px;will-change:transform}
  .riders>button:hover:enabled {color:var(--create-paper)}
  .riders>button[aria-pressed=true] {color:var(--voice-tint);font-size:var(--font-size-voice-rider-now)}
  .hearit,.after,.then {position:absolute;inset-inline:0;display:flex;justify-content:center;align-items:center;gap:28px;font-size:var(--font-size-create-add);color:var(--create-muted)}
  .hearit {top:calc(652 * var(--voice-u))}
  .after {top:min(calc(716 * var(--voice-u)),calc(100% - 36px))}
  .after>span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46%}
  .after b {color:var(--create-paper);font-weight:620}
  :is(.hearit,.after,.then) button {display:flex;align-items:center;gap:9px;height:34px;white-space:nowrap;transition:color var(--duration-fast)}
  :is(.hearit,.after,.then) button:hover:enabled {color:var(--create-paper)}
  .lane {position:absolute;left:max(calc(100cqw / 2 - 640 * var(--voice-u)),var(--rail));right:max(20px,calc(100cqw / 2 - 640 * var(--voice-u)));top:calc(var(--from) * var(--voice-u));height:calc(var(--tall) * var(--voice-u));display:grid;grid-template-columns:max(92px,140 * var(--voice-u)) minmax(0,1fr) max(214px,290 * var(--voice-u));align-items:center;text-align:start}
  .hear {position:absolute;inset:0;border-radius:var(--radius-12)}
  .lane>:is(b,i) {pointer-events:none}
  .lane>b {display:flex;align-items:center;gap:12px;font-size:var(--font-size-voice-lane);font-weight:300;color:var(--lane,var(--create-muted));white-space:nowrap}
  .lane small {font-size:var(--font-size-voice-note);font-weight:500;color:var(--create-muted)}
  .does {grid-column:3;justify-self:end;position:relative;display:flex;align-items:center;gap:18px;white-space:nowrap;font-size:var(--font-size-voice-does);color:var(--create-muted)}
  .use {font-weight:640}
  .does button:hover:enabled,.lane:is(:hover,[data-on]) .use {color:var(--lane)}
  [data-some] .lane:not([data-on],:hover) :is(b,.does) {opacity:.4}

  /* ---- a sound taken down as words */
  .ear {position:absolute;inset-inline:0;top:calc(150 * var(--voice-u));display:grid;justify-items:center;gap:10px;padding-inline:24px;word-break:keep-all}
  .ear h2 {font-size:var(--font-size-voice-ask);line-height:1.25;font-weight:640;letter-spacing:-.02em}
  .ear p {color:var(--create-muted);font-size:var(--font-size-create-add);line-height:1.5;font-variant-numeric:tabular-nums}
  .from {position:absolute;inset-inline:0;top:calc(586 * var(--voice-u));display:flex;justify-content:center;gap:max(30px,74 * var(--voice-u))}
  .from button {display:grid;justify-items:center;align-content:start;gap:6px;color:var(--create-muted);font-size:var(--font-size-13)}
  .from b {display:flex;gap:9px;align-items:center;color:var(--create-paper);font-size:var(--font-size-voice-way);font-weight:640;transition:color var(--duration-fast)}
  .from svg,.ways svg {width:1.15em;height:1.15em}
  .from button:hover:enabled {translate:0 -4px}
  :is(.from button:hover:enabled b,.go b) {color:var(--voice-tint)}
  .strip {position:absolute;inset-inline:16%;top:calc(90 * var(--voice-u));height:calc(160 * var(--voice-u));border-radius:var(--radius-12)}
  [data-ear=ready] .strip {top:calc(310 * var(--voice-u))}
  .tell {position:absolute;inset-inline:0;top:calc(262 * var(--voice-u));display:flex;justify-content:center;gap:24px;color:var(--create-muted);font-size:var(--font-size-13);font-variant-numeric:tabular-nums}
  [data-ear=ready] .tell {top:calc(510 * var(--voice-u))}
  .tell .name {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:36%}
  .tell button {color:var(--create-paper);font-weight:620}
  .tell button:hover {color:var(--voice-tint)}
  :is(.working,.failed) {position:absolute;inset-inline:18%;top:calc(400 * var(--voice-u));font-size:var(--font-size-create-add);line-height:1.6;color:var(--create-muted);overflow-wrap:anywhere}
  .failed {color:var(--create-warning)}
  [data-ear=ready] .failed {top:calc(590 * var(--voice-u))}
  .script {position:absolute;left:50%;translate:-50%;width:min(1000px,100% - 2 * var(--rail));top:calc(330 * var(--voice-u));height:calc(100% - 330 * var(--voice-u) - 60px);overflow:auto;scrollbar-width:none;resize:none;border:0;outline:0;padding:0 0 24px;background:none;color:var(--create-paper);text-align:start;white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere;
    font-size:var(--font-size-voice-script);line-height:1.62;font-weight:560;letter-spacing:-.015em;mask:linear-gradient(var(--create-paper) 88%,transparent)}
  .script i {font-style:normal;transition:opacity var(--duration-slow)}
  .script[data-playing] {cursor:pointer}
  .script[data-playing] i:not([data-said]) {opacity:.35}
  .then {bottom:12px}
  .then .go {color:var(--voice-tint);font-weight:680}

  /* ---- finding a character's own voice */
  .people {position:absolute;inset-inline:24px;top:calc(330 * var(--voice-u));bottom:12px;overflow:auto;scrollbar-width:none;display:flex;flex-wrap:wrap;justify-content:center;align-content:start;gap:22px max(24px,48 * var(--voice-u));padding-top:6px;color:var(--create-muted);font-size:var(--font-size-13)}
  .people button {display:grid;justify-items:center;align-content:start;gap:6px}
  .people img {width:max(96px,168 * var(--voice-u));height:max(96px,168 * var(--voice-u));border-radius:var(--radius-pill);object-fit:cover}
  .people b {color:var(--create-paper);font-size:var(--font-size-create-add);transition:color var(--duration-fast)}
  .people button:hover:enabled b {color:var(--voice-tint)}
  .actor {position:absolute;inset-inline:0;top:calc(76 * var(--voice-u));display:flex;justify-content:center;align-items:center;gap:14px;color:var(--create-muted);font-size:var(--font-size-13)}
  .actor img {width:44px;height:44px;border-radius:var(--radius-pill);object-fit:cover}
  .actor b {color:var(--create-paper);font-size:var(--font-size-create-add)}
  .actor audio {height:34px;width:260px}
  .said {position:absolute;inset-inline:15%;top:calc(150 * var(--voice-u));font-size:var(--font-size-voice-take-2);font-weight:600;line-height:1.3;letter-spacing:-.02em;text-wrap:balance;word-break:keep-all;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
  .three {position:absolute;inset-inline:max(24px,calc(100cqw / 2 - 600 * var(--voice-u)));top:calc(300 * var(--voice-u));bottom:56px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:max(18px,34 * var(--voice-u))}
  .candidate {display:flex;flex-direction:column;align-items:center;gap:8px;min-height:0;color:var(--create-muted);font-size:var(--font-size-13)}
  .candidate :is(video,.blank) {flex:1;min-height:0;width:100%;border-radius:var(--radius-16);object-fit:contain}
  .blank {background:radial-gradient(closest-side,color-mix(in srgb,var(--voice-tint) 20%,transparent),transparent)}
  .candidate b {color:var(--create-paper);font-size:var(--font-size-voice-way);font-weight:640}
  .candidate p {line-height:1.5;word-break:keep-all;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
  .candidate[data-status=plan] {justify-content:center;padding-bottom:12%}
  .candidate>:last-child:not(p) {min-height:32px;display:flex;align-items:center}
  .candidate .go {color:var(--voice-tint);font-size:var(--font-size-create-add);font-weight:660}
  .candidate .kept {color:var(--voice-tint)}

  /* ---- the composer */
  .dock {--box-light:var(--voice-tint)}
  .sentence {padding-top:6px}
  .who {display:flex;align-items:center;gap:9px;height:35px;max-width:340px;margin-right:4px;color:var(--create-paper);transition:color var(--duration-fast)}
  .who b {font-weight:640;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .who:is(:hover:enabled,[aria-expanded=true]) {color:var(--create-word)}
  .who .face {width:44px;height:22px;color:var(--voice-tint)}
  .who img {width:28px;height:28px;border-radius:var(--radius-pill);object-fit:cover}
  .face {display:block;flex:none;width:64px;height:32px;overflow:visible}
  .flip {color:var(--create-word);font-weight:640}
  .flip:hover {color:var(--create-paper)}
  .task {display:flex;align-items:center;gap:6px;color:var(--create-muted)}
  .task .who {font-size:inherit}
  .own {flex:1;min-width:200px;resize:none;field-sizing:content;max-height:104px;border:0;outline:0;padding:4px 0;background:none;color:var(--create-word);font-size:var(--font-size-create-phrase);font-weight:620;line-height:1.45;letter-spacing:-.015em;scrollbar-width:none}
  .own::placeholder {color:var(--create-muted);font-weight:500}
  .voices {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 26px;padding:4px 0 12px}
  .voices article {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;min-height:58px}
  .pick {display:grid;grid-template-columns:64px minmax(0,1fr);align-items:center;gap:14px;padding:0;text-align:start}
  .pick>span {display:grid;gap:2px;line-height:1.4;min-width:0}
  .pick :is(b,span>span) {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pick b {color:var(--create-paper);font-size:var(--font-size-create-add);transition:color var(--duration-fast)}
  .pick span>span {color:var(--create-muted);font-size:var(--font-size-13)}
  .voices :is(article:hover,[data-on]) b {color:var(--create-word)}
  .try {width:30px;height:30px;display:grid;place-items:center;color:var(--create-muted)}
  .try:is(:hover,[aria-pressed=true]) {color:var(--create-paper)}
  .ways {display:flex;flex-wrap:wrap;gap:4px 26px;padding:8px 0;color:var(--create-muted);font-size:var(--font-size-14)}
  .voices+.ways {border-top:1px solid var(--create-line)}
  .ways :is(button,b) {display:flex;align-items:center;gap:8px;min-height:34px;font-weight:inherit;color:inherit;font-size:inherit}
  .ways button:hover:enabled {color:var(--create-paper)}
  .sent,.heard textarea {flex:1;min-width:0;max-width:680px;line-height:1.55;color:var(--create-paper)}
  .heard textarea {border:0;background:var(--create-line);resize:vertical;padding:9px 12px}
  .parameters .slider {width:200px}
  .line input.text {height:36px;width:240px;border:0;padding:0 12px;background:var(--create-line)}
  .warn,.notice [data-error] {color:var(--create-warning)}
  awiw-word-menu p {margin:8px 10px 6px}
  progress {width:110px;accent-color:var(--color-accent)}
  @keyframes up {from {opacity:0;transform:translateY(16px)}}
  @keyframes wait {50% {opacity:.5}}
  @keyframes word {from {opacity:0;filter:blur(8px)}}
  @container style(--motion:full){
    main {transition:--voice-tint .9s ease,--voice-glow .9s ease}
    .spoken {transition:top .9s var(--ease-motion),height .9s var(--ease-motion)}
    .say {transition:font-size .9s var(--ease-motion),letter-spacing .6s var(--ease-motion),font-weight .6s var(--ease-motion)}
    .say i {transition:opacity .25s}
    .riders {animation:up .9s var(--ease-motion)}
    .riders>button {transition:color .3s,font-size .6s var(--ease-motion)}
    .lane,.after,.from button,.ear,.then,.people button,.candidate {animation:up .8s var(--ease-motion) backwards;animation-delay:calc(var(--n,0) * 90ms)}
    .lane {transition:top .7s var(--ease-motion),height .7s var(--ease-motion)}
    .lane>b,.does {transition:opacity .4s}
    .from button {transition:translate .4s var(--ease-motion)}
    .strip,.tell {transition:top .9s var(--ease-motion)}
    .script[data-new] i {animation:word .55s backwards;animation-delay:var(--wait)}
    .after[role=status] b,.working,.candidate[data-status=running]>:is(b,.blank),[data-ear=recording] h2 {animation:wait 1.8s ease-in-out infinite}
  }
  /* With the settings unfolded little is left of the stage: the line is in the composer below, and one name has room. */
  @container (height < 320px){
    .spoken,.riders>button[aria-pressed=false] {visibility:hidden}
  }
  @container (height < 180px){
    .stage>* {visibility:hidden}
  }
  @container (width < 1000px){
    main {--rail:24px}
    .stage:has(~.rail)>canvas {mask:none}
    .stage:has(~.rail) {top:66px}
    .sides {left:auto;right:84px;translate:none}
    .rail {display:flex;top:60px;right:20px;width:auto;max-height:52px;overflow:auto hidden;padding:0}
    .rail :is(.rail-title,.rail-more) {flex:none}
    .rail .rail-result {width:150px}
    .riders {mask:linear-gradient(90deg,transparent,var(--create-paper) 12% 88%,transparent)}
    .voices {grid-template-columns:repeat(2,minmax(0,1fr))}
  }
  @container (width < 620px){
    .sides {top:60px;right:20px}
    .rail {top:92px}
    .stage:has(~.rail) {top:128px}
    .voices,.three {grid-template-columns:minmax(0,1fr)}
    .three {overflow:auto}
    .hearit,.after,.then {gap:16px;flex-wrap:wrap}
  }
`;
