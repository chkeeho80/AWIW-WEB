import {css} from 'lit';

// The words that read on after the person's own text in the composer. Each chosen one is turned where it stands
// (word-dial.ts). Image says how the picture looks with it, Video how long, how the camera moves and whether there is sound.
export const sentenceStyles=css`
  .sentence {--dial-from:0%;--dial-tint:var(--create-word);display:flex;flex-wrap:wrap;align-items:center;gap:0 9px;padding:3px 28px 24px;font-size:var(--font-size-create-phrase);letter-spacing:-.015em;color:var(--create-muted)}
  .phrase {display:flex;align-items:center;height:35px;white-space:pre;transition:opacity var(--duration-base)}
  .phrase .dial button {font-weight:620}
  /* The words above and below lie over the lines around them on a piece of the box, and the rest steps back. */
  .phrase .dial [data-away="1"] {padding-inline:.4em;margin-inline:-.4em;border-radius:var(--radius-8);background:var(--create-panel);color:var(--create-muted)}
  .phrase .dial:not(:hover,:has(:focus-visible)) [data-away="1"] {opacity:0;pointer-events:none}
  .phrase .dial:is(:hover,:has(:focus-visible)) {z-index:var(--layer-create-settings)}
  .phrase .dial:is(:hover,:has(:focus-visible)) [data-away="1"] {opacity:1}
  .phrase .dial [data-away="1"]:hover {color:var(--create-paper)}
  .sentence:has(.dial:is(:hover,:has(:focus-visible))) :is(.phrase:not(:has(.dial:is(:hover,:has(:focus-visible)))),.add,.mix),
  .dock:has(.dial:is(:hover,:has(:focus-visible))) .prompt {opacity:.22}
  .add,.mix {height:35px;font-size:var(--font-size-create-add);color:var(--create-muted);transition:color var(--duration-fast),opacity var(--duration-base)}
  .add::before {content:'+';margin-right:7px}
  :is(.add,.mix):hover:enabled {color:var(--create-paper)}
  .mix {padding-inline:6px}
  .mix svg {display:block;width:18px}
  .dock[data-resting] .sentence {display:none}
  @keyframes join {from {opacity:0;translate:-12px 0}}
  @container style(--motion:full){
    .phrase {animation:join .6s var(--ease-motion)}
  }
`;
