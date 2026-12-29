import {css} from 'lit';
export const style=css`
:host {container-type:size}
main {display:block;background:var(--color-on-accent)}
.foot {position:absolute;inset:auto 0 0}
.ambient {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(90px);opacity:.21;pointer-events:none}
.screen,.clip,.player,.over,.shapes,.shapes *,.bars,.words,.lens-frame,.lens {position:absolute;touch-action:none;user-select:none}
.screen {overflow:hidden;border-radius:var(--radius-8);box-shadow:var(--shadow-create-float);cursor:pointer}
.screen[data-tool=color] {cursor:ew-resize}
.screen[data-frame] {cursor:move}
.clip {overflow:hidden}
.player {display:block;max-width:none;object-fit:fill}
.over {left:0;top:0;transform-origin:0 0}
.words {--fill:color-mix(in srgb,var(--color-search-video) var(--back),transparent);background:var(--fill);white-space:pre-wrap;line-height:1.22;paint-order:stroke fill;-webkit-text-stroke-color:var(--color-stage);text-align:center;width:max-content;max-width:100%}
.words img {display:block;width:100%}
.title {box-shadow:0 0 0 var(--padding) var(--fill)}
.caption {cursor:move;min-width:1ch;outline:none;border-radius:var(--radius-8)}
.caption:is([data-look=film],[data-look=light]) {line-height:1.345}
/* A soft dark under the letters, so they are read on a bright picture too; one for the whole caption, or a letter would darken the one before it. */
.caption:is([data-look=film],[data-look=hand],[data-look=light]) {filter:drop-shadow(0 0 .06em color-mix(in srgb,var(--color-stage) 65%,transparent)) drop-shadow(0 0 .14em color-mix(in srgb,var(--color-stage) 55%,transparent))}
.caption[data-look=film] {font-style:italic;font-synthesis:style}
.caption[data-look=hand] {line-height:1.3;text-shadow:0 0 .22em color-mix(in srgb,var(--tint) 85%,transparent),0 0 .4em color-mix(in srgb,var(--tint) 45%,transparent)}
.caption span {display:inline-block}
.caption span span {display:inline}
.caption:focus {cursor:text;user-select:text;outline:1.5px solid var(--create-word);outline-offset:.25em}
.bars {inset:0;border-block-style:solid;pointer-events:none}
.shapes>i {border:1.5px solid var(--create-paper);opacity:.8;pointer-events:none}
.shapes [data-shape=far] {opacity:.3}
.shapes [data-shape=on] {opacity:1;border:2px solid var(--create-word);box-shadow:var(--shadow-edit-outside)}
.cut b {width:16px;height:16px;translate:-50% -50%;border-radius:var(--radius-pill);background:var(--create-paper);box-shadow:var(--shadow-fix-tag)}
.cut b::before {content:'';position:absolute;inset:-10px}
.lens-frame {pointer-events:none}
.lens {width:230px;aspect-ratio:1;translate:-50% -50%;border-radius:var(--radius-pill);overflow:hidden;box-shadow:var(--shadow-create-float);border:1px solid var(--create-paper);background:var(--color-stage)}
.lens canvas {width:100%;display:block}
.lens::before {content:'';position:absolute;inset:0 50% 0 auto;width:1px;background:var(--create-paper)}
.lens :is(span,em) {position:absolute;bottom:13%;padding:2px 8px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--color-stage) 72%,transparent);font-style:normal;font-size:var(--font-size-create-compact)}
.lens span {right:52%}
.lens em {left:52%;color:var(--create-word)}
.film {position:absolute;touch-action:none;--paper:var(--create-paper);--word:var(--create-word);--mint:var(--create-mint);--rose:var(--create-rose);--dark:var(--color-stage);--panel:var(--create-panel);--small:var(--font-size-create-compact);--time:var(--font-size-create-how);--caption:var(--font-size-create-how)}
.play {position:absolute;translate:0 -50%;display:grid;place-items:center;width:44px;height:44px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--create-paper) 9%,transparent);transition:background .2s,color .2s}
.play:hover {background:color-mix(in srgb,var(--create-paper) 17%,transparent);color:var(--create-word)}
.play svg {width:16px;fill:currentColor}
.hint {position:absolute;z-index:var(--layer-edit-notice);translate:-50% -50%;pointer-events:none;white-space:nowrap;padding:5px 12px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--color-stage) 86%,transparent);font-size:var(--font-size-create-body);font-weight:640;opacity:0;transition:opacity .2s}
.hint[data-on] {opacity:1}
.row b {font-weight:600;color:var(--create-word);font-variant-numeric:tabular-nums}
.row button:disabled,.how button:disabled {opacity:.4}
.row [data-near] {color:var(--create-paper)}
.row .part {color:var(--create-word);font-weight:680;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .part[data-kind=added] {color:var(--create-mint)}
.row .part[data-kind=rec] {color:var(--create-rose)}
.row .fine {text-align:center}
.row .break {flex-basis:100%;height:0}
.row .look {margin:0 9px;font-size:var(--font-size-20);font-weight:400}
.row .look[data-look=plain] {font-size:var(--font-size-18)}
.row .look[data-look=film] {font-style:italic;font-synthesis:style}
.row .look[data-look=hand] {font-size:var(--font-size-28)}
.lyrics p {margin:0 0 var(--spacing-24);color:var(--color-ink-muted)}
.lyrics .ear {display:flex;gap:var(--spacing-24);margin-bottom:var(--spacing-16);color:var(--color-ink-muted)}
.lyrics .ear [aria-pressed=true] {color:var(--create-word)}
.lyrics .two {display:grid;grid-template-columns:1fr 1fr;gap:var(--spacing-16)}
.lyrics label span {display:block;margin:0 0 9px 4px;font-weight:650}
.lyrics small {margin-left:8px;font-size:var(--font-size-13);font-weight:500;color:var(--color-ink-muted)}
.lyrics textarea {width:100%;height:min(300px,36dvh);resize:none;padding:16px 20px;border:none;outline:none;border-radius:var(--radius-14);background:color-mix(in srgb,var(--create-paper) 6%,transparent);color:inherit;font:inherit;font-size:var(--font-size-16);line-height:2;scrollbar-width:thin;transition:background .2s}
.lyrics textarea:focus {background:color-mix(in srgb,var(--create-paper) 9%,transparent)}
.lyrics .end {display:flex;align-items:center;justify-content:space-between;gap:var(--spacing-24);margin-top:var(--spacing-24);color:var(--color-ink-muted)}
.lyrics .end [data-error] {color:var(--create-rose)}
.lyrics .go {flex:none;height:46px;padding:0 28px;border-radius:var(--radius-pill);background:var(--color-accent);color:var(--color-on-accent);font-weight:680}
.lyrics .go:disabled {opacity:.5}
.row p {margin:0;flex-basis:100%;text-align:center;font-size:var(--font-size-create-body)}
.row a {color:inherit;text-decoration:none;transition:color .2s}
.row a:hover {color:var(--create-paper)}
.row select {height:32px;max-width:240px;padding:0 8px;border:none;border-radius:var(--radius-8);background:color-mix(in srgb,var(--create-paper) 8%,transparent);color:var(--create-paper);font:inherit}
.row option {background:var(--create-panel)}
.kinds [data-changed=true]::after {content:'';position:absolute;left:50%;top:-2px;translate:-50% 0;width:4px;height:4px;border-radius:var(--radius-pill);background:var(--create-word)}
.run {position:relative;overflow:hidden;font-variant-numeric:tabular-nums}
.run[data-stop]::before {content:'';position:absolute;inset:0;transform-origin:0 50%;scale:var(--progress,0) 1;background:color-mix(in srgb,var(--color-stage) 18%,transparent);transition:scale .5s}
.how .digits {display:flex;align-items:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.how span {display:flex;align-items:center;white-space:nowrap}
.alerts {position:absolute;top:18px;left:50%;translate:-50% 0;z-index:var(--layer-edit-notice);display:grid;justify-items:center;gap:8px;max-width:70%}
.alerts .message {position:static;translate:none}
.confirm {width:min(610px,85vw);max-height:75vh;padding:22px 26px;color:var(--create-paper);background:var(--create-panel);border:1px solid var(--create-line);border-radius:var(--radius-12);box-shadow:var(--shadow-create-float)}
.confirm::backdrop {background:color-mix(in srgb,var(--color-on-accent) 64%,transparent)}
.landing {position:absolute;inset:0}
.landing h1 {position:absolute;inset:22cqh 0 auto;margin:0;text-align:center;font-size:var(--font-size-36);font-weight:680;letter-spacing:-.035em}
.pick {position:absolute;inset:calc(22cqh + 78px) 0 auto;display:flex;justify-content:center;gap:28px;font-size:var(--font-size-create-choice);font-weight:620;color:var(--create-muted)}
.pick button {transition:color .2s}
.pick button:hover {color:var(--create-word)}
.recent {position:absolute;inset:46cqh 0 auto;height:min(330px,36cqh);display:flex;justify-content:center;gap:3px;--focus-gap:-2px}
.recent button {position:relative;flex:1;min-width:0;max-width:640px;overflow:hidden}
.recent button:is(:hover,:focus-visible) {flex:2.1}
.recent img {display:block;width:100%;height:100%;object-fit:cover;opacity:.78}
.recent button:is(:hover,:focus-visible) img {opacity:1;scale:1.04}
.recent small {position:absolute;left:16px;bottom:12px;font-size:var(--font-size-create-body);font-weight:660;text-shadow:var(--shadow-fix-tag);font-variant-numeric:tabular-nums}
@keyframes appear {from {opacity:0}}
@keyframes develop {from {opacity:0;filter:blur(18px) brightness(1.3)}}
@keyframes near {from {opacity:0;scale:.6}}
@keyframes unroll {from {opacity:0;translate:60px 0}}
@container style(--motion:full){
  .screen {animation:develop 1s var(--ease-motion)}
  .ambient,.film,.play {animation:appear 1s var(--ease-motion)}
  .over,.shapes {animation:appear .35s}
  .lens:not([hidden]) {animation:near .25s var(--ease-motion)}
  .recent button {animation:unroll .8s var(--ease-motion) backwards;animation-delay:calc(sibling-index() * 50ms);transition:flex .7s var(--ease-motion)}
  .recent img {transition:opacity .5s,scale .9s var(--ease-motion)}
}
`;
