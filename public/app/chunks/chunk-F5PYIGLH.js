import{a as p,b as r,e as a}from"./chunk-OLNI66LD.js";import{a as c}from"./chunk-5X7LX6OG.js";function s(e){let t;function n(){t?.remove(),t=void 0}function i(l,o){n(),t=new e,t.context=o,l.replaceChildren(t)}return{mount:i,unmount:n}}var b=e=>e.toLocaleString(c()==="ko"?"ko-KR":"en-US");function g(e,t,n,i,l="",o=""){return r`<button type="button" class=${"lib-title "+l} title=${t} @click=${n}>${e}${o?r`<span class="picked"> › ${o}</span>`:a}${i===void 0?a:r`<span>${i}</span>`}</button>`}var f=p`
  @media(min-width:721px) and (min-height:860px){:host-context(html:not([data-ui-viewport=mobile])){--library-edge:84px;}}
  .lib-title {
    display:block; margin:0; padding:0; text-align:left; white-space:nowrap;
    font-size:var(--font-size-12); font-weight:600; line-height:18px;
    letter-spacing:.04em; color:var(--color-library-accent);
  }
  .picked { color:var(--color-library-title); }
  .lib-title span:not(.picked) {
    margin-left:10px; font-weight:400; letter-spacing:.02em;
    color:var(--color-library-count); font-variant-numeric:tabular-nums;
  }
  .lib-title:hover span { color:var(--color-library-title); }
`;export{s as a,b,g as c,f as d};
