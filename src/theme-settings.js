export function renderThemeSettings(tr) {
  const preference = typeof window === 'undefined' ? 'dark' : window.awiwTheme?.get() || 'dark';
  return `<fieldset class="theme-settings"><legend>${tr('Appearance', '화면 모드')}<small>${tr('Images and videos keep their original colors.', '이미지와 영상의 원래 색은 그대로예요.')}</small></legend><div class="theme-options">${[
    ['dark', tr('Dark', '다크'), tr('A calm, black workspace', '눈이 편안한 검은색 화면')],
  ].map(([value, label, hint]) => `<label class="theme-choice"><input type="radio" name="appearance-theme" value="${value}" ${preference === value ? 'checked' : ''}><img class="theme-preview-image" src="/public/settings/theme-${value}.png" alt="" width="370" height="112"><span class="theme-choice-title">${label}</span><small>${hint}</small></label>`).join('')}</div><p class="theme-later">${tr('More themes will come later.', '다른 테마는 나중에 더해질 예정이에요.')}</p></fieldset>`;
}
