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

  .space {flex:1}
  .keys button {display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 13px;font-size:var(--font-size-create-compact);white-space:nowrap;border-radius:var(--radius-pill);border:1px solid var(--create-line);background:var(--color-on-accent)}
  .keys input {background:var(--create-surface);border:1px solid var(--create-line);padding:7px;border-radius:var(--radius-8);color:var(--create-paper)}
  .use:disabled {background:color-mix(in srgb,var(--create-paper) 9%,transparent);color:var(--create-muted);opacity:1}
  .stock {width:min(1500px,calc(100vw - 140px));height:min(860px,calc(100dvh - 96px));color:var(--create-paper);
    background:var(--create-surface);padding:0;border:0;border-radius:var(--radius-motion-picker);box-shadow:var(--shadow-create-sheet);
    animation:appear var(--duration-base) var(--ease-motion)}
  .stock::backdrop {background:color-mix(in srgb,var(--color-on-accent) 76%,transparent);backdrop-filter:blur(14px)}
  @keyframes appear {from {opacity:0;transform:translateY(10px)}}
  .stock-layout {display:flex;flex-direction:column;height:100%;overflow:auto;scrollbar-width:thin}
  .stock nav {display:flex;align-items:center;flex-wrap:wrap;flex:none;gap:4px;padding:30px 36px 0;color:var(--create-muted);font-size:var(--font-size-create-body)}
  .stock [type=search] {width:260px;min-width:0;height:40px;margin-right:12px;padding:0 16px;border-radius:var(--radius-pill);
    background:color-mix(in srgb,var(--create-paper) 7%,transparent);font-size:var(--font-size-14)}
  .stock nav button {height:34px;white-space:nowrap;padding:0 13px;border-radius:var(--radius-pill)}
  .stock nav+nav {font-size:var(--font-size-create-compact);gap:2px;padding-top:10px}
  .stock nav+nav button {height:28px;padding:0 10px}
  .stock nav [data-act] {display:grid;place-items:center;width:34px;padding:0;font-size:var(--font-size-20)}
  .stock nav button:hover {color:var(--create-paper)}
  .stock nav [aria-pressed=true],.stock nav [aria-expanded=true] {color:var(--create-paper);background:var(--create-line)}
  .keys {max-height:31vh;overflow:auto;flex:none;margin:8px 34px}
  .keys form {display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px;border-top:1px solid var(--create-line)}
  .keys small {max-width:240px}
  .preview {flex:1;min-height:164px;min-width:0;display:grid;place-items:center;grid-template-rows:minmax(0,1fr);position:relative;
    background:radial-gradient(closest-side at 50% 86%,var(--create-line),transparent) center 88%/70% 46% no-repeat}
  .show {position:relative;height:86%;max-height:620px;max-width:96%;display:flex;align-items:center;gap:34px}
  .screen {position:relative;height:100%;aspect-ratio:9/16;border-radius:var(--radius-16);overflow:hidden;
    background:var(--color-on-accent);box-shadow:var(--shadow-create-dock);animation:appear var(--duration-slow) var(--ease-motion)}
  .screen[data-wide] {aspect-ratio:16/9;height:auto;width:min(820px,46vw);max-height:100%}
  .screen img,.screen video {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .credit {display:grid;gap:6px;width:260px;overflow-wrap:anywhere;max-height:100%;overflow:auto}
  .credit b {font-size:var(--font-size-22);font-weight:600;line-height:1.3}
  .credit small {font-size:var(--font-size-13);line-height:1.5}
  .preview [role=alert] {position:absolute;left:34px;bottom:8px;right:190px;background:var(--create-surface);overflow-wrap:anywhere}
  .use {position:absolute;right:34px;bottom:22px;height:46px;padding:0 26px;border-radius:var(--radius-pill);
    font-size:var(--font-size-create-prompt);background:var(--color-accent);color:var(--color-on-accent);font-weight:600}
  .film {display:flex;gap:6px;flex:none;overflow-x:auto;overflow-y:hidden;padding:10px 34px 12px;scrollbar-width:none}
  .film button {position:relative;flex:none;height:112px;border-radius:var(--radius-8);overflow:hidden;
    transition:opacity var(--duration-fast),transform var(--duration-base) var(--ease-motion)}
  .film button:not([data-current],[aria-pressed=true]) {opacity:.5}
  .film [data-current] {transform:translateY(-4px)}
  .film [aria-pressed=true]::after {content:"";position:absolute;right:7px;top:7px;width:10px;height:10px;border-radius:var(--radius-pill);background:var(--color-accent)}
  .film img {display:block;object-fit:cover;height:100%;width:100%}
  .film span {position:absolute;bottom:5px;left:6px;padding:1px 6px;font-size:var(--font-size-11);border-radius:var(--radius-pill);
    color:var(--create-paper);background:color-mix(in srgb,var(--color-on-accent) 60%,transparent)}
  .stock footer {display:flex;justify-content:space-between;gap:18px;padding:0 34px 20px;color:var(--create-muted);font-size:var(--font-size-12)}
  .stock footer small {max-width:60%;text-align:right}
  .stock footer a {color:inherit}
  @media(max-height:760px){
    .stock {height:calc(100dvh - 56px)}
    .stock nav:first-child {padding-top:22px}
    .film button {height:84px}
    .credit b {font-size:var(--font-size-18)}
    .stock footer {padding-bottom:12px}
    .use {height:40px;bottom:14px}
  }
  @container (width < 1000px){
    .stock {width:96vw}
    .stock nav {padding-inline:16px}
    .preview {padding-bottom:60px}
    .credit {width:min(205px,30vw)}
    .use {bottom:6px;height:38px}
    .show {gap:10px}
    .stock footer {flex-wrap:wrap}
    .stock footer small {max-width:100%;text-align:start}
    .bench {min-width:760px}
  }
  :host-context([data-motion=reduced]) .bench {--motion-shift:0ms;--motion-title:0ms;--motion-scene:0ms}
`;
