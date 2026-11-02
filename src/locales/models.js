export const modelsMessages = {
  en: {
    studioKicker: 'ASSETS / MODELS', studioTitle: 'Model library', studioDescription: 'Your models, styles and reusable ingredients.',
    expandFolder: 'Expand folder {path}', collapseFolder: 'Collapse folder {path}', expandDrive: 'Expand {name}', collapseDrive: 'Collapse {name}', otherLocations: 'Other locations',
    missingRecordTitle: 'Original file missing', missingRecordHint: 'This model is no longer in its registered folder. You can remove its saved library entry.',
    removeLibraryRecord: 'Remove library record', removeRecordQuestion: 'Remove this library record?',
    removeRecordHint: 'Removes this model’s saved library entry and its local Civitai link. Files in your folders and shared Civitai information are kept.',
    removeRecordReturnHint: 'If the model file returns later, it will be indexed as a new entry.',
    confirmRemoveRecord: 'Remove record', removingRecord: 'Removing…', recordRemoved: 'Library record removed.',
    video:'Video',videoHoverHint:'Hover or focus to preview video. Open details for playback controls.',videoPreview:'Model video preview',playVideo:'Play video',videoUnavailable:'Video could not play. Press Play to try again.',
    localGalleryImages:'Local Gallery images',loadingRelated:'Finding related images…',noRelatedImages:'No related local images have been identified.',invalidRelated:'The related-image response could not be read.',relatedCoverage:'Metadata read for {read} of {total} indexed images.',relatedShowing:'Showing {count} of {total} matches.',relatedExact:'File match',relatedResource:'Resource link',relatedCandidate:'Candidate',
    civitaiExamples:'Civitai examples',civitaiExamplesHelp:'Example previews from the cached Civitai model version.',noCivitaiExamples:'No cached example previews are available.',civitaiExample:'Civitai example',viewExample:'View example {count}',previousExamples:'Previous examples',nextExamples:'Next examples',restorePreview:'Model preview',cachedModel:'Cached Civitai model',remoteOnlyHelp:'No local model file is linked to this detail.',civitaiFiles:'Civitai version files',
    modelIdentity: 'Model identity', localFile: 'Local file', family: 'Family', familyEvidence: 'Family classification source', openPreview: 'Open large preview', closePreview: 'Close preview',
    trainingDatasets: 'Datasets', dataset: 'Dataset', images: 'Images', repeats: 'Repeats', resolutionBuckets: 'Resolution buckets', samples: 'Samples', trainingTags: 'Training tags', trainingTagsHint: 'Tag frequencies in the training data. These are not trigger words.', notes: 'Notes',
    metadataModel: 'Model information', metadataTraining: 'Training', metadataNetwork: 'Network', metadataOptimization: 'Optimization', recordedTitle: 'Recorded title',
    weightsPrecision: 'Weights precision', resolution: 'Resolution', predictionType: 'Prediction', modelDate: 'Model date', software: 'Training software',
    epoch: 'Epoch', plannedEpochs: 'Planned epochs', trainingSteps: 'Steps', plannedSteps: 'Planned steps', trainerEpoch: 'Trainer-reported epoch', trainerSteps: 'Trainer-reported steps', trainingSamples: 'Training samples (with repeats)', regularizationSamples: 'Regularization samples', trainingPrecision: 'Training precision', trainingStarted: 'Started', trainingFinished: 'Finished',
    networkModule: 'Network', networkRank: 'Rank', networkAlpha: 'Alpha', networkDropout: 'Dropout', convolutionRank: 'Convolution rank', convolutionAlpha: 'Convolution alpha', networkAlgorithm: 'Algorithm',
    optimizer: 'Optimizer', learningRate: 'Learning rate', unetLearningRate: 'UNet learning rate', textEncoderLearningRate: 'Text encoder learning rate', lrScheduler: 'Scheduler', totalBatchSize: 'Total batch size', batchSize: 'Batch size', batchSizePerDevice: 'Batch size per device', gradientAccumulation: 'Gradient accumulation', gradientCheckpointing: 'Gradient checkpointing',
    localLibraryOne: 'Local models · {count} folder', modelCountOne: '{count} model', foldersScanningOne: 'Scanning {count} folder', rawFieldsOne: '{count} field', baseEvidenceLabel: 'Base classification evidence',
    unknown: 'Unknown', unknownBase: 'Unknown base', allModels: 'All models', allFolders: 'All folders', classification: 'Classification', folders: 'Folders',
    checkpoints: 'Checkpoints', diffusion: 'Diffusion', loras: 'LoRAs', other: 'Other',
    otherCategoryHint: 'Model packages and files without a recognized model type are collected here.',
    available: 'File available', missing: 'File missing', unverified: 'Needs verification', idle: 'Not scanned', scanning: 'Scanning', ready: 'Scan complete', error: 'Scan failed',
    staleItem: 'Previous result · verification needed', scanningItem: 'Rescanning · previous result', noPreview: 'No local preview', previewFailed: 'Could not read the preview.', localPreview: 'Local preview',
    inferredBase: 'Inferred from {source}: {evidence}', declaredBase: 'Recorded in {source}', embedded: 'embedded metadata', tensor: 'tensor structure', 'civitai-sidecar': 'Civitai sidecar', 'local-sidecar': 'local sidecar', path: 'folder path', filename: 'filename', computed: 'Computed locally',
    libraryHint: 'Browse model files and installed model packages in one library.', loadingModels: 'Loading models', failedModels: 'Could not load the models', retry: 'Try again',
    scanningTitle: 'Scanning your model folders', scanningHint: 'Models appear here as the completed scan is added to the index.', noMatches: 'No models match these filters', noMatchesHint: 'Try another search or classification.', emptyModels: 'No models found yet', emptyModelsHint: 'Register a folder containing your models, or check the existing folder paths and scan status.', resetFilters: 'Reset filters',
    registerLater: 'No models yet? Explore Composer', exploreComposer: 'Explore Composer', registerLaterHelp: 'You can register model folders later. Composer explains the models and setup needed for each creation.', viewTasks: 'View progress in Tasks', backgroundNavigationHelp: 'You can switch screens, browse models already added, or prepare a Composer while indexing continues. Progress is in Tasks. Closing a browser tab does not stop this work; stopping the local AWIW server does.',
    manageFolders: 'Manage folders', detailsLabel: 'View details for {name}', detailTitle: 'Model details', closeDetail: 'Close model details', loadingDetail: 'Loading model details…', overview: 'Overview', fileTab: 'File', metadataTab: 'Metadata',
    type: 'Type', baseModel: 'Base model', recordedBase: 'Recorded base', version: 'Version', creator: 'Creator', architecture: 'Architecture', precision: 'Precision', format: 'Format', size: 'Size', modified: 'Modified', folder: 'Folder', filePath: 'Full path',
    description: 'Description', noDescription: 'No description was found in the local metadata.', triggerWords: 'Trigger words', noTriggers: 'No trigger words were found.', usePrompt: 'Use in Prompt', tags: 'Tags',
    filenameLabel: 'Filename', copyAlgorithm: 'Copy {algorithm}', copyPath: 'Copy path', copyFilename: 'Copy filename', copy: 'Copy', hashes: 'File hashes', computing: 'Computing…', computeHashes: 'Compute hashes', recheckHashes: 'Recheck hashes', completeHashes: 'Compute remaining hashes', notComputed: 'Not computed', unavailableHash: 'Unavailable',
    hashHint: 'Reads the local file. Unchanged files can reuse verified cached hashes.', recordedHashes: 'Hashes recorded in metadata', recordedHashHint: 'These values came from local metadata. They are not proof of a match with this file.',
    metadataSources: 'Metadata sources', rawMetadata: 'Raw embedded metadata', rawFields: '{count} fields', noMetadata: 'No embedded metadata was read from this file.', metadataHint: 'Information read from the local file and sidecars. Remote services have not verified this information.', textLimit: '… Display truncated', useText: 'Use this text in Prompt',
    lastScan: 'Last scan: {date}', modelCount: '{count} models', scanProgress: '{visited} checked / {found} models', removeFolder: 'Unregister', rescanFolder: 'Rescan folder', removeQuestion: 'Unregister this folder?', removeHint: 'Removes the folder and its index from this library. Original model files are not deleted.', cancel: 'Cancel', confirmRemove: 'Unregister folder',
    manageTitle: 'Model folders', closeFolders: 'Close folder manager', registerHint: 'Register a local folder to scan its model files and build an index.', folderPath: 'Folder path', pathPlaceholder: 'Full path to a model folder', browseFolders: 'Browse folders', processing: 'Working…', registerScan: 'Register and scan', noFolders: 'No model folders have been registered.',
    browseTitle: 'Browse folders', closeBrowser: 'Close folder browser', browseHint: 'Choose a folder, then confirm to use its path.', browsePath: 'Browse path', browsePlaceholder: 'Drive or folder path', go: 'Go', drives: 'Drives', parentFolder: 'Parent folder', loadingFolders: 'Reading folders…', chooseLocation: 'Choose a location to browse.', noChildren: 'No subfolders.', chooseDrive: 'Choose a drive.', chooseFolder: 'Use this folder',
    localLibrary: 'Local models · {count} folders', refresh: 'Refresh status', checkingFolders: 'Checking model folders', onboardingTitle: 'Connect your model folders', onboardingHint: 'Register folders containing your checkpoints and LoRAs to browse real files and their metadata.', registerFolder: 'Add model folder', originalsSafe: 'Original files are not moved or deleted.',
    scanFailed: 'Scan failed: {names}', scanFailedHint: 'The list may include previous results. Verify whether these files are currently available.', folderStatus: 'Check folder status', foldersScanning: 'Scanning {count} folders', previousResults: 'Previous completed results may remain visible during a scan.',
    status: 'Status', allStatuses: 'All statuses', sort: 'Sort', recent: 'Recently modified', nameSort: 'Model name', search: 'Search models', searchPlaceholder: 'Search model name, filename or base', smallView: 'Small', largeView: 'Large', listView: 'List', modelsList: 'Models', loading: 'Loading…', allRegistered: 'All registered folders', previous: 'Previous', next: 'Next', expandGroup: 'Expand {name}', collapseGroup: 'Collapse {name}',
    requestFailed: 'Could not complete the request. ({status})', unreadableResponse: 'The server response could not be read.', invalidSources: 'The folder list response is invalid.', invalidModels: 'The model list response is invalid.', invalidDetail: 'The model detail response is invalid.', enterPath: 'Enter the full folder path.', missingSourceId: 'The registered folder ID was not returned. Refresh the list.', registered: 'Folder registered. Model scan started.', scanStarted: 'Folder scan started.', unregistered: 'Folder unregistered. Original files were not deleted.', copied: 'Copied.', copyFailed: 'Could not copy. Select and copy the displayed text.', modelNotFound: 'Model not found.',
  },
  ko: {
    studioKicker: '자산 / 모델', studioTitle: '모델 라이브러리', studioDescription: '모델과 스타일, 재사용할 재료를 한곳에서 살펴보세요.',
    expandFolder: '{path} 폴더 펼치기', collapseFolder: '{path} 폴더 접기', expandDrive: '{name} 펼치기', collapseDrive: '{name} 접기', otherLocations: '기타 위치',
    missingRecordTitle: '원본 파일 없음', missingRecordHint: '등록한 폴더에 모델 파일이 없습니다. 남아 있는 라이브러리 기록을 제거할 수 있습니다.',
    removeLibraryRecord: '라이브러리 기록 제거', removeRecordQuestion: '이 라이브러리 기록을 제거할까요?',
    removeRecordHint: '이 모델의 저장된 라이브러리 기록과 로컬 Civitai 연결을 제거합니다. 폴더의 파일과 공용 Civitai 정보는 유지됩니다.',
    removeRecordReturnHint: '나중에 모델 파일이 다시 들어오면 새 항목으로 등록됩니다.',
    confirmRemoveRecord: '기록 제거', removingRecord: '제거 중…', recordRemoved: '라이브러리 기록을 제거했습니다.',
    video:'동영상',videoHoverHint:'마우스를 올리거나 키보드로 선택하면 동영상을 미리 봅니다. 상세정보에서 재생을 제어할 수 있습니다.',videoPreview:'모델 동영상 미리보기',playVideo:'동영상 재생',videoUnavailable:'동영상을 재생하지 못했습니다. 재생 버튼을 눌러 다시 시도하세요.',
    localGalleryImages:'로컬 이미지 자산',loadingRelated:'관련 이미지 확인 중…',noRelatedImages:'아직 확인된 관련 로컬 이미지가 없습니다.',invalidRelated:'관련 이미지 응답을 읽지 못했습니다.',relatedCoverage:'색인된 이미지 {total}개 중 {read}개의 메타데이터를 읽었습니다.',relatedShowing:'연결 {total}개 중 {count}개 표시.',relatedExact:'파일 일치',relatedResource:'리소스 연결',relatedCandidate:'후보',
    civitaiExamples:'Civitai 예시',civitaiExamplesHelp:'캐시에 보관된 Civitai 모델 버전의 예시 미리보기입니다.',noCivitaiExamples:'캐시에 보관된 예시 미리보기가 없습니다.',civitaiExample:'Civitai 예시',viewExample:'예시 {count} 보기',previousExamples:'이전 예시',nextExamples:'다음 예시',restorePreview:'모델 미리보기',cachedModel:'캐시된 Civitai 모델',remoteOnlyHelp:'이 상세에 연결된 로컬 모델 파일이 없습니다.',civitaiFiles:'Civitai 버전 파일',
    modelIdentity: '모델 정보', localFile: '로컬 파일', family: '계열', familyEvidence: '계열 분류 출처', openPreview: '큰 미리보기 열기', closePreview: '미리보기 닫기',
    trainingDatasets: '데이터셋', dataset: '데이터셋', images: '이미지', repeats: '반복', resolutionBuckets: '해상도 버킷', samples: '샘플', trainingTags: '학습 태그', trainingTagsHint: '학습 데이터에 등장한 태그와 빈도이며, 트리거 단어와는 다릅니다.', notes: '메모',
    metadataModel: '모델 메타정보', metadataTraining: '학습', metadataNetwork: '네트워크', metadataOptimization: '최적화', recordedTitle: '기록된 제목',
    weightsPrecision: '가중치 정밀도', resolution: '해상도', predictionType: '예측 방식', modelDate: '모델 날짜', software: '학습 소프트웨어',
    epoch: '에포크', plannedEpochs: '계획된 에포크', trainingSteps: '스텝', plannedSteps: '계획된 스텝', trainerEpoch: '트레이너 기록 에포크', trainerSteps: '트레이너 기록 스텝', trainingSamples: '학습 샘플(반복 포함)', regularizationSamples: '정규화 샘플', trainingPrecision: '학습 정밀도', trainingStarted: '시작', trainingFinished: '종료',
    networkModule: '네트워크', networkRank: 'Rank', networkAlpha: 'Alpha', networkDropout: 'Dropout', convolutionRank: 'Convolution rank', convolutionAlpha: 'Convolution alpha', networkAlgorithm: '알고리즘',
    optimizer: '옵티마이저', learningRate: '학습률', unetLearningRate: 'UNet 학습률', textEncoderLearningRate: '텍스트 인코더 학습률', lrScheduler: '스케줄러', totalBatchSize: '총 배치 크기', batchSize: '배치 크기', batchSizePerDevice: '기기별 배치 크기', gradientAccumulation: '그래디언트 누적', gradientCheckpointing: '그래디언트 체크포인팅',
    localLibraryOne: '로컬 모델 · {count}개 폴더', modelCountOne: '{count}개 모델', foldersScanningOne: '{count}개 폴더 검색 중', rawFieldsOne: '{count}개 필드', baseEvidenceLabel: '베이스 분류 근거',
    unknown: '알 수 없음', unknownBase: '베이스 미확인', allModels: '모든 모델', allFolders: '모든 폴더', classification: '분류', folders: '폴더',
    checkpoints: '체크포인트', diffusion: '디퓨전', loras: 'LoRA', other: '기타',
    otherCategoryHint: '모델 패키지와 종류가 확인되지 않은 파일을 모아봅니다.',
    available: '파일 확인됨', missing: '파일 없음', unverified: '확인 필요', idle: '검색 전', scanning: '검색 중', ready: '검색 완료', error: '검색 실패',
    staleItem: '이전 검색 결과 · 확인 필요', scanningItem: '다시 검색 중 · 이전 결과', noPreview: '로컬 미리보기 없음', previewFailed: '미리보기를 읽지 못했습니다.', localPreview: '로컬 미리보기',
    inferredBase: '{source}에서 추정: {evidence}', declaredBase: '{source}에 기록됨', embedded: '파일 메타데이터', tensor: '텐서 구조', 'civitai-sidecar': 'Civitai 보조 파일', 'local-sidecar': '로컬 보조 파일', path: '폴더 경로', filename: '파일명', computed: '로컬에서 계산됨',
    libraryHint: '모델 파일과 설치된 모델 패키지를 한 목록에서 탐색합니다.', loadingModels: '모델을 불러오는 중', failedModels: '모델 목록을 불러오지 못했어요', retry: '다시 확인',
    scanningTitle: '모델 폴더를 검색하고 있어요', scanningHint: '완료된 검색이 색인에 반영되면 모델이 표시됩니다.', noMatches: '조건에 맞는 모델이 없어요', noMatchesHint: '검색어나 분류를 바꿔보세요.', emptyModels: '아직 검색된 모델이 없어요', emptyModelsHint: '모델이 있는 폴더를 등록하거나 기존 폴더 경로와 검색 상태를 확인해 주세요.', resetFilters: '필터 초기화',
    registerLater: '모델이 없다면 컴포저 둘러보기', exploreComposer: '컴포저 둘러보기', registerLaterHelp: '모델 폴더는 나중에 등록해도 됩니다. 컴포저에서 제작별로 필요한 모델과 준비 사항을 안내합니다.', viewTasks: 'Tasks에서 진행 확인', backgroundNavigationHelp: '다른 화면으로 이동하거나 등록된 모델부터 살펴보고 컴포저 준비를 확인해도 색인은 계속됩니다. 진행 상황은 Tasks에서 확인하세요. 브라우저 탭을 닫아도 계속되지만 로컬 AWIW 서버를 종료하면 작업도 멈춥니다.',
    manageFolders: '폴더 관리', detailsLabel: '{name} 상세 보기', detailTitle: '모델 상세', closeDetail: '모델 상세 닫기', loadingDetail: '모델 상세를 불러오는 중…', overview: '개요', fileTab: '파일', metadataTab: '메타데이터',
    type: '종류', baseModel: '베이스 모델', recordedBase: '파일에 기록된 베이스', version: '버전', creator: '제작자', architecture: '아키텍처', precision: '정밀도', format: '형식', size: '크기', modified: '수정일', folder: '폴더', filePath: '전체 경로',
    description: '설명', noDescription: '로컬 메타데이터에서 읽은 설명이 없습니다.', triggerWords: '트리거 단어', noTriggers: '읽어온 트리거 단어가 없습니다.', usePrompt: '프롬프트에서 사용', tags: '태그',
    filenameLabel: '파일명', copyAlgorithm: '{algorithm} 복사', copyPath: '경로 복사', copyFilename: '파일명 복사', copy: '복사', hashes: '파일 해시', computing: '계산 중…', computeHashes: '해시 계산', recheckHashes: '다시 확인', completeHashes: '나머지 해시 계산', notComputed: '계산 전', unavailableHash: '사용 불가',
    hashHint: '로컬 파일을 읽습니다. 변경이 없는 파일은 검증된 해시 캐시를 재사용할 수 있습니다.', recordedHashes: '메타데이터에 기록된 해시', recordedHashHint: '로컬 메타데이터에서 읽은 값이며, 현재 파일과 일치한다는 검증 결과는 아닙니다.',
    metadataSources: '메타데이터 출처', rawMetadata: '원본 파일 메타데이터', rawFields: '{count}개 필드', noMetadata: '이 파일에서 읽은 메타데이터가 없습니다.', metadataHint: '로컬 파일과 보조 파일에서 읽은 정보입니다. 외부 서비스와의 일치 여부는 확인하지 않았습니다.', textLimit: '… 표시 길이 제한', useText: '이 텍스트를 프롬프트에서 사용',
    lastScan: '마지막 검색: {date}', modelCount: '{count}개 모델', scanProgress: '{visited}개 확인 / {found}개 모델', removeFolder: '등록 해제', rescanFolder: '폴더 다시 검색', removeQuestion: '이 폴더의 등록을 해제할까요?', removeHint: '목록에서 폴더와 색인을 제거합니다. 원본 모델 파일은 삭제하지 않습니다.', cancel: '취소', confirmRemove: '등록 해제 확인',
    manageTitle: '모델 폴더 관리', closeFolders: '폴더 관리 닫기', registerHint: '로컬 폴더를 등록하면 모델 파일을 검색해 색인을 만듭니다.', folderPath: '폴더 경로', pathPlaceholder: '모델 폴더의 전체 경로', browseFolders: '폴더 찾아보기', processing: '처리 중…', registerScan: '등록하고 검색', noFolders: '등록된 모델 폴더가 없습니다.',
    browseTitle: '폴더 찾아보기', closeBrowser: '폴더 탐색 닫기', browseHint: '폴더를 선택하고 확인하면 해당 경로가 입력됩니다.', browsePath: '탐색 경로', browsePlaceholder: '드라이브 또는 폴더 경로', go: '이동', drives: '드라이브 목록', parentFolder: '상위 폴더', loadingFolders: '폴더를 읽는 중…', chooseLocation: '탐색할 위치를 선택하세요.', noChildren: '하위 폴더가 없습니다.', chooseDrive: '드라이브를 선택하세요.', chooseFolder: '이 폴더 선택',
    localLibrary: '로컬 모델 · {count}개 폴더', refresh: '상태 새로고침', checkingFolders: '모델 폴더를 확인하는 중', onboardingTitle: '모델 폴더를 연결하세요', onboardingHint: 'Checkpoint와 LoRA가 있는 폴더를 등록하면 실제 파일과 메타데이터를 살펴볼 수 있습니다.', registerFolder: '모델 폴더 등록', originalsSafe: '원본 파일을 이동하거나 삭제하지 않습니다.',
    scanFailed: '검색 실패: {names}', scanFailedHint: '이전 검색 결과가 포함될 수 있습니다. 파일이 현재 존재하는지 다시 확인해야 합니다.', folderStatus: '폴더 상태 확인', foldersScanning: '{count}개 폴더 검색 중', previousResults: '검색 중에는 마지막으로 완료된 결과가 표시될 수 있습니다.',
    status: '상태', allStatuses: '모든 상태', sort: '정렬', recent: '최근 수정순', nameSort: '모델 이름순', search: '모델 검색', searchPlaceholder: '모델명, 파일명, 베이스 검색', smallView: '작게', largeView: '크게', listView: '목록', modelsList: '모델 목록', loading: '불러오는 중…', allRegistered: '전체 등록 폴더', previous: '이전', next: '다음', expandGroup: '{name} 펼치기', collapseGroup: '{name} 접기',
    requestFailed: '요청을 처리하지 못했습니다. ({status})', unreadableResponse: '서버 응답을 읽을 수 없습니다.', invalidSources: '폴더 목록의 응답 형식이 올바르지 않습니다.', invalidModels: '모델 목록의 응답 형식이 올바르지 않습니다.', invalidDetail: '모델 상세의 응답 형식이 올바르지 않습니다.', enterPath: '등록할 폴더의 전체 경로를 입력해 주세요.', missingSourceId: '등록한 폴더 식별자를 받지 못했습니다. 목록을 새로고침해 주세요.', registered: '폴더를 등록하고 모델 검색을 시작했습니다.', scanStarted: '폴더 검색을 시작했습니다.', unregistered: '폴더 등록을 해제했습니다. 원본 파일은 삭제하지 않았습니다.', copied: '복사했습니다.', copyFailed: '복사할 수 없습니다. 표시된 텍스트를 직접 선택해 주세요.', modelNotFound: '모델을 찾을 수 없습니다.',
  },
};

