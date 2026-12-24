import {css} from 'lit';

export const motionStyles=css`
  main {--stage-wash:none;line-height:1.45;container-type:size;font-size:var(--font-size-13)}
  p,h2,h3 {margin:0}
  p,small {color:var(--create-muted)}
  small {display:block;line-height:1.45;font-size:var(--font-size-12)}
  a {color:var(--motion-blue)}
  button {transition:color var(--duration-fast),background-color var(--duration-fast)}
  .viewport {margin-bottom:18px;position:relative;min-height:0;overflow:auto;scrollbar-width:thin}
  .viewport[inert] {filter:blur(7px) brightness(.4)}
  .bench {position:relative;height:100%;min-height:460px;isolation:isolate}
  [data-cmw-box] {position:absolute;--slide:var(--motion-shift) var(--ease-motion);
    transition:left var(--slide),top var(--slide),width var(--slide),height var(--slide),opacity var(--motion-title) ease,transform calc(1.2 * var(--motion-title)) var(--ease-motion)}
  [data-still] {--motion-shift:0ms;--motion-title:0ms;--motion-scene:0ms}
  .scene {position:absolute;inset:0;overflow:hidden;pointer-events:none;opacity:0;transition:opacity var(--motion-scene) ease}
  .wash {position:absolute;inset:0;overflow:hidden;pointer-events:none;mask-image:radial-gradient(130% 95% at 50% 118%,transparent 36%,var(--create-paper) 72%)}
  .wash img {position:absolute;inset:-12%;width:124%;height:124%;object-fit:cover;filter:blur(90px) saturate(1.4) brightness(.42);opacity:.85;animation:light var(--motion-shift) var(--ease-motion)}
  @keyframes light {from {opacity:0}}
  .is-on {opacity:1}
  .scene canvas {position:absolute;inset:0;width:100%;height:100%}
  [data-beam] {position:absolute;left:-260px;top:-40px;width:520px;height:70%;filter:blur(18px);clip-path:polygon(42% 0,58% 0,100% 100%,0 100%);
    background:radial-gradient(50% 100% at 50% 0,color-mix(in srgb,var(--beam) 20%,transparent),color-mix(in srgb,var(--beam) 5%,transparent) 55%,transparent 75%);transition:opacity var(--duration-slow)}
  [data-beam=ref] {--beam:var(--motion-blue)}
  [data-beam=base] {--beam:var(--motion-warm)}
  .is-dim {opacity:.35}
  .cmw-floor {position:absolute;left:0;right:0;bottom:0;background:repeating-linear-gradient(90deg,color-mix(in srgb,var(--create-paper) 4%,transparent) 0 1px,transparent 1px 90px);
    transform:perspective(380px) rotateX(58deg);transform-origin:50% 0;mask-image:linear-gradient(var(--create-paper),transparent 80%)}
  .hello {text-align:center;pointer-events:none}
  .hello[inert] {opacity:0;transform:translateY(-14px)}
  .hello em {font-style:normal;font-size:var(--font-size-12);letter-spacing:.08em;color:var(--motion-blue)}
  .hello h2 {margin:6px 0;font-size:var(--font-size-create-sheet);font-weight:700;letter-spacing:-.01em}
  .hello p {font-size:var(--font-size-14)}
  .cmw-spotlabel {position:absolute;left:50%;bottom:0;width:clamp(292px,40cqw,400px);transform:translateX(-50%);text-align:center}
  h3 {font-size:var(--font-size-motion-label);font-weight:650;margin-bottom:2px}
  .cmw-spotlabel p {margin-bottom:12px;font-size:var(--font-size-create-compact)}
  .cmw-spotlabel small {margin-top:9px;font-size:var(--font-size-studio-hint);opacity:.85}
  .ways,.tools,.pair,.pair span,.pair button,.length,.transport,.options label,.segments,.sizes,.model,.stock nav,.dock footer,.notice {display:flex;gap:6px;align-items:center}
  .ways {justify-content:center;gap:8px}
  .ways button,.tools button,.segments button,.notice button,.transport button,.length button,.keys button {display:inline-flex;align-items:center;justify-content:center;gap:7px;
    height:34px;padding:0 13px;font-size:var(--font-size-create-compact);white-space:nowrap;border-radius:var(--radius-pill);border:1px solid var(--create-line);background:var(--color-on-accent)}
  .ways button {gap:8px}
  .ways button:first-child {background:var(--color-accent);color:var(--color-on-accent);font-weight:600}
  .ways button:hover,.tools button:hover,.length button:hover,.transport button:hover,.segments button:hover,.notice button:hover,.pair button:hover {border-color:var(--color-accent)}
  [data-over] {outline:2px dashed var(--color-accent)}
  .frame:not(:has(.cmw-spotlabel)) {background:var(--create-surface);border-radius:var(--radius-motion-frame);overflow:hidden;box-shadow:var(--shadow-create-dock)}
  .frame>img,.frame>video {display:block;width:100%;height:100%;object-fit:contain}
  .tag,.caption,.tools {position:absolute;left:10px;right:10px;top:10px}
  .tag,.caption {text-overflow:ellipsis;white-space:nowrap;overflow:hidden;color:var(--create-paper);text-shadow:var(--shadow-create-dot);font-size:var(--font-size-12);pointer-events:none}
  .tools {justify-content:flex-end;flex-wrap:wrap;opacity:0;transition:opacity var(--duration-fast)}
  @media(hover:none){.tools {opacity:1}}
  .frame:is(:hover,:focus-within) .tools {opacity:1}
  .tools button {height:30px;padding-inline:8px}
  .caption {top:auto;bottom:10px}
  .tag,.caption {padding:4px 10px;max-width:calc(100% - 20px);right:auto;background:color-mix(in srgb,var(--color-on-accent) 58%,transparent);border-radius:var(--radius-8)}
  .frame:is(:hover,:focus-within) .tag {opacity:0}
  .arrow,.failure {display:grid;place-content:center;text-align:center}
  .arrow {align-content:center;justify-items:center;pointer-events:none}
  .arrow[inert] {opacity:0}
  .arrow svg {width:100%;height:24px;fill:var(--create-muted)}
  .arrow path:first-child {fill:none;stroke:var(--create-muted);stroke-dasharray:3 6;animation:flow var(--motion-shift) linear infinite}
  .arrow[inert] path {animation-play-state:paused}
  @keyframes flow {to {stroke-dashoffset:-18}}
  .dim {opacity:.25}
  .failure {position:absolute;inset:0;gap:6px;padding:24px;overflow:auto;overflow-wrap:anywhere}
  .failure b {font-size:var(--font-size-motion-label)}
  .crop {position:absolute;display:grid;place-content:end center;padding:8px;border:1px dashed var(--color-accent);color:var(--color-accent);font-size:var(--font-size-12);text-align:center;pointer-events:none}
  .crop span {padding:4px 10px;background:color-mix(in srgb,var(--color-on-accent) 58%,transparent);border-radius:var(--radius-8)}
  .trim[inert] {opacity:.4}
  .trim,[data-cmw-box=facts] {text-align:start;font-size:var(--font-size-12);max-height:127px;overflow:auto;scrollbar-width:thin}
  .strip {height:44px;position:relative;isolation:isolate;touch-action:none;cursor:ew-resize;border-radius:var(--radius-8);overflow:hidden}
  .strip img {width:100%;height:100%}
  [data-sel] {position:absolute;inset-block:0;border:2px solid var(--color-accent);box-shadow:var(--shadow-motion-strip)}
  [data-ph] {position:absolute;inset-block:0;width:2px;background:var(--create-paper)}
  .length {flex-wrap:wrap;gap:4px;margin-block:5px;font-variant-numeric:tabular-nums}
  .length button {height:24px;padding-inline:7px}
  .badge {margin-inline:4px;color:var(--create-muted)}
  .badge::before {content:"";display:inline-block;width:6px;height:6px;background:currentColor;border-radius:var(--radius-pill);margin:0 5px 2px 0}
  [data-tone=warn], [data-status=warn] {color:var(--create-warning)}
  [role=alert],[data-error],[data-tone=bad],[data-status=failed] {color:var(--color-danger)}
  [data-tone=ok],[data-status=done] {color:var(--create-mint)}
  .space {flex:1}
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
  .rail article button:hover,.transport [aria-pressed=true],.actions button:hover {background:var(--create-line)}
  [data-remove-take] {position:absolute;right:1px;top:2px;width:21px;height:21px;border-radius:var(--radius-pill);background:var(--create-panel)}
  .rail:not([data-full]) [data-take] span {display:none}
  .actions {bottom:8px;overflow:auto;scrollbar-width:thin}
  .actions hr {border:none;height:1px;margin:12px 0;background:var(--create-line)}
  .actions .steps {padding:12px 14px;border:1px solid var(--create-line);border-radius:var(--radius-12);background:var(--create-panel)}
  .actions [data-act=save-asset] {color:var(--create-mint)}
  .actions [aria-expanded=true] {background:var(--create-line)}
  [data-cmw-box=making] {display:flex;align-items:end;pointer-events:none;border-radius:var(--radius-motion-frame);overflow:hidden}
  [data-cmw-box=making] .steps {overflow:auto;scrollbar-width:thin;font-size:var(--font-size-12);max-height:58%;width:100%;padding:24px 14px 14px;gap:5px;pointer-events:auto;
    background:linear-gradient(transparent,var(--create-panel) 25%)}
  [data-cmw-box=making]::before {content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 33%,color-mix(in srgb,var(--motion-blue) 20%,transparent),transparent 68%);animation:sweep calc(3 * var(--motion-shift)) var(--ease-out) infinite}
  @keyframes sweep {from {transform:translateX(-100%)}to {transform:translateX(100%)}}
  .actions button {background:color-mix(in srgb,var(--create-surface) 60%,transparent);border:1px solid var(--create-line);margin-bottom:8px;
    display:flex;align-items:center;gap:10px;height:40px;padding:0 14px 0 11px;white-space:nowrap;border-radius:var(--radius-12);font-size:var(--font-size-create-compact)}
  .steps {display:grid;gap:9px}
  .steps b {display:flex;align-items:baseline;flex-wrap:wrap;justify-content:space-between;gap:2px 10px;font-size:var(--font-size-13)}
  .steps progress {width:100%;height:3px;margin:4px 0 5px;appearance:none;accent-color:var(--motion-blue)}
  .steps progress::-webkit-progress-bar {background:var(--create-line)}
  .steps progress::-webkit-progress-value {min-width:6%;background:var(--motion-blue)}
  [data-status=wait] {color:var(--create-muted)}
  .steps>div {display:grid;grid-template-columns:8px 1fr auto;gap:8px;align-items:baseline}
  .steps i,.ready {display:inline-block;width:7px;height:7px;border-radius:var(--radius-pill);background:currentColor}
  .steps em {font-size:var(--font-size-10);font-style:normal;color:var(--motion-blue);margin-left:6px}
  [data-status=running],.ready[data-on] {color:var(--motion-blue)}
  .transport {justify-content:center;gap:10px;flex-wrap:wrap;font-size:var(--font-size-12);font-variant-numeric:tabular-nums}
  .transport [data-act=play] {background:var(--create-paper);color:var(--color-on-accent);width:30px;height:30px}
  .transport input {accent-color:var(--create-paper);min-width:44px;flex:1;padding:0;cursor:pointer}
  .transport button {padding-inline:9px;height:28px}
  .notice {--focus-gap:-2px;position:relative;gap:8px;width:min(850px,90%);margin:auto;padding:62px 0 8px;justify-content:center;max-height:180px;overflow:auto}
  .notice>div {min-width:0;max-height:96px;overflow:auto}
  .notice small {overflow-wrap:anywhere}
  .dock {--stage-height:calc(100cqh - 16px);padding-bottom:6px}
  .pair {--focus-gap:-2px;height:38px;gap:8px;padding-top:6px;margin:0 16px;color:var(--create-muted);overflow:auto;scrollbar-width:thin}
  .pair button,.pair span {height:30px;flex-shrink:0;border-radius:var(--radius-8);font-size:var(--font-size-create-compact);white-space:nowrap}
  .pair button {padding-inline:10px;border:1px solid transparent}
  .pair>button {padding-inline:12px}
  .pair>button,.pair span {color:var(--create-paper);background:var(--create-line)}
  .pair img {width:34px;height:22px;object-fit:cover;object-position:left;border-radius:var(--radius-4)}
  .pair [data-base] img {width:18px;object-position:center 20%}
  .pair b {max-width:150px;overflow:hidden;text-overflow:ellipsis}
  .dock footer {justify-content:flex-end;height:40px;padding:4px 8px 0 16px;gap:12px;font-size:var(--font-size-create-compact)}
  .dock footer span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .dock footer button {flex:none}
  [data-act=stop] {height:32px;padding:0 14px;border-radius:var(--radius-pill);border:1px solid var(--create-line)}
  .use:disabled,.run:disabled {background:color-mix(in srgb,var(--create-paper) 9%,transparent);color:var(--create-muted);opacity:1}
  .dock footer span:not([data-error]) {color:var(--create-muted)}
  .options {padding:0 14px 14px}
  .methods {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  .methods button {border-radius:var(--radius-12);padding:12px 14px;border:1px solid var(--create-line);text-align:left}
  .methods [aria-pressed=true],.shape [aria-pressed=true],.segments [aria-pressed=true],.toggle[aria-checked=true] {background:color-mix(in srgb,var(--color-accent) 11%,transparent);color:var(--color-accent)}
  .methods [aria-pressed=true] {border-color:color-mix(in srgb,var(--color-accent) 52%,transparent)}
  .model,.sizes,.switches,.shape,.toggle,.save-line {display:flex;align-items:center;flex-wrap:wrap;gap:8px;justify-content:center}
  .model {justify-content:space-evenly;margin:22px auto 10px;text-align:center}
  .model small {font-size:var(--font-size-11);margin:5px 0}
  .dimensions b {font-size:var(--font-size-20)}
  .fixed b {font-size:var(--font-size-36);font-weight:620;line-height:1}
  .dimensions summary {cursor:pointer;list-style:none}
  .shape button {display:grid;justify-items:center;align-content:center;gap:7px;border-radius:var(--radius-12);width:54px;height:66px;font-size:var(--font-size-11)}
  .shape i {display:block;width:15px;height:26px;border:1px solid currentColor;border-radius:var(--radius-4)}
  .shape [data-value=landscape] i {width:26px;height:15px;margin-block:5.5px}
  .save-line {justify-content:space-between;padding-top:8px;border-top:1px solid var(--create-line)}
  .hint {text-align:center}
  .switches {margin:18px 0 24px}
  .toggle {background:var(--create-surface);border:1px solid var(--create-line);border-radius:var(--radius-pill);padding:9px 12px}
  .toggle i {background:var(--create-muted);width:25px;height:14px;border-radius:var(--radius-pill);padding:2px}
  .toggle i::before {content:"";background:var(--color-on-accent);height:10px;width:10px;display:block;border-radius:inherit;transition:transform var(--duration-fast)}
  .toggle[aria-checked=true] i {background:var(--color-accent)}
  .toggle[aria-checked=true] i::before {transform:translateX(11px)}
  .sizes input {width:90px}
  .sizes input,.keys input {background:var(--create-surface);border:1px solid var(--create-line);padding:7px;border-radius:var(--radius-8);color:var(--create-paper)}
  .stock {width:min(1500px,calc(100vw - 140px));height:min(860px,calc(100dvh - 96px));color:var(--create-paper);
    background:var(--create-surface);padding:0;border:0;border-radius:var(--radius-motion-picker);box-shadow:var(--shadow-create-sheet);
    animation:appear var(--duration-base) var(--ease-motion)}
  .stock::backdrop {background:color-mix(in srgb,var(--color-on-accent) 76%,transparent);backdrop-filter:blur(14px)}
  @keyframes appear {from {opacity:0;transform:translateY(10px)}}
  .stock-layout {display:flex;flex-direction:column;height:100%;overflow:auto;scrollbar-width:thin}
  .stock nav {flex-wrap:wrap;flex:none;gap:4px;padding:30px 36px 0;color:var(--create-muted);font-size:var(--font-size-create-body)}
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
    .bench[data-step=result] {min-width:910px}
    .bench:not([data-step=result]) {min-width:760px}
  }
  @container (height < 720px){
    .transport {padding-bottom:25px}
  }
  :host-context([data-motion=reduced]) .bench {--motion-shift:0ms;--motion-title:0ms;--motion-scene:0ms}
`;
