import {t} from './i18n.js';
import {renderComposerWorkbar,renderSavedWorkRow,workEscape as esc} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {renderComposerStart} from './composer-start.js';
import {renderComposerRecentWorks} from './composer-recent.js';
import {renderComposerExecution} from './composer-execution.js';
import {renderIcon} from './icons.js';
import {renderVideoEditInspector} from './edit-video-controls.js';
import {videoEditRecentItem,videoEditMediaUrl,videoEditFingerprint,videoEditRenderFingerprint,videoEditCaptionCues,videoEditResultDimensionsMatch} from './edit-video-state.js';
import './locales/edit-video.js';

export const editVideoText=(key,values)=>t('editVideo.'+key,values);
const tr=editVideoText;
const button=(action,label,{disabled=false,primary=false,extra=''}={})=>'<button type="button" class="button'+(primary?' primary':'')+'" data-ev-action="'+action+'"'+(disabled?' disabled':'')+' '+extra+'>'+esc(label)+'</button>';
const iconButton=(action,icon,label,disabled=false,extra='')=>renderComposerIconButton({icon,label,disabled,attributes:'data-ev-action="'+action+'" '+extra,className:'composer-control-bare'});
const timeInput=(name,label,value)=>'<label class="field ev-field"><span>'+esc(label)+'</span><input type="number" data-ev-'+name+' value="'+esc(value)+'" min="0" step="0.01"'+(name==='preview-duration'?' max="30"':'')+'></label>';

export function renderVideoEditSourceButton(work,{disabled=false}={}){
  const label=tr(work?.sourceId?'replaceSource':'chooseSource');
  return iconButton('source-assets','video',label,disabled,'data-ev-source-button');
}

export function renderVideoEditSourceActions({primary=false}={}){
  return '<div class="ev-buttons ev-source-actions">'+button('source-assets',tr('assets'),{primary})+button('source-file',tr('file'))+'</div>';
}

export function videoEditSummaryRows(state){
  const value=state.draft,defaults=state.capabilities?.defaults||{},source=state.work?.source||{};
  if(!value)return [];
  const changed=key=>videoEditFingerprint(value[key])!==videoEditFingerprint(defaults[key]);
  const size=value.canvas.width&&value.canvas.height?value.canvas.width+' × '+value.canvas.height:tr('sameSize');
  const frame=[size,tr(value.canvas.fit==='cover'?'fillFrame':'fitInside')];
  if(changed('crop'))frame.push(tr('crop')+' '+Math.round(value.crop.width*1000)/10+'% × '+Math.round(value.crop.height*1000)/10+'%');
  if(value.letterbox.enabled)frame.push(tr('letterbox'));
  const title=value.title.enabled&&value.title.text,mark=value.watermark.enabled&&(value.watermark.type==='image'?value.watermark.imageSourceId:value.watermark.text);
  const text=[title?String(title).replace(/\s+/g,' ').slice(0,36):'',mark?tr('watermark'):''].filter(Boolean);
  const cueCount=videoEditCaptionCues(value.subtitles.srt).length;
  const color=['brightness','contrast','saturation','gamma'].filter(key=>value.color[key]!==defaults.color?.[key]).map(key=>{const numeric=key==='gamma'?value.color[key].toFixed(2):Math.round((value.color[key]-(key==='brightness'?0:1))*100);return tr(key)+' '+(Number(numeric)>0&&key!=='gamma'?'+':'')+numeric;});
  if(value.colorTransform)color.push(tr('match'));
  const sound=[value.audio.muted?tr('mute'):(value.audio.gainDb>0?'+':'')+value.audio.gainDb+' dB'];
  if(value.audio.fadeIn)sound.push(tr('fadeIn')+' '+value.audio.fadeIn+'s');if(value.audio.fadeOut)sound.push(tr('fadeOut')+' '+value.audio.fadeOut+'s');
  return [
    {id:'frame',label:tr('frameTool'),value:frame.join(' · '),changed:['canvas','crop','letterbox'].some(changed)},
    {id:'text',label:tr('textTool'),value:text.join(' · ')||tr('off'),changed:['title','watermark'].some(changed),off:!text.length},
    {id:'captions',label:tr('captions'),value:value.subtitles.enabled&&cueCount?tr('captionCount',{count:cueCount})+' · '+value.subtitles.fontSize+'px':tr('off'),changed:changed('subtitles'),off:!value.subtitles.enabled||!cueCount},
    {id:'color',label:tr('colorTool'),value:color.join(' · ')||tr('off'),changed:changed('color')||Boolean(value.colorTransform),off:!color.length},
    {id:'audio',label:tr('audio'),value:!source.id?tr('off'):source.hasAudio===false?tr('noSourceAudio'):sound.join(' · '),changed:changed('audio'),off:source.hasAudio!==true||value.audio.muted},
    {id:'upscale',label:tr('upscale'),value:value.upscale?.enabled?(value.upscale.engine==='rtx-vsr'?'RTX VSR':'SeedVR2')+' · '+(value.upscale.target==='4k'?'4K':'2X'):tr('off'),changed:value.upscale?.enabled===true,off:!value.upscale?.enabled},
    {id:'output',label:tr('output'),value:value.output.format.toUpperCase()+' · '+tr(value.output.quality)+' · '+(value.output.fps?value.output.fps+' FPS':tr('originalFps')),changed:changed('output')}
  ];
}