Object.assign(modelsMessages.en, { paused: "Paused", pauseScan: "Pause update", resumeScan: "Resume update", scanPaused: "Library update paused. Your saved models remain available.", scanResumed: "Library update resumed.", refreshingCache: "Updating · saved preview", staleCache: "Saved data · verification pending", scanningHint: "Discovered models appear as the index is updated. You can continue browsing during preparation." });
Object.assign(modelsMessages.ko, { paused: "일시 정지", pauseScan: "갱신 일시 정지", resumeScan: "갱신 계속", scanPaused: "라이브러리 갱신을 일시 정지했습니다. 저장된 모델은 계속 사용할 수 있습니다.", scanResumed: "라이브러리 갱신을 계속합니다.", refreshingCache: "갱신 중 · 저장된 미리보기", staleCache: "저장된 정보 · 재확인 필요", scanningHint: "발견된 모델부터 색인에 반영됩니다. 준비 중에도 탐색을 계속할 수 있습니다." });

Object.assign(modelsMessages.en, { originalPreviewUnavailable: "The original preview is unavailable. Showing the saved preview." });
Object.assign(modelsMessages.ko, { originalPreviewUnavailable: "원본 미리보기를 열 수 없어 저장된 미리보기를 표시합니다." });

Object.assign(modelsMessages.en, {
  registerHint: 'Select your model folders, review the list, then register and scan them together. Subfolders are included automatically.',
  browseHint: 'Check folders to select them. Click a folder name to browse inside. Your selection stays with you as you browse.',
  addToSelection: 'Add to selection', selectedFolders: 'Selected folders', selectedCount: '{count} folders selected', selectedCountOne: '{count} folder selected',
  clearSelection: 'Clear selection', noSelectedFolders: 'Browse or enter a path to select folders.', removeSelectedFolder: 'Remove {path} from selection',
  selectFolder: 'Select folder {path}', selectCurrentFolder: 'Select this folder', reviewSelected: 'Review {count} folders', reviewSelectedOne: 'Review {count} folder',
  registerSelected: 'Register and scan {count} folders', registerSelectedOne: 'Register and scan {count} folder',
  registrationResults: 'Folder registration results', batchSummary: '{registered} registered · {failed} failed',
  folderSelectionLimit: 'You can register up to 100 folders at a time. Register this selection before adding more.',
  registeredScanning: 'Registered · scan started', registeredScanPending: 'Registered · scan could not start. Use Rescan folder below.', registrationFailed: 'Not registered',
});
Object.assign(modelsMessages.ko, {
  registerHint: '모델 폴더들을 선택하고 목록을 확인한 뒤 한 번에 등록하고 검색하세요. 하위 폴더는 자동으로 포함됩니다.',
  browseHint: '체크박스로 폴더를 선택하고, 폴더 이름을 눌러 하위 폴더로 이동하세요. 다른 위치를 탐색해도 선택은 유지됩니다.',
  addToSelection: '선택 목록에 추가', selectedFolders: '선택한 폴더', selectedCount: '폴더 {count}개 선택됨', selectedCountOne: '폴더 {count}개 선택됨',
  clearSelection: '선택 비우기', noSelectedFolders: '찾아보기나 경로 입력으로 폴더를 선택하세요.', removeSelectedFolder: '선택 목록에서 {path} 제거',
  selectFolder: '폴더 선택 {path}', selectCurrentFolder: '현재 폴더 선택', reviewSelected: '폴더 {count}개 확인', reviewSelectedOne: '폴더 {count}개 확인',
  registerSelected: '폴더 {count}개 등록하고 검색', registerSelectedOne: '폴더 {count}개 등록하고 검색',
  registrationResults: '폴더 등록 결과', batchSummary: '{registered}개 등록 · {failed}개 실패',
  folderSelectionLimit: '한 번에 최대 100개 폴더를 등록할 수 있습니다. 현재 선택한 폴더를 등록한 뒤 더 추가하세요.',
  registeredScanning: '등록됨 · 검색 시작', registeredScanPending: '등록됨 · 검색 시작 실패. 아래의 폴더 다시 검색을 사용하세요.', registrationFailed: '등록되지 않음',
});

