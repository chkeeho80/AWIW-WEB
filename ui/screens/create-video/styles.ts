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
  .film{position:relative;isolation:isolate;flex:none;overflow:hidden;aspect-ratio:var(--ratio);--rail:min(258px,23cqw);height:max(80px,min(44vh,520px,calc(var(--stage-height) - 210px),calc((100cqw - 2 * var(--rail)) * .7 / var(--ratio))));border-radius:var(--radius-film);background:var(--video-film);box-shadow:var(--shadow-video);transition:height var(--duration-slow),transform var(--duration-slow)}
  @media(prefers-reduced-motion:no-preference){.film{transform:perspective(1200px) rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg))}}
  .copy,.glow{position:absolute;inset:0;width:100%;height:100%}
  .start-image {object-fit:contain;min-height:0;width:68%;height:calc(100% - 78px);margin-top:56px;border-radius:var(--radius-film)}
  .glow{background:var(--create-sheen),var(--video-light);animation:drift 12s ease-in-out alternate infinite}
  @keyframes drift{from{transform:scale(1.12) translate(-3%,3%)}to{transform:scale(1.17) translate(4%,-5%)}}
  :host-context([data-motion=reduced]) .glow{animation:none}
  @media(prefers-reduced-motion:reduce){.glow{animation:none}}
  .copy{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;text-align:center;font-size:var(--font-size-create-body);padding:12px}
  .copy h2{margin:0;letter-spacing:-.02em;font-size:var(--font-size-film);font-weight:700}
  .copy span{opacity:.72}
  .meta{position:absolute;bottom:22px;left:52px;right:52px;display:flex;justify-content:space-between;gap:6px;opacity:.46;font-weight:630;font-size:var(--font-size-12);white-space:nowrap}
  .meta span,.hint,.results button{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .corner{position:absolute;width:22px;height:22px;border-top:2px solid;border-left:2px solid;border-start-start-radius:var(--radius-8);opacity:.28}
  .corner:nth-child(2){left:28px;top:28px}
  .corner:nth-child(3){right:28px;top:28px;transform:rotate(90deg)}
  .corner:nth-child(4){right:28px;bottom:28px;transform:rotate(180deg)}
  .corner:nth-child(5){left:28px;bottom:28px;transform:rotate(270deg)}
  .ideas button:hover,.results button:hover,.results button[aria-pressed=true],.source:hover,summary:hover,.film-tools button:hover{color:var(--color-accent)}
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
  .studio:has(.picture-strip) .film{height:max(80px,min(44vh,520px,calc(var(--stage-height) - 270px),calc((100cqw - 2 * var(--rail)) * .7 / var(--ratio))))}
  .pile>button:hover,.picture-strip nav button:hover,.picture-strip [aria-pressed=true],.transport [aria-pressed=true]{color:var(--color-accent)}
  .screening {width:68%;height:calc(100% - 182px);display:grid;grid-template-rows:minmax(0,1fr) auto;justify-items:center;gap:12px}
  .screening:fullscreen {background:var(--color-on-accent);padding-bottom:18px}
  .screening video {height:100%;width:100%;object-fit:contain;cursor:pointer}
  .transport {display:flex;align-items:center;gap:10px;width:min(100%,680px);font-size:var(--font-size-13);font-variant-numeric:tabular-nums}
  .transport button {width:32px;height:32px}
  .transport button:hover {color:var(--color-accent)}
  .transport input {min-width:0;width:72px;padding:0}
  .transport [data-seek] {flex:1}
  .ref-menu summary {cursor:pointer;padding:6px 10px}
  .ref-menu>div {display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:wrap}
  .results video {display:block;width:100%;max-height:96px;object-fit:contain;border-radius:var(--radius-8);margin-bottom:6px}
  .results [aria-pressed=true] video {box-shadow:var(--shadow-ring-accent)}
  .results .other {display:flex;gap:8px;align-items:center;margin:12px 0;width:100%}
  .other span {min-width:0;overflow:hidden;text-overflow:ellipsis}
  .other small {display:block;color:var(--create-muted)}
  .other video {flex:none;width:40px;height:40px;object-fit:cover}
  .results{position:absolute;left:18px;top:68px;max-width:14%;max-height:calc(100% - 82px);overflow:auto;font-size:var(--font-size-12);scrollbar-width:thin}
  .results div{display:grid;gap:6px;margin-bottom:10px;padding:9px;background:var(--create-surface);border-radius:var(--radius-12);overflow-wrap:anywhere}
  .results button{max-width:100%;min-width:0;text-align:left}
  .results a,dialog a{color:var(--create-mint)}
  .film-tools,.refs,.motion,.source,.lora-row{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;font-size:var(--font-size-12)}
  .motion-source{display:flex;gap:8px;align-items:center;padding:6px 16px;font-size:var(--font-size-12)}
  .motion-source input{flex:1;min-width:0}
  .refs,.motion{max-height:12vh;overflow:auto}
  .refs span,.source,.film-tools button{padding:6px 9px;background:var(--create-line);border-radius:var(--radius-8)}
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
  .model-file span,.video-mode{padding:5px 8px;border:none;border-radius:var(--radius-pill);background:var(--create-line)}
  .model-file select{min-width:0;width:100%;padding:4px 0;border:none;background:transparent;justify-self:start;font-size:var(--font-size-12)}
  .model-file button,.add-file{display:inline-grid;place-items:center;width:32px;height:28px}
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
  .archive{text-align:center;margin-bottom:20px}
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
