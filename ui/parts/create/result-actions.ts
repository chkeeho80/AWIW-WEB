import {css} from 'lit';

// What can be done with the result on the stage: a column of round buttons at its right side, and the sheet that says
// how it was made. The frame is as large as the picture or video in it, so the column stays beside it.
export const resultActionStyles=css`
  .result-frame {position:relative;display:grid;place-items:center;min-height:0;grid-template-rows:minmax(0,1fr)}
  .result-actions {position:absolute;left:calc(100% + 12px);top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px;max-height:min(65vh,520px);overflow:auto;scrollbar-width:thin}
  .result-actions>:is(button,a) {width:34px;height:34px;flex:none;display:grid;place-items:center;border-radius:var(--radius-pill);color:var(--create-paper);background:var(--create-surface)}
  .result-actions>:is(button,a):hover {color:var(--color-accent);background:var(--create-line)}
  .run-info {background:var(--create-panel);color:var(--create-paper);border:1px solid var(--create-line);padding:18px;border-radius:var(--radius-12);width:min(640px,88vw);max-height:78vh;overflow-wrap:anywhere}
  .run-info::backdrop {background:color-mix(in srgb,var(--color-on-accent) 68%,transparent)}
  .run-info p {white-space:pre-line}
  .run-info button {float:right;margin-left:12px}
`;
