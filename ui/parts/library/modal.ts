import {css,html,type TemplateResult} from 'lit';
import {ref} from 'lit/directives/ref.js';
import {koEn as L} from '../../../shared/i18n.js';

// These asset windows occupy the entire viewport, including the sidebar.
export function show(element?:Element){
  if(element instanceof HTMLDialogElement)queueMicrotask(()=>{
    if(!element.isConnected||element.open)return;
    element.showModal();
    // Loading dialogs should not capture text or activate a default action.
    if(element.hasAttribute('data-neutral-focus')){
      const active=(element.getRootNode() as Document|ShadowRoot).activeElement;
      if(active instanceof HTMLElement&&element.contains(active))active.blur();
    }
  });
}
export function libraryDialog(kind:'compare'|'link-search',title:string,close:()=>void,body:TemplateResult,busy=false,subtitle?:string){
  return html`<dialog class=${'library-dialog '+kind} aria-label=${title} ?data-neutral-focus=${kind==='link-search'} ${ref(show)}
    @cancel=${(e:Event)=>{e.preventDefault();if(!busy)close();}}>
    <header><div><h2>${title}</h2>${subtitle?html`<p>${subtitle}</p>`:null}</div><button type="button" ?disabled=${busy} @click=${close}>${L('닫기','Close')}</button></header>
    ${body}
  </dialog>`;
}
export const fieldStyle=css`
  min-width:0; width:100%; font-family:inherit; font-size:var(--font-size-13);
  border-radius:var(--radius-7); background:var(--color-curate-picture); color:var(--color-library-dialog-ink);
`;

export const dialogStyle=css`
  .library-dialog {
    margin:auto; max-width:none; max-height:calc(var(--awiw-viewport-height) - 32px);
    border:1px solid var(--color-letter-image-line); border-radius:var(--radius-12);
    background:var(--dialog-surface,var(--color-letter-image-ground)); color:var(--color-library-dialog-ink); overflow:auto;
    font-size:var(--font-size-14); line-height:1.5; box-shadow:var(--shadow-library-dialog);
  }
  .library-dialog[open] { display:flex; flex-direction:column; gap:var(--dialog-gap,12px); }
  .library-dialog::backdrop { background:var(--color-chain-scrim); backdrop-filter:blur(3px); }
  .library-dialog header { display:flex; flex:none; align-items:var(--header-align,center); justify-content:space-between; gap:10px; }
  .library-dialog h2 { letter-spacing:var(--tracking-library-heading); font-size:var(--dialog-heading,var(--font-size-20)); font-weight:640; margin:var(--heading-space,0) 0 0; line-height:1.3; }
  .library-dialog header p { margin:6px 0 0; line-height:1.6; font-size:var(--dialog-note,var(--font-size-12)); color:var(--color-library-muted); overflow-wrap:anywhere; }
  .link-content :is(input,select) { ${fieldStyle} border:1px solid var(--color-letter-image-line); }
  .library-dialog header button,.link-content form button {
    flex:none; font-size:var(--font-size-13); font-weight:var(--button-weight,520); line-height:1.4; padding:8px 12px;
    background:var(--button-fill,var(--color-raised-2));
  }
  .library-dialog header button { border:1px solid var(--color-letter-image-line); border-radius:var(--radius-search-picture); }
  .link-content form button { border:1px solid transparent; border-radius:var(--radius-8); }
  .compare footer { display:flex; align-items:center; flex:none; gap:var(--footer-gap,10px); justify-content:end; }
  .library-dialog button:disabled { opacity:.48; cursor:default; }
  .library-dialog button:not(:disabled):hover { filter:brightness(1.12); }
  .library-dialog ul { list-style:none; margin:0; padding:0; max-height:calc(var(--awiw-viewport-height)*.45); overflow:auto; }
  .library-dialog li { display:grid; gap:4px; padding:7px 0; overflow-wrap:anywhere; }
  .library-dialog .main-action { --button-fill:var(--color-accent); --button-weight:600; color:var(--color-on-accent); }
`;
