// The Updates screen's looks, taken from the old screen as it was drawn (src/studio-civitai-updates.css, the parts of
// src/civitai-updates.css that won, and the app-wide kbd and h2 weights it inherited; measured on the running old app
// 2026-12-20). Half-pixel sizes round to the app's sizes (13.5→13, 12.5→12, 15.5→16, 15→14, 19→18, prose 30→28, 27→26).
import { css } from 'lit';

export const updatesStyles = css`
  :host { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  button { margin: 0; font: inherit; }
  .un {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-civitai-page); color: var(--color-ink); container-type: size; isolation: isolate;
    --un-pad: 56px; --un-ease: cubic-bezier(.2, .8, .2, 1); font-size: var(--font-size-14); line-height: 1.5; word-break: keep-all;
  }
  kbd {
    display: block; width: 18px; height: 18px; margin-left: 8px; border: 1px solid var(--color-line); border-radius: var(--radius-4);
    font: inherit; font-size: var(--font-size-11); line-height: 1.5; text-align: center; color: var(--color-ink-muted); opacity: .5;
  }
  .un-page {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent; transition: opacity var(--duration-base);
  }
  .un[data-read=true] .un-page { opacity: 0; pointer-events: none; }
  .un-sheet { width: min(1680px, 100%); margin: 0 auto; padding: 36px var(--un-pad) 70px; }

  /* Masthead: what is new on the left, where to look on the right. */
  .un-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px 60px; }
  .un-headline { min-width: 0; }
  .un-eyebrow { display: block; margin-bottom: 6px; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  h1 { margin: 0; font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: var(--line-height-tight); }
  .un-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 0 18px; margin: 8px 0 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .un-sub .un-tool { color: var(--color-accent); }
  .un-side { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex: 0 1 auto; min-width: 0; max-width: 58%; }
  .un-words { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 2px 22px; }
  .un-tool, .un-word {
    display: inline-flex; align-items: center; min-height: 32px; padding: 0; border: 0; background: none; color: var(--color-ink-muted);
    font-size: var(--font-size-14); font-weight: var(--weight-regular); text-decoration: none; cursor: pointer; transition: color var(--duration-fast);
  }
  .un-tool:hover:not(:disabled) { color: var(--color-accent); }
  .un-word:hover { color: var(--color-ink); }
  .un-word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .un-word small { margin-left: 6px; font-size: var(--font-size-11); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink-muted) 70%, transparent); }
  .un-tool:disabled { opacity: .4; cursor: default; }
  .un-find { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px 22px; margin: 0; }
  .un-field {
    width: 290px; height: 36px; padding: 0 14px; border: 0; border-radius: var(--radius-12); outline: 0;
    background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-13);
    transition: background var(--duration-fast);
  }
  .un-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
  .un-field::placeholder { color: var(--color-ink-muted); opacity: 1; }
  .un-busy { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .un-busy:empty { display: none; }
  .un-topics {
    margin: 18px 0 0; padding: 18px 22px 20px; border-radius: var(--radius-16); background: var(--color-raised-1);
    box-shadow: var(--shadow-news-board); animation: un-rise var(--duration-base) var(--un-ease);
  }
  .un-topics > small { display: block; margin-bottom: 8px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .un-topic-words { display: flex; flex-wrap: wrap; gap: 0 22px; }
  .un-topic-words .un-tool { font-size: var(--font-size-14); color: color-mix(in srgb, var(--color-ink) 66%, transparent); }
  .un-topic-words .un-tool[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .un-warn { margin: 14px 0 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-progress); }
  .un-warn .un-tool { margin-left: 12px; color: var(--color-accent); }

  /* The front page: the newest post large, the rest beside and under it. */
  .un-front { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 44px 60px; margin-top: 44px; align-items: start; }
  .un-a {
    display: block; align-self: start; min-width: 0; padding: 0; border: 0; background: none; color: var(--color-ink); text-align: left;
    cursor: pointer; animation: un-rise .6s var(--un-ease) both;
  }
  @keyframes un-rise { from { opacity: 0; transform: translateY(20px); } }
  .un-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); }
  .un-meta b { font-weight: var(--weight-medium); color: var(--color-accent); }
  .un-meta i { font-style: normal; color: color-mix(in srgb, var(--color-ink-muted) 75%, transparent); }
  .un-pic { display: block; margin-bottom: 14px; overflow: hidden; border-radius: var(--radius-8); background: var(--color-raised-1); aspect-ratio: 16 / 9; }
  .un-pic img { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform .8s var(--un-ease); }
  .un-a:hover .un-pic img { transform: scale(1.035); }
  .un-a > strong {
    display: block; margin-top: 8px; font-size: var(--font-size-news-title); font-weight: var(--weight-bold); line-height: 1.24;
    letter-spacing: -.015em; text-wrap: balance; transition: color var(--duration-fast);
  }
  .un-a:hover > strong { color: var(--color-accent); }
  .un-excerpt {
    display: -webkit-box; margin-top: 10px; font-size: var(--font-size-16); line-height: var(--line-height-body);
    color: color-mix(in srgb, var(--color-ink) 64%, transparent); -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
  }
  .un-a:not(.is-hero).has-pic { display: grid; grid-template-columns: minmax(0, 1fr) 132px; grid-auto-rows: min-content; column-gap: 24px; }
  .un-a:not(.is-hero).has-pic > * { grid-column: 1; }
  .un-a:not(.is-hero).has-pic > .un-pic { grid-column: 2; grid-row: 1 / span 3; align-self: start; aspect-ratio: 1; margin: 4px 0 0; }
  .un-a.is-hero { grid-row: span 3; }
  .un-a.is-hero .un-pic { aspect-ratio: 16 / 8; margin-bottom: 20px; }
  .un-a.is-hero > strong { font-size: var(--font-size-news-lead); line-height: 1.08; letter-spacing: -.03em; }
  .un-a.is-hero .un-excerpt { margin-top: 18px; font-size: var(--font-size-18); -webkit-line-clamp: 6; }

  /* What was seen before: by month, titles only. */
  .un-cut { display: flex; align-items: center; gap: 18px; margin: 70px 0 6px; font-size: var(--font-size-14); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); }
  .un-cut::after { content: ''; flex: 1; height: 1px; background: color-mix(in srgb, var(--color-ink) 10%, transparent); }
  .un-seen section { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 0 30px; margin-top: 38px; }
  .un-seen h2 { margin: 6px 0 0; font-size: var(--font-size-14); font-weight: var(--weight-regular); line-height: 1.5; color: var(--color-ink-muted); }
  .un-seen ul { list-style: none; margin: 0; padding: 0; columns: 3; column-gap: 60px; }
  .un-seen li { break-inside: avoid; padding: 6px 0 8px; }
  .un-seen li > button { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
  .un-seen li strong {
    display: block; font-size: var(--font-size-news-list); font-weight: var(--weight-medium); line-height: 1.35;
    color: color-mix(in srgb, var(--color-ink) 70%, transparent); transition: color var(--duration-fast);
  }
  .un-seen li > button:hover strong { color: var(--color-ink); }
  .un-seen .un-meta { font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 78%, transparent); }
  .un-empty { margin: 9cqh 0 0; font-size: var(--font-size-18); line-height: 1.7; color: var(--color-ink-muted); }
  .un-empty .un-tool { color: var(--color-accent); font-size: var(--font-size-18); }
  .un-foot { display: flex; flex-wrap: wrap; gap: 4px 26px; margin-top: 70px; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 78%, transparent); }

  /* Reading: one column, the post's own contents at the side. Painted in page order (no z-index): the reader after the
     page, the bottom words after the column. */
  .un-reader { position: absolute; inset: 0; display: flex; flex-direction: column; animation: un-fade var(--duration-base) ease; }
  @keyframes un-fade { from { opacity: 0; } }
  .un-reader-scroll {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  .un-col { width: min(780px, calc(100% - var(--un-pad) * 2)); margin: 0 auto; padding: 11cqh 0 130px; animation: un-rise .5s var(--un-ease); }
  .un-col > h2 { margin: 10px 0 22px; font-size: var(--font-size-news-post); font-weight: var(--weight-bold); line-height: 1.1; letter-spacing: -.025em; text-wrap: balance; }
  .un-col > .un-meta { font-size: var(--font-size-14); }
  .un-note { margin: 0 0 14px; font-size: var(--font-size-13); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .un-cover { display: block; width: 100%; max-height: 440px; margin: 0 0 26px; object-fit: cover; border-radius: var(--radius-12); background: var(--color-raised-1); }
  .un-prose { font-size: var(--font-size-18); line-height: 1.78; color: color-mix(in srgb, var(--color-ink) 86%, transparent); overflow-wrap: anywhere; user-select: text; }
  .un-prose :is(h1, h2, h3, h4, h5, h6) { margin: 1.7em 0 .5em; color: var(--color-ink); font-weight: var(--weight-medium); letter-spacing: -.01em; line-height: 1.3; scroll-margin-top: 30px; }
  .un-prose h1 { font-size: var(--font-size-28); }
  .un-prose h2 { font-size: var(--font-size-news-title); }
  .un-prose h3 { font-size: var(--font-size-22); }
  .un-prose :is(h4, h5, h6) { font-size: var(--font-size-18); }
  .un-prose p { margin: 0 0 16px; }
  .un-prose :is(ul, ol) { padding-left: 20px; }
  .un-prose li { margin: 8px 0; }
  .un-prose a { color: var(--color-accent); text-decoration: none; }
  .un-prose a:hover { color: var(--color-ink); }
  .un-prose img { max-width: 100%; height: auto; border-radius: var(--radius-8); }
  .un-prose blockquote {
    margin: 20px 0; padding: 2px 0 2px 22px; border: 0; border-left: 2px solid color-mix(in srgb, var(--color-ink) 22%, transparent);
    color: color-mix(in srgb, var(--color-ink) 70%, transparent);
  }
  .un-prose pre {
    max-width: 100%; padding: 16px 18px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--color-ink) 6%, transparent);
    font-size: var(--font-size-14); line-height: var(--line-height-body); white-space: pre-wrap; overflow-wrap: anywhere;
  }
  /* Code at .86 of its line (old): 18 px text → 16, 14 px blocks and tables → 12. */
  .un-prose code { font-size: var(--font-size-16); }
  .un-prose :is(pre, table) code { font-size: var(--font-size-12); }
  .un-prose table { display: block; max-width: 100%; overflow: auto; border-collapse: collapse; border-radius: var(--radius-8); font-size: var(--font-size-14); }
  .un-prose :is(th, td) { padding: 9px 14px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent); text-align: left; }
  .un-tags { display: flex; flex-wrap: wrap; gap: 0 20px; margin: 30px 0 8px; }
  .un-tags .un-tool { color: var(--color-accent); }
  .un-next {
    display: block; width: 100%; margin-top: 56px; padding: 26px 0 0; border: 0; border-top: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent);
    background: none; color: var(--color-ink); text-align: left; cursor: pointer;
  }
  .un-next small { display: block; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .un-next strong { display: block; margin-top: 6px; font-size: var(--font-size-news-title); font-weight: var(--weight-bold); line-height: 1.25; letter-spacing: -.015em; transition: color var(--duration-fast); }
  .un-next:hover strong { color: var(--color-accent); }
  .un-outline {
    position: absolute; left: var(--un-pad); top: calc(11cqh + 6px); width: calc((100cqw - 780px) / 2 - var(--un-pad) - 50px); max-width: 250px;
    max-height: calc(100cqh - 11cqh - 120px); overflow: hidden auto; scrollbar-width: none;
  }
  .un-outline h3 { margin: 0 0 8px; font-size: var(--font-size-12); font-weight: var(--weight-regular); line-height: 1.5; color: var(--color-ink-muted); }
  .un-outline nav { display: flex; flex-direction: column; gap: 2px; }
  .un-outline nav button {
    padding: 4px 0; border: 0; background: none; color: color-mix(in srgb, var(--color-ink) 40%, transparent); font-size: var(--font-size-13);
    line-height: 1.45; text-align: left; overflow-wrap: anywhere; cursor: pointer; transition: color var(--duration-fast);
  }
  .un-outline nav button:is([data-level="3"], [data-level="4"]) { padding-left: 14px; }
  .un-outline nav button:is(:hover, .is-active) { color: var(--color-ink); }
  .un-reader-tools { position: absolute; right: var(--un-pad); bottom: 30px; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 26px; }
  :is(.un-tool, .un-word, .un-a, .un-next, .un-field, .un-seen li > button, .un-outline nav button):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-4); }

  @container (max-width: 1380px) {
    .un-front { grid-template-columns: 1.1fr 1fr; gap: 36px 48px; }
    .un-a.is-hero { grid-row: span 6; }
    .un-a.is-hero > strong { font-size: var(--font-size-news-lead-narrow); }
    .un-a > strong { font-size: var(--font-size-22); }
    .un-a:not(.is-hero).has-pic { grid-template-columns: minmax(0, 1fr) 104px; column-gap: 20px; }
    .un-excerpt { -webkit-line-clamp: 2; }
    .un-seen ul { columns: 2; }
  }
  @container (max-width: 900px) {
    h1 { font-size: var(--font-size-36); }
    .un-head { flex-direction: column; }
    .un-side { align-items: flex-start; max-width: none; }
    .un-words, .un-find { justify-content: flex-start; }
    .un-front { grid-template-columns: 1fr; }
    .un-a.is-hero { grid-row: auto; }
    .un-seen section { grid-template-columns: 1fr; gap: 6px; }
    .un-seen ul { columns: 1; }
  }
  @container (max-width: 1240px) { .un-outline { display: none; } }
  @media (max-width: 1100px) { .un { --un-pad: 28px; } }
  /* What the old screen drew under 1600 px: the contents keep their words, without the "In this post" line. */
  @media (max-width: 1600px) { .un-outline h3 { display: none; } }
  /* The app's "reduce motion" (src/styles.css .reduce-motion stopped every animation and transition of the old screen). */
  :host-context([data-motion=reduced]) * { animation: none; transition: none; }
`;
