// Civitai › Studio's look, from the old rules as they were drawn (src/studio-civitai-publishing.css:45-80,103-180,404,
// 457-460 with the winning #main overrides of :463-470, src/settings-controls.css:9 for the hint and src/sidebar-island.css:233-234
// for the floating menu; measured on the running old app 2026-12-20). A dark desk; envelopes of kraft paper with the
// postcards or the folded letter peeking out; a sent one turned over with the address and a red DRAFT stamp.
import { css } from 'lit';

export const studioStyles = css`
  :host { display: flex; flex: 1 1 0; min-width: 0; min-height: 0; }
  .sd { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-civitai-page); color: var(--color-ink);
    container-type: size; isolation: isolate; font-size: var(--font-size-14); line-height: 1.5; word-break: keep-all;
    --pad: 56px; --clear: var(--sd-clear, var(--pad)); --ease: cubic-bezier(.2, .8, .2, 1); }
  .sd :where(h1, h2, h3, p) { margin: 0; padding: 0; }
  .sd > section { position: absolute; inset: 0; animation: sd-in .45s var(--ease); }
  @keyframes sd-in { from { opacity: 0; transform: scale(1.025); } }
  @keyframes sd-rise { from { opacity: 0; transform: translateY(18px); } }

  .sd-notice { position: absolute; left: 50%; top: 14px; z-index: var(--layer-studio-notice); max-width: 60%; transform: translateX(-50%); padding: 10px 18px;
    border-radius: var(--radius-12); background: var(--color-studio-notice); font-size: var(--font-size-14); line-height: 1.6; color: var(--color-progress); }
  .sd-eyebrow { display: block; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  .sd h1 { margin-top: 6px; font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.15; }
  .sd-sub { max-width: 760px; margin-top: 8px; font-size: var(--font-size-studio-text); line-height: 1.6; color: var(--color-ink-muted); }

  /* A word button: no box, muted until hovered. */
  .sd-t { display: inline-flex; align-items: center; min-height: 32px; padding: 0; border: 0; background: none; color: var(--color-ink-muted); font: inherit;
    font-size: var(--font-size-14); line-height: inherit; text-decoration: none; cursor: pointer; transition: color .15s; }
  .sd-t:hover:not(:disabled) { color: var(--color-ink); }
  .sd-t:disabled { opacity: .38; cursor: default; }
  .sd-t.sd-link { color: var(--color-accent); }
  .sd-t[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sd :is(.sd-t, .sd-lot):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-8); }

  .sd-tools { position: absolute; right: var(--pad); bottom: 26px; z-index: var(--layer-studio-words); display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 0 26px; max-width: 62%; }
  .sd-hint { position: absolute; left: var(--clear); bottom: 32px; z-index: var(--layer-studio-words); max-width: 36%; font-size: var(--font-size-studio-hint); text-align: center; color: var(--color-ink-muted); }
  .sd-field { box-sizing: border-box; width: 100%; height: 40px; padding: 0 14px; border: 0; border-radius: var(--radius-8); background: color-mix(in srgb, var(--color-ink) 7%, transparent);
    color: var(--color-ink); font: inherit; font-size: var(--font-size-13); outline: 0; transition: background .15s; }
  .sd-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
  .sd-field::placeholder { color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); opacity: 1; }

  /* ── the desk ── */
  .sd-head { position: absolute; left: var(--clear); right: var(--pad); top: 38px; display: flex; align-items: flex-start; justify-content: space-between; gap: 40px; }
  .sd-head > div { max-width: 36%; }
  .sd-find { width: 280px; flex: none; margin-top: 28px; }
  .sd-kinds { position: absolute; left: 50%; top: 44px; z-index: var(--layer-studio-words); display: flex; gap: 34px; transform: translateX(-50%); }
  .sd-kinds .sd-t { font-size: var(--font-size-studio-kind); color: color-mix(in srgb, var(--color-ink) 46%, transparent); }
  .sd-kinds .sd-t[aria-pressed=true] { color: var(--color-ink); }
  .sd-kinds .sd-t small { margin-left: 8px; font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .sd-deskin { position: absolute; left: 0; right: 0; top: 186px; bottom: 78px; padding: 0 var(--pad) 0 var(--clear); overflow: hidden auto;
    scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent; }
  .sd-piles { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 30px 40px; margin-bottom: 40px; }
  .sd-none { font-size: var(--font-size-studio-text); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); }
  .sd-lot { display: block; width: 100%; max-width: 340px; min-width: 0; padding: 0; border: 0; background: none; color: var(--color-ink); font: inherit; line-height: inherit;
    text-align: left; cursor: pointer; animation: sd-rise .55s var(--ease) both; }
  /* The envelope coming back from a bundle travels on its own; only its name and line rise. A browser that moves part of a page
     (element.startViewTransition) leaves out a picture whose box is still see-through, so the rising box would empty the
     travelling envelope and cards; the old whole-page move kept them whole. The box still lifts as it did. */
  .sd-lot[data-moving] { animation-name: sd-lift; }
  .sd-lot[data-moving] > :is(strong, small) { animation: sd-fade .55s var(--ease) both; animation-delay: inherit; }
  @keyframes sd-lift { from { transform: translateY(18px); } }
  @keyframes sd-fade { from { opacity: 0; } }
  .sd-lot .sd-env { margin-top: 46%; transition: transform .4s var(--ease); }
  .sd-lot:hover .sd-env { transform: translateY(-4px); }
  .sd-lot > strong { display: block; margin-top: 18px; font-size: var(--font-size-18); font-weight: var(--weight-medium); line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .15s; }
  .sd-lot:hover > strong { color: var(--color-accent); }
  .sd-lot > small { display: block; margin-top: 4px; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); }
  .sd-lot > small b { font-weight: var(--weight-regular); }
  .sd-lot > small b[data-state=submitted] { color: var(--color-success); }
  .sd-lot > small b:is([data-state=partial], [data-state=uncertain]) { color: var(--color-progress); }

  /* ── the envelope ── */
  .sd-env { position: relative; display: block; aspect-ratio: 100 / 66; }
  .sd-envin { position: absolute; inset: 0; display: block; transition: transform .3s ease-out .3s; }
  .sd-lining { position: absolute; inset: 0; border-radius: var(--radius-envelope); background: var(--kraft-lining); box-shadow: var(--shadow-envelope); }
  .sd-flapup { position: absolute; left: 0; bottom: calc(100% - 1px); width: 100%; height: 60%; overflow: visible; transform-origin: 50% 100%; transition: transform .3s ease-out .3s; }
  .sd-peek { position: absolute; inset: 0; z-index: var(--layer-envelope-1); display: block; }
  .sd-pocket { position: absolute; left: 0; top: 0; z-index: var(--layer-envelope-2); width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .kr-stripe { fill: var(--color-kraft-stripe); }
  .kr-stripe-line { fill: var(--color-kraft-stripe-line); }
  .kr-flap { fill: url(#sd-st); }
  .kr-edge { fill: none; stroke: var(--color-kraft-light); stroke-width: 1.6; }
  .kr-a { stop-color: var(--color-kraft-light); }
  .kr-b { stop-color: var(--color-kraft-mid); }
  .kr-c { stop-color: var(--color-kraft-low); }
  .kr-body { fill: url(#sd-kr); }
  .kr-crease { fill: none; stroke: var(--color-kraft-crease); stroke-width: 1; opacity: .55; }
  .kr-rim { fill: none; stroke: var(--color-kraft-rim); stroke-width: 1.2; }

  /* The postcards peeking out, fanned; they rise a little further when the envelope is pointed at. */
  .sd-pk { position: absolute; top: 15%; width: 36%; aspect-ratio: 3 / 4; object-fit: cover; border: 2px solid var(--color-paper); border-radius: var(--radius-4);
    background: var(--color-postcard-blank); box-shadow: var(--shadow-postcard-peek); transition: transform .5s var(--ease); }
  .sd-pk[data-i="0"] { left: 10%; z-index: var(--layer-envelope-3); transform: translateY(-52%) rotate(-8deg); }
  .sd-pk[data-i="1"] { left: 32%; z-index: var(--layer-envelope-2); transform: translateY(-64%) rotate(1deg); }
  .sd-pk[data-i="2"] { left: 54%; z-index: var(--layer-envelope-1); transform: translateY(-46%) rotate(9deg); }
  .sd-lot:hover .sd-pk[data-i="0"] { transform: translateY(-80%) rotate(-12deg); }
  .sd-lot:hover .sd-pk[data-i="1"] { transform: translateY(-92%) rotate(1.5deg); }
  .sd-lot:hover .sd-pk[data-i="2"] { transform: translateY(-76%) rotate(13deg); }

  /* The folded letter peeking out: its cover, title and first words, or two pen lines for an empty one. */
  .sd-mini { position: relative; display: block; border-radius: var(--radius-4); background: var(--color-paper); color: var(--color-letter-ink); overflow: hidden;
    box-shadow: var(--shadow-letter-peek); font-family: var(--font-family-serif); text-align: left; }
  .sd-mini::after { content: ''; position: absolute; inset: 0; background: var(--fold-letter); pointer-events: none; }
  .sd-mini img { position: absolute; inset: 0 0 auto; width: 100%; height: 28%; object-fit: cover; opacity: .9; }
  .sd-mini img + b { margin-top: 21%; }
  .sd-mini b { display: block; margin: 7% 8% 2%; font-size: var(--font-size-14); line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sd-mini em { display: -webkit-box; margin: 0 8%; font-style: normal; font-size: var(--font-size-10); line-height: 1.55; color: var(--color-paper-faint);
    -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
  .sd-mini i { display: block; height: 4px; margin: 6px 8%; border-radius: var(--radius-4); background: var(--color-paper-line); }
  .sd-mini i:last-child { width: 40%; }
  .sd-peek .sd-mini { position: absolute; left: 19%; top: 15%; width: 62%; aspect-ratio: 100 / 52; transform: translateY(-50%) rotate(-3deg); transition: transform .5s var(--ease); }
  .sd-lot:hover .sd-peek .sd-mini { transform: translateY(-80%) rotate(-5deg); }

  /* A sent envelope, turned to its address side with the stamp. */
  .sd-face { position: absolute; inset: 0; display: block; border-radius: var(--radius-envelope); background: var(--kraft-face); box-shadow: var(--shadow-envelope-face);
    color: var(--color-letter-ink); container-type: inline-size; overflow: hidden; text-align: left; }
  .sd-face > small { display: block; margin: 9% 8% 0; font-size: var(--font-size-envelope-to); color: var(--color-kraft-ink); }
  .sd-face > b { display: -webkit-box; margin: 1.5% 8% 0; font-size: var(--font-size-envelope-title); font-weight: var(--weight-bold); line-height: 1.25; letter-spacing: -.01em;
    -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .sd-face > span { display: block; margin: 2.5% 34% 0 8%; font-size: var(--font-size-envelope-tags); font-weight: var(--weight-medium); line-height: 1.5; max-height: 3em; overflow: hidden; }
  .sd-mark { position: absolute; right: 6%; bottom: 9%; width: 27%; transform: rotate(-13deg); opacity: .88; pointer-events: none; }
  .sd-mark g { fill: none; stroke: var(--color-stamp); }
  .sd-mark text { fill: var(--color-stamp); }

  /* ── a post: postcards on the table, the envelope beside them; a postcard has no paper edge or shadow — the old :463 rule took them off (measured) (old :181-204, :79-99, :104-106, :138-147, the #main field rules :484-498) ── */
  .sd-post { --ew: clamp(350px, 31cqw, 540px); }
  .sd-back { position: absolute; left: var(--pad); top: 12px; z-index: var(--layer-studio-words); }
  .sd-adds { position: absolute; left: var(--pad); top: 52px; z-index: var(--layer-studio-words); display: flex; align-items: baseline; gap: 22px; }
  .sd-warn { font-size: var(--font-size-14); line-height: 1.6; color: var(--color-progress); }
  .sd-posterr { position: absolute; left: var(--pad); top: 88px; right: calc(var(--pad) + var(--ew) + 60px); z-index: var(--layer-studio-words); }
  .sd-table { position: absolute; left: var(--pad); top: 104px; bottom: 78px; right: calc(var(--pad) + var(--ew) + 64px); display: flex; overflow: hidden auto; scrollbar-width: none; }
  .sd-cards { display: flex; flex-wrap: wrap; align-content: center; align-items: center; justify-content: center; gap: 20px; box-sizing: border-box; width: 100%; margin: auto 0; padding: 5px; }
  .sd-card { position: relative; flex: none; display: block; box-sizing: border-box; height: var(--h, 220px); padding: 0; border: 0; border-radius: var(--radius-envelope);
    overflow: hidden; background: var(--color-postcard-blank); color: var(--color-ink); font: inherit; cursor: pointer;
    rotate: calc((mod(var(--n, 0) * 37, 5) - 2) * .6deg); transition: transform .3s var(--ease), rotate .3s var(--ease), opacity .3s; }
  .sd-card > img { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; user-select: none; }
  .sd-card em { position: absolute; left: 9px; bottom: 7px; font-style: normal; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink); text-shadow: var(--shadow-postcard-words); white-space: nowrap; }
  .sd-card[data-ready]:not([data-ready=ready]) em { color: var(--color-progress); }
  .sd-table .sd-card:hover { transform: translateY(-6px) scale(1.015); rotate: 0deg; }
  .sd-card:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 4px; }
  .sd-blank { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; height: min(360px, 46cqh); aspect-ratio: 3 / 4; margin: 0 auto;
    background: var(--color-paper); color: var(--color-letter-ink); rotate: -2deg; text-align: center; }
  .sd-blank b { font-family: var(--font-family-serif); font-size: var(--font-size-22); font-weight: var(--weight-bold); }
  .sd-blank span { max-width: 70%; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-paper-faint); }
  .sd-vid { position: absolute; top: 8px; right: 8px; display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px 3px 7px; border-radius: var(--radius-pill);
    background: var(--color-studio-video-mark); backdrop-filter: blur(6px); color: var(--color-ink); font-style: normal; font-size: var(--font-size-studio-hint); font-variant-numeric: tabular-nums; letter-spacing: .02em; pointer-events: none; }
  .sd-vid b { font-size: var(--font-size-10); font-weight: var(--weight-regular); opacity: .9; }
  .sd-gone { display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 6px; width: 100%; height: 100%; min-height: 60px; padding: 8px; box-sizing: border-box;
    color: var(--color-ink-muted); font-size: var(--font-size-studio-hint); line-height: 1.5; text-align: center; }
  .sd-gone > .icon { width: 20px; height: 20px; opacity: .5; filter: invert(1); } /* the dark theme draws the black icon file white (measured on the old screen) */

  .sd-side { position: absolute; right: var(--pad); top: 44px; bottom: 78px; width: var(--ew); display: flex; overflow: hidden auto; scrollbar-width: none; }
  .sd-sidein { width: 100%; margin: auto 0; padding-bottom: 6px; }
  .sd-cap { margin-bottom: 12px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .sd-side .sd-env { aspect-ratio: auto; }
  .sd-side .sd-face { position: relative; inset: auto; box-sizing: border-box; min-height: calc(var(--ew) * .66); padding: 26px 30px 28px; container-type: normal; overflow: visible; }
  .sd-side .sd-face > small { margin: 0 0 4px; font-size: var(--font-size-12); line-height: 1.5; }
  .sd-side .sd-mark { right: 22px; bottom: 18px; width: 110px; }
  /* On the paper the fields are ink on kraft: no box until hovered (old .sd-onpaper colours, :104). */
  .sd-onpaper .sd-field { background: color-mix(in srgb, var(--color-letter-ink) 7%, transparent); color: var(--color-letter-ink); }
  .sd-onpaper .sd-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-letter-ink) 13%, transparent); }
  .sd-onpaper .sd-field::placeholder { color: color-mix(in srgb, var(--color-letter-ink) 42%, transparent); }
  .sd-onpaper .sd-field:disabled { opacity: 1; color: var(--color-letter-ink); -webkit-text-fill-color: var(--color-letter-ink); }
  .sd-onpaper .sd-etitle { display: block; height: 50px; margin: 0 0 0 -10px; width: calc(100% + 20px); padding: 0 10px; background: none; font-size: var(--font-size-28);
    font-weight: var(--weight-bold); letter-spacing: -.01em; }
  .sd-onpaper .sd-ewords { margin: 10px 0 0 -10px; width: calc(100% + 20px); height: auto; field-sizing: content; min-height: 40px; max-height: 150px; padding: 8px 10px;
    background: none; font-size: var(--font-size-studio-text); line-height: 1.6; resize: none; }
  .sd-onpaper :is(.sd-etitle, .sd-ewords):is(:hover, :focus) { background: color-mix(in srgb, var(--color-letter-ink) 7%, transparent); }
  .sd-tags h3 { margin: 10px 0 4px; font-size: var(--font-size-13); font-weight: var(--weight-regular); line-height: 1.5; color: var(--color-kraft-ink); }
  .sd-tags h3 small { margin-left: 6px; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-paper-faint) 75%, transparent); }
  .sd-tagwords { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; font-size: var(--font-size-16); font-weight: var(--weight-medium); line-height: 1.5; }
  .sd-tagwords > span { display: inline-flex; align-items: center; gap: 4px; }
  .sd-tagwords > span button { width: 18px; height: 22px; padding: 0; border: 0; background: none; color: var(--color-paper-faint); font: inherit; font-size: var(--font-size-16);
    font-weight: var(--weight-regular); line-height: 1; opacity: 0; cursor: pointer; transition: opacity .15s, color .15s; }
  .sd-tagwords > span:hover button, .sd-tagwords > span button:focus-visible { opacity: 1; }
  .sd-tagwords > span button:hover { color: var(--color-danger); }
  .sd-tagadd.sd-field { width: 190px; height: 34px; font-weight: var(--weight-regular); }
  .sd-eline { display: flex; align-items: center; gap: 12px; margin-top: 10px; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-kraft-ink); }
  .sd-eline .sd-field { flex: 1; min-width: 0; height: 34px; }

  .sd-send { margin-top: 22px; }
  .sd-pill { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 46px; padding: 8px 22px; border: 0; border-radius: var(--radius-pill); background: var(--color-accent);
    color: var(--color-on-accent); font: inherit; font-size: var(--font-size-studio-text); font-weight: var(--weight-medium); line-height: 1.3; text-align: center; cursor: pointer; transition: background .15s, transform .15s; }
  .sd-pill:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 86%, var(--color-ink)); }
  .sd-pill:active:not(:disabled) { transform: scale(.985); }
  .sd-pill:disabled { opacity: .38; cursor: default; }
  .sd-lights { display: flex; flex-wrap: wrap; gap: 6px 22px; margin-top: 14px; font-size: var(--font-size-14); line-height: 1.5; }
  .sd-lights span { display: inline-flex; align-items: center; gap: 8px; color: color-mix(in srgb, var(--color-ink) 64%, transparent); }
  .sd-lights i { width: 8px; height: 8px; border-radius: var(--radius-pill); border: 1.5px solid var(--color-progress); box-sizing: border-box; }
  .sd-lights span[data-ok=true] { color: var(--color-ink); }
  .sd-lights span[data-ok=true] i { background: var(--color-success); border: 0; }
  .sd-small { margin-top: 10px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .sd-label { display: block; margin-top: 22px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .sd-label > .sd-field { margin-top: 8px; }
  .sd-state { font-size: var(--font-size-13); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sd-state[data-save-state=saved] { color: var(--color-accent); }
  .sd-state:is([data-save-state=saving], [data-save-state=pending]) { color: var(--color-progress); }
  .sd-state[data-save-state=error] { color: var(--color-progress); }
  .sd-t.sd-danger:hover:not(:disabled) { color: var(--color-danger); }

  /* ── the back of one postcard (old :207-276, the #main rules :463-491 that won; ink on paper from :104) ── */
  .sd-one h3 { margin: 26px 0 8px; font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-paper-faint); }
  .sd-one h3 small { margin-left: 6px; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-paper-faint) 75%, transparent); }
  .sd-backcard { position: absolute; left: 50%; top: 56px; bottom: 150px; width: min(1180px, calc(100% - 2 * var(--pad))); transform: translateX(-50%); display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); border-radius: var(--radius-envelope); background: var(--color-paper); color: var(--color-letter-ink); box-shadow: var(--shadow-backcard); overflow: hidden; }
  .sd-backcard .sd-label { color: var(--color-paper-faint); }
  .sd-backcard .sd-warn { color: var(--color-paper-warn); }
  .sd-backcard .sd-small { color: var(--color-paper-faint); }
  .sd-bl { min-height: 0; padding: 30px 30px 24px 40px; border-right: 1px solid var(--color-paper-rule); overflow: hidden auto; scrollbar-width: none; }
  .sd-bl .sd-label { margin-top: 14px; }
  .sd-bl .sd-label:first-child { margin-top: 0; }
  .sd-area { height: auto; padding: 10px 14px; line-height: 1.6; resize: vertical; }
  /* The old serif 17 px prompt and its 110 px floor lost to the #main field rule (measured: 13 px sans, one line high). */
  .sd-prompts textarea { field-sizing: content; max-height: 240px; }
  .sd-prompts .sd-pr { line-height: 1.7; }
  .sd-params { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
  .sd-params label { font-size: var(--font-size-12); color: var(--color-paper-faint); }
  .sd-params .sd-field { margin-top: 6px; padding: 0 10px; }
  .sd-out dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 22px; margin: 0; font-size: var(--font-size-14); line-height: 1.6; }
  .sd-out dt { color: var(--color-paper-faint); }
  .sd-out dd { margin: 0; color: var(--color-letter-dim); overflow-wrap: anywhere; }
  .sd-raw { margin-top: 14px; }
  .sd-raw textarea { margin-top: 6px; }
  :is(.sd-ids, .sd-raw) > summary { display: inline-flex; align-items: center; min-height: 30px; font-size: var(--font-size-13); color: var(--color-paper-faint); list-style: none; cursor: pointer; }
  :is(.sd-ids, .sd-raw) > summary::-webkit-details-marker { display: none; }
  :is(.sd-ids, .sd-raw) > summary:hover { color: var(--color-letter-ink); }
  .sd-br { display: flex; flex-direction: column; min-height: 0; padding: 30px 40px 22px 30px; }
  .sd-resources { flex: 1 1 auto; min-height: 0; padding-bottom: 18px; overflow: hidden auto; scrollbar-width: none; mask-image: var(--mask-stamps); }
  .sd-resources > h3 { margin-top: 0; }
  .sd-stamps { display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: 18px 14px; align-items: start; padding: 6px 6px 0 2px; }
  .sd-stamp { position: relative; min-width: 0; }
  .sd[data-thunk] .sd-stamp { animation: sd-thunk .35s cubic-bezier(.3, 1.5, .5, 1) backwards; animation-delay: calc(.3s + min(var(--i), 5) * .06s); }
  @keyframes sd-thunk { from { opacity: 0; transform: scale(1.5) rotate(8deg); } }
  .sd-perf { display: block; padding: 7px; background: radial-gradient(circle, transparent 3px, var(--color-stamp-paper) 3.6px) -5px -5px / 10px 10px; box-shadow: var(--shadow-stamp);
    rotate: -1.5deg; transition: opacity .2s, filter .2s; }
  .sd-stamp:nth-child(even) .sd-perf { rotate: 1.5deg; }
  .sd-thumb { display: block; width: 100%; aspect-ratio: 4 / 5; background: var(--color-stamp-blank); overflow: hidden; }
  .sd-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sd-stamp[data-on=false] .sd-perf { opacity: .45; filter: grayscale(1); }
  .sd-resname { display: block; min-width: 0; margin-top: 9px; }
  .sd-resname strong { display: -webkit-box; font-size: var(--font-size-13); font-weight: var(--weight-medium); line-height: 1.3; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .sd-resname small { display: block; font-size: var(--font-size-studio-hint); color: var(--color-paper-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sd-str { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: var(--font-size-12); color: var(--color-paper-faint); }
  .sd-onpaper .sd-num.sd-field { flex: 1; min-width: 0; height: 30px; padding: 0 8px; }
  .sd-sendit { display: flex; align-items: center; gap: 7px; margin-top: 6px; font-size: var(--font-size-12); color: var(--color-paper-faint); cursor: pointer; white-space: nowrap; }
  .sd-sendit input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
  .sd-sendit i { flex: none; box-sizing: border-box; width: 8px; height: 8px; border-radius: var(--radius-pill); border: 1.5px solid color-mix(in srgb, var(--color-letter-ink) 40%, transparent); transition: background .15s, border-color .15s; }
  .sd-sendit input:checked ~ i { background: var(--color-paper-ok); border-color: var(--color-paper-ok); }
  .sd-sendit input:checked ~ span, .sd-sendit:hover span { color: var(--color-letter-ink); }
  .sd-sendit input:not(:checked) ~ span:nth-of-type(1), .sd-sendit input:checked ~ span:last-child { display: none; }
  .sd-sendit input:focus-visible ~ i { outline: 2px solid var(--color-accent); outline-offset: 3px; }
  .sd-t.sd-x { position: absolute; right: -7px; top: -9px; z-index: var(--layer-envelope-2); justify-content: center; width: 22px; height: 22px; min-height: 0; border-radius: var(--radius-pill);
    background: var(--color-letter-ink); color: var(--color-ink); font-size: var(--font-size-14); line-height: 1; opacity: 0; transition: opacity .15s; }
  .sd-stamp:is(:hover, :focus-within) .sd-x { opacity: 1; }
  .sd-ids > summary { min-height: 22px; font-size: var(--font-size-12); opacity: 0; transition: opacity .15s; }
  .sd-stamp:is(:hover, :focus-within) .sd-ids > summary, .sd-ids[open] > summary { opacity: 1; }
  .sd-stamp:has(.sd-ids[open]) { grid-column: 1 / -1; display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 0 16px; }
  .sd-stamp:has(.sd-ids[open]) > .sd-perf { grid-row: 1 / span 4; }
  .sd-stamp:has(.sd-ids[open]) > .sd-resname { margin-top: 0; }
  .sd-ids > div { display: flex; flex-wrap: wrap; gap: 8px 12px; margin: 4px 0; }
  .sd-ids label { flex: 1 1 110px; font-size: var(--font-size-12); color: var(--color-paper-faint); }
  .sd-ids label .sd-field { margin-top: 4px; width: 100%; }
  .sd-spot { display: flex; align-items: center; justify-content: center; aspect-ratio: 112 / 154; padding: 8px; border: 0; border-radius: var(--radius-4); background: var(--spot-stamp); color: var(--color-letter-dim);
    font: inherit; font-size: var(--font-size-13); line-height: 1.5; text-align: center; cursor: pointer; transition: background .2s, color .2s; }
  .sd-spot:hover:not(:disabled) { background: var(--spot-stamp-hover); color: var(--color-letter-ink); }
  .sd-spot:disabled { opacity: .4; cursor: default; }
  .sd-nostamp { margin-top: 12px; }
  .sd-words { display: flex; flex-wrap: wrap; align-items: center; gap: 0 22px; }
  .sd-resources .sd-words { margin-top: 8px; }
  .sd-backcard .sd-t { color: var(--color-paper-faint); }
  .sd-backcard .sd-t:hover:not(:disabled) { color: var(--color-letter-ink); }
  .sd-backcard .sd-t.sd-link { color: var(--color-letter-link); }
  .sd-brfoot { flex: none; display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-top: 14px; border-top: 1px solid var(--color-paper-soft-rule); }
  .sd-line { flex: 1; min-width: 0; font-size: var(--font-size-14); line-height: 1.7; color: var(--color-letter-dim); }
  .sd-line b { color: var(--color-letter-ink); }
  .sd-line .sd-t { margin-left: 8px; }
  .sd-line small { font-size: var(--font-size-12); color: var(--color-paper-faint); }
  .sd-front { flex: none; display: flex; align-items: flex-end; gap: 10px; max-width: 46%; padding: 0; border: 0; background: none; color: var(--color-paper-faint); font: inherit; font-size: var(--font-size-12);
    line-height: 1.5; text-align: right; cursor: zoom-in; position: relative; }
  .sd-front span { min-width: 0; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sd-front img { flex: none; height: 76px; border-radius: var(--radius-4); box-shadow: var(--shadow-front); transition: transform .25s var(--ease); }
  .sd-front:hover img { transform: scale(1.06) rotate(-2deg); }
  .sd-front .sd-vid, .sd-film .sd-vid { top: 4px; right: 4px; padding: 1px 5px; font-size: var(--font-size-10); }
  .sd-film { position: absolute; left: var(--pad); right: 46%; bottom: 62px; height: 82px; z-index: var(--layer-studio-words); display: flex; align-items: flex-end; gap: 10px; overflow: auto hidden; scrollbar-width: none; }
  .sd-film .sd-card { height: 70px; rotate: 0deg; opacity: .7; }
  .sd-film .sd-card:hover { opacity: 1; transform: translateY(-6px); }
  .sd-imgacts { position: absolute; right: var(--pad); bottom: 86px; z-index: var(--layer-studio-words); justify-content: flex-end; }
  .sd-one .sd-hint { text-align: left; }

  /* ── a question: a small card in the middle of the page beside the side menu (old :520-549, CHG-281) ── */
  .sd-ask-veil { position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden;
    background: none; color: var(--color-ink); outline: 0; }
  /* The same veil as the app's own window (ui/parts/dialog): the floating Reminique orb fades under it as it does there. */
  .sd-ask-veil::backdrop { background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); animation: sd-veil .32s ease; }
  @keyframes sd-veil { from { opacity: 0; } }
  .sd-ask { position: absolute; left: calc(50% + 28px); top: 50%; box-sizing: border-box; width: min(468px, calc(100% - 120px)); padding: 30px 30px 24px; transform: translate(-50%, -50%);
    border: 1px solid color-mix(in srgb, var(--color-ink) 8%, transparent); border-radius: var(--radius-24); background: linear-gradient(180deg, var(--color-raised-2), var(--color-raised-1));
    box-shadow: var(--shadow-ask); animation: sd-ask-in .38s cubic-bezier(.2, .9, .25, 1); }
  @keyframes sd-ask-in { from { opacity: 0; transform: translate(-50%, calc(-50% + 14px)) scale(.97); } }
  .sd-ask h2 { margin: 0 0 10px; font-size: var(--font-size-22); font-weight: var(--weight-bold); line-height: 1.15; letter-spacing: -.02em; }
  .sd-ask p { margin: 0 0 4px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
  .sd-ask-fan { position: relative; height: 96px; margin: -2px 0 22px; }
  .sd-ask-fan span { position: absolute; left: calc(var(--i) * 34px); top: 0; height: 92px; aspect-ratio: 4 / 3; box-sizing: border-box; border: 3px solid var(--color-paper); border-radius: var(--radius-envelope); overflow: hidden;
    background: var(--color-postcard-blank); box-shadow: var(--shadow-postcard-peek); transform-origin: 50% 100%; rotate: calc((var(--i) - (var(--n) - 1) / 2) * 6deg);
    animation: sd-ask-card .55s cubic-bezier(.2, .9, .25, 1) backwards; animation-delay: calc(var(--i) * 60ms + 80ms); transition: filter .35s ease, opacity .35s ease; }
  .sd-ask-fan img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sd-ask-fan b { position: absolute; right: 5px; top: 4px; padding: 1px 6px; border-radius: var(--radius-pill); background: var(--color-studio-video-mark); color: var(--color-ink); font-size: var(--font-size-10); font-weight: var(--weight-regular); }
  @keyframes sd-ask-card { from { opacity: 0; rotate: 0deg; translate: 0 10px; } }
  .sd-ask.is-danger:has(.sd-ask-yes:hover) .sd-ask-fan span { filter: grayscale(.7) brightness(.7); opacity: .75; }
  .sd-ask-facts { display: grid; gap: 10px; margin: 16px 0 0; padding: 14px 0 0; border-top: 1px solid color-mix(in srgb, var(--color-ink) 7%, transparent); }
  .sd-ask-facts div { display: grid; grid-template-columns: 104px 1fr; gap: 12px; align-items: baseline; }
  .sd-ask-facts dt { font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .sd-ask-facts dd { margin: 0; font-size: var(--font-size-14); line-height: 1.5; color: var(--color-ink); overflow-wrap: anywhere; }
  .sd-ask.is-danger .sd-ask-facts div:first-child dt { color: var(--color-danger); }
  .sd-ask-bar { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 26px; }
  .sd-ask-bar button { height: 42px; padding: 0 20px; border: 0; border-radius: var(--radius-pill); font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-medium); cursor: pointer;
    transition: background .18s ease, color .18s ease, transform .12s ease; }
  .sd-ask-bar button:active { transform: scale(.97); }
  .sd-ask-bar button:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 3px; }
  .sd-ask-no { background: transparent; color: var(--color-ink-muted); }
  .sd-ask-no:hover { background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); }
  .sd-ask-yes { background: var(--color-accent); color: var(--color-on-accent); }
  .sd-ask-yes:hover { filter: brightness(1.08); }
  .sd-ask.is-danger .sd-ask-yes { background: var(--color-studio-remove); color: var(--color-ink); }
  .sd-ask.is-danger .sd-ask-yes:hover { background: color-mix(in srgb, var(--color-studio-remove) 88%, var(--color-ink)); filter: none; }

  /* Moving between the desk and a bundle (element view transition; old :377-383): the envelope and the postcards travel in
     .75 s, the rest cross-fades in .4 s, an envelope whose side changes turns over around its upright axis (marked on .sd: a class
     set on the envelope is not matched from a shadow root's styles in Edge 159, measured 2026-12-20). */
  .sd::view-transition-group(*) { animation-duration: .75s; animation-timing-function: cubic-bezier(.2, .85, .2, 1); }
  .sd::view-transition-old(root), .sd::view-transition-new(root) { animation-duration: .4s; }
  .sd[data-turn]::view-transition-old(sd-env), .sd[data-turn]::view-transition-new(sd-env) { height: 100%; object-fit: fill; animation-duration: .75s; animation-timing-function: linear;
    animation-fill-mode: both; mix-blend-mode: normal; }
  .sd[data-turn]::view-transition-old(sd-env) { animation-name: sd-flip-out; }
  .sd[data-turn]::view-transition-new(sd-env) { animation-name: sd-flip-in; }
  /* A postcard that changes face (front ↔ back) turns over the same way; at most two at once (the one put down, the one taken up). */
  .sd[data-flip]::view-transition-old(sd-f0), .sd[data-flip]::view-transition-new(sd-f0), .sd[data-flip]::view-transition-old(sd-f1), .sd[data-flip]::view-transition-new(sd-f1) {
    height: 100%; object-fit: fill; animation-duration: .75s; animation-timing-function: linear; animation-fill-mode: both; mix-blend-mode: normal; }
  .sd[data-flip]::view-transition-old(sd-f0), .sd[data-flip]::view-transition-old(sd-f1) { animation-name: sd-flip-out; }
  .sd[data-flip]::view-transition-new(sd-f0), .sd[data-flip]::view-transition-new(sd-f1) { animation-name: sd-flip-in; }
  @keyframes sd-flip-out { 0% { transform: perspective(1800px) rotateY(0); opacity: 1; } 45% { transform: perspective(1800px) rotateY(90deg); opacity: 1; }
    46%, 100% { transform: perspective(1800px) rotateY(90deg); opacity: 0; } }
  @keyframes sd-flip-in { 0%, 45% { transform: perspective(1800px) rotateY(-90deg); opacity: 0; } 46% { transform: perspective(1800px) rotateY(-90deg); opacity: 1; }
    100% { transform: perspective(1800px) rotateY(0); opacity: 1; } }

  @container (max-width: 1500px) { .sd-head > div { max-width: 30%; } .sd-params { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @container (max-width: 1240px) { .sd h1 { font-size: var(--font-size-36); } .sd-deskin { top: 170px; } .sd-tools { gap: 0 18px; } .sd-hint { display: none; } .sd-onpaper .sd-etitle { height: 42px; font-size: var(--font-size-22); }
    .sd-backcard { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); } .sd-bl { padding-left: 28px; } .sd-br { padding-right: 28px; } .sd-film { right: 52%; } }
  @container (max-width: 1000px) { .sd-kinds { left: var(--pad); top: auto; bottom: calc(100% - 196px); transform: none; } .sd-sub { display: none; } .sd-head > div { max-width: none; } }
  @container (max-height: 800px) { .sd-deskin { top: 156px; bottom: 66px; } .sd-head { top: 26px; } .sd-sub { font-size: var(--font-size-14); } .sd-tools { bottom: 16px; } .sd-hint { bottom: 22px; } .sd-table { top: 92px; bottom: 62px; } .sd-side { top: 30px; bottom: 62px; } .sd-adds { top: 46px; }
    .sd-backcard { top: 46px; bottom: 128px; } .sd-film { bottom: 50px; height: 70px; } .sd-imgacts { bottom: 66px; }
    .sd-send .sd-small, .sd-cap { display: none; } .sd-side .sd-face { padding: 18px 24px 20px; } .sd-side .sd-tags h3 { margin-top: 8px; } }
  @container (max-width: 1000px) { .sd-deskin { top: 210px; } }

  :host-context([data-motion=reduced]) *, :host-context([data-motion=reduced]) *::before, :host-context([data-motion=reduced]) *::after { animation: none; transition: none; }
`;
