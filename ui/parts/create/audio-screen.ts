import {LitElement} from 'lit';
import type {WorkMenu} from './work-menu.ts';
import {SettingsDeck} from './settings-deck.ts';
import type {createCreationSession} from '../../../shared/creation-session.js';

type AudioSession={work:object;ctx:{storage:Storage|null};storageError:boolean;dispose():void};

// Music replaces its work in place. Voice can replace the entire session.
export abstract class AudioCreationScreen<T extends AudioSession> extends LitElement {
  protected abstract readonly storageKey:string;
  protected abstract readonly menu:WorkMenu;
  protected abstract clear():void;
  protected s!:T;
  protected session!:ReturnType<typeof createCreationSession>;
  protected deck!:SettingsDeck;
  protected lifetime=new AbortController();
  protected started=false;
  protected get root(){return this.shadowRoot!}
  protected startAudio(storage:Storage|null){
    this.deck=new SettingsDeck(this.root,()=>{this.requestUpdate();return this.updateComplete});
    try{return JSON.parse(storage?.getItem(this.storageKey)||'{}')||{}}catch{return {}}
  }
  protected save=(userEdit=false)=>{
    if(this.started&&this.isConnected&&this.session.hasCurrent()){
      this.session.capture({userEdit});
      if(!this.session.isTransient()){
        try{this.s.ctx.storage?.setItem(this.storageKey,JSON.stringify(this.s.work))}
        catch{this.s.storageError=true}
      }
    }
    this.requestUpdate();
  };
  disconnectedCallback(){
    this.started=false;
    this.clear();
    this.lifetime.abort();
    this.menu.leave();
    this.session?.unmount();
    this.s?.dispose();
    super.disconnectedCallback();
  }
}
