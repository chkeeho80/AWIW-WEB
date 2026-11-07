import {t} from './i18n.js';
import {renderComposerWorkbar,renderSavedWorkRow,workEscape as esc} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {renderComposerStart} from './composer-start.js';
import {renderComposerRecentWorks} from './composer-recent.js';
import {renderComposerExecution} from './composer-execution.js';
import {renderIcon} from './icons.js';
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
  if(type==='color')input='<span class="ev-color-control">'+input+'<output data-ev-color-value="'+path+'">'+esc(String(value).toUpperCase())+'</output></span>';
  if(slider&&type==='number'&&Number.isFinite(min)&&Number.isFinite(max))input='<span class="ev-adjustment">'+input+'<input type="range"'+attrs+' aria-label="'+esc(label)+'" value="'+esc(displayed===''?max:displayed)+'" min="'+min+'" max="'+max+'" step="'+(step==='any'?(percent?0.1:0.01):step)+'"></span>';
  return '<label class="field ev-field"><span>'+esc(label)+'</span>'+input+'</label>';
}
const row=(...parts)=>'<div class="ev-field-row">'+parts.join('')+'</div>';
const section=(id,label,content)=>'<section class="ev-section" data-ev-section="'+id+'" aria-label="'+esc(label)+'"><div class="ev-section-body">'+content+'</div></section>';
const percent=(path,label,value,options={})=>field(path,label,value,{percent:true,min:0,max:100,step:.1,slider:true,...options});
const font=(path,value,fonts)=>field(path,tr('font'),value,{options:fonts.map(item=>[item.id,item.name])});
const enabled=(path,value)=>field(path,tr('enable'),value,{type:'checkbox'});
const positions=(prefix,value)=>'<details class="ev-advanced"><summary>'+esc(tr('positionNumbers'))+'</summary>'+row(percent(prefix+'.x',tr('x'),value.x),percent(prefix+'.y',tr('y'),value.y))+'</details>';
const timeInput=(name,label,value)=>'<label class="field ev-field"><span>'+esc(label)+'</span><input type="number" data-ev-'+name+' value="'+esc(value)+'" min="0" step="0.01"></label>';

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
  const color=['brightness','contrast','saturation','gamma'].filter(key=>value.color[key]!==defaults.color?.[key]).map(key=>tr(key)+' '+value.color[key]);
  if(value.colorTransform)color.push(tr('match'));
  const sound=[value.audio.muted?tr('mute'):(value.audio.gainDb>0?'+':'')+value.audio.gainDb+' dB'];
  if(value.audio.fadeIn)sound.push(tr('fadeIn')+' '+value.audio.fadeIn+'s');if(value.audio.fadeOut)sound.push(tr('fadeOut')+' '+value.audio.fadeOut+'s');
  return [
    {id:'frame',label:tr('frameTool'),value:frame.join(' · '),changed:['canvas','crop','letterbox'].some(changed)},
    {id:'text',label:tr('textTool'),value:text.join(' · ')||tr('off'),changed:['title','watermark'].some(changed),off:!text.length},
    {id:'captions',label:tr('captions'),value:value.subtitles.enabled&&cueCount?tr('captionCount',{count:cueCount})+' · '+value.subtitles.fontSize+'px':tr('off'),changed:changed('subtitles'),off:!value.subtitles.enabled||!cueCount},
    {id:'color',label:tr('colorTool'),value:color.join(' · ')||tr('off'),changed:changed('color')||Boolean(value.colorTransform),off:!color.length},
    {id:'audio',label:tr('audio'),value:!source.id?tr('off'):source.hasAudio===false?tr('noSourceAudio'):sound.join(' · '),changed:changed('audio'),off:source.hasAudio!==true||value.audio.muted},
    {id:'upscale',label:tr('upscale'),value:tr('unavailableFeature'),changed:false,off:true,disabled:true},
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
  return '<button class="ev-last-render" type="button" data-ev-action="after" aria-pressed="'+(state.compare==='after')+'" title="'+esc(tr('actualPreview'))+'">'+renderIcon('video',{size:20})+'<span><strong>'+esc(tr('lastRender'))+'</strong><small>'+esc([size,duration].filter(Boolean).join(' · '))+'</small></span></button>'+(stale?'<p class="ev-help is-stale">'+esc(tr('stale'))+'</p>':'');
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
  const value=state.draft,source=state.work.source,fonts=state.capabilities?.fonts?.length?state.capabilities.fonts:[{id:'default',name:'Default'}],f=field;
  const trim=section('trim',tr('trim'),'<details class="ev-advanced"><summary title="'+esc(tr('trimOnTimeline'))+'">'+esc(tr('trimNumbers'))+'</summary>'+row(f('trim.start',tr('start'),value.trim.start,{min:0,max:source.duration,step:.01}),f('trim.end',tr('end'),value.trim.end,{nullable:true,min:0,max:source.duration,step:.01}))+'<div class="ev-buttons">'+button('trim-start-here',tr('setStartHere'))+button('trim-end-here',tr('setEndHere'))+'</div></details>');
  const frame=section('frame',tr('frame'),
    '<label class="field ev-field"><span>'+esc(tr('canvas'))+'</span><select data-ev-canvas><option value="original"'+(!value.canvas.width?' selected':'')+'>'+esc(tr('sameSize'))+'</option><option value="portrait">'+esc(tr('portrait'))+'</option><option value="landscape">'+esc(tr('landscape'))+'</option><option value="square">'+esc(tr('square'))+'</option><option value="custom"'+(value.canvas.width?' selected':'')+'>'+esc(tr('custom'))+'</option></select></label>'+
    '<details class="ev-advanced"><summary>'+esc(tr('customSize'))+'</summary>'+row(f('canvas.width',tr('width'),value.canvas.width,{min:64,max:4096,step:2,nullable:true}),f('canvas.height',tr('height'),value.canvas.height,{min:64,max:4096,step:2,nullable:true}))+'</details>'+
    row(f('canvas.fit',tr('fit'),value.canvas.fit,{options:[['contain',tr('fitInside')],['cover',tr('fillFrame')]]}),f('canvas.background',tr('background'),value.canvas.background,{type:'color'}))+
    '<div class="ev-buttons">'+button('crop-tool',tr('cropOnVideo'))+button('move-tool',tr('doneCrop'))+button('reset-crop',tr('resetCrop'))+'</div>'+
    '<details class="ev-advanced"><summary>'+esc(tr('cropNumbers'))+'</summary>'+row(percent('crop.x',tr('left'),value.crop.x,{max:99}),percent('crop.y',tr('top'),value.crop.y,{max:99}))+row(percent('crop.width',tr('cropWidth'),value.crop.width,{min:1}),percent('crop.height',tr('cropHeight'),value.crop.height,{min:1}))+'</details>');
  const bars=section('letterbox',tr('letterbox'),enabled('letterbox.enabled',value.letterbox.enabled)+row(percent('letterbox.size',tr('barSize'),value.letterbox.size,{max:45}),f('letterbox.color',tr('color'),value.letterbox.color,{type:'color'})),{enabled:value.letterbox.enabled});
  const title=section('title',tr('textTitle'),enabled('title.enabled',value.title.enabled)+f('title.text',tr('text'),value.title.text,{type:'textarea',rows:2})+
    font('title.font',value.title.font,fonts)+f('title.fontSize',tr('fontSize'),value.title.fontSize,{min:8,max:256,step:1,slider:true})+positions('title',value.title)+
    row(f('title.color',tr('color'),value.title.color,{type:'color'}),percent('title.backgroundOpacity',tr('titleBackground'),value.title.backgroundOpacity)),{enabled:value.title.enabled});
  const logo=state.logo?.id===value.watermark.imageSourceId?state.logo:null,logoName=logo?.name||value.watermark.imageSourceId||tr('noLogo');
  const watermark=section('watermark',tr('watermark'),enabled('watermark.enabled',value.watermark.enabled)+
    f('watermark.type',tr('watermark'),value.watermark.type,{options:[['text',tr('textWatermark')],['image',tr('imageWatermark')]]})+
    '<div data-ev-watermark-text'+(value.watermark.type!=='text'?' hidden':'')+'>'+f('watermark.text',tr('text'),value.watermark.text,{type:'textarea',rows:2})+
    font('watermark.font',value.watermark.font,fonts)+f('watermark.fontSize',tr('fontSize'),value.watermark.fontSize,{min:8,max:256,step:1,slider:true})+f('watermark.color',tr('color'),value.watermark.color,{type:'color'})+'</div>'+
    '<div data-ev-watermark-image'+(value.watermark.type!=='image'?' hidden':'')+'><div class="ev-source-chip">'+(videoEditMediaUrl(logo?.url)?'<img src="'+esc(logo.url)+'" alt="'+esc(tr('selectedLogo'))+'">':'')+'<span>'+esc(logoName)+'</span></div><div class="ev-buttons">'+button('logo-assets',tr('logoAssets'))+button('logo-file',tr('logoFile'))+'</div>'+percent('watermark.width',tr('logoWidth'),value.watermark.width,{min:2})+'</div>'+
    positions('watermark',value.watermark)+percent('watermark.opacity',tr('opacity'),value.watermark.opacity),{enabled:value.watermark.enabled});
  const captions=section('captions',tr('captions'),'<div class="ev-caption-tools">'+enabled('subtitles.enabled',value.subtitles.enabled)+button('srt-file',tr('importSrt'))+'</div><div data-ev-caption-list>'+renderVideoEditCaptionList(state)+'</div><button class="button ev-caption-new" type="button" data-ev-action="new-caption">'+renderIcon('plus',{size:14})+'<span>'+esc(tr('newCaption'))+'</span></button><div class="ev-caption-draft" data-ev-caption-draft'+(!state.creatingCaption?' hidden':'')+'><strong data-ev-caption-selection hidden>'+esc(tr('newCaption'))+'</strong>'+
    '<div class="ev-caption-draft-fields">'+timeInput('caption-start',tr('captionStart'),state.caption.start)+timeInput('caption-end',tr('captionEnd'),state.caption.end)+
    '<label class="field ev-field"><span>'+esc(tr('captionText'))+'</span><textarea data-ev-caption-text rows="1">'+esc(state.caption.text)+'</textarea></label>'+iconButton('add-caption','check',tr('addCaption'))+'</div>'+
    '<div class="ev-buttons" hidden>'+button('update-caption',tr('updateCaption'))+iconButton('delete-caption','trash-2',tr('deleteCaption'))+'</div></div><div class="ev-inspector-divider"></div>'+
    '<div class="ev-caption-style-row">'+font('subtitles.font',value.subtitles.font,fonts)+f('subtitles.fontSize',tr('fontSize'),value.subtitles.fontSize,{min:8,max:256,step:1})+'</div>'+row(f('subtitles.outline',tr('outline'),value.subtitles.outline,{min:0,max:8,step:1,slider:true}),f('subtitles.color',tr('color'),value.subtitles.color,{type:'color'}))+
    '<details class="ev-advanced"><summary>'+esc(tr('positionNumbers'))+'</summary>'+row(percent('subtitles.position.x',tr('x'),value.subtitles.position?.x??.5),percent('subtitles.position.y',tr('y'),value.subtitles.position?.y??1-value.subtitles.margin))+
    '<div data-ev-caption-margin'+(value.subtitles.position?' hidden':'')+'>'+percent('subtitles.margin',tr('bottomMargin'),value.subtitles.margin,{max:40})+'</div>'+button('reset-caption-position',tr('resetCaptionPosition'))+'</details>'+
    '<details class="ev-advanced"><summary>'+esc(tr('srtAdvanced'))+'</summary>'+f('subtitles.srt',tr('srt'),value.subtitles.srt,{type:'textarea',rows:5,extra:'spellcheck="false"'})+'</details>',{enabled:value.subtitles.enabled});
  const colors=section('color',tr('basicColor'),f('color.brightness',tr('brightness'),value.color.brightness,{min:-.5,max:.5,step:.01,slider:true})+f('color.contrast',tr('contrast'),value.color.contrast,{min:.5,max:2,step:.01,slider:true})+
    f('color.saturation',tr('saturation'),value.color.saturation,{min:0,max:2,step:.01,slider:true})+f('color.gamma',tr('gamma'),value.color.gamma,{min:.5,max:2,step:.01,slider:true})+
    (value.colorTransform?'<p class="ev-help" data-ev-match-applied>'+esc(tr('matchApplied'))+'</p>':'')+button('reset-color',tr('resetColor'))+
    '<details class="ev-match"><summary title="'+esc(tr('matchHelp'))+'">'+esc(tr('match'))+'</summary><div class="ev-source-chip"><span>'+esc(state.reference?.name||tr('noReference'))+'</span></div>'+
    '<div class="ev-buttons">'+button('reference-assets',tr('referenceAssets'))+button('reference-file',tr('referenceFile'))+'</div>'+
    row(timeInput('source-time',tr('sourceTime'),state.matchSourceTime),timeInput('reference-time',tr('referenceTime'),state.matchReferenceTime))+
    button('match',tr(state.matching?'matching':'analyzeMatch'),{disabled:!state.reference||state.matching})+'<div data-ev-match-proposal></div></details>');
  const audio=section('audio',tr('audio'),f('audio.muted',tr('mute'),value.audio.muted,{type:'checkbox'})+f('audio.gainDb',tr('volume'),value.audio.gainDb,{min:-60,max:24,step:.5,slider:true})+
    row(f('audio.fadeIn',tr('fadeIn'),value.audio.fadeIn,{min:0,max:30,step:.1,slider:true}),f('audio.fadeOut',tr('fadeOut'),value.audio.fadeOut,{min:0,max:30,step:.1,slider:true})));
  const output=section('output',tr('output'),row(f('output.format',tr('format'),value.output.format,{options:[['mp4','MP4'],['webm','WebM']]}),f('output.quality',tr('quality'),value.output.quality,{options:[['balanced',tr('balanced')],['high',tr('high')]]}))+
    f('output.fps',tr('fps'),value.output.fps,{nullable:true,min:1,max:60,step:1})+
    '<label class="field ev-field"><span>'+esc(tr('saveFolder'))+'</span><div class="ev-path"><input data-ev-folder value="'+esc(state.folder||'')+'" placeholder="'+esc(state.capabilities?.outputDirectory||tr('automaticFolder'))+'">'+button('folder',tr('browseFolder'))+'</div></label>');
  return trim+frame+bars+title+watermark+captions+colors+audio+output;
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
    '<div class="ev-result-actions" data-ev-result-actions></div>'+button('stop',tr('stop'),{extra:'hidden'})+button('preview',tr('preview'))+button('export',tr('export'),{primary:true})
  }).replace('data-composer-measurement','data-composer-measurement data-ev-progress-label');
  return toolbar+'<section class="ev-workspace edit-workbench" data-edit-layout="v2"><div class="edit-workbench-body"><div class="ev-message" role="alert" data-ev-error hidden></div><div class="ev-message" role="status" data-ev-recovery hidden></div>'+
    '<div class="ev-layout edit-workbench-panel'+(state.collapsed?' is-collapsed':'')+'" data-ev-layout data-ev-workbench="summary"><aside class="ev-settings panel" data-ev-settings><nav class="ev-tool-grid" aria-label="'+esc(tr('editTools'))+'">'+navigation.map(([key,icon,label])=>'<button type="button" data-ev-action="select-tool" data-ev-panel="'+key+'" data-ev-tool-changed="'+Boolean(changedById.get(key))+'" aria-pressed="'+(state.panel===key)+'"'+(key==='upscale'?' disabled title="'+esc(tr('unavailableFeature'))+'"':'')+'>'+renderIcon(icon,{size:18})+'<span>'+esc(tr(label))+'</span></button>').join('')+'</nav><header class="ev-panel-header"><h2 data-ev-inspector-title>'+esc(tr('frame'))+'</h2><div class="ev-inspector-tabs" data-ev-inspector-tabs></div>'+iconButton('collapse','chevron-left',tr('collapse'))+'</header>'+
    '<button class="ev-expand" type="button" data-ev-action="collapse" title="'+esc(tr('expand'))+'" aria-label="'+esc(tr('expand'))+'"><span aria-hidden="true">›</span><span>'+esc(tr('settings'))+'</span></button>'+
    '<div class="ev-settings-scroll"><section class="ev-source" data-ev-section="source" title="'+esc(tr('sourceHelp'))+'">'+renderVideoEditSourceActions({primary:!work.sourceId})+'</section>'+
    renderVideoEditSettings(state)+'</div></aside><div class="composer-region-splitter ev-splitter" data-ev-splitter aria-label="'+esc(tr('settings'))+'"></div>'+
    '<section class="ev-preview panel"><header class="ev-panel-header"><div class="ev-canvas-heading"><h1>'+esc(tr('title'))+'</h1><div class="ev-compare">'+['edit','after','split','before'].map(mode=>'<button class="button" type="button" data-ev-action="'+mode+'" aria-pressed="'+(state.compare===mode)+'">'+esc(tr(mode==='before'?'original':mode==='edit'?'editPreview':mode==='split'?'splitComparison':'processed'))+'</button>').join('')+'</div></div><div class="ev-preview-tools"><span class="ev-stale-chip" data-ev-result-stale hidden>'+esc(tr('previewStale'))+'</span><span class="ev-view-badge" data-ev-view-badge></span>'+iconButton('preview-help','circle-info',tr('previewHelp'),false,'data-ev-preview-status')+iconButton('larger','scan',tr('viewLarger'))+'</div></header>'+
    '<div class="ev-video-stage" data-ev-stage></div><div class="ev-player-error" role="status" data-ev-player-error hidden></div>'+
    '<div class="ev-timing"><div data-ev-timeline></div></div></section><aside class="ev-summary" aria-label="'+esc(tr('appliedEdits'))+'"><header><h2>'+esc(tr('appliedEdits'))+'</h2></header><div class="ev-summary-rows">'+renderEditSummary(state)+'</div><section class="ev-preview-card"><h3>'+esc(tr('preview'))+'</h3><div data-ev-preview-receipt>'+renderVideoEditPreviewReceipt(state)+'</div><div class="ev-preview-range-inline"><div class="ev-field-row">'+timeInput('preview-start',tr('previewStartShort'),state.previewStart)+timeInput('preview-duration',tr('previewDurationShort'),state.previewDuration)+'</div></div></section></aside></div></div>'+footer+'</section>';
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
