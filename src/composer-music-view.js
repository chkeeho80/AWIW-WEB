import { t, getLocale } from '../shared/i18n.js';
import { musicStyles, musicStyleName, musicThemeIdeas, musicSoundChoices } from './music-writing-materials.js';
import { musicRecipeName } from './music-engine-drafts.js';
import { composerOutputText, renderComposerOutputSettings } from './composer-output-settings.js';

const tr = (key,values) => t(`composerMusic.${key}`,values);
const nb = (key,values) => t(`createStage.${key}`,values);
const helpIcon = (key,esc) => `<span class="cm-inline-help" role="note" tabindex="0" title="${esc(tr(key))}" aria-label="${esc(tr(key))}"><img class="icon" src="/public/icons/circle-info.svg" alt=""></span>`;

export function renderMusicStudioHeading() {
  return `<header class="studio-heading cm-studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioHelp')}</p></header>`;
}

export function renderMusicWorkareaHeading(title, kicker) {
  return `<div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr(kicker)}</span><h2>${tr(title)}</h2></div>`;
}

// Presentation only. Folding a section keeps its inputs and draft intact.
export function renderMusicAuthor({state, esc, button, lockControl, materialSelect}) {
  const materialInput = key => `<div class="cm-ingredient${key === 'theme' ? ' cm-theme' : ''}"><label class="field"><span>${tr(key)}</span>${key === 'theme' ? `<textarea data-cm-material="theme" rows="2" maxlength="1200" placeholder="${esc(tr('themePlaceholder'))}">${esc(state.materials.theme)}</textarea>` : `<input data-cm-material="${key}" value="${esc(state.materials[key])}" maxlength="400" placeholder="${esc(tr(`${key}Placeholder`))}">`}</label>${lockControl(key)}</div>`;
  const soundField = key => `<div class="cm-ingredient"><label class="field"><span>${tr(`sound_${key}`)}</span><select data-cm-sound="${key}">${musicSoundChoices[key].map(value => `<option value="${value}"${state.sound[key] === value ? ' selected' : ''}>${value==='preset'&&['vocalist','vocals'].includes(key)?tr('voiceDefault'):tr(`sound_${key}_${value}`)}</option>`).join('')}</select></label>${lockControl(key,true)}</div>`;
  const setup = `<section class="cm-card cm-idea-card" data-cm-materials>
    <div class="cm-heading composer-panel-header">${renderMusicWorkareaHeading('songIdea','studioMaterialsKicker')}<div class="cm-heading-actions">${button('random-song',tr('randomSong'))}</div></div>
    <div class="cm-idea-grid">${materialInput('theme')}${materialInput('keyphrase')}<div class="cm-two cm-author-pair">${materialSelect('language')}${materialSelect('mood')}</div></div>
    <details data-cm-details="writing"><summary>${tr('writingOptions')}</summary><div class="cm-stack">
      <label class="field"><span>${tr('themeExamples')}</span><select data-cm-theme-idea><option value="">${tr('chooseThemeExample')}</option>${musicThemeIdeas.map(idea => `<option value="${idea.id}">${esc(idea[getLocale()] || idea.en)}</option>`).join('')}</select></label>
      <div class="cm-two">${['viewpoint','progression','repetition'].map(materialSelect).join('')}</div>
      <div class="cm-actions" title="${esc(tr('lockHelp'))}">${button('random-materials',tr('randomMaterials'))}${button('brief',tr('copyBrief'))}</div>
      <label class="field" data-cm-brief-wrap hidden><span>${tr('showBrief')}</span><textarea class="cm-brief" data-cm-brief readonly></textarea></label>
    </div></details>
  </section>
  <section class="cm-card cm-sound-card">
    <div class="cm-heading composer-panel-header"><h2>${tr('style')}</h2>${button('random-style',tr('randomStyle'))}</div>
    <div class="cm-ingredient"><label class="field"><span class="sr-only">${tr('stylePreset')}</span><select data-cm-style-preset><option value="">${tr('customStyle')}</option>${musicStyles.map(style => `<option value="${style.id}">${esc(musicStyleName(style))}</option>`).join('')}</select></label>${lockControl('preset',true)}</div>
    <details class="cm-manual-style" data-cm-style-details data-cm-manual-style open${state.sound.preset === 'custom' ? '' : ' hidden'}><summary class="sr-only">${tr('editStyle')}</summary><label class="field"><span class="sr-only">${tr('style')}</span><textarea data-cm-field="style" rows="3" maxlength="10000" placeholder="${esc(tr('stylePlaceholder'))}" required>${esc(state.sound.preset === 'custom' ? state.sound.customStyle : state.draft.style)}</textarea></label></details>
    <details data-cm-details="sound"><summary>${tr('soundOptions')}</summary><div class="cm-stack">
      <div class="cm-two">${['instruments','tempo'].map(soundField).join('')}</div>
      <p class="cm-muted" data-cm-sound-custom>${tr('customSoundHelp')}</p>
      <label class="cm-check"><input type="checkbox" data-cm-style-lock${state.styleLocked ? ' checked' : ''}>${tr('keepStyle')}</label>
      <details class="cm-style-request"><summary>${tr('styleRequest')}</summary><p data-cm-style-preview></p></details>
    </div></details><p class="cm-error" role="alert" data-cm-style-error></p>
  </section><section class="cm-card cm-vocal-card"><div class="cm-heading composer-panel-header"><h2>${tr('vocalSection')}</h2>${helpIcon('voiceSelectionHelp',esc)}</div><div class="cm-two cm-author-pair">${soundField('vocalist')}${soundField('vocals')}</div></section>`;
  const lyrics = `<section class="cm-card cm-lyrics-card">
    <div class="cm-heading composer-panel-header cm-lyrics-heading">${renderMusicWorkareaHeading('lyrics','studioWritingKicker')}<div class="cm-lyrics-toolbar"><div class="cm-tags cm-editor-tools" role="group" aria-label="${tr('sections')}"><span class="cm-muted">${tr('sections')}</span>${['Verse','Chorus','Bridge','Outro'].map(tag => button('section',tr(tag.toLowerCase()),false,tag)).join('')}</div><span class="cm-muted" data-cm-count></span></div></div>
    <div class="cm-notebook" data-cm-notebook data-font="pen"><div class="cm-notebook-paper"><div class="cm-notebook-tools" role="group" aria-label="${esc(nb('nbWriting'))}"><button type="button" data-cm-notebook-font="pen" aria-pressed="true">${esc(nb('nbPen'))}</button><button type="button" data-cm-notebook-font="plain" aria-pressed="false">${esc(nb('nbPlain'))}</button><button type="button" class="cm-notebook-sound" data-cm-notebook-sound aria-pressed="true" aria-label="${esc(nb('nbSound'))}" title="${esc(nb('nbSound'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path class="on" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/><path class="off" d="M17 9l5 6M22 9l-5 6"/></svg></button></div>
    <div class="cm-lyrics-editor"><pre data-cm-lyrics-highlight aria-hidden="true"></pre><label class="field"><span class="sr-only">${tr('lyrics')}</span><textarea data-cm-field="lyrics" rows="7" maxlength="50000" placeholder="${esc(nb('nbPlaceholder'))}" spellcheck="false" required>${esc(state.draft.lyrics)}</textarea></label></div></div></div>
    <details data-cm-details="lyrics"><summary>${tr('lyricsOptions')}</summary><div class="cm-stack"><p class="cm-muted" data-cm-lyrics-help>${tr('lyricsHelp')}</p></div></details>
    <span class="cm-save" data-cm-storage></span>
  </section><section class="cm-notebook-start" data-cm-notebook-start><h2>${esc(nb('nbStartTitle'))}</h2><p>${esc(nb('nbStartHelp'))}</p><div class="cm-notebook-label"><span>${esc(nb('nbStories'))}</span><button type="button" class="cm-notebook-shuffle" data-cm-action="notebook-stories" title="${esc(nb('nbOtherStories'))}" aria-label="${esc(nb('nbOtherStories'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg></button></div><div class="cm-notebook-stories" data-cm-notebook-stories></div><button type="button" class="cm-notebook-ai" data-cm-action="notebook-draft"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg><span data-cm-notebook-ai-label>${esc(nb('nbAiDraft'))}</span></button><p class="cm-notebook-note" data-cm-notebook-note></p></section><section class="cm-card cm-assistant-card"><div data-cm-ai></div></section>`;
  return { setup, lyrics };
}

