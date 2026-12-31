import {css} from 'lit';
export const styles = css`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; --k:1; }
  .ld-where{ position:absolute; left:0; top:calc(44px - 40px * var(--k)); }
  .ld-layers{ color:var(--color-table-ink); --folder-heading-weight:400; --media-accent:var(--gold); --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; pointer-events:none; }
  :where(.ld-layers) h2{ font-family:var(--font-family-wave-5); }
  .library-disc{ --ink:var(--color-wave-1); --dim:var(--color-wave-2); --faint:var(--color-wave-3); --gold:var(--color-wave-4); --serif:var(--font-family-wave-5); position:absolute; inset:0; overflow:hidden; background:var(--color-wave-6); color:var(--ink); user-select:none; -webkit-font-smoothing:antialiased; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }
  .library-disc a{ color:inherit; text-decoration:none; }

  .ld-wave{ position:absolute; inset:0; width:100%; height:100%; display:block; }
  .ld-grow{ flex:1; }

  .ld-top{ position:absolute; left:var(--library-edge,calc(56px*var(--k))); right:calc(56px*var(--k)); top:calc(40px*var(--k)); display:flex; align-items:center; gap:calc(34px*var(--k)); pointer-events:none; z-index:var(--layer-letter-gutter); }
  .ld-top>*{ pointer-events:auto; }
  .ld-words{ display:flex; gap:calc(24px*var(--k)); font-size:var(--font-size-wave-15); letter-spacing:.08em; white-space:nowrap; }
  .ld-words:empty{ display:none; }
  .ld-words button{ color:var(--faint); }
  .ld-words button:hover{ color:var(--dim); }
  .ld-words button.is-on{ color:var(--ink); }
  .ld-words button i{ font-style:normal; font-size:var(--font-size-wave-7); margin-left:.4em; opacity:.7; letter-spacing:0; }
  .ld-find{ width:calc(280px*var(--k)); height:calc(44px*var(--k)); min-height:0; border:0; outline:0; border-radius:var(--radius-pill); background:var(--color-wave-8); box-shadow:none; color:var(--ink); font:inherit; font-size:var(--font-size-13); padding:0 calc(20px*var(--k)); }
  .ld-find:focus{ background:var(--color-reel-26); }
  .ld-find::placeholder{ color:var(--faint); }
  .ld-find::-webkit-search-cancel-button{ display:none; }

  .ld-tag{ opacity:var(--presence,0); position:absolute; transform:translate(-50%,-100%); text-align:center; pointer-events:none; white-space:nowrap; z-index:var(--layer-curate-count); }
  .ld-tag b{ display:block; font-family:var(--serif); font-weight:400; font-size:var(--font-size-wave-22); }
  .ld-tag span{ display:block; margin-top:calc(4px*var(--k)); font-size:var(--font-size-wave-13); letter-spacing:.14em; color:var(--dim); }

  .ld-now{ opacity:var(--presence,0); position:absolute; left:0; right:0; top:64%; text-align:center; pointer-events:none; z-index:var(--layer-4); }
  .ld-now>*>*{ pointer-events:auto; }
  .ld-eye{ font-size:var(--font-size-wave-15); letter-spacing:.34em; }
  .ld-now h2{ margin:calc(12px*var(--k)) auto calc(10px*var(--k)); max-width:calc(1300px*var(--k)); padding:0 calc(40px*var(--k)); font-family:var(--serif); font-weight:400; font-size:var(--font-size-wave-54); line-height:1.14; letter-spacing:-.01em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ink); }
  .ld-title{ width:min(calc(900px*var(--k)),80%); height:calc(66px*var(--k)); border:0; outline:0; border-radius:var(--radius-wave); background:var(--color-table-source-line); box-shadow:none; padding:0 calc(22px*var(--k)); font:inherit; font-size:var(--font-size-13); text-align:center; color:var(--ink); user-select:text; }
  .ld-meta{ font-size:var(--font-size-wave-17); letter-spacing:.08em; color:var(--dim); }
  .ld-meta button{ margin-left:calc(18px*var(--k)); font-size:var(--font-size-wave-14); letter-spacing:.06em; color:var(--faint); }
  .ld-meta button:hover{ color:var(--ink); }
  .ld-line{ margin-top:calc(10px*var(--k)); height:calc(26px*var(--k)); padding:0 calc(60px*var(--k)); font-family:var(--serif); font-size:var(--font-size-wave-17); color:var(--faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ld-line.is-mood{ font-family:inherit; font-size:var(--font-size-wave-15); letter-spacing:.06em; }
  .ld-line.is-sung{ color:var(--ink); }
  @container style(--motion:full) { .ld-line.is-sung { animation:ld-sung .45s ease both; } }
  @keyframes ld-sung{from{ opacity:0; transform:translateY(calc(6px*var(--k))); }}
  .ld-working{ color:var(--faint); font-size:inherit; }
  .ld-ctl{ margin-top:calc(14px*var(--k)); display:flex; justify-content:center; align-items:center; gap:calc(52px*var(--k)); }
  .ld-ctl button{ color:var(--dim); font-size:var(--font-size-wave-30); line-height:1; }
  .ld-ctl button:hover{ color:var(--ink); }
  .ld-ctl .ld-play{ width:calc(64px*var(--k)); height:calc(64px*var(--k)); border-radius:var(--radius-50pct); background:var(--color-wave-9); color:var(--color-wave-6); display:grid; place-items:center; font-size:var(--font-size-wave-20); }
  .ld-ctl .ld-play:hover{ color:var(--color-wave-6); transform:scale(1.06); }
  .ld-run{ margin-top:calc(16px*var(--k)); display:flex; justify-content:center; align-items:center; gap:calc(16px*var(--k)); }
  .ld-seek{ position:relative; width:calc(360px*var(--k)); height:calc(18px*var(--k)); cursor:pointer; }
  .ld-seek::before,.ld-seek i{ content:""; position:absolute; left:0; top:50%; height:2px; margin-top:-1px; border-radius:var(--radius-2); }
  .ld-seek::before{ right:0; background:var(--color-table-pick-hover); }
  .ld-seek i{ background:var(--ink); opacity:.8; }
  .ld-seek:hover::before{ background:var(--color-reel-13); }
  .ld-time{ min-width:calc(104px*var(--k)); text-align:left; font-size:var(--font-size-wave-13); letter-spacing:.08em; color:var(--faint); font-variant-numeric:tabular-nums; }

  .ld-foot{ position:absolute; left:var(--library-edge,calc(56px*var(--k))); right:calc(56px*var(--k)); bottom:calc(30px*var(--k)); padding-top:calc(20px*var(--k)); border-top:1px solid var(--color-table-source-line); display:flex; align-items:center; gap:calc(28px*var(--k)); font-size:var(--font-size-wave-14); letter-spacing:.1em; color:var(--faint); z-index:var(--layer-letter-gutter); min-height:calc(40px*var(--k)); }
  .ld-hint{ min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ld-acts,.ld-sel{ display:flex; align-items:center; gap:calc(28px*var(--k)); white-space:nowrap; }
  .ld-sel:empty{ display:none; }
  .ld-sel b{ font-weight:400; color:var(--ink); }
  .ld-foot button,.ld-foot a{ color:var(--dim); }
  .ld-foot button:hover,.ld-foot a:hover,.ld-foot button.is-on{ color:var(--ink); }
  .ld-foot button.is-risky:hover{ color:var(--color-reel-29); }
  .ld-foot button:disabled{ opacity:.35; pointer-events:none; }
  .library-disc.is-choosing .ld-acts,.is-choosing .ld-hint{ display:none; }
  .ld-sel{ position:relative; }
  .ld-sel-menu{ position:absolute; left:0; bottom:calc(100% + 22px*var(--k)); display:flex; flex-direction:column; align-items:flex-start; gap:calc(10px*var(--k)); max-height:40vh; overflow-y:auto; scrollbar-width:none; padding:calc(18px*var(--k)) calc(22px*var(--k)); border-radius:var(--radius-wave); background:var(--color-wave-10); backdrop-filter:blur(14px); letter-spacing:.02em; }
  .ld-sel-menu h4{ margin:0 0 calc(4px*var(--k)); font-size:var(--font-size-wave-12); font-weight:500; letter-spacing:.08em; color:var(--faint); }
  .ld-sel-menu p{ margin:0; font-size:var(--font-size-wave-14); color:var(--dim); }
  .ld-sel-menu button{ font-size:var(--font-size-wave-16); color:var(--ink); }
  .ld-sel-menu button:hover{ color:var(--gold); }

  .library-disc.is-narrow .ld-top{ flex-wrap:wrap; gap:calc(24px*var(--k)); }
  .is-narrow .ld-kinds{ order:9; flex-basis:100%; justify-content:flex-end; }
  .library-disc.is-narrow .ld-find{ width:calc(230px*var(--k)); }
  .is-short .ld-now{ top:60%; }
  .is-short .ld-now h2{ font-size:var(--font-size-wave-42); margin:calc(8px*var(--k)) auto calc(6px*var(--k)); }
  .is-short .ld-line{ margin-top:calc(6px*var(--k)); }
  .is-short .ld-ctl{ margin-top:calc(8px*var(--k)); }
  .is-short .ld-ctl .ld-play{ width:calc(54px*var(--k)); height:calc(54px*var(--k)); }
  .is-short .ld-run{ margin-top:calc(8px*var(--k)); }
  .library-disc.is-short .ld-foot{ bottom:calc(18px*var(--k)); padding-top:calc(14px*var(--k)); }

  .library-disc.is-more .ld-top,.library-disc.is-more .ld-foot,.is-more .ld-now,.is-more .ld-tag,.library-disc.is-layer .ld-top,.library-disc.is-layer .ld-foot,.is-layer .ld-now,.is-layer .ld-tag{ opacity:0; pointer-events:none; }
  .is-more .ld-now>*>*,.is-layer .ld-now>*>*{ pointer-events:none; }
  .ld-more{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; justify-content:center; padding:calc(90px*var(--k)) calc(80px*var(--k)) calc(60px*var(--k)); background:radial-gradient(70% 100% at 50% 50%,var(--color-wave-11) 0,var(--color-wave-12) 100%); backdrop-filter:blur(14px); opacity:0; pointer-events:none; overflow-y:auto; scrollbar-width:none; }
  .is-more .ld-more{ opacity:1; pointer-events:auto; }
  .ld-more-in{ width:min(1500px,100%); height:max-content; user-select:text; transform:translateY(16px); opacity:0; }
  .is-more .ld-more-in{ transform:none; opacity:1; }
  .ld-more-in header small{ font-size:var(--font-size-13); letter-spacing:.34em; }
  .ld-more-in h2{ margin:10px 0 40px; font-family:var(--serif); font-weight:400; font-size:var(--font-size-44); line-height:1.2; color:var(--ink); overflow-wrap:anywhere; }
  .ld-more-cols{ display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) minmax(0,1fr); gap:40px 72px; }
  .ld-more-cols h4{ margin:0 0 12px; font-size:var(--font-size-12); font-weight:500; letter-spacing:.1em; color:var(--faint); }
  .ld-more-cols h4.is-next{ margin-top:34px; }
  :where(.ld-more-cols p){ margin:0; }
  .ld-said{ font-family:var(--serif); font-size:var(--font-size-news-list); line-height:1.9; color:var(--color-wave-13); white-space:pre-wrap; max-height:56vh; overflow-y:auto; scrollbar-width:thin; scrollbar-color:var(--color-wave-14) transparent; padding-right:12px; }
  .ld-style{ margin-bottom:16px; font-size:var(--font-size-search-text); line-height:1.7; color:var(--color-wave-13); }
  .ld-none{ font-size:var(--font-size-14); line-height:1.6; color:var(--faint); }
  .ld-more-cols dl{ margin:0; display:grid; grid-template-columns:max-content minmax(0,1fr); gap:7px 22px; font-size:var(--font-size-14); line-height:1.55; }
  .ld-more-cols dt{ color:var(--faint); }
  .ld-more-cols dd{ margin:0; color:var(--color-wave-13); overflow-wrap:anywhere; }
  .ld-tags{ display:flex; flex-wrap:wrap; gap:6px 16px; font-size:var(--font-size-search-text); color:var(--ink); }
  .ld-tags i{ font-style:normal; }
  .ld-tags i::before{ content:"#"; color:var(--faint); margin-right:1px; }
  .ld-notes{ margin-top:10px; font-size:var(--font-size-search-text); line-height:1.7; color:var(--color-wave-13); white-space:pre-wrap; }
  .ld-word{ margin-top:12px; font-size:var(--font-size-14); color:var(--gold); }
  .ld-word:hover{ color:var(--color-table-white); }
  .ld-cols,.ld-do{ display:flex; flex-wrap:wrap; gap:8px 22px; }
  .ld-cols button,.ld-do button{ font-size:var(--font-size-search-text); color:var(--dim); }
  .ld-cols button:hover,.ld-do button:hover{ color:var(--color-table-white); }
  .ld-cols button.is-on{ color:var(--gold); }
  .ld-cols button.is-on::before{ content:"✓ "; }
  .ld-do button.is-risky:hover{ color:var(--color-reel-29); }
  .ld-more button:disabled{ opacity:.35; pointer-events:none; }
  .ld-note{ display:flex; flex-direction:column; gap:10px; }
  .ld-note input,.ld-note textarea{ width:100%; border:0; outline:0; border-radius:var(--radius-12); background:var(--color-table-source-line); box-shadow:none; font:inherit; font-size:var(--font-size-13); color:var(--ink); user-select:text; }
  .ld-note input{ height:44px; padding:0 16px; }
  .ld-note textarea{ padding:12px 16px; line-height:1.6; resize:vertical; min-height:110px; }
  .ld-note input:focus,.ld-note textarea:focus{ background:var(--color-wave-15); }
  .ld-note div{ display:flex; gap:22px; }
  .ld-note button{ font-size:var(--font-size-14); color:var(--dim); }
  .ld-note button[type=submit]{ color:var(--gold); }
  .ld-close{ position:absolute; right:28px; top:24px; width:40px; height:40px; border-radius:var(--radius-50pct); font-size:var(--font-size-search-text); color:var(--color-table-loading); }
  .ld-close:hover{ background:var(--color-reel-25); color:var(--color-table-white); }

  @media (max-width:1100px){.ld-more-cols{ grid-template-columns:1fr; }}
  @container style(--motion:full){
    .ld-top { transition:opacity .3s; }
    .ld-words button { transition:color .2s; }
    .ld-find { transition:background .2s; }
    .ld-tag { transition:opacity .18s; }
    .ld-eye { transition:color .4s; }
    .ld-meta button { transition:color .2s; }
    .ld-ctl button { transition:color .2s,transform .2s; }
    .ld-foot { transition:opacity .3s; }
    .ld-foot button,.ld-foot a { transition:color .2s; }
    .ld-more { transition:opacity .35s; }
    .ld-more-in { transition:transform .6s cubic-bezier(.2,.8,.2,1) .06s,opacity .45s .06s; }
    .ld-cols button,.ld-do button { transition:color .2s; }
    .ld-close { transition:background .2s,color .2s; }
  }
`;
