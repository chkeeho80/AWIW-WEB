// "ComfyUI is off · Switch on": the one place a make or edit screen says that the ComfyUI it makes with cannot take
// work, and switches it on there with the setup chosen in Launcher. The screens draw no off message of their own.
// What is known comes from the app-wide state (shared/comfy-engine.js), so every screen says the same at the same time.
import {LitElement,css,html,nothing} from 'lit';
import type {PropertyValues} from 'lit';
import {base} from '../base.ts';
import {koEn} from '../../../shared/i18n.js';
import {engineDown,engineState,reportRuntime,watchEngine} from '../../../shared/comfy-engine.js';
import {environmentList} from '../../data/comfy-environments.ts';
import {launchSaved,runtimeOf,startOutcome} from '../../data/comfy-runtime.ts';

const words={
  off:()=>koEn('ComfyUI가 꺼져 있어요','ComfyUI is off'),
  starting:()=>koEn('ComfyUI를 켜는 중…','Switching ComfyUI on…'),
  failed:()=>koEn('ComfyUI가 켜지지 않았어요','ComfyUI did not come on'),
  slow:()=>koEn('평소보다 훨씬 오래 걸려요','This is taking much longer than usual'),
};
export class ComfyOff extends LitElement{
  static properties={engine:{attribute:false},launcher:{attribute:false}};
  static styles=[base,css`
    :host {display:none;width:max-content;max-width:100%;font-size:var(--font-size-13);font-weight:500;color:var(--create-muted)}
    :host([data-on]) {display:block;animation:come var(--duration-slow) var(--ease-motion)}
    @keyframes come {from {opacity:0;transform:translateY(8px)}}
    div {display:flex;align-items:center;gap:12px;height:32px;white-space:nowrap}
    i {flex:none;width:7px;height:7px;border-radius:var(--radius-pill);background:var(--create-warning);animation:breathe calc(var(--duration-breath)*1.4) ease-in-out infinite}
    @keyframes breathe {0%,100% {outline:0 solid color-mix(in srgb,var(--create-warning) 45%,transparent)} 50% {outline:6px solid transparent}}
    span {color:var(--create-paper)}
    em {font-style:normal;font-variant-numeric:tabular-nums}
    b {width:1px;height:14px;background:var(--create-line)}
    button {display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 14px;border:none;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--color-accent) 10%,transparent);color:var(--color-accent);font:inherit;font-weight:600;cursor:pointer;transition:background var(--duration-fast)}
    button:hover {background:color-mix(in srgb,var(--color-accent) 17%,transparent)}
    svg {width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
    [data-phase=starting] i {width:9px;height:9px;background:none;border:1.6px solid color-mix(in srgb,var(--color-accent) 25%,transparent);border-top-color:var(--color-accent);animation:turn calc(var(--duration-slow)*2) linear infinite}
    @keyframes turn {to {rotate:1turn}}
    :is([data-phase=failed],[data-phase=slow]) i {background:var(--color-danger);animation:none}
    :is([data-phase=failed],[data-phase=slow]) button {background:color-mix(in srgb,var(--create-paper) 7%,transparent);color:var(--create-paper)}
    :is([data-phase=failed],[data-phase=slow]) button:hover {background:color-mix(in srgb,var(--create-paper) 12%,transparent)}
    :host-context([data-motion=reduced]) :is(div,i) {animation:none}
  `];
  /** The ComfyUI this screen makes with, and the way to Launcher when switching on fails. */
  declare engine:string;
  declare launcher:()=>void;
  private phase:keyof typeof words='off';
  private began=0;
  private stops:(()=>void)[]=[];
  private stopWatch?:()=>void;
  constructor(){super();this.engine='';this.launcher=()=>{}}
  connectedCallback(){
    super.connectedCallback();
    const redraw=()=>this.requestUpdate();
    addEventListener('awiw:languagechange',redraw);
    this.stops=[watchEngine((id:string)=>{if(id===this.engine)this.hear()}),()=>removeEventListener('awiw:languagechange',redraw)];
    this.hear();
  }
  disconnectedCallback(){super.disconnectedCallback();this.stops.forEach(stop=>stop());this.rest()}
  protected willUpdate(changed:PropertyValues<this>){if(changed.has('engine')){this.rest();this.phase='off';this.hear()}}
  private hear(){
    const state=engineState(this.engine);
    if(!engineDown(this.engine)){this.rest();this.phase='off'}
    else if(state==='starting')this.watch();
    else if(state==='failed'){this.rest();this.phase='failed'}
    this.toggleAttribute('data-on',engineDown(this.engine));
    this.requestUpdate();
  }
  private rest(){this.stopWatch?.();this.stopWatch=undefined;this.began=0}
  private end(phase:'failed'|'slow'){this.rest();this.phase=phase;this.requestUpdate()}
  /** Follows a start until the engine answers; the engine state itself then takes the line away. */
  private watch(){
    if(this.stopWatch||this.phase==='slow')return;
    this.phase='starting';this.began||=Date.now();
    const live=runtimeOf(this.engine),timer=setInterval(()=>{
      const {loaded,runtime}=live.get(),at=Date.parse(runtime.startedAt||'');
      if(at&&['starting','starting-slow','running'].includes(runtime.state))this.began=at;
      const outcome=loaded?startOutcome(runtime.state,(Date.now()-this.began)/1000):'wait';
      if(outcome==='failed'||outcome==='slow')this.end(outcome);
      else{if(outcome==='check')environmentList.refresh();this.requestUpdate()}
    },1000),stop=live.subscribe(()=>{});
    this.stopWatch=()=>{clearInterval(timer);stop()};
  }
  private async start(){
    const id=this.engine;
    this.phase='starting';this.began=Date.now();this.requestUpdate();
    try{await launchSaved(id);reportRuntime(id,'starting');if(id===this.engine&&this.isConnected)this.watch()}
    catch{if(id===this.engine)this.end('failed')}
  }
  render(){
    if(!engineDown(this.engine))return nothing;
    const {phase}=this;
    return html`<div data-phase=${phase}><i aria-hidden="true"></i><span role="status">${words[phase]()}</span>
      ${phase==='starting'?html`<em>${koEn('{n}초','{n} s').replace('{n}',String(Math.max(0,Math.round((Date.now()-this.began)/1000))))}</em>`:
        html`<b aria-hidden="true"></b>${phase==='off'?html`<button data-comfy-off="start" @click=${()=>void this.start()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>${koEn('켜기','Switch on')}</button>`:
          html`<button data-comfy-off="launcher" @click=${()=>this.launcher()}>${koEn('런처에서 확인 →','Check in Launcher →')}</button>`}`}</div>`;
  }
}
customElements.define('awiw-comfy-off',ComfyOff);
