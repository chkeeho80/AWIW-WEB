// How settings looks. The frame (`frameStyles`): the globe filling the page, SETTINGS at the top left, the item names
// flying with their lights, the legend at the bottom; with an item open the globe softens behind and its page comes in
// from the right. The page (`pageStyles`, every leaf element uses it): one line of light coming down from the item's
// name — the group in small letters with the big light, the title, one sentence, then each part a smaller light on the
// line with its name small above and what is chosen large below. The line takes the colour of the item's group
// (`--group` on the leaf element: amber AWIW itself, blue the AIs, lime where AWIW goes).
// Sizes follow the old globe (src/settings-globe.css until 2026-12-19) rounded to the design values.
import { css } from 'lit';

const PAGE_TOP = css`clamp(36px, 5.7vh, 62px)`;

export const frameStyles = css`
  :host { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-stage); user-select: none; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .globe { transition: filter .9s ease, opacity .9s ease; }
  .moon { pointer-events: none; }
  :host([open]) .globe { filter: blur(7px); opacity: .42; }

  h1 { position: absolute; left: clamp(40px, 5vw, 84px); top: ${PAGE_TOP}; margin: 0; font-size: var(--font-size-14); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-progress); }
  .back {
    position: absolute; left: clamp(40px, 5vw, 84px); top: calc(${PAGE_TOP} + 40px); font-size: var(--font-size-16); color: var(--color-ink-muted); text-decoration: none;
    opacity: 0; pointer-events: none; transition: opacity .4s, color var(--duration-fast);
  }
  .back:hover { color: var(--color-ink); }
  :host([open]) .back { opacity: 1; pointer-events: auto; }

  .names a {
    position: absolute; left: 0; top: 0; white-space: nowrap; padding: 10px 14px 10px 20px; color: inherit; text-decoration: none;
    transform-origin: 0 50%; will-change: transform, opacity; text-shadow: 0 0 14px var(--color-stage), 0 0 6px var(--color-stage);
  }
  .names b { font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.01em; transition: color .25s; }
  .names small { margin-left: 12px; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .names a:hover b { color: var(--color-progress); }
  .names a.cut small { color: var(--color-danger); }
  .names a.unread small { font-style: italic; }

  .foot { position: absolute; left: 0; right: 0; bottom: clamp(24px, 5vh, 54px); text-align: center; transition: opacity .5s; }
  :host([open]) .foot { opacity: 0; pointer-events: none; }
  .foot p { margin: 14px 0 0; font-size: var(--font-size-14); color: var(--color-ink-faint); }
  .legend { display: flex; justify-content: center; flex-wrap: wrap; gap: 6px 38px; font-size: var(--font-size-16); color: var(--color-ink-muted); }
  .legend button { font: inherit; color: inherit; background: none; border: 0; padding: 8px 4px; cursor: pointer; transition: color .25s; }
  .legend button:hover { color: var(--color-ink); }
  .legend i {
    display: inline-block; width: 21px; height: 21px; margin: -6px 4px -6px -6px; border-radius: 50%; vertical-align: middle;
    background: radial-gradient(circle, var(--dot) 0 4px, color-mix(in srgb, var(--dot) 45%, transparent) 5px, transparent 10px);
  }
  .legend [data-group='0'] i { --dot: var(--color-progress); }
  .legend [data-group='1'] i { --dot: var(--color-info); }
  .legend [data-group='2'] i { --dot: var(--color-accent); }
  .legend [data-group='cut'] i { --dot: var(--color-danger); }

  .pane {
    position: absolute; top: 0; right: 0; bottom: 0; width: clamp(560px, 67%, 1260px); max-width: calc(100% - 300px); overflow: hidden;
    opacity: 0; transform: translateX(40px); pointer-events: none; transition: opacity .5s, transform .8s cubic-bezier(.2, .7, .2, 1);
  }
  :host([open]) .pane {
    width: clamp(520px, 52%, 1040px); max-width: calc(100% - 320px); opacity: 1; transform: none; pointer-events: auto; transition-delay: .2s;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--color-stage) 78%, transparent) 22%);
  }
  .in { position: absolute; inset: 0; overflow: auto; scroll-padding-block: 12px; scrollbar-width: none; display: flex; align-items: safe center; padding-left: clamp(40px, 7%, 110px); }
  .in::-webkit-scrollbar { display: none; }
  /* The old page doubled its size on very wide screens on top of the app's own scale; kept so 4K looks the same. */
  @media (min-width: 2600px) { .in { zoom: 1.5; } }
  /* "Less motion": the page and the softened globe are simply there. */
  :host-context([data-motion=reduced]) :is(.globe, .back, .foot, .pane) { transition: none; }
`;