Object.assign(modelsMessages.en, {
  civitaiConnectionTitle:'Civitai connection',civitaiRegistrationKeyHelp:'Folder registration and local scanning work without an API key. Public metadata can be available without a key; restricted resources require your personal key and the right access.',
  civitaiKeyChecking:'Checking whether a Civitai API key is configured…',civitaiKeySaved:'An API key is configured. This does not verify access to every resource.',civitaiKeyMissing:'No Civitai API key is configured. You can still register and scan your folders.',civitaiKeyUnknown:'Civitai key status has not been checked.',civitaiKeyCheckFailed:'The key configuration status could not be checked. Folder registration and local scanning remain available.',
  civitaiAccessHelp:'Civitai refused access. Check your API key and permission for the resource in Civitai settings. Local assets remain available; fixing the key does not retry this queue automatically.',
  civitaiOpenSettings:'Open Civitai settings',civitaiRetryStatus:'Check key status again',civitaiReturnHelp:'Back from Civitai settings. Review the current key status, then use Retry Civitai sync for the affected folder when the access issue is resolved. Nothing is retried automatically.',
  autoSync: 'Automatically sync with Civitai', autoSyncForFolder: 'Automatically sync {name} with Civitai',
  autoSyncHelp: 'Sends model identifiers and file hashes to Civitai to fetch metadata and previews. Original model files are not uploaded.',
  folderSyncHelp: 'New folders sync automatically by default. You can change this setting for each folder below.',
  autoSyncOff: 'Civitai auto sync is off for this folder.', folderCivitaiSync: 'Folder Civitai sync',
  syncVisiblePage: 'Sync the loaded models once', pauseCivitaiSync: 'Pause Civitai sync', resumeCivitaiSync: 'Resume Civitai sync', retryCivitaiSync: 'Retry Civitai sync',
  autoSyncEnabled: 'Civitai auto sync enabled.', autoSyncDisabled: 'Civitai auto sync disabled.', civitaiSyncPaused: 'Civitai sync paused. Local browsing remains available.', civitaiSyncResumed: 'Civitai sync resumed.', civitaiSyncRetrying: 'Civitai sync retry requested.',
});
Object.assign(modelsMessages.ko, {
  civitaiConnectionTitle:'Civitai 연결',civitaiRegistrationKeyHelp:'폴더 등록과 로컬 스캔은 API 키 없이도 가능합니다. 공개 메타데이터는 키 없이 조회될 수 있지만, 접근이 제한된 자료에는 개인 키와 해당 자료의 권한이 필요합니다.',
  civitaiKeyChecking:'Civitai API 키 설정 여부를 확인하는 중…',civitaiKeySaved:'API 키가 설정되어 있습니다. 모든 자료의 접근 권한을 확인했다는 뜻은 아닙니다.',civitaiKeyMissing:'설정된 Civitai API 키가 없습니다. 폴더 등록과 로컬 스캔은 계속할 수 있습니다.',civitaiKeyUnknown:'아직 Civitai 키 설정 상태를 확인하지 않았습니다.',civitaiKeyCheckFailed:'키 설정 상태를 확인하지 못했습니다. 폴더 등록과 로컬 스캔은 계속할 수 있습니다.',
  civitaiAccessHelp:'Civitai가 접근을 거절했습니다. Civitai 설정에서 API 키와 해당 자료의 접근 권한을 확인하세요. 로컬 자산은 계속 사용할 수 있으며, 키를 수정해도 이 동기화 대기열은 자동 재시도되지 않습니다.',
  civitaiOpenSettings:'Civitai 설정 열기',civitaiRetryStatus:'키 상태 다시 확인',civitaiReturnHelp:'Civitai 설정에서 돌아왔습니다. 현재 키 상태를 확인하고 접근 문제를 해결한 뒤 해당 폴더의 ‘Civitai 동기화 재시도’를 누르세요. 자동으로 재시도하지 않습니다.',
  autoSync: 'Civitai와 자동 동기화', autoSyncForFolder: '{name} 폴더를 Civitai와 자동 동기화',
  autoSyncHelp: '메타데이터와 미리보기를 가져오기 위해 모델 식별 정보와 파일 해시를 Civitai에 보냅니다. 원본 모델 파일은 업로드하지 않습니다.',
  folderSyncHelp: '새 폴더는 기본적으로 자동 동기화됩니다. 아래에서 폴더별로 이 설정을 바꿀 수 있습니다.',
  autoSyncOff: '이 폴더의 Civitai 자동 동기화가 꺼져 있습니다.', folderCivitaiSync: '폴더 Civitai 동기화',
  syncVisiblePage: '불러온 모델만 한 번 동기화', pauseCivitaiSync: 'Civitai 동기화 일시 정지', resumeCivitaiSync: 'Civitai 동기화 계속', retryCivitaiSync: 'Civitai 동기화 재시도',
  autoSyncEnabled: 'Civitai 자동 동기화를 켰습니다.', autoSyncDisabled: 'Civitai 자동 동기화를 껐습니다.', civitaiSyncPaused: 'Civitai 동기화를 일시 정지했습니다. 로컬 자산은 계속 탐색할 수 있습니다.', civitaiSyncResumed: 'Civitai 동기화를 계속합니다.', civitaiSyncRetrying: 'Civitai 동기화 재시도를 요청했습니다.',
});

