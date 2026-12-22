import {css} from 'lit';
export const mediaStyle = css`
  .lr-big-close{ position:absolute; right:20px; top:16px; width:40px; height:40px; border-radius:var(--radius-50pct); font-size:var(--font-size-search-text); color:var(--color-table-loading); transition:background .2s,color .2s; }
  .lr-big-close:hover{ background:var(--color-reel-25); color:var(--color-table-white); }
  .lr-folders{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; justify-content:center; padding:96px 60px 60px var(--library-edge,60px); background:radial-gradient(70% 100% at 50% 50%,var(--color-media-1) 0,var(--color-media-2) 100%); backdrop-filter:blur(12px); opacity:0; pointer-events:none; transition:opacity .35s; overflow-y:auto; scrollbar-width:none; }
  .lr-folders.is-on{ opacity:1; pointer-events:auto; }
  .lr-fo-in{ width:min(760px,100%); height:max-content; user-select:text; transform:translateY(18px); opacity:0; transition:transform .6s var(--ease) .08s,opacity .45s .08s; }
  .lr-folders.is-on .lr-fo-in{ transform:none; opacity:1; }
  .lr-fo-in header small{ font-size:var(--font-size-12); letter-spacing:.06em; color:var(--media-accent, var(--color-library-accent)); }
  .lr-fo-in h2{ margin:8px 0 8px; font-size:var(--font-size-30); font-weight:var(--folder-heading-weight,300); line-height:1.25; }
  .lr-fo-in header p{ margin:0 0 30px; font-size:var(--font-size-13-5); line-height:1.6; color:var(--color-table-dim); }
  .lr-fo-row{ position:relative; padding:18px 0 16px; border-top:1px solid var(--color-reel-26); }
  .lr-fo-row:last-child{ border-bottom:1px solid var(--color-reel-26); }
  .lr-fo-name{ display:flex; align-items:baseline; gap:12px; }
  .lr-fo-name b{ font-size:var(--font-size-18); font-weight:400; color:var(--color-library-title); overflow-wrap:anywhere; }
  .lr-fo-name em{ flex:none; font-style:normal; font-size:var(--font-size-13); color:var(--color-table-loading); font-variant-numeric:tabular-nums; }
  .lr-fo-name i{ margin-left:auto; flex:none; max-width:52%; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-faint); text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .lr-fo-row.is-running .lr-fo-name i{ color:var(--media-accent, var(--color-library-accent)); }
  .lr-fo-row.is-error .lr-fo-name i{ color:var(--color-reel-29); white-space:normal; }
  .lr-fo-row small{ display:block; margin-top:4px; font-size:var(--font-size-search-file); color:var(--color-table-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .lr-fo-row u{ display:block; height:2px; margin-top:12px; background:var(--color-reel-5); text-decoration:none; }
  .lr-fo-row u s{ display:block; height:100%; background:var(--media-accent, var(--color-library-accent)); transition:width .6s var(--ease); }
  .lr-fo-tools{ display:flex; flex-wrap:wrap; align-items:center; gap:6px 22px; margin-top:12px; }
  .lr-fo-tools p{ flex-basis:100%; margin:0 0 2px; font-size:var(--font-size-13); line-height:1.55; color:var(--color-reel-28); }
  .lr-fo-tools button{ font-size:var(--font-size-13); color:var(--color-table-loading); transition:color .2s; }
  .lr-fo-tools button:hover{ color:var(--media-accent, var(--color-library-accent)); }
  .lr-fo-tools button.is-risky{ margin-left:auto; color:var(--color-table-faint); }
  .lr-fo-tools p~button.is-risky{ margin-left:0; color:var(--color-reel-29); }
  .lr-fo-tools button.is-risky:hover{ color:var(--color-reel-29); }
  .lr-fo-tools button:disabled{ opacity:.4; pointer-events:none; }
  .lr-fo-skip{ margin:12px 0 0; padding:0; list-style:none; max-height:190px; overflow-y:auto; scrollbar-width:thin; }
  .lr-fo-skip li{ display:flex; gap:14px; padding:4px 0; font-size:var(--font-size-search-file); color:var(--color-table-dim); }
  .lr-fo-skip b{ flex:1; min-width:0; font-weight:400; color:var(--color-reel-28); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .lr-fo-note{ margin:0; padding:18px 0; font-size:var(--font-size-13-5); color:var(--color-table-dim); }
  .lr-fo-gone{ display:flex; align-items:baseline; gap:20px; margin:18px 0 0; font-size:var(--font-size-search-file); line-height:1.6; color:var(--color-table-dim); }
  .lr-fo-gone[hidden]{ display:none; }
  .lr-fo-gone button{ flex:none; font-size:var(--font-size-search-file); color:var(--color-reel-29); }
  .lr-fo-in footer{ margin-top:22px; }
  .lr-fo-add{ font-size:var(--font-size-search-text); color:var(--media-accent, var(--color-library-accent)); transition:color .2s; }
  .lr-fo-add:hover{ color:var(--color-table-white); }
  .lr-fo-add:disabled{ opacity:.4; pointer-events:none; }

  .lr-pick{ justify-content:flex-start; padding:96px 44px 60px var(--library-edge,44px); }
  .lr-pk-in{ width:100%; height:max-content; transform:translateY(-14px); opacity:0; transition:transform .55s var(--ease) .06s,opacity .4s .06s; }
  .lr-pick.is-on .lr-pk-in{ transform:none; opacity:1; }
  .lr-pk-in header small{ font-size:var(--font-size-12); letter-spacing:.06em; color:var(--media-accent, var(--color-library-accent)); }
  .lr-pk-in h2{ margin:8px 0 34px; font-size:var(--font-size-30); font-weight:var(--folder-heading-weight,300); }
  .lr-pk-cols{ display:flex; flex-wrap:wrap; gap:34px 72px; }
  .lr-pk-cols section{ min-width:190px; max-width:320px; }
  .lr-pk-cols h4{ margin:0 0 10px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }
  .lr-pk-cols h4.is-next{ margin-top:26px; }
  .lr-pk-scroll{ max-height:min(52vh,520px); overflow-y:auto; scrollbar-width:none; }
  .lr-pk{ display:flex; align-items:baseline; gap:12px; width:100%; padding:7px 0; text-align:left; font-size:var(--font-size-16); color:var(--color-reel-28); transition:color .2s,padding .35s var(--ease); }
  .lr-pk:hover{ color:var(--color-table-white); padding-left:6px; }
  .lr-pk.is-now{ color:var(--media-accent, var(--color-library-accent)); }
  .lr-pk:disabled{ opacity:.35; pointer-events:none; }
  .lr-pk span{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .lr-pk small{ margin-left:8px; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); }
  .lr-pk em{ flex:none; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-faint); font-variant-numeric:tabular-nums; }
  .lr-pk-row{ display:flex; align-items:baseline; gap:14px; }
  .lr-pk-row .lr-pk{ width:auto; flex:1; min-width:0; }
  .lr-pk-drop{ flex:none; font-size:var(--font-size-12); color:var(--color-table-faint); opacity:0; transition:opacity .2s,color .2s; }
  .lr-pk-row:hover .lr-pk-drop,.lr-pk-drop:focus-visible{ opacity:1; }
  .lr-pk-drop:hover{ color:var(--color-reel-29); }
  .lr-pk-ask{ display:flex; flex-wrap:wrap; gap:4px 18px; padding:7px 0; }
  .lr-pk-ask p{ flex-basis:100%; margin:0; font-size:var(--font-size-13); line-height:1.55; color:var(--color-reel-28); }
  .lr-pk-ask button{ font-size:var(--font-size-13); color:var(--color-table-loading); }
  .lr-pk-ask button.is-risky{ color:var(--color-reel-29); }
  .lr-pk-none{ margin:0; padding:7px 0; font-size:var(--font-size-13); line-height:1.6; color:var(--color-table-faint); }
  .lr-pk-add{ margin-top:10px; font-size:var(--font-size-13-5); color:var(--media-accent, var(--color-library-accent)); }
  .lr-pk-add:hover{ color:var(--color-table-white); }
  .lr-pk-new{ display:flex; align-items:center; gap:12px; margin-top:10px; }
  .lr-pk-new input{ width:200px; height:40px; padding:0 14px; border:0; border-radius:var(--radius-10); background:var(--color-reel-5); box-shadow:none; outline:0; font:inherit; font-size:var(--font-size-14); color:var(--color-library-title); }
  .lr-pk-new input:focus{ background:var(--color-table-pick-hover); }
  .lr-pk-new button{ font-size:var(--font-size-13-5); color:var(--media-accent, var(--color-library-accent)); }
  .lr-pk-words{ display:flex; flex-wrap:wrap; gap:6px 16px; max-width:240px; }
  .lr-pk-words button{ font-size:var(--font-size-13-5); color:var(--color-table-loading); transition:color .2s; }
  .lr-pk-words button:hover{ color:var(--color-table-white); }
  .lr-pk-words button.is-now{ color:var(--media-accent, var(--color-library-accent)); }
  @media (max-height:760px){.lr-pick{ padding:56px 40px 36px; }.lr-pk-in h2{ margin-bottom:20px; }.lr-pk-cols{ gap:24px 36px; }.lr-pk-cols section{ min-width:150px; max-width:236px; }.lr-pk-scroll{ max-height:46vh; }.lr-pk{ padding:5px 0; font-size:var(--font-size-search-text); }}
  @media (max-height:760px){.lr-folders{ padding:56px 40px 36px; }.lr-fo-in header p{ margin-bottom:18px; }}
  @media (prefers-reduced-motion:reduce){.lr-cap,.lr-far{ transition:none; }}
`;
