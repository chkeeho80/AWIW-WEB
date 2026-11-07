import { videoComposerCatalog, videoComposerModelRecipes, videoComposerInputModes } from './composer-video-models.js';
import { videoDurationOptions, videoFrameLimits, videoFpsLimits } from './composer-video-duration.js';
import { videoDecodingSelection } from './composer-video-decoding.js';
import { composerOutputText, renderComposerOutputSettings } from './composer-output-settings.js';

// Presentation only: the composer owns drafts, projects and generation requests.
export function videoGenerationView({ draft: d, recipe: r, catalog, scene, controls, modelFields, modelChoice, source, lastSource, references = '', referenceSummary = '', guideSource = '', audio, audioModels = '', loras, recommendation, lengthGuidance, storageWarning, samplingInfo, modelActions = '', runtimeSettings, outputFolder, disabled, tr, esc, button, number, check, choices }) {
  const limits = { ...r?.limits, frames: videoFrameLimits(r, d), fps: videoFpsLimits(r, d) }, duration = videoDurationOptions(r, d);
  const nativeRange = r?.durationLimits?.scope === 'technical-node-range' || ['ltx23', 'wan22'].includes(r?.family || ({ ltx23: 'ltx23', 'wan22-i2v': 'wan22' })[r?.id]);
  const recipes = videoComposerModelRecipes(videoComposerCatalog(catalog)), modes = videoComposerInputModes(r, catalog);
  const groups = ['available', 'chooseModelFiles', 'setup'].map(group => {
    const list = recipes.filter(item => (!item.available ? 'setup' : item.setupRequired ? 'chooseModelFiles' : 'available') === group);
    return list.length ? `<optgroup label="${tr(group)}">${list.map(item => `<option value="${esc(item.id)}"${item.id === d.recipeId || d.recipeId === 'minimax-h3-ref2va' && item.id === 'minimax-h3' ? ' selected' : ''}>${esc(item.name || item.id)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const missing = [...(r?.missingNodes || []), ...(r?.requirements || []).filter(item => typeof item === 'string' || item?.available === false || item?.missing).map(item => typeof item === 'string' ? item : item.label || item.name || item.role || item.kind)].filter(Boolean);
  const missingModel = r && (!r.available || modelChoice.current.missingFields.length);
  const externalLink=(url,label)=>{try{const parsed=new URL(url);return parsed.protocol==='https:'?`<a href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`:'';}catch{return '';}};
  const setupLinks=missingModel&&r?.family==='h3'?`<div class="cv-model-downloads"><strong>${tr('downloadModels')}</strong>${Object.entries(r.modelFiles||{}).filter(([key])=>key!=='audioVae'||d.generateAudio).map(([key,file])=>externalLink(file.url,tr(({primary:'modelName',textEncoder:'encoderName',vae:'vaeName',audioVae:'audioVaeName'})[key]||'files'))).join('')}${externalLink(r.docsUrl||r.documentation,tr('modelGuide'))}${externalLink(r.license?.url,tr('modelLicense'))}${externalLink(r.license?.requestUrl,tr('individualLicense'))}</div>`:'';
  const fixedFps=limits.fps?.min>0&&limits.fps.min===limits.fps.max;
  const samplingProfiles=(r?.family==='h3'||r?.id==='minimax-h3')&&Array.isArray(r?.samplingProfiles)?r.samplingProfiles:[];
  const samplingId=d.samplingProfileId||'base',sampling=samplingProfiles.find(item=>item.id===samplingId);
  const decoding=videoDecodingSelection(r,d),decodingProfiles=r?.decodingProfiles||[];
  const decodingControls=decodingProfiles.length?`<div class="cv-stack" data-cv-decoding><label class="field"><span>${tr('decodingProfile')}</span><select data-cv-field="decodingProfileId">${!decoding.supported?`<option value="${esc(decoding.id)}" selected disabled>${esc(decoding.id)} · ${tr('missing')}</option>`:''}${decodingProfiles.map(item=>`<option value="${esc(item.id)}"${item.id===decoding.id?' selected':''}>${tr(item.id==='standard'?'decodingStandard':'decodingFast')}${item.id!=='standard'&&item.available===false?' · '+tr('setup'):''}</option>`).join('')}</select></label>${!decoding.supported?`<p class="cv-error cv-small">${tr('decodingUnavailable')}</p>`:''}${decoding.fast?`${decoding.missing?`<p class="cv-error cv-small">${tr('decodingMissing')}</p>`:''}${button('decoding-hub',tr(decoding.missing?'downloadDecoder':'decoderInHub'),{text:true})}`:''}</div>`:'';
  const missingSamplingLora=samplingProfiles.some(item=>item.loraRequired&&!item.matchingLoras?.length);
  const samplingControls=r?.id==='fasth3-omni'?`<div class="cv-stack" data-cv-sampling><span class="cv-tag">${esc(tr('fastSamplingHelp'))}</span><p class="cv-error cv-small" data-cv-sampling-reason${samplingInfo?.reason?'':' hidden'}>${esc(samplingInfo?.reason||'')}</p>${samplingInfo?.repairable?button('apply-sampling-profile',tr('applySamplingProfile'),{text:true}):''}</div>`:samplingProfiles.length?`<div class="cv-stack" data-cv-sampling><label class="field"><span>${tr('samplingProfile')}</span><select data-cv-field="samplingProfileId">${!sampling?`<option value="${esc(samplingId)}" selected disabled>${esc(samplingId)} · ${tr('missing')}</option>`:''}${samplingProfiles.map(item=>`<option value="${esc(item.id)}"${item.id===samplingId?' selected':''}${item.available===false?' disabled':''}>${esc(item.name||item.id)}${item.available===false?' · '+tr('samplingProfileUnavailable'):''}</option>`).join('')}</select></label><p class="cv-error cv-small" data-cv-sampling-reason${samplingInfo?.reason?'':' hidden'}>${esc(samplingInfo?.reason||'')}</p>${button('apply-sampling-profile',tr('applySamplingProfile'),{text:true,attributes:samplingInfo?.repairable?'':'hidden'})}${missingSamplingLora?button('sampling-hub',tr('prepareAcceleration'),{text:true}):''}</div>`:'';
  const inputCount = ['referenceSourceIds','referenceVideoSourceIds','referenceAudioSourceIds'].reduce((count,key)=>count+(d[key]?.length||0),0);
  const referenceMode=modes.includes('reference')?'reference':modes.includes('image')?'image':'';
  const sourcePanel = `${scene?.continuation ? `<section class="cv-section cv-scene-title"><p class="cv-muted">${tr('continuationHelp')}</p>${scene.staleContinuation ? `<p class="cv-error">${tr('staleContinuation')}</p>` : ''}${button('detach-continuation', tr('detachContinuation'))}${lastSource?`<div class="cv-ending-frame"><h2>${tr('endingImage')}</h2>${lastSource}</div>`:''}</section>` : d.mode === 'image' ? `<section class="cv-section cv-generation-source"><h2>${tr('source')}</h2><div data-cv-source>${source}</div>${lastSource?`<div class="cv-ending-frame"><h2>${tr('endingImage')}</h2>${lastSource}</div>`:''}</section>` : ''}
    ${d.mode === 'reference' ? references : ''}
    ${d.mode === 'reference' && guideSource ? `<section class="cv-section cv-generation-source"><h2>${tr('referenceGuide')}</h2>${guideSource}</section>` : ''}`;
  const promptPanel = `<section class="cv-section cv-generation-prompt studio-workarea-card">
      <header class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioWritingKicker')}</span></header>
      <label class="field"><span>${tr('prompt')}</span><textarea data-cv-field="prompt" maxlength="16000" placeholder="${tr('promptPlaceholder')}" required>${esc(d.prompt)}</textarea></label>
      <div data-cv-ai-assistant></div>
    </section>`;
  return `<fieldset class="cv-fields cv-inspector-fields"${disabled ? ' disabled' : ''}>
    <div class="creation-model-stack" data-composer-model-stack>
    <section class="cv-section cv-generation-model studio-workarea-card">
      <header class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioMaterialsKicker')}</span></header>
      <div class="cv-model-heading"><h2>${tr('model')}</h2><span class="cv-model-ready creation-model-readiness" data-ready="${modelChoice.current.ready?'true':'false'}" data-video-ready="${modelChoice.current.ready?'true':'false'}" role="status">${modelChoice.current.ready?'Ready':tr('chooseModelFiles')}</span><button type="button" class="button cv-model-settings-toggle" data-cv-action="open-settings" aria-haspopup="dialog" aria-label="${tr('allSettings')}" title="${tr('allSettings')}"><img class="icon" src="/public/icons/sliders-horizontal.svg" alt=""></button></div>
      <label class="field cv-model-selector"><span>${tr('model')}</span><select data-cv-field="recipeId" required>${!recipes.some(item => item.id === (d.recipeId === 'minimax-h3-ref2va' ? 'minimax-h3' : d.recipeId)) && d.recipeId ? `<option value="${esc(d.recipeId)}" selected disabled>${esc(d.recipeId)} · ${tr('missing')}</option>` : ''}${groups || `<option value="">${tr('noRecipes')}</option>`}</select></label>
      ${modes.length > 1 ? choices('mode', tr('mode'), modes.map(value => ({ value, label: tr(value === 'reference' ? r?.id==='fasth3-omni'?'multimodalReferenceVideo':'referenceVideo' : value === 'image' ? 'i2v' : 't2v') })), d.mode) : `<span class="cv-tag">${tr(d.mode === 'reference' ? r?.id==='fasth3-omni'?'multimodalReferenceVideo':'referenceVideo' : d.mode === 'image' ? 'i2v' : 't2v')}</span>`}

      ${samplingInfo?.reason ? `<p class="cv-error cv-small">${esc(samplingInfo.reason)}</p>` : ''}
      ${r && !r.available ? `<div class="cv-requirements"><strong>${tr('unavailable')}</strong>${r.reason ? `<p class="cv-muted">${esc(r.reason)}</p>` : ''}${missing.length && r.family !== 'h3' ? `<ul>${missing.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}${button('hub',tr('hub'))}</div>` : ''}${setupLinks}
      <div data-cv-storage-warning>${storageWarning}</div>
    </section>
    ${loras}
    </div>
    <section class="cv-section cv-generation-timing">
      <h2>${tr('timing')}</h2>
      <div class="field cv-timing-orientation"><span>${tr('orientation')}</span><div class="cv-workspace-switch cv-orientation" role="group" aria-label="${tr('orientation')}">${button('shape', tr('shapeLandscape'), { value: 'landscape', text: true, attributes: `aria-pressed="${d.width > d.height}"` })}${button('shape', tr('shapePortrait'), { value: 'portrait', text: true, attributes: `aria-pressed="${d.height > d.width}"` })}</div></div>
      <div class="cv-timing-row">${number('width', tr('width'), d.width, limits.width?.min || 256, limits.width?.max || 1280, limits.width?.step || 32)}${number('height', tr('height'), d.height, limits.height?.min || 256, limits.height?.max || 1280, limits.height?.step || 32)}</div>
      <div class="cv-timing-row">${number('duration', tr('seconds'), Number((d.frames / d.fps).toFixed(2)), duration.minSeconds ?? '', duration.inputMaxSeconds ?? duration.maxSeconds ?? '', 'any', !limits.frames || !limits.fps)}${fixedFps?`<label class="field"><span>${tr('fps')}</span><input type="number" data-cv-field="fps" value="${esc(d.fps)}" min="${limits.fps.min}" max="${limits.fps.max}" readonly aria-readonly="true"></label>`:number('fps', tr('fps'), d.fps, limits.fps?.min ?? '', limits.fps?.max ?? '', 1, !limits.fps)}</div>

    </section>
    ${audio ? `<section class="cv-section cv-generation-audio">${audio}</section>` : ''}
    ${renderComposerOutputSettings({className:'cv-section cv-generation-output',format:choices('output.format',composerOutputText('format'),['mp4','webm','avi','webp'].map(value=>({value,label:tr('format_'+value)})),d.output.format),folder:outputFolder||'',options:check('output.embedWorkflow',tr('embedWorkflow'),d.output.embedWorkflow),notes:`<p class="cv-muted cv-small" data-cv-output-format-help${d.output.format==='webp'?'':' hidden'}>${d.output.format==='webp'?tr('webpAudioHelp'):''}</p><p class="cv-muted cv-small" data-cv-workflow-help${d.output.format==='mp4'?' hidden':''}>${tr('workflowFormatHelp')}</p>`})}
  </fieldset>
  <fieldset class="cv-fields cv-prompt-fields" data-cv-prompt-fields${disabled ? ' disabled' : ''}>
    ${sourcePanel.trim()?`<details class="cv-dock-materials" data-cv-detail="references"><summary><span class="cv-materials-trigger"><img class="icon" src="/public/icons/plus.svg" alt=""><span>${tr(d.mode==='reference'?'addReferences':'addStartingImage')}</span></span>${referenceSummary}<span class="cv-reference-count">${d.mode==='reference'?`${inputCount} / ${d.recipeId==='fasth3-omni'?12:9}`:''}</span><img class="icon cv-materials-chevron" src="/public/icons/chevron-up.svg" alt=""></summary><div class="cv-dock-materials-body"><header class="cv-materials-heading"><h2>${tr(d.mode==='reference'?'referenceMaterials':'source')}</h2>${button('close-materials',tr('close'))}</header>${sourcePanel}</div></details>`:referenceMode?`<div class="cv-reference-entry">${button('reference-mode',tr(referenceMode==='reference'?'addReferences':'addStartingImage'),{value:referenceMode,disabled})}<span>${tr(referenceMode==='reference'?'referenceVideo':'i2v')}</span></div>`:''}
    <div class="video-direction-column cv-dock-direction">${promptPanel}</div>
  </fieldset>
  <dialog class="cv-settings-drawer cv-settings-modal" data-workbench-drawer aria-labelledby="cv-settings-title">
    <header class="cv-drawer-heading"><h2 id="cv-settings-title">${tr('allSettings')}</h2>${button('close-settings',tr('close'),{className:'composer-control-bare'})}</header>
    <div class="cv-drawer-body workbench-scroll" tabindex="0" aria-label="${tr('allSettings')}">
      <fieldset class="cv-settings-fields cv-settings-grid"${disabled ? ' disabled' : ''}>
        <section class="cv-settings-card cv-settings-wide"><header class="cv-settings-card-heading"><h3>${tr('files')}</h3><div>${r?.compatibilityNote ? `<span class="cv-settings-help" role="note" tabindex="0" title="${esc(r.compatibilityNote)}" aria-label="${esc(r.compatibilityNote)}"><img class="icon" src="/public/icons/circle-info.svg" alt=""></span>` : ''}<div data-cv-context>${modelActions}</div>${button('hub',tr('hub'),{text:true})}</div></header><div class="cv-model-files-grid">${modelFields}</div><div data-cv-model-choice>${modelChoice.html}</div></section>
        <section class="cv-settings-card"><h3>${tr('advanced')}</h3>${samplingControls}
          <div class="cv-sampling-values${r?.supportsCfg!==false?' cv-sampling-with-cfg':''}">${number('steps',tr('steps'),d.steps,sampling?.fixedSteps?sampling.steps:limits.steps?.min||2,sampling?.fixedSteps?sampling.steps:limits.steps?.max||60,1,false,sampling?.fixedSteps?'readonly aria-readonly="true"':'')}${r?.supportsCfg!==false?number('cfg',tr('cfg'),d.cfg,limits.cfg?.min??1,limits.cfg?.max||10,.1):''}${number('seed',tr('seed'),d.seed,0,Number.MAX_SAFE_INTEGER)}${check('random',tr('random'),d.random)}</div>
        </section>
        <section class="cv-settings-card"><h3>${tr('decodingAndAudio')}</h3>${decodingControls}${audioModels || `<p class="cv-muted cv-small">${tr('silentPreset')}</p>`}</section>
        <section class="cv-settings-card cv-settings-wide"><h3>${tr('runtimeOptions')}</h3><div class="cv-execution-settings">${runtimeSettings || ''}${recommendation || ''}</div></section>
        ${r?.supportsNegativePrompt!==false ? `<section class="cv-settings-card cv-settings-wide"><h3>${tr('negative')}</h3><textarea class="cv-negative" data-cv-field="negativePrompt" aria-label="${tr('negative')}" maxlength="16000" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></section>` : ''}
        <section class="cv-settings-card cv-settings-wide cv-duration-settings"><h3>${tr('durationDetails')}</h3>
          ${number('frames',tr('frames'),d.frames,limits.frames?.min??'',limits.frames?.max??'',limits.frames?.step||8,!limits.frames)}
          <div class="cv-stack"><p class="cv-muted cv-small" data-cv-frame-label>${tr(duration.current.valid?'frameCount':'requestedFrameCount', { frames: d.frames, seconds: Number((d.frames / d.fps).toFixed(2)) })}</p>
      <div class="cv-duration-controls"><p class="cv-muted cv-small" data-cv-duration-range>${duration.valid?tr(nativeRange?'nativeDurationInput':'supportedDuration',{min:Number(duration.minSeconds.toFixed(2)),max:Number(duration.maxSeconds.toFixed(2)),fps:d.fps}):tr('durationInputUnavailable')}</p><p class="cv-muted cv-small" data-cv-duration-adjustment role="status" hidden></p></div>
      <div class="cv-model-rules"><div class="cv-stack"><p class="cv-muted cv-small cv-timing-help">${!limits.frames||!limits.fps?tr('durationInputUnavailable'):fixedFps?tr('fixedFpsHelp',{fps:d.fps,step:limits.frames.step,offset:limits.frames.offset}):tr('fpsHelp')}</p>${limits.maxPixels?`<p class="cv-muted cv-small">${tr('resolutionLimit',{grid:limits.width.step,pixels:limits.maxPixels.toLocaleString(),edge:limits.width.max})}</p>`:''}${r?.durationNote&&limits.frames&&!nativeRange?`<p class="cv-muted cv-small" title="${esc(r.durationNote)}">${tr('durationRange',{min:Number((limits.frames.min/d.fps).toFixed(2)),max:Number((limits.frames.max/d.fps).toFixed(2))})}</p>`:''}</div></div>
      <div data-cv-length-guidance>${lengthGuidance||''}</div>
      ${r?.id==='fasth3-omni'?`<p class="cv-muted cv-small">${esc(tr('fastDurationHelp'))}</p>`:''}</div>
        </section>
        <section class="cv-settings-card cv-settings-wide cv-generation-controls"><label class="field"><span>${tr('sceneLabel')}</span><input data-cv-scene-name maxlength="100" value="${esc(scene?.name || '')}"${disabled ? ' disabled' : ''}></label>${controls}</section>
      </fieldset>
    </div>
    <footer class="cv-settings-footer">${button('close-settings',tr('settingsDone'),{primary:true})}</footer>
  </dialog>`;
}