Object.assign(modelsMessages.en, {
  extraHashesPending: 'SHA-256 is ready. Additional hashes will be computed in the background after scanning and synchronization finish.',
  extraHashesRunning: 'SHA-256 is ready. Additional hashes are being computed in the background.',
  extraHashesError: 'Additional hashes could not be completed. The saved SHA-256 remains available; you can retry below.',
  extraHashesUnavailable: 'Additional hashes are not ready yet. Saved hashes remain visible.',
});
Object.assign(modelsMessages.ko, {
  extraHashesPending: 'SHA-256은 준비되었습니다. 나머지 해시는 스캔과 동기화가 끝난 뒤 백그라운드에서 계산합니다.',
  extraHashesRunning: 'SHA-256은 준비되었습니다. 나머지 해시를 백그라운드에서 계산하고 있습니다.',
  extraHashesError: '나머지 해시 계산을 완료하지 못했습니다. 저장된 SHA-256은 유지되며 아래에서 다시 계산할 수 있습니다.',
  extraHashesUnavailable: '나머지 해시는 아직 준비되지 않았습니다. 저장된 해시는 계속 표시됩니다.',
});

Object.assign(modelsMessages.en, {
  civitaiMetadata: 'Linked metadata', allMetadata: 'All', withMetadata: 'With metadata', withoutMetadata: 'Without metadata',
  closeSyncSummary: 'Close', closeSyncSummaryLabel: 'Close completed Civitai sync summary', closeLocalSummaryLabel: 'Close completed library update summary',
  loadMore: 'Load more', loadedModels: '{count} / {total} models loaded',
});
Object.assign(modelsMessages.ko, {
  civitaiMetadata: '연결 메타데이터', allMetadata: '전체', withMetadata: '메타데이터 있음', withoutMetadata: '메타데이터 없음',
  closeSyncSummary: '닫기', closeSyncSummaryLabel: '완료된 Civitai 동기화 요약 닫기', closeLocalSummaryLabel: '완료된 라이브러리 갱신 요약 닫기',
  loadMore: '더 불러오기', loadedModels: '{total}개 중 {count}개 불러옴',
});

