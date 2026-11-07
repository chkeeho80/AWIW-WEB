import { t, getLocale } from './i18n.js';
import { musicStyles, musicStyleName, musicThemeIdeas, musicSoundChoices } from './music-writing-materials.js';
import { musicRecipeName } from './music-engine-drafts.js';

const tr = (key,values) => t(`composerMusic.${key}`,values);

export function renderMusicStudioHeading() {
  return `<header class="studio-heading cm-studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioHelp')}</p></header>`;
}

export function renderMusicWorkareaHeading(title, kicker) {
  return `<div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr(kicker)}</span><h2>${tr(title)}</h2></div>`;
}

// Presentation only. Folding a section keeps its inputs and draft intact.
export function renderMusicAuthor({state, esc, button, lockControl, materialSelect, headerToggle = ''}) {
  const materialInput = key => `<div class="cm-ingredient${key === 'theme' ? ' cm-theme' : ''}"><label class="field"><span>${tr(key)}</span>${key === 'theme' ? `<textarea data-cm-material="theme" rows="2" maxlength="1200" placeholder="${esc(tr('themePlaceholder'))}">${esc(state.materials.theme)}</textarea>` : `<input data-cm-material="${key}" value="${esc(state.materials[key])}" maxlength="400" placeholder="${esc(tr(`${key}Placeholder`))}">`}</label>${lockControl(key)}</div>`;
  const soundField = key => `<div class="cm-ingredient"><label class="field"><span>${tr(`sound_${key}`)}</span><select data-cm-sound="${key}">${musicSoundChoices[key].map(value => `<option value="${value}"${state.sound[key] === value ? ' selected' : ''}>${tr(`sound_${key}_${value}`)}</option>`).join('')}</select></label>${lockControl(key,true)}</div>`;
  const setup = `<section class="cm-card cm-idea-card" data-cm-materials>
    <div class="cm-heading composer-panel-header">${renderMusicWorkareaHeading('songIdea','studioMaterialsKicker')}<div class="cm-heading-actions">${button('random-song',tr('randomSong'))}${headerToggle}</div></div>
    <p class="cm-card-intro">${tr('studioIdeaHelp')}</p>
    <div class="cm-idea-grid">${materialInput('theme')}${materialInput('keyphrase')}<div class="cm-two">${materialSelect('language')}${materialSelect('mood')}</div></div>
    <details data-cm-details="writing"><summary>${tr('writingOptions')}</summary><div class="cm-stack">
      <label class="field"><span>${tr('themeExamples')}</span><select data-cm-theme-idea><option value="">${tr('chooseThemeExample')}</option>${musicThemeIdeas.map(idea => `<option value="${idea.id}">${esc(idea[getLocale()] || idea.en)}</option>`).join('')}</select></label>
      <p class="cm-muted">${tr('exampleSource')}</p>
      <div class="cm-two">${['viewpoint','progression','repetition'].map(materialSelect).join('')}</div>
      <p class="cm-muted">${tr('lockHelp')}</p><div class="cm-actions">${button('random-materials',tr('randomMaterials'))}${button('brief',tr('copyBrief'))}</div>
      <label class="field" data-cm-brief-wrap hidden><span>${tr('showBrief')}</span><textarea class="cm-brief" data-cm-brief readonly></textarea></label>
    </div></details>
  </section>
  <section class="cm-card cm-sound-card">
    <div class="cm-heading composer-panel-header"><h2>${tr('style')}</h2>${button('random-style',tr('randomStyle'))}</div>
    <div class="cm-ingredient"><label class="field"><span class="sr-only">${tr('stylePreset')}</span><select data-cm-style-preset><option value="">${tr('customStyle')}</option>${musicStyles.map(style => `<option value="${style.id}">${esc(musicStyleName(style))}</option>`).join('')}</select></label>${lockControl('preset',true)}</div>
    <details class="cm-manual-style" data-cm-style-details data-cm-manual-style open${state.sound.preset === 'custom' ? '' : ' hidden'}><summary class="sr-only">${tr('editStyle')}</summary><label class="field"><span class="sr-only">${tr('style')}</span><textarea data-cm-field="style" rows="3" maxlength="10000" placeholder="${esc(tr('stylePlaceholder'))}" required>${esc(state.sound.preset === 'custom' ? state.sound.customStyle : state.draft.style)}</textarea></label></details>
    <details data-cm-details="sound"><summary>${tr('soundOptions')}</summary><div class="cm-stack">
      <div class="cm-two">${['instruments','tempo'].map(soundField).join('')}</div>
      <p class="cm-muted" data-cm-sound-custom>${tr('customSoundHelp')}</p><p class="cm-muted">${tr('soundHelp')}</p>
      <label class="cm-check"><input type="checkbox" data-cm-style-lock${state.styleLocked ? ' checked' : ''}>${tr('keepStyle')}</label>
      <details class="cm-style-request"><summary>${tr('styleRequest')}</summary><p data-cm-style-preview></p></details>
    </div></details><p class="cm-error" role="alert" data-cm-style-error></p>
  </section><section class="cm-card cm-vocal-card"><div class="cm-heading composer-panel-header"><h2>${tr('vocalSection')}</h2></div><div class="cm-two">${soundField('vocalist')}${soundField('vocals')}</div><details class="cm-vocal-help"><summary>${tr('voiceHelpTitle')}</summary><p class="cm-muted">${tr('voiceSelectionHelp')}</p></details></section>`;
  const lyrics = `<section class="cm-card cm-lyrics-card">
    <div class="cm-heading composer-panel-header cm-lyrics-heading">${renderMusicWorkareaHeading('lyrics','studioWritingKicker')}<div class="cm-tags cm-editor-tools" aria-label="${tr('sections')}"><span class="cm-muted">${tr('sections')}</span>${['Verse','Chorus','Bridge','Outro'].map(tag => button('section',tr(tag.toLowerCase()),false,tag)).join('')}</div><span class="cm-muted" data-cm-count></span></div>
    <label class="field"><span class="sr-only">${tr('lyrics')}</span><textarea data-cm-field="lyrics" rows="7" maxlength="50000" placeholder="${esc(tr('lyricsPlaceholder'))}" required>${esc(state.draft.lyrics)}</textarea></label>
    <details data-cm-details="lyrics"><summary>${tr('lyricsOptions')}</summary><div class="cm-stack"><p class="cm-muted" data-cm-lyrics-help>${tr('lyricsHelp')}</p></div></details>
    <span class="cm-save" data-cm-storage></span>
  </section><section class="cm-card cm-assistant-card"><div data-cm-ai></div></section>`;
  return { setup, lyrics };
}

