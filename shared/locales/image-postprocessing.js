import { registerMessages } from '../i18n.js';

// Kept local so the editor never contacts its remote translation service.
export const filerobotKoreanMessages = {
  name: '이름', save: '저장', saveAs: '다른 이름으로 저장', back: '뒤로', loading: '불러오는 중…',
  resetOperations: '모든 편집 초기화', changesLoseWarningHint: '편집 내용을 모두 초기화할까요?',
  discardChangesWarningHint: '저장하지 않은 편집 내용이 사라져요.', cancel: '취소', apply: '적용', warning: '확인', confirm: '확인', discardChanges: '변경 취소',
  undoTitle: '이전 편집으로', redoTitle: '편집 다시 적용', showImageTitle: '원본 보기', zoomInTitle: '확대', zoomOutTitle: '축소', toggleZoomMenuTitle: '확대 비율',
  adjustTab: '크롭·회전', finetuneTab: '색보정', filtersTab: '필터', resize: '크기 조절', resizeTab: '크기 조절', imageName: '이미지 이름',
  invalidImageError: '이미지를 읽지 못했어요.', uploadImageError: '이미지를 불러오지 못했어요.', cropTool: '크롭', original: '원본', custom: '직접 설정', square: '정사각형',
  landscape: '가로', portrait: '세로', ellipse: '타원', classicTv: '클래식 TV', cinemascope: '시네마스코프',
  brightnessTool: '밝기', contrastTool: '대비', unFlipX: '좌우 반전 취소', flipX: '좌우 반전', unFlipY: '상하 반전 취소', flipY: '상하 반전',
  hsvTool: '색조·채도', hue: '색조', brightness: '밝기', saturation: '채도', value: '명도', importing: '가져오는 중…',
  resizeWidthTitle: '너비 (픽셀)', resizeHeightTitle: '높이 (픽셀)', toggleRatioLockTitle: '비율 고정 전환', resetSize: '원래 크기로', rotateTool: '회전', warmthTool: '색온도',
  opacity: '불투명도', transparency: '투명도', horizontal: '가로', vertical: '세로', size: '크기',
  format: '형식', extension: '확장자', quality: '품질', nameIsRequired: '이름을 입력하세요.',
  imageDimensionsHoverTitle: '저장할 이미지 크기 (너비 × 높이)', cropSizeLowerThanResizedWarning: '선택한 영역보다 크게 확대하면 화질이 낮아질 수 있어요.',
  actualSize: '실제 크기 (100%)', fitSize: '화면에 맞게', mutualizedFailedToLoadImg: '이미지를 불러오지 못했어요.', tabsMenu: '편집 메뉴', width: '너비', height: '높이', plus: '+',
  cropItemNoEffect: '이 크롭 항목의 미리보기가 없어요.',
};

registerMessages('imagePostprocessing', {
  en: {
    editorError: 'The local editing tools could not be loaded. Try opening the image again.',
    sourceError: 'The image could not be opened.',
    error: 'The image could not be processed.',
    draftMissing: 'The original editing source is no longer available. Open the image from assets again.',
    lutError: 'Choose a .cube LUT file up to 10 MiB.',
    hdrEnvironment: 'Choose and start a Comfy execution environment for HDR export.',
    hdrUnavailable: 'HDR export is not available in this environment.',
  },
  ko: {
    editorError: '로컬 편집 도구를 불러오지 못했어요. 이미지를 다시 열어 주세요.',
    sourceError: '이미지를 열지 못했어요.',
    error: '이미지를 처리하지 못했어요.',
    draftMissing: '편집에 사용한 원본을 찾지 못했어요. 자산에서 이미지를 다시 열어 주세요.',
    lutError: '10 MiB 이하의 .cube LUT 파일을 선택하세요.',
    hdrEnvironment: 'HDR 저장에 사용할 Comfy 실행 환경을 선택하고 시작하세요.',
    hdrUnavailable: '이 환경에서는 HDR로 저장할 수 없어요.',
  },
});
