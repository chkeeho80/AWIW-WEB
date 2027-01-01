import {css} from 'lit';

export const detailStyle = css`
  .lt-tint { position: absolute; inset: -10%; background-size: cover; background-position: center; filter: blur(80px) saturate(1.3) brightness(.4); opacity: 0; transition: opacity .8s; pointer-events: none; }
  .is-focused .lt-tint { opacity: .85; }
  .lt-back { position: absolute; left: 22px; top: 20px; display: flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px 0 10px; border-radius: var(--radius-pill); background: var(--color-table-key); box-shadow: var(--shadow-table-key); color: var(--color-table-link); opacity: 0; pointer-events: none; transition: opacity .4s; }
  .is-focused .lt-back { opacity: 1; pointer-events: auto; }
  .lt-hero { position: absolute; object-fit: cover; border-radius: var(--radius-8); opacity: 0; pointer-events: none; transition: opacity .45s; box-shadow: var(--shadow-table-hero); }
  .is-focused .lt-hero.is-in { opacity: 1; }
  .lt-was { position: absolute; object-fit: cover; border-radius: var(--radius-8); opacity: 0; pointer-events: none; transition: opacity .7s; }
  .lt-was.is-on { opacity: 1; }
  .lt-kin h2 button { margin-left: 14px; padding: 0; color: var(--color-table-dim); font-size: inherit; transition: color .2s; }
  .lt-kin h2 button:hover { color: var(--color-library-accent); }
  .lt-way { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 4px; min-height: 104px; padding: 4px 0; }
  .lt-stop { flex: none; padding: 0; transition: transform .45s cubic-bezier(.2,.9,.2,1); }
  button.lt-stop:hover { transform: translateY(-4px); }
  .lt-stop img { display: block; height: 84px; max-width: 150px; object-fit: cover; border-radius: var(--radius-envelope); box-shadow: var(--shadow-table-neighbor); }
  .lt-stop.is-me img { height: 100px; max-width: 178px; box-shadow: var(--shadow-way-here); }
  .lt-leg { position: relative; flex: 1 1 96px; max-width: 150px; height: 1.5px; margin: 0 10px; background: linear-gradient(90deg,color-mix(in srgb,var(--color-table-ink) 12%,transparent),color-mix(in srgb,var(--color-table-ink) 46%,transparent)); transform-origin: 0 50%; }
  .lt-leg::after { content: ""; position: absolute; right: -2px; top: -1.75px; width: 5px; height: 5px; border-radius: 50%; background: var(--color-table-ink); box-shadow: var(--shadow-way-end); }
  .lt-leg.is-used { flex-basis: 76px; max-width: 110px; }
  .lt-leg :is(span,small) { position: absolute; left: 0; right: 0; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: var(--font-size-search-file); color: var(--color-table-folder); }
  .lt-leg span { bottom: 9px; }
  .lt-leg small { top: 9px; font-size: var(--font-size-12); color: var(--color-table-dim); }
  @container style(--motion:full) { .is-settled .lt-leg { animation: lt-leg .9s .3s both cubic-bezier(.2,.85,.2,1); } }
  @keyframes lt-leg{from{transform:scaleX(0)}}
  .lt-used { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
  .lt-used a { display: block; min-width: 0; color: inherit; text-decoration: none; transition: transform .45s cubic-bezier(.2,.9,.2,1); }
  .lt-used a:hover { transform: translateX(5px); }
  .lt-used b { display: block; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-studio-text); font-weight: 600; transition: color .2s; }
  .lt-used a:hover b { color: var(--color-library-accent); }
  .lt-used :is(span,small),.lt-way > small { font-size: var(--font-size-search-file); color: var(--color-table-loading); }
  .lt-acts,.lt-about,.lt-kin { position: absolute; pointer-events: none; }
  .is-settled .lt-acts,.is-settled .lt-about,.is-settled .lt-kin { pointer-events: auto; }
  .lt-acts { display: flex; gap: 8px; opacity: 0; transform: translateY(8px); transition: opacity .25s,transform .25s; z-index: var(--layer-studio-words); }
  .is-settled .lt-acts { opacity: 1; transform: none; transition: opacity .5s .35s,transform .6s cubic-bezier(.2,.85,.2,1) .35s; }
  .lt-acts > button { display: flex; align-items: center; gap: 7px; height: 36px; padding: 0 14px; border-radius: var(--radius-pill); background: var(--color-workspace-node-row); color: var(--color-table-ink); white-space: nowrap; transition: background .2s,transform .2s; }
  .lt-acts > button:hover { background: var(--color-table-key-hover); transform: translateY(-1px); }
  .lt-acts > button.is-primary { background: var(--color-library-accent); color: var(--color-table-dark); font-weight: 600; }
  .lt-acts > button.is-on { color: var(--color-library-accent); }
  .lt-acts > button.is-on svg { fill: var(--color-library-accent); }
  .lt-about { top: 96px; display: flex; flex-direction: column; }
  .lt-file { color: var(--color-table-loading); font-size: var(--font-size-search-file); opacity: 0; transition: opacity .25s; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lt-file b { color: var(--color-library-accent); font-weight: 500; }
  .lt-facts { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; color: var(--color-table-folder); font-size: var(--font-size-13); opacity: 0; transition: opacity .25s; }
  .lt-facts b { color: var(--color-table-dim); font-weight: 400; margin-right: 6px; }
  .is-settled .lt-file { opacity: 1; transition: opacity .5s .2s; }
  .is-settled .lt-facts { opacity: 1; transition: opacity .5s .45s; }
  .lt-about h1 { display: block; gap: 0; margin: 16px 0 0; font-size: var(--font-size-letter-envelope-title); line-height: 1.28; font-weight: 600; letter-spacing: -.02em; max-width: 22em; color: var(--color-table-group); }
  .lt-about h1.is-said { font-size: var(--font-size-21); line-height: 1.42; font-weight: 500; max-width: 34em; max-height: 90px; overflow: hidden; letter-spacing: 0; }
  .lt-about h1 span { display: inline-block; opacity: 0; transform: translateY(8px); transition: opacity .2s,transform .2s; }
  .is-settled .lt-about h1 span { opacity: 1; transform: none; transition: opacity .45s,transform .45s; }
  .lt-kin section { position: relative; margin-bottom: var(--space,30px); opacity: 0; transform: translateX(26px); transition: opacity .2s,transform .2s; }
  .is-settled .lt-kin section { opacity: 1; transform: none; transition: opacity .55s var(--d,0s),transform .7s cubic-bezier(.2,.85,.2,1) var(--d,0s); }
  .lt-kin :where(section) > h2 { margin: 0 0 10px; font-size: var(--font-size-search-file); font-weight: 500; color: var(--color-table-label); }
  .lt-kin :where(section) > h2 em { font-style: normal; color: var(--color-table-ink); font-weight: 600; }
  .lt-row { display: flex; gap: 10px; }
  .lt-pic { position: relative; height: var(--kh,92px); padding: 0; border-radius: var(--radius-envelope); flex: none; transition: transform .35s cubic-bezier(.2,.9,.2,1); }
  .lt-pic img { display: block; height: 100%; border-radius: var(--radius-envelope); background: var(--color-table-tile-back); box-shadow: var(--shadow-table-neighbor); }
  .lt-pic:hover { transform: translateY(-5px) scale(1.04); }
  .lt-models { display: flex; gap: 14px 26px; flex-wrap: wrap; }
  .lt-model { display: flex; align-items: center; gap: 12px; min-width: 0; padding: 0; text-align: left; color: inherit; }
  .lt-disc { width: 46px; height: 46px; flex: none; border-radius: 50%; background: conic-gradient(from 210deg,var(--color-library-accent),var(--color-table-mint),var(--color-table-sky),var(--color-library-accent)); display: grid; place-items: center; font-weight: 700; color: var(--color-table-dark); font-size: var(--font-size-studio-text); box-shadow: var(--shadow-postcard-peek); position: relative; overflow: hidden; }
  .lt-model b { display: block; max-width: 210px; font-size: var(--font-size-studio-text); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color .2s; }
  .lt-model span { color: var(--color-table-loading); font-size: var(--font-size-search-file); }
  .lt-kin { overflow-y: auto; overflow-x: hidden; scrollbar-width: none; padding-right: 8px; padding-left: 10px; margin-left: -10px; }
  .lt-kin::-webkit-scrollbar { display: none; }
  .lt-disc img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .lt-params { display: flex; flex-wrap: wrap; gap: 8px 22px; }
  .lt-params span { font-size: var(--font-size-13-5); color: var(--color-table-ink); white-space: nowrap; max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
  .lt-params b,.lt-neg b,.lt-path b { margin-right: 8px; font-weight: 500; font-size: var(--font-size-12); color: var(--color-table-dim); }
  .lt-neg,.lt-path { margin: 10px 0 0; font-size: var(--font-size-search-file); line-height: 1.5; color: var(--color-table-loading); max-width: 60em; }
  .lt-neg { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lt-path { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lt-said-acts { display: flex; gap: 16px; margin-top: 8px; opacity: 0; transition: opacity .2s; }
  .lt-said-acts button { padding: 0; color: var(--color-table-dim); font-size: var(--font-size-search-file); transition: color .2s; }
  .lt-said-acts button:hover { color: var(--color-library-accent); }
  .lt-about.is-full h1.is-said { font-size: var(--font-size-14); line-height: 1.6; font-weight: 400; max-width: 60em; max-height: 150px; overflow-y: auto; color: var(--color-table-link); scrollbar-width: thin; }
  .lt-kin,.lt-about { transition: top .45s cubic-bezier(.2,.8,.2,1); }
  .lt-mine-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; min-height: 28px; margin-top: 4px; }
  .lt-mine-row>b { flex: none; width: 52px; font-size: var(--font-size-12); font-weight: 500; color: var(--color-table-dim); }
  .lt-mytag { display: inline-flex; align-items: center; gap: 5px; font-size: var(--font-size-13-5); color: var(--color-table-ink); white-space: nowrap; }
  .lt-mytag::before { content: "#"; color: var(--color-table-quiet); }
  .lt-mytag.is-given { color: var(--color-table-dim); }
  .lt-mytag button { width: 16px; height: 16px; padding: 0; border-radius: 50%; color: var(--color-table-quiet); font-size: var(--font-size-14); line-height: 14px; opacity: 0; transition: opacity .15s,color .15s,background .15s; }
  .lt-mytag:hover button { opacity: 1; }
  .lt-mytag button:hover { color: var(--color-table-dark); background: var(--color-library-accent); }
  .lt-shelf { position: relative; padding: 0 0 0 13px; font-size: var(--font-size-13-5); color: var(--color-table-loading); white-space: nowrap; transition: color .2s; }
  .lt-shelf::before { content: ""; position: absolute; left: 0; top: 50%; width: 7px; height: 7px; margin-top: -3.5px; border-radius: 50%; box-shadow: var(--shadow-table-shelf); transition: background .2s,box-shadow .2s,transform .3s cubic-bezier(.2,.9,.2,1); }
  .lt-shelf:hover { color: var(--color-table-ink); }
  .lt-shelf.is-on { color: var(--color-library-accent); }
  .lt-shelf.is-on::before { background: var(--color-library-accent); box-shadow: none; transform: scale(1.15); }
  .lt-mine-row input,.lt-mine-row textarea { height: auto; min-height: 0; padding: 0; border: 0; border-radius: 0; outline: 0; box-shadow: none; background: none; color: var(--color-table-ink); caret-color: var(--color-library-accent); font-family: inherit; font-size: var(--font-size-13-5); line-height: 1.5; }
  .lt-mine-row input { flex: 0 1 190px; width: 190px; }
  .lt-mine-row textarea { flex: 1 1 320px; max-width: 56em; resize: none; overflow: hidden; }
  .lt-mine-row input::placeholder,.lt-mine-row textarea::placeholder { color: var(--color-table-quiet); }
  .lt-acts > button.is-wait { opacity: .45; pointer-events: none; }
  .lt-acts.is-tight > button:not(.is-primary,[data-lt-act="enlarge"].is-on) { width: 36px; padding: 0; justify-content: center; }
  .lt-acts.is-tight > button:not(.is-primary) span { display: none; }
  /* Where only signs fit, 4K says itself and what it is doing in a short word. */
  .lt-acts [data-lt-act="enlarge"] b { display: none; font-weight: 650; }
  .lt-acts.is-tight [data-lt-act="enlarge"] b { display: block; }
  .lt-acts.is-tight > [data-lt-act="enlarge"].is-on { padding: 0 10px; }
  .lt-ways { display: flex; align-items: center; margin: 0 2px 0 -6px; }
  .lt-ways awiw-word-menu { font-size: var(--font-size-18); line-height: 1; }
  .lt-acts [data-lt-act="more"] svg { stroke-width: 2.8; stroke-linecap: round; }
  .is-settled .lt-said-acts { opacity: 1; transition: opacity .45s .2s; }
  .lt-mytag .lt-tagfind { width: auto; height: auto; padding: 0; border-radius: 0; font-size: var(--font-size-13-5); line-height: inherit; color: inherit; opacity: 1; transition: color .2s; }
  .lt-mytag .lt-tagfind:hover { color: var(--color-library-accent); background: none; }
  .lt-rewrite { display: flex; flex-direction: column; gap: 12px; margin-top: 14px; max-width: 56em; }
  @container style(--motion:full) { .lt-rewrite { animation: lt-rewrite-in .4s cubic-bezier(.2,.9,.2,1); } }
  .lt-rewrite label { display: flex; flex-direction: column; gap: 6px; font-size: var(--font-size-12); color: var(--color-table-dim); }
  .lt-rewrite textarea { width: 100%; min-height: 0; padding: 12px 14px; border: 0; border-radius: var(--radius-12); outline: 0; background: var(--color-table-chip); box-shadow: var(--shadow-table-input); color: var(--color-table-ink); caret-color: var(--color-library-accent); font-family: inherit; font-size: var(--font-size-14); line-height: 1.6; resize: vertical; scrollbar-width: thin; transition: box-shadow .2s,background .2s; }
  .lt-rewrite textarea:focus { background: var(--color-workspace-pic-line); box-shadow: var(--shadow-table-input-active); }
  .lt-rewrite p { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0; }
  .lt-rewrite p button { padding: 0; font-size: var(--font-size-search-file); color: var(--color-table-dim); transition: color .2s,background .2s; }
  .lt-rewrite p button:hover { color: var(--color-library-accent); }
  .lt-rewrite p button.is-go { height: 30px; padding: 0 16px; border-radius: var(--radius-pill); background: var(--color-library-accent); color: var(--color-table-dark); font-weight: 600; }
  .lt-rewrite p button.is-go:hover { background: var(--color-table-save); color: var(--color-table-dark); }
  .lt-rewrite small { flex-basis: 100%; font-size: var(--font-size-studio-hint); color: var(--color-table-quiet); }
  .lt-about.is-rewriting h1,.lt-about.is-rewriting .lt-said-acts { display: none; }
  @keyframes lt-rewrite-in{from{opacity:0;transform:translateY(8px)}}
  .lt-shelf-see { width: 22px; height: 22px; margin: 0 4px 0 -4px; border-radius: 50%; color: var(--color-table-dim); display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; transition: background .15s,color .15s; }
  .lt-shelf-see:hover { background: var(--color-table-line); color: var(--color-library-accent); }
  .lt-shelf-see svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
`;
