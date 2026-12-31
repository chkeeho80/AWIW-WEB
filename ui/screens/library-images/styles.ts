import {css} from 'lit';

export const styles = css`
  :host { position:relative; height:100%; min-height:0; line-height:1.5; }
  button,input,textarea { font:inherit; color:inherit; background:none; padding:0; border:0; }
  button { cursor:pointer; }
  svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; flex:none; }
  .library-table { position:absolute; inset:0; overflow:hidden; background:var(--table-glow),var(--color-table-stage);
    color:var(--color-table-ink); user-select:none; font-size:var(--font-size-13); isolation:isolate; }
  .lt-loading { position:absolute; left:0; right:0; top:46%; margin:0; text-align:center;
    color:var(--color-table-loading); font-size:var(--font-size-14); transition:opacity .5s; pointer-events:none; }
  .is-gone { opacity:0; }
  .lt-landing { position:absolute; inset:0; opacity:0; visibility:hidden; transform:scale(1.16); pointer-events:none;
    transition:opacity .5s,transform .9s cubic-bezier(.4,0,.2,1),visibility 0s .9s; }
  .is-landing .lt-landing { opacity:1; visibility:visible; transform:none; pointer-events:auto;
    transition:opacity .5s,transform .9s cubic-bezier(.2,.8,.2,1),visibility 0s; }
  .lt-wall { position:absolute; inset:0; display:grid; grid-template-columns:repeat(12,minmax(0,1fr));
    grid-template-rows:repeat(6,minmax(0,1fr)); gap:5px; padding:5px; }
  .lt-cell { position:relative; min-width:0; min-height:0; overflow:hidden; border-radius:var(--radius-table-tile);
    background:var(--color-table-tile); opacity:0; transform:scale(.92);
    transition:opacity .6s var(--d),transform .9s cubic-bezier(.2,.85,.2,1) var(--d); }
  .is-arrived .lt-cell, .is-arrived .lt-word { opacity:1; transform:none; }
  .lt-cell img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0; transform:scale(1.1);
    transition:opacity .8s,transform 1.5s cubic-bezier(.2,.8,.2,1),filter .35s; }
  .lt-cell img.is-in { opacity:1; transform:none; }
  .lt-wall:has(.lt-cell:hover) .lt-cell:not(:hover) img { filter:brightness(.45) saturate(.75); }
  .lt-wall:has(.lt-word:focus-within) .lt-cell:not(:hover) img { filter:brightness(.82); }
  .lt-cell:hover img.is-in { transform:scale(1.05); }
  .lt-cap { position:absolute; left:0; right:0; bottom:0; z-index:var(--layer-table-caption);
    padding:26px 10px 8px; background:var(--table-caption); font-size:var(--font-size-studio-hint);
    text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; opacity:0; transition:opacity .25s; }
  .lt-cell:hover .lt-cap { opacity:1; }
  .is-bare { cursor:default; background:var(--wash) 0 0/220% 220%,var(--table-cell-base); }
  @container style(--motion:full) { .is-bare { animation:wash 14s ease-in-out infinite alternate; animation-delay:calc(var(--d)*-22); } }
  @keyframes wash { 0% {background-position:0 0,0 0} 50% {background-position:100% 40%,0 0} 100% {background-position:30% 100%,0 0} }

  .lt-word { grid-column:1/span 3; grid-row:1/span 2; min-width:0; display:flex; flex-direction:column;
    padding:44px 18px 6px 21px; overflow:hidden; cursor:text; opacity:0; transform:translateY(10px);
    transition:opacity .6s .15s,transform .8s cubic-bezier(.2,.85,.2,1) .15s; }
  .lt-word > * { flex:none; }
  .lt-word small { color:var(--color-library-accent); font-size:var(--font-size-12); font-weight:600; letter-spacing:.03em; }
  .lt-word b { margin-top:4px; font-size:var(--font-size-table-count); font-weight:250; letter-spacing:-.045em; line-height:1; color:var(--color-table-paper); }
  .lt-word > span { margin-top:8px; color:var(--color-table-dim); font-size:var(--font-size-search-file); line-height:1.45;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lt-word input { width:100%; height:1.4em; min-height:0; margin-top:16px; outline:0; color:var(--color-table-paper);
    caret-color:var(--color-library-accent); font-size:var(--font-size-table-query); letter-spacing:-.01em; line-height:1.3; }
  .lt-word input::placeholder { color:var(--color-table-faint); }
  .lt-word em { margin-top:6px; min-height:18px; color:var(--color-table-dim); font-size:var(--font-size-12); font-style:normal; }
  .lt-word nav { display:flex; flex-wrap:wrap; gap:0 16px; margin-top:10px; padding-top:9px; border-top:1px solid var(--color-table-line); }
  .lt-word nav button { padding:3px 0; color:var(--color-table-link); font-weight:550; white-space:nowrap; transition:color .2s; }
  .lt-word nav i { margin-left:6px; color:var(--color-table-quiet); font-style:normal; font-weight:400; font-size:var(--font-size-studio-hint); }
  .lt-word nav button:hover, .lt-word nav .lt-make { color:var(--color-library-accent); }
  .lt-word nav .lt-make:hover { color:var(--color-table-light); }
  .is-empty .lt-word nav { margin-top:18px; }
  .lt-descend { position:absolute; left:50%; bottom:14px; z-index:var(--layer-table-step); transform:translateX(-50%);
    display:flex; align-items:center; gap:8px; height:32px; padding:0 15px; border-radius:var(--radius-pill);
    background:var(--color-table-glass); backdrop-filter:blur(12px); color:var(--color-table-label);
    font-size:var(--font-size-search-file); opacity:0; transition:opacity .6s .9s,color .2s; }
  .is-arrived .lt-descend { opacity:1; }
  .lt-descend:hover { color:var(--color-table-paper); }
  .lt-descend svg { stroke-width:2; }
  @container style(--motion:full) { .lt-descend svg { animation:nudge 1.8s ease-in-out infinite; } }
  @keyframes nudge { 0%,100% {transform:translateY(-2px)} 50% {transform:translateY(3px)} }
  @media(min-width:721px) and (min-height:860px) {
    :host-context([data-ui-viewport=mobile]) { --wall-left:21px; --wall-top:44px; }
    .lt-word { padding-left:var(--wall-left,79px); padding-top:var(--wall-top,39px); }
  }
  @media(max-height:800px) {
    .lt-word { padding-top:48px; }
    .lt-word > span, .lt-word small, .lt-word nav button:nth-child(n+5) { display:none; }
    .lt-word b { font-size:var(--font-size-table-count-short); }
    .lt-word input { margin-top:12px; }
    .lt-word nav { margin-top:8px; padding-top:8px; gap:0 14px; }
  }
  .lt-canvas { position:absolute; inset:0; width:100%; height:100%; cursor:grab; touch-action:none;
    transition:opacity .7s,transform 1s cubic-bezier(.2,.8,.2,1); }
  .is-landing .lt-canvas { opacity:0; transform:scale(.9); pointer-events:none; }
  .lt-top { position:absolute; left:0; right:0; top:0; height:76px; display:flex; align-items:center; justify-content:center;
    padding:0 24px; background:var(--table-header); pointer-events:none; transition:opacity .4s; }
  .lt-top > * { pointer-events:auto; }
  .is-landing .lt-top { background:none; }
  .lt-id { position:absolute; left:26px; top:44px; transition:opacity .4s; }
  .lt-lens { display:flex; align-items:center; gap:10px; height:44px; padding:0 8px;
    border-radius:var(--radius-pill); background:var(--color-table-lens); backdrop-filter:blur(18px);
    box-shadow:var(--shadow-table-lens); transition:opacity .5s; }
  .lt-lens-label { color:var(--color-table-dim); font-size:var(--font-size-search-file); white-space:nowrap; }
  .lt-seg { position:relative; display:flex; height:32px; }
  .lt-seg::before { content:""; position:absolute; top:0; bottom:0; left:0; width:var(--w,0); transform:translateX(var(--x,0));
    border-radius:var(--radius-pill); background:var(--color-library-accent);
    transition:transform .45s cubic-bezier(.2,.9,.2,1),width .45s cubic-bezier(.2,.9,.2,1); }
  .lt-seg button { position:relative; padding:0 15px; height:32px; border-radius:var(--radius-pill); color:var(--color-table-label);
    font-weight:500; transition:color .3s; white-space:nowrap; }
  .lt-seg button.is-on { color:var(--color-table-dark); font-weight:600; }
  .lt-find, .lt-fit, .lt-home, .lt-folders, .lt-hint { display:flex; align-items:center; border-radius:var(--radius-pill); white-space:nowrap; }
  .lt-find, .lt-home, .lt-folders, .lt-hint { gap:8px; }
  .lt-find, .lt-fit, .lt-home, .lt-hint { height:32px; }
  .lt-find, .lt-fit { padding:0 12px; }
  .lt-fit, .lt-home { color:var(--color-table-label); }
  .lt-find { background:var(--color-table-chip); color:var(--color-table-dim); }
  .lt-find input { width:210px; padding:1px 2px; outline:0; color:var(--color-table-ink); border-radius:var(--radius-8); }
  .lt-find input::placeholder { color:var(--color-table-faint); }
  .lt-find input::-webkit-search-cancel-button { filter:invert(1) opacity(.6); }
  .lt-find span { color:var(--color-library-accent); font-size:var(--font-size-12); }
  .lt-fit { gap:6px; }
  .lt-home { justify-content:center; width:32px; padding:0; }
  .lt-home:hover, .lt-fit:hover { background:var(--color-line); color:var(--color-table-ink); }
  [data-lt-reminique] svg { color:var(--color-table-memory); }
  .lt-folders { position:absolute; right:24px; top:18px; height:38px; padding:0 16px; box-shadow:var(--shadow-table-button);
    color:var(--color-table-folder); transition:background .2s,color .2s; }
  .lt-folders:hover { background:var(--color-line); color:var(--color-table-white); }
  .lt-hint { position:absolute; left:20px; bottom:16px; margin:0; padding:0 14px;
    background:var(--color-table-hint); backdrop-filter:blur(14px); color:var(--color-table-dim);
    font-size:var(--font-size-search-file); transition:opacity .5s; pointer-events:none; }
  .lt-hint b { color:var(--color-table-link); font-weight:600; }
  .lt-hint i { width:3px; height:3px; border-radius:50%; background:var(--color-table-dot); }
  .lt-hint span { color:var(--color-library-accent); }
  .is-landing :is(.lt-id,.lt-hint,.lt-lens,.lt-folders), .is-focused :is(.lt-top,.lt-id,.lt-hint) { opacity:0; pointer-events:none; }
  .is-landing .lt-folders { visibility:hidden; }
  .is-focused .lt-top > * { pointer-events:none; }
  @media(min-width:721px) and (min-height:860px) {
    .lt-id,.lt-hint { left:84px; }
    :host-context([data-ui-viewport=mobile]) .lt-id { left:26px; }
    :host-context([data-ui-viewport=mobile]) .lt-hint { left:20px; }
  }
  @media(max-width:1630px) { .lt-lens-label {display:none;} }
  @media(max-width:1390px) { [data-lt-reminique] span {display:none;} }
  @media(max-width:1270px) { .lt-lens {gap:4px;} .lt-find input {width:150px;} }
  @container style(--motion:reduced) {
    .lt-cell, .lt-cell img, .lt-word, .lt-landing, .lt-descend,
    .lt-canvas, .lt-top, .lt-id, .lt-lens, .lt-hint { transition-duration:.01s; }
  }
`;
