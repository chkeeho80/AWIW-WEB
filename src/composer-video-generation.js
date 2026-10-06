// Presentation only: the composer owns drafts, projects and generation requests.
export function videoGenerationView({ draft: d, recipe: r, catalog, scene, controls, modelFields, modelChoice, source, lastSource, audio, loras, recommendation, storageWarning, runtimeSettings, disabled, tr, esc, button, number, check, choices }) {
  const limits = r?.limits || {}, recipes = catalog?.recipes || [], modes = r?.modes || ['text'];
  const groups = ['available', 'chooseModelFiles', 'setup'].map(group => {
    const list = recipes.filter(item => (!item.available ? 'setup' : item.setupRequired ? 'chooseModelFiles' : 'available') === group);
    return list.length ? `<optgroup label="${tr(group)}">${list.map(item => `<option value="${esc(item.id)}"${item.id === d.recipeId ? ' selected' : ''}>${esc(item.name || item.id)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const missing = [...(r?.missingNodes || []), ...(r?.requirements || []).filter(item => typeof item === 'string' || item?.available === false || item?.missing).map(item => typeof item === 'string' ? item : item.label || item.name || item.role || item.kind)].filter(Boolean);
  const missingModel = r && (!r.available || modelChoice.current.missingFields.length);
  const externalLink=(url,label)=>{try{const parsed=new URL(url);return parsed.protocol==='https:'?`<a href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`:'';}catch{return '';}};
  const setupLinks=missingModel&&r?.family==='h3'?`<div class="cv-model-downloads"><strong>${tr('downloadModels')}</strong>${Object.entries(r.modelFiles||{}).filter(([key])=>key!=='audioVae'||d.generateAudio).map(([key,file])=>externalLink(file.url,tr(({primary:'modelName',textEncoder:'encoderName',vae:'vaeName',audioVae:'audioVaeName'})[key]||'files'))).join('')}${externalLink(r.docsUrl||r.documentation,tr('modelGuide'))}${externalLink(r.license?.url,tr('modelLicense'))}${externalLink(r.license?.requestUrl,tr('individualLicense'))}</div>`:'';
  const fixedFps=limits.fps?.min>0&&limits.fps.min===limits.fps.max;
  return `<fieldset class="cv-fields"${disabled ? ' disabled' : ''}>
    <section class="cv-section cv-generation-model">
      <label class="field"><span>${tr('model')}</span><select data-cv-field="recipeId" required>${!recipes.some(item => item.id === d.recipeId) && d.recipeId ? `<option value="${esc(d.recipeId)}" selected disabled>${esc(d.recipeId)} · ${tr('missing')}</option>` : ''}${groups || `<option value="">${tr('noRecipes')}</option>`}</select></label>
      ${modes.length > 1 ? choices('mode', tr('mode'), modes.map(value => ({ value, label: tr(value === 'image' ? 'i2v' : 't2v') })), d.mode) : `<span class="cv-tag">${tr(d.mode === 'image' ? 'i2v' : 't2v')}</span>`}
      <div data-cv-model-choice>${modelChoice.html}</div>
      ${loras}
      ${r && !r.available ? `<div class="cv-requirements"><strong>${tr('unavailable')}</strong>${r.reason ? `<p class="cv-muted">${esc(r.reason)}</p>` : ''}${missing.length&&r.family!=='h3' ? `<ul>${missing.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}${button('hub', tr('hub'))}</div>` : ''}${setupLinks}
      <div data-cv-storage-warning>${storageWarning}</div>
    </section>
    ${scene?.continuation ? `<section class="cv-section cv-scene-title"><p class="cv-muted">${tr('continuationHelp')}</p>${scene.staleContinuation ? `<p class="cv-error">${tr('staleContinuation')}</p>` : ''}${button('detach-continuation', tr('detachContinuation'))}${lastSource?`<div class="cv-ending-frame"><h2>${tr('endingImage')}</h2>${lastSource}</div>`:''}</section>` : d.mode === 'image' ? `<section class="cv-section cv-generation-source"><h2>${tr('source')}</h2><div data-cv-source>${source}</div>${lastSource?`<div class="cv-ending-frame"><h2>${tr('endingImage')}</h2>${lastSource}</div>`:''}</section>` : ''}
    <section class="cv-section cv-generation-prompt">
      <label class="field"><span>${tr('prompt')}</span><textarea data-cv-field="prompt" maxlength="16000" placeholder="${tr('promptPlaceholder')}" required>${esc(d.prompt)}</textarea></label>
      <div data-cv-ai-assistant></div>
    </section>
    ${audio ? `<section class="cv-section cv-generation-audio"><h2>${tr('audio')}</h2>${audio}</section>` : ''}
    <section class="cv-section cv-generation-timing">
      <h2>${tr('timing')}</h2>
      <div class="field cv-timing-orientation"><span>${tr('orientation')}</span><div class="cv-workspace-switch cv-orientation" role="group" aria-label="${tr('orientation')}">${button('shape', tr('shapeLandscape'), { value: 'landscape', text: true, attributes: `aria-pressed="${d.width > d.height}"` })}${button('shape', tr('shapePortrait'), { value: 'portrait', text: true, attributes: `aria-pressed="${d.height > d.width}"` })}</div></div>
      <div class="cv-timing-row">${number('width', tr('width'), d.width, limits.width?.min || 256, limits.width?.max || 1280, limits.width?.step || 32)}${number('height', tr('height'), d.height, limits.height?.min || 256, limits.height?.max || 1280, limits.height?.step || 32)}</div>
      <div class="cv-timing-row">${number('duration', tr('seconds'), Number((d.frames / d.fps).toFixed(2)), (limits.frames?.min || 9) / d.fps, (limits.frames?.max || 241) / d.fps, 'any')}${fixedFps?`<label class="field"><span>${tr('fps')}</span><input type="number" data-cv-field="fps" value="${esc(d.fps)}" min="${limits.fps.min}" max="${limits.fps.max}" readonly aria-readonly="true"></label>`:number('fps', tr('fps'), d.fps, limits.fps?.min || 8, limits.fps?.max || 60, 1)}</div>
      <p class="cv-muted cv-small" data-cv-frame-label>${tr('frameCount', { frames: d.frames, seconds: Number((d.frames / d.fps).toFixed(2)) })}</p>
      <p class="cv-muted cv-small cv-timing-help">${fixedFps?tr('fixedFpsHelp',{fps:d.fps,step:limits.frames?.step,offset:limits.frames?.offset}):tr('fpsHelp')}</p>${limits.maxPixels?`<p class="cv-muted cv-small">${tr('resolutionLimit',{grid:limits.width.step,pixels:limits.maxPixels.toLocaleString(),edge:limits.width.max})}</p>`:''}${r?.durationNote?`<p class="cv-muted cv-small" title="${esc(r.durationNote)}">${tr('durationRange',{min:Number((limits.frames.min/d.fps).toFixed(2)),max:Number((limits.frames.max/d.fps).toFixed(2))})}</p>`:''}
    </section>
  </fieldset>
  <div class="cv-settings-entry">
    <div><strong>${tr('settingsSummary')}</strong><span data-cv-config-summary>${esc(d.width)} × ${esc(d.height)} · ${esc(d.fps)} fps · ${esc(d.steps)} ${tr('steps')} · ${esc(d.output.format.toUpperCase())}</span></div>
  </div>
  <dialog class="cv-settings-drawer" data-workbench-drawer aria-labelledby="cv-settings-title">
    <header class="cv-drawer-heading"><div><p>${tr('createVideo')}</p><h2 id="cv-settings-title">${tr('allSettings')}</h2></div>${button('close-settings',tr('close'))}</header>
    <div class="cv-drawer-body workbench-scroll" tabindex="0" aria-label="${tr('allSettings')}">
    ${runtimeSettings || ''}
    <fieldset class="cv-settings-fields"${disabled ? ' disabled' : ''}>
    <section class="cv-section cv-generation-options">
      ${modelFields ? `<details data-cv-detail="models"${missingModel ? ' open' : ''}><summary>${tr('files')}</summary><div class="cv-stack">${modelFields}${r?.compatibilityNote ? `<p class="cv-muted cv-small">${esc(r.compatibilityNote)}</p>` : ''}${button('hub', tr('hub'))}</div></details>` : ''}
      ${r?.supportsNegativePrompt !== false ? `<details data-cv-detail="negative"><summary>${tr('negative')} <span data-cv-summary="negative">${tr(d.negativePrompt.trim() ? 'configured' : 'notSet')}</span></summary><textarea class="cv-negative" data-cv-field="negativePrompt" aria-label="${tr('negative')}" maxlength="16000" placeholder="${tr('negativePlaceholder')}">${esc(d.negativePrompt)}</textarea></details>` : ''}
      <details data-cv-detail="sampling"><summary>${tr('advanced')} <span data-cv-summary="sampling">${esc(d.steps)} ${tr('steps')}${r?.supportsCfg!==false?' · '+esc(d.cfg)+' '+tr('cfg'):''}</span></summary><div class="cv-stack">
        <div class="${r?.supportsCfg===false?'cv-single':'cv-two'}">${number('steps', tr('steps'), d.steps, limits.steps?.min || 2, limits.steps?.max || 60)}${r?.supportsCfg!==false?number('cfg', tr('cfg'), d.cfg, limits.cfg?.min ?? 1, limits.cfg?.max || 10, .1):''}</div>
        ${number('seed', tr('seed'), d.seed, 0, Number.MAX_SAFE_INTEGER)}${check('random', tr('random'), d.random)}
        ${number('frames', tr('frames'), d.frames, limits.frames?.min || 9, limits.frames?.max || 241, limits.frames?.step || 8)}<p class="cv-muted cv-small">${tr('framesHelp')}</p>
      </div></details>
      <details data-cv-detail="output"><summary>${tr('output')} <span data-cv-summary="output">${esc(d.output.format.toUpperCase())}</span></summary><div class="cv-stack">
        ${choices('output.format', tr('fileFormat'), ['mp4','webm','avi','webp'].map(value => ({ value, label: tr('format_' + value) })), d.output.format)}
        <p class="cv-muted cv-small" data-cv-output-format-help>${tr('formatHelp')}${d.output.format === 'webp' ? ' ' + tr('webpAudioHelp') : ''}</p>
        <label class="field"><span>${tr('subfolder')}</span><input type="text" data-cv-field="output.folder" value="${esc(d.output.folder)}" maxlength="180" placeholder="AWIW/Video" spellcheck="false"></label><p class="cv-muted cv-small">${tr('subfolderHelp')}</p>
        ${check('output.embedWorkflow', tr('embedWorkflow'), d.output.embedWorkflow)}<p class="cv-muted cv-small" data-cv-workflow-help${d.output.format === 'mp4' ? ' hidden' : ''}>${tr('workflowFormatHelp')}</p>
      </div></details>
      ${recommendation ? `<details data-cv-detail="computer"><summary>${tr('recommendation')}</summary>${recommendation}</details>` : ''}
    </section>
    </fieldset>
    <details class="cv-generation-controls" data-cv-detail="setups"><summary>${tr('generationSetup')} · ${esc(scene?.name || '')}</summary>${controls}<label class="field"><span>${tr('sceneLabel')}</span><input data-cv-scene-name maxlength="100" value="${esc(scene?.name || '')}"${disabled ? ' disabled' : ''}></label></details>
    </div>
  </dialog>`;
}
