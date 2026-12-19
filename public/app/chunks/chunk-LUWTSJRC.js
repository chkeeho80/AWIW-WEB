var V=globalThis,et=r=>r,R=V.trustedTypes,it=R?R.createPolicy("lit-html",{createHTML:r=>r}):void 0,W="$lit$",f=`lit$${Math.random().toFixed(9).slice(2)}$`,K="?"+f,yt=`<${K}>`,w=document,C=()=>w.createComment(""),P=r=>r===null||typeof r!="object"&&typeof r!="function",J=Array.isArray,lt=r=>J(r)||typeof r?.[Symbol.iterator]=="function",F=`[ 	
\f\r]`,k=/<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g,st=/-->/g,rt=/>/g,_=RegExp(`>|${F}(?:([^\\s"'>=/]+)(${F}*=${F}*(?:[^ 	
\f\r"'\`<>=]|("|')|))|$)`,"g"),ot=/'/g,nt=/"/g,ct=/^(?:script|style|textarea|title)$/i,X=r=>(t,...e)=>({_$litType$:r,strings:t,values:e}),b=X(1),Ht=X(2),Ut=X(3),A=Symbol.for("lit-noChange"),d=Symbol.for("lit-nothing"),at=new WeakMap,y=w.createTreeWalker(w,129);function ht(r,t){if(!J(r)||!r.hasOwnProperty("raw"))throw Error("invalid template strings array");return it!==void 0?it.createHTML(t):t}var dt=(r,t)=>{let e=r.length-1,i=[],s,o=t===2?"<svg>":t===3?"<math>":"",n=k;for(let c=0;c<e;c++){let a=r[c],h,p,l=-1,u=0;for(;u<a.length&&(n.lastIndex=u,p=n.exec(a),p!==null);)u=n.lastIndex,n===k?p[1]==="!--"?n=st:p[1]!==void 0?n=rt:p[2]!==void 0?(ct.test(p[2])&&(s=RegExp("</"+p[2],"g")),n=_):p[3]!==void 0&&(n=_):n===_?p[0]===">"?(n=s??k,l=-1):p[1]===void 0?l=-2:(l=n.lastIndex-p[2].length,h=p[1],n=p[3]===void 0?_:p[3]==='"'?nt:ot):n===nt||n===ot?n=_:n===st||n===rt?n=k:(n=_,s=void 0);let v=n===_&&r[c+1].startsWith("/>")?" ":"";o+=n===k?a+yt:l>=0?(i.push(h),a.slice(0,l)+W+a.slice(l)+f+v):a+f+(l===-2?c:v)}return[ht(r,o+(r[e]||"<?>")+(t===2?"</svg>":t===3?"</math>":"")),i]},T=class r{constructor({strings:t,_$litType$:e},i){let s;this.parts=[];let o=0,n=0,c=t.length-1,a=this.parts,[h,p]=dt(t,e);if(this.el=r.createElement(h,i),y.currentNode=this.el.content,e===2||e===3){let l=this.el.content.firstChild;l.replaceWith(...l.childNodes)}for(;(s=y.nextNode())!==null&&a.length<c;){if(s.nodeType===1){if(s.hasAttributes())for(let l of s.getAttributeNames())if(l.endsWith(W)){let u=p[n++],v=s.getAttribute(l).split(f),L=/([.?@])?(.*)/.exec(u);a.push({type:1,index:o,name:L[2],strings:v,ctor:L[1]==="."?O:L[1]==="?"?N:L[1]==="@"?D:E}),s.removeAttribute(l)}else l.startsWith(f)&&(a.push({type:6,index:o}),s.removeAttribute(l));if(ct.test(s.tagName)){let l=s.textContent.split(f),u=l.length-1;if(u>0){s.textContent=R?R.emptyScript:"";for(let v=0;v<u;v++)s.append(l[v],C()),y.nextNode(),a.push({type:2,index:++o});s.append(l[u],C())}}}else if(s.nodeType===8)if(s.data===K)a.push({type:2,index:o});else{let l=-1;for(;(l=s.data.indexOf(f,l+1))!==-1;)a.push({type:7,index:o}),l+=f.length-1}o++}}static createElement(t,e){let i=w.createElement("template");return i.innerHTML=t,i}};function x(r,t,e=r,i){if(t===A)return t;let s=i!==void 0?e._$Co?.[i]:e._$Cl,o=P(t)?void 0:t._$litDirective$;return s?.constructor!==o&&(s?._$AO?.(!1),o===void 0?s=void 0:(s=new o(r),s._$AT(r,e,i)),i!==void 0?(e._$Co??=[])[i]=s:e._$Cl=s),s!==void 0&&(t=x(r,s._$AS(r,t.values),s,i)),t}var z=class{constructor(t,e){this._$AV=[],this._$AN=void 0,this._$AD=t,this._$AM=e}get parentNode(){return this._$AM.parentNode}get _$AU(){return this._$AM._$AU}u(t){let{el:{content:e},parts:i}=this._$AD,s=(t?.creationScope??w).importNode(e,!0);y.currentNode=s;let o=y.nextNode(),n=0,c=0,a=i[0];for(;a!==void 0;){if(n===a.index){let h;a.type===2?h=new S(o,o.nextSibling,this,t):a.type===1?h=new a.ctor(o,a.name,a.strings,this,t):a.type===6&&(h=new j(o,this,t)),this._$AV.push(h),a=i[++c]}n!==a?.index&&(o=y.nextNode(),n++)}return y.currentNode=w,s}p(t){let e=0;for(let i of this._$AV)i!==void 0&&(i.strings!==void 0?(i._$AI(t,i,e),e+=i.strings.length-2):i._$AI(t[e])),e++}},S=class r{get _$AU(){return this._$AM?._$AU??this._$Cv}constructor(t,e,i,s){this.type=2,this._$AH=d,this._$AN=void 0,this._$AA=t,this._$AB=e,this._$AM=i,this.options=s,this._$Cv=s?.isConnected??!0}get parentNode(){let t=this._$AA.parentNode,e=this._$AM;return e!==void 0&&t?.nodeType===11&&(t=e.parentNode),t}get startNode(){return this._$AA}get endNode(){return this._$AB}_$AI(t,e=this){t=x(this,t,e),P(t)?t===d||t==null||t===""?(this._$AH!==d&&this._$AR(),this._$AH=d):t!==this._$AH&&t!==A&&this._(t):t._$litType$!==void 0?this.$(t):t.nodeType!==void 0?this.T(t):lt(t)?this.k(t):this._(t)}O(t){return this._$AA.parentNode.insertBefore(t,this._$AB)}T(t){this._$AH!==t&&(this._$AR(),this._$AH=this.O(t))}_(t){this._$AH!==d&&P(this._$AH)?this._$AA.nextSibling.data=t:this.T(w.createTextNode(t)),this._$AH=t}$(t){let{values:e,_$litType$:i}=t,s=typeof i=="number"?this._$AC(t):(i.el===void 0&&(i.el=T.createElement(ht(i.h,i.h[0]),this.options)),i);if(this._$AH?._$AD===s)this._$AH.p(e);else{let o=new z(s,this),n=o.u(this.options);o.p(e),this.T(n),this._$AH=o}}_$AC(t){let e=at.get(t.strings);return e===void 0&&at.set(t.strings,e=new T(t)),e}k(t){J(this._$AH)||(this._$AH=[],this._$AR());let e=this._$AH,i,s=0;for(let o of t)s===e.length?e.push(i=new r(this.O(C()),this.O(C()),this,this.options)):i=e[s],i._$AI(o),s++;s<e.length&&(this._$AR(i&&i._$AB.nextSibling,s),e.length=s)}_$AR(t=this._$AA.nextSibling,e){for(this._$AP?.(!1,!0,e);t!==this._$AB;){let i=et(t).nextSibling;et(t).remove(),t=i}}setConnected(t){this._$AM===void 0&&(this._$Cv=t,this._$AP?.(t))}},E=class{get tagName(){return this.element.tagName}get _$AU(){return this._$AM._$AU}constructor(t,e,i,s,o){this.type=1,this._$AH=d,this._$AN=void 0,this.element=t,this.name=e,this._$AM=s,this.options=o,i.length>2||i[0]!==""||i[1]!==""?(this._$AH=Array(i.length-1).fill(new String),this.strings=i):this._$AH=d}_$AI(t,e=this,i,s){let o=this.strings,n=!1;if(o===void 0)t=x(this,t,e,0),n=!P(t)||t!==this._$AH&&t!==A,n&&(this._$AH=t);else{let c=t,a,h;for(t=o[0],a=0;a<o.length-1;a++)h=x(this,c[i+a],e,a),h===A&&(h=this._$AH[a]),n||=!P(h)||h!==this._$AH[a],h===d?t=d:t!==d&&(t+=(h??"")+o[a+1]),this._$AH[a]=h}n&&!s&&this.j(t)}j(t){t===d?this.element.removeAttribute(this.name):this.element.setAttribute(this.name,t??"")}},O=class extends E{constructor(){super(...arguments),this.type=3}j(t){this.element[this.name]=t===d?void 0:t}},N=class extends E{constructor(){super(...arguments),this.type=4}j(t){this.element.toggleAttribute(this.name,!!t&&t!==d)}},D=class extends E{constructor(t,e,i,s,o){super(t,e,i,s,o),this.type=5}_$AI(t,e=this){if((t=x(this,t,e,0)??d)===A)return;let i=this._$AH,s=t===d&&i!==d||t.capture!==i.capture||t.once!==i.once||t.passive!==i.passive,o=t!==d&&(i===d||s);s&&this.element.removeEventListener(this.name,this,i),o&&this.element.addEventListener(this.name,this,t),this._$AH=t}handleEvent(t){typeof this._$AH=="function"?this._$AH.call(this.options?.host??this.element,t):this._$AH.handleEvent(t)}},j=class{constructor(t,e,i){this.element=t,this.type=6,this._$AN=void 0,this._$AM=e,this.options=i}get _$AU(){return this._$AM._$AU}_$AI(t){x(this,t)}},Lt={M:W,P:f,A:K,C:1,L:dt,R:z,D:lt,V:x,I:S,H:E,N,U:D,B:O,F:j},wt=V.litHtmlPolyfillSupport;wt?.(T,S),(V.litHtmlVersions??=[]).push("3.3.3");var pt=(r,t,e)=>{let i=e?.renderBefore??t,s=i._$litPart$;if(s===void 0){let o=e?.renderBefore??null;i._$litPart$=s=new S(t.insertBefore(C(),o),o,void 0,e??{})}return s._$AI(r),s};var B=globalThis,q=B.ShadowRoot&&(B.ShadyCSS===void 0||B.ShadyCSS.nativeShadow)&&"adoptedStyleSheets"in Document.prototype&&"replace"in CSSStyleSheet.prototype,Y=Symbol(),ut=new WeakMap,M=class{constructor(t,e,i){if(this._$cssResult$=!0,i!==Y)throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");this.cssText=t,this.t=e}get styleSheet(){let t=this.o,e=this.t;if(q&&t===void 0){let i=e!==void 0&&e.length===1;i&&(t=ut.get(e)),t===void 0&&((this.o=t=new CSSStyleSheet).replaceSync(this.cssText),i&&ut.set(e,t))}return t}toString(){return this.cssText}},ft=r=>new M(typeof r=="string"?r:r+"",void 0,Y),g=(r,...t)=>{let e=r.length===1?r[0]:t.reduce((i,s,o)=>i+(n=>{if(n._$cssResult$===!0)return n.cssText;if(typeof n=="number")return n;throw Error("Value passed to 'css' function must be a 'css' function result: "+n+". Use 'unsafeCSS' to pass non-literal values, but take care to ensure page security.")})(s)+r[o+1],r[0]);return new M(e,r,Y)},gt=(r,t)=>{if(q)r.adoptedStyleSheets=t.map(e=>e instanceof CSSStyleSheet?e:e.styleSheet);else for(let e of t){let i=document.createElement("style"),s=B.litNonce;s!==void 0&&i.setAttribute("nonce",s),i.textContent=e.cssText,r.appendChild(i)}},Z=q?r=>r:r=>r instanceof CSSStyleSheet?(t=>{let e="";for(let i of t.cssRules)e+=i.cssText;return ft(e)})(r):r;var{is:At,defineProperty:xt,getOwnPropertyDescriptor:Et,getOwnPropertyNames:St,getOwnPropertySymbols:kt,getPrototypeOf:Ct}=Object,I=globalThis,mt=I.trustedTypes,Pt=mt?mt.emptyScript:"",Tt=I.reactiveElementPolyfillSupport,H=(r,t)=>r,G={toAttribute(r,t){switch(t){case Boolean:r=r?Pt:null;break;case Object:case Array:r=r==null?r:JSON.stringify(r)}return r},fromAttribute(r,t){let e=r;switch(t){case Boolean:e=r!==null;break;case Number:e=r===null?null:Number(r);break;case Object:case Array:try{e=JSON.parse(r)}catch{e=null}}return e}},bt=(r,t)=>!At(r,t),vt={attribute:!0,type:String,converter:G,reflect:!1,useDefault:!1,hasChanged:bt};Symbol.metadata??=Symbol("metadata"),I.litPropertyMetadata??=new WeakMap;var m=class extends HTMLElement{static addInitializer(t){this._$Ei(),(this.l??=[]).push(t)}static get observedAttributes(){return this.finalize(),this._$Eh&&[...this._$Eh.keys()]}static createProperty(t,e=vt){if(e.state&&(e.attribute=!1),this._$Ei(),this.prototype.hasOwnProperty(t)&&((e=Object.create(e)).wrapped=!0),this.elementProperties.set(t,e),!e.noAccessor){let i=Symbol(),s=this.getPropertyDescriptor(t,i,e);s!==void 0&&xt(this.prototype,t,s)}}static getPropertyDescriptor(t,e,i){let{get:s,set:o}=Et(this.prototype,t)??{get(){return this[e]},set(n){this[e]=n}};return{get:s,set(n){let c=s?.call(this);o?.call(this,n),this.requestUpdate(t,c,i)},configurable:!0,enumerable:!0}}static getPropertyOptions(t){return this.elementProperties.get(t)??vt}static _$Ei(){if(this.hasOwnProperty(H("elementProperties")))return;let t=Ct(this);t.finalize(),t.l!==void 0&&(this.l=[...t.l]),this.elementProperties=new Map(t.elementProperties)}static finalize(){if(this.hasOwnProperty(H("finalized")))return;if(this.finalized=!0,this._$Ei(),this.hasOwnProperty(H("properties"))){let e=this.properties,i=[...St(e),...kt(e)];for(let s of i)this.createProperty(s,e[s])}let t=this[Symbol.metadata];if(t!==null){let e=litPropertyMetadata.get(t);if(e!==void 0)for(let[i,s]of e)this.elementProperties.set(i,s)}this._$Eh=new Map;for(let[e,i]of this.elementProperties){let s=this._$Eu(e,i);s!==void 0&&this._$Eh.set(s,e)}this.elementStyles=this.finalizeStyles(this.styles)}static finalizeStyles(t){let e=[];if(Array.isArray(t)){let i=new Set(t.flat(1/0).reverse());for(let s of i)e.unshift(Z(s))}else t!==void 0&&e.push(Z(t));return e}static _$Eu(t,e){let i=e.attribute;return i===!1?void 0:typeof i=="string"?i:typeof t=="string"?t.toLowerCase():void 0}constructor(){super(),this._$Ep=void 0,this.isUpdatePending=!1,this.hasUpdated=!1,this._$Em=null,this._$Ev()}_$Ev(){this._$ES=new Promise(t=>this.enableUpdating=t),this._$AL=new Map,this._$E_(),this.requestUpdate(),this.constructor.l?.forEach(t=>t(this))}addController(t){(this._$EO??=new Set).add(t),this.renderRoot!==void 0&&this.isConnected&&t.hostConnected?.()}removeController(t){this._$EO?.delete(t)}_$E_(){let t=new Map,e=this.constructor.elementProperties;for(let i of e.keys())this.hasOwnProperty(i)&&(t.set(i,this[i]),delete this[i]);t.size>0&&(this._$Ep=t)}createRenderRoot(){let t=this.shadowRoot??this.attachShadow(this.constructor.shadowRootOptions);return gt(t,this.constructor.elementStyles),t}connectedCallback(){this.renderRoot??=this.createRenderRoot(),this.enableUpdating(!0),this._$EO?.forEach(t=>t.hostConnected?.())}enableUpdating(t){}disconnectedCallback(){this._$EO?.forEach(t=>t.hostDisconnected?.())}attributeChangedCallback(t,e,i){this._$AK(t,i)}_$ET(t,e){let i=this.constructor.elementProperties.get(t),s=this.constructor._$Eu(t,i);if(s!==void 0&&i.reflect===!0){let o=(i.converter?.toAttribute!==void 0?i.converter:G).toAttribute(e,i.type);this._$Em=t,o==null?this.removeAttribute(s):this.setAttribute(s,o),this._$Em=null}}_$AK(t,e){let i=this.constructor,s=i._$Eh.get(t);if(s!==void 0&&this._$Em!==s){let o=i.getPropertyOptions(s),n=typeof o.converter=="function"?{fromAttribute:o.converter}:o.converter?.fromAttribute!==void 0?o.converter:G;this._$Em=s;let c=n.fromAttribute(e,o.type);this[s]=c??this._$Ej?.get(s)??c,this._$Em=null}}requestUpdate(t,e,i,s=!1,o){if(t!==void 0){let n=this.constructor;if(s===!1&&(o=this[t]),i??=n.getPropertyOptions(t),!((i.hasChanged??bt)(o,e)||i.useDefault&&i.reflect&&o===this._$Ej?.get(t)&&!this.hasAttribute(n._$Eu(t,i))))return;this.C(t,e,i)}this.isUpdatePending===!1&&(this._$ES=this._$EP())}C(t,e,{useDefault:i,reflect:s,wrapped:o},n){i&&!(this._$Ej??=new Map).has(t)&&(this._$Ej.set(t,n??e??this[t]),o!==!0||n!==void 0)||(this._$AL.has(t)||(this.hasUpdated||i||(e=void 0),this._$AL.set(t,e)),s===!0&&this._$Em!==t&&(this._$Eq??=new Set).add(t))}async _$EP(){this.isUpdatePending=!0;try{await this._$ES}catch(e){Promise.reject(e)}let t=this.scheduleUpdate();return t!=null&&await t,!this.isUpdatePending}scheduleUpdate(){return this.performUpdate()}performUpdate(){if(!this.isUpdatePending)return;if(!this.hasUpdated){if(this.renderRoot??=this.createRenderRoot(),this._$Ep){for(let[s,o]of this._$Ep)this[s]=o;this._$Ep=void 0}let i=this.constructor.elementProperties;if(i.size>0)for(let[s,o]of i){let{wrapped:n}=o,c=this[s];n!==!0||this._$AL.has(s)||c===void 0||this.C(s,void 0,o,c)}}let t=!1,e=this._$AL;try{t=this.shouldUpdate(e),t?(this.willUpdate(e),this._$EO?.forEach(i=>i.hostUpdate?.()),this.update(e)):this._$EM()}catch(i){throw t=!1,this._$EM(),i}t&&this._$AE(e)}willUpdate(t){}_$AE(t){this._$EO?.forEach(e=>e.hostUpdated?.()),this.hasUpdated||(this.hasUpdated=!0,this.firstUpdated(t)),this.updated(t)}_$EM(){this._$AL=new Map,this.isUpdatePending=!1}get updateComplete(){return this.getUpdateComplete()}getUpdateComplete(){return this._$ES}shouldUpdate(t){return!0}update(t){this._$Eq&&=this._$Eq.forEach(e=>this._$ET(e,this[e])),this._$EM()}updated(t){}firstUpdated(t){}};m.elementStyles=[],m.shadowRootOptions={mode:"open"},m[H("elementProperties")]=new Map,m[H("finalized")]=new Map,Tt?.({ReactiveElement:m}),(I.reactiveElementVersions??=[]).push("2.1.2");var Q=globalThis,$=class extends m{constructor(){super(...arguments),this.renderOptions={host:this},this._$Do=void 0}createRenderRoot(){let t=super.createRenderRoot();return this.renderOptions.renderBefore??=t.firstChild,t}update(t){let e=this.render();this.hasUpdated||(this.renderOptions.isConnected=this.isConnected),super.update(t),this._$Do=pt(e,this.renderRoot,this.renderOptions)}connectedCallback(){super.connectedCallback(),this._$Do?.setConnected(!0)}disconnectedCallback(){super.disconnectedCallback(),this._$Do?.setConnected(!1)}render(){return A}};$._$litElement$=!0,$.finalized=!0,Q.litElementHydrateSupport?.({LitElement:$});var Mt=Q.litElementPolyfillSupport;Mt?.({LitElement:$});(Q.litElementVersions??=[]).push("4.2.2");var $t=g`
  :host {
    display: block; box-sizing: border-box;
    font-family: var(--font-family-ui); font-size: var(--font-size-14); font-weight: var(--weight-regular); font-style: normal;
    line-height: var(--line-height-body); letter-spacing: normal; word-spacing: normal; color: var(--color-ink);
    text-transform: none; text-align: start; text-indent: 0; text-shadow: none; white-space: normal; cursor: auto;
  }
  /* The app's own "reduce motion" setting (src/motion.js marks the page), not the system's. */
  :host-context([data-motion=reduced]) { --duration-fast: 0ms; --duration-base: 0ms; --duration-slow: 0ms; --duration-breath: 0ms; }
  *, *::before, *::after { box-sizing: inherit; }
  [hidden] { display: none !important; }
  :focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
`,Gt=()=>document.documentElement.dataset.motion==="reduced";function U(r,t,e){r.dispatchEvent(new CustomEvent(t,{detail:e,bubbles:!0,composed:!0}))}function Qt(){let r=document.activeElement;for(;r?.shadowRoot?.activeElement;)r=r.shadowRoot.activeElement;return r}var _t=g`
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
  button:disabled { cursor: default; opacity: .45; }

  .primary {
    display: inline-flex; align-items: center; gap: var(--spacing-8); height: 52px; padding: 0 var(--spacing-24);
    border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent);
    font-size: var(--font-size-16); font-weight: var(--weight-bold); white-space: nowrap;
    transition: transform var(--duration-fast), filter var(--duration-fast);
  }
  .primary:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }

  .word, .quiet {
    display: inline; padding: 2px var(--spacing-8); margin: 0 calc(-1 * var(--spacing-8)); border-radius: var(--radius-8);
    font-weight: var(--weight-medium); white-space: nowrap; transition: background var(--duration-fast), color var(--duration-fast);
  }
  .quiet { color: var(--color-ink-muted); }
  .word:is(:hover, [aria-expanded=true]):not(:disabled), .quiet:hover:not(:disabled) { background: var(--color-line); color: var(--color-ink); }
  .word[aria-pressed=false] { color: var(--color-ink-muted); }
  .word[aria-pressed=true] { color: var(--color-accent); }
  .danger { color: var(--color-danger); }
  .primary.danger { background: var(--color-danger); color: var(--color-on-accent); }

  .field { display: grid; gap: var(--spacing-8); min-width: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .field :is(input, textarea) {
    width: 100%; height: 52px; padding: 0 var(--spacing-24); border: 0; border-radius: var(--radius-pill); outline: 0;
    background: var(--color-line); color: var(--color-ink); font: var(--font-size-14) var(--font-family-mono);
    transition: background var(--duration-fast), box-shadow var(--duration-fast);
  }
  .field textarea { height: auto; min-height: 104px; padding: var(--spacing-16) var(--spacing-24); border-radius: var(--radius-24); line-height: var(--line-height-body); resize: vertical; }
  /* .field.plain: words a person reads (a name, a key placeholder) in the screen's own type instead of mono */
  .field.plain :is(input, textarea) { font: var(--font-size-16) var(--font-family-ui); }
  .field :is(input, textarea):focus { background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
  .field :is(input, textarea)::placeholder { color: var(--color-ink-faint); }
  .field.box { gap: var(--spacing-12); font-size: var(--font-size-14); letter-spacing: .06em; }
  .field.box :is(input, select) {
    width: 100%; height: var(--spacing-48); padding: 0 var(--spacing-16); border: 0; border-radius: var(--radius-12); outline: 0;
    background: var(--color-line); color: var(--color-ink); font: var(--font-size-16) var(--font-family-ui); color-scheme: dark;
    transition: background var(--duration-fast), box-shadow var(--duration-fast);
  }
  .field.box :is(input, select):focus { background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
  .field.box :is(input, select):disabled { opacity: .5; }
  .field.box.compact :is(input, select) { padding: 0 var(--spacing-12); border-radius: var(--radius-8); font-size: var(--font-size-13); }

  .switch { display: inline-flex; align-items: center; gap: var(--spacing-12); cursor: pointer; }
  .switch input {
    appearance: none; position: relative; flex: none; width: 34px; height: 20px; margin: 0; border-radius: var(--radius-pill);
    background: var(--color-line-strong); cursor: pointer; transition: background var(--duration-fast);
  }
  .switch input::after {
    content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%;
    background: var(--color-ink-muted); transition: transform var(--duration-fast) var(--ease-out), background var(--duration-fast);
  }
  .switch input:checked { background: var(--color-accent); }
  .switch input:checked::after { transform: translateX(14px); background: var(--color-on-accent); }
  .switch input:disabled { opacity: .45; cursor: default; }
  .switch.soft input { width: 46px; height: 26px; background: var(--color-line); }
  .switch.soft input::after { left: 4px; top: 4px; width: 18px; height: 18px; background: var(--color-ink-subtle); }
  .switch.soft input:checked { background: color-mix(in srgb, var(--switch-on, var(--color-accent)) 22%, transparent); }
  .switch.soft input:checked::after { transform: translateX(20px); background: var(--switch-on, var(--color-accent)); }

  .fold > summary { display: inline-block; list-style: none; cursor: pointer; color: var(--color-ink-muted); border-radius: var(--radius-8); padding: 2px var(--spacing-8); margin-left: calc(-1 * var(--spacing-8)); }
  .fold > summary::-webkit-details-marker { display: none; }
  .fold > summary:hover { background: var(--color-line); color: var(--color-ink); }
  .fold > summary::after {
    content: ''; display: inline-block; width: 6px; height: 6px; margin-left: var(--spacing-8);
    border-right: 1.5px solid currentcolor; border-bottom: 1.5px solid currentcolor;
    transform: rotate(45deg) translateY(-3px); transition: transform var(--duration-fast);
  }
  .fold[open] > summary::after { transform: rotate(225deg) translate(-2px, -1px); }
`;var tt=class extends ${static properties={value:{},label:{},placeholder:{},browseLabel:{attribute:"browse-label"},clearLabel:{attribute:"clear-label"},pickTitle:{attribute:"pick-title"},disabled:{type:Boolean},box:{type:Boolean,reflect:!0},choose:{attribute:!1},shortcuts:{attribute:!1},picking:{state:!0}};#t=null;constructor(){super(),this.value="",this.label="",this.placeholder="",this.browseLabel="",this.clearLabel="",this.pickTitle="",this.disabled=!1,this.box=!1,this.shortcuts=[],this.choose=null,this.picking=!1}static styles=[$t,_t,g`
    div { display: flex; align-items: flex-end; gap: var(--spacing-12); }
    label { flex: 1; }
    .browse, .clear { display: inline-flex; align-items: center; height: 52px; margin: 0; }
    :host([box]) div { align-items: center; gap: var(--spacing-8); }
    :host([box]) :is(.browse, .clear) { height: 36px; font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    :host([box]) :is(.browse, .clear):disabled { color: var(--color-ink-faint); }
  `];render(){return b`<div><label class=${this.box?"field box compact":"field"}>${this.label?b`<span>${this.label}</span>`:""}
        <input .value=${this.value} placeholder=${this.placeholder} aria-label=${this.label||this.pickTitle} spellcheck="false" autocomplete="off" ?disabled=${this.disabled}
          @input=${this.#e} @keydown=${this.#s}></label>
      ${this.choose?b`<button type="button" class="word browse" ?disabled=${this.disabled||this.picking} @click=${this.#r}>${this.browseLabel}</button>`:""}
      ${this.clearLabel?b`<button type="button" class="quiet clear" ?disabled=${this.disabled||this.picking||!this.value} @click=${this.#i}>${this.clearLabel}</button>`:""}</div>`}#e(t){this.value=t.target.value,U(this,"awiw-input",{value:this.value})}#i(){this.value="",U(this,"awiw-input",{value:""}),this.renderRoot.querySelector("input")?.focus()}#s(t){t.key==="Enter"&&!t.isComposing&&(t.preventDefault(),U(this,"awiw-submit",{value:this.value}))}async#r(){if(!this.choose||this.picking)return;let t=this.#t=new AbortController;this.picking=!0;try{let e=await this.choose({title:this.pickTitle,initialPath:this.value,signal:t.signal,shortcuts:this.shortcuts});e&&!t.signal.aborted&&(this.value=e,U(this,"awiw-input",{value:e}))}finally{this.#t===t&&(this.#t=null,this.picking=!1,await this.updateComplete,this.renderRoot.querySelector(".browse")?.focus())}}disconnectedCallback(){super.disconnectedCallback(),this.#t?.abort(),this.#t=null,this.picking=!1}};customElements.define("awiw-folder-field",tt);var le=g`
  .facts { display: grid; gap: var(--spacing-8); margin: 0; }
  .facts > div { display: grid; grid-template-columns: var(--facts-label, 140px) minmax(0, 1fr); gap: var(--spacing-16); align-items: baseline; }
  .facts dt { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts dd { margin: 0; font-size: var(--font-size-14); color: var(--color-ink); overflow-wrap: anywhere; }
  .facts.mono dd { font-family: var(--font-family-mono); }
  .facts.large { gap: 0; }
  .facts.large > div { padding: 7px 0; }
  .facts.large dt { font-size: var(--font-size-14); }
  .facts.large dd { font-size: var(--font-size-16); line-height: var(--line-height-body); }
  .facts dd.unknown { color: var(--color-ink-subtle); }
`,ce=(r,t,e="")=>b`<dl class="facts ${e}">${r.map(i=>b`
  <div><dt>${i.label}</dt><dd class=${i.value?"":"unknown"}>${i.value||t}</dd></div>`)}</dl>`;export{g as a,b,A as c,d,Lt as e,pt as f,$ as g,$t as h,Gt as i,U as j,Qt as k,_t as l,le as m,ce as n};
/*! Bundled license information:

lit-html/lit-html.js:
@lit/reactive-element/reactive-element.js:
lit-element/lit-element.js:
  (**
   * @license
   * Copyright 2017 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

@lit/reactive-element/css-tag.js:
  (**
   * @license
   * Copyright 2019 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/is-server.js:
  (**
   * @license
   * Copyright 2022 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
