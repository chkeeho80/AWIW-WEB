import { registerMessages } from '../../shared/i18n.js';

registerMessages('imageEditor', {
  en: {
    imagePreparationHelp: 'Describe the change briefly, then Create edit. An installed vision assistant can use the current image and selection to prepare the change, retained details and local blending in one step. Your original request stays here. English can still be used directly.',
    imagePreparationUnavailable: 'Image-aware preparation is unavailable. Existing text translation and manual English remain available; they do not inspect the image.',
    imagePreparedHelp: 'Prepared from the current image and selection. You can edit this English instruction; Create edit uses your changes without another AI pass.',
    imagePreparedReady: 'Create edit will use these instructions. You can change the text before creating.',
    defaultRemovalPreparedHelp: 'Using a standard instruction to remove the selected content and keep its surroundings. No AI image analysis or translation was run.',
    removeRequestLabel: 'Removal request · optional',
    removeRequestPlaceholder: 'For example: remove the selected cup and keep the table. Leave empty to remove the selection.',
    preparationError_edit_prompt_stale: 'The image, selection, instruction or editing method changed, or this preparation expired. Create edit can prepare the current request again.',
    preparationError_invalid_edit_prompt_context: 'The current image and selection could not be read together. Check the image and select the area again.',
  },
  ko: {
    imagePreparationHelp: '바꿀 내용을 짧게 적고 편집 결과 만들기를 누르세요. 설치된 비전 AI가 현재 이미지와 선택 영역을 보고 변경·보존할 내용과 주변 연결을 한 번에 준비해요. 위의 원문은 유지되며 영문은 그대로 사용할 수도 있어요.',
    imagePreparationUnavailable: '이미지 기반 준비를 사용할 수 없어요. 기존 문장 번역과 영문 직접 입력은 사용할 수 있으며, 이 경우 이미지를 분석하지 않아요.',
    imagePreparedHelp: '현재 이미지와 선택 영역을 보고 준비한 영문이에요. 직접 수정한 뒤 편집 결과를 만들면 AI를 다시 호출하지 않고 수정한 내용을 사용해요.',
    imagePreparedReady: '편집 결과 만들기를 누르면 이 지시문을 사용해요. 만들기 전에 내용을 수정할 수 있어요.',
    defaultRemovalPreparedHelp: '선택한 내용을 지우고 주변을 유지하는 기본 지시문을 사용해요. AI 이미지 분석이나 번역은 실행하지 않았어요.',
    removeRequestLabel: '삭제 요청 · 선택 사항',
    removeRequestPlaceholder: '예: 선택한 컵을 지우고 탁자는 유지해줘. 비워두면 선택한 내용을 지워요.',
    preparationError_edit_prompt_stale: '이미지·선택 영역·지시문·편집 방식이 바뀌었거나 준비 시간이 지났어요. 편집 결과 만들기를 누르면 현재 요청을 다시 준비할 수 있어요.',
    preparationError_invalid_edit_prompt_context: '현재 이미지와 선택 영역을 함께 읽지 못했어요. 이미지를 확인하고 영역을 다시 선택해 주세요.',
  },
});
