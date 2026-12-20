// Civitai › Search's words in English and Korean under "civitaiSearch." in the app's one dictionary. Moved from the inline
// pairs of the old search screen (2026-12-20); the wording is theirs. The download words (folder field, started) are the Civitai
// windows' own (ui/parts/civitai/text.ts).
import { registerMessages, t } from '../../../shared/i18n.js';

registerMessages('civitaiSearch', {
  en: {
    failed: 'The request failed.', eyebrow: 'Civitai search', search: 'Search Civitai', placeholder: 'What are you looking for?',
    'type-all': 'All', 'type-other': 'Other', types: 'Model type',
    'sort-best': 'Best match', 'sort-newest': 'Newest', 'sort-downloads': 'Most downloaded', 'sort-rated': 'Highest rated', hideOwned: 'Hide models I have',
    link: 'Link', hash: 'Hash', name: 'Name',
    looksExact: 'This looks like a model address, hash or ID.', enterOpens: 'Press Enter and that model opens right away.',
    helpFirst: 'Search by <b>name</b>, or paste a model <b>address · hash · AIR · ID</b> and that model opens right away.',
    helpEmpty: 'Leave it empty and press <b>Enter</b> to look around newly uploaded models.', recent: 'Searched before',
    contextFailed: 'Download folders and settings could not be loaded.', tryAgain: 'Try again', working: 'Working…', searching: 'Searching…',
    found: '{count} models found', newest: '{count} newly uploaded models', hidden: '{count} hidden because you have them', more: 'more as you scroll',
    baseMore: '+{count} more', inLibrary: 'In your library', inMyLibrary: 'In your library',
    filtered: 'Hidden by content ratings', unrated: 'Content rating unavailable', noPreview: 'No preview available',
    nothing: 'Nothing matched.', loosen: 'Try another name, or loosen the words above.', larger: 'See it larger',
    metadataOnly: 'These details came from the Civitai website. Its files have not been verified, so they cannot be downloaded here.',
    fileInLibrary: 'in your library', verified: 'verified by SHA256', noHash: 'no verified SHA256 — cannot be downloaded',
    openMine: 'Open mine', copyHash: 'Copy SHA256', noFiles: 'This version has no files to download.', checkAgain: 'Check my library again',
    openOwned: 'Open it in my library', noFile: 'No file to download', notYet: 'Cannot be downloaded yet', download: 'Download',
    onCivitai: 'See on Civitai', close: 'Close', model: 'Model', version: 'Version', published: 'Published', availability: 'Availability',
    addCreator: 'Add this creator to a feed', creatorPage: 'Creator page', pictures: 'Pictures made with this model', picture: 'Picture',
    pictureBy: 'This picture is by', addFeed: 'Add to a feed', pictureOn: 'Picture on Civitai', haveIt: 'have it',
    triggers: 'Trigger words · click one to copy it', makePicture: 'Make a picture with these', fileTo: 'File to download', whereTo: 'Where it goes',
   
   
    about: 'About this version', less: 'Show less', readAll: 'Read all of it', details: 'Model details', preview: 'Preview',
    gateTitle: 'First choose which content ratings you want to see.', gateText: 'The choice applies to Search, Curate and image collections alike.',
    chooseRatings: 'Choose content ratings', showing: 'Showing', ratingsTitle: 'Choose which content ratings to show',
    baseModel: 'Base model', anyBase: 'Any base model', baseModels: 'Base models', anyCreator: 'Any creator', creator: 'Creator',
    baseOf: '{count} of {all} base models', baseAll: '{all} base models · type to narrow them down', baseAny: 'Any base model',
    baseNone: 'No base model by that name. Press Enter to search with what you typed anyway.',
    copied: 'Copied', copyHashFailed: 'Could not copy the hash. Select it and copy it manually.',
    copyFailed: 'Could not copy. Select the trigger words and copy manually.',
  },
  ko: {
    failed: '요청을 처리하지 못했습니다.', eyebrow: 'Civitai 검색', search: 'Civitai 검색', placeholder: '무엇을 찾을까요',
    'type-all': '전체', 'type-other': '그 밖에', types: '모델 종류',
    'sort-best': '관련순', 'sort-newest': '최신순', 'sort-downloads': '많이 받은 순', 'sort-rated': '평점순', hideOwned: '가진 모델 숨기기',
    link: '링크', hash: '해시', name: '이름',
    looksExact: '모델 주소·해시·번호로 보입니다.', enterOpens: 'Enter를 누르면 그 모델이 바로 열립니다.',
    helpFirst: '<b>이름</b>으로 찾거나, 모델 <b>주소 · 해시 · AIR · 번호</b>를 붙여 넣으면 그 모델이 바로 열립니다.',
    helpEmpty: '비운 채 <b>Enter</b>를 누르면 새로 올라온 모델을 둘러봅니다.', recent: '전에 찾은 것',
    contextFailed: '다운로드 폴더와 설정을 불러오지 못했습니다.', tryAgain: '다시 시도', working: '처리 중…', searching: '찾는 중…',
    found: '찾은 모델 {count}개', newest: '새로 올라온 모델 {count}개', hidden: '가진 모델 {count}개 숨김', more: '내리면 더 나옵니다',
    baseMore: '외 {count}개', inLibrary: '가지고 있음', inMyLibrary: '내 라이브러리에 있음',
    filtered: '콘텐츠 등급 설정으로 숨김', unrated: '콘텐츠 등급 정보 없음', noPreview: '미리보기 없음',
    nothing: '맞는 모델이 없습니다.', loosen: '다른 이름으로 찾거나 위의 조건을 풀어 보세요.', larger: '크게 보기',
    metadataOnly: 'Civitai 웹사이트에서 불러온 정보입니다. 파일이 확인되지 않아 여기서는 받을 수 없습니다.',
    fileInLibrary: '라이브러리에 있음', verified: 'SHA256 확인됨', noHash: '확인용 SHA256 없음 — 받을 수 없음',
    openMine: '내 것 열기', copyHash: 'SHA256 복사', noFiles: '이 버전에는 받을 파일이 없습니다.', checkAgain: '내 라이브러리 다시 확인',
    openOwned: '내 라이브러리에서 열기', noFile: '받을 파일 없음', notYet: '아직 받을 수 없음', download: '받기',
    onCivitai: 'Civitai에서 보기', close: '닫기', model: '모델', version: '버전', published: '게시', availability: '공개 상태',
    addCreator: '이 제작자를 피드에 추가', creatorPage: '제작자 페이지', pictures: '이 모델로 만든 그림', picture: '그림',
    pictureBy: '이 그림을 만든 사람', addFeed: '피드에 추가', pictureOn: 'Civitai의 이 그림', haveIt: '보유',
    triggers: '부르는 낱말 · 누르면 복사', makePicture: '이 낱말로 그림 만들기', fileTo: '받을 파일', whereTo: '받을 곳',
   
   
    about: '이 버전 설명', less: '줄이기', readAll: '전부 읽기', details: '모델 상세', preview: '미리보기',
    gateTitle: '먼저 어떤 등급의 콘텐츠를 볼지 고르세요.', gateText: '고른 등급은 검색, 큐레이트, 이미지 컬렉션에 함께 적용됩니다.',
    chooseRatings: '콘텐츠 등급 고르기', showing: '보는 등급', ratingsTitle: '표시할 콘텐츠 등급 고르기',
    baseModel: '기반 모델', anyBase: '기반 모델 아무거나', baseModels: '기반 모델 목록', anyCreator: '만든 사람 아무나', creator: '제작자',
    baseOf: '기반 모델 {all}개 가운데 {count}개', baseAll: '기반 모델 {all}개 · 치면 추려집니다', baseAny: '아무거나',
    baseNone: '그 이름의 기반 모델이 없습니다. Enter를 누르면 친 글자 그대로 찾습니다.',
    copied: '복사됨', copyHashFailed: '해시를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.',
    copyFailed: '복사하지 못했습니다. 트리거 단어를 선택해 직접 복사하세요.',
  },
});

export const tr = (key: string, values?: Record<string, string | number>) => t('civitaiSearch.' + key, values);
