import{a as r}from"./chunk-OLNI66LD.js";var a=r`
.ci-rm-pair {
  position:absolute; z-index:var(--syn-layer-10); bottom:calc(100% + 10px); left:4px; width:max-content; max-width:calc(100% - 8px);
  color:var(--syn-color-e8f3ff); background:radial-gradient(ellipse at top left,var(--syn-color-183b46),transparent 64%),var(--syn-color-131828f7);
  border:1px solid var(--syn-color-91e3ed40); border-radius:var(--radius-24); box-shadow:var(--syn-shadow-depth-11);
  font-size:var(--font-size-12); line-height:1.5; text-align:left; color-scheme:dark;
}
.ci-rm-pair.is-open { width:min(440px,calc(100% - 8px)); border-radius:var(--syn-radius-18); }
.ci-rm-pair button { border:0; background:transparent; padding:0; color:inherit; font:inherit; cursor:pointer; }
.ci-rm-pair button:focus-visible { outline:2px solid var(--syn-color-9decf2); outline-offset:1px; }
.ci-rm-head,.ci-rm-head [data-rm-show],.ci-rm-note { display:flex; align-items:center; gap:10px; }
.ci-rm-head { padding:3px 5px 3px 12px; }
.ci-rm-head [data-rm-show] { flex:1; min-height:30px; color:var(--syn-color-9df5e4); font-weight:650; }
.ci-rm-head [data-rm-show] span { color:var(--syn-color-e1ebfc); font-weight:500; }
.ci-rm-head [data-rm-show]:hover span { color:var(--color-updates-tail); }
.ci-rm-head [data-rm-show] b { margin-left:auto; transform:translateY(3px); }
.ci-rm-head [aria-expanded=true] b { transform:translateY(-2px) rotate(180deg); }
.ci-rm-head i { width:18px; height:18px; position:relative; border:1px solid var(--syn-color-91d9ff91); border-radius:50%; box-shadow:var(--syn-shadow-depth-12); }
.ci-rm-head i::before { content:""; position:absolute; inset:1px; background:linear-gradient(135deg,var(--syn-color-98fff0),var(--syn-color-fcfcff),var(--syn-color-b3a0ff)); clip-path:polygon(50% 0,63% 37%,100% 50%,63% 63%,50% 100%,37% 63%,0 50%,37% 37%); }
.ci-rm-head i::after { content:""; position:absolute; inset:-1px; border-radius:50%; background:radial-gradient(circle at 50% 8%,var(--syn-color-d9feff) 1px,transparent 2px); animation:ci-rm-orbit var(--syn-time-7000) linear infinite; }
@keyframes ci-rm-orbit { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion:reduce) { .ci-rm-head i::after { animation:none; } }
.ci-rm-head [data-rm-dismiss] { font-size:var(--font-size-18); color:var(--syn-color-9cacc2); width:27px; height:27px; border-radius:50%; }
.ci-rm-head [data-rm-dismiss]:hover { color:var(--color-updates-tail); background:var(--syn-color-ffffff15); }
.ci-rm-list { max-height:min(36vh,320px); overflow:auto; padding:0 9px; overscroll-behavior:contain; }
.ci-rm-list > div { display:grid; gap:2px 10px; grid-template-columns:minmax(0,1fr) auto; align-items:center; overflow-wrap:anywhere; border-top:1px solid var(--syn-color-b0ceff21); padding:10px 5px; }
.ci-rm-list small { grid-column:1/-1; font-size:var(--font-size-11); color:var(--syn-color-a4dace); margin-bottom:3px; }
.ci-rm-list span { color:var(--syn-color-99abcd); display:inline-block; min-width:40px; font-size:var(--font-size-11); }
.ci-rm-list [data-rm-open] { grid-column:2; grid-row:2/4; padding:7px 10px; border-radius:var(--syn-radius-10); background:var(--syn-color-7ee9d81c); border:1px solid var(--syn-color-75e6d541); color:var(--syn-color-abfaeb); }
.ci-rm-list [data-rm-open]:hover { background:var(--syn-color-7ee9d832); }
.ci-rm-list button:disabled { opacity:.6; cursor:wait; }
.ci-rm-note { border-top:1px solid var(--syn-color-b0ceff21); padding:10px 14px; justify-content:space-between; color:var(--syn-color-b4c4da); font-size:var(--font-size-11); }
.ci-rm-note [data-rm-off] { flex:none; color:var(--syn-color-c5ccd9); text-decoration:underline; text-underline-offset:3px; }
@media (max-width:600px) {
  .ci-rm-list > div { display:flex; flex-direction:column; align-items:stretch; }
  .ci-rm-list [data-rm-open] { margin-top:4px; }
}
.syt[data-view=empty] .ci-rm-pair { bottom:auto; top:calc(100% + 8px + var(--ci-rm-offset,0px)); left:50%; transform:translateX(-50%); }
.syt[data-view=empty] .ci-rm-list { max-height:clamp(80px,calc(32vh - 48px),220px); }
.ci-rm-notice { position:absolute; bottom:calc(100% + 15px); width:max-content; max-width:100%; color:var(--syn-color-c6ecea); font-size:var(--font-size-13); }
@media(max-height:680px) {
  .syt[data-view=empty] .ci-rm-pair.is-open { top:50%; transform:translate(-50%,-50%); }
}
.ci-rm-pair .rm-one-choose {
  display:flex;align-items:center;justify-content:space-between;gap:14px;font:inherit;font-weight:650;
  cursor:pointer;border-radius:var(--syn-radius-11);
  color:var(--syn-color-c0fff0);background:linear-gradient(112deg,var(--syn-color-41cbb927),var(--syn-color-9585fb23));border:1px solid var(--syn-color-7ce0d442);
}
.ci-rm-pair .rm-one-choose { padding:8px 12px;margin:1px 10px 8px;width:calc(100% - 20px); }
.ci-rm-pair .rm-one-choose:disabled { opacity:.55;cursor:wait; }
.ci-rm-pair .rm-one-choose:hover { border-color:var(--syn-color-93eedea6); }
.rm-one-choose span { line-height:.9;font-size:var(--font-size-18); }
:host-context([data-motion=reduced]){--syn-time-7000:0s;}
@media(prefers-reduced-motion:reduce){:host{--syn-time-7000:0s;}}
`;export{a};
