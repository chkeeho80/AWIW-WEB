import {registerMessages} from '../../shared/i18n.js';

registerMessages('comfyModelHub',{
  en:{
    alignmentReadyTitle:'Ready for lyric alignment', alignmentRuntimeNeeded:'Model installed · prepare the shared ASR runtime', alignmentModelNeeded:'Prepare lyric alignment', alignmentModelHelp:'Download the model files below. The shared ASR runtime is prepared separately.', alignmentRuntimeHelp:'Uses the local ASR environment. Existing Voice models stay available.', alignmentRuntimePrepare:'Prepare shared ASR runtime', alignmentRuntimePreparing:'Preparing shared ASR runtime…', alignmentRuntimeComplete:'Shared ASR runtime prepared.', alignmentRuntimeConsent:'Click to install the shared runtime dependencies. Model files are downloaded separately.', alignmentRuntimeOccupied:'Another Voice runtime is being prepared. Wait for it to finish.', alignmentRuntimeFailed:'The shared ASR runtime could not be prepared.',
    fileStatusMetadataIncomplete:'Not checked',fileStatusMetadataIncompleteHelp:'Required-component file information is incomplete. Refresh the catalog before deciding which files are missing.',
    fileStatusVerified:'Files verified',fileStatusMissing:'{count} missing',fileStatusUnverified:'{count} unverified',fileStatusUnchecked:'{count} unchecked',fileStatusOutside:'{count} to connect',fileStatusConflict:'{count} different',fileStatusIncomplete:'Incomplete',
    fileStatusCoverage:'Required components: {required}; SHA256 verified: {verified}; not found: {missing}; identity unverified: {unverified}; not checked: {unknown}; folder setup needed: {outside}; different local files: {conflict}. Each required component needs one file variant. Generation readiness is checked separately.',
  },
  ko:{
    alignmentReadyTitle:'가사 정렬 준비됨', alignmentRuntimeNeeded:'모델 설치됨 · 공유 ASR 실행 환경 준비 필요', alignmentModelNeeded:'가사 정렬 준비', alignmentModelHelp:'아래에서 모델 파일을 받아주세요. 공유 ASR 실행 환경은 별도로 준비해요.', alignmentRuntimeHelp:'로컬 ASR 환경을 사용하며 기존 음성 모델은 그대로 유지해요.', alignmentRuntimePrepare:'공유 ASR 실행 환경 준비', alignmentRuntimePreparing:'공유 ASR 실행 환경 준비 중…', alignmentRuntimeComplete:'공유 ASR 실행 환경을 준비했어요.', alignmentRuntimeConsent:'클릭하면 공유 실행 환경의 의존성을 설치해요. 모델 파일은 별도로 받아요.', alignmentRuntimeOccupied:'다른 음성 실행 환경을 준비 중이에요. 완료 후 다시 시도해주세요.', alignmentRuntimeFailed:'공유 ASR 실행 환경을 준비하지 못했어요.',
    fileStatusMetadataIncomplete:'조회 미완료',fileStatusMetadataIncompleteHelp:'필수 구성의 파일 정보가 완전하지 않아요. 목록을 새로고침한 뒤 누락된 파일을 확인하세요.',
    fileStatusVerified:'파일 확인됨',fileStatusMissing:'필수 {count}개 없음',fileStatusUnverified:'{count}개 검증 전',fileStatusUnchecked:'{count}개 확인 전',fileStatusOutside:'{count}개 연결 필요',fileStatusConflict:'{count}개 다른 파일',fileStatusIncomplete:'필수 구성 미완료',
    fileStatusCoverage:'필수 구성 {required}개 · SHA256 확인 {verified}개 · 파일 없음 {missing}개 · 동일성 검증 전 {unverified}개 · 경로 확인 전 {unknown}개 · 폴더 연결 필요 {outside}개 · 다른 파일 {conflict}개. 필수 구성마다 파일 종류 하나가 필요하며 생성 준비는 별도로 확인해요.',
  },
});

