import {css} from 'lit';

export const linkStyle = css`
  .lt-model.is-link { cursor: pointer; }
  .lt-model.is-link .lt-disc { transition: transform .35s cubic-bezier(.2,.9,.2,1),box-shadow .25s; }
  .lt-model.is-link:hover .lt-disc { transform: scale(1.08); box-shadow: var(--shadow-table-linked); }
  .lt-model.is-link:hover b { color: var(--color-library-accent); }
  .lt-model.is-find .lt-disc { opacity: .6; transition: opacity .2s,transform .35s cubic-bezier(.2,.9,.2,1),box-shadow .25s; }
  .lt-model.is-find:hover .lt-disc { opacity: 1; }
  .lt-model.is-find>i { align-self: flex-start; margin: 3px 0 0 -4px; font-style: normal; font-size: var(--font-size-studio-hint); color: var(--color-library-accent); opacity: 0; transform: translateX(-4px); transition: opacity .2s,transform .3s cubic-bezier(.2,.9,.2,1); }
  .lt-model.is-find:hover>i,.lt-model.is-find:focus-visible>i { opacity: 1; transform: none; }
  .lt-model-box { display: flex; flex-direction: column; gap: 5px; min-width: 0; position: relative; }
  .lt-model-box p { display: flex; flex-wrap: wrap; gap: 2px 14px; margin: -1px 0 0 58px; max-width: 260px; position: absolute; left: 0; top: 100%; white-space: nowrap; opacity: 0; transform: translateY(-3px); pointer-events: none; transition: opacity .18s,transform .3s cubic-bezier(.2,.9,.2,1); }
  .lt-model-box p button,.lt-kin h2 button { padding: 0; font-size: var(--font-size-12); color: var(--color-table-dim); transition: color .2s; }
  .lt-model-box p button { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lt-model-box p button:hover,.lt-kin h2 button:hover { color: var(--color-library-accent); }
  .lt-kin h2 button { margin-left: 14px; }
  .lt-kin h2 button:disabled { color: var(--color-table-quiet); pointer-events: none; }
  .lt-model-box:hover p,.lt-model-box:focus-within p { opacity: 1; transform: none; pointer-events: auto; }
  .lt-kin h2 button.is-on { color: var(--color-library-accent); }
  .lt-ask { display: flex; gap: 16px; flex: 1 1 100%; min-width: 0; padding: 6px 0 10px; }
  @container style(--motion:full) { .lt-ask { animation: lt-rewrite-in .4s both; } }
  .lt-ask-cover { position: relative; flex: none; width: 92px; height: 122px; padding: 0; border-radius: var(--radius-12); overflow: hidden; background: linear-gradient(150deg,var(--color-workspace-pic-line),var(--color-table-offer)); box-shadow: var(--shadow-table-offer); transition: transform .4s cubic-bezier(.2,.9,.2,1),box-shadow .25s; }
  .lt-ask-cover:hover { transform: translateY(-3px) scale(1.03); box-shadow: var(--shadow-table-check); }
  .lt-ask-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  @container style(--motion:full) { .lt-ask-cover img { animation: lt-rewrite-in .5s both; } }
  .lt-ask-say { display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0; }
  .lt-ask-say small { font-size: var(--font-size-studio-hint); color: var(--color-table-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lt-ask-say q { quotes: none; color: var(--color-table-folder); }
  .lt-ask-say b { font-size: var(--font-size-16); font-weight: 600; letter-spacing: -.01em; color: var(--color-library-title); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lt-ask-say span { min-height: 17px; font-size: var(--font-size-search-file); color: var(--color-table-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lt-ask-say em { font-style: normal; font-size: var(--font-size-12); color: var(--color-table-candidate); }
  .lt-ask-say p { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 9px 0 0; }
  .lt-ask-say p button,.lt-ask-say p a { display: inline-flex; align-items: center; height: 28px; padding: 0 13px; border-radius: var(--radius-pill); font-size: var(--font-size-search-file); color: var(--color-table-folder); text-decoration: none; transition: background .15s,color .15s,transform .2s; }
  .lt-ask-say p button[data-lt-match]:not(.lt-ask-go) { box-shadow: var(--shadow-table-answer); }
  .lt-ask-say p button:hover,.lt-ask-say p a:hover { background: var(--color-workspace-pic-line); color: var(--color-table-white); }
  .lt-ask-say p button.is-yes { background: var(--color-library-accent); color: var(--color-table-dark); box-shadow: none; font-weight: 600; }
  .lt-ask-say p button.is-yes:hover { background: var(--color-table-confirm); transform: translateY(-1px); }

  .link-search { padding:var(--search-space,24px); width:min(960px,calc(var(--awiw-viewport-width) - 32px)); --dialog-surface:var(--color-base); --header-align:start; --heading-space:6px; }
  .link-content { display:grid; gap:12px; min-height:0; overflow-wrap:anywhere; }
  .link-content>p { font-size:var(--help-size,var(--font-size-12)); line-height:1.6; color:var(--color-library-muted); margin:var(--help-margin,0); }
  .link-content [role=alert] { --help-margin:20px 0; padding:13px; background:var(--color-letter-image-reset); border-radius:var(--radius-search-picture); }
  .link-content form { display:flex; align-items:end; gap:10px; }
  .link-content label { flex:1; display:grid; gap:5px; min-width:0; font-size:var(--font-size-11); line-height:1.6; }
  .link-content form label,.link-content [role=status],.link-results small { color:var(--color-library-muted); }
  .link-content input { padding:9px; line-height:1.6; }
  .link-content select { padding:7px; line-height:normal; }
  .link-content [role=status] { min-height:15px; font-size:var(--font-size-11); }
  .link-results { display:grid; grid-template-columns:repeat(var(--search-cols,2),minmax(0,1fr)); align-content:start; min-height:100px; gap:10px; padding:2px; max-height:42dvh; overflow:auto; overscroll-behavior:contain; }
  .link-results [aria-pressed] { border:1px solid var(--result-line,var(--color-letter-image-line)); border-radius:var(--radius-8); padding:10px; display:flex; background:var(--result-fill,var(--color-letter-image-ground)); text-align:left; gap:12px; }
  .link-results [aria-pressed=true] { --result-line:var(--color-accent); --result-fill:var(--color-letter-image-reset); box-shadow:var(--shadow-library-selected); }
  .link-results img,.link-results button>span:first-child { width:70px; height:90px; border-radius:var(--radius-envelope); object-fit:cover; flex:none; background:var(--color-raised-2); display:grid; place-items:center; }
  .link-results span:last-child { min-width:0; display:flex; flex-direction:column; gap:7px; justify-content:center; }
  .link-results strong { font-size:var(--font-size-13); }
  .link-results small { font-size:var(--font-size-11); line-height:1.6; }
  .link-results p,.link-results button:not([aria-pressed]) { grid-column:1/-1; font-size:var(--font-size-12); line-height:1.7; }
  .link-content footer { display:grid; gap:12px; padding-top:12px; border-top:1px solid var(--color-letter-image-line); font-size:var(--font-size-12); }
  .link-content footer p { margin:12px 0; line-height:1.6; }
  .link-content footer strong { display:block; margin-bottom:8px; }
  .link-buttons { display:flex; justify-content:end; flex-wrap:wrap; gap:7px; align-items:center; }
  .link-buttons button { background:var(--color-raised-2); padding:7px 9px; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-search-picture); min-height:34px; font-size:var(--font-size-11); font-weight:520; line-height:1.4; }
  @media (max-width:600px) {
    .link-search { --search-space:16px; --search-cols:1; --help-size:var(--font-size-11); }
  }
`;
