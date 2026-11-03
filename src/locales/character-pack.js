import { registerMessages } from '../i18n.js';

registerMessages('characterPack', {
  en: {
    export: 'Export character pack', import: 'Import character pack', working: 'Preparing character pack…',
    help: 'Includes the character and its original images for another AWIW installation. Maximum 64 images and 32 MiB of image bytes.',
    originalMetadata: 'Original images and their embedded metadata are included.',
    exportReady: 'Character pack prepared.', imported: 'Character pack imported as a new character.',
    partialImport: 'Import did not finish. Reconstructed images and any registered Assets were kept for recovery.',
    invalid: 'This character pack could not be validated.', tooLarge: 'Character packs must fit within 64 MiB.',
  },
  ko: {
    export: '캐릭터 팩 내보내기', import: '캐릭터 팩 가져오기', working: '캐릭터 팩을 준비하는 중…',
    help: '캐릭터와 원본 이미지를 함께 담아 다른 AWIW 설치에서도 사용할 수 있어요. 이미지 최대 64개, 원본 이미지 합계 32 MiB까지 지원해요.',
    originalMetadata: '원본 이미지와 포함된 메타데이터도 함께 보관해요.',
    exportReady: '캐릭터 팩을 준비했어요.', imported: '캐릭터 팩을 새 캐릭터로 가져왔어요.',
    partialImport: '가져오기를 완료하지 못했어요. 복원을 위해 만든 이미지와 이미 등록된 자산은 보존했어요.',
    invalid: '이 캐릭터 팩을 확인할 수 없어요.', tooLarge: '캐릭터 팩은 64 MiB 이하여야 해요.',
  },
});
