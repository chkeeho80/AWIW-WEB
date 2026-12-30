// Civitai › Studio's look: pictures on the dark page, lit by the colours of the one looked at, and words beside them without
// boxes. Sizes are the page's own units (studio.ts measure()); the pictures' places and movement are stage.ts's.
import { css } from 'lit';

export const studioStyles = css`
  :host { position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-civitai-page); }
  .sd { position: relative; overflow: hidden; background: var(--color-civitai-page); font-size: var(--font-size-16); line-height: 1.5; word-break: keep-all; isolation: isolate; --glow: .16; }
  .sd:is([data-at=open], [data-at=one]) { --glow: .3; }
  .sd[data-at=look] { --glow: .42; }
  .sd:is([data-at=write], [data-at=rest], [data-at=blank]) { --glow: .1; }
  .sd :where(h2, h4, h5, p) { margin: 0; }
  .sd-glow i { position: absolute; inset: -12%; background-position: center; background-size: cover; filter: blur(110px) saturate(1.2); opacity: 0; transition: opacity 1.6s ease; }
  .sd-glow i.is-on { opacity: var(--glow); }
  .sd-shade { position: absolute; inset: 0; background: var(--studio-shade); }
  .sd-world { position: absolute; inset: 0; pointer-events: none; }

  /* A picture. */
  .sd-tile { position: absolute; left: 0; top: 0; overflow: hidden; border-radius: var(--radius-studio-picture); background: var(--color-studio-blank); cursor: pointer; pointer-events: auto; user-select: none; contain: strict; }
  .sd-tile img { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; transition: opacity .25s; }
  .sd-tile .sd-big { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; transition: opacity .25s; }
  .sd-tile:has(.sd-big.is-on) > img:not(.sd-big) { opacity: 0; }
  .sd-tile video.sd-big { pointer-events: auto; }
  .sd-tile .sd-big.is-on { opacity: 1; }
  .sd-tile p { display: grid; place-items: center; height: 100%; padding: 16px; overflow: hidden; color: var(--color-studio-faint); font-size: var(--font-size-14); line-height: 1.45; text-align: center; overflow-wrap: anywhere; }
  .sd-tile .sd-first { align-content: end; justify-items: start; padding: 26px 30px; color: var(--color-ink-muted); font-size: var(--font-size-22); font-weight: var(--weight-medium); text-align: left; }
  .sd-tile.is-gone img { display: none; }
  .sd-tile i { position: absolute; right: 0; top: 0; padding: 6px 8px 18px 26px; background: var(--studio-corner-shade); font-size: var(--font-size-13); font-style: normal; font-weight: var(--weight-medium); text-shadow: var(--shadow-studio-words); opacity: 0; transition: opacity .25s; }
  .sd-tile.is-timed i { opacity: 1; }
  .sd-tile em { position: absolute; inset: auto 0 0; padding: 24px 9px 7px; background: var(--studio-note-shade); font-size: var(--font-size-13); font-style: normal; font-weight: var(--weight-medium); line-height: 17px; opacity: 0; transition: opacity .25s; pointer-events: none; }
  .sd-tile em:empty { display: none; }
  .sd-tile em u { color: var(--color-attention); text-decoration: none; }
  .sd-tile.is-told em { opacity: 1; }
  .sd-tile s { position: absolute; left: 8px; top: 8px; min-width: 28px; height: 28px; padding: 0 8px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-15); font-weight: var(--weight-bold); line-height: 28px; text-align: center; text-decoration: none; transform: scale(0); }
  .sd-tile.is-picked s { transform: none; }
  .sd-tile.is-picked img { opacity: .28; }
  .sd-tile.is-held { cursor: grabbing; box-shadow: var(--shadow-studio-held); }
  .sd[data-at=look] .sd-tile { outline: 0; cursor: default; }
  .sd-cap, .sd-label { position: absolute; left: 0; top: 0; white-space: nowrap; pointer-events: none; }
  .sd-cap { z-index: var(--layer-studio-words); }
  .sd-cap > * { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .sd-cap :is(b, .sd-capname) { font-size: var(--font-size-16); font-weight: var(--weight-medium); line-height: 25px; }
  .sd-cap span { color: var(--color-studio-faint); font-size: var(--font-size-14); line-height: 22px; }
  .sd-cap span[data-at=stopped] { color: var(--color-board-bad); }
  .sd-cap span:is([data-at=unsure], [data-at=changed], [data-at=going]) { color: var(--color-attention); }
  .sd-cap :is(button, a) { pointer-events: auto; }
  .sd-cap .sd-gathered { display: flex; align-items: center; gap: 22px; overflow: visible; } .sd-gathered p { min-width: 0; } .sd-gathered b, .sd-gathered span { display: block; }
  .sd-label { color: var(--color-ink-muted); font-weight: var(--weight-medium); }
  .sd-label i { margin-left: 7px; color: var(--color-studio-faint); font-style: normal; font-weight: var(--weight-regular); }

  /* Words that act: a word, the lime button, a soft pill. */
  .sd-word { color: var(--color-ink-muted); font-size: inherit; font-weight: var(--weight-medium); text-decoration: none; white-space: nowrap; cursor: pointer; }
  .sd-word:hover:not(:disabled) { color: var(--color-ink); }
  .sd-word:disabled, .sd-word.is-off { opacity: .35; cursor: default; }
  .sd-word.is-lit { color: var(--color-accent); }
  .sd-word:focus-within { outline: var(--focus-outline); outline-offset: var(--focus-gap); }
  .sd-go { display: inline-flex; align-items: center; justify-content: center; height: 54px; padding: 0 29px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-18); font-weight: var(--weight-bold); text-decoration: none; white-space: nowrap; }
  .sd-go:hover:not(:disabled) { background: var(--color-studio-go); }
  .sd-go:active:not(:disabled) { transform: scale(.97); }
  .sd-go.is-small { height: 42px; padding: 0 21px; font-size: var(--font-size-16); }
  .sd-go.is-danger { background: var(--color-danger); }
  .sd-go.is-busy { background: var(--color-line-strong); color: var(--color-ink); opacity: 1; font-variant-numeric: tabular-nums; }
  .sd-pill, .sd-more { height: 38px; padding: 0 17px; border-radius: var(--radius-pill); background: var(--color-line-strong); font-size: var(--font-size-15); font-weight: var(--weight-medium); white-space: nowrap; }
  .sd-pill { color: var(--color-ink); }
  :is(.sd-pill, .sd-more):hover:not(:disabled) { background: var(--color-studio-pill); }
  .sd-off { flex: none; width: 28px; height: 28px; border-radius: 50%; color: var(--color-studio-faint); font-size: var(--font-size-20); line-height: 26px; text-align: center; }
  .sd-off:hover:not(:disabled) { background: var(--color-line-strong); color: var(--color-ink); }
  .is-warn { color: var(--color-attention); }
  .is-bad { color: var(--color-board-bad); font-weight: var(--weight-medium); }

  /* The first page. */
  .sd-kinds { position: absolute; left: var(--left); top: 28px; z-index: var(--layer-studio-words); display: flex; gap: 26px; font-size: var(--font-size-24); font-weight: var(--weight-bold); letter-spacing: -.02em; }
  .sd-kinds button { color: var(--color-ink-subtle); }
  .sd-kinds button:hover { color: var(--color-ink-muted); }
  .sd-kinds button[aria-pressed=true] { color: var(--color-ink); }
  .sd-kinds small { margin-left: 7px; font-size: var(--font-size-15); font-weight: var(--weight-medium); letter-spacing: 0; opacity: .65; }
  .sd-kinds small:empty { display: none; }
  .sd-top { position: absolute; right: 60px; top: 28px; z-index: var(--layer-studio-words); display: flex; align-items: center; gap: 26px; min-height: 40px; }
  .sd-find { width: 250px; height: 40px; padding: 0 18px; border: 0; border-radius: var(--radius-pill); outline: 0; background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-15); }
  .sd-find:is(:hover, :focus) { background: var(--color-line-strong); }
  .sd-find::-webkit-search-cancel-button { filter: invert(1); opacity: .5; }
  .sd-gather { position: absolute; left: var(--left); right: 60px; display: flex; align-items: flex-end; justify-content: space-between; gap: 40px; }
  .sd-gather h2 { font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.025em; line-height: 40px; }
  .sd-gather p { color: var(--color-studio-faint); font-size: var(--font-size-15); }
  .sd-gather span { display: flex; flex: none; gap: 26px; }
  .sd-none { position: absolute; left: var(--left); top: 34%; z-index: var(--layer-studio-words); }
  .sd-none h2 { font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.25; }
  .sd-none p { margin: 10px 0 34px; color: var(--color-ink-muted); font-size: var(--font-size-18); }
  .sd-wait { position: absolute; left: var(--left); top: 30%; color: var(--color-ink-muted); font-size: var(--font-size-18); }
  .sd-back { position: absolute; left: var(--left); top: 34px; z-index: var(--layer-studio-back); }
  .sd-notice { position: absolute; left: 50%; top: 22px; z-index: var(--layer-studio-notice); display: grid; gap: 8px; max-width: 60%; transform: translateX(-50%); }
  .sd-notice p { padding: 12px 22px; border-radius: var(--radius-14); background: var(--color-studio-notice); color: var(--color-attention); font-size: var(--font-size-15); overflow-wrap: anywhere; }
  .sd-notice .sd-word { margin-left: 14px; }

  /* The words beside an open post. The column stands in the middle of the page's height; a longer one scrolls. */
  .sd-side { position: absolute; top: 98px; z-index: var(--layer-studio-words); display: grid; align-items: center; overflow: hidden auto; scrollbar-width: none; }
  .sd-side > div { min-width: 0; padding: 4px; }
  .sd-side h2 { font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.25; overflow-wrap: anywhere; }
  .sd :where(.sd-title-field, .sd-words-field, .sd-prompt, .sd-tags input, .sd-linked, .sd-negative input, .sd-settings input) { width: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--color-ink); font: inherit; resize: none; }
  .sd ::placeholder { color: var(--color-ink-subtle); opacity: 1; }
  .sd :is(input, textarea):disabled { opacity: 1; -webkit-text-fill-color: currentcolor; }
  .sd .sd-title-field { font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.25; }
  .sd .sd-words-field { height: 60px; margin-top: 10px; font-size: var(--font-size-18); line-height: 1.6; scrollbar-width: none; }
  .sd-said { margin-top: 12px; color: var(--color-ink-muted); font-size: var(--font-size-18); line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
  .sd-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 15px; min-height: 30px; margin-top: 12px; color: var(--color-ink-muted); font-weight: var(--weight-medium); }
  .sd-tags button:hover:not(:disabled) { color: var(--color-ink); text-decoration: line-through; }
  .sd .sd-tags input { width: 130px; font-weight: var(--weight-regular); }
  .sd-tags small, .sd-line small { color: var(--color-studio-faint); font-size: var(--font-size-14); font-weight: var(--weight-regular); }
  .sd .sd-linked { margin-top: 8px; color: var(--color-ink-muted); font-size: var(--font-size-15); }
  .sd-say { margin-top: 14px; color: var(--color-ink-muted); line-height: 1.65; text-wrap: pretty; }
  .sd-reason { margin-top: 14px; color: var(--color-board-bad); font-size: var(--font-size-15); overflow-wrap: anywhere; }
  .sd h5 { margin-top: 30px; color: var(--color-studio-faint); font-size: var(--font-size-15); font-weight: var(--weight-medium); }
  .sd-model { display: flex; align-items: center; gap: 14px; min-height: 28px; margin-top: 10px; }
  .sd-model b { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: var(--weight-medium); }
  .sd-model span { flex: none; color: var(--color-ink-muted); font-size: var(--font-size-14); }
  .sd-model > div { min-width: 0; } .sd-model > div span { display: block; overflow-wrap: anywhere; }
  .sd-model.is-warn b { color: var(--color-attention); }
  .sd-with { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; align-items: center; gap: 0 16px; margin-top: 12px; }
  .sd-with.is-apart { grid-template-columns: minmax(0, 1fr) auto; }
  .sd-acts { display: flex; align-items: center; gap: 14px; } .is-apart > .sd-acts { padding-right: 42px; }
  .sd .sd-face { position: relative; display: grid; place-items: center; width: 46px; height: 60px; border-radius: var(--radius-6); overflow: hidden; background: var(--color-line-strong); color: var(--color-ink-muted); font-size: var(--font-size-18); font-weight: var(--weight-medium); line-height: 1; }
  .sd-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; } .is-off > .sd-face { opacity: .4; }
  .sd .sd-goer { display: flex; align-items: center; gap: 10px; margin-top: 6px; } .sd .sd-goer .sd-face { flex: none; width: 30px; height: 38px; font-size: var(--font-size-14); }
  .sd-with.is-apart { margin-top: 26px; }
  .sd-ways { display: flex; flex-wrap: wrap; gap: 8px 32px; margin-top: 22px; font-size: var(--font-size-15); font-weight: var(--weight-medium); } .sd-ways span { display: flex; align-items: center; gap: 12px; }
  .sd-with b { display: block; overflow: hidden; text-overflow: ellipsis; font-weight: var(--weight-medium); line-height: 24px; }
  .sd-with span { display: block; color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 24px; }
  .sd-with.is-off :is(b, span) { color: var(--color-studio-faint); }
  .sd-weight { width: 56px; height: 24px; margin-left: 4px; padding: 0 4px; border: 0; border-radius: var(--radius-7); outline: 0; background: var(--color-line-strong); color: var(--color-ink); font: inherit; text-align: center; appearance: textfield; }
  .sd-weight::-webkit-inner-spin-button { display: none; }
  .sd-made { margin-top: 10px; transition: opacity .25s; } .sd-made.is-dim { opacity: .45; }
  .sd .sd-prompt { field-sizing: content; min-height: 26px; max-height: 156px; font-size: var(--font-size-15); line-height: 1.65; scrollbar-width: none; } .sd .sd-prompt[data-solo] { max-height: 86px; }
  .sd-negative { display: flex; gap: 12px; margin-top: 8px; color: var(--color-studio-faint); font-size: var(--font-size-14); } .sd-negative span { flex: none; }
  .sd-settings { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 8px; color: var(--color-studio-faint); font-size: var(--font-size-14); }
  .sd-settings label { display: flex; gap: 6px; } .sd-settings b { color: var(--color-ink); font-weight: var(--weight-regular); overflow-wrap: anywhere; }
  p.sd-prompt { overflow: hidden auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  .sd-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px; margin-top: 16px; }
  .sd-bar { display: flex; align-items: center; gap: 20px; margin-top: 32px; }
  .sd-bar .sd-go { flex: none; }
  .sd-bar small { color: var(--color-studio-faint); font-size: var(--font-size-14); line-height: 1.45; } .sd-bar small.is-warn { color: var(--color-attention); }
  .sd-foot { display: flex; flex-wrap: wrap; gap: 4px 22px; margin-top: 26px; color: var(--color-studio-faint); font-size: var(--font-size-14); }
  .sd-foot .sd-word { color: var(--color-studio-faint); font-weight: var(--weight-regular); } .sd-foot .sd-word:hover:not(:disabled) { color: var(--color-ink); }
  .sd-trouble { margin-top: 22px; color: var(--color-board-bad); font-size: var(--font-size-15); overflow-wrap: anywhere; } .sd-trouble span { display: flex; align-items: center; gap: 20px; margin-top: 10px; }
  .sd-nth { display: flex; align-items: baseline; gap: 16px; } .sd-nth b { font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.25; } .sd-nth i { color: var(--color-ink-subtle); font-style: normal; } .sd-nth span { color: var(--color-ink-muted); }
  .sd-number { display: flex; align-items: flex-end; gap: 16px; margin-top: 22px; }
  .sd-number label { flex: 1; color: var(--color-studio-faint); font-size: var(--font-size-15); }
  .sd-number input { display: block; width: 100%; height: 46px; margin-top: 8px; padding: 0 18px; border: 0; border-radius: var(--radius-12); outline: 0; background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-18); appearance: textfield; }
  .sd-number input:focus { background: var(--color-line-strong); }
  .sd-number input::-webkit-inner-spin-button { display: none; }
  .sd-under { position: absolute; left: var(--left); z-index: var(--layer-studio-words); display: flex; align-items: center; gap: 24px; color: var(--color-studio-faint); font-size: var(--font-size-15); }

  /* Adding to an open post: the recent pictures rise from below. */
  .sd-tray { position: absolute; inset: auto 0 0; z-index: var(--layer-studio-tray); display: flex; align-items: center; gap: 26px; height: 412px; padding: 0 60px 290px var(--left); background: var(--studio-tray); }
  .sd-tray h2 { font-size: var(--font-size-20); font-weight: var(--weight-bold); } .sd-tray span { flex: 1; color: var(--color-studio-faint); }

  /* Before it goes. */
  .sd-look h4 { font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; }
  .sd-stay, .sd-goes { position: absolute; top: 50%; z-index: var(--layer-studio-words); width: 21%; max-height: 72%; overflow: hidden auto; scrollbar-width: none; transform: translateY(-58%); }
  .sd-stay { left: calc(var(--left) + 1%); text-align: right; } .sd-goes { right: 60px; }
  .sd-stay :is(h4, b) { color: var(--color-ink-muted); }
  .sd-item { margin-top: 19px; } .sd-item b { display: block; font-weight: var(--weight-medium); line-height: 26px; overflow-wrap: anywhere; } .sd-item i { font-style: normal; }
  .sd-item span { display: block; color: var(--color-ink-muted); font-size: var(--font-size-15); line-height: 23px; text-wrap: pretty; overflow-wrap: anywhere; } .sd-stay .sd-item span { color: var(--color-studio-faint); }
  .sd-goes > .sd-word { margin-top: 22px; }
  .sd-send { position: absolute; inset: auto 0 11% calc(var(--left) + 1% - 60px); z-index: var(--layer-studio-words); display: flex; align-items: center; justify-content: center; gap: 28px; }
  .sd-send [data-away=true] { visibility: hidden; }

  /* A question over the page. */
  .sd-ask-veil { width: min(520px, calc(100vw - 120px)); margin: auto; padding: 34px 38px 32px; border: 0; border-radius: var(--radius-24); background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window); }
  .sd-ask-veil::backdrop { background: color-mix(in srgb, var(--color-stage) 72%, transparent); }
  .sd-ask h2 { margin: 0; font-size: var(--font-size-22); font-weight: var(--weight-bold); line-height: 1.35; letter-spacing: -.02em; overflow-wrap: anywhere; word-break: keep-all; }
  .sd-ask p { margin: 10px 0 0; color: var(--color-ink-muted); font-size: var(--font-size-15); word-break: keep-all; }
  .sd-ask > div:last-child { display: flex; align-items: center; gap: 24px; margin-top: 26px; }
  .sd-ask-pictures { display: flex; gap: 4px; height: 84px; margin-bottom: 20px; } .sd-ask-pictures img { height: 100%; border-radius: var(--radius-studio-picture); }
  .sd-field { width: 100%; height: 48px; margin-top: 16px; padding: 0 18px; border: 0; border-radius: var(--radius-12); outline: 0; background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-16); } .sd-field:focus { background: var(--color-line-strong); }
  .sd-hidden { position: absolute; width: 1px; height: 1px; opacity: 0; }

  @container style(--motion: full) {
    .sd-tile s { transition: transform .35s var(--ease-board); }
    .sd-cap { transition: opacity .3s; }
    .sd-label { transition: opacity .3s; }
    :is(.sd-word, .sd-kinds button, .sd-off) { transition: color .2s, background .2s; }
    .sd-go { transition: background .2s, transform .3s var(--ease-board); }
    :is(.sd-side > div, .sd-under, .sd-look, .sd-none, .sd-gather, .sd-doc, .sd-outline) { animation: sd-in .3s .08s both; }
    .sd-tray { animation: sd-up .5s var(--ease-board); }
    .sd-ask-veil[open] { animation: sd-in .3s; }
  }
  @container style(--motion: reduced) { .sd-glow i, .sd-tile :is(img, i, em, .sd-big) { transition: none; } }
  @keyframes sd-in { from { opacity: 0; } }
  @keyframes sd-up { from { transform: translateY(100%); } }
`;
