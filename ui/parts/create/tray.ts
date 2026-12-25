import {css} from 'lit';

// What unfolds from the words of the composer and stands around them (Video's pictures and ideas, Music's lyrics): the
// small words at the end of the sentence, the unfolded list with its line to write in, and the notice under the words.
export const trayStyles=css`
  .tools{display:flex;gap:22px;margin-left:auto}
  .tools button{height:35px;font-size:var(--font-size-create-add);color:var(--create-muted);transition:color var(--duration-fast),opacity var(--duration-base)}
  .tools button:is(:hover:enabled,[aria-expanded=true]){color:var(--create-paper)}
  .sentence:has(.dial:is(:hover,:has(:focus-visible))) .tools{opacity:.22}
  .notice{display:flex;align-items:center;flex-wrap:wrap;gap:6px 18px;padding:0 28px 18px var(--words-from,28px);margin-top:-8px;font-size:var(--font-size-13);line-height:1.5;color:var(--create-muted)}
  .notice span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
  .dock[data-resting] .notice{margin-top:0}
  .notice button{color:var(--create-paper);font-weight:650}
  .notice button:hover{color:var(--color-accent)}
  .tray{padding:18px 28px 8px;max-height:calc(100cqh - 330px);overflow:auto;scrollbar-width:none;font-size:var(--font-size-create-how)}
  .tray header{display:flex;align-items:center;gap:22px;min-height:32px;margin-bottom:12px;color:var(--create-muted)}
  .tray header .shut{font-size:var(--font-size-20)}
  .tray header button:hover:enabled{color:var(--create-paper)}
  .tray header i{flex:1}
  .tray header :is(button,label){white-space:nowrap}
  .tray strong{color:var(--create-paper);font-size:var(--font-size-create-add)}
  .tray .choices{--choices-on:var(--create-word)}
  .tray p{margin:4px 0 10px;color:var(--create-muted)}
  .tray input.say{width:100%;height:38px;margin-top:12px;padding:0 14px;border:0;background:var(--create-line);font-size:var(--font-size-14)}
  .tips{display:grid;grid-template-columns:repeat(3,1fr);gap:20px 30px;padding:18px 0 10px;transition:opacity var(--duration-base)}
  .tips[data-busy]{opacity:.45}
  .tips p{grid-column:1/-1}
  .tips article>button{display:grid;gap:6px;width:100%;align-content:start;text-align:left;color:var(--create-muted);font-size:var(--font-size-14);line-height:1.55;word-break:keep-all;transition:color var(--duration-fast),translate .4s var(--ease-motion)}
  .tips article>button>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;overflow:hidden}
  .tips b{color:var(--create-paper);font-size:var(--font-size-create-choice);letter-spacing:-.015em;transition:color var(--duration-fast)}
  .tips article>button:hover:enabled{translate:0 -3px;color:var(--create-paper)}
  .tips article>button:hover:enabled b{color:var(--create-word)}
  .tips small{display:flex;gap:14px;margin-top:8px;color:var(--create-muted);font-size:var(--font-size-12)}
  .tips .fix:hover{color:var(--create-paper)}
  .settings-pane .hint{color:var(--create-muted);font-size:var(--font-size-12)}
  @keyframes breathing{50%{opacity:.4}}
  @container style(--motion:full){
    .tray{animation:rise .55s var(--ease-motion)}
    .tips article{animation:rise .55s var(--ease-motion) backwards;animation-delay:calc(var(--n,0)*90ms)}
    .working span{animation:breathing 1.6s ease-in-out infinite}
  }
  @media(max-width:800px){.tools{margin-left:0}}
`;
