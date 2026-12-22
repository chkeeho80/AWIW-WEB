import {css} from 'lit';

export const pickStyle = css`
  .lt-more { position: absolute; bottom: calc(100% + 12px); display: grid; grid-template-columns: 1fr 1fr; gap: 0 22px; width: 400px; padding: 16px 18px 14px; border-radius: var(--radius-18); background: var(--color-table-actions); backdrop-filter: blur(26px) saturate(1.3); box-shadow: var(--shadow-table-actions); opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(10px) scale(.97); transform-origin: 85% 100%; transition: opacity .18s,transform .22s cubic-bezier(.3,0,.6,1),visibility 0s .22s; }
  .lt-more.is-open { opacity: 1; visibility: visible; pointer-events: auto; transform: none; transition: opacity .22s,transform .42s cubic-bezier(.2,.9,.2,1); }
  .lt-more h3 { margin: 0 0 6px; font-size: var(--font-size-studio-hint); font-weight: 500; letter-spacing: .02em; color: var(--color-table-dim); padding: 0; text-indent: 0; }
  .lt-more p { margin: 6px 0 0; font-size: var(--font-size-13); color: var(--color-table-quiet); }
  .lt-acts.is-tight { --more-width:36px; }
  .lt-more button { display: block; white-space: nowrap; width: var(--more-width,calc(100% + 20px)); height: 32px; padding: 0 10px; margin: 0 -10px; border-radius: var(--radius-9); background: none; font-size: var(--font-size-13-5); color: var(--color-table-ink); text-align: left; opacity: 0; transform: translateY(6px); transition: background .15s,color .15s; }
  .lt-more.is-open button { opacity: 1; transform: none; transition: background .15s,color .15s,opacity .3s calc(.05s + var(--i)*.028s),transform .45s cubic-bezier(.2,.9,.2,1) calc(.05s + var(--i)*.028s); }
  .lt-more button:hover { background: var(--color-workspace-pic-line); transform: none; }
  .lt-more button.is-risky { color: var(--color-table-danger); }
  .lt-more button.is-risky:hover { background: var(--color-table-risk); color: var(--color-table-risk-text); }
  .lt-fit[data-lt-pick].is-on { background: var(--color-library-accent); color: var(--color-table-dark); }
  .lt-tray { position: absolute; left: 50%; bottom: 22px; z-index: var(--layer-table-pick); transform: translate(-50%,26px); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .2s,transform .3s cubic-bezier(.3,0,.6,1),visibility 0s .3s; }
  .lt-tray.is-in { opacity: 1; visibility: visible; pointer-events: auto; transform: translate(-50%,0); transition: opacity .25s,transform .5s cubic-bezier(.2,.9,.2,1); }
  .is-landing .lt-tray,.is-focused .lt-tray { opacity: 0; visibility: hidden; pointer-events: none; }
  .lt-tray-row { display: flex; align-items: center; gap: 4px; height: 52px; padding: 0 8px 0 22px; border-radius: var(--radius-pill); background: var(--color-table-pick); backdrop-filter: blur(26px) saturate(1.3); box-shadow: var(--shadow-table-pick); white-space: nowrap; }
  .lt-tray-row b { margin-right: 10px; font-size: var(--font-size-14); font-weight: 600; color: var(--color-library-accent); font-variant-numeric: tabular-nums; }
  .lt-tray-row small { margin-right: 8px; font-size: var(--font-size-search-file); color: var(--color-table-dim); }
  .lt-tray-row i { width: 1px; height: 18px; margin: 0 8px; background: var(--color-table-pick-hover); }
  .lt-tray-row button { height: 34px; padding: 0 13px; border-radius: var(--radius-pill); font-size: var(--font-size-13-5); color: var(--color-table-ink); transition: background .15s,color .15s,transform .2s; }
  .lt-tray-row button:hover { background: var(--color-table-line); }
  .lt-tray-row button:active { transform: scale(.96); }
  .lt-tray-row button.is-risky { color: var(--color-table-danger); }
  .lt-tray-row button.is-risky:hover { background: var(--color-table-risk); color: var(--color-table-risk-text); }
  .lt-tray-row .lt-tray-end { width: 34px; padding: 0; margin-left: 6px; font-size: var(--font-size-studio-kind); line-height: 1; color: var(--color-table-dim); }
  .lt-tray .lt-tray-menu { bottom: calc(100% + 12px); transform-origin: 50% 100%; max-height: min(52vh,420px); overflow-y: auto; scrollbar-width: thin; }
  .lt-tray-menu input { grid-column: 1/-1; height: auto; min-height: 0; margin-top: 10px; padding: 10px 0 0; border: 0; border-top: 1px solid var(--color-workspace-node-row); border-radius: 0; outline: 0; box-shadow: none; background: none; color: var(--color-table-ink); caret-color: var(--color-library-accent); font-family: inherit; font-size: var(--font-size-13); }
  .lt-tray-menu input::placeholder { color: var(--color-table-quiet); }
  .is-picking .lt-hint { opacity: 0; }
  .is-picking .lt-canvas { cursor: copy; }

  .compare { width:min(1500px,calc(100vw - var(--compare-inset,40px))); height:min(1000px,calc(100dvh - var(--compare-inset,40px))); padding:var(--compare-padding,18px); --dialog-gap:16px; --footer-gap:18px; }
  .compare-space { container-type:size; flex:1; overflow:hidden; border-radius:var(--radius-7); min-height:0; display:grid; place-items:center; background:var(--color-raised-2); }
  /* Match the integer client size used by the original comparison's fit(). */
  .compare-stage { position:relative; --w:round(nearest,100cqw,1px); --h:round(nearest,100cqh,1px);
    width:min(var(--w),var(--h) * var(--ratio)); height:min(var(--h),var(--w) / var(--ratio)); overflow:hidden; touch-action:none; user-select:none; --split:50%; }
  .compare-stage :is(img,input,.compare-left) { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
  .compare-left { background:var(--color-raised-2); clip-path:inset(0 calc(100% - var(--split)) 0 0); }
  .compare-stage input { opacity:0; margin:0; cursor:ew-resize; touch-action:none; }
  .compare-stage i { position:absolute; left:var(--split); transform:translateX(-50%); width:2px; height:100%; background:var(--color-table-white); box-shadow:var(--shadow-compare-divider); }
  .compare-stage:has(input:focus-visible) { outline:3px solid var(--color-accent); outline-offset:-3px; }
  .compare-stage b { position:absolute; top:12px; padding:5px 9px; font-size:var(--font-size-12); font-weight:600; background:var(--color-compare-label); color:var(--color-table-white); border-radius:var(--radius-4); }
  .compare-stage b:first-of-type { left:12px; }
  .compare-stage b:last-of-type { right:12px; }
  .compare-stage span { position:absolute; left:50%; top:50%; background:var(--color-compare-handle); border:2px solid var(--color-table-white); border-radius:50%; width:42px; height:42px; display:grid; place-items:center; color:var(--color-table-white); font-size:var(--font-size-23); transform:translate(-50%,-50%); white-space:nowrap; font-style:normal; box-shadow:var(--shadow-compare-handle); }
  .compare-stage:has(input:focus-visible) span { box-shadow:var(--shadow-ring-accent); }
  .compare footer div { flex:1; display:flex; align-items:start; gap:9px; min-width:0; }
  .compare footer b { font-size:var(--font-size-12); background:var(--color-letter-image-reset); border-radius:var(--radius-4); padding:5px 8px; }
  .compare footer span { display:grid; gap:4px; min-width:0; }
  .compare footer strong { font-size:var(--compare-name,var(--font-size-12)); overflow-wrap:anywhere; }
  .compare footer small { line-height:1.6; font-size:var(--font-size-11); color:var(--color-library-muted); }
  @media(max-width:600px) {
    .compare { --compare-inset:16px; --compare-padding:12px; --dialog-note:var(--font-size-11); --compare-name:var(--font-size-10); --dialog-heading:var(--font-size-16); }
  }
`;
