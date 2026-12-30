import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {destinations,distinct,reviewFiles,applyFiles,deleteRecords,type Item,type Review,type Outcome,type Destination,type Action,type Use} from '../../data/library-files.ts';
import {thumbnail} from '../../data/library-media.ts';
import {createRef,ref} from 'lit/directives/ref.js';
import {motionReduced} from '../base.ts';
import {show} from './modal.ts';

const place=(use:Use)=>{
  const name=use.name||L('이름 없음','Untitled');
  return use.kind==='canvas'?L(`캔버스 ‘${name}’`,`canvas ‘${name}’`):use.kind==='post'?L(`스튜디오 초안 ‘${name}’`,`Studio draft ‘${name}’`):
    use.kind==='character'?L(`캐릭터 ‘${name}’`,`character ‘${name}’`):use.kind==='video'?L(`영상 작품 ‘${name}’`,`video work ‘${name}’`):L(`음악 작품 ‘${name}’`,`music work ‘${name}’`);
};
const places=(uses:Use[])=>{
  const all=[...new Map(uses.map(use=>[use.kind+use.id,use])).values()],rest=all.length-4;
  return all.slice(0,4).map(place).join(', ')+(rest>0?L(` 외 ${rest}곳`,` and ${rest} more`):'');
};
/** What the delete window says before a file that is in use goes: nothing when nobody uses it. */
function inUse({uses=[],usesComplete=true}:Review,chosen:number){
  const files=new Set(uses.map(use=>use.assetId)).size;
  return [...files?[chosen===1?L(`${places(uses)}에서 쓰고 있어요. 지우면 거기서도 사라져요.`,`Used in ${places(uses)}. It will be gone there too.`):
      L(`${files}개는 ${places(uses)}에서 쓰고 있어요. 지우면 거기서도 사라져요.`,`${files} of these are used in ${places(uses)}. They will be gone there too.`)]:[],
    ...usesComplete?[]:[L('쓰는 곳을 다 확인하지는 못했어요.','Not every place that may use it could be checked.')]];
}

type Location=Awaited<ReturnType<typeof destinations>>;
type Session={
  items:Item[]; move:boolean; place:Destination; sources:Location['sources']; folders:Location['folders'];
  leaving?:boolean;busy:boolean;error:string;records:boolean;sure:boolean;review?:Review;result?:Outcome;mode?:Action;
};

const told=(outcome:Outcome)=>!!(outcome.items||outcome.results)?.some(item=>item.error);
export class FileActions {
  private state?:Session;
  private timer=0;
  private toast:(message:string)=>void;
  private readonly cancel=createRef<HTMLButtonElement>();
  private signal:AbortSignal;
  private update:()=>void;
  private applied:(ids:string[],removed:boolean)=>void;
  constructor(signal:AbortSignal,update:()=>void,applied:(ids:string[],removed:boolean)=>void,toast:(message:string)=>void){
    this.toast=toast;
    this.update=update;this.signal=signal;this.applied=applied;
    signal.addEventListener('abort',()=>{clearTimeout(this.timer);this.state=undefined;},{once:true});
  }

  open(move:boolean,values:Item[]){
    const items=distinct(values);
    if(!items.length||this.state||this.signal.aborted)return;
    this.state={items,move,place:{sourceId:'',relativePath:''},sources:[],folders:[],busy:false,
      records:deleteRecords(),sure:false,error:''};
    if(move)void this.browse('');else this.update();
  }

  private close=()=>{
    clearTimeout(this.timer);this.state=undefined;this.update();
  };
  private async busy(work:(s:Session)=>Promise<void>){
    const s=this.state;
    if(!s||s.busy||s.result)return;
    s.busy=true;s.error='';this.update();
    try{await work(s);}
    catch(e){s.error=(e as Error).message;s.review=undefined;}
    finally{if(this.state===s){s.busy=false;s.sure=false;this.update();}}
  }

  private browse(sourceId:string,relativePath=''){
    return this.busy(async s=>{
      s.place={sourceId,relativePath};s.folders=[];s.review=undefined;
      const data=await destinations(s.items[0].kind,s.place,this.signal);
      s.sources=data.sources||s.sources;s.folders=data.folders||[];
      s.place={sourceId:data.sourceId||sourceId,relativePath:data.relativePath??relativePath};
    });
  }

