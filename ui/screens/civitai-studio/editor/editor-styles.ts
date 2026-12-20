// The letter body's text: what the old letter really drew (measured in the app 2026-12-20; old winning rules
// src/studio-civitai-publishing.css:386-400 and src/civitai-studio.css:20-52). Lives in the studio's shadow root with the
// editor (no document rule reaches it).
import { css } from 'lit';

export const editorStyles = css`
  .letter-body { position: relative; display: block; min-height: 360px; padding: 0 0 30px; outline: none; white-space: pre-wrap;
    overflow-wrap: anywhere; word-wrap: break-word; font-variant-ligatures: none; font-family: var(--font-family-ui); font-size: var(--font-size-18);
    line-height: 1.78; color: color-mix(in srgb, var(--color-letter-ink) 86%, transparent); }
  .letter-body[data-empty=true]::before { content: attr(data-placeholder); position: absolute; color: color-mix(in srgb, var(--color-letter-ink) 28%, transparent); pointer-events: none; }
  .letter-body > :first-child { margin-top: 0; }
  /* The old letter kept the last paragraph's, heading's, quote's and rule's space below (their #main rules won); only lists and code lost it. */
  .letter-body > :is(ul, ol, pre):last-child { margin-bottom: 0; }
  .letter-body p { margin: 0 0 16px; }
  .letter-body :is(h1, h2, h3) { margin: 1.6em 0 .45em; color: var(--color-letter-ink); line-height: 1.3; letter-spacing: -.01em; }
  .letter-body h1 { font-size: var(--font-size-letter-h1); font-weight: 700; }
  .letter-body h2 { font-size: var(--font-size-letter-h2); font-weight: 600; }
  .letter-body h3 { font-size: var(--font-size-22); font-weight: 400; }
  .letter-body :is(ul, ol) { margin: 0 0 1em; padding-left: 26px; }
  .letter-body li { position: relative; }
  .letter-body li p { margin: 0; }
  .letter-body li > :is(ul, ol) { margin: .25em 0; }
  .letter-body blockquote { margin: 20px 0; padding: 2px 0 2px 22px; border-left: 2px solid color-mix(in srgb, var(--color-letter-ink) 22%, transparent); color: var(--color-letter-dim); }
  .letter-body blockquote > p:last-child { margin-bottom: 0; }
  .letter-body hr { margin: 28px 0; border: 0; border-top: 1px solid color-mix(in srgb, var(--color-letter-ink) 12%, transparent); }
  .letter-body a { color: var(--color-letter-link); text-decoration: none; cursor: text; }
  .letter-body pre { margin: 1em 0; padding: 14px 18px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--color-letter-ink) 7%, transparent);
    font-family: var(--font-family-letter-code); font-size: var(--font-size-14); line-height: 1.7; white-space: pre-wrap; }
  .letter-body code { padding: 2px 4px; border-radius: var(--radius-4); background: color-mix(in srgb, var(--color-letter-ink) 7%, transparent);
    font-family: var(--font-family-letter-code); font-size: var(--font-size-letter-code); }
  .letter-body pre code { padding: 0; font-size: inherit; }
  .letter-body img { display: block; max-width: 100%; height: auto; border-radius: var(--radius-8); }
  .letter-body .ProseMirror-selectednode { outline: 2px solid var(--color-letter-link); outline-offset: 3px; }
  .letter-body.ProseMirror-hideselection *::selection { background: transparent; }
  .letter-body.ProseMirror-hideselection { caret-color: transparent; }
  .letter-image { position: relative; display: inline-block; max-width: 100%; line-height: 0; vertical-align: middle; }
  .letter-image-frame { position: relative; display: inline-block; max-width: 100%; line-height: 0; vertical-align: middle; }
  .letter-image-missing { line-height: 1.6; padding: 15px; border: 1px dashed color-mix(in srgb, var(--color-letter-ink) 22%, transparent); border-radius: var(--radius-4); color: var(--color-letter-dim); }
  .letter-image-controls { position: absolute; z-index: var(--layer-letter-image-controls); left: 7px; top: 7px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; width: max-content;
    max-width: 230px; padding: 6px 8px; border: 1px solid var(--color-letter-image-line); border-radius: var(--radius-8); background: var(--color-letter-image-ground);
    color: var(--color-letter-ink); font-family: var(--font-family-letter-controls); font-size: var(--font-size-11); line-height: 1.4; white-space: normal; }
  .letter-image-controls label { display: flex; align-items: center; flex: none; gap: 6px; margin: 0; white-space: nowrap; }
  .letter-image-width-input { box-sizing: border-box; flex: 0 0 64px; width: 64px; height: 34px; padding: 4px 5px; border: 1px solid var(--color-letter-image-line);
    border-radius: var(--radius-8); background: var(--color-letter-image-ground); color: inherit; font: inherit; font-family: var(--font-family-ui); font-size: var(--font-size-13); line-height: 1.3; }
  .letter-image-reset { padding: 5px 7px; border: 1px solid var(--color-letter-image-line); border-radius: var(--radius-4); background: var(--color-letter-image-reset); color: var(--color-letter-link); font: inherit; cursor: pointer; }
  .letter-image-size-error { flex-basis: 100%; color: var(--color-danger); }
  .letter-image-size-error:empty { display: none; }
  .letter-image-resize-handle { position: absolute; right: -5px; bottom: -5px; z-index: var(--layer-letter-image-handle); width: 18px; height: 18px; padding: 0;
    border: 2px solid var(--color-letter-image-ground); border-radius: var(--radius-4); background: var(--color-letter-link); cursor: nwse-resize; touch-action: none; }
  :is(.letter-image-controls, .letter-image-resize-handle)[hidden] { display: none; }
`;
