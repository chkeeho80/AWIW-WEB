import{a as r,c as a}from"./chunk-NQ2OD2AA.js";import{b as l,c as i,f as o}from"./chunk-5JIVI2PG.js";var g=t=>t.toLocaleString(r()==="ko"?"ko-KR":"en-US"),x=(t=0)=>t>=1073741824?(t/1073741824).toFixed(2)+" GB":t>=1048576?(t/1048576).toFixed(1)+" MB":t?Math.max(1,Math.round(t/1024))+" KB":"",h=()=>a("이 파일은 손상되어 읽을 수 없어요","This file is damaged and cannot be read");function b(t,c,p,e,s="",n=""){return i`<button type="button" class=${"lib-title "+s} title=${c} @click=${p}>${t}${n?i`<span class="picked"> › ${n}</span>`:o}${e===void 0?o:i`<span>${e}</span>`}</button>`}var f=l`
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
`;export{g as a,x as b,h as c,b as d,f as e};
