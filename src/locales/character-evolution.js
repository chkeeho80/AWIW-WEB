import { registerMessages } from '../i18n.js';

registerMessages('characterEvolution',{
  en:{versionSource:'Source representative',versionSourceHelp:'This is the original character’s source image, not a newly generated result. Describe the changes and create or choose this version’s representative first. Its reference views start empty.'},
  ko:{versionSource:'원본 대표 이미지',versionSourceHelp:'새로 생성한 결과가 아니라 원본 캐릭터의 참조 원본이에요. 변경 요청대로 이 버전의 대표 이미지를 만들거나 선택한 뒤 참조 시점을 생성하세요. 이전 참조는 복사하지 않아요.'},
});

registerMessages('characterEvolution',{
  en:{profile:'Character profile',appearanceDetails:'Appearance and original generation settings',newVersion:'New version of this character',versionOf:'Version of {name}',originalCharacter:'Original character',editIdentity:'Edit the reference image',partialEdit:'Edit this image',identityEditHelp:'Keep the original character. Reference-image edits open a separate version; changed references need approval again.',editUnavailable:'Open the editable AWIW app to return an edited image to this character.',targetChanged:'This character or reference changed after editing began. The edited image remains in Assets; reopen the current reference before applying it.',manageCharacter:'Manage character',trash:'Trash',restore:'Restore character',purge:'Permanently delete',backToCharacters:'Back to characters',trashTitle:'Move {name} to Trash?',purgeTitle:'Permanently delete {name}?',trashHelp:'Restore the character, or review permanent deletion of its record and exclusive generated images. User originals and shared files are protected.',purgeHelp:'This removes the character record and reference links permanently. Images, videos and other characters are kept. This character record cannot be restored.',libraryHelp:'Closing a tab keeps its work. Trash supports restoration and reviewed permanent deletion, including optional exclusive generated files.',trashed:'Character moved to Trash. Image and video files were kept.',restored:'Character restored.',purged:'Character record deleted. Image and video files were kept.',batchSelect:'Create selected reference views',batchSelectionHelp:'Choose the views to create in sequence. Existing images remain until their replacements are saved. Review each new image before approving it.',batchChoose:'Choose at least one reference view.',batchStart:'Create selected views',batchHelp:'New images need your approval. Stopping the queue keeps a generation already in progress; it does not start the remaining views.',batchProgress:'{done} / {total} views created',batchStop:'Stop the queue',batchResume:'Resume the queue',batchRetry:'Retry {count} failed views',batchPaused:'Reference queue paused.',batch_running:'Creating views',batch_paused:'Paused',batch_complete:'Ready to review',batch_failed:'Some views need retrying',exportSettings:'Export settings JSON',exportPack:'Export character with images',packHelp:'Keeps the original images, including any metadata inside them, with this character.',packImportComplete:'Character and images imported.'},
  ko:{profile:'캐릭터 프로필',appearanceDetails:'외형과 처음 생성한 설정',newVersion:'같은 캐릭터로 새 버전',versionOf:'{name}에서 만든 버전',originalCharacter:'원본 캐릭터',editIdentity:'기준 이미지 수정',partialEdit:'이 이미지 부분 수정',identityEditHelp:'원본 캐릭터는 보존합니다. 기준 이미지 수정은 별도 버전에서 진행하며, 변경된 참조는 다시 승인해야 합니다.',editUnavailable:'편집 가능한 AWIW 앱에서 수정본을 캐릭터에 적용하세요.',targetChanged:'편집을 시작한 뒤 캐릭터나 참조가 바뀌었습니다. 수정한 이미지는 자산에 남아 있으니 현재 참조에서 다시 시작하세요.',manageCharacter:'캐릭터 관리',trash:'휴지통',restore:'캐릭터 복원',purge:'영구 삭제',backToCharacters:'캐릭터 목록으로',trashTitle:'{name}을(를) 휴지통으로 옮길까요?',purgeTitle:'{name}을(를) 영구삭제할까요?',trashHelp:'캐릭터를 복원하거나, 기록과 전용 생성 이미지의 영구 삭제 범위를 확인할 수 있어요. 사용자 원본과 공유 파일은 보호해요.',purgeHelp:'캐릭터 기록과 참조 연결을 영구삭제합니다. 이미지·영상 파일과 다른 캐릭터는 보존합니다. 이 캐릭터 기록은 복원할 수 없습니다.',libraryHelp:'탭을 닫아도 작업은 보관됩니다. 휴지통에서 복원하거나, 전용 생성 파일의 삭제 여부까지 검토해 영구 삭제할 수 있어요.',trashed:'캐릭터를 휴지통으로 옮겼습니다. 이미지·영상 파일은 보존했습니다.',restored:'캐릭터를 복원했습니다.',purged:'캐릭터 기록을 영구삭제했습니다. 이미지·영상 파일은 보존했습니다.',batchSelect:'참조 시점 선택 생성',batchSelectionHelp:'순서대로 생성할 시점을 고르세요. 수정본이 저장될 때까지 기존 이미지는 유지합니다. 새 이미지는 각각 확인한 뒤 승인하세요.',batchChoose:'생성할 참조 시점을 하나 이상 고르세요.',batchStart:'선택한 시점 생성',batchHelp:'새 이미지는 확인 후 승인해야 합니다. 대기열을 멈춰도 이미 진행 중인 생성은 유지하고, 나머지 시점은 시작하지 않습니다.',batchProgress:'참조 {done} / {total}개 생성',batchStop:'대기열 중지',batchResume:'대기열 이어가기',batchRetry:'실패한 {count}개 다시 시도',batchPaused:'참조 생성 대기열을 잠시 멈췄습니다.',batch_running:'시점 생성 중',batch_paused:'일시중지',batch_complete:'확인할 준비 완료',batch_failed:'일부 시점 재시도 필요',exportSettings:'설정 JSON 내보내기',exportPack:'이미지 포함 캐릭터 내보내기',packHelp:'원본 이미지와 이미지 안에 포함된 메타데이터도 함께 보관합니다.',packImportComplete:'캐릭터와 이미지를 가져왔습니다.'},
});

