import {classMap} from 'lit/directives/class-map.js';
import {html,nothing} from 'lit';
import {koEn as L,getLocale} from '../../../shared/i18n.js';
import {base} from '../../parts/base.ts';
import {titleStyle,libraryTitle} from '../../parts/library/title.ts';
import {mediaStyle} from '../../parts/library/media-style.ts';
import {dialogStyle} from '../../parts/library/modal.ts';
import {fileStyle} from '../../parts/library/file-style.ts';
import {MediaLibrary} from '../../parts/library/media-library.ts';
import {changePicture,collections,type Collection} from '../../data/library-media.ts';
import {getTrack,waveform,lyricTiming,soundWords,type Track} from '../../data/library-tracks.ts';
import {make,KINDS,kindName,EYE,clock,firstLine,spoken,type Bar,type Kind} from './sound.ts';
import {junk,cap,soundLabel} from '../../data/library-tracks.ts';
import {audioDetail} from './detail.ts';
import {wave} from './wave.ts';
import {styles} from './styles.ts';

export class SoundLibrary extends MediaLibrary{
  static styles=[base,styles,titleStyle,mediaStyle,dialogStyle,fileStyle];
  protected media='audio' as const;
  private player?:ReturnType<typeof wave>;
  private order='recent';
  private kind:Kind|'all'='all';
  private bars:Bar[]=[];
  private list:Bar[]=[];
  private results=new Set<string>();
  private more?:Bar;
  private cols:Collection[]=[];
  private editing=false;
  private naming=false;
  private saving=false;
  private timers=new Set<number>();

