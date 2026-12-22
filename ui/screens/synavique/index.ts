import {LitElement} from 'lit';
import {base} from '../../parts/base.ts';
import {pairStyle} from '../../parts/reminique/pair-style.ts';
import {style} from './style.ts';
import {Workspace} from './workspace.js';
import {Drafts} from './session.ts';
import {view} from './view.js';

class Synavique extends LitElement {
  static styles=[base,pairStyle,style];
  session!:Workspace;
  private follow=false;
  protected willUpdate(){
    const s=this.session,el=this.hasUpdated&&s.talk;
    this.follow=!!(el&&!s.anchor&&!s.timeline?.olderPending&&el.scrollHeight-el.scrollTop-el.clientHeight<80);
  }
  protected render(){return view(this.session)}
  protected firstUpdated(){this.session.attach()}
  protected updated(){
    const s=this.session;
    s.rendered();
    if(this.follow&&s.talk)s.talk.scrollTop=s.talk.scrollHeight;
  }
  disconnectedCallback(){this.session.dispose();super.disconnectedCallback()}
}
customElements.define('awiw-synavique',Synavique);

type Services={
  toast:(message:string,options?:{kind:string})=>void;
  iconPath?:(name:string)=>string;
  createPicker:Function;
  mountAssistantPairs:Function;
};

export function createSynaviqueWorkspace(services:Services){
  const drafts=new Drafts();
  let screen:Synavique|undefined;
  function mount(host:HTMLElement){
    const next=new Synavique();
    screen?.remove();
    next.session=new Workspace(next,services,drafts);
    screen=next;
    host.replaceChildren(next);
  }
  function unmount(){screen?.remove();screen=undefined}
  function route(){return screen?.session.route(location.hash,history.state)}
  return {mount,unmount,route};
}