Object.assign(modelsMessages.en, {
  relatedPreparing: 'Preparing related assets', relatedPreparedCount: '{done} / {total}',
  relatedPreparingHelp: 'Image connections are being prepared in the background. Saved matches stay available and new results appear automatically.',
  relatedCachedHelp: 'Showing saved matches while their connections are refreshed.',
  relatedFailed: '{count} images could not be linked. Review the results in Gallery folder settings.',
  relatedFailedOne: 'One image could not be linked. Review the results in Gallery folder settings.',
});
Object.assign(modelsMessages.ko, {
  relatedPreparing: '관련 자산 연결 준비 중', relatedPreparedCount: '{done} / {total}',
  relatedPreparingHelp: '이미지 연결 정보를 백그라운드에서 준비하고 있습니다. 저장된 연결은 계속 볼 수 있으며 새 결과는 자동으로 표시됩니다.',
  relatedCachedHelp: '연결 정보를 갱신하는 동안 저장된 결과를 표시합니다.',
  relatedFailed: '이미지 {count}개의 연결 정보를 준비하지 못했습니다. 이미지 자산의 폴더 설정에서 결과를 확인하세요.',
  relatedFailedOne: '이미지 1개의 연결 정보를 준비하지 못했습니다. 이미지 자산의 폴더 설정에서 결과를 확인하세요.',
});

