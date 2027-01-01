import { css } from 'lit';

/* The films change place by CSS when the page turns to another way of looking; within the resting row the script moves them (.live). */
export const styles = css`
  :host { position: relative; height: 100%; min-height: 0; overflow: hidden; background: var(--color-stage); font-size: var(--font-size-15); --change: 0s; --soft: 0s; --curve: cubic-bezier(.2, .8, .2, 1); }
  @container style(--motion: full) { .stage { --change: .72s; --soft: .3s; } }
  .stage { position: absolute; inset: 0; overflow: hidden; }
  .film { position: absolute; display: block; overflow: hidden; background: var(--color-raised-1); text-align: start; filter: brightness(.62) saturate(.85); visibility: hidden;
    transition: left var(--change) var(--curve), width var(--change) var(--curve), height var(--change) var(--curve), bottom var(--change) var(--curve), filter calc(var(--soft) * 1.6); }
  .film:is(.on, .small:hover, .small:focus-visible) { filter: none; } .film.bar { filter: brightness(.9); } .film.bar:hover { filter: none; } .film.small { filter: brightness(.72); z-index: var(--layer-channel-small); }
  .film:focus-visible { outline-offset: -2px; border-radius: 0; }
  .picture { position: absolute; left: 0; bottom: 0; transition: transform var(--change) var(--curve), width var(--change) var(--curve), height var(--change) var(--curve); }
  .picture > * { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; scale: 1.022; }
  .name { position: absolute; left: 0; bottom: 0; padding: 120px 30px 26px; background: linear-gradient(transparent, color-mix(in srgb, var(--color-stage) 78%, transparent)); opacity: 0; transform: translateY(10px); transition: opacity var(--soft), transform var(--soft); pointer-events: none; }
  .name b { display: block; font-size: var(--font-size-30); font-weight: var(--weight-medium); line-height: 1.25; letter-spacing: -.02em; overflow-wrap: anywhere; } .name span { color: color-mix(in srgb, var(--color-ink) 72%, transparent); }
  .film.on .name { opacity: 1; transform: none; transition: opacity calc(var(--soft) * 1.6) var(--soft), transform calc(var(--soft) * 1.6) var(--soft) var(--curve); }
  .is-film .film .name { opacity: 0; transition: opacity calc(var(--soft) * .6); }
  .label, .count { position: absolute; bottom: 44px; max-width: 200px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; opacity: 0; color: var(--color-ink-subtle); pointer-events: none; transition: left var(--change) var(--curve), bottom var(--change) var(--curve), opacity var(--soft); }
  /* The numbers come where they belong, once the bars stand. */
  .label.on { color: var(--color-accent); } .count { transition: opacity var(--soft); } .is-views .count { transition-delay: calc(var(--change) * .6); }
  .count { font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink); }
  .live :is(.film, .label, .door) { transition-property: filter, opacity, background; } .live .picture { transition: none; }
  .now :is(.film, .picture, .label, .door) { transition-duration: 0s; }

  .door { position: absolute; left: 0; display: grid; place-items: center; overflow: hidden; background: var(--color-base); z-index: var(--layer-channel-door); transition: width var(--change) var(--curve), height var(--change) var(--curve), bottom var(--change) var(--curve), background var(--soft); }
  .door i { position: relative; width: 22px; height: 22px; color: var(--color-ink-muted); transition: rotate calc(var(--soft) * 1.6) var(--curve), color var(--soft); } .door i::before, .door i::after { content: ''; position: absolute; background: currentcolor; }
  .door i::before { inset: 10px 0; } .door i::after { inset: 0 10px; } .door:hover { background: var(--color-raised-2); } .door:hover i { color: var(--color-accent); rotate: 90deg; } .door:focus-visible { outline-offset: -2px; }
  awiw-channel-film { position: absolute; top: 0; right: 34px; animation: words calc(var(--change) * .7) calc(var(--soft) * .6) backwards; } @keyframes words { from { opacity: 0; } }

  .band { position: absolute; left: 0; right: 34px; bottom: 8px; height: 34px; display: flex; align-items: center; gap: 22px; white-space: nowrap; color: var(--color-ink-muted); z-index: var(--layer-channel-band); }
  .band b { font-weight: var(--weight-medium); color: var(--color-ink); } .band button { transition: color var(--duration-fast); } .band button:is(:hover, [aria-pressed=true]) { color: var(--color-accent); }
  .find { width: 170px; border: 0; outline: 0; padding: 0; background: none; color: var(--color-ink); font: inherit; } .find::placeholder { color: var(--color-ink-subtle); } .find::-webkit-search-cancel-button { display: none; }
  .time { position: relative; flex: 1; height: 100%; margin: 0 76px 0 8px; cursor: ew-resize; touch-action: none; }
  .time i { position: absolute; bottom: 18px; width: 2px; height: 9px; margin-left: -1px; background: var(--color-ink-faint); transition: height var(--soft), background var(--soft); } .time i.in { height: 15px; background: var(--color-accent); }
  .time span { position: absolute; bottom: -4px; font-size: var(--font-size-13); color: var(--color-ink-subtle); pointer-events: none; }
  .gap { flex: 1; }
  .still { position: absolute; inset: 0 0 78px; display: grid; place-content: center; justify-items: center; gap: 16px; padding: 24px; text-align: center; color: var(--color-ink-muted); font-size: var(--font-size-18); }
  .still p { margin: 0; } .still a { color: var(--color-accent); text-decoration: none; }

  .review dl { display: grid; gap: 14px; margin: 0 0 30px; } .review dl > div { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 16px; } .review dt { color: var(--color-ink-subtle); }
  .review dd { margin: 0; max-height: 220px; overflow: auto; scrollbar-width: thin; white-space: pre-wrap; overflow-wrap: anywhere; } .review footer { display: flex; align-items: center; gap: 24px; }
`;
