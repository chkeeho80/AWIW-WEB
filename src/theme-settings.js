export function renderThemeSettings(tr) {
  const preference = typeof window === 'undefined' ? 'light' : window.awiwTheme?.get() || 'light';
  return `<fieldset class="theme-settings"><legend>${tr('Theme', '테마')}</legend><div class="theme-options">${[
    ['light', tr('Light', '라이트'), tr('A bright, soft workspace', '밝고 부드러운 화면')],
    ['dark', tr('Dark', '다크'), tr('A calm, black workspace', '눈이 편안한 검은색 화면')],
    ['system', tr('System', '시스템 설정'), tr('Follow your device', '기기의 화면 모드 따르기')],
  ].map(([value, label, hint]) => `<label class="theme-choice"><input type="radio" name="appearance-theme" value="${value}" ${preference === value ? 'checked' : ''}><span class="theme-swatch theme-swatch-${value}" aria-hidden="true"><i></i><b></b><em></em></span><span class="theme-choice-title">${label}</span><small>${hint}</small></label>`).join('')}</div><p class="small muted settings-browser-note">${tr('Applies immediately and is remembered in this browser. Images and videos keep their original colors.', '바로 적용되며 이 브라우저에 저장됩니다. 이미지와 영상의 원래 색상은 유지됩니다.')}</p></fieldset>`;
}