Object.assign(modelsMessages.en, {
  viewSyncFailures: 'View failures ({count})', syncFailuresTitle: 'Civitai sync failures', closeSyncFailures: 'Close sync failures',
  reviewFailedModel: 'Review model', failureSyncControls: 'Folder sync controls',
  syncFailuresHelp: 'These files could not finish syncing. Reviewing this list does not retry or change your files.',
  refreshFailures: 'Refresh list', loadingSyncFailures: 'Loading failure details…', loadedSyncFailures: '{count} / {total} failures shown',
  invalidSyncFailures: 'The failure details could not be read.', noSyncFailures: 'No failed files remain in this sync queue.',
  failureStageHash: 'File hash', failureStageMetadata: 'Metadata lookup', failureStagePreview: 'Preview', failureStageSync: 'Sync',
  failureTechnicalDetails: 'Technical details', failureNoReason: 'No further error details were recorded.',
  syncIdentityFailure: 'Civitai returned a version, but its files did not identify one exact match for this file’s hash. AWIW did not attach an uncertain match.',
  syncIdentityFailureHint: 'Review the model’s recorded version and hashes before retrying. Retrying the same lookup may produce the same result.',
  syncHashFailure: 'The file hash could not be computed.', syncHashFailureHint: 'Check that the file is available and readable, then retry from folder status.',
  syncPreviewFailure: 'The preview could not be prepared.', syncPreviewFailureHint: 'Any saved metadata remains available. Review the details below, then retry from folder status when the cause is resolved.',
  syncMetadataFailure: 'This file could not finish syncing with Civitai.', syncMetadataFailureHint: 'Review the details below to identify the cause. You can retry from folder status after resolving it.',
});
Object.assign(modelsMessages.ko, {
  viewSyncFailures: '실패 내용 보기 ({count})', syncFailuresTitle: 'Civitai 동기화 실패', closeSyncFailures: '동기화 실패 내용 닫기',
  reviewFailedModel: '모델 확인', failureSyncControls: '폴더 동기화 관리',
  syncFailuresHelp: '동기화를 완료하지 못한 파일 목록입니다. 내용을 확인하는 것만으로 재시도하거나 원본 파일을 변경하지 않습니다.',
  refreshFailures: '목록 새로고침', loadingSyncFailures: '실패 내용을 불러오는 중…', loadedSyncFailures: '실패 {total}건 중 {count}건 표시',
  invalidSyncFailures: '실패 내용을 읽을 수 없습니다.', noSyncFailures: '현재 동기화 대기열에 실패한 파일이 없습니다.',
  failureStageHash: '파일 해시', failureStageMetadata: '메타데이터 조회', failureStagePreview: '미리보기', failureStageSync: '동기화',
  failureTechnicalDetails: '기술 상세', failureNoReason: '추가 오류 내용이 기록되지 않았습니다.',
  syncIdentityFailure: 'Civitai가 버전 정보를 반환했지만, 해당 버전의 파일 중 이 파일의 해시와 정확히 일치하는 하나를 확인하지 못했습니다. AWIW는 불확실한 정보를 연결하지 않았습니다.',
  syncIdentityFailureHint: '모델에 기록된 버전과 해시를 확인한 뒤 재시도하세요. 같은 조회를 반복하면 같은 결과가 나올 수 있습니다.',
  syncHashFailure: '파일의 해시를 계산하지 못했습니다.', syncHashFailureHint: '파일이 존재하고 읽을 수 있는지 확인한 뒤 폴더 상태에서 재시도하세요.',
  syncPreviewFailure: '미리보기를 준비하지 못했습니다.', syncPreviewFailureHint: '이미 저장된 메타데이터는 유지됩니다. 아래 내용을 확인하고 원인을 해결한 뒤 폴더 상태에서 재시도하세요.',
  syncMetadataFailure: '이 파일의 Civitai 동기화를 완료하지 못했습니다.', syncMetadataFailureHint: '아래 상세 내용에서 원인을 확인하세요. 해결한 뒤 폴더 상태에서 재시도할 수 있습니다.',
});

