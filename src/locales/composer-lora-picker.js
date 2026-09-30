import { registerMessages } from '../i18n.js';

registerMessages('composerLoraPicker', {
  en: {
    title: 'Add LoRAs', subtitle: 'Find a LoRA, add it, and keep browsing.', close: 'Done', source: 'LoRA source', assets: 'My assets', files: 'ComfyUI files',
    searchAssets: 'Search asset names or filenames', searchFiles: 'Search installed filenames or folders',
    assetsHelp: 'Saved asset names and previews. Add checks that this ComfyUI environment can use the exact local file.',
    filesHelp: 'Files available in the selected ComfyUI environment. Adding a LoRA leaves your prompt unchanged.',
    add: 'Add', added: 'Added', adding: 'Adding…', verifying: 'Checking…', alreadyAdded: '{name} is already added.', addedNotice: 'Added {name}.',
    loading: 'Loading your LoRA assets…', noAssets: 'No LoRA assets found. You can still choose from ComfyUI files.', noFiles: 'No LoRA files are available in this ComfyUI environment.', noMatches: 'No LoRAs match this search.',
    loadFailed: 'Assets could not be loaded. Try another search or use ComfyUI files.', requestFailed: 'The LoRA request could not be completed.', unverified: 'ComfyUI could not verify this exact local LoRA. Refresh the environment and try again.',
    unavailable: 'Local file is unavailable or not verified', rootFolder: 'LoRA root folder', unnamed: 'Unnamed LoRA', previous: 'Previous', next: 'Next', range: '{first}–{last} of {total}',
  },
  ko: {
    title: 'LoRA 추가', subtitle: 'LoRA를 찾아 추가하고, 계속 둘러보세요.', close: '완료', source: 'LoRA 선택 위치', assets: '내 자산', files: 'ComfyUI 파일',
    searchAssets: '자산 이름 또는 파일명 검색', searchFiles: '설치된 파일명 또는 폴더 검색',
    assetsHelp: '저장된 자산 이름과 미리보기예요. 추가할 때 이 ComfyUI 환경이 동일한 로컬 파일을 사용하는지 확인해요.',
    filesHelp: '선택한 ComfyUI 환경에서 사용할 수 있는 파일이에요. LoRA를 추가해도 프롬프트는 바뀌지 않아요.',
    add: '추가', added: '추가됨', adding: '추가 중…', verifying: '확인 중…', alreadyAdded: '{name}은 이미 추가되어 있어요.', addedNotice: '{name}을 추가했어요.',
    loading: '내 LoRA 자산을 불러오고 있어요…', noAssets: 'LoRA 자산을 찾지 못했어요. ComfyUI 파일에서 선택할 수 있어요.', noFiles: '이 ComfyUI 환경에서 사용할 수 있는 LoRA 파일이 없어요.', noMatches: '검색어에 맞는 LoRA가 없어요.',
    loadFailed: '자산을 불러오지 못했어요. 다시 검색하거나 ComfyUI 파일에서 선택하세요.', requestFailed: 'LoRA 요청을 완료하지 못했어요.', unverified: 'ComfyUI에서 동일한 로컬 LoRA 파일을 확인하지 못했어요. 환경을 새로고침하고 다시 시도하세요.',
    unavailable: '로컬 파일이 없거나 확인되지 않았어요', rootFolder: 'LoRA 기본 폴더', unnamed: '이름 없는 LoRA', previous: '이전', next: '다음', range: '전체 {total}개 중 {first}–{last}',
  },
});
