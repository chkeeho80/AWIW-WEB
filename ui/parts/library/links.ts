import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {relatedModelTarget} from '../../../shared/related-model.js';
import {editModelLink,modelPreview,modelRecord,pictureRecord,type ModelSummary,type ImageDetail,type Relation,type LinkEdit} from '../../data/library-media.ts';
import {ModelSearch} from './model-search.ts';

type Options={
  preview:(url:unknown)=>string; open?:(id:string)=>void;
  update:()=>void; notify:(message:string,error?:boolean)=>void;
};
const order=(kind='')=>/lora|lycoris|locon/i.test(kind)?1:!kind||/checkpoint|diffusion|unet|model/i.test(kind)?0:2;
const pending=(r:Relation)=>['queued','searching'].includes(r.filenameLookup?.status||'');
const unlinked=(r:Relation)=>!r.userLink&&!r.remote&&!relatedModelTarget(r).local;
const checkable=(r:Relation)=>unlinked(r)&&(r.candidates?.some(c=>c.offer)||r.filenameLookup?.status==='matched'&&!!r.filenameLookup.proposal);
const short=(name:string)=>name.replace(/[^A-Za-z0-9가-힣]/g,'').slice(0,2).toUpperCase()||'?';

export class Links {
  private life=new AbortController();
  private record:ImageDetail;
  private options:Options;
  private local=new Map<string,ModelSummary>();
  private downloading=new Set<string>();
  private checking=false;
  private timer=0;
  private pass=0;
  private writing=false;
  private search?:ModelSearch;

  constructor(record:ImageDetail,options:Options){
    this.record=record;this.options=options;
  }
  replace(record:ImageDetail){
    this.stop();this.search?.stop();this.search=undefined;
    this.record=record;
    if(this.checking)void this.scan();
  }
  get inDialog(){return !!this.search;}
  private get rows(){return (this.record.relations||[]).filter(r=>r.reference?.name);}
  private get active(){return !this.life.signal.aborted;}
  private stop(){this.pass++;clearTimeout(this.timer);}
  dispose(){this.stop();this.life.abort();this.search?.stop();}

  private async cover(id:string){
    if(this.downloading.has(id))return;
    this.downloading.add(id);
    try{
      const data=await modelRecord(id,this.life.signal);
      if(this.active){this.local.set(id,data);this.options.update();}
    }catch{ /* Keep the reference name when the model is unavailable. */ }
  }

  // The scan can live longer than a visit. Only read a job that is already running.
  private async scan(){
    const d=this.record,stamp=d.modelLinksRevision,epoch=this.pass;
    const start=this.rows.some(r=>r.filenameLookup?.status==='idle');
    if(!this.checking||(!start&&!this.rows.some(pending)))return;
    const current=()=>this.active&&this.pass===epoch&&this.record.modelLinksRevision===stamp;
    try{
      const result=start?await editModelLink(d,{action:'lookup'}):await pictureRecord(d.id);
      if(!current()||result.modelLinksRevision!==stamp)return;
      this.record.relations=result.relations;
      this.record.summary=result.summary;
      this.options.update();
      if(this.rows.some(pending))this.timer=window.setTimeout(()=>this.scan(),1500);
    }catch(e){if(current())this.options.notify((e as Error).message,true);}
  }

  private async write(edit:LinkEdit){
    if(this.writing||!this.active)return;
    this.stop();this.writing=true;this.options.update();
    try{
      const result=await editModelLink(this.record,edit);
      if(!this.active)return;
      this.record.relations=result.relations;
      this.record.modelLinksRevision=result.modelLinksRevision;
      this.record.summary=result.summary;
      if(edit.action==='answer')this.options.notify(edit.choice==='confirmed'
        ?L('이 모델로 연결했어요 · 같은 파일을 쓴 다른 그림에도 적용돼요','Linked · this also holds for other pictures made with the same file')
        :edit.choice==='refused'?L('연결하지 않았어요 · 같은 파일을 쓴 다른 그림에도 묻지 않아요','Not linked · other pictures made with the same file will not ask either')
          :L('답을 지웠어요','Answer cleared'));
      if(edit.action==='link')this.options.notify(L('모델을 연결했어요','Model linked'));
      if(edit.action==='unlink')this.options.notify(L('연결을 해제했어요','Link removed'));
      if(this.checking)void this.scan();
    }finally{this.writing=false;if(this.active)this.options.update();}
  }

  private change(edit:LinkEdit){
    this.write(edit).catch(e=>{if(this.active)this.options.notify((e as Error).message,true);});
  }
  private find(r:Relation){
    const key=r.referenceKey,stamp=this.record.modelLinksRevision;
    if(!r.canLink||!key||!stamp||this.writing)return;
    this.stop();
    const close=()=>{
      if(this.search!==current)return;
      current.stop();this.search=undefined;
      if(this.active)this.options.update();
    };
    const current:ModelSearch=new ModelSearch({...this.options,key,name:r.reference.name,close,submit:async edit=>{
      if(!this.active||this.search!==current||stamp!==this.record.modelLinksRevision)throw new Error(L('모델 연결이 바뀌었어요','The model link changed'));
      await this.write(edit);
    }});
    this.search=current;
    this.options.update();
  }

