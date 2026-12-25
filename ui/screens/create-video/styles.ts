import {css} from 'lit';

export const videoStyles=css`
  :host {--stage-wash:var(--video-wash)}
  main {container-type:size}
  /* Its own measure: what stands on it gives way when the composer unfolds. */
  .studio{container-type:size;position:relative;margin-left:var(--stage-offset,0px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:0 20px;min-height:0}
  .film{position:relative;isolation:isolate;flex:none;overflow:hidden;aspect-ratio:var(--ratio);--rail:min(258px,23cqw);--most:min(54cqh,540px,100cqh - 120px);--fill:.7;height:max(80px,min(var(--most),calc((100cqw - 2 * var(--rail)) * var(--fill) / var(--ratio))));border-radius:var(--radius-film);background:var(--video-film);box-shadow:var(--shadow-video);--light-1:var(--music-dream);--light-2:var(--video-blue);--light-3:var(--video-rose)}
  .film[data-rolling]{--most:min(540px,100cqh - 90px);--fill:1}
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
  @keyframes pass{to{translate:100%}}
  @keyframes breathing{50%{opacity:.4}}
  @container style(--motion:full){
    .tray{animation:rise .55s var(--ease-motion)}
    .near button,.tips article{animation:rise .55s var(--ease-motion) backwards;animation-delay:calc(var(--n,0)*90ms)}
    .beat{animation:rise .6s var(--ease-motion) backwards;animation-delay:calc(var(--n)*130ms)}
    .pass::before{animation:pass var(--secs) linear infinite}
    .working span{animation:breathing 1.6s ease-in-out infinite}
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
  .start-image {object-fit:contain;max-width:68%;max-height:min(100cqh - 130px,620px);border-radius:var(--radius-film)}
  .copy{background:radial-gradient(closest-side,color-mix(in srgb,var(--color-on-accent) 30%,transparent),transparent) center/min(150%,560px) 200px no-repeat;word-break:keep-all;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;text-align:center;font-size:var(--font-size-create-body);padding:12px}
  .copy h2{margin:0;letter-spacing:-.02em;font-size:var(--font-size-film);font-weight:700}
  .copy span{opacity:.72}
  .meta{z-index:var(--layer-film-words);position:absolute;bottom:22px;left:62px;right:62px;display:flex;justify-content:space-between;gap:6px;opacity:.46;font-weight:630;font-size:var(--font-size-12);white-space:nowrap}
  .meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .corner{position:absolute;width:22px;height:22px;border-top:2px solid;border-left:2px solid;border-start-start-radius:var(--radius-8);z-index:var(--layer-film-words);--in:calc(28px - var(--focus,0)*12px);opacity:calc(.28 + var(--focus,0)*.3)}
  .corner:nth-child(2){left:var(--in);top:var(--in)}
  .corner:nth-child(3){right:var(--in);top:var(--in);transform:rotate(90deg)}
  .corner:nth-child(4){right:var(--in);bottom:var(--in);transform:rotate(180deg)}
  .corner:nth-child(5){left:var(--in);bottom:var(--in);transform:rotate(270deg)}
  .film[data-focused] .corner{border-color:var(--color-accent);opacity:1}
  .film[data-rolling] .corner{border-color:var(--video-record);opacity:1}
  .ideas button:hover{color:var(--color-accent)}
  @container (max-height:430px){
    .studio :is(.ideas,.copy,.meta,.finish){display:none}
    .film{--most:calc(100cqh - 60px)}
    .start-image{max-height:calc(100cqh - 60px)}
  }
  @container (max-height:250px){.studio>*{visibility:hidden}}
  .studio:has(.screening) {--under:104px;padding-top:56px}
  main:has(>awiw-comfy-off[data-on]) .studio:has(.screening) {padding-bottom:50px}
  .studio:has(.screening):has(awiw-progress) {--under:158px}
  .screening {width:100%;display:grid;justify-items:center;gap:12px}
  .screening:fullscreen {background:var(--color-on-accent);padding-bottom:18px}
  .screening video {height:max(80px,calc(100cqh - var(--under)));max-width:min(72cqw,calc(100cqw - 2 * min(258px,14cqw)));object-fit:contain;cursor:pointer;border-radius:var(--radius-8)}
  .screening:fullscreen {align-content:center}
  .screening:fullscreen video {height:calc(100vh - 80px);max-width:100vw}
  .screening:fullscreen .result-actions {display:none}
  .transport {display:flex;align-items:center;gap:10px;width:min(100%,680px);font-size:var(--font-size-13);font-variant-numeric:tabular-nums}
  .transport button {width:32px;height:32px}
  .transport :is(button:hover,[aria-pressed=true]) {color:var(--color-accent)}
  .transport input {min-width:0;width:72px;padding:0}
  .transport [data-seek] {flex:1}
  .finish {display:flex;align-items:baseline;gap:12px;padding:4px 0;font-size:var(--font-size-16);font-weight:var(--weight-bold);letter-spacing:-.03em;color:var(--color-accent)}
  .finish b {transition:transform var(--duration-base) var(--ease-motion)}
  .finish:hover b {transform:translateX(6px)}
  .finish small {font-size:var(--font-size-12);font-weight:500;letter-spacing:0;color:var(--create-muted)}
  /* The pictures at the left of the words. */
  .ask{padding-left:20px}
  .cards{position:relative;flex:none;width:58px;height:52px;color:var(--create-muted)}
  .cards span{position:absolute;left:11px;top:3px;width:36px;height:46px;display:grid;place-items:center;overflow:hidden;border-radius:var(--radius-8);background:color-mix(in srgb,var(--create-paper) 11%,var(--create-panel));outline:1px solid var(--create-panel);transition:transform .45s var(--ease-motion),color var(--duration-fast)}
  .cards :is(img,video){width:100%;height:100%;object-fit:cover}
  .cards span:nth-last-of-type(1){transform:rotate(4deg)}
  .cards span:nth-last-of-type(2){transform:rotate(-9deg) translateX(-5px)}
  .cards span:nth-last-of-type(3){transform:rotate(14deg) translateX(8px)}
  .cards:is(:hover,:focus-visible,[aria-expanded=true]){color:var(--create-paper)}
  .cards:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(1){transform:rotate(8deg) translate(4px,-2px)}
  .cards:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(2){transform:rotate(-14deg) translateX(-10px)}
  .cards:is(:hover,:focus-visible,[aria-expanded=true]) span:nth-last-of-type(3){transform:rotate(22deg) translateX(14px)}
  .cards svg{width:15px}
  .cards b{position:absolute;right:-2px;top:-3px;min-width:18px;height:18px;padding:0 5px;border-radius:var(--radius-pill);background:var(--create-paper);color:var(--color-on-accent);font-size:var(--font-size-11);line-height:18px;text-align:center}
  .sentence{padding-left:90px;padding-right:18px}
  .tools{display:flex;gap:22px;margin-left:auto}
  .tools button{height:35px;font-size:var(--font-size-create-add);color:var(--create-muted);transition:color var(--duration-fast),opacity var(--duration-base)}
  .tools button:is(:hover:enabled,[aria-expanded=true]){color:var(--create-paper)}
  .sentence:has(.dial:is(:hover,:has(:focus-visible))) .tools{opacity:.22}
  /* Split into moves: a line as long as the video, with a light passing over it in the real time. */
  .beats{position:relative;display:flex;gap:18px;margin:14px 28px 12px 90px;transition:opacity var(--duration-base)}
  .beats[data-busy]{opacity:.5}
  .beat{display:grid;gap:5px;align-content:start;min-width:0;padding-top:13px;position:relative}
  .beat::before{content:'';position:absolute;inset:0 0 auto;height:3px;border-radius:var(--radius-pill);background:var(--create-line);transition:background var(--duration-base)}
  .beat:focus-within::before{background:var(--create-word)}
  .beat small{font-size:var(--font-size-12);color:var(--create-muted);font-variant-numeric:tabular-nums}
  .beat textarea{border:0;outline:0;background:none;padding:0;resize:none;field-sizing:content;font-size:var(--font-size-16);font-weight:600;line-height:1.45;letter-spacing:-.015em;word-break:keep-all;overflow:hidden}
  .pass{position:absolute;left:0;right:0;top:0;height:3px;overflow:hidden;border-radius:var(--radius-pill);pointer-events:none}
  .pass::before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent 0,var(--create-word) 14%,transparent 14.4%);translate:-14%}
  .sent{margin:0 28px 10px 90px;max-height:18cqh;overflow:auto;scrollbar-width:none;color:var(--create-muted);font-size:var(--font-size-13);line-height:1.6;user-select:text}
  .notice{display:flex;align-items:center;flex-wrap:wrap;gap:6px 18px;padding:0 28px 18px 90px;margin-top:-8px;font-size:var(--font-size-13);line-height:1.5;color:var(--create-muted)}
  .notice span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
  .dock[data-resting] .notice{margin-top:0}
  .notice button{color:var(--create-paper);font-weight:650}
  .notice button:hover{color:var(--color-accent)}
  /* The pictures and the ideas, unfolded in the box. */
  .tray{padding:18px 28px 8px;max-height:calc(100cqh - 330px);overflow:auto;scrollbar-width:none;font-size:var(--font-size-create-how)}
  .tray header{display:flex;align-items:center;gap:22px;min-height:32px;margin-bottom:12px;color:var(--create-muted)}
  .tray header .shut{font-size:var(--font-size-20)}
  .tray header button:hover:enabled{color:var(--create-paper)}
  .tray header i{flex:1}
  .tray header :is(button,label){white-space:nowrap}
  .tray header select{height:32px;padding-block:0;border:0;background-color:var(--create-line);max-width:190px}
  .tray strong{color:var(--create-paper);font-size:var(--font-size-create-add)}
  .tray .choices{--choices-on:var(--create-word)}
  .tray p{margin:4px 0 10px;color:var(--create-muted)}
  .put{display:flex;gap:28px;align-items:start}
  .slots{display:flex;gap:12px;flex:0 1 auto;max-width:66%;overflow-x:auto;scrollbar-width:none}
  .slot{position:relative;flex:none;width:104px;text-align:center;color:var(--create-muted);font-size:var(--font-size-create-tile)}
  .slot>:first-child{display:block;width:100%}
  .slot :is(img,video,i:not(.stage-icon)){display:grid;place-items:center;width:100%;height:min(132px,15cqh);object-fit:cover;border-radius:var(--radius-12);margin-bottom:7px;background:var(--create-line);font-style:normal;font-size:var(--font-size-20);transition:background var(--duration-fast)}
  .slot>button:hover i:not(.stage-icon){background:color-mix(in srgb,var(--create-paper) 17%,transparent)}
  .slot[data-aim]{color:var(--create-paper)}
  .slot :is(.off,.turn button){height:24px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--color-on-accent) 72%,transparent);color:var(--create-paper)}
  .slot .off{position:absolute;right:5px;top:5px;width:24px}
  .slot .turn{position:absolute;left:0;right:0;top:calc(min(132px,15cqh) - 32px);display:flex;justify-content:center;gap:6px}
  .slot .turn button{width:26px}
  .slot .turn button:disabled{opacity:.3}
  .slot :is(.off,.turn){opacity:0;transition:opacity var(--duration-fast)}
  .slot:is(:hover,:focus-within) :is(.off,.turn){opacity:1}
  .near{flex:1;min-width:0;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:3px 0 0 28px;margin-top:-3px;border-left:1px solid var(--create-line)}
  .near img{display:block;height:min(132px,15cqh);aspect-ratio:1;object-fit:cover;border-radius:var(--radius-12);filter:brightness(.72);transition:filter var(--duration-base),translate .45s var(--ease-motion)}
  .near button{flex:none}
  .near button:is(:hover,:focus-visible) img{filter:none;translate:0 -3px}
  .tray input.say{width:100%;height:38px;margin-top:12px;padding:0 14px;border:0;background:var(--create-line);font-size:var(--font-size-14)}
  .tips{display:grid;grid-template-columns:repeat(3,1fr);gap:20px 30px;padding:18px 0 10px;transition:opacity var(--duration-base)}
  .tips[data-busy=true]{opacity:.45}
  .tips p{grid-column:1/-1}
  .tips article>button{display:grid;gap:6px;width:100%;align-content:start;text-align:left;color:var(--create-muted);font-size:var(--font-size-14);line-height:1.55;word-break:keep-all;transition:color var(--duration-fast),translate .4s var(--ease-motion)}
  .tips article>button>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;overflow:hidden}
  .tips b{color:var(--create-paper);font-size:var(--font-size-create-choice);letter-spacing:-.015em;transition:color var(--duration-fast)}
  .tips article>button:hover:enabled{translate:0 -3px;color:var(--create-paper)}
  .tips article>button:hover:enabled b{color:var(--create-word)}
  .tips small{display:flex;gap:14px;margin-top:8px;color:var(--create-muted);font-size:var(--font-size-12)}
  .tips .fix:hover{color:var(--create-paper)}
  /* Settings: the length comes first and is slid the most. */
  .parameters .length .slider{width:170px}
  .settings-pane .hint{color:var(--create-muted);font-size:var(--font-size-12)}
  .results{display:flex;flex-direction:column;gap:2px;position:absolute;left:calc(var(--work-inset) - var(--stage-offset,0px));top:70px;max-width:14%;max-height:calc(100% - 84px);overflow:auto;font-size:var(--font-size-12);scrollbar-width:thin}
  .results>.rail-result:not(.rail-title~*){width:104px}
  dialog a{color:var(--create-mint)}
  .lora-row{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;font-size:var(--font-size-12)}
  dialog label{display:inline-flex;align-items:center;gap:7px;max-width:100%;margin:6px}
  dialog[data-media],dialog[data-notice]{max-width:min(92vw,620px);max-height:80vh;overflow:auto;border:1px solid var(--create-line);padding:24px;background:var(--create-panel);color:var(--create-paper);border-radius:var(--radius-16);box-shadow:var(--shadow-create-dock)}
  dialog[data-media]::backdrop,dialog[data-notice]::backdrop{background:color-mix(in srgb,var(--color-on-accent) 68%,transparent)}
  dialog[data-media] select{max-width:min(360px,62vw)}
  dialog[data-media] label{flex-wrap:wrap}
  dialog[data-media] audio,dialog[data-media] video{max-width:100%;max-height:42vh}
  dialog[data-media] button,dialog[data-notice] button{padding:8px 12px;border-radius:var(--radius-8);background:var(--create-line);margin:5px}
  @media(max-width:800px){.film{--rail:4cqw}.ideas{max-width:90%}.results{max-width:21%}.copy h2{font-size:var(--font-size-20)}.meta{display:none}.tools{margin-left:0}}
`;