  private act(mode:Action){
    const current=this.state;
    if(!current||current.busy)return;
    clearTimeout(this.timer);
    if(mode==='permanent'&&!current.sure){
      current.sure=true;this.update();
      this.timer=window.setTimeout(()=>{current.sure=false;this.update();},4000);
      return;
    }
    void this.busy(async s=>{
      if(mode==='move'&&!s.place.sourceId)return;
      s.mode=mode;
      if(!s.review){
        s.review=await reviewFiles(mode,s.items,s.place,s.records);
        if(this.state!==s||s.move||inUse(s.review,s.items.length).length)return;
      }
      const {outcome,ids}=await applyFiles(mode,s.review);
      if(this.state!==s)return;
      this.applied(ids,!s.move);
      if(outcome.status==='completed'){
        if(!s.move&&!motionReduced()){
          s.leaving=true;this.update();
          await new Promise(resolve=>window.setTimeout(resolve,260));
          if(this.state!==s)return;
        }
        this.toast(s.move?L('파일을 이동했습니다.','Files moved.'):mode==='permanent'?L('영구 삭제했어요.','Deleted for good.'):
          s.records?L('기록과 함께 휴지통으로 보냈어요.','Sent to the Recycle Bin with its record.'):L('휴지통으로 보냈어요.','Sent to the Recycle Bin.'));
        this.close();return;
      }
      s.result=outcome;
      if(s.move)s.error=!told(outcome)&&outcome.error||L('일부 파일을 이동하지 못했습니다.','Some files could not be moved.');
    }).then(()=>{
      if(mode==='move'&&this.state===current)this.cancel.value?.focus();
    });
  }

  private path(s:Session){
    const {sourceId,relativePath}=s.place;
    const base=s.sources?.find(o=>o.id===sourceId)?.path||'';
    return relativePath?base+'/'+relativePath:base;
  }

  private destination(s:Session){
    const {sourceId,relativePath}=s.place;
    const parent=relativePath.split(/[\\/]/).slice(0,-1).join('/');
    return html`<label>${L('등록된 폴더','Registered folder')}
      <select ?disabled=${s.busy} @change=${(e:Event)=>this.browse((e.target as HTMLSelectElement).value)}>
        <option value="">${L('폴더 선택','Choose a folder')}</option>
        ${s.sources?.map(o=>html`<option value=${o.id} .selected=${sourceId===o.id}>${o.name&&o.name!==o.path?o.name+' · '+o.path:o.path}</option>`)}
      </select></label>
      ${sourceId?html`<div class="file-location">${parent!==relativePath?html`<button ?disabled=${s.busy} @click=${()=>this.browse(sourceId,parent)}>↑ ${L('상위 폴더','Parent folder')}</button>`:nothing}
        <code>${this.path(s)}</code></div>
        ${s.folders?.length?html`<div class="file-children">${s.folders.map(f=>html`<button class="file-child" ?disabled=${s.busy} @click=${()=>this.browse(sourceId,f.relativePath)}>▸ ${f.name}</button>`)}</div>`:
          html`<p class="file-empty">${s.busy?L('폴더 불러오는 중…','Loading folders…'):L('하위 폴더가 없습니다. 현재 폴더를 선택할 수 있습니다.','No subfolders. You can use this folder.')}</p>`}`:html`<p class="file-empty">${L('등록된 폴더를 선택한 뒤 필요한 하위 폴더로 들어가세요.','Choose a registered folder, then open a subfolder if needed.')}</p>`}
      <small>${L('파일명은 유지합니다. 이동 전에 같은 이름의 파일이 있는지 확인합니다.','Files keep their names. Name conflicts are checked before moving.')}</small>`;
  }

  private moving(s:Session){
    const {review,busy}=s;
    return html`<section>${review?html`
      <div class="file-target"><small>${L('대상 폴더','Destination')}</small><strong>${this.path(s)}</strong></div>
      <ul>${review.items?.map(i=>html`<li><strong>${i.name||i.file||i.assetId}</strong>
        ${i.files?.map(f=>html`<small>${f.from||f.path} → ${f.to||f.destination}</small>`)}</li>`)}</ul>
      <p class="file-target">${L('메타데이터·즐겨찾기·자산 연결을 유지합니다. 같은 이름의 기존 파일은 덮어쓰지 않습니다.','Metadata, favorites and library links are preserved. Existing files will never be overwritten.')}</p>
      ${review.warnings?.map(w=>html`<small>${w}</small>`)}`:this.destination(s)}</section>
      <footer>${review?html`<button ?disabled=${busy} @click=${()=>{s.review=undefined;this.update();}}>${L('폴더 변경','Change folder')}</button>`:nothing}
        <button class="main-action" ?disabled=${busy||!s.place.sourceId} @click=${()=>this.act('move')}>
        ${review?busy?L('이동 중…','Moving…'):L('파일 이동','Move files'):busy?L('확인 중…','Checking…'):L('이동 확인','Review move')}</button></footer>`;
  }