function renderEditSummary(state){
  return videoEditSummaryRows(state).map(item=>'<button class="ev-summary-row'+(item.off?' is-off':'')+'" type="button" data-ev-summary="'+item.id+'" data-ev-action="select-tool" data-ev-panel="'+item.id+'" aria-pressed="'+(state.panel===item.id)+'"'+(item.disabled?' disabled':'')+' title="'+esc(item.value)+'"><span>'+esc(item.label)+'</span><strong>'+esc(item.value)+'</strong></button>').join('');
}

export function renderVideoEditPreviewReceipt(state){
  const {url,stale}=videoEditResultState(state),result=state.job?.result;
  if(!url)return '<p class="ev-help">'+esc(tr('previewNone'))+'</p>';
  const size=result?.width&&result?.height?result.width+' × '+result.height:'',duration=Number.isFinite(result?.duration)?result.duration.toFixed(2)+'s':'';
  const poster=videoEditMediaUrl(result?.posterUrl),start=result?.sourceStart??state.job?.start;
  const range=Number.isFinite(start)&&Number.isFinite(result?.duration)?start.toFixed(1)+'–'+(start+result.duration).toFixed(1)+' s':'';
  return '<span class="ev-render-state'+(stale?' is-stale':' is-current')+'">'+esc(tr(stale?'oldResult':'previewCurrent'))+'</span><button class="ev-last-render" type="button" data-ev-action="after" aria-pressed="'+(state.compare==='after')+'" title="'+esc(tr('actualPreview'))+'">'+(poster?'<img src="'+esc(poster)+'" alt="'+esc(tr('lastRender'))+'">':renderIcon('video',{size:20}))+'<span><strong>'+esc(range||tr('lastRender'))+'</strong><small>'+esc([size,duration].filter(Boolean).join(' · '))+'</small></span></button>'+(stale?'<p class="ev-help is-stale">'+esc(tr('stale'))+'</p>':'');
}

export function renderVideoEditCaptionList(state){
  const {trim,subtitles}=state.draft,end=trim.end??state.work.source.duration;
  const cues=videoEditCaptionCues(subtitles.srt).map((cue,index)=>({...cue,index})).filter(cue=>cue.end>trim.start&&cue.start<end);
  const input=(cue,key,label,type='number')=>type==='text'?'<textarea rows="1" data-ev-inline-caption="'+key+'" aria-label="'+esc(tr('selectedCaption',{number:cue.index+1})+' · '+label)+'">'+esc(cue[key])+'</textarea>':'<input type="number" data-ev-inline-caption="'+key+'" aria-label="'+esc(tr('selectedCaption',{number:cue.index+1})+' · '+label)+'" value="'+esc(cue[key])+'" min="0" step="0.01">';
  return cues.length?'<div class="ev-caption-columns" aria-hidden="true"><span>'+esc(tr('startShort'))+'</span><span>'+esc(tr('endShort'))+'</span><span>'+esc(tr('captionText'))+'</span></div><div class="ev-caption-cues">'+cues.map(cue=>'<div class="ev-caption-row" role="group" aria-label="'+esc(tr('selectedCaption',{number:cue.index+1}))+'" data-ev-action="caption-cue" data-ev-cue-index="'+cue.index+'" data-ev-time="'+Math.max(trim.start,cue.start)+'" aria-current="'+(state.selectedCue===cue.index)+'">'+input(cue,'start',tr('captionStart'))+input(cue,'end',tr('captionEnd'))+input(cue,'text',tr('captionText'),'text')+iconButton('save-inline-caption','check',tr('updateCaption'),true)+iconButton('delete-inline-caption','x',tr('deleteCaption'))+'</div>').join('')+'</div>':'<p class="ev-help">'+esc(tr('noCaptionInRange'))+'</p>';
}

