import {iconStyle} from '../../parts/library/icon.ts';
import {css} from 'lit';
export const styles = css`
  ${iconStyle}
  .library-canvas{ --ink:var(--color-library-title); --dim:var(--color-cinema-1); --faint:var(--color-cinema-2); --lime:var(--color-accent); --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; overflow:hidden; background:var(--color-cinema-4); color:var(--ink); font-size:var(--font-size-cinema-scaled-1); line-height:1.45; -webkit-font-smoothing:antialiased; user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }

  a{ color:inherit; text-decoration:none; }

  .library-canvas b{ font-weight:600; color:var(--ink); }
  .library-canvas i{ font-style:normal; }
  .lc-grow{ flex:1; }
  .lc-glow{ position:absolute; inset:-12%; background-size:cover; background-position:center; filter:blur(calc(90px*var(--k))) saturate(1.25); opacity:.34; }
  .lc-veil{ position:absolute; inset:0; background:radial-gradient(ellipse at 50% 46%,var(--color-cinema-5) 0%,var(--color-cinema-6) 62%,var(--color-cinema-4) 100%); }

  :host{ display:block; position:relative; height:100%; min-height:0; line-height:1.5; }
  .lc-crumb{ position:absolute; left:0; top:calc(44px - 30px * var(--k)); }
  .lc-top{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); top:calc(30px*var(--k)); display:flex; align-items:center; gap:calc(26px*var(--k)); z-index:var(--layer-letter-gutter); }
  .lc-word{ display:inline-flex; align-items:center; gap:.4em; font-size:var(--font-size-cinema-scaled-2); color:var(--dim); padding:calc(8px*var(--k)) 0; white-space:nowrap; }
  .lc-word:hover{ color:var(--ink); }
  .lc-word b{ margin-left:.2em; }
  .lc-go{ display:inline-flex; align-items:center; gap:calc(8px*var(--k)); height:calc(40px*var(--k)); padding:0 calc(18px*var(--k)); border-radius:var(--radius-library-scaled-20); background:var(--lime); color:var(--color-cinema-7); font-weight:650; font-size:var(--font-size-cinema-scaled-2); white-space:nowrap; }
  .lc-go:hover{ filter:brightness(1.08); }

  .lc-roll{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); top:calc(98px*var(--k)); width:calc(430px*var(--k)); z-index:var(--layer-4); }
  .lc-near{ display:block; max-width:100%; text-align:left; font-size:var(--font-size-cinema-scaled-1); color:var(--faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; padding:calc(5px*var(--k)) 0; }
  .lc-near:hover{ color:var(--dim); }
  .lc-near:empty{ display:none; }
  .lc-roll h1{ margin:calc(10px*var(--k)) 0 calc(12px*var(--k)); font-size:var(--font-size-cinema-scaled-4); line-height:1.16; font-weight:680; letter-spacing:-.02em; text-wrap:balance; word-break:keep-all; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
  .lc-facts{ margin:0 0 calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }
  .lc-facts i{ margin:0 .55em; color:var(--faint); }

  @keyframes lc-rise{from{ opacity:0; transform:translateY(calc(18px*var(--k))); }}

  .lc-cut{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); bottom:calc(206px*var(--k)); width:calc(420px*var(--k)); z-index:var(--layer-4); }
  .lc-cut-num{ font-size:var(--font-size-library-scaled-112); line-height:.9; font-weight:700; letter-spacing:-.05em; color:transparent; -webkit-text-stroke:1.5px var(--color-cinema-8); font-variant-numeric:tabular-nums; }
  .lc-cut-name{ margin-top:calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-6); font-weight:620; letter-spacing:-.01em; word-break:keep-all; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .lc-cut-of{ margin-top:calc(6px*var(--k)); font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }

  @keyframes lc-tick{from{ opacity:0; transform:translateX(calc(-14px*var(--k))); }}

  .lc-film{ position:absolute; left:50%; top:47%; transform:translate(-50%,-50%); border-radius:var(--font-size-cinema-scaled-2); overflow:hidden; background:var(--color-search-video); box-shadow:var(--shadow-cinema-scaled-7); cursor:pointer; z-index:var(--layer-curate-count); }
  .lc-film video,.lc-film img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
  .lc-fade{ opacity:0; }
  .lc-fade.is-on{ opacity:1; }
  .lc-tag{ position:absolute; left:calc(14px*var(--k)); top:calc(12px*var(--k)); max-width:calc(100% - 70px*var(--k)); font-size:var(--font-size-cinema-scaled-8); letter-spacing:.05em; color:var(--color-cinema-10); background:var(--color-cinema-11); backdrop-filter:blur(8px); padding:calc(4px*var(--k)) calc(10px*var(--k)); border-radius:var(--radius-cinema-scaled-9); z-index:var(--layer-curate-veil); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lc-sound{ position:absolute; right:calc(12px*var(--k)); top:calc(10px*var(--k)); width:calc(34px*var(--k)); height:calc(34px*var(--k)); border-radius:var(--radius-50pct); background:var(--color-cinema-11); backdrop-filter:blur(8px); display:grid; place-items:center; font-size:var(--font-size-cinema-scaled-10); z-index:var(--layer-curate-veil); opacity:0; }
  .lc-film:hover .lc-sound,.lc-sound[aria-pressed=true],.lc-sound:focus-visible{ opacity:1; }
  .lc-big{ position:absolute; inset:0; display:grid; place-items:center; z-index:var(--layer-envelope-1); opacity:0; background:var(--color-cinema-12); pointer-events:none; }
  .lc-film.is-paused .lc-big{ opacity:1; }
  .lc-big i{ width:calc(74px*var(--k)); height:calc(74px*var(--k)); border-radius:var(--radius-50pct); background:var(--color-wave-14); backdrop-filter:blur(10px); display:grid; place-items:center; font-size:var(--font-size-library-scaled-30); }

  .lc-wires{ position:absolute; inset:0; width:100%; height:100%; z-index:var(--layer-curate-veil); pointer-events:none; }
  .lc-wires path{ fill:none; stroke:var(--color-cinema-2); stroke-width:1.4; stroke-dasharray:var(--len); stroke-dashoffset:var(--len); }
  .lc-wires circle{ fill:var(--lime); opacity:0; }
  @keyframes lc-draw{to{ stroke-dashoffset:0; }}
  @keyframes lc-dot{to{ opacity:.95; }}
  .lc-made{ position:absolute; right:calc(52px*var(--k)); top:47%; transform:translateY(-50%); width:calc(310px*var(--k)); display:flex; flex-direction:column; gap:calc(20px*var(--k)); z-index:var(--layer-4); }
  .lc-made-head{ font-size:var(--font-size-cinema-scaled-12); letter-spacing:.08em; text-transform:uppercase; color:var(--dim); }
  .lc-made-none{ font-size:var(--font-size-cinema-scaled-2); color:var(--faint); }
  .lc-ing{ display:flex; align-items:center; gap:calc(16px*var(--k)); text-align:left; }
  @keyframes lc-slide{from{ opacity:0; transform:translateX(calc(26px*var(--k))); }}
  .lc-ing-pic{ flex:none; width:calc(104px*var(--k)); height:calc(78px*var(--k)); border-radius:var(--radius-cinema-scaled-13); overflow:hidden; background:var(--color-cinema-13); box-shadow:var(--shadow-cinema-scaled-14); }
  .lc-ing.is-person .lc-ing-pic{ width:calc(78px*var(--k)); border-radius:var(--radius-50pct); margin:0 calc(13px*var(--k)); }
  .lc-ing-pic img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-ing.is-person .lc-ing-pic img{ object-position:50% 18%; }
  .lc-ing:hover .lc-ing-pic{ transform:scale(1.08); }
  .lc-ing-text{ min-width:0; }
  .lc-ing-text small{ display:block; font-size:var(--font-size-cinema-scaled-8); letter-spacing:.07em; text-transform:uppercase; color:var(--dim); }
  .lc-ing-text strong{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:calc(2px*var(--k)); font-size:var(--font-size-cinema-scaled-1); font-weight:560; line-height:1.3; word-break:keep-all; overflow-wrap:anywhere; }

  .lc-line{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); bottom:calc(58px*var(--k)); height:calc(104px*var(--k)); z-index:var(--layer-4); }
  .lc-line-head{ position:absolute; left:0; top:0; font-size:var(--font-size-cinema-scaled-12); color:var(--dim); }
  .lc-clock{ position:absolute; right:0; top:0; font-size:var(--font-size-cinema-scaled-12); color:var(--dim); font-variant-numeric:tabular-nums; }
  .lc-track{ position:absolute; left:0; right:0; top:calc(28px*var(--k)); height:calc(62px*var(--k)); display:flex; gap:calc(4px*var(--k)); }
  .lc-seg{ position:relative; flex:var(--w) 1 0; min-width:calc(22px*var(--k)); max-width:calc(var(--w)*40px*var(--k)); border-radius:var(--radius-library-scaled-7); overflow:hidden; background:var(--color-cinema-15); opacity:.42; }
  .lc-seg img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; filter:saturate(.7); }
  .lc-seg b{ position:absolute; left:calc(8px*var(--k)); top:calc(5px*var(--k)); font-size:var(--font-size-cinema-scaled-8); font-weight:650; color:var(--color-table-white); text-shadow:0 1px 6px var(--color-search-video); }
  .lc-seg em{ position:absolute; right:calc(7px*var(--k)); bottom:calc(4px*var(--k)); font-size:var(--radius-cinema-scaled-9); font-style:normal; color:var(--color-cinema-16); text-shadow:0 1px 6px var(--color-search-video); }
  .lc-seg:hover{ opacity:.92; transform:translateY(calc(-4px*var(--k))); }
  .lc-seg.is-past{ opacity:.82; }
  .lc-seg.is-past img{ filter:none; }
  .lc-seg.is-now{ opacity:1; transform:translateY(calc(-6px*var(--k))); box-shadow:var(--shadow-cinema-scaled-16); }
  .lc-seg.is-now img{ filter:none; }
  .lc-play{ position:absolute; top:calc(18px*var(--k)); width:2px; height:calc(80px*var(--k)); background:var(--lime); border-radius:var(--radius-1); box-shadow:var(--shadow-cinema-17); pointer-events:none; z-index:var(--layer-curate-veil); }
  .lc-tip{ position:absolute; bottom:calc(100% - 12px*var(--k)); transform:translateX(-50%); font-size:var(--font-size-cinema-scaled-12); background:var(--color-cinema-18); padding:calc(6px*var(--k)) calc(12px*var(--k)); border-radius:var(--radius-cinema-scaled-17); white-space:nowrap; pointer-events:none; opacity:0; z-index:var(--layer-studio-words); }
  .lc-tip.is-on{ opacity:1; }
  .lc-foot{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); bottom:calc(20px*var(--k)); display:flex; gap:calc(24px*var(--k)); font-size:var(--font-size-cinema-scaled-12); color:var(--faint); z-index:var(--layer-4); white-space:nowrap; }
  .lc-foot button{ color:var(--dim); }
  .lc-foot button:hover{ color:var(--ink); }
  .lc-foot button:empty{ display:none; }
  .library-canvas.is-waiting .lc-made,.library-canvas.is-empty :is(.lc-roll,.lc-top .lc-word,.lc-go,.lc-foot){ visibility:hidden; }

  .library-canvas.is-under>:is(.lc-top,.lc-roll,.lc-cut,.lc-film,.lc-made,.lc-wires,.lc-line,.lc-foot){ filter:blur(calc(14px*var(--k))); opacity:.35; }
  .lc-layer{ position:absolute; inset:0; z-index:var(--layer-letter-more); overflow:hidden auto; padding:calc(30px*var(--k)) calc(52px*var(--k)) calc(80px*var(--k)) var(--library-edge,calc(52px*var(--k))); background:var(--color-cinema-19); opacity:0; pointer-events:none; user-select:text; }
  .lc-layer.is-open{ opacity:1; pointer-events:auto; }
  .lc-layer-top{ display:flex; align-items:center; gap:calc(28px*var(--k)); min-height:calc(40px*var(--k)); }
  .lc-layer-top h2{ margin:0; font-size:var(--font-size-library-scaled-30); font-weight:680; letter-spacing:-.02em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .lc-layer-say{ margin:calc(8px*var(--k)) 0 calc(30px*var(--k)); color:var(--dim); }
  .lc-find{ display:flex; align-items:center; gap:calc(10px*var(--k)); height:calc(40px*var(--k)); width:calc(280px*var(--k)); padding:0 calc(14px*var(--k)); border-radius:var(--radius-library-scaled-20); background:var(--color-table-source-line); color:var(--dim); }
  .lc-find input{ flex:1; min-width:0; width:auto; height:100%; min-height:0; background:none; border:0; border-radius:0; outline:0; color:var(--ink); font:inherit; padding:0; margin:0; box-shadow:none; appearance:none; }

  .lc-find:focus-within{ background:var(--color-wave-15); }
  .lc-words{ display:flex; gap:calc(22px*var(--k)); font-size:var(--font-size-cinema-scaled-2); white-space:nowrap; }
  .lc-words button{ color:var(--faint); }
  .lc-words button:hover{ color:var(--dim); }
  .lc-words button[aria-pressed=true]{ color:var(--ink); }
  .lc-words button b{ color:inherit; margin-left:.25em; }
  .lc-wall{ display:grid; grid-template-columns:repeat(auto-fill,minmax(calc(190px*var(--k)),1fr)); gap:calc(30px*var(--k)) calc(22px*var(--k)); }
  .lc-poster{ display:block; text-align:left; min-width:0; opacity:0; transform:translateY(calc(16px*var(--k))); }

  @keyframes lc-pop{to{ opacity:1; transform:none; }}
  .lc-poster-pic{ display:grid; place-items:center; aspect-ratio:3/4; border-radius:var(--radius-cinema-scaled-13); overflow:hidden; background:var(--color-cinema-20); color:var(--faint); font-size:var(--font-size-cinema-scaled-18); }
  .lc-mark :is(img,svg){ width:calc(38px*var(--k)); height:calc(38px*var(--k)); object-fit:contain; opacity:.3; }
  :is(.lc-word,.lc-find,.lc-view-top) :is(img,svg){ flex:none; width:1.05em; height:1.05em; object-fit:contain; opacity:.7; }
  :is(.lc-note-mark,.lc-view-sound)>:is(img,svg){ width:1em; height:1em; object-fit:contain; opacity:.4; }
  .lc-poster-pic img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-poster:hover .lc-poster-pic{ transform:scale(1.04); }
  .lc-poster.is-current .lc-poster-pic{ box-shadow:var(--shadow-cinema-21); }
  .lc-poster strong{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:calc(11px*var(--k)); font-size:var(--font-size-cinema-scaled-1); font-weight:580; line-height:1.3; word-break:keep-all; overflow-wrap:anywhere; }
  .lc-poster small{ display:block; margin-top:calc(2px*var(--k)); font-size:var(--font-size-cinema-scaled-12); color:var(--dim); }
  .lc-poster small i{ margin:0 .4em; color:var(--faint); }
  .lc-poster small em{ font-style:normal; color:var(--lime); }
  .lc-other{ display:flex; flex-wrap:wrap; align-items:center; gap:calc(10px*var(--k)) calc(32px*var(--k)); margin-top:calc(54px*var(--k)); color:var(--faint); font-size:var(--font-size-cinema-scaled-1); }
  .lc-other button{ color:var(--dim); }
  .lc-other button:hover{ color:var(--ink); }
  .lc-quiet{ margin:calc(40px*var(--k)) 0; color:var(--dim); }
  .lc-kind{ margin-top:calc(36px*var(--k)); }
  .lc-kind h3{ margin:0 0 calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-12); font-weight:500; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); }
  .lc-kind h3 b{ margin-left:.5em; }
  .lc-bricks{ display:grid; grid-template-columns:repeat(auto-fill,minmax(calc(150px*var(--k)),1fr)); gap:calc(10px*var(--k)); }
  .lc-bricks.is-film,.lc-bricks.is-cut{ grid-template-columns:repeat(auto-fill,minmax(calc(132px*var(--k)),1fr)); }
  .lc-layer .lc-bricks{ margin-top:calc(26px*var(--k)); }
  .lc-kind .lc-bricks{ margin-top:0; }
  .lc-brick{ position:relative; aspect-ratio:1; border-radius:var(--radius-cinema-scaled-19); overflow:hidden; background:var(--color-cinema-20); display:block; min-width:0; }
  .lc-brick.is-video{ aspect-ratio:3/4; }
  .lc-brick img,.lc-brick video{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-brick:hover :is(img,video){ transform:scale(1.06); }
  .lc-brick span{ position:absolute; left:0; right:0; bottom:0; padding:calc(22px*var(--k)) calc(9px*var(--k)) calc(7px*var(--k)); font-size:var(--font-size-cinema-scaled-8); line-height:1.25; text-align:left; color:var(--color-table-white); background:linear-gradient(transparent,var(--color-cinema-22)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; opacity:0; }
  .lc-brick:hover span,.lc-brick.is-video span{ opacity:1; }
  .lc-picked{ font-size:var(--font-size-cinema-scaled-2); color:var(--faint); white-space:nowrap; }
  .lc-word[data-lc-pick=delete]{ color:var(--lime); }
  .is-picking .lc-brick[aria-pressed=false] :is(img,video){ opacity:.42; }
  .is-picking .lc-brick[aria-pressed=true]::after{ content:"✓"; position:absolute; left:calc(7px*var(--k)); top:calc(6px*var(--k)); width:calc(22px*var(--k)); height:calc(22px*var(--k)); display:grid; place-items:center; border-radius:var(--radius-50pct); background:var(--lime); color:var(--color-reel-30); font-size:var(--font-size-cinema-scaled-8); font-weight:700; }
  .lc-brick em{ position:absolute; right:calc(7px*var(--k)); top:calc(6px*var(--k)); font-size:var(--radius-cinema-scaled-9); font-style:normal; color:var(--color-table-white); background:var(--color-cinema-14); padding:calc(1px*var(--k)) calc(6px*var(--k)); border-radius:var(--radius-cinema-scaled-19); }
  .lc-note-mark{ position:absolute; inset:0; display:grid; place-items:center; color:var(--faint); font-size:var(--font-size-library-scaled-30); }
  .lc-more{ margin:calc(28px*var(--k)) 0 0; text-align:center; }
  .lc-more button{ color:var(--dim); }
  .lc-more button:hover{ color:var(--ink); }

  .lc-view{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; flex-direction:column; background:var(--color-cinema-23); backdrop-filter:blur(calc(22px*var(--k))); opacity:0; pointer-events:none; }
  .lc-view.is-open{ opacity:1; pointer-events:auto; }
  .lc-view-top{ display:flex; align-items:center; gap:calc(28px*var(--k)); padding:calc(30px*var(--k)) calc(52px*var(--k)) 0; font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }
  .lc-view-top>div{ flex:1; min-width:0; }
  .lc-view-top strong{ display:block; font-size:var(--radius-library-scaled-20); font-weight:620; color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lc-view-top :is(a,button){ display:inline-flex; align-items:center; gap:.4em; color:var(--dim); white-space:nowrap; }
  .lc-view-top :is(a,button):hover{ color:var(--ink); }
  .lc-view-stage{ flex:1; min-height:0; display:flex; align-items:center; gap:calc(18px*var(--k)); padding:calc(24px*var(--k)) calc(30px*var(--k)) calc(40px*var(--k)); }
  .lc-view-media{ flex:1; min-width:0; min-height:0; align-self:stretch; position:relative; }
  .lc-view-media>:is(img,video){ position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
  .lc-view-media>.lc-view-sound{ position:absolute; inset:0; align-content:center; }
  .lc-view-nav{ flex:none; width:calc(48px*var(--k)); height:calc(48px*var(--k)); border-radius:var(--radius-50pct); display:grid; place-items:center; font-size:var(--font-size-library-scaled-24); color:var(--dim); }
  .lc-view-nav:hover{ color:var(--ink); background:var(--color-reel-5); }
  .lc-view-sound{ display:grid; place-items:center; gap:calc(24px*var(--k)); color:var(--faint); font-size:var(--font-size-cinema-scaled-21); }

  .library-canvas.is-narrow .lc-roll{ width:calc(290px*var(--k)); }
  .library-canvas.is-narrow .lc-roll h1{ font-size:var(--font-size-cinema-scaled-22); }
  .library-canvas.is-narrow .lc-cut{ width:calc(290px*var(--k)); }
  .library-canvas.is-narrow .lc-cut-num{ font-size:var(--font-size-cinema-scaled-23); }
  .library-canvas.is-narrow .lc-made{ width:calc(270px*var(--k)); }
  .library-canvas.is-narrow .lc-ing-pic{ width:calc(80px*var(--k)); height:calc(60px*var(--k)); }
  .library-canvas.is-narrow .lc-ing.is-person .lc-ing-pic{ width:calc(60px*var(--k)); margin:0 calc(10px*var(--k)); }
  .library-canvas.is-narrow .lc-foot span:not(.lc-grow){ display:none; }
  @container style(--motion:reduced){.lc-wires path{ stroke-dashoffset:0; }.lc-wires circle{ opacity:.95; }.lc-poster{ opacity:1; transform:none; }}
  @container style(--motion:full){
    .lc-glow { transition:background-image 1.2s ease; }
    .lc-word { transition:color .15s; }
    .lc-go { transition:filter .15s; }
    .lc-near { transition:color .15s; }
    .lc-roll.is-swap h1,.lc-roll.is-swap .lc-facts { animation:lc-rise .55s var(--ease); }
    .lc-cut.is-tick .lc-cut-num,.lc-cut.is-tick .lc-cut-name { animation:lc-tick .45s var(--ease); }
    .lc-film { transition:width .6s var(--ease),height .6s var(--ease); }
    .lc-fade { transition:opacity .5s ease; }
    .lc-sound { transition:opacity .2s; }
    .lc-big { transition:opacity .2s; }
    .lc-wires path { animation:lc-draw .7s .1s ease forwards; }
    .lc-wires circle { animation:lc-dot .3s .6s ease forwards; }
    .lc-ing { animation:lc-slide .5s var(--ease) backwards; animation-delay:calc(var(--i)*70ms); }
    .lc-ing-pic { transition:transform .25s var(--ease); }
    .lc-seg { transition:opacity .25s,transform .25s var(--ease); }
    .lc-tip { transition:opacity .15s; }
    .lc-foot button { transition:color .15s; }
    .library-canvas.is-under>:is(.lc-top,.lc-roll,.lc-cut,.lc-film,.lc-made,.lc-wires,.lc-line,.lc-foot) { transition:filter .3s,opacity .3s; }
    .lc-layer { transition:opacity .3s; }
    .lc-words button { transition:color .15s; }
    .lc-layer.is-open .lc-poster { animation:lc-pop .5s var(--ease) forwards; animation-delay:calc(var(--i)*16ms); }
    .lc-poster-pic { transition:transform .25s var(--ease); }
    .lc-other button { transition:color .15s; }
    .lc-kind { animation:lc-rise .5s var(--ease) backwards; animation-delay:calc(var(--i)*60ms); }
    .lc-brick img,.lc-brick video { transition:transform .3s var(--ease),opacity .2s; }
    .lc-brick span { transition:opacity .2s; }
    .lc-view { transition:opacity .25s; }
    .lc-view-top :is(a,button) { transition:color .15s; }
    .lc-view-nav { transition:color .15s,background .15s; }
  }
`;
