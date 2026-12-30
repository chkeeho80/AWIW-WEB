import {css} from 'lit';

/** The welcome lies over the whole page. Sizes follow the window through --unit (1 at 1920 by 1080). */
export const welcomeStyle=css`
  :host{position:absolute;inset:0;z-index:var(--layer-welcome);pointer-events:none;--side:max(28px,calc(96px*var(--unit)))}
  section{position:absolute;inset:0;overflow:hidden;color:var(--color-welcome-ink);user-select:none;pointer-events:auto}
  .landed{pointer-events:none}
  canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;background:var(--color-welcome-ground);transition:opacity 2.5s ease}
  .landed canvas{opacity:0}
  button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0}
  header{position:absolute;inset:max(20px,calc(30px*var(--unit))) max(28px,calc(48px*var(--unit))) auto;display:flex;gap:28px;align-items:baseline;font-size:var(--font-size-welcome-word);color:var(--color-welcome-quiet);transition:opacity .8s}
  .landed header{opacity:0}
  header p{flex:1;min-width:0;margin:0;display:flex;flex-wrap:wrap;gap:4px 24px;font-variant-numeric:tabular-nums}
  header b{font-weight:520;color:var(--color-welcome-soft)}
  header button{padding:6px 0;white-space:nowrap;transition:color .25s}
  header button:is(:hover,:focus-visible){color:var(--color-welcome-ink)}

  /* The words sit low like a caption; the sky has the screen. */
  .front{isolation:isolate;position:absolute;inset:auto var(--side) max(36px,calc(84px*var(--unit)));display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:48px;pointer-events:none;animation:come .8s ease backwards}
  .front::before{content:'';position:absolute;z-index:var(--layer-welcome-shade);inset:calc(-200px*var(--unit)) calc(-1*var(--side)) min(-36px,calc(-84px*var(--unit)));background:var(--light-welcome-shade)}
  .front :is(button,input){pointer-events:auto}
  .front>:not(.answer){grid-column:1}
  h1{margin:0;font-size:var(--font-size-welcome-title);font-weight:520;letter-spacing:-.032em;line-height:1.25;font-variant-numeric:tabular-nums;word-break:keep-all}
  .sub{margin:max(8px,calc(12px*var(--unit))) 0 0;max-width:42em;font-size:var(--font-size-welcome-sub);line-height:1.6;color:var(--color-welcome-soft);word-break:keep-all;text-wrap:balance;animation:come .8s ease backwards}
  .answer{grid-column:2;grid-row:1/span 9;align-self:end;display:flex;flex-direction:column;align-items:flex-end;animation:come .8s ease backwards}
  .acts{display:flex;gap:max(26px,calc(40px*var(--unit)));font-size:var(--font-size-welcome-act)}
  .acts button{min-height:44px;color:var(--color-welcome-quiet);white-space:nowrap;transition:color .4s}
  .acts .lit{color:var(--color-welcome-ink)}
  /* Being lit already shows which answer has the keyboard. */
  .acts .lit:focus-visible{outline:none}
  .acts small{margin-left:.5em;font-size:var(--font-size-welcome-note);color:var(--color-welcome-quiet)}
  form{display:grid;grid-template-columns:auto auto;align-items:center;column-gap:max(26px,calc(40px*var(--unit)))}
  .key{width:max(300px,calc(430px*var(--unit)));height:max(46px,calc(56px*var(--unit)));padding:0 20px;border:0;outline:0;border-radius:var(--radius-14);
    background:var(--color-welcome-field);color:inherit;font:inherit;font-size:var(--font-size-welcome-field);user-select:text;transition:background .3s,box-shadow .5s}
  .key:focus{outline:0;background:var(--color-welcome-field-on)}
  .key.bad{box-shadow:var(--shadow-welcome-refused)}
  .key::placeholder{color:var(--color-welcome-quiet)}
  .note{margin:0 0 10px;max-width:34em;font-size:var(--font-size-welcome-note);color:var(--color-welcome-soft);word-break:keep-all}
  form .note{grid-column:1/-1}
  .note:empty{margin:0}
  .note.bad{color:var(--color-welcome-refused)}
  .gone,.gone *{pointer-events:none}
  .front.gone{animation:leave .65s ease both}
  .front.gone>*{animation:none}

  .signs{position:absolute;inset:0;pointer-events:none}
  .sign{position:absolute;left:0;top:0;text-align:left;text-shadow:var(--shadow-welcome-words);will-change:transform}
  /* A place can be pressed on its lights too, as far as they reach above the words. */
  button.sign{pointer-events:auto}
  button.sign::before{content:'';position:absolute;left:calc(20px - .7*var(--reach,0px));bottom:100%;width:calc(1.4*var(--reach,0px));height:calc(1.5*var(--reach,0px))}
  .sign>span{display:block;transition:opacity .5s;animation:come 1s 1.1s ease backwards}
  .sign b{display:block;font-size:var(--font-size-welcome-many);font-weight:520;letter-spacing:-.025em;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums}
  .sign em{display:block;margin-top:2px;font-style:normal;white-space:nowrap;font-size:var(--font-size-welcome-word);color:var(--color-welcome-soft)}
  .sign small{display:block;margin-top:2px;max-width:15vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--font-size-welcome-small);color:var(--color-welcome-quiet)}
  .sign.off>span{opacity:.34}
  .sign.off:is(:hover,:focus-visible)>span{opacity:.62}
  .sign.gone>span{opacity:0}
  .name{margin:calc(-.62*var(--font-size-welcome-many)) 0 0 18px}
  .name>span{animation-delay:0s}
  .name::before{content:'';position:absolute;left:-29px;top:calc(.6*var(--font-size-welcome-many) - 11px);width:22px;height:22px;background:var(--light-welcome-star);transition:opacity .5s;animation:come 1s ease backwards}
  .name.gone::before{opacity:0}

  @keyframes come{from{opacity:0;filter:blur(6px)}}
  @keyframes leave{to{opacity:0;filter:blur(6px)}}
  @media (max-width:899.98px){
    .front{grid-template-columns:minmax(0,1fr)}
    .answer{grid-column:1;grid-row:auto;align-self:start;align-items:flex-start;margin-top:18px}
    .acts{flex-wrap:wrap;column-gap:26px}form{grid-template-columns:minmax(0,1fr)}
    .sign small{max-width:34vw}
  }
  @container style(--motion:reduced){
    .front,.front.gone,.sub,.answer,.sign>span,.name::before{animation-duration:1ms;animation-delay:0s}
    canvas,header,.acts button,.sign>span,.name::before{transition:none}
  }
`;
