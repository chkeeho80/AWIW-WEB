export function renderThemeSettings(tr) {
  const preference = typeof window === 'undefined' ? 'light' : window.awiwTheme?.get() || 'light';
  return `<fieldset class="theme-settings"><legend>${tr('Appearance', '화면 모드')}<small>${tr('Images and videos keep their original colors.', '이미지와 영상의 원래 색은 그대로예요.')}</small></legend><div class="theme-options">${[
    ['dark', tr('Dark', '다크'), tr('A calm, black workspace', '눈이 편안한 검은색 화면')],
    ['light', tr('Light', '라이트'), tr('A bright, soft workspace', '밝고 부드러운 화면')],
    ['system', tr('System', '시스템 설정'), tr('Follow your device', '기기의 화면 모드 따르기')],
  ].map(([value, label, hint]) => `<label class="theme-choice"><input type="radio" name="appearance-theme" value="${value}" ${preference === value ? 'checked' : ''}><img class="theme-preview-image" src="/public/settings/theme-${value}.png" alt="" width="370" height="112"><span class="theme-choice-title">${label}</span><small>${hint}</small></label>`).join('')}</div></fieldset>`;
}
