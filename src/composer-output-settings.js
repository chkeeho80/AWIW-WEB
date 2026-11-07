import { registerMessages, t } from './i18n.js';
import { renderIcon } from './icons.js';
import { renderComposerIconButton } from './composer-controls.js';

registerMessages('composerOutput', {
  en: {
    title:'Save', format:'Format', folder:'Save folder', automatic:'Automatic',
    browse:'Browse folder', reset:'Use automatic folder', chooseFolder:'Choose save folder',
    outsideRoot:'Choose a subfolder inside the ComfyUI output folder.',
  },
  ko: {
    title:'저장', format:'파일 형식', folder:'저장 폴더', automatic:'자동',
    browse:'폴더 선택', reset:'자동 저장 폴더로 복귀', chooseFolder:'저장 폴더 선택',
    outsideRoot:'ComfyUI 출력 폴더 안의 하위 폴더를 선택하세요.',
  },
});

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const composerOutputText = key => t(`composerOutput.${key}`);

// Adapters retain their own draft fields, validation and output-path rules.
export function renderComposerOutputSettings({format, detail='', folder, options='', notes='', className=''}) {
  return `<section class="composer-output-settings ${esc(className)}" aria-label="${esc(composerOutputText('title'))}"><h2>${esc(composerOutputText('title'))}</h2><div class="composer-output-format" data-has-detail="${Boolean(detail)}">${format}${detail}</div>${folder}${options?`<div class="composer-output-extra">${options}</div>`:''}${notes?`<div class="composer-output-notes">${notes}</div>`:''}</section>`;
}

export function renderComposerOutputFolder({id, value, placeholder='', fieldAttributes='', pathAttributes='', browseAttributes='', resetAttributes='', canBrowse=false, destination='', help='', maxLength=180, className=''}) {
  const info = help ? `<span class="composer-output-help" role="note" tabindex="0" title="${esc(help)}" aria-label="${esc(help)}">${renderIcon('circle-info',{size:14})}</span>` : '';
  const browse = renderComposerIconButton({icon:'folder-open',label:composerOutputText('browse'),attributes:browseAttributes,disabled:!canBrowse});
  const reset = renderComposerIconButton({icon:'rotate-ccw',label:composerOutputText('reset'),attributes:resetAttributes,disabled:!value});
  return `<div class="composer-output-folder ${esc(className)}"><div class="composer-output-label"><label for="${esc(id)}">${esc(composerOutputText('folder'))}</label>${info}</div><div class="composer-output-folder-row"><input id="${esc(id)}" type="text" ${fieldAttributes} value="${esc(value)}" maxlength="${maxLength}" placeholder="${esc(placeholder||composerOutputText('automatic'))}" spellcheck="false" aria-describedby="${esc(id)}-help ${esc(id)}-path">${browse}${reset}</div><span id="${esc(id)}-help" class="sr-only">${esc(help)}</span><code id="${esc(id)}-path" ${pathAttributes} title="${esc(destination)}">${esc(destination)}</code></div>`;
}
