import { t, getLocale } from './i18n.js';
import { musicStyles, musicStyleName, musicThemeIdeas, musicSoundChoices } from './music-writing-materials.js';
import { musicRecipeName } from './music-engine-drafts.js';

const tr = (key,values) => t(`composerMusic.${key}`,values);
const helpIcon = (key,esc) => `<span class="cm-inline-help" role="note" tabindex="0" title="${esc(tr(key))}" aria-label="${esc(tr(key))}"><img class="icon" src="/public/icons/circle-info.svg" alt=""></span>`;

export function renderMusicStudioHeading() {
  return `<header class="studio-heading cm-studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioHelp')}</p></header>`;
}

export function renderMusicWorkareaHeading(title, kicker) {
  return `<div class="studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr(kicker)}</span><h2>${tr(title)}</h2></div>`;
}

// Presentation only. Folding a section keeps its inputs and draft intact.
export function renderMusicAuthor({state, esc, button, lockControl, materialSelect, headerToggle = ''}) {
  const materialInput = key => `<div class="cm-ingredient${key === 'theme' ? ' cm-theme' : ''}"><label class="field"><span>${tr(key)}</span>${key === 'theme' ? `<textarea data-cm-material="theme" rows="2" maxlength="1200" placeholder="${esc(tr('themePlaceholder'))}">${esc(state.materials.theme)}</textarea>` : `<input data-cm-material="${key}" value="${esc(state.materials[key])}" maxlength="400" placeholder="${esc(tr(`${key}Placeholder`))}">`}</label>${lockControl(key)}</div>`;
  const soundField = key => `<div class="cm-ingredient"><label class="field"><span>${tr(`sound_${key}`)}</span><select data-cm-sound="${key}">${musicSoundChoices[key].map(value => `<option value="${value}"${state.sound[key] === value ? ' selected' : ''}>${value==='preset'&&['vocalist','vocals'].includes(key)?tr('voiceDefault'):tr(`sound_${key}_${value}`)}</option>`).join('')}</select></label>${lockControl(key,true)}</div>`;
  const setup = `<section class="cm-card cm-idea-card" data-cm-materials>
    <div class="cm-heading composer-panel-header">${renderMusicWorkareaHeading('songIdea','studioMaterialsKicker')}<div class="cm-heading-actions">${button('random-song',tr('randomSong'))}${headerToggle}</div></div>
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
    <label class="field"><span class="sr-only">${tr('lyrics')}</span><textarea data-cm-field="lyrics" rows="7" maxlength="50000" placeholder="${esc(tr('lyricsPlaceholder'))}" required>${esc(state.draft.lyrics)}</textarea></label>
    <details data-cm-details="lyrics"><summary>${tr('lyricsOptions')}</summary><div class="cm-stack"><p class="cm-muted" data-cm-lyrics-help>${tr('lyricsHelp')}</p></div></details>
    <span class="cm-save" data-cm-storage></span>
  </section><section class="cm-card cm-assistant-card"><div data-cm-ai></div></section>`;
  return { setup, lyrics };
}

export function renderMusicGeneration({state, esc, button, number, select, renderDuration}) {
  const aceChoice = key => `<label class="field"><span>${tr(`ace_${key}`)}</span><select data-cm-field="${key}"></select></label>`;
  return `<section class="cm-card cm-generation-card">
    <div class="cm-heading composer-panel-header cm-engine-heading"><h2>${tr('musicEngine')}</h2><span class="cm-engine-ready" data-cm-engine-ready role="status"></span><button type="button" class="button cm-settings-toggle" data-cm-action="open-settings" aria-haspopup="dialog" aria-controls="cm-settings-modal" aria-label="${esc(tr('allSettings'))}" title="${esc(tr('allSettings'))}"><img class="icon" src="/public/icons/sliders-horizontal.svg" alt=""></button><span class="sr-only" data-cm-engine-name>${esc(musicRecipeName(state.draft.recipeId))}</span></div>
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
    <section class="cm-output-settings" aria-label="${esc(tr('generation'))}">
      <label class="field"><span class="cm-label-with-help">${tr('format')}${helpIcon('formatHelp',esc)}</span><select data-cm-field="format" required aria-label="${esc(tr('format'))}"></select></label>
      <label class="field"><span class="cm-label-with-help">${tr('folder')}${helpIcon('folderHelp',esc)}</span><input data-cm-field="folder" value="${esc(state.draft.folder)}" maxlength="180" placeholder="${esc(tr('folderPlaceholder'))}" aria-label="${esc(tr('folder'))}"></label>
    </section>
    <dialog class="cm-settings-modal" id="cm-settings-modal" data-workbench-drawer aria-labelledby="cm-settings-title">
      <header class="cm-settings-heading"><h2 id="cm-settings-title">${tr('allSettings')}</h2><div class="cm-settings-tools">${button('release',tr('releaseMemory'))}<button type="button" class="button composer-control-bare" data-cm-action="close-settings" aria-label="${esc(tr('closeSettings'))}" title="${esc(tr('closeSettings'))}"><img class="icon" src="/public/icons/x.svg" alt=""></button></div></header>
      <div class="cm-settings-body workbench-scroll"><section class="cm-settings-card cm-settings-wide cm-engine-files"><header class="cm-settings-card-heading"><h3 data-cm-checkpoint-summary>${tr('engineCheckpoint',{engine:musicRecipeName(state.draft.recipeId)})}</h3><div class="cm-actions">${button('refresh',tr('refresh'))}${button('hub',tr('hub'))}</div></header><label class="field"><span class="sr-only" data-cm-checkpoint-label>${tr('checkpoint')}</span><select data-cm-field="checkpoint" required></select></label><p class="cm-muted" data-cm-engine-help></p></section>
        <section class="cm-settings-card"><h3>${tr('advanced')}</h3><div class="cm-sampling-values">${number('steps',tr('steps'),1,10000)}${number('seed',tr('seed'),0,Number.MAX_SAFE_INTEGER)}<label class="cm-check"><input type="checkbox" data-cm-field="random"${state.random ? ' checked' : ''}>${tr('random')}</label></div></section>
        <section class="cm-settings-card" data-cm-yue-only><h3>${tr('planning')}</h3>${select('planning',['full','melody','off'],state.draft.planning).replace('<span>','<span class="sr-only">')}<p class="cm-muted">${tr('planningHelp')}</p></section>
        <section class="cm-settings-card cm-settings-wide cm-ace-options" data-cm-ace-only hidden><h3>ACE-Step 1.5</h3><p class="cm-muted">${tr('aceOptionsHelp')}</p><div class="cm-two cm-ace-fields">${number('bpm',tr('ace_bpm'),10,300)}${aceChoice('keyscale')}${aceChoice('timesignature')}${aceChoice('language')}</div><div class="cm-actions"><label class="cm-check"><input type="checkbox" data-cm-tempo-auto>${tr('aceTempoAuto')}</label><label class="cm-check"><input type="checkbox" data-cm-language-auto>${tr('aceLanguageAuto')}</label></div></section>
      </div>
      <footer class="cm-settings-footer">${button('close-settings',tr('settingsDone'))}</footer>
    </dialog>
  </section>`;
}
