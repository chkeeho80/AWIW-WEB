// The home of the star: one dark room lit by it. Measured in units of a stage of 1920 by 1080, or of 1080 by 1560 in a narrow or upright window (--nest).
import { css } from 'lit';
import { base } from '../../parts/base.ts';

export const styles = [base, css`
  :host { position: absolute; inset: 0; container-type: size; overflow: hidden; background: var(--nest-night); color: var(--star-ink); letter-spacing: -.025em; word-break: keep-all; --tone: var(--star-look); }
  button { padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-align: start; cursor: pointer; }
  p, h2 { margin: 0; font-weight: inherit; }
  .wash, .room, .gone { position: absolute; inset: 0; pointer-events: none; }
  .room :is(button, a), .gone > * { pointer-events: auto; }
  .gone > * { pointer-events: none; }
  .wash { background: radial-gradient(calc(1150 * var(--nest)) calc(900 * var(--nest)) at var(--sx) var(--sy), color-mix(in srgb, var(--tone) 13%, transparent), color-mix(in srgb, var(--tone) 5%, transparent) 45%, transparent 75%); }
  .star, .air { position: absolute; left: 0; top: 0; pointer-events: none; }
  .star { will-change: transform; transition: opacity .4s; mask: radial-gradient(closest-side, var(--nest-night) 84%, transparent); }
  .star[data-away] { opacity: 0; transition: none; }
  .at, .pic, .hit, .below, .flown, .talk, .ways { position: absolute; }
  .hit { border-radius: 50%; }

  /* A picture it holds out: lit from the side of the star, gone in the dark at the other. */
  .pic { --across: linear-gradient(90deg, transparent, var(--nest-night) 16%, var(--nest-night) 82%, transparent); --down: linear-gradient(transparent, var(--nest-night) 15%, var(--nest-night) 82%, transparent); mask: var(--across), var(--down); mask-composite: intersect; }
  .pic.high { --across: linear-gradient(90deg, transparent, var(--nest-night) 20%, var(--nest-night) 92%, transparent); --down: linear-gradient(transparent, var(--nest-night) 6%, var(--nest-night) 52%, color-mix(in srgb, var(--nest-night) 28%, transparent) 80%, transparent); }
  .pic[data-aside] { --across: linear-gradient(90deg, transparent, var(--nest-night) 9%, var(--nest-night) 91%, transparent); --down: linear-gradient(transparent, var(--nest-night) 7%, var(--nest-night) 93%, transparent); }
  .pic :is(img, video) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .pic video { opacity: 0; transition: opacity .6s; } .pic video.on { opacity: 1; }

  .big { font-size: var(--font-size-nest-big); line-height: 1.34; font-weight: var(--weight-medium); letter-spacing: -.04em; text-wrap: balance; text-shadow: 0 0 calc(30 * var(--nest)) var(--nest-night), 0 0 calc(8 * var(--nest)) var(--nest-night); }
  .big.mid { font-size: var(--font-size-nest-mid); } .big.low { font-size: var(--font-size-nest-low); } .big span { display: block; }
  .small { font-size: var(--font-size-nest-small); color: var(--star-soft); letter-spacing: -.01em; text-shadow: 0 0 calc(12 * var(--nest)) var(--nest-night); }
  .acts { display: flex; flex-wrap: wrap; gap: calc(14 * var(--nest)) calc(38 * var(--nest)); font-size: var(--font-size-nest-act); font-weight: var(--weight-medium); white-space: nowrap; text-shadow: 0 0 calc(14 * var(--nest)) var(--nest-night); }
  .acts button { transition: color .2s, text-shadow .2s; } .acts button:hover { text-shadow: 0 0 calc(22 * var(--nest)) var(--star-ink); }
  .acts [data-go] { color: var(--color-accent); } .acts [data-go]:hover { text-shadow: 0 0 calc(24 * var(--nest)) var(--color-accent); }

  /* What it says, one under the other; the one that is looked at is lit. */
  .says { display: flex; flex-direction: column; align-items: flex-start; }
  .say { padding: calc(11 * var(--nest)) 0; font-size: var(--font-size-nest-say); font-weight: var(--weight-medium); line-height: 1.3; letter-spacing: -.035em; color: var(--nest-dim); transform-origin: 0 50%; text-shadow: 0 0 calc(18 * var(--nest)) var(--nest-night); transition: color .35s, translate .6s cubic-bezier(.2, .75, .2, 1), scale .6s cubic-bezier(.2, .75, .2, 1), opacity .7s; }
  .say[data-long] { max-width: calc(620 * var(--nest)); font-size: var(--font-size-nest-hello); line-height: 1.25; }
  .say[data-lit] { color: var(--star-ink); translate: calc(16 * var(--nest)) 0; scale: 1.06; }
  .say[data-gold] { color: color-mix(in srgb, var(--star-kept) 62%, var(--nest-dim)); } .say[data-gold][data-lit] { color: var(--star-kept); }
  .say[data-gone] { opacity: 0; translate: 0 calc(40 * var(--nest)); }
  .says h2 { display: flex; gap: calc(22 * var(--nest)); margin: calc(26 * var(--nest)) 0 calc(4 * var(--nest)); font-size: var(--font-size-nest-small); color: var(--star-soft); letter-spacing: 0; } .says h2:first-child { margin-top: 0; }
  .says h2 button { color: var(--star-off); transition: color .2s; } .says h2 button:hover { color: var(--star-ink); }
  .says .acts { margin: 0 0 calc(12 * var(--nest)) calc(20 * var(--nest)); }

  .mini { width: calc(240 * var(--nest)); text-align: center; font-size: var(--font-size-nest-act); opacity: .8; transition: opacity .3s; } .mini:is(:hover, :focus-visible, [aria-pressed=true]) { opacity: 1; }
  .mini canvas { display: block; width: calc(300 * var(--nest)); height: calc(183 * var(--nest)); margin: 0 calc(-30 * var(--nest)); }
  .mini b { display: block; margin-top: calc(2 * var(--nest)); font-weight: var(--weight-medium); } .mini span { display: block; margin-top: calc(4 * var(--nest)); }
  .mini[data-less] { width: calc(205 * var(--nest)); } .mini[data-less] canvas { width: calc(220 * var(--nest)); height: calc(134 * var(--nest)); margin: 0 calc(-8 * var(--nest)); }

  .day { position: absolute; bottom: 0; left: calc((var(--n) - 14) * var(--nest)); width: calc(36 * var(--nest)); height: 100%; }
  .day i { position: absolute; left: 50%; top: calc(var(--y) * var(--nest)); width: calc(6 * var(--nest)); height: calc(6 * var(--nest)); margin: calc(-3 * var(--nest)); border-radius: 50%; background: var(--tone); opacity: .45; transition: scale .5s cubic-bezier(.2, .75, .2, 1), opacity .3s, filter .4s; }
  .day[data-much] i { background: var(--star-ink); opacity: .95; scale: 1.5; filter: drop-shadow(0 0 calc(5 * var(--nest)) var(--tone)); } .day[data-dreamt] i { background: var(--star-dream); }
  .day[aria-pressed=true] i { opacity: 1; background: var(--star-ink); scale: 2.9; filter: drop-shadow(0 0 calc(4 * var(--nest)) var(--tone)) drop-shadow(0 0 calc(3 * var(--nest)) var(--tone)); }

  .ways { display: flex; gap: calc(44 * var(--nest)); font-size: var(--font-size-nest-way); font-weight: var(--weight-medium); white-space: nowrap; animation: nest-in .9s .5s backwards; }
  .ways button { padding: calc(8 * var(--nest)) 0; color: var(--nest-dim); transition: color .3s, text-shadow .3s; } .ways button:hover { color: var(--star-ink); }
  .ways [aria-current] { color: var(--star-ink); text-shadow: 0 0 calc(26 * var(--nest)) var(--tone), 0 0 calc(10 * var(--nest)) var(--tone); }
  .talk { padding: calc(6 * var(--nest)) 0; border: 0; background: none; color: var(--star-ink); font: inherit; font-size: var(--font-size-nest-way); font-weight: var(--weight-medium); letter-spacing: -.02em; text-align: center; caret-color: var(--star-kept); animation: nest-in .9s .5s backwards; transition: opacity .4s; }
  .talk:focus-visible { outline: none; } .talk::placeholder { color: var(--star-off); transition: opacity .3s; } .talk:focus::placeholder { opacity: .6; }
  .flown { white-space: nowrap; font-size: var(--font-size-nest-act); font-weight: var(--weight-medium); opacity: 0; pointer-events: none; }
  .below { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: calc(6 * var(--nest)); text-align: center; pointer-events: none; transition: opacity .4s; }
  .below[data-away], .talk[data-away] { opacity: 0; }
  .hello { max-width: calc(860 * var(--nest)); font-size: var(--font-size-nest-hello); line-height: 1.35; font-weight: var(--weight-medium); letter-spacing: -.03em; white-space: pre-line; text-wrap: balance; opacity: 0; transition: opacity .26s; text-shadow: 0 0 calc(24 * var(--nest)) var(--nest-night), 0 0 calc(8 * var(--nest)) var(--nest-night); } .hello[data-on] { opacity: 1; transition: opacity .7s; }
  .kept { font-size: var(--font-size-nest-small); color: var(--star-kept); } .kept :is(button, a) { margin-inline-start: 1em; color: var(--star-soft); text-decoration: none; pointer-events: auto; } .kept :is(button, a):hover { color: var(--star-ink); }
  @keyframes nest-in { from { opacity: 0; } }
  @container style(--motion: reduced) { .ways, .talk { animation: none; } .star, .pic video, .acts button, .say, .says h2 button, .mini, .day i, .ways button, .talk, .below, .hello, .hello[data-on] { transition: none; } }
`];
