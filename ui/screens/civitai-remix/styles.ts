import { css } from 'lit';

export const styles = css`
  :host { position: relative; height: 100%; overflow: hidden; container-type: size; background: var(--remix-ground); color: var(--remix-ink); word-break: keep-all; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
  main { outline: 0; }
  button { border: 0; padding: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
  p { margin: 0; }

  .start { position: absolute; inset: 0; z-index: var(--layer-remix-words); display: grid; place-content: center; justify-items: center; gap: 22px; pointer-events: none;
    transition: opacity .35s, transform .5s var(--ease-board), visibility 0s; }
  .start > * { pointer-events: auto; }
  main.opening .start { opacity: 0; visibility: hidden; }
  main:not(.idle) .start { opacity: 0; visibility: hidden; transform: scale(1.25); transition-delay: 0s, 0s, .5s; }
  .word { padding: .1em .2em; font-size: var(--font-size-remix-word); font-weight: var(--weight-bold); line-height: 1; letter-spacing: -.045em; transition: transform .45s cubic-bezier(.2, .9, .3, 1.2), letter-spacing .45s; }
  .word:hover { transform: scale(1.05); letter-spacing: -.02em; }
  .word:active { transform: scale(.97); }
  .about { color: var(--remix-soft); font-size: var(--font-size-16); text-align: center; }
  .about button { margin-inline-start: 10px; color: var(--remix-ink); font-weight: var(--weight-medium); text-decoration: underline; text-underline-offset: 4px; }

  .say { position: absolute; inset: auto 8cqw 8.5cqh; z-index: var(--layer-remix-words); text-align: center; pointer-events: none; opacity: 0; transform: translateY(8px); transition: opacity .22s, transform .35s;
    text-shadow: 0 1px 18px var(--remix-ground), 0 0 4px var(--remix-ground); }
  .say.in { opacity: 1; transform: none; }
  .say.beside { inset: 44cqh 4cqw auto auto; max-width: 26em; text-align: start; }
  .say b { display: block; font-size: var(--font-size-remix-say); font-weight: var(--weight-medium); line-height: 1.4; text-wrap: balance; }
  .say span { color: var(--remix-soft); font-size: var(--font-size-remix-more); }
  .past .say { inset: auto 14cqw 6cqh; min-height: 62px; }
  .past .say b { font-size: var(--font-size-remix-kept); }
  .past .say span { font-size: var(--font-size-remix-taken); }
  main::after { content: ''; position: absolute; inset: auto 0 0; height: 26cqh; background: var(--remix-foot); opacity: 0; pointer-events: none; transition: opacity .4s; }
  main.past::after { opacity: 1; }
  .shelf { position: absolute; left: 50%; bottom: 5cqh; z-index: var(--layer-remix-words); display: flex; align-items: center; gap: 13px; padding: 8px 14px; color: var(--remix-soft); transform: translateX(-50%); transition: opacity .4s, color .2s; }
  @container style(--motion:full) { .shelf { animation: come .4s; } }
  .shelf:hover { color: var(--remix-ink); }
  main:not(.idle) .shelf, main.opening .shelf { opacity: 0; pointer-events: none; }
  .shelf i { display: flex; }
  .shelf img { width: 34px; height: 34px; border-radius: var(--radius-remix-kept); object-fit: cover; margin-inline-start: -13px; transition: margin .35s cubic-bezier(.2, .9, .3, 1.2), transform .35s cubic-bezier(.2, .9, .3, 1.2); }
  .shelf:hover img { margin-inline-start: 4px; transform: translateY(-3px); }
  .shelf img:first-child { margin-inline-start: 0; }
  .first { position: absolute; right: 2.4cqw; bottom: 3cqh; z-index: var(--layer-remix-words); }
  @container style(--motion:full) { .first { animation: come .4s; } }
  .stop { position: absolute; right: 2.4cqw; bottom: 3cqh; z-index: var(--layer-remix-words); }
  main:not(.run) .stop { display: none; }

  .caption { position: absolute; left: 0; top: 0; text-decoration: none; z-index: var(--layer-remix-words); color: var(--remix-taken); font-size: var(--font-size-remix-taken); line-height: 1.45; opacity: 0; pointer-events: none; transition: opacity .3s;
    text-shadow: 0 0 10px var(--remix-ground), 0 0 3px var(--remix-ground); }
  .caption.shown { opacity: 1; }
  .done .caption.shown { pointer-events: auto; }
  .caption:hover b { text-decoration: underline; text-underline-offset: 3px; }
  .caption.shown.dim { opacity: .35; }
  .caption b { display: block; color: var(--color-updates-tail); font-weight: var(--weight-medium); }

  /* The LoRAs take hold of the picture from its left, one after another, covers against it. */
  .hands { position: absolute; left: 0; z-index: var(--layer-remix-words); box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: end; gap: 16px; padding-right: 20px; transform: translateY(-50%); text-align: end; }
  .hands p { color: var(--remix-soft); font-size: var(--font-size-remix-more); }
  .hands a { display: flex; align-items: center; gap: 12px; max-width: 100%; color: var(--remix-taken); font-size: var(--font-size-remix-taken); line-height: 1.45; text-decoration: none; }
  .hands span { min-width: 0; text-shadow: 0 0 10px var(--remix-ground), 0 0 3px var(--remix-ground); }
  .hands b { display: block; overflow: hidden; color: var(--remix-ink); font-weight: var(--weight-medium); white-space: nowrap; text-overflow: ellipsis; }
  .hands i { flex: none; width: 54px; height: 54px; overflow: hidden; border-radius: var(--radius-remix-kept); background: var(--remix-press); transition: transform .35s cubic-bezier(.2, .9, .3, 1.2); }
  .hands a:hover i { transform: scale(1.14); }
  .hands a:hover b { text-decoration: underline; text-underline-offset: 3px; }
  .hands img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .hands.bare { gap: 10px; padding: 0 0 0 12px; }
  .hands.bare :is(p, span) { display: none; }
  .hands.bare i { width: 44px; height: 44px; }
  @container style(--motion:full) {
    .hands p { animation: come .6s both; }
    .hands i { animation: take-hold .9s calc(.25s + var(--at) * .3s) cubic-bezier(.16, .9, .3, 1) both; }
    .hands span { animation: come .5s calc(.8s + var(--at) * .3s) both; }
  }
  @keyframes take-hold { from { opacity: 0; transform: translateX(-42cqw) rotate(-14deg) scale(1.5); } }

  .picture { position: absolute; z-index: var(--layer-remix-words); cursor: zoom-in; }
  .picture img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .end { position: absolute; z-index: var(--layer-remix-words); display: flex; align-items: center; gap: 14px; }
  @container style(--motion:full) { .end { animation: come .5s .25s both; } }
  .end.wide { inset: auto 5cqw 3.2cqh; justify-content: center; }
  .end.tall { flex-direction: column; align-items: flex-start; max-width: min(400px, 30cqw); }
  .idea { max-width: 46em; font-size: var(--font-size-remix-idea); font-weight: var(--weight-medium); }
  .wide .idea { margin-inline-end: 14px; text-wrap: balance; }
  .idea small { display: block; margin-top: 6px; color: var(--remix-soft); font-size: var(--font-size-remix-more); font-weight: var(--weight-regular); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .wide .acts { flex: none; flex-wrap: nowrap; }
  button.model-button { justify-self: center; background: var(--remix-press); color: var(--remix-soft); }
  button.model-button:hover { background: var(--remix-press-lit); color: var(--remix-ink); }
  .pill { height: 42px; padding: 0 20px; border-radius: var(--radius-pill); background: var(--remix-press); white-space: nowrap; transition: background .2s, transform .2s; }
  .pill:hover { background: var(--remix-press-lit); }
  .pill:active { transform: scale(.97); }
  .pill.main { background: var(--remix-ink); color: var(--remix-on-light); font-weight: var(--weight-medium); }
  @keyframes come { from { opacity: 0; } }
  @container style(--motion: reduced) {
    .start, .word, .say, .pill, .shelf img { transition: opacity .2s; }
    .word:hover, main:not(.idle) .start, .say, .shelf:hover img { transform: none; }
  }
`;
