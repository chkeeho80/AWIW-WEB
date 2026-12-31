import {css} from 'lit';
export const styles = css`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; }

  .library-dial{ position:absolute; inset:0; overflow:clip; background:var(--color-table-stage); color:var(--color-table-ink); font-size:var(--font-size-13); isolation:isolate; user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }
  .library-dial svg{ fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; flex:none; }
  .ld-stage{ position:absolute; left:0; top:0; height:1080px; transform-origin:0 0; overflow:clip; --ease:cubic-bezier(.2,.9,.2,1); }
  .ld-tint{ position:absolute; inset:-12%; background:center/cover; filter:blur(90px) saturate(1.25) brightness(.36); opacity:0; transition:opacity 1.2s; }
  .ld-tint.is-in{ opacity:.9; }
  .ld-glow{ position:absolute; inset:0; background:radial-gradient(900px 620px at 50% 86%,var(--color-dial-1),var(--color-dial-2) 78%),linear-gradient(var(--color-dial-3),var(--color-dial-1) 26%,var(--color-dial-1) 70%,var(--color-dial-4)); }
  .ld-arc{ position:absolute; left:50%; top:1440px; width:0; height:0; pointer-events:none; }
  .ld-arc::before,.ld-arc::after{ content:""; position:absolute; border-radius:var(--radius-50pct); }
  .ld-arc::before{ left:-1100px; top:-1100px; width:2200px; height:2200px; border:1px solid var(--color-table-source-line); }
  .ld-arc::after{ left:-1226px; top:-1226px; width:2452px; height:2452px; border:1px dotted var(--color-records-2); }
  .ld-loading{ position:absolute; left:0; right:0; top:46%; margin:0; text-align:center; color:var(--color-table-loading); font-size:var(--font-size-14); }

  .ld-top{ position:absolute; left:0; right:0; top:20px; display:flex; justify-content:center; z-index:var(--layer-studio-words); pointer-events:none; }
  .ld-top>*{ pointer-events:auto; }

  .ld-crumb{ position:absolute; left:var(--library-edge,28px); top:44px; z-index:var(--layer-table-pick); white-space:nowrap; transition:opacity .3s; }
  .library-dial:has(.ld-stage.is-detail) .ld-crumb{ opacity:0; pointer-events:none; }

  .ld-show{ position:absolute; inset:0; z-index:var(--layer-studio-notice); padding:96px 44px 60px var(--library-edge,44px); background:var(--color-dial-5); backdrop-filter:blur(12px); opacity:0; pointer-events:none; overflow-y:auto; transition:opacity .35s; }
  .ld-show.is-on{ opacity:1; pointer-events:auto; }
  .ld-show-in{ transform:translateY(-14px); opacity:0; transition:transform .55s cubic-bezier(.2,.9,.2,1) .06s,opacity .4s .06s; }
  .ld-show.is-on .ld-show-in{ transform:none; opacity:1; }
  .ld-show header small{ font-size:var(--font-size-12); font-weight:600; letter-spacing:.04em; color:var(--color-library-accent); }
  .ld-show h2{ margin:8px 0 34px; font-size:var(--font-size-30); font-weight:300; color:var(--color-library-title); }
  .ld-show-cols{ display:flex; flex-wrap:wrap; gap:34px 72px; }
  .ld-show-cols section{ min-width:220px; max-width:360px; }
  .ld-show-cols section:first-child{ max-width:none; }
  .ld-show-cols h4{ margin:0 0 10px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }
  .ld-show-cols h4.is-next{ margin-top:26px; }
  .ld-show-cols p{ margin:0; font-size:var(--font-size-13-5); color:var(--color-table-dim); }

  .ld-show-scroll{ columns:2 220px; column-gap:64px; }
  .ld-show-scroll .ld-show-line{ break-inside:avoid; }
  .ld-show-line{ display:flex; align-items:baseline; gap:12px; width:100%; padding:7px 0; text-align:left; font-size:var(--font-size-16); color:var(--color-reel-28); transition:color .2s,padding .35s cubic-bezier(.2,.9,.2,1); }
  .ld-show-line:hover{ color:var(--color-table-white); padding-left:6px; }
  .ld-show-line.is-now{ color:var(--color-library-accent); }
  .ld-show-line span{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-show-line em{ flex:none; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-faint); font-variant-numeric:tabular-nums; }
  .ld-show-close{ position:absolute; right:20px; top:16px; width:40px; height:40px; border-radius:var(--radius-50pct); font-size:var(--font-size-search-text); color:var(--color-table-dim); transition:color .2s,background .2s; }
  .ld-show-close:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .ld-find{ display:flex; align-items:center; gap:10px; width:460px; height:46px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-reel-3); backdrop-filter:blur(18px); box-shadow:var(--shadow-reel-4); color:var(--color-table-dim); transition:width .45s var(--ease),color .3s; }
  .ld-find svg{ width:16px; height:16px; }
  .ld-find:focus-within{ width:560px; color:var(--color-library-accent); }
  .ld-find input{ flex:1; min-width:0; height:44px; padding:0; background:none; border:0; border-radius:0; outline:0; box-shadow:none; font:inherit; color:var(--color-library-title); }
  .ld-find input::placeholder{ color:var(--color-table-faint); }
  .ld-find-n{ font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-side{ position:absolute; right:30px; top:26px; z-index:var(--layer-studio-words); display:flex; gap:4px; }
  .ld-side button{ height:34px; padding:0 14px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-table-dim); white-space:nowrap; transition:color .2s,background .2s; }
  .ld-side button:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .ld-side i{ font-style:normal; color:var(--color-library-accent); margin-left:3px; }
  .ld-find-n button{ color:var(--color-library-accent); text-decoration:underline; text-underline-offset:3px; }

  .ld-scrub{ position:absolute; left:50%; top:86px; z-index:var(--layer-letter-gutter); display:flex; align-items:center; gap:14px; transform:translateX(-50%); font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-scrub b{ font-weight:500; color:var(--color-library-title); }
  .ld-scrub-bar{ position:relative; width:300px; height:22px; cursor:pointer; }
  .ld-scrub-bar::before{ content:""; position:absolute; left:0; right:0; top:10px; height:2px; border-radius:var(--radius-2); background:var(--color-records-2); }
  .ld-scrub-bar i{ position:absolute; top:5px; left:0; width:12px; height:12px; margin-left:-6px; border-radius:var(--radius-50pct); background:var(--color-library-accent); box-shadow:var(--shadow-dial-6); }
  .ld-scrub-n{ font-variant-numeric:tabular-nums; color:var(--color-table-faint); min-width:52px; }

  .ld-ring{ position:absolute; inset:0; z-index:var(--layer-curate-veil); touch-action:none; }
  .ld-rc{ position:absolute; left:-60px; top:-84px; width:120px; transform-origin:60px 84px; will-change:transform,opacity; text-align:center; }
  .ld-rc-img{ position:relative; display:block; width:120px; height:168px; border-radius:var(--radius-envelope); overflow:hidden; background:var(--c,var(--color-library-empty-card)); box-shadow:var(--shadow-dial-7); transition:box-shadow .3s; }
  .ld-rc-img img{ display:block; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity .5s; pointer-events:none; }
  .ld-rc-img img.is-in{ opacity:1; }
  .ld-rc-img b{ position:absolute; left:11px; right:11px; top:84px; font-weight:500; font-size:var(--font-size-13); line-height:1.3; color:var(--color-dial-8); text-align:left; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
  .ld-rc-name{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; height:28px; margin-top:8px; font-size:var(--font-size-studio-hint); line-height:14px; color:var(--color-dial-9); overflow-wrap:anywhere; transition:color .3s; }
  .ld-rc:hover .ld-rc-img{ box-shadow:var(--shadow-dial-10); }
  .ld-rc.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-11); }
  .ld-rc.is-front .ld-rc-name{ color:var(--color-table-white); }
  .ld-rc.is-gone .ld-rc-img{ opacity:.4; }
  .ld-ring.is-finding .ld-rc:not(.is-hit){ filter:brightness(.3); }
  .ld-ring.is-finding .ld-rc.is-hit .ld-rc-img{ box-shadow:var(--shadow-dial-12); }
  .ld-ring.is-finding .ld-rc.is-hit .ld-rc-name{ color:var(--color-library-accent); }
  .ld-rc.is-pic .ld-rc-img{ height:150px; border-radius:var(--radius-table-tile); }

  .ld-hero{ position:absolute; left:50%; top:492px; width:240px; height:336px; margin-left:-120px; z-index:var(--layer-curate-count); }
  .ld-hero-card{ position:absolute; inset:0; border-radius:var(--radius-7); overflow:hidden; background:var(--c,var(--color-library-empty-card)) center/cover; box-shadow:var(--shadow-dial-13); cursor:pointer; transition:box-shadow .3s; }
  .ld-hero-card:hover{ box-shadow:var(--shadow-dial-14); }
  .ld-hero-card b{ position:absolute; left:22px; right:20px; bottom:22px; font-size:var(--font-size-22); font-weight:300; line-height:1.25; overflow-wrap:anywhere; white-space:pre-line; }
  .ld-hero-text{ position:absolute; left:50%; width:800px; margin-left:-400px; top:842px; z-index:var(--layer-curate-count); text-align:center; pointer-events:none; }
  .ld-hero-text small{ display:block; font-size:var(--font-size-11); letter-spacing:.12em; color:var(--color-library-accent); }
  .ld-hero-text h1{ display:block; line-height:1.17; margin:5px 0 3px; font-size:var(--font-size-dial-title); font-weight:400; letter-spacing:-.015em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--color-library-title); }
  .ld-hero-text p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-hero-text p em{ font-style:normal; color:var(--color-library-accent); }
  .ld-hero-text>*{ animation:ld-up .6s var(--ease) backwards; }
  .ld-hero-text>:nth-child(2){ animation-delay:.06s; }.ld-hero-text>:nth-child(3){ animation-delay:.12s; }
  @keyframes ld-up{from{ opacity:0; transform:translateY(12px); }}

  .ld-back{ position:absolute; left:50%; margin-left:-490px; top:650px; z-index:var(--layer-4); display:flex; align-items:center; gap:16px; text-align:left; opacity:0; pointer-events:none; transform:translateX(30px); transition:opacity .5s,transform .7s var(--ease); }
  .ld-stage.is-detail .ld-back{ opacity:1; pointer-events:auto; transform:none; }
  .ld-back span{ flex:none; width:86px; height:120px; border-radius:var(--radius-envelope); background:var(--color-dial-15) center/cover; box-shadow:var(--shadow-dial-16); transition:transform .4s var(--ease); }
  .ld-back:hover span{ transform:scale(1.05); }
  .ld-back small{ display:block; font-size:var(--font-size-11); letter-spacing:.1em; color:var(--color-table-dim); }
  .ld-back b{ display:block; max-width:170px; margin:4px 0 8px; font-size:var(--font-size-search-text); font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-back em{ font-style:normal; font-size:var(--font-size-12); color:var(--color-library-accent); }

  .ld-panel{ position:absolute; left:50%; margin-left:210px; top:496px; width:430px; z-index:var(--layer-4); opacity:0; pointer-events:none; }
  .ld-stage.is-detail .ld-panel{ opacity:1; pointer-events:auto; }
  .ld-panel>*{ opacity:0; transform:translateX(-14px); transition:opacity .5s,transform .6s var(--ease); }
  .ld-stage.is-detail .ld-panel>*{ opacity:1; transform:none; transition-delay:calc(.25s + var(--k,0) * 60ms); }
  .ld-have{ display:flex; align-items:center; gap:7px; font-size:var(--font-size-search-file); color:var(--color-library-accent); }
  .ld-have svg{ width:14px; height:14px; }
  .ld-have.is-gone{ color:var(--color-dial-17); }
  .ld-facts{ display:flex; gap:24px; margin-top:12px; padding:11px 0; border-top:1px solid var(--color-reel-26); border-bottom:1px solid var(--color-reel-26); }
  .ld-facts div{ font-size:var(--font-size-studio-hint); color:var(--color-table-dim); line-height:1.6; white-space:nowrap; min-width:0; overflow:hidden; text-overflow:ellipsis; }
  .ld-facts b{ display:block; font-size:var(--font-size-14); font-weight:400; color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; }
  .ld-h{ margin:14px 0 8px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); }
  .ld-file{ display:block; width:100%; margin-top:12px; padding:0; text-align:left; background:none; border:0; color:inherit; cursor:copy; min-width:0; }
  .ld-file small{ display:block; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); margin-bottom:3px; }
  .ld-file b{ display:block; font-size:var(--font-size-13); font-weight:400; color:var(--color-library-title); overflow-wrap:anywhere; transition:color .18s ease; }
  .ld-file span{ display:block; margin-top:2px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); overflow-wrap:anywhere; line-height:1.45; }
  .ld-file:hover b,.ld-file:focus-visible b{ color:var(--color-library-accent); }
  .ld-words{ display:flex; flex-wrap:wrap; gap:6px; }
  .ld-words button{ max-width:200px; padding:5px 10px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-dial-18); background:var(--color-reel-5); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:background .2s,color .2s; }
  .ld-words button:hover{ background:var(--color-library-accent); color:var(--color-table-dark); }
  .ld-none{ font-size:var(--font-size-12); color:var(--color-table-faint); }
  .ld-acts{ display:flex; flex-wrap:wrap; gap:8px; margin-top:18px; }
  .ld-acts button,.ld-acts a{ display:flex; align-items:center; height:38px; padding:0 16px; border-radius:var(--radius-pill); font-size:var(--font-size-13); color:var(--color-table-ink); text-decoration:none; white-space:nowrap; box-shadow:var(--shadow-dial-19); transition:background .2s; }
  .ld-acts button:hover,.ld-acts a:hover{ background:var(--color-reel-26); }
  .ld-acts .is-main{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; box-shadow:none; }
  .ld-acts .is-main:hover{ background:var(--color-dial-20); }
  .ld-note{ display:flex; align-items:flex-start; gap:10px; margin-top:14px; }
  .ld-note label{ display:block; min-width:0; }
  .ld-note span{ display:block; margin-bottom:6px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); }
  .ld-note span i{ font-style:normal; color:var(--color-library-accent); letter-spacing:0; }
  .ld-str{ flex:none; width:96px; }
  .ld-memo{ flex:1; }

  .ld-note :is(input,textarea){ display:block; width:100%; height:38px; min-height:0; margin:0; padding:9px 12px; border:0; border-radius:var(--radius-9); outline:0; box-shadow:none; background:var(--color-dial-21); font:inherit; font-size:var(--font-size-13); line-height:20px; color:var(--color-library-title); resize:none; user-select:text; transition:background .2s; }
  .ld-note :is(input,textarea):hover{ background:var(--color-reel-5); }
  .ld-note :is(input,textarea):focus{ background:var(--color-reel-25); box-shadow:var(--shadow-table-input-active); }
  .ld-note input{ font-variant-numeric:tabular-nums; appearance:textfield; -moz-appearance:textfield; }
  .ld-note input::-webkit-inner-spin-button{ display:none; }
  .ld-note :is(input,textarea)::placeholder{ color:var(--color-dial-22); }
  .ld-memo textarea:focus{ height:78px; }
  .ld-memo textarea{ scrollbar-width:none; overflow:hidden; }
  .ld-memo textarea:focus{ overflow:auto; }
  .ld-foot{ display:flex; align-items:center; gap:9px; margin-top:14px; font-size:var(--font-size-12); color:var(--color-table-dim); }
  .ld-foot i{ font-style:normal; color:var(--color-table-dot); }
  .ld-foot button{ color:var(--color-table-loading); transition:color .2s; }
  .ld-foot button:hover{ color:var(--color-table-white); text-decoration:underline; text-underline-offset:3px; }
  .ld-foot button[data-ld-act=delete]:hover,.ld-foot button[data-ld-act=record]:hover{ color:var(--color-dial-23); }
  .ld-busy{ color:var(--color-library-accent); }
  .ld-busy::before{ content:""; display:inline-block; width:7px; height:7px; margin-right:8px; border-radius:var(--radius-50pct); background:var(--color-library-accent); }
  @container style(--motion:full) { .ld-busy::before { animation:ld-pulse 1.1s ease-in-out infinite; } }
  @keyframes ld-pulse{50%{ opacity:.25; }}
  .ld-rc.is-ghost{ cursor:default; }
  .ld-rc.is-ghost .ld-rc-img{ background:var(--color-dial-24); box-shadow:var(--shadow-dial-25); }
  .ld-rc.is-ghost.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-26); }
  @container style(--motion:full) { .ld-rc.is-ghost.is-front .ld-rc-img { animation:ld-breathe 2.6s ease-in-out infinite; } }
  .ld-rc.is-ghost .ld-rc-img b{ top:52px; left:14px; right:14px; text-align:center; font-weight:400; font-size:var(--font-size-12); color:var(--color-table-loading); }

  .ld-sheet{ position:absolute; right:0; top:0; bottom:0; width:520px; z-index:var(--layer-9); display:flex; flex-direction:column; padding:26px 0 0; background:var(--color-dial-27); backdrop-filter:blur(26px); box-shadow:var(--shadow-dial-28); transform:translateX(104%); transition:transform .55s var(--ease); user-select:text; }
  .ld-sheet.is-on{ transform:none; }
  .ld-sheet header{ display:flex; align-items:flex-start; justify-content:space-between; padding:0 30px; }
  .ld-sheet small{ font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-sheet h3{ margin:4px 0 0; font-size:var(--font-size-dial-title); font-weight:300; letter-spacing:-.02em; color:var(--color-library-title); }
  .ld-sheet h3 i{ font-style:normal; font-size:var(--font-size-14); color:var(--color-library-accent); }
  .ld-sheet header button{ width:36px; height:36px; border-radius:var(--radius-50pct); color:var(--color-table-loading); display:grid; place-items:center; }
  .ld-sheet header button:hover{ background:var(--color-reel-5); color:var(--color-table-white); }
  .ld-sheet-find{ display:block; margin:18px 30px 6px; }
  .ld-sheet-find input{ width:100%; height:40px; padding:0 14px; border:0; border-radius:var(--radius-10); outline:0; box-shadow:none; background:var(--color-dial-21); font:inherit; font-size:var(--font-size-13); color:var(--color-library-title); }
  .ld-sheet-find input:focus{ background:var(--color-reel-25); box-shadow:var(--shadow-table-input-active); }
  .ld-sheet-list{ flex:1; min-height:0; overflow-y:auto; padding:4px 18px 30px; scrollbar-width:thin; }
  .ld-sheet-list h4{ position:sticky; top:0; margin:0; padding:16px 12px 7px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.06em; color:var(--color-table-dim); background:linear-gradient(var(--color-dial-29) 70%,transparent); }
  .ld-sheet-list h4 i{ font-style:normal; color:var(--color-dial-30); margin-left:4px; }
  .ld-sheet-list .ld-none{ padding:24px 12px; }
  .ld-aux{ display:flex; align-items:baseline; justify-content:space-between; gap:16px; width:100%; padding:8px 12px; border-radius:var(--radius-8); text-align:left; transition:background .15s; }
  .ld-aux:hover{ background:var(--color-records-3); }
  .ld-aux b{ min-width:0; font-weight:400; font-size:var(--font-size-13-5); color:var(--color-dial-18); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-aux span{ flex:none; font-size:var(--font-size-12); color:var(--color-table-faint); font-variant-numeric:tabular-nums; }
  .ld-aux.is-gone b{ color:var(--color-table-dim); }.ld-aux.is-gone span{ color:var(--color-dial-17); }
  .ld-stage.is-detail .ld-hero-text{ width:380px; margin-left:-190px; }
  .ld-stage.is-detail .ld-hero-text h1{ font-size:var(--font-size-studio-kind); line-height:1.25; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }

  .ld-strip{ position:absolute; left:0; right:0; bottom:0; height:138px; z-index:var(--layer-letter-gutter); display:flex; align-items:flex-end; gap:7px; padding:0 60px 22px; overflow-x:auto; scrollbar-width:none; scroll-behavior:smooth; transition:opacity .5s; mask-image:linear-gradient(90deg,transparent,var(--color-search-video) 70px,var(--color-search-video) calc(100% - 70px),transparent); }
  .ld-strip::-webkit-scrollbar{ display:none; }
  .ld-stage.is-detail .ld-strip{ opacity:.25; pointer-events:none; }
  .ld-strip::before,.ld-strip::after{ content:""; flex:none; width:calc(50% - 90px); height:1px; }
  .ld-sg{ flex:none; display:flex; flex-direction:column; gap:14px; margin-right:13px; }
  .ld-sg small{ font-size:var(--font-size-11); color:var(--color-table-faint); white-space:nowrap; transition:color .3s; }
  .ld-sg.is-on small{ color:var(--color-library-accent); }
  .ld-sg div{ display:flex; gap:5px; align-items:flex-end; }
  .ld-sb{ position:relative; flex:none; width:54px; height:76px; border-radius:var(--radius-4); overflow:hidden; background:var(--c,var(--color-library-empty-card)); box-shadow:var(--shadow-dial-31); opacity:.55; transform-origin:50% 100%; transition:transform .45s var(--ease),opacity .3s,box-shadow .3s; }
  .ld-sb img{ display:block; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity .5s; }
  .ld-sb img.is-in{ opacity:1; }
  .ld-sb i{ position:absolute; inset:auto 5px 5px 5px; font-style:normal; font-size:var(--font-size-9-5); line-height:1.2; color:var(--color-dial-32); text-align:left; overflow-wrap:anywhere; max-height:46px; overflow:hidden; }
  .ld-sb:hover{ opacity:1; transform:translateY(-5px) scale(1.07); }
  .ld-sb.is-on{ opacity:1; transform:translateY(-6px) scale(1.1); box-shadow:var(--shadow-dial-33); }

  .ld-vacant{ position:absolute; left:50%; top:330px; z-index:var(--layer-table-pick); display:flex; align-items:flex-end; gap:28px; transform:translate(-50%,20px); opacity:0; pointer-events:none; transition:opacity .5s,transform .7s var(--ease); white-space:nowrap; }
  .ld-vacant.is-on{ opacity:1; pointer-events:auto; transform:translate(-50%,0); }
  .ld-vacant-slot{ width:120px; height:168px; border-radius:var(--radius-envelope); border:1px dashed var(--color-dial-34); animation:ld-breathe 2.6s ease-in-out infinite; }
  @keyframes ld-breathe{50%{ box-shadow:var(--shadow-dial-35); border-color:var(--color-library-accent); }}
  .ld-vacant h3{ margin:0 0 8px; font-size:var(--font-size-wall-min); font-weight:300; letter-spacing:-.02em; color:var(--color-library-title); max-width:640px; white-space:normal; }
  .ld-vacant p{ margin:0 0 18px; color:var(--color-table-loading); font-size:var(--font-size-14); line-height:1.6; }
  .ld-vacant button{ height:40px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .ld-stage.is-vacant :is(.ld-ring,.ld-hero,.ld-hero-text,.ld-scrub){ opacity:.12; transition:opacity .5s; }
  @container style(--motion:reduced){.ld-hero-text>*,.ld-vacant-slot{ animation:none; }}

  .ld-side button.is-on{ color:var(--color-table-dark); background:var(--color-library-accent); }
  .library-dial.is-picking .ld-stage.is-detail .ld-tray{ display:none; }
  .ld-rc-img u{ position:absolute; right:7px; top:7px; width:22px; height:22px; border-radius:var(--radius-50pct); background:var(--color-library-accent) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23141412' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 12.5 4 4 8-9'/%3E%3C/svg%3E") center/14px no-repeat; transform:scale(0); transition:transform .3s var(--ease); }
  .ld-rc.is-picked .ld-rc-img u{ transform:none; }
  .ld-rc.is-picked .ld-rc-img,.ld-rc.is-picked.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-36); }
  .library-dial.is-picking .ld-rc:not(.is-picked) .ld-rc-img{ filter:brightness(.72); }
  .ld-tray{ position:absolute; left:50%; top:124px; z-index:var(--layer-studio-words); display:flex; align-items:center; gap:4px; height:44px; padding:0 8px 0 20px; border-radius:var(--radius-pill); background:var(--color-dial-37); backdrop-filter:blur(18px); box-shadow:var(--shadow-dial-38); white-space:nowrap; opacity:0; pointer-events:none; transform:translate(-50%,-10px); transition:opacity .3s,transform .5s var(--ease); }
  .ld-tray.is-on{ opacity:1; pointer-events:auto; transform:translate(-50%,0); }
  .ld-tray b{ margin-right:10px; font-weight:500; font-size:var(--font-size-13); color:var(--color-library-accent); }
  .ld-tray i{ width:1px; height:16px; margin:0 6px; background:var(--color-wave-14); }
  .ld-tray button{ height:30px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-dial-18); transition:background .2s,color .2s; }
  .ld-tray button:hover{ background:var(--color-reel-25); }
  .ld-tray button.is-risky:hover{ color:var(--color-dial-23); }
  .ld-tray button:disabled{ opacity:.35; pointer-events:none; }
  .ld-aux.is-open{ background:var(--color-records-3); }
  .ld-aux-more{ padding:2px 12px 12px; }
  .ld-aux-more small{ display:block; font-size:var(--font-size-studio-hint); line-height:1.5; color:var(--color-table-faint); overflow-wrap:anywhere; }
  .ld-aux-more .ld-foot{ margin-top:8px; }
  .ld-sheet-bar{ display:flex; align-items:center; justify-content:space-between; margin:18px 30px 8px; }
  .ld-sheet-bar button{ font-size:var(--font-size-search-file); color:var(--color-table-dim); transition:color .2s; }
  .ld-sheet-bar button:hover{ color:var(--color-table-white); }
  .ld-sheet-bar .ld-add{ display:flex; align-items:center; gap:7px; height:36px; padding:0 16px 0 12px; border-radius:var(--radius-pill); background:var(--color-library-accent); color:var(--color-table-dark); font-size:var(--font-size-13); font-weight:600; }
  .ld-sheet-bar .ld-add:hover{ color:var(--color-table-dark); background:var(--color-dial-20); }
  .ld-sheet-bar .ld-add:disabled{ opacity:.5; }
  .ld-src{ padding:13px 12px 12px; border-top:1px solid var(--color-table-source-line); display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:14px; }
  .ld-src-head{ display:flex; align-items:baseline; gap:14px; justify-content:flex-start; }
  .ld-src-head b{ min-width:0; font-weight:500; font-size:var(--font-size-14); color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-src-head em{ flex:none; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-loading); font-variant-numeric:tabular-nums; margin-left:auto; }
  .ld-src small{ display:block; margin-top:2px; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; direction:rtl; text-align:left; }
  .ld-src p{ margin:6px 0 0; font-size:var(--font-size-12); color:var(--color-table-dim); grid-row:3; grid-column:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-src.is-running p{ color:var(--color-library-accent); }.ld-src.is-error p{ color:var(--color-dial-17); }.ld-src.is-paused p{ color:var(--color-dial-39); }
  .ld-src u{ display:block; height:2px; margin-top:8px; border-radius:var(--radius-2); background:var(--color-reel-25); overflow:hidden; text-decoration:none; grid-row:4; grid-column:1/-1; }
  .ld-src u s{ display:block; height:100%; background:var(--color-library-accent); transition:width .6s; }
  .ld-src .ld-foot{ grid-row:3; grid-column:2; margin-top:6px; flex-wrap:nowrap; opacity:0; transition:opacity .2s; }
  .ld-src:is(:hover,:focus-within,.is-asking,.is-running,.is-paused,.library-dial.is-error) .ld-foot{ opacity:1; }
  .ld-foot button.is-risky:hover{ color:var(--color-dial-23); }
  .ld-foot button:disabled{ opacity:.4; pointer-events:none; }
  .ld-src-gone{ display:flex; align-items:center; justify-content:space-between; gap:14px; margin:6px 12px 14px; font-size:var(--font-size-search-file); line-height:1.5; color:var(--color-dial-17); }
  .ld-src-gone button{ flex:none; height:30px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-dial-17); box-shadow:var(--shadow-dial-40); }
  .ld-src-gone button:hover{ background:var(--color-dial-41); }
  .ld-src-head,.ld-src small{ grid-column:1/-1; }
  .ld-src.is-asking .ld-foot{ grid-row:4; grid-column:1/-1; flex-wrap:wrap; }
  .ld-class{ margin-top:10px; padding-top:10px; border-top:1px solid var(--color-reel-5); }
  .ld-class small{ display:block; margin-bottom:8px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-class-row{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .ld-class-row.is-sub{ margin-top:8px; }
  .ld-class-row span{ margin-right:4px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-class-row button{ height:28px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-table-folder); box-shadow:var(--shadow-dial-42); transition:background .2s,color .2s; }
  .ld-class-row button:hover{ background:var(--color-reel-5); }
  .ld-class-row button.is-on{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; box-shadow:none; }
  .ld-class-err{ display:block; margin-top:8px; font-size:var(--font-size-12); color:var(--color-dial-17); }
  .ld-class .ld-foot{ margin-top:10px; }
  .ld-stage.is-detail:has(.ld-panel .ld-class) .ld-strip{ opacity:0; }
  .ld-src p b{ font-weight:400; color:var(--color-library-accent); }
  .ld-src-head i{ flex:none; font-style:normal; font-size:var(--font-size-11); color:var(--color-library-accent); white-space:nowrap; }
  .ld-vacant small{ display:block; margin-bottom:6px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-library-accent); }
  .ld-vacant-acts{ display:flex; align-items:center; gap:8px; }
  .ld-vacant-acts a{ display:flex; align-items:center; height:40px; padding:0 18px; border-radius:var(--radius-pill); color:var(--color-table-ink); text-decoration:none; box-shadow:var(--shadow-dial-19); }
  .ld-vacant-acts a:hover{ background:var(--color-reel-26); }
  .ld-vacant-acts button.is-quiet{ background:none; color:var(--color-table-loading); font-weight:400; }
  .ld-vacant-acts button.is-quiet:hover{ color:var(--color-table-white); }
  .ld-works{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:9px; }
  .ld-works span{ margin-right:4px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-works button{ max-width:220px; height:26px; padding:0 11px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-dial-18); background:var(--color-reel-5); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:background .2s,color .2s; }
  .ld-works button:hover{ background:var(--color-library-accent); color:var(--color-table-dark); }
  .ld-found{ margin:4px 30px 10px; padding:12px 14px; border-radius:var(--radius-12); background:var(--color-dial-43); }
  .ld-found p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-loading); }
  .ld-found-row{ display:flex; align-items:center; justify-content:space-between; gap:14px; margin-top:10px; }
  .ld-found-row div{ min-width:0; }
  .ld-found-row b{ display:block; font-weight:500; font-size:var(--font-size-13); color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-found-row small{ display:block; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-found-row button{ flex:none; height:30px; padding:0 14px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); font-weight:600; color:var(--color-table-dark); background:var(--color-library-accent); }
  .ld-found-row button:disabled{ opacity:.5; }

  .ld-rc:not(.is-pic) .ld-rc-img,.ld-hero-card.is-blank,.ld-sb.is-model{ background:var(--c,var(--color-library-empty-card)) url("/public/models/model-no-preview.svg") center/cover; }
  .ld-rc:not(.is-pic) .ld-rc-img b{ display:none; }

  .ld-src p.ld-src-out{ grid-row:5; grid-column:1/-1; color:var(--color-table-dim); }
  .ld-src .ld-src-out b{ font-weight:400; color:var(--color-dial-39); }
  .ld-inner{ grid-row:6; grid-column:1/-1; margin:12px 0 2px; padding-left:12px; border-left:1px solid var(--color-dial-44); }
  @container style(--motion:full) { .ld-inner.is-open { animation:ld-inner-in .32s cubic-bezier(.2,.8,.2,1); } }
  @keyframes ld-inner-in{from{ opacity:0; transform:translateY(-6px); }to{ opacity:1; transform:none; }}
  .ld-inner nav{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:6px; font-size:var(--font-size-12); }
  .ld-inner nav i{ font-style:normal; color:var(--color-table-dot); }
  .ld-inner nav button{ color:var(--color-table-loading); transition:color .2s; }
  .ld-inner nav button:last-child{ color:var(--color-library-title); }
  .ld-inner nav button:hover{ color:var(--color-library-accent); }
  .ld-inner-rows{ max-height:320px; overflow-y:auto; scrollbar-width:thin; }
  .ld-inner.is-loading .ld-inner-rows{ opacity:.55; transition:opacity .2s; }
  .ld-inner-row{ display:grid; grid-template-columns:minmax(0,1fr) auto 84px; align-items:center; gap:12px; height:34px; padding:0 4px 0 2px; border-radius:var(--radius-8); transition:background .18s; }
  @container style(--motion:full) { .ld-inner.is-fresh .ld-inner-row { animation:ld-inner-row .35s cubic-bezier(.2,.8,.2,1) both; animation-delay:calc(var(--i) * 22ms); } }
  @keyframes ld-inner-row{from{ opacity:0; transform:translateX(-8px); }to{ opacity:1; transform:none; }}
  .ld-inner-row:hover{ background:var(--color-wave-8); }
  .ld-inner-name{ min-width:0; text-align:left; font-size:var(--font-size-13); color:var(--color-dial-45); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .2s; }
  .ld-inner-name:hover{ color:var(--color-library-accent); }
  .ld-inner-row em{ font-style:normal; font-size:var(--font-size-12); color:var(--color-table-dim); font-variant-numeric:tabular-nums; }
  .ld-inner-flip{ justify-self:end; height:26px; padding:0 11px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-table-loading); background:var(--color-records-3); opacity:0; transition:opacity .18s,background .18s,color .18s; }
  .ld-inner-row:hover .ld-inner-flip,.ld-inner-row.is-out .ld-inner-flip,.ld-inner-flip:focus-visible{ opacity:1; }
  .ld-inner-flip:hover{ background:var(--color-dial-46); color:var(--color-dial-23); }
  .ld-inner-row.is-out .ld-inner-flip{ color:var(--color-library-accent); background:var(--color-dial-47); }
  .ld-inner-row.is-out .ld-inner-flip:hover{ background:var(--color-dial-48); }
  .ld-inner-flip:disabled{ opacity:.35; pointer-events:none; }
  .ld-inner-row.is-out .ld-inner-name{ color:var(--color-table-quiet); text-decoration:line-through; text-decoration-color:var(--color-dial-49); }
  .ld-inner-row.is-out em{ color:var(--color-dial-39); }
  .ld-inner-note{ margin:6px 0; font-size:var(--font-size-12); color:var(--color-table-dim); }
  .ld-src .ld-inner-hint{ margin:8px 0 0; font-size:var(--font-size-studio-hint); color:var(--color-table-quiet); }
  .ld-src-open{ flex:none; display:inline-flex; align-items:center; gap:3px; margin-left:-6px; font-size:var(--font-size-12); color:var(--color-table-dim); transition:color .2s; }
  .ld-src-open svg{ fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; transition:transform .25s cubic-bezier(.2,.8,.2,1); }
  .ld-src-open:hover,.ld-src-open.is-on{ color:var(--color-library-accent); }
  .ld-src-open.is-on svg{ transform:rotate(90deg); }

  .ld-str-hint{ margin-top:6px; padding:0; border:0; background:none; font:inherit; font-size:var(--font-size-13); line-height:1.5; color:var(--color-table-ink); white-space:nowrap; cursor:pointer; opacity:.8; transition:opacity .2s; }
  .ld-str-hint:hover{ opacity:1; text-decoration:underline; }
`;