export function renderMusicGeneration({state, esc, button, number, select, renderDuration, outputFolder}) {
  const aceChoice = key => `<label class="field"><span>${tr(`ace_${key}`)}</span><select data-cm-field="${key}"></select></label>`;
  return `<section class="cm-card cm-generation-card">
    <div class="cm-heading composer-panel-header cm-engine-heading"><h2>${tr('musicEngine')}</h2><span class="cm-engine-ready creation-model-readiness" data-cm-engine-ready role="status"></span><span class="sr-only" data-cm-engine-name>${esc(musicRecipeName(state.draft.recipeId))}</span></div>
    <div class="cm-engine-duration"><label class="field cm-engine-picker"><span class="sr-only">${tr('musicEngine')}</span><select data-cm-recipe required></select></label>${renderDuration()}</div>
    <section class="cm-repaint" data-cm-edit-mode hidden>
      <label class="field"><span>${tr('musicTask')}</span><select data-cm-field="taskType"><option value="text2music">${tr('taskNew')}</option><option value="repaint">${tr('taskRepaint')}</option></select></label>
      <div class="cm-stack" data-cm-repaint-fields hidden>
        <div class="cm-heading"><strong>${tr('sourceAudio')}</strong>${button('pick-source',tr('chooseSource'))}</div>
        <div class="cm-repaint-source" data-cm-repaint-source></div>
        <p class="cm-error" data-cm-source-error role="alert"></p>
        <details class="cm-repaint-exact"><summary>${tr('exactInterval')}</summary><div class="cm-two" title="${esc(tr('repaintRangeLength'))}">${number('repaintingStart',tr('repaintStart'),0,900,.01)}${number('repaintingEnd',tr('repaintEnd'),0,900,.01)}</div><p class="cm-muted" data-cm-repaint-help>${tr('repaintHelp')}</p></details>
        <p class="cm-error" data-cm-repaint-error role="alert"></p>
      </div>
    </section>
    ${renderComposerOutputSettings({className:'cm-output-settings',format:`<label class="field"><span class="cm-label-with-help">${esc(composerOutputText('format'))}${helpIcon('formatHelp',esc)}</span><select data-cm-field="format" required aria-label="${esc(composerOutputText('format'))}"></select></label>`,folder:outputFolder})}
    <details class="cm-generation-options" data-cm-details="generation"><summary>${tr('advanced')}</summary><div class="cm-stack">
      <section class="cm-engine-files"><header class="cm-settings-card-heading"><h3 data-cm-checkpoint-summary>${tr('engineCheckpoint',{engine:musicRecipeName(state.draft.recipeId)})}</h3><div class="cm-actions">${button('refresh',tr('refresh'))}${button('hub',tr('hub'))}</div></header><label class="field"><span class="sr-only" data-cm-checkpoint-label>${tr('checkpoint')}</span><select data-cm-field="checkpoint" required></select></label><p class="cm-muted" data-cm-engine-help></p></section>
      <div class="cm-sampling-values">${number('steps',tr('steps'),1,10000)}${number('seed',tr('seed'),0,Number.MAX_SAFE_INTEGER)}<label class="cm-check"><input type="checkbox" data-cm-field="random"${state.random ? ' checked' : ''}>${tr('random')}</label></div>
      <div data-cm-yue-only>${select('planning',['full','melody','off'],state.draft.planning)}<p class="cm-muted">${tr('planningHelp')}</p></div>
      <div class="cm-ace-options" data-cm-ace-only hidden><div class="cm-two cm-ace-fields">${number('bpm',tr('ace_bpm'),10,300)}${aceChoice('keyscale')}${aceChoice('timesignature')}${aceChoice('language')}</div><div class="cm-actions"><label class="cm-check"><input type="checkbox" data-cm-tempo-auto>${tr('aceTempoAuto')}</label><label class="cm-check"><input type="checkbox" data-cm-language-auto>${tr('aceLanguageAuto')}</label></div></div>
      <div class="cm-actions">${button('release',tr('releaseMemory'))}</div>
    </div></details>
  </section>`;
}
