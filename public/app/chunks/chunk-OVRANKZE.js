import{a as e,b as a,h as n,i as r}from"./chunk-GWIM5YYE.js";var i=class extends n{static properties={label:{}};constructor(){super(),this.label="",this.role="status"}static styles=[r,e`
    :host { flex: 1; min-height: 260px; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--color-loading); }
    img { display: block; width: 68px; height: 56px; margin-bottom: 19px; object-fit: contain; }
    div { display: flex; align-items: center; gap: 5px; height: 8px; }
    i { width: 4px; height: 4px; border-radius: 50%; background: currentcolor; }
    p { margin: 13px 0 0; font-size: var(--font-size-12); line-height: 1.5; letter-spacing: .025em; }
    @container style(--motion: full) {
      img { animation: breathe 2s ease-in-out infinite; }
      i { opacity: .28; animation: hop 1.2s ease-in-out infinite; }
      i:nth-child(2) { animation-delay: 160ms; }
      i:nth-child(3) { animation-delay: 320ms; }
    }
    @keyframes breathe { 0%, 100% { opacity: .55; transform: translateY(2px) scale(.97); } 50% { transform: translateY(-2px); } }
    @keyframes hop { 0%, 75%, 100% { opacity: .28; } 35% { opacity: .85; transform: translateY(-2px); } }
  `];render(){return a`<img src="/public/brand/awiw-compact-light.png" alt="" draggable="false"><div aria-hidden="true"><i></i><i></i><i></i></div><p>${this.label}</p>`}};customElements.define("awiw-loading",i);var l=t=>Object.assign(new i,{label:t});export{l as a};
