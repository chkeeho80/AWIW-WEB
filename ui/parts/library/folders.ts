import {html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {koEn as L} from '../../../shared/i18n.js';
import {readSources,changeSource,registerFolder,type FolderTask,type Issue,type Missing,type Source,type Scan} from '../../data/library-folders.ts';
import {Records} from './records.ts';
import {countText as number} from './title.ts';

const WHY:Record<string,[string,string]> = { 'metadata-unsupported': ['만든 정보를 읽을 수 없는 형식', 'no readable details in this format'], 'thumbnail-input-limit': ['파일이 너무 커서 미리보기를 못 만듦', 'too large for a preview'], 'thumbnail-pixel-limit': ['그림이 너무 커서 미리보기를 못 만듦', 'too many pixels for a preview'], 'thumbnail-output-limit': ['미리보기가 너무 커서 저장하지 않음', 'preview too large to keep'], 'file-unavailable': ['파일이나 폴더를 찾을 수 없음', 'file or folder not found'], 'file-changed': ['읽는 중에 파일이 바뀜 · 다시 읽으면 돼요', 'changed while reading · read again'], 'permission-denied': ['파일을 읽을 권한이 없음', 'no permission to read'] };
const stage:Record<string,[string,string]>={
  metadata:['만든 정보를 읽지 못함','details could not be read'],
  thumbnails:['미리보기를 만들지 못함','preview could not be made'],
  search:['찾기에 올리지 못함','could not be added to finding']
};
function reason(item:Issue){
  const words=WHY[item.reasonCode]||stage[item.stage];
  return words?L(...words):L('까닭을 알 수 없음','reason unknown');
}
function state(s:Source,p?:Scan|null){
  if(s.paused||p?.status==='paused')return {kind:'paused',text:L('읽기를 멈춰 뒀어요','Reading is paused')};
  if(p?.status==='running'){
    const t=p.thumbnails,searching=p.phase==='discovering',reading=p.total&&p.indexed<p.total;
    const part=searching?L('파일 찾는 중 · '+number(p.discovered)+'개','Finding files · '+number(p.discovered)):
      reading?L('읽는 중 · ','Reading · ')+number(p.indexed)+' / '+number(p.total!):L('미리보기와 찾기를 준비하는 중','Preparing previews and finding');
    const ratio=searching?0:reading?p.indexed/p.total!:t?.total?(t.completed+t.failed+t.skipped)/t.total:0;
    return {kind:'running',text:part,progress:Math.min(100,Math.max(0,ratio*100))};
  }
  if(s.error||p?.status==='error')return {kind:'error',text:s.error||p?.error||L('읽지 못했어요','Could not be read')};
  if(s.watchError)return {kind:'error',text:L('새 파일을 지켜보지 못하고 있어요 · ','Not watching for new files · ')+s.watchError};
  if(!s.watchEnabled)return {kind:'quiet',text:L('새 파일을 지켜보지 않음 · 직접 다시 읽어야 해요','Not watching for new files · read again by hand')};
  return {kind:'ok',text:L('새 파일이 생기면 알아서 올라와요','New files come up on their own')};
}

export type FolderContext={
  chooseFolder:(options:{title:string;signal:AbortSignal})=>Promise<string|{path?:string}|null|undefined>;
  sourceProgress:(source:Source)=>Scan|null;
  toast?:(message:string,options?:{kind:'success'|'error'})=>void;
};
const words={
  video: { ok: ['새 영상이 생기면 알아서 올라와요', 'New videos come up on their own'], one: 'video', many: 'videos', other: ['그림·소리', 'pictures or sounds'], also: ['이미지·음악', 'Images and Music'], gone: ['파일이 없어진 영상', 'videos whose files are gone'], none: ['아직 등록한 폴더가 없어요. 영상이 든 폴더를 추가하면 필름에 올라와요.', 'No folders yet. Add a folder of videos and they come up on the film.'], choose: ['영상이 든 폴더 고르기', 'Choose a folder of videos'], reading: ['폴더를 등록했어요 · 영상을 읽는 중이에요', 'Folder registered · reading its videos'], where: ['라이브러리 · 영상', 'Library · Videos'], head: ['영상을 읽어 오는 폴더', 'Folders your videos come from'], lead: ['여기 등록한 폴더의 영상이 필름에 올라와요. 이미지·음악과 같은 폴더 목록을 함께 써요.', 'Videos in these folders come up on the film. Images and Music use the same list of folders.'] },
  audio: { ok: ['새 소리가 생기면 알아서 올라와요', 'New sounds come up on their own'], one: 'sound', many: 'sounds', other: ['그림·영상', 'pictures or videos'], also: ['이미지·영상', 'Images and Videos'], gone: ['파일이 없어진 소리', 'sounds whose files are gone'], none: ['아직 등록한 폴더가 없어요. 음악이나 음성이 든 폴더를 추가하면 물결에 올라와요.', 'No folders yet. Add a folder of music or voices and they come up on the wave.'], choose: ['소리가 든 폴더 고르기', 'Choose a folder of sounds'], reading: ['폴더를 등록했어요 · 소리를 읽는 중이에요', 'Folder registered · reading its sounds'], where: ['라이브러리 · 음악·음성', 'Library · Music & voice'], head: ['소리를 읽어 오는 폴더', 'Folders your sounds come from'], lead: ['여기 등록한 폴더의 음악과 음성이 물결에 올라와요. 이미지·영상과 같은 폴더 목록을 함께 써요.', 'Music and voices in these folders come up on the wave. Images and Videos use the same list of folders.'] }
} as const;
export class Folders {
  private media:'image'|'audio'|'video';
  shown=false;
  private timer=0;
  private reading?:AbortController;
  private life:AbortSignal;
  private app:FolderContext;
  private update:()=>void;
  private changed:()=>void;
  private sources?:Source[];
  private total=new Map<string,number>();
  private failures=new Map<string,Issue[]>();
  private missing:Missing[]=[];
  private count=0;
  private records?:Records;
  private marked?:string;
  private stale=false;
  private issuesAt=0;
  private missingAt=0;
  private message='';
  private expanded='';
  private ask='';
  private adding=false;
  private busy=new Set<string>();

  constructor(app:FolderContext,signal:AbortSignal,update:()=>void,changed:()=>void,media:'image'|'audio'|'video'='image'){
    this.media=media;
    this.app=app;this.life=signal;this.update=update;this.changed=changed;
    signal.addEventListener('abort',()=>{clearTimeout(this.timer);this.reading?.abort();},{once:true});
  }

  toggle(){
    if(this.shown){this.close();return;}
    this.shown=true;
    this.update();void this.read();
  }
  close=()=>{
    if(!this.shown||this.records)return;
    this.shown=false;this.ask='';this.update();
  };

  private status(s:Source){
    return state(s,this.app.sourceProgress(s.sharedProgress?{...s,progress:s.sharedProgress}:s));
  }
  private async read():Promise<void>{
    if(this.life.aborted)return;
    clearTimeout(this.timer);
    this.reading?.abort();
    const {signal}=this.reading=new AbortController();
    const wasRunning=this.sources?.some(s=>this.status(s).kind==='running');
    const now=Date.now();
    try{
      const {group,total,missing,failed}=await readSources(this.media,signal,now-this.missingAt>=15000,now-this.issuesAt>=15000);
      if(signal.aborted)return;
      if(missing){this.missingAt=now;this.missing=missing.items||[];this.count=missing.total??this.missing.length;}
      if(failed){
        this.issuesAt=now;this.failures.clear();
        for(const i of failed){
          if(!this.failures.has(i.sourceId))this.failures.set(i.sourceId,[]);
          this.failures.get(i.sourceId)!.push(i);
        }
      }
      if(total)this.total=new Map(total.map(s=>[s.id,s.count]));
      this.sources=group.sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
      this.message='';
      const mark=group.map(s=>s.id+':'+s.count).join('|');
      if(this.marked!==undefined&&this.marked!==mark)this.stale=true;
      this.marked=mark;
    }catch(e){if(signal.aborted)return;this.message=(e as Error).message;}
    const running=this.sources?.some(s=>this.status(s).kind==='running');
    if(this.stale&&!running&&!this.message){
      // The image and all-media counts can straddle the end of a scan.
      // Confirm both from the settled sources before replacing the table.
      if(wasRunning)return this.read();
      this.stale=false;
      this.changed();
    }
    if(this.shown||running||this.stale)this.timer=window.setTimeout(()=>this.read(),running?1000:5000);
    if(this.shown)this.update();
  }

  private async add(){
    if(this.adding)return;
    this.adding=true;this.update();
    try{
      const answer=await this.app.chooseFolder({title:this.media!=='image'?L(...words[this.media].choose):L('그림이 든 폴더 고르기','Choose a folder of pictures'),signal:this.life});
      const path=typeof answer==='string'?answer:answer?.path;
      if(!path||this.life.aborted)return;
      const started=await registerFolder(path);
      if(this.life.aborted)return;
      this.app.toast?.(started?this.media!=='image'?L(...words[this.media].reading):L('폴더를 등록했어요 · 그림을 읽는 중이에요','Folder registered · reading its pictures'):L('등록했지만 읽기를 시작하지 못했어요 · 다시 읽기를 눌러 주세요','Registered, but reading did not start · press Read again'),{kind:'success'});
      this.stale=true;
    }catch(e){if(!this.life.aborted)this.app.toast?.((e as Error).message,{kind:'error'});}
    finally{this.adding=false;void this.read();}
  }
  private async change(s:Source,action:FolderTask|'remove'|'remove-no'){
    if(action==='remove'||action==='remove-no'){this.ask=action==='remove'?s.id:'';this.update();return;}
    if(this.busy.has(s.id)||action==='remove-yes'&&this.ask!==s.id)return;
    this.busy.add(s.id);this.update();
    try{
      await changeSource(s,action);
      if(this.life.aborted)return;
      if(action==='remove-yes'){this.ask='';this.stale=true;}
      if(action==='scan'||action==='resume')this.issuesAt=0;
    }catch(e){if(!this.life.aborted)this.app.toast?.((e as Error).message,{kind:'error'});}
    finally{this.busy.delete(s.id);void this.read();}
  }

  private showRecords(){
    this.records=new Records(this.missing,this.life,this.update,(ids,close)=>{
      if(close)this.records=undefined;
      if(ids.size){this.missingAt=0;this.missing=this.missing.filter(i=>!ids.has(i.id));void this.read();this.changed();}
      this.update();
    });
    this.update();
  }
  private row(s:Source){
    const open=this.expanded===s.id,error=this.failures.get(s.id),other=Math.max(0,(this.total.get(s.id)||0)-s.count);
    const {kind,text,progress}=this.status(s);
    const tool=(task:FolderTask|'remove'|'remove-no',label:string)=>html`<button type="button"
      class=${task.startsWith('remove')&&task!=='remove-no'?'is-risky':''} ?disabled=${this.busy.has(s.id)} data-lt-shed-do=${task}
      @click=${()=>this.change(s,task)}>${label}</button>`;
    const actions=html`${kind==='running'?tool('pause',L('멈추기','Pause')):kind==='paused'?tool('resume',L('이어서 읽기','Resume')):tool('scan',L('다시 읽기','Read again'))}
        ${tool('watch',s.watchEnabled?L('지켜보기 끄기','Stop watching'):L('지켜보기 켜기','Watch for new files'))}
        ${this.media!=='image'&&error?.length?html`<button type="button" @click=${()=>{this.expanded=open?'':s.id;this.update();}}>${L('다 읽지 못한 파일 '+number(error.length)+'개',number(error.length)+' not fully read')}</button>`:nothing}
        ${kind==='running'?nothing:tool('remove',L('등록 풀기…','Unregister…'))}`;
    if(this.media!=='image'){
      const w=words[this.media];
      return html`<article class=${'lr-fo-row is-'+kind}>
        <div class="lr-fo-name"><b>${s.name}</b><em>${s.count||!other?L(number(s.count)+'개',number(s.count)+' '+(s.count===1?w.one:w.many)):L(w.other[0]+' '+number(other)+'개',number(other)+' '+w.other[1])}</em><i>${kind==='ok'?L(...w.ok):text}</i></div>
        <small>${s.path}</small>
        ${progress!==undefined?html`<u><s style=${'width:'+progress.toFixed(1)+'%'}></s></u>`:nothing}
        <div class="lr-fo-tools">${this.ask===s.id?html`<p>${L('등록을 풀까요? '+w.also[0]+'에서도 이 폴더가 함께 빠져요. 원본 파일은 그대로 있어요.','Unregister this folder? It leaves '+w.also[1]+' too. The files stay where they are.')}</p>
        ${tool('remove-yes',L('등록 풀기','Unregister'))}${tool('remove-no',L('그만두기','Keep'))}`:actions}</div>
        ${open&&error?.length?html`<ul class="lr-fo-skip">${error.slice(0,40).map(i=>html`<li><b>${i.file}</b><span>${reason(i)}</span></li>`)}</ul>`:nothing}
      </article>`;
    }
    return html`<article class=${'lt-src is-'+kind+(open?' is-open':'')}>
      <button type="button" class="lt-src-head" aria-expanded=${open} @click=${()=>{this.expanded=open?'':s.id;this.ask='';this.update();}}>
        <span><b>${s.name}</b><em>${s.count||!other?number(s.count)+L('장',''):L('영상·소리 '+number(other)+'개',number(other)+' video or sound')}</em></span>
        <small title=${s.path}>${s.path}</small><i>${text}</i>
        ${progress!==undefined?html`<u><s style=${'width:'+progress.toFixed(1)+'%'}></s></u>`:nothing}
      </button>
      ${error?.length?html`<details class="lt-src-skip"><summary>${L(number(error.length)+'개 파일은 다 읽지 못했어요',number(error.length)+' files were not fully read')}</summary>
        <ul>${error.slice(0,40).map(i=>html`<li><b>${i.file}</b><span>${reason(i)}</span></li>`)}</ul></details>`:nothing}
      <div class="lt-src-tools" ?inert=${!open}>${this.ask===s.id?html`<p>${L('등록을 풀까요? 책상에서만 사라지고 원본 파일은 그대로 있어요.','Unregister this folder? It only leaves the table; the files stay where they are.')}</p>
        ${tool('remove-yes',L('등록 풀기','Unregister'))}${tool('remove-no',L('그만두기','Keep'))}`:html`
        ${actions}`}</div>
    </article>`;
  }
  view(){
    if(this.media!=='image'){
      const w=words[this.media];
      return html`<div class=${'lr-folders'+(this.shown?' is-on':'')} ?inert=${!this.shown} @click=${(e:Event)=>{if(e.target===e.currentTarget)this.close();}}>
        <div class="lr-fo-in"><header><small>${L(...w.where)}</small><h2>${L(...w.head)}</h2><p>${L(...w.lead)}</p></header>
        <div class="lr-fo-list">${this.sources?.length?repeat(this.sources,s=>s.id,s=>this.row(s)):
          html`<p class="lr-fo-note">${this.message||(this.sources?L(...w.none):L('폴더를 읽는 중…','Reading folders…'))}</p>`}</div>
        <p class="lr-fo-gone" ?hidden=${!this.missing.length}><span>${L(w.gone[0]+' '+number(this.count)+'개의 기록이 남아 있어요. 파일이 돌아오면 다시 이어지고, 돌아오지 않을 거라면 기록을 지워도 돼요.','Records remain for '+number(this.count)+' '+w.gone[1]+'. If a file returns it is picked up again; if it will not, the records can be removed.')}</span>
          <button type="button" @click=${()=>this.showRecords()}>${L('기록 지우기…','Remove records…')}</button></p>
        <footer><button type="button" class="lr-fo-add" ?disabled=${this.adding} @click=${()=>this.add()}>+ ${L('폴더 추가','Add a folder')}</button></footer></div>
        <button type="button" class="lr-big-close" @click=${this.close} aria-label=${L('닫기','Close')}>✕</button>
      </div>${this.records?.view()}`;
    }
    return html`<aside class="lt-shed" aria-label=${L('폴더 관리','Folders')} ?inert=${!this.shown}>
      <header><div><h2>${L('그림이 든 폴더','Folders of pictures')}</h2>
      <p>${L('등록한 폴더의 그림이 책상에 올라와요. 원본 파일은 건드리지 않아요.','Pictures in these folders come up on the table. The files themselves are never touched.')}</p></div>
      <button type="button" @click=${this.close} aria-label=${L('닫기','Close')}>×</button></header>
      <button type="button" class="lt-shed-add" ?disabled=${this.adding} @click=${()=>this.add()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>${L('폴더 추가','Add a folder')}</button>
      <div class="lt-shed-list">
        ${this.message?html`<p class="lt-shed-note" role="alert">${this.message}</p>`:nothing}
        ${this.sources?.length?repeat(this.sources,s=>s.id,s=>this.row(s)):this.message?nothing:
          html`<p class="lt-shed-note">${this.sources?L('아직 등록한 폴더가 없어요. 그림이 든 폴더를 추가하면 책상에 올라와요.','No folders yet. Add a folder of pictures and they come up on the table.'):L('폴더를 읽는 중…','Reading folders…')}</p>`}
      </div>
      <p class="lt-shed-gone" ?hidden=${!this.missing.length}><span>${L(`파일이 없어진 그림 ${number(this.count)}장의 기록이 남아 있어요. 파일이 돌아오면 태그·메모가 다시 붙지만, 돌아오지 않을 거라면 지워도 돼요.`,`Records remain for ${number(this.count)} pictures whose files are gone. If a file returns its tags and notes come back; if it will not, the records can be removed.`)}</span>
        <button type="button" @click=${()=>this.showRecords()}>${L('기록 지우기…','Remove records…')}</button></p></aside>
      ${this.records?.view()}`;
  }
}