  private question(r:Relation,kind:string,file:string){
    const candidate=r.candidates?.find(c=>c.offer);
    const offer=candidate?undefined:r.filenameLookup?.proposal;
    const model=candidate?this.local.get(candidate.id):undefined;
    if(candidate)void this.cover(candidate.id);
    const summary=model?.metadataSummary,version=model?.civitai?.version,creator=offer?.creator;
    const title=summary?.title||model?.displayName||candidate?.name||offer?.name;
    const more=offer?[offer.version,offer.baseModel,typeof creator==='string'?creator:creator?.username]:[version?.name,summary?.baseModel||model?.base,summary?.creator];
    const mid=offer?.modelId||version?.modelId,vid=offer?.versionId||version?.id;
    const page=mid&&vid?'https://civitai.com/models/'+encodeURIComponent(mid)+'?modelVersionId='+encodeURIComponent(vid):'';
    const cover=candidate&&model?.hasPreview?modelPreview(candidate.id,model.previewRevision):this.options.preview(offer?.previewUrl||model?.remotePreview);
    const open=()=>this.options.open?.(candidate?.id||'civitai:'+vid);
    const reply=(choice:'confirmed'|'refused')=>this.change({action:'answer',referenceKey:r.referenceKey!,choice,...(candidate?{modelId:candidate.id}:{})});
    return html`<div class="lt-ask">
      <button type="button" class="lt-ask-cover" title=${L('모델 화면에서 열어 봐요','Open on the model screen')} @click=${open}>
        ${cover?html`<img src=${cover} alt="" loading="lazy">`:nothing}</button>
      <div class="lt-ask-say"><small>${kind} · ${L('그림에 적힌 이름','the picture wrote')} <q>${file}</q></small>
        <b>${title}</b><span>${more.filter(Boolean).join(' · ')}</span><em>${candidate?L('내 라이브러리에 있는 파일 · 이름만 같아요','A file in my library · only the name is the same'):L('Civitai에서 찾은 파일 · 이름만 같아요','A file found on Civitai · only the name is the same')}</em>
        <p>${r.referenceKey?html`<button class="is-yes" data-lt-match="confirmed" ?disabled=${this.writing} @click=${()=>reply('confirmed')}>${L('맞아요','Yes, it is')}</button>
          <button data-lt-match="refused" ?disabled=${this.writing} @click=${()=>reply('refused')}>${L('아니에요','No')}</button>`:nothing}
          <button class="lt-ask-go" @click=${open}>${L('모델 화면','Model screen')}</button>
          ${page?html`<a class="lt-ask-go" target="_blank" rel="noopener noreferrer" href=${page}>${L('Civitai에서 보기','See on Civitai')} ↗</a>`:nothing}
          ${candidate?nothing:this.revisit(r)}
        </p>
      </div></div>`;
  }

  private revisit(r:Relation){
    const refused=r.localAnswers?.find(a=>a.choice==='refused');
    if(!refused||!this.checking||!r.referenceKey)return nothing;
    return html`<button class="lt-ask-go" data-lt-match="clear" @click=${()=>this.change({action:'answer',choice:'clear',referenceKey:r.referenceKey!,modelId:refused.modelId})}>
      ${L('아니라고 한 내 파일 다시 보기','See my file I said no to again')}</button>`;
  }

