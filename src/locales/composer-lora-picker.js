import { registerMessages } from '../../shared/i18n.js';

registerMessages('composerLoraPicker', {
  en: {
    title: 'Add LoRAs', close: 'Done', search: 'Find by name', all: 'All',
    fit: 'Made for {base}', family: '{base} family', familyUnknown: 'Family not known, so every LoRA is shown', noModel: 'Model in use',
    press: 'Press to add', added: 'Added', verifying: 'Checking…', alreadyAdded: '{name} is already added.', addedNotice: 'Added {name}.',
    at: '{at} of {total}', inTray: 'Added now', trayHint: 'Turn with the wheel. Press the picture in the middle to add it.', plainFile: 'ComfyUI file · no library record',
    loading: 'Loading LoRAs…', noAssets: 'No LoRAs found.', noFit: 'No LoRAs made for {base}. Press All to see the others.', noMatches: 'No LoRAs match this search.',
    loadFailed: 'LoRAs could not be loaded. Try another search.', requestFailed: 'The LoRA request could not be completed.', unverified: 'ComfyUI could not verify this exact local LoRA. Refresh the environment and try again.',
    unnamed: 'Unnamed LoRA', previous: 'Previous', next: 'Next',
  },
  ko: {
    title: 'LoRA 추가', close: '완료', search: '이름으로 찾기', all: '전체',
    fit: '{base}에 맞는 것', family: '{base} 계열', familyUnknown: '계열을 알 수 없어 모든 LoRA를 보여 줘요', noModel: '쓰는 모델',
    press: '눌러서 넣기', added: '넣었어요', verifying: '확인 중…', alreadyAdded: '{name}은 이미 들어 있어요.', addedNotice: '{name}을 넣었어요.',
    at: '{total}개 중 {at}번째', inTray: '방금 넣은 것', trayHint: '휠로 돌리고, 가운데 그림을 누르면 들어가요.', plainFile: 'ComfyUI 파일 · 자산 기록 없음',
    loading: 'LoRA를 불러오고 있어요…', noAssets: 'LoRA를 찾지 못했어요.', noFit: '{base}에 맞는 LoRA가 없어요. 전체를 누르면 다른 것도 보여요.', noMatches: '이름에 맞는 LoRA가 없어요.',
    loadFailed: 'LoRA를 불러오지 못했어요. 다른 이름으로 찾아보세요.', requestFailed: 'LoRA 요청을 완료하지 못했어요.', unverified: 'ComfyUI에서 동일한 로컬 LoRA 파일을 확인하지 못했어요. 환경을 새로고침하고 다시 시도하세요.',
    unnamed: '이름 없는 LoRA', previous: '이전', next: '다음',
  },
});
