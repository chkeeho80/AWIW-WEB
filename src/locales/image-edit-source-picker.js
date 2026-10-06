import { registerMessages } from '../i18n.js';

registerMessages('imageEditSource', {
  en: {
    title: 'Choose an image to edit', help: 'Edit an image from your assets or bring in a file from your computer.',
    assets: 'Choose from assets', assetsHelp: 'Browse images already in your library.', file: 'Browse files', fileHelp: 'Open an image saved on your computer.',
    drop: 'Or drop an image here', formats: 'PNG, JPEG, WebP or AVIF · Up to 10 MiB', original: 'Your original image stays unchanged.',
    assetsTitle: 'Choose an image from assets', assetsDescription: 'Select an available image to open it in the editor.',
    close: 'Close', search: 'Search images', loading: 'Loading images…', choosing: 'Opening image…', reading: 'Reading image…',
    empty: 'No images found. Add a folder in Assets → Images, or browse a file from your computer.',
    noMatches: 'No images match this search.', pageEmpty: 'No available images in a supported format on this page. Try another page or browse a file.',
    loadFailed: 'Images could not be loaded.', retry: 'Try again', previous: 'Previous', next: 'Next', range: '{first}–{last} of {total}', choose: 'Edit image',
    fileType: 'Choose a PNG, JPEG, WebP or AVIF image.', fileSize: 'Choose an image up to 10 MiB.', fileEmpty: 'This image file is empty.',
    fileRead: 'The image could not be read. Choose the file again.', singleFile: 'Drop one image at a time.', openFailed: 'The image could not be opened. Try again.',
  },
  ko: {
    title: '편집할 이미지를 선택하세요', help: '자산에 있는 이미지나 컴퓨터에 저장된 파일을 불러와 편집할 수 있어요.',
    assets: '자산에서 선택', assetsHelp: '라이브러리에 등록된 이미지를 찾아보세요.', file: '파일 불러오기', fileHelp: '컴퓨터에 저장된 이미지를 열어보세요.',
    drop: '또는 이미지를 여기에 놓으세요', formats: 'PNG, JPEG, WebP, AVIF · 최대 10 MiB', original: '원본 이미지는 그대로 유지돼요.',
    assetsTitle: '자산에서 이미지 선택', assetsDescription: '사용 가능한 이미지를 선택하면 편집기가 열려요.',
    close: '닫기', search: '이미지 검색', loading: '이미지 불러오는 중…', choosing: '이미지 여는 중…', reading: '이미지 읽는 중…',
    empty: '이미지가 없어요. 자산 → 이미지에서 폴더를 추가하거나 컴퓨터의 파일을 불러오세요.',
    noMatches: '검색에 맞는 이미지가 없어요.', pageEmpty: '이 페이지에는 편집할 수 있는 이미지가 없어요. 다른 페이지를 보거나 파일을 불러오세요.',
    loadFailed: '이미지를 불러오지 못했어요.', retry: '다시 시도', previous: '이전', next: '다음', range: '{first}–{last} / {total}', choose: '이미지 편집',
    fileType: 'PNG, JPEG, WebP, AVIF 이미지를 선택하세요.', fileSize: '10 MiB 이하의 이미지를 선택하세요.', fileEmpty: '비어 있는 이미지 파일이에요.',
    fileRead: '이미지를 읽지 못했어요. 파일을 다시 선택하세요.', singleFile: '이미지를 한 번에 하나씩 놓아주세요.', openFailed: '이미지를 열지 못했어요. 다시 시도하세요.',
  },
});