registerMessages('comfyModelHub',{
  en:{collapseComponent:'Collapse {name}',expandComponent:'Expand {name}',fileNotes:'File notes',browseDestination:'Browse…',chooseDestinationFolder:'Choose a folder for this download',useDefaultDestination:'Use default folder',oneTimeDestinationHelp:'Browse changes this download only. Saved folders stay unchanged; package subfolders are added when needed.','routing-one-time':'Chosen for this download'},
  ko:{collapseComponent:'{name} 접기',expandComponent:'{name} 펼치기',fileNotes:'파일 안내',browseDestination:'찾아보기…',chooseDestinationFolder:'이번 다운로드에 사용할 폴더 선택',useDefaultDestination:'기본 폴더 사용',oneTimeDestinationHelp:'찾아보기는 이번 다운로드에만 적용해요. 저장된 폴더 설정은 유지하며, 필요한 패키지 하위 폴더는 자동으로 추가해요.','routing-one-time':'이번 다운로드에서 선택한 폴더'},
});

registerMessages('comfyModelHub',{
  en:{
    'voice-ready':'Ready in Voice','voice-runtime-missing':'Voice runtime needed','voice-model-missing':'Voice model needed','voice-unknown':'Voice check unavailable',
    voiceReadyTitle:'Ready to use in Voice',voiceRuntimeNeeded:'Model installed · prepare the Voice runtime',voiceModelNeeded:'Install the model for Voice',voiceInspectTitle:'Voice availability could not be checked',
    voiceScopeHelp:'Voice uses the registered model folders across this app.',voiceModelFolder:'Model folder used by Voice',voiceEnvironment:'Registered environment',
    voiceNoDownload:'This model is already available to Voice. No new model download is needed.',voiceRuntimeHelp:'The model files are available. Return to Voice to prepare its execution environment.',
    voiceModelHelp:'Download the complete model files below, then check them again in Voice.',voiceInspectUnknown:'Voice availability could not be checked. The published-file comparison below remains separate.',
    voiceUsedFile:'Used by Voice',voicePinnedFile:'Selected environment · pinned file',voicePinnedDetails:'Published snapshot files and download options',
    voicePinnedHelp:'These checks compare the exact published files in the selected ComfyUI environment. Voice can use a compatible installed model from another registered folder; that does not mean its files have the same SHA256 as this snapshot.'
  },
  ko:{
    'voice-ready':'Voice에서 사용 가능','voice-runtime-missing':'Voice 실행 환경 필요','voice-model-missing':'Voice 모델 필요','voice-unknown':'Voice 확인 불가',
    voiceReadyTitle:'Voice에서 바로 사용할 수 있어요',voiceRuntimeNeeded:'모델 설치됨 · Voice 실행 환경을 준비하세요',voiceModelNeeded:'Voice에 사용할 모델을 설치하세요',voiceInspectTitle:'Voice의 사용 가능 여부를 확인하지 못했어요',
    voiceScopeHelp:'Voice는 앱에 등록된 모델 폴더들을 함께 사용해요.',voiceModelFolder:'Voice에서 사용하는 모델 폴더',voiceEnvironment:'등록된 실행 환경',
    voiceNoDownload:'이미 Voice에서 사용할 수 있는 모델이 있어요. 모델을 새로 받을 필요가 없어요.',voiceRuntimeHelp:'모델 파일은 있어요. Voice로 돌아가 실행 환경을 준비하세요.',
    voiceModelHelp:'아래에서 전체 모델 파일을 받은 뒤 Voice에서 다시 확인하세요.',voiceInspectUnknown:'Voice의 사용 가능 여부를 확인하지 못했어요. 아래 배포 파일 대조 결과와는 별개예요.',
    voiceUsedFile:'Voice에서 사용하는 파일',voicePinnedFile:'선택한 환경 · 고정 버전 파일',voicePinnedDetails:'고정 배포 버전 파일 대조 및 다운로드',
    voicePinnedHelp:'선택한 ComfyUI 환경의 파일을 고정된 배포 버전과 대조해요. Voice는 다른 등록 폴더의 호환 모델도 사용할 수 있으며, 그 파일이 이 배포 버전과 같은 SHA256이라는 뜻은 아니에요.'
  }
});

