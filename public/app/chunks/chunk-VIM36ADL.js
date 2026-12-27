import{a as e}from"./chunk-2DT7TCAF.js";import{a as y}from"./chunk-D35U5AMF.js";import{g as r,h as v}from"./chunk-VHVNWUB2.js";import{a as d}from"./chunk-PBMMDD2N.js";import{a as $}from"./chunk-3D4TNQSZ.js";import{a as m,c as b}from"./chunk-HPEIZJGS.js";import{a as u,b as o,h as f,i as w,k as x}from"./chunk-GWIM5YYE.js";var l=[{id:"PG",label:"PG"},{id:"PG13",label:"PG-13"},{id:"R",label:"R"},{id:"X",label:"X"},{id:"XXX",label:"XXX"}];function j(n){return n?.configured?l.filter(t=>n.levels.includes(t.id)).map(t=>t.label).join(" · "):e("chooseRatings")}var p=null,k=!1,R=!1,P=()=>p??=document.body.appendChild(document.createElement("awiw-civitai-ratings"));function C(){k=!0,P().show()}function q(){p?.hide()}var F=()=>!!p?.open;function H(n){R=n,n&&P().prompt()}var c=class extends f{static properties={open:{state:!0},draft:{state:!0},saving:{state:!0},failure:{state:!0}};#t=b();#e=!1;#a=()=>{};constructor(){super(),this.open=!1,this.draft=[],this.saving=!1,this.failure=""}static styles=[w,$,y,u`
    :host { display: contents; }
    fieldset { min-width: 0; margin: 26px 0 0; padding: 0; border: 0; }
    legend { padding: 0; margin: 0 0 18px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    /* Each rating as wide as its own words (PG-13 as wide as its big word, its line below wraps as the old one did), the
       room left shared evenly between them: the app window is narrower than the old one (708 px inside, old 820). */
    .options { display: grid; grid-template-columns: max-content min-content max-content max-content max-content; justify-content: space-between; gap: 8px 12px; }
    label { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; cursor: pointer; }
    input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
    strong {
      font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1; white-space: nowrap;
      color: color-mix(in srgb, var(--color-ink) 24%, transparent); transition: color var(--duration-fast);
    }
    label:hover strong { color: color-mix(in srgb, var(--color-ink) 55%, transparent); }
    label:has(:checked) strong { color: var(--color-ink); }
    label:has(:focus-visible) strong { outline: var(--focus-outline); outline-offset: var(--focus-gap); border-radius: var(--radius-6); }
    label span { display: flex; align-items: baseline; gap: 8px; font-size: var(--font-size-13); line-height: 1.45; color: var(--color-ink-muted); }
    label span::before {
      content: ''; flex: 0 0 8px; width: 8px; height: 8px; border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--color-ink) 18%, transparent); transition: background var(--duration-base);
    }
    label:has(:checked) span::before { background: var(--color-accent); }
    fieldset:disabled label { cursor: default; }
    .presets { display: flex; gap: 28px; margin: 30px 0 26px; }
    .error { margin-top: 14px; }
    footer { margin-top: 26px; }
    footer [role=status] { margin-right: auto; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  `];connectedCallback(){super.connectedCallback(),this.#t=r.get(),this.#a=r.subscribe(t=>{this.#t=t,this.open&&!this.#e&&t.data&&(this.draft=[...t.data.levels]),this.requestUpdate(),this.prompt()})}disconnectedCallback(){super.disconnectedCallback(),this.#a()}updated(t){t.has("open")&&x(this,"awiw-civitai-window",{})}prompt(){let t=this.#t.data;R&&!k&&t&&!t.configured&&C()}show(){this.#e=!1,this.failure="",this.draft=[...this.#t.data?.levels??[]],this.open=!0}hide(){this.saving||(this.open=!1)}#i(t){this.#e=!0,this.draft=t}#s(t,a){this.#i(l.filter(s=>s.id===t?a:this.draft.includes(s.id)).map(s=>s.id))}async#n(t){if(t.preventDefault(),!(this.saving||!this.#t.data||!this.draft.length)){this.saving=!0,this.failure="";try{await v([...this.draft]),this.saving=!1,this.hide()}catch(a){this.failure=m(a).message||e("ratingsLoadFailed")}this.saving=!1}}render(){let{data:t,error:a}=this.#t,s=!t&&!a,g=this.saving||s,L=this.saving?e("saving"):s?e("ratingsLoading"):this.draft.length?"":e("ratingsPickOne"),h=this.failure||(a?a.message||e("ratingsLoadFailed"):"");return o`<awiw-dialog .open=${d(this.open)} size="large" heading=${e("ratingsTitle")} close-label=${e("close")} ?busy=${this.saving}
      @awiw-close=${i=>{i.stopPropagation(),this.saving?this.requestUpdate():this.open=!1}}>
      <form @submit=${this.#n}>
        <p>${e("ratingsIntro")}</p>
        <fieldset ?disabled=${g}><legend>${e("ratingsLegend")}</legend>
          <div class="options">${l.map(i=>o`<label><input type="checkbox" name="rating" value=${i.id} .checked=${d(this.draft.includes(i.id))}
            @change=${z=>this.#s(i.id,z.target.checked)}><strong>${i.label}</strong><span>${e("rating-"+i.id)}</span></label>`)}</div>
          <div class="presets"><button type="button" class="word go" @click=${()=>this.#i(["PG","PG13"])}>PG + PG-13</button>
            <button type="button" class="word go" @click=${()=>this.#i(l.map(i=>i.id))}>${e("ratingsAll")}</button></div>
        </fieldset>
        <p class="small">${e("ratingsNote")}</p>
        ${h?o`<p class="warn error" role="alert">${h}</p>`:""}
        ${a&&!t?o`<button type="button" class="word go" @click=${()=>r.refresh()}>${e("retry")}</button>`:""}
        <footer><span role="status">${L}</span>
          <button type="button" class="word go" ?disabled=${this.saving} @click=${()=>this.hide()}>${e(t?.configured?"cancel":"later")}</button>
          <button type="submit" class="primary" ?disabled=${g||!t||!this.draft.length}>${e("ratingsSave")}</button></footer>
      </form>
    </awiw-dialog>`}};customElements.define("awiw-civitai-ratings",c);export{j as a,C as b,q as c,F as d,H as e};
