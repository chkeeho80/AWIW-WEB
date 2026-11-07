import { videoComposerCatalog, videoComposerModelRecipes, videoComposerInputModes } from './composer-video-models.js';
import { videoDurationOptions, videoFrameLimits, videoFpsLimits } from './composer-video-duration.js';
import { videoDecodingSelection } from './composer-video-decoding.js';

// Presentation only: the composer owns drafts, projects and generation requests.
export function videoGenerationView({ draft: d, recipe: r, catalog, scene, controls, modelFields, modelChoice, source, lastSource, references = '', referenceSummary = '', guideSource = '', audio, loras, recommendation, lengthGuidance, storageWarning, samplingInfo, runtimeSettings, outputFolder, disabled, tr, esc, button, number, check, choices }) {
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
  const decodingControls=decodingProfiles.length?`<div class="cv-stack" data-cv-decoding><label class="field"><span>${tr('decodingProfile')}</span><select data-cv-field="decodingProfileId">${!decoding.supported?`<option value="${esc(decoding.id)}" selected disabled>${esc(decoding.id)} · ${tr('missing')}</option>`:''}${decodingProfiles.map(item=>`<option value="${esc(item.id)}"${item.id===decoding.id?' selected':''}>${tr(item.id==='standard'?'decodingStandard':'decodingFast')}${item.id!=='standard'&&item.available===false?' · '+tr('setup'):''}</option>`).join('')}</select></label><p class="cv-muted cv-small">${tr(decoding.fast?'decodingFastHelp':'decodingStandardHelp')}</p>${!decoding.supported?`<p class="cv-error cv-small">${tr('decodingUnavailable')}</p>`:''}${decoding.fast?`${decoding.missing?`<p class="cv-error cv-small">${tr('decodingMissing')}</p>`:''}${button('decoding-hub',tr(decoding.missing?'downloadDecoder':'decoderInHub'),{text:true})}`:''}</div>`:'';
  const missingSamplingLora=samplingProfiles.some(item=>item.loraRequired&&!item.matchingLoras?.length);
  const samplingControls=r?.id==='fasth3-omni'?`<div class="cv-stack" data-cv-sampling><span class="cv-tag">${esc(tr('fastSamplingHelp'))}</span><p class="cv-error cv-small" data-cv-sampling-reason${samplingInfo?.reason?'':' hidden'}>${esc(samplingInfo?.reason||'')}</p>${samplingInfo?.repairable?button('apply-sampling-profile',tr('applySamplingProfile'),{text:true}):''}</div>`:samplingProfiles.length?`<div class="cv-stack" data-cv-sampling><label class="field"><span>${tr('samplingProfile')}</span><select data-cv-field="samplingProfileId">${!sampling?`<option value="${esc(samplingId)}" selected disabled>${esc(samplingId)} · ${tr('missing')}</option>`:''}${samplingProfiles.map(item=>`<option value="${esc(item.id)}"${item.id===samplingId?' selected':''}${item.available===false?' disabled':''}>${esc(item.name||item.id)}${item.available===false?' · '+tr('samplingProfileUnavailable'):''}</option>`).join('')}</select></label><p class="cv-muted cv-small">${tr('samplingProfileHelp')}</p><p class="cv-error cv-small" data-cv-sampling-reason${samplingInfo?.reason?'':' hidden'}>${esc(samplingInfo?.reason||'')}</p>${button('apply-sampling-profile',tr('applySamplingProfile'),{text:true,attributes:samplingInfo?.repairable?'':'hidden'})}${missingSamplingLora?button('sampling-hub',tr('prepareAcceleration'),{text:true}):''}</div>`:'';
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
    <div class="video-materials-column">
    <section class="cv-section cv-generation-model studio-workarea-card">
      <header class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioMaterialsKicker')}</span></header>
      <div class="cv-model-heading"><h2>${tr('model')}</h2><span class="cv-model-ready" data-video-ready="${modelChoice.current.ready?'true':'false'}">${tr(modelChoice.current.ready?'modelFilesReady':'chooseModelFiles')}</span><button type="button" class="button cv-model-settings-toggle" data-cv-action="open-settings" aria-haspopup="dialog" aria-label="${tr('allSettings')}" title="${tr('allSettings')}"><img class="icon" src="/public/icons/sliders-horizontal.svg" alt=""></button></div>
      <label class="field cv-model-selector"><span>${tr('model')}</span><select data-cv-field="recipeId" required>${!recipes.some(item => item.id === (d.recipeId === 'minimax-h3-ref2va' ? 'minimax-h3' : d.recipeId)) && d.recipeId ? `<option value="${esc(d.recipeId)}" selected disabled>${esc(d.recipeId)} · ${tr('missing')}</option>` : ''}${groups || `<option value="">${tr('noRecipes')}</option>`}</select></label>
      ${modes.length > 1 ? choices('mode', tr('mode'), modes.map(value => ({ value, label: tr(value === 'reference' ? r?.id==='fasth3-omni'?'multimodalReferenceVideo':'referenceVideo' : value === 'image' ? 'i2v' : 't2v') })), d.mode) : `<span class="cv-tag">${tr(d.mode === 'reference' ? r?.id==='fasth3-omni'?'multimodalReferenceVideo':'referenceVideo' : d.mode === 'image' ? 'i2v' : 't2v')}</span>`}
      <div data-cv-model-choice>${modelChoice.html}</div>${samplingControls}
      ${decodingControls?`<details class="cv-model-technical" data-cv-detail="model-technical"><summary>${tr('decodingProfile')}</summary><div class="cv-stack">${decodingControls}
      </div></details>`:''}
      ${r && !r.available ? `<div class="cv-requirements"><strong>${tr('unavailable')}</strong>${r.reason ? `<p class="cv-muted">${esc(r.reason)}</p>` : ''}${missing.length&&r.family!=='h3' ? `<ul>${missing.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}${button('hub', tr('hub'))}</div>` : ''}${setupLinks}
      <div data-cv-storage-warning>${storageWarning}</div>
    </section>
    </div>
    <div class="video-direction-column">
    <section class="cv-section cv-generation-timing">
      <h2>${tr('timing')}</h2>
      <div class="field cv-timing-orientation"><span>${tr('orientation')}</span><div class="cv-workspace-switch cv-orientation" role="group" aria-label="${tr('orientation')}">${button('shape', tr('shapeLandscape'), { value: 'landscape', text: true, attributes: `aria-pressed="${d.width > d.height}"` })}${button('shape', tr('shapePortrait'), { value: 'portrait', text: true, attributes: `aria-pressed="${d.height > d.width}"` })}</div></div>
      <div class="cv-timing-row">${number('width', tr('width'), d.width, limits.width?.min || 256, limits.width?.max || 1280, limits.width?.step || 32)}${number('height', tr('height'), d.height, limits.height?.min || 256, limits.height?.max || 1280, limits.height?.step || 32)}</div>
      <div class="cv-timing-row">${number('duration', tr('seconds'), Number((d.frames / d.fps).toFixed(2)), duration.minSeconds ?? '', duration.inputMaxSeconds ?? duration.maxSeconds ?? '', 'any', !limits.frames || !limits.fps)}${fixedFps?`<label class="field"><span>${tr('fps')}</span><input type="number" data-cv-field="fps" value="${esc(d.fps)}" min="${limits.fps.min}" max="${limits.fps.max}" readonly aria-readonly="true"></label>`:number('fps', tr('fps'), d.fps, limits.fps?.min ?? '', limits.fps?.max ?? '', 1, !limits.fps)}</div>
      <details class="cv-duration-details" data-cv-detail="duration-details"><summary>${tr('durationDetails')}</summary><div class="cv-stack"><p class="cv-muted cv-small" data-cv-frame-label>${tr(duration.current.valid?'frameCount':'requestedFrameCount', { frames: d.frames, seconds: Number((d.frames / d.fps).toFixed(2)) })}</p>
      <div class="cv-duration-controls"><p class="cv-muted cv-small" data-cv-duration-range>${duration.valid?tr(nativeRange?'nativeDurationInput':'supportedDuration',{min:Number(duration.minSeconds.toFixed(2)),max:Number(duration.maxSeconds.toFixed(2)),fps:d.fps}):tr('durationInputUnavailable')}</p><p class="cv-muted cv-small" data-cv-duration-adjustment role="status" hidden></p></div>
      <details class="cv-model-rules" data-cv-detail="model-rules"><summary>${tr('modelInputRules')}</summary><div class="cv-stack"><p class="cv-muted cv-small cv-timing-help">${!limits.frames||!limits.fps?tr('durationInputUnavailable'):fixedFps?tr('fixedFpsHelp',{fps:d.fps,step:limits.frames.step,offset:limits.frames.offset}):tr('fpsHelp')}</p>${limits.maxPixels?`<p class="cv-muted cv-small">${tr('resolutionLimit',{grid:limits.width.step,pixels:limits.maxPixels.toLocaleString(),edge:limits.width.max})}</p>`:''}${r?.durationNote&&limits.frames&&!nativeRange?`<p class="cv-muted cv-small" title="${esc(r.durationNote)}">${tr('durationRange',{min:Number((limits.frames.min/d.fps).toFixed(2)),max:Number((limits.frames.max/d.fps).toFixed(2))})}</p>`:''}</div></details>
      <div data-cv-length-guidance>${lengthGuidance||''}</div>
      ${r?.id==='fasth3-omni'?`<p class="cv-muted cv-small">${esc(tr('fastDurationHelp'))}</p>`:''}</div></details>
    </section>
    ${audio ? `<section class="cv-section cv-generation-audio"><h2>${tr('audio')}</h2>${audio}</section>` : ''}
    </div>
  </fieldset>
  <details class="cv-inspector-advanced" data-cv-detail="inspector-advanced"><summary><strong>${tr('advancedOptions')}</strong></summary><div class="cv-advanced-body"><fieldset class="cv-fields cv-advanced-fields"${disabled ? ' disabled' : ''}>${loras}${outputFolder?`<details class="cv-save-details" data-cv-detail="save-folder"><summary>${tr('saveFolder')}</summary>${outputFolder}</details>`:''}</fieldset></div></details>
  <fieldset class="cv-fields cv-prompt-fields" data-cv-prompt-fields${disabled ? ' disabled' : ''}>
    ${sourcePanel.trim()?`<details class="cv-dock-materials" data-cv-detail="references"><summary><span class="cv-materials-trigger"><img class="icon" src="/public/icons/plus.svg" alt=""><span>${tr(d.mode==='reference'?'addReferences':'addStartingImage')}</span></span>${referenceSummary}<span class="cv-reference-count">${d.mode==='reference'?`${inputCount} / ${d.recipeId==='fasth3-omni'?12:9}`:''}</span><img class="icon cv-materials-chevron" src="/public/icons/chevron-up.svg" alt=""></summary><div class="cv-dock-materials-body"><header class="cv-materials-heading"><h2>${tr(d.mode==='reference'?'referenceMaterials':'source')}</h2>${button('close-materials',tr('close'))}</header>${sourcePanel}</div></details>`:referenceMode?`<div class="cv-reference-entry">${button('reference-mode',tr(referenceMode==='reference'?'addReferences':'addStartingImage'),{value:referenceMode,disabled})}<span>${tr(referenceMode==='reference'?'referenceVideo':'i2v')}</span></div>`:''}
    <div class="video-direction-column cv-dock-direction">${promptPanel}</div>
  </fieldset>
  <dialog class="cv-settings-drawer" data-workbench-drawer aria-labelledby="cv-settings-title">
    <header class="cv-drawer-heading"><div><p>${tr('createVideo')}</p><h2 id="cv-settings-title">${tr('allSettings')}</h2></div>${button('close-settings',tr('close'))}</header>
    <div class="cv-drawer-body workbench-scroll" tabindex="0" aria-label="${tr('allSettings')}">
    ${runtimeSettings || ''}
    <fieldset class="cv-settings-fields"${disabled ? ' disabled' : ''}>
    <section class="cv-section cv-generation-options">
      ${modelFields ? `<details data-cv-detail="models"${missingModel ? ' open' : ''}><summary>${tr('files')}</summary><div class="cv-stack">${modelFields}${r?.compatibilityNote ? `<p class="cv-muted cv-small">${esc(r.compatibilityNote)}</p>` : ''}${button('hub', tr('hub'))}</div></details>` : ''}
      ${r?.supportsNegativePrompt !== false ? `<details data-cv-detail="negative"><summary>${tr('negative')} <span data-cv-summary="negative">${tr(d.negativePrompt.trim() ? 'configured' : 'notSet')}</span></summary><textarea class="cv-negative" data-cv-field="negativePrompt" aria-label="${tr('negative')}" maxlength="16000" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></details>` : ''}
      <details data-cv-detail="sampling"><summary>${tr('advanced')} <span data-cv-summary="sampling">${esc(d.steps)} ${tr('steps')}${r?.supportsCfg!==false?' · '+esc(d.cfg)+' '+tr('cfg'):''}</span></summary><div class="cv-stack">
        <div class="${r?.supportsCfg===false?'cv-single':'cv-two'}">${number('steps', tr('steps'), d.steps, sampling?.fixedSteps?sampling.steps:limits.steps?.min || 2, sampling?.fixedSteps?sampling.steps:limits.steps?.max || 60, 1, false, sampling?.fixedSteps?'readonly aria-readonly="true"':'')}${r?.supportsCfg!==false?number('cfg', tr('cfg'), d.cfg, limits.cfg?.min ?? 1, limits.cfg?.max || 10, .1):''}</div>${sampling?.fixedSteps?`<p class="cv-muted cv-small">${tr('samplingFixedHelp',{steps:sampling.steps})}</p>`:''}
        ${number('seed', tr('seed'), d.seed, 0, Number.MAX_SAFE_INTEGER)}${check('random', tr('random'), d.random)}
        ${number('frames', tr('frames'), d.frames, limits.frames?.min ?? '', limits.frames?.max ?? '', limits.frames?.step || 8, !limits.frames)}<p class="cv-muted cv-small">${tr('framesHelp')}</p>
      </div></details>
      <details data-cv-detail="output"><summary>${tr('output')} <span data-cv-summary="output">${esc(d.output.format.toUpperCase())}</span></summary><div class="cv-stack">
        ${choices('output.format', tr('fileFormat'), ['mp4','webm','avi','webp'].map(value => ({ value, label: tr('format_' + value) })), d.output.format)}
        <p class="cv-muted cv-small" data-cv-output-format-help>${tr('formatHelp')}${d.output.format === 'webp' ? ' ' + tr('webpAudioHelp') : ''}</p>
        <p class="cv-muted cv-small">${tr('saveFolderSettingsHelp')}</p>${button('focus-output-folder',tr('saveFolder'))}
        ${check('output.embedWorkflow', tr('embedWorkflow'), d.output.embedWorkflow)}<p class="cv-muted cv-small" data-cv-workflow-help${d.output.format === 'mp4' ? ' hidden' : ''}>${tr('workflowFormatHelp')}</p>
      </div></details>
      ${recommendation ? `<details data-cv-detail="computer"><summary>${tr('recommendation')}</summary>${recommendation}</details>` : ''}
    </section>
    </fieldset>
    <details class="cv-generation-controls" data-cv-detail="setups"><summary>${tr('generationSetup')} · ${esc(scene?.name || '')}</summary>${controls}<label class="field"><span>${tr('sceneLabel')}</span><input data-cv-scene-name maxlength="100" value="${esc(scene?.name || '')}"${disabled ? ' disabled' : ''}></label></details>
    </div>
  </dialog>`;
}
