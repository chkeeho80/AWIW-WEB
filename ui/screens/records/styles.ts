import { css } from 'lit';

export const styles=css`
  :host {
    position:relative; flex:1; min-height:0; min-width:0;
    --dim:color-mix(in srgb,var(--color-ink) 50%,transparent);
    --faint:color-mix(in srgb,var(--color-ink) 30%,transparent);
    --hair:color-mix(in srgb,var(--color-ink) 9%,transparent);
    --gutter:210px; --sticky:96px;
  }
  .flow {
    position:absolute; inset:0; overflow-y:auto; scrollbar-width:none; scroll-padding-block:var(--sticky) 12px;
    background:var(--color-records-stage); line-height:1.5; overflow-wrap:anywhere;
  }
  button {text-align:start;}
  a {color:inherit; text-decoration:none;}
  .glow {position:sticky; top:0; height:0; z-index:var(--layer-records-glow); pointer-events:none;}
  .glow::after {
    content:""; position:absolute; inset:0 0 auto; height:60vh;
    background:radial-gradient(900px 480px at 30% 0,color-mix(in srgb,var(--color-progress) 10%,transparent),transparent 70%);
  }
  .wrap {position:relative; width:min(1240px,100% - clamp(48px,9vw,180px)); margin:auto; padding:40px 0 160px;}
  .top {
    position:sticky; top:0; z-index:var(--layer-records-top); display:flex; flex-wrap:wrap; align-items:center;
    gap:12px 28px; padding:24px 0 18px; background:var(--color-records-stage);
  }
  .top::after {
    content:""; position:absolute; inset:100% 0 auto; height:34px;
    background:linear-gradient(var(--color-records-stage),transparent); pointer-events:none;
  }
  h1 {margin:0 auto 0 0; font-size:var(--font-size-15); font-weight:500; line-height:1.17; letter-spacing:.14em; color:var(--color-progress);}
  .words {display:flex; gap:24px; font-size:var(--font-size-16); color:var(--dim);}
  .words button {position:relative; padding:6px 0; transition:color var(--duration-fast);}
  .is-on {color:var(--color-ink);}
  .is-on::after {
    content:""; position:absolute; inset:auto 0 0; height:2px; border-radius:var(--radius-pill);
    background:var(--color-progress); animation:grow calc(var(--duration-base)*4/3) var(--ease-records) both;
  }
  @keyframes grow {from {transform:scaleX(0);}}
  i {font-style:normal;}
  .words i {color:var(--color-danger); margin-left:5px;}
  .find {
    height:42px; width:clamp(230px,16vw,280px); padding:0 18px; border:0; border-radius:var(--radius-pill);
    color:inherit; background:var(--color-records-field); font:inherit; font-size:var(--font-size-15);
  }
  .find:focus {outline:0; background:var(--hair);}
  .find::placeholder {color:var(--dim);}
  .scope,.acts,.go,.end {display:flex; flex-wrap:wrap; align-items:baseline; gap:8px 24px; font-size:var(--font-size-15);}
  .scope,.pin {padding:12px 0 30px;}
  .scope a,.go,.end button,.msg button {color:var(--color-progress);}
  .now {margin:34px 0 84px;}
  .is-rising .now {animation:rise calc(var(--duration-base) * 8/3) var(--ease-records) both;}
  .now small {display:block; margin-bottom:16px; font-size:var(--font-size-15); letter-spacing:.14em; color:var(--dim);}
  .is-still p {font-size:var(--font-size-24); color:var(--faint);}
  h2 {margin:0; font-size:var(--font-size-records-work); font-weight:650; letter-spacing:-.03em; line-height:1.12;}
  h2 + p {margin:12px 0 0; font-size:var(--font-size-21); color:color-mix(in srgb,var(--color-ink) 78%,transparent);}
  time {font-variant-numeric:tabular-nums;}
  p time {margin-left:12px; color:var(--color-records-work);}
  .bar {width:min(520px,100%); height:4px; margin-top:24px; border-radius:var(--radius-pill); background:var(--hair); overflow:hidden;}
  .bar span {display:block; height:100%; border-radius:inherit; background:var(--color-records-work); transition:width calc(var(--duration-base)*2);}
  .is-open[role=progressbar] span {width:34%; animation:travel var(--duration-breath) ease-in-out infinite;}
  :host-context([data-motion=reduced]) .bar span {animation:none;}
  @keyframes travel {from {transform:translateX(-100%);} to {transform:translateX(295%);}}
  .acts {margin-top:20px; color:var(--dim);}
  .need {display:flex; align-items:baseline; gap:14px; margin-top:30px; font-size:var(--font-size-18);}
  .need::before {content:""; width:8px; height:8px; flex:none; border-radius:var(--radius-pill); background:var(--color-danger); transform:translateY(-2px);}
  .need + .need {margin-top:12px;}
  .need button {flex:none; font-size:var(--font-size-15); color:var(--color-progress);}
  a:hover,button:enabled:hover {color:var(--color-ink);}
  .day {position:relative; padding-left:var(--gutter); margin-bottom:80px;}
  .day > h3 {
    position:sticky; top:var(--sticky); float:left; width:150px; margin:0 0 0 calc(-1 * var(--gutter));
    font-size:var(--font-size-30); font-weight:650; letter-spacing:-.02em; line-height:1.15;
  }
  h3 small {display:block; margin-top:6px; font-size:var(--font-size-14); font-weight:400; letter-spacing:0; color:var(--dim);}
  .day::before {
    content:""; position:absolute; left:calc(var(--gutter) - 32px); top:8px; bottom:-30px; width:1px;
    background:linear-gradient(var(--hair),var(--hair) 80%,transparent);
  }
  .it {position:relative; padding:0 0 42px 34px;}
  .is-rising .it {
    animation:rise calc(var(--duration-base)*7/3) var(--ease-records) calc(var(--i)*var(--duration-fast)/3) both;
  }
  @keyframes rise {from {opacity:0; transform:translateY(22px); filter:blur(6px);}}
  .it > time {position:absolute; left:-110px; top:4px; width:74px; text-align:right; font-size:var(--font-size-15); color:var(--dim);}
  .it::before {
    content:""; position:absolute; left:-35px; top:11px; width:7px; height:7px; border-radius:var(--radius-pill);
    background:var(--mark,var(--color-ink)); box-shadow:var(--shadow-records-mark);
  }
  .is-quiet {--mark:var(--faint); padding-bottom:28px;}
  .is-quiet::before {left:-34px; width:5px; height:5px;}
  .is-ai {--mark:var(--color-progress);}
  .is-bad {--mark:var(--color-danger);}
  .h {display:inline-block; max-width:100%; overflow-wrap:anywhere;}
  .h b {font-size:var(--font-size-24); font-weight:600; letter-spacing:-.01em; transition:color var(--duration-fast);}
  .h:hover b {color:var(--color-progress);}
  .h em {margin-left:12px; font-style:normal; font-size:var(--font-size-16); color:var(--dim);}
  .tag {display:inline-block; margin-left:10px; padding:2px 10px; border-radius:var(--radius-pill); background:var(--color-records-field); font-size:var(--font-size-13); color:var(--dim); vertical-align:3px;}
  .is-quiet b {font-size:var(--font-size-16); font-weight:400; color:var(--dim);}
  .is-quiet .h b::after {content:" ▾"; opacity:.5;}
  .shots {display:flex; gap:10px; margin-top:16px;}
  .shot {
    width:124px; min-width:0; aspect-ratio:124/220; border-radius:var(--radius-14); overflow:hidden;
    background:var(--color-records-film); transition:transform var(--duration-slow) var(--ease-records),box-shadow var(--duration-slow);
  }
  .shot:hover {transform:translateY(-8px) scale(1.03); box-shadow:var(--shadow-records-film);}
  video:not([hidden]) + span {display:none;}
  .shot span {display:grid; height:100%; place-items:center; color:var(--dim);}
  video {width:100%; height:100%; object-fit:cover; display:block;}
  .in {animation:reveal var(--duration-slow) var(--ease-records) both;}
  @keyframes reveal {from {opacity:0; transform:translateY(-8px);}}
  .facts {display:grid; grid-template-columns:min(130px,30%) minmax(0,1fr); gap:8px 20px; margin:18px 0 0; max-width:720px; font-size:var(--font-size-15);}
  .facts > div {display:contents;}
  dt {color:var(--dim);}
  dd {margin:0; color:color-mix(in srgb,var(--color-ink) 86%,transparent);}
  .msg {margin:14px 0 0; max-width:720px; font-size:var(--font-size-15); color:color-mix(in srgb,var(--color-ink) 80%,transparent);}
  .msg.is-bad,.is-bad i {color:var(--color-danger);}
  .go {margin-top:18px;}
  .rows {margin-top:12px; max-width:900px;}
  .row > button {
    display:grid; grid-template-columns:64px minmax(0,1.2fr) minmax(0,1fr) 90px; gap:18px;
    width:100%; padding:7px 12px; margin-left:-12px; border-radius:var(--radius-10);
    font-size:var(--font-size-15); color:var(--dim); transition:background var(--duration-fast);
  }
  .row > button:hover {background:var(--color-records-field);}
  .row b {font-weight:400; color:color-mix(in srgb,var(--color-ink) 84%,transparent);}
  .row b,.row span {white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}
  .row i {text-align:right;}
  .row .in {padding:0 0 16px 82px;}
  .wait {margin:12px 0 0; font-size:var(--font-size-15); color:var(--faint);}
  .none,.end {padding-left:calc(var(--gutter) + 34px); color:var(--faint);}
  .none {padding-top:60px; font-size:var(--font-size-22);}
  @media (max-width:1100px) {
    :host {--gutter:190px;}
    .day > h3 {width:100px; font-size:var(--font-size-24);}
    .it > time {left:-116px;}
    .words {gap:16px; font-size:var(--font-size-15);}
  }
  @media (max-width:900px) {
    :host {--gutter:80px; --sticky:146px;}
    .words {order:1; width:100%; flex-wrap:wrap;}
    .day > h3 {position:static; float:none; width:auto; padding-bottom:24px;}
    h3 small {display:inline; margin-left:12px;}
    .day::before {top:62px;}
    .it {padding-left:0;}
    .row > button {grid-template-columns:48px 1fr 72px; gap:8px;}
    .row span {grid-column:2; grid-row:2;}
    .row .in {padding-left:0;}
    .none,.end {padding-left:0;}
  }
`;
