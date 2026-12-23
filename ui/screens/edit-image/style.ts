import {css} from 'lit';
export const style=css`
:host {width:100%;height:100%;min-height:0;flex:1;color:var(--create-paper);container-type:size}
main {height:100%;position:relative;isolation:isolate;overflow:hidden;background:var(--color-on-accent);--left:28px;--side:330px;--top:70px;--foot:124px}
.modes {position:absolute;top:16px;left:calc(50% + 24px);translate:-50% 0;z-index:var(--layer-edit-modes);display:flex;padding:3px;border-radius:var(--radius-12);border:1px solid var(--create-line);background:var(--create-surface);box-shadow:var(--shadow-create-float)}
.modes button,.pick button {padding:0 15px;height:32px;font-size:var(--font-size-create-compact);border-radius:var(--radius-8);font-weight:var(--weight-medium);color:var(--create-muted)}
.modes button[aria-pressed=true],.pick button {color:var(--create-paper);background:var(--create-line)}
.landing {position:absolute;inset:0;display:flex;justify-content:center;perspective:1000px}
.plate {overflow:hidden;position:absolute;top:42%;translate:0 -50%;width:min(340px,64cqw,50cqh);aspect-ratio:1;display:grid;place-content:center;text-align:center;border-radius:var(--radius-8);background:var(--edit-plate);border:1px solid var(--color-ink-faint);box-shadow:var(--edit-light);transition:transform var(--duration-fast);transform:rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg))}
.plate strong {font-size:var(--font-size-edit-intro);letter-spacing:-.05em;font-weight:var(--weight-bold)}
.plate small {word-break:keep-all;padding-inline:12px;margin-top:8px;color:var(--color-ink-muted);font-size:var(--font-size-create-compact)}
.pick,.line,.review,.commands,.tools {display:flex;gap:10px;align-items:center}
.pick {position:absolute;top:calc(42% + min(170px,32cqw,25cqh) + clamp(30px,5.4cqh,58px))}
.pick button {border-radius:var(--radius-pill);height:36px}
:where(.pick,.modes,.line,.review,.commands,.panel) button:not(.primary):hover {color:var(--color-accent)}
.recent {position:absolute;inset:0;pointer-events:none}
.recent button {position:absolute;left:50%;top:42%;width:min(11cqw,150px);pointer-events:auto;translate:-50% -50%;transform:translate(var(--x),var(--y)) rotate(var(--r));transition:scale var(--duration-fast);padding:6px 6px 20px;background:var(--edit-print);border-radius:var(--radius-4);box-shadow:var(--shadow-create-dock);animation:arrive .8s cubic-bezier(.2,.8,.2,1) var(--delay) both}
.recent img {width:100%;display:block;aspect-ratio:var(--ratio);max-height:21cqh;object-fit:cover}
.recent button:hover {scale:1.09;z-index:var(--layer-edit-print)}
@keyframes arrive {from{opacity:0;transform:translate(var(--x),calc(var(--y) - 40px)) rotate(calc(var(--r) * 2)) scale(1.1)}}
.ambient {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(90px);opacity:.21;pointer-events:none}
.studio {position:absolute;inset:var(--top) var(--left) var(--foot);margin-inline:auto;max-width:calc((100cqh - var(--top) - var(--foot))*var(--shape) + var(--side));display:grid;grid-template-columns:minmax(0,1fr) var(--side)}
.stage {position:relative;overflow:hidden;min-height:0;min-width:0;touch-action:none}
.native,.FIE_root,.FIE_main-container,.FIE_editor-content,.FIE_canvas-container,.FIE_canvas-node {width:100%;height:100%;overflow:hidden;display:block}
.FIE_tabs,.FIE_tabs-drawer,.FIE_topbar,.FIE_tools-bar,.FIE_watermark {display:none}
.native[data-pan] .konvajs-content {cursor:grab}
.native[data-pan]:active .konvajs-content {cursor:grabbing}
.konvajs-content {position:relative;outline:0}
.cover,.ai-board {position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.cover {pointer-events:none}
.cover :is(canvas,img) {width:100%;height:100%;object-fit:contain}
awiw-question {position:absolute;inset:72px auto auto 50%;width:min(560px,90%);translate:-50% 0;z-index:var(--layer-edit-notice)}
.split {clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.divider {position:absolute;inset-block:0;left:var(--split);width:3px;background:var(--create-paper);cursor:ew-resize}
.divider:before {content:'↔';position:absolute;top:50%;left:50%;translate:-50% -50%;background:var(--create-paper);color:var(--color-on-accent);padding:9px;border-radius:var(--radius-pill)}
.ai-board {display:grid;place-items:center;container-type:size}
.sheet {position:relative;overflow:hidden;width:min(100cqw,100cqh*var(--shape));aspect-ratio:var(--shape);pointer-events:none}
.sheet[data-working]:after {content:'';position:absolute;inset:0;background:var(--edit-sheen) 150% 0/300% 100%;animation:sweep var(--duration-breath) linear infinite}
@keyframes sweep {to{background-position:-50% 0}}
.region,.around {position:absolute}
.region {inset:0;background:color-mix(in srgb,var(--color-progress) 45%,transparent);mask-size:100% 100%;mask-mode:luminance}
.around {border:1px dashed var(--color-progress)}
.point {position:absolute;translate:-50% -50%;display:grid;place-items:center;width:20px;aspect-ratio:1;border-radius:var(--radius-pill);background:var(--create-paper);color:var(--color-on-accent);font-weight:var(--weight-bold);font-size:var(--font-size-14);line-height:1}
.ai-board img,.ai-board canvas {position:absolute;width:100%;height:100%;object-fit:contain}
.ai-board canvas {cursor:crosshair}
.brush {position:absolute;aspect-ratio:1;border:1px solid var(--create-paper);border-radius:var(--radius-pill);box-shadow:var(--edit-brush-ring);translate:-50% -50%;pointer-events:none}
.ai-board:has(canvas[hidden]) .brush{display:none}
.studio[data-panel=ai] {--foot:clamp(138px,17cqh,192px)}
.panel[data-ai] {display:flex;flex-direction:column;gap:8px;padding-left:28px}
.mask-tools {min-height:0;overflow:auto;padding-left:18px;scrollbar-width:thin}
.mask-tools .review,.structure {margin-top:14px}
.mask-tools .line {margin:4px 0;gap:4px 12px}
.mask-tools .line button {padding-block:2px}
.sliders {--label-gap:0px;margin-top:12px}
.sliders label {grid-template-columns:auto minmax(28px,1fr) 25px;align-items:center}
.sliders label:has(:disabled) {opacity:.45;filter:grayscale(1)}
.sliders output {grid-column:3;grid-row:1}
.sliders input {grid-area:1/2}
.structure [data-setup] {opacity:.45}
.prints {margin-top:auto;flex:none;padding-left:18px}
.prints [data-save] {margin-left:14px}
.verdict {display:grid;justify-items:start;gap:6px}
.verdict [data-accept] {font-size:var(--font-size-15);font-weight:var(--weight-bold);color:var(--color-accent)}
.verdict .line {margin:0;gap:4px 14px}
.verdict a {color:inherit;text-decoration:none}
.verdict a:hover {color:var(--color-accent)}
.versions {display:flex;gap:10px;overflow:auto;padding:9px 4px;scrollbar-width:thin}
.versions button {padding:5px 5px 14px;background:var(--color-paper);transform:rotate(3deg);flex:none;box-shadow:var(--shadow-create-dock)}
.versions button[aria-pressed=true] {box-shadow:var(--shadow-ring-accent)}
.versions img {display:block;width:min(65px,8cqh);aspect-ratio:1;object-fit:cover}
.ai-foot {position:absolute;inset:auto 32px 24px 32px;color:var(--create-muted);font-size:var(--font-size-create-compact)}
.editor-ask {margin-inline:auto;width:min(64cqw,max(1000px,74cqh));position:relative;right:6%}
.sentence,.edit-line {display:flex;align-items:center;gap:14px}
.sentence {align-items:flex-end;font-size:var(--font-size-edit-ask)}
.sentence > :not(textarea) {white-space:nowrap;padding-block:5px 6px}
.sentence [aria-pressed=true] {color:var(--create-paper);border-bottom:2px solid var(--color-accent);font-weight:var(--weight-bold)}
.instruction {flex:1;min-width:0;font:inherit;line-height:1.4;letter-spacing:-.02em;color:var(--create-paper);background:transparent;border:0;padding:5px 0 6px;border-bottom:1px solid var(--create-line);resize:none;field-sizing:content;max-height:5.2em;scrollbar-width:none;transition:border-color var(--duration-base)}
.instruction::placeholder {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.instruction:focus {border-color:var(--color-accent);outline:0}
.reference {display:inline-flex;align-items:center;gap:7px}
.reference img {width:22px;aspect-ratio:1;object-fit:cover;border-radius:var(--radius-4)}
.edit-line {margin-top:12px;flex-wrap:wrap;gap:6px 12px}
.edit-line select {margin-left:auto;field-sizing:content;max-width:142px;cursor:pointer}
.edit-line label {white-space:nowrap}
.edit-line :is(select,input) {border:0;font:inherit;color:var(--create-paper);background:transparent;padding:3px 0}
.edit-line option {background:var(--create-panel)}
.edit-line input {width:4em;margin-left:4px}
.edit-line [name=seed] {width:6em}
.edit-line button:hover,.edit-line [aria-pressed=true] {color:var(--color-accent)}
.edit-run {position:absolute;right:0;bottom:0;max-width:22cqw;text-align:right;display:grid;gap:10px;justify-items:end}
.edit-run [data-use-reference],.running button {padding:6px 14px;border-radius:var(--radius-pill);background:var(--create-line);color:var(--create-paper);font-size:var(--font-size-12)}
.running {position:absolute;right:32px;bottom:24px;width:min(22cqw,320px);display:grid;justify-items:end;gap:6px;font-size:var(--font-size-create-compact)}
.running :is(awiw-progress,p) {width:100%;margin:0}
.edit-run small {color:var(--create-paper);font-size:var(--font-size-12)}
dialog.panel {width:min(450px,85cqw)}
.diagram {display:flex;justify-content:space-around;text-align:center;gap:8px;font-size:var(--font-size-11)}
.extent {display:grid;place-items:center;width:84px;aspect-ratio:1;margin:6px auto}
.extent span {background:var(--create-line);border:1px dashed var(--create-muted);border-radius:var(--radius-4)}
.diagram :last-child .extent span {border:1px solid var(--color-accent);background:color-mix(in srgb,var(--color-accent) 15%,transparent)}
.saved {position:absolute;bottom:calc(100% + 8px);display:flex;align-items:center;gap:10px;padding:8px;background:var(--create-panel);border-radius:var(--radius-12);color:var(--create-paper)}
.saved img {width:44px;height:36px;object-fit:contain}
.message progress {display:block;accent-color:var(--color-accent)}
.panel {min-height:0;overflow:auto;padding:5px 54px 20px 46px;color:var(--create-muted);font-size:var(--font-size-create-compact);scrollbar-width:thin}
.panel h3 {font-size:var(--font-size-18);margin:8px 0;color:var(--create-paper)}
.panel h4 {margin:18px 0 8px;font-size:var(--font-size-11);letter-spacing:.08em;color:var(--color-ink-subtle)}
.panel label {display:grid;gap:6px;margin-block:var(--label-gap,10px)}
.panel label:has([type=checkbox]) {display:flex;align-items:center}
.panel :is(input,select,textarea),dialog input {width:100%;min-width:0;accent-color:var(--color-accent);color:var(--create-paper);font:inherit}
.panel :is(select,textarea,input:not([type=range],[type=checkbox])),dialog input {padding:8px;background:var(--create-panel);border:1px solid var(--create-line);border-radius:var(--radius-8)}
.panel textarea {resize:vertical;min-height:76px}
.panel input[type=checkbox] {width:auto}
.panel input[type=range] {margin:9px 0;appearance:none;height:2px;background:var(--create-line)}
.panel input[type=range]::-webkit-slider-thumb {appearance:none;width:12px;height:12px;border-radius:var(--radius-pill);background:var(--color-accent);box-shadow:var(--shadow-create-dock)}
.line {flex-wrap:wrap;gap:8px 14px;margin:12px 0}
.line button {padding-block:5px}
.line [aria-pressed=true],.panel output {color:var(--color-accent)}
.tune {font-size:var(--font-size-edit-field);text-align:left;display:block;line-height:1.83;position:relative;transition:color var(--duration-fast)}
.tune[aria-pressed=true] {font-size:var(--font-size-edit-active);color:var(--create-paper);font-weight:var(--weight-bold)}
.tune[aria-pressed=true]:before {content:'';position:absolute;left:-14px;top:48%;width:6px;height:6px;border-radius:var(--radius-pill);background:var(--color-accent);box-shadow:var(--shadow-glow-accent)}
.tune output {font-size:var(--font-size-create-compact);margin-left:9px}
.panel img {max-width:100%;max-height:144px;object-fit:contain}
footer {position:absolute;inset:auto 30px 24px 90px;display:grid;grid-template-columns:minmax(245px,1fr) minmax(420px,1.65fr) minmax(310px,1.72fr);align-items:center;gap:12px;color:var(--create-muted);font-size:var(--font-size-12)}
.review,.commands {flex-wrap:wrap;gap:10px 16px}
.review {max-width:245px}
.commands {justify-content:flex-end;text-align:right}
.tools {justify-content:center;gap:clamp(15px,1.55cqw,32px);font-size:var(--font-size-16)}
.tools button {position:relative;white-space:nowrap;padding-block:10px;transition:color var(--duration-fast)}
.tools button:hover,.tools [aria-pressed=true],.review [aria-pressed=true],.commands [aria-pressed=true]{color:var(--create-paper);font-weight:var(--weight-bold)}
.hint,.message {position:absolute;bottom:88px;left:calc((100% - var(--side) + var(--left)) / 2);transform:translateX(-50%);font-size:var(--font-size-12);color:var(--color-ink-muted);max-width:62%;text-align:center}
 .landing .hint{left:50%}
.message {bottom:auto;top:61px;z-index:var(--layer-edit-notice);background:var(--create-panel);border-radius:var(--radius-8);padding:6px 14px;color:var(--create-paper);box-shadow:var(--shadow-create-float)}
.message button {margin-inline-start:10px;color:var(--color-accent)}
dialog {background:var(--create-panel);color:var(--create-paper);max-width:min(520px,85vw);max-height:80vh;border:1px solid var(--create-line);border-radius:var(--radius-16);padding:24px}
dialog::backdrop {background:color-mix(in srgb,var(--color-on-accent) 65%,transparent)}
fieldset {margin:0;padding:0;border:0;min-width:0}
[data-histogram] {width:100%;color:var(--create-muted)}
.recent-note {position:absolute;top:calc(42% + min(170px,32cqw,25cqh) + clamp(30px,5.4cqh,58px) + 53px);font-size:var(--font-size-12);color:var(--create-muted)}
.guides span,.size-note {position:absolute;left:50%;translate:-50% -50%;padding:8px 12px;background:var(--create-panel);color:var(--create-paper);border-radius:var(--radius-8);pointer-events:none;white-space:nowrap;font-size:var(--font-size-12)}
.meter {position:absolute;top:50%;left:50%;translate:-50% -50%;text-align:center;pointer-events:none;color:var(--create-paper);font-size:var(--font-size-14);letter-spacing:.2em;text-shadow:var(--shadow-create-dock)}
.meter strong{display:block;font-size:var(--font-size-edit-meter);font-weight:var(--weight-edit-meter);line-height:1.05;letter-spacing:-.05em}
.meter i{display:block;position:relative;width:240px;height:2px;margin-top:14px;background:var(--create-line)}
.meter i:after{content:'';position:absolute;top:-3px;left:var(--progress);width:2px;height:8px;background:var(--create-paper)}
.guides span,.size-note {top:28px}
.guides {position:absolute;pointer-events:none;border:1px solid var(--create-paper);background:linear-gradient(to right,transparent calc(100% - 1px),var(--create-line) 0) 0 0/33.333% 100%,linear-gradient(to bottom,transparent calc(100% - 1px),var(--create-line) 0) 0 0/100% 33.333%}
.guides[data-ellipse]{clip-path:ellipse()}
.panel details {margin:14px 0}
.panel summary {cursor:pointer;color:var(--create-paper)}
.filters {display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.filters canvas,.ramps canvas{display:block;width:100%;border-radius:var(--radius-4)}
.filters canvas{height:82px;object-fit:contain;margin-bottom:5px}
.ramps button{width:100%}
.guidance p {line-height:1.55;word-break:keep-all}
.guidance button {color:var(--color-accent)}
.guidance small {display:block;margin-top:5px}
.filters button{min-width:0;padding:4px}
.filters button[aria-pressed=true]{box-shadow:var(--shadow-ring-accent)}
@container (max-height:800px){main{--side:290px;--foot:108px;--top:58px}.studio[data-panel=ai]{--side:300px}}

.plate:before{content:"";position:absolute;inset:-60%;background:var(--edit-sheen);animation:sheen 6s ease-in-out infinite}
@keyframes sheen{0%,20%{translate:-50% 0}80%,100%{translate:50% 0}}

@container (max-width:1360px){
 .panel{padding-right:35px}
 .tools {font-size:var(--font-size-14);gap:16px}
 footer {left:28px;right:18px;gap:5px;grid-template-columns:minmax(215px,1fr) minmax(356px,1.65fr) minmax(300px,1.9fr)}
 .hint{bottom:82px}
}
@container (max-width:970px){
 .studio{grid-template-columns:minmax(0,1fr) 200px}
 .panel{padding-inline:12px}
 footer{grid-template-columns:1fr 1fr;bottom:10px}
 .saved {right:0;bottom:calc(100% + 10px)}
 .tools{grid-area:1 / 1 / 2 / 3}
 .hint,.recent,.recent-note{display:none}
 .studio{bottom:152px}
 .studio[data-panel=ai]{bottom:236px}
 .editor-ask{width:100%;right:0}
 .ai-foot{inset-inline:14px;bottom:10px}
 .studio[data-running] + .ai-foot{padding-bottom:78px}
 .running{right:14px;bottom:10px;width:min(320px,60cqw)}
 .edit-run{position:static;display:flex;justify-content:flex-end;max-width:none;margin-top:8px}
 .sentence{gap:8px;font-size:var(--font-size-14)}
 .edit-line{gap:6px}
 .modes{top:58px}
 .landing,.studio{top:110px}
}
@container style(--motion:reduced){.recent button,.plate:before{animation:none}}
/* The picture develops like a print, its words come in beside it, and what is made lands on the pile. */
@keyframes develop {0%{opacity:0;transform:translateY(14px) scale(.96);filter:blur(12px) brightness(1.7) saturate(0)}60%{filter:blur(0) brightness(1.1) saturate(.6)}}
@keyframes breathe {50%{opacity:.35}}
@keyframes beside {from{opacity:0;translate:24px 0}}
@keyframes land {from{opacity:0;scale:1.7;rotate:-8deg}}
@keyframes rise {from{opacity:0;translate:0 12px}}
@container style(--motion:full){
 .native,.ai-board>img {animation:develop 1.2s .25s var(--ease-motion) backwards}
 .ai-board:has([data-working])>img {animation:breathe 1.1s ease-in-out infinite}
 .panel {animation:beside .5s var(--ease-motion)}
 .versions button {animation:land .6s var(--ease-motion)}
 .versions button {transition:transform var(--duration-base) var(--ease-motion)}
 .versions button:hover {transform:rotate(0) translateY(-4px)}
 .saved,.message,.pick {animation:rise .45s var(--ease-motion)}
 .plate {animation:develop .9s var(--ease-motion)}
 .ambient {animation:light 1s ease}
 dialog[open] {animation:beside .45s var(--ease-motion)}
}
@keyframes light {from{opacity:0}}
`;