registerMessages('comfyModelHub',{
  en:{returnToWork:'Return to your work',returnToWorkHelp:'Your work stays saved. Check the model files again there after installation.',targetBundleUnavailable:'The requested model bundle ({bundle}) is not in this catalog. Choose a listed model or return to your work.',targetEnvironmentUnavailable:'The requested ComfyUI environment is no longer registered. Return to your work and select its current environment.'},
  ko:{returnToWork:'작업으로 돌아가기',returnToWorkHelp:'작업은 보존돼요. 설치 후 원래 화면에서 모델 파일을 다시 확인하세요.',targetBundleUnavailable:'요청한 모델 묶음({bundle})이 현재 목록에 없어요. 목록에서 선택하거나 작업으로 돌아가세요.',targetEnvironmentUnavailable:'요청한 ComfyUI 환경이 더 이상 등록되어 있지 않아요. 작업으로 돌아가 현재 환경을 선택하세요.'},
});

registerMessages('comfyModelHub',{
  en:{bundleOverview:'Model overview',fileSelection:'Choose the files',selectedComponents:'{count} selected'},
  ko:{bundleOverview:'모델 소개',fileSelection:'사용할 파일',selectedComponents:'{count}개 선택됨'},
});

registerMessages('comfyModelHub',{
  en:{builtinDownloader:'Built-in downloader',aria2Downloader:'aria2',resumingDownload:'Resuming saved data',resumedDownload:'Saved data resumed',resumeAvailable:'Resume available',resumeDownload:'Resume download',retryResumeHelp:'Retry checks the source and resumes saved data when available.',retryRestartHelp:'Retry restarts incomplete files; completed files are kept.'},
  ko:{builtinDownloader:'기본 다운로더',aria2Downloader:'aria2',resumingDownload:'저장된 부분 이어받는 중',resumedDownload:'저장된 부분 이어받음',resumeAvailable:'이어받기 가능',resumeDownload:'이어받기',retryResumeHelp:'다시 시도하면 배포 정보를 확인하고 저장된 부분이 유효할 때 이어받아요.',retryRestartHelp:'미완료 파일은 처음부터 다시 받아요. 완료된 파일은 보관해요.'},
});

