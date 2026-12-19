var M=globalThis,O=M.ShadowRoot&&(M.ShadyCSS===void 0||M.ShadyCSS.nativeShadow)&&"adoptedStyleSheets"in Document.prototype&&"replace"in CSSStyleSheet.prototype,I=Symbol(),G=new WeakMap,E=class{constructor(t,e,s){if(this._$cssResult$=!0,s!==I)throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");this.cssText=t,this.t=e}get styleSheet(){let t=this.o,e=this.t;if(O&&t===void 0){let s=e!==void 0&&e.length===1;s&&(t=G.get(e)),t===void 0&&((this.o=t=new CSSStyleSheet).replaceSync(this.cssText),s&&G.set(e,t))}return t}toString(){return this.cssText}},Q=r=>new E(typeof r=="string"?r:r+"",void 0,I),S=(r,...t)=>{let e=r.length===1?r[0]:t.reduce((s,i,o)=>s+(n=>{if(n._$cssResult$===!0)return n.cssText;if(typeof n=="number")return n;throw Error("Value passed to 'css' function must be a 'css' function result: "+n+". Use 'unsafeCSS' to pass non-literal values, but take care to ensure page security.")})(i)+r[o+1],r[0]);return new E(e,r,I)},tt=(r,t)=>{if(O)r.adoptedStyleSheets=t.map(e=>e instanceof CSSStyleSheet?e:e.styleSheet);else for(let e of t){let s=document.createElement("style"),i=M.litNonce;i!==void 0&&s.setAttribute("nonce",i),s.textContent=e.cssText,r.appendChild(s)}},q=O?r=>r:r=>r instanceof CSSStyleSheet?(t=>{let e="";for(let s of t.cssRules)e+=s.cssText;return Q(e)})(r):r;var{is:gt,defineProperty:vt,getOwnPropertyDescriptor:$t,getOwnPropertyNames:_t,getOwnPropertySymbols:yt,getPrototypeOf:bt}=Object,R=globalThis,et=R.trustedTypes,At=et?et.emptyScript:"",xt=R.reactiveElementPolyfillSupport,C=(r,t)=>r,V={toAttribute(r,t){switch(t){case Boolean:r=r?At:null;break;case Object:case Array:r=r==null?r:JSON.stringify(r)}return r},fromAttribute(r,t){let e=r;switch(t){case Boolean:e=r!==null;break;case Number:e=r===null?null:Number(r);break;case Object:case Array:try{e=JSON.parse(r)}catch{e=null}}return e}},it=(r,t)=>!gt(r,t),st={attribute:!0,type:String,converter:V,reflect:!1,useDefault:!1,hasChanged:it};Symbol.metadata??=Symbol("metadata"),R.litPropertyMetadata??=new WeakMap;var f=class extends HTMLElement{static addInitializer(t){this._$Ei(),(this.l??=[]).push(t)}static get observedAttributes(){return this.finalize(),this._$Eh&&[...this._$Eh.keys()]}static createProperty(t,e=st){if(e.state&&(e.attribute=!1),this._$Ei(),this.prototype.hasOwnProperty(t)&&((e=Object.create(e)).wrapped=!0),this.elementProperties.set(t,e),!e.noAccessor){let s=Symbol(),i=this.getPropertyDescriptor(t,s,e);i!==void 0&&vt(this.prototype,t,i)}}static getPropertyDescriptor(t,e,s){let{get:i,set:o}=$t(this.prototype,t)??{get(){return this[e]},set(n){this[e]=n}};return{get:i,set(n){let h=i?.call(this);o?.call(this,n),this.requestUpdate(t,h,s)},configurable:!0,enumerable:!0}}static getPropertyOptions(t){return this.elementProperties.get(t)??st}static _$Ei(){if(this.hasOwnProperty(C("elementProperties")))return;let t=bt(this);t.finalize(),t.l!==void 0&&(this.l=[...t.l]),this.elementProperties=new Map(t.elementProperties)}static finalize(){if(this.hasOwnProperty(C("finalized")))return;if(this.finalized=!0,this._$Ei(),this.hasOwnProperty(C("properties"))){let e=this.properties,s=[..._t(e),...yt(e)];for(let i of s)this.createProperty(i,e[i])}let t=this[Symbol.metadata];if(t!==null){let e=litPropertyMetadata.get(t);if(e!==void 0)for(let[s,i]of e)this.elementProperties.set(s,i)}this._$Eh=new Map;for(let[e,s]of this.elementProperties){let i=this._$Eu(e,s);i!==void 0&&this._$Eh.set(i,e)}this.elementStyles=this.finalizeStyles(this.styles)}static finalizeStyles(t){let e=[];if(Array.isArray(t)){let s=new Set(t.flat(1/0).reverse());for(let i of s)e.unshift(q(i))}else t!==void 0&&e.push(q(t));return e}static _$Eu(t,e){let s=e.attribute;return s===!1?void 0:typeof s=="string"?s:typeof t=="string"?t.toLowerCase():void 0}constructor(){super(),this._$Ep=void 0,this.isUpdatePending=!1,this.hasUpdated=!1,this._$Em=null,this._$Ev()}_$Ev(){this._$ES=new Promise(t=>this.enableUpdating=t),this._$AL=new Map,this._$E_(),this.requestUpdate(),this.constructor.l?.forEach(t=>t(this))}addController(t){(this._$EO??=new Set).add(t),this.renderRoot!==void 0&&this.isConnected&&t.hostConnected?.()}removeController(t){this._$EO?.delete(t)}_$E_(){let t=new Map,e=this.constructor.elementProperties;for(let s of e.keys())this.hasOwnProperty(s)&&(t.set(s,this[s]),delete this[s]);t.size>0&&(this._$Ep=t)}createRenderRoot(){let t=this.shadowRoot??this.attachShadow(this.constructor.shadowRootOptions);return tt(t,this.constructor.elementStyles),t}connectedCallback(){this.renderRoot??=this.createRenderRoot(),this.enableUpdating(!0),this._$EO?.forEach(t=>t.hostConnected?.())}enableUpdating(t){}disconnectedCallback(){this._$EO?.forEach(t=>t.hostDisconnected?.())}attributeChangedCallback(t,e,s){this._$AK(t,s)}_$ET(t,e){let s=this.constructor.elementProperties.get(t),i=this.constructor._$Eu(t,s);if(i!==void 0&&s.reflect===!0){let o=(s.converter?.toAttribute!==void 0?s.converter:V).toAttribute(e,s.type);this._$Em=t,o==null?this.removeAttribute(i):this.setAttribute(i,o),this._$Em=null}}_$AK(t,e){let s=this.constructor,i=s._$Eh.get(t);if(i!==void 0&&this._$Em!==i){let o=s.getPropertyOptions(i),n=typeof o.converter=="function"?{fromAttribute:o.converter}:o.converter?.fromAttribute!==void 0?o.converter:V;this._$Em=i;let h=n.fromAttribute(e,o.type);this[i]=h??this._$Ej?.get(i)??h,this._$Em=null}}requestUpdate(t,e,s,i=!1,o){if(t!==void 0){let n=this.constructor;if(i===!1&&(o=this[t]),s??=n.getPropertyOptions(t),!((s.hasChanged??it)(o,e)||s.useDefault&&s.reflect&&o===this._$Ej?.get(t)&&!this.hasAttribute(n._$Eu(t,s))))return;this.C(t,e,s)}this.isUpdatePending===!1&&(this._$ES=this._$EP())}C(t,e,{useDefault:s,reflect:i,wrapped:o},n){s&&!(this._$Ej??=new Map).has(t)&&(this._$Ej.set(t,n??e??this[t]),o!==!0||n!==void 0)||(this._$AL.has(t)||(this.hasUpdated||s||(e=void 0),this._$AL.set(t,e)),i===!0&&this._$Em!==t&&(this._$Eq??=new Set).add(t))}async _$EP(){this.isUpdatePending=!0;try{await this._$ES}catch(e){Promise.reject(e)}let t=this.scheduleUpdate();return t!=null&&await t,!this.isUpdatePending}scheduleUpdate(){return this.performUpdate()}performUpdate(){if(!this.isUpdatePending)return;if(!this.hasUpdated){if(this.renderRoot??=this.createRenderRoot(),this._$Ep){for(let[i,o]of this._$Ep)this[i]=o;this._$Ep=void 0}let s=this.constructor.elementProperties;if(s.size>0)for(let[i,o]of s){let{wrapped:n}=o,h=this[i];n!==!0||this._$AL.has(i)||h===void 0||this.C(i,void 0,o,h)}}let t=!1,e=this._$AL;try{t=this.shouldUpdate(e),t?(this.willUpdate(e),this._$EO?.forEach(s=>s.hostUpdate?.()),this.update(e)):this._$EM()}catch(s){throw t=!1,this._$EM(),s}t&&this._$AE(e)}willUpdate(t){}_$AE(t){this._$EO?.forEach(e=>e.hostUpdated?.()),this.hasUpdated||(this.hasUpdated=!0,this.firstUpdated(t)),this.updated(t)}_$EM(){this._$AL=new Map,this.isUpdatePending=!1}get updateComplete(){return this.getUpdateComplete()}getUpdateComplete(){return this._$ES}shouldUpdate(t){return!0}update(t){this._$Eq&&=this._$Eq.forEach(e=>this._$ET(e,this[e])),this._$EM()}updated(t){}firstUpdated(t){}};f.elementStyles=[],f.shadowRootOptions={mode:"open"},f[C("elementProperties")]=new Map,f[C("finalized")]=new Map,xt?.({ReactiveElement:f}),(R.reactiveElementVersions??=[]).push("2.1.2");var K=globalThis,rt=r=>r,N=K.trustedTypes,ot=N?N.createPolicy("lit-html",{createHTML:r=>r}):void 0,F="$lit$",m=`lit$${Math.random().toFixed(9).slice(2)}$`,J="?"+m,wt=`<${J}>`,_=document,P=()=>_.createComment(""),U=r=>r===null||typeof r!="object"&&typeof r!="function",X=Array.isArray,dt=r=>X(r)||typeof r?.[Symbol.iterator]=="function",W=`[ 	
\f\r]`,k=/<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g,nt=/-->/g,at=/>/g,v=RegExp(`>|${W}(?:([^\\s"'>=/]+)(${W}*=${W}*(?:[^ 	
\f\r"'\`<>=]|("|')|))|$)`,"g"),lt=/'/g,ht=/"/g,pt=/^(?:script|style|textarea|title)$/i,Y=r=>(t,...e)=>({_$litType$:r,strings:t,values:e}),Tt=Y(1),Ht=Y(2),Mt=Y(3),y=Symbol.for("lit-noChange"),d=Symbol.for("lit-nothing"),ct=new WeakMap,$=_.createTreeWalker(_,129);function ut(r,t){if(!X(r)||!r.hasOwnProperty("raw"))throw Error("invalid template strings array");return ot!==void 0?ot.createHTML(t):t}var ft=(r,t)=>{let e=r.length-1,s=[],i,o=t===2?"<svg>":t===3?"<math>":"",n=k;for(let h=0;h<e;h++){let a=r[h],c,p,l=-1,u=0;for(;u<a.length&&(n.lastIndex=u,p=n.exec(a),p!==null);)u=n.lastIndex,n===k?p[1]==="!--"?n=nt:p[1]!==void 0?n=at:p[2]!==void 0?(pt.test(p[2])&&(i=RegExp("</"+p[2],"g")),n=v):p[3]!==void 0&&(n=v):n===v?p[0]===">"?(n=i??k,l=-1):p[1]===void 0?l=-2:(l=n.lastIndex-p[2].length,c=p[1],n=p[3]===void 0?v:p[3]==='"'?ht:lt):n===ht||n===lt?n=v:n===nt||n===at?n=k:(n=v,i=void 0);let g=n===v&&r[h+1].startsWith("/>")?" ":"";o+=n===k?a+wt:l>=0?(s.push(c),a.slice(0,l)+F+a.slice(l)+m+g):a+m+(l===-2?h:g)}return[ut(r,o+(r[e]||"<?>")+(t===2?"</svg>":t===3?"</math>":"")),s]},T=class r{constructor({strings:t,_$litType$:e},s){let i;this.parts=[];let o=0,n=0,h=t.length-1,a=this.parts,[c,p]=ft(t,e);if(this.el=r.createElement(c,s),$.currentNode=this.el.content,e===2||e===3){let l=this.el.content.firstChild;l.replaceWith(...l.childNodes)}for(;(i=$.nextNode())!==null&&a.length<h;){if(i.nodeType===1){if(i.hasAttributes())for(let l of i.getAttributeNames())if(l.endsWith(F)){let u=p[n++],g=i.getAttribute(l).split(m),H=/([.?@])?(.*)/.exec(u);a.push({type:1,index:o,name:H[2],strings:g,ctor:H[1]==="."?L:H[1]==="?"?D:H[1]==="@"?j:A}),i.removeAttribute(l)}else l.startsWith(m)&&(a.push({type:6,index:o}),i.removeAttribute(l));if(pt.test(i.tagName)){let l=i.textContent.split(m),u=l.length-1;if(u>0){i.textContent=N?N.emptyScript:"";for(let g=0;g<u;g++)i.append(l[g],P()),$.nextNode(),a.push({type:2,index:++o});i.append(l[u],P())}}}else if(i.nodeType===8)if(i.data===J)a.push({type:2,index:o});else{let l=-1;for(;(l=i.data.indexOf(m,l+1))!==-1;)a.push({type:7,index:o}),l+=m.length-1}o++}}static createElement(t,e){let s=_.createElement("template");return s.innerHTML=t,s}};function b(r,t,e=r,s){if(t===y)return t;let i=s!==void 0?e._$Co?.[s]:e._$Cl,o=U(t)?void 0:t._$litDirective$;return i?.constructor!==o&&(i?._$AO?.(!1),o===void 0?i=void 0:(i=new o(r),i._$AT(r,e,s)),s!==void 0?(e._$Co??=[])[s]=i:e._$Cl=i),i!==void 0&&(t=b(r,i._$AS(r,t.values),i,s)),t}var z=class{constructor(t,e){this._$AV=[],this._$AN=void 0,this._$AD=t,this._$AM=e}get parentNode(){return this._$AM.parentNode}get _$AU(){return this._$AM._$AU}u(t){let{el:{content:e},parts:s}=this._$AD,i=(t?.creationScope??_).importNode(e,!0);$.currentNode=i;let o=$.nextNode(),n=0,h=0,a=s[0];for(;a!==void 0;){if(n===a.index){let c;a.type===2?c=new x(o,o.nextSibling,this,t):a.type===1?c=new a.ctor(o,a.name,a.strings,this,t):a.type===6&&(c=new B(o,this,t)),this._$AV.push(c),a=s[++h]}n!==a?.index&&(o=$.nextNode(),n++)}return $.currentNode=_,i}p(t){let e=0;for(let s of this._$AV)s!==void 0&&(s.strings!==void 0?(s._$AI(t,s,e),e+=s.strings.length-2):s._$AI(t[e])),e++}},x=class r{get _$AU(){return this._$AM?._$AU??this._$Cv}constructor(t,e,s,i){this.type=2,this._$AH=d,this._$AN=void 0,this._$AA=t,this._$AB=e,this._$AM=s,this.options=i,this._$Cv=i?.isConnected??!0}get parentNode(){let t=this._$AA.parentNode,e=this._$AM;return e!==void 0&&t?.nodeType===11&&(t=e.parentNode),t}get startNode(){return this._$AA}get endNode(){return this._$AB}_$AI(t,e=this){t=b(this,t,e),U(t)?t===d||t==null||t===""?(this._$AH!==d&&this._$AR(),this._$AH=d):t!==this._$AH&&t!==y&&this._(t):t._$litType$!==void 0?this.$(t):t.nodeType!==void 0?this.T(t):dt(t)?this.k(t):this._(t)}O(t){return this._$AA.parentNode.insertBefore(t,this._$AB)}T(t){this._$AH!==t&&(this._$AR(),this._$AH=this.O(t))}_(t){this._$AH!==d&&U(this._$AH)?this._$AA.nextSibling.data=t:this.T(_.createTextNode(t)),this._$AH=t}$(t){let{values:e,_$litType$:s}=t,i=typeof s=="number"?this._$AC(t):(s.el===void 0&&(s.el=T.createElement(ut(s.h,s.h[0]),this.options)),s);if(this._$AH?._$AD===i)this._$AH.p(e);else{let o=new z(i,this),n=o.u(this.options);o.p(e),this.T(n),this._$AH=o}}_$AC(t){let e=ct.get(t.strings);return e===void 0&&ct.set(t.strings,e=new T(t)),e}k(t){X(this._$AH)||(this._$AH=[],this._$AR());let e=this._$AH,s,i=0;for(let o of t)i===e.length?e.push(s=new r(this.O(P()),this.O(P()),this,this.options)):s=e[i],s._$AI(o),i++;i<e.length&&(this._$AR(s&&s._$AB.nextSibling,i),e.length=i)}_$AR(t=this._$AA.nextSibling,e){for(this._$AP?.(!1,!0,e);t!==this._$AB;){let s=rt(t).nextSibling;rt(t).remove(),t=s}}setConnected(t){this._$AM===void 0&&(this._$Cv=t,this._$AP?.(t))}},A=class{get tagName(){return this.element.tagName}get _$AU(){return this._$AM._$AU}constructor(t,e,s,i,o){this.type=1,this._$AH=d,this._$AN=void 0,this.element=t,this.name=e,this._$AM=i,this.options=o,s.length>2||s[0]!==""||s[1]!==""?(this._$AH=Array(s.length-1).fill(new String),this.strings=s):this._$AH=d}_$AI(t,e=this,s,i){let o=this.strings,n=!1;if(o===void 0)t=b(this,t,e,0),n=!U(t)||t!==this._$AH&&t!==y,n&&(this._$AH=t);else{let h=t,a,c;for(t=o[0],a=0;a<o.length-1;a++)c=b(this,h[s+a],e,a),c===y&&(c=this._$AH[a]),n||=!U(c)||c!==this._$AH[a],c===d?t=d:t!==d&&(t+=(c??"")+o[a+1]),this._$AH[a]=c}n&&!i&&this.j(t)}j(t){t===d?this.element.removeAttribute(this.name):this.element.setAttribute(this.name,t??"")}},L=class extends A{constructor(){super(...arguments),this.type=3}j(t){this.element[this.name]=t===d?void 0:t}},D=class extends A{constructor(){super(...arguments),this.type=4}j(t){this.element.toggleAttribute(this.name,!!t&&t!==d)}},j=class extends A{constructor(t,e,s,i,o){super(t,e,s,i,o),this.type=5}_$AI(t,e=this){if((t=b(this,t,e,0)??d)===y)return;let s=this._$AH,i=t===d&&s!==d||t.capture!==s.capture||t.once!==s.once||t.passive!==s.passive,o=t!==d&&(s===d||i);i&&this.element.removeEventListener(this.name,this,s),o&&this.element.addEventListener(this.name,this,t),this._$AH=t}handleEvent(t){typeof this._$AH=="function"?this._$AH.call(this.options?.host??this.element,t):this._$AH.handleEvent(t)}},B=class{constructor(t,e,s){this.element=t,this.type=6,this._$AN=void 0,this._$AM=e,this.options=s}get _$AU(){return this._$AM._$AU}_$AI(t){b(this,t)}},Ot={M:F,P:m,A:J,C:1,L:ft,R:z,D:dt,V:b,I:x,H:A,N:D,U:j,B:L,F:B},Et=K.litHtmlPolyfillSupport;Et?.(T,x),(K.litHtmlVersions??=[]).push("3.3.3");var mt=(r,t,e)=>{let s=e?.renderBefore??t,i=s._$litPart$;if(i===void 0){let o=e?.renderBefore??null;s._$litPart$=i=new x(t.insertBefore(P(),o),o,void 0,e??{})}return i._$AI(r),i};var Z=globalThis,w=class extends f{constructor(){super(...arguments),this.renderOptions={host:this},this._$Do=void 0}createRenderRoot(){let t=super.createRenderRoot();return this.renderOptions.renderBefore??=t.firstChild,t}update(t){let e=this.render();this.hasUpdated||(this.renderOptions.isConnected=this.isConnected),super.update(t),this._$Do=mt(e,this.renderRoot,this.renderOptions)}connectedCallback(){super.connectedCallback(),this._$Do?.setConnected(!0)}disconnectedCallback(){super.disconnectedCallback(),this._$Do?.setConnected(!1)}render(){return y}};w._$litElement$=!0,w.finalized=!0,Z.litElementHydrateSupport?.({LitElement:w});var St=Z.litElementPolyfillSupport;St?.({LitElement:w});(Z.litElementVersions??=[]).push("4.2.2");var Jt=S`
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
`,Xt=()=>document.documentElement.dataset.motion==="reduced";function Yt(r,t,e){r.dispatchEvent(new CustomEvent(t,{detail:e,bubbles:!0,composed:!0}))}function Zt(){let r=document.activeElement;for(;r?.shadowRoot?.activeElement;)r=r.shadowRoot.activeElement;return r}var te=S`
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
`;export{S as a,Tt as b,Ht as c,y as d,d as e,Ot as f,mt as g,w as h,Jt as i,Xt as j,Yt as k,Zt as l,te as m};
/*! Bundled license information:

@lit/reactive-element/css-tag.js:
  (**
   * @license
   * Copyright 2019 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

@lit/reactive-element/reactive-element.js:
lit-html/lit-html.js:
lit-element/lit-element.js:
  (**
   * @license
   * Copyright 2017 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/is-server.js:
  (**
   * @license
   * Copyright 2022 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
