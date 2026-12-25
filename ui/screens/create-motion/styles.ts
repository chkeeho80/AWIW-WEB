import {css} from 'lit';

export const motionStyles=css`
  main {--stage-wash:none;line-height:1.45;container-type:size;font-size:var(--font-size-13)}
  p,h2,h3 {margin:0}
  p,small {color:var(--create-muted)}
  small {display:block;line-height:1.45;font-size:var(--font-size-12)}
  a {color:var(--motion-blue)}
  button {transition:color var(--duration-fast),background-color var(--duration-fast)}
  .viewport {position:relative;min-height:0;margin-bottom:18px;overflow:auto hidden;scrollbar-width:none}
  .bench {position:relative;height:100%;isolation:isolate;transition:opacity var(--duration-base)}
  .bench[data-low] {opacity:0;pointer-events:none}
  [data-cmw-box] {position:absolute;--slide:var(--motion-shift) var(--ease-motion);
    transition:left var(--slide),top var(--slide),width var(--slide),height var(--slide),opacity var(--motion-title) ease,transform calc(1.2 * var(--motion-title)) var(--ease-motion)}
  [data-still] {--motion-shift:0ms;--motion-title:0ms;--motion-scene:0ms}
  .scene,.light {position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none;opacity:0;transition:opacity var(--motion-scene) ease}
  .is-on {opacity:1}
  .wash {position:absolute;inset:0;overflow:hidden;pointer-events:none;mask-image:radial-gradient(130% 95% at 50% 118%,transparent 36%,var(--create-paper) 72%)}
  .wash img {position:absolute;inset:-12%;width:124%;height:124%;object-fit:cover;filter:blur(90px) saturate(1.4) brightness(.42);opacity:.85;animation:light var(--motion-shift) var(--ease-motion)}
  @keyframes light {from {opacity:0}}
  [data-beam] {position:absolute;left:-260px;top:-40px;width:520px;height:70%;filter:blur(18px);clip-path:polygon(42% 0,58% 0,100% 100%,0 100%);
    background:radial-gradient(50% 100% at 50% 0,color-mix(in srgb,var(--beam) 20%,transparent),color-mix(in srgb,var(--beam) 5%,transparent) 55%,transparent 75%);transition:opacity var(--duration-slow)}
  [data-beam=ref] {--beam:var(--motion-blue)}
  [data-beam=base] {--beam:var(--motion-warm)}
  .is-dim {opacity:.35}
  .cmw-floor {position:absolute;left:0;right:0;bottom:0;background:repeating-linear-gradient(90deg,color-mix(in srgb,var(--create-paper) 4%,transparent) 0 1px,transparent 1px 90px);
    transform:perspective(380px) rotateX(58deg);transform-origin:50% 0;mask-image:linear-gradient(var(--create-paper),transparent 80%)}
  .hello {text-align:center;pointer-events:none}
  .hello[inert] {opacity:0;transform:translateY(-14px)}
  .hello h2 {margin:6px 0;font-size:var(--font-size-create-sheet);font-weight:700;letter-spacing:-.01em}
  .hello p {font-size:var(--font-size-14)}
  .cmw-spotlabel {position:absolute;left:50%;bottom:0;width:clamp(292px,40cqw,400px);transform:translateX(-50%);text-align:center}
  h3 {font-size:var(--font-size-motion-label);font-weight:650;margin-bottom:2px}
  .cmw-spotlabel p {margin-bottom:12px;font-size:var(--font-size-create-compact)}
  .cmw-spotlabel small {margin-top:9px;font-size:var(--font-size-studio-hint);opacity:.85}
  .ways {display:flex;justify-content:center;gap:8px}
  .ways button {display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 13px;font-size:var(--font-size-create-compact);white-space:nowrap;border-radius:var(--radius-pill);border:1px solid var(--create-line);background:var(--color-on-accent)}
  .ways button:first-child {background:var(--color-accent);color:var(--color-on-accent);font-weight:600}
  .ways button:hover {border-color:var(--color-accent)}

  /* The video is the cool light, the person the warm one: on the stage and as words of the composer. */
  :is(.cmw-ref,[data-slot=ref]) {--glow:var(--motion-blue)}
  :is(.cmw-person,[data-slot=base]) {--glow:var(--motion-warm)}
  .frame::after {content:'';position:absolute;inset:0;border-radius:var(--radius-motion-frame);pointer-events:none;opacity:0;transition:opacity var(--duration-base);
    background:radial-gradient(closest-side,color-mix(in srgb,var(--glow) 24%,transparent),transparent)}
  .frame[data-over]::after {opacity:1}
  .frame:not(:has(.cmw-spotlabel)) {background:var(--create-surface);border-radius:var(--radius-motion-frame);overflow:hidden;box-shadow:var(--shadow-create-dock),var(--shadow-motion-glow) color-mix(in srgb,var(--glow) 10%,transparent)}
  .frame>img,.frame>video {display:block;width:100%;height:100%;object-fit:cover;transition:filter var(--motion-title)}
  .again {position:absolute;inset:auto 0 0;display:flex;justify-content:flex-end;gap:18px;padding:60px 16px 14px;opacity:0;transition:opacity var(--duration-base);
    background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 68%,transparent));font-size:var(--font-size-14);font-weight:620}
  .frame:is(:hover,:focus-within) .again {opacity:1}
  @media(hover:none){.again {opacity:1}}
  .again button:hover {color:var(--create-word)}
  .caption {position:absolute;inset:auto 0 0;padding:40px 16px 13px;font-size:var(--font-size-13);color:var(--create-paper);pointer-events:none;background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 60%,transparent))}
  .dim {opacity:.25}
  .failure {display:grid;place-content:center;text-align:center;position:absolute;inset:0;gap:6px;padding:24px;overflow:auto;overflow-wrap:anywhere}
  .failure b {font-size:var(--font-size-motion-label)}
  .crop {position:absolute;display:grid;place-content:end center;padding:8px;outline:2px solid color-mix(in srgb,var(--create-word) 70%,transparent);outline-offset:-2px;font-size:var(--font-size-12);text-align:center;pointer-events:none}
  .crop span {padding:4px 10px;background:color-mix(in srgb,var(--color-on-accent) 58%,transparent);border-radius:var(--radius-8)}

  .trim {transition:left var(--slide),top var(--slide),width var(--slide),opacity var(--motion-title)}
  .trim[inert] {opacity:0}
  .strip {height:52px;position:relative;touch-action:none}
  .strip>img {display:block;width:100%;height:100%;border-radius:var(--radius-8);filter:brightness(.42) saturate(.7)}
  [data-sel] {position:absolute;inset-block:0;overflow:hidden;cursor:grab;border-radius:var(--radius-8);outline:2px solid var(--create-word);outline-offset:1px}
  [data-sel]:active {cursor:grabbing}
  .lit {position:absolute;inset:0;background-repeat:no-repeat}
  [data-ph] {position:absolute;inset-block:0;width:2px;background:var(--create-paper);opacity:.9}
  .edge {position:absolute;inset-block:-4px;width:20px;translate:-50% 0;cursor:ew-resize;border-radius:var(--radius-8)}
  .edge::after {content:'';position:absolute;left:8px;top:19px;width:4px;height:22px;border-radius:var(--radius-pill);background:var(--create-word);outline:3px solid var(--create-panel)}
  .under {display:flex;align-items:baseline;gap:14px;margin-top:12px;color:var(--create-muted);white-space:nowrap;overflow:hidden;font-variant-numeric:tabular-nums}
  .under span {overflow:hidden;text-overflow:ellipsis}
  .under b {color:var(--create-paper);font-weight:640}
  .about {display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:4px;color:var(--create-muted);font-size:var(--font-size-12)}
  .about>span {display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
  .about .badge {display:block}
  .badge::before {content:"";display:inline-block;width:6px;height:6px;background:currentColor;border-radius:var(--radius-pill);margin:0 5px 2px 0}
  [data-tone=warn],[data-status=warn] b {color:var(--create-warning)}
  [role=alert],[data-tone=bad],[data-status=failed] b,.notice[data-error] span {color:var(--color-danger)}
  [data-tone=ok] {color:var(--create-mint)}

  /* While it is made: light passes over the person, and only what is happening now is said. */
  .bench[data-step=running] .cmw-person>img {filter:brightness(.62)}
  .bench[data-step=running] .cmw-ref>video {filter:brightness(.8)}
  .sweep {position:absolute;inset:0;opacity:0}
  .now {position:absolute;inset:auto 0 0;padding:70px 22px 20px;display:grid;gap:4px;background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 80%,transparent))}
  .now b {font-size:var(--font-size-18);letter-spacing:-.02em}
  .now span {color:color-mix(in srgb,var(--create-paper) 72%,transparent)}
  .beads {display:flex;gap:4px;margin-top:10px}
  .beads i {flex:1;height:3px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--create-paper) 20%,transparent);overflow:hidden}
  .beads [data-main] {flex:6}
  .beads [data-past] {background:var(--motion-warm)}
  .beads [data-now]::after {content:'';display:block;height:100%;width:45%;background:var(--motion-warm);border-radius:inherit}
  @container style(--motion:full){
    .beads [data-now]::after {animation:bead 1.5s ease-in-out infinite}
    .sweep {opacity:1;background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,var(--motion-blue) 26%,transparent) 46%,color-mix(in srgb,var(--motion-warm) 30%,transparent) 54%,transparent 70%);mix-blend-mode:screen;animation:pass 2.8s ease-in-out infinite}
  }
  @keyframes bead {from {translate:-100% 0} to {translate:240% 0}}
  @keyframes pass {from {translate:-100% 0} to {translate:100% 0}}

  .rail {position:absolute;left:var(--work-inset);top:70px;bottom:8px;width:60px;overflow:auto;scrollbar-width:thin}
  .rail[data-full] {width:232px}
  .take-title {display:flex;align-items:baseline;gap:8px;margin:0 0 8px 6px}
  .take-title b {flex:none}
  .take-title span {font-size:var(--font-size-11)}
  .rail:not([data-full]) .take-title {visibility:hidden;overflow:hidden;white-space:nowrap}
  @media(hover:hover){.rail article:not(:hover,:focus-within) [data-remove-take] {opacity:0}}
  .rail article {position:relative}
  .rail article [aria-pressed=true] {background:color-mix(in srgb,var(--color-accent) 10%,transparent);outline:1px solid var(--color-accent);outline-offset:-1px}
  [data-take] {display:flex;width:100%;align-items:center;gap:10px;text-align:start;margin-block:2px;overflow:hidden;padding:7px;border-radius:var(--radius-12)}
  .rail article :is(img,em) {display:grid;place-items:center;flex:none;width:40px;height:40px;object-fit:cover;border-radius:var(--radius-8);overflow:hidden;font-size:var(--font-size-11)}
  .rail article button:hover {background:var(--create-line)}
  [data-remove-take] {position:absolute;right:1px;top:2px;width:21px;height:21px;border-radius:var(--radius-pill);background:var(--create-panel)}
  .rail:not([data-full]) [data-take] span {display:none}

  /* The result: its line to play it by, and what to do with it in words. */
  .transport {display:flex;align-items:center;gap:16px;height:34px;color:var(--create-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
  .transport [data-act=play] {display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:var(--radius-pill);background:var(--create-paper);color:var(--color-on-accent)}
  .transport input {flex:1;min-width:60px;height:18px;padding:0;border:0;appearance:none;cursor:pointer;background:linear-gradient(90deg,var(--motion-warm) calc(var(--at,0)*100%),var(--create-line) 0) center/100% 3px no-repeat}
  .transport input::-webkit-slider-thumb {appearance:none;width:12px;height:12px;border-radius:var(--radius-pill);background:var(--create-paper)}
  .transport button:not([data-act=play]):is(:hover,[aria-pressed=true]) {color:var(--create-paper)}
  .then {display:flex;justify-content:center;gap:26px;white-space:nowrap;font-size:var(--font-size-create-add);color:var(--create-muted)}
  .then button {height:34px}
  .then button:is(:hover,[aria-expanded=true]) {color:var(--create-paper)}
  .then .next {color:var(--motion-warm);font-weight:680}
  .steps {display:grid;align-content:safe center;gap:11px;overflow:auto;scrollbar-width:none}
  .steps div {display:grid;grid-template-columns:1fr auto;gap:1px 12px}
  .steps b {font-weight:600}
  .steps span,[data-status=wait] b {color:var(--create-muted)}
  .steps small {grid-column:1/-1}

  /* The picture and the video are words of the sentence. */
  .dock {--box-light:var(--motion-warm)}
  .say {--dial-from:0%;--dial-tint:var(--create-word);display:flex;align-items:center;flex-wrap:wrap;gap:4px 11px;flex:1;min-width:0;min-height:48px;font-size:var(--font-size-create-ask);font-weight:600;letter-spacing:-.02em}
  .say .phrase {height:auto}
  .say .phrase .dial button {font-weight:700}
  .slot {display:inline-flex;align-items:center;gap:11px;padding-right:6px;margin-right:-6px;border-radius:var(--radius-12)}
  .slot:disabled {opacity:1}
  .slot .pic {display:block;width:44px;height:44px;border-radius:var(--radius-12);overflow:hidden;background:var(--create-line)}
  .slot .pic :is(img,video) {display:block;width:100%;height:100%;object-fit:cover;object-position:50% 12%}
  [data-slot=ref]:not([data-hole]) .pic {width:66px}
  .slot[data-hole] {color:var(--create-muted)}
  .slot[data-hole] .pic {display:grid;place-items:center;background:radial-gradient(closest-side,color-mix(in srgb,var(--glow) 38%,transparent),transparent);font-size:var(--font-size-20);color:var(--glow)}
  .slot[data-hole]:hover {color:var(--create-paper)}
  .slot[aria-expanded=true] {color:var(--create-word)}
  @container style(--motion:full){
    .slot .pic {transition:scale .4s var(--ease-motion)}
    .slot:hover .pic {scale:1.08}
  }
  .sentence {padding-top:6px}
  .phrase[data-free] {--dial-tint:color-mix(in srgb,var(--create-paper) 72%,transparent)}
  .dock[data-resting] .ask {padding-block:12px;cursor:pointer}
  .dock[data-resting] .fold {position:absolute}
  .settings-pane .slider label {min-height:26px}
  .settings-pane .slider strong {color:var(--create-paper);font-size:var(--font-size-16)}
  .autos {display:flex;align-items:start;gap:22px;padding:15px 0}
  .autos>small {flex:none;width:var(--name)}
  .autos>div {flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 28px}
  .autos label {display:grid;grid-template-columns:auto 1fr;gap:2px 10px;color:var(--create-paper);font-size:var(--font-size-14)}
  .autos label small {grid-column:2;font-weight:450}

  /* Looking for a movement: a dark floor of clips without seams, awake only where the light falls. */
  .bench[data-away] {opacity:0;visibility:hidden}
  .find {--left:64px;position:absolute;inset:0;overflow:hidden;outline:none}
  .floor {position:absolute;inset:0;overflow:hidden;transition:opacity var(--duration-slow)}
  .floor[data-asking] {opacity:.45}
  .cell {position:absolute;overflow:hidden;padding:0;background:none;contain:strict;outline:none;mask:linear-gradient(90deg,transparent,var(--create-paper) 26px calc(100% - 26px),transparent) intersect,linear-gradient(transparent,var(--create-paper) 22px calc(100% - 22px),transparent)}
  :is(.cell,.big) :is(img,video) {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 34%}
  .cell video {opacity:0;transition:opacity var(--duration-base)}
  .cell video[data-on] {opacity:1}
  .cell i {position:absolute;inset:0;background:var(--color-on-accent)}
  .cell time {position:absolute;inset:auto 0 0;padding:34px 24px 18px;text-align:left;font-size:var(--font-size-13);font-weight:640;font-variant-numeric:tabular-nums;color:var(--create-paper);background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 60%,transparent));opacity:0;transition:opacity var(--duration-base)}
  .cell[data-lit] time {opacity:1}
  .pool {position:absolute;left:-450px;top:-450px;width:900px;height:900px;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(closest-side,color-mix(in srgb,var(--motion-warm) 15%,transparent),transparent)}
  .fades {position:absolute;inset:0;pointer-events:none;--dark:var(--color-on-accent);background:linear-gradient(var(--dark),transparent 110px),linear-gradient(0deg,var(--dark) 6px,transparent 120px),linear-gradient(90deg,var(--dark) calc(var(--left) * .6),transparent calc(var(--left) + 130px)),linear-gradient(270deg,var(--dark),transparent 130px)}
  .none {position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:14px;padding:0 90px;text-align:center;color:var(--create-muted);font-size:var(--font-size-create-add)}
  .none h2 {color:var(--create-paper);font-size:var(--font-size-create-sheet);letter-spacing:-.02em}
  .none button {color:var(--create-word);font-weight:650}
  .back {position:absolute;inset:0;background:color-mix(in srgb,var(--color-on-accent) 78%,transparent);opacity:0;transition:opacity var(--duration-slow);pointer-events:none}
  .back[data-on] {opacity:1;pointer-events:auto;cursor:zoom-out}
  .big {position:absolute;overflow:hidden;border-radius:var(--radius-motion-frame);background:var(--color-on-accent);box-shadow:var(--shadow-create-dock),var(--shadow-motion-glow) color-mix(in srgb,var(--motion-warm) 14%,transparent)}
  .step {position:absolute;top:0;bottom:0;width:90px;display:grid;place-items:center;color:var(--create-muted);font-size:var(--font-size-create-sheet);transition:color var(--duration-fast),scale var(--duration-base) var(--ease-motion)}
  .step[data-by="-1"] {left:calc(var(--left) + 16px)}
  .step[data-by="1"] {right:16px}
  .step:hover:enabled {color:var(--create-paper);scale:1.15}
  .part {position:absolute;display:grid;gap:8px;color:var(--create-muted);font-variant-numeric:tabular-nums}
  .track {position:relative;height:34px;cursor:pointer;touch-action:none}
  .track i {position:absolute;border-radius:var(--radius-pill)}
  .track::before {content:'';position:absolute;inset:16px 0 auto;height:3px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--create-paper) 24%,transparent)}
  .track .used {top:12px;height:11px;min-width:11px;background:var(--create-word);cursor:grab;transition:height var(--duration-fast),top var(--duration-fast)}
  .track:is(:hover,:focus-visible) .used {top:9px;height:17px}
  .track .head {top:6px;width:2px;height:23px;margin-left:-1px;background:var(--create-paper)}
  .told {display:flex;justify-content:space-between;gap:20px;white-space:nowrap}
  .told b {color:var(--create-word);font-weight:650}
  .told span:last-child {overflow:hidden;text-overflow:ellipsis}
  .say>.pic {display:block;width:44px;height:44px;border-radius:var(--radius-12);overflow:hidden}
  .say>.pic img {display:block;width:100%;height:100%;object-fit:cover;object-position:50% 12%}
  .own {width:auto;min-width:4.5em;max-width:15em;field-sizing:content;padding:4px 0;border:0;outline:0;background:none;color:var(--create-word);font:inherit;font-weight:700}
  .quiet {flex:none;padding:0 10px;color:var(--create-muted);font-size:var(--font-size-create-add)}
  .quiet:hover {color:var(--create-paper)}
  .how .chips>span {align-self:center;white-space:nowrap}
  .moves {grid-template-columns:repeat(4,1fr);gap:16px 26px;padding-top:4px}
  .moves [aria-pressed=true] b {color:var(--create-word)}
  .places>div {display:grid;grid-template-columns:120px 1fr auto;align-items:center;gap:18px;min-height:44px;color:var(--create-muted)}
  .places b {color:var(--create-paper)}
  .places nav {display:flex;gap:20px;white-space:nowrap}
  .places :is(button,a) {color:var(--create-paper);font-weight:620;text-decoration:none}
  .places :is(button,a):hover {color:var(--create-word)}
  .places form {display:flex;gap:14px}
  .places input {flex:1;min-width:0;height:34px;padding:0 13px;border:0;border-radius:var(--radius-pill);background:var(--create-line);color:var(--create-paper)}
  .fly {position:absolute;object-fit:cover;border-radius:var(--radius-14);pointer-events:none}
  @container style(--motion:full){
    .find {animation:light var(--motion-scene) ease}
  }
  @container (width < 1000px){
    .bench {min-width:760px}
    .moves {grid-template-columns:repeat(3,1fr)}
    .places>div {grid-template-columns:90px 1fr auto}
    .told span:last-child {display:none}
  }
  :host-context([data-motion=reduced]) .bench {--motion-shift:0ms;--motion-title:0ms;--motion-scene:0ms}
`;
