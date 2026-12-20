// Civitai › Search's looks, taken from the old screen as it was drawn (its CSS at main da1ddde5 with the `#main .sv`
// lines that won over the app's button and field skin, and the full-screen sheet of src/studio-civitai-curate.css:240-246
// with the search's own top space; measured on the running old app 2026-12-20). Painted in page order, no z-index: the lamp,
// the wall, the veil, the search line (its base model board over the wall), the state line, the ratings word, the big
// picture and the model's words. The search line stands first in the column (order: -1) while painted after the wall. Half-pixel sizes round to the app's sizes (12.5→12, 13.5→13, 11.5→11, 30→28); 15 px stays.
import { css } from 'lit';

export const searchStyles = css`
  :host { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  button, input { margin: 0; font: inherit; color: inherit; }
  .sv {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-civitai-page); color: var(--color-ink); container-type: size; isolation: isolate;
    --sv-pad: 56px; --sv-q: var(--font-size-44); --sv-ease: cubic-bezier(.2, .8, .2, 1); font-size: var(--font-size-14); line-height: 1.5;
  }
  .sv[data-idle=true] { --sv-q: var(--font-size-search-query); }
  b { font-weight: var(--weight-regular); }
  kbd { margin-left: 8px; font: inherit; font-size: var(--font-size-11); opacity: .5; }

  /* The lamp: a beam from above and a pool of light on the floor. Gradients only, never a blur filter. */
  .sv-lamp { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity .6s; }
  .sv-lamp i { position: absolute; display: block; }
  .sv-beam {
    left: 50%; top: -6cqh; width: min(1700px, 150cqw); height: 62cqh; transform: translateX(-50%); transform-origin: 50% 0;
    background: var(--beam-search); animation: sv-sway 9s ease-in-out infinite alternate;
  }
  .sv-pool {
    left: 50%; top: calc(38cqh + 46px); width: min(1700px, 150cqw); height: 230px; margin-left: calc(min(1700px, 150cqw) / -2);
    border-radius: 50%; background: var(--pool-search); transition: opacity .5s;
  }
  .sv-pool::after {
    content: ''; position: absolute; inset: 0; border-radius: 50%; opacity: 0; transition: opacity .5s;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 24%, transparent), color-mix(in srgb, var(--color-accent) 7%, transparent) 55%, transparent);
  }
  @keyframes sv-sway { from { transform: translateX(-50%) rotate(-1.6deg); } to { transform: translateX(-50%) rotate(1.6deg); } }
  .sv[data-idle=true] .sv-lamp { opacity: .85; }
  .sv[data-idle=true]:focus-within .sv-lamp { opacity: 1; }
  .sv[data-idle=true][data-typing=true] .sv-pool::after { opacity: 1; }
  .sv:not([data-idle=true]) .sv-beam, .sv[data-dialog=true] .sv-beam { animation-play-state: paused; }

  /* The search line and the words under it. */
  .sv-head {
    position: relative; order: -1; flex: none; margin: 0; padding: 36px var(--sv-pad) 0 var(--sv-left, var(--sv-pad));
    transition: transform .75s var(--sv-ease); pointer-events: none;
  }
  .sv-head > * { pointer-events: auto; }
  .sv[data-idle=true] .sv-head {
    transform: translate(max(0px, calc(50cqw - var(--sv-left, var(--sv-pad)) - min(620px, 44cqw))), calc(38cqh - 36px - 20px - var(--sv-q)));
  }
  .sv-eyebrow { display: block; margin-bottom: 6px; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  .sv-q {
    display: block; width: min(62%, 1100px); height: calc(var(--sv-q) * 1.22); padding: 0; border: 0; border-radius: 0; background: none;
    outline: 0; box-shadow: none; color: var(--color-ink); font-size: var(--sv-q); font-weight: var(--weight-bold); letter-spacing: -.025em;
    line-height: 1.2; caret-color: var(--color-accent);
    transition: font-size .75s var(--sv-ease), height .75s var(--sv-ease), width .75s var(--sv-ease);
  }
  .sv-q::placeholder { color: color-mix(in srgb, var(--color-ink) 34%, transparent); opacity: 1; }
  .sv[data-idle=true] .sv-q { width: min(1240px, 88cqw); letter-spacing: -.035em; -webkit-box-reflect: var(--reflect-search-query); }
  .sv-words { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 34px; margin-top: 14px; transition: margin .75s var(--sv-ease); }
  .sv[data-idle=true] .sv-words { margin-top: calc(var(--sv-q) * .9); }
  .sv-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px 20px; }
  .sv[data-idle=true] .sv-more { display: none; }
  .sv-tool, .sv-word, .sv-tile, .sv-veil, .sv-vers button, .sv-samples button, .sv-trig button, .sv-big > button {
    min-width: 0; min-height: 0; height: auto; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; font-weight: var(--weight-regular);
  }
  .sv-word { color: var(--color-ink-muted); font-size: var(--font-size-14); cursor: pointer; transition: color .15s; }
  .sv[data-idle=true] .sv-word { font-size: var(--font-size-16); }
  .sv-word:hover { color: var(--color-ink); }
  .sv-word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-field {
    width: 178px; height: 34px; padding: 0 14px; border: 0; border-radius: var(--radius-12); outline: 0; box-shadow: none;
    background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font-size: var(--font-size-13); transition: background .15s;
  }
  .sv-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
  .sv-field::placeholder { color: var(--color-ink-muted); opacity: 1; }
  .sv-help { display: none; margin: 26px 0 0; font-size: var(--font-size-search-text); line-height: 1.9; color: color-mix(in srgb, var(--color-ink-muted) 86%, transparent); }
  .sv[data-idle=true] .sv-help { display: block; }
  .sv-help > span { display: block; }
  .sv-help b { color: color-mix(in srgb, var(--color-ink) 78%, transparent); }
  .sv-seen { color: var(--color-accent); }
  .sv-help .sv-recent { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px; margin-top: 14px; }
  .sv-recent .sv-tool { display: inline-block; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 32px; }
  .sv-tool {
    display: inline-flex; align-items: center; min-height: 32px; color: var(--color-ink-muted); font-size: var(--font-size-14);
    text-decoration: none; cursor: pointer; transition: color .15s;
  }
  .sv-tool:hover:not(:disabled) { color: var(--color-accent); }
  .sv-tool:disabled { opacity: .4; cursor: default; }
  .sv-ratings { position: absolute; right: var(--sv-pad); top: 30px; }
  .sv-state {
    position: absolute; right: var(--sv-pad); top: 70px; display: flex; align-items: center; gap: 16px; max-width: 36%; margin: 0;
    font-size: var(--font-size-14); color: var(--color-ink-muted); text-align: right; transition: opacity .4s;
  }
  .sv[data-idle=true] .sv-state { opacity: 0; pointer-events: none; }
  .sv-warn { color: var(--color-progress); }

  .sv-base { position: relative; display: inline-flex; }
  .sv-bases {
    position: absolute; left: -18px; top: calc(100% + 12px); width: min(900px, calc(100cqw - var(--sv-pad) * 2)); max-height: min(430px, 52cqh);
    padding: 18px 22px 20px; border-radius: var(--radius-16); background: var(--color-raised-1); box-shadow: var(--shadow-search-board);
    overflow: hidden auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
    animation: sv-bases-in .28s var(--sv-ease);
  }
  @keyframes sv-bases-in { from { opacity: 0; transform: translateY(-10px); } }
  .sv-bases > small { display: block; margin-bottom: 10px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .sv-bases > em { display: block; font-style: normal; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-bases-words { display: flex; flex-wrap: wrap; gap: 2px 22px; }
  .sv-bases .sv-word { font-size: var(--font-size-search-text); line-height: 30px; color: color-mix(in srgb, var(--color-ink) 66%, transparent); white-space: nowrap; }
  .sv-bases .sv-word:hover { color: var(--color-accent); }
  .sv-bases .sv-word[aria-pressed=true] { color: var(--color-ink); }
  @media (max-width: 1100px) { .sv-bases { left: 0; width: min(760px, calc(100cqw - var(--sv-pad) * 2 - 320px)); } }

  /* The wall: every result at once, in rows that fill the width. */
  .sv-wall {
    position: relative; flex: 1 1 0; min-height: 0; margin-top: 26px; overflow: hidden auto; overscroll-behavior: contain;
    scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
    transition: opacity .5s .1s, transform .75s var(--sv-ease);
  }
  .sv[data-idle=true] .sv-wall { opacity: 0; transform: translateY(70px); pointer-events: none; transition-delay: 0s; }
  .sv-inner { position: relative; min-height: 100%; }
  .sv-tile {
    position: absolute; left: 0; top: 0; color: var(--color-ink); text-align: left; cursor: pointer;
    transition: transform .55s var(--sv-ease), width .55s var(--sv-ease), height .55s var(--sv-ease), opacity .35s;
    animation: sv-rise .6s var(--sv-ease) both;
  }
  @keyframes sv-rise { from { opacity: 0; translate: 0 26px; } }
  .sv-ph {
    position: absolute; inset: 0 0 54px; display: block; overflow: hidden; border-radius: var(--radius-search-picture);
    background: var(--color-raised-1); box-shadow: var(--shadow-search-tile); transition: box-shadow .25s;
  }
  .sv-tile:hover .sv-ph { box-shadow: var(--shadow-search-tile-hover); }
  .sv-ph > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .5s; -webkit-user-drag: none; }
  .sv-ph > img.on { opacity: 1; }
  .sv-nopic {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 14px; text-align: center;
    font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted);
  }
  .sv-bars { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; gap: 4px; }
  .sv-bars i { flex: 1; height: 2px; border-radius: var(--radius-4); background: var(--color-search-bar); }
  .sv-bars i.on { background: var(--color-search-light); }
  .sv-tile > strong {
    position: absolute; left: 0; right: 0; bottom: 22px; font-size: var(--font-size-search-text); font-weight: var(--weight-medium); line-height: 1.3;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sv-tile > small {
    position: absolute; left: 0; right: 0; bottom: 2px; font-size: var(--font-size-12); line-height: 1.3; color: var(--color-ink-muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sv-tile > small b { color: var(--color-accent); }
  .sv-none { margin: 8cqh var(--sv-pad) 0 var(--sv-left, var(--sv-pad)); font-size: var(--font-size-16); line-height: 1.7; color: var(--color-ink-muted); }
  .sv-none strong { display: block; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.015em; color: var(--color-ink); }

  /* A model opens where it stands: its picture grows, the wall falls back into the dark, its details stand beside it. */
  .sv[data-open=true] .sv-wall { overflow: hidden; }
  .sv[data-open=true] .sv-tile { opacity: .06; pointer-events: none; }
  .sv[data-open=true] .sv-tile.is-sel { opacity: 0; }
  .sv-veil { position: absolute; inset: 0; display: none; cursor: default; }
  .sv[data-open=true] .sv-veil { display: block; }
  .sv-big {
    position: absolute; left: 0; top: 0; margin: 0; overflow: hidden; border-radius: var(--radius-search-picture); background: var(--color-raised-1);
    box-shadow: var(--shadow-search-big); will-change: transform;
    transition: transform .55s var(--sv-ease), width .55s var(--sv-ease), height .55s var(--sv-ease), opacity .3s;
  }
  .sv-big.is-leaving { opacity: 0; transition-delay: 0s, 0s, 0s, .2s; }
  .sv-big > button { display: block; width: 100%; height: 100%; cursor: zoom-in; }
  .sv-big :is(img, video) { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sv-big video { object-fit: contain; background: var(--color-search-video); }
  .sv-model {
    position: absolute; left: 52%; right: var(--sv-pad); top: var(--sv-top, 200px); bottom: 0; display: flex; flex-direction: column;
    max-width: 660px; opacity: 0; transform: translateX(30px); pointer-events: none; transition: opacity .35s, transform .5s var(--sv-ease);
  }
  .sv[data-open=true] .sv-model { opacity: 1; transform: none; pointer-events: auto; transition-delay: .12s; }
  .sv-model-scroll {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; padding: 0 18px 30px 0; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  h2 { margin: 0; font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.015em; line-height: 1.15; overflow-wrap: anywhere; }
  h3 { margin: 28px 0 8px; font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .sv-who { margin: 8px 0 0; font-size: var(--font-size-search-text); color: color-mix(in srgb, var(--color-ink) 72%, transparent); }
  .sv-who b, .sv-vers small { color: var(--color-accent); }
  .sv-links { display: flex; flex-wrap: wrap; align-items: center; gap: 0 22px; margin: 4px 0 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .sv-links .sv-tool { color: var(--color-accent); }
  .sv-links .sv-tool:hover:not(:disabled) { color: var(--color-ink); }
  .sv-vers { display: flex; flex-wrap: wrap; gap: 4px 22px; max-height: 112px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-vers button {
    color: color-mix(in srgb, var(--color-ink) 42%, transparent); font-size: var(--font-size-18); line-height: 1.5; cursor: pointer; transition: color .15s;
  }
  .sv-vers button:hover:not(:disabled) { color: var(--color-ink); }
  .sv-vers button[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-vers small { margin-left: 6px; font-size: var(--font-size-11); font-weight: var(--weight-regular); }
  .sv-vers em { margin-left: 7px; font-style: normal; font-size: var(--font-size-12); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink) 46%, transparent); }
  .sv-vers button[aria-pressed=true] em { color: var(--color-accent); }
  .sv-samples { display: flex; flex-wrap: wrap; gap: 8px; max-height: 184px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-samples button {
    position: relative; width: 64px; height: 84px; border-radius: var(--radius-4); overflow: hidden; background: var(--color-raised-1);
    opacity: .45; cursor: pointer; transition: opacity .2s;
  }
  .sv-samples button:hover, .sv-samples button[aria-pressed=true] { opacity: 1; }
  .sv-samples img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sv-samples i { position: absolute; right: 5px; bottom: 4px; font-style: normal; font-size: var(--font-size-10); color: var(--color-search-light); text-shadow: 0 1px 4px var(--color-search-video); }
  .sv-by { margin-top: 10px; }
  .sv-trig { display: flex; flex-wrap: wrap; gap: 2px 18px; max-height: 132px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-trig button {
    color: color-mix(in srgb, var(--color-ink) 82%, transparent); font-size: var(--font-size-search-text); line-height: 1.7; text-align: left; cursor: copy; transition: color .15s;
  }
  .sv-trig button:hover { color: var(--color-accent); }
  .sv-note { margin: 6px 0 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-files section { margin: 0; }
  .sv-files section + section { margin-top: 20px; }
  .sv-files h4 {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 10px 0 2px;
    font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-muted);
  }
  .sv-files section:only-of-type h4 { display: none; }
  .sv-files h4 span { margin-left: 6px; font-size: var(--font-size-11); opacity: .6; }
  .sv-files .group-note { margin: 0 0 4px; font-size: var(--font-size-12); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-file { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 5px 0; }
  .sv-file label { display: flex; align-items: flex-start; gap: 12px; min-width: 0; cursor: pointer; }
  .sv-file input { flex: none; width: 16px; height: 16px; margin: 4px 0 0; accent-color: var(--color-accent); }
  .sv-file label > span { min-width: 0; }
  .sv-file strong { display: block; font-size: var(--font-size-search-text); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink) 62%, transparent); overflow-wrap: anywhere; }
  .sv-file.is-on strong { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-file small { display: block; font-size: var(--font-size-search-file); line-height: 1.5; color: var(--color-ink-muted); }
  .sv-file.is-locked label { cursor: default; opacity: .55; }
  .sv-file-tools { display: flex; flex: none; gap: 16px; }
  .sv-file-tools .sv-tool { font-size: var(--font-size-13); white-space: nowrap; }
  .sv-dest { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 20px; }
  .sv-dest awiw-folder-field { flex: 1 1 100%; display: block; }
  .sv-dest small { order: 9; flex: 1 1 0; min-width: 0; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); }
  .sv-dest .sv-tool { min-height: 30px; color: var(--color-accent); }
  .sv-dest .sv-tool:hover:not(:disabled) { color: var(--color-ink); }
  .sv-about {
    margin: 0; font-size: var(--font-size-14); line-height: 1.7; color: color-mix(in srgb, var(--color-ink) 62%, transparent); white-space: pre-line;
    overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden;
  }
  .sv-about.is-open { display: block; }
  .sv-facts { display: flex; flex-wrap: wrap; gap: 2px 20px; margin: 30px 0 0; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); }
  .sv-facts span { overflow-wrap: anywhere; min-width: 0; }
  .sv-facts b { color: var(--color-ink-muted); user-select: text; }
  .sv-go { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 26px; padding: 18px 0 30px; }
  .sv-go .sv-tool:last-child { margin-left: auto; }
  .sv-pill {
    display: inline-flex; align-items: center; justify-content: center; height: 46px; min-height: 46px; padding: 0 30px; border: 0; border-radius: var(--radius-pill);
    background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-search-text); font-weight: var(--weight-medium); cursor: pointer;
    transition: background .15s, opacity .15s;
  }
  .sv-pill:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 86%, var(--color-search-light)); }
  .sv-pill:disabled { opacity: .4; cursor: default; }
  .sv :is(.sv-tool, .sv-word, .sv-tile, .sv-pill, .sv-field, .sv-vers button, .sv-samples button, .sv-trig button, .sv-big > button):focus-visible {
    outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-4);
  }

  /* Before ratings are chosen. */
  .sv-gate { align-items: flex-start; justify-content: center; padding: 0 var(--sv-pad); }
  .sv-gate > div { max-width: 760px; }
  .sv-gate h2 { font-size: var(--font-size-44); letter-spacing: -.02em; }
  .sv-gate p { margin: 14px 0 10px; font-size: var(--font-size-16); line-height: 1.7; color: var(--color-ink-muted); }
  .sv-gate .sv-tool { color: var(--color-accent); font-size: var(--font-size-16); }

  /* The picture at full size: the whole screen, click anywhere to leave. */
  .sv-preview { position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; overflow: hidden; }
  .sv-preview::backdrop { background: transparent; }
  .sv-preview > button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 3vh 3vw; border: 0; background: none; cursor: zoom-out; }
  .sv-preview img { max-width: 94vw; max-height: 94dvh; border-radius: var(--radius-search-picture); object-fit: contain; }

  /* The download review on the full-screen sheet the Civitai screens open over the page. */
  .sv-sheet {
    position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0 0 56px; border: 0; border-radius: 0;
    background: var(--color-civitai-sheet); -webkit-backdrop-filter: blur(34px) saturate(1.15); backdrop-filter: blur(34px) saturate(1.15); box-shadow: none;
    color: var(--color-ink); overflow: hidden auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  .sv-sheet[open] { display: block; animation: sv-sheet-in .32s ease; }
  .sv-sheet::backdrop { background: transparent; }
  @keyframes sv-sheet-in { from { opacity: 0; } }
  .sv-sheet > awiw-civitai-download-review { width: min(820px, calc(100% - 64px)); margin: 0 auto; padding: 11vh 0 0; animation: sv-sheet-rise .45s var(--sv-ease); }
  @keyframes sv-sheet-rise { from { opacity: 0; transform: translateY(18px); } }

  @media (max-width: 1100px) { .sv { --sv-pad: 28px; } .sv-model { left: 50%; } .sv-model h2 { font-size: var(--font-size-28); } .sv-state { max-width: 44%; } }
  @media (max-height: 760px) { .sv-head { padding-top: 24px; } .sv-ratings { top: 18px; } .sv-state { top: 54px; } .sv-wall { margin-top: 18px; } }

  /* The app's "reduce motion": nothing moves or fades (the old page-wide rule, src/styles.css:173-174). */
  :host-context([data-motion=reduced]) *, :host-context([data-motion=reduced]) *::before, :host-context([data-motion=reduced]) *::after { animation: none; transition: none; }
`;
