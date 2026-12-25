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
.bands canvas {position:absolute;inset:0;width:100%;height:100%}
.bands::after {content:'';position:absolute;inset:auto 0 0;height:min(110px,24%);background:linear-gradient(transparent,color-mix(in srgb,var(--color-on-accent) 62%,transparent))}
.bands span {position:absolute;bottom:18px;translate:-50% 0;z-index:var(--layer-edit-print);white-space:nowrap;font-size:var(--font-size-14);font-weight:680;text-shadow:var(--shadow-fix-tag)}
.bands span[data-on] {font-size:var(--font-size-create-ask)}
.bands span[data-mine] {color:var(--create-word)}
.bands[data-upright] span:not([data-on]) {writing-mode:vertical-rl}
.bands[data-open] span:not([data-on]) {opacity:0}
.bands[data-open]>canvas {opacity:0}
.cover {position:absolute;inset:0;pointer-events:none}
.note {position:absolute;translate:-50% -30px;pointer-events:none;font-size:var(--font-size-create-add);font-weight:600;text-shadow:var(--shadow-fix-tag);font-variant-numeric:tabular-nums}
fieldset {position:absolute;inset:auto 0 0}
.size input[type=number] {width:74px;font-variant-numeric:tabular-nums}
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
}
`;
