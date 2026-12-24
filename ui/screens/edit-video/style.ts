import {css} from 'lit';
export const style=css`
:host {flex:1;min-height:0;width:100%;height:100%;container-type:size;color:var(--color-ink)}
main {position:relative;--unit:max(.7px,min(.06024cqw,.1cqh));height:100%;isolation:isolate;overflow:hidden;background:var(--color-on-accent);--reel:min(calc(1120 * var(--unit)),calc(100% - 80 * var(--unit)));--side:calc(286 * var(--unit));--breath:calc(44 * var(--unit));--foot:clamp(96px,11.6cqh,245px)}
button,a {cursor:pointer;color:inherit;text-decoration:none}
button:hover,a:hover,button[aria-pressed=true],em,h2,.alerts button,.empty .line button:first-child {color:var(--color-accent)}
button:disabled {opacity:.42;cursor:default}
h1,p,h2 {margin:0}
h1 {font-size:var(--font-size-edit-intro);letter-spacing:-.045em}
p,small {font-size:var(--font-size-create-compact);color:var(--color-ink-muted);line-height:1.55}
h2 {font-size:var(--font-size-create-compact);font-weight:var(--weight-bold)}
em {font-style:normal}
.empty {height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(10 * var(--unit));padding-bottom:calc(166 * var(--unit))}
.empty .line {font-weight:var(--weight-medium);margin-top:calc(14 * var(--unit));gap:calc(26 * var(--unit))}
.plate {position:relative;width:calc(430 * var(--unit));aspect-ratio:16/9;display:grid;place-items:center;color:var(--color-ink-muted);background:radial-gradient(ellipse at 50% 0,var(--color-ink-faint),var(--create-line) 75%);box-shadow:var(--shadow-edit-film);border-radius:var(--radius-8);margin-bottom:calc(22 * var(--unit))}
.plate::after {content:'';position:absolute;inset:calc(100% + 10 * var(--unit)) 8% auto;height:calc(46 * var(--unit));background:linear-gradient(var(--create-line),transparent);transform:perspective(300px) rotateX(58deg);transform-origin:top;filter:blur(6px)}
.line,.strip {display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.recent {position:absolute;bottom:calc(54 * var(--unit));width:var(--reel)}
.recent h2 {margin-bottom:calc(10 * var(--unit));font-weight:var(--weight-medium);color:var(--color-ink-muted)}
.strip {--focus-gap:-2px;gap:2px;height:calc(120 * var(--unit));flex-wrap:nowrap;border-radius:var(--radius-8);overflow:hidden}
.strip button {position:relative;flex:1;min-width:0;height:100%;overflow:hidden;transition:flex var(--duration-slow) var(--ease-out)}
.strip button:is(:hover,:focus-visible) {flex:2.2;--thumb-opacity:1}
.strip small {position:absolute;left:8px;bottom:6px;font-variant-numeric:tabular-nums;line-height:1.2;padding:2px 5px;background:var(--color-stage);color:var(--color-ink);border-radius:var(--radius-8)}
.strip img {display:block;width:100%;height:100%;object-fit:cover;opacity:var(--thumb-opacity,.6);transition:opacity var(--duration-base)}
/* A second sound gets a line of its own under the film: the film rises and the picture gives way. */
main[data-lane] {--lane:calc(44 * var(--unit));--head-end:calc(-76 * var(--unit))}
.space {position:absolute;inset:max(64px,calc(84 * var(--unit))) calc(372 * var(--unit)) calc(max(226px,318 * var(--unit)) + var(--lane,0px))}
.screen,.clip,.player,.crop,.bars,.words,.lens {position:absolute;touch-action:none;user-select:none}
.screen {overflow:hidden;border-radius:var(--radius-8);box-shadow:var(--shadow-create-float)}
.player {max-width:none;display:block;object-fit:fill}
.clip {overflow:hidden}
.words {--fill:color-mix(in srgb,var(--color-search-video) var(--back),transparent);background:var(--fill);white-space:pre-wrap;line-height:1.22;paint-order:stroke fill;-webkit-text-stroke-color:var(--color-stage);text-align:center;cursor:move;width:max-content;max-width:100%}
.title {box-shadow:0 0 0 var(--padding) var(--fill)}
.words img {display:block;width:100%}
.bars {inset:0;border-block-style:solid;pointer-events:none}
.crop {border:1px solid var(--color-accent);box-shadow:var(--shadow-edit-crop);cursor:move}
.crop i {position:absolute;width:14px;height:14px;translate:-50% -50%;background:var(--color-accent);border-radius:var(--radius-pill)}
.glow {mask-image:radial-gradient(ellipse at 50% 38%,var(--color-stage),color-mix(in srgb,var(--color-stage) 45%,transparent) 55%,transparent);position:absolute;inset:-12%;width:124%;height:124%;object-fit:cover;filter:blur(calc(90 * var(--unit))) saturate(1.3);opacity:.2;pointer-events:none}
.amount {position:absolute;left:50%;top:50%;translate:-50% -50%;font-size:var(--font-size-edit-lead);line-height:1;text-align:center;pointer-events:none;text-shadow:var(--shadow-create-float)}
.amount small {display:block;color:var(--color-ink)}
.lens-frame {position:absolute;pointer-events:none}
.lens {width:calc(230 * var(--unit));aspect-ratio:1;translate:-50% -50%;border-radius:var(--radius-pill);overflow:hidden;box-shadow:var(--shadow-create-float);border:1px solid var(--color-ink);background:var(--color-stage)}
.lens canvas {width:100%;display:block}
.lens::before {content:'';position:absolute;inset:0 50% 0 auto;width:1px;background:var(--color-ink)}
.lens span,.lens em {position:absolute;bottom:14%;text-shadow:var(--shadow-create-float);font-size:var(--font-size-create-compact)}
.lens span {right:54%}
.lens em {left:54%}
.panel {position:absolute;left:calc(100% - var(--gap) + var(--breath));top:var(--edge);width:var(--side);padding:0 8px 12px 0;border:none;margin:0;min-width:0;max-height:calc(100% - var(--edge) + 3cqh);overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
.panel h3 {margin:22px 0 4px;font-size:var(--font-size-create-compact);font-weight:var(--weight-bold);color:var(--color-ink-muted)}
.panel h2 + h3 {margin-top:12px}
.panel h3[data-tone=mint] {color:var(--create-mint)}
.panel h3[data-tone=rose] {color:var(--create-rose)}
.panel .name {display:block;font-size:var(--font-size-edit-active);line-height:1.25;letter-spacing:-.04em;overflow-wrap:anywhere}
.signature-maker {margin-block:16px}
.signature-maker summary {cursor:pointer;color:var(--color-accent)}
.panel h2 {margin-bottom:10px}
.panel p,.panel label,.panel .line {margin-block:10px}
.panel button {display:block;max-width:100%;text-align:left;font-size:var(--font-size-edit-field);padding-block:5px;transition:color var(--duration-fast),font-size var(--duration-fast);overflow-wrap:anywhere;letter-spacing:-.035em}
.panel button[aria-pressed=true] {font-weight:var(--weight-bold);font-size:var(--font-size-edit-active);color:var(--color-ink)}
.panel label {display:flex;align-items:center;gap:8px;justify-content:space-between;font-size:var(--font-size-create-compact)}
.panel :is(select,input,textarea) {color:var(--color-ink);border:1px solid var(--create-line);border-radius:var(--radius-8);background:var(--create-panel);accent-color:var(--color-accent);max-width:100%;padding:5px}
.panel label:has(input[type=range]) {display:grid;grid-template-columns:1fr auto}
.panel label input[type=range] {grid-column:1/-1}
.panel label input[name] {min-width:0;width:60%}
.panel input[type=number] {width:84px}
.panel :is(input[type=range],textarea) {display:block;width:100%;margin-inline:0}
.panel select {min-width:0;max-width:64%}
.panel img {max-width:100%}
.lead {position:absolute;right:calc(100% - var(--gap) + var(--breath));bottom:var(--edge);width:var(--side);text-align:right;font-size:var(--font-size-edit-field);pointer-events:none}
.lead strong {display:block;margin-bottom:6px;font-weight:var(--weight-bold);line-height:1.05;letter-spacing:-.04em;overflow-wrap:anywhere}
.digits {font-size:var(--font-size-edit-lead);color:transparent;-webkit-text-stroke:1px var(--color-ink);font-variant-numeric:tabular-nums}
.word {font-size:var(--font-size-edit-active)}
.lead small {display:block;margin-top:5px}
.film {position:absolute;left:50%;translate:-50% 0;width:var(--reel);bottom:calc(156 * var(--unit) + var(--lane,0px))}
.transport {display:flex;align-items:center;gap:14px;margin-bottom:2.8cqh;font-size:var(--font-size-create-compact)}
time {color:var(--color-ink-muted);font-variant-numeric:tabular-nums}
.track {height:calc(64 * var(--unit));position:relative;cursor:crosshair;touch-action:none;user-select:none}
.cells,.kept {position:absolute;inset:0;border-radius:var(--radius-8);overflow:hidden;display:flex;gap:1px;pointer-events:none}
.cells canvas {flex:1;min-width:0;height:100%;background:var(--create-panel)}
.kept {border:2px solid var(--color-accent);box-shadow:var(--shadow-edit-cut)}
.track::after {content:'';position:absolute;left:var(--head);top:-8px;bottom:var(--head-end,-3.2cqh);z-index:var(--layer-film-words);width:2px;background:var(--color-ink);pointer-events:none}
.grip {position:absolute;top:0;bottom:0;width:22px;translate:-50% 0;cursor:ew-resize;touch-action:none}
.grip::before {content:'';display:block;width:5px;height:64%;background:var(--color-accent);border-radius:var(--radius-pill);margin:auto}
.cue {position:absolute;bottom:calc(100% + 4 * var(--unit));height:calc(22 * var(--unit));padding-inline:6px;min-width:18px;border-radius:var(--radius-pill);background:var(--create-line);color:var(--color-ink-muted);font-size:var(--font-size-11);text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.cue[aria-pressed=true] {color:var(--color-on-accent);background:var(--color-accent)}
.wave {position:absolute;top:calc(100% + 4 * var(--unit));width:100%;height:calc(28 * var(--unit));display:flex;align-items:center;justify-content:space-around;cursor:pointer}
.wave[data-drag=volume] {cursor:ns-resize;--bar:var(--color-accent)}
.wave i {pointer-events:none;width:1.4px;min-height:1.2px;max-height:calc(100% - 2px);background:var(--bar,var(--color-ink-muted));border-radius:var(--radius-pill)}
.wave [data-outside] {background:var(--color-ink-faint)}
.lane {position:absolute;top:calc(100% + 38 * var(--unit));width:100%;height:calc(34 * var(--unit))}
.piece {position:absolute;height:100%;padding:0 6px;display:flex;align-items:center;justify-content:space-between;cursor:grab;touch-action:none;transform-origin:left;border-radius:var(--radius-8);--bar:var(--create-mint);background:color-mix(in srgb,var(--bar) 12%,transparent)}
.piece[data-live] {--bar:var(--create-rose)}
.piece:active {cursor:grabbing}
.piece i {pointer-events:none;width:1.4px;min-height:1.2px;max-height:calc(100% - 4px);background:var(--bar);border-radius:var(--radius-pill)}
.piece [data-outside] {background:var(--color-ink-faint)}
.piece u {position:absolute;top:0;bottom:0;width:14px;cursor:ew-resize}
.piece u:first-of-type {left:-7px}
.piece u:last-of-type {right:-7px}
.piece u::before {content:'';position:absolute;inset:20% 5px;background:var(--bar);border-radius:var(--radius-pill);opacity:0;transition:opacity var(--duration-fast)}
.piece:is(:hover,:focus-visible) u::before {opacity:1}
footer {position:absolute;inset:auto 1.9cqw 0;height:var(--foot);display:grid;grid-template-columns:1fr auto 1fr;align-items:center}
nav,.history,.output {display:flex;align-items:center}
nav {position:relative;gap:calc(34 * var(--unit));align-self:end;bottom:calc(46 * var(--unit));font-size:var(--font-size-edit-field)}
nav button {position:relative;padding-block:14px;letter-spacing:-.04em}
nav [data-changed=true]::before {content:'·';position:absolute;top:0;left:50%;color:var(--color-accent)}
.history {align-self:end;margin-bottom:calc(25 * var(--unit));gap:12px;flex-wrap:wrap;padding-left:48px;color:var(--color-ink-muted);font-size:var(--font-size-create-compact)}
.output {justify-self:end;align-self:end;margin-bottom:calc(26 * var(--unit));text-align:right;gap:18px;font-size:var(--font-size-create-compact);line-height:1.55}
.go {width:calc(84 * var(--unit));aspect-ratio:1;color:var(--color-on-accent);background:var(--color-accent);border-radius:var(--radius-pill);font-weight:var(--weight-bold);transition:transform var(--duration-fast)}
.go.progress {background:conic-gradient(var(--color-accent) var(--progress),var(--color-ink-muted) 0)}
.go:hover {color:var(--color-on-accent);transform:scale(1.04)}
.alerts {position:absolute;left:50%;translate:-50% 0;top:10px;max-width:52%;z-index:var(--layer-edit-notice);font-size:var(--font-size-create-compact);text-align:center}
.alerts div {padding:9px 14px;background:var(--create-panel);border:1px solid var(--create-line);border-radius:var(--radius-12)}
.alerts button {margin-inline:6px}
:host-context([data-motion=full]) .plate {animation:lamp var(--duration-edit-lamp) ease-in-out infinite}
@keyframes lamp {50%{filter:brightness(1.18)}}
:host-context([data-motion=full]) .space[data-animate] {--move:var(--duration-edit-frame)}
.screen,.clip,.player,.lead,.panel {transition-property:left,right,top,bottom,width,height;transition-duration:var(--move,0ms);transition-timing-function:var(--ease-out)}
:host-context([data-motion=full]) :is(.space,.film) {transition:bottom var(--duration-edit-frame) var(--ease-out)}
:host-context([data-motion=full]) .piece:not([data-live]) {animation:laid var(--duration-edit-frame) var(--ease-motion)}
@keyframes laid {from{opacity:0;scale:.6 1}}
@container (width < 1450px){
  nav {gap:1.35cqw}
  .history {gap:6px;padding-left:38px}
  .output {gap:8px}
}
:host-context([data-motion=full]) :is(.amount,.lens:not([hidden])) {animation:near var(--duration-base) var(--ease-motion)}
@keyframes near {from{opacity:0;scale:.6}}
`;