export function renderVideoEditHome(state){
  return renderComposerStart({kind:'edit-video',title:tr('homeTitle'),description:tr('homeHelp'),
    openAttributes:'data-ev-action="open"',openDisabled:state.loading,
    choices:[{icon:'video',label:tr('assets'),description:tr('assetsHelp'),attributes:'data-ev-action="source-assets"',disabled:state.importing||state.loading},
      {icon:'folder-open',label:tr('file'),description:tr('fileHelp'),attributes:'data-ev-action="source-file"',disabled:state.importing||state.loading}],
    statusHtml:'<span data-ev-home-status role="status">'+(state.loading?esc(tr('loading')):'')+'</span>',
    contentHtml:renderComposerRecentWorks({kind:'edit-video',icon:'video',items:state.works.map(videoEditRecentItem),attributesFor:item=>'data-ev-action="open-work" data-ev-id="'+esc(item.id)+'"'})});
}

export function renderVideoEditSettings(state){
  return renderVideoEditInspector(state,{captionList:renderVideoEditCaptionList});
}

export function renderVideoEditWorkspace(state){
  const work=state.work;
  const tools=iconButton('undo','undo-2',tr('undo'),!state.history.canUndo)+iconButton('redo','redo-2',tr('redo'),!state.history.canRedo)+
    iconButton('rename','pencil',tr('rename'))+iconButton('save','save',tr('save'),state.saving||!state.dirty)+renderVideoEditSourceButton(work,{disabled:state.loading||state.importing});
  const toolbar=renderComposerWorkbar({kind:'edit-video',tabs:state.tabs,activeId:work?.id||'',newAttributes:'data-ev-action="new"',openAttributes:'data-ev-action="open"',
    tabAttributes:id=>'data-ev-action="open-work" data-ev-id="'+esc(id)+'"',closeAttributes:id=>'data-ev-action="close-work" data-ev-id="'+esc(id)+'"',toolsHtml:work?tools:'',disabled:state.loading||state.importing});
  if(!work)return toolbar+'<section class="ev-workspace edit-workbench" data-edit-layout="v2"><div class="edit-workbench-body"><div class="ev-message" role="status" data-ev-error>'+esc(state.error||tr('loading'))+'</div></div></section>';
  const navigation=[['source','video','sourceTool'],['frame','scan','frameTool'],['text','feather','textTool'],['captions','file','captions'],['color','sliders-horizontal','colorTool'],['audio','music','audio'],['upscale','arrow-up-right','upscale'],['output','download','output']];
  const summaryRows=videoEditSummaryRows(state),changedById=new Map(summaryRows.map(item=>[item.id,item.changed]));
  changedById.set('source',videoEditFingerprint(state.draft.trim)!==videoEditFingerprint(state.capabilities?.defaults?.trim));
  const footer=renderComposerExecution({label:tr('title'),className:'ev-action-dock edit-workbench-footer',titleAttributes:'data-ev-save-state',progressAttributes:'data-ev-progress',actions:
    '<div class="ev-result-actions" data-ev-result-actions></div>'+button('stop',tr('stop'),{extra:'hidden'})+button('preview',tr('preview'))+'<div class="ev-upscale-output-actions" data-ev-upscale-output-actions hidden></div>'+button('export',tr('export'),{primary:true})
  }).replace('data-composer-measurement','data-composer-measurement data-ev-progress-label');
  return toolbar+'<section class="ev-workspace edit-workbench" data-edit-layout="v2"><div class="edit-workbench-body"><div class="ev-message" role="alert" data-ev-error hidden></div><div class="ev-message" role="status" data-ev-recovery hidden></div>'+
    '<div class="ev-layout edit-workbench-panel" data-ev-layout data-ev-workbench="summary"><aside class="ev-settings panel" data-ev-settings><nav class="ev-tool-grid" aria-label="'+esc(tr('editTools'))+'">'+navigation.map(([key,icon,label])=>'<button type="button" data-ev-action="select-tool" data-ev-panel="'+key+'" data-ev-tool-changed="'+Boolean(changedById.get(key))+'" aria-pressed="'+(state.panel===key)+'">'+renderIcon(icon,{size:18})+'<span>'+esc(tr(label))+'</span></button>').join('')+'</nav><header class="ev-panel-header"><h2 data-ev-inspector-title>'+esc(tr('source'))+'</h2></header>'+
    '<div class="ev-settings-scroll">'+
    renderVideoEditSettings(state)+'</div></aside><div class="composer-region-splitter ev-splitter" data-ev-splitter aria-label="'+esc(tr('settings'))+'"></div>'+
    '<section class="ev-preview panel"><header class="ev-panel-header"><div class="ev-canvas-heading"><div class="ev-compare">'+['edit','after','split','before'].map(mode=>'<button class="button" type="button" data-ev-action="'+mode+'" aria-pressed="'+(state.compare===mode)+'">'+esc(tr(mode==='before'?'original':mode==='edit'?'editPreview':mode==='split'?'splitComparison':'processed'))+'</button>').join('')+'</div><span class="ev-context-note" data-ev-context-note></span><div class="ev-direct-mode" data-ev-direct-mode hidden><span>'+esc(tr('onCanvas'))+'</span>'+button('crop-tool',tr('cropOnVideo'))+button('move-tool',tr('arrangeOnVideo'))+'</div></div><div class="ev-preview-tools"><span class="ev-stale-chip" data-ev-result-stale hidden>'+esc(tr('previewStale'))+'</span><span class="ev-view-badge" data-ev-view-badge></span>'+iconButton('preview-help','circle-info',tr('previewHelp'),false,'data-ev-preview-status')+iconButton('larger','scan',tr('viewLarger'))+'</div></header>'+
    '<div class="ev-video-stage" data-ev-stage></div><div class="ev-player-error" role="status" data-ev-player-error hidden></div>'+
    '<div class="ev-timing"><div data-ev-timeline></div></div></section><aside class="ev-summary" aria-label="'+esc(tr('appliedEdits'))+'"><header><h2>'+esc(tr('appliedEdits'))+'</h2><span>'+esc(tr('clickToEdit'))+'</span></header><div class="ev-summary-rows">'+renderEditSummary(state)+'</div><section class="ev-preview-card"><header><h3>'+esc(tr('latestResult'))+'</h3></header><div data-ev-preview-receipt>'+renderVideoEditPreviewReceipt(state)+'</div><div class="ev-preview-range-inline"><div class="ev-preview-range-title"><span>'+esc(tr('previewRange'))+'</span><small>'+esc(tr('previewLimit'))+'</small></div><div class="ev-field-row">'+timeInput('preview-start',tr('previewStartShort'),state.previewStart)+timeInput('preview-duration',tr('previewDurationShort'),state.previewDuration)+'</div></div></section></aside></div></div>'+footer+'</section>';
}

