// How the console looks: one line in the middle of a dark page; sessions as words along the top, what was said rising
// above the line and fading into the dark at the top. Sizes and places are the old screen's computed values
// (2026-12-19, .development/runs/rebuild-2026-12-19/comfy-shots/compare-round1.txt), colours the app's design values.
import { css } from 'lit';

export const consoleStyles = css`
  :host {
    position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; container-type: size;
    background: var(--color-stage); color: var(--color-ink); line-height: 1.5;
  }
  h2, p, pre { margin: 0; font: inherit; }
  details > summary { list-style: none; cursor: pointer; }
  details > summary::-webkit-details-marker { display: none; }
  strong, b { font-weight: inherit; }
  .console button:disabled { opacity: .35; cursor: default; }

  .console { position: absolute; inset: 0; }
  .console::before {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(900px 600px at 50% 108%, color-mix(in srgb, var(--color-violet) 8%, transparent), transparent 70%),
      radial-gradient(700px 500px at 8% 0%, color-mix(in srgb, var(--color-info) 6%, transparent), transparent 70%);
  }

  /* sessions: words on the top line */
  .tabs { position: absolute; left: 64px; right: 64px; top: 30px; display: flex; align-items: baseline; gap: 26px; font-size: var(--font-size-14); color: var(--color-ink-subtle); white-space: nowrap; }
  /* The app's floating side menu: the top line stands clear of it. */
  @media (min-width: 721px) and (min-height: 860px) { .tabs { left: 84px; } }
  .tab-list { display: flex; align-items: baseline; gap: 26px; min-width: 0; margin: -4px; padding: 4px; overflow: hidden; }
  .tab { display: inline-flex; align-items: baseline; gap: var(--spacing-8); color: var(--color-ink-subtle); transition: color .2s; }
  .tab:hover, .tab[aria-pressed=true] { color: var(--color-ink); }
  .tab[aria-pressed=true] { font-weight: var(--weight-medium); }
  .tab i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-ink-faint); align-self: center; transition: background .3s, box-shadow .3s; }
  .tab:is([data-state=ready], [data-state=starting]) i { background: var(--color-accent); }
  .tab:is([data-state=running], [data-state=interrupting]) i { background: var(--color-accent); box-shadow: var(--shadow-glow-accent); animation: beat 1.4s ease-in-out infinite; }
  @keyframes beat { 50% { opacity: .35; } }
  .tab small { font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
  .tab:not([data-state=ended]):not([data-state=running]) small { display: none; }
  .removed { position: relative; font-size: var(--font-size-13); }
  .removed > summary { color: var(--color-ink-subtle); }
  .removed > summary:hover { color: var(--color-ink); }
  .removed > div { position: absolute; left: -18px; top: 30px; min-width: 296px; padding: 10px 18px; border-radius: var(--radius-16); background: var(--color-raised-2); box-shadow: var(--shadow-popover); }
  .removed-row { display: flex; justify-content: space-between; gap: 24px; padding: 7px 0; color: var(--color-ink); }
  .removed-row button { color: var(--color-accent); }
  .where { margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-family-mono); font-size: var(--font-size-12); color: var(--color-ink-subtle); }

  /* the column: what was said above, the line below */
  .column { position: absolute; left: 50%; top: 0; bottom: 0; width: min(1120px, calc(100% - 128px)); transform: translateX(-50%); }
  .flow {
    position: absolute; left: -24px; right: -6px; top: 84px; bottom: 252px; padding: 0 6px 6px 24px; scroll-padding-block: 8px; overflow: hidden auto; scrollbar-width: none;
    display: flex; flex-direction: column; mask: linear-gradient(transparent, var(--color-ink) 22%); transition: opacity .5s;
  }
  .flow::-webkit-scrollbar { display: none; }
  .console[data-stage=empty] .flow { opacity: 0; pointer-events: none; }
  .pad { flex: 1 0 60px; }
  .flow > :not(.pad) { flex: none; }
  .notice { padding: 6px 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); word-break: keep-all; }
  .divider { padding: 6px 0 10px; font-family: var(--font-family-mono); font-size: var(--font-size-12); color: var(--color-ink-faint); }
  .records-notice { padding: 6px 0; font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .legacy { padding: 6px 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .legacy > summary, .transcript > summary { font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .legacy > summary:hover, .transcript > summary:hover { color: var(--color-ink); }
  .transcript > summary { display: inline-block; padding: 10px 0 4px; }
  pre { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.75; color: var(--color-ink-muted); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  pre { --focus-gap: -2px; }

  .record { display: grid; grid-template-columns: minmax(0, auto) 1fr; column-gap: 14px; align-items: baseline; padding: 12px 0 6px 22px; margin-left: -24px; border-left: 2px solid transparent; transition: border-color .4s; }
  .record > header { grid-column: 1; grid-row: 1; display: flex; align-items: baseline; gap: 12px; min-width: 0; cursor: pointer; }
  .record code { font-family: var(--font-family-mono); font-size: var(--font-size-18); color: var(--color-ink); letter-spacing: -.01em; overflow-wrap: anywhere; user-select: text; transition: font-size .35s var(--ease-out), color .3s; }
  .record .state { font-size: var(--font-size-13); color: var(--color-accent); white-space: nowrap; }
  .record > footer { grid-column: 2; grid-row: 1; display: flex; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .record .exit[data-code="0"] { display: none; }
  .record > pre { grid-column: 1 / -1; grid-row: 2; margin-top: 6px; }
  .record[data-shut=true] > pre { display: none; }
  .record[data-shut=true] code { font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .record[data-shut=true] > header:hover code { color: var(--color-ink); }
  .record[data-state=running] { border-left-color: var(--color-accent); }
  .record:is([data-state=failed], [data-state=interrupted]) :is(code, .exit), .record[data-state=interrupted] .state { color: var(--color-danger); }
  .record[data-state=interrupted] .exit { display: none; }

  /* the one line */
  .bottom { position: absolute; left: 0; right: 0; top: calc(100% - 204px); transition: top .7s var(--ease-out), transform .7s var(--ease-out); }
  .console[data-stage=empty] .bottom { top: 50%; transform: translateY(-50%); }
  .hello, .hello-sub { height: 0; opacity: 0; overflow: hidden; transition: opacity .3s, height .5s var(--ease-out), margin .5s; }
  .hello { font-size: var(--font-size-greeting); font-weight: var(--weight-bold); letter-spacing: -.045em; line-height: 1.1; color: var(--color-ink); white-space: nowrap; }
  .hello-sub { font-size: var(--font-size-16); line-height: 24px; color: var(--color-ink-muted); word-break: keep-all; }
  .console[data-stage=empty] .hello { height: 1.1em; opacity: 1; margin-bottom: 14px; }
  .console[data-stage=empty] .hello-sub { height: 24px; opacity: 1; margin-bottom: 34px; }
  .follow { position: absolute; right: 28px; top: -34px; font-size: var(--font-size-13); color: var(--color-accent); }
  .console[data-stage=empty] .follow { display: none; }
  .error { position: absolute; left: 28px; right: 150px; top: -34px; font-size: var(--font-size-13); color: var(--color-danger); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .reply, .hint { position: absolute; left: 28px; top: -34px; display: flex; gap: 14px; align-items: baseline; font-size: var(--font-size-13); white-space: nowrap; overflow: hidden; }
  .reply { right: 160px; color: var(--color-violet); }
  .reply small { color: var(--color-ink-subtle); overflow: hidden; text-overflow: ellipsis; }
  .hint { right: 28px; color: var(--color-progress); }
  .hint b { color: var(--color-accent); font-weight: var(--weight-medium); }
  .hint:hover b { text-decoration: underline; }
  .bottom:has(.reply) .error, .bottom:has(.hint) :is(.follow, .error) { top: -58px; }

  .field { display: flex; align-items: center; gap: 14px; height: 72px; padding: 0 12px 0 28px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-line) 60%, transparent); transition: background .25s, box-shadow .25s; }
  .field:focus-within { background: var(--color-line); box-shadow: var(--shadow-ring-line); }
  .mark { font-family: var(--font-family-mono); font-size: var(--font-size-20); line-height: 1.5; color: var(--color-accent); transition: color .3s; }
  .mark::before { content: "›"; }
  .console[data-mode=reply] .mark { color: var(--color-violet); }
  .console[data-mode=reply] .mark::before { content: "↳"; }
  .console:is([data-mode=closed], [data-mode=wait]) .mark { color: var(--color-ink-faint); }
  .field input {
    flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--color-ink);
    font-family: var(--font-family-mono); font-size: var(--font-size-18); caret-color: var(--color-accent);
  }
  .console[data-mode=reply] .field input { caret-color: var(--color-violet); }
  .field input::placeholder { color: var(--color-ink-faint); font-family: var(--font-family-ui); font-size: var(--font-size-16); }
  .field button { display: inline-flex; align-items: center; justify-content: center; height: 48px; padding: 0 26px; border-radius: var(--radius-pill); font-size: var(--font-size-14); white-space: nowrap; transition: transform .3s var(--ease-out), background .3s, opacity .2s; }
  .open, .go { background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); }
  :is(.open, .go):hover:not(:disabled) { transform: scale(1.04); }
  .console[data-mode=reply] .go { background: var(--color-violet); }
  .stop { color: var(--color-danger); padding: 0 22px; }
  .stop:hover { background: color-mix(in srgb, var(--color-danger) 10%, transparent); }

  /* what you could say */
  .say { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 26px; margin: 20px 28px 0; min-height: 26px; font-size: var(--font-size-14); color: var(--color-ink-subtle); transition: opacity .3s; }
  .say-label { color: var(--color-ink-faint); }
  .say button { color: var(--color-ink-muted); transition: color .2s, transform .3s var(--ease-out); }
  .say button:hover:not(:disabled) { color: var(--color-ink); transform: translateY(-1px); }
  .saved { display: inline-flex; align-items: baseline; gap: 4px; }
  .say .use { color: var(--color-accent); }
  .say .drop { width: 16px; text-align: center; font-size: var(--font-size-16); line-height: 1; color: var(--color-ink-subtle); opacity: 0; transition: opacity .2s; }
  .saved:hover .drop, .drop:focus-visible { opacity: 1; }
  .say .drop:hover { color: var(--color-danger); }
  .say .save { color: var(--color-ink-subtle); }
  .console:is([data-mode=reply], [data-mode=wait]) .say { opacity: 0; pointer-events: none; }
  .foot { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 20px 28px 0; font-size: var(--font-size-12); color: var(--color-ink-faint); }
  .foot button { color: var(--color-ink-subtle); transition: color .2s; }
  .foot button:hover { color: var(--color-ink); }
  .help {
    position: absolute; right: 20px; bottom: calc(100% + 14px); width: min(520px, calc(100% - 40px)); padding: 20px 24px; border-radius: var(--radius-24);
    background: var(--color-raised-2); box-shadow: var(--shadow-popover); font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink);
  }
  .help > p + p { margin-top: 8px; }

  @container (max-width: 1100px) { .tabs { left: 36px; right: 36px; } .column { width: calc(100% - 72px); } .where { display: none; } }
  @container (max-height: 760px) { .flow { top: 70px; } .console[data-stage=empty] .hello-sub { margin-bottom: 24px; } }
  @container (min-height: 1300px) {
    .column { width: min(1400px, calc(100% - 128px)); }
    .tabs { font-size: var(--font-size-16); } .where { font-size: var(--font-size-14); } .hello-sub { font-size: var(--font-size-20); }
    .field { height: 86px; padding-left: 34px; } .field input { font-size: var(--font-size-22); } .field input::placeholder { font-size: var(--font-size-18); }
    .field button { height: 60px; padding: 0 32px; font-size: var(--font-size-18); }
    .say { font-size: var(--font-size-16); } .foot { font-size: var(--font-size-14); }
    .record code { font-size: var(--font-size-22); } .record[data-shut=true] code { font-size: var(--font-size-16); } pre { font-size: var(--font-size-16); }
    .bottom { top: calc(100% - 250px); } .flow { bottom: 280px; }
  }
`;
