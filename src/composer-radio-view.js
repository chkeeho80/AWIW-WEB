import { renderComposerExecution } from './composer-execution.js';

// Presentation only. Drafts, AI application and execution stay in the composer.
export function radioCastView({state, speakers, tr, esc, button, option}) {
  return state.draft.cast.map((character,index) => `
    <section class="cr-character" data-cr-character="${esc(character.id)}" data-cr-cast-tone="${index%4}">
      <div class="cr-two">
        <label class="field"><span>${tr('characterName')}</span><input data-cr-cast-field="name" data-id="${esc(character.id)}" value="${esc(character.name)}" maxlength="60" required></label>
        <label class="field"><span>${tr('voice')}</span><select data-cr-cast-field="speaker" data-id="${esc(character.id)}">
          ${!speakers().some(voice => voice.id === character.speaker) ? option(character.speaker, `${character.speaker} · ${tr('unavailable')}`, character.speaker) : ''}
          ${speakers().map(voice => option(voice.id, tr('speaker_'+voice.id).startsWith('composerRadio.') ? voice.label || voice.id : tr('speaker_'+voice.id), character.speaker)).join('')}
        </select></label>
      </div>
      <div class="cr-character-tools">
        <details data-cr-disclosure="cast-direction-${esc(character.id)}"><summary>${tr('direction')}</summary>
          <label class="field"><span class="sr-only">${tr('direction')}</span><input data-cr-cast-field="instruct" data-id="${esc(character.id)}" maxlength="500" value="${esc(character.instruct)}" placeholder="${esc(tr('directionPlaceholder'))}"></label>
          <label class="field"><span>${tr('castRole')}</span><select data-cr-cast-field="role" data-id="${esc(character.id)}">${!character.role ? option('',tr('legacyRole'),'') : ''}${['character','narrator'].map(role=>option(role,tr('role_'+role),character.role)).join('')}</select></label>
          <p class="cr-muted">${tr('castRoleHelp')}</p>
        </details>
        <div class="cr-actions">${button('voice-preview',tr('voicePreview'),false,character.id)}${button('remove-cast', tr('removeCast'), state.draft.cast.length === 1 || state.draft.lines.some(line => line.castId === character.id), character.id)}</div>
      </div>
    </section>`).join('');
}

export function radioLinesView({state, tr, esc, button, option}) {
  return state.draft.lines.length ? state.draft.lines.map((line, index) => `
    <section class="cr-line" data-cr-line="${esc(line.id)}" data-cr-cast-tone="${Math.max(0,state.draft.cast.findIndex(character=>character.id===line.castId))%4}">
      <div class="cr-line-heading"><strong>${tr('line', {number:index+1})}</strong>
        <label class="field cr-line-character"><span class="sr-only">${tr('character')}</span><select data-cr-line-field="castId" data-id="${esc(line.id)}">
          ${!state.draft.cast.some(character => character.id === line.castId) ? option(line.castId, tr('character'), line.castId) : ''}
          ${state.draft.cast.map(character => option(character.id, character.name || tr('character'), line.castId)).join('')}
        </select></label>
        <div class="cr-line-actions">${button('line-up', tr('up'), index === 0, line.id)}${button('line-down', tr('down'), index === state.draft.lines.length-1, line.id)}${button('remove-line', tr('removeLine'), false, line.id)}</div>
      </div>
      <label class="field"><span class="sr-only">${tr('lineText')} ${index+1}</span><textarea data-cr-line-field="text" data-id="${esc(line.id)}" maxlength="1000" rows="2" placeholder="${esc(tr('linePlaceholder'))}" required>${esc(line.text)}</textarea></label>
      <details data-cr-disclosure="line-options-${esc(line.id)}"><summary>${tr('lineOptions')}</summary><div class="cr-line-meta">
        <label class="field"><span>${tr('pause')}</span><input type="number" data-cr-line-field="pause" data-id="${esc(line.id)}" value="${esc(line.pause)}" min="0" max="5" step="any" required></label>
        <div class="cr-actions">${button('ai-polish-line', tr('aiPolishLine'), false, line.id)}</div>
      </div>
        <label class="field"><span>${tr('sceneNote')}</span><textarea data-cr-line-field="note" data-id="${esc(line.id)}" maxlength="500" rows="2" placeholder="${esc(tr('sceneNotePlaceholder'))}">${esc(line.note || '')}</textarea></label>
        <p class="cr-muted">${tr('sceneNoteHelp')}</p>
        <label class="field"><span>${tr('lineDirection')}</span><input data-cr-line-field="instruct" data-id="${esc(line.id)}" maxlength="250" value="${esc(line.instruct || '')}" placeholder="${esc(tr('lineDirectionPlaceholder'))}"></label>
      </details>
      <div data-cr-line-ai="${esc(line.id)}"></div>
    </section>`).join('') : `<p class="cr-muted">${tr('emptyScript')}</p>`;
}