export function videoEditResultState(state){
  const result=state.job?.result;
  const current=videoEditRenderFingerprint({sourceId:state.work?.sourceId,settings:state.draft});
  const sourceUrl=result&&/^[A-Za-z0-9_-]{1,200}$/.test(state.job?.sourceId||'')?'/api/edit-video/sources/'+encodeURIComponent(state.job.sourceId)+'/file':videoEditMediaUrl(state.work?.source?.url);
  const beforeUrl=videoEditMediaUrl(result?.beforeUrl);
  return {result,url:videoEditMediaUrl(result?.url),stale:Boolean(state.jobSettings&&(current!==state.jobSettings||!videoEditResultDimensionsMatch(state))),sourceUrl,comparisonUrl:beforeUrl||sourceUrl,comparisonStart:beforeUrl?0:result?.sourceStart||0};
}

export function renderVideoEditDialogs(state){
  return '<dialog class="composer-work-dialog composer-saved-work-dialog" data-ev-picker><header><h2>'+esc(tr('saved'))+'</h2>'+iconButton('dismiss','x',tr('cancel'))+'</header><label class="composer-saved-work-search"><input type="search" data-ev-search placeholder="'+esc(tr('name'))+'" aria-label="'+esc(tr('name'))+'"></label><div class="composer-work-dialog-list" data-ev-work-list></div></dialog>'+
    '<dialog class="composer-work-dialog" data-ev-rename><form data-ev-rename-form><header><h2>'+esc(tr('rename'))+'</h2></header><label class="field"><span>'+esc(tr('name'))+'</span><input data-ev-name maxlength="160" required value="'+esc(state.work?.name||'')+'"></label><footer>'+button('dismiss',tr('cancel'))+'<button type="submit" class="button primary">'+esc(tr('confirm'))+'</button></footer></form></dialog>'+
    '<dialog class="composer-work-dialog" data-ev-delete><header><h2>'+esc(tr('deleteWork'))+'</h2></header><p>'+esc(tr('deleteWorkHelp'))+'</p><footer>'+button('dismiss',tr('cancel'))+button('confirm-delete',tr('deletePermanently'))+'</footer></dialog>';
}

export function renderVideoEditSavedRows(state,{query='',trash=false}={}){
  const entries=(trash?state.trash:state.works).filter(work=>String(work.name||'').toLowerCase().includes(query.toLowerCase()));
  return entries.map(work=>renderSavedWorkRow({id:work.id,title:work.name,date:new Date(work.updatedAt).toLocaleDateString(),
    openAttributes:'data-ev-action="open-work" data-ev-id="'+esc(work.id)+'"',openDisabled:trash,
    deleteAttributes:trash?'':'data-ev-action="trash-work" data-ev-id="'+esc(work.id)+'"',
    actionsHtml:trash?button('restore-work',tr('restore'),{extra:'data-ev-id="'+esc(work.id)+'"'})+button('delete-work',tr('deletePermanently'),{extra:'data-ev-id="'+esc(work.id)+'"'}):''})).join('')||'<p class="ev-help">'+esc(tr('noWorks'))+'</p>';
}