export const pageStyles = css`
  :host { --group: var(--color-progress); --switch-on: var(--color-progress); --facts-label: 190px; width: 100%; max-width: 820px; user-select: text; }
  @media (max-width: 1500px) { :host { --facts-label: 150px; } }
  /* an AI connection's page keeps the page's right margin outside its 820 px (old .sg.is-ai): 72 px wider on a wide screen */
  :host([group='1']) { --group: var(--color-info); max-width: calc(820px + clamp(28px, 4vw, 72px)); }
  :host([group='2']) { --group: var(--color-accent); }
  .page { position: relative; padding: ${PAGE_TOP} clamp(28px, 4vw, 72px) 40px 38px; }
  /* the line of light, and a glint running down it now and then */
  .page::before {
    content: ''; position: absolute; left: 6px; top: calc(${PAGE_TOP} + 9px); bottom: 30px; width: 1px; transform-origin: 50% 0; pointer-events: none;
    background: linear-gradient(color-mix(in srgb, var(--group) 95%, transparent), color-mix(in srgb, var(--group) 30%, transparent) 26%,
      color-mix(in srgb, var(--group) 14%, transparent) 82%, transparent);
  }
  .page::after {
    content: ''; position: absolute; left: 1px; top: calc(${PAGE_TOP} + 6px); width: 11px; height: 11px; border-radius: 50%; opacity: 0; pointer-events: none;
    background: radial-gradient(circle, var(--color-glow-warm) 0 2px, color-mix(in srgb, var(--group) 70%, transparent) 3px, transparent 6px);
    animation: glint 7s cubic-bezier(.5, 0, .6, 1) 1.2s infinite;
  }
  @keyframes glint { 0% { opacity: 0; transform: translateY(0); } 8% { opacity: .95; } 70% { opacity: .5; } 100% { opacity: 0; transform: translateY(min(70vh, 640px)); } }
  :host([arriving]) .page::before { animation: line 1.1s cubic-bezier(.2, .7, .2, 1) both; }
  @keyframes line { from { transform: scaleY(0); } }
  :host([arriving]) .page > * { animation: arrive .7s cubic-bezier(.2, .7, .2, 1) both; }
  :host([arriving]) .page > :nth-child(2) { animation-delay: .06s; } :host([arriving]) .page > :nth-child(3) { animation-delay: .12s; }
  :host([arriving]) .page > :nth-child(4) { animation-delay: .18s; } :host([arriving]) .page > :nth-child(5) { animation-delay: .24s; }
  :host([arriving]) .page > :nth-child(6) { animation-delay: .3s; } :host([arriving]) .page > :nth-child(n+7) { animation-delay: .36s; }
  :host-context([data-motion=reduced]) .page::after { display: none; }
  /* An AI connection's line: it starts a little under the name's light (the old head line began one page margin lower),
     runs down the head, and the parts below have their own fainter line; no glint. */
  :host([group='1']) .page::before, :host([group='1']) .page::after { display: none; }
  .head, .body { position: relative; }
  .head::before, .body::before { content: ''; position: absolute; left: -32px; width: 1px; transform-origin: 50% 0; pointer-events: none; }
  .head::before { top: calc(${PAGE_TOP} + 9px); bottom: 0;
    background: linear-gradient(color-mix(in srgb, var(--group) 95%, transparent), color-mix(in srgb, var(--group) 30%, transparent) 26%,
      color-mix(in srgb, var(--group) 14%, transparent) 82%, transparent); }
  .body::before { top: 0; bottom: 60px;
    background: linear-gradient(color-mix(in srgb, var(--group) 30%, transparent), color-mix(in srgb, var(--group) 14%, transparent) 80%, transparent); }
  :host([arriving]) :is(.head, .body)::before { animation: line 1.1s cubic-bezier(.2, .7, .2, 1) both; }
  @keyframes arrive { from { opacity: 0; transform: translateY(14px); } }

  .group { position: relative; margin: 0 0 12px; font-size: var(--font-size-14); letter-spacing: .14em; color: var(--group); }
  .group::before {
    content: ''; position: absolute; left: -48px; top: 50%; width: 33px; height: 33px; margin-top: -17px; border-radius: 50%;
    background: radial-gradient(circle, var(--color-glow-warm) 0 6px, color-mix(in srgb, var(--group) 30%, transparent) 7px 10px, color-mix(in srgb, var(--group) 25%, transparent) 11px, transparent 16px);
  }
  .group.sub { margin-top: 26px; }
  h2 { margin: 0 0 18px; font-size: var(--font-size-44); font-weight: var(--weight-medium); letter-spacing: -.02em; line-height: 1.1; }
  @media (min-width: 1400px) { h2 { font-size: var(--font-size-display); } }
  .say { margin: 0 0 26px; max-width: 640px; font-size: var(--font-size-20); line-height: 1.7; color: var(--color-ink-muted); }
  @media (max-width: 1500px) { .say { font-size: var(--font-size-18); } }
  .say :where(b) { font-weight: var(--weight-medium); color: var(--color-ink); overflow-wrap: anywhere; }
  .good { color: var(--color-accent); }
  .bad { color: var(--color-danger); }
  .dim { color: var(--color-ink-subtle); }

  /* a part of the setting: a smaller light on the line, its name small above, what is chosen large below */
  .row { position: relative; display: block; padding: 13px 0 15px; margin: 0; }
  .row::before {
    content: ''; position: absolute; left: -36px; top: 18px; width: 9px; height: 9px; border-radius: 50%; background: color-mix(in srgb, var(--group) 85%, transparent);
    transition: transform .35s cubic-bezier(.2, .7, .2, 1), background .35s;
  }
  .row:is(:hover, :focus-within)::before { transform: scale(1.45); background: var(--color-glow-warm); }
  /* a folded part (downloads: where aria2 is, each kind's folder, Model Hub): a ring in the accent, 18px above and below */
  .row.fold { padding: 18px 0; }
  .row.fold::before { top: 25px; background: var(--color-stage); box-shadow: var(--shadow-ring-accent); }
  @media (min-width: 1501px) { .row { padding: 16px 0 18px; } .row::before { top: 21px; } }
  .label { display: block; margin: 0 0 10px; font-size: var(--font-size-14); letter-spacing: .08em; color: var(--color-ink-muted); transition: color .3s; }
  .row:is(:hover, :focus-within) > .label { color: var(--group); }
  .note { display: block; margin-top: 10px; max-width: 600px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-subtle); }
  .state { font-size: var(--font-size-22); font-weight: var(--weight-medium); color: var(--color-progress); }
  .state.ok { color: var(--color-accent); }
  .state.bad { color: var(--color-danger); }
  .warn { margin: 0 0 18px; font-size: var(--font-size-16); color: var(--color-danger); }
  .tell { margin: 0 0 18px; font-size: var(--font-size-16); color: var(--color-accent); }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .line + .line, .line + .note + .line { margin-top: 10px; }

  /* an action: a soft pill; the main one amber, a dangerous one red words */
  .act {
    height: 44px; padding: 0 22px; border-radius: var(--radius-pill); font-size: var(--font-size-16); color: var(--color-ink); white-space: nowrap;
    background: var(--color-line); transition: background var(--duration-fast), transform var(--duration-fast);
  }
  .act:hover:not(:disabled) { background: var(--color-line-strong); }
  .act:active:not(:disabled) { transform: scale(.97); }
  .act.main:not(:disabled) { color: var(--color-on-accent); background: var(--color-progress); }
  .act.danger { color: var(--color-danger); }
  .choices-row { --choices-on: var(--color-progress); --choices-off: var(--color-ink-subtle); }
  ul.tasks { margin: 6px 0 0; padding-left: 18px; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  awiw-question { margin-top: 12px; }

  /* typed values side by side (the fields look as controls.ts draws them) */
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: start; gap: 14px 18px; }
  .line .field { flex: 1 1 260px; }
  .field small { color: var(--color-ink-subtle); }
  .mono { font-family: var(--font-family-mono); font-size: var(--font-size-14); }
  /* a switch row: the name large, a short note under it, the switch (controls.ts) at the far end */
  .toggle { display: flex; align-items: center; gap: 24px; padding: 12px 0; cursor: pointer; }
  .toggle > span:first-child { flex: 1; min-width: 0; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink-muted); transition: color .25s; }
  .toggle:has(input:checked) > span:first-child { color: var(--color-ink); }
  /* a locked switch (the web connection while it is on): dim, not clickable */
  .toggle:has(input:disabled) { opacity: .5; cursor: default; }
  .toggle small { display: block; margin-top: 6px; font-size: var(--font-size-14); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
  /* the connection's state in a word, at the end of its line beside the guide */
  .line.end { justify-content: flex-end; }
  .choices .split { align-self: center; width: 1px; height: 22px; background: var(--color-line-strong); }
  /* a connection's state in words: confirmed green, broken red, otherwise quiet (as the old state words) */
  .headline { font-size: var(--font-size-16); line-height: 1.4; color: var(--color-ink-muted); }
  .headline.ok { color: var(--color-success); }
  .headline.bad { color: var(--color-danger); }
  .count { font-size: var(--font-size-14); color: var(--color-info); }
  .big { margin: 0 0 8px; max-width: 640px; font-size: var(--font-size-18); line-height: 1.6; color: var(--color-ink); }
  @media (max-width: 1500px) { .big { font-size: var(--font-size-16); } }
  a { color: var(--color-info); text-decoration: none; }
  a:hover { text-decoration: underline; }
  a.soft { color: var(--color-ink-muted); }
  .say .dim { font-size: var(--font-size-16); }
  .links { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 10px; font-size: var(--font-size-14); }
  pre.code {
    margin: 0 0 14px; max-height: 330px; overflow: auto; padding: 22px 24px; border-radius: var(--radius-16); background: var(--color-raised-1);
    font: var(--font-size-14) var(--font-family-mono); line-height: 1.75; color: var(--color-ink); white-space: pre; scrollbar-width: thin;
  }
  @media (max-width: 1500px) { pre.code { max-height: 260px; font-size: var(--font-size-13); } }
  /* a numbered part: the number in a small round on the line */
  .row.step::before { content: attr(data-step); left: -44px; top: 13px; width: 24px; height: 24px; display: grid; place-items: center; font-size: var(--font-size-13);
    font-weight: var(--weight-bold); color: var(--color-on-accent); background: color-mix(in srgb, var(--group) 85%, transparent); }
  .row.step:is(:hover, :focus-within)::before { transform: scale(1.12); }
  .row.fold > details > summary { font-size: var(--font-size-18); }
  /* a longer part folded under its name (an AI connection's guide): the name large, a "+" in the group colour that turns to × */
  details.more > summary { display: block; list-style: none; cursor: pointer; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  details.more > summary::-webkit-details-marker { display: none; }
  details.more > summary::after { content: '+'; display: inline-block; margin-left: 12px; color: var(--group); transition: transform .35s cubic-bezier(.2, .7, .2, 1); }
  details.more[open] > summary::after { transform: rotate(45deg); }
  details.more .next { margin: var(--spacing-16) 0; }
  /* the expiry record: its select and, when it is a date, the date beside it */
  .fields.expiry { grid-template-columns: minmax(0, 1fr); gap: 10px; margin-top: 18px; }
  .fields.expiry.two { grid-template-columns: minmax(0, 1fr) minmax(130px, .8fr); }
  .fields.expiry + .note { max-width: none; margin: 30px 0 6px; }
  /* an AI connection's switches stand further apart (old AI page rows) */
  :host([group='1']) .toggle { padding: 18px 0; }
  .line.actions { padding: 18px 0 20px; }
  .line.end { padding-bottom: 10px; }
  .row.fold .note { margin-top: 12px; }
  /* the web connection: its address method's note above the words, an address in a soft field with its copy at the end and
     the service's connectors under it, the settings' name with what they allow and a small save at the far end */
  .note.lead { margin: 0 0 16px; }
  .address { margin-top: 12px; }
  .flow + .address { margin-top: 28px; }
  .address .caption { display: block; margin-bottom: 10px; font-size: var(--font-size-14); letter-spacing: .08em; color: var(--color-ink-muted); }
  .address .line { flex-wrap: nowrap; gap: 12px; }
  code.url { flex: 1 1 260px; min-width: 0; height: 44px; padding: 0 16px; display: flex; align-items: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    border-radius: var(--radius-12); background: var(--color-line); font: var(--font-size-14) var(--font-family-mono); color: var(--color-ink); }
  .connector { display: block; margin-top: 10px; font-size: var(--font-size-14); }
  .oauth-none { margin: 18px 0 0; font-size: var(--font-size-14); }
  .settings-head > .line { align-items: baseline; gap: 6px 14px; margin-bottom: 6px; }
  .settings-head .label { margin: 0; }
  .settings-head .count { margin-left: auto; }
  button.icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: var(--radius-pill); background: var(--color-line); align-self: center; }
  button.icon:hover:not(:disabled) { background: var(--color-line-strong); }
`;
