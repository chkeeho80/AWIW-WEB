import {t} from './i18n.js';
import {renderComposerWorkbar,renderSavedWorkRow,workEscape as esc} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {renderComposerStart} from './composer-start.js';
import {renderComposerRecentWorks} from './composer-recent.js';
import {videoEditRecentItem,videoEditMediaUrl,videoEditFingerprint,videoEditCaptionCues} from './edit-video-state.js';
import './locales/edit-video.js';

export const editVideoText=(key,values)=>t('editVideo.'+key,values);
const tr=editVideoText;
const button=(action,label,{disabled=false,primary=false,extra=''}={})=>'<button type="button" class="button'+(primary?' primary':'')+'" data-ev-action="'+action+'"'+(disabled?' disabled':'')+' '+extra+'>'+esc(label)+'</button>';
const iconButton=(action,icon,label,disabled=false,extra='')=>renderComposerIconButton({icon,label,disabled,attributes:'data-ev-action="'+action+'" '+extra,className:'composer-control-bare'});
function field(path,label,value,{type='number',min,max,step='any',nullable=false,percent=false,rows=3,options,extra='',slider=false}={}){
  const attrs=' data-ev-field="'+path+'"'+(nullable?' data-ev-nullable':'')+(percent?' data-ev-percent':'')+' '+extra;
  const displayed=percent&&typeof value==='number'?Math.round(value*100000)/1000:value??'';
  let input;
  if(type==='checkbox')return '<label class="ev-toggle"><input type="checkbox"'+attrs+(value?' checked':'')+'><span>'+esc(label)+'</span></label>';
  if(options)input='<select'+attrs+'>'+options.map(([key,text])=>'<option value="'+esc(key)+'"'+(String(key)===String(value??'')?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select>';
  else if(type==='textarea')input='<textarea'+attrs+' rows="'+rows+'">'+esc(value)+'</textarea>';
  else input='<input type="'+type+'"'+attrs+' value="'+esc(displayed)+'"'+(min!==undefined?' min="'+min+'"':'')+(max!==undefined?' max="'+max+'"':'')+(type==='number'?' step="'+step+'"':'')+'>';
  if(slider&&type==='number'&&Number.isFinite(min)&&Number.isFinite(max))input='<span class="ev-adjustment">'+input+'<input type="range"'+attrs+' aria-label="'+esc(label)+'" value="'+esc(displayed===''?max:displayed)+'" min="'+min+'" max="'+max+'" step="'+(step==='any'?(percent?0.1:0.01):step)+'"></span>';
  return '<label class="field ev-field"><span>'+esc(label)+'</span>'+input+'</label>';
}
const row=(...parts)=>'<div class="ev-field-row">'+parts.join('')+'</div>';
const section=(id,label,content,{open=false,enabled}={})=>'<details class="ev-section" data-ev-section="'+id+'"'+(open?' open':'')+'><summary><span>'+esc(label)+'</span>'+(enabled?'<span class="ev-enabled-dot" aria-label="'+esc(tr('enable'))+'"></span>':'')+'</summary><div class="ev-section-body">'+content+'</div></details>';
const percent=(path,label,value,options={})=>field(path,label,value,{percent:true,min:0,max:100,step:.1,slider:true,...options});
const font=(path,value,fonts)=>field(path,tr('font'),value,{options:fonts.map(item=>[item.id,item.name])});
const enabled=(path,value)=>field(path,tr('enable'),value,{type:'checkbox'});
const note=text=>'<p class="ev-help">'+esc(text)+'</p>';
const positions=(prefix,value)=>row(percent(prefix+'.x',tr('x'),value.x),percent(prefix+'.y',tr('y'),value.y));
const timeInput=(name,label,value)=>'<label class="field ev-field"><span>'+esc(label)+'</span><input type="number" data-ev-'+name+' value="'+esc(value)+'" min="0" step="0.01"></label>';

export function renderVideoEditCaptionList(state){
  const {trim,subtitles}=state.draft,end=trim.end??state.work.source.duration;
  const cues=videoEditCaptionCues(subtitles.srt).filter(cue=>cue.end>trim.start&&cue.start<end);
  const time=seconds=>Math.floor(seconds/60)+':'+(seconds%60).toFixed(2).padStart(5,'0');
  return cues.length?'<p class="ev-help">'+esc(tr('captionSeekHelp'))+'</p><div class="ev-caption-cues">'+cues.map((cue,index)=>button('caption-cue',(index+1)+' · '+time(Math.max(trim.start,cue.start))+' '+cue.text.replace(/\n/g,' '),{extra:'data-ev-time="'+Math.max(trim.start,cue.start)+'"'})).join('')+'</div>':'<p class="ev-help">'+esc(tr('noCaptionInRange'))+'</p>';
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
  const value=state.draft,source=state.work.source,fonts=state.capabilities?.fonts?.length?state.capabilities.fonts:[{id:'default',name:'Default'}],f=field;
  const trim=section('trim',tr('trim'),f('trim.start',tr('start'),value.trim.start,{min:0,max:source.duration,step:.01,slider:true})+f('trim.end',tr('end'),value.trim.end,{nullable:true,min:0,max:source.duration,step:.01,slider:true})+'<div class="ev-buttons">'+button('trim-start-here',tr('setStartHere'))+button('trim-end-here',tr('setEndHere'))+'</div>'+note(tr('fullLength')),{open:true});
  const frame=section('frame',tr('frame'),
    '<label class="field ev-field"><span>'+esc(tr('canvas'))+'</span><select data-ev-canvas><option value="original"'+(!value.canvas.width?' selected':'')+'>'+esc(tr('sameSize'))+'</option><option value="portrait">'+esc(tr('portrait'))+'</option><option value="landscape">'+esc(tr('landscape'))+'</option><option value="square">'+esc(tr('square'))+'</option><option value="custom"'+(value.canvas.width?' selected':'')+'>'+esc(tr('custom'))+'</option></select></label>'+
    row(f('canvas.width',tr('width'),value.canvas.width,{min:64,max:4096,step:2,nullable:true}),f('canvas.height',tr('height'),value.canvas.height,{min:64,max:4096,step:2,nullable:true}))+
    row(f('canvas.fit',tr('fit'),value.canvas.fit,{options:[['contain',tr('contain')],['cover',tr('cover')]]}),f('canvas.background',tr('background'),value.canvas.background,{type:'color'}))+
    '<div class="ev-buttons">'+button('crop-tool',tr('cropOnVideo'))+button('reset-crop',tr('resetCrop'))+'</div>'+note(tr('cropHelp'))+
    '<details class="ev-advanced"><summary>'+esc(tr('cropNumbers'))+'</summary>'+row(percent('crop.x',tr('left'),value.crop.x,{max:99}),percent('crop.y',tr('top'),value.crop.y,{max:99}))+row(percent('crop.width',tr('cropWidth'),value.crop.width,{min:1}),percent('crop.height',tr('cropHeight'),value.crop.height,{min:1}))+'</details>');
  const bars=section('letterbox',tr('letterbox'),enabled('letterbox.enabled',value.letterbox.enabled)+row(percent('letterbox.size',tr('barSize'),value.letterbox.size,{max:45}),f('letterbox.color',tr('color'),value.letterbox.color,{type:'color'})),{enabled:value.letterbox.enabled});
  const title=section('title',tr('textTitle'),enabled('title.enabled',value.title.enabled)+f('title.text',tr('text'),value.title.text,{type:'textarea',rows:2})+
    row(font('title.font',value.title.font,fonts),f('title.fontSize',tr('fontSize'),value.title.fontSize,{min:8,max:256,step:1,slider:true}))+positions('title',value.title)+note(tr('dragTextHelp'))+
    row(f('title.color',tr('color'),value.title.color,{type:'color'}),percent('title.backgroundOpacity',tr('titleBackground'),value.title.backgroundOpacity)),{enabled:value.title.enabled});
  const logo=state.logo?.id===value.watermark.imageSourceId?state.logo:null,logoName=logo?.name||value.watermark.imageSourceId||tr('noLogo');
  const watermark=section('watermark',tr('watermark'),enabled('watermark.enabled',value.watermark.enabled)+
    f('watermark.type',tr('watermark'),value.watermark.type,{options:[['text',tr('textWatermark')],['image',tr('imageWatermark')]]})+
    '<div data-ev-watermark-text'+(value.watermark.type!=='text'?' hidden':'')+'>'+f('watermark.text',tr('text'),value.watermark.text,{type:'textarea',rows:2})+
    row(font('watermark.font',value.watermark.font,fonts),f('watermark.fontSize',tr('fontSize'),value.watermark.fontSize,{min:8,max:256,step:1,slider:true}))+f('watermark.color',tr('color'),value.watermark.color,{type:'color'})+'</div>'+
    '<div data-ev-watermark-image'+(value.watermark.type!=='image'?' hidden':'')+'><div class="ev-source-chip">'+(videoEditMediaUrl(logo?.url)?'<img src="'+esc(logo.url)+'" alt="'+esc(tr('selectedLogo'))+'">':'')+'<span>'+esc(logoName)+'</span></div><div class="ev-buttons">'+button('logo-assets',tr('logoAssets'))+button('logo-file',tr('logoFile'))+'</div>'+percent('watermark.width',tr('logoWidth'),value.watermark.width,{min:2})+'</div>'+
    positions('watermark',value.watermark)+percent('watermark.opacity',tr('opacity'),value.watermark.opacity),{enabled:value.watermark.enabled});
  const captions=section('captions',tr('captions'),enabled('subtitles.enabled',value.subtitles.enabled)+note(tr('captionsHelp'))+
    '<div class="ev-field-row">'+timeInput('caption-start',tr('captionStart'),state.caption.start)+timeInput('caption-end',tr('captionEnd'),state.caption.end)+'</div>'+
    '<label class="field ev-field"><span>'+esc(tr('captionText'))+'</span><textarea data-ev-caption-text rows="2">'+esc(state.caption.text)+'</textarea></label>'+
    '<div class="ev-buttons">'+button('add-caption',tr('addCaption'))+button('srt-file',tr('importSrt'))+'</div><div data-ev-caption-list>'+renderVideoEditCaptionList(state)+'</div>'+
    f('subtitles.srt',tr('srt'),value.subtitles.srt,{type:'textarea',rows:6,extra:'spellcheck="false"'})+
    row(font('subtitles.font',value.subtitles.font,fonts),f('subtitles.fontSize',tr('fontSize'),value.subtitles.fontSize,{min:8,max:256,step:1,slider:true}))+
    row(f('subtitles.color',tr('color'),value.subtitles.color,{type:'color'}),f('subtitles.outline',tr('outline'),value.subtitles.outline,{min:0,max:8,step:1,slider:true}))+
    row(percent('subtitles.position.x',tr('x'),value.subtitles.position?.x??.5),percent('subtitles.position.y',tr('y'),value.subtitles.position?.y??1-value.subtitles.margin))+
    '<div data-ev-caption-margin'+(value.subtitles.position?' hidden':'')+'>'+percent('subtitles.margin',tr('bottomMargin'),value.subtitles.margin,{max:40})+'</div>'+button('reset-caption-position',tr('resetCaptionPosition'))+note(tr('dragCaptionHelp')),{enabled:value.subtitles.enabled});
  const colors=section('color',tr('basicColor'),f('color.brightness',tr('brightness'),value.color.brightness,{min:-.5,max:.5,step:.01,slider:true})+f('color.contrast',tr('contrast'),value.color.contrast,{min:.5,max:2,step:.01,slider:true})+
    f('color.saturation',tr('saturation'),value.color.saturation,{min:0,max:2,step:.01,slider:true})+f('color.gamma',tr('gamma'),value.color.gamma,{min:.5,max:2,step:.01,slider:true})+
    (value.colorTransform?'<p class="ev-help" data-ev-match-applied>'+esc(tr('matchApplied'))+'</p>':'')+button('reset-color',tr('resetColor'))+
    '<details class="ev-match"><summary>'+esc(tr('match'))+'</summary>'+note(tr('matchHelp'))+'<div class="ev-source-chip"><span>'+esc(state.reference?.name||tr('noReference'))+'</span></div>'+
    '<div class="ev-buttons">'+button('reference-assets',tr('referenceAssets'))+button('reference-file',tr('referenceFile'))+'</div>'+
    row(timeInput('source-time',tr('sourceTime'),state.matchSourceTime),timeInput('reference-time',tr('referenceTime'),state.matchReferenceTime))+
    button('match',tr(state.matching?'matching':'analyzeMatch'),{disabled:!state.reference||state.matching})+'<div data-ev-match-proposal></div></details>');
  const audio=section('audio',tr('audio'),f('audio.muted',tr('mute'),value.audio.muted,{type:'checkbox'})+f('audio.gainDb',tr('volume'),value.audio.gainDb,{min:-60,max:24,step:.5,slider:true})+
    f('audio.fadeIn',tr('fadeIn'),value.audio.fadeIn,{min:0,max:30,step:.1,slider:true})+f('audio.fadeOut',tr('fadeOut'),value.audio.fadeOut,{min:0,max:30,step:.1,slider:true})+note(tr('audioRenderHelp')));
  const output=section('output',tr('output'),row(f('output.format',tr('format'),value.output.format,{options:[['mp4','MP4'],['webm','WebM']]}),f('output.quality',tr('quality'),value.output.quality,{options:[['balanced',tr('balanced')],['high',tr('high')]]}))+
    f('output.fps',tr('fps'),value.output.fps,{nullable:true,min:1,max:60,step:1})+
    '<label class="field ev-field"><span>'+esc(tr('saveFolder'))+'</span><div class="ev-path"><input data-ev-folder value="'+esc(state.folder||'')+'" placeholder="'+esc(state.capabilities?.outputDirectory||tr('automaticFolder'))+'">'+button('folder',tr('browseFolder'))+'</div></label>');
  return trim+frame+bars+title+watermark+captions+colors+audio+output;
}

export function renderVideoEditWorkspace(state){
  const work=state.work;
  const tools=iconButton('undo','undo-2',tr('undo'),!state.history.canUndo)+iconButton('redo','redo-2',tr('redo'),!state.history.canRedo)+
    iconButton('rename','pencil',tr('rename'))+iconButton('save','save',tr('save'),state.saving||!state.dirty);
  const toolbar=renderComposerWorkbar({kind:'edit-video',tabs:state.tabs,activeId:work?.id||'',newAttributes:'data-ev-action="new"',openAttributes:'data-ev-action="open"',
    tabAttributes:id=>'data-ev-action="open-work" data-ev-id="'+esc(id)+'"',closeAttributes:id=>'data-ev-action="close-work" data-ev-id="'+esc(id)+'"',toolsHtml:work?tools:'',disabled:state.loading||state.importing});
  if(!work)return renderVideoEditHome(state);
  return toolbar+'<section class="ev-workspace"><header class="studio-heading"><div><h1>'+esc(tr('title'))+'</h1><span class="studio-kicker">EDIT / VIDEO</span></div><p>'+esc(tr('description'))+'</p></header>'+
    '<div class="ev-layout'+(state.collapsed?' is-collapsed':'')+'" data-ev-layout><aside class="ev-settings panel" data-ev-settings><header class="ev-panel-header"><h2>'+esc(tr('settings'))+'</h2>'+iconButton('collapse','chevron-left',tr('collapse'))+'</header>'+
    '<button class="ev-expand" type="button" data-ev-action="collapse" title="'+esc(tr('expand'))+'" aria-label="'+esc(tr('expand'))+'"><span aria-hidden="true">›</span><span>'+esc(tr('settings'))+'</span></button>'+
    '<div class="ev-settings-scroll"><section class="ev-source"><strong>'+esc(work.source?.name||tr('source'))+'</strong><small>'+esc(tr('sourceSize',{width:work.source?.width||'—',height:work.source?.height||'—',duration:Number(work.source?.duration||0).toFixed(2)}))+'</small><div class="ev-buttons">'+button('source-assets',tr('assets'))+button('source-file',tr('file'))+'</div></section>'+
    renderVideoEditSettings(state)+'</div></aside><div class="composer-region-splitter ev-splitter" data-ev-splitter aria-label="'+esc(tr('settings'))+'"></div>'+
    '<section class="ev-preview panel"><header class="ev-panel-header"><div class="ev-compare">'+['before','edit','after'].map(mode=>'<button class="button" type="button" data-ev-action="'+mode+'" aria-pressed="'+(state.compare===mode)+'">'+esc(tr(mode==='before'?'original':mode==='edit'?'editPreview':'processed'))+'</button>').join('')+'</div><div class="ev-preview-tools">'+iconButton('larger','scan',tr('viewLarger'))+'</div></header>'+
    '<div class="ev-direct-tools" data-ev-direct-tools><div class="ev-buttons">'+button('move-tool',tr('arrangeOnVideo'))+button('crop-tool',tr('cropOnVideo'))+'</div><span data-ev-tool-help></span></div><p class="ev-live-notice" data-ev-preview-status></p>'+
    '<div class="ev-video-stage" data-ev-stage></div><div class="ev-player-error" role="status" data-ev-player-error hidden></div>'+
    '<footer class="ev-preview-footer"><div class="ev-field-row">'+timeInput('preview-start',tr('previewStart'),state.previewStart)+timeInput('preview-duration',tr('previewDuration'),state.previewDuration)+'</div><p class="ev-help">'+esc(tr('actualPreview'))+'</p><div class="ev-result-actions" data-ev-result-actions></div></footer></section></div>'+
    '<div class="ev-message" role="alert" data-ev-error hidden></div><div class="ev-message" role="status" data-ev-recovery hidden></div>'+
    '<footer class="ev-action-dock"><div><span data-ev-save-state></span><small>'+esc(tr('keepOriginal'))+'</small></div><div class="ev-job-progress" data-ev-progress hidden><span data-ev-progress-label></span><progress max="1"></progress>'+button('stop',tr('stop'))+'</div><div class="ev-buttons">'+button('preview',tr('preview'))+button('export',tr('export'),{primary:true})+'</div></footer></section>';
}

export function videoEditResultState(state){
  const result=state.job?.result;
  const current=videoEditFingerprint({sourceId:state.work?.sourceId,settings:state.draft});
  const sourceUrl=result&&/^[A-Za-z0-9_-]{1,200}$/.test(state.job?.sourceId||'')?'/api/edit-video/sources/'+encodeURIComponent(state.job.sourceId)+'/file':videoEditMediaUrl(state.work?.source?.url);
  return {result,url:videoEditMediaUrl(result?.url),stale:Boolean(state.jobSettings&&current!==state.jobSettings),sourceUrl};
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
