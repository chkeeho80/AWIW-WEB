import {videoEditFieldValue,videoEditMediaUrl,videoEditCaptionCues,videoEditRenderFingerprint,videoEditResultDimensionsMatch} from './edit-video-state.js';
import {workEscape as esc} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {renderIcon} from './icons.js';
import {videoUpscaleOutputSize} from './video-upscale-size.js';
import {t} from './i18n.js';
import './locales/edit-video.js';

const number=value=>Number.isFinite(Number(value))?Number(value):0;
const round=value=>Math.round(value*1000)/1000;
const at=(object,path)=>String(path).split('.').reduce((value,key)=>value?.[key],object);
const tr=(key,values)=>t('editVideo.'+key,values);
const action=(name,label,extra='',primary=false)=>`<button type="button" class="button${primary?' primary':''}" data-ev-action="${name}" ${extra}>${esc(label)}</button>`;
const iconAction=(name,icon,label)=>renderComposerIconButton({icon,label,attributes:`data-ev-action="${name}"`,className:'composer-control-bare'});
const row=(...parts)=>'<div class="ev-field-row">'+parts.join('')+'</div>';
const heading=(text)=>'<h3 class="ev-group-label">'+esc(text)+'</h3>';
const controlHeading=(text,action)=>'<div class="ev-control-heading">'+heading(text)+action+'</div>';
const compactRow=(label,controls)=>'<div class="ev-compact-row">'+heading(label)+controls+'</div>';
const table=rows=>'<dl class="ev-value-table">'+rows.filter(([,value])=>value!==null&&value!==undefined&&value!=='').map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
const seconds=value=>Number.isFinite(Number(value))?round(Number(value))+tr('secondsSuffix'):'';
const bytes=value=>value>0?(value>=1024**3?(value/1024**3).toFixed(2)+' GB':(value/1024**2).toFixed(1)+' MB'):'';
const timeField=(name,label,value)=>`<label class="field ev-field"><span>${esc(label)}</span><input type="number" data-ev-${name} value="${esc(value)}" min="0" step="0.01"></label>`;

function input(path,label,value,{type='number',min,max,step='any',nullable=false,percent=false,rows=1,options,placeholder='',extra='',className=''}={}){
  const attributes=`data-ev-field="${path}"${nullable?' data-ev-nullable':''}${percent?' data-ev-percent':''} ${extra}`,display=percent?round(number(value)*100):value??'';
  const range=(min!==undefined?` min="${min}"`:'')+(max!==undefined?` max="${max}"`:'');
  const field=options?`<select ${attributes}>${options.map(([key,name])=>`<option value="${esc(key)}"${String(key)===String(value)?' selected':''}>${esc(name)}</option>`).join('')}</select>`:type==='textarea'?`<textarea ${attributes} rows="${rows}">${esc(value)}</textarea>`:`<input type="${type}" ${attributes} value="${esc(display)}"${range}${type==='number'?` step="${step}"`:''}${placeholder?` placeholder="${esc(placeholder)}"`:''}>`;
  return `<label class="field ev-field${type==='color'?' ev-field-color':''}${className?' '+esc(className):''}"><span>${esc(label)}</span>${type==='color'?`<span class="ev-color-control">${field}<output data-ev-color-value="${path}">${esc(String(value).toUpperCase())}</output></span>`:field}</label>`;
}
const percentInput=(path,label,value,options={})=>input(path,label,value,{percent:true,min:0,max:100,step:.1,...options});
const font=(path,value,fonts)=>input(path,tr('font'),value,{options:fonts.map(item=>[item.id,item.name])});
const toggle=(path,value,label,compact=false)=>`<label class="ev-toggle ev-switch">${compact?'':'<span>'+esc(label)+'</span>'}<input type="checkbox" data-ev-field="${path}"${value?' checked':''} aria-label="${esc(label)}"><span class="ev-switch-track" aria-hidden="true"></span></label>`;
const choice=(path,value,label,current,{type='string',icon=''}={})=>`<button type="button" class="ev-choice" data-ev-action="setting-choice" data-ev-path="${path}" data-ev-value="${esc(value??'')}" data-ev-value-type="${type}" aria-pressed="${current===value}">${icon?renderIcon(icon,{size:18}):''}<span>${esc(label)}</span></button>`;
const section=(id,body)=>`<section class="ev-section" data-ev-section="${id}"><div class="ev-section-body">${body}</div></section>`;
const card=(title,body,toggleMarkup='')=>`<section class="ev-setting-card"><header><h3>${esc(title)}</h3>${toggleMarkup}</header>${body}</section>`;

