import {css} from 'lit';

export const folderStyle = css`
  .is-shed .lt-folders { background: var(--color-table-line); color: var(--color-table-white); }
  .lt-shed { position: absolute; right: 14px; top: 70px; bottom: 14px; z-index: var(--layer-letter-board); width: min(420px,calc(100% - 28px)); display: flex; flex-direction: column; padding: 22px 8px 10px 22px; border-radius: var(--radius-22); background: var(--color-table-sources); backdrop-filter: blur(30px) saturate(1.3); box-shadow: var(--shadow-table-sources); opacity: 0; visibility: hidden; transform: translateX(28px); transition: opacity .2s,transform .3s cubic-bezier(.3,0,.6,1),visibility 0s .3s; }
  .is-shed .lt-shed { opacity: 1; visibility: visible; transform: none; transition: opacity .25s,transform .5s cubic-bezier(.2,.9,.2,1); }
  .lt-shed header { display: flex; align-items: flex-start; gap: 12px; padding-right: 8px; }
  .lt-shed header div { flex: 1; min-width: 0; }
  .lt-shed h2 { margin: 0; font-size: var(--font-size-studio-kind); font-weight: 600; letter-spacing: -.01em; color: var(--color-library-title); }
  .lt-shed header p { margin: 6px 0 0; font-size: var(--font-size-search-file); line-height: 1.55; color: var(--color-table-dim); }
  .lt-shed header button { width: 32px; height: 32px; margin: -4px 0 0; border-radius: 50%; font-size: var(--font-size-20); line-height: 1; color: var(--color-table-dim); transition: background .15s,color .15s; }
  .lt-shed header button:hover { background: var(--color-workspace-node-row); color: var(--color-table-white); }
  .lt-shed-add { display: flex; align-items: center; gap: 8px; align-self: flex-start; height: 38px; margin: 18px 0 14px; padding: 0 16px 0 12px; border-radius: var(--radius-pill); background: var(--color-library-accent); color: var(--color-table-dark); font-size: var(--font-size-13-5); font-weight: 600; transition: transform .2s,opacity .2s; }
  .lt-shed-add:hover { transform: translateY(-1px); }
  .lt-shed-add:disabled { opacity: .5; transform: none; }
  .lt-shed-add svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
  .lt-shed-list { flex: 1; min-height: 0; overflow-y: auto; padding-right: 10px; scrollbar-width: thin; scrollbar-color: var(--color-line-strong) transparent; }
  .lt-shed-note { margin: 18px 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-table-dim); }
  .lt-src { border-top: 1px solid var(--color-table-source-line); }
  .lt-src-head { display: grid; gap: 3px; width: 100%; padding: 13px 4px 13px 0; text-align: left; border-radius: 0; }
  .lt-src-head span { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
  .lt-src-head b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-14-5); font-weight: 600; color: var(--color-table-ink); transition: color .15s; }
  .lt-src-head:hover b { color: var(--color-table-white); }
  .lt-src-head em { margin-left: auto; flex: none; font-style: normal; font-size: var(--font-size-13); color: var(--color-table-skip); font-variant-numeric: tabular-nums; }
  .lt-src-head small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-size: var(--font-size-studio-hint); color: var(--color-table-quiet); }
  .lt-src-head i { font-style: normal; font-size: var(--font-size-12); color: var(--color-table-dim); }
  .lt-src.is-ok .lt-src-head i { display: none; }
  .lt-src.is-running .lt-src-head i { color: var(--color-library-accent); }
  .lt-src.is-error .lt-src-head i { color: var(--color-table-danger); }
  .lt-src.is-paused .lt-src-head i { color: var(--color-table-candidate); }
  .lt-src-head u { display: block; height: 2px; margin-top: 5px; border-radius: var(--radius-2); background: var(--color-workspace-node-row); overflow: hidden; text-decoration: none; }
  .lt-src-head s { display: block; height: 100%; min-width: 6%; border-radius: var(--radius-2); background: var(--color-library-accent); transition: width .8s; }
  .lt-src-tools { display: none; flex-wrap: wrap; align-items: center; gap: 4px; margin: -4px 0 12px -10px; }
  .lt-src.is-open .lt-src-tools { display: flex; }
  @container style(--motion:full) { .lt-src.is-open .lt-src-tools { animation: lt-rewrite-in .3s both; } }
  .lt-src-tools p { flex: 1 1 100%; margin: 0 0 4px 10px; font-size: var(--font-size-search-file); line-height: 1.5; color: var(--color-table-folder); }
  .lt-src-tools button { height: 30px; padding: 0 11px; border-radius: var(--radius-pill); font-size: var(--font-size-search-file); color: var(--color-table-folder); transition: background .15s,color .15s; }
  .lt-src-tools button:hover { background: var(--color-workspace-pic-line); color: var(--color-table-white); }
  .lt-src-tools button:disabled { opacity: .4; }
  .lt-src-tools button.is-risky { color: var(--color-table-danger); }
  .lt-src-tools button.is-risky:hover { background: var(--color-table-risk); color: var(--color-table-risk-text); }
  .lt-src-skip { margin: -4px 0 10px; font-size: var(--font-size-12); color: var(--color-table-candidate); }
  .lt-src-skip summary { cursor: pointer; }
  .lt-src-skip ul { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 6px; max-height: 180px; overflow-y: auto; scrollbar-width: thin; }
  .lt-src-skip li { display: grid; gap: 1px; }
  .lt-src-skip li b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--color-table-folder); }
  .lt-src-skip li span { color: var(--color-table-dim); }
  .lt-shed-gone { display: flex; align-items: flex-start; gap: 10px; margin: 10px 10px 6px 0; padding-top: 12px; border-top: 1px solid var(--color-table-source-line); font-size: var(--font-size-12); line-height: 1.55; color: var(--color-table-dim); }
  .lt-shed-gone[hidden] { display: none; }
  .lt-shed-gone span { flex: 1; }
  .lt-shed-gone button { flex: none; height: 30px; padding: 0 11px; border-radius: var(--radius-pill); font-size: var(--font-size-search-file); color: var(--color-table-danger); transition: background .15s; }
  .lt-shed-gone button:hover { background: var(--color-table-risk); }
`;
