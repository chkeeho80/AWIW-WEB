import {css} from 'lit';

export const styles=css`
  :host{--stage-wash:var(--character-room);--work-inset:max(69px,calc(var(--sidebar-width,0px) + 18px))}
  .stage {position:relative;min-height:0;isolation:isolate}
  .scene,.scene canvas {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .scene {mask-image:linear-gradient(to bottom,currentColor 88%,transparent)}
  .cs-stage-spot {position:absolute;left:50%;transform:translateX(-50%);top:12%;bottom:8%;width:120px;pointer-events:none}
  .who .cs-stage-spot {left:33%;bottom:max(55px,8.4%);top:max(64px,calc(91.6% - max(620px,67%)))}
  .words {--focus-gap:-2px;position:absolute;left:52%;width:min(640px,44%);top:calc(50% + 11px);transform:translateY(-50%);max-height:calc(100% - 132px);overflow:auto;scrollbar-width:thin}
  small,.settings b {color:var(--character-warm);font-size:var(--font-size-12);font-weight:600;letter-spacing:.04em}
  h2 {font-weight:700;letter-spacing:-.01em;font-size:var(--font-size-create-sheet);line-height:1.24;margin:6px 0;overflow-wrap:anywhere}
  p {color:var(--create-muted);font-size:var(--font-size-13);line-height:1.6;margin:8px 0}
  .sentence {word-break:keep-all;text-wrap:pretty;font-size:var(--font-size-character);font-weight:500;line-height:1.62;letter-spacing:-.01em;margin:22px 0 0}
  .sentence span {display:inline-block;font-size:var(--font-size-16);line-height:1.55;color:var(--create-muted)}
  .sentence button {font:inherit;padding-inline:1px;font-weight:650;letter-spacing:inherit;border-bottom:1px solid var(--create-dim);line-height:1.35}
  .sentence button:hover,.sentence button[aria-pressed=true],.strip button[aria-pressed=true] {color:var(--character-warm);border-color:currentColor}
  .console {width:min(920px,calc(100% - 80px));justify-self:center;margin-bottom:22px;padding:10px 12px;min-height:126px;max-height:43vh;overflow:auto;scrollbar-width:thin;border-radius:var(--radius-create-dock);background:var(--create-panel);box-shadow:var(--shadow-create-dock);border:1px solid var(--create-line);font-size:var(--font-size-create-compact)}
  .entry,.foot,.tray,.weight,.notes {display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .console button:not(.run),.console select,.tray button,.sheet button:not(:has(img)),.settings button,.waiting button,.use a,.foot a:not(.run),.pair {border-radius:var(--radius-pill);background:var(--create-line);padding:6px 12px;min-height:28px;color:var(--create-paper);font-size:var(--font-size-create-compact)}
  .pair {display:flex;align-items:center;padding:0;gap:0}
  .pair button[aria-pressed=false] {background:transparent;color:var(--create-muted)}
  .chips button[aria-pressed=true],.tray button[aria-pressed=true],.notes button[aria-pressed=true],.archive button[aria-pressed=true] {outline:1px solid var(--character-warm)}
  .chips {--focus-gap:-2px;display:flex;align-items:center;overflow-x:auto;scrollbar-width:thin;white-space:nowrap;padding:2px;gap:5px}
  .chips select {border:0;min-width:88px;max-width:160px}
  .chips button {flex:none}
  option{background:var(--create-panel)}
  .space {flex:1}
  .entry {min-height:36px;padding-inline:5px;flex-wrap:nowrap}
  .entry label {display:flex;align-items:center;gap:12px;flex:1;min-width:0;color:var(--create-muted)}
  .entry input,.entry textarea {flex:1;min-width:0;background:transparent;border:none;padding:6px}
  .entry textarea {flex:2;resize:vertical;white-space:pre;scrollbar-width:thin}
  .foot {justify-content:flex-end;color:var(--create-muted);min-height:36px}
  .foot .run {width:auto;min-width:148px;padding:0 17px;color:var(--color-on-accent)}
  [role=alert] {color:var(--color-danger);overflow-wrap:anywhere}
  .foot [role=alert] {max-width:40%;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
  .settings {display:grid;gap:8px;margin-top:12px;grid-template-columns:repeat(2,minmax(0,1fr));font-size:var(--font-size-create-body)}
  .settings>*:not(button){grid-column:1/-1}
  .settings textarea,.words textarea {width:100%;resize:vertical;margin-top:6px;font-size:var(--font-size-14);line-height:1.5}
  .weight span {max-width:100%;overflow-wrap:anywhere}
  .sheet {background:var(--create-sheet);border:1px solid var(--create-line);box-shadow:var(--shadow-create-sheet);color:var(--create-paper);width:min(600px,92vw);max-height:86vh;border-radius:var(--radius-24);padding:22px}
  .sheet::backdrop {background:color-mix(in srgb,var(--color-base) 70%,transparent)}
  .sheet form {float:right}
  .sheet:has(.picture) {width:min(1200px,94vw)}
  .picture {clear:both;overflow:auto;max-height:70vh;text-align:center}
  .picture button {padding:0;cursor:zoom-in}
  .picture img {display:block;max-width:84vw;max-height:68vh;object-fit:contain}
  .picture [aria-pressed=true] {cursor:zoom-out}
  .picture [aria-pressed=true] img {max-width:none;max-height:none}
  .settings,.words,.finder,.sheet {overflow-wrap:anywhere}
  .words audio {width:100%}
  .heard strong {font-size:var(--font-size-character)}
  .heard h3 {color:var(--character-warm)}
  .heard p {font-size:var(--font-size-18)}
  .stage:not(.who)::before {content:'';position:absolute;inset:0;background:var(--character-light)}
  .behind {position:absolute;left:4.5%;bottom:5%;font-size:var(--font-size-character-wall);font-weight:800;line-height:.84;letter-spacing:-.06em;padding-right:.08em;opacity:.32;white-space:nowrap;max-width:60%;overflow:hidden;pointer-events:none;transform-origin:0 100%}
  .room[data-at="1"] .behind {transform:scale(1.2) translate(-5%,3%);opacity:.2}
  .room[data-at="2"] .behind {transform:scale(1.5) translate(-11%,8%);opacity:.1}
  .person,.portrait,.cr-cand {position:absolute;top:22px;bottom:18px;left:44%;width:min(48%,60vh);transform:translateX(-50%);touch-action:pan-y}
  .portrait {left:30%;width:36%}
  .person {cursor:grab}
  .person .cs-stage-spot,.pick .cs-stage-spot {top:0;bottom:0}
  .pick .cs-stage-spot {left:44%}
  .cr-layer,.portrait img,.cr-cand img {position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center bottom;user-select:none;pointer-events:none}
  .cr-layer:not(.is-raw,[data-at="2"]),.cr-cand:not(.is-raw) img {mask-image:var(--character-fade)}
  .cr-layer[data-at="2"]:not(.is-raw) {mask-image:var(--character-portrait-mask);mask-composite:intersect}
  .cr-layer {opacity:0;transform:scale(var(--depth,1));transform-origin:50% 13%;filter:brightness(var(--light,1)) var(--character-shadow)}
  .cr-layer.is-raw {filter:brightness(calc(var(--light,1) * .92));border-radius:var(--radius-8)}
  .room[data-at="1"] .cr-layer[data-at="0"],.room[data-at="2"] .cr-layer:is([data-at="0"],[data-at="1"]) {--depth:2.3}
  .room[data-at="0"] .cr-layer:is([data-at="1"],[data-at="2"]),.room[data-at="1"] .cr-layer[data-at="2"] {--depth:.5}
  .room[data-side=front] .cr-layer[data-side=back],.room[data-side=back] .cr-layer[data-side=front] {--light:0}
  .room[data-at="0"] [data-at="0"].is-in,.room[data-at="2"] [data-at="2"].is-in,
  .room[data-at="1"][data-side="back"] [data-at="1"][data-side="back"].is-in,.room[data-at="1"][data-side="front"] [data-at="1"][data-side="front"].is-in,
  .room[data-at="3"][data-side="back"] [data-at="3"][data-side="back"].is-in,.room[data-at="3"][data-side="front"] [data-at="3"][data-side="front"].is-in {opacity:1}
  .room[data-at="1"] .cs-stage-spot {transform:translateX(-50%) scale(1.9)}
  .room[data-at="2"] .cs-stage-spot {transform:translateX(-50%) scale(3.4)}
  @container style(--motion:full){
    .person .cs-stage-spot {transition:transform 1.05s var(--ease-motion);transform-origin:50% 9%}
    .room:not([data-move=turn]) .cr-layer {transition:transform 1.05s var(--ease-motion),opacity .7s,filter .5s}
    .room[data-move=turn] .cr-layer:not(.is-in) {transition:filter .26s ease-in,opacity 0s .26s,transform 0s .26s}
    .room[data-move=turn] .cr-layer.is-in {transition:filter .5s ease-out .3s,opacity 0s .26s,transform 0s .26s}
    .cr-cand {transition:transform 1s var(--ease-motion),filter .8s,opacity .8s}
    .behind {transition:transform 1.1s var(--ease-motion),opacity .9s}
    .room[data-move=turn]::before {animation:dip .8s ease}
    .words,.pick-note {animation:rise .7s var(--ease-motion)}
    .tray,.sentence>span,.notes,.archive button {animation:rise .4s var(--ease-motion)}
    .finder {animation:hear .7s var(--ease-motion)}
    .scan {animation:scan 2.6s cubic-bezier(.45,0,.55,1) infinite}
  }
  /* While the view in front is made, a line of light passes down the figure again and again. */
  .scan {position:absolute;inset:4% 14% auto;height:2px;border-radius:var(--radius-pill);pointer-events:none;background:var(--character-scan);box-shadow:var(--shadow-character-scan)}
  .pick>.scan {inset-inline:36% 48%}
  @keyframes scan {0% {top:4%;opacity:0}12%,88% {opacity:1}100% {top:97%;opacity:0}}
  @keyframes dip {35% {opacity:.25}}
  @keyframes hear {from {opacity:0;translate:-24px 0}}

  .pick-note,.cr-walk {position:absolute;top:50%;transform:translateY(-50%);right:4.5%;width:min(380px,25%);max-height:calc(100% - 120px);overflow:auto;scrollbar-width:thin;overflow-wrap:anywhere}
  .pick-note {width:calc(min(420px,27%) + 12px);margin-right:-6px;padding:6px}
  .pick-note h2 {font-size:var(--font-size-character-pick)}
  .notes {margin-top:10px;gap:5px 12px;font-size:var(--font-size-12)}
  .notes button {color:var(--create-muted);padding-block:3px}
  .notes button:hover {color:var(--create-paper)}
  .notes p,.say {width:100%;margin:0}
  .say {margin-bottom:7px}
  .say button {margin-right:10px}
  .say h3 {margin:0;color:var(--create-muted);font-size:var(--font-size-12)}
  .notes strong {font-size:var(--font-size-22);color:var(--color-accent)}
  .menu {display:flex;gap:5px;flex-wrap:wrap;clear:both}
  .sent {white-space:pre-wrap;overflow-wrap:anywhere}
  .wave {display:flex;gap:3px;height:30px;align-items:center;color:var(--character-warm)}
  .wave i {width:2px;background:currentColor;border-radius:var(--radius-pill)}
  .audition {width:100%}
  .audition span:first-child {display:block;max-height:3em;overflow:auto}
  @container style(--motion:full){
    .audition[data-playing=true] i,[data-say=on] .heard i {animation:pulse .52s ease-in-out infinite alternate}
  }
  @keyframes pulse {to {transform:scaleY(.22)}}
  .cr-walk>button,.candidate-list button {display:flex;align-items:baseline;gap:12px;padding:7px 0;text-align:left;font-size:var(--font-size-22);font-weight:600;letter-spacing:-.03em;color:var(--create-dim);transition:font-size .45s,color .45s}
  .cr-walk>button::before,.candidate-list button::before {content:'';width:12px;height:1.5px;background:currentColor;align-self:center;transition:width .45s}
  .cr-walk>button[aria-pressed=true],.candidate-list button[aria-pressed=true] {font-size:var(--font-size-create-sheet);color:var(--create-paper)}
  .cr-walk>button[aria-pressed=true]::before,.candidate-list button[aria-pressed=true]::before {background:var(--color-accent);width:30px}
  .cr-walk span,.hint {font-size:var(--font-size-12);color:var(--create-muted)}
  .cr-walk [data-state=stateReady] {color:var(--color-accent)}
  .hint {position:absolute;left:4.5%;bottom:12px;margin:0;opacity:.55}
  .turn {display:flex;position:absolute;left:44%;transform:translateX(-50%);bottom:12px;align-items:center;gap:14px;color:var(--create-muted);font-size:var(--font-size-12)}
  .turn i {width:96px;border-bottom:1px solid var(--create-muted)}
  .turn i::after {display:block;content:'';width:9px;height:9px;transform:translateY(5px);background:var(--color-accent);border-radius:var(--radius-pill);transition:margin .35s}
  .room[data-side=back] .turn i::after {margin-left:87px}
  .finder {position:absolute;left:max(82px,8%);width:min(420px,25%);top:50%;transform:translateY(-50%);max-height:calc(100% - 108px);overflow:auto;scrollbar-width:thin}
  .finder textarea {width:100%;min-height:84px;resize:vertical;font-size:var(--font-size-18);line-height:1.5}
  .finder button {display:block;text-align:left;margin-top:10px;padding-block:6px}
  .finder button[aria-pressed=true] {color:var(--color-accent)}
  .strip {display:flex;gap:7px;width:100%;overflow:auto;padding:2px;scrollbar-width:thin}
  .strip button {position:relative;padding:0;border:1px solid transparent;border-radius:var(--radius-pill)}
  .strip small {position:absolute;bottom:0;right:0;background:var(--create-sheet);border-radius:var(--radius-pill);padding:1px 4px}
  .strip img {display:block;width:40px;height:40px;object-fit:cover;border-radius:var(--radius-pill)}
  .cr-cand {opacity:0;pointer-events:none}
  .cr-cand.is-in[data-p="0"] {opacity:1;filter:var(--character-shadow);pointer-events:auto;z-index:var(--layer-create-toolbar)}
  .cr-cand.is-in[data-p="1"] {opacity:1;pointer-events:auto;transform:translate(-112%,-8%) scale(.54);filter:brightness(.42) blur(1.5px)}
  .cr-cand.is-in[data-p="2"] {opacity:1;pointer-events:auto;transform:translate(-84%,-30%) scale(.36);filter:brightness(.26) blur(2.5px)}
  .cr-cand.is-in[data-p="3"] {opacity:1;pointer-events:auto;transform:translate(-138%,-31%) scale(.3);filter:brightness(.2) blur(3px)}
  .cr-cand.is-in[data-p="4"] {opacity:1;pointer-events:auto;transform:translate(-110%,-45%) scale(.24);filter:brightness(.15) blur(3.5px)}
  .archive {padding:84px 10% 20px;overflow:auto}
  .archive img {width:150px;display:block}
  .waiting {margin:auto}
  @media (max-height:800px){
    .words {max-height:calc(100% - 36px);top:50%;left:50%;width:47%}
    .sentence {margin-top:12px}
    .cr-walk {max-height:calc(100% - 62px);width:27%;top:calc(50% + 21px)}
    .cr-walk>button {padding-block:5px;line-height:1.2}
    .notes {gap:1px 10px}
    .notes button {padding-block:2px}
    .say {margin-bottom:4px}
    .say h3 {display:inline}
    .say p {display:inline;margin-inline:7px}
    .tray {gap:5px}
    .tray button {padding-inline:9px}
  }
  @media (max-width:1100px){
    .words {left:50%;width:47%}
    .console {width:calc(100% - 44px);margin-bottom:12px}
    .cr-walk {right:3%;width:29%}
  }
  @media (max-width:760px),(max-height:580px){
    .console {min-height:auto;width:calc(100% - 24px);margin-bottom:6px}
    .words {max-height:calc(100% - 74px);top:calc(50% + 30px);width:55%;left:43%}
    .who .cs-stage-spot,.portrait {left:23%}
    h2 {font-size:var(--font-size-20)}
    .sentence,.cr-walk>button {font-size:var(--font-size-16)}
    .foot {gap:4px}
    .cr-walk,.pick-note {right:2%;top:calc(50% + 24px);width:27%;max-height:calc(100% - 82px)}
    .finder {left:4%;width:31%}
    .hint {display:none}
    .cr-walk>button {flex-wrap:wrap}
    .cr-cand.is-in[data-p="2"] {pointer-events:none}
  }
  @container style(--motion:reduced){.cr-walk>button,.pick-note button,.turn i::after,.cr-walk>button::before,.candidate-list button::before {transition:none}}
`;
