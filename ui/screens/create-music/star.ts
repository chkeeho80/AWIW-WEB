// The star in Create › Music: it sees what the song is about and how it is made, and may put a word into the story.
import type {Change} from '../../data/ask-star.ts';
import type {MusicSession} from '../../data/create-music.ts';
import {changedText,StarHost,swapped,type Done} from '../../parts/star/host.ts';
import {musicRecipeName} from '../../../shared/music-engine-drafts.js';

type Hooks={session:()=>MusicSession;root:()=>ShadowRoot;id:()=>string;usable:()=>boolean;/** Whatever lay over the work is put away. */ready:()=>void;repaint:()=>void};

export class MusicStar extends StarHost{
  private at:Hooks;
  constructor(at:Hooks){super();this.at=at}
  private get s(){return this.at.session()}
  protected usable(){return this.at.usable()}
  protected changed(){if(this.speaking)this.at.ready();this.at.repaint()}
  protected get working(){return this.s.busy||this.s.writing.busy}
  get making(){return 'music' as const}
  work(){const id=this.at.id();return id?{kind:'music',id}:undefined}
  words(){return this.s.work.materials.theme}
  values(){const {draft:d}=this.s;return {model:musicRecipeName(d.recipeId),seconds:d.maxDuration}}
  marks(){const root=this.at.root();return {words:root.querySelector('.prompt'),picture:root.querySelector('.album'),values:root.querySelector('.how .chips')}}
  settled(){
    const {work}=this.s,{maxDuration}=work.draft,{durationAuto}=work;
    return ()=>{if(this.s.work===work){work.draft.maxDuration=maxDuration;work.durationAuto=durationAuto;this.s.change()}};
  }
  change(change:Change):Done|undefined{
    const {s}=this,{work}=s,here=()=>this.s.work===work&&!s.sending;
    if(change.what!=='words'||s.sending)return;
    const put=swapped(this.words(),change);if(!put||put.text.length>2000)return;
    s.note('theme',put.text);return {text:changedText(change),undo:()=>{if(here())s.note('theme',put.back(this.words()))}};
  }
}