registerMessages('comfyModelHub',{
  en:{intro:'Published models and component files for your ComfyUI presets, with their distribution sources.',checkingFiles:'Verifying distribution sources and existing file hashes… Large local models can take a moment.',loading:'Checking local model folders…',refresh:'Check files again',activity:'Activity',bundles:'Model bundles',bundleDetails:'Required model files',search:'Find a model or file',family:'Model family',allFamilies:'All families',noResults:'No models match your search.',chooseBundle:'Choose a model to see its required files.',required:'Required',optional:'Optional',variant:'File variant',destination:'Save missing file to',noDestination:'No compatible model folder is configured. Check the model paths in Launcher.',officialSources:'Distribution sources',officialSource:'Open source page',officialFile:'Published file',details:'Details',generation:'Image generation',videoGeneration:'Video generation',motionTransfer:'Motion transfer',musicGeneration:'Music generation',soundGeneration:'Sound effects',upscale:'Upscaling',dependency:'Dependency',present:'File found · unverified',verified:'SHA256 verified',missing:'Missing',partial:'Some files missing',unknown:'Not checked',conflict:'File needs attention',download:'To download',gated:'Access required on source site',unavailable:'Source unavailable',presentHelp:'Found by filename · review verifies its SHA256.',verifiedHelp:'Verified local file',conflictHelp:'A different or incomplete file occupies this destination. No file will be overwritten.',sizeUnchecked:'Size checked at review',reviewHelp:'Review checks exact file identities and storage locations. Existing matching files are kept.',reviewDownloads:'Review selected files',reviewTitle:'Review model downloads',reviewExplained:'Only missing files are downloaded. These are the verified source revisions and destinations for the selected environment.',downloadSize:'New download size',verification:'File verification',revision:'Revision',close:'Close',cancel:'Cancel',startDownloads:'Download missing files',reviewExpired:'This review expired. Check the files again before downloading.',started:'Model downloads started. Progress is available here and in Tasks.',invalidResponse:'The model download information could not be verified. Check again.',activeDownloads:'Downloads needing attention',tasks:'Tasks',queued:'Queued',canceling:'Canceling…',manualVariant:'Choose this variant manually in Model Studio. The automatic preset uses the recommended default files.',running:'Downloading',complete:'Complete',failed:'Failed',canceled:'Canceled',interrupted:'Interrupted',retry:'Retry',allPresent:'All selected files are already verified. Nothing needs downloading.'},
  ko:{intro:'ComfyUI 프리셋에 필요한 모델과 구성 파일을 배포 출처와 함께 확인해요.',checkingFiles:'배포 정보와 기존 파일 해시를 확인하고 있어요. 큰 모델은 조금 걸릴 수 있어요.',loading:'로컬 모델 폴더 확인 중…',refresh:'파일 다시 확인',activity:'활동 기록',bundles:'모델 구성 목록',bundleDetails:'필요한 모델 파일',search:'모델 또는 파일 찾기',family:'모델 계열',allFamilies:'모든 계열',noResults:'검색에 맞는 모델이 없어요.',chooseBundle:'모델을 선택하면 필요한 파일이 표시돼요.',required:'필수',optional:'선택',variant:'파일 종류',destination:'누락 파일 저장 위치',noDestination:'호환되는 모델 폴더가 없어요. 런처의 모델 경로를 확인하세요.',officialSources:'배포 출처',officialSource:'배포 페이지 열기',officialFile:'배포 파일',details:'자세히',generation:'이미지 생성',videoGeneration:'영상 생성',motionTransfer:'동작 따라하기',musicGeneration:'음악 생성',soundGeneration:'효과음·바닥 소리',upscale:'업스케일',dependency:'의존성',present:'파일 발견 · 검증 전',verified:'SHA256 확인됨',missing:'파일 없음',partial:'일부 파일 없음',unknown:'확인 전',conflict:'파일 확인 필요',download:'다운로드 예정',gated:'배포 사이트 접근 권한 필요',unavailable:'배포 파일 이용 불가',presentHelp:'파일명으로 찾았어요 · 검토 시 SHA256을 확인해요.',verifiedHelp:'검증된 로컬 파일',conflictHelp:'저장 위치에 다른 파일 또는 불완전한 파일이 있어요. 기존 파일을 덮어쓰지 않아요.',sizeUnchecked:'검토 시 용량 확인',reviewHelp:'파일과 저장 위치를 확인해요. 이미 있는 동일한 파일은 그대로 사용해요.',reviewDownloads:'선택한 파일 검토',reviewTitle:'모델 다운로드 확인',reviewExplained:'누락 파일만 다운로드해요. 선택한 실행 환경에서 사용할 파일의 배포 버전과 저장 위치예요.',downloadSize:'새로 받을 용량',verification:'파일 검증 정보',revision:'배포 버전',close:'닫기',cancel:'취소',startDownloads:'누락 파일 다운로드',reviewExpired:'검토 내용이 만료됐어요. 파일을 다시 확인한 뒤 다운로드하세요.',started:'모델 다운로드를 시작했어요. 여기와 작업 화면에서 진행 상황을 확인할 수 있어요.',invalidResponse:'모델 다운로드 정보를 확인하지 못했어요. 다시 확인하세요.',activeDownloads:'진행 및 확인할 다운로드',tasks:'작업',queued:'대기 중',canceling:'취소 중…',manualVariant:'이 파일은 Model Studio에서 직접 선택하세요. 자동 프리셋은 권장 기본 파일을 사용해요.',running:'다운로드 중',complete:'완료',failed:'실패',canceled:'취소됨',interrupted:'중단됨',retry:'다시 시도',allPresent:'선택한 파일이 모두 확인됐어요. 다운로드할 파일이 없어요.'},
});
registerMessages('comfyModelHub',{
  en:{
    speechGeneration:'Speech generation', speechRecognition:'Speech recognition',
    targetComponentsUnavailable:'The requested model files are not valid for this bundle. Choose another bundle or return to your work.',
    missing:'File not found',partial:'Required files incomplete',unavailable:'Source check unavailable',manualVariant:'Choose this variant manually in Model Studio. This published variant is not enabled in the automatic preset.',
    'bundle-verified':'Published files verified','bundle-present':'Published files found · check needed','bundle-outside-paths':'Files found · folder setup needed','bundle-candidates':'Possible files · check needed','bundle-conflict':'Different local files found','bundle-unknown':'Some files not checked','bundle-missing':'Listed files not found','bundle-partial':'Required files incomplete',
    availabilityHelp:'Status covers the published files in this bundle. Each required component needs one variant; custom models and other bundles are checked separately.',existingVariantSelected:'Selected an existing verified variant.',existingAlternatives:'Other verified variants on this PC',useExistingVariant:'Use {variant}',sourceStatusHelp:'This is the download source status. It does not change whether an existing local file is available.',matchFilenameOutside:'Filename match · outside ComfyUI paths · identity check needed',
    present:'File found · identity check pending',presentHelp:'Found by filename · use “Check existing files” to compare SHA256.',
    refresh:'Refresh list',searchedLocations:'Searched locations',locationCount:'{count} ComfyUI folders',runningPaths:'Current launch settings',presetPaths:'Saved launch preset',locationsHelp:'Checks the selected installation’s default and extra model paths, plus known hashes in your asset library. A matching file outside ComfyUI’s search paths still needs its folder configured in Launcher.',manualFolders:'Additional folders checked',manualFoldersHelp:'These folders are searched for existing files. Browsing here does not change ComfyUI’s model paths.',extraConfigurations:'Extra model path configurations',openLauncher:'Open Launcher',
    alreadyHaveFiles:'Already have these files?',discoveryHelp:'Check the selected files by SHA256, including renamed files. You can also choose another folder to search.',checkExisting:'Check existing files',browseExisting:'Browse a folder',chooseExistingFolder:'Choose a folder containing your models',checkingExisting:'Comparing selected model files by SHA256… Large files may take a moment. Verified hashes are reused until a file changes.',checkComplete:'File check complete. See each file’s match and location in the file lines above.',candidates:'Possible files · check needed',candidateHelp:'Found {count} possible local files. Use “Check existing files” to compare SHA256 and confirm their location.',
    'outside-paths':'Found · folder not configured',matchVerified:'Same SHA256 · available to ComfyUI',matchOutside:'Same SHA256 · outside ComfyUI paths',matchFilename:'Filename match · identity not verified',matchMismatch:'File found · differs from the published file',renamedFile:'Different filename · select this local filename in the node if the preset cannot find it.',outsideHelp:'You already have the exact file. Add its folder to the matching model category in Launcher, then check again.',outsideReviewHelp:'Configure the existing file’s folder in Launcher before reviewing downloads. It has not been counted as ready.',conflict:'Different file found',conflictHelp:'This local file differs from the listed published file. It is shown for comparison and will not be overwritten.',fileComparison:'Compare file identity',localFile:'Your local file',
  },
  ko:{
    speechGeneration:'음성 생성', speechRecognition:'받아쓰기',
    targetComponentsUnavailable:'요청한 모델 파일 구성이 이 묶음과 맞지 않아요. 다른 묶음을 선택하거나 작업으로 돌아가세요.',
    missing:'파일을 찾지 못함',partial:'필수 구성 미완료',unavailable:'배포 출처 확인 불가',manualVariant:'이 파일은 Model Studio에서 직접 선택하세요. 이 배포 파일은 자동 프리셋에서 지원하지 않아요.',
    'bundle-verified':'배포 구성 파일 확인됨','bundle-present':'배포 파일 있음 · 동일성 확인 필요','bundle-outside-paths':'파일 있음 · 폴더 연결 필요','bundle-candidates':'후보 파일 있음 · 확인 필요','bundle-conflict':'다른 로컬 파일 발견','bundle-unknown':'일부 파일 확인 전','bundle-missing':'배포 구성 파일을 찾지 못함','bundle-partial':'필수 구성 미완료',
    availabilityHelp:'이 목록의 배포 파일을 기준으로 표시해요. 필수 구성마다 파일 종류 하나만 있으면 돼요. 커스텀 모델이나 다른 구성은 별도로 확인해요.',existingVariantSelected:'이미 있는 검증된 파일을 선택했어요.',existingAlternatives:'이 PC에 있는 다른 검증된 파일',useExistingVariant:'{variant} 사용',sourceStatusHelp:'다운로드 출처의 상태예요. 이미 있는 로컬 파일의 사용 가능 여부와는 별개예요.',matchFilenameOutside:'파일명 일치 · ComfyUI 경로 밖 · 동일성 확인 필요',
    present:'파일 발견 · 동일성 확인 전',presentHelp:'파일명으로 찾았어요 · “기존 파일 확인”으로 SHA256을 비교하세요.',
    refresh:'목록 새로고침',searchedLocations:'확인하는 폴더',locationCount:'ComfyUI 폴더 {count}개',runningPaths:'현재 실행 설정',presetPaths:'저장된 실행 프리셋',locationsHelp:'선택한 설치 환경의 기본·추가 모델 폴더와 자산에 기록된 해시를 확인해요. 동일한 파일이 있어도 ComfyUI 검색 경로 밖에 있다면 런처에서 폴더를 연결해야 해요.',manualFolders:'추가로 확인한 폴더',manualFoldersHelp:'기존 파일을 찾는 데 사용해요. 여기에서 폴더를 고른다고 ComfyUI의 모델 경로가 변경되지는 않아요.',extraConfigurations:'추가 모델 경로 설정',openLauncher:'런처 열기',
    alreadyHaveFiles:'이미 가지고 있는 파일인가요?',discoveryHelp:'선택한 파일을 SHA256으로 비교해 이름이 달라도 찾아요. 다른 폴더를 직접 지정해서 확인할 수도 있어요.',checkExisting:'기존 파일 확인',browseExisting:'폴더 찾아보기',chooseExistingFolder:'모델 파일이 있는 폴더 선택',checkingExisting:'선택한 모델 파일의 SHA256을 비교하고 있어요. 큰 파일은 시간이 걸릴 수 있어요. 파일이 바뀌지 않았다면 검증된 해시를 다시 사용해요.',checkComplete:'파일 확인이 끝났어요. 위쪽 파일 줄에서 일치 여부와 실제 위치를 확인하세요.',candidates:'후보 파일 있음 · 확인 필요',candidateHelp:'로컬 후보 파일이 {count}개 있어요. “기존 파일 확인”으로 SHA256과 실제 위치를 확인하세요.',
    'outside-paths':'파일 있음 · 경로 연결 필요',matchVerified:'SHA256 일치 · ComfyUI에서 사용 가능',matchOutside:'SHA256 일치 · ComfyUI 경로 밖',matchFilename:'파일명 일치 · 동일 파일인지 확인 전',matchMismatch:'파일 있음 · 배포 파일과 다름',renamedFile:'파일명이 달라요 · 프리셋에서 찾지 못하면 노드에서 이 파일명을 직접 선택하세요.',outsideHelp:'동일한 파일을 이미 가지고 있어요. 런처에서 해당 모델 종류에 이 폴더를 연결한 뒤 다시 확인하세요.',outsideReviewHelp:'먼저 런처에서 기존 파일의 폴더를 연결하세요. 아직 사용 준비가 끝난 것으로 표시하지 않아요.',conflict:'다른 파일 발견',conflictHelp:'찾은 파일이 목록의 배포 파일과 달라요. 비교용으로 표시하며 덮어쓰지 않아요.',fileComparison:'파일 정보 비교',localFile:'내 로컬 파일',
  },
});
registerMessages('comfy',{
  en:{modelHubEnvironmentHelp:'Files for this installation · ComfyUI can be stopped',returnWorkflow:'Return to workflow',resumePreparationHelp:'Your workflow selections are kept. Return after preparing the required files or updating ComfyUI.'},
  ko:{modelHubEnvironmentHelp:'선택한 설치 환경의 파일 · ComfyUI를 실행하지 않아도 돼요',returnWorkflow:'워크플로로 돌아가기',resumePreparationHelp:'워크플로 설정을 보관하고 있어요. 필요한 파일이나 ComfyUI 업데이트를 준비한 뒤 돌아오세요.'},
});
registerMessages('shell',{
  en:{modelHub:'Prepare model bundles and component files from their published sources.'},
  ko:{modelHub:'배포 출처를 확인하고 ComfyUI에 필요한 모델과 구성 파일을 준비합니다.'},
});

