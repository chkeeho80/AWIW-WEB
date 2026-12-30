import {LitElement,html,nothing,noChange} from 'lit';
import {enKo as L} from '../../../shared/i18n.js';
import {word,VIEWS,cutout,deletePerson,renamePerson,people,revisionOf,voiceUrl,type Person} from '../../data/library-characters.ts';
import {base} from '../../parts/base.ts';
import {askCharacterDelete} from '../../parts/character-delete/window.ts';
import {closeBeside} from '../../parts/press-beside.ts';
import {FileActions} from '../../parts/library/file-actions.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {libraryTitle,titleStyle} from '../../parts/library/title.ts';
import {watchStage,makeFigure,clamp,lerp,figures,still,stageRole,type CastStage} from './stage.ts';
import {actions,facts,say} from './actions.ts';
import {walking} from './walk.ts';
import {styles} from './styles.ts';

type Snapshot={id:string;revision:number};
type CharacterContext={
  toast:(text:string,o?:{kind:string})=>void;
  lifecycle:(s:Snapshot&{action:'restore'|'trash'})=>Promise<unknown>;
};
  function readRoute() { const [route, search = ''] = location.hash.split('?'), query = new URLSearchParams(search); return ['#assets/characters','#library/characters'].includes(route) ? { id: query.get('character') || '', asset: query.get('asset') || '', trash: query.get('view') === 'trash' } : null; }
