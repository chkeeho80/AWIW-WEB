import { registerMessages, t, getLocale } from './i18n.js';

// Character's stage before a face is chosen: one sentence says who the person is (each underlined word opens its choices),
// the person-to-be stands in the light beside it, and the faces made for them circle the head until one is chosen.
// Every control keeps the attributes the studio already listens to (data-cs-field, data-cs-input, data-cs-action, data-cs-name).

registerMessages('characterStage', {
  en: {
    kicker: 'Create a character', whoTitle: 'Who are you making?', whoHelp: 'Tap an underlined word to change it — the person on the stage follows.',
    facesKicker: 'The face', facesTitle: 'Whose face is it?', facesHelp: 'Tap a circling face to see it large, then make it this person.',
    making: 'Making faces · {done} of {total}', waiting: 'The faces appear here as they are made',
    name: 'Name', namePlaceholder: 'Give your character a name', details: 'More details', settings: 'All settings', fromAssets: 'From Assets',
    makeFaces: 'Make face candidates', moreFaces: 'Make {count} more', made: '{count} made', editLook: 'Change the look', stop: 'Stop',
    plan: '{count} face candidates', wayOne: 'One model', wayMany: 'Each model', size: 'Size', close: 'Close',
    sentence: 'A {age}-year-old {heritage} {gender}, {height} tall with a {bodyType} build. {skinTone} skin, a {faceShape} face, {eyes} eyes. {hairStyle} hair in {hairColor}. Wearing {outfit}, {style}.',
  },
  ko: {
    kicker: '캐릭터 만들기', whoTitle: '누구를 만들까요?', whoHelp: '밑줄 친 말을 눌러 바꾸면 무대의 사람이 따라 바뀌어요',
    facesKicker: '기준 얼굴', facesTitle: '누구의 얼굴일까요?', facesHelp: '돌고 있는 얼굴을 눌러 크게 보고, 이 사람으로 정해요',
    making: '얼굴을 만드는 중 · {done}/{total}', waiting: '얼굴이 만들어지는 대로 여기에 나타나요',
    name: '이름', namePlaceholder: '캐릭터에게 이름을 지어 주세요', details: '세부 모습', settings: '모든 설정', fromAssets: '자산에서 고르기',
    makeFaces: '얼굴 후보 만들기', moreFaces: '{count}장 더', made: '{count}장 나옴', editLook: '모습 고치기', stop: '멈추기',
    plan: '얼굴 후보 {count}장', wayOne: '한 모델로', wayMany: '모델마다', size: '크기', close: '닫기',
    sentence: '{age} {heritage} {gender}, 키 {height}에 {bodyType} 몸. 피부는 {skinTone}, {faceShape} 얼굴에 {eyes} 눈. {hairStyle}, 머리색은 {hairColor}. {outfit} 차림, {style}.',
  },
});
const st = (key, values) => t('characterStage.' + key, values);

export const CHARACTER_STAGE_WORDS = ['age', 'heritage', 'gender', 'height', 'bodyType', 'skinTone', 'faceShape', 'eyes', 'hairStyle', 'hairColor', 'outfit', 'style'];
const NUMBER_WORDS = new Set(['age', 'height']);
const KEEP_CASE = new Set(['heritage']);

