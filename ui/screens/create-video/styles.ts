import {css} from 'lit';

export const videoStyles=css`
  :host {--stage-wash:var(--video-wash);--stage-height:calc(100vh - 134px)}
  .studio{container-type:inline-size;position:relative;margin-left:var(--stage-offset,0px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:0 20px 8px;min-height:0;transition:filter var(--duration-base)}
  .studio[inert]{filter:blur(6px) brightness(.58)}
  .modes{position:absolute;top:22px;display:flex;gap:26px}
  .modes button{height:32px;color:var(--create-dim);font-weight:520}
  .modes button[aria-pressed=true]{color:var(--create-paper);border-bottom:1px solid}
  .modes small,.unfold{color:var(--color-accent);font-weight:700}
  .modes small{font-size:var(--font-size-create-small)}
  .film{position:relative;isolation:isolate;flex:none;overflow:hidden;aspect-ratio:var(--ratio);--rail:min(258px,23cqw);--most:min(44vh,520px);--fill:.7;height:max(80px,min(var(--most),calc(var(--stage-height) - 210px),calc((100cqw - 2 * var(--rail)) * var(--fill) / var(--ratio))));border-radius:var(--radius-film);background:var(--video-film);box-shadow:var(--shadow-video);--light-1:var(--music-dream);--light-2:var(--video-blue);--light-3:var(--video-rose)}
  .film[data-rolling]{--most:100vh;--fill:1}
  /* A viewfinder. Out of focus while empty: the light sharpens and the corners close in as the scene is written (--focus),
     lock in lime once there is enough, and turn red while a take is made. The red dot blinks while the camera is ready. */
  .film .lights{filter:blur(calc(36px + (1 - var(--focus,0))*24px));opacity:calc(.38 + var(--focus,0)*.16)}
  .film:before,.film[data-rolling]:after{content:'';position:absolute;inset:0;z-index:var(--layer-film-shine);pointer-events:none}
  .film:before{translate:-100%;background:linear-gradient(100deg,transparent 35%,color-mix(in srgb,var(--create-paper) 6%,transparent) 50%,transparent 65%)}
  .film[data-rolling]:after{bottom:auto;height:24%;translate:0 -100%;background:var(--video-scan)}
  .film[data-rolling] .lights{filter:blur(96px)}
  .rec{display:flex;align-items:center;gap:7px}
  .rec:before{content:'';flex:none;width:7px;height:7px;border-radius:var(--radius-pill);background:currentColor}
  .rec[data-ready]:before{background:var(--video-record)}
  .film[data-rolling] .rec:before{background:var(--video-record);box-shadow:var(--shadow-record)}
  @keyframes shine{to{translate:100%}}
  @keyframes scan{to{translate:0 340%}}
  @keyframes blink{50%{opacity:.2}}
  @keyframes lock{40%{scale:.82}}
  @container style(--motion:full){
    .pile,.motion,.motion-source{animation:rise .6s var(--ease-motion)}
    .picture-strip,.picture-strip div button{animation:rise .55s var(--ease-motion) backwards}
    .start-image{animation:settle 1.1s var(--ease-motion)}
    .film{transform:perspective(1200px) rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg));transition:height .8s var(--ease-motion),aspect-ratio .8s var(--ease-motion),transform .6s var(--ease-motion)}
    .film:before{animation:shine 5s var(--ease-motion) infinite}
    .film[data-rolling]:after{animation:scan 2.6s linear infinite}
    .film[data-focused] .corner{animation:lock .5s var(--ease-motion)}
    .rec[data-ready]:before{animation:blink 1.6s steps(2) infinite}
    .film[data-rolling] .rec:before{animation:glowing 1.2s ease-in-out infinite}
    .corner{transition:inset .7s var(--ease-motion),border-color .5s,opacity .5s}
  }
  .copy{z-index:var(--layer-film-words);position:absolute;inset:0;width:100%;height:100%}
  .start-image {object-fit:contain;min-height:0;width:68%;height:calc(100% - 84px);margin-top:62px;border-radius:var(--radius-film)}
  .copy{background:radial-gradient(closest-side,color-mix(in srgb,var(--color-on-accent) 30%,transparent),transparent) center/min(150%,560px) 200px no-repeat;word-break:keep-all;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;text-align:center;font-size:var(--font-size-create-body);padding:12px}
  .copy h2{margin:0;letter-spacing:-.02em;font-size:var(--font-size-film);font-weight:700}
  .copy span{opacity:.72}
  .meta{z-index:var(--layer-film-words);position:absolute;bottom:22px;left:52px;right:52px;display:flex;justify-content:space-between;gap:6px;opacity:.46;font-weight:630;font-size:var(--font-size-12);white-space:nowrap}
  .meta span,.hint{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .corner{position:absolute;width:22px;height:22px;border-top:2px solid;border-left:2px solid;border-start-start-radius:var(--radius-8);z-index:var(--layer-film-words);--in:calc(28px - var(--focus,0)*12px);opacity:calc(.28 + var(--focus,0)*.3)}
  .corner:nth-child(2){left:var(--in);top:var(--in)}
  .corner:nth-child(3){right:var(--in);top:var(--in);transform:rotate(90deg)}
  .corner:nth-child(4){right:var(--in);bottom:var(--in);transform:rotate(180deg)}
  .corner:nth-child(5){left:var(--in);bottom:var(--in);transform:rotate(270deg)}
  .film[data-focused] .corner{border-color:var(--color-accent);opacity:1}
  .film[data-rolling] .corner{border-color:var(--video-record);opacity:1}
  .ideas button:hover,.source:hover,summary:hover{color:var(--color-accent)}
  .pile{position:absolute;bottom:14px;display:flex;align-items:center;gap:18px;white-space:nowrap}
  .pile>button:first-child{display:flex;align-items:center;gap:16px;color:var(--create-paper)}
  .pile>button:last-of-type{color:var(--create-dim);font-size:var(--font-size-13)}
  .pile b{font-weight:600}
  .pile span:has(img){position:relative;width:86px;height:50px}
  .pile img{position:absolute;left:14px;top:4px;width:60px;height:42px;object-fit:cover;border-radius:var(--radius-4);box-shadow:var(--shadow-video);transition:transform var(--duration-slow)}
  .pile img:nth-of-type(1){transform:rotate(-10deg) translateX(-12px)}
  .pile img:nth-of-type(2){transform:rotate(5deg) translateX(10px)}
  .pile img:nth-of-type(3){transform:rotate(-2deg)}
  .pile>button:hover img:nth-of-type(1){transform:rotate(-16deg) translateX(-24px)}
  .pile>button:hover img:nth-of-type(2){transform:rotate(11deg) translateX(22px)}
  .pile>button:hover img:nth-of-type(3){transform:translateY(-4px)}
  .picture-strip{position:absolute;bottom:14px;left:0;right:0;min-width:0;font-size:var(--font-size-13)}
  .picture-strip nav,.picture-strip p{width:min(880px,100% - 120px);margin:0 auto}
  .picture-strip nav{display:flex;gap:20px;color:var(--create-dim)}
  .picture-strip i{flex:1}
  .picture-strip p{height:142px;display:grid;align-items:center;color:var(--create-muted)}
  .picture-strip div{display:flex;gap:10px;padding:16px max(60px,50% - 440px) 8px;overflow-x:auto;scrollbar-width:none;mask-image:linear-gradient(90deg,transparent,var(--create-paper) 9% 91%,transparent)}
  .picture-strip div button{flex:none;transition:transform var(--duration-base),filter var(--duration-base)}
  .picture-strip img{height:118px;display:block;border-radius:var(--radius-4)}
  .picture-strip div button:hover{transform:translateY(-6px)}
  .picture-strip div:has(button:hover) button:not(:hover){filter:brightness(.5)}
  .studio:has(.picture-strip){padding-block:58px 178px}
  .studio:has(.picture-strip) .ideas{display:none}
  .studio:has(.picture-strip) .film{--most:min(44vh,520px,calc(var(--stage-height) - 270px))}
  .pile>button:hover,.picture-strip nav button:hover,.picture-strip [aria-pressed=true],.transport [aria-pressed=true]{color:var(--color-accent)}
  .studio:has(.screening) {--under:198px;padding-top:56px}
  main:has(>awiw-comfy-off[data-on]) .studio:has(.screening) {--under:240px;padding-bottom:50px}
  .studio:has(.screening):has(awiw-progress) {--under:248px}
  .screening {width:100%;display:grid;justify-items:center;gap:12px}
  .screening:fullscreen {background:var(--color-on-accent);padding-bottom:18px}
  .screening video {height:max(80px,calc(var(--stage-height) - var(--under)));max-width:min(72cqw,calc(100cqw - 2 * min(258px,14cqw)));object-fit:contain;cursor:pointer;border-radius:var(--radius-8)}
  .screening:fullscreen {align-content:center}
  .screening:fullscreen video {height:calc(100vh - 80px);max-width:100vw}
  .screening:fullscreen .result-actions {display:none}
  .transport {display:flex;align-items:center;gap:10px;width:min(100%,680px);font-size:var(--font-size-13);font-variant-numeric:tabular-nums}
  .transport button {width:32px;height:32px}
  .transport button:hover {color:var(--color-accent)}
  .transport input {min-width:0;width:72px;padding:0}
  .transport [data-seek] {flex:1}
  .finish {display:flex;align-items:baseline;gap:12px;padding:4px 0;font-size:var(--font-size-16);font-weight:var(--weight-bold);letter-spacing:-.03em;color:var(--color-accent)}
  .finish b {transition:transform var(--duration-base) var(--ease-motion)}
  .finish:hover b {transform:translateX(6px)}
  .finish small {font-size:var(--font-size-12);font-weight:500;letter-spacing:0;color:var(--create-muted)}
  .line{display:flex;align-items:flex-start;padding-left:16px}
  .line .prompt{flex:1;min-width:0;width:auto;margin-left:0}
  /* A small hand of picture cards. It opens like the pile of pictures on the empty stage. */
  .materials{position:relative;flex:none;width:44px;height:34px;margin:4px 10px 0 -4px;color:var(--create-dim)}
  .materials span{position:absolute;left:11px;top:3px;width:22px;height:28px;display:grid;place-items:center;overflow:hidden;border:1px solid;border-radius:var(--radius-4);background:var(--create-panel);transition:transform var(--duration-base) var(--ease-motion),color var(--duration-base)}
  .materials span:nth-last-of-type(1){transform:rotate(5deg)}
  .materials span:nth-last-of-type(2){transform:rotate(-9deg) translateX(-4px)}
  .materials span:nth-last-of-type(3){transform:rotate(15deg) translateX(6px)}
  .materials:is(:hover,:focus-visible,[aria-expanded=true]){color:var(--color-accent)}
  .materials:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(1){transform:rotate(9deg) translate(4px,-2px)}
  .materials:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(2){transform:rotate(-15deg) translateX(-8px)}
  .materials:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(3){transform:rotate(24deg) translateX(12px)}
  .materials svg{width:9px;height:9px}
  .materials :is(img,video),.references figure>:is(img,video){width:100%;height:100%;object-fit:cover}
  .references figure>:is(img,video,i){border-radius:var(--radius-8);background:var(--create-line)}
  .references figure>i{display:grid;place-items:center}
  .materials b{position:absolute;right:-4px;bottom:-3px;min-width:16px;padding:0 4px;border-radius:var(--radius-pill);font-size:var(--font-size-11);line-height:16px;color:var(--color-on-accent);background:var(--create-paper)}
  .references fieldset{padding:0 6px 16px;font-size:var(--font-size-13);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px 28px}
  .references section:first-child,.references .words{grid-column:1/-1}
  .references header{display:flex;align-items:center;gap:14px}
  .references section>div{display:flex;flex-wrap:wrap;gap:12px}
  .references section>div:has(figure){margin-top:10px}
  .references .source{gap:14px;padding:0;background:none;color:var(--create-muted)}
  .references .source button:hover{color:var(--color-accent)}
  .references h4{margin:0;font-size:var(--font-size-13);font-weight:600}
  .references h4 small{margin-left:6px;font-weight:500;color:var(--create-muted)}
  .references figure{margin:0;width:104px}
  .references figure>:is(img,video,i){height:104px}
  .references figcaption{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:6px;font-size:var(--font-size-11);color:var(--create-muted)}
  .references figure nav{display:flex;justify-content:space-between}
  .references figure nav button{width:28px;height:26px;color:var(--create-muted)}
  .references figure nav button:last-child{margin-left:auto}
  .references figure nav button:hover:enabled{color:var(--color-accent)}
  .references .words{display:flex;align-items:center;gap:12px;white-space:nowrap}
  .references .words input{flex:1;min-width:0}
  .results{display:flex;flex-direction:column;gap:2px;position:absolute;left:calc(var(--work-inset) - var(--stage-offset,0px));top:70px;max-width:14%;max-height:calc(100% - 84px);overflow:auto;font-size:var(--font-size-12);scrollbar-width:thin}
  .results>.rail-result:not(.rail-title~*){width:104px}
  dialog a{color:var(--create-mint)}
  .motion,.source,.lora-row{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;font-size:var(--font-size-12)}
  .motion-source{display:flex;gap:8px;align-items:center;padding:6px 16px;font-size:var(--font-size-12)}
  .motion-source input{flex:1;min-width:0}
  .motion{max-height:12vh;overflow:auto}
  .source{padding:6px 9px;background:var(--create-line);border-radius:var(--radius-8)}
  .source button{cursor:pointer}
  .actions{display:flex;align-items:center;padding:6px 8px 12px 16px;gap:6px;font-size:var(--font-size-13)}
  .actions label{color:var(--create-muted);margin-left:10px}
  .actions select{color:var(--create-paper);border:none;background:transparent;padding:0;appearance:none;max-width:130px;font-weight:600}
  option{background:var(--create-panel)}
  .hint{flex:1;margin:0 16px;max-width:100%;text-align:right;color:var(--create-dim);font-size:var(--font-size-create-compact)}
  .parameters,.model-row{display:flex;align-items:center;justify-content:space-around;min-height:132px;font-size:var(--font-size-11);font-weight:600;color:var(--create-muted);flex-wrap:wrap;gap:8px;padding:12px 4px}
  .parameters>div{display:grid;justify-items:center;align-content:start;gap:6px;min-width:110px;min-height:102px}
  @container(min-width:710px){
    .parameters{padding-inline:33px;justify-content:space-between}
    .parameters>div+div{border-inline-start:1px solid var(--create-line);padding-left:12px}
  }
  .sound-mode{display:grid;justify-items:center;gap:12px;cursor:pointer}
  .sound-mode input{width:24px;height:24px;cursor:pointer}
  .parameters strong{font-weight:650;font-size:var(--font-size-20);color:var(--create-paper)}
  .parameters b input{line-height:32px;text-align:center;background:transparent;padding:0;border:none;font-size:var(--font-size-create-sheet);font-weight:700}
  .parameters section{display:flex;gap:4px}
  .parameters section button{height:58px;width:56px;display:grid;justify-items:center;align-content:center;gap:5px}
  .parameters button[aria-pressed=true]{color:var(--color-accent);border:1px solid;border-radius:var(--radius-12);background:color-mix(in srgb,var(--color-accent) 10%,transparent)}
  .parameters i{border:1px solid;border-radius:var(--radius-4)}
  .wide{width:26px;height:15px}
  .tall{width:15px;height:26px}
  .model-row{justify-content:space-between;min-height:110px;border-block:1px solid var(--create-line);padding:18px 22px}
  .model-file{flex:0 1 48%;display:grid;gap:8px;min-width:0}
  .model-file>div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .model-file>div>span,.video-mode{padding:5px 8px;border:none;border-radius:var(--radius-pill);background:var(--create-line)}
  .model-file>div>button,.add-file{display:inline-grid;place-items:center;width:32px;height:28px}
  .add-file{border:1px solid var(--create-line);border-radius:var(--radius-pill);font-size:var(--font-size-16)}
  .video-mode{margin-right:auto;align-self:flex-start}
  .model-row select:disabled{appearance:none;opacity:1;color:var(--create-muted)}
  .output-label{list-style:none;overflow-wrap:anywhere}
  .output-label::after{content:'›';float:right;color:var(--create-muted)}
  details[open] .output-label::after{transform:rotate(90deg)}
  .model-row select{max-width:100%}
  .lora-row{width:100%;overflow-wrap:anywhere}
  details{padding:12px;font-size:var(--font-size-create-compact)}
  summary{cursor:pointer;color:var(--create-paper);padding:4px 0}
  details label,dialog label{display:inline-flex;align-items:center;gap:7px;max-width:100%;margin:6px}
  details textarea{width:100%}
  dialog[data-media],dialog[data-notice]{max-width:min(92vw,620px);max-height:80vh;overflow:auto;border:1px solid var(--create-line);padding:24px;background:var(--create-panel);color:var(--create-paper);border-radius:var(--radius-16);box-shadow:var(--shadow-create-dock)}
  dialog[data-media]::backdrop,dialog[data-notice]::backdrop{background:color-mix(in srgb,var(--color-on-accent) 68%,transparent)}
  dialog[data-media] select{max-width:min(360px,62vw)}
  dialog[data-media] label{flex-wrap:wrap}
  dialog[data-ideas] textarea{display:block;width:100%;margin:12px 0}
  dialog[data-ideas] article{padding:12px 0;border-top:1px solid var(--create-line);overflow-wrap:anywhere}
  dialog[data-ideas] small{color:var(--create-muted)}
  dialog[data-media] audio,dialog[data-media] video{max-width:100%;max-height:42vh}
  dialog[data-media] button,dialog[data-notice] button,details button{padding:8px 12px;border-radius:var(--radius-8);background:var(--create-line);margin:5px}
  @container(max-width:690px){.actions{flex-wrap:wrap}.hint{min-width:80px}.parameters{gap:4px}.model-file{flex-basis:100%}}
  @media(max-height:620px){.copy span,.meta{display:none}.studio{padding-top:55px;gap:8px}}
  @media(max-width:800px){.film{--rail:4cqw}.modes{top:60px}.studio{padding-top:62px}.ideas{max-width:90%}.results{max-width:21%}.copy h2{font-size:var(--font-size-20)}.meta{display:none}}
`;
