import{b as a,i as o,m as i}from"./chunk-5JIVI2PG.js";var s=class extends o{get held(){return!1}#e=null;#t=null;ask(t){let e=document.body.querySelector(`:scope > ${this.localName}`);if(t?.aborted||e?.held)return Promise.resolve(this.none);e?.leave(),this.#t=i();let r=new Promise(n=>{this.#e=n});return t?.addEventListener("abort",()=>this.leave(),{once:!0}),document.body.append(this),r}answer(t){let e=this.#e;e&&(this.#e=null,this.remove(),this.#t?.isConnected&&this.#t.focus({preventScroll:!0}),e(t))}leave=()=>{this.held||this.answer(this.none)};get dialog(){return this.renderRoot.querySelector("dialog")}firstUpdated(t){if(!this.isConnected)return;let{dialog:e}=this;e.addEventListener("cancel",r=>{r.preventDefault(),this.leave()}),e.showModal()}updated(t){this.dialog.setAttribute("closedby",this.held?"none":"closerequest")}},h=a`
  :host { display: contents; }
  dialog {
    position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); margin: auto; height: fit-content; max-height: min(88dvh, 980px);
    width: min(var(--ask-width), calc(100vw - var(--sidebar-width, 0px) - 40px)); max-width: none; padding: 0; border: 0;
    border-radius: var(--radius-24); overflow: auto; scrollbar-width: thin; background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window);
  }
  dialog[open] { animation: arrive var(--duration-slow) var(--ease-out); }
  dialog::backdrop { left: var(--sidebar-width, 0px); background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); }
  h2 { margin: 0; font-weight: var(--weight-bold); line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); overflow-wrap: anywhere; word-break: keep-all; }
  @media (min-height: 1300px) and (min-width: 2200px) { dialog { zoom: 1.25; inset: 0 0 0 calc(var(--sidebar-width, 0px) / 1.25); } }
  @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
`;export{s as a,h as b};