export function radioWorkspaceView({state, tr, esc, button, option, castMarkup, linesMarkup, regions={ideaCollapsed:false,listenCollapsed:false}, dividerMarkup=()=>'', railMarkup=()=>'',headerCollapse=()=>'',workToolbar='',workSaveButton='',startHtml='',hasWork=true}) {
  return `<section class="cr-workspace">${workToolbar}<header class="studio-heading cr-studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioDescription')}</p></header><div data-cr-start${hasWork?' hidden':''}>${startHtml}</div>
    <div class="cr-scroll"${hasWork?'':' hidden'}><form class="cr-columns" novalidate data-cr-idea-collapsed="${regions.ideaCollapsed}" data-cr-listen-collapsed="${regions.listenCollapsed}">
      <div class="cr-author"><div class="cr-preparation" id="cr-idea-region">${railMarkup('idea')}
        <section class="cr-card" data-cr-step="story"><div class="cr-heading composer-panel-header"><div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioMaterialsKicker')}</span><h2>${tr('idea')}</h2></div>${headerCollapse('idea')}</div>
          <div class="cr-story-meta"><label class="field"><span>${tr('projectTitle')}</span><input data-cr-author="title" value="${esc(state.title)}" maxlength="160" placeholder="${esc(tr('titlePlaceholder'))}"></label>
          <label class="field"><span>${tr('language')}</span><select data-cr-field="language">${['Korean','English'].map(value => option(value,tr(value),state.draft.language)).join('')}</select></label></div>
          <label class="field"><span>${tr('premise')}</span><textarea data-cr-author="premise" rows="3" maxlength="2000" placeholder="${esc(tr('premisePlaceholder'))}">${esc(state.premise)}</textarea></label>
          <details data-cr-disclosure="story-options"><summary>${tr('storyOptions')}</summary>
            <label class="field"><span>${tr('examples')}</span><select data-cr-example><option value="">${tr('examples')}</option>${['Station','Radio','Shop'].map(value => option(value,tr('example'+value),'')).join('')}</select></label>
            <p class="cr-muted">${tr('exampleHelp')}</p>
            <label class="field"><span>${tr('targetSeconds')}</span><input type="number" data-cr-author="targetSeconds" min="15" max="300" step="1" value="${esc(state.targetSeconds)}" required></label>
            <p class="cr-muted">${tr('durationHelp')}</p>
          </details><div class="cr-ai" data-cr-ai></div>
        </section>
        <section class="cr-card" data-cr-step="cast"><div class="cr-heading composer-panel-header"><h2>${tr('cast')}</h2>${button('add-cast',tr('addCast'),state.draft.cast.length >= 8)}</div>
          <p class="cr-muted">${tr('castBasicHelp')}</p><div class="cr-cast" data-cr-cast>${castMarkup()}</div>
          <div class="cr-voice-preview" data-cr-voice-preview><label class="field"><span>${tr('voiceSentence')}</span><input data-cr-voice-text maxlength="240" placeholder="${esc(tr('voiceSample'))}"></label><p class="cr-muted" data-cr-voice-status role="status"></p><div data-cr-voice-audio></div><div class="cr-actions">${button('voice-stop',tr('stop')).replace('<button ','<button hidden ')}${button('voice-reconnect',tr('voiceReconnect')).replace('<button ','<button hidden ')}</div></div>
          <details data-cr-disclosure="voice-help"><summary>${tr('voiceGuide')}</summary><p class="cr-muted">${tr('voiceHelp')}</p></details>
          <details data-cr-disclosure="performance"><summary>${tr('aiPerformance')}</summary><div class="cr-ai-tools">
            <label class="field"><span>${tr('performanceInstruction')}</span><input data-cr-ai-input="performanceInstruction" value="${esc(state.performanceInstruction)}" maxlength="1000" placeholder="${esc(tr('performancePlaceholder'))}"></label>
            <div class="cr-actions">${button('ai-performance',tr('aiPerformance'))}</div><div data-cr-performance-ai></div>
          </div></details>
        </section>
      </div>
      ${dividerMarkup('idea')}<section class="cr-card" data-cr-step="dialogue" data-cr-dialogue><div class="cr-heading composer-panel-header"><div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioWritingKicker')}</span><h2 tabindex="-1" data-cr-dialogue-heading>${tr('script')}</h2></div>${button('add-line',tr('addLine'),state.draft.lines.length >= 60)}</div>
        <p class="cr-muted">${tr('spokenHelp')}</p><div class="cr-ai" data-cr-script-ai></div>
        <p class="cr-muted" data-cr-summary></p><p class="cr-error" data-cr-script-error role="status"></p>
        <div class="cr-lines" data-cr-lines>${linesMarkup()}</div>
        <details data-cr-disclosure="dialogue-tools"><summary>${tr('dialogueTools')}</summary>
          <p class="cr-muted">${tr('scriptLimit')}</p><div class="cr-ai-tools">
            <label class="field"><span>${tr('polishInstruction')}</span><input data-cr-ai-input="polishInstruction" value="${esc(state.polishInstruction)}" maxlength="1000" placeholder="${esc(tr('polishPlaceholder'))}"></label>
            <div class="cr-actions">${button('ai-polish',tr('aiPolishAll'))}</div><div data-cr-polish-ai></div>
          </div>
        </details><span class="cr-save" data-cr-storage></span>
      </section></div>
      ${dividerMarkup('listen')}<aside class="cr-side" id="cr-listen-region">${railMarkup('listen')}<section class="cr-card" data-cr-step="generate"><div class="cr-heading composer-panel-header"><div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioOutputKicker')}</span><h2>${tr('listen')}</h2></div><div class="cr-heading-actions">${button('library',tr('library'))}${headerCollapse('listen')}</div></div>
        <div data-cr-model-options></div>
        <details data-cr-disclosure="background"><summary>${tr('background')}</summary><p class="cr-muted">${tr('backgroundHelp')}</p><div data-cr-background></div><div data-cr-picker></div></details>
        <details data-cr-disclosure="output"><summary>${tr('outputOptions')}</summary><div data-cr-format-options></div>
          <label class="field"><span>${tr('folder')}</span><input data-cr-field="folder" maxlength="180" value="${esc(state.draft.folder)}" placeholder="${esc(tr('folderPlaceholder'))}"></label>
          <p class="cr-muted">${tr('folderHelp')}</p><small class="cr-muted" data-cr-output-location></small>
          <label class="field"><span>${tr('seed')}</span><input data-cr-field="seed" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" value="${esc(state.draft.seed)}" required></label>
          <div class="cr-actions">${button('refresh',tr('refresh'))}${button('release',tr('release'))}${button('hub',tr('model'))}</div>
        </details>
        <div class="cr-result">
          <div class="cr-preview" data-cr-preview></div><p class="cr-muted" data-cr-result-location hidden></p><div class="cr-actions" data-cr-result-actions></div><p class="cr-error" data-cr-result-error role="status" hidden></p><p class="cr-error" data-cr-history-error role="status"></p>
          <details data-cr-result-details hidden><summary>${tr('resultSettings')}</summary><pre class="cr-result-settings" data-cr-result-settings></pre></details>
        </div>
        <details data-cr-disclosure="history"><summary>${tr('history')}</summary><div class="cr-history" data-cr-history></div></details>
      </section></aside>
    </form></div>
    ${renderComposerExecution({ label: tr('generateListen'), attributes: 'data-cr-active', titleAttributes: 'id="radio-generation-reason" data-cr-generate-reason data-cr-note', actions: `${workSaveButton}${button('launcher', tr('launcher')).replace('<button ', '<button hidden ')}${button('reconnect', tr('reconnect')).replace('<button ', '<button hidden ')}${button('stop', tr('stop')).replace('<button ', '<button hidden ')}<button type="button" class="button primary" data-cr-generate aria-describedby="radio-generation-reason">${tr('generate')}</button>` })}
  </section>`;
}
