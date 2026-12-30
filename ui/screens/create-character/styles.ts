import {css} from 'lit';

export const styles=css`
  :host {--stage-wash:none;--work-inset:max(69px,calc(var(--sidebar-width,0px) + 18px))}
  main {--dial-tint:var(--create-word)}
  .stage {position:relative;min-height:0;overflow:hidden;container-type:size;--u:min(100cqw / 1560,100cqh / 780);--cut:linear-gradient(var(--create-paper) 70%,transparent 98%),linear-gradient(90deg,transparent 1%,var(--create-paper) 20% 80%,transparent 99%)}
  .stage>canvas {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .stage[data-hit] {cursor:pointer}
  /* The name is the wall behind the person, and is written there. */
  .called {position:absolute;left:calc(150px + 10 * var(--u));bottom:calc(6 * var(--u));width:62%;height:1.15em;padding:0;border:0;outline:0;background:none;color:color-mix(in srgb,var(--create-paper) 30%,transparent);font-weight:800;line-height:1.05;letter-spacing:-.06em;transform-origin:0 100%}
  .called::placeholder {color:color-mix(in srgb,var(--create-paper) 8%,transparent)}
  .called:hover::placeholder {color:color-mix(in srgb,var(--create-paper) 16%,transparent)}
  .called:focus {color:color-mix(in srgb,var(--create-paper) 46%,transparent)}
  .called:disabled {opacity:1}
  /* Someone stands on both sides here, and their faded edge would let the wall show through. */
  .stage[data-state=pick] .called {opacity:.2}
  .stage[data-state=pick] .called:placeholder-shown {opacity:0}
  .stage:is([data-near=true],[data-at="2"]) .called {opacity:.35;transform:scale(1.25) translate(-6%,5%)}
  .stage[data-at="1"] .called {opacity:.7;transform:scale(1.1) translate(-3%,2%)}
  .tip {position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;padding-left:22px;font-size:var(--font-size-14);color:var(--create-word);font-weight:640;opacity:0;transition:opacity .2s;text-shadow:0 1px 10px var(--color-on-accent),0 0 3px var(--color-on-accent)}
  .tip b {color:var(--create-paper);font-weight:560;margin-left:8px}
  .stage[data-hit] .tip {opacity:1}
  @container (max-width:1600px) {.guide {padding-right:80px}}
  @container (max-height:320px) {.guide {visibility:hidden}}
  .guide {position:absolute;right:28px;bottom:14px;margin:0;font-size:var(--font-size-13);color:var(--create-dim)}

  /* the people already chosen */
  .people {position:absolute;left:calc(var(--work-inset) + 7px);top:84px;display:grid;gap:12px;font-size:var(--font-size-create-tile);justify-items:center}
  .people button {display:grid;gap:5px;justify-items:center;width:64px;color:var(--create-muted);transition:color .2s}
  .people [data-idle] {height:0;margin-bottom:-12px;opacity:0;visibility:hidden}
  .people span {width:58px;height:58px;border-radius:var(--radius-pill);overflow:hidden;background:var(--create-panel);display:grid;place-items:center;font-size:var(--font-size-22);font-weight:300}
  .people b {max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
  .people img {width:100%;height:100%;object-fit:cover;object-position:50% 0;scale:1.25;transform-origin:50% 0;opacity:.7;transition:opacity .3s,scale .5s var(--ease-motion)}
  .people button:is(:hover:enabled,[aria-pressed=true]) {color:var(--create-paper)}
  .people button:is(:hover:enabled,[aria-pressed=true]) img {opacity:1}
  .people button:hover:enabled img {scale:1.35}

  /* The faces: press someone standing behind and they step forward. */
  .faces {position:absolute;inset:0;pointer-events:none}
  .face {position:absolute;left:50%;top:calc(18 * var(--u));bottom:0;aspect-ratio:2/3;translate:-50% 0;padding:0;transform-origin:50% 90%;opacity:0;pointer-events:auto}
  .face img,.body img {position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:bottom;user-select:none;-webkit-user-drag:none}
  .stage img[data-raw] {--cut:linear-gradient(transparent,var(--create-paper) 9% 88%,transparent),linear-gradient(90deg,transparent 1%,var(--create-paper) 20% 80%,transparent 99%);mask:var(--cut);mask-composite:intersect}
  .face img,.body img:not([data-at="0"],[data-at="3"]) {mask:var(--cut);mask-composite:intersect}
  .face small {position:absolute;inset:auto 0 3%;text-align:center;font-size:var(--font-size-13);color:var(--create-muted);opacity:0;transition:opacity .4s}
  .face:is(:hover,:focus-visible) small {opacity:1}
  .face[data-in] {opacity:1}
  .face[data-p="0"] {;cursor:zoom-in}
  .face[data-p="1"] {transform:translate(-88%,-5%) scale(.66);filter:brightness(.4) blur(1.5px)}
  .face[data-p="2"] {transform:translate(88%,-5%) scale(.66);filter:brightness(.4) blur(1.5px)}
  .face[data-p="3"] {transform:translate(-136%,-9%) scale(.48);filter:brightness(.26) blur(2.5px)}
  .face[data-p="4"] {transform:translate(136%,-9%) scale(.48);filter:brightness(.26) blur(2.5px)}
  .face[inert] {transform:translate(0,-12%) scale(.36);filter:brightness(0)}
  .face:not([data-p="0"]):hover {filter:brightness(.8)}
  .face:not([data-in]) {transform:translate(0,-9%) scale(.5);filter:brightness(0)}
  .face[data-p="0"]:not([data-in]) {transform:none;filter:brightness(2) blur(3px)}

  /* The room: walking closer changes the picture, and the picture before it goes with the step. */
  .stage:not([data-state=who])::before {content:'';position:absolute;inset:0;background:var(--character-light)}
  .body {position:absolute;left:50%;top:calc(16 * var(--u));bottom:calc(20 * var(--u));aspect-ratio:2/3;translate:-50% 0;cursor:grab;touch-action:none}
  .body:focus-visible {outline-offset:6px;border-radius:var(--radius-12)}
  .body img {opacity:0;transform-origin:50% 13%}
  .body img[data-now][data-in] {opacity:1}
  .stage[data-at="2"] .body img:not([data-at="2"]),.stage[data-at="1"] .body img:is([data-at="0"],[data-at="3"]) {transform:scale(2.3)}
  .stage:is([data-at="0"],[data-at="3"]) .body img:is([data-at="1"],[data-at="2"]),.stage[data-at="1"] .body img[data-at="2"] {transform:scale(.5)}
  .body:has(.scan) img[data-now] {filter:brightness(.45)}
  .scan {position:absolute;left:6%;right:6%;top:50%;height:2px;border-radius:var(--radius-pill);pointer-events:none;background:var(--character-scan);box-shadow:var(--shadow-character-scan)}
  .faces .scan {left:calc(50% - 26cqh);right:calc(50% - 26cqh)}
  @keyframes scan {0% {top:4%;opacity:0} 12%,88% {opacity:1} 100% {top:97%;opacity:0}}
  /* How near one stands: a measure beside the person, each distance at the height it looks at. */
  .walk {position:absolute;left:calc(50% + 300 * var(--u));top:10%;bottom:12%;width:max(200px,calc(360 * var(--u)))}
  .walk::before {content:'';position:absolute;left:0;top:1%;bottom:0;width:1px;background:linear-gradient(transparent,var(--create-line) 8% 92%,transparent)}
  .walk::after {content:'';position:absolute;left:-3px;top:var(--now);width:7px;height:7px;margin-top:-3px;border-radius:var(--radius-pill);background:var(--create-word);box-shadow:var(--shadow-character-mark)}
  .walk div {position:absolute;left:0;top:var(--y);translate:0 -50%;display:flex;align-items:baseline;gap:12px;padding-left:calc(24 * var(--u) + 6px);white-space:nowrap}
  .walk [data-stop] {padding:8px 0;font-size:var(--font-size-character-stop);font-weight:600;letter-spacing:-.02em;color:var(--create-dim)}
  .walk [data-stop]:hover {color:var(--create-muted)}
  .walk [data-stop][aria-pressed=true] {color:var(--create-paper);font-size:var(--font-size-character-here)}
  .walk :is(small,.turn) {font-size:var(--font-size-13);font-weight:500;color:var(--create-dim)}
  .walk .turn {color:var(--create-muted);height:30px}
  .walk .turn:hover {color:var(--create-paper)}
  /* the voice */
  .voice {position:absolute;right:calc(50% + 300 * var(--u));top:calc(250 * var(--u));width:max(190px,calc(300 * var(--u)));display:grid;gap:12px;font-size:var(--font-size-character-says);line-height:1.5;word-break:keep-all}
  .voice p {margin:0;color:var(--create-dim)}
  .says {display:grid;gap:12px;text-align:left;color:var(--create-paper)}
  .says>span:first-child {display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
  .wave {display:flex;gap:3px;height:30px;align-items:center;color:var(--character-warm);overflow:hidden}
  .wave i {flex:none;width:2.5px;border-radius:var(--radius-pill);background:currentColor}
  .voice nav {display:flex;flex-wrap:wrap;gap:4px 18px;font-size:var(--font-size-14);color:var(--create-muted)}
  .voice nav button {height:28px}
  .voice nav button:hover:enabled {color:var(--create-paper)}
  .take {display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;width:100%;min-height:52px;text-align:left;color:var(--create-muted);font-size:var(--font-size-14)}
  .take b {grid-column:1/-1;font-weight:300;font-size:var(--font-size-14);color:var(--character-warm)}
  .take[aria-pressed=true] {color:var(--create-paper)}
  .take:disabled {opacity:.35}
  @keyframes pulse {to {transform:scaleY(.22)}}

  /* the box */
  .dock {--box-light:var(--character-warm)}
  .ask {align-items:flex-end}
  .ask .run {align-self:center}
  .story {flex:1;min-width:0;--dial-from:0%;display:flex;flex-wrap:wrap;gap:0 7px;padding-bottom:2px;font-size:var(--font-size-create-phrase);letter-spacing:-.018em;color:var(--create-muted)}
  .story .phrase {height:37px;animation:none}
  .story .rest {flex-basis:100%;height:0}
  /* While a word is turned the others step back, and what stands under it makes room for the next word. */
  .story:has(.dial:is(:hover,:has(:focus-visible))) .phrase:not(:has(.dial:is(:hover,:has(:focus-visible)))) {opacity:.22}
  .ask:has(.story .dial:is(:hover,:has(:focus-visible)))+.under .tools {opacity:0}
  .ask h2 {flex:1;margin:0;font-size:var(--font-size-create-ask);font-weight:620;letter-spacing:-.02em;line-height:36px;color:var(--create-paper)}
  .ask .wish {flex:1;min-width:0;padding:0;border:0;outline:0;resize:none;background:none;color:var(--create-paper);font-size:var(--font-size-create-ask);line-height:36px;field-sizing:content;max-height:108px;scrollbar-width:none}
  .ask .wish::placeholder {color:var(--create-dim)}
  .under {display:flex;align-items:center;min-height:35px;padding:4px 28px 18px}
  .under .tools {flex:1;margin-left:0;transition:opacity .2s}
  .under .tools i:empty:not(.stage-icon) {flex:1}
  .under .tools button {display:flex;align-items:center;gap:8px;white-space:nowrap}
  .sum {min-width:0;margin-right:26px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;color:var(--create-muted);font-size:var(--font-size-create-add);transition:color .2s}
  .sum:hover:enabled {color:var(--create-paper)}
  .tray .choices {font-size:var(--font-size-14)}
  .tray fieldset {padding-bottom:12px}
  .models {display:grid;gap:4px}
  .models button {display:flex;gap:14px;align-items:baseline;height:38px;text-align:left;color:var(--create-muted)}
  .models b {color:var(--create-paper);font-weight:600;font-size:var(--font-size-create-add)}
  .models :is([aria-pressed=true],:hover:enabled) b {color:var(--create-word)}
  .past {display:flex;gap:18px;padding:4px 0 12px;overflow-x:auto;scrollbar-width:none}
  .past button {flex:none;display:grid;gap:6px;justify-items:center;color:var(--create-muted);font-size:var(--font-size-13)}
  .past img {height:150px;aspect-ratio:2/3;object-fit:cover;object-position:50% 10%;border-radius:var(--radius-12);background:var(--create-line);opacity:.6}
  .past button:is(:hover,[aria-pressed=true]) img {opacity:1}
  .past [aria-pressed=true] {color:var(--create-word)}
  .about {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px 34px;padding:6px 0 14px}
  .about section {display:grid;align-content:start;gap:8px;min-width:0}
  .about b {color:var(--create-paper);font-size:var(--font-size-14)}
  .about p {margin:0;font-size:var(--font-size-12);line-height:1.55;overflow-wrap:anywhere}
  .about a {color:var(--create-paper);text-decoration:none}
  .about a:hover {color:var(--create-word)}
  .about nav {display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:4px}
  .about nav a {color:var(--create-muted)}
  .about .past {gap:10px}
  .about .past img {height:92px}
  .about summary {min-height:28px;font-size:var(--font-size-12);color:var(--create-muted)}
  :is(.about,.written) textarea {width:100%;border:0;outline:0;border-radius:var(--radius-8);background:var(--create-line);color:var(--create-paper);padding:12px 14px;line-height:1.55;font-size:var(--font-size-13);resize:vertical;scrollbar-width:none;field-sizing:content;min-height:64px;max-height:150px}
  .parameters {justify-content:start;gap:22px 48px}
  .written {align-items:flex-start;flex-wrap:nowrap}
  .written>div {flex:1;min-width:0}
  .written nav {display:flex;gap:18px;margin-top:6px;color:var(--create-muted);font-size:var(--font-size-12)}
  .written nav button:hover {color:var(--create-paper)}
  .dock>.notice {margin-top:0}

  .waiting {margin:auto;text-align:center;color:var(--create-muted)}
  [role=alert] {color:var(--color-danger);overflow-wrap:anywhere}
  .sheet {width:min(600px,92vw);max-height:86vh;padding:22px;border:1px solid var(--create-line);border-radius:var(--radius-24);background:var(--create-sheet);box-shadow:var(--shadow-create-sheet);color:var(--create-paper)}
  .sheet::backdrop {background:color-mix(in srgb,var(--color-base) 70%,transparent)}
  .sheet form {float:right}
  .sheet button:not(:has(img)),.waiting button {min-height:28px;padding:6px 12px;border-radius:var(--radius-pill);background:var(--create-line);font-size:var(--font-size-create-compact)}
  .sheet:has(.picture) {width:min(1200px,94vw)}
  .picture {clear:both;overflow:auto;max-height:70vh;text-align:center}
  .picture button {padding:0;cursor:zoom-in}
  .picture img {display:block;max-width:84vw;max-height:68vh;object-fit:contain}
  .picture [aria-pressed=true] {cursor:zoom-out}
  .picture [aria-pressed=true] img {max-width:none;max-height:none}

  @container style(--motion:full){
    .called {transition:opacity .8s,transform 1.1s var(--ease-motion),color .3s}
    .face {transition:transform 1.1s var(--ease-motion),filter .9s,opacity .9s}
    .body img {transition:transform 1.05s var(--ease-motion),opacity .7s,filter .5s}
    .walk::after {transition:top .9s var(--ease-motion)}
    .walk [data-stop] {transition:color .3s,font-size .5s var(--ease-motion)}
    .scan {animation:scan 2.6s cubic-bezier(.45,0,.55,1) infinite}
    .voice,.walk,.under,.ask h2 {animation:rise .8s var(--ease-motion) backwards}
    .past button img {transition:scale .4s var(--ease-motion),opacity .3s}
    .past button:hover img {scale:1.03}
    [data-playing] .wave i {animation:pulse .52s ease-in-out infinite alternate}
  }
  @media (max-height:820px){
    .people {gap:8px;transition:opacity .3s}
    .people button {gap:4px}
    .people [data-idle] {margin-bottom:-8px}
    .people span {width:44px;height:44px;font-size:var(--font-size-18)}
    .people[data-away] {opacity:0;pointer-events:none}
  }
  @media (max-width:900px){
    .people {display:none}
    .walk {left:auto;right:8px;width:180px}
    .voice {right:auto;left:16px;top:84px;width:200px}
    .called {left:16px}
    .guide {display:none}
    .under .tools {flex-wrap:wrap;gap:0 18px}
    .about {grid-template-columns:1fr}
  }
`;