/** The sentence, with every changeable word a button. */
export function characterStageSentence({ appearance, optionLabel, esc, openWord = '', disabled = false }) {
  const english = !String(getLocale() || '').startsWith('ko');
  const words = {};
  for (const key of CHARACTER_STAGE_WORDS) {
    let label = optionLabel(key, appearance[key]);
    if (english && !KEEP_CASE.has(key)) label = label.toLocaleLowerCase();
    if (english && key === 'age') label = String(appearance.age ?? label).replace(/\D+$/, '');
    words[key] = `<button type="button" class="cs-word${openWord === key ? ' is-open' : ''}" data-cs-word="${key}" aria-expanded="${openWord === key}"${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  }
  // The template is plain text with {word} slots: escape the text, then put the buttons in.
  return esc(st('sentence', Object.fromEntries(CHARACTER_STAGE_WORDS.map(key => [key, `\u0000${key}\u0000`]))))
    .replace(/\u0000(\w+)\u0000/g, (_, key) => words[key] || '');
}

/** The choices of the word that is open: chips that set it (or a number box for age and height). */
export function characterStageTray({ field, appearance, esc, disabled = false, label }) {
  if (!field) return '';
  const value = appearance[field.key];
  if (NUMBER_WORDS.has(field.key)) {
    const [min, max] = field.key === 'age' ? [18, 80] : [140, 210];
    const quick = field.key === 'age' ? [20, 22, 25, 28, 30, 35, 40, 50] : [165, 170, 175, 180, 185, 190];
    return `<div class="cs-tray" data-cs-tray="${field.key}" role="group" aria-label="${esc(label)}"><label class="cs-tray-number"><span>${esc(label)}</span><input type="number" inputmode="numeric" min="${min}" max="${max}" step="1" data-cs-input="${field.key}" value="${esc(value)}"${disabled ? ' disabled' : ''}></label>${quick.map(n => `<button type="button" data-cs-field="${field.key}" data-value="${n}" aria-pressed="${String(n) === String(value)}"${disabled ? ' disabled' : ''}>${n}</button>`).join('')}</div>`;
  }
  return `<div class="cs-tray" data-cs-tray="${field.key}" role="group" aria-label="${esc(label)}">${field.options.map(option => `<button type="button" data-cs-field="${field.key}" data-value="${esc(option.value)}" aria-pressed="${value === option.value}"${disabled ? ' disabled' : ''}>${esc(t(option.labelKey))}</button>`).join('')}</div>`;
}

/**
 * The whole stage. mode: 'who' (the look), 'faces' (candidates circling). Returns the markup; the scene is mounted after.
 * ctx: { draft, mode, openWord, fields, optionLabel, esc, icon, imageUrl, recipes, faceWay, candidateRun, busy, readOnly, loading, ready, size, loras }
 */
export function characterStageView(ctx) {
  const { draft, mode, esc, icon, imageUrl, busy, readOnly, loading, ready, candidateRun, faceWay } = ctx;
  const faces = draft.candidates.filter(row => !row.versionSource);
  const field = ctx.fields.find(row => row.key === ctx.openWord);
  const words = mode === 'who'
    ? `<section class="cs-stage-words"><p class="cs-stage-kicker">${esc(st('kicker'))}</p><h2>${esc(st('whoTitle'))}</h2><p class="cs-stage-help">${esc(st('whoHelp'))}</p>
        <p class="cs-sentence" data-cs-sentence>${characterStageSentence({ appearance: draft.appearance, optionLabel: ctx.optionLabel, esc, openWord: ctx.openWord, disabled: busy })}</p>
        <div data-cs-tray-slot>${characterStageTray({ field, appearance: draft.appearance, esc, disabled: busy, label: field ? t(field.labelKey) : '' })}</div></section>`
    : `<header class="cs-stage-title"><p class="cs-stage-kicker">${esc(st('facesKicker'))}</p><h2>${esc(st('facesTitle'))}</h2><p class="cs-stage-help">${esc(faces.length ? st('facesHelp') : st('waiting'))}</p></header>`;
  const waiting = candidateRun ? Math.max(0, candidateRun.total - candidateRun.done) : 0;
  const orbit = mode === 'faces'
    ? faces.map((row, index) => `<button type="button" class="cs-orbit-face${row.assetId === ctx.look ? ' is-picked' : ''}" data-cs-action="candidate-look" data-id="${esc(row.assetId)}" aria-label="${esc(t('characterStudio.candidateNumber', { number: index + 1 }))}"><img src="${esc(imageUrl(row))}" alt="" draggable="false"><span>${esc(t('characterStudio.candidateNumber', { number: index + 1 }))}</span></button>`).join('')
      + Array.from({ length: waiting }, () => '<span class="cs-orbit-face is-waiting" aria-hidden="true"></span>').join('')
    : '';
  // The face being looked at stands large beside the person (who steps aside), with the way through the others and the choice.
  const lookAt = mode === 'faces' ? faces.findIndex(row => row.assetId === ctx.look) : -1, lookRow = faces[lookAt];
  const tt = key => t('characterStudio.' + key);
  const look = lookRow ? `<section class="cs-stage-look" aria-label="${esc(t('characterStudio.candidateNumber', { number: lookAt + 1 }))}">
      <button type="button" class="cs-look-close" data-cs-action="stage-look-close" aria-label="${esc(tt('close'))}" title="${esc(tt('close'))}">${icon('x')}</button>
      <div class="cs-look-frame">${faces.length > 1 ? `<button type="button" class="cs-look-step" data-cs-action="candidate-look-move" data-value="-1" aria-label="${esc(tt('lookPrev'))}">${icon('chevron-left')}</button>` : ''}<img class="cs-look-picture" data-id="${esc(lookRow.assetId)}" src="${esc(imageUrl(lookRow))}" alt="">${faces.length > 1 ? `<button type="button" class="cs-look-step is-next" data-cs-action="candidate-look-move" data-value="1" aria-label="${esc(tt('lookNext'))}">${icon('chevron-right')}</button>` : ''}</div>
      <p class="cs-look-meta"><b>${lookAt + 1}</b> / ${faces.length}${lookRow.recipeName ? ` · ${esc(lookRow.recipeName)}` : ''}</p>
      <button type="button" class="cs-stage-make cs-look-choose" data-cs-action="confirm" data-id="${esc(lookRow.assetId)}"${busy || readOnly ? ' disabled' : ''}>${icon('check')}<span>${esc(tt('confirmFace'))}</span></button>
      <p class="cs-look-note">${esc(tt('lookChooseNote'))}</p></section>` : '';
  const way = `<span class="cs-stage-way" role="group" aria-label="${esc(t('characterStudio.faceWay'))}"><button type="button" data-cs-action="face-way" data-value="one" aria-pressed="${!faceWay.spread}"${candidateRun ? ' disabled' : ''}>${esc(st('wayOne'))}</button><button type="button" data-cs-action="face-way" data-value="many" aria-pressed="${faceWay.spread}"${candidateRun ? ' disabled' : ''}>${esc(st('wayMany'))}</button></span>`;
  const model = faceWay.spread
    ? ctx.recipes.filter(row => faceWay.models.includes(row.id)).map(row => `<span class="sf-chip">${esc(row.name)}</span>`).join('')
    : `<label class="sf-chip is-strong cs-stage-model"><i class="sf-dot" style="--sf-dot:#ffcfa8"></i><span class="sr-only">${esc(t('characterStudio.model'))}</span><select data-cs-recipe${busy ? ' disabled' : ''}>${ctx.recipes.map(row => `<option value="${esc(row.id)}"${row.id === draft.candidateRecipeId ? ' selected' : ''}${row.available === false ? ' disabled' : ''}>${esc(row.name)}</option>`).join('')}</select></label>`;
  const count = faceWay.spread ? faceWay.models.length : 3;
  const chips = `<div class="cs-stage-chips">${model}${way}<button type="button" class="sf-chip" data-cs-action="stage-settings">${esc(ctx.size)}</button><button type="button" class="sf-chip" data-cs-action="stage-settings">LoRA ${ctx.loras}</button><span class="cs-grow"></span><button type="button" class="sf-chip" data-cs-action="assets"${loading || busy ? ' disabled' : ''}>${icon('folder-open')}<span>${esc(st('fromAssets'))}</span></button><button type="button" class="sf-chip" data-cs-action="stage-details">${esc(st('details'))}</button><button type="button" class="sf-chip" data-cs-action="stage-settings">${esc(st('settings'))}</button></div>`;
  const nameLine = `<label class="cs-stage-name"><span>${esc(st('name'))}</span><input data-cs-name maxlength="160" placeholder="${esc(st('namePlaceholder'))}" value="${esc(draft.name)}"${busy || readOnly ? ' disabled' : ''}></label>`;
  const make = candidateRun
    ? `<span class="cs-stage-run" role="status"><span class="cs-spin"></span>${esc(st('making', { done: candidateRun.done, total: candidateRun.total }))}</span><button type="button" class="cs-stage-ghost" data-cs-action="candidates-stop"${candidateRun.stopped ? ' disabled' : ''}>${esc(st('stop'))}</button>`
    : mode === 'faces'
      ? `<span>${esc(st('made', { count: faces.length }))}</span><button type="button" class="cs-stage-ghost" data-cs-action="step" data-index="0"${busy ? ' disabled' : ''}>${esc(st('editLook'))}</button><button type="button" class="cs-stage-ghost" data-cs-action="generate"${readOnly || loading || busy || !ready ? ' disabled' : ''}>${esc(st('moreFaces', { count }))}</button>`
      : `<span>${esc(st('plan', { count }))}</span><button type="button" class="cs-stage-make" data-cs-action="generate"${readOnly || loading || busy || !ready ? ' disabled' : ''}>${icon('sparkles')}<span>${esc(loading ? t('characterStudio.loading') : st('makeFaces'))}</span></button>`;
  return `<div class="cs-stage" data-cs-stage="${mode}"${look ? ' data-cs-look' : ''}>
    <div class="cs-scene" data-cs-scene aria-hidden="true"><canvas></canvas></div>
    <div class="cs-stage-spot" aria-hidden="true"></div>
    ${words}<div class="cs-orbit">${orbit}</div>${look}
    <div class="cs-stage-dock">${chips}<div class="cs-stage-line">${nameLine}</div><div class="cs-stage-foot">${ctx.error ? `<p class="cs-error">${esc(ctx.error)}</p>` : ''}${make}</div></div>
  </div>`;
}