function adjustment(path,label,value,{min,max,base=0,scale=1,centered=false,unit='',step=.01}={}){
  const actual=number(value),display=round((actual-base)*scale),digits=path==='color.gamma'?actual.toFixed(2):(display>0?'+':'')+display;
  const attrs=`data-ev-field="${path}" data-ev-value-base="${base}" data-ev-value-scale="${scale}"`;
  const rangeValue=centered?(actual-base)/(actual<base?base-min:max-base)*100:display;
  const rangeAttrs=centered?`data-ev-centered-range data-ev-native-min="${min}" data-ev-native-max="${max}" min="-100" max="100" step="0.1"`:`min="${round((min-base)*scale)}" max="${round((max-base)*scale)}" step="${step*scale}"`;
  return `<label class="ev-slider-row"><span>${esc(label)}</span><span class="ev-slider-control${centered?' is-centered':''}"><input type="range" ${attrs} ${rangeAttrs} aria-label="${esc(label)}" value="${round(rangeValue)}"></span><span class="ev-slider-value"><input type="number" ${attrs} value="${display}" min="${round((min-base)*scale)}" max="${round((max-base)*scale)}" step="${step*scale}" aria-label="${esc(label)}"><output data-ev-adjustment-value="${path}" data-ev-value-base="${base}" data-ev-value-scale="${scale}" data-ev-unit="${esc(unit)}">${esc(digits+unit)}</output></span></label>`;
}

export function renderVideoEditOutputSummary(state){
  const value=state.draft,source=state.work?.source||{},width=value.canvas.width||Math.floor((source.width||0)/2)*2,height=value.canvas.height||Math.floor((source.height||0)/2)*2,scale=value.upscale?.enabled?2:1,end=value.trim.end??source.duration,duration=Math.max(0,(end||0)-value.trim.start);
  const applied=[];
  if(value.canvas.width||value.crop.x||value.crop.y||value.crop.width!==1||value.crop.height!==1||value.letterbox.enabled)applied.push(tr('frameTool'));
  if(value.title.enabled||value.watermark.enabled)applied.push(tr('textTool'));
  if(value.subtitles.enabled&&videoEditCaptionCues(value.subtitles.srt).length)applied.push(tr('captions'));
  if(value.colorTransform||value.color.brightness!==0||value.color.contrast!==1||value.color.saturation!==1||value.color.gamma!==1)applied.push(tr('colorTool'));
  if(source.hasAudio&&(value.audio.muted||value.audio.gainDb||value.audio.fadeIn||value.audio.fadeOut))applied.push(tr('audio'));
  if(value.upscale?.enabled)applied.push(tr('upscale'));
  const current=state.jobSettings===videoEditRenderFingerprint({sourceId:state.work?.sourceId,settings:value})&&videoEditResultDimensionsMatch(state);
  const output=value.upscale?.enabled?videoUpscaleOutputSize({width,height},value.upscale.target):{width:width*scale,height:height*scale};
  const outputSize=`${output.width} × ${output.height}`;
  return table([[tr('sizeShort'),width&&height?outputSize:''],[tr('durationShort'),duration?`${seconds(duration)} · ${round(value.trim.start)}–${round(end)}${tr('secondsSuffix')}`:''],[tr('appliedTools'),applied.join(' · ')||tr('none')],[tr('lastRenderSize'),current?bytes(state.job?.result?.bytes):'']]);
}

function sourceMetadata(source){
  const audio=source.hasAudio?[source.audioCodec?.toUpperCase(),source.audioSampleRate?round(source.audioSampleRate/1000)+' kHz':'',source.audioChannelLayout||source.audioChannels&&tr('channelCount',{count:source.audioChannels})].filter(Boolean).join(' · ')||tr('sourceAudioPresent'):tr('noSourceAudio');
  return table([[tr('sizeShort'),source.width&&source.height?source.width+' × '+source.height:''],[tr('durationShort'),source.duration?seconds(source.duration):''],[tr('fps'),source.fps?round(source.fps)+' fps':''],[tr('videoStream'),[source.codec?.toUpperCase(),source.videoBitrate?round(source.videoBitrate/1000000)+' Mbps':''].filter(Boolean).join(' · ')],[tr('audio'),source.id?audio:''],[tr('fileSize'),bytes(source.bytes)]]);
}