  protected firstUpdated(){
    this.player=wave({host:this,root:this.renderRoot.querySelector('.library-disc')!,signal:this.signal,
      learn:s=>this.learn(s),refresh:this.updateView,select:(n,range)=>this.choose(n,range),
      change:(v,options)=>this.context.onDetailChange?.(v,options),
      state:()=>({busy:this.covered||!!this.more||this.naming,pick:this.filters.current,loading:this.loading,query:this.query,order:this.order,
        chosen:this.chosen,choosing:this.picking,any:this.bars.length>0}),
      error:message=>this.context.toast?.(message,{kind:'error'})});
    window.addEventListener('keydown',this.key,{signal:this.signal});
    this.start();
  }
  disconnectedCallback(){this.keepNotes(this.more?.detail);for(const id of this.timers)clearTimeout(id);super.disconnectedCallback();}
  protected selected(){return this.player?.current()?.id;}
  protected occupied(){return !!(this.more||this.naming||this.player?.opened||this.player?.playing);}
  protected dismiss(quiet=false){
    this.keepNotes(this.more?.detail);this.more=undefined;this.naming=false;this.player?.hush();this.player?.close(quiet);this.requestUpdate();
  }
  protected openById(id:string){
    let item=this.list.find(s=>s.id===id);
    if(!item&&this.bars.some(s=>s.id===id)){
      this.kind='all';this.find('');this.renderRoot.querySelector<HTMLInputElement>('.ld-find')!.value='';
      item=this.list.find(s=>s.id===id);
    }
    if(item){this.select(false);this.player?.open(item,true);}
    else{
      this.context.toast?.(L('이 소리는 지금 보이는 목록에 없어요','This sound is not among the ones shown'),{kind:'error'});
      this.context.onDetailChange?.(null,{replace:true});
    }
  }
  private librarySource?:Track[];
  protected present(items:Track[],keep?:string){
    if(items===this.all){
      if(this.librarySource!==items){
        this.librarySource=items;this.bars=items.map(make);
        const ids=new Set(items.map(v=>v.id));for(const id of this.chosen)if(!ids.has(id))this.chosen.delete(id);
      }
      this.results.clear();
    }
    else this.results=new Set(items.map(i=>i.id));
    this.arrange(keep);
  }
  private arrange(keep=this.selected()){
    if(!this.bars.some(s=>s.kind===this.kind))this.kind='all';
    this.list=this.bars.filter(s=>(this.kind==='all'||s.kind===this.kind)&&(!this.query||this.results.has(s.id)||
      [s.label,s.v.name,s.v.audioCreation?.description,s.v.audioCreation?.model,s.said].join(' ').toLowerCase().includes(this.query)));
    if(this.order==='length')this.list.sort((a,b)=>a.duration-b.duration||a.i-b.i);
    this.shown=this.list.map(s=>s.v);this.player?.reset(this.list,keep);this.requestUpdate();
  }
  private input(e:Event){
    this.dismiss();const value=(e.target as HTMLInputElement).value.trim().toLowerCase();
    this.results.clear();this.find(value);if(value)this.arrange();
  }
  private learn(s:Bar){
    if(s.asked)return;s.asked=true;
    void waveform(s.id,this.signal).then(({peaks})=>{
      if(!peaks||peaks.length<12)return;
      s.peaks=peaks;let best=-1,at=0;
      for(let j=2;j<peaks.length-8;j++){
        const level=peaks[j]+peaks[j+1]+peaks[j+2];
        if(level>best){best=level;at=j;}
      }
      s.loud=spoken(s.kind)?0:at/peaks.length;
    }).catch(()=>{});
    this.readDetail(s,false);
  }
  private reads=new WeakMap<Bar,object>();
  private readDetail(s:Bar,forPanel:boolean){
    const ticket={};this.reads.set(s,ticket);
    void getTrack(s.id,this.signal).then(d=>{
      if(this.reads.get(s)!==ticket||forPanel&&this.more!==s)return;
      if(this.signal.aborted||!this.bars.includes(s))return;
      s.detail=d;s.said=soundWords(d);s.first=firstLine(s.said);s.label=soundLabel(s.v,s.first);
      const mood=(s.v.audioCreation?.description||'').split(',').map(x=>x.trim()).filter(Boolean);
      s.mood=(mood.length&&cap(mood[0])===s.label?mood.slice(1):mood).join(' · ');
      this.requestUpdate();
    }).catch(e=>{if(forPanel&&this.more===s)this.fail(e);});
  }
  protected updated(){
    const s=this.player?.current();
    if(s?.kind==='music'&&s.said&&!s.timing&&s.v.availability!=='missing')void this.align(s);
  }
  private async align(s:Bar,start=false){
    if(s.timingAsking)return;s.timingAsking=true;
    try{
      const read=await lyricTiming(s.id,start,this.signal);
      if(this.signal.aborted||!this.bars.includes(s))return;
      if(read.status==='aligning'){
        if(start)this.context.toast?.(L('가사 시간을 맞추고 있어요. 끝나면 노래를 따라 가사가 나와요.','Placing the lyrics. When it is done the lines will follow the song.'));
        const id=window.setTimeout(()=>{this.timers.delete(id);if(this.bars.includes(s))void this.align(s);},2500);
        this.timers.add(id);
      }
      if(s.timing?.status==='aligning'&&read.status==='failed')this.fail(new Error(read.note||L('이 노래의 가사 시간을 맞추지 못했어요.','The lyrics could not be placed.')));
      s.timing=read;
    }catch(e){if(start)this.fail(e);else s.timing={status:'unreadable'};}
    finally{s.timingAsking=false;this.requestUpdate();}
  }
  private async rename(e:KeyboardEvent,s:Bar){
    e.stopPropagation();if(!['Enter','Escape'].includes(e.key)||e.isComposing)return;
    const title=(e.target as HTMLInputElement).value.trim();
    this.naming=false;this.requestUpdate();
    if(e.key==='Enter')try{
      await changePicture(s.id,'annotation',{title});s.v.title=title;s.label=soundLabel(s.v,s.first);
      if(s.detail)s.detail.title=title;this.requestUpdate();
    }catch(err){this.fail(err);}
  }
  private save(e:SubmitEvent){
    e.preventDefault();const s=this.more;
    if(!s?.detail)return;
    void this.saveNotes(s.detail,e.target as HTMLFormElement,()=>{if(this.more===s)this.editing=false;});
  }
  private key=(e:KeyboardEvent)=>{
    const t=e.composedPath()[0] as HTMLElement;
    if(e.defaultPrevented||this.renderRoot.querySelector('dialog[open]')||document.querySelector('dialog[open]'))return;
    const field=t.closest?.<HTMLInputElement>('input,textarea,select,[contenteditable]');
    if(e.key==='Escape'){
      if(field?.matches('.ld-find')&&field.value){field.value='';this.find('');field.blur();return;}
      if(field&&!field.closest('.lr-pick'))return field.blur();
      if(this.escapeLayer())return;
      if(this.editing)this.editing=false;else if(this.more)this.more=undefined;else this.dismiss();
      this.requestUpdate();return;
    }
    const p=this.player;
    if(!p||field||this.covered||this.more||e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.key==='ArrowRight')p.shift(1);
    else if(e.key==='ArrowLeft')p.shift(-1);
    else if(e.key==='Home')p.go(0);
    else if(e.key==='End')p.go(this.list.length-1);
    else if([' ','Enter'].includes(e.key)&&!t.closest?.('button,a')){
      e.preventDefault();const s=p.current();if(!s)return;
      if(this.picking)this.choose(s.li,e.shiftKey);else if(p.opened)p.toggle();else p.open(s);
    }
  };
  private async action(e:MouseEvent){
    const target=e.target as HTMLElement,b=target.closest<HTMLElement>('[data-ld]'),a=b?.dataset.ld,p=this.player;
    if(!p)return;
    const seek=target.closest('.ld-seek')?.getBoundingClientRect();
    if(seek)return p.seek((e.clientX-seek.left)/seek.width);
    if(a==='folders')return this.layer(false);
    if(a==='choose'){this.dismiss();this.select(!this.picking);return;}
    if(a==='more-close'||target.matches('.ld-more')){this.keepNotes(this.more?.detail);this.more=undefined;this.requestUpdate();return;}
    if(!a||a.startsWith('sel-'))return;
    if(a==='prev'||a==='next')return p.shift(a==='prev'?-1:1);
    if(a==='play')return p.toggle();
    const s=this.more||p.current();if(!s)return;
    const v=s.v,app=this.context;
    try{
      switch(a){
        case 'name':{
          this.naming=true;this.requestUpdate();await this.updateComplete;
          const input=this.renderRoot.querySelector<HTMLInputElement>('.ld-title');input?.focus();input?.select();return;
        }
        case 'reminique':p.hush();return app.openReminique({id:v.id,signal:this.signal});
        case 'lyrics':return this.align(s,true);
        case 'love':return this.love(v);
        case 'move':case 'delete':return this.fileAction(a,[s.detail||v]);
        case 'more':
          this.more=s;this.editing=false;p.hush();this.readDetail(s,true);this.requestUpdate();
          this.cols=await collections('audio',this.signal);this.requestUpdate();return;
        case 'note-edit':case 'note-cancel':this.editing=a==='note-edit';this.requestUpdate();return;
        case 'write':return app.openVoice?.({kind:'stt',source:{assetId:v.id,name:v.file},title:v.file});
      }
      const d=s.detail||await getTrack(v.id,this.signal),source={type:'gallery',id:v.id},m=d.metadata;
      if(this.signal.aborted||(this.more||p.current())!==s)return;
      if(a==='again'){
        if(s.kind==='music')return app.openMusic?.({settings:m?.music?.settings,sourceReference:source});
        return app.openVoice?.({settings:m?.voice?.settings,referenceSource:m?.voice?.referenceSource||m?.voice?.source||null,kind:'tts',title:v.title||m?.audio?.title||v.file,sourceReference:source});
      }
      if(a==='flow')return app.openWorkflow?.({name:d.name,workflow:m?.workflow||m?.promptGraph,format:m?.workflow?'comfy-ui':'comfy-api',source});
      if(a==='collect'&&!this.saving&&b?.dataset.id){
        this.saving=true;this.requestUpdate();
        try{await this.toggleCollection(d,b.dataset.id);}
        finally{this.saving=false;this.requestUpdate();}
      }
    }catch(err){this.fail(err);}
  }
  private actions(s:Bar){
    const m=s.detail?.metadata,here=s.v.availability!=='missing';
    const again=s.kind==='music'?this.context.openMusic&&m?.music?.settings:s.kind==='voice'&&this.context.openVoice&&m?.voice?.settings;
    const b=(name:string,label:string)=>html`<button type="button" data-ld=${name}>${label}</button>`;
    return html`${b('love',s.v.favorite?L('즐겨찾기 빼기','Remove favourite'):L('즐겨찾기','Favourite'))}
      ${again?b('again',L('이 설정으로 다시 만들기','Make again with these settings')):nothing}
      ${here&&this.context.openVoice?b('write',L('받아쓰기','Transcribe')):nothing}
      ${here&&s.timing?.ready&&['none','failed'].includes(s.timing.status)?b('lyrics',L('가사 시간 맞추기','Place the lyrics')):s.timing?.status==='aligning'?html`<span class="ld-working">${L('가사 시간을 맞추는 중…','Placing the lyrics…')}</span>`:nothing}
      ${here?html`<a href=${s.v.audioUrl||''} download=${s.v.file||''}>${L('내려받기','Download')}</a>${b('reminique',L('레미니크','Reminique'))}`:nothing}${b('more',L('자세히','Details'))}`;
  }
  render(){
    const s=this.player?.current(),order=this.order,types=KINDS.filter(k=>this.bars.some(b=>b.kind===k));
    const classes={'is-loading':this.loading,'is-more':!!this.more,'is-layer':this.covered,'is-choosing':this.picking};
    const total=this.list.length===this.count?String(this.count):this.list.length+' / '+this.count;
    return html`<div class="library-disc ${classMap(classes)}" @click=${this.action} @submit=${this.save}>
      <canvas class="ld-wave"></canvas>
      <header class="ld-top">${libraryTitle(L('라이브러리 · 음악·음성','Library · Music & voice'),L('무엇을 볼지 고르기','Choose what to show'),()=>this.layer(true),this.loading||this.error?'':total,'ld-where',this.filters.label)}<span class="ld-grow"></span>
        <nav class="ld-words ld-kinds">${types.length>1?(['all',...types] as const).map(k=>html`<button class=${this.kind===k?'is-on':''} @click=${()=>{this.dismiss();this.kind=k;this.arrange();}}>
          ${k==='all'?L('모두','All'):kindName(k)}<i>${k==='all'?this.bars.length:this.bars.filter(b=>b.kind===k).length}</i></button>`):nothing}</nav>
<nav class="ld-words"><button type="button" data-ld-order="recent" @click=${()=>{this.dismiss();this.order='recent';this.arrange();}} class="${order === 'recent' ? 'is-on' : ''}">${L('최근순', 'Newest')}</button><button type="button" data-ld-order="length" @click=${()=>{this.dismiss();this.order='length';this.arrange();}} class="${order === 'length' ? 'is-on' : ''}">${L('길이순', 'By length')}</button></nav>
        <nav class="ld-words"><button type="button" data-ld="choose" class=${this.picking?"is-on":""}>${L('고르기', 'Choose')}</button><button type="button" data-ld="folders">${L('폴더', 'Folders')}</button></nav>
        <input class="ld-find" @input=${this.input} type="search" autocomplete="off" spellcheck="false" placeholder="${L('이름, 분위기, 가사로 찾기', 'Find by name, mood or lyrics')}"></header>
      <div class="ld-tag"><b></b><span></span></div>
      <div class="ld-now"><div class="ld-eye" style=${s?'color:rgb('+s.base.join(',')+')':''}>${s?EYE[s.kind]+' · '+(s.li+1)+' / '+this.list.length:''}</div>
      <h2>${this.naming&&s?html`<input class="ld-title" maxlength="160" aria-label=${L('제목','Title')} .value=${s.v.title||(junk.test(s.label)?'':s.label)} @keydown=${(e:KeyboardEvent)=>this.rename(e,s)} @blur=${()=>{this.naming=false;this.requestUpdate();}}>`:s?.label}</h2>
      <div class="ld-meta">${s?html`${[s.v.audioCreation?.model,clock(s.duration),new Date(s.v.modified||0).toLocaleDateString(getLocale()==='ko'?'ko-KR':'en',{month:'long',day:'numeric'})].filter(Boolean).join(' · ')}<button data-ld="name">${s.v.title?L('이름 바꾸기','Rename'):L('이름 붙이기','Give it a name')}</button>`:nothing}</div>
      <div class="ld-line"></div>
        <div class="ld-ctl"><button type="button" data-ld="prev" aria-label="${L('이전', 'Previous')}">‹</button><button type="button" class="ld-play" data-ld="play" aria-label="${L('듣기', 'Play')}">▶</button><button type="button" data-ld="next" aria-label="${L('다음', 'Next')}">›</button></div>
        <div class="ld-run"><div class="ld-seek" title="${L('눌러서 그 자리부터 듣기', 'Press to hear from there')}"><i></i></div><span class="ld-time"></span></div></div>
      <footer class="ld-foot"><span class="ld-hint"></span><span class="ld-sel">${this.selection()}</span><span class="ld-grow"></span><span class="ld-acts">${s?this.actions(s):nothing}</span></footer>
      <div class="ld-more">${this.more?audioDetail(this.more,this.cols,this.editing,this.saving||this.noteBusy,!!this.context.openWorkflow):nothing}</div>
      <div class="ld-layers">${this.folders.view()}${this.filters.view()}</div>${this.fileWindows()}
    </div>`;
  }
}
customElements.define('awiw-library-music',SoundLibrary);