  private removing(s:Session){
    const shown=s.items.slice(0,4),warnings=s.review?inUse(s.review,s.items.length):[],uses=s.review?.uses||[];
    return html`<section>
      <div class="delete-preview" aria-hidden="true">${shown.map((i,k)=>html`
        <figure style=${'--offset:'+(k-(shown.length-1)/2)+';animation-delay:'+k*45+'ms'}>
          <span>${((i.file||i.name||'').match(/\.([a-z0-9]{1,5})$/i)?.[1]||(i.kind==='model'?'model':'')).toUpperCase()}</span>
          ${i.kind==='image'?html`<img src=${i.thumbnailUrl||thumbnail(i.assetId)} alt="" @error=${(e:Event)=>(e.target as Element).remove()}>`:nothing}

        </figure>`)}</div>
      ${s.items.length===1?html`<small>${s.items[0].path}</small>`:
        html`<ul>${s.items.map(i=>{const used=uses.filter(use=>use.assetId===i.assetId);return html`<li><strong>${i.name||i.file}</strong><small>${i.path}</small>${used.length?html`<small class="file-used">${places(used)}</small>`:nothing}</li>`;})}</ul>`}
      <button role="switch" aria-checked=${s.records} ?disabled=${s.busy}
        @click=${()=>{s.records=deleteRecords(!s.records);s.review=undefined;s.error='';s.sure=false;this.update();}}>
        <i></i><span><b>${L('기록도 함께 지우기','Delete the library record too')}</b>
        <small>${s.records?L('메타데이터·즐겨찾기·컬렉션 연결까지 지워요. 기록은 휴지통에서 되살릴 수 없어요.','Metadata, favourite and collection links go too. Records cannot be restored from the Recycle Bin.'):L('라이브러리에 ‘파일 없음’ 기록이 남아요. 나중에 따로 지울 수 있어요.','A missing record stays in the library. You can remove it later.')}</small></span></button>
      ${warnings.length?html`<div class="file-warnings" role="alert">${warnings.map(w=>html`<p>${w}</p>`)}</div>`:nothing}</section>
      <footer><button class="risk" aria-pressed=${s.sure} ?disabled=${s.busy} @click=${()=>this.act('permanent')}>
        ${s.busy&&s.mode==='permanent'?L('지우는 중…','Deleting…'):s.sure?L('한 번 더 누르면 영구 삭제','Press again to delete for good'):L('영구 삭제','Delete permanently')}</button>
        <button class="cancel" ?disabled=${s.busy} @click=${this.close}>${L('취소','Cancel')}</button>
        <button class="recycle" autofocus ?disabled=${s.busy} @click=${()=>this.act('recycle')}>${s.busy&&s.mode==='recycle'?L('보내는 중…','Sending…'):warnings.length?L('그래도 휴지통으로','Send anyway'):L('휴지통으로 보내기','Move to Recycle Bin')}</button></footer>`;
  }

  private results(s:Session,r:Outcome){
    return html`<section class="file-report">
      <ul>${(r.items||r.results)?.map(i=>html`<li><strong>${i.name||(!s.move&&s.items.find(a=>a.assetId===(i.assetId||i.id))?.file)||i.assetId||i.id}</strong><small>${i.error||(i.status==='completed'?s.move?L('옮겼어요','Moved'):L('지웠어요','Deleted'):i.status==='partial'?L('일부만 됐어요','Only partly done'):L('하지 못했어요','Not done'))}</small></li>`)}</ul>
      ${s.move?html`<p>${L('결과는 활동 기록에 저장됩니다. 이동하지 못한 파일은 선택을 유지합니다.','Results are saved in Activity. Files that could not be moved remain selected.')}</p>`:
        html`<small>${L('지우지 못한 파일은 그대로 있어요.','Files that were not deleted stay where they were.')}</small>`}
    </section><footer><button class="main-action" @click=${this.close}>${L('닫기','Close')}</button></footer>`;
  }

  view(){
    const s=this.state;if(!s)return nothing;
    // What went wrong with one file stands at that file in the list; the line above is for what concerns them all.
    const r=s.result,n=s.items.length,said=s.error||(r&&!told(r)?r.error:'');
    const title=s.move?r?L('이동 결과','Move results'):s.review?L('이 파일들을 이동할까요?','Move these files?'):L('폴더로 이동','Move to folder'):
      r?L('일부 파일을 지우지 못했어요','Some files were not deleted'):n===1?L(`‘${s.items[0].name||s.items[0].file}’ 지울까요?`,`Delete ‘${s.items[0].name}’?`):L(n+'개를 지울까요?','Delete '+n+' files?');
    return html`<dialog class="file-action" aria-label=${title} ?data-move=${s.move} ?data-leaving=${s.leaving} ?data-neutral-focus=${s.move} ${ref(show)}
      @cancel=${(e:Event)=>{e.preventDefault();if(!s.busy)this.close();}}>
      <header><div>${s.move?nothing:html`<span>${L('삭제','Delete')}</span>`}<h2>${title}</h2></div>
        ${s.move?html`<button ${ref(this.cancel)} ?disabled=${s.busy} @click=${this.close}>${L('취소','Cancel')}</button>`:nothing}
      </header>
      ${s.move||said?html`<div class="file-notice">${s.move?html`<div class="file-count">${n} ${L('개 파일 선택됨','selected files')}</div>`:nothing}
        ${said?html`<p role="alert">${said}</p>`:nothing}
      </div>`:nothing}
      ${r?this.results(s,r):s.move?this.moving(s):this.removing(s)}
    </dialog>`;
  }
}