registerMessages('characterEvolution',{
  en:{chooseRepresentative:'Choose representative image',useRepresentative:'Use as this version’s representative',representativeHelp:'Choose the saved appearance to use for every new view. The original character and previous images stay intact. Existing custom view prompts are archived and previous approvals are cleared.',representativeChanged:'Representative updated. Review new views before approving them.',originalDesignHelp:'The settings below describe the original design. New reference views use the current representative’s visible clothing, hair and proportions.',nextViewPrompt:'Prompt for the next generation',nextViewPromptHelp:'This saved prompt is shared by Create view, Try again and AI generation.',sourceAppearancePromptHelp:'The current representative supplies the appearance. This saved prompt is shared by manual and AI generation.',lastExecutedPrompt:'Last submitted generation prompt',historicalPromptHelp:'Historical request settings. Editing the next prompt does not change the earlier generation.',archivedViewPrompts:'Previous representative prompts · {count}'},
  ko:{chooseRepresentative:'대표 이미지 선택',useRepresentative:'이 버전의 대표 이미지로 사용',representativeHelp:'새 시점 생성에 사용할 저장된 외형 이미지를 선택하세요. 원본 캐릭터와 이전 이미지는 보존하며, 기존 시점별 문구는 이력에 보관하고 승인은 해제합니다.',representativeChanged:'대표 이미지를 변경했습니다. 새 참조는 확인 후 승인하세요.',originalDesignHelp:'아래 설정은 처음 설계한 외형입니다. 새 참조는 현재 대표 이미지에 보이는 복장·머리·비율을 기준으로 생성합니다.',nextViewPrompt:'다음 생성에 사용할 프롬프트',nextViewPromptHelp:'시점 생성·다시 생성·AI 생성이 이 저장된 문구를 함께 사용합니다.',sourceAppearancePromptHelp:'현재 대표 이미지가 외형 기준입니다. 수동 생성과 AI 생성이 이 저장된 문구를 함께 사용합니다.',lastExecutedPrompt:'마지막 생성 요청의 프롬프트',historicalPromptHelp:'이전 요청에 사용한 설정입니다. 다음 문구를 바꿔도 과거 실행 내용은 바뀌지 않습니다.',archivedViewPrompts:'이전 대표 이미지의 문구 · {count}개'},
});

registerMessages('characterEvolution',{
  en:{
    editVersionTitle:'Edit this version',
    editVersionHelp:'Choose an image and describe what to change. The result returns to this version.',
    editTarget:'Image to edit',editRequest:'What would you like to change?',
    editRequestPlaceholder:'Keep the face and build. Make the hair silver and change the top to navy.',
    editVersionStart:'Open image editor',openingEditor:'Opening image editor…',
    editVersionSteps:'Your request opens in AI editing. Check the edit area and settings, generate and save, then choose Apply to Character.',
    editVersionPreview:'This is a read-only screen preview. You can draft the request here; editing and generation run in the full app after this update is applied.',
    versionIdentityHelp:'Changes are saved to this version. The source character and previous images are kept; changed references need approval again.',
    editRequestEmpty:'Describe what to change before opening the editor.',
    editRequestInvalid:'Keep the edit request within 4,000 characters.',
  },
  ko:{
    editVersionTitle:'이 버전 수정',
    editVersionHelp:'수정할 이미지와 바꿀 내용을 정하세요. 결과는 지금 버전에 반영됩니다.',
    editTarget:'수정할 이미지',editRequest:'어떤 부분을 바꿀까요?',
    editRequestPlaceholder:'얼굴과 체형은 유지하고 머리색은 은색으로, 상의는 남색으로 바꿔 주세요.',
    editVersionStart:'이미지 편집기 열기',openingEditor:'이미지 편집기를 여는 중…',
    editVersionSteps:'요청을 AI 편집으로 전달합니다. 편집 범위·설정 확인 → 생성·저장 → 캐릭터에 적용 순서로 진행하세요.',
    editVersionPreview:'지금은 읽기 전용 화면 미리보기입니다. 변경 요청은 여기서 작성할 수 있고, 실제 편집·생성은 이번 업데이트를 적용한 앱에서 실행합니다.',
    versionIdentityHelp:'수정 결과는 이 버전에 저장합니다. 원본 캐릭터와 이전 이미지는 보존하며, 변경된 참조는 다시 승인해야 합니다.',
    editRequestEmpty:'편집기를 열기 전에 바꿀 내용을 적어 주세요.',
    editRequestInvalid:'변경 요청은 4,000자 이내로 작성해 주세요.',
  },
});
