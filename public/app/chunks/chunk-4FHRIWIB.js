import{a as i}from"./chunk-GWIM5YYE.js";var e=class{writing=!1;repaint;constructor(t){this.repaint=t}wake=()=>{this.writing||(this.writing=!0,this.repaint())};settle(t){let r=t.querySelector(".prompt");r?.blur(),r&&(r.scrollTop=0),this.writing&&(this.writing=!1,this.repaint())}resting(t){return t&&!this.writing}},n=i`
  .prompt {transition:max-height var(--duration-slow) var(--ease-motion)}
  .dock[data-resting] .prompt {max-height:var(--prompt-line,32px);overflow:hidden;cursor:pointer;mask-image:linear-gradient(90deg,var(--create-paper) 88%,transparent)}
  :host-context([data-motion=reduced]) .prompt {transition:none}
`;export{e as a,n as b};
