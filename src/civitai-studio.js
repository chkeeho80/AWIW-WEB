import {bindStudioTitleSize} from './studio-title-sizing.js';
import { getLocale } from './i18n.js';
import { createStudioView,STUDIO_PARAMETER_FIELDS as parameterFields,studioTemplateContent as templateContent } from './civitai-studio-view.js';
import { createStudioArticleEditor } from './vendor/studio-rich-editor.js';
import {setStudioImageAvailability} from './studio-image-fallback.js';
import {createStudioArticleTools} from './studio-article-tools.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { isMotionReduced } from './motion.js';
import {pageZoom} from './ui-geometry.js';

export function createCivitaiStudio({icon=()=>'',escapeHtml,toast=()=>{},navigate=()=>{},openGallery,articleEditorFactory=createStudioArticleEditor}={}){
 const esc=v=>escapeHtml?escapeHtml(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const tr=(en,ko)=>getLocale()==='ko'?ko:en,enc=encodeURIComponent,base='/api/civitai/studio';
 const state={libraryError:'',templateError:'',galleryBusy:false,galleryError:'',drafts:[],draftsOpen:false,draftQuery:'',draft:null,kind:'images',selectedImage:'',categories:[],categoryBusy:false,categoryAttempted:false,categoryError:'',templateChoice:'',templates:[],loading:true,busy:false,error:'',dirty:false,picker:false,pickerPurpose:'add',gallery:[],galleryQuery:'',picked:new Set(),galleryTotal:0,review:null,metadataText:'',pending:null,articleLink:false,resourcePicker:false,resourceQuery:'',resourceItems:[],resourceBusy:false,resourceError:'',resourceImageId:'',resourceDraftId:'',resourceSource:'all',resourceNext:null,resourceUsername:'',resourceHasKey:false,imagePreview:false,imageOpen:false,ask:null,sending:null,reviewDetail:false,vt:{draft:'',flip:[],turn:false}};
 let disposeTitleSize=()=>{};
 let librarySequence=0,gallerySequence=0,galleryController=null,fileSequence=0;
 let root=null,controller=null,epoch=0,saveTimer=null,savePromise=null,editSequence=0,transition=false;const requests=new Set(),metadataDrafts=new Map(),resourcePreviews=new Map(),previewPending=new Set(),resourceFavoritePending=new Set();let resourceSequence=0,previewGeneration=0;let richEditor=null,richDraftId='',richContent='',richActive=[],writingTools=null,imageDrag=null;const draftPreviews=new Map(),draftPreviewPending=new Set();
 const recoveryPrefix='awiw.studio.recovery.v1.',lastDraftKey='awiw.studio.last.v1',writer=Math.random().toString(36).slice(2);let saving=false,saveError='',conflicted=false;
 const clone=value=>JSON.parse(JSON.stringify(value));
 const readStored=key=>{try{return JSON.parse(globalThis.localStorage?.getItem(key)||'null');}catch{return null;}};
 const writeStored=(key,value)=>{try{if(!globalThis.localStorage)return false;globalThis.localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
 function rememberDraft(){if(state.draft)writeStored(lastDraftKey,{id:state.draft.id,kind:state.draft.kind});}
 function backup(){if(!state.draft||!state.dirty)return true;return writeStored(recoveryPrefix+state.draft.id,{writer,revision:state.draft.revision,updatedAt:Date.now(),draft:state.draft,metadata:Object.fromEntries([...metadataDrafts].filter(([key])=>key.startsWith(state.draft.id+':')))});}
 function clearBackup(id,owner=writer){const record=readStored(recoveryPrefix+id);if(record?.writer===owner)try{globalThis.localStorage.removeItem(recoveryPrefix+id);}catch{}}
 function paintSaveStatus(){for(const node of root?.querySelectorAll('[data-s-tag-count]')||[])node.textContent=(state.draft?.tags.length||0)+' / '+(state.draft?.kind==='article'?100:5);const label=root?.querySelector('.studio-state');if(label){label.textContent=saveLabel();label.dataset.saveState=saveError?'error':saving?'saving':state.dirty?'pending':'saved';}}
 function scheduleSave(){clearTimeout(saveTimer);if(!state.dirty||locked()||conflicted)return;saveTimer=setTimeout(()=>{saveTimer=null;save().catch(()=>{});},800);}
 async function api(path,method='GET',body,{durable=false}={}){const request=new AbortController();if(!durable)requests.add(request);try{const r=await fetch(base+path,{method,signal:request.signal,headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body!==undefined?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok)throw Object.assign(new Error(value.error?.message||tr('The request failed.','요청에 실패했습니다.')),{status:r.status});return value;}finally{requests.delete(request);}}
 function activeImage(){const d=state.draft;return d?.images.find(i=>i.galleryId===state.selectedImage)||d?.images[0];}
 const metadataKey=image=>state.draft?.id+':'+image.galleryId;
 const metadataText=image=>metadataDrafts.get(metadataKey(image))??JSON.stringify(image.meta,null,2);
 const {render,view,saveLabel,statusLabel,resourceThumbnail,pickerCount,pickerBlocked,outgoingPreview,lights}=createStudioView({
  state,icon,escapeHtml:esc,translate:tr,activeImage,metadataText,isLocked:locked,
  canOpenGallery:Boolean(openGallery),resourcePreviews,resourceFavoritePending,
  getAuthoringState:()=>({saving,saveError,conflicted,richActive}),draftPreviews,
 });
 // Questions are asked on a sheet of this screen, never in a browser box.
 // What a removal takes and what it leaves, said with the draft's own postcards in view.
 function deleteQuestion(d){const videos=d.images.filter(i=>i.mediaType==='video').length,pictures=d.images.length-videos,name=d.title||tr('Untitled','제목 없음');
  const holds=d.kind==='article'?tr('letter','편지'):[pictures?tr(pictures+' picture'+(pictures>1?'s':''),'그림 '+pictures):'',videos?tr(videos+' video'+(videos>1?'s':''),'영상 '+videos):''].filter(Boolean).join(' · ')||tr('empty','빈 봉투');
  const originals=videos&&pictures?tr('the original pictures and videos','원본 그림과 영상'):videos?tr('the original videos','원본 영상'):tr('the original pictures','원본 그림');
  return {danger:true,yes:tr('Remove the draft','초안 지우기'),cards:d.images.slice(0,3),facts:[[tr('Removed','지워지는 것'),tr('This draft on this PC','이 PC의 초안')+' — '+name+' · '+holds],[tr('Stays','그대로 남는 것'),(d.remote?.url?tr('The unpublished draft on Civitai, ','Civitai의 비공개 초안, '):'')+tr('and '+originals+' in your library','라이브러리의 '+originals)]]};}
 function ask(title,{text='',yes=tr('Yes','예'),no=tr('Cancel','취소'),input=false,value='',placeholder='',danger=false,cards=[],facts=[]}={}){return new Promise(resolve=>{state.ask?.resolve(false);state.ask={title,text,yes,no,input,value,placeholder,danger,cards,facts,resolve};redraw();});}
 function answer(value){const pending=state.ask;if(!pending)return;state.ask=null;redraw();pending.resolve(value);}
 function hydrateResourcePreviews(){if(!root||state.draft?.kind!=='images')return;const ids=[...new Set((activeImage()?.resources||[]).map(r=>Number(r.versionId)).filter(id=>id>0&&!resourcePreviews.has(id)&&!previewPending.has(id)))];if(!ids.length)return;const token=epoch,generation=previewGeneration;ids.forEach(id=>previewPending.add(id));api('/resource-previews?'+new URLSearchParams({ids:ids.join(',')})).then(result=>{if(epoch!==token||generation!==previewGeneration)return;for(const id of ids)resourcePreviews.set(id,null);for(const item of result.items||[])resourcePreviews.set(Number(item.id),item.thumbnailUrl||null);for(const element of root?.querySelectorAll('[data-s-resource-preview]')||[]){const id=Number(element.dataset.sResourcePreview),url=resourcePreviews.get(id);if(url)element.innerHTML=resourceThumbnail(id,url).replace(/^<span[^>]*>|<\/span>$/g,'');}}).catch(()=>{}).finally(()=>ids.forEach(id=>previewPending.delete(id)));}
 function hydrateDraftPreviews(){if(!root||state.loading||state.draft)return;const token=epoch,rows=state.drafts.slice(0,60);for(const row of rows){if(draftPreviewPending.has(row.id)||draftPreviews.get(row.id)?.revision===row.revision)continue;draftPreviewPending.add(row.id);api('/drafts/'+enc(row.id)).then(value=>{if(token===epoch)draftPreviews.set(row.id,value);}).catch(()=>{if(token===epoch)draftPreviews.set(row.id,{revision:row.revision,images:[]});}).finally(()=>{draftPreviewPending.delete(row.id);if(token===epoch&&root&&!state.draft&&!draftPreviewPending.size)redraw();});}}
 function clearMetadata(draftId){for(const key of metadataDrafts.keys())if(key.startsWith(draftId+':'))metadataDrafts.delete(key);}
 function paintDerivedAuthoring(){
  if(!root?.ownerDocument||!state.draft)return;
  const next=root.ownerDocument.createElement('div'),preview=root.querySelector('.studio-outgoing');
  if(preview&&activeImage()&&view()==='image'){next.innerHTML=outgoingPreview(activeImage());preview.replaceWith(next.firstElementChild);}
  const checks=root.querySelector('.studio-preflight');if(checks){next.innerHTML=lights();checks.replaceWith(next.firstElementChild);}
  for(const label of root.querySelectorAll('.studio-resource-identity')){const index=Number(label.querySelector('[data-s-resource]')?.dataset.sResource),resource=activeImage()?.resources[index];if(!resource)continue;const name=resource.name||tr('Model version','모델 버전')+' #'+(resource.versionId||'—'),detail=[resource.type,resource.versionName,resource.versionId?'#'+resource.versionId:''].filter(Boolean).join(' · ');label.querySelector('strong').textContent=name;label.querySelector('small').textContent=detail;label.title=name+' · '+detail;}
  for(const label of root.querySelectorAll('[data-s-category-name]'))label.textContent=state.draft.category?.name||tr('Choose one','고르기');
 }
 function markDirty(){writingTools?.refresh();paintDerivedAuthoring();state.dirty=true;editSequence++;if(!conflicted)saveError='';backup();paintSaveStatus();scheduleSave();}
 function locked(){return state.busy||state.draft&&['uploading','creating','partial','uncertain'].includes(state.draft.state)||state.draft?.kind==='images'&&!!state.draft.remote?.id;}
 async function loadCategories({renderStart=true}={}){
  if(state.categoryBusy||!root)return;const token=epoch;state.categoryBusy=true;state.categoryAttempted=true;state.categoryError='';if(renderStart)redraw();
  try{const result=await api('/categories','POST',{});if(epoch!==token)return;if(!Array.isArray(result.items)||!result.items.length)throw new Error(tr('Civitai returned an empty category list.','Civitai에서 빈 카테고리 목록을 받았습니다.'));state.categories=result.items;}
  catch(error){if(epoch===token&&error.name!=='AbortError')state.categoryError=error.message;}
  finally{if(epoch===token){state.categoryBusy=false;redraw();}}
 }
 function formatArticle(format,options={}){if(!richEditor||state.draft?.kind!=='article'||locked())return;if(format==='link'&&!options.url){state.articleLink={draftId:state.draft.id,url:richEditor.getLink(),error:'',...options};redraw();return;}if(state.articleLink){state.articleLink=false;redraw();}richEditor.format(format,options);}
 function paintArticleTools(active=richActive){writingTools?.refresh();richActive=active;for(const button of root?.querySelectorAll('[data-s-action="article-format"]')||[])if(!['undo','redo','unlink','horizontal-rule'].includes(button.dataset.value))button.setAttribute('aria-pressed',String(active.includes(button.dataset.value)));}
 function destroyArticleEditor(){writingTools?.dispose();writingTools=null;richEditor?.destroy();richEditor=null;richDraftId='';richContent='';richActive=[];}
 function mountArticleEditor(){const host=root?.querySelector('[data-s-rich-host]'),draft=state.draft;if(!host||draft?.kind!=='article'){destroyArticleEditor();return;}
  if(richEditor&&richDraftId!==draft.id)destroyArticleEditor();
  if(!richEditor){const id=draft.id;richDraftId=id;richContent=draft.content;richEditor=articleEditorFactory(host,{content:draft.content,images:draft.images,readOnly:locked(),label:tr('Article body','아티클 본문'),placeholder:tr('Start writing your article…','아티클을 작성하세요…'),imageLabels:{width:tr('Width','너비'),reset:tr('Reset','원래 크기'),resize:tr('Resize image','이미지 크기 조절'),auto:tr('Auto','자동'),invalid:tr('Enter a width from 32 to 4096 px.','32~4096px 사이의 너비를 입력하세요.')},onChange:content=>{if(state.draft?.id!==id)return;richContent=content;state.draft.content=content;markDirty();},onSelection:paintArticleTools});}
  else{host.appendChild(richEditor.dom);richEditor.setImages(draft.images);richEditor.setReadOnly(locked());if(richContent!==draft.content){if(richEditor.setContent(draft.content)!==false)richContent=draft.content;}}
  writingTools?.dispose();writingTools=createStudioArticleTools({root,getEditor:()=>richEditor,getDraft:()=>state.draft,onImage:()=>action('pick-body',''),onLink:()=>formatArticle('link',{model:true}),translate:tr});paintArticleTools();
 }


 function redrawNow(){
  if(!root)return;
  disposeTitleSize();
  if(!state.loading&&state.draft?.kind==='article'&&!state.categories.length&&!state.categoryAttempted)void loadCategories({renderStart:false});
  writingTools?.dispose();writingTools=null;
  const richFocused=!!richEditor?.dom.contains(globalThis.document?.activeElement);richEditor?.dom.remove();
  const editor=root.querySelector('[data-s-draft]'),draftId=editor?.dataset.sDraft||'',sameDraft=draftId===(state.draft?.id||'');
  const paneKey=node=>JSON.stringify([node.dataset.sScroll,node.dataset.sScrollKey]);
  const panes=new Map([...root.querySelectorAll('[data-s-scroll]')].map(node=>[paneKey(node),{top:node.scrollTop,left:node.scrollLeft}]));
  const disclosureKey=node=>JSON.stringify([node.closest?.('[data-s-scroll-key]')?.dataset.sScrollKey||draftId,node.dataset.sDisclosure]);
  const disclosures=new Map([...root.querySelectorAll('[data-s-disclosure]')].map(node=>[disclosureKey(node),node.open]));
  const fields='[data-s-field], [data-s-parameter], [data-s-resource], [data-s-meta], [data-s-draft-search], [data-s-tag-add]';
  const identity=node=>JSON.stringify([node.closest?.('[data-s-draft]')?.dataset.sDraft||draftId,node.closest?.('[data-s-scroll-key]')?.dataset.sScrollKey||'',node.closest?.('[data-s-dialog]')?.dataset.sDialog||'',node.dataset.sField,node.dataset.sParameter,node.dataset.sResource,node.dataset.sResourceKey,node.hasAttribute('data-s-meta'),node.hasAttribute('data-s-draft-search'),node.hasAttribute('data-s-tag-add')]);
  const focused=[...root.querySelectorAll(fields)].find(node=>node===globalThis.document?.activeElement);
  const focus=focused?{key:identity(focused),start:focused.selectionStart,end:focused.selectionEnd,direction:focused.selectionDirection,top:focused.scrollTop,left:focused.scrollLeft}:null;
  root.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
  root.innerHTML=render();
  mountArticleEditor();
  disposeTitleSize=bindStudioTitleSize(root.querySelector('.studio-article-title [data-s-field=title]'),{signal:controller.signal});
  hydrateResourcePreviews();hydrateDraftPreviews();
  if(locked()){for(const node of root.querySelectorAll('[data-s-field],[data-s-parameter],[data-s-resource],[data-s-meta],[data-s-tag-add],[data-s-attachment]'))node.disabled=true;for(const node of root.querySelectorAll('[data-s-action]'))if(['move-left','move-right','remove-image','pick','pick-body','pick-cover','clear-cover','find-resource','add-resource','remove-resource','apply-resources','remove-attachment','article-format','suggest-tag','toggle-meta','tag-remove','set-category','set-rating','template-apply'].includes(node.dataset.sAction))node.disabled=true;}
  for(const node of root.querySelectorAll('[data-s-scroll]')){const saved=panes.get(paneKey(node));if(saved){node.scrollTop=saved.top;node.scrollLeft=saved.left;}}
  if(sameDraft)for(const node of root.querySelectorAll('[data-s-disclosure]'))if(disclosures.has(disclosureKey(node)))node.open=disclosures.get(disclosureKey(node));
  root.querySelectorAll('[data-s-dialog]').forEach(dialog=>{dialog.showModal();dialog.addEventListener('cancel',e=>{e.preventDefault();if(state.busy)return;const key=dialog.dataset.sDialog;if(key==='ask'){answer(false);return;}if(key==='resourcePicker'){resourceSequence++;state.resourceBusy=false;}if(key==='picker')stopGallery();state[key]=key==='review'?null:false;redraw();},{once:true});});
  if(state.ask)root.querySelector('[data-s-dialog=ask] :is(input,.primary)')?.focus();
  if(richFocused&&sameDraft&&!root.querySelector('dialog[open]'))richEditor?.focus();
  if(focus&&sameDraft){
   const next=[...root.querySelectorAll(fields)].find(node=>identity(node)===focus.key),modal=[...root.querySelectorAll('dialog[open]')].at(-1);
   if(next&&!next.matches?.(':disabled')&&!next.closest?.('[hidden]')&&(!modal||next.closest?.('[data-s-dialog]')===modal)){
    next.focus({preventScroll:true});
    if(Number.isInteger(focus.start)&&Number.isInteger(focus.end))next.setSelectionRange?.(focus.start,focus.end,focus.direction||'none');
    next.scrollTop=focus.top;next.scrollLeft=focus.left;
   }
  }
  fitTable();
 }
 // The postcards on the table take the largest size at which all of them fit without scrolling.
 function fitTable(){const table=root?.querySelector?.('.sd-table'),cards=table?[...table.querySelectorAll('.sd-card[data-r]')]:[];if(!cards.length)return;const width=table.clientWidth-10,height=table.clientHeight-10,gap=20;if(!(width>0&&height>0))return;let best=110;for(let size=Math.min(420,height);size>=110;size-=6){let x=0,y=0;for(const card of cards){const w=Number(card.dataset.r)*size+6;if(x&&x+w>width){x=0;y+=size+gap;}x+=w+gap;}if(y+size<=height){best=size;break;}}table.style.setProperty('--h',best+'px');}
 // Moving between the desk, the postcards, the back of one postcard and the envelope is one continuous change:
 // the same envelope, postcards and letter paper travel to their new places instead of the screen being cut.
 let shown={view:'',id:'',image:'',side:''},motionToken=0;
 function redraw(){
  if(!root)return;
  const doc=root.ownerDocument,now=view(),id=state.draft?.id||shown.id,row=state.draft?.id===id?state.draft:state.drafts.find(d=>d.id===id);
  const next={view:now,id:state.draft?.id||'',image:now==='image'?activeImage()?.galleryId||'':'',side:now==='review'?'flap':now==='desk'?(row?.state==='submitted'?'addr':'flap'):'addr'};
  const before=shown.view==='review'&&['turn','mark'].includes(root.querySelector?.('.sd')?.dataset?.send)?'addr':shown.side;
  const changed=Boolean(shown.view)&&(next.view!==shown.view||next.image!==shown.image||next.id!==shown.id);
  state.vt={draft:id,flip:changed&&shown.image!==next.image?[shown.image,next.image].filter(Boolean):[],turn:changed&&Boolean(before)&&before!==next.side};
  const previous=shown;shown=next;
  if(!changed||typeof doc?.startViewTransition!=='function'||isMotionReduced(doc)||doc.visibilityState==='hidden'){redrawNow();return;}
  try{
   if(previous.view==='desk'){for(const node of root.querySelectorAll('[style*="view-transition-name"]'))node.style.viewTransitionName='';const lot=[...root.querySelectorAll('.sd-lot')].find(node=>node.dataset.value===id),envelope=lot?.querySelector('.sd-env');if(envelope){envelope.style.viewTransitionName='sd-env';envelope.style.viewTransitionClass=state.vt.turn?'sd-flipper':'';lot.querySelectorAll('.sd-pk').forEach((node,index)=>{node.style.viewTransitionName='sd-c'+index;});const paper=lot.querySelector('.sd-mini');if(paper)paper.style.viewTransitionName='sd-sheet';}}
   else{const envelope=root.querySelector('.sd-env');if(envelope)envelope.style.viewTransitionClass=state.vt.turn?'sd-flipper':'';for(const node of root.querySelectorAll('[data-vt-image]'))node.style.viewTransitionClass=state.vt.flip.includes(node.dataset.vtImage)?'sd-flipper':'';}
   const mine=++motionToken,mark=doc.documentElement;mark.dataset.sdMotion=next.view;
   const transition=doc.startViewTransition(()=>{redrawNow();});
   const done=()=>{setTimeout(()=>{if(mine===motionToken)delete mark.dataset.sdMotion;},350);};
   transition.finished.then(done,done);transition.ready?.catch(()=>{});transition.updateCallbackDone?.catch(()=>{});
  }catch{redrawNow();}
 }
 // The postcards (or the folded letter) drop into the open envelope.
 function flyIn(){const envelope=root?.querySelector('.sd-rvenv'),items=[...(root?.querySelectorAll('.sd-rvrow>*')||[])];if(!envelope?.getBoundingClientRect)return items.length;const e=envelope.getBoundingClientRect();items.forEach((item,index)=>{const c=item.getBoundingClientRect();if(!c.height)return;const scale=Math.min(1,e.height*.72/c.height,e.width*.8/c.width);item.style.transitionDelay=index*90+'ms';const z=pageZoom();item.style.transform=`translate(${(e.left+e.width/2-(c.left+c.width/2))/z}px,${(e.top+e.height*.52-(c.top+c.height/2))/z}px) scale(${scale}) rotate(${index%2?2:-2}deg)`;});return items.length;}
 async function refresh(){state.drafts=(await api('/drafts')).items;}
 function draftPatch(d){return{revision:d.revision,title:d.title,detail:d.detail,content:d.content,tags:d.tags,rating:d.rating,category:d.category,coverId:d.coverId,modelVersionId:d.modelVersionId,images:d.images};}
 function sameSavedContent(server,record){try{const pending=clone(record.draft);for(const image of pending.images){const raw=record.metadata?.[pending.id+':'+image.galleryId];if(raw!==undefined)image.meta=JSON.parse(raw);}const comparable=d=>({...draftPatch(d),revision:0,tags:[...new Set(d.tags.map(tag=>tag.trim().toLowerCase()).filter(Boolean))],images:d.images.map(image=>({galleryId:image.galleryId,positive:image.positive,negative:image.negative,hideMeta:image.hideMeta,meta:image.meta,resources:image.resources.map(r=>({versionId:Number(r.versionId),type:r.type||'',weight:r.weight??null,included:r.included!==false,name:r.name||'',versionName:r.versionName||''}))}))});const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;return JSON.stringify(stable(comparable(server)))===JSON.stringify(stable(comparable(pending)));}catch{return false;}}
 function adoptDraft(next){clearMetadata(state.draft?.id);state.draft=next;state.kind=next.kind;state.selectedImage=next.images[0]?.galleryId||'';state.dirty=false;saveError='';conflicted=false;const recovery=readStored(recoveryPrefix+next.id);if(recovery?.draft?.id===next.id&&Array.isArray(recovery.draft.images)&&Number.isInteger(recovery.revision)){
   if(sameSavedContent(next,recovery)){clearBackup(next.id,recovery.writer);rememberDraft();return;}const pending=clone(recovery.draft);pending.revision=recovery.revision;state.draft={...next,...draftPatch(pending),id:next.id,kind:next.kind};state.dirty=true;for(const[key,value]of Object.entries(recovery.metadata||{}))if(key.startsWith(next.id+':')&&typeof value==='string')metadataDrafts.set(key,value);
   if(next.revision!==recovery.revision){conflicted=true;saveError=tr('This draft changed elsewhere. Your edits are preserved; export a recovery copy before resolving it.','다른 곳에서 이 초안이 변경되었습니다. 편집 내용은 보존되어 있습니다. 복구본을 내보낸 후 확인하세요.');}
   editSequence++;backup();scheduleSave();
  }rememberDraft();}
 async function flushBeforeSwitch(){if(!state.dirty&&!savePromise)return;try{await save();}catch(error){if(!backup())throw error;}}
 async function loadDraft(id){await flushBeforeSwitch();const token=epoch,next=await api('/drafts/'+enc(id));if(token!==epoch)return;adoptDraft(next);state.error='';redraw();}
 function captureMeta(){const updates=[];for(const image of state.draft?.images||[]){const raw=metadataDrafts.get(metadataKey(image));if(raw===undefined)continue;try{const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();updates.push([image,value]);}catch{throw new Error(tr('Generation metadata must be a JSON object.','생성 메타데이터는 JSON 객체여야 합니다.')+' '+image.name);}}for(const[image,value]of updates)image.meta=value;}
 function updateParameter(el){try{captureMeta();const image=activeImage(),key=el.dataset.sParameter;if(!image||!parameterFields.some(([name])=>name===key))return;const value=el.value.trim(),number=Number(value);el.setAttribute?.('title',value);if(value==='')delete image.meta[key];else image.meta[key]=['steps','cfgScale','denoise','clipSkip','seed'].includes(key)&&Number.isFinite(number)&&(key!=='seed'||Number.isSafeInteger(number))?number:value;metadataDrafts.set(metadataKey(image),JSON.stringify(image.meta,null,2));const raw=root?.querySelector('[data-s-meta]');if(raw)raw.value=metadataText(image);markDirty();}catch(error){state.error=error.message;redraw();}}
 async function searchResources(query=state.resourceQuery,{append=false}={}){const sequence=++resourceSequence,token=epoch,draftId=state.resourceDraftId,imageId=state.resourceImageId;state.resourceQuery=query.trim();state.resourceBusy=true;state.resourceError='';if(!append){state.resourceItems=[];state.resourceNext=null;}redraw();try{const result=await api('/resources?'+new URLSearchParams({source:state.resourceSource,q:state.resourceQuery,...(append&&state.resourceNext?{cursor:state.resourceNext}:{})}));if(epoch!==token||sequence!==resourceSequence||!state.resourcePicker||state.resourceDraftId!==draftId||state.resourceImageId!==imageId)return;state.resourceUsername=result.username||'';state.resourceHasKey=!!result.hasApiKey;state.resourceItems=[...new Map([...(append?state.resourceItems:[]),...(result.items||[])].map(v=>[v.id,v])).values()];state.resourceNext=result.nextCursor||null;for(const v of result.items||[])resourcePreviews.set(Number(v.id),v.thumbnailUrl||null);}catch(error){if(epoch===token&&sequence===resourceSequence&&error.name!=='AbortError')state.resourceError=error.message;}finally{if(epoch===token&&sequence===resourceSequence&&state.resourcePicker){state.resourceBusy=false;redraw();}}}
 function save(){clearTimeout(saveTimer);saveTimer=null;if(savePromise)return savePromise;if(!state.draft||!state.dirty)return Promise.resolve();
  const run=async()=>{while(state.draft&&state.dirty){if(conflicted)throw new Error(saveError);if(locked())throw new Error(tr('Resolve the pending draft operation before saving edits.','편집을 저장하기 전에 진행 중인 초안 작업을 확인하세요.'));captureMeta();const d=state.draft,id=d.id,sequence=editSequence,payload=clone(draftPatch(d));saving=true;saveError='';paintSaveStatus();const saved=await api('/drafts/'+enc(id),'POST',payload,{durable:true});
    if(state.draft?.id!==id)return;const unchanged=sequence===editSequence;state.draft=unchanged?saved:{...state.draft,revision:saved.revision,updatedAt:saved.updatedAt,state:saved.state,error:saved.error};state.dirty=!unchanged;
    state.drafts=state.drafts.map(item=>item.id===id?{...item,title:state.draft.title,revision:saved.revision,updatedAt:saved.updatedAt,state:saved.state,imageCount:state.draft.images.length}:item);
    if(unchanged){clearMetadata(id);clearBackup(id);}else backup();rememberDraft();
   }};
  savePromise=Promise.resolve().then(run).catch(error=>{saveError=error.message;conflicted=error.status===409||conflicted;backup();throw error;}).finally(()=>{saving=false;savePromise=null;paintSaveStatus();});return savePromise;
 }
 function stopGallery(){gallerySequence++;galleryController?.abort();galleryController=null;state.galleryBusy=false;}
 async function gallery(more=false){
  if(!state.picker||more&&state.galleryBusy)return;
  stopGallery();const sequence=gallerySequence,token=epoch,draftId=state.draft?.id,query=state.galleryQuery,request=new AbortController();galleryController=request;requests.add(request);
  const offset=more?state.gallery.length:0;state.galleryBusy=true;state.galleryError='';if(!more){state.gallery=[];state.galleryTotal=0;}redraw();
  const current=()=>epoch===token&&gallerySequence===sequence&&state.picker&&state.draft?.id===draftId&&state.galleryQuery===query;
  try{const p=new URLSearchParams({q:query,mediaType:'image',limit:'60',offset:String(offset),characterScope:'all'}),response=await fetch('/api/gallery/images?'+p,{signal:request.signal,headers:{Accept:'application/json'}}),data=await response.json();if(!response.ok)throw new Error(data.error?.message||tr('Gallery unavailable','Gallery를 불러올 수 없습니다.'));if(!current())return;state.gallery=more?[...new Map([...state.gallery,...data.items].map(image=>[image.id,image])).values()]:data.items;state.galleryTotal=data.total;}
  catch(error){if(current()&&error.name!=='AbortError')state.galleryError=error.message;}
  finally{requests.delete(request);if(current()){galleryController=null;state.galleryBusy=false;redraw();}}
 }
 async function loadTemplates(){
  const token=epoch;try{const result=await api('/templates');if(epoch!==token)return;state.templates=result.items;state.templateError='';}catch(error){if(epoch===token&&error.name!=='AbortError')state.templateError=error.message;}finally{if(epoch===token)redraw();}
 }
 async function loadLibrary(){
  const token=epoch,sequence=++librarySequence;state.loading=true;state.libraryError='';redraw();
  const current=()=>!!root&&epoch===token&&librarySequence===sequence;
  try{
   const [drafts,categories,templates]=await Promise.allSettled([api('/drafts'),api('/categories'),api('/templates')]);if(!current())return;
   if(categories.status==='fulfilled'){state.categories=categories.value.items;state.categoryError='';}else if(categories.reason.name!=='AbortError')state.categoryError=categories.reason.message;
   if(templates.status==='fulfilled'){state.templates=templates.value.items;state.templateError='';}else if(templates.reason.name!=='AbortError')state.templateError=templates.reason.message;
   if(drafts.status==='rejected')throw drafts.reason;state.drafts=drafts.value.items;
   const last=readStored(lastDraftKey),active=state.draft,edit=editSequence;
   const restore=false&&last;
   const listed=active&&!state.dirty&&!savePromise&&!transition?state.drafts.find(d=>d.id===active.id):null;
   if(restore||listed&&listed.revision!==active.revision){
    const selected=await api('/drafts/'+enc(restore?last.id:active.id));
    if(!current())return;
    if(editSequence===edit&&!state.dirty&&!savePromise&&!transition&&(restore?!state.draft&&!state.pending:state.draft?.id===active.id))adoptDraft(selected);
   }
  }catch(error){if(current()&&error.name!=='AbortError')state.libraryError=error.message;}
  finally{if(current()){state.loading=false;redraw();if(state.dirty&&!conflicted)scheduleSave();if(state.pending){const payload=state.pending;state.pending=null;processIncoming(payload).catch(error=>{if(current()&&error.name!=='AbortError'){state.error=error.message;redraw();}});}}}
 }
 async function make(payload={}){const next=await api('/drafts','POST',{kind:state.kind,...payload},{durable:true});state.imageOpen=false;adoptDraft(next);await refresh();redraw();}
 function download(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function processIncoming(payload){if(!payload?.imageIds?.length)return;if(state.dirty)await save();state.kind='images';if(state.draft?.kind==='images'&&!locked()&&await ask(tr('Add these pictures to the open post?','이 그림들을 열려 있는 글에 더할까요?'),{yes:tr('Add to the open post','열린 글에 더하기'),no:tr('Make a new post','새 글 만들기')})){if(state.dirty)await save();state.draft=await api('/drafts/'+enc(state.draft.id)+'/images','POST',{revision:state.draft.revision,imageIds:payload.imageIds});await refresh();}else await make({kind:'images',imageIds:payload.imageIds});redraw();}
 async function action(action,value){const token=epoch,draftId=state.draft?.id,exclusive=['kind','desk','new','draft','duplicate','delete','add-picked','remove-attachment','review','submit','recover','use-saved','clear-cover'].includes(action);if(exclusive&&transition)return;if(exclusive)transition=true;try{state.error='';
  if(action==='retry-library'){if(!state.loading)await loadLibrary();return;}
  if(action==='templates'){await loadTemplates();return;}
  if(action==='desk'){await flushBeforeSwitch();clearMetadata(state.draft?.id);if(state.draft)state.kind=state.draft.kind;state.draft=null;state.dirty=false;state.imageOpen=false;saveError='';conflicted=false;try{await refresh();}catch{}redraw();return;}
  if(action==='close-image'){captureMeta();state.imageOpen=false;redraw();return;}
  if(action==='toggle-meta'){if(locked()||!activeImage())return;activeImage().hideMeta=!activeImage().hideMeta;markDirty();redraw();return;}
  if(action==='tag-remove'){if(locked())return;state.draft.tags.splice(Number(value),1);markDirty();redraw();return;}
  if(action==='set-category'){if(locked())return;const chosen=state.categories.find(c=>String(c.id)===value)||(String(state.draft.category?.id)===value?state.draft.category:null);state.draft.category=String(state.draft.category?.id)===value?null:chosen;markDirty();redraw();return;}
  if(action==='set-rating'){if(locked())return;state.draft.rating=value;markDirty();redraw();return;}
  if(action==='template-pick'){state.templateChoice=state.templateChoice===value?'':value;redraw();return;}
  if(action==='kind'){if(state.draft)return;state.kind=value;redraw();return;}
  if(action==='new'){await flushBeforeSwitch();if(value)state.kind=value;await make();}
  if(action==='draft'){state.imageOpen=false;await loadDraft(value);}
  if(action==='save'){if(!draftId)return;await save();if(token!==epoch||state.draft?.id!==draftId||state.dirty)return;toast(tr('Saved on this PC','이 PC에 저장됨'),{kind:'success'});redraw();}
  if(action==='duplicate'){if(state.dirty&&!locked())await save();adoptDraft(await api('/drafts/'+enc(state.draft.id)+'/duplicate','POST',{}, {durable:true}));await refresh();redraw();}
  if(action==='delete'&&await ask(tr('Remove this draft from this PC?','이 초안을 이 PC에서 지울까요?'),deleteQuestion(state.draft))){clearTimeout(saveTimer);await savePromise?.catch(()=>{});await api('/drafts/'+enc(state.draft.id),'DELETE',{});clearBackup(state.draft.id);clearMetadata(state.draft?.id);state.draft=null;state.dirty=false;state.imageOpen=false;await refresh();redraw();}
  if(action==='use-saved'&&state.draft&&await ask(tr('Replace what you changed with the saved version?','고친 내용을 저장된 판으로 바꿀까요?'),{text:tr('Save a recovery copy first if you need to keep both.','둘 다 필요하면 먼저 복구본을 내려받으세요.'),yes:tr('Use the saved version','저장된 판 쓰기')})){const latest=await api('/drafts/'+enc(state.draft.id));clearBackup(state.draft.id);adoptDraft(latest);redraw();}
  if(action==='export-recovery'&&state.draft){download({format:'awiw-web-studio-recovery-v1',draft:state.draft,metadata:Object.fromEntries(metadataDrafts)},(state.draft.title||'studio-draft')+'-recovery.json');}
  if(action==='export'){if(state.dirty&&!locked())await save();download(await api('/drafts/'+enc(state.draft.id)+'/export'),(state.draft.title||'studio-draft')+'.json');}
  if(action==='import')root.querySelector('[data-s-import]')?.click();
  if(action==='expand-image'){state.imagePreview=value;redraw();return;}
  if(action==='suggest-tag'){if(locked()||state.draft.tags.length>=100||state.draft.tags.some(tag=>tag.toLowerCase()===value.toLowerCase()))return;state.draft.tags.push(value);markDirty();redraw();return;}
  if(action==='apply-resources'){if(locked()||!activeImage())return;if(!await ask(tr('Give every other picture this list of models?','다른 그림들도 이 모델 목록으로 바꿀까요?'),{text:tr('Their own lists are replaced. Prompts and original files stay as they are.','각 그림의 목록이 이것으로 바뀝니다. 프롬프트와 원본 파일은 그대로입니다.'),yes:tr('Use this list for all','모두 이 목록으로')}))return;captureMeta();const source=activeImage();for(const image of state.draft.images)if(image.galleryId!==source.galleryId)image.resources=clone(source.resources);markDirty();redraw();return;}
  if(action==='image'){captureMeta();state.selectedImage=value;state.imageOpen=true;redraw();}
  if(action==='move-left'||action==='move-right'){captureMeta();const images=state.draft.images,index=images.findIndex(i=>i.galleryId===value),target=index+(action==='move-left'?-1:1);if(target>=0&&target<images.length){[images[index],images[target]]=[images[target],images[index]];markDirty();redraw();}}
  if(action==='remove-image'){if(locked())return;state.draft.images=state.draft.images.filter(i=>i.galleryId!==value);if(state.draft.coverId===value)state.draft.coverId='';state.imageOpen=false;markDirty();redraw();}
  if(action==='pick'||action==='pick-body'||action==='pick-cover'){if(locked())return;captureMeta();state.pickerPurpose=action==='pick-cover'?'cover':action==='pick-body'?'body':'add';sourcePicker.openAssets();return;}
  if(action==='pick-video'){if(locked()||state.draft?.kind!=='images')return;captureMeta();state.pickerPurpose='add';videoPicker.openAssets();return;}
  if(action==='gallery-more')await gallery(true);
  if(action==='gallery-retry')await gallery();
  if(action==='add-picked'){if(pickerBlocked())return;await save();const ids=[...state.picked],purpose=state.pickerPurpose;state.busy=true;redraw();try{if(purpose==='cover'){state.draft=await api('/drafts/'+enc(state.draft.id)+'/cover','POST',{revision:state.draft.revision,imageId:ids[0]});}else{const added=ids.filter(id=>!state.draft.images.some(image=>image.galleryId===id));if(added.length)state.draft=await api('/drafts/'+enc(state.draft.id)+'/images','POST',{revision:state.draft.revision,imageIds:added});}state.picker=false;await refresh();}finally{state.busy=false;}redraw();if(purpose==='body'&&richEditor)for(const id of ids)richEditor.insertImage(id,state.draft.images.find(image=>image.galleryId===id)?.name||'');}
  if(action==='clear-cover'){await save();state.busy=true;redraw();try{state.draft=await api('/drafts/'+enc(state.draft.id)+'/cover','POST',{revision:state.draft.revision,imageId:''});await refresh();}finally{state.busy=false;}redraw();}
  if(action==='gallery')openGallery?.(value);
  if(action==='find-resource'){captureMeta();state.resourcePicker=true;state.resourceDraftId=state.draft.id;state.resourceImageId=activeImage().galleryId;state.resourceQuery='';state.resourceItems=[];state.resourceError='';await searchResources('');}
  if(action==='choose-resource'){const version=state.resourceItems[Number(value)],image=activeImage();if(!version||state.draft?.id!==state.resourceDraftId||image?.galleryId!==state.resourceImageId)throw new Error(tr('Select an image before adding a resource.','리소스를 추가할 이미지를 먼저 선택하세요.'));if(image.resources.length>=20)throw new Error(tr('An image can include at most 20 resources.','이미지에는 최대 20개의 리소스를 넣을 수 있습니다.'));if(!image.resources.some(r=>Number(r.versionId)===Number(version.id))){image.resources.push({versionId:version.id,type:version.type||'',weight:null,included:true,name:version.modelName||'',versionName:version.name||''});markDirty();}redraw();try{await api('/resources/'+enc(version.id)+'/selected','POST',{});}catch(error){if(state.resourcePicker){state.resourceError=tr('The model was added, but recent history could not be saved. ','모델은 추가했지만 최근 선택 내역을 저장하지 못했습니다. ')+error.message;redraw();}}}
  if(action==='resource-source'){state.resourceSource=value;state.resourceQuery='';await searchResources('');}
  if(action==='resource-more')await searchResources(state.resourceQuery,{append:true});
  if(action==='resource-favorite'){
   const version=state.resourceItems[Number(value)],id=Number(version?.id),token=epoch;
   if(!version||resourceFavoritePending.has(id))return;
   const favorite=!version.favorite;resourceFavoritePending.add(id);state.resourceError='';redraw();
   try{
    const result=await api('/resources/'+enc(id)+'/favorite','POST',{favorite});
    if(epoch!==token)return;
    for(const item of state.resourceItems)if(Number(item.id)===id)item.favorite=!!result.favorite;
    if(state.resourcePicker&&state.resourceSource==='favorites'&&!result.favorite)await searchResources(state.resourceQuery);
   }catch(error){if(epoch===token&&state.resourcePicker&&error.name!=='AbortError')state.resourceError=error.message;}
   finally{resourceFavoritePending.delete(id);if(epoch===token&&state.resourcePicker)redraw();}
  }
  if(action==='article-format'){formatArticle(value);const menu=root?.querySelector('[data-s-format-menu]');if(menu)menu.open=false;}
  if(action==='add-resource'){activeImage().resources.push({versionId:'',type:'lora',weight:null,included:true,name:'',versionName:''});markDirty();redraw();}
  if(action==='remove-resource'){activeImage().resources.splice(Number(value),1);markDirty();redraw();}
  if(action==='categories')await loadCategories();
  if(action==='template-apply'){const selected=state.templates.find(t=>t.id===state.templateChoice);if(!selected||locked())return;if(state.draft.content&&!await ask(tr('Replace the body with this template?','본문을 이 틀로 바꿀까요?'),{text:tr('Undo brings your text back.','되돌리기로 전 글을 살릴 수 있습니다.'),yes:tr('Replace the body','본문 바꾸기')}))return;richEditor?.replaceContent(templateContent(selected));redraw();}
  if(action==='template-save'){const name=String(await ask(tr('Name for this template','이 틀의 이름'),{input:true,yes:tr('Keep as a template','틀로 저장'),placeholder:tr('Template name','틀 이름')})||'').trim();if(name){await api('/templates','POST',{name,content:state.draft.content});state.templates=(await api('/templates')).items;redraw();}}


  if(action==='remove-attachment'){if(state.dirty)await save();state.draft=await api('/assets/'+enc(value),'DELETE',{});redraw();}
  if(action.startsWith('close-')){const key=action.slice(6);if(key==='resourcePicker'){resourceSequence++;state.resourceBusy=false;}if(key==='picker')stopGallery();state[key]=key==='review'?null:false;redraw();}
  if(action==='review'){if(state.dirty&&!locked())await save();state.review=await api('/drafts/'+enc(state.draft.id)+'/review','POST',{});redraw();}
  if(action==='review-detail'){state.reviewDetail=true;redraw();return;}
  if(action==='submit'){
   const review=state.review;if(!review||state.sending)return;
   const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),sentId=state.draft.id,sentKind=state.draft.kind;
   const phase=name=>{if(state.sending)state.sending.phase=name;const node=root?.querySelector('.sd');if(node)node.dataset.send=name;};
   let failed=null,result=null,latest=null,ok=false;
   state.busy=true;state.sending={review,phase:''};state.review=null;state.reviewDetail=false;redraw();
   try{
    const count=flyIn();phase('in');
    const sent=api('/drafts/'+enc(sentId)+'/submit','POST',{nonce:review.nonce,revision:review.revision}).then(value=>{result=value;},error=>{failed=error;});
    await wait(count*90+650);phase('seal');await Promise.all([sent,wait(800)]);
    if(token!==epoch)return;
    try{latest=await api('/drafts/'+enc(sentId));await refresh();}catch{latest=result;}
    ok=!failed&&latest?.state==='submitted';
    if(ok&&token===epoch){phase('turn');await wait(700);phase('mark');await wait(1400);}
   }finally{state.busy=false;state.sending=null;}
   if(token!==epoch)return;
   if(latest&&state.draft?.id===sentId)state.draft=latest;
   if(ok){toast(tr('Unpublished draft saved on Civitai','Civitai에 비공개 초안 저장됨'));clearMetadata(sentId);state.kind=sentKind;state.draft=null;state.dirty=false;state.imageOpen=false;saveError='';conflicted=false;}
   else if(failed&&failed.name!=='AbortError')state.error=failed.message;
   redraw();return;
  }
  if(action==='recover'){const remoteId=Number(root.querySelector('[data-s-recover]').value);state.draft=await api('/drafts/'+enc(state.draft.id)+'/recover','POST',{remoteId});await refresh();redraw();}
 }catch(e){if(action==='save'&&(token!==epoch||state.draft?.id!==draftId))return;if(e.name!=='AbortError'){state.error=e.message;if(action==='save')toast(e.message,{kind:'error'});redraw();}}finally{if(exclusive)transition=false;}}
 async function fileToBase64(file){if(file.size>30*1024*1024)throw new Error(tr('An attachment cannot exceed 30 MiB.','첨부파일은 30 MiB를 초과할 수 없습니다.'));return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error(tr('The selected file could not be read.','선택 파일을 읽지 못했습니다.')));r.readAsDataURL(file);});}
 async function handleLocalFile(el){
  if(transition||locked())return;
  const file=el.files[0],attachment=el.hasAttribute('data-s-attachment'),token=epoch,sequence=++fileSequence,draftId=state.draft?.id;
  const current=()=>!!root&&epoch===token&&fileSequence===sequence&&state.draft?.id===draftId;
  let ownsTransition=false;
  try{
   if(attachment&&!draftId)return;
   if(!attachment&&file.size>8*1024*1024)throw new Error(tr('The draft export is too large.','초안 내보내기 파일이 너무 큽니다.'));
   const content=attachment?await fileToBase64(file):JSON.parse(await file.text());
   if(!current())return;if(state.dirty)await save();if(!current()||transition||locked())return;
   transition=true;ownsTransition=true;state.busy=true;redraw();
   if(attachment){const updated=await api('/drafts/'+enc(draftId)+'/attachments','POST',{revision:state.draft.revision,name:file.name,base64:content},{durable:true});if(current())state.draft=updated;}
   else{const imported=await api('/import','POST',{document:content},{durable:true});if(current())adoptDraft(imported);}
   if(epoch===token&&root)await refresh();
  }catch(error){if(current()&&error.name!=='AbortError')state.error=error.message;}
  finally{if(ownsTransition){transition=false;state.busy=false;}if(epoch===token&&root)redraw();}
 }
 function updateField(el){if(!state.draft)return;const name=el.dataset.sField,value=el.type==='checkbox'?el.checked:el.value;if(name.startsWith('image.'))activeImage()[name.slice(6)]=value;else if(name==='tags')state.draft.tags=value.split(',').map(t=>t.trim()).filter(Boolean);else if(name==='category')state.draft.category=state.categories.find(c=>String(c.id)===value)||(String(state.draft.category?.id)===value?state.draft.category:null);else if(name==='modelVersionId')state.draft[name]=value?Number(value):null;else state.draft[name]=value;markDirty();if(name==='content'&&richEditor){richEditor.setContent(value);richContent=value;}}
 /* Pictures are chosen in the shared asset explorer window, the same one every other screen opens. */
 let pickerHost=null,videoHost=null,resizeWatch=null;
 const sourcePicker=createImageEditSourcePicker({icon,escapeHtml:esc,assetsOnly:true,dialogContainer:()=>globalThis.document?.body,
  getMessage:key=>({useThis:state.pickerPurpose==='cover'?tr('Use as the cover','표지로 쓰기'):state.pickerPurpose==='body'?tr('Put into the body','본문에 넣기'):tr('Add to the post','글에 더하기'),assetsDescription:state.pickerPurpose==='cover'?tr('A wide picture shown at the top of the article. 850 × 400 or larger reads best.','아티클 맨 위에 보이는 가로 그림입니다. 850 × 400 이상이 좋습니다.'):state.pickerPurpose==='body'?tr('The picture goes into the body where the cursor is.','커서가 있는 자리에 그림이 들어갑니다.'):tr('The picture is added to this post. A post holds up to 20.','이 글에 그림이 더해집니다. 한 글에 20장까지입니다.')}[key]),
  onChoose:value=>chooseFromLibrary(value)});
 /* Videos come from the same explorer window, opened on videos: an image post takes both (mp4/webm). */
 const videoPicker=createImageEditSourcePicker({icon,escapeHtml:esc,assetsOnly:true,assetMediaType:'video',dialogContainer:()=>globalThis.document?.body,
  getMessage:key=>({assetsTitle:tr('Choose a video from your assets','자산에서 영상 선택'),search:tr('Search videos','영상 검색'),loading:tr('Loading videos…','영상 불러오는 중…'),choosing:tr('Adding the video…','영상 더하는 중…'),empty:tr('No videos yet. Add a folder in Library › Videos.','영상이 없어요. 라이브러리 › 영상에서 폴더를 추가하세요.'),noMatches:tr('No videos match.','검색에 맞는 영상이 없어요.'),pageEmpty:tr('No videos on this page.','이 페이지에는 영상이 없어요.'),loadFailed:tr('Could not load the videos.','영상을 불러오지 못했어요.'),choose:tr('Add to the post','글에 더하기'),assetsDescription:tr('The video is added to this post. Civitai takes mp4 or webm, up to 3840 px a side, 15 minutes and 2 GB.','이 글에 영상이 더해집니다. Civitai는 mp4·webm, 한 변 3840px, 15분, 2GB까지 받습니다.')})[key],
  onChoose:value=>chooseFromLibrary(value)});
 async function chooseFromLibrary(value){
   const id=value?.assetId,purpose=state.pickerPurpose,draftId=state.draft?.id;
   if(!id||!draftId||locked()||state.busy)return false;
   try{
    await save();if(state.draft?.id!==draftId)return null;
    state.busy=true;
    if(purpose==='cover')state.draft=await api('/drafts/'+enc(draftId)+'/cover','POST',{revision:state.draft.revision,imageId:id});
    else if(!state.draft.images.some(image=>image.galleryId===id)){
     if(purpose==='add'&&state.draft.images.length>=20){toast(tr('A post holds up to 20 pictures.','한 글에 그림은 20장까지입니다.'),{kind:'error'});return null;}
     state.draft=await api('/drafts/'+enc(draftId)+'/images','POST',{revision:state.draft.revision,imageIds:[id]});
    }
    await refresh();
   }catch(e){if(e.name!=='AbortError')toast(e.message,{kind:'error'});return null;}
   finally{state.busy=false;redraw();}
   if(purpose==='body'&&richEditor)richEditor.insertImage(id,state.draft.images.find(image=>image.galleryId===id)?.name||'');
   return true;
  }
 function mount(node){unmount();root=node;pickerHost=node.ownerDocument.createElement('div');pickerHost.hidden=true;node.after(pickerHost);sourcePicker.mount(pickerHost);videoHost=node.ownerDocument.createElement('div');videoHost.hidden=true;pickerHost.after(videoHost);videoPicker.mount(videoHost);globalThis.document?.body?.classList.add('studio-page','civitai-workbench-page');epoch++;controller=new AbortController();const opt={signal:controller.signal};if(typeof globalThis.ResizeObserver==='function'){resizeWatch=new globalThis.ResizeObserver(()=>fitTable());resizeWatch.observe(root);}root.addEventListener('error',event=>setStudioImageAvailability(event.target,{label:tr('Original image unavailable','원본 이미지를 불러올 수 없습니다.')}),{...opt,capture:true});root.addEventListener('load',event=>setStudioImageAvailability(event.target,{available:true}),{...opt,capture:true});root.addEventListener('dragstart',e=>{const image=e.target.closest?.('[data-s-action="image"]');if(!image||locked())return;imageDrag={draftId:state.draft.id,imageId:image.dataset.value};e.dataTransfer?.setData('text/plain','awiw-studio-image');},opt);root.addEventListener('dragover',e=>{if(imageDrag?.draftId===state.draft?.id&&e.target.closest?.('[data-s-action="image"]'))e.preventDefault();},opt);root.addEventListener('drop',e=>{const source=imageDrag,image=e.target.closest?.('[data-s-action="image"]');imageDrag=null;if(!source||locked()||source.draftId!==state.draft?.id||!image)return;e.preventDefault();const items=state.draft.images,from=items.findIndex(row=>row.galleryId===source.imageId),to=items.findIndex(row=>row.galleryId===image.dataset.value);if(from<0||to<0||from===to)return;captureMeta();const [moved]=items.splice(from,1);items.splice(to,0,moved);markDirty();redraw();},opt);root.addEventListener('dragend',()=>{imageDrag=null;},opt);root.addEventListener('mousedown',e=>{if(e.target.closest('[data-s-action="article-format"]'))e.preventDefault();},opt);root.addEventListener('click',e=>{for(const open of root.querySelectorAll('.sd-pickone[open]'))if(!open.contains(e.target))open.open=false;const b=e.target.closest('[data-s-action]');if(!b||b.disabled)return;if(b.dataset.sAction==='ask-no'){answer(false);return;}action(b.dataset.sAction,b.dataset.value||'');},opt);root.addEventListener('keydown',e=>{const field=e.target;if(!field.matches?.('[data-s-tag-add]')||e.isComposing||!['Enter',','].includes(e.key))return;e.preventDefault();if(locked()||!state.draft)return;const max=state.draft.kind==='article'?100:5;for(const tag of field.value.split(',').map(v=>v.trim()).filter(Boolean))if(state.draft.tags.length<max&&!state.draft.tags.some(t=>t.toLowerCase()===tag.toLowerCase()))state.draft.tags.push(tag);field.value='';markDirty();redraw();root.querySelector('[data-s-tag-add]')?.focus();},opt);root.ownerDocument?.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||!root?.isConnected||root.querySelector('dialog[open]')||root.ownerDocument.querySelector('dialog[open]'))return;const typing=e.target.closest?.('input,textarea,select,[contenteditable=true],[contenteditable=""]');if(view()==='review'){if(e.key==='Escape'&&!state.sending){e.preventDefault();action('close-review','');}return;}if(view()==='post'&&e.key==='Escape'&&!typing){e.preventDefault();action('desk','');return;}if(view()==='image'){if(e.key==='Escape'){e.preventDefault();if(typing)typing.blur();else action('close-image','');}else if(!typing&&['ArrowLeft','ArrowRight'].includes(e.key)){const images=state.draft.images,next=images[images.indexOf(activeImage())+(e.key==='ArrowLeft'?-1:1)];if(next){e.preventDefault();action('image',next.galleryId);}}}},opt);root.addEventListener('input',e=>{if(e.target.hasAttribute('data-s-draft-search')){state.draftQuery=e.target.value;redraw();return;}if(e.target.dataset.sField)updateField(e.target);if(e.target.dataset.sParameter)updateParameter(e.target);if(e.target.dataset.sResource!==undefined){const resource=activeImage().resources[Number(e.target.dataset.sResource)],key=e.target.dataset.sResourceKey;const value=key==='included'?e.target.checked:key==='type'?e.target.value:e.target.value?Number(e.target.value):null;if(key==='versionId'&&resource.versionId!==value){resource.name='';resource.versionName='';resource.type='';}resource[key]=value;markDirty();}if(e.target.hasAttribute('data-s-meta')&&activeImage()){metadataDrafts.set(metadataKey(activeImage()),e.target.value);markDirty();}},opt);root.addEventListener('change',async e=>{try{const el=e.target;if(el.dataset.sField)updateField(el);if(el.dataset.sPick){if(state.pickerPurpose==='cover')state.picked.clear();el.checked?state.picked.add(el.dataset.sPick):state.picked.delete(el.dataset.sPick);const button=root.querySelector('[data-s-action="add-picked"]');if(button)button.disabled=pickerBlocked();const count=root.querySelector('[data-s-selection-count]');if(count)count.textContent=pickerCount();}if((el.hasAttribute('data-s-attachment')||el.hasAttribute('data-s-import'))&&el.files[0])await handleLocalFile(el);}catch(error){state.error=error.message;redraw();}},opt);root.addEventListener('submit',async e=>{if(e.target.hasAttribute('data-s-ask-form')){e.preventDefault();answer(state.ask?.input?String(new FormData(e.target).get('value')||''):true);return;}if(e.target.hasAttribute('data-s-article-link')){e.preventDefault();const selection=state.articleLink,form=new FormData(e.target),url=String(form.get('url')||'').trim();try{const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)throw new Error(tr('Use a valid http or https link.','올바른 http 또는 https 주소를 입력하세요.'));if(selection?.model&&(parsed.hostname!=='civitai.com'||parsed.protocol!=='https:'||!/^\/models\/[1-9][0-9]*(?:\/|$)/.test(parsed.pathname)))throw new Error(tr('Use a Civitai model page URL.','Civitai 모델 페이지 주소를 입력하세요.'));if(selection?.draftId===state.draft?.id)formatArticle('link',{url,label:String(form.get('label')||url)});}catch(error){state.articleLink={...selection,url,error:error.message};redraw();}return;}if(e.target.hasAttribute('data-s-resource-profile')){e.preventDefault();try{const username=String(new FormData(e.target).get('username')||'').trim();await api('/resource-profile','POST',{username});state.resourceUsername=username;await searchResources('');}catch(error){state.resourceError=error.message;redraw();}return;}if(e.target.hasAttribute('data-s-resource-search')){e.preventDefault();await searchResources(new FormData(e.target).get('query')||'');return;}if(!e.target.hasAttribute('data-s-gallery-search'))return;e.preventDefault();state.galleryQuery=new FormData(e.target).get('query')||'';try{await gallery();redraw();}catch(error){state.error=error.message;redraw();}},opt);window.addEventListener('beforeunload',e=>{if(state.dirty){const retained=backup();save().catch(()=>{});if(!retained){e.preventDefault();e.returnValue='';}}},opt);window.addEventListener('pagehide',()=>{backup();save().catch(()=>{});},opt);window.addEventListener('online',()=>{if(state.dirty&&!conflicted)save().catch(()=>{});},opt);
  void loadLibrary();
 }
 function unmount(){sourcePicker.unmount();pickerHost?.remove();pickerHost=null;videoPicker.unmount();videoHost?.remove();videoHost=null;disposeTitleSize();disposeTitleSize=()=>{};resizeWatch?.disconnect();resizeWatch=null;shown={view:'',id:'',image:'',side:''};state.sending=null;state.reviewDetail=false;state.ask?.resolve(false);state.ask=null;state.imageOpen=false;librarySequence++;fileSequence++;stopGallery();state.categoryBusy=false;state.categoryAttempted=false;state.categoryError='';destroyArticleEditor();resourceSequence++;clearTimeout(saveTimer);saveTimer=null;backup();const pending=state.dirty||savePromise?save().catch(()=>{}):Promise.resolve();globalThis.document?.body?.classList.remove('studio-page','civitai-workbench-page');epoch++;controller?.abort();for(const r of requests)r.abort();requests.clear();root?.querySelectorAll('dialog[open]').forEach(d=>d.close());root=null;state.articleLink=false;state.imagePreview=false;imageDrag=null;state.draftsOpen=false;state.picker=false;state.review=null;state.resourcePicker=false;state.resourceBusy=false;return pending;}
 function open(payload){state.pending=payload;navigate('civitai','studio');if(root){const next=state.pending;state.pending=null;processIncoming(next).catch(e=>{state.error=e.message;redraw();});}}
 function setContentRatings(){previewGeneration++;resourceSequence++;resourcePreviews.clear();previewPending.clear();state.resourceItems=[];state.resourceNext=null;if(root){redraw();if(state.resourcePicker)searchResources(state.resourceQuery);}}
 return{render,mount,unmount,open,flush:save,setContentRatings};
}