export function renderVideoEditInspector(state,{captionList}={}){
  const value=state.draft,source=state.work.source,fonts=state.capabilities?.fonts?.length?state.capabilities.fonts:[{id:'default',name:'Default'}],hasSource=Boolean(state.work.sourceId),poster=videoEditMediaUrl(source.posterUrl),logo=state.logo?.id===value.watermark.imageSourceId?state.logo:null;
  const sourcePanel=section('source',`${hasSource?`<div class="ev-source-card"><div class="ev-source-poster">${poster?`<img src="${esc(poster)}" alt="${esc(source.name||tr('source'))}">`:renderIcon('video',{size:30})}<span>${esc(seconds(source.duration))}</span></div><div class="ev-source-copy"><strong class="ev-source-name" title="${esc(source.name)}">${esc(source.name)}</strong><small class="ev-source-origin">${esc(tr(source.assetId?'sourceFromLibrary':'sourceFromFile'))}</small></div>${sourceMetadata(source)}</div>`:''}<div class="ev-source-toolbar"><span>${esc(tr(hasSource?'replaceSource':'chooseSource'))}</span><div>${iconAction('source-assets','video',tr('assets'))}${iconAction('source-file','folder-open',tr('file'))}</div></div>`);
  const trim=section('trim',heading(tr('trim'))+`<div class="ev-trim-fields"><div class="ev-trim-point">${input('trim.start',tr('start'),value.trim.start,{min:0,max:source.duration||3600,step:.01,className:'ev-inline-trim'})}${iconAction('trim-start-here','chevron-right',tr('setStartHere'))}</div><div class="ev-trim-point">${input('trim.end',tr('end'),value.trim.end,{nullable:true,min:0,max:source.duration||3600,step:.01,placeholder:source.duration?round(source.duration):'',className:'ev-inline-trim'})}${iconAction('trim-end-here','chevron-left',tr('setEndHere'))}</div></div>`);
  const ratio=value.canvas.width&&value.canvas.height?value.canvas.width/value.canvas.height:null,preset=ratio===null?'original':Math.abs(ratio-9/16)<.001?'portrait':Math.abs(ratio-16/9)<.001?'landscape':Math.abs(ratio-1)<.001?'square':'custom';
  const ratios=[['original','rectangle-vertical','originalRatio'],['portrait','rectangle-vertical','9:16'],['landscape','rectangle-horizontal','16:9'],['square','square','1:1'],['custom','scan','custom']].map(([key,icon,label])=>`<button class="ev-ratio-choice" type="button" data-ev-action="canvas-preset" data-ev-value="${key}" aria-pressed="${preset===key}">${renderIcon(icon,{size:20})}<span>${esc(label.includes(':')?label:tr(label))}</span></button>`).join('');
  const frame=section('frame',controlHeading(tr('canvas'),iconAction('reset-crop','rotate-ccw',tr('resetCrop')))+`<div class="ev-ratio-grid" role="group" aria-label="${esc(tr('canvas'))}">${ratios}</div>`+row(input('canvas.width',tr('width'),value.canvas.width,{min:64,max:4096,step:2,nullable:true,placeholder:source.width||''}),input('canvas.height',tr('height'),value.canvas.height,{min:64,max:4096,step:2,nullable:true,placeholder:source.height||''}))+compactRow(tr('fit'),`<div class="ev-choice-group" role="group" aria-label="${esc(tr('fit'))}">${choice('canvas.fit','contain',tr('contain'),value.canvas.fit)}${choice('canvas.fit','cover',tr('cover'),value.canvas.fit)}</div>`)+input('canvas.background',tr('background'),value.canvas.background,{type:'color',className:'ev-compact-row'})+heading(tr('crop'))+`<div class="ev-four-fields">${percentInput('crop.x',tr('left'),value.crop.x,{max:99})}${percentInput('crop.y',tr('top'),value.crop.y,{max:99})}${percentInput('crop.width',tr('cropWidth'),value.crop.width,{min:1})}${percentInput('crop.height',tr('cropHeight'),value.crop.height,{min:1})}</div>`);
  const bars=section('letterbox',card(tr('letterbox'),`<div class="ev-field-row ev-letterbox-inline">${percentInput('letterbox.size',tr('barSize'),value.letterbox.size,{max:45})}${input('letterbox.color',tr('color'),value.letterbox.color,{type:'color'})}</div>`,toggle('letterbox.enabled',value.letterbox.enabled,tr('letterbox'),true)));
  const title=section('title',card(tr('textTitle'),input('title.text',tr('text'),value.title.text,{type:'textarea',className:'ev-field-copy',extra:`aria-label="${esc(tr('textTitle'))}"`})+`<div class="ev-font-size-row ev-font-style-row">${font('title.font',value.title.font,fonts)}${input('title.fontSize',tr('fontSize'),value.title.fontSize,{min:8,max:256,step:1})}${input('title.color',tr('color'),value.title.color,{type:'color'})}</div><div class="ev-three-fields">${percentInput('title.x',tr('horizontalShort'),value.title.x)}${percentInput('title.y',tr('verticalShort'),value.title.y)}${percentInput('title.backgroundOpacity',tr('backgroundShort'),value.title.backgroundOpacity)}</div>`,toggle('title.enabled',value.title.enabled,tr('textTitle'),true)));
  const watermark=section('watermark',card(tr('watermark'),`<div class="ev-choice-group" role="group" aria-label="${esc(tr('watermark'))}">${choice('watermark.type','text',tr('textWatermark'),value.watermark.type)}${choice('watermark.type','image',tr('imageWatermark'),value.watermark.type)}</div><div data-ev-watermark-text${value.watermark.type!=='text'?' hidden':''}>${input('watermark.text',tr('text'),value.watermark.text,{type:'textarea',className:'ev-field-copy',extra:`aria-label="${esc(tr('watermark'))}"`})}<div class="ev-font-size-row ev-font-style-row">${font('watermark.font',value.watermark.font,fonts)}${input('watermark.fontSize',tr('fontSize'),value.watermark.fontSize,{min:8,max:256,step:1})}${input('watermark.color',tr('color'),value.watermark.color,{type:'color'})}</div></div><div data-ev-watermark-image${value.watermark.type!=='image'?' hidden':''}><div class="ev-reference-source">${videoEditMediaUrl(logo?.url)?`<img src="${esc(logo.url)}" alt="${esc(tr('selectedLogo'))}">`:renderIcon('image',{size:24})}<strong>${esc(logo?.name||tr('noLogo'))}</strong><div>${iconAction('logo-assets','image',tr('logoAssets'))}${iconAction('logo-file','folder-open',tr('logoFile'))}</div></div>${percentInput('watermark.width',tr('logoWidth'),value.watermark.width,{min:2})}</div><div class="ev-three-fields ev-watermark-position-fields">${adjustment('watermark.opacity',tr('opacity'),value.watermark.opacity,{min:0,max:1,scale:100,unit:'%',step:.01})}${percentInput('watermark.x',tr('horizontalShort'),value.watermark.x)}${percentInput('watermark.y',tr('verticalShort'),value.watermark.y)}</div>`,toggle('watermark.enabled',value.watermark.enabled,tr('watermark'),true)));
  const captions=section('captions',`<div class="ev-caption-tools">${toggle('subtitles.enabled',value.subtitles.enabled,tr('captions'))}<div class="ev-caption-file-actions">${iconAction('srt-editor','file',tr('srtAdvanced'))}${iconAction('srt-file','upload',tr('importSrt'))}</div></div><div data-ev-caption-list>${captionList(state)}</div><button class="button ev-caption-new" type="button" data-ev-action="new-caption">${renderIcon('plus',{size:14})}<span>${esc(tr('newCaption'))}</span></button><div class="ev-caption-draft" data-ev-caption-draft${!state.creatingCaption?' hidden':''}><strong data-ev-caption-selection hidden>${esc(tr('newCaption'))}</strong><div class="ev-caption-draft-fields">${timeField('caption-start',tr('captionStart'),state.caption.start)}${timeField('caption-end',tr('captionEnd'),state.caption.end)}<label class="field ev-field"><span>${esc(tr('captionText'))}</span><textarea data-ev-caption-text rows="1">${esc(state.caption.text)}</textarea></label>${iconAction('add-caption','check',tr('addCaption'))}</div><div class="ev-buttons" hidden>${action('update-caption',tr('updateCaption'))}${iconAction('delete-caption','trash-2',tr('deleteCaption'))}</div></div>`+heading(tr('captionStyle'))+`<div class="ev-font-size-row ev-font-style-row">${font('subtitles.font',value.subtitles.font,fonts)}${input('subtitles.fontSize',tr('fontSize'),value.subtitles.fontSize,{min:8,max:256,step:1})}${input('subtitles.color',tr('color'),value.subtitles.color,{type:'color'})}</div>`+input('subtitles.outline',tr('outline'),value.subtitles.outline,{min:0,max:8,step:1,className:'ev-compact-row'})+`<div class="ev-position-fields"><div data-ev-caption-margin${value.subtitles.position?' hidden':''}>${percentInput('subtitles.margin',tr('bottomMargin'),value.subtitles.margin,{max:40})}</div>${percentInput('subtitles.position.x',tr('horizontalShort'),value.subtitles.position?.x??.5)}${percentInput('subtitles.position.y',tr('verticalShort'),value.subtitles.position?.y??1-value.subtitles.margin)}${iconAction('reset-caption-position','rotate-ccw',tr('resetCaptionPosition'))}</div><dialog class="composer-work-dialog ev-srt-dialog" data-ev-srt-editor><header><h2>${esc(tr('srtAdvanced'))}</h2>${iconAction('dismiss','x',tr('cancel'))}</header>${input('subtitles.srt',tr('srt'),value.subtitles.srt,{type:'textarea',rows:12,extra:'spellcheck="false"'})}<footer>${action('dismiss',tr('doneCrop'))}</footer></dialog>`);
  const reference=state.reference,referencePoster=videoEditMediaUrl(reference?.posterUrl);
  const colors=section('color',controlHeading(tr('basicAdjustments'),iconAction('reset-color','rotate-ccw',tr('resetColor')))+adjustment('color.brightness',tr('brightness'),value.color.brightness,{min:-.5,max:.5,scale:100,centered:true})+adjustment('color.contrast',tr('contrast'),value.color.contrast,{min:.5,max:2,base:1,scale:100,centered:true})+adjustment('color.saturation',tr('saturation'),value.color.saturation,{min:0,max:2,base:1,scale:100,centered:true})+adjustment('color.gamma',tr('gamma'),value.color.gamma,{min:.5,max:2,base:0,scale:1})+(value.colorTransform?`<p class="ev-help" data-ev-match-applied>${esc(tr('matchApplied'))}</p>`:'')+card(tr('match'),`<div class="ev-reference-source">${referencePoster?`<img src="${esc(referencePoster)}" alt="${esc(tr('selectedReference'))}">`:renderIcon('video',{size:24})}<span><strong>${esc(reference?.name||tr('noReference'))}</strong><small>${esc(tr('reference'))}</small></span><div>${iconAction('reference-assets','video',tr('referenceAssets'))}${iconAction('reference-file','folder-open',tr('referenceFile'))}</div></div>`+row(timeField('source-time',tr('sourceTime'),state.matchSourceTime),timeField('reference-time',tr('referenceTime'),state.matchReferenceTime))+action('match',tr(state.matching?'matching':'analyzeMatch'),!reference||state.matching?'disabled':'')+`<div data-ev-match-proposal></div><p class="ev-help ev-match-caution">${esc(tr('matchWarning'))}</p>`));
  const audioDetails=[source.audioCodec?.toUpperCase(),source.audioSampleRate?round(source.audioSampleRate/1000)+' kHz':'',source.audioChannelLayout||source.audioChannels&&tr('channelCount',{count:source.audioChannels})].filter(Boolean).join(' · ');
  const audio=section('audio',`<div class="ev-audio-source">${renderIcon(source.hasAudio?'volume-2':'volume-x',{size:22})}<span><strong>${esc(tr(source.hasAudio?'sourceAudio':'noSourceAudio'))}</strong>${audioDetails?`<small>${esc(audioDetails)}</small>`:''}</span></div>`+toggle('audio.muted',value.audio.muted,tr('mute'))+adjustment('audio.gainDb',tr('volume'),value.audio.gainDb,{min:-60,max:24,centered:true,unit:' dB',step:.5})+row(input('audio.fadeIn',tr('fadeIn'),value.audio.fadeIn,{min:0,max:30,step:.1}),input('audio.fadeOut',tr('fadeOut'),value.audio.fadeOut,{min:0,max:30,step:.1}))+`<figure class="ev-audio-envelope"${source.hasAudio?'':' hidden'}><figcaption>${esc(tr('audioEnvelope'))}</figcaption><canvas data-ev-audio-envelope width="640" height="104" role="img" aria-label="${esc(tr('audioEnvelope'))}"></canvas></figure>`);
  const fpsOriginal=tr('originalRatio');
  const fpsCustom=input('output.fps',tr('customFps'),value.output.fps,{nullable:true,min:1,max:60,step:.001,placeholder:'fps',className:'ev-fps-custom',extra:`aria-label="${esc(tr('customFps'))}" title="${esc(tr('customFps'))}"`});
  const output=section('output',compactRow(tr('format'),`<div class="ev-choice-group ev-format-choices" role="group" aria-label="${esc(tr('format'))}">${choice('output.format','mp4','MP4 · H.264',value.output.format)}${choice('output.format','webm','WebM · VP9',value.output.format)}</div>`)+compactRow(tr('quality'),`<div class="ev-choice-group" role="group" aria-label="${esc(tr('quality'))}">${choice('output.quality','balanced',tr('balanced'),value.output.quality)}${choice('output.quality','high',tr('high'),value.output.quality)}</div>`)+compactRow(tr('fps'),`<div class="ev-choice-group ev-fps-choices" role="group" aria-label="${esc(tr('fps'))}">${choice('output.fps',null,fpsOriginal,value.output.fps,{type:'null'})}${[24,30,60].map(fps=>choice('output.fps',fps,String(fps),value.output.fps,{type:'number'})).join('')}${fpsCustom}</div>`)+card(tr('exportSummary'),`<div data-ev-output-summary>${renderVideoEditOutputSummary(state)}</div>`)+`<label class="field ev-field"><span>${esc(tr('saveFolder'))}</span><div class="ev-path"><input data-ev-folder value="${esc(state.folder||'')}" placeholder="${esc(state.capabilities?.outputDirectory||tr('automaticFolder'))}">${action('folder',tr('browseFolder'))}</div></label>`);
  return sourcePanel+trim+frame+bars+title+watermark+captions+colors+audio+`<div data-ev-upscale-controls></div>`+output;
}

