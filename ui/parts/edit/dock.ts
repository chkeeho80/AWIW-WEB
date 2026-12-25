import {css} from 'lit';

// The box under an edited picture or video (on top of ui/parts/create/composer-box.ts): the words of the tool in hand, the
// names of the tools, and the window the signatures are kept in.
export const dockStyles=css`
  .dock {--box-light:var(--create-word)}
  .row {display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0 24px;min-height:62px;margin:0;border:none;padding:8px 28px 0;font-size:var(--font-size-create-add);font-weight:600;letter-spacing:-.015em;color:var(--create-muted)}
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
  .size input[type=color] {width:40px;padding:4px}
  .mark {display:grid;place-items:center;padding:4px 6px}
  .mark img {height:26px;max-width:110px;object-fit:contain;opacity:.6;transition:opacity .2s}
  .mark[data-kind=shape] img {filter:brightness(0) invert(1)}
  .mark:is(:hover,[aria-pressed=true]) img {opacity:1}
  .mark[aria-pressed=true]::after {content:'';position:absolute;inset:auto 8px 0;height:2px;border-radius:var(--radius-pill);background:var(--create-word)}
  .dock .ask {padding:4px 16px 14px 28px;color:inherit}
  .kinds {flex:1;display:flex;align-items:center;gap:26px;height:48px;font-size:var(--font-size-create-choice);font-weight:600;letter-spacing:-.02em;color:var(--create-dim)}
  .kinds button {position:relative;white-space:nowrap;transition:color .25s,font-size .4s var(--ease-motion)}
  .kinds button:hover {color:var(--create-paper)}
  .kinds [aria-current] {color:var(--create-paper);font-size:var(--font-size-create-ask);font-weight:700}
  .how .hold {touch-action:none}
  .how [aria-pressed=true],.how .kept {color:var(--create-word)}
  .message {position:absolute;top:18px;left:50%;translate:-50% 0;z-index:var(--layer-edit-notice);background:var(--create-panel);border-radius:var(--radius-pill);padding:9px 18px;font-size:var(--font-size-create-body);box-shadow:var(--shadow-create-float)}
  .message[data-error] {color:var(--create-warning)}
  .message button {margin-inline-start:10px;color:var(--create-muted)}
  .message button:hover {color:var(--create-paper)}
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
  .panel .line {display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0}
  .panel .line button {padding-block:5px}
  .panel .line [aria-pressed=true] {color:var(--create-word)}
  @container style(--motion:full){
    .row>* {animation:rise .45s var(--ease-motion) backwards;animation-delay:calc(sibling-index() * 24ms)}
  }
  @container (max-width:1180px){
    .row {gap:0 16px;font-size:var(--font-size-14)}
  }
`;
