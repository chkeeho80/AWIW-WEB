import {css} from 'lit';
import {fieldStyle} from './modal.ts';

export const fileStyle=css`
  .file-action {
    margin:auto; pointer-events:auto; font-size:var(--font-size-14); line-height:1.5; max-height:calc(var(--awiw-viewport-height) - 32px); max-width:none; overflow:auto;
    border:none; border-radius:var(--radius-24); color:var(--color-table-ink);
    background:var(--color-file-dialog); backdrop-filter:blur(30px) saturate(1.3); box-shadow:var(--shadow-file-dialog);
  }
  .file-action[data-move] { width:min(560px,calc(var(--awiw-viewport-width) - 32px)); padding:26px 26px 20px; gap:18px; }
  .file-action:not([data-move]) { width:min(480px,calc(var(--awiw-viewport-width) - 48px)); padding:24px 24px 20px; gap:16px; }
  .file-action[open] { display:flex; flex-direction:column; }
  @container style(--motion:full) { .file-action[open] { animation:file-in .38s cubic-bezier(.2,.9,.2,1) both; } }
  @keyframes file-in { from { opacity:0; transform:translateY(14px) scale(.98); } }
  .file-action::backdrop { background:var(--color-file-backdrop); backdrop-filter:blur(8px); }
  .file-action header,.file-action footer { display:flex; gap:8px; align-items:start; flex:none; }
  .file-action header { justify-content:space-between; }
  .file-action footer { justify-content:flex-end; padding-top:6px; flex-wrap:wrap; }
  .file-action header span { display:block; margin-bottom:6px; font-size:var(--font-size-12); font-weight:500; color:var(--color-table-dim); }
  .file-action:not([data-move]) header span { color:var(--color-file-step); }
  .file-action h2 { margin:0; font-size:var(--font-size-20); overflow-wrap:anywhere; font-weight:640; letter-spacing:var(--tracking-library-heading); line-height:1.3; color:var(--color-library-dialog-ink); }
  .file-action section { min-height:0; overflow:auto; overscroll-behavior:contain; }
  .file-action:not([data-move]) section { display:grid; gap:14px; }
  .file-action[data-move] section { padding-right:4px; }
  :where(.file-action) p { margin:0 0 12px; font-size:var(--font-size-13); line-height:1.6; color:var(--color-table-folder); }
  .file-empty { margin:0 0 12px; font-size:var(--font-size-13-5); color:var(--color-table-dim); }
  .file-action [role=alert],.file-target { border-left:2px solid var(--file-stripe,var(--color-table-candidate)); padding-left:12px; }
  .file-location + .file-empty { padding:0 10px; margin-bottom:24px; }
  .file-warnings { display:grid; }
  .file-warnings p { margin:0 0 4px; color:var(--color-table-candidate); font-size:var(--font-size-search-file); }
  .file-action small.file-used { color:var(--color-table-candidate); }
  div.file-target { --file-stripe:var(--color-line-strong); display:grid; gap:5px; margin-bottom:12px; }
  .file-target strong { font-weight:700; }
  .file-target small { font-size:var(--font-size-file-caption); color:var(--color-library-muted); }
  .file-action section>small { display:block; }
  .delete-preview + small { text-align:center; margin-top:-6px; }
  .file-notice { margin-bottom:-12px; padding-right:4px; }
  .file-notice [role=alert] { color:var(--color-file-step); margin:6px 0 0; padding-block:0; line-height:1.4; }
  .file-action[data-move] .file-report ul { margin-bottom:10px; }
  .file-count { line-height:1.6; font-weight:500; font-size:var(--font-size-search-file); color:var(--color-table-dim); }
  .file-action label { display:grid; line-height:1.6; gap:8px; font-size:var(--font-size-search-file); color:var(--color-table-dim); }
  .file-action select { ${fieldStyle} min-height:42px; padding:0 14px; border:0; }
  .file-children { display:grid; grid-template-columns:minmax(0,1fr); gap:2px; max-height:200px; overflow:auto; margin-bottom:12px; scrollbar-width:thin; }
  .file-child { display:block; height:36px; padding:0 12px; border:0; border-radius:var(--radius-12); background:none; text-align:left; font-weight:400; line-height:1.4; color:var(--color-table-ink); font-size:var(--font-size-13-5); overflow-wrap:anywhere; }
  .file-child:hover:not(:disabled) { background:var(--color-reel-5); }
  .file-location { display:flex; align-items:center; gap:10px; margin:12px 0; }
  .file-location code { font-size:var(--font-size-12); color:var(--color-table-skip); overflow-wrap:anywhere; }
  .file-action ul { margin:0; padding:0; max-height:132px; overflow:auto; scrollbar-width:thin; list-style:none; }
  .file-action[data-move] ul { max-height:200px; margin-bottom:16px; }
  .file-action li { padding:9px 0; border-top:1px solid var(--color-table-source-line); overflow-wrap:anywhere; }
  .file-action .file-report { padding-bottom:16px; }
  .file-action li strong { font-size:var(--font-size-14); font-weight:600; }
  .file-action :where(small) { line-height:1.6; font-size:var(--font-size-12); color:var(--color-table-quiet); overflow-wrap:anywhere; }
  .file-action li small { display:block; margin-top:3px; font-size:var(--font-size-studio-hint); }
  .file-action button:disabled { opacity:.4; cursor:default; }
  .file-action :where(button:not(.risk,.recycle,.cancel)):enabled:hover { filter:brightness(1.12); }
  :is(.risk,.recycle,.cancel):enabled:hover { background:var(--hover-bg,var(--color-table-pick-hover)); color:var(--hover-ink,var(--color-table-white)); }
  .file-action button:not(:disabled):active { transform:scale(.97); }
  .file-action :where(button:not([role=switch],[role=checkbox],.rr-all,.file-child)) {
    line-height:1.4; height:38px; padding:0 18px; border-radius:var(--radius-pill);
    font-size:var(--font-size-13-5); transition:background .15s,color .15s,transform .2s;
  }
  .file-action :where(button:not([role=switch],[role=checkbox],.rr-all,.record-confirm,.file-child)) {
    background:var(--color-table-source-line); color:var(--color-table-ink); font-weight:500;
  }
  .file-location button { height:32px; padding:0 13px; }
  .file-action header button { height:32px; padding:0 14px; background:none; color:var(--color-table-dim); }
  .file-action .main-action { background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .file-action .risk { --hover-bg:var(--color-file-risk-hover); --hover-ink:var(--color-records-9); margin-right:auto; padding:0 12px; background:none; color:var(--color-file-permanent); }
  .file-action .risk[aria-pressed=true] { --hover-bg:var(--color-file-risk-pressed); --hover-ink:var(--color-file-risk-confirm); color:var(--hover-ink); background:var(--hover-bg); font-weight:600; }
  .file-action .recycle { --hover-bg:var(--color-file-remove-hover); background:var(--color-file-remove); color:var(--color-table-white); font-weight:600; }
  .delete-preview { height:200px; display:grid; place-items:center; margin-top:2px; }
  .delete-preview figure { grid-area:1/1; position:relative; margin:0; width:200px; height:200px; overflow:hidden; border-radius:var(--radius-16);
    display:grid; place-items:center; background:var(--color-file-stack); box-shadow:var(--shadow-file-stack);
    transform:translateX(calc(var(--offset)*34px)) rotate(calc(var(--offset)*7deg)); }
  @container style(--motion:full) {
    /* Stagger the entrance only. The resting card must paint its image without a retained animation. */
    .delete-preview figure { animation:file-deal .42s cubic-bezier(.2,.9,.2,1) backwards;
      transition:transform .26s cubic-bezier(.4,0,.6,1),opacity .26s,filter .26s; }
  }
  .file-action[data-leaving] { transition:opacity .26s; opacity:0; }
  .file-action[data-leaving] figure { transform:translateY(26px) scale(.82) rotate(calc(var(--offset)*7deg)); opacity:0; filter:blur(2px); }
  @keyframes file-deal { from { opacity:0; transform:translateY(10px) scale(.94) rotate(0deg); } }
  .delete-preview figure:not(:has(img)) { width:150px; height:150px; }
  .delete-preview span { position:absolute; font-size:var(--font-size-12); font-weight:600; letter-spacing:.08em; color:var(--color-table-dim); }
  .delete-preview img { position:relative; display:block; width:100%; height:100%; object-fit:cover; }
  .delete-preview figure:only-child:has(img) { width:auto; max-width:100%; background:none; }
  .delete-preview figure:only-child img { width:auto; max-width:100%; height:200px; object-fit:contain; }
  .file-action [role=switch] { display:flex; text-align:left; align-items:start; gap:14px; padding:14px 16px; border-radius:var(--radius-16); background:var(--color-file-stack); }
  .file-action [role=switch] i { flex:none; width:38px; height:22px; margin-top:1px; border-radius:var(--radius-pill); background:color-mix(in srgb,var(--color-table-white) 16%,transparent); transition:background .2s; }
  .file-action [role=switch] i:after { content:""; display:block; margin:3px; width:16px; height:16px; border-radius:50%; background:var(--color-table-white); transition:transform .24s cubic-bezier(.3,1.4,.5,1); }
  .file-action [aria-checked=true] i { background:var(--color-file-remove); }
  .file-action [aria-checked=true] i:after { transform:translateX(16px); }
  .file-action [role=switch] span { display:grid; gap:3px; font-size:var(--font-size-14); }
  .file-action [role=switch] b { font-weight:600; }
  .file-action [role=switch] small { color:var(--color-table-dim); }

  .rr-head{ display:flex; align-items:center; justify-content:space-between; gap:12px; margin:0 0 8px; }.rr-head .file-count{ margin:0; }
  .rr-all{ padding:5px 12px; border:0; border-radius:var(--radius-pill); background:var(--color-table-source-line); color:var(--color-records-1); font:inherit; font-size:var(--font-size-12); cursor:pointer; transition:background .16s; }.rr-all:hover{ background:var(--color-records-2); }
  .rr-list{ box-sizing:border-box; grid-template-columns:minmax(0,1fr); max-height:min(380px,calc(var(--awiw-viewport-height) - 340px)); overflow:auto; padding:2px 4px 2px 0; display:grid; gap:10px; }
  .rr-group{ display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
  .rr-row,.rr-folder{ box-sizing:border-box; min-width:0; display:flex; align-items:center; gap:10px; width:100%; min-height:32px; border:0; border-radius:var(--radius-9); font:inherit; text-align:left; cursor:pointer; transition:background .16s,opacity .2s; }
  .rr-row span,.rr-folder span{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .rr-row{ background:none; color:var(--color-records-1); font-size:var(--font-size-13); padding:5px 10px 5px 34px; opacity:.42; }.rr-row.is-on{ opacity:1; }
  .rr-row:hover,.rr-folder:hover{ background:var(--color-records-3); }
  .rr-folder{ padding:5px 10px; font-size:var(--font-size-12); color:var(--color-table-loading); background:var(--color-records-4); }.rr-folder em{ margin-left:auto; flex:none; font-style:normal; font-variant-numeric:tabular-nums; color:var(--color-records-5); }
  .rr-tick{ flex:none; display:grid; place-items:center; width:16px; height:16px; border-radius:var(--radius-50pct); box-shadow:var(--shadow-records-6); transition:background .16s,box-shadow .16s; }
  .rr-tick svg{ width:12px; height:12px; fill:none; stroke:var(--color-table-dark); stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; opacity:0; transition:opacity .16s; }
  :is(.rr-row,.rr-folder).is-on .rr-tick{ background:var(--color-records-7); box-shadow:none; }:is(.rr-row,.rr-folder).is-on .rr-tick svg{ opacity:1; }
  .rr-folder.is-some .rr-tick{ box-shadow:var(--shadow-records-8); background:radial-gradient(circle,var(--color-records-7) 0 3px,transparent 3.5px); }
  :is(.rr-row,.rr-folder,.rr-all,.file-child){ --focus-gap:-2px; }
  .record-confirm{ background:var(--color-table-risk); color:var(--color-records-9); font-weight:600; }
  .record-confirm:hover:not(:disabled){ background:var(--color-records-10); color:var(--color-table-white); }
  .file-summary{ font-size:var(--font-size-13-5); }
  p.file-count{ margin-bottom:6px; }
`;