// Relative numeric labels retain the renderer's real values. The range thumb
// uses each side's native span so neutral stays centered even for .5–2 contrast.
export function videoEditControlDisplay(element,value){
  if(value===null||value===undefined)return element.type==='range'?element.max:'';
  const base=number(element.dataset.evValueBase),scale=Number(element.dataset.evValueScale)||1;
  if(element.dataset.evCenteredRange!==undefined){const delta=number(value)-base,span=delta<0?base-number(element.dataset.evNativeMin):number(element.dataset.evNativeMax)-base;return String(round(span?delta/span*100:0));}
  if(element.dataset.evValueBase!==undefined||element.dataset.evValueScale!==undefined)return String(round((number(value)-base)*scale));
  return element.dataset.evPercent!==undefined?String(round(number(value)*100)):String(value);
}

export function videoEditControlValue(element){
  const value=videoEditFieldValue(element);
  if(value===null||value===undefined||typeof value!=='number')return value;
  const base=number(element.dataset.evValueBase);
  if(element.dataset.evCenteredRange!==undefined){const span=value<0?base-number(element.dataset.evNativeMin):number(element.dataset.evNativeMax)-base;return round(base+value/100*span);}
  return element.dataset.evValueBase!==undefined||element.dataset.evValueScale!==undefined?round(value/(Number(element.dataset.evValueScale)||1)+base):value;
}