Object.assign(modelsMessages.en, {
  watchFolderChanges: 'Automatically detect file changes', watchFolderLabel: 'Automatically detect file changes in {path}',
  watchFolderHelp: 'Added, changed and deleted files update in the background. Turn this off to pause monitoring; saved models stay available. Detection runs while the local server is running.',
  watchActive: 'Watching', watchOff: 'Monitoring off', watchPaused: 'Monitoring paused', watchStarting: 'Starting monitor', watchWaiting: 'Update queued', watchNeedsAttention: 'Monitoring issue',
  registeredFoldersTitle: 'Registered folders', registeredFoldersHelp: 'New folders are watched automatically. Expand a folder to manage monitoring, scanning and Civitai sync.',
  addFoldersTitle: 'Add folders', folderLocalScan: 'Local scan', folderAutoSync: 'Auto sync', folderAutoOn: 'On', folderAutoOff: 'Off', folderAutoEnabled: '{count} auto sync enabled',
  showFolderDetails: 'Show details for {path}', hideFolderDetails: 'Hide details for {path}', folderShowDetails: 'Show details', folderHideDetails: 'Hide details',
  folderSyncOff: 'Auto sync off', folderSyncRunning: 'Syncing', folderSyncQueued: 'Queued', folderSyncWaiting: 'Waiting', folderSyncRetry: 'Waiting to retry', folderSyncPaused: 'Paused', folderSyncComplete: 'Complete', folderSyncIssues: 'Check results',
  folderMatched: '{count} matched', folderNoMatch: '{count} no match', folderFailed: '{count} failed',
});
Object.assign(modelsMessages.ko, {
  watchFolderChanges: '파일 변경 자동 감지', watchFolderLabel: '{path} 폴더의 파일 변경 자동 감지',
  watchFolderHelp: '파일 추가·변경·삭제를 백그라운드에서 반영합니다. 끄면 감시만 중지되고 저장된 모델은 계속 볼 수 있습니다. 로컬 서버가 실행 중일 때 감지합니다.',
  watchActive: '감시 중', watchOff: '감시 꺼짐', watchPaused: '감시 일시 정지', watchStarting: '감시 시작 중', watchWaiting: '갱신 대기', watchNeedsAttention: '감시 확인 필요',
  registeredFoldersTitle: '등록된 폴더', registeredFoldersHelp: '새 폴더는 자동으로 감시합니다. 폴더를 펼치면 변경 감지·스캔·Civitai 동기화를 관리할 수 있습니다.',
  addFoldersTitle: '폴더 추가', folderLocalScan: '로컬 스캔', folderAutoSync: '자동 동기화', folderAutoOn: '켜짐', folderAutoOff: '꺼짐', folderAutoEnabled: '자동 동기화 켜짐 {count}개',
  showFolderDetails: '{path} 상세 펼치기', hideFolderDetails: '{path} 상세 접기', folderShowDetails: '상세 펼치기', folderHideDetails: '상세 접기',
  folderSyncOff: '자동 동기화 꺼짐', folderSyncRunning: '동기화 중', folderSyncQueued: '대기열', folderSyncWaiting: '대기 중', folderSyncRetry: '재시도 대기', folderSyncPaused: '일시 정지', folderSyncComplete: '완료', folderSyncIssues: '결과 확인',
  folderMatched: '{count}개 일치', folderNoMatch: '{count}개 결과 없음', folderFailed: '{count}개 실패',
});


Object.assign(modelsMessages.en, {
  auxiliary: 'Auxiliary models', familyUnconfirmed: 'Family unconfirmed',
  roleCreative: 'Creative model', roleAuxiliary: 'Auxiliary model', roleUnknown: 'Unclassified', roleAuto: 'Auto (use evidence)',
  modelRole: 'Model role', roleSource: 'Classification source', classificationChange: 'Change classification', classificationMode: 'Model classification',
  classificationHelp: 'Changes how AWIW lists this file. Its recorded model type, files and generation settings stay unchanged.',
  classificationSave: 'Save classification', classificationSaving: 'Saving…', classificationLoading: 'Reading classification…',
  classificationReload: 'Reload classification', classificationSaved: 'Model classification saved.',
  classificationChanged: 'This file changed. Reload its classification, review the updated evidence, then save again.',
  classificationInvalid: 'The model classification could not be read.', classificationEvidence: 'Classification evidence',
  roleSourceCatalog: 'Verified model catalog (SHA-256)', roleSourceStructure: 'Inspected model structure', roleSourceFamily: 'Known model family',
  roleSourcePackage: 'Managed model package', roleSourceComponent: 'Declared support component', roleSourceUser: 'Your choice', roleSourceNone: 'Role not established',
  roleReasonCatalogCreative: 'The verified file is a main generation model in the model catalog.',
  roleReasonCatalogShared: 'The verified file generates content and is also used by other model bundles.',
  roleReasonCatalogAuxiliary: 'The verified file supports generation, editing or processing in the model catalog.',
  roleReasonCatalogUnknown: 'The file matches the catalog, but its creative or auxiliary role has not been established.',
  roleReasonStructure: 'Its inspected structure identifies an image processing or selection model.',
  roleReasonFamily: 'Its known family describes model compatibility. This alone does not establish its functional role.',
  roleReasonPackage: 'The installed package provides a managed creation model.',
  roleReasonComponent: 'Its declared component type identifies a supporting model.',
  roleReasonUser: 'This file uses your chosen classification. Select Auto to use the available evidence again.',
  roleReasonUnknown: 'There is not enough evidence to confirm its functional role. An identified LoRA, checkpoint or diffusion file type stays unchanged.',
  roleTensorEvidence: '{count} inspected tensors',
});
Object.assign(modelsMessages.ko, {
  auxiliary: '보조 모델', familyUnconfirmed: '계열 미확인',
  roleCreative: '창작 모델', roleAuxiliary: '보조 모델', roleUnknown: '미분류', roleAuto: '자동 (근거 사용)',
  modelRole: '모델 역할', roleSource: '분류 근거', classificationChange: '분류 변경', classificationMode: '모델 분류',
  classificationHelp: 'AWIW 목록에 표시하는 분류만 변경합니다. 기록된 모델 종류, 파일과 생성 설정은 그대로 유지됩니다.',
  classificationSave: '분류 저장', classificationSaving: '저장 중…', classificationLoading: '분류 읽는 중…',
  classificationReload: '분류 다시 읽기', classificationSaved: '모델 분류를 저장했습니다.',
  classificationChanged: '파일이 변경되었습니다. 분류를 다시 읽고 변경된 근거를 확인한 뒤 저장해 주세요.',
  classificationInvalid: '모델 분류를 읽을 수 없습니다.', classificationEvidence: '분류 확인 근거',
  roleSourceCatalog: '공식 모델 목록과 SHA-256 일치', roleSourceStructure: '확인한 모델 내부 구성', roleSourceFamily: '확인된 모델 계열',
  roleSourcePackage: '관리되는 모델 패키지', roleSourceComponent: '기록된 보조 구성 요소', roleSourceUser: '직접 선택', roleSourceNone: '역할 미확인',
  roleReasonCatalogCreative: '확인된 파일이 모델 목록에서 주 생성 모델로 사용됩니다.',
  roleReasonCatalogShared: '확인된 파일은 콘텐츠를 생성하며 다른 모델 묶음에서도 함께 사용됩니다.',
  roleReasonCatalogAuxiliary: '확인된 파일이 모델 목록에서 생성, 편집 또는 처리를 보조합니다.',
  roleReasonCatalogUnknown: '모델 목록의 파일과 일치하지만 창작용인지 보조용인지는 아직 확인되지 않았습니다.',
  roleReasonStructure: '확인한 내부 구성이 이미지 처리 또는 영역 선택 모델을 나타냅니다.',
  roleReasonFamily: '확인된 계열은 모델 호환 정보를 나타냅니다. 이것만으로 세부 기능을 확정하지 않습니다.',
  roleReasonPackage: '설치된 패키지에서 관리하는 창작 모델입니다.',
  roleReasonComponent: '기록된 구성 요소 종류가 보조 모델을 나타냅니다.',
  roleReasonUser: '직접 선택한 분류를 사용합니다. 자동을 선택하면 확인 가능한 근거로 다시 분류합니다.',
  roleReasonUnknown: '세부 기능을 확인할 근거가 충분하지 않습니다. 확인된 LoRA·체크포인트·디퓨전 파일 종류는 그대로 유지합니다.',
  roleTensorEvidence: '확인한 텐서 {count}개',
});