export function renderMusicGeneration({state, esc, button, number, select, renderDuration}) {
  const aceChoice = key => `<label class="field"><span>${tr(`ace_${key}`)}</span><select data-cm-field="${key}"></select></label>`;
  return `<section class="cm-card cm-generation-card">
    <div class="cm-heading composer-panel-header"><h2>${tr('musicEngine')}</h2><div class="cm-actions">${button('refresh',tr('refresh'))}${button('hub',tr('hub'))}</div><span class="sr-only" data-cm-engine-name>${esc(musicRecipeName(state.draft.recipeId))}</span></div>
    <label class="field cm-engine-picker"><span class="sr-only">${tr('musicEngine')}</span><select data-cm-recipe required></select></label>
    <section class="cm-repaint" data-cm-edit-mode hidden>
      <label class="field"><span>${tr('musicTask')}</span><select data-cm-field="taskType"><option value="text2music">${tr('taskNew')}</option><option value="repaint">${tr('taskRepaint')}</option></select></label>
      <div class="cm-stack" data-cm-repaint-fields hidden>
        <div class="cm-heading"><strong>${tr('sourceAudio')}</strong>${button('pick-source',tr('chooseSource'))}</div>
        <div class="cm-repaint-source" data-cm-repaint-source></div>
        <p class="cm-error" data-cm-source-error role="alert"></p>
        <div class="cm-two">${number('repaintingStart',tr('repaintStart'),0,900,.01)}${number('repaintingEnd',tr('repaintEnd'),0,900,.01)}</div>
        <p class="cm-muted">${tr('repaintRangeLength')}</p>
        <p class="cm-muted" data-cm-repaint-help>${tr('repaintHelp')}</p>
        <p class="cm-error" data-cm-repaint-error role="alert"></p>
      </div>
    </section>
    ${renderDuration()}
    <details data-cm-details="generation"><summary>${tr('advanced')}</summary><div class="cm-stack">
      <details class="cm-engine-files"><summary data-cm-checkpoint-summary>${tr('engineCheckpoint',{engine:musicRecipeName(state.draft.recipeId)})}</summary><label class="field"><span data-cm-checkpoint-label>${tr('checkpoint')}</span><select data-cm-field="checkpoint" required></select></label></details>
      <p class="cm-muted" data-cm-engine-help></p>
      <div data-cm-yue-only>${select('planning',['full','melody','off'],state.draft.planning)}<p class="cm-muted">${tr('planningHelp')}</p></div>
      <div class="cm-two">${number('steps',tr('steps'),1,10000)}${number('seed',tr('seed'),0,Number.MAX_SAFE_INTEGER)}</div>
      <div class="cm-ace-options" data-cm-ace-only hidden><p class="cm-muted">${tr('aceOptionsHelp')}</p><div class="cm-two">${number('bpm',tr('ace_bpm'),10,300)}${aceChoice('keyscale')}${aceChoice('timesignature')}${aceChoice('language')}</div><label class="cm-check"><input type="checkbox" data-cm-tempo-auto>${tr('aceTempoAuto')}</label><label class="cm-check"><input type="checkbox" data-cm-language-auto>${tr('aceLanguageAuto')}</label></div>
      <label class="cm-check"><input type="checkbox" data-cm-field="random"${state.random ? ' checked' : ''}>${tr('random')}</label>
      <label class="field"><span>${tr('format')}</span><select data-cm-field="format" required></select><span>${tr('formatHelp')}</span></label>
      <label class="field"><span>${tr('folder')}</span><input data-cm-field="folder" value="${esc(state.draft.folder)}" maxlength="180" placeholder="${esc(tr('folderPlaceholder'))}"><span>${tr('folderHelp')}</span></label>
      <div class="cm-actions">${button('release',tr('releaseMemory'))}</div>
    </div></details>
  </section>`;
}