registerMessages('comfyModelHub',{
  en:{
    folderRule:'Folder rule',downloadSettings:'Download settings',openModelAssets:'Open model assets',
    'routing-category':'Family override','routing-kind':'Model type override','routing-hub':'Component folder override','routing-comfy':'Selected ComfyUI folder',
    loaderConnectionHelp:'This folder will be connected to the selected ComfyUI after the reviewed files are ready. A running ComfyUI may need a restart; AWIW will not restart it automatically.',
    outsideConnectHelp:'The exact file is already in this reviewed destination. Review it to connect its folder without downloading another copy.',
    allPresentConnect:'All selected files are verified. Connect the reviewed folders to ComfyUI without downloading the files again.',
    connectExisting:'Connect existing files',connectionStarted:'Connecting the reviewed model folders. Check progress here and in Tasks.',
    restartRequired:'Files are saved and the folder is connected. Restart ComfyUI from Launcher when your current work is finished to load the new path.',
    connectionRequired:'Files are saved, but the model folder still needs connecting. Open Launcher to finish the model path setup; keep the existing files.',
    loaderConnected:'The model folder is connected to the selected ComfyUI.',
    assetRegistrationHelp:'Check file registration in model assets. Existing folder sync settings are respected; download completion does not confirm a Civitai metadata match.',
    locationsHelp:'Checks the selected installation’s model paths and known asset hashes. An exact file in a reviewed destination can be connected without another download. Other folders outside ComfyUI paths need setup in Launcher.',
  },
  ko:{
    folderRule:'폴더 선택 기준',downloadSettings:'다운로드 설정',openModelAssets:'모델 자산 열기',
    'routing-category':'계열별 지정 경로','routing-kind':'모델 유형별 지정 경로','routing-hub':'구성요소별 지정 경로','routing-comfy':'선택한 ComfyUI 폴더',
    loaderConnectionHelp:'검토한 파일이 준비되면 이 폴더를 선택한 ComfyUI에 연결해요. 실행 중이면 새 경로를 읽기 위해 재시작이 필요할 수 있으며 자동으로 재시작하지 않아요.',
    outsideConnectHelp:'검토할 저장 위치에 동일한 파일이 이미 있어요. 다시 받지 않고 검토 후 폴더를 연결할 수 있어요.',
    allPresentConnect:'선택한 파일이 모두 확인됐어요. 파일을 다시 받지 않고 검토한 폴더를 ComfyUI에 연결해요.',
    connectExisting:'기존 파일 연결',connectionStarted:'검토한 모델 폴더를 연결하고 있어요. 여기와 작업 화면에서 진행 상황을 확인하세요.',
    restartRequired:'파일 저장과 폴더 연결이 끝났어요. 현재 작업이 끝나면 런처에서 ComfyUI를 재시작해 새 경로를 불러오세요.',
    connectionRequired:'파일은 저장됐지만 모델 폴더 연결이 남아 있어요. 기존 파일을 유지하고 런처에서 모델 경로를 연결하세요.',
    loaderConnected:'모델 폴더를 선택한 ComfyUI에 연결했어요.',
    assetRegistrationHelp:'파일의 자산 등록 상태는 모델 자산에서 확인하세요. 기존 폴더의 동기화 설정을 따르며, 다운로드 완료가 Civitai 정보 연결 완료를 뜻하지는 않아요.',
    locationsHelp:'선택한 설치 환경의 모델 경로와 자산에 기록된 해시를 확인해요. 검토할 저장 위치의 동일 파일은 다시 받지 않고 연결할 수 있어요. 그 밖의 ComfyUI 경로 밖 폴더는 런처에서 연결하세요.',
  },
});

