import { registerMessages } from '../i18n.js';

registerMessages('galleryPostprocessing', {
  en: {
    title: 'Editing & finishing', preserved: 'Saved as a separate image. The source is unchanged.',
    dimensions: 'Saved dimensions', source: 'Source image', original: 'Original image', openSource: 'View source image', openOriginal: 'View original image',
    tools: 'Editing tools', lut: 'LUT', strength: 'LUT strength', hdr: 'HDR export', colorSpace: 'Color space', bitDepth: 'Bit depth', bitDepthValue: '{bits}-bit', format: 'Saved format', targetNits: 'Target brightness', targetNitsValue: '{nits} nits',
    hdrPreview: 'Thumbnails and further editing use an SDR preview. The saved original retains HDR.',
  },
  ko: {
    title: '편집·후보정', preserved: '별도 이미지로 저장했습니다. 원본은 그대로 유지됩니다.',
    dimensions: '저장된 크기', source: '편집에 사용한 이미지', original: '최초 원본 이미지', openSource: '편집 원본 보기', openOriginal: '최초 원본 보기',
    tools: '편집 도구', lut: 'LUT', strength: 'LUT 강도', hdr: 'HDR 저장', colorSpace: '색 공간', bitDepth: '색 깊이', bitDepthValue: '{bits}비트', format: '저장 형식', targetNits: '목표 밝기', targetNitsValue: '{nits}니트',
    hdrPreview: '썸네일과 추가 편집에는 SDR 미리보기를 사용합니다. 저장된 원본의 HDR은 유지됩니다.',
  },
});