export function videoEditAudioEnvelope(settings,sourceDuration,points=65){
  const start=Math.max(0,number(settings.trim.start)),end=settings.trim.end??sourceDuration,duration=Math.max(0,number(end)-start),audio=settings.audio;
  const fadeIn=Math.min(duration,number(audio.fadeIn)),fadeOut=Math.min(duration,number(audio.fadeOut)),gain=audio.muted?0:10**(number(audio.gainDb)/20);
  return {duration,gain,values:Array.from({length:points},(_,index)=>{const time=duration*index/(points-1);return gain*(fadeIn?Math.min(1,time/fadeIn):1)*(fadeOut?Math.min(1,Math.max(0,duration-time)/fadeOut):1);})};
}

function drawEnvelope(canvas,state){
  const envelope=videoEditAudioEnvelope(state.draft,state.work?.source?.duration||0),signature=JSON.stringify(envelope);
  if(canvas.dataset.evEnvelopeSignature===signature)return;
  canvas.dataset.evEnvelopeSignature=signature;
  const context=canvas.getContext?.('2d');if(!context)return;
  const width=canvas.width=640,height=canvas.height=104,pad=8,maximum=Math.max(1,envelope.gain),bottom=height-pad;
  const color=canvas.ownerDocument.defaultView?.getComputedStyle(canvas).color||'#79b4ff';
  context.clearRect(0,0,width,height);context.beginPath();
  envelope.values.forEach((value,index)=>{const x=pad+(width-pad*2)*index/(envelope.values.length-1),y=bottom-value/maximum*(height-pad*2);if(index)context.lineTo(x,y);else context.moveTo(x,y);});
  context.strokeStyle=color;context.lineWidth=2.5;context.stroke();context.lineTo(width-pad,bottom);context.lineTo(pad,bottom);context.closePath();context.fillStyle=color;context.globalAlpha=.12;context.fill();context.globalAlpha=1;
}

