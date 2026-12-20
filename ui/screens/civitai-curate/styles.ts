// Curate's look, from the old gallery rules as they were drawn (src/studio-civitai-curate.css:117-216,310-335 with the
// winning #main overrides of :217-236,319-320, measured on the running old app 2026-12-20). The room is near-black with two
// slow lights in the picture's colours; pictures stand in 3D (perspective 1800 px) over a floor that darkens; the street's
// places breathe. Painted in page order: the stage (glows, street, strip, floor, wall veils, caption, count) as one layer,
// then the words over it. Each picture's and place's own stacking is set by the gallery as it moves them.
import { css } from 'lit';

export const curateStyles = css`
  :host { display: flex; flex: 1 1 0; min-width: 0; min-height: 0; }
  .cg { position: relative; flex: 1 1 0; min-height: 0; overflow: hidden; background: var(--color-civitai-page); color: var(--color-ink); font-size: var(--font-size-13); line-height: 1.5; user-select: none; isolation: isolate; }
  /* The stage keeps the pictures' own stacking inside it, so the words drawn after it stay over them (old z-index 0, :117);
     inside it the wall veils and the count stand over the wall's pictures, the floor under them. */
  .cg-stage { position: absolute; inset: 0; overflow: hidden; isolation: isolate; }

  /* The two lights: the colour changes over 1.4 s, each drifts on its own slow beat. */
  .cg-glow { position: absolute; width: 110%; aspect-ratio: 1; border-radius: 50%; pointer-events: none; opacity: .3; will-change: transform;
    background: radial-gradient(closest-side, var(--cg-c) 0%, color-mix(in srgb, var(--cg-c) 55%, transparent) 38%, transparent 100%);
    transition: --cg-c 1.4s ease; animation: cg-drift 26s ease-in-out infinite alternate; }
  .cg-glow-a { left: -38%; top: -95%; }
  .cg-glow-b { right: -40%; bottom: -100%; animation-duration: 34s; animation-direction: alternate-reverse; }
  @keyframes cg-drift { from { transform: translate(0, 0) scale(1); } to { transform: translate(6%, 4%) scale(1.12); } }
  .cg-floor { position: absolute; left: 0; right: 0; bottom: 0; height: 22%; background: var(--floor-curate); pointer-events: none; }

  /* The three distances: the street comes from far (1.9) as the pictures shrink away (.35). */
  .cg-strip, .cg-street { position: absolute; inset: 0; perspective: 1800px; transition: opacity .55s, transform .8s cubic-bezier(.2, .8, .2, 1); }
  .cg-stage[data-level=street] .cg-strip { opacity: 0; transform: scale(.35); pointer-events: none; }
  .cg-stage:not([data-level=street]) .cg-street { opacity: 0; transform: scale(1.9); pointer-events: none; visibility: hidden; transition: opacity .55s, transform .8s cubic-bezier(.2, .8, .2, 1), visibility 0s .6s; }
  .cg-stage[data-level=wall] .cg-strip { perspective: none; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent; }
  .cg-spacer { width: 1px; height: 0; pointer-events: none; }

  .cg-pic { position: absolute; left: 50%; top: 46%; padding: 0; border: 0; background: none; cursor: pointer; will-change: transform, opacity; transition: transform .7s cubic-bezier(.2, .8, .2, 1), opacity .5s; }
  .cg-pic > img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: var(--radius-search-picture); background: var(--color-curate-picture); box-shadow: var(--shadow-search-big); -webkit-user-drag: none; transition: box-shadow .4s; }
  .cg-refl { position: absolute; left: 0; right: 0; top: 100%; height: 38%; margin-top: 10px; border-radius: var(--radius-search-picture); background-size: 100% auto; background-position: bottom; transform: scaleY(-1); opacity: .16;
    -webkit-mask-image: var(--mask-curate-reflection); mask-image: var(--mask-curate-reflection); pointer-events: none; transition: opacity .4s; }
  .cg-stage[data-level=wall] .cg-refl { opacity: 0; }
  .cg-stage[data-level=wall] .cg-pic > img { box-shadow: var(--shadow-curate-wall); }
  .cg-stage[data-level=wall] .cg-pic:hover > img { box-shadow: var(--shadow-curate-wall-hover); }
  .cg-stage.is-moving :is(.cg-pic, .cg-hall) { transition: none; }
  /* The dimming veil is its own layer, so changing it never redraws the picture under it. */
  .cg-pic::after, .cg-hall::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius-search-picture); background: var(--color-civitai-page); opacity: var(--dim, 0); pointer-events: none; transition: opacity .5s; will-change: opacity; }
  .cg-stage.is-moving :is(.cg-pic, .cg-hall)::after { transition: none; }

  .cg-hall { position: absolute; left: 50%; top: 50%; padding: 0; border: 0; background: none; color: var(--color-ink); font: inherit; text-align: left; cursor: pointer; will-change: transform; transition: transform .7s cubic-bezier(.2, .8, .2, 1), opacity .5s; }
  .cg-hall-grid { display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(3, 1fr); gap: 8px; }
  .cg-hall-grid > span { overflow: hidden; border-radius: var(--radius-4); background: var(--color-curate-picture); min-height: 0; }
  .cg-hall-grid > span:first-child { grid-column: span 2; grid-row: span 2; }
  .cg-hall-grid img { display: block; width: 100%; height: 100%; object-fit: cover; transform: scale(1.02); -webkit-user-drag: none; }
  .cg-hall.is-centre .cg-hall-grid img { animation: cg-breathe 9s ease-in-out infinite alternate; }
  .cg-hall.is-centre .cg-hall-grid > span:nth-child(2n) img { animation-duration: 12s; animation-direction: alternate-reverse; }
  .cg-hall.is-centre .cg-hall-grid > span:nth-child(3n) img { animation-duration: 15s; }
  @keyframes cg-breathe { from { transform: scale(1.02) translate(0, 0); } to { transform: scale(1.16) translate(-2%, 1.5%); } }
  .cg-hall > strong { display: block; margin-top: 22px; font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: var(--line-height-tight); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: color-mix(in srgb, var(--color-ink) 55%, transparent); transition: color .3s; }
  .cg-hall.is-centre > strong { color: var(--color-ink); }
  .cg-hall > small { display: block; margin-top: 8px; font-size: var(--font-size-search-text); color: var(--color-ink-muted); }
  .cg-hall.is-mine > small { color: var(--color-accent); }

  /* Wall veils: the scrolled wall fades under the words above and the tools below. */
  .cg-veil { position: absolute; z-index: var(--layer-curate-veil); left: 0; right: 0; pointer-events: none; opacity: 0; transition: opacity .4s; }
  .cg-veil-top { top: 0; height: 236px; background: linear-gradient(to bottom, var(--color-civitai-page) 72%, transparent); }
  .cg-veil-bottom { bottom: 0; height: 150px; background: linear-gradient(to top, var(--color-civitai-page) 45%, transparent); }
  .cg-stage[data-level=wall] .cg-veil { opacity: 1; }

  .cg-cap { position: absolute; left: 0; right: 0; top: calc(46% + 39.5%); display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; pointer-events: none; transition: opacity .3s; }
  .cg-cap > strong { font-size: var(--font-size-news-list); font-weight: var(--weight-medium); }
  .cg-cap > small { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .cg-dots { display: flex; gap: 10px; justify-content: center; margin-top: 10px; min-height: 16px; }
  .cg-dots > i { width: 16px; height: 16px; border-radius: 50%; box-shadow: var(--shadow-curate-dot); transition: background .8s; }
  .cg-stage:is([data-level=wall], [data-level=street], [data-about=true]) .cg-cap { opacity: 0; }
  .cg-count { position: absolute; z-index: var(--layer-curate-count); right: 56px; top: 48px; font-size: var(--font-size-14); color: var(--color-ink-muted); font-variant-numeric: tabular-nums; pointer-events: none; }

  /* The words over the room. */
  .cg-head { position: absolute; top: 36px; max-width: min(46%, 760px); pointer-events: none; }
  .cg-head > * { pointer-events: auto; }
  .cg-head > small { display: block; margin-bottom: 6px; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  .cg-title { margin: 0; font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cg-title > button { padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; cursor: pointer; max-width: 100%; overflow: hidden; text-overflow: ellipsis; transition: color .15s; }
  .cg-title > button:hover { color: var(--color-accent); }
  .cg[data-level=street] .cg-title { font-size: var(--font-size-28); color: var(--color-ink-muted); }
  .cg-sub { margin: 8px 0 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .cg-tool { display: inline-flex; align-items: center; min-height: 32px; padding: 0; border: 0; background: none; color: var(--color-ink-muted); font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-regular); text-decoration: none; cursor: pointer; transition: color .15s; }
  .cg-tool:hover:not(:disabled), .cg-tool.is-on { color: var(--color-accent); }
  .cg-tool:disabled { opacity: .4; cursor: default; }
  /* The key's box is the app's old 18 px square (src/styles.css:76); a longer key name runs out of it, as it was drawn. */
  .cg-tool kbd { width: 18px; height: 18px; margin-left: 8px; padding: 0; border: 0; background: none; font: inherit; font-size: var(--font-size-11); line-height: 17px; text-align: center; color: color-mix(in srgb, var(--color-ink) 38%, transparent); }
  .cg-tool.is-on kbd, .cg-place-actions .cg-tool kbd { color: inherit; opacity: .55; }
  .cg-tools { position: absolute; right: 56px; bottom: 32px; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 26px; max-width: 60%; }
  .cg-hint { position: absolute; bottom: 38px; margin: 0; font-size: var(--font-size-13); color: color-mix(in srgb, var(--color-ink-muted) 70%, transparent); pointer-events: none; white-space: pre-wrap; }
  .cg-place-actions { position: absolute; left: 0; right: 0; bottom: 84px; display: flex; justify-content: center; gap: 28px; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .cg-place-actions .cg-tool { font-size: var(--font-size-search-text); }
  .cg-place-actions .cg-tool.is-on { color: var(--color-ink); font-weight: var(--weight-medium); }
  .cg-place-actions .cg-tool.is-on:hover { color: var(--color-accent); }
  .cg-ratings { position: absolute; right: 56px; top: 74px; font-size: var(--font-size-13); }
  .cg :is(.cg-tool, .cg-pic, .cg-hall, .cg-title > button):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-4); }
  .cg-pic:focus:not(:focus-visible), .cg-hall:focus:not(:focus-visible) { outline: 0; }


  /* The query's state, the warnings and the notes under the title (old studio-civitai-curate.css:166-170). */
  .cg-status:empty { display: none; }
  .cg-note, .cg-status > p { margin: 8px 0 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .cg-warn, .cg-status > p.cg-warn { margin: 10px 0 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-progress); }
  .cg-warn .cg-tool { min-height: 0; margin-left: 6px; font-size: var(--font-size-13); }
  .cg-note { display: flex; gap: 10px; }
  .cg-summary { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cg-pending { flex-shrink: 0; color: var(--color-progress); }
  .cg-progress { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; max-width: 520px; margin: 10px 0 0; font-size: var(--font-size-13); }
  .cg-progress > awiw-progress { flex: 1 1 260px; min-width: 0; }
  .cg-stop { min-height: 32px; padding: 0 14px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: var(--color-ink); font-size: var(--font-size-13); }
  /* The empty wall (old :180-183). */
  .cg-empty { position: absolute; left: 0; right: 0; top: 42%; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 0 56px; text-align: center; }
  .cg-empty > p { margin: 0; max-width: 560px; font-size: var(--font-size-18); line-height: 1.7; color: var(--color-ink-muted); }
  .cg-empty > div { display: flex; gap: 26px; }
  .cg-empty .cg-tool.is-on { font-size: var(--font-size-16); }
  /* "About this picture" beside the picture that stepped aside (old :184-216,319-320). */
  .cg-about { position: absolute; right: 7%; top: 17%; bottom: 96px; width: min(32%, 560px); overflow: hidden auto; overscroll-behavior: contain; padding-right: 14px; user-select: text;
    scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent; animation: cg-about-in .5s cubic-bezier(.2, .8, .2, 1); }
  @keyframes cg-about-in { from { opacity: 0; transform: translateX(30px); } }
  .cg-about > h2 { margin: 0; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.01em; overflow-wrap: anywhere; }
  .cg-about > h2 > a { color: inherit; text-decoration: none; }
  .cg-about > h2 > a:hover { color: var(--color-accent); }
  .cg-about h3 { margin: 26px 0 6px; font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .cg-about .curate-prompt { margin: 0; font-size: var(--font-size-16); line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; color: color-mix(in srgb, var(--color-ink) 86%, transparent); }
  .cg-about .curate-prompt.is-short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .cg-about-links { display: flex; flex-wrap: wrap; gap: 2px 24px; margin-top: 10px; }
  .cg-about-links .cg-tool { color: var(--color-accent); }
  .cg-about-links .cg-tool:hover:not(:disabled) { color: var(--color-ink); }
  .cg-about details { margin-top: 18px; }
  .cg-about summary { padding: 4px 0; font-size: var(--font-size-13); color: var(--color-ink-muted); cursor: pointer; }
  .cg-about summary:hover { color: var(--color-ink); }
  .cg-about .curate-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 20px; margin: 10px 0 0; }
  /* No settings recorded: the old small muted line (12 px, 1.8, 12 px above and below — measured on the old screen). */
  .cg-about .cg-facts-none { grid-column: 1 / -1; margin: 12px 0; font-size: var(--font-size-12); line-height: 1.8; color: var(--color-ink-muted); }
  .cg-about .curate-facts dt { font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .cg-about .curate-facts dd { margin: 3px 0 0; font-size: var(--font-size-14); overflow-wrap: anywhere; }
  .cg-about h4 { margin: 12px 0 4px; font-size: var(--font-size-13); font-weight: var(--weight-medium); }
  .cg-about pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .cg-models .curate-related-grid { display: grid; gap: 16px; margin-top: 4px; }
  .cg-models :is(.curate-related-card, .curate-unverified-reference) { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 12px; }
  .cg-models .curate-unverified-reference { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .cg-models :is(.curate-related-card > img, .curate-resource-placeholder) { width: 44px; height: 58px; border-radius: var(--radius-4); object-fit: cover; }
  .cg-models .curate-resource-placeholder { display: grid; place-items: center; overflow: hidden; background: var(--color-curate-picture); font-size: var(--font-size-10); color: var(--color-ink-muted); }
  .cg-models .curate-related-card > div { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
  .cg-models strong { font-size: var(--font-size-search-text); font-weight: var(--weight-medium); line-height: 1.4; overflow-wrap: anywhere; color: var(--color-ink); }
  .cg-models :is(small, .curate-presence, p) { margin: 0; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); }
  .cg-models .curate-presence.owned { color: var(--color-accent); }
  .cg-link { min-height: 28px; padding: 0; color: var(--color-accent); font-size: var(--font-size-13); text-decoration: none; display: inline-flex; align-items: center; }
  .cg-link:hover { color: var(--color-ink); }
  /* The four questions, asked over the room above the tools. */
  .cg-ask awiw-question { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); width: min(720px, calc(100% - 56px)); }
  /* No ratings chosen yet (old studio-civitai-curate.css:99-103, the panel in the middle). */
  .cg-gate { position: relative; align-self: center; width: min(100%, 630px); margin: auto; padding: 34px; border: 1px solid var(--color-line); border-radius: var(--radius-12); background: var(--color-raised-1); text-align: left; }
  .cg:has(> .cg-gate) { display: flex; }
  .cg-gate-icon { display: block; width: 42px; height: 42px; border-radius: var(--radius-8); background: color-mix(in srgb, var(--color-info) 14%, transparent) url(/public/icons/sliders-horizontal.svg) center / 22px no-repeat; }
  .cg-gate h2 { margin: 18px 0 10px; font-size: var(--font-size-20); }
  .cg-gate p { margin: 0 0 22px; max-width: 56ch; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .cg-gate-button { min-height: 36px; padding: 0 14px; border: 1px solid var(--color-line-strong); border-radius: var(--radius-8); font-size: var(--font-size-13); }
  .cg-gate-button:hover { background: var(--color-line); }
  /* While a window is open the room's light and the places rest (old :root:has(dialog[open]), which cannot see into shadow roots). */
  .cg[data-window] :is(.cg-glow, .cg-hall-grid img) { animation-play-state: paused; }
  /* Clear of the floating side menu where it floats: the shell's line 84 px from the window's left (src/sidebar-island.css:16-17,
     which cannot reach in here), measured from the menu's dock by the screen (ui/parts/side-menu.ts) into --cg-clear. */
  .cg-head, .cg-hint { left: max(56px, var(--cg-clear, 0px)); }
  @media (max-width: 1100px) {
    .cg-title { font-size: var(--font-size-28); }
    .cg-head, .cg-hint { left: max(28px, var(--cg-clear, 0px)); }
    .cg-tools, .cg-count, .cg-ratings { right: 28px; }
    .cg-hint { display: none; }
    .cg-hall > strong { font-size: var(--font-size-news-title); }
    .cg-about { right: 28px; width: min(40%, 420px); }
  }
  /* The app's "reduce motion": the lights stop drifting and the places stop breathing; colours and distances change at once. */
  :host-context([data-motion=reduced]) :is(.cg-glow, .cg-hall-grid img, .cg-about) { animation: none; }
  :host-context([data-motion=reduced]) :is(.cg-glow, .cg-strip, .cg-street, .cg-pic, .cg-hall, .cg-veil, .cg-cap, .cg-pic > img, .cg-refl, .cg-pic::after, .cg-hall::after, .cg-dots > i) { transition-duration: 0s; transition-delay: 0s; }
`;
