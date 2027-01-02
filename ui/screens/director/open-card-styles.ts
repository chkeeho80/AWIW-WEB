// How an opened card (open-card.ts) looks. --u is one part of the screen: everything grows with it.
import { css } from 'lit';

/** What the two sides of a card (open-side.ts, person-view.ts) and the card itself share. */
export const sideStyles = css`
  button { padding: 0; border: 0; background: none; cursor: pointer; }
  .quiet { align-self: flex-start; padding: calc(var(--u) * .3) 0; color: var(--canvas-soft); font-weight: var(--weight-medium); text-align: left; text-decoration: none; }
  .quiet:hover, .quiet[aria-expanded=true] { color: var(--canvas-ink); }
  .quiet[aria-pressed=true] { color: var(--canvas-accent); }
  .warm { color: var(--canvas-warm); }
  small { color: var(--canvas-soft); font-size: var(--font-size-open-note); font-weight: var(--weight-regular); }
  .calm { color: var(--canvas-soft); font-size: var(--font-size-open-text); line-height: 1.6; word-break: keep-all; }
  .title { width: 100%; padding: 0; border: 0; outline: none; background: none; font-size: var(--font-size-open-title); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.3; user-select: text; }
  .title::placeholder { color: var(--canvas-ink); opacity: 1; }
  textarea { display: block; width: 100%; min-height: calc(var(--u) * 7.4); max-height: calc(var(--u) * 15); field-sizing: content; padding: var(--u) calc(var(--u) * 1.15); border: 0; border-radius: var(--radius-open-field); outline: none; background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); font-size: var(--font-size-open-text); line-height: 1.6; resize: none; scrollbar-width: thin; scrollbar-color: var(--canvas-line) transparent; user-select: text; }
  textarea:focus { background: color-mix(in srgb, var(--canvas-ink) 9%, transparent); }
  textarea.short { min-height: calc(var(--u) * 4.2); font-size: var(--font-size-open-small); }
  textarea::placeholder { color: var(--canvas-soft); opacity: .8; }
  .chips { display: flex; flex-wrap: wrap; gap: calc(var(--u) * .45); }
  .chips > * { max-width: 100%; padding: calc(var(--u) * .42) calc(var(--u) * .95); overflow: hidden; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-ink) 5%, transparent); color: var(--canvas-soft); font-weight: var(--weight-medium); text-overflow: ellipsis; white-space: nowrap; transition: background .18s, color .18s; }
  .chips button:hover { background: color-mix(in srgb, var(--canvas-ink) 11%, transparent); color: var(--canvas-ink); }
  .chips button[aria-pressed=true] { background: color-mix(in srgb, var(--canvas-accent) 20%, transparent); color: var(--canvas-ink); }
  .model { display: flex; align-items: center; gap: calc(var(--u) * .9); text-align: left; --model-face: calc(var(--u) * 3.5); }
  .model b { display: block; font-size: var(--font-size-open-model); font-weight: var(--weight-medium); line-height: 1.25; }
  .model:hover b { color: var(--canvas-accent); }
  .why { color: var(--canvas-warm); }
  .maker { color: var(--canvas-soft); }
  .maker a { color: var(--canvas-ink); text-decoration: none; }
  .maker a:hover { color: var(--canvas-accent); }
  .why.bad { color: var(--canvas-bad); overflow-wrap: anywhere; user-select: text; }
  .doing { display: flex; flex-wrap: wrap; align-items: center; gap: var(--u); }
  .doing .quiet { align-self: center; }
  .go { height: calc(var(--u) * 3.5); padding: 0 calc(var(--u) * 2.2); border-radius: var(--radius-pill); background: var(--canvas-accent); color: var(--canvas-on-accent); font-size: var(--font-size-open-text); font-weight: var(--weight-bold); transition: background .18s; }
  .go:hover:not(:disabled) { background: color-mix(in srgb, var(--canvas-accent) 75%, var(--canvas-white)); }
  .go:disabled { background: var(--canvas-panel); color: var(--canvas-soft); cursor: default; }
  @container style(--motion:reduced) { .chips > *, .go { transition: none; } }
`;

