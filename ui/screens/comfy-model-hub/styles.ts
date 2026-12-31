// How the model hub looks: one model fills the page. Its files are a line of light, as long as they are heavy; every model
// is a mark along the bottom; the neighbours wait at the edges as faint type. Sizes and places are the old screen's
// computed values (2026-12-19, comfy-shots/compare-round2.txt), colours the app's design values, the family light one of
// --color-family-1…8 (decision 14-2) that changes over 1.2 s like the old hue.
import { css } from 'lit';

export const hubStyles = css`
  :host {
    --pad: 56px; --lead: var(--pad);
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-stage); color: var(--color-ink); isolation: isolate; font-size: var(--font-size-14); line-height: 1.5;
  }
  /* The app's floating side menu: the page's left edge stands clear of it. */
  @media (min-width: 721px) and (min-height: 860px) { :host { --lead: 84px; } }
  ${familyRules()}
  * { box-sizing: border-box; }
  button, a, summary { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; text-decoration: none; }
  button:disabled { cursor: default; opacity: .45; }
  p, h2, h3, h4 { margin: 0; }
  code { font-size: var(--font-size-11); font-family: var(--font-family-mono); color: var(--color-ink-muted); }
  details > summary { list-style: none; }
  details > summary::-webkit-details-marker { display: none; }
  .tint { color: var(--family); transition: color 1.2s ease; }

  /* slow light behind everything, tinted by the model's family */
  .aura { position: absolute; inset: -20%; pointer-events: none; filter: blur(90px); opacity: .55; }
  .aura i { position: absolute; border-radius: 50%; mix-blend-mode: screen; transition: background-color 1.2s ease; }
  .aura i:nth-child(1) { left: 8%; top: 18%; width: 46%; height: 52%; background-color: var(--light-1); }
  @container style(--motion:full) { .aura i:nth-child(1) { animation: a1 19s ease-in-out infinite alternate; } }
  .aura i:nth-child(2) { right: 6%; top: 30%; width: 40%; height: 46%; background-color: var(--light-2); }
  @container style(--motion:full) { .aura i:nth-child(2) { animation: a2 23s ease-in-out infinite alternate; } }
  .aura i:nth-child(3) { left: 34%; bottom: 4%; width: 36%; height: 34%; background-color: var(--light-3); }
  @container style(--motion:full) { .aura i:nth-child(3) { animation: a3 27s ease-in-out infinite alternate; } }
  @keyframes a1 { to { transform: translate(9%, 7%) scale(1.15); } }
  @keyframes a2 { to { transform: translate(-11%, -6%) scale(.9); } }
  @keyframes a3 { to { transform: translate(6%, -9%) scale(1.2); } }
  /* The app's "reduce motion" setting (Settings › Screen) holds the lights still and changes the family colour at once
     (never the system's). */
  :host-context([data-motion=reduced]) :is(.tint, .aura i, .discovery .text) { transition: none; }
  /* under the lights (old: the page's ::before, painted before the lights) */
  .shade { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(1200px 800px at 50% 40%, transparent 0, color-mix(in srgb, var(--color-stage) 80%, transparent) 78%); }

  /* words at the top */
  .top { display: flex; align-items: center; gap: 22px; flex: none; padding: 26px var(--pad) 0 var(--lead); position: relative; font-size: var(--font-size-14); }
  .name { font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  .gap { flex: 1; }
  .text { font-size: var(--font-size-13); color: var(--color-ink-muted); white-space: nowrap; transition: color .2s; }
  .text:not(:disabled):hover { color: var(--color-ink); }
  .env { font-size: var(--font-size-13); }
  .find { height: 36px; width: 200px; border-radius: var(--radius-pill); background: var(--color-line); border: 0; outline: 0; color: var(--color-ink);
    padding: 0 16px; font: inherit; font-size: var(--font-size-13); transition: background .25s, width .4s var(--ease-out); }
  .find:focus { background: var(--color-line-strong); width: 280px; }
  .find::placeholder { color: var(--color-ink-subtle); }

  /* kinds of work: words, the current one underlined in lime */
  .row { display: flex; align-items: baseline; gap: 24px; flex: none; padding: 18px var(--pad) 0 var(--lead); position: relative; }
  .roles { display: flex; flex-wrap: wrap; gap: 4px 26px; flex: 1; min-width: 0; }
  .roles button { position: relative; font-size: var(--font-size-14); color: var(--color-ink-subtle); padding: 6px 0; transition: color .3s; white-space: nowrap; }
  .roles button::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; border-radius: var(--radius-4); background: var(--color-accent); transform: scaleX(0); transform-origin: 0 50%; transition: transform .55s var(--ease-out); }
  .roles button:hover { color: var(--color-ink); }
  .roles button[aria-pressed=true] { color: var(--color-ink); }
  .roles button[aria-pressed=true]::after { transform: none; }
  .tally { font-size: var(--font-size-13); color: var(--color-ink-muted); white-space: nowrap; }
  .tally .text { color: var(--color-accent); }

  /* what the page has to say: return link, running work, errors */
  .status { flex: none; padding: 0 var(--pad) 0 var(--lead); font-size: var(--font-size-13); color: var(--color-ink-muted); position: relative; }
  .status { padding-top: 10px; }
  .status > * { margin-right: 18px; }
  .return { display: flex; gap: 12px; align-items: baseline; color: var(--family); }
  .return a { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; }
  .warning { color: var(--color-progress); }
  .error { color: var(--color-danger); }
  :is(.error, .warning) a { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; margin-left: 8px; }
  .loading { color: var(--color-ink-subtle); }

  /* one model fills the page */
  .stage { display: grid; flex: 1; min-height: 0; min-width: 0; overflow: hidden auto; padding: 8px var(--pad) 20px var(--lead); scrollbar-width: thin; scrollbar-color: var(--color-line-strong) transparent; position: relative; }
  .hero { grid-area: 1/1; align-self: safe center; min-width: 0; max-width: 1320px; transition: transform .8s var(--ease-out), opacity .55s, filter .55s; }
  .hero.from-right { transform: translateX(180px); opacity: 0; filter: blur(12px); }
  .hero.from-left { transform: translateX(-180px); opacity: 0; filter: blur(12px); }
  .hero.leaving { pointer-events: none; opacity: 0; filter: blur(12px); align-self: start; }
  .hero.to-left { transform: translateX(-220px); }
  .hero.to-right { transform: translateX(220px); }
  .family { font-size: var(--font-size-13); letter-spacing: .14em; text-transform: uppercase; }
  h2 { margin: 4px 0 0; font-size: var(--font-size-hero); font-weight: var(--weight-bold); letter-spacing: -.045em; line-height: 1; white-space: nowrap; color: var(--color-ink); }
  .fresh h2 span { display: inline-block; }
  @container style(--motion:full) { .fresh h2 span { animation: rise .9s var(--ease-out) both; } }
  @keyframes rise { from { transform: translateY(.5em); opacity: 0; filter: blur(8px); } }
  .sub { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 0; margin-top: 12px; font-size: var(--font-size-18); color: var(--color-ink-muted); letter-spacing: -.01em; }
  .sub > span:not(:last-child)::after { content: "·"; margin: 0 .55em; color: var(--color-ink-subtle); }
  .sub b { font-weight: var(--weight-medium); }
  [data-tone=need] { color: var(--color-progress); }
  .badge[data-tone=ready] { color: var(--color-accent); }
  .badge[data-tone=check] { color: var(--color-info); }
  .count { font-size: var(--font-size-13); color: var(--color-ink-subtle); font-variant-numeric: tabular-nums; }
  .about { max-width: 760px; margin-top: 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); line-height: 1.7; }
  .links { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 4px; font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .links a { color: var(--color-ink-muted); transition: color .2s; }
  .links a:hover { color: var(--color-ink); }
  .clip:not([data-open]) .summary { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .clip:not([data-open]) .links { flex-wrap: nowrap; overflow: hidden; max-height: calc(1.8em + 8px); margin: 0 -4px -4px; padding: 4px; }
  .clip:not([data-open]) .links > * { flex: none; white-space: nowrap; }
  .clip:not([data-open]) .links > .dependency { flex: 0 1 auto; min-width: 0; margin: -4px; padding: 4px; overflow: hidden; text-overflow: ellipsis; }
  .more-words { font-size: var(--font-size-12); margin-top: 2px; }

  /* the line: every file is a stretch of it; light = already here */
  .beam { display: flex; gap: 5px; height: 24px; margin-top: 22px; align-items: center; }
  .seg { position: relative; height: 10px; min-width: 22px; border-radius: var(--radius-8); background: var(--color-line); overflow: hidden; flex: 1 1 0; transition: flex-grow .8s var(--ease-out), height .35s var(--ease-out), opacity .3s, box-shadow .3s; }
  .seg > i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: var(--radius-8); color: var(--role); background: currentcolor; box-shadow: var(--shadow-glow-line); transition: width .6s linear, opacity .4s; }
  .seg[data-tone=un] > i { opacity: .38; }
  .seg[data-tone=no] { background: linear-gradient(90deg, var(--color-line), var(--color-line-strong), var(--color-line)); background-size: 200% 100%; }
  @container style(--motion:full) { .seg[data-tone=no] { animation: wait 2.6s linear infinite; } }
  .seg[data-flow] > i { opacity: 1; }
  .seg[data-flow] > i::after { content: ""; position: absolute; right: 0; top: 0; bottom: 0; width: 46px; max-width: 100%; background: linear-gradient(90deg, transparent, var(--color-ink)); opacity: .9; }
  .seg[data-out] { opacity: .25; }
  @keyframes wait { to { background-position: -200% 0; } }
  .hero[data-point] .seg { opacity: .3; }
  .hero[data-point] .seg[data-hot] { opacity: 1; height: 22px; box-shadow: var(--shadow-ring-line); }
  [data-colour=model] { --role: var(--color-accent); }
  [data-colour=text] { --role: var(--color-info); }
  [data-colour=vae] { --role: var(--color-success); }
  [data-colour=lora] { --role: var(--color-violet); }
  [data-colour=other] { --role: var(--color-danger); }

  /* the files, as words under the line */
  .parts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 310px)); gap: 20px 34px; margin-top: 16px; }
  .parts.many { grid-template-columns: repeat(auto-fit, minmax(205px, 1fr)); gap: 16px 28px; }
  .part { position: relative; padding: 0 0 0 16px; min-width: 0; color: var(--color-ink); transition: opacity .3s; }
  @container style(--motion:full) { .fresh .part { animation: rise .7s var(--ease-out) both; } }
  .hero[data-point] .part:not([data-hot]) { opacity: .4; }
  .mark { position: absolute; left: 0; top: 6px; width: 3px; height: 14px; border-radius: var(--radius-4); color: var(--role); background: currentcolor; box-shadow: var(--shadow-glow-mark); }
  .part[data-tone=no] .mark { background: none; box-shadow: var(--shadow-ring-current); }
  .part[data-tone=un] .mark { opacity: .5; }
  .part:not(.included) > :not(header):not(.mark) { opacity: .35; }
  .part:has(details[open]) { grid-column: 1/-1; max-width: 760px; }
  .part > header { display: flex; align-items: baseline; gap: 7px; }
  .part > header strong { font-size: var(--font-size-14); font-weight: var(--weight-medium); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--color-ink); }
  .requirement { font-size: var(--font-size-12); color: var(--color-ink-subtle); white-space: nowrap; }
  .include { appearance: none; order: 3; flex: none; width: 26px; height: 14px; margin: 0 0 0 2px; border-radius: var(--radius-pill); border: 0; background: var(--color-line-strong); position: relative; cursor: pointer; align-self: center; transition: background .3s; opacity: 0; }
  .include::after { content: ""; position: absolute; left: 2px; top: 2px; width: 10px; height: 10px; border-radius: 50%; background: var(--color-ink-muted); transition: transform .3s var(--ease-out), background .3s; }
  .include:checked { background: color-mix(in srgb, var(--color-accent) 27%, transparent); }
  .include:checked::after { transform: translateX(12px); background: var(--color-accent); }
  .part:is(:hover, :focus-within) .include, .include:not(:checked) { opacity: 1; }
  .file { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 1px 0; line-height: normal; }
  .meta { font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .meta em { font-style: normal; color: var(--color-ink); }
  .meta .state { margin-left: 4px; white-space: nowrap; }
  .part[data-tone=ok] .meta .state { color: var(--color-success); }
  .part[data-tone=un] .meta .state { color: var(--color-info); }
  .part[data-tone=no] .meta .state { color: var(--color-progress); }
  .shared, .note { font-size: var(--font-size-11); margin-top: 2px; }
  .outside { display: grid; gap: 6px; margin-top: 6px; font-size: var(--font-size-12); color: var(--color-progress); }
  .chip { display: inline-flex; align-items: center; justify-self: start; height: 28px; padding: 0 13px; border-radius: var(--radius-pill); background: var(--color-line); font-size: var(--font-size-12); color: var(--color-ink); transition: background .2s, transform .25s var(--ease-out); }
  .chip:not(:disabled):hover { background: var(--color-line-strong); transform: translateX(3px); }
  .voice-file { display: block; font-size: var(--font-size-12); color: var(--color-ink-muted); margin-top: 4px; }
  .voice-file code { display: block; white-space: normal; word-break: break-all; }

  /* things that unfold where they stand */
  .more { display: flex; flex-wrap: wrap; gap: 0 14px; margin-top: 5px; }
  .fold { min-width: 0; }
  .fold > summary { display: inline-block; font-size: var(--font-size-12); color: var(--color-ink-subtle); transition: color .2s; white-space: nowrap; cursor: pointer; }
  .fold > summary::after { content: " +"; opacity: .7; }
  .fold[open] > summary::after { content: " −"; }
  .fold > summary:hover, .fold[open] > summary { color: var(--color-ink); }
  .kinds > summary { color: color-mix(in srgb, var(--color-ink) 80%, transparent); }
  .fold[open] { flex-basis: 100%; }
  @container style(--motion:full) { .fold[open] > :not(summary) { animation: unfold .45s var(--ease-out) both; } }
  @keyframes unfold { from { opacity: 0; transform: translateY(-6px); } }
  .variants { display: grid; margin: 8px 0 4px; }
  .variant { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline; gap: 18px; padding: 7px 0; cursor: pointer; color: var(--color-ink-muted); transition: color .2s, transform .25s var(--ease-out); }
  .variant > input { position: absolute; opacity: 0; pointer-events: none; }
  .variant:hover { color: var(--color-ink); transform: translateX(4px); }
  .variant.chosen { color: var(--color-ink); }
  .variant.chosen .variant-name strong::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); margin-right: 8px; vertical-align: 2px; }
  .variant:has(input:focus-visible) { outline: var(--focus-outline); outline-offset: var(--focus-gap); border-radius: var(--radius-6); }
  .variant-name { display: grid; min-width: 0; }
  .variant-name strong { font-size: var(--font-size-12); font-family: var(--font-family-mono); font-weight: var(--weight-regular); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .variant-name small { font-size: var(--font-size-11); color: var(--color-ink-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .variant-size { font-size: var(--font-size-12); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .variant-state { font-size: var(--font-size-12); white-space: nowrap; min-width: 64px; text-align: right; }
  .evidence { display: grid; gap: 5px; margin: 8px 0 4px; font-size: var(--font-size-12); color: var(--color-ink-muted); max-width: 720px; }
  .evidence a { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; justify-self: start; }
  .evidence code { white-space: normal; word-break: break-all; display: block; }
  .evidence .role { display: inline; color: var(--color-ink-subtle); }
  .matches, .path { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
  .matches > li { display: grid; gap: 1px; }
  .routing { font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .routing a { color: var(--color-ink-muted); text-decoration: underline; text-underline-offset: 3px; }
  .small-files { align-self: start; padding-left: 16px; }
  .small-files > summary { font-size: var(--font-size-14); font-weight: var(--weight-medium); color: var(--color-ink); }
  .small-files[open] { grid-column: 1/-1; padding-left: 0; }
  .small-files[open] > summary { padding-left: 16px; margin-bottom: 12px; }

  /* voice models: what Voice itself says */
  .voice { display: grid; gap: 4px; margin-top: 18px; font-size: var(--font-size-13); color: var(--color-ink-muted); max-width: 760px; }
  .voice strong { font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-ink); }
  .voice dl { margin: 0; }
  .voice dd { margin: 0; }
  .voice :is(button, a.chip) { justify-self: start; height: 32px; padding: 0 15px; border-radius: var(--radius-pill); background: var(--color-line); font-size: var(--font-size-12); color: var(--color-ink); }
  .pinned { margin-top: 16px; }
  .pinned > summary { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .pinned > p { font-size: var(--font-size-12); color: var(--color-ink-subtle); margin-top: 4px; }

  /* the one thing to press, and what goes with it */
  .foot { display: flex; align-items: flex-start; gap: 30px; margin-top: 26px; }
  .act { display: grid; gap: 8px; flex: none; justify-items: start; }
  .go { height: 56px; padding: 0 34px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); font-size: var(--font-size-16); white-space: nowrap; font-variant-numeric: tabular-nums; transition: transform .3s var(--ease-out), background .5s, color .5s, filter .2s; }
  .go:not(:disabled):hover { transform: scale(1.045); filter: brightness(1.06); }
  .go:not(:disabled):active { transform: scale(.98); }
  .go:is(.quiet, .busy) { background: var(--color-line); color: var(--color-ink); font-weight: var(--weight-medium); }
  .go.busy { opacity: 1; }
  .steps { display: flex; font-size: var(--font-size-11); color: var(--color-ink-subtle); padding: 0 6px; }
  .steps > span:not(:last-child)::after { content: "→"; margin: 0 7px; opacity: .6; }
  .steps > span:is([data-pending=false], [data-on=true]) { color: var(--color-success); }
  .steps > span[data-pending=true] { color: var(--color-progress); }
  .say { flex: 1; min-width: 0; display: grid; gap: 5px; font-size: var(--font-size-13); color: var(--color-ink-muted); line-height: 1.7; max-width: 820px; padding: 4px 0 0; }
  .destinations { display: grid; gap: 1px; }
  .destination { display: flex; align-items: center; gap: 2px 9px; min-width: 0; }
  .destination-role { color: var(--color-ink); white-space: nowrap; }
  .arrow { color: var(--color-ink-subtle); }
  .destination-path { color: var(--color-ink); max-width: 460px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .destination awiw-word-menu { max-width: 460px; min-width: 0; font-size: var(--font-size-11); font-family: var(--font-family-mono); }
  .destination-actions { display: inline-flex; flex: none; gap: 12px; opacity: 0; transition: opacity .25s; }
  .destination:is(:hover, :focus-within) .destination-actions { opacity: 1; }
  .say .text { font-size: var(--font-size-12); }
  .places > summary { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .places > summary code { color: var(--color-ink); }
  .places[open] > summary { margin-bottom: 4px; }
  .keep { display: flex; flex-wrap: wrap; gap: 0 14px; align-items: baseline; font-size: var(--font-size-12); color: var(--color-ink-subtle); }
  .discovery { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; }
  .discovery .text { color: var(--family); transition: color 1.2s ease; }
  .info { font-size: var(--font-size-12); color: var(--color-ink-muted); text-decoration: underline; text-underline-offset: 3px; }
  .info:hover { color: var(--color-ink); }
  .discovery-note { flex-basis: 100%; color: var(--color-success); font-size: var(--font-size-12); }

  /* downloads of this environment, as lines of words */
  .jobs { display: grid; gap: 10px; margin-top: 8px; }
  .jobs > header { display: flex; gap: 12px; font-size: var(--font-size-12); color: var(--color-ink-subtle); letter-spacing: .04em; }
  .jobs > header h3 { font: inherit; }
  .jobs article { display: grid; gap: 3px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .job-heading { display: flex; gap: 10px; align-items: baseline; }
  .job-heading strong { color: var(--color-ink); font-size: var(--font-size-13); font-weight: var(--weight-medium); }
  .jobs progress { appearance: none; width: min(420px, 100%); height: 4px; border: 0; border-radius: var(--radius-4); background: var(--color-line-strong); overflow: hidden; }
  .jobs progress::-webkit-progress-bar { background: var(--color-line-strong); }
  .jobs progress::-webkit-progress-value { background: var(--color-accent); border-radius: var(--radius-4); transition: width .6s linear; }
  .job-actions { display: flex; flex-wrap: wrap; gap: 6px 10px; margin-top: 3px; }
  .job-actions :is(button, a) { display: inline-flex; align-items: center; height: 28px; padding: 0 13px; border-radius: var(--radius-pill); background: var(--color-line); font-size: var(--font-size-12); color: var(--color-ink); transition: background .2s, transform .25s var(--ease-out); }
  .job-actions :is(button, a):not(:disabled):hover { background: var(--color-line-strong); transform: translateX(3px); }
  .faint { font-size: var(--font-size-12); color: var(--color-ink-subtle); }

  /* neighbours wait at the edges as faint type */
  .ghost { position: absolute; top: calc(50% - 150px); font-size: var(--font-size-hero); font-weight: var(--weight-bold); letter-spacing: -.045em; white-space: nowrap; color: transparent;
    -webkit-text-stroke: 1px color-mix(in srgb, var(--color-ink) 11%, transparent); line-height: 1; transition: -webkit-text-stroke-color .3s, transform .5s var(--ease-out); }
  .ghost.next { left: calc(100% - 84px); }
  .ghost.prev { right: calc(100% - 22px); }
  .ghost:hover { -webkit-text-stroke-color: color-mix(in srgb, var(--color-ink) 40%, transparent); }
  .ghost.next:hover { transform: translateX(-22px); }
  .ghost.prev:hover { transform: translateX(22px); }

  /* every model as a mark along the bottom: lit = ready */
  .rail { display: flex; align-items: flex-end; gap: 5px; flex: none; height: 62px; padding: 0 var(--pad) 22px var(--lead); position: relative; }
  .railgap { width: 16px; flex: none; }
  .tick { position: relative; flex: 1 1 0; max-width: 44px; height: 40px; display: flex; align-items: flex-end; }
  .tick:disabled { opacity: 1; }
  .tick > i { display: block; width: 100%; height: 10px; border-radius: var(--radius-4); background: var(--color-line-strong); color: var(--color-progress); transition: height .45s var(--ease-out), background .3s, box-shadow .3s; }
  .tick[data-tone=ready] > i { background: var(--color-ink-muted); }
  .tick[data-tone=need] > i { background: none; box-shadow: var(--shadow-ring-current); }
  .tick[data-tone=check] > i { background: color-mix(in srgb, var(--color-info) 53%, transparent); }
  .tick:hover > i { height: 24px; }
  .tick[aria-pressed=true] > i { height: 40px; background: var(--color-accent); box-shadow: var(--shadow-glow-accent); }
  .tick > strong { position: absolute; bottom: 50px; left: 50%; transform: translate(-50%, 6px); font-size: var(--font-size-12); font-weight: var(--weight-regular); white-space: nowrap; color: var(--color-ink); background: var(--color-raised-2); padding: 5px 10px; border-radius: var(--radius-8); opacity: 0; pointer-events: none; transition: opacity .2s, transform .25s var(--ease-out); }
  .tick:is(:hover, :focus-visible) > strong { opacity: 1; transform: translate(-50%, 0); }
  .tick:first-child > strong { left: 0; transform: translate(0, 6px); }
  .tick:first-child:is(:hover, :focus-visible) > strong { transform: none; }
  .tick:last-child > strong { left: auto; right: 0; transform: translate(0, 6px); }
  .tick:last-child:is(:hover, :focus-visible) > strong { transform: none; }
  .tick > strong em { font-style: normal; color: var(--color-ink-muted); margin-left: 6px; }
  .empty { align-self: center; font-size: var(--font-size-28); font-weight: var(--weight-medium); letter-spacing: -.02em; color: var(--color-ink-subtle); }

  @media (max-width: 1700px) {
    :host { --pad: 40px; }
    .top { padding-top: 20px; }
    .row { padding-top: 12px; }
    .roles { gap: 2px 18px; }
    .roles button { font-size: var(--font-size-13); }
    .tally { font-size: var(--font-size-12); }
    .find { width: 150px; }
    .sub { font-size: var(--font-size-16); margin-top: 8px; }
    .about { font-size: var(--font-size-13); margin-top: 6px; line-height: 1.55; }
    .beam { margin-top: 14px; }
    .parts { grid-template-columns: repeat(auto-fit, minmax(190px, 290px)); gap: 14px 26px; margin-top: 10px; }
    .part > header strong { font-size: var(--font-size-13); }
    .foot { margin-top: 18px; gap: 24px; }
    .go { height: 48px; font-size: var(--font-size-14); padding: 0 26px; }
    .rail { height: 54px; padding-bottom: 18px; }
  }
  @media (max-height: 800px) {
    .about .summary { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    h2 { font-size: var(--font-size-hero-short); }
  }
`;

