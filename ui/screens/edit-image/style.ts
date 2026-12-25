import {css} from 'lit';
export const style=css`
:host {container-type:size}
main {display:block;background:var(--color-on-accent)}
.ambient {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(90px);opacity:.21;pointer-events:none}
.stage {position:absolute;inset:14px 60px calc(var(--box) + 18px);overflow:hidden;touch-action:none}
main {--box:196px}
.native,.FIE_root,.FIE_main-container,.FIE_editor-content,.FIE_canvas-container,.FIE_canvas-node {width:100%;height:100%;overflow:hidden;display:block}
.FIE_tabs,.FIE_tabs-drawer,.FIE_topbar,.FIE_tools-bar,.FIE_watermark {display:none}
.konvajs-content {position:relative;outline:0}
.stage[data-tool=tune] {cursor:ew-resize}
.stage[data-tool=filter] {cursor:pointer}
.stage[data-tool=filter]:has(.bands[data-open]) {cursor:ew-resize}
.stage[data-pan] {cursor:grab}
.through,.bands {position:absolute;pointer-events:none}
.bands {container-type:size}
.bands canvas {position:absolute;inset:0;width:100%;height:100%}
.bands::after {content:'';position:absolute;inset:auto 0 0;height:min(110px,24%);background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 62%,transparent))}
.bands span {position:absolute;bottom:18px;translate:-50% 0;z-index:var(--layer-edit-print);white-space:nowrap;font-size:var(--font-size-14);font-weight:680;text-shadow:var(--shadow-fix-tag)}
.bands span[data-on] {font-size:var(--font-size-create-ask)}
.bands span[data-mine] {color:var(--create-word)}
/* Narrow strips have no room for names side by side: they stand upright. */
@container (max-width:340px) {.bands span:not([data-on]) {writing-mode:vertical-rl}}
.bands[data-open] span:not([data-on]) {opacity:0}
.bands[data-open]>canvas,.bands:has(~.big[data-on]) span {opacity:0}
.cover {position:absolute;inset:0;pointer-events:none}
.note {position:absolute;translate:-50% -30px;pointer-events:none;font-size:var(--font-size-create-add);font-weight:600;text-shadow:var(--shadow-fix-tag);font-variant-numeric:tabular-nums}
.big {position:absolute;left:50%;bottom:44px;translate:-50% 0;z-index:var(--layer-edit-modes);pointer-events:none;white-space:nowrap;font-size:var(--font-size-edit-word);font-weight:200;line-height:1;letter-spacing:-.04em;text-shadow:var(--shadow-fix-tag);font-variant-numeric:tabular-nums;opacity:0;transition:opacity .35s}
.big[data-on] {opacity:1}
fieldset {position:absolute;inset:auto 0 0}
.dock {--box-light:var(--create-word)}
.row {display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0 24px;min-height:62px;padding:8px 28px 0;font-size:var(--font-size-create-add);font-weight:600;letter-spacing:-.015em;color:var(--create-muted)}
.row :is(button,.drag) {position:relative;height:38px;white-space:nowrap;transition:color .2s,font-size .35s var(--ease-motion)}
.row :is(button,.drag):hover {color:var(--create-paper)}
.row [aria-pressed=true] {color:var(--create-word)}
.row u {margin-left:6px;text-decoration:none;font-weight:500;color:var(--create-dim);font-variant-numeric:tabular-nums}
.row [aria-pressed=true] u {color:inherit}
.row .gap {width:1px;height:18px;background:var(--create-line)}
.row .fine {color:var(--create-dim);font-weight:500}
.tone[aria-pressed=true] {font-size:var(--font-size-create-choice)}
/* How far a value is from the middle, as a line under its word. */
.tone::after {content:'';position:absolute;bottom:0;height:2px;border-radius:var(--radius-pill);background:var(--create-word);left:min(50%,calc(50% + var(--v)*.5%));width:calc(max(var(--v),-1*var(--v))*.5%)}
.drag {display:inline-flex;align-items:center;cursor:ew-resize;touch-action:none;user-select:none}
.drag b {margin-left:8px;font-weight:600;color:var(--create-word);font-variant-numeric:tabular-nums}
.size {display:flex;align-items:center;gap:7px}
.size input {height:32px;padding:0 8px;border:none;background:color-mix(in srgb,var(--create-paper) 8%,transparent)}
.size input[type=number] {width:74px;font-variant-numeric:tabular-nums}
.size input[type=color] {width:40px;padding:4px}
.mark {display:grid;place-items:center;padding:4px 6px}
.mark img {height:26px;max-width:110px;object-fit:contain;opacity:.6;transition:opacity .2s}
.mark[data-kind=shape] img {filter:brightness(0) invert(1)}
.mark:is(:hover,[aria-pressed=true]) img {opacity:1}
.mark[aria-pressed=true]::after {content:'';position:absolute;inset:auto 8px 0;height:2px;border-radius:var(--radius-pill);background:var(--create-word)}
.dock .ask {padding:4px 16px 14px 28px;color:inherit}
.kinds {flex:1;display:flex;align-items:center;gap:26px;height:48px;font-size:var(--font-size-create-choice);font-weight:600;letter-spacing:-.02em;color:var(--create-dim)}
.kinds button {white-space:nowrap;transition:color .25s,font-size .4s var(--ease-motion)}
.kinds button:hover {color:var(--create-paper)}
.kinds [aria-current] {color:var(--create-paper);font-size:var(--font-size-create-ask);font-weight:700}
.how .hold {touch-action:none}
.how [aria-pressed=true],.how .kept {color:var(--create-word)}
.message {position:absolute;top:18px;left:50%;translate:-50% 0;z-index:var(--layer-edit-notice);background:var(--create-panel);border-radius:var(--radius-pill);padding:9px 18px;font-size:var(--font-size-create-body);box-shadow:var(--shadow-create-float)}
.message[data-error] {color:var(--create-warning)}
.message button {margin-inline-start:10px;color:var(--create-muted)}
awiw-question {position:absolute;inset:72px auto auto 50%;width:min(560px,90%);translate:-50% 0;z-index:var(--layer-edit-notice)}
.landing {position:absolute;inset:0;display:flex;justify-content:center;perspective:1000px}
.plate {overflow:hidden;position:absolute;top:42%;translate:0 -50%;width:min(340px,64cqw,50cqh);aspect-ratio:1;display:grid;place-content:center;text-align:center;border-radius:var(--radius-8);background:var(--edit-plate);transform:rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg));box-shadow:var(--edit-light)}
.plate strong {font-size:var(--font-size-edit-intro);letter-spacing:-.05em;font-weight:var(--weight-bold)}
.plate small {word-break:keep-all;padding-inline:12px;margin-top:8px;color:var(--color-ink-muted);font-size:var(--font-size-create-compact)}
.pick {display:flex;gap:10px;position:absolute;top:calc(42% + min(170px,32cqw,25cqh) + clamp(30px,5.4cqh,58px))}
.pick button {height:38px;padding:0 18px;border-radius:var(--radius-pill);background:var(--create-line);font-size:var(--font-size-create-body)}
.pick button:hover {color:var(--create-word)}
.recent {position:absolute;inset:0;pointer-events:none}
.recent button {position:absolute;left:50%;top:42%;width:min(11cqw,150px);pointer-events:auto;translate:-50% -50%;transform:translate(var(--x),var(--y)) rotate(var(--r));transition:scale var(--duration-fast);padding:6px 6px 20px;background:var(--edit-print);box-shadow:var(--shadow-create-dock)}
.recent img {width:100%;display:block;aspect-ratio:var(--ratio);max-height:21cqh;object-fit:cover}
.recent button:hover {scale:1.09;z-index:var(--layer-edit-print)}
dialog {background:var(--create-panel);color:var(--create-paper);width:min(460px,85vw);max-height:80vh;border:none;border-radius:var(--radius-create-box);padding:0;box-shadow:var(--shadow-create-sheet);scrollbar-width:thin}
dialog::backdrop {background:color-mix(in srgb,var(--color-on-accent) 65%,transparent)}
.panel {padding:22px 26px;color:var(--create-muted);font-size:var(--font-size-create-body)}
.panel h3 {margin:0 0 6px;font-size:var(--font-size-18);color:var(--create-paper)}
.panel label {display:grid;gap:6px;margin-block:10px}
.panel h3~h3 {margin-top:26px}
.panel label:has([type=checkbox]) {display:flex;align-items:center}
.panel .line button {transition:color .2s}
.panel .line button:hover {color:var(--create-paper)}
.panel .do {height:40px;padding:0 20px;border-radius:var(--radius-pill);background:var(--create-word);color:var(--color-on-accent);font-weight:650}
.panel .line label {display:flex;align-items:center;gap:8px;margin:0}
.panel form[method] {position:absolute;top:22px;right:26px}
.panel img {max-width:100%;max-height:144px;object-fit:contain}
.line {display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0}
.line button {padding-block:5px}
.line [aria-pressed=true],.panel output {color:var(--create-word)}
@keyframes arrive {from{opacity:0;transform:translate(var(--x),calc(var(--y) - 40px)) rotate(calc(var(--r) * 2)) scale(1.1)}}
@keyframes appear {from {opacity:0}}
@keyframes develop {from {opacity:0;filter:blur(18px) brightness(1.3)}}
@container style(--motion:full){
  .native,.ambient {animation:develop 1s var(--ease-motion)}
  .ambient {animation-name:appear}
  .recent button {animation:arrive .8s var(--ease-motion) var(--delay) backwards}
  .bands canvas {transition:clip-path .55s var(--ease-motion),opacity .3s .5s}
  .bands:not([data-open]) canvas {transition:clip-path .55s var(--ease-motion)}
  .bands span {transition:left .55s var(--ease-motion),opacity .3s,font-size .3s}
  .through,.bands {animation:appear .35s}
  .row>* {animation:rise .45s var(--ease-motion) backwards;animation-delay:calc(sibling-index() * 24ms)}
}
@container (max-width:1180px){
  .row {gap:0 16px;font-size:var(--font-size-14)}
}
`;
