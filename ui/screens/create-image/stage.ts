import {createStyles} from '../../parts/create/stage.ts';
import {css} from 'lit';
export const stageStyles=css`
  ${createStyles}
  .stage {position:relative;display:flex;align-items:center;justify-content:center;flex-direction:column;min-height:0;gap:24px;margin:0 min(172px,10vw) 18px;container-type:inline-size}
  .paper-wrap {position:relative;perspective:1400px}
  .paper {--height:min(50vh,540px,calc(56cqw / var(--aspect)));width:calc(var(--height) * var(--aspect));height:var(--height);position:relative;overflow:hidden;border-radius:var(--radius-8);background:var(--create-sheet);box-shadow:var(--shadow-create-sheet);
    --light-1:var(--create-rose);--light-2:var(--create-mint);--light-3:var(--create-iris)}
  /* The light an idea would have, while the pointer is on it. */
  .paper[data-mood="0"] {--light-1:var(--mood-portrait-1);--light-2:var(--mood-portrait-2);--light-3:var(--mood-portrait-3)}
  .paper[data-mood="1"] {--light-1:var(--mood-place-1);--light-2:var(--mood-place-2);--light-3:var(--mood-place-3)}
  .paper[data-mood="2"] {--light-1:var(--mood-still-1);--light-2:var(--mood-still-2);--light-3:var(--mood-still-3)}
  .paper[data-mood="3"] {--light-1:var(--mood-sheet-1);--light-2:var(--mood-sheet-2);--light-3:var(--mood-sheet-3)}
  .paper[data-mood] .lights {opacity:.9}
  .flash {position:absolute;inset:0;background:var(--create-paper);opacity:0;pointer-events:none}
  @keyframes laid {from {opacity:0;transform:translateY(26px) rotate(-3deg) scale(.96)}}
  @container style(--motion:full) {
    .paper {transform:rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg)) rotate(-.6deg);transition:width .8s var(--ease-motion),height .8s var(--ease-motion),transform .6s var(--ease-motion);animation:laid .9s var(--ease-motion) backwards}
  }
  .copy {position:absolute;inset:0;display:grid;place-content:center;gap:8px;text-align:center;padding:0 28px}
  h3,p {margin:0;line-height:1.5}
  h3 {font-size:var(--font-size-create-sheet);font-weight:700;letter-spacing:-.02em}
  p {color:var(--create-muted);font-size:var(--font-size-create-body)}
  .paper footer {position:absolute;left:22px;right:22px;bottom:18px;display:flex;justify-content:space-between;gap:12px;opacity:.5;font-size:var(--font-size-11);font-weight:600;letter-spacing:.09em;white-space:nowrap}
  .paper footer button {overflow:hidden;text-overflow:ellipsis}
  .paper-wrap small {position:absolute;left:calc(100% + 18px);top:50%;transform:translateY(-50%);color:var(--create-muted);font-size:var(--font-size-create-small);font-weight:600;letter-spacing:.12em;white-space:nowrap}
  .ideas button:last-of-type {color:var(--create-paper);border-color:color-mix(in srgb,var(--create-paper) 24%,transparent);background:transparent}
  .ideas button:hover,.materials-line button:hover {color:var(--create-paper);border-color:var(--create-muted)}
  .actions,.materials-line {display:flex;align-items:center;gap:4px}
  .actions {min-height:40px;padding:0 8px 0 18px}
  .materials-line {flex:1;min-width:0;gap:18px;margin-right:26px;overflow:auto;scrollbar-width:none}
  .materials-line button {height:26px;white-space:nowrap;font-size:var(--font-size-13);color:color-mix(in srgb,var(--create-muted) 68%,transparent)}
  .materials-line button[aria-pressed=true] {color:var(--color-accent)}
  .materials-line .shuffle {margin-left:auto}
  .run:disabled {background:color-mix(in srgb,var(--create-paper) 9%,transparent);color:color-mix(in srgb,var(--create-paper) 38%,transparent);opacity:1}
  .notice {padding:0 10px 12px;font-size:var(--font-size-12);line-height:1.51;text-align:right;color:var(--create-dim)}
  [role=alert] {color:var(--create-warning)}
  .history {position:absolute;top:70px;bottom:10px;left:calc(var(--work-inset) - min(172px,10vw));display:flex;flex-direction:column;gap:2px;width:min(11cqw,104px);overflow:auto;scrollbar-width:thin}
  .wash {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(78px);opacity:.28;pointer-events:none}
  .result-frame {max-width:86%;max-height:calc(100% - 100px)}
  .tiles img {width:100%;aspect-ratio:1;object-fit:cover;border-radius:var(--radius-8)}
  .proposals {position:absolute;bottom:calc(100% + 10px);left:0;display:flex;gap:8px;padding:8px;border-radius:var(--radius-12);background:var(--create-panel);max-width:100%;overflow:auto}
  .photo-view {display:grid;align-items:center;gap:24px;grid-template-columns:1fr 1fr;max-height:88%;max-width:1100px;overflow:auto}
  .photo-view img {width:100%;max-height:65vh;object-fit:contain}
  .photo-view input {display:block;margin:8px 0}
  .photo-view button,.proposals button {padding:8px 12px;margin:3px;border:1px solid var(--create-line);border-radius:var(--radius-12)}
  .photo-view [aria-pressed=true] {color:var(--color-accent)}
  .result-actions .remix {color:var(--color-accent)}
  /* Reminique puts its own button in here (src/reminique-picture-evaluation.js). */
  .review {position:absolute;bottom:calc(100% + 8px);white-space:nowrap}
  .review button {padding:4px 10px;border-radius:var(--radius-16);font-size:var(--font-size-12);color:var(--syn-color-c0fff0);background:linear-gradient(112deg,var(--syn-color-41cbb927),var(--syn-color-9585fb23));border:1px solid var(--syn-color-7ce0d442)}
  .review button:hover:enabled {border-color:var(--syn-color-c0fff0)}
  .review button:disabled {color:var(--create-muted);cursor:progress}
  .result {max-height:100%;max-width:100%;object-fit:contain}
  .large {background:var(--create-panel);color:var(--create-paper);border:1px solid var(--create-line);padding:18px;border-radius:var(--radius-12)}
  .large::backdrop {background:color-mix(in srgb,var(--color-on-accent) 68%,transparent)}
  .large img {max-width:90vw;max-height:86vh;cursor:zoom-out}
  .material-groups {display:flex;gap:12px;overflow:auto;white-space:nowrap;padding-block:10px}
  .material-groups [aria-pressed=true],.tiles [aria-pressed=true] {color:var(--color-accent)}
  .tiles svg,.bands {display:flex;width:100%;aspect-ratio:200/128;margin-bottom:8px;border-radius:var(--radius-8);overflow:hidden}
  .bands i {flex:1}
  .tiles {display:flex;gap:8px;overflow-x:auto;padding-bottom:12px;scrollbar-width:thin;scroll-snap-type:x proximity}
  .tiles img {height:70px}
  .materials header {gap:12px;font-size:var(--font-size-13)}
  .materials header input {min-width:0;flex:1}
  .materials header button {white-space:nowrap}
  .tiles button {flex:0 0 112px;scroll-snap-align:start;font-size:var(--font-size-12);padding:6px;border:1px solid var(--create-line);border-radius:var(--radius-12)}
  .tiles button:hover {border-color:var(--color-accent)}
  @container (max-width:800px) {
    .actions {flex-wrap:wrap;justify-content:flex-end}
    .materials-line {flex-basis:100%;margin:0;gap:12px}
    .copy {padding:0 12px}
    h3 {font-size:var(--font-size-20)}
  }
`;