/** Each family colour number names its design value; the hub element carries the number (view.ts familyColour). */
function familyRules() {
  return css`
    :host([data-family="1"]) { --family: var(--color-family-1); --light-1: var(--color-family-1-light-1); --light-2: var(--color-family-1-light-2); --light-3: var(--color-family-1-light-3); }
    :host([data-family="2"]) { --family: var(--color-family-2); --light-1: var(--color-family-2-light-1); --light-2: var(--color-family-2-light-2); --light-3: var(--color-family-2-light-3); }
    :host([data-family="3"]) { --family: var(--color-family-3); --light-1: var(--color-family-3-light-1); --light-2: var(--color-family-3-light-2); --light-3: var(--color-family-3-light-3); }
    :host([data-family="4"]) { --family: var(--color-family-4); --light-1: var(--color-family-4-light-1); --light-2: var(--color-family-4-light-2); --light-3: var(--color-family-4-light-3); }
    :host([data-family="5"]) { --family: var(--color-family-5); --light-1: var(--color-family-5-light-1); --light-2: var(--color-family-5-light-2); --light-3: var(--color-family-5-light-3); }
    :host([data-family="6"]) { --family: var(--color-family-6); --light-1: var(--color-family-6-light-1); --light-2: var(--color-family-6-light-2); --light-3: var(--color-family-6-light-3); }
    :host([data-family="7"]) { --family: var(--color-family-7); --light-1: var(--color-family-7-light-1); --light-2: var(--color-family-7-light-2); --light-3: var(--color-family-7-light-3); }
    :host([data-family="8"]) { --family: var(--color-family-8); --light-1: var(--color-family-8-light-1); --light-2: var(--color-family-8-light-2); --light-3: var(--color-family-8-light-3); }
  `;
}

