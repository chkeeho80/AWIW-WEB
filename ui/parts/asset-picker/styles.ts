import {iconStyle} from '../library/icon.ts';
import {css} from 'lit';
export const styles = css`
  ${iconStyle}
  :host{ line-height:1.5; color:var(--color-library-dialog-ink); }
  :host(awiw-source-landing){ width:100%; min-width:0; }
  .button{ display:inline-flex; align-items:center; justify-content:center; padding:8px 12px; min-height:34px; gap:8px; cursor:pointer; color:var(--color-library-dialog-ink); background:var(--color-raised-2); font:inherit; font-size:var(--font-size-13); font-weight:520; line-height:1.4; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-search-picture); }
  .button:not(.primary):hover:not(:disabled){ background:var(--color-raised-3); }
  .button:disabled,.ies-quick:disabled,.ies-tools input:disabled{ cursor:default; opacity:.48; }
  .button.primary{ border-radius:var(--radius-8); font-weight:600; background:var(--color-accent); color:var(--color-base); border-color:transparent; }
  .button.primary:hover:not(:disabled){ background:var(--color-library-action-hover); }
  .ies-tools input::placeholder{ color:var(--color-picker-6); }
  .ies-landing{ display:grid; align-content:center; gap:22px; max-width:900px; width:100%; margin:auto; padding:34px 24px; min-height:380px; }
  .ies-intro h2{ margin:0 0 10px; font-size:var(--font-size-22); font-weight:650; letter-spacing:-.02em; }
  .ies-intro p,.ies-original{ margin:0; color:var(--color-library-muted); line-height:1.7; }
  .ies-intro p{ font-size:var(--font-size-13); }
  .ies-choices{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
  .ies-choice{ display:flex; align-items:flex-start; gap:15px; padding:22px; text-align:left; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-10); background:var(--color-letter-image-ground); color:var(--color-library-dialog-ink); font:inherit; cursor:pointer; }
  .ies-choice:hover:not(:disabled){ border-color:var(--color-accent); background:var(--color-postcard-blank); }
  .ies-choice:focus-visible,.ies-drop:focus-visible{ outline:2px solid var(--color-accent); outline-offset:4px; }
  .ies-choice:disabled{ opacity:.55; cursor:wait; }
  .ies-choice-icon{ width:34px; height:34px; display:grid; place-items:center; flex-shrink:0; border-radius:var(--radius-8); color:var(--color-accent); background:var(--color-letter-image-reset); }
  .ies-choice-icon .icon{ width:19px; height:19px; }
  .ies-choice-copy{ display:grid; gap:7px; min-width:0; }
  .ies-choice-copy strong{ font-size:var(--font-size-14); font-weight:600; }
  .ies-choice-copy small{ font-size:var(--font-size-12); line-height:1.6; color:var(--color-library-muted); }
  .ies-drop{ display:grid; place-items:center; gap:7px; padding:24px 16px; border:1px dashed var(--color-letter-image-line); border-radius:var(--radius-10); color:var(--color-library-muted); font-size:var(--font-size-12); text-align:center; background:var(--color-base); }
  .ies-drop strong{ color:var(--color-library-dialog-ink); font-size:var(--font-size-13); font-weight:500; }
  .ies-drop.is-dragging{ border-color:var(--color-accent); background:var(--color-letter-image-reset); }
  .ies-original{ font-size:var(--font-size-11); text-align:center; }
  .ies-status{ min-height:18px; margin:0; font-size:var(--font-size-12); color:var(--color-library-muted); line-height:1.6; }
  .ies-error{ margin:0; font-size:var(--font-size-12); color:var(--color-picker-9); line-height:1.6; overflow-wrap:anywhere; }
  .ies-dialog{ display:flex; flex-direction:column; width:min(1480px,calc(100vw - 40px)); height:min(900px,calc(100dvh - 48px)); max-height:calc(var(--awiw-viewport-height,100dvh) - 32px); max-width:calc(var(--awiw-viewport-width,100vw) - 32px); gap:14px; font-family:inherit; box-shadow:var(--shadow-picker-10); padding:22px; color:var(--color-library-dialog-ink); background:var(--color-letter-image-ground); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-12); overflow:hidden; }
  .ies-dialog:not([open]){ display:none; }
  .ies-dialog::backdrop{ background:var(--color-file-backdrop); backdrop-filter:blur(4px); }
  .ies-dialog header{ display:flex; align-items:flex-start; justify-content:space-between; gap:12px; min-width:0; background:var(--color-letter-image-ground); flex-shrink:0; }
  .ies-dialog h2{ margin:0 0 7px; font-size:var(--font-size-20); line-height:1.3; font-weight:640; letter-spacing:-.025em; }
  .ies-dialog header p{ margin:0; font-size:var(--font-size-12); color:var(--color-library-muted); line-height:1.6; }
  .ies-dialog header .button{ flex-shrink:0; }
  .ies-tools input[type=search]{ flex:1 1 0; width:auto; min-width:160px; padding:10px 12px; background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); font:inherit; font-size:var(--font-size-13); }
  .ies-grid{ display:block; gap:12px; flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:0 4px 14px 0; scrollbar-gutter:stable; }

  .ies-thumb{ display:grid; place-items:center; aspect-ratio:1; overflow:hidden; border-radius:var(--radius-envelope); background:var(--color-postcard-blank); color:var(--color-library-muted); }
  .ies-thumb img{ width:100%; height:100%; object-fit:cover; }
  .ies-thumb .icon{ width:22px; height:22px; }

  .ies-empty{ grid-column:1/-1; align-self:center; padding:40px 12px; text-align:center; color:var(--color-library-muted); font-size:var(--font-size-12); line-height: 1.6; }
  .ies-dialog footer{ display:flex; align-items:center; justify-content:space-between; gap:14px; flex-shrink:0; font-size:var(--font-size-11); color:var(--color-library-muted); }
  .ies-dialog .ies-error-row{ display:flex; align-items:center; justify-content:space-between; gap:12px; }

  @media(max-width:1080px){.ies-landing{ padding:24px 18px; gap:18px; min-height:340px; }.ies-choice{ padding:18px; }.ies-dialog{ padding:18px; }}
  @media(max-width:600px){.ies-landing{ padding:18px 0; min-height:300px; }.ies-intro h2{ font-size:var(--font-size-20); }.ies-choices{ grid-template-columns:1fr; gap:12px; }.ies-choice{ padding:16px; }.ies-drop{ padding:20px 12px; }.ies-dialog{ padding:16px; }.ies-dialog footer{ flex-wrap:wrap; }}

  .ies-body{ display:grid; grid-template-columns:250px minmax(0,1fr) 320px; gap:0; flex:1; min-height:0; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-10); overflow:hidden; }
  .ies-rail{ overflow:auto; overscroll-behavior:contain; padding:12px 8px; background:var(--color-postcard-blank); border-right:1px solid var(--color-letter-image-line); }
  .ies-rail section+section{ margin-top:14px; }
  .ies-rail h4{ margin:0 0 6px; padding:0 8px; font-size:var(--font-size-10); font-weight:650; letter-spacing:.06em; text-transform:uppercase; color:var(--color-library-muted); }
  .ies-row-wrap{ display:flex; align-items:center; padding-left:calc(var(--ies-depth,0) * 14px); }
  .ies-caret{ line-height:inherit; flex:0 0 18px; width:18px; height:24px; display:grid; place-items:center; padding:0; border:0; background:none; color:var(--color-library-muted); font-size:var(--font-size-11); cursor:pointer; }
  span.ies-caret{ cursor:default; }
  .ies-row{ flex:1; min-width:0; display:flex; align-items:center; gap:8px; padding:6px 8px; border:0; border-radius:var(--radius-search-picture); background:none; color:var(--color-library-dialog-ink); font:inherit; font-size:var(--font-size-12); text-align:left; cursor:pointer; }
  .ies-row:hover{ background:var(--color-letter-image-ground); }
  .ies-row.is-on{ background:color-mix(in srgb,var(--color-accent) 22%,transparent); color:var(--color-library-dialog-ink); font-weight:600; }
  .ies-row-label{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-row small{ flex-shrink:0; line-height:1.6; font-size:var(--font-size-10); color:var(--color-library-muted); font-variant-numeric:tabular-nums; }
  .ies-mark{ flex:0 0 auto; width:8px; height:8px; border-radius:var(--radius-2); background:var(--color-library-muted); }
  .ies-mark.is-all{ background:var(--color-picker-11); }.ies-mark.is-star{ background:var(--color-picker-12); border-radius:var(--radius-50pct); }.ies-mark.is-recent{ background:var(--color-picker-13); border-radius:var(--radius-50pct); }
  .ies-mark.is-person{ background:var(--color-picker-14); border-radius:var(--radius-50pct); }.ies-mark.is-folder{ background:var(--color-picker-15); }.ies-mark.is-model{ background:var(--color-picker-16); transform:rotate(45deg); }
  .ies-center{ display:flex; flex-direction:column; min-width:0; min-height:0; padding:12px 14px 0; }
  .ies-tools{ display:flex; align-items:center; gap:8px; flex-shrink:0; }

  .ies-tools select{ flex:none; min-width:0; width:auto; padding:9px 10px; background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); font:inherit; font-size:var(--font-size-13); }
  .ies-sizes{ display:flex; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); overflow:hidden; flex-shrink:0; }
  .ies-sizes button{ padding:8px 11px; border:0; background:var(--color-base); color:var(--color-library-muted); font:inherit; font-size:var(--font-size-12); cursor:pointer; }
  .ies-sizes button+button{ border-left:1px solid var(--color-letter-image-line); }
  .ies-sizes button[aria-pressed=true]{ background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); font-weight:600; }
  .ies-crumb{ display:flex; flex-wrap:wrap; align-items:center; gap:4px; padding:10px 2px 6px; font-size:var(--font-size-12); color:var(--color-library-muted); flex-shrink:0; }
  .ies-crumb button{ padding:2px 4px; border:0; background:none; color:var(--color-library-muted); font:inherit; cursor:pointer; border-radius:var(--radius-4); }
  .ies-crumb button:hover{ color:var(--color-library-dialog-ink); background:var(--color-postcard-blank); }
  .ies-crumb b{ color:var(--color-library-dialog-ink); font-weight:600; }

  .ies-day{ line-height:1.6; position:sticky; top:0; z-index:var(--layer-envelope-1); margin:0; padding:8px 2px 6px; font-size:var(--font-size-11); font-weight:650; color:var(--color-library-muted); background:var(--color-letter-image-ground); }
  .ies-tiles{ display:grid; grid-template-columns:repeat(var(--ies-columns,6),minmax(0,1fr)); gap:8px; margin-bottom:8px; }
  .ies-tile{ position:relative; display:flex; flex-direction:column; gap:5px; min-width:0; padding:5px; border:2px solid transparent; border-radius:var(--radius-8); cursor:pointer; outline:none; }
  .ies-tile:hover{ background:var(--color-postcard-blank); }
  .ies-tile.is-selected{ border-color:var(--color-accent); background:var(--color-postcard-blank); }
  .ies-tile.is-picked{ border-color:var(--color-accent); box-shadow:var(--shadow-picker-17); }
  .ies-check{ position:absolute; z-index:var(--layer-envelope-1); top:9px; left:9px; display:grid; place-items:center; width:22px; height:22px; border-radius:var(--radius-50pct); border:1.5px solid var(--color-picker-18); background:var(--color-picker-19); color:var(--color-picker-20); font-size:var(--font-size-11); font-weight:700; }
  .ies-tile.is-picked .ies-check{ background:var(--color-accent); border-color:var(--color-accent); transform:scale(1.06); }
  .ies-tile-name{ font-size:var(--font-size-10-5); color:var(--color-library-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-tile-star{ position:absolute; top:10px; left:10px; width:10px; height:10px; box-shadow:var(--shadow-picker-21); }
  .ies-quick{ position:absolute; right:10px; bottom:28px; padding:5px 9px; border:0; border-radius:var(--radius-search-picture); background:var(--color-accent); color:var(--color-on-accent); font:inherit; font-size:var(--font-size-11); font-weight:600; cursor:pointer; opacity:0; transition:opacity .12s; }
  /* Over the picture, not over what is written under it (a film's things have a second line). */
  .ies-tile:has(.ies-line) .ies-quick{ bottom:46px; }
  .ies-tile:hover .ies-quick,.ies-tile.is-selected .ies-quick,.ies-quick:focus-visible{ opacity:1; }
  .ies-more{ display:flex; justify-content:center; padding:10px 0 4px; }

  .ies-detail{ display:flex; flex-direction:column; gap:12px; min-height:0; overflow:auto; padding:14px; border-left:1px solid var(--color-letter-image-line); background:var(--color-postcard-blank); }
  .ies-detail-empty{ line-height:1.6; flex:1; display:grid; place-content:center; justify-items:center; gap:10px; text-align:center; color:var(--color-library-muted); font-size:var(--font-size-12); }
  .ies-detail-empty .icon{ width:28px; height:28px; opacity:.6; }
  .ies-detail-image{ display:grid; place-items:center; aspect-ratio:1; border-radius:var(--radius-8); overflow:hidden; background:var(--color-base); }
  .ies-detail-image img{ width:100%; height:100%; object-fit:contain; }
  .ies-detail h3{ margin:0; font-size:var(--font-size-13); font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-detail dl{ color:var(--color-library-muted); display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px 12px; margin:0; font-size:var(--font-size-studio-hint); }
  .ies-detail dd{ margin:0; overflow-wrap:anywhere; }
  .ies-detail-tools{ display:flex; gap:8px; margin-top:auto; }
  .ies-detail-tools .button{ flex:1; }

  .ies-keys{ line-height:1.6; flex:1; margin:0; text-align:right; font-size:var(--font-size-11); color:var(--color-library-muted); }
  @media(max-width:1300px){.ies-body{ grid-template-columns:210px minmax(0,1fr) 260px; }}
  @media(max-width:900px){.ies-body{ grid-template-columns:minmax(0,1fr); }.ies-rail,.ies-detail{ display:none; }.ies-keys{ display:none; }}
`;