export function syncVideoEditControls(host,state){
  if(!host||!state.draft)return;
  for(const control of host.querySelectorAll('[data-ev-action="setting-choice"]')){
    const value=at(state.draft,control.dataset.evPath),expected=control.dataset.evValueType==='null'?null:control.dataset.evValueType==='number'?Number(control.dataset.evValue):control.dataset.evValue;
    control.setAttribute('aria-pressed',String(value===expected));
  }
  const canvas=state.draft.canvas,ratio=canvas.width&&canvas.height?canvas.width/canvas.height:null;
  const preset=ratio===null?'original':Math.abs(ratio-9/16)<.001?'portrait':Math.abs(ratio-16/9)<.001?'landscape':Math.abs(ratio-1)<.001?'square':'custom';
  for(const control of host.querySelectorAll('[data-ev-action="canvas-preset"]'))control.setAttribute('aria-pressed',String(control.dataset.evValue===preset));
  for(const output of host.querySelectorAll('[data-ev-adjustment-value]')){
    const path=output.dataset.evAdjustmentValue,value=at(state.draft,path),base=number(output.dataset.evValueBase),scale=Number(output.dataset.evValueScale)||1,display=round((number(value)-base)*scale);
    output.textContent=path==='color.gamma'?number(value).toFixed(2):(display>0?'+':'')+display+(output.dataset.evUnit||'');
  }
  for(const range of host.querySelectorAll('input[type="range"][data-ev-field]')){
    const displayed=Number(videoEditControlDisplay(range,at(state.draft,range.dataset.evField))),min=number(range.min),max=number(range.max);
    range.style.setProperty('--ev-adjustment-position',String(max>min?(displayed-min)/(max-min)*100:0)+'%');
  }
  for(const canvas of host.querySelectorAll('[data-ev-audio-envelope]'))drawEnvelope(canvas,state);
  const summary=host.querySelector('[data-ev-output-summary]');if(summary){const markup=renderVideoEditOutputSummary(state);if(summary.innerHTML!==markup)summary.innerHTML=markup;}
  const note=host.querySelector('[data-ev-context-note]');if(note){const key=state.compare==='edit'&&state.panel==='audio'?'audioPreviewShort':state.compare==='edit'&&state.panel==='color'?'previewColorShort':'';note.textContent=key?tr(key):'';}
  const direct=host.querySelector('[data-ev-direct-mode]');if(direct)direct.hidden=state.panel!=='frame'||state.compare!=='edit';
}
