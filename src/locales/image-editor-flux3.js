import { registerMessages } from '../../shared/i18n.js';

registerMessages('imageEditor', {
  en: {
    qwenReferenceChoice: 'Qwen reference',
    flux3Choice: 'FLUX.3 reference',
    flux3ReferenceEdit: 'Reference-guided editing · FLUX.3 Image Klein',
    flux3NotReady: 'FLUX.3 reference editing is not ready. Check its models and ComfyUI support.',
    flux3CaptionLabel: 'What should change?',
    flux3CaptionPlaceholder: 'For example: change the jacket to blue and keep the face and pose.',
    flux3CaptionHelp: 'FLUX.3 uses the original image as a reference. Describe the change briefly; you do not need to write a complete scene caption. Prepared instructions can be edited before another creation.',
    flux3CaptionEmpty: 'Describe the complete scene that should remain after removing the selected content.',
    flux3MemoryHelp: 'FLUX.3 reference editing loads its diffusion model, Qwen3-VL 4B text encoder and Flux.2 VAE. Memory use depends on file precision, image size and ComfyUI memory mode. File verification is separate from a successful generation on this PC.',
    flux3Official: 'Official FLUX.3 models and guidance',
  },
  ko: {
    qwenReferenceChoice: 'Qwen 참조 편집',
    flux3Choice: 'FLUX.3 참조 편집',
    flux3ReferenceEdit: '참조 이미지 기반 편집 · FLUX.3 Image Klein',
    flux3NotReady: 'FLUX.3 참조 편집이 준비되지 않았어요. 모델과 ComfyUI 지원 여부를 확인하세요.',
    flux3CaptionLabel: '어떻게 바꿀까요?',
    flux3CaptionPlaceholder: '예: 재킷을 파란색으로 바꾸고 얼굴과 자세는 유지해줘.',
    flux3CaptionHelp: 'FLUX.3는 원본 이미지를 참조해요. 바꿀 내용만 짧게 적어도 되며, 전체 장면 캡션을 직접 쓸 필요는 없어요. 준비된 지시문은 다음 생성 전에 수정할 수 있어요.',
    flux3CaptionEmpty: '선택한 내용을 지운 뒤 남아야 할 전체 장면을 설명하세요.',
    flux3MemoryHelp: 'FLUX.3 참조 편집은 확산 모델·Qwen3-VL 4B 텍스트 인코더·Flux.2 VAE를 불러와요. 메모리 사용량은 파일 정밀도·이미지 크기·ComfyUI 메모리 모드에 따라 달라져요. 파일 검증과 이 PC에서의 생성 성공 여부는 별개예요.',
    flux3Official: 'FLUX.3 공식 모델 및 사용 안내',
  },
});
