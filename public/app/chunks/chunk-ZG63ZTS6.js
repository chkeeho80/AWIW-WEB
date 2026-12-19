import{a as c}from"./chunk-NHKO5KAI.js";import{g as l,h as x}from"./chunk-Z3BHB7C2.js";import{a as o,b as s,h as v,i as m,m as b,o as w,t as y}from"./chunk-4G4FHROU.js";import{e as h,f as u}from"./chunk-NWKQCS2Q.js";var k=o`
  p { margin: 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .small { font-size: var(--font-size-13); }
  .go { color: var(--color-accent); font-weight: var(--weight-regular); }
  .go:hover:not(:disabled) { color: var(--color-ink); background: none; }
  .warn { color: var(--color-progress); }
  .primary { height: 46px; padding: 0 28px; font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  footer { display: flex; align-items: center; justify-content: flex-end; gap: 28px; min-height: 46px; }
`;h("civitaiWindows",{en:{close:"Close",retry:"Retry",saving:"Saving…",chooseRatings:"Choose ratings",ratingsTitle:"Choose what you see",ratingsIntro:"One preference for Civitai Search, Curate, collections and remote previews. Your local Assets and Studio drafts are unchanged.",ratingsLegend:"Show these ratings",ratingsAll:"All ratings",ratingsLoadFailed:"Could not load content ratings.",ratingsNote:"Ratings come from Civitai. Previews without a clear rating appear only when all ratings are selected. Civitai account or regional restrictions may still apply.",ratingsLoading:"Loading your preference…",ratingsPickOne:"Select at least one rating",cancel:"Cancel",later:"Later",ratingsSave:"Save preference","rating-PG":"General audience","rating-PG13":"Mildly suggestive content","rating-R":"Mature content","rating-X":"Explicit content","rating-XXX":"Highly explicit content",feedTitle:"Add creator to feed",feedIntro:"Choose a saved feed. Its other filters stay in effect. This is saved locally in AWIW.",feedLoading:"Loading saved feeds…",feedNone:"No saved feeds yet. Create one for this creator below.",favorite:"Favorite",feedAlready:"Already added",feedCreators:"{count} creators",feedNewName:"New feed name",feedCreate:"Create & add",feedNewNote:"Only this creator · newest first · all time. You can adjust filters in Curate.",feedNew:"+ New feed for this creator",feedSaved:"Creator saved to “{name}”.",feedAlreadyIn:"This creator is already in that feed.",feedSaveFailed:"Could not save the creator."},ko:{close:"닫기",retry:"다시 시도",saving:"저장 중…",chooseRatings:"등급 선택",ratingsTitle:"표시할 콘텐츠 등급 선택",ratingsIntro:"검색, 큐레이트, 컬렉션과 Civitai 미리보기에 함께 적용됩니다. 로컬 자산과 스튜디오 초안에는 적용되지 않습니다.",ratingsLegend:"표시할 등급",ratingsAll:"모든 등급",ratingsLoadFailed:"콘텐츠 등급을 불러오지 못했습니다.",ratingsNote:"Civitai에서 제공한 등급을 사용합니다. 등급이 불명확한 미리보기는 모든 등급을 선택했을 때만 표시됩니다. Civitai 계정이나 지역 제한은 별도로 적용될 수 있습니다.",ratingsLoading:"설정을 불러오는 중…",ratingsPickOne:"등급을 하나 이상 선택하세요",cancel:"취소",later:"나중에",ratingsSave:"설정 저장","rating-PG":"전체 이용가","rating-PG13":"약한 수위의 표현","rating-R":"성인 대상 표현","rating-X":"노골적인 성인 표현","rating-XXX":"높은 수위의 성인 표현",feedTitle:"제작자를 피드에 추가",feedIntro:"저장된 피드를 선택하세요. 기존의 다른 필터는 그대로 적용되며, AWIW에 로컬로 저장됩니다.",feedLoading:"저장된 피드를 불러오는 중…",feedNone:"저장된 피드가 없습니다. 아래에서 이 제작자의 피드를 만드세요.",favorite:"즐겨찾기",feedAlready:"이미 추가됨",feedCreators:"제작자 {count}명",feedNewName:"새 피드 이름",feedCreate:"만들고 추가",feedNewNote:"이 제작자만 · 최신순 · 전체 기간. 필터는 큐레이트에서 변경할 수 있습니다.",feedNew:"+ 이 제작자의 새 피드",feedSaved:"“{name}” 피드에 제작자를 저장했습니다.",feedAlreadyIn:"이미 이 피드에 등록된 제작자입니다.",feedSaveFailed:"제작자를 저장하지 못했습니다."}});var t=(a,e)=>u("civitaiWindows."+a,e);var d=[{id:"PG",label:"PG"},{id:"PG13",label:"PG-13"},{id:"R",label:"R"},{id:"X",label:"X"},{id:"XXX",label:"XXX"}];function q(a){return a?.configured?d.filter(e=>a.levels.includes(e.id)).map(e=>e.label).join(" · "):t("chooseRatings")}var C=null,$=!1,R=!1,L=()=>C??=document.body.appendChild(document.createElement("awiw-civitai-ratings"));function X(){$=!0,L().show()}function U(){C?.hide()}function Y(a){R=a,a&&L().prompt()}var g=class extends v{static properties={open:{state:!0},draft:{state:!0},saving:{state:!0},failure:{state:!0}};#e=w();#t=!1;#a=()=>{};constructor(){super(),this.open=!1,this.draft=[],this.saving=!1,this.failure=""}static styles=[m,y,k,o`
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
    label:has(:focus-visible) strong { outline: 2px solid var(--color-accent); outline-offset: 6px; border-radius: var(--radius-4); }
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
  `];connectedCallback(){super.connectedCallback(),this.#e=l.get(),this.#a=l.subscribe(e=>{this.#e=e,this.open&&!this.#t&&e.data&&(this.draft=[...e.data.levels]),this.requestUpdate(),this.prompt()})}disconnectedCallback(){super.disconnectedCallback(),this.#a()}prompt(){let e=this.#e.data;R&&!$&&e&&!e.configured&&X()}show(){this.#t=!1,this.failure="",this.draft=[...this.#e.data?.levels??[]],this.open=!0}hide(){this.saving||(this.open=!1)}#i(e){this.#t=!0,this.draft=e}#r(e,r){this.#i(d.filter(n=>n.id===e?r:this.draft.includes(n.id)).map(n=>n.id))}async#n(e){if(e.preventDefault(),!(this.saving||!this.#e.data||!this.draft.length)){this.saving=!0,this.failure="";try{await x([...this.draft]),this.saving=!1,this.hide()}catch(r){this.failure=b(r).message||t("ratingsLoadFailed")}this.saving=!1}}render(){let{data:e,error:r}=this.#e,n=!e&&!r,f=this.saving||n,N=this.saving?t("saving"):n?t("ratingsLoading"):this.draft.length?"":t("ratingsPickOne"),p=this.failure||(r?r.message||t("ratingsLoadFailed"):"");return s`<awiw-dialog .open=${c(this.open)} size="large" heading=${t("ratingsTitle")} close-label=${t("close")} ?busy=${this.saving}
      @awiw-close=${i=>{i.stopPropagation(),this.saving?this.requestUpdate():this.open=!1}}>
      <form @submit=${this.#n}>
        <p>${t("ratingsIntro")}</p>
        <fieldset ?disabled=${f}><legend>${t("ratingsLegend")}</legend>
          <div class="options">${d.map(i=>s`<label><input type="checkbox" name="rating" value=${i.id} .checked=${c(this.draft.includes(i.id))}
            @change=${P=>this.#r(i.id,P.target.checked)}><strong>${i.label}</strong><span>${t("rating-"+i.id)}</span></label>`)}</div>
          <div class="presets"><button type="button" class="word go" @click=${()=>this.#i(["PG","PG13"])}>PG + PG-13</button>
            <button type="button" class="word go" @click=${()=>this.#i(d.map(i=>i.id))}>${t("ratingsAll")}</button></div>
        </fieldset>
        <p class="small">${t("ratingsNote")}</p>
        ${p?s`<p class="warn error" role="alert">${p}</p>`:""}
        ${r&&!e?s`<button type="button" class="word go" @click=${()=>l.refresh()}>${t("retry")}</button>`:""}
        <footer><span role="status">${N}</span>
          <button type="button" class="word go" ?disabled=${this.saving} @click=${()=>this.hide()}>${t(e?.configured?"cancel":"later")}</button>
          <button type="submit" class="primary" ?disabled=${f||!e||!this.draft.length}>${t("ratingsSave")}</button></footer>
      </form>
    </awiw-dialog>`}};customElements.define("awiw-civitai-ratings",g);export{k as a,t as b,q as c,X as d,U as e,Y as f};