/** The review and folder windows' insides (the window itself is awiw-dialog). */
export const windowStyles = css`
  .window { display: grid; gap: 0; color: var(--color-ink-muted); font-size: var(--font-size-13); line-height: 1.6; }
  .window p { margin: 0; }
  .window code { display: block; font-size: var(--font-size-11); font-family: var(--font-family-mono); color: var(--color-ink); word-break: break-all; }
  .window :is(h3, h4) { margin: 10px 0 0; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-ink); }
  .window a:not(.chip) { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; }
  .window .lead { margin-top: -16px; color: var(--color-ink-muted); }
  .total { display: flex; align-items: baseline; gap: 14px; margin: 8px 0 0; }
  .total span { font-size: var(--font-size-display); font-weight: var(--weight-bold); letter-spacing: var(--tracking-display); line-height: 1.05; color: var(--color-ink); font-variant-numeric: tabular-nums; }
  .total strong { font-size: var(--font-size-14); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .rv-beam { display: flex; gap: 4px; height: 8px; margin: 16px 0 14px; }
  .rv-beam > i { flex: 1 1 0; min-width: 14px; border-radius: var(--radius-4); background: linear-gradient(90deg, var(--color-line), var(--color-line-strong), var(--color-line)); background-size: 200% 100%; }
  @container style(--motion:full) { .rv-beam > i { animation: wait 2.6s linear infinite; } }
  .rv-beam > i[data-have=true] { background: var(--color-accent); color: var(--color-accent); box-shadow: var(--shadow-glow-accent); animation: none; }
  .rv-note { font-size: var(--font-size-12); color: var(--color-ink-subtle); line-height: 1.6; }
  .window :is(.warning, .verified) { margin-top: 8px; }
  .verified { color: var(--color-success); }
  .window h3 { margin: 22px 0 2px; font-size: var(--font-size-12); font-weight: var(--weight-regular); letter-spacing: .06em; color: var(--color-ink-muted); }
  .window h3 small { font-size: var(--font-size-12); color: var(--color-ink-faint); margin-left: 4px; }
  .rv-file { display: grid; gap: 1px; padding: 11px 0; }
  .rv-file + .rv-file { box-shadow: var(--shadow-divider); }
  .rv-line { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
  .rv-line strong { font-size: var(--font-size-13); font-family: var(--font-family-mono); font-weight: var(--weight-regular); color: var(--color-ink); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rv-line .state { font-size: var(--font-size-12); color: var(--color-progress); white-space: nowrap; }
  .rv-line .state[data-status=verified] { color: var(--color-success); }
  .rv-size { margin-left: auto; font-size: var(--font-size-14); font-weight: var(--weight-medium); color: var(--color-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rv-file[data-review-file=existing] :is(.rv-line strong, .rv-size) { color: var(--color-ink-muted); font-weight: var(--weight-regular); }
  .rv-to { display: flex; gap: 8px; align-items: baseline; color: var(--color-ink-faint); min-width: 0; }
  .rv-to code { color: var(--color-ink-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; word-break: normal; min-width: 0; }
  .window details { margin-top: 2px; font-size: var(--font-size-12); }
  .window details[open] { display: grid; gap: 3px; padding-bottom: 4px; }
  .window summary { cursor: pointer; color: var(--color-ink-subtle); }
  .window summary:hover { color: var(--color-ink); }
  .window summary::after { content: " +"; }
  .window details[open] > summary::after { content: " −"; }
  .rv-foot { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: var(--spacing-24); }
  .window dl { display: grid; gap: 18px; margin: 10px 0 4px; }
  .window dl > div { display: grid; gap: 6px; }
  .window dt { font-size: var(--font-size-12); letter-spacing: .04em; color: var(--color-ink-muted); word-break: break-all; }
  .window dt small { color: var(--color-ink-faint); margin-left: 4px; font-size: var(--font-size-12); }
  .window dd { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 26px; }
  .window section { display: grid; gap: 1px; padding: 8px 0; }
  .window section h4 { margin: 0 0 2px; font-size: var(--font-size-14); }
  .window section > code { font-size: var(--font-size-12); }
  .window section .routing { display: flex; flex-wrap: wrap; gap: 0 8px; align-items: baseline; }
  .window section .routing code { display: inline; color: var(--color-ink-subtle); }
  .window section:not(:last-of-type) .routing a { display: none; }
  .window .chip { justify-self: start; margin-top: 8px; }
`;
