import {css} from 'lit';

export const style=css`
:host{flex:1;min-width:0;min-height:0;height:100%}
@media(min-width:721px) and (min-height:860px){:host{--hub-inset:84px}}
.syt-say.syt-origin{box-shadow:var(--syn-shadow-depth-1);padding-inline-start:14px;background:linear-gradient(90deg,var(--syn-color-88e6dc12),transparent)}
.syt-talk [data-latest]{position:sticky;top:0;z-index:var(--syn-layer-2);display:block;margin:0 auto 14px;padding:8px 15px;border-radius:var(--radius-24);background:var(--syn-color-191d25);color:var(--syn-color-88e6dc)}
.syt{--ink:var(--syn-color-ink);--soft:var(--syn-color-soft);--dim:var(--syn-color-dim);--faint:var(--syn-color-faint);--lime:var(--syn-color-lime);--ok:var(--syn-color-ok);--bad:var(--syn-color-bad);--bg:var(--syn-color-bg);--field:var(--syn-color-field);--ease:cubic-bezier(.22,.8,.2,1);--composer-edge:56px;--pad:72px;--col:clamp(340px,29vw,500px);
 position:relative;width:100%;height:100%;overflow:hidden;background:var(--bg);color:var(--ink);font-size:var(--font-size-search-text);line-height:1.6;word-break:keep-all;-webkit-font-smoothing:antialiased}
:where(button){font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;min-height:0;box-shadow:none;border-radius:0;text-align:inherit}
:where(button,textarea){--focus-outline:none}
button:focus-visible{text-decoration:underline;text-underline-offset:4px}
:where(h1,h2,h3,p){margin:0}
:where(h1,h2,h3){display:block;padding:0;border:0;min-height:0;text-transform:none}
@media (min-width:2200px) and (min-height:1300px){.syt{zoom:1.25}}

.syt-glow{position:absolute;inset:-10%;background-size:cover;background-position:center;filter:blur(120px) saturate(1.3);opacity:.13;transition:opacity var(--syn-time-1600) var(--ease),background-image var(--syn-time-1200);pointer-events:none}
.syt:not([data-view=empty]) .syt-glow{opacity:.22}
.syt-veil{position:absolute;inset:0;background:radial-gradient(120% 90% at 70% 45%,transparent 0,var(--syn-color-rgba-9-9-11-72) 62%,var(--bg) 100%);pointer-events:none}
.syt-word{transition:color var(--syn-time-200);white-space:nowrap}
.syt-word:hover{color:var(--ink)}

/* hub line */
.syt-hub{position:absolute;left:0;right:0;top:0;height:76px;display:flex;align-items:center;justify-content:space-between;padding:0 64px 0 var(--hub-inset,var(--pad));z-index:var(--syn-layer-5)}
.syt-hub-left{display:flex;align-items:baseline;gap:18px;min-width:0}
.syt-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:34vw}
.syt-names{display:flex;align-items:baseline;gap:28px}
.syt-nm{position:relative;display:block}
.syt-nm b{display:block;font-size:var(--font-size-16);font-weight:650;letter-spacing:-.015em;line-height:1.2;color:transparent;-webkit-background-clip:text;background-clip:text;
 background-image:linear-gradient(100deg,transparent 42%,var(--color-updates-tail) 50%,transparent 58%),linear-gradient(90deg,var(--syn-color-ink) calc(var(--v,1)*100%),var(--syn-color-45443f) calc(var(--v,1)*100%));background-size:260% 100%,100% 100%;background-position:130% 0,0 0;background-repeat:no-repeat;transition:font-size var(--syn-time-500) var(--ease)}
.syt-nm[data-on] b{font-size:var(--syn-size-24)}
.syt-nm[data-unknown] b{background-image:linear-gradient(100deg,transparent 42%,var(--color-updates-tail) 50%,transparent 58%),linear-gradient(var(--syn-color-8a8983),var(--syn-color-8a8983))}
.syt-nm[data-off] b{background-image:linear-gradient(100deg,transparent 42%,var(--color-updates-tail) 50%,transparent 58%),linear-gradient(var(--syn-color-3a3a3e),var(--syn-color-3a3a3e))}
.syt-nm[data-busy] b{animation:syt-run var(--syn-time-1600) linear infinite}
@keyframes syt-run{from{background-position:130% 0,0 0}to{background-position:-30% 0,0 0}}
.syt-nm i{position:absolute;right:0;top:calc(100% + 6px);font-style:normal;font-size:var(--font-size-search-file);color:var(--soft);white-space:nowrap;opacity:0;transform:translateY(-4px);transition:opacity var(--syn-time-250),transform var(--syn-time-350) var(--ease);pointer-events:none}
.syt-nm:hover i{opacity:1;transform:none}

/* talk */
.syt-talk{overscroll-behavior:contain;position:absolute;left:var(--pad);top:92px;--talk-edge:150px;bottom:max(var(--talk-edge),calc(var(--composer-edge) + var(--composer-height,0px)));width:var(--col);overflow:auto;scrollbar-width:none;mask-image:linear-gradient(transparent 0,var(--color-search-video) 48px,var(--color-search-video) calc(100% - 28px),transparent 100%);padding:48px 0 28px;opacity:0;transform:translateY(14px);transition:opacity var(--syn-time-700) var(--ease) var(--syn-time-150),transform var(--syn-time-700) var(--ease) var(--syn-time-150),width var(--syn-time-700) var(--ease);pointer-events:none}
.syt:not([data-view=empty]) .syt-talk{opacity:1;transform:none;pointer-events:auto}
.syt-talk::-webkit-scrollbar,.syt-line::-webkit-scrollbar,.syt-past::-webkit-scrollbar{display:none;width:0;height:0}
.syt-shot[data-act=big]{cursor:zoom-in}.syt[data-big] .syt-shot[data-act=big]{cursor:zoom-out}
.syt-say{margin:0 0 26px;animation:syt-rise var(--syn-time-600) var(--ease) both;overflow-wrap:anywhere}
@keyframes syt-rise{from{opacity:0;transform:translateY(12px)}}
.syt-me{white-space:pre-wrap;font-size:var(--syn-size-21);line-height:1.5;font-weight:600;letter-spacing:-.01em}
.syt-them{font-size:var(--syn-size-15-5);line-height:1.75;color:var(--soft)}
.syt-them small{display:block;font-size:var(--font-size-search-file);color:var(--faint);margin-bottom:4px}
.syt-them.syt-lit{color:var(--color-updates-tail)}
.syt-streaming .syt-md>:last-child::after{content:"";display:inline-block;width:7px;height:7px;margin-left:6px;border-radius:50%;background:var(--soft);animation:syt-blink var(--syn-time-1000) ease-in-out infinite}
@keyframes syt-blink{50%{opacity:.15}}
.syt-ref{display:inline-block;margin-top:8px;font-size:var(--font-size-search-file);color:var(--dim);transition:color var(--syn-time-200)}
.syt-ref:hover,.syt-lit .syt-ref{color:var(--ink)}
.syt-note{font-size:var(--font-size-search-file);color:var(--faint);margin:0 0 18px}
.syt-bad{font-size:var(--syn-size-13-5);color:var(--bad);margin-top:6px}
.syt-why{position:relative;margin:4px 0 12px 5px;padding:0 0 0 17px;border-left:1px solid var(--syn-color-a7f3e844);overflow-wrap:anywhere}
.syt-why::before{content:"";position:absolute;left:-4px;top:7px;width:7px;height:7px;border-radius:50%;background:var(--syn-color-a7f3e8);box-shadow:var(--syn-shadow-depth-2)}
@media(prefers-reduced-motion:no-preference){.syt-why{animation:syt-rise var(--syn-time-420) var(--ease) both}}
.syt-why small{display:block;color:var(--syn-color-b3b3bf);font-size:var(--font-size-12);line-height:1.5}
.syt-why small:first-child{color:var(--syn-color-a7f3e8)}
.syt-why p{margin:7px 0;white-space:pre-line;line-height:1.6;font-size:var(--font-size-search-text);color:var(--syn-color-f3f3f5)}
.syt-why div,.syt-why footer{display:flex;gap:0 15px;flex-wrap:wrap}
.syt-why div{margin-bottom:5px}
.syt-why button{font-size:var(--font-size-13);color:var(--syn-color-adf2e9);min-height:34px;text-align:left}
.syt-why footer button{font-size:var(--font-size-12);color:var(--syn-color-c1c1ca)}
.syt-why button:hover{color:var(--color-updates-tail);text-decoration:underline;text-underline-offset:4px}
.syt-why button:focus-visible{outline:2px solid var(--syn-color-a7f3e8);outline-offset:2px}
.syt-atts{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}
.syt-att{display:inline-flex;align-items:center;gap:8px;font-size:var(--font-size-search-file);font-weight:400;color:var(--dim)}
.syt-att img{width:44px;height:44px;border-radius:var(--radius-8);object-fit:cover}
.syt-md>:not(p,:last-child){margin:0 0 .7em}
.syt-md :is(h1,h2,h3,h4){font-size:var(--font-size-16);font-weight:650;color:var(--ink);margin:1em 0 .4em}
.syt-md :is(ul,ol){padding-left:1.3em}.syt-md li{margin:.2em 0}
.syt-md a{color:var(--ink);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--syn-color-55544f)}
.syt-md strong{color:var(--ink);font-weight:650}
.syt-md code{font:var(--syn-font-code);background:var(--syn-color-field);border-radius:var(--radius-envelope);padding:1px 5px}
.syt-md pre{margin:0;padding:12px 14px;background:var(--syn-color-101013);border-radius:var(--syn-radius-10);overflow:auto;scrollbar-width:thin}
.syt-md pre code{background:none;padding:0}
.syt-md .synavique-code-header{display:flex;justify-content:space-between;font-size:var(--font-size-12);color:var(--faint);margin-bottom:4px}
.syt-md .synavique-code-copy{font-size:var(--font-size-12);color:var(--dim)}
.syt-md .synavique-table-scroll{overflow:auto}
.syt-md table{border-collapse:collapse;font-size:var(--syn-size-13-5)}.syt-md :is(th,td){padding:5px 12px 5px 0;text-align:left;border-bottom:1px solid var(--syn-color-1d1d21)}
.syt-md img{max-width:100%;border-radius:var(--syn-radius-10)}
.syt-md blockquote{margin:0;padding-left:14px;border-left:2px solid var(--syn-color-2a2a2f);color:var(--dim)}
/* the AI asks before it acts */
.syt-ask{margin:0 0 26px;animation:syt-rise var(--syn-time-500) var(--ease) both}
.syt-ask b{display:block;font-size:var(--syn-size-15-5);font-weight:650}
.syt-ask p,.syt-ask .prompt-question>span:first-child{display:block;font-size:var(--syn-size-13-5);color:var(--dim);margin-top:4px;overflow-wrap:anywhere}
.syt-ask .prompt-question{display:block;margin-top:10px}
.syt-opts{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:6px}
.syt-opts button[aria-pressed=true]{text-decoration:underline;text-underline-offset:4px;color:var(--lime)}
.syt-opts button{color:var(--soft);font-size:var(--font-size-14)}.syt-opts button:hover{color:var(--color-updates-tail)}
.syt-ask input{display:block;width:100%;height:42px;margin-top:8px;padding:0 16px;border:0;border-radius:var(--syn-radius-21);background:var(--field);color:var(--ink);font:inherit;font-size:var(--font-size-14)}
.syt-ask-acts{display:flex;align-items:center;gap:20px;margin-top:12px}
.syt-go{height:38px;padding:0 20px;border-radius:var(--syn-radius-19);background:var(--lime);color:var(--syn-color-11130a);font-weight:700;font-size:var(--font-size-14)}

/* composer */
.syt-composer{position:absolute;z-index:var(--syn-layer-6);left:var(--pad);bottom:var(--composer-edge);width:var(--col);margin:0;transition:left var(--syn-time-900) var(--ease),bottom var(--syn-time-900) var(--ease),width var(--syn-time-900) var(--ease),transform var(--syn-time-900) var(--ease)}
.syt[data-view=empty] .syt-composer{left:50%;--empty-offset:22px;bottom:min(calc(50% + var(--empty-offset)),calc(100% - 80px - var(--composer-height,0px)));width:min(720px,56vw);transform:translateX(-50%)}
.syt[data-view=empty] .syt-under,.syt[data-view=empty] .syt-chips{justify-content:center}
.syt-field{display:flex;align-items:flex-end;gap:10px;min-height:60px;padding:10px 10px 10px 24px;border-radius:var(--syn-radius-30);background:var(--field);transition:background var(--syn-time-250)}
.syt-field:focus-within{background:var(--color-raised-2)}
.syt-field textarea{flex:1;min-width:0;height:40px;max-height:168px;padding:8px 0;resize:none;background:none;border:0;color:var(--ink);font:inherit;font-size:var(--font-size-13);line-height:24px;scrollbar-width:none;box-shadow:none}
.syt-field textarea::placeholder{color:var(--syn-color-66655f)}
.syt-send{flex:none;height:40px;padding:0 20px;border-radius:var(--syn-radius-20);background:var(--lime);color:var(--syn-color-11130a);font-weight:700;font-size:var(--font-size-14);transition:transform var(--syn-time-200) var(--ease),filter var(--syn-time-200),background var(--syn-time-300)}
.syt-send:hover{transform:scale(1.04);filter:brightness(1.06)}
.syt-send[data-stop]{background:var(--syn-color-2a2a30);color:var(--ink)}
.syt-under{display:flex;flex-wrap:wrap;gap:5px 14px;align-items:center;padding:12px 24px 0;font-size:var(--font-size-13);color:var(--dim);white-space:nowrap}
.syt-says b{font-weight:600;color:var(--ink)}
.syt-chips{display:flex;flex-wrap:wrap;gap:8px 16px;padding:0 24px;max-height:100px;overflow-y:auto;overscroll-behavior:contain}
.syt-chips:not(:empty){padding-bottom:12px}
.syt-chip{display:inline-flex;max-width:100%;align-items:center;gap:8px;font-size:var(--font-size-13);color:var(--soft);animation:syt-rise var(--syn-time-400) var(--ease) both}
.syt-chip span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.syt-chip img{flex:none;width:36px;height:36px;border-radius:var(--syn-radius-7);object-fit:cover}
.syt-chip button{color:var(--dim);font-size:var(--font-size-16);line-height:1;padding:2px 4px}.syt-chip button:hover{color:var(--color-updates-tail)}

/* empty scene */
.syt-hello{position:absolute;left:0;right:0;top:calc(50% - 270px);text-align:center;transition:opacity var(--syn-time-500) var(--ease),transform var(--syn-time-700) var(--ease)}
.syt-hello h1{font-size:var(--font-size-version-small);line-height:1.15;letter-spacing:-.03em;font-weight:700;color:var(--ink)}
.syt-hello p{margin-top:14px;color:var(--dim);font-size:var(--font-size-16)}
.syt:not([data-view=empty]) .syt-hello{opacity:0;transform:translateY(-30px);pointer-events:none}
.syt-recent{position:absolute;left:0;right:0;top:calc(50% + 122px);display:flex;justify-content:center;gap:34px;align-items:flex-start;transition:opacity var(--syn-time-500) var(--ease)}
.syt-recent-label{position:absolute;left:0;right:0;top:calc(50% + 78px);text-align:center;font-size:var(--font-size-search-file);color:var(--faint);transition:opacity var(--syn-time-400)}
.syt:not([data-view=empty]) :is(.syt-recent,.syt-recent-label){opacity:0;pointer-events:none}
.syt-rc{width:300px;text-align:left;transition:transform var(--syn-time-600) var(--ease)}
.syt-rc:nth-child(1){transform:rotate(-2.2deg) translateY(10px)}
.syt-rc:nth-child(3){transform:rotate(2deg) translateY(16px)}
.syt-rc img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:var(--syn-radius-14);box-shadow:var(--syn-shadow-depth-3);filter:brightness(.82);transition:filter var(--syn-time-400)}
.syt-rc:hover{transform:translateY(-8px) rotate(0)}
.syt-rc:hover img{filter:none}
.syt-rc span{display:block;margin-top:12px;font-size:var(--syn-size-13-5);color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.syt-rc:hover span{color:var(--ink)}

/* stage */
.syt-stage{position:absolute;left:calc(var(--pad) + var(--col) + var(--pad));right:64px;top:92px;bottom:56px;display:flex;flex-direction:column;justify-content:center;opacity:0;transition:opacity var(--syn-time-800) var(--ease) var(--syn-time-100),left var(--syn-time-900) var(--ease);pointer-events:none}
.syt:not([data-view=empty]) .syt-stage{opacity:1;pointer-events:auto;@starting-style{opacity:0}}
.syt[data-view=pick] .syt-stage{left:var(--pad)}
.syt[data-view=pick] .syt-talk{opacity:0;pointer-events:none}
.syt[data-view=pick] :is(.syt-line,.syt-facts){display:none}
/* nothing made yet: the words take the page */
.syt[data-view=talk]:not([data-result]) :is(.syt-talk,.syt-composer){left:50%;width:min(760px,calc(100% - var(--pad)*2));transform:translateX(-50%)}
.syt-frame{position:relative;width:100%;flex:1 1 0;min-height:0;max-height:calc(100% - 150px)}
.syt-shot{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;animation:syt-in var(--syn-time-800) var(--ease) both}
@keyframes syt-in{from{opacity:0;transform:scale(.96)}}
.syt-pic{display:block;max-width:100%;max-height:100%;border-radius:var(--syn-radius-18);box-shadow:var(--syn-shadow-depth-4);object-fit:contain}
.syt-audio{width:min(520px,100%);padding:40px;text-align:center;background:var(--syn-color-101013)}
.syt-audio b{display:block;font-size:var(--font-size-22);margin-bottom:18px}.syt-audio audio{width:100%}
.syt-shot[data-pos=out]{opacity:0;transform:scale(.9);pointer-events:none}
.syt[data-view=pick] .syt-shot{animation:none}
.syt[data-view=pick] .syt-shot[data-pos=left]{transform:translateX(-36%) scale(.46);filter:brightness(.42)}
.syt[data-view=pick] .syt-shot[data-pos=right]{transform:translateX(36%) scale(.46);filter:brightness(.42)}
.syt[data-view=pick] .syt-shot:is([data-pos=left],[data-pos=right]):hover{filter:brightness(.8);transition:filter var(--syn-time-700) var(--ease)}
.syt[data-view=pick] .syt-shot[data-pos=centre]{transform:scale(.74);z-index:var(--syn-layer-2);cursor:default;pointer-events:none}
.syt[data-view=pick] .syt-shot[data-pos=centre] .syt-pic{pointer-events:auto}
.syt-stage[data-making] .syt-pic{filter:brightness(.38) saturate(.6);transition:filter var(--syn-time-800)}
.syt-sweep{position:absolute;inset:0;border-radius:var(--syn-radius-18);overflow:hidden;opacity:0;transition:opacity var(--syn-time-600);pointer-events:none;z-index:var(--syn-layer-3)}
.syt-stage[data-making] .syt-sweep{opacity:1}
.syt-sweep::before{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,var(--syn-color-rgba-255-255-255-07) 50%,transparent 70%);transform:translateX(-100%);animation:syt-sweep var(--syn-time-2400) var(--ease) infinite}
@keyframes syt-sweep{to{transform:translateX(100%)}}
.syt-sweep b{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;font-size:var(--font-size-news-list);font-weight:600}
.syt-sweep b small{display:block;margin-top:6px;font-size:var(--font-size-13);font-weight:400;color:var(--soft)}
.syt-below{flex:none;height:150px;position:relative}
.syt-pickbar,.syt-facts,.syt-line{position:absolute;left:0;right:0}
.syt-suggestion{position:absolute;inset:-10px 0 auto;display:flex;align-items:center;justify-content:center;gap:10px;color:var(--soft);font-size:var(--font-size-12)}
.syt[data-view=pick] :is(.syt-suggestion,.syt-pickbar){left:clamp(0px,calc(2 * var(--col) + 420px - 100%),calc(var(--col) + 40px))}
.syt-suggestion span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.syt-suggestion button{display:inline-flex;align-items:center;gap:7px;min-height:32px;color:var(--syn-color-a7e9fa);font-size:var(--font-size-13);white-space:nowrap}
.syt-suggestion button::before{content:"✦";color:var(--syn-color-9deaff);text-shadow:0 0 9px var(--syn-color-50beff)}
.syt-suggestion button:not(:disabled):hover{color:var(--color-updates-tail)}
.syt-suggestion button:disabled{cursor:default;opacity:1}
.syt-shot[data-suggested] .syt-pic{outline:2px solid var(--syn-color-9deaff);outline-offset:4px;box-shadow:var(--syn-shadow-depth-5)}
.syt-pickbar{top:26px;display:flex;justify-content:center;align-items:center;gap:26px}
.syt-yes{height:46px;padding:0 30px;border-radius:var(--syn-radius-23);background:var(--lime);color:var(--syn-color-11130a);font-weight:700;font-size:var(--font-size-search-text);transition:transform var(--syn-time-200) var(--ease)}
.syt-yes:hover{transform:scale(1.04)}
.syt-pickbar span{color:var(--dim);font-size:var(--syn-size-13-5)}
.syt-facts{top:22px;display:flex;justify-content:space-between;align-items:baseline;gap:24px;font-size:var(--syn-size-13-5);color:var(--dim);transition:opacity var(--syn-time-400)}
.syt-facts>span:first-child{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.syt-acts{display:flex;gap:26px;white-space:nowrap}
.syt-acts button{color:var(--soft);transition:color var(--syn-time-200)}.syt-acts button:hover{color:var(--color-updates-tail)}
.syt-facts em{font-style:normal;color:var(--ok)}
.syt-line{top:74px;display:flex;align-items:flex-start;overflow:auto;scrollbar-width:none}
.syt-step{display:flex;align-items:flex-start;flex:none;animation:syt-rise var(--syn-time-600) var(--ease) both}
.syt-step+.syt-step::before{content:"";width:44px;height:1px;background:var(--syn-color-2a2a2f);margin-top:27px}
.syt-step button{width:168px;text-align:left;opacity:.5;transition:opacity var(--syn-time-300)}
.syt-step button:hover{opacity:.9}
.syt-step[data-now] button{opacity:1}
.syt-step :is(img,i){display:block;width:96px;height:54px;object-fit:cover;border-radius:var(--radius-8);background:var(--color-raised-1);font-style:normal;font-size:var(--font-size-12);color:var(--dim);line-height:54px;text-align:center}
.syt-step span{display:block;margin-top:8px;font-size:var(--font-size-13);line-height:1.35;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.syt-step[data-now] span{color:var(--color-updates-tail)}
.syt-step .syt-rest{margin-top:0;font-size:var(--font-size-12);color:var(--faint)}
/* seen large: the picture takes the page, a click returns */
.syt[data-big] .syt-stage{left:var(--pad);z-index:var(--syn-layer-8)}
.syt[data-big] .syt-frame{max-height:calc(100% - 60px)}
.syt[data-big] :is(.syt-talk,.syt-composer){opacity:0;pointer-events:none}
.syt[data-big] .syt-line{display:none}.syt[data-big] .syt-below{height:60px}

/* windows open inside the page */
.syt-shade{position:absolute;inset:0;background:var(--syn-color-rgba-6-6-8-62);backdrop-filter:blur(14px);opacity:0;pointer-events:none;transition:opacity var(--syn-time-350);z-index:var(--syn-layer-20)}
.syt:is([data-sheet=links],[data-sheet=past]) .syt-shade{opacity:1;pointer-events:auto}
.syt-sheet{position:absolute;left:50%;top:50%;width:min(760px,calc(100% - 96px));max-height:calc(100% - 96px);overflow:auto;transform:translate(-50%,-46%) scale(.97);background:var(--syn-color-111114);border-radius:var(--syn-radius-28);padding:40px 48px 44px;opacity:0;pointer-events:none;transition:opacity var(--syn-time-350) var(--ease),transform var(--syn-time-500) var(--ease);z-index:var(--syn-layer-21);scrollbar-width:thin;scrollbar-color:var(--syn-color-34343a) transparent}
.syt[data-sheet=links] .syt-sheet{opacity:1;transform:translate(-50%,-50%);pointer-events:auto}
.syt-sheet header{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.syt-sheet h2{font-weight:600;font-size:var(--font-size-28);letter-spacing:-.02em;color:var(--ink)}
.syt-sub{color:var(--dim);font-size:var(--syn-size-13-5);margin-bottom:20px}
.syt-who{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:2px 24px;padding:11px 0}
.syt-who-name{justify-self:start;transition:transform var(--syn-time-350) var(--ease)}
.syt-who-name:not(:disabled):hover{transform:translateX(6px)}
.syt-who-name:disabled{cursor:default}
.syt-who h3{font-size:var(--font-size-letter-title-narrow);line-height:1.08;letter-spacing:-.035em;font-weight:700;color:transparent;background:linear-gradient(var(--syn-color-ink),var(--syn-color-ink)) 0 0/0% 100% no-repeat,linear-gradient(var(--syn-color-3b3b40),var(--syn-color-3b3b40));-webkit-background-clip:text;background-clip:text;transition:background-size var(--syn-time-1100) var(--ease) var(--syn-time-100),font-size var(--syn-time-400) var(--ease)}
.syt-who[data-on] h3{font-size:var(--syn-size-46)}
.syt-sheet[data-filled] .syt-who h3{background-size:calc(var(--v,1)*100%) 100%,100% 100%}
.syt-who[data-unknown] h3{background:linear-gradient(var(--syn-color-777671),var(--syn-color-777671));-webkit-background-clip:text;background-clip:text}
.syt-who[data-off] h3{background:linear-gradient(var(--syn-color-3a3a3e),var(--syn-color-3a3a3e));-webkit-background-clip:text;background-clip:text}
.syt-who>span{font-size:var(--syn-size-13-5);color:var(--soft);text-align:right;font-variant-numeric:tabular-nums}
.syt-who p{grid-column:1/-1;font-size:var(--syn-size-13-5);color:var(--faint)}
.syt-who p em{font-style:normal;color:var(--ok)}
.syt-who p button{color:var(--soft);font-size:var(--syn-size-13-5);transition:color var(--syn-time-200)}.syt-who p button:hover{color:var(--color-updates-tail)}
.syt-who p .syt-login{color:var(--lime);font-weight:600}
.syt-who p.syt-cli[data-busy]{color:var(--soft);animation:syt-cli-wait var(--syn-time-1600) ease-in-out infinite}
@keyframes syt-cli-wait{50%{opacity:.45}}
.syt-models{grid-column:1/-1;display:grid;gap:6px;padding:8px 0 4px;animation:syt-rise var(--syn-time-400) var(--ease) both}
.syt-models span{display:flex;flex-wrap:wrap;gap:4px 18px}
.syt-models button{font-size:var(--font-size-14);color:var(--dim);transition:color var(--syn-time-200)}
.syt-models button:hover{color:var(--soft)}.syt-models button[data-on]{color:var(--color-updates-tail);font-weight:600}
.syt-hint{margin-top:10px;font-size:var(--font-size-13);color:var(--faint)}
.syt-perm{margin-top:30px}
.syt-perm h3{font-size:var(--font-size-20);font-weight:650;letter-spacing:-.01em;color:var(--ink)}
.syt-perm>p:first-of-type{font-size:var(--syn-size-13-5);color:var(--dim);margin-top:4px}
.syt-ways{display:grid;grid-template-columns:repeat(3,1fr);gap:28px;margin-top:16px}
.syt-ways button{text-align:left;opacity:.72;transition:opacity var(--syn-time-250),transform var(--syn-time-350) var(--ease)}
.syt-ways button:hover{opacity:.9}
.syt-ways button[data-on]{opacity:1}
.syt-ways b{display:block;font-size:var(--font-size-16);font-weight:650;color:var(--soft)}
.syt-ways button[data-on] b{color:var(--color-updates-tail)}
.syt-ways button[data-on] b::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--ok);margin-right:9px;vertical-align:2px}
.syt-ways span{display:block;margin-top:5px;font-size:var(--font-size-search-file);line-height:1.55;color:var(--dim)}
.syt-toggles{margin-top:20px;font-size:var(--syn-size-14-5);color:var(--dim)}
.syt-toggles button{color:var(--ink);font-weight:600;font-size:var(--syn-size-14-5);transition:color var(--syn-time-200)}
.syt-toggles button:hover{color:var(--lime)}
.syt-perm small{display:block;font-size:var(--font-size-search-file);color:var(--faint);line-height:1.6;margin-top:8px}
/* earlier talks */
.syt-past{position:absolute;left:0;top:0;bottom:0;width:min(460px,100%);scrollbar-width:none;background:var(--syn-color-0f0f12);padding:92px 40px 40px var(--pad);transform:translateX(-102%);transition:transform var(--syn-time-550) var(--ease);z-index:var(--syn-layer-21);overflow:auto;scrollbar-width:none}
.syt[data-sheet=past] .syt-past{transform:none}
.syt-past h2{font-weight:600;font-size:var(--syn-size-24);margin-bottom:6px;color:var(--ink)}
.syt-new{display:block;color:var(--lime);font-weight:600;font-size:var(--font-size-14);margin:6px 0 22px}
.syt-pt{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:9px 0}
.syt-pt>button:first-child{flex:1;min-width:0;text-align:left;opacity:.72;transition:opacity var(--syn-time-200),transform var(--syn-time-300) var(--ease)}
.syt-pt>button:first-child:hover,.syt-pt[data-now]>button:first-child{opacity:1;transform:translateX(4px)}
.syt-pt b{display:block;font-size:var(--syn-size-14-5);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.syt-pt small{color:var(--faint);font-size:var(--font-size-12)}
.syt-pt .syt-word{font-size:var(--font-size-search-file);opacity:0;transition:opacity var(--syn-time-200)}
.syt-pt:hover .syt-word,.syt-pt .syt-word:focus-visible{opacity:1}
.syt-bin{margin-top:34px}
.syt-bin-head{font-size:var(--font-size-13);color:var(--faint);letter-spacing:.02em;transition:color var(--syn-time-200)}
.syt-bin-head:hover,.syt-bin-head[data-open]{color:var(--ink)}
.syt-bin-head i{font-style:normal;opacity:.6;margin-left:4px}
.syt-bin .syt-note{font-size:var(--font-size-search-file);line-height:1.55;margin:10px 0 8px;animation:syt-bin-in var(--syn-time-450) var(--ease) both}
.syt-gone{gap:14px;animation:syt-bin-in var(--syn-time-450) var(--ease) both}
.syt-gone>span{flex:1;min-width:0;opacity:.55;transition:opacity var(--syn-time-200)}
.syt-gone:hover>span,.syt-gone[data-sure]>span{opacity:.9}
.syt-gone[data-sure]{flex-wrap:wrap;row-gap:4px}
.syt-gone[data-sure]>span{flex:1 1 100%}
.syt-gone[data-sure]>em{margin-right:auto}
.syt-gone[data-sure] .syt-word{opacity:1}
.syt-gone:not(:hover):not([data-sure]):not(:focus-within) .syt-word{display:none}
.syt-gone:hover .syt-word{opacity:1}
.syt-gone em{font-style:normal;font-size:var(--font-size-search-file);color:var(--faint)}
.syt-danger{color:var(--syn-color-ff8f7a);opacity:1}
.syt-bin-all,.syt-bin-sure{font-size:var(--font-size-search-file);color:var(--faint);line-height:1.6}
.syt-bin-all .syt-word,.syt-bin-sure .syt-word{font-size:var(--font-size-search-file);margin-right:12px}
@keyframes syt-bin-in{from{opacity:0;transform:translateY(6px)}}

@media (max-width:1700px),(max-height:900px){
.syt{--composer-edge:40px;--pad:48px;--col:clamp(300px,27vw,420px)}
.syt-hub{padding-right:40px;height:64px}
.syt-talk{top:72px;--talk-edge:128px}
.syt-stage{right:40px;top:72px;bottom:32px}
.syt-me{font-size:var(--font-size-18)}.syt-them{font-size:var(--syn-size-14-5)}
.syt-field{min-height:54px;padding:7px 8px 7px 20px}.syt-under{padding:10px 20px 0;font-size:var(--font-size-search-file)}
.syt-acts{gap:18px}
.syt-hello{top:calc(50% - 250px)}.syt-hello h1{font-size:var(--syn-size-42)}.syt-hello p{font-size:var(--font-size-search-text)}
.syt[data-view=empty] .syt-composer{--empty-offset:34px}
.syt-recent{top:calc(50% + 78px);gap:26px}.syt-recent-label{top:calc(50% + 40px)}.syt-rc{width:230px}
.syt-past{width:min(400px,100%)}
.syt-who{padding:7px 0}.syt-who h3{font-size:var(--font-size-wall-min)}.syt-who[data-on] h3{font-size:var(--font-size-letter-title-narrow)}
.syt-sheet{padding:32px 40px 36px}
}

/* rename in place, and choosing a canvas for a result */
button.syt-title{text-align:left;cursor:text;border-radius:var(--radius-8);padding:4px 8px;margin:-4px -8px;transition:background var(--syn-time-200)}
button.syt-title:not([data-plain]):hover,button.syt-title:not([data-plain]):focus-visible{background:var(--field)}
button.syt-title[data-plain]{cursor:default}
.syt-rename{height:34px;width:min(34vw,360px);padding:0 14px;margin:-8px 0 -8px -14px;border:0;border-radius:var(--syn-radius-17);background:var(--field);color:var(--ink);font:inherit;font-size:var(--font-size-13);font-weight:600;outline:0}
.syt-facts .syt-ask-where{flex:none;color:var(--soft)}
.syt-boards{scrollbar-width:none;flex:1;min-width:0;display:flex;gap:8px;align-items:center;overflow-x:auto;white-space:nowrap;mask-image:linear-gradient(90deg,var(--color-search-video) calc(100% - 40px),transparent)}
.syt-boards button{flex:none;height:30px;padding:0 14px;border-radius:var(--syn-radius-15);background:var(--field);color:var(--soft);font-size:var(--font-size-13);transition:color var(--syn-time-200),background var(--syn-time-200)}
.syt-boards button:hover,.syt-boards button:focus-visible{color:var(--color-updates-tail);background:var(--syn-color-rgba-255-255-255-14)}
.syt-boards i{font-style:normal;color:var(--dim)}

.syt-memory,.syt-remembered{display:inline-flex;align-items:center;gap:6px;color:var(--syn-color-b9b9ca);white-space:normal}
.syt-memory{font-size:var(--font-size-13);white-space:nowrap}
.syt-memory:hover,.syt-memory[data-on]{color:var(--syn-color-a7f3e8)}
.syt-memory[data-on] svg{filter:drop-shadow(0 0 5px var(--syn-color-59f8de80))}
:is(.syt-memory,.syt-work):disabled{cursor:not-allowed;opacity:.5}
.syt-remembered{font-size:var(--font-size-12);line-height:1.5;margin-top:9px;color:var(--syn-color-91bdb9)}
:is(.syt-memory,.syt-remembered,.sym-head) svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;overflow:visible;flex:none}
.syt-reminder{display:flex;align-items:center;gap:11px;font-size:var(--font-size-13);line-height:1.55;color:var(--syn-color-bec3cd);padding:10px 0 0}
.syt-reminder button{color:var(--syn-color-a7f3e8);flex:none;padding:4px 0}
.syt-reminder [data-dismiss]{color:var(--syn-color-bec3cd);font-size:var(--font-size-20);line-height:1;padding:4px}
.syt-reminder button:focus-visible{outline:2px solid var(--syn-color-a7f3e8);outline-offset:2px}
.syt[data-view=empty] .syt-reminder{position:absolute;top:100%;width:100%;justify-content:center}
.syt:not([data-view=empty]):has(.syt-reminder:not([hidden])) .syt-talk{--talk-edge:244px}
@media(max-width:1100px){
  .syt[data-view=empty] .syt-composer:has(.syt-reminder:not([hidden])){width:min(700px,calc(100% - 40px))}
  .syt:has(.syt-reminder:not([hidden])) .syt-recent-label{top:calc(50% + 69px)}
  .syt:has(.syt-reminder:not([hidden])) .syt-recent{top:calc(50% + 104px)}
}
@media(max-width:650px){
  .syt{--pad:18px}
  .syt-hub{padding:12px var(--pad);height:auto;flex-wrap:wrap;row-gap:8px}
  .syt-hub-left{width:100%;justify-content:space-between}
  .syt-title{max-width:60vw}
  .syt-names{gap:14px}
  .syt-nm[data-on] b{font-size:var(--font-size-studio-kind)}
  .syt-hello{top:auto;bottom:calc(50% + 170px);padding-inline:16px}
  .syt-hello h1{font-size:var(--syn-size-compact-title);text-wrap:balance}
  .syt-hello p{margin-top:8px;font-size:var(--font-size-13);text-wrap:balance}
  .syt[data-view=empty] .syt-composer{width:calc(100% - 40px)}
  .syt-under{padding-inline:0;gap:6px 10px}
  .syt-recent{padding:0 16px;gap:14px}
  .syt-rc{min-width:0}
  .syt-talk{--talk-edge:172px}
  .syt-reminder{font-size:var(--font-size-12);gap:8px;flex-wrap:wrap;justify-content:center}
  .syt[data-view=empty] .syt-reminder span{text-align:center}
  .syt:has(.syt-reminder:not([hidden])) .syt-recent-label{top:calc(50% + 102px)}
  .syt:has(.syt-reminder:not([hidden])) .syt-recent{top:calc(50% + 136px)}
}
@media(max-height:710px){
  .syt-hello p{display:none}
  .syt-hello{top:auto;bottom:calc(50% + 164px)}
  .syt-hello h1{font-size:var(--font-size-wall-min)}
}
@media(max-height:570px),(max-width:650px) and (max-height:620px){
  .syt-hello{display:none}
  .syt[data-view=empty] .syt-composer{--empty-offset:8px}
}
.syt[data-view=talk]:has(.syt-stage) .syt-talk{--talk-edge:178px}
.sy-memory{color-scheme:dark;color:var(--ink);width:min(502px,calc(var(--awiw-viewport-width) - 30px));max-width:none;max-height:min(760px,calc(var(--awiw-viewport-height) - 34px));border-radius:var(--syn-radius-23);border:1px solid var(--syn-color-ffffff26);background:radial-gradient(ellipse at 6% 0,var(--syn-color-1e2830),transparent 57%),var(--syn-color-131419);box-shadow:var(--syn-shadow-depth-6);padding:0;margin:auto;position:fixed;inset:0;font:inherit;line-height:1.5;letter-spacing:normal}
.sy-memory[open]{display:flex;flex-direction:column;animation:syt-rise var(--syn-time-300) var(--ease) both}
.sy-memory::backdrop{background:var(--syn-color-050609ac);backdrop-filter:blur(6px)}
.sym-head,.sym-actions,.sym-select,.sym-items label{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sym-head,.sym-actions{padding:18px 24px;flex:none}
.sym-head h2{display:flex;line-height:1.3;align-items:center;gap:10px;font-weight:600;font-size:var(--font-size-studio-kind)}
.sym-head h2 span{color:var(--syn-color-909aaa);font-weight:400}
.sym-head svg{width:23px;height:23px;color:var(--syn-color-9aeade);filter:drop-shadow(0 0 6px var(--syn-color-76feee75))}
.sym-head button{color:var(--soft);font-size:var(--syn-size-24);line-height:1;width:34px;height:34px;text-align:center;border-radius:50%}
.sym-body{overflow:auto;min-height:0;padding:0 24px;scrollbar-width:thin;scrollbar-color:var(--syn-color-b3d5ff4a) transparent;overscroll-behavior:contain}
.sym-modes{display:flex;border:1px solid var(--syn-color-ffffff1a);border-radius:var(--syn-radius-14);padding:4px;gap:4px;background:var(--syn-color-05091280)}
.sym-modes button{flex:1;color:var(--syn-color-b0b4be);font-size:var(--font-size-14);text-align:center;padding:8px 3px;border-radius:var(--syn-radius-10);transition:background-color var(--syn-time-180)}
.sym-modes button[aria-pressed=true]{background:var(--syn-color-334448);color:var(--syn-color-c5fff5);font-weight:600}
.sy-memory :is(button,input):focus-visible{outline:2px solid var(--syn-color-a7f3e8);outline-offset:1px}
.sy-memory button:hover{background-color:var(--syn-color-ffffff15)}
.sy-memory p{color:var(--syn-color-b5b9c4);font-size:var(--font-size-13);margin:10px 2px;line-height:1.55}
.sym-select{padding:12px 2px 8px;border-bottom:1px solid var(--syn-color-ffffff20);font-size:var(--font-size-14);flex-wrap:wrap}
.sym-select small,.sym-items small{line-height:1.6;color:var(--syn-color-b8c5f7);font-size:var(--font-size-12)}
.sym-items{font-size:var(--font-size-13);margin-bottom:20px}
.sym-items label{min-height:44px;cursor:pointer;border-bottom:1px solid var(--syn-color-ffffff13);padding:7px 2px}
.sym-items label span:first-of-type{flex:1;font-size:var(--font-size-14)}
.sym-items label span:last-child{color:var(--syn-color-abeee2);text-align:right;font-variant-numeric:tabular-nums}
.sym-items label:not(:has(:checked)) span:last-child{color:var(--syn-color-c5c9d5)}
.sym-items input{width:17px;height:17px;margin:0;accent-color:var(--syn-color-96eada);appearance:auto;flex:none;cursor:pointer}
.sy-memory .sym-notice{border-top:1px solid var(--syn-color-ffffff1a);padding:12px 0 0;margin:4px 24px 2px;color:var(--syn-color-bec3cd);font-size:var(--font-size-12);flex:none}
.sym-actions{font-size:var(--font-size-14);gap:12px}
.sym-actions [data-apply]{margin-left:auto}
.sym-actions [data-off]{color:var(--syn-color-c4c8d3);padding:8px;border-radius:var(--syn-radius-10)}
.sym-actions [data-apply]{border-radius:var(--radius-24);padding:10px 26px;background:var(--lime);font-weight:650;color:var(--syn-color-121410)}
.sym-actions [data-apply]:disabled{opacity:.45;cursor:default}
@media(max-width:580px),(max-height:640px){
  .sym-head,.sym-actions{padding:10px 16px}
  .sym-body{padding-inline:16px}
  .sym-items label{gap:7px;min-height:39px}
  .sym-items label span:last-child{max-width:55%}
  .sym-items small{display:block}
  .sym-items{margin-bottom:13px}
  .sym-select{padding-top:4px;gap:3px}
  .sy-memory p{font-size:var(--font-size-12)}
  .sy-memory .sym-notice{margin:0 16px;padding-top:8px}
}
.syt-work{display:inline-flex;align-items:center;gap:5px;color:var(--soft);font-size:var(--font-size-13);min-width:0}
.syt-work span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:min(148px,36vw)}
.syt-work:hover,.syt-work[data-linked]{color:var(--syn-color-a7f3e8)}
.syt-work[data-linked] svg{filter:drop-shadow(0 0 4px var(--syn-color-59f8de80))}
.sy-work{width:min(518px,calc(100vw - 28px));overflow-wrap:anywhere}
.sy-work .sym-body{padding-bottom:16px}
.sy-work .sym-actions{border-top:1px solid var(--syn-color-ffffff16);flex-wrap:wrap}
.sy-work .sym-actions[hidden],.sy-work .syw-alert:empty{display:none}
.sy-work .sym-actions [data-apply]{padding:10px 17px}
.sy-work small,.sy-work [data-back]{font-size:var(--font-size-12);color:var(--syn-color-b0b9c7);line-height:1.7;display:block}
.sy-work [data-back]:hover{color:var(--syn-color-b0fff1)}
.sy-work .syw-search{width:100%;border:0;border-bottom:1px solid var(--syn-color-77979a);background:transparent;color:var(--ink);font:inherit;font-size:var(--font-size-13);padding:9px 4px;margin:2px 0 10px}
.sy-work :focus-visible,.syt-work:focus-visible{outline:2px solid var(--syn-color-9bece1);outline-offset:1px}
.sy-work .syw-list button{display:block;text-align:left;width:100%;padding:12px 7px;border-bottom:1px solid var(--syn-color-ffffff12);line-height:1.55;white-space:normal}
.sy-work .syw-list button:hover,.sy-work .syw-list button:focus-visible{color:var(--syn-color-b0fff1);background:var(--syn-color-a0ead90b)}
.sy-work header{margin:18px 0}
.sy-work h3{font-size:var(--syn-size-23);letter-spacing:-.025em;margin:3px 0;font-weight:550}
.syw-track{margin:22px 0;color:var(--syn-color-dfe6ec);font-size:var(--font-size-14)}
.syw-track>div{position:relative;display:flex;align-items:baseline;gap:14px;padding:0 0 15px 22px}
.syw-track>div:last-child{padding-bottom:0}
.syw-track>div:not(:last-child)::before{content:"";position:absolute;left:6px;top:11px;height:100%;width:1px;background:var(--syn-color-92e3d76b)}
.syw-track>div::after{content:"";position:absolute;left:3px;top:7px;width:7px;height:7px;border-radius:50%;background:var(--syn-color-a7f3e8);box-shadow:var(--syn-shadow-depth-7)}
.syw-track>[data-type=pending]::after{background:var(--syn-color-191e25);box-shadow:var(--syn-shadow-depth-8)}
.syw-track b{color:var(--syn-color-a7f3e8);font-size:var(--font-size-13);min-width:2.1em;font-weight:550;flex:none}
.syw-track [data-type=pending] b{color:var(--syn-color-cbc4ff)}
.sy-work .syw-note{padding-top:15px;border-top:1px solid var(--syn-color-ffffff17);color:var(--syn-color-d6dce3)}
.sy-work .syw-alert{color:var(--syn-color-ffd09b)}

/* A single luminous thread joins the two requests to be compared. */
.syt-forecast{display:contents}
.syt-suggestion button[hidden]{display:none}
.syt-suggestion button.syt-review-trigger{color:var(--syn-color-d5c9fa)}
.syt-suggestion button.syt-review-trigger::before{content:"✧";color:inherit}
.syt-review{box-sizing:border-box;width:min(420px,calc(var(--awiw-viewport-width) - 32px));max-height:calc(var(--awiw-viewport-height)*.88);overflow:auto;padding:26px;border-radius:var(--radius-24);border:1px solid var(--syn-color-b7cbf338);background:var(--syn-color-18191f);color:var(--syn-color-eff1fa);box-shadow:var(--syn-shadow-depth-9);font:inherit;text-align:left;word-break:keep-all;color-scheme:dark}
.syt-review::backdrop{background:var(--syn-color-09090bb8);backdrop-filter:blur(7px)}
.syt-review h3{margin:0;font-size:var(--font-size-studio-kind);letter-spacing:-.03em;font-weight:620}
.syt-review dl:not(:empty){display:grid;grid-template-columns:auto 1fr;gap:14px;margin:22px 0;position:relative}
.syt-review dl:not(:empty)::before{content:"";position:absolute;left:4px;top:11px;bottom:11px;width:1px;background:linear-gradient(var(--syn-color-ceb7ff),var(--syn-color-9deaff))}
.syt-review dt{font-size:var(--font-size-13);line-height:22px;color:var(--syn-color-ceb7ff);align-self:start}
.syt-review dt:last-of-type{color:var(--syn-color-9deaff);align-self:end}
.syt-review dt::before{display:inline-block;content:"";width:9px;height:9px;margin-right:9px;background:currentColor;box-shadow:var(--syn-shadow-depth-10);border-radius:50%}
.syt-review dd{margin:0;font-size:var(--font-size-search-text);line-height:22px;overflow-wrap:anywhere}
.syt-review p{font-size:var(--font-size-13);line-height:1.65;color:var(--syn-color-bcc5d8);margin:16px 0}
.syt-review div{display:flex;flex-wrap:wrap;gap:8px}
.syt-review button{cursor:pointer;color:inherit;background:transparent;font:inherit;font-size:var(--font-size-14);padding:10px;border:0;min-height:44px;border-radius:var(--syn-radius-13)}
.syt-review div button{flex:1 1 96px;background:var(--syn-color-292d38);font-weight:560}
.syt-review button small{display:block;font-size:var(--font-size-11);color:var(--syn-color-bbc7df);margin-top:3px;overflow-wrap:anywhere}
.syt-review>button{display:block;margin:8px auto -10px;color:var(--syn-color-c3ccdc)}
.syt-review button:hover:not(:disabled){background:var(--syn-color-334054)}
.syt-review button:focus-visible,.syt-review-trigger:focus-visible{outline:2px solid var(--syn-color-9deaff);outline-offset:2px}
.syt-review button:disabled{opacity:.58;cursor:wait}
@media(prefers-reduced-motion:no-preference){
 .syt-review dl:not(:empty)::before{transform-origin:top;animation:syt-review-link var(--syn-time-320) ease-out}
 @keyframes syt-review-link{from{transform:scaleY(0)}}
}
@media(max-width:455px){
 .syt-review{padding:20px 16px}
 .syt-review h3{font-size:var(--font-size-news-list)}
 .syt-review dl:not(:empty){margin:15px 0;gap:10px}
 .syt-review dd{font-size:var(--font-size-14)}
 .syt-review p{margin:12px 0}
 .syt-review div{gap:5px}
 .syt-review div button{flex:1 1 0;min-width:0;font-size:var(--font-size-13);padding:9px 2px}
 .syt-review button small{font-size:var(--font-size-10)}
}
:host-context([data-motion=reduced]){--syn-time-100:0s;--syn-time-150:0s;--syn-time-180:0s;--syn-time-200:0s;--syn-time-250:0s;--syn-time-300:0s;--syn-time-320:0s;--syn-time-350:0s;--syn-time-400:0s;--syn-time-420:0s;--syn-time-450:0s;--syn-time-500:0s;--syn-time-550:0s;--syn-time-600:0s;--syn-time-700:0s;--syn-time-800:0s;--syn-time-900:0s;--syn-time-1000:0s;--syn-time-1100:0s;--syn-time-1200:0s;--syn-time-1600:0s;--syn-time-2400:0s;}
@media(prefers-reduced-motion:reduce){:host{--syn-time-100:0s;--syn-time-150:0s;--syn-time-180:0s;--syn-time-200:0s;--syn-time-250:0s;--syn-time-300:0s;--syn-time-320:0s;--syn-time-350:0s;--syn-time-400:0s;--syn-time-420:0s;--syn-time-450:0s;--syn-time-500:0s;--syn-time-550:0s;--syn-time-600:0s;--syn-time-700:0s;--syn-time-800:0s;--syn-time-900:0s;--syn-time-1000:0s;--syn-time-1100:0s;--syn-time-1200:0s;--syn-time-1600:0s;--syn-time-2400:0s;}}
`;