export class CharacterLibrary extends LitElement{
  static styles=[base,styles,titleStyle,fileStyle];
  context!:CharacterContext;
  private life=new AbortController();
  private signal=this.life.signal;
  private loading=true;
  private pending?:AbortController;
  private audio?:HTMLAudioElement;
  private trash=false;
  private unread=false;
  private castOf=false;
  private naming=false;
  private drag?:{x:number;from:number;moved:number;still:boolean};
  private wheelAt=0;
  private stage!:ReturnType<typeof watchStage>;
  private setRole=figures(this.signal);
  private walk!:ReturnType<typeof walking>;
  private focusEpoch=0;
  private refresh=()=>{if(!this.signal.aborted)this.requestUpdate();};
  private files=new FileActions(this.signal,this.refresh,()=>void this.load(),s=>this.context.toast(s));
  private scene:CastStage={cast:[],figs:[],chips:[],shown:-1,target:0,pos:0,on:-1,lit:0,restAt:0,mode:'line',stop:()=>this.stop()};
  private get i(){return clamp(Math.round(this.scene.target),0,Math.max(0,this.scene.cast.length-1));}
  private get person(){return this.scene.cast[this.i];}
  private get root(){return this.renderRoot.querySelector<HTMLElement>('.library-lineup')!;}
  private slotOf<T extends HTMLElement=HTMLElement>(name:string){return this.root.querySelector<T>('[data-lu="'+name+'"]')!;}
  private error(e:unknown){if(!this.signal.aborted)this.context.toast((e as Error).message,{kind:'error'});}
  protected firstUpdated(){
    const signal=this.signal,s=this.scene;
    this.walk=walking({signal,state:s,current:()=>this.person,toast:this.context.toast,load:id=>void this.load(id),refresh:this.refresh,role:this.setRole});
    this.stage=watchStage(this.root,signal,s);
    this.root.addEventListener('wheel',e=>{
      if(s.mode!=='line'||(e.target as Element).closest('.lu-near'))return;
      e.preventDefault();const now=performance.now();if(now-this.wheelAt<130)return;this.wheelAt=now;
      this.go(this.i+(e.deltaY+e.deltaX>0?1:-1));
    },{signal,passive:false});
    this.slotOf('stage').addEventListener('pointerdown',e=>{this.drag={x:e.clientX,from:s.target,moved:0,still:s.mode!=='line'};},{signal});
    closeBeside(this,()=>this.closeNear(),e=>(e.composedPath()[0] as Element).matches('.lu-stage,.lu-top'),()=>s.mode!=='near'||this.naming);
    window.addEventListener('pointermove',e=>{
      const d=this.drag;if(!d||d.still)return;
      d.moved=e.clientX-d.x;
      if(Math.abs(d.moved)>6){s.target=clamp(d.from-d.moved/(this.stage.width()*.22),0,Math.max(0,s.cast.length-1));s.pos=lerp(s.pos,s.target,.5);}
    },{signal});
    window.addEventListener('pointercancel',()=>{this.drag=undefined;},{signal});
    window.addEventListener('pointerup',e=>{
      const d=this.drag;this.drag=undefined;if(!d)return;
      if(!d.still&&Math.abs(d.moved)>6)return this.go(this.i);
      const hit=(e.composedPath()[0] as HTMLElement).closest?.<HTMLElement>('[data-lu-fig]');
      if(!hit||!this.root.contains(hit))return;
      const i=Number(hit.dataset.luFig);
      if(s.mode==='far'){this.mode('line');this.go(i);}
      else if(s.mode==='line'){if(i===this.i)this.open();else this.go(i);}
    },{signal});
    window.addEventListener('keydown',e=>{
      const t=e.composedPath()[0] as HTMLElement;
      if(document.querySelector('awiw-character-delete')||this.renderRoot.querySelector('dialog[open]')||e.defaultPrevented)return;
      if(t.closest?.('input,textarea,[contenteditable]')){if(e.key==='Escape'&&t===this.slotOf('find'))t.blur();return;}
      if(e.key==='Escape'){if(s.mode==='near')this.closeNear();else if(s.mode==='far')this.mode('line');}
      else if(s.mode==='line'){
        if(e.key==='ArrowRight')this.go(this.i+1);
        if(e.key==='ArrowLeft')this.go(this.i-1);
        if(e.key==='Enter'&&!t.closest?.('button,a'))this.open();
      }
    },{signal});
    window.addEventListener('hashchange',()=>void this.route(),{signal});
    this.trash=!!readRoute()?.trash;void this.load();
  }
  disconnectedCallback(){this.life.abort();this.pending?.abort();this.stop();super.disconnectedCallback();}
  private route(){
    const r=readRoute();if(!r)return;
    if(this.trash!==r.trash){this.trash=r.trash;this.mode('line');void this.load();return;}
    const i=this.scene.cast.findIndex(p=>p.id===r.id);
    if(i>=0){this.scene.target=i;this.open(r.asset);}
    else if(!r.id&&this.scene.mode==='near')this.closeNear();
  }
  private async load(keep=''){
    this.pending?.abort();const {signal}=this.pending=new AbortController(),s=this.scene;
    let cast:Person[]=[],making=new Map<string,string>();
    let read=true;
    try{({cast,making}=await people(this.trash,signal));}catch{read=false;if(!signal.aborted)this.context.toast(L('The characters could not be read.','캐릭터를 읽지 못했습니다.'),{kind:'error'});}
    if(signal.aborted||this.signal.aborted)return;
    this.loading=false;this.unread=!read;
    // Those standing here stay when the same list could not be read again.
    if(!read&&s.cast.length&&this.castOf===this.trash){this.refresh();return;}
    this.castOf=this.trash;s.cast=cast;s.figs.forEach(still);this.stop();this.walk.reset(making);
    const i=keep?cast.findIndex(p=>p.id===keep):-1;
    s.target=s.pos=i>=0?i:clamp(s.target,0,Math.max(0,cast.length-1));
    const stage=this.slotOf('stage');stage.replaceChildren();s.shown=s.on=-1;s.lit=0;
    s.figs=cast.map((p,i)=>{
      const fig=makeFigure(p,i,stage);
      void this.setRole(fig,stageRole(p)).finally(()=>{fig.set=true;if(s.mode==='near'&&s.figs[this.i]===fig)this.refresh();});
      return fig;
    });
    this.refresh();await this.updateComplete;
    if(signal.aborted||this.signal.aborted)return;
    s.chips=[...this.slotOf('names').querySelectorAll<HTMLElement>('.lu-chip')];
    const r=readRoute(),want=cast.findIndex(p=>p.id===r?.id);
    if(want>=0&&r){s.target=s.pos=want;this.open(r.asset);}
  }
  private go(i:number){const s=this.scene,next=clamp(i,0,Math.max(0,s.cast.length-1));if(Math.round(next)!==this.i)s.restAt=performance.now();s.target=next;}
  private stop(){
    this.audio?.pause();this.audio=undefined;
    for(const b of this.renderRoot.querySelectorAll('.lu-say'))b.classList.remove('is-on');
  }
  private speak(b:HTMLElement){
    const p=this.person,was=b.classList.contains('is-on');this.stop();if(was||!p?.voice)return;
    const audio=this.audio=new Audio(voiceUrl(p.id,p.voiceAt));b.classList.add('is-on');
    const end=()=>{if(this.audio===audio)this.stop();};
    audio.addEventListener('ended',end,{once:true});void audio.play().catch(end);
  }
  private mode(next:CastStage['mode']){
    const s=this.scene;this.focusEpoch++;delete this.root.dataset.dip;this.walk.reset();this.naming=false;
    if(next==='far')s.figs.forEach(still);
    if((next==='far')!==(s.mode==='far'))for(const fig of s.figs){
      const key=next==='far'?VIEWS.find(role=>fig.p.roles[role]):stageRole(fig.p);
      if(key&&key!==fig.pending)void this.setRole(fig,key).then(()=>{if(s.mode==='near'&&s.figs[this.i]===fig)this.refresh();});
    }
    s.mode=next;this.root.dataset.mode=next;this.stop();this.refresh();
  }
  private write(asset=''){
    const params=new URLSearchParams(),p=this.scene.mode==='near'?this.person:null;
    if(p)params.set('character',p.id);if(p&&asset)params.set('asset',asset);if(this.trash)params.set('view','trash');
    const hash='#assets/characters'+(params.size?'?'+params:'');if(hash!==location.hash)history.replaceState(history.state,'',hash);
  }
  private open(asset=''){
    const p=this.person,s=this.scene;if(!p)return;
    if(s.on!==this.i){s.figs.forEach(still);s.on=this.i;}
    this.hide();this.mode('near');
    const made=p.made.findIndex(m=>m.assetId===asset),role=VIEWS.find(key=>p.roles[key]===asset);
    if(made>=0)this.shot(made);else if(role)this.viewRole(role);
    this.write(asset);
  }
  private closeNear(){
    const fig=this.scene.figs[this.i];this.hide();this.mode('line');this.write();
    if(!fig)return;
    if(fig.fresh){fig.fresh=false;this.scene.on=-1;this.scene.restAt=0;}
    const key=stageRole(fig.p);if(key&&key!==fig.pending)this.dip(key);
  }
  private dip(key:string){
    const epoch=++this.focusEpoch,fig=this.scene.figs[this.i];this.root.dataset.dip='1';
    window.setTimeout(async()=>{
      if(this.signal.aborted||epoch!==this.focusEpoch)return;
      still(fig);await this.setRole(fig,key);
      requestAnimationFrame(()=>{if(!this.signal.aborted&&epoch===this.focusEpoch){delete this.root.dataset.dip;this.refresh();}});
    },190);
  }
  private viewRole(key:string){
    const fig=this.scene.figs[this.i];if(!fig)return;this.hide();
    if(fig.role!==key||fig.el.classList.contains('is-walking'))this.dip(key);
    this.write(fig.p.roles[key]);
  }
  private picture=-1;
  private hide(){this.picture=-1;this.slotOf('shot').classList.remove('is-on');this.refresh();}
  private shot(i:number){
    const m=this.person?.made[i];if(!m)return;
    const shot=this.slotOf<HTMLImageElement>('shot');
    this.picture=i;shot.classList.remove('is-on','is-whole');
    shot.onload=()=>{if(this.person?.made[this.picture]===m)shot.classList.add('is-on');};
    shot.onerror=()=>{if(!shot.classList.contains('is-whole')){shot.classList.add('is-whole');shot.src=m.mediaUrl;}};
    shot.src=cutout(m.assetId);this.write(m.assetId);this.refresh();
  }
  private async rename(e:KeyboardEvent,p:Person){
    e.stopPropagation();if(e.isComposing||!['Enter','Escape'].includes(e.key))return;
    const name=(e.target as HTMLInputElement).value.trim();this.naming=false;this.refresh();
    if(e.key==='Escape'||!name||p.name===name)return;
    try{
      await renamePerson(p.id,name);if(this.signal.aborted||this.person!==p)return;
      p.name=name;this.scene.figs[this.i].tag.textContent=name;this.scene.shown=-1;
      this.refresh();
    }catch{if(!this.signal.aborted&&this.person===p)this.context.toast(L('The name could not be changed.','이름을 바꾸지 못했습니다.'),{kind:'error'});}
  }
  private async change(action:'restore'|'trash'|'purge',p:Person){
    const {id}=p,present=()=>revisionOf(id,this.trash,this.signal);
    try{
      if(action==='purge'){
        if(!this.trash||!p.canDelete)return;
        const answer=await askCharacterDelete({deletion:deletePerson,id,name:p.name,revision:present,withFiles:true,signal:this.signal,
          current:()=>!this.signal.aborted&&this.trash&&this.person?.id===id});
        if(answer==='cancel')return;
      }else{
        await this.context.lifecycle({revision:await present(),id,action});
        this.context.toast(action==='trash'?L('Moved to the trash.','휴지통으로 옮겼습니다.'):L('Brought back.','되살렸습니다.'));
      }
    }catch(e){this.error(e);}
    if(this.signal.aborted||p!==this.person)return;
    this.hide();this.mode('line');if(action==='restore')this.trash=false;
    this.write();await this.load(action==='restore'?p.id:'');
  }
  private async act(e:MouseEvent){
    const el=(e.target as HTMLElement).closest<HTMLElement>('button');if(!el)return;
    const {luGo:go,luView:view,luMade:made,luAct:a,lu}=el.dataset,p=this.person;
    if(go!==undefined)return this.go(+go);
    if(view)return this.viewRole(view);
    if(made!==undefined){
      if(+made===this.picture){this.hide();this.write();}else this.shot(+made);
      return;
    }
    if(lu==='say'||lu==='nsay')return this.speak(el);
    if(lu==='back')return this.closeNear();
    if(lu==='far')return this.far();
    if(lu==='trash'){
      this.trash=!this.trash;this.hide();this.mode('line');this.write();return this.load();
    }
    if(!p||!a)return;
    if(a==='rename'){
      this.naming=true;this.refresh();await this.updateComplete;
      const field=this.renderRoot.querySelector<HTMLInputElement>('.lu-field');field?.focus();field?.select();
    }else if(a==='trash-yes'||a==='restore'||a==='purge')await this.change(a==='trash-yes'?'trash':a,p);
    else if(a==='kept-delete'){
      if(p.kept?.length)this.files.open(false,p.kept.map(item=>({kind:'image',assetId:item.assetId,name:item.name,thumbnailUrl:item.thumbnailUrl})));
    }else await this.walk.act(a);
  }
  private far=()=>this.mode(this.scene.mode==='far'?'line':'far');
  private search(e:Event){
    const q=(e.target as HTMLInputElement).value.trim().toLowerCase();
    if(!q||this.scene.mode!=='line')return;
    const i=this.scene.cast.findIndex(p=>p.name.toLowerCase().includes(q));if(i>=0)this.go(i);
  }
  private near(p:Person){
    const views=VIEWS.filter(role=>p.roles[role]),role=this.scene.figs[this.i]?.role;
    return html`<p class="lu-kicker" data-lu="kicker">${L('Character','캐릭터')} · <b>${this.trash?L('In the trash','휴지통'):p.ready?L('Ready','준비됨'):L('In progress','진행 중')}</b> · ${L(p.approved+' reference pictures','기준 사진 '+p.approved+'장')}</p>
      <h1 data-lu="name">${this.naming?html`<input class="lu-field" maxlength="80" .value=${p.name} aria-label=${L('Name','이름')} @keydown=${(e:KeyboardEvent)=>this.rename(e,p)} @blur=${()=>{this.naming=false;this.refresh();}}>`:p.name}</h1>
      <p class="lu-nfacts" data-lu="nfacts">${facts(p)}</p><button type="button" class="lu-say lu-nsay" data-lu="nsay" ?hidden=${!p.voice}>${say(p)}</button>
      <div class="lu-row" data-lu="viewsRow" ?hidden=${views.length<2}><span>${L('View','모습')}</span><div class="lu-words" data-lu="views">${views.map(v=>html`<button type="button" data-lu-view=${v} class=${v===role?'is-on':''}>${word('view',v)}</button>`)}</div></div>
      <div class="lu-row lu-made" data-lu="madeRow" ?hidden=${!p.made.length}><span data-lu="madeLabel">${L('Pictures made','만든 그림')} ${p.madeTotal}</span><div class="lu-thumbs" data-lu="made">${p.made.slice(0,16).map((m,i)=>html`<button type="button" data-lu-made=${i} class=${this.picture===i?'is-on':''} aria-label=${m.file||''}><img src=${m.thumbnailUrl} alt="" loading="lazy"></button>`)}</div></div>
      <div class="lu-acts" data-lu="acts">${actions(p,this.trash,this.walk.asking,this.walk.status,this.walk.making)}</div>`;
  }
  render(){
    const {mode,cast}=this.scene,p=this.person,link=p?.made[this.picture]?.detailUrl,far=mode==='far';
    return html`<section class="library-lineup" data-view=${this.trash?'trash':'active'} data-mode=${mode} data-state=${this.loading?'loading':cast.length?'ready':'empty'} @click=${this.act}>
      <div class="lu-lamp"></div><div class="lu-wall" data-lu="wall"></div><div class="lu-floor"></div><div class="lu-stage" data-lu="stage"></div>
      <header class="lu-top">${libraryTitle(L('Library · Characters','라이브러리 · 캐릭터'),L('See everyone at once','모두 한눈에 보기'),this.far,this.loading?'':String(cast.length),'lu-title')}
        <div class="lu-tools"><input class="lu-find" data-lu="find" type="search" @input=${this.search} placeholder="${L('Find by name', '이름으로 찾기')}" autocomplete="off" aria-label="${L('Find by name', '이름으로 찾기')}">
        <button type="button" class="lu-word" data-lu="far" aria-pressed=${String(far)}>${far?L('Back to the stage','무대로 보기'):L('From far away','멀리서 보기')}</button>
        <button type="button" class="lu-word" data-lu="trash" aria-pressed=${String(this.trash)}>${this.trash?L('Back to characters','캐릭터로 돌아가기'):L('Trash','휴지통')}</button>
          <a class="lu-new" href="#composer/character-studio">${L('New character', '새 캐릭터')}</a></div></header>
      <section class="lu-under" data-lu="under"><p class="lu-facts" data-lu="facts"></p><button type="button" class="lu-say" data-lu="say"></button></section>
      <nav class="lu-names" data-lu="names" aria-label=${L('Characters','캐릭터')}>${cast.map((p,i)=>html`<button type="button" class="lu-chip" data-lu-go=${i}><i>${p.face?html`<img src=${p.face} alt="" loading="lazy">`:nothing}</i><span>${p.name}</span></button>`)}</nav>
      <aside class="lu-near" ?inert=${mode!=='near'}><button type="button" class="lu-word lu-back" data-lu="back">← ${L('Back to the stage', '무대로 돌아가기')}</button>
      ${mode==='near'&&p?this.near(p):noChange}</aside>
      <img class="lu-shot" data-lu="shot" alt=""><a class="lu-word lu-shot-link" data-lu="shotLink" ?hidden=${!link} href=${link||nothing}>${L('See it in Images', '이미지에서 자세히 보기')} →</a>
      <div class="lu-empty" data-lu="empty" ?hidden=${this.loading||!!cast.length}><p data-lu="emptyText">${this.unread?html`${L('The characters could not be read.','캐릭터를 읽지 못했어요.')} <button type="button" class="lu-word" data-lu="again" @click=${()=>void this.load()}>${L('Try again','다시 읽기')}</button>`:this.trash?L("The trash is empty.","휴지통이 비어 있습니다."):L("No one is here yet. Make the first one in Create.","아직 아무도 없습니다. 만들기에서 첫 사람을 만들어 보세요.")}</p><a class="lu-new" href="#composer/character-studio">${L('New character', '새 캐릭터')}</a></div>
      <p class="lu-hint">${L('Wheel or ← → to choose · click the person to come near', '휠이나 ← → 로 고르기 · 사람을 눌러서 가까이')}</p>
    </section>${this.files.view()}`;
  }
}
customElements.define('awiw-library-characters',CharacterLibrary);