export const openStyles = css`
  :host { position: absolute; inset: 0; z-index: var(--layer-canvas-large); outline: none; }
  .all { position: absolute; inset: 0; transform-origin: 0 0; transition: scale .5s var(--ease-out); font-size: var(--font-size-open-small); line-height: 1.5; }
  .all > * { transition: left .5s var(--ease-out), top .5s var(--ease-out), width .5s var(--ease-out), height .5s var(--ease-out), opacity .2s; }
  .all.aside { right: auto; bottom: auto; width: var(--wide); height: var(--high); scale: var(--aside); }
  .aside > :is(.uses, .pill, .add, .acts, .takes) { opacity: 0; pointer-events: none; }
  /* The star speaks here: what stood where it is now steps aside. */
  :host(:is([data-speaking=true], [data-speaking=both])) :is(.earlier, .mat, .how-made, .uses), :host([data-speaking=both]) :is(.big, .under, .side) { opacity: 0; pointer-events: none; }
  :host([peeking]) .all > :not(.peek) { opacity: 0; pointer-events: none; }
  .threads { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .round { position: absolute; top: calc(var(--u) * .35); right: calc(var(--u) * .35); width: calc(var(--u) * 1.7); height: calc(var(--u) * 1.7); border-radius: var(--radius-50pct); background: var(--canvas-shade); line-height: 1; opacity: 0; transition: opacity var(--duration-fast); }
  :is(.mat, .take):hover .round, .round:focus-visible { opacity: 1; }

  .mat { position: absolute; }
  .picture { position: absolute; inset: 0; width: 100%; overflow: hidden; border-radius: var(--radius-open-field); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); }
  .heard { display: flex; align-items: center; }
  .take.sound awiw-canvas-wave { flex: 1; height: 60%; }
  :is(.heard, .there) awiw-canvas-wave { flex: 1; height: 60%; margin: 0 calc(var(--u) * .7); color: var(--tint); }
  .also { position: absolute; right: calc(var(--u) * -.6); bottom: calc(var(--u) * -.6); width: 42%; aspect-ratio: 2 / 3; border-radius: var(--radius-open-small); object-fit: cover; box-shadow: var(--shadow-open-menu); }
  .role.bad { border-color: var(--canvas-warm); color: var(--canvas-warm); }
  .picture:hover { outline: 2px solid var(--tint); }
  .picture img { width: 100%; height: 100%; object-fit: cover; }
  .role { position: absolute; z-index: var(--layer-canvas-2); transform: translate(-50%, -50%); padding: calc(var(--u) * .45) calc(var(--u) * .75); border: 1px solid color-mix(in srgb, var(--tint) 55%, transparent); border-radius: var(--radius-pill); background: var(--canvas-card); font-weight: var(--weight-medium); width: max-content; line-height: 1.25; text-align: center; text-wrap: balance; }
  .role:hover:not(:disabled) { background: var(--canvas-panel); }
  .role:disabled { cursor: default; }
  .add { position: absolute; z-index: var(--layer-canvas-3); }
  .chooser { position: absolute; bottom: 100%; left: 0; width: calc(var(--u) * 18); padding: calc(var(--u) * .5); border-radius: var(--radius-open); background: var(--canvas-panel); box-shadow: var(--shadow-open-menu); }
  .chooser > button { display: block; width: 100%; padding: calc(var(--u) * .5) var(--u); border-radius: var(--radius-open-small); font-weight: var(--weight-medium); text-align: left; }
  .chooser > button:hover { background: var(--canvas-hover); }
  .there { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--u) * .4); max-height: calc(var(--u) * 13); margin-bottom: calc(var(--u) * .4); overflow: auto; scrollbar-width: thin; }
  .there button { overflow: hidden; aspect-ratio: 1; border-radius: var(--radius-open-small); }
  .there img { width: 100%; height: 100%; object-fit: cover; transition: scale var(--duration-base) var(--ease-out); }
  .there button:hover img { scale: 1.1; }

  .big { position: absolute; overflow: hidden; border-radius: var(--radius-open); background: var(--canvas-card); }
  .big > :is(img, video) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .big > video { cursor: pointer; }
  .big > .cut { background: var(--canvas-black); opacity: 0; object-fit: contain; }
  .big > .cut.see { opacity: 1; }
  :is(.told, .titled) { position: absolute; left: 50%; width: max-content; max-width: 100%; margin: 0; font-weight: var(--weight-medium); line-height: 1.22; text-align: center; white-space: pre-wrap; pointer-events: none; }
  .told { pointer-events: auto; cursor: grab; touch-action: none; }
  .told:active { cursor: grabbing; }
  .told[data-look=plain] { -webkit-text-stroke: .17em var(--color-stage); paint-order: stroke fill; }
  .told:is([data-look=film], [data-look=light]) { line-height: 1.345; }
  .told:not([data-look=plain]) { font-weight: var(--weight-regular); filter: drop-shadow(0 0 .06em color-mix(in srgb, var(--color-stage) 65%, transparent)) drop-shadow(0 0 .14em color-mix(in srgb, var(--color-stage) 55%, transparent)); }
  .told[data-look=film] { font-style: italic; font-synthesis: style; }
  .told[data-look=hand] { line-height: 1.3; text-shadow: 0 0 .22em color-mix(in srgb, var(--tint) 85%, transparent), 0 0 .4em color-mix(in srgb, var(--tint) 45%, transparent); }
  .told span { display: inline-block; }
  .told span span { display: inline; }
  .titled { color: var(--color-title-steam); font-weight: var(--weight-regular); letter-spacing: .08em; text-shadow: 0 0 .3em currentColor; }
  .unfolding > :is(img, video) { opacity: 0; }
  .mark { position: absolute; right: calc(var(--u) * 1); bottom: calc(var(--u) * .8); font-weight: var(--weight-bold); text-shadow: var(--shadow-open-words); pointer-events: none; }
  /* (So close that what was drawn anew can be told from what was there.) */
  .big > :is(img, video) { transform-origin: 50% 38%; transition: scale .35s var(--ease-out); }
  .big.near > :is(img, video) { scale: 2.6; }
  .big > .before { opacity: 0; transition: none; pointer-events: none; }
  .big > .before.see { opacity: 1; }
  .half { position: absolute; inset: 0 0 0 50%; }
  .glow { position: absolute; inset: 0; background: radial-gradient(60% 45% at 50% 100%, color-mix(in srgb, var(--canvas-accent) 34%, transparent), transparent); }
  .ask { position: absolute; left: calc(var(--u) * 1.6); right: calc(var(--u) * 1.6); bottom: calc(var(--u) * 1.5); font-size: var(--font-size-open-ask); font-weight: var(--weight-medium); line-height: 1.3; }
  .ask.waits { top: calc(var(--u) * 1.5); bottom: calc(var(--u) * 4); overflow: hidden; color: var(--canvas-soft); }
  .clock { position: absolute; left: calc(var(--u) * 1.5); bottom: calc(var(--u) * .9); font-size: var(--font-size-open-clock); font-weight: var(--weight-bold); letter-spacing: -.04em; line-height: 1.1; text-shadow: var(--shadow-open-clock); }
  .clock small { display: block; color: inherit; font-size: var(--font-size-open-text); font-weight: var(--weight-medium); letter-spacing: 0; }
  .acts { position: absolute; left: 0; right: 0; bottom: calc(var(--u) * 1.2); display: flex; justify-content: center; gap: calc(var(--u) * .4); opacity: 0; transform: translateY(calc(var(--u) * .5)); transition: opacity .2s, transform .25s var(--ease-out); pointer-events: none; }
  .big:hover .acts, .acts:focus-within, .acts.on { opacity: 1; transform: none; }
  .acts > * { height: calc(var(--u) * 2.6); padding: 0 calc(var(--u) * .95); border: 0; border-radius: var(--radius-pill); background: var(--on, var(--canvas-glass-lit)); backdrop-filter: blur(14px); font-weight: var(--weight-medium); white-space: nowrap; pointer-events: auto; }
  .acts button:hover, .acts button[aria-pressed=true] { background: var(--canvas-ink); color: var(--canvas-ground); }
  .acts.on { flex-wrap: wrap; }
  .acts.below { --on: var(--canvas-panel); right: auto; bottom: auto; }
  .acts .tells { flex: 0 0 60%; margin: 0 20%; height: auto; background: none; backdrop-filter: none; text-align: center; font-size: var(--font-size-open-note); text-shadow: var(--shadow-open-words); }
  .fix { flex: 0 1 calc(var(--u) * 20); min-width: 0; outline: none; user-select: text; }
  .framing { position: absolute; overflow: hidden; outline: 0; cursor: crosshair; touch-action: none; }
  .looks { position: absolute; box-shadow: var(--shadow-canvas-around); transition: left .16s var(--ease-out), top .16s var(--ease-out), width .16s var(--ease-out), height .16s var(--ease-out); }
  .looks.part { cursor: grab; }
  .held .looks { transition: none; }
  .held .looks.part { cursor: grabbing; }
  .looks i { position: absolute; width: calc(var(--u) * 2.4); height: calc(var(--u) * 2.4); border: 0 solid var(--canvas-white); }
  .looks :is(.l, .r) { width: calc(var(--u) * .9); height: 100%; cursor: ew-resize; }
  .looks :is(.t, .b) { width: 100%; height: calc(var(--u) * .9); cursor: ns-resize; }
  .looks :is(.l, .t) { left: 0; top: 0; }
  .looks .r { right: 0; top: 0; }
  .looks .b { left: 0; bottom: 0; }
  .looks .tl { left: 0; top: 0; border-width: 2px 0 0 2px; cursor: nwse-resize; }
  .looks .tr { right: 0; top: 0; border-width: 2px 2px 0 0; cursor: nesw-resize; }
  .looks .bl { left: 0; bottom: 0; border-width: 0 0 2px 2px; cursor: nesw-resize; }
  .looks .br { right: 0; bottom: 0; border-width: 0 2px 2px 0; cursor: nwse-resize; }
  .looks:not(.part) .tl { border-top-left-radius: var(--radius-open); }
  .looks:not(.part) .tr { border-top-right-radius: var(--radius-open); }
  .looks:not(.part) .bl { border-bottom-left-radius: var(--radius-open); }
  .looks:not(.part) .br { border-bottom-right-radius: var(--radius-open); }
  .framing ~ .acts .tells { flex: 0 0 100%; margin: 0; }
  .framing ~ .acts .tells span { display: inline-block; max-width: 88%; padding: calc(var(--u) * .35) calc(var(--u) * .95); border-radius: var(--radius-pill); background: var(--canvas-glass-lit); white-space: normal; word-break: keep-all; text-wrap: balance; }
  .framing.held ~ .acts { opacity: 0; }
  .brush { position: absolute; inset: 0; width: 100%; height: 100%; cursor: none; touch-action: none; }
  .ring { position: absolute; display: none; aspect-ratio: 1; border: 1.5px solid var(--canvas-white); border-radius: var(--radius-50pct); transform: translate(-50%, -50%); pointer-events: none; }
  .brush:hover + .ring { display: block; }



  .takes { --focus-gap: -2px; position: absolute; display: flex; align-items: flex-end; justify-content: safe center; gap: calc(var(--u) * .55); height: calc(var(--u) * 8); overflow: auto hidden; scrollbar-width: none; }
  .take { position: relative; flex: none; height: 74%; opacity: .5; transition: height .3s var(--ease-out), opacity .2s; }
  .take:hover, .take:focus-within { height: 88%; opacity: .95; }
  .take.at { height: 100%; opacity: 1; }
  .take.sound > button:first-child { display: flex; align-items: center; width: calc(var(--u) * 10); padding: 0 var(--u); color: var(--tone); }
  .take > button:first-child { display: block; height: 100%; overflow: hidden; border-radius: var(--radius-open-small); background: var(--canvas-card); }
  .take img { width: 100%; height: 100%; object-fit: cover; }
  .take .round { top: calc(var(--u) * .2); right: calc(var(--u) * .2); width: calc(var(--u) * 1.4); height: calc(var(--u) * 1.4); }
  .take em { position: absolute; inset: auto 0 0; padding: var(--u) calc(var(--u) * .2) calc(var(--u) * .2); border-radius: var(--radius-open-small); background: linear-gradient(transparent, var(--canvas-shade-deep)); font-size: var(--font-size-open-note); font-style: normal; font-weight: var(--weight-medium); text-align: center; white-space: nowrap; }
  .takes.films { flex-direction: column; justify-content: flex-end; align-items: stretch; gap: calc(var(--u) * .9); overflow: hidden auto; }
  .films .take { height: auto; }
  .films .take > button:first-child { width: 100%; height: calc(var(--u) * 4.6); }
  .films .slices { display: flex; gap: 1px; height: 100%; }
  .films .slices img { flex: 1; width: 0; min-width: 0; }
  .out { position: sticky; right: 0; flex: none; align-self: center; margin-left: calc(var(--u) * .4); padding: calc(var(--u) * .4) calc(var(--u) * .9); border-radius: var(--radius-pill); background: var(--canvas-glass-lit); backdrop-filter: blur(14px); white-space: nowrap; }
  /* The right side: as tall as what it says, no taller than the room; beside what is shown when that is the taller one. */
  .side { position: absolute; display: flex; flex-direction: column; justify-content: center; pointer-events: none; }
  .side.over-line { justify-content: flex-end; }
  .room { display: flex; flex-direction: column; flex: 0 1 auto; justify-content: safe center; min-height: 0; overflow: hidden auto; margin: -6px 0 -6px -6px; padding: 6px calc(var(--u) * .5) 6px 6px; scrollbar-width: none; pointer-events: auto; }
  .room.whole { flex: 1; }
  .room > * { flex: none; }
  .room > awiw-canvas-script { flex: 1; min-height: 0; }
  .room > awiw-open-side { flex: 0 1 auto; }
  .uses { position: absolute; bottom: calc(var(--u) * 2); display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); width: calc(max(var(--u) * 6.6, 90px) + 12px); margin-left: -6px; padding: 0 6px; overflow: hidden auto; scrollbar-width: none; }
  .uses > button { flex: none; line-height: 1.25; text-align: left; }
  .uses span { display: block; width: 100%; margin-bottom: calc(var(--u) * .4); overflow: hidden; border-radius: var(--radius-open-small); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); }
  .uses img { width: 100%; height: 100%; object-fit: cover; }
  .uses b { display: block; font-weight: var(--weight-medium); }
  .next { display: flex; flex: none; flex-direction: column; }
  .uses .old small { color: var(--canvas-warm); }
  .pill { position: absolute; z-index: var(--layer-canvas-3); top: calc(var(--u) * 1.4); height: calc(var(--u) * 2.4); padding: 0 calc(var(--u) * 1.1); border-radius: var(--radius-pill); background: var(--canvas-panel); font-weight: var(--weight-medium); touch-action: none; }
  .pill:hover { background: color-mix(in srgb, var(--canvas-panel) 85%, var(--canvas-white)); }
  .shut { right: calc(var(--u) * 1.8); }
  .peek { right: calc(var(--u) * 7.4); }
  :host([peeking]) .peek { background: var(--canvas-accent); color: var(--canvas-on-accent); }
  @container style(--motion:reduced) { .all, .all *, .all > * { transition: none; } }
`;
