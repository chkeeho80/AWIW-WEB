import {css} from 'lit';
export const styles = css`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; }
  .library-reel{ --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; overflow:hidden; color:var(--color-table-ink); background:radial-gradient(1200px 700px at 50% 42%,var(--color-reel-1) 0,var(--color-reel-2) 70%); user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }

  .lr-where{position:relative;top:11px;}
  .lr-top{ position:absolute; left:0; right:0; top:0; height:84px; display:flex; align-items:center; padding:0 44px 0 var(--library-edge,44px); z-index:var(--layer-letter-more); pointer-events:none; }
  .lr-top>*{ pointer-events:auto; }
  .lr-empty .lr-link{ margin-top:14px; font-size:var(--font-size-13-5); }
  .lr-find{ position:absolute; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:10px; width:460px; height:46px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-reel-3); backdrop-filter:blur(18px); box-shadow:var(--shadow-reel-4); color:var(--color-table-dim); transition:width .45s var(--ease),color .3s; }
  .lr-find svg{ flex:none; width:16px; height:16px; }
  .lr-find:focus-within{ width:560px; color:var(--color-library-accent); }
  .lr-find input{ flex:1; min-width:0; height:44px; padding:0; background:none; border:0; border-radius:0; outline:0; box-shadow:none; font:inherit; font-size:var(--font-size-13); color:var(--color-library-title); }
  .lr-find input::placeholder{ color:var(--color-table-faint); }
  .lr-find input::-webkit-search-cancel-button{ display:none; }
  .lr-count{ font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .lr-tools{ margin-left:auto; display:flex; gap:6px; }
  .lr-tools button{ height:36px; padding:0 16px; border-radius:var(--radius-pill); font-size:var(--font-size-13); color:var(--color-table-folder); transition:background .2s,color .2s; }
  .lr-tools button:hover{ background:var(--color-reel-5); color:var(--color-table-white); }

  .lr-stage{ position:absolute; left:0; top:0; height:1080px; transform-origin:0 0; touch-action:none; }
  .lr-glow{ position:absolute; top:452px; width:1300px; height:760px; margin:-380px 0 0 -650px; background:center/cover no-repeat; filter:blur(120px) saturate(1.5); opacity:.38; transition:background-image .5s; pointer-events:none; }

  /* The mirrored film fades here: a gradient inside the reflection itself costs the browser about 17 ms in every frame. */
  .lr-fade{ position:absolute; inset:0; mask-image:linear-gradient(var(--color-search-video) 747px,var(--color-reel-6) 753px,transparent 932px); }
  .lr-film{ position:absolute; left:0; top:0; width:100%; height:747px; perspective:2300px; -webkit-box-reflect:below 6px; }
  .lr-ribbon,.lr-frames{ position:absolute; left:0; top:0; transform-style:preserve-3d; }
  .lr-ribbon{ pointer-events:none; }
  .lr-ribbon i{ --dim:1; position:absolute; left:0; top:-241px; width:34px; height:482px; transform-origin:0 50%; background:var(--color-reel-7); backface-visibility:hidden; }
  .lr-ribbon i::before,.lr-ribbon i::after{ content:""; position:absolute; left:10px; width:14px; height:10px; border-radius:var(--radius-2); background:var(--color-table-key-hover); opacity:var(--dim); }
  .lr-ribbon i::before{ top:8px; }.lr-ribbon i::after{ bottom:8px; }
  .lr-cell{ --dim:1; position:absolute; left:0; top:-241px; height:482px; transform-origin:0 50%; cursor:grab; will-change:transform; backface-visibility:hidden; }
  .lr-cell:active{ cursor:grabbing; }
  .lr-cell.is-on{ cursor:pointer; }
  .lr-fr{ position:absolute; left:5px; top:26px; height:430px; border-radius:var(--radius-envelope); overflow:hidden; background:var(--color-reel-8); }
  .lr-fr img,.lr-fr video{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; -webkit-user-drag:none; }
  .lr-fr img{ filter:brightness(var(--dim)) saturate(calc(.55 + var(--dim) * .45)); }
  .lr-fr video{ opacity:0; transition:opacity .4s; }
  .lr-fr video.is-ready{ opacity:1; }
  .lr-fr.is-gone img{ opacity:.25; }
  .lr-cell:not(.is-on):hover .lr-fr img{ filter:brightness(calc(var(--dim) + .22)) saturate(1); }
  .lr-cell.is-on .lr-fr{ box-shadow:var(--shadow-reel-9); }

  .is-big .lr-cell.is-on{ opacity:0; }
  .is-big .lr-cap,.is-big .lr-all,.is-big .lr-hint,.is-big .lr-top{ opacity:0; pointer-events:none; transition:opacity .3s; }
  .lr-cell.is-on .lr-fr img{ filter:none; }
  .lr-len{ position:absolute; right:10px; bottom:10px; padding:2px 8px; border-radius:var(--radius-pill); font-size:var(--font-size-12); font-variant-numeric:tabular-nums; background:var(--color-reel-10); color:var(--color-library-title); }
  .lr-heart{ position:absolute; left:12px; top:10px; font-size:var(--font-size-search-text); color:var(--color-library-accent); text-shadow:0 1px 6px var(--color-search-video); }
  .lr-cell:not(.is-on) .lr-len,.lr-cell:not(.is-on) .lr-heart{ display:none; }
  .lr-lead{ position:absolute; inset:26px 0; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:10px; font-size:var(--font-size-16); color:var(--color-table-dim); text-align:center; opacity:calc(.25 + var(--dim) * .75); }
  .lr-lead b{ font-size:var(--font-size-28); font-weight:300; color:var(--color-table-ink); line-height:1.25; max-width:170px; }

  .lr-cap{ position:absolute; left:0; right:0; display:flex; flex-direction:column; align-items:center; gap:0; z-index:var(--layer-letter-gutter); opacity:0; transform:translateY(8px); transition:opacity .3s,transform .4s var(--ease); pointer-events:none; }
  .lr-cap.is-on{ opacity:1; transform:none; pointer-events:auto; }
  .lr-cap h2,.lr-cap p{ text-shadow:0 2px 14px var(--color-search-video); }
  .lr-cap-more{ display:flex; flex-direction:column; align-items:center; gap:5px; max-width:760px; }
  .lr-cap-more:not(:empty){ margin-bottom:12px; }
  .lr-cap .lr-cap-prompt{ margin:0; font-size:var(--font-size-13); line-height:1.55; color:var(--color-table-skip); text-align:center; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .lr-cap .lr-cap-models{ margin:0; max-width:100%; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-cap.is-tight .lr-cap-prompt{ -webkit-line-clamp:1; }
  .lr-cap.is-tight .lr-cap-models,.lr-cap.is-tighter .lr-cap-more{ display:none; }
  .lr-cap small{ font-size:var(--font-size-12); color:var(--color-library-accent); font-variant-numeric:tabular-nums; }
  .lr-cap-text{ min-width:0; text-align:center; margin:4px 0 10px; }
  .lr-cap h2{ margin:0 auto; font-size:var(--font-size-21); font-weight:400; max-width:640px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lr-cap p{ margin:4px 0 0; font-size:var(--font-size-search-file); color:var(--color-table-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lr-acts{ display:flex; flex:none; align-items:center; gap:8px; }
  .lr-acts button{ height:38px; padding:0 18px; border-radius:var(--radius-pill); font-size:var(--font-size-13-5); color:var(--color-table-ink); background:var(--color-reel-5); white-space:nowrap; transition:background .2s,color .2s; }
  .lr-acts button:hover{ background:var(--color-table-key-hover); }
  .lr-acts button.is-main{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .lr-acts button.is-main:hover{ background:var(--color-reel-11); }
  .lr-acts button.is-quiet{ width:38px; padding:0; background:none; font-size:var(--font-size-news-list); color:var(--color-table-loading); }
  .lr-acts button.is-quiet:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .lr-acts button.is-loved{ color:var(--color-library-accent); }
  .lr-hint{ position:absolute; left:var(--library-edge,44px); bottom:14px; margin:0; padding:6px 12px; border-radius:var(--radius-pill); font-size:var(--font-size-studio-hint); color:var(--color-table-faint); background:var(--color-reel-12); z-index:var(--layer-4); white-space:nowrap; }
  @media (max-height:900px){.lr-hint{ display:none; }}
  .lr-more{ display:none; }.is-more .lr-more{ display:inline; color:var(--color-table-dim); }
  .lr-loading,.lr-empty{ position:absolute; left:0; right:0; top:42%; text-align:center; margin:0; color:var(--color-table-dim); font-size:var(--font-size-14); }
  .lr-loading{ display:none; }.is-loading .lr-loading{ display:block; }
  .lr-empty{ display:none; }.is-empty .lr-empty{ display:block; }
  .lr-empty h3{ margin:0 0 8px; font-size:var(--font-size-22); font-weight:300; color:var(--color-library-title); }
  .lr-empty p{ margin:0 auto; max-width:520px; line-height:1.6; }
  .is-empty .lr-all,.is-empty .lr-hint,.is-loading .lr-all,.is-loading .lr-hint,.is-empty .lr-stage,.is-loading .lr-stage{ display:none; }

  .lr-all{ position:absolute; left:max(150px,16%); right:max(150px,16%); bottom:44px; height:48px; z-index:var(--layer-letter-format); cursor:pointer; touch-action:none; }
  .lr-segs{ position:absolute; left:0; right:0; top:18px; height:8px; }
  .lr-segs i{ position:absolute; top:0; bottom:0; min-width:1px; border-radius:var(--radius-1); background:var(--color-reel-13); box-shadow:var(--shadow-reel-14); transition:background .2s; }
  .lr-all:hover .lr-segs i{ background:var(--color-reel-15); }
  .lr-months span{ position:absolute; top:33px; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); white-space:nowrap; font-variant-numeric:tabular-nums; }
  .lr-now{ position:absolute; top:8px; width:3px; height:28px; margin-left:-1.5px; border-radius:var(--radius-2); background:var(--color-library-accent); box-shadow:var(--shadow-reel-16); pointer-events:none; }
  .lr-tip{ position:absolute; bottom:46px; transform:translateX(-50%); padding:6px 13px; border-radius:var(--radius-pill); background:var(--color-reel-17); box-shadow:var(--shadow-reel-18); font-size:var(--font-size-12); color:var(--color-table-loading); white-space:nowrap; opacity:0; pointer-events:none; transition:opacity .15s; }
  .lr-tip.is-on{ opacity:1; }
  .lr-tip b{ margin-right:8px; font-weight:500; color:var(--color-library-title); }

  .lr-far{ position:absolute; left:0; right:0; top:84px; bottom:0; z-index:var(--layer-letter-menu); background:var(--color-reel-2); opacity:0; pointer-events:none; transform:scale(1.04); transition:opacity .35s,transform .45s var(--ease); }
  .lr-far.is-on{ opacity:1; pointer-events:auto; transform:none; }
  .lr-far-in{ position:absolute; inset:0; overflow-y:auto; padding:8px 44px 90px var(--library-edge,44px); scrollbar-width:thin; scrollbar-color:var(--color-reel-19) transparent; }
  .lr-far h3{ margin:26px 0 10px; font-size:var(--font-size-20); font-weight:300; color:var(--color-library-title); font-variant-numeric:tabular-nums; }
  .lr-far h3:first-child{ margin-top:4px; }
  .lr-far h3 span{ margin-left:10px; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-far-tiles{ display:flex; flex-wrap:wrap; gap:3px; }
  .lr-far-tiles button{ position:relative; height:108px; flex:none; border-radius:var(--radius-4); overflow:hidden; background:var(--color-reel-8); transition:transform .2s,box-shadow .2s; }
  .lr-far-tiles img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lr-far-tiles button:hover{ transform:scale(1.12); box-shadow:var(--shadow-reel-20); z-index:var(--layer-curate-veil); }
  .lr-float{ position:absolute; border-radius:var(--radius-14); overflow:hidden; background:var(--color-search-video); box-shadow:var(--shadow-reel-21); opacity:0; pointer-events:none; transition:opacity .2s; z-index:var(--layer-letter-gutter); }
  .lr-float.is-on{ opacity:1; }
  .lr-float video{ width:100%; height:100%; object-fit:cover; display:block; }

  .lr-big{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; align-items:center; justify-content:center; gap:64px; padding:60px; background:radial-gradient(60% 95% at 78% 50%,var(--color-reel-22) 0,var(--color-reel-23) 100%); backdrop-filter:blur(10px); opacity:0; pointer-events:none; transition:opacity .35s; }
  .lr-big.is-on{ opacity:1; pointer-events:auto; }
  .lr-big-screen{ flex:none; display:flex; }
  .lr-big-screen video{ display:block; border-radius:var(--radius-10); background:var(--color-search-video); box-shadow:var(--shadow-reel-24); transform-origin:50% 50%; }
  .lr-big-side{ flex:none; width:min(380px,30%); max-height:100%; display:flex; flex-direction:column; gap:26px; overflow-y:auto; scrollbar-width:none; user-select:text; text-shadow:0 1px 10px var(--color-reel-10); transform:translateX(-28px); opacity:0; transition:transform .7s var(--ease) .16s,opacity .5s .16s; }
  .lr-big.is-on .lr-big-side{ transform:none; opacity:1; }
  .lr-big-side header small{ display:flex; align-items:center; font-size:var(--font-size-12); color:var(--color-library-accent); font-variant-numeric:tabular-nums; }
  .lr-big-steps{ margin-left:auto; display:flex; gap:2px; }
  .lr-big-steps button{ width:30px; height:30px; border-radius:var(--radius-50pct); font-size:var(--font-size-studio-kind); line-height:1; color:var(--color-table-loading); transition:background .2s,color .2s; }
  .lr-big-steps button:hover{ background:var(--color-reel-25); color:var(--color-table-white); }
  .lr-big-steps button:disabled{ opacity:.25; pointer-events:none; }
  .lr-big-side h2{ margin:8px 0 6px; font-size:var(--font-size-wall-min); font-weight:300; line-height:1.25; overflow-wrap:anywhere; }
  .lr-big-side header p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-dim); line-height:1.5; }
  .lr-big-side h4{ display:flex; align-items:center; justify-content:space-between; margin:0 0 8px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }

  .lr-dos{ display:flex; flex-direction:column; }
  .lr-do{ position:relative; display:block; width:100%; padding:11px 34px 11px 0; text-align:left; border-top:1px solid var(--color-reel-26); transition:padding .35s var(--ease); }
  .lr-do:last-child{ border-bottom:1px solid var(--color-reel-26); }
  .lr-do:hover{ padding-left:8px; padding-right:26px; }
  .lr-do b{ display:block; font-size:var(--font-size-search-text); font-weight:400; color:var(--color-library-title); transition:color .2s; }
  .lr-do span{ display:block; margin-top:2px; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-do i{ position:absolute; right:4px; top:50%; transform:translateY(-50%); font-style:normal; font-size:var(--font-size-search-text); color:var(--color-reel-27); transition:color .2s; }
  .lr-do.is-main b,.lr-do:hover b,.lr-do:hover i{ color:var(--color-library-accent); }
  .lr-prompt{ margin:0; max-height:176px; overflow-y:auto; font-size:var(--font-size-13-5); line-height:1.65; color:var(--color-reel-28); white-space:pre-wrap; scrollbar-width:none; -webkit-mask-image:linear-gradient(var(--color-search-video) calc(100% - 28px),transparent); mask-image:linear-gradient(var(--color-search-video) calc(100% - 28px),transparent); padding-bottom:20px; }
  .lr-none{ margin:0; font-size:var(--font-size-13); color:var(--color-table-faint); }
  .lr-cap-gone{ align-self:center; padding:0 6px; font-size:var(--font-size-search-file); color:var(--color-reel-29); }
  .lr-gone{ margin:0; padding:2px 0 0; font-size:var(--font-size-13); line-height:1.6; color:var(--color-table-loading); }
  .lr-gone b{ display:block; margin-bottom:4px; font-size:var(--font-size-14); font-weight:600; color:var(--color-reel-29); }
  .lr-link{ font-size:var(--font-size-search-file); letter-spacing:0; color:var(--color-library-accent); }
  .lr-link:hover{ color:var(--color-table-white); }
  .lr-models{ display:flex; flex-direction:column; align-items:flex-start; gap:5px; }
  .lr-models span,.lr-models button{ max-width:100%; font-size:var(--font-size-13-5); color:var(--color-reel-28); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .2s; }
  .lr-models button:hover{ color:var(--color-library-accent); }

  .lr-big-side{ padding-bottom:34px; -webkit-mask-image:linear-gradient(var(--color-search-video) calc(100% - 34px),transparent); mask-image:linear-gradient(var(--color-search-video) calc(100% - 34px),transparent); }
  .lr-model{ display:flex; align-items:baseline; gap:14px; max-width:100%; }
  .lr-model>span,.lr-model>button:first-child{ min-width:0; }
  .lr-models .lr-model-do{ flex:none; font-size:var(--font-size-12); color:var(--color-table-faint); }
  .lr-models .lr-model-do:hover{ color:var(--color-library-accent); }
  .lr-models button:disabled{ opacity:.4; pointer-events:none; }
  .lr-words{ display:flex; flex-wrap:wrap; gap:6px 18px; }
  .lr-words button,.lr-words a{ font-size:var(--font-size-13-5); color:var(--color-reel-28); text-decoration:none; transition:color .2s; }
  .lr-words button:hover,.lr-words a:hover,.lr-words button.is-now{ color:var(--color-library-accent); }
  .lr-words button:disabled{ opacity:.4; pointer-events:none; }
  .lr-tags{ display:flex; flex-wrap:wrap; gap:4px 14px; margin:0 0 6px; font-size:var(--font-size-13-5); color:var(--color-reel-28); }
  .lr-tags span::before{ content:"#"; color:var(--color-table-faint); }
  .lr-notes{ margin:0; font-size:var(--font-size-13-5); line-height:1.65; color:var(--color-reel-28); white-space:pre-wrap; }
  .lr-path{ margin:0 0 8px; font-size:var(--font-size-search-file); line-height:1.55; color:var(--color-table-dim); overflow-wrap:anywhere; }
  .lr-note-form{ display:flex; flex-direction:column; gap:8px; }
  .lr-note-form input,.lr-note-form textarea{ width:100%; box-sizing:border-box; border:0; border-radius:var(--radius-10); background:var(--color-reel-5); box-shadow:none; outline:0; font:inherit; font-size:var(--font-size-13-5); color:var(--color-library-title); text-shadow:none; }
  .lr-note-form input{ height:40px; padding:0 14px; }
  .lr-note-form textarea{ min-height:84px; padding:10px 14px; line-height:1.6; resize:vertical; }
  .lr-note-form input:focus,.lr-note-form textarea:focus{ background:var(--color-table-pick-hover); }
  .lr-note-form div{ display:flex; gap:18px; }
  .lr-note-form div button{ font-size:var(--font-size-13); color:var(--color-table-loading); }
  .lr-note-form div .lr-link{ color:var(--color-library-accent); }
  .lr-big-side footer{ display:flex; gap:20px; }
  .lr-big-side footer button{ font-size:var(--font-size-search-file); color:var(--color-table-dim); transition:color .2s; }
  .lr-big-side footer button:hover{ color:var(--color-table-white); }
  .lr-big-side footer button.is-loved{ color:var(--color-library-accent); }
  .lr-big-side footer button.is-risky:hover{ color:var(--color-reel-29); }
  @media (max-height:760px){.lr-big{ gap:44px; padding:36px; }.lr-big-side{ gap:18px; }.lr-prompt{ max-height:110px; }}

  @media (max-width:1500px){.lr-find{ width:300px; left:46%; }.lr-find:focus-within{ width:340px; }.lr-tools button{ padding:0 11px; }}

  .lr-tools .lr-choose{ display:none; }
  .library-reel:has(.lr-far.is-on) .lr-tools .lr-choose{ display:block; }
  .is-choosing .lr-tools .lr-choose{ color:var(--color-library-accent); }
  .lr-far-month{ margin-left:18px; font-size:var(--font-size-search-file); display:none; }
  .is-choosing .lr-far-month{ display:inline; }
  .is-choosing .lr-far-tiles button:hover{ transform:none; box-shadow:none; }
  .is-choosing.has-chosen .lr-far-tiles button:not(.is-chosen) img{ opacity:.38; }
  .lr-far-tiles img{ transition:opacity .2s; }
  .lr-far-tiles button.is-chosen::after{ content:"✓"; position:absolute; right:5px; top:5px; width:20px; height:20px; border-radius:var(--radius-50pct); background:var(--color-library-accent); color:var(--color-reel-30); font-size:var(--font-size-12); font-weight:700; line-height:20px; text-align:center; }
  .is-choosing .lr-far-in{ padding-bottom:150px; }
  .lr-sel{ position:absolute; left:0; right:0; bottom:0; z-index:var(--layer-studio-words); padding:70px 44px 26px var(--library-edge,44px); background:linear-gradient(transparent,var(--color-reel-31) 55%); opacity:0; transform:translateY(12px); pointer-events:none; transition:opacity .3s,transform .45s var(--ease); }
  .is-choosing .lr-sel{ opacity:1; transform:none; }
  .lr-sel-line{ display:flex; flex-wrap:wrap; align-items:baseline; gap:8px 26px; pointer-events:auto; }
  .lr-sel-line b{ margin-right:10px; font-size:var(--font-size-news-list); font-weight:300; color:var(--color-library-title); font-variant-numeric:tabular-nums; }
  .lr-sel-line button{ font-size:var(--font-size-14); color:var(--color-reel-28); transition:color .2s; }
  .lr-sel-line button:hover,.lr-sel-line button.is-now{ color:var(--color-library-accent); }
  .lr-sel-line button.is-risky:hover{ color:var(--color-reel-29); }
  .lr-sel-line button:disabled{ opacity:.35; pointer-events:none; }
  .lr-sel-line button[data-lr-act="sel-clear"]{ margin-left:auto; color:var(--color-table-faint); }
  .lr-sel-menu{ display:flex; flex-wrap:wrap; align-items:baseline; gap:6px 24px; margin-bottom:16px; pointer-events:auto; }
  .lr-sel-menu h4{ flex-basis:100%; margin:0 0 4px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }
  .lr-sel-menu p{ margin:0; font-size:var(--font-size-13); color:var(--color-table-dim); }
  .lr-sel-menu button{ font-size:var(--font-size-search-text); color:var(--color-library-title); transition:color .2s; }
  .lr-sel-menu button:hover{ color:var(--color-library-accent); }

  .is-folders .lr-cap,.is-folders .lr-all,.is-folders .lr-hint,.is-folders .lr-top{ opacity:0; pointer-events:none; transition:opacity .3s; }
`;