Object.assign(modelsMessages.en, { auxiliaryCategoryHint: 'Models used to support generation, editing or processing.', otherCategoryHint: 'Models whose file type is unconfirmed or which you marked Unclassified, plus managed model packages.' });
Object.assign(modelsMessages.ko, { auxiliaryCategoryHint: '생성, 편집 또는 처리를 보조하는 모델을 모아봅니다.', otherCategoryHint: '파일 종류 미확인, 직접 미분류로 지정한 모델과 관리형 패키지를 모아봅니다.' });

Object.assign(modelsMessages.en, { rolePrimaryUnconfirmed: 'Its role is creative, but its primary model type is unconfirmed, so it remains listed in Other.' });
Object.assign(modelsMessages.ko, { rolePrimaryUnconfirmed: '창작용 역할이지만 기본 모델 종류가 확인되지 않아 기타 목록에 표시합니다.' });

Object.assign(modelsMessages.en, { noCreativeModels: 'No creative models in this view', noCreativeModelsHint: 'Open Auxiliary models or Other to browse the available models.' });
Object.assign(modelsMessages.ko, { noCreativeModels: '이 목록에 창작 모델이 없습니다', noCreativeModelsHint: '보조 모델이나 기타를 열면 등록된 모델을 확인할 수 있습니다.' });

Object.assign(modelsMessages.en, {
  classificationUseGeneration: 'Use as a generation model', classificationPurposes: 'Show in',
  classificationPurposesHelp: 'Choose one or more categories, then save. This changes library placement; it does not add support to a composer.',
  classificationPurposeRequired: 'Select at least one category before saving.',
  rolePrimaryUnconfirmed: 'Its original file type is unconfirmed. Your generation-model choice controls where it appears in the library.',
});
Object.assign(modelsMessages.ko, {
  classificationUseGeneration: '생성 모델로 사용', classificationPurposes: '표시할 카테고리',
  classificationPurposesHelp: '하나 이상의 카테고리를 선택한 뒤 저장하세요. 자산 목록의 표시 위치를 바꾸며, 컴포저의 지원 모델을 추가하지는 않습니다.',
  classificationPurposeRequired: '저장하기 전에 카테고리를 하나 이상 선택하세요.',
  rolePrimaryUnconfirmed: '원래 파일 종류는 아직 확인되지 않았습니다. 직접 선택한 생성 모델 분류에 따라 자산 목록에 표시합니다.',
});

Object.assign(modelsMessages.en, {
  roleSourceDownload: 'Verified download record', roleSourceHistory: 'Verified file role history',
  roleSourcePublisher: 'Linked publisher declaration', roleSourceConflict: 'Conflicting role evidence',
  roleReasonDownload: 'The verified download record preserves the declared role of this exact file.',
  roleReasonHistory: 'A retained role record matches this exact file, including a previously supported version.',
  roleReasonPublisher: 'The linked publisher describes this role in its model tags. This is a publisher declaration, not independent verification.',
  roleReasonConflict: 'The available sources disagree about this file’s functional role. Auto leaves that role unconfirmed and preserves its identified file type.',
  roleFunctionalUnknown: 'Functional role unconfirmed',
  roleDeclaredType: 'Declared type: {type}', roleDeclaredTags: 'Declared tags: {tags}',
  roleModelEvidence: 'Model {id}', roleVersionEvidence: 'Version {id}', roleHashEvidence: 'SHA-256 {hash}…',
});
Object.assign(modelsMessages.ko, {
  roleSourceDownload: '검증된 다운로드 기록', roleSourceHistory: '확인된 파일 역할 이력',
  roleSourcePublisher: '연결된 게시자 선언', roleSourceConflict: '서로 다른 역할 근거',
  roleReasonDownload: '검증된 다운로드 기록에 이 파일의 용도가 함께 저장되어 있습니다.',
  roleReasonHistory: '이 파일과 일치하는 역할 기록을 사용합니다. 이전에 지원했던 버전의 기록도 포함됩니다.',
  roleReasonPublisher: '연결된 게시자가 모델 태그에 명시한 용도를 사용합니다. 게시자의 선언이며 별도로 검증한 결과는 아닙니다.',
  roleReasonConflict: '출처마다 이 파일의 세부 기능이 다릅니다. 자동 분류에서는 기능을 확정하지 않고 확인된 파일 종류를 유지합니다.',
  roleFunctionalUnknown: '세부 기능 미확인',
  roleDeclaredType: '명시된 종류: {type}', roleDeclaredTags: '명시된 태그: {tags}',
  roleModelEvidence: '모델 {id}', roleVersionEvidence: '버전 {id}', roleHashEvidence: 'SHA-256 {hash}…',
});
