import {css} from 'lit';
export const styles = css`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; }

  :is(button, input, a) { font:inherit; color:inherit; }
  button { background:none; border:0; padding:0; margin:0; min-height:0; cursor:pointer; box-shadow:none; }
  a { text-decoration:none; }

  .library-lineup { --ease:cubic-bezier(.2,.8,.2,1); --lime:var(--color-library-accent); --muted:var(--color-lineup-1); --faint:var(--color-lineup-2); position:absolute; inset:0; overflow:hidden; user-select:none; background:var(--color-lineup-3); color:var(--color-lineup-4); }

  .lu-lamp { position:absolute; left:50%; top:-34%; width:92%; height:140%; transform:translateX(-50%); pointer-events:none; background:radial-gradient(ellipse 34% 56% at 50% 46%, var(--color-lineup-5), var(--color-lineup-6) 55%, transparent 76%); transition:opacity var(--lineup-duration,.5s), left var(--lineup-duration,.8s) var(--ease); }
  .library-lineup[data-dip="1"] .lu-lamp { opacity:.12; transition:opacity var(--lineup-duration,.18s); }
  .lu-floor { position:absolute; left:0; right:0; top:80%; bottom:0; pointer-events:none; background:linear-gradient(180deg, var(--color-lineup-7), transparent 60%); -webkit-mask-image:radial-gradient(ellipse 56% 100% at 50% 0, var(--color-search-video), transparent 78%); mask-image:radial-gradient(ellipse 56% 100% at 50% 0, var(--color-search-video), transparent 78%); transition:opacity var(--lineup-duration,.7s); }
  .lu-wall { position:absolute; left:0; right:0; top:calc(150px * var(--k)); text-align:center; pointer-events:none; white-space:nowrap; font-size:var(--font-size-lineup-scaled-1); font-weight:800; letter-spacing:-.06em; line-height:.84; color:var(--color-lineup-4); opacity:.11; transition:opacity var(--lineup-duration,.5s), transform var(--lineup-duration,.9s) var(--ease); }
  .lu-wall.is-out { opacity:0; transform:translateY(calc(14px * var(--k))); transition:opacity var(--lineup-duration,.16s), transform var(--lineup-duration,.16s); }

  .lu-stage { position:absolute; inset:0; }
  .lu-fig { position:absolute; left:0; top:0; width:0; height:0; transform-origin:0 0; will-change:transform, filter, opacity; cursor:pointer; -webkit-user-select:none; user-select:none; }
  .lu-fig img { position:absolute; display:block; max-width:none; pointer-events:none; -webkit-user-drag:none; }
  .lu-fig .lu-body { pointer-events:auto; }
  .lu-fig .lu-refl { transform:scaleY(-1); opacity:.17; filter:blur(calc(2px * var(--k))); -webkit-mask-image:linear-gradient(0deg, var(--color-search-video) 0, transparent 26%); mask-image:linear-gradient(0deg, var(--color-search-video) 0, transparent 26%); }
  .lu-fig .lu-tag { position:absolute; left:0; top:0; transform:translate(-50%, 0); white-space:nowrap; font-weight:600; letter-spacing:-.02em; color:var(--color-lineup-4); pointer-events:none; }

  .lu-top { position:absolute; left:var(--library-edge,calc(44px * var(--k))); right:calc(44px * var(--k)); top:calc(34px * var(--k)); display:flex; align-items:center; justify-content:space-between; z-index:var(--layer-studio-notice); }
  .lu-title { position:absolute; left:0; top:calc(44px - 34px * var(--k)); }
  .lu-tools { margin-left:auto; display:flex; align-items:center; gap:calc(26px * var(--k)); font-size:var(--font-size-lineup-scaled-2); }
  .lu-find { width:calc(230px * var(--k)); height:calc(40px * var(--k)); padding:0 calc(16px * var(--k)); border:0; border-radius:var(--radius-8); background:var(--color-table-source-line); font-size:var(--font-size-13); transition:background var(--lineup-duration,.2s); }
  .lu-find:focus { background:var(--color-table-pick-hover); }
  .lu-find::placeholder { color:var(--faint); }
  .lu-word { color:var(--muted); transition:color var(--lineup-duration,.15s); }
  .lu-word:hover { color:var(--color-table-white); }
  .lu-word[aria-pressed="true"] { color:var(--lime); }
  .lu-new { display:inline-flex; align-items:center; height:calc(40px * var(--k)); padding:0 calc(20px * var(--k)); border-radius:var(--radius-library-scaled-20); background:var(--lime); color:var(--color-lineup-8); font-weight:650; transition:filter var(--lineup-duration,.15s); }
  .lu-new:hover { filter:brightness(1.08); }

  .lu-under { position:absolute; left:0; right:0; top:80.5%; text-align:center; z-index:var(--layer-letter-more); transition:opacity var(--lineup-duration,.35s), transform var(--lineup-duration,.6s) var(--ease); }
  .lu-under.is-out { opacity:0; transform:translateY(calc(8px * var(--k))); transition:opacity var(--lineup-duration,.12s), transform var(--lineup-duration,.12s); }
  .lu-facts { margin:0 0 calc(8px * var(--k)); font-size:var(--font-size-lineup-scaled-4); color:var(--muted); letter-spacing:-.01em; font-variant-numeric:tabular-nums; }
  .lu-say { font-size:var(--font-size-library-scaled-24); font-weight:600; letter-spacing:-.03em; color:var(--color-lineup-4); transition:color var(--lineup-duration,.15s); }
  .lu-say:hover { color:var(--lime); }
  .lu-say i { font-style:normal; display:inline-block; margin-left:calc(12px * var(--k)); font-size:var(--font-size-lineup-scaled-6); font-weight:500; color:var(--muted); vertical-align:middle; transition:color var(--lineup-duration,.15s); }
  .lu-say:hover i, .lu-say.is-on i { color:var(--lime); }
  .lu-say:empty { display:none; }
  .lu-names { position:absolute; left:0; right:0; bottom:calc(26px * var(--k)); height:calc(104px * var(--k)); z-index:var(--layer-letter-more); font-size:var(--font-size-lineup-scaled-2); transition:opacity var(--lineup-duration,.35s); }
  .lu-names button { color:var(--faint); transition:color var(--lineup-duration,.15s); }
  .lu-names button:hover { color:var(--color-table-white); }
  .lu-names button.is-on { color:var(--lime); font-weight:650; }
  .lu-names span { color:var(--faint); }
  .lu-hint { position:absolute; right:calc(44px * var(--k)); bottom:calc(30px * var(--k)); margin:0; font-size:var(--font-size-lineup-scaled-7); color:var(--faint); z-index:var(--layer-letter-more); transition:opacity var(--lineup-duration,.4s); }

  .lu-near { position:absolute; left:54%; top:50%; width:calc(700px * var(--k)); z-index:var(--layer-25); opacity:0; pointer-events:none; transform:translate(calc(26px * var(--k)), -50%); transition:opacity var(--lineup-duration,.18s), transform var(--lineup-duration,.18s); }
  .library-lineup[data-mode="near"] .lu-near { opacity:1; pointer-events:auto; transform:translate(0, -50%); transition:opacity var(--lineup-duration,.5s) .16s, transform var(--lineup-duration,.8s) .12s var(--ease); }
  .library-lineup[data-mode="near"] .lu-names, .library-lineup[data-mode="near"] .lu-hint, .library-lineup[data-mode="near"] .lu-tools, .library-lineup[data-mode="far"] .lu-hint { opacity:0; pointer-events:none; }
  .library-lineup[data-mode="far"] .lu-names { opacity:0; pointer-events:none; }
  .library-lineup[data-mode="near"] .lu-title { opacity:0; pointer-events:none; }
  .library-lineup[data-mode="far"] .lu-floor { opacity:.3; }
  .library-lineup[data-mode="far"] .lu-lamp { opacity:.55; }
  .library-lineup[data-mode="near"] .lu-lamp { left:34%; }
  .lu-back { font-size:var(--font-size-lineup-scaled-2); margin-bottom:calc(44px * var(--k)); }
  .lu-kicker { margin:0 0 calc(10px * var(--k)); font-size:var(--font-size-lineup-scaled-6); color:var(--muted); letter-spacing:.02em; }
  .lu-kicker b { color:var(--lime); font-weight:600; }
  .lu-near h1 { margin:0 0 calc(14px * var(--k)); font-size:var(--font-size-library-scaled-112); font-weight:800; letter-spacing:-.055em; line-height:.95; }
  .lu-nfacts { margin:0 0 calc(34px * var(--k)); font-size:var(--font-size-lineup-scaled-9); color:var(--muted); line-height:1.55; letter-spacing:-.01em; }
  .lu-nsay { display:block; text-align:left; font-size:var(--font-size-library-scaled-30); line-height:1.35; margin-bottom:calc(44px * var(--k)); text-wrap:balance; }
  .lu-row { display:flex; align-items:baseline; gap:calc(26px * var(--k)); margin-bottom:calc(24px * var(--k)); font-size:var(--font-size-lineup-scaled-11); }
  .lu-row > span { flex:0 0 calc(124px * var(--k)); white-space:nowrap; color:var(--faint); font-size:var(--font-size-lineup-scaled-6); }
  .lu-words { display:flex; gap:calc(24px * var(--k)); }
  .lu-words button { color:var(--muted); transition:color var(--lineup-duration,.15s); }
  .lu-words button:hover { color:var(--color-table-white); }
  .lu-words button.is-on { color:var(--lime); font-weight:650; }
  .lu-made { align-items:center; }
  .lu-thumbs { display:flex; gap:calc(8px * var(--k)); flex-wrap:wrap; }
  .lu-thumbs button { width:calc(62px * var(--k)); height:calc(84px * var(--k)); border-radius:var(--radius-library-scaled-7); overflow:hidden; opacity:.62; transition:opacity var(--lineup-duration,.15s), transform var(--lineup-duration,.25s) var(--ease); }
  .lu-thumbs button:hover, .lu-thumbs button.is-on { opacity:1; transform:translateY(calc(-3px * var(--k))); }
  .lu-thumbs img { width:100%; height:100%; object-fit:cover; object-position:50% 18%; display:block; }
  .lu-acts { display:flex; flex-wrap:wrap; align-items:center; gap:calc(14px * var(--k)) calc(30px * var(--k)); margin-top:calc(46px * var(--k)); font-size:var(--font-size-lineup-scaled-4); }
  .lu-go { display:inline-flex; align-items:center; height:calc(46px * var(--k)); padding:0 calc(24px * var(--k)); border-radius:var(--radius-lineup-scaled-13); background:var(--lime); color:var(--color-lineup-8); font-weight:650; font-size:var(--font-size-lineup-scaled-4); transition:filter var(--lineup-duration,.15s); }
  .lu-go:hover { filter:brightness(1.08); }

  .lu-acts:has(.lu-kept) { flex-wrap:wrap; row-gap:calc(18px * var(--k)); }
  .lu-kept { flex:1 0 100%; display:grid; gap:calc(6px * var(--k)); max-width:calc(560px * var(--k)); color:var(--muted); line-height:1.55; }
  .lu-kept b { color:var(--color-records-1); font-weight:600; }

  .lu-shot { position:absolute; left:34%; top:52%; height:86%; transform:translate(-50%,-50%) scale(.97); opacity:0; pointer-events:none; z-index:var(--layer-letter-format); transition:opacity var(--lineup-duration,.25s), transform var(--lineup-duration,.5s) var(--ease); }
  .lu-shot.is-whole { border-radius:var(--radius-lineup-scaled-14); -webkit-mask-image:radial-gradient(ellipse 66% 64% at 50% 48%, var(--color-search-video) 50%, transparent 100%); mask-image:radial-gradient(ellipse 66% 64% at 50% 48%, var(--color-search-video) 50%, transparent 100%); }
  .lu-shot.is-on { opacity:1; transform:translate(-50%,-50%); }

  @media (prefers-reduced-motion:reduce) { :host { --lineup-duration:.01s; } }

  .lu-fig .lu-ghost { display:none; position:absolute; left:-150px; top:-1000px; width:300px; height:1000px; border-radius:var(--radius-lineup-9); background:radial-gradient(ellipse 50% 46% at 50% 44%, var(--color-lineup-10), var(--color-lineup-11) 62%, transparent 100%); }
  .lu-fig.is-ghost .lu-ghost { display:block; } .lu-fig.is-ghost img { display:none; }

  .lu-acts > span { color:var(--muted); }
  .lu-word.is-warm { color:var(--color-lineup-12); } .lu-word.is-warm:hover { color:var(--color-lineup-13); }
  .lu-field { display:block; width:100%; height:calc(112px * var(--k)); padding:0 calc(20px * var(--k)); border:0; border-radius:var(--radius-8); background:var(--color-reel-5); font-size:var(--font-size-13); font-weight:800; letter-spacing:-.055em; color:var(--color-lineup-4); }
  .lu-shot-link { position:absolute; left:34%; bottom:calc(30px * var(--k)); transform:translateX(-50%); z-index:var(--layer-26); font-size:var(--font-size-lineup-scaled-2); }
  .library-lineup:not([data-mode="near"]) .lu-shot-link { display:none; }
  .library-lineup[data-view="trash"] .lu-fig img { filter:grayscale(.75); }
  .library-lineup[data-view="trash"] .lu-wall { opacity:.07; }
  .library-lineup[data-view="trash"] .lu-lamp { opacity:.6; }

  .lu-empty { position:absolute; left:0; right:0; top:46%; display:flex; flex-direction:column; align-items:center; gap:calc(26px * var(--k)); z-index:var(--layer-letter-more); text-align:center; }
  .lu-empty p { margin:0; font-size:var(--font-size-lineup-scaled-16); font-weight:600; letter-spacing:-.03em; color:var(--color-lineup-4); }
  .library-lineup[data-state="loading"] .lu-hint, .library-lineup[data-state="empty"] .lu-hint, .library-lineup[data-state="empty"] .lu-names { opacity:0; }

  .lu-fig .lu-walk { position:absolute; display:none; pointer-events:none; }
  .lu-fig.is-walking .lu-walk { display:block; pointer-events:auto; }
  .lu-fig.is-walking img { display:none; }
  .library-lineup[data-view="trash"] .lu-fig .lu-walk { filter:grayscale(.75); }
  .library-lineup[data-mode="line"][data-on="0"] .lu-lamp { opacity:.45; }
  .library-lineup[data-mode="line"][data-on="0"] .lu-wall, .library-lineup[data-mode="line"][data-on="0"] .lu-under { opacity:0; }

  .lu-chip { position:absolute; left:50%; top:0; width:calc(120px * var(--k)); margin-left:calc(-60px * var(--k)); display:flex; flex-direction:column; align-items:center; gap:calc(8px * var(--k)); will-change:transform, opacity; }
  .lu-chip i { display:block; width:calc(58px * var(--k)); height:calc(58px * var(--k)); border-radius:var(--radius-50pct); overflow:hidden; background:var(--color-lineup-14); transition:box-shadow var(--lineup-duration,.3s); }
  .lu-chip i img { width:100%; height:100%; object-fit:cover; object-position:50% 20%; display:block; }
  .lu-chip span { font-size:var(--font-size-lineup-scaled-6); color:var(--muted); white-space:nowrap; transition:color var(--lineup-duration,.25s); }
  .lu-chip:hover span { color:var(--color-table-white); }
  .lu-chip.is-on span { color:var(--lime); font-weight:650; }
  .lu-chip.is-on i { box-shadow:var(--shadow-lineup-scaled-17); }
  .library-lineup[data-view="trash"] .lu-chip i img { filter:grayscale(.75); }
  .lu-acts .lu-busy { color:var(--lime); }
`;
