import{a as l}from"./chunk-63V3DLIJ.js";import{a as n,b as t,e}from"./chunk-GWIM5YYE.js";var g=i=>i.toLocaleString(l()==="ko"?"ko-KR":"en-US");function m(i,a,c,o,p="",r=""){return t`<button type="button" class=${"lib-title "+p} title=${a} @click=${c}>${i}${r?t`<span class="picked"> › ${r}</span>`:e}${o===void 0?e:t`<span>${o}</span>`}</button>`}var d=n`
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
`;export{g as a,m as b,d as c};