  private row(r:Relation){
    const kind=r.reference.kind||'',rank=order(kind),link=relatedModelTarget(r);
    const type=rank===0?L('모델','Model'):rank===1?'LoRA':/^vae$/i.test(kind)?'VAE':/^(text_encoder|clip)$/i.test(kind)?L('글 읽는 모델','Text encoder'):kind;
    const file=(r.reference.name.split(/[\\/]/).pop()||'').replace(/\.(safetensors|ckpt|pt|gguf)$/i,'');
    if(this.checking&&checkable(r))return this.question(r,type,file);
    const id=link.local?.id,key=r.referenceKey,can=r.canLink&&key&&this.record.modelLinksRevision;
    if(id)void this.cover(id);
    const info=this.local.get(id),seen=r.filenameLookup;
    const byName=!r.userLink&&String(link.local?.basis||'').startsWith('filename · confirmed');
    const title=info?.metadataSummary?.title||info?.displayName||r.remote?.name||link.local?.name||file;
    const cover=info?.hasPreview?modelPreview(id,info.previewRevision):this.options.preview(info?.remotePreview||r.remote?.previewUrl);
    const statuses:Record<string,string>={
      queued:L('Civitai에서 이름으로 찾는 중…','Looking it up on Civitai by name…'),
      searching:L('Civitai에서 이름으로 찾는 중…','Looking it up on Civitai by name…'),
      'not-found':L('이름이 같은 파일을 찾지 못함','No file of that name found'),
      ambiguous:L('이름이 같은 파일이 여럿 · 찾기로 골라요','Several files of that name · choose with Find'),
      incomplete:L('다 찾지 못함 · 찾기로 골라요','Search incomplete · choose with Find'),
      error:L('지금은 이름으로 찾을 수 없음','Lookup unavailable right now'),
      refused:L('Civitai의 같은 이름 파일은 아니라고 함','You said the Civitai file of this name is not it')
    };
    const where=unlinked(r)?this.checking&&!r.candidates?.some(c=>c.offer)?statuses[seen?.status||'']:''
      :byName?L('내 라이브러리 · 이름으로 확인함','In my library · confirmed by name')
      :r.userLink?L('직접 연결 · ','Linked by you · ')+(id?L('내 라이브러리','in my library'):'Civitai')
      :id?L('내 라이브러리','In my library'):r.remote?.basis==='filename'?L('Civitai · 파일 이름이 같음 · 맞다고 확인함','Civitai · same file name · you confirmed it'):'Civitai';
    const body=html`<div class="lt-disc">${short(title)}${cover?html`<img src=${cover} alt="" loading="lazy" @error=${(e:Event)=>{(e.target as HTMLElement).hidden=true;}}>`:nothing}</div>
      <div><b title=${title}>${title}</b><span>${type}${where?' · '+where:''}</span></div>`;
    const target=link.target;
    const row=target&&this.options.open?html`<button class="lt-model is-link" @click=${()=>this.options.open?.(target)}>${body}</button>`:
      can?html`<button class="lt-model is-link is-find" title=${L('Civitai에서 찾아 연결하기','Find it on Civitai and link it')} @click=${()=>this.find(r)}>${body}<i>${L('찾기','Find')}</i></button>`:
        html`<div class="lt-model">${body}</div>`;
    const clear=byName||can&&!r.userLink&&!id&&(seen?.status==='refused'||r.remote?.basis==='filename'&&seen?.confirmed);
    const review=link.state==='review'&&this.options.open&&!r.candidates?.some(c=>c.offer);
    const another=can&&(r.userLink||target&&!id);
    const revisit=unlinked(r)?this.revisit(r):nothing;
    if(!clear&&!review&&!another&&revisit===nothing)return row;
    return html`<div class="lt-model-box">${row}<p>
      ${clear&&key?html`<button @click=${()=>this.change({action:'answer',choice:'clear',referenceKey:key,...(byName?{modelId:id}:{})})}>
        ${seen?.status==='refused'?L('다시 묻기','Ask again'):L('확인 취소','Take back')}</button>`:nothing}
      ${revisit}
      ${review?link.candidates.slice(0,4).map(c=>html`<button @click=${()=>this.options.open?.(c.id)}>${c.name}</button>`):nothing}
      ${another?html`<button @click=${()=>this.find(r)}>${r.userLink?L('연결 바꾸기','Change link'):L('다른 모델로 연결','Link another')}</button>`:nothing}
      ${can&&r.userLink?html`<button @click=${()=>this.change({action:'unlink',referenceKey:key!})}>${L('연결 해제','Unlink')}</button>`:nothing}
    </p></div>`;
  }

  view(name:string,recorded:boolean){
    const rows=this.rows,groups=[L('모델','Model'),'LoRA',L('그 밖','Other')];
    const count=groups.flatMap((kind,i)=>{
      const n=rows.filter(r=>order(r.reference.kind)===i).length;
      return n?[kind+' '+n]:[];
    });
    const again=(this.record.generationReferences||this.record.metadata?.references||[]).some(r=>r.air||r.url||r.versionId||r.modelId||r.hash||r.hashes?.length);
    const rank=(r:Relation)=>(this.checking&&checkable(r)?0:3)+order(r.reference.kind);
    const toggle=()=>{this.stop();this.checking=!this.checking;if(this.checking)void this.scan();this.options.update();};
    return html`<section style="--d:.1s">
      <h2><em>${L('만든 재료','Made with')}</em>${count.length?' · '+count.join(' · '):''}
        ${rows.some(unlinked)?html`<button data-lt-check class=${this.checking?'is-on':''} @click=${toggle}
          title=${L('이 그림의 연결 안 된 모델에 대해, 이름이 같은 파일을 내 라이브러리와 Civitai에서 찾아 보여 줘요. 맞는지는 직접 보고 정해요','Check same-name files in my library and on Civitai. You decide.')}>${this.checking?L('확인 접기','Close the check'):L('이름 같은 파일 확인','Check same-name files')}</button>`:nothing}
        ${again?html`<button ?disabled=${this.writing} @click=${()=>this.change({action:'resolve'})}>${this.writing?L('확인하는 중…','Checking…'):L('다시 확인','Check again')}</button>`:nothing}
      </h2>
      <div class="lt-models">${rows.length?rows.sort((a,b)=>rank(a)-rank(b)).map(r=>this.row(r)):html`<div class="lt-model">
        <div class="lt-disc">${short(name)}</div><div><b>${name}</b><span>${recorded?'':L('이 그림에는 만든 기록이 없어요','This picture has no generation record')}</span></div></div>`}</div>
      ${this.search?.view()}
    </section>`;
  }
}
