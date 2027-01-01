import {css} from 'lit';

/** Sizes follow the height of the stage through --unit (1 at 1080px). Each result wears the light of its kind (--light). */
export const skyStyle=css`
  :host{container:home / inline-size;flex:1;min-height:0;display:flex}
  .sky{position:relative;flex:1;overflow:hidden;color:var(--color-home-ink);background:var(--backdrop-home);user-select:none}
  canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .stars{z-index:var(--layer-home-stars)}
  .whole{z-index:var(--layer-home-stars)}
  .galaxy{z-index:var(--layer-home-galaxy);transition:transform .7s var(--ease-home)}
  button{border:0;background:none;padding:0;color:inherit;font:inherit;cursor:pointer}
  b{font-weight:600;color:var(--color-home-ink)}

  .items{position:absolute;inset:0;z-index:var(--layer-home-items)}
  .item{position:absolute;left:0;top:0;opacity:0;will-change:transform,opacity}
  .item img{display:block;width:calc(190px*var(--unit));border-radius:var(--radius-10);background:var(--color-home-picture);box-shadow:var(--shadow-home-item)}
  .item.video img{box-shadow:var(--shadow-home-video)}
  .item.video::after{content:'';position:absolute;top:calc(10px*var(--unit));right:calc(10px*var(--unit));width:calc(22px*var(--unit));height:calc(22px*var(--unit));
    border-radius:50%;background:var(--mark-home-video);box-shadow:var(--shadow-home-video-mark)}
  .item.joined img{box-shadow:var(--shadow-home-joined)}
  /* A sound is drawn on the canvas; this is where it is touched. */
  .sound{display:block;width:calc(230px*var(--unit));height:calc(170px*var(--unit))}
  .sound~.caption b{display:inline-block;max-width:calc(360px*var(--unit));overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
  .caption{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:12px;white-space:nowrap;font-size:var(--font-size-home-caption);color:var(--color-home-muted);opacity:var(--caption,0)}
  .item:hover .caption,.item:focus-visible .caption{opacity:1}
  .memory{z-index:var(--layer-home-memory)}
  .memory img{box-shadow:var(--shadow-home-memory)}
  .memory b{color:var(--color-home-gold)}
  .star{width:calc(56px*var(--unit));height:calc(56px*var(--unit));border-radius:50%}
  .star>*{opacity:0;pointer-events:none}
  .star:is(:hover,:focus-visible) .caption{opacity:0}
  .marks{position:absolute;inset:0;z-index:var(--layer-home-marks);pointer-events:none}
  .marks div{position:absolute;left:0;top:0;display:flex;align-items:center;gap:18px;white-space:nowrap;font-size:var(--font-size-home-day);font-weight:650;letter-spacing:-.025em;
    color:var(--color-home-day);text-shadow:0 0 24px color-mix(in srgb,var(--color-accent) 25%,transparent);opacity:0;will-change:transform,opacity}
  .marks div::before,.marks div::after{content:'';width:calc(120px*var(--unit));height:1px;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--color-accent) 60%,transparent))}
  .marks div::after{transform:scaleX(-1)}
  .when{position:absolute;left:0;right:0;top:50%;z-index:var(--layer-home-marks);translate:0 -50%;opacity:0;text-align:center;white-space:nowrap;pointer-events:none;
    font-size:var(--font-size-home-day);font-weight:650;letter-spacing:-.025em}

  .star-day{position:absolute;left:0;top:0;z-index:var(--layer-home-marks);opacity:0;transition:opacity .25s;white-space:nowrap;pointer-events:none;font-size:var(--font-size-home-caption);color:var(--color-home-ink)}

  .front{position:absolute;left:50%;top:50%;z-index:var(--layer-home-front);width:min(calc(1000px*var(--unit)),80%);text-align:center;display:flex;flex-direction:column;align-items:center;
    gap:calc(22px*var(--unit));transform:translate(-50%,-50%);transition:top 1.1s cubic-bezier(.65,0,.35,1);will-change:transform,opacity}
  /* Only what can be used takes the pointer: results beside the words stay touchable. */
  .front{pointer-events:none}
  .front :is(input,button,.ci-rm-pair){pointer-events:var(--touch,auto)}
  .front.up{top:13%}
  h1{margin:0;font-size:var(--font-size-home-ask);font-weight:720;letter-spacing:-.04em;line-height:1.2;transition:opacity .6s}
  .up h1{opacity:0;height:0;margin-top:calc(-22px*var(--unit));overflow:hidden}
  .sentence{width:100%;border:0;outline:0;background:none;color:inherit;text-align:center;font:inherit;font-size:var(--font-size-home-field);line-height:1.4;padding:6px 0;caret-color:var(--color-accent)}
  .sentence:focus-visible{outline:0}
  .sentence::placeholder{color:var(--color-home-hint)}
  .said{font-size:var(--font-size-home-said);color:var(--color-home-muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @container style(--motion:full) { .welcomed>* { animation:welcomed .9s .1s cubic-bezier(.2,.7,.2,1) backwards; } }
  @keyframes welcomed{from{opacity:0;filter:blur(8px)}}
  .ideas{width:max-content;max-width:calc(100cqi - 140px);display:flex;flex-wrap:wrap;justify-content:center;gap:10px calc(28px*var(--unit));font-size:var(--font-size-home-word);color:var(--color-home-muted)}
  .ideas button{padding:4px 0;transition:color .25s}
  .ideas button:hover{color:var(--color-home-ink)}
  .kinds{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;font-size:var(--font-size-home-word);color:var(--color-home-word)}
  .kinds button{padding:2px 0;transition:color .4s,text-shadow .4s}
  .kinds button:hover{color:var(--color-home-word-hover)}
  .kinds .on,.kinds .on:hover{color:var(--color-accent);text-shadow:0 0 18px color-mix(in srgb,var(--color-accent) 45%,transparent)}
  .kinds i{font-style:normal;color:var(--color-home-dot)}
  .adjusting .kinds,.up .under{display:none}
  .under{position:absolute;top:calc(100% + 18px);display:flex;align-items:center;gap:22px;white-space:nowrap}
  .kept{display:inline-flex;align-items:center;gap:9px;font-size:var(--font-size-home-word);color:var(--star-ink);}
  @container style(--motion:full) { .kept { animation:kept .5s both } }
  .kept i{width:10px;height:10px;border:1.5px solid var(--star-look);border-radius:var(--radius-2);box-shadow:var(--shadow-star-mark)}
  .kept[data-shape=portrait] i{width:9px;height:15px}
  .kept[data-shape=landscape] i{width:15px;height:9px}
  .kept button{padding:4px;color:var(--star-off)}
  .kept button:hover{color:var(--star-ink)}
  @keyframes kept{from{opacity:0}}
  .adjust{display:inline-flex;align-items:center;gap:7px;font-size:var(--font-size-home-word);padding:6px 10px;color:var(--color-home-adjust-start)}
  .adjust:hover{color:var(--color-accent)}

  .status{position:absolute;left:50%;bottom:calc(64px*var(--unit));transform:translateX(-50%);z-index:var(--layer-home-status);display:flex;align-items:center;gap:18px;flex-wrap:wrap;justify-content:center;
    max-width:80%;font-size:var(--font-size-home-word);color:var(--color-home-muted);text-align:center}
  .status button,.links button{border-bottom:1px solid var(--color-home-rule);padding:2px 0;color:var(--color-home-muted)}
  .status button:hover,.links button:hover{color:var(--color-home-ink)}
  .status .main{color:var(--color-accent);border-color:var(--color-accent)}
  .writer{max-width:88%;gap:8px 18px;line-height:1.5;text-wrap:balance;word-break:keep-all}
  .writer{width:min(680px,88%)}
  .writer span{flex-basis:100%;color:var(--color-home-asking)}
  .writer button{min-height:36px}
  /* A picture model for this PC: names side by side under the galaxy, the chosen one bright. */
  .choice{width:min(980px,88%);max-width:none;bottom:calc(40px*var(--unit));gap:0 26px;font-size:var(--font-size-home-said)}
  .choice>span{flex-basis:100%;color:var(--color-home-asking);text-wrap:balance;word-break:keep-all}
  .sky:has(.choice) .caption{opacity:0}
  .models{flex-basis:100%;display:flex;flex-wrap:wrap;justify-content:center;gap:24px calc(56px*var(--unit));margin:calc(18px*var(--unit)) 0 calc(22px*var(--unit))}
  .status .models button{border:0;flex:0 1 220px;text-align:left;line-height:1.5;word-break:keep-all;color:var(--color-home-word);transition:color .3s}
  .models b{display:block;color:inherit;font-size:var(--font-size-home-field);letter-spacing:-.03em;white-space:nowrap}
  .models span,.models small{display:block;font-size:var(--font-size-home-word)}
  .status .models [aria-pressed=true]{color:var(--color-home-ink)}
  awiw-home-adjust{position:absolute;left:50%;top:53%;transform:translate(-50%,-50%);z-index:var(--layer-home-status);width:min(460px,94%);max-height:76%}
  @container home (min-width:920px){
    .adjusting .galaxy{transform:translateX(-23%)}
    awiw-home-adjust{left:71%;width:min(460px,47%)}
  }
  @container home (max-width:919px){
    @media(min-height:650px){
      .adjusting .galaxy{transform:translateY(-22%) scale(.7)}
      awiw-home-adjust{top:66%;max-height:61%}
    }
  }
  @container home (max-width:520px){.kinds{gap:7px}}

  .result{position:absolute;left:50%;z-index:var(--layer-home-front);display:flex;flex-direction:column;align-items:center;gap:14px;transform:translateX(-50%) scale(.98);transform-origin:50% 25%;
    opacity:0;pointer-events:none;transition:opacity 1.2s var(--ease-home),transform 1.2s var(--ease-home)}
  .result.in{opacity:1;transform:translateX(-50%);pointer-events:auto}
  .result.away{transform:translateX(-50%) scale(.25);transition:opacity 1.3s ease-in,transform 1.3s cubic-bezier(.6,0,.4,1)}
  .result.heard{inset:0;transform:none;transform-origin:50% 42%}
  .result.heard.in{transition:opacity 1.2s var(--ease-home)}
  .result.heard.away{transform:scale(.25)}
  .result img,video{display:block;max-width:70vw;border-radius:var(--radius-14);filter:drop-shadow(var(--shadow-home-result))}
  video{background:var(--color-home-video)}
  .meta{font-size:var(--font-size-home-caption);color:var(--color-home-muted);text-align:center;max-width:86vw}
  .meta p{margin:8px 0 0;color:var(--color-home-word-hover);max-width:640px}
  .links{display:flex;gap:24px;font-size:var(--font-size-home-word)}
  .links .main{color:var(--light);border-color:var(--light)}

  .view{position:absolute;inset:0;z-index:var(--layer-home-view);display:grid;place-items:center;background:var(--color-home-veil);backdrop-filter:blur(10px);opacity:0;pointer-events:none;transition:opacity .5s}
  .view.in{opacity:1;pointer-events:auto}
  .hearing{z-index:var(--layer-home-view)}
  .card{display:flex;flex-direction:column;align-items:center;gap:16px;max-width:80%;transform:scale(.92);transition:transform .6s var(--ease-home)}
  .in .card{transform:none}
  .card img,.card video{display:block;max-height:70vh;max-width:70vw;height:auto;border-radius:var(--radius-14)}
  .card img{box-shadow:var(--shadow-home-card)}
  .card .meta{font-size:var(--font-size-13)}
  :host-context([data-motion=reduced]) :is(.front,.result,.card,.galaxy){transition:none}
`;
