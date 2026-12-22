import {css} from 'lit';

// Shared settings-dial.js owns the pointer, typing, cancellation and snap behavior.
export const dialStyles=css`
  .sd-dial {position:relative;display:grid;justify-items:center;min-width:108px;touch-action:none;cursor:ew-resize;user-select:none}
  .sd-dial-label {color:var(--create-muted);font-size:var(--font-size-11);margin:5px 0}
  .sd-dial-value {font-size:var(--font-size-36);font-weight:620;line-height:1;font-variant-numeric:tabular-nums}
  .sd-dial-value em {font-style:normal;font-size:var(--font-size-14);color:var(--create-muted);margin-left:4px}
  .sd-dial:is(.is-dragging,:focus-visible) {color:var(--color-accent)}
  .sd-dial-input {width:4ch;appearance:textfield;border:0;background:transparent;color:var(--color-accent);font:inherit;text-align:center}
  .sd-ruler {position:relative;width:118px;height:28px;overflow:hidden;mask-image:linear-gradient(90deg,transparent,var(--create-paper) 20% 80%,transparent)}
  .sd-ruler-track,.sd-ruler-needle {position:absolute;left:50%;top:3px}
  .sd-ruler-track i,.sd-ruler-track em {position:absolute;top:0;font-size:var(--font-size-10);color:var(--create-muted);font-style:normal}
  .sd-ruler-track em {top:10px;transform:translateX(-50%)}
  .sd-ruler-track i,.sd-ruler-needle {width:1px;height:6px;background:var(--create-muted)}
  .sd-ruler-needle {height:9px;background:var(--color-accent)}
`;
