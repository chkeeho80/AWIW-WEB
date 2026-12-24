// The letter's page: the sheet of paper left of the envelope, its cover, margin, serif title, the format bar, the "/" menu and
// the block gutter, and the envelope on the right (what the old letter drew: src/studio-civitai-publishing.css:148-159,280-343,
// 458-460 and the winning #main rules :463-510, measured in the app 2026-12-20).
import { css } from 'lit';

export const letterStyles = css`
  .sd-page { --ew: clamp(320px, 27cqw, 470px); --room: calc(100% - 2 * var(--pad) - var(--ew) - 64px); --sw: min(920px, var(--room)); }
  .sd-sheet { position: absolute; left: calc(var(--pad) + (var(--room) - var(--sw)) / 2); top: 44px; bottom: 0; width: var(--sw); border-radius: var(--radius-4) var(--radius-4) 0 0;
    background: var(--color-paper); color: var(--color-letter-ink); box-shadow: var(--shadow-sheet); overflow: hidden; }
  .sd-rule { position: absolute; left: 166px; top: 0; bottom: 0; z-index: var(--layer-letter-rule); width: 1px; background: color-mix(in srgb, var(--color-stamp) 25%, transparent); pointer-events: none; }
  .sd-doc { position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none; }
  .sd-docin { box-sizing: border-box; padding: 0 72px 150px 200px; }
  .sd-cover { display: block; box-sizing: border-box; width: calc(100% + 272px); margin: 0 -72px 0 -200px; padding: 0; border: 0; overflow: hidden; background: var(--color-cover-ground);
    color: var(--color-letter-ink); font: inherit; cursor: pointer; }
  .sd-cover img { display: block; width: 100%; aspect-ratio: 850 / 330; object-fit: cover; transition: transform .8s var(--ease); }
  .sd-cover:hover:not(:disabled) img { transform: scale(1.02); }
  .sd-cover.is-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; aspect-ratio: 850 / 200; background: var(--cover-empty); }
  .sd-cover.is-empty strong { font-size: var(--font-size-studio-kind); font-weight: var(--weight-medium); }
  .sd-cover.is-empty span { font-size: var(--font-size-13); color: var(--color-paper-faint); }
  .sd-cover.is-empty:hover:not(:disabled) strong { color: var(--color-letter-link); }
  .sd-cover:disabled { cursor: default; }
  /* On paper the line is the paper's own link colour; the cover fills its sheet from edge to edge. */
  .sd-sheet { --focus-outline: 1.5px solid var(--color-letter-link); }
  .sd-cover { --focus-gap: -4px; }
  .sd-margin { position: sticky; top: 34px; z-index: var(--layer-letter-margin); display: block; width: 132px; height: 0; margin: 26px 0 0 -176px; font-size: var(--font-size-12); overflow: visible; }
  .sd-margin small { display: block; margin-bottom: 6px; font-size: var(--font-size-studio-hint); color: var(--color-paper-faint); }
  .sd-outline { display: flex; flex-direction: column; max-height: 60cqh; overflow: hidden auto; scrollbar-width: none; }
  .sd-outline:empty::after { content: '—'; color: var(--color-paper-faint); }
  .sd-outline button { padding: 3px 0; border: 0; background: none; color: color-mix(in srgb, var(--color-letter-ink) 55%, transparent); font: inherit; font-size: var(--font-size-12); line-height: 1.5;
    text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; transition: color var(--duration-fast); }
  .sd-outline button[data-level="2"] { padding-left: 8px; }
  .sd-outline button[data-level="3"] { padding-left: 16px; }
  .sd-outline button:hover, .sd-outline button[aria-current=true] { color: var(--color-letter-ink); }
  .sd-covercap { display: flex; align-items: center; gap: 0 18px; margin-top: 8px; font-size: var(--font-size-13); color: var(--color-paper-faint); }
  .sd-sheet .sd-t { font-size: var(--font-size-13); color: var(--color-paper-faint); }
  .sd-sheet .sd-t:hover:not(:disabled) { color: var(--color-letter-ink); }
  .sd-sheet .sd-t.sd-link { color: var(--color-letter-link); }
  .sd-byline { margin-top: 26px; font-size: var(--font-size-13); color: var(--color-paper-faint); }
  .sd-title { min-width: 0; margin: 8px 0 16px -14px; padding: 0; border: 0; }
  .sd-title textarea { display: block; box-sizing: border-box; width: 100%; min-height: 58px; padding: 4px 14px; border: 0; border-radius: var(--radius-12); background: none; color: var(--color-letter-ink);
    font-family: var(--font-family-serif); font-size: var(--font-size-44); font-weight: var(--weight-bold); line-height: 1.18; letter-spacing: -.01em; outline: 0; resize: none; overflow: hidden;
    caret-color: var(--color-letter-link); transition: background var(--duration-fast); }
  .sd-title textarea:is(:hover, :focus):not(:disabled) { background: color-mix(in srgb, var(--color-letter-ink) 7%, transparent); }
  .sd-title textarea:disabled { opacity: 1; color: var(--color-letter-ink); -webkit-text-fill-color: var(--color-letter-ink); }
  .sd-title textarea::placeholder { color: color-mix(in srgb, var(--color-letter-ink) 30%, transparent); opacity: 1; }
  .sd-surface { position: relative; min-height: 360px; }
  .sd-rich { display: block; width: 100%; min-height: 360px; }
  .sd-gutter { position: absolute; left: -50px; z-index: var(--layer-letter-gutter); display: flex; align-items: center; gap: 2px; }
  .sd-gutter[hidden], .sd-bar-format[hidden], .sd-blockmenu[hidden], .sd-blockmenu [hidden] { display: none; }
  .sd-gutter button { display: grid; place-items: center; width: 22px; height: 28px; padding: 0; border: 0; border-radius: var(--radius-4); background: none;
    color: color-mix(in srgb, var(--color-letter-ink) 40%, transparent); font: inherit; font-size: var(--font-size-16); line-height: 1; cursor: pointer; }
  .sd-gutter button:hover { background: color-mix(in srgb, var(--color-letter-ink) 13%, transparent); color: var(--color-letter-ink); }
  /* The format bar, its "more" board and the "/" menu are dark boards over the paper (old .sd-ondark). */
  .sd-bar-format { position: absolute; z-index: var(--layer-letter-format); display: flex; align-items: center; flex-wrap: nowrap; gap: 2px; padding: 5px 12px; border-radius: var(--radius-pill);
    background: var(--color-raised-2); color: var(--color-ink); box-shadow: var(--shadow-letter-board); }
  .sd-fmain { display: flex; align-items: center; gap: 2px; }
  .sd-fmore { position: relative; }
  .sd-fmore > summary { display: inline-flex; align-items: center; height: 30px; padding: 0 9px; border-radius: var(--radius-8); font-size: var(--font-size-14); color: var(--color-ink-muted); list-style: none; cursor: pointer; }
  .sd-fmore > summary::-webkit-details-marker { display: none; }
  .sd-fmore > summary:hover { color: var(--color-ink); }
  .sd-fmore > div { position: absolute; top: calc(100% + 12px); right: -12px; z-index: var(--layer-letter-more); display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; width: 320px; padding: 10px 16px;
    border-radius: var(--radius-16); background: var(--color-raised-2); box-shadow: var(--shadow-letter-board); }
  .sd-fb { display: inline-flex; align-items: center; justify-content: flex-start; gap: 10px; height: 30px; padding: 0 9px; border: 0; border-radius: var(--radius-8); background: none;
    color: var(--color-ink-muted); font: inherit; font-size: var(--font-size-14); white-space: nowrap; cursor: pointer; }
  .sd-fb:hover:not(:disabled) { color: var(--color-ink); }
  .sd-fb[aria-pressed=true] { color: var(--color-accent); }
  .sd-fb:disabled { opacity: .38; cursor: default; }
  .sd-fmore > div .sd-fb { padding: 0; }
  .sd-blockmenu { position: absolute; left: 0; z-index: var(--layer-letter-menu); display: grid; width: 240px; max-height: 380px; padding: 8px 14px; border-radius: var(--radius-16); background: var(--color-raised-2);
    box-shadow: var(--shadow-letter-board); overflow: auto; scrollbar-width: thin; }
  .sd-blockmenu .sd-fb { height: 32px; padding: 0; }
  .sd-blockmenu .icon { flex: none; width: 15px; height: 15px; opacity: .6; filter: invert(1); } /* the black icon file drawn white, as the old dark theme did */
  /* The envelope on the right (old .sd-right, .sd-erow, .sd-pickone). */
  .sd-right { position: absolute; right: var(--pad); top: 44px; bottom: 78px; width: var(--ew); overflow: hidden auto; scrollbar-width: none; }
  .sd-right .sd-env { aspect-ratio: auto; }
  .sd-right .sd-face { position: relative; inset: auto; box-sizing: border-box; min-height: calc(var(--ew) * .66); padding: 26px 30px 28px; container-type: normal; overflow: visible; }
  .sd-right .sd-face > small { margin: 0 0 4px; font-size: var(--font-size-12); line-height: 1.5; }
  .sd-right .sd-mark { right: 22px; bottom: 18px; width: 110px; }
  .sd-face b.sd-etitle { display: block; width: auto; height: auto; margin: 2px 0; padding: 0; font-size: var(--font-size-letter-envelope-title); font-weight: var(--weight-bold); line-height: 1.25; letter-spacing: -.01em; overflow-wrap: anywhere; }
  .sd-erow { display: flex; align-items: baseline; gap: 12px; margin-top: 8px; }
  .sd-erow h3 { flex: none; min-width: 34px; margin: 0; font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-kraft-ink); white-space: nowrap; }
  .sd-face .sd-t { color: color-mix(in srgb, var(--color-letter-ink) 64%, transparent); }
  .sd-face .sd-t:hover:not(:disabled) { color: var(--color-letter-ink); }
  .sd-face .sd-t.sd-link { color: var(--color-letter-link); }
  .sd-words { display: flex; flex-wrap: wrap; align-items: center; gap: 0 22px; }
  .sd-choice .sd-t { font-size: var(--font-size-14); }
  .sd-choice .sd-t[aria-pressed=true] { color: var(--color-letter-ink); font-weight: var(--weight-bold); }
  .sd-erow .sd-choice { gap: 0 14px; }
  .sd-pickone { position: relative; min-width: 0; }
  .sd-pickone > summary { display: inline-flex; align-items: center; gap: 8px; font-size: var(--font-size-16); font-weight: var(--weight-bold); color: var(--color-letter-ink); list-style: none; cursor: pointer; }
  .sd-pickone > summary.sd-link { font-weight: var(--weight-regular); color: var(--color-letter-link); }
  .sd-pickone > summary::-webkit-details-marker { display: none; }
  .sd-pickone > summary i { width: 6px; height: 6px; margin-top: -3px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); opacity: .6; transition: transform .2s; }
  .sd-pickone[open] > summary i { margin-top: 3px; transform: rotate(225deg); }
  .sd-pickpanel { position: absolute; left: -16px; top: calc(100% + 6px); z-index: var(--layer-letter-board); width: min(360px, calc(var(--ew) - 60px)); padding: 12px 18px 8px; border-radius: var(--radius-16);
    background: var(--color-raised-2); color: var(--color-ink); box-shadow: var(--shadow-letter-board); animation: sd-rise .25s var(--ease); }
  .sd-pickpanel .sd-choice { gap: 0 18px; }
  .sd-pickpanel .sd-t { color: color-mix(in srgb, var(--color-ink) 64%, transparent); }
  .sd-pickpanel .sd-t:hover:not(:disabled), .sd-pickpanel .sd-choice .sd-t[aria-pressed=true] { color: var(--color-ink); }
  .sd-pickpanel .sd-choice .sd-t[aria-pressed=true] { color: var(--color-accent); }
  .sd-pickpanel .sd-small { margin: 0; color: var(--color-ink-muted); }
  .sd-t.sd-quiet { font-size: var(--font-size-13); color: color-mix(in srgb, var(--color-ink-muted) 70%, transparent); }
  .sd-face .sd-warn { color: var(--color-paper-warn); }
  .sd-suggest { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; margin-top: 6px; }
  .sd-suggest small { font-size: var(--font-size-12); color: var(--color-paper-faint); }
  .sd-rightin { margin-top: 6px; }
  .sd-rightin > h3 { margin: 16px 0 8px; font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .sd-attach { display: flex; align-items: center; justify-content: space-between; gap: 14px; font-size: var(--font-size-14); line-height: 1.5; }
  .sd-attach span { min-width: 0; overflow-wrap: anywhere; }
  .sd-attach small { color: var(--color-ink-muted); }
  .sd-filepick { cursor: pointer; }
  .sd-tpl { display: flex; flex-direction: column; align-items: flex-start; }
  .sd-tpl .sd-small { margin: 0; }
  .sd-tplview { margin: 6px 0 10px; }
  .sd-tplbody { max-height: 190px; padding: 12px 14px; border-radius: var(--radius-8); background: color-mix(in srgb, var(--color-ink) 7%, transparent); font-size: var(--font-size-12); line-height: 1.6;
    color: var(--color-ink-muted); overflow: auto; scrollbar-width: thin; }
  .sd-tplbody :is(h1, h2, h3) { margin: 8px 0 4px; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-ink); }
  .sd-tplbody p { margin: 0 0 6px; }
  .sd-right > .sd-send { position: sticky; bottom: 0; z-index: var(--layer-letter-send); margin-top: 10px; padding-top: 16px; background: linear-gradient(transparent, var(--color-civitai-page) 16px); }
  .sd-page .sd-hint { position: static; display: block; max-width: none; margin-top: 8px; line-height: 1.6; }
  .sd-page .sd-hint .sd-t { font-size: var(--font-size-13); color: inherit; text-align: left; }
  .sd-linkform .sd-field { margin-top: 10px; }
  .sd-ask-input { margin-top: 14px; }
  @container (max-width: 1240px) {
    .sd-margin { display: none; }
    .sd-rule { left: 40px; }
    .sd-docin { padding: 0 44px 150px 64px; }
    .sd-cover { width: calc(100% + 108px); margin: 0 -44px 0 -64px; }
    .sd-gutter { left: -26px; flex-direction: column; gap: 0; }
    .sd-title textarea { font-size: var(--font-size-letter-title-narrow); }
    .sd-face b.sd-etitle { font-size: var(--font-size-22); }
  }
  @container (max-height: 800px) { .sd-right { top: 30px; bottom: 62px; } .sd-page .sd-hint { display: none; } .sd-right .sd-face { padding: 18px 24px 20px; } .sd-right .sd-tags h3 { margin-top: 8px; } }
`;
