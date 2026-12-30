import {css} from 'lit';

/** The welcome lies over the whole page. Sizes follow the window through --unit (1 at 1080px). */
export const welcomeStyle=css`
  :host{position:absolute;inset:0;z-index:var(--layer-welcome);pointer-events:none}
  section{position:absolute;inset:0;overflow:hidden;color:var(--color-welcome-ink);user-select:none;pointer-events:auto}
  .landed{pointer-events:none}
  canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .space{background:var(--color-welcome-ground);transition:opacity 1.6s ease}
  .landed .space{opacity:0}
  button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0}
  header{position:absolute;inset:calc(20px + 6px*var(--unit)) calc(30px + 6px*var(--unit)) auto;display:flex;gap:28px;align-items:baseline;font-size:var(--font-size-welcome-word);color:var(--color-welcome-quiet);transition:opacity .8s}
  .landed header{opacity:0}
  header p{flex:1;min-width:0;margin:0;display:flex;flex-wrap:wrap;gap:4px 24px;font-variant-numeric:tabular-nums}
  header b{font-weight:560;color:var(--color-welcome-soft)}
  header button{padding:6px 0;white-space:nowrap;transition:color .25s}
  header button:is(:hover,:focus-visible){color:var(--color-welcome-ink)}

  .front{position:absolute;left:50%;top:50%;width:min(1240px,82%);transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;text-align:center;pointer-events:none}
  .front :is(button,input){pointer-events:auto}
  h1{margin:0;font-size:var(--font-size-welcome-title);font-weight:660;letter-spacing:-.045em;line-height:1.16;font-variant-numeric:tabular-nums;word-break:keep-all}
  h1.count{font-size:var(--font-size-welcome-count);font-weight:600;letter-spacing:-.055em;line-height:1}
  h1 span{display:inline-block;white-space:pre}
  h1 i{display:inline-block;font-style:normal;animation:letter .9s cubic-bezier(.2,.7,.2,1) both}
  h1 .unwritten{opacity:0;animation:none}
  .sub{margin:calc(22px*var(--unit)) 0 0;max-width:36em;font-size:var(--font-size-welcome-sub);line-height:1.6;color:var(--color-welcome-soft);word-break:keep-all;text-wrap:balance;font-variant-numeric:tabular-nums;animation:come .7s .26s cubic-bezier(.2,.7,.2,1) backwards}
  .low{margin-top:48vh}
  .acts{display:flex;flex-wrap:wrap;justify-content:center;gap:calc(8px + 6px*var(--unit));margin-top:calc(40px*var(--unit));font-size:var(--font-size-welcome-act);font-weight:560;animation:come .7s .34s cubic-bezier(.2,.7,.2,1) backwards}
  .acts button{height:max(46px,calc(54px*var(--unit)));padding:0 max(24px,calc(30px*var(--unit)));border-radius:var(--radius-pill);color:var(--color-welcome-soft);transition:color .35s,background .45s,padding .45s cubic-bezier(.2,.8,.2,1)}
  .acts .lit{color:var(--color-welcome-ink);background:var(--light-welcome-answer);padding-left:max(44px,calc(54px*var(--unit)))}
  .acts button:active{transform:scale(.98)}
  /* The light itself shows which answer has the keyboard. */
  .acts .lit:focus-visible{outline:none}
  form{display:flex;flex-direction:column;align-items:center;width:100%}
  .key{margin-top:calc(34px*var(--unit));width:max(420px,calc(520px*var(--unit)));max-width:100%;height:max(50px,calc(60px*var(--unit)));padding:0 30px;border:0;outline:0;border-radius:var(--radius-pill);
    background:var(--color-welcome-field);color:inherit;text-align:center;font:inherit;font-size:var(--font-size-welcome-field);user-select:text;transition:background .3s,box-shadow .5s;animation:come .7s .3s cubic-bezier(.2,.7,.2,1) backwards}
  .key:focus{outline:0;background:var(--color-welcome-field-on)}
  .key.bad{box-shadow:var(--shadow-welcome-refused)}
  .key::placeholder{color:var(--color-welcome-hint)}
  .note{min-height:1.7em;margin:12px 0 0;font-size:var(--font-size-welcome-note);color:var(--color-welcome-soft)}
  .note.bad{color:var(--color-welcome-refused)}
  form .acts{margin-top:calc(10px*var(--unit))}

  /* What was said flies past the person. */
  .gone{pointer-events:none;animation:past .62s cubic-bezier(.5,0,.9,.5) both}
  .gone,.gone *{pointer-events:none}
  .gone :is(i,.sub,.acts,.key){animation:none}
  .gone i{opacity:1}

  .signs{position:absolute;inset:0;pointer-events:none}
  .sign{position:absolute;left:0;top:0;padding:14px 16px 14px max(34px,calc(40px*var(--unit)));text-align:left;white-space:nowrap;will-change:transform}
  button.sign{pointer-events:auto}
  .sign.right{text-align:right;padding:14px max(34px,calc(40px*var(--unit))) 14px 16px}
  .sign.under{text-align:center;padding:14px 16px}
  .sign>span{display:block;transition:opacity .4s;animation:rise .9s cubic-bezier(.2,.7,.2,1) backwards}
  .sign b{display:block;font-size:var(--font-size-welcome-many);font-weight:640;letter-spacing:-.035em;line-height:1.1;font-variant-numeric:tabular-nums}
  .sign em{display:block;margin-top:6px;font-style:normal;font-size:var(--font-size-welcome-word);color:var(--color-welcome-about)}
  .sign small{display:block;margin-top:3px;max-width:24vw;overflow:hidden;text-overflow:ellipsis;font-size:var(--font-size-welcome-small);color:var(--color-welcome-hint)}
  .sign.under{white-space:normal;max-width:24vw}
  .sign.off>span{opacity:.32}
  .sign.off:is(:hover,:focus-visible)>span{opacity:.6}
  .signs .gone{pointer-events:none;animation:none}
  .sign.gone>span{opacity:0}

  .flying{position:absolute;inset:0;pointer-events:none}
  /* The person's own pictures, so far out of focus that only their light and colours are seen. */
  .flying img{position:absolute;left:0;top:0;width:230px;opacity:0;filter:blur(20px);will-change:transform,opacity}

  @keyframes letter{0%{opacity:0;filter:blur(12px);color:var(--color-welcome-hot);transform:translateX(-.12em)}45%{opacity:1;filter:blur(0);color:var(--color-welcome-warm)}}
  @keyframes come{from{opacity:0;transform:scale(.96);filter:blur(8px)}}
  @keyframes rise{from{opacity:0;filter:blur(10px)}}
  @keyframes past{to{opacity:0;transform:translate(-50%,-50%) scale(1.9);filter:blur(14px)}}
  @media (max-width:899.98px){.sign small{max-width:40vw}.sign.under{max-width:30vw}}
  @container style(--motion:reduced){
    h1 i,.sub,.acts,.key,.sign>span,.gone{animation-duration:1ms;animation-delay:0s}
    .space,header,.acts button,.sign>span{transition:none}
  }
`;
