import { registerMessages } from '../i18n.js';
registerMessages('comfyManager',{
 en:{reasonLocalSource:'Local source · no Git checkout',reasonCheckoutIncomplete:'Incomplete Git checkout',reasonCheckoutUnchecked:'Git inspection failed',reasonDetachedShort:'Detached checkout',reasonTrackingShort:'Different tracking source',reasonUnofficialShort:'Unofficial core source',reasonDivergedShort:'Branches diverged',reasonVersionUnknownShort:'Version not confirmed',reasonCheckFailedShort:'Update check failed',reasonAdditionalPreserved:'Additional files · preserved',reasonDetails:'View reason',verificationScope:'Verification scope',completeWarningsShort:'Complete · warnings',startupBehavior:'Startup behavior'},
 ko:{reasonLocalSource:'로컬 소스 · Git 없음',reasonCheckoutIncomplete:'Git 정보 불완전',reasonCheckoutUnchecked:'Git 확인 실패',reasonDetachedShort:'브랜치 연결 없음',reasonTrackingShort:'추적 출처가 다름',reasonUnofficialShort:'비공식 본체 소스',reasonDivergedShort:'브랜치 변경이 갈라짐',reasonVersionUnknownShort:'버전 확인 전',reasonCheckFailedShort:'업데이트 확인 실패',reasonAdditionalPreserved:'추가 파일 · 보존',reasonDetails:'사유 보기',verificationScope:'검사 범위',completeWarningsShort:'완료 · 경고',startupBehavior:'시작 시 적용'}
});
registerMessages('comfyManager',{
 en:{checkFeatures:'Check features'},ko:{checkFeatures:'기능 지원 확인'}
});
registerMessages('comfyManager',{
 en:{usePackage:'Use',customNodeTitle:'Custom nodes',coreTitle:'ComfyUI core',frontend:'Frontend',notChecked:'Not checked',notes:'Notes',excludedUpdates:'Not included in this update',noMatchingUpdates:'No packages in this view.',selectedCount:'{count} selected',lastOperation:'Last operation',previousOperations:'Previous operations',dependencyNewCount:'New conflicts',dependencyExistingCount:'Existing conflicts',dependencyResolvedCount:'Resolved',awiwNodes:'AWIW nodes',awiwPackHelp:'Bundled with AWIW. Review source files and recovery before updating.',bundleVersion:'Bundled version',packInspect:'View node pack',packLoaded:'Loaded',packMissing:'Not installed',packPresent:'Present'},
 ko:{usePackage:'사용',customNodeTitle:'커스텀 노드',coreTitle:'ComfyUI 본체',frontend:'프런트엔드',notChecked:'확인 전',notes:'메모',excludedUpdates:'업데이트에서 빠진 것',noMatchingUpdates:'이 조건에 맞는 패키지가 없어요.',selectedCount:'{count}개 선택',lastOperation:'마지막 작업',previousOperations:'이전 작업',dependencyNewCount:'새로 생긴 충돌',dependencyExistingCount:'남은 기존 충돌',dependencyResolvedCount:'해결',awiwNodes:'AWIW 전용 노드',awiwPackHelp:'앱에 포함된 노드예요. 업데이트 전에 변경 파일과 복구 위치를 검토하세요.',bundleVersion:'앱에 포함된 버전',packInspect:'전용 노드 확인',packLoaded:'불러옴',packMissing:'설치 안 됨',packPresent:'파일 있음'}
});
registerMessages('comfyManager', {
  en: {
    stopAndUpdate:'Stop ComfyUI & update', stopAndUpdateHelp:'This stops the ComfyUI session started by AWIW, then applies this update. ComfyUI stays stopped afterwards; start it in Launcher when needed.', runtimeCanStopForUpdate:'ComfyUI is running without active generation. Review the update to stop ComfyUI and apply it here.', generationBeforeUpdate:'Generation is running, queued or being prepared. Wait for it to finish before stopping ComfyUI and updating.', externalRuntimeBeforeUpdate:'ComfyUI is running outside AWIW. Stop it in its own launcher before applying the update.', stageStoppingRuntime:'Stopping ComfyUI before the update',
    liveProgress:'Update in progress', elapsed:'Elapsed {time}', waitingCommandOutput:'Waiting for command output…', inventoryAfterUpdate:'Installed package details will refresh when this operation finishes.', progressReconnecting:'Could not refresh update progress. Reconnecting… The last known stage and output remain below.',
    activityHistory:'Activity history', currentOperation:'Current operation', operationResult:'Operation result', closeResult:'Close result', outputInActivity:'Full output and earlier results are available in Activity history.', recoverablePackages:'Recoverable packages ({count})', recoverableHelp:'Restore a package that was moved to recovery. Review the destination before applying.',
    registryPublisher:'Publisher', registryId:'Registry ID',
    registrySearchStart:'Search for packages published to Comfy Registry. This does not search all GitHub repositories.',
    registrySearching:'Searching Comfy Registry for “{query}”…',
    registrySearchFailed:'Could not complete the Registry search for “{query}”. Try again.',
    registryNoResults:'No published Registry packages found for “{query}”. A GitHub repository may exist without a Registry listing.',
    registryResultCount:'Registry results for “{query}”: {count}',
    registryResults:'Search results', installSource:'Installation source', registryScope:'Find published packages and choose a version to install.',
    detectedNodesFolder:'Custom nodes folder',installDestination:'Will be installed in',installDestinationHelp:'Detected from the selected ComfyUI environment. To use another installation, select its environment above.',
    enterRepositoryFirst:'Enter a repository URL to preview its folder.',chooseSourceFirst:'Choose a node source folder to preview its destination.',installFolderExists:'An installed or disabled node already uses this folder name. Use that node or choose another name; existing files will not be overwritten.',invalidFolderName:'Enter a single folder name without path separators, reserved names, or trailing dots.',
    browseSource:'Browse…',chooseNodeSource:'Choose a custom-node source folder',customizeFolderName:'Change folder name (optional)',optionalFolderName:'Custom folder name',automaticFolderNameHelp:'Leave this empty to use the repository or source folder name. This changes the new node folder name, not the ComfyUI installation path.',invalidInstallSource:'Enter a valid repository URL or source folder and a valid destination folder name.',
    registryChooseResult:'Select a result to check its publisher, repository, and published versions.',
  },
  ko: {
    stopAndUpdate:'ComfyUI 중지 후 업데이트', stopAndUpdateHelp:'AWIW에서 실행한 ComfyUI를 중지한 뒤 업데이트합니다. 업데이트가 끝나도 중지 상태로 유지되며, 필요할 때 런처에서 다시 시작하세요.', runtimeCanStopForUpdate:'ComfyUI가 실행 중이지만 진행 중인 생성은 없어요. 업데이트 검토 창에서 ComfyUI를 중지하고 바로 업데이트할 수 있어요.', generationBeforeUpdate:'생성이 진행·대기 중이거나 준비 중이에요. 작업이 끝난 뒤 ComfyUI를 중지하고 업데이트할 수 있어요.', externalRuntimeBeforeUpdate:'AWIW 밖에서 실행한 ComfyUI예요. 실행한 프로그램에서 직접 중지한 뒤 업데이트를 적용하세요.', stageStoppingRuntime:'업데이트를 위해 ComfyUI 중지 중',
    liveProgress:'업데이트 진행 중', elapsed:'경과 {time}', waitingCommandOutput:'명령 출력을 기다리는 중…', inventoryAfterUpdate:'설치된 패키지 정보는 현재 작업이 끝나면 갱신합니다.', progressReconnecting:'진행 상태를 가져오지 못해 다시 연결 중입니다. 아래에는 마지막으로 확인한 단계와 출력을 표시합니다.',
    activityHistory:'활동 기록', currentOperation:'현재 작업', operationResult:'작업 결과', closeResult:'결과 닫기', outputInActivity:'전체 출력과 이전 결과는 활동 기록에서 확인할 수 있어요.', recoverablePackages:'복원할 수 있는 패키지 ({count})', recoverableHelp:'복구 폴더로 옮긴 패키지를 복원할 수 있어요. 적용 전에 복원 위치를 확인하세요.',
    registryPublisher:'게시자', registryId:'레지스트리 ID',
    registrySearchStart:'Comfy Registry에 게시된 패키지를 검색해요. GitHub 전체 저장소를 검색하는 기능은 아니에요.',
    registrySearching:'Comfy Registry에서 “{query}” 검색 중…',
    registrySearchFailed:'“{query}” 레지스트리 검색을 완료하지 못했어요. 다시 시도하세요.',
    registryNoResults:'“{query}”에 해당하는 게시된 레지스트리 패키지를 찾지 못했어요. GitHub 저장소가 있어도 레지스트리에는 등록되지 않았을 수 있어요.',
    registryResultCount:'“{query}” 레지스트리 검색 결과 {count}개를 표시해요.',
    registryResults:'검색 결과', installSource:'설치 출처', registryScope:'게시된 패키지를 검색하고 설치할 버전을 선택하세요.',
    detectedNodesFolder:'커스텀 노드 폴더',installDestination:'설치 예정 경로',installDestinationHelp:'선택한 ComfyUI 환경에서 자동으로 확인한 경로예요. 다른 설치에 넣으려면 위에서 해당 환경을 선택하세요.',
    enterRepositoryFirst:'저장소 주소를 입력하면 설치할 폴더를 보여줘요.',chooseSourceFirst:'가져올 노드 폴더를 선택하면 설치할 경로를 보여줘요.',installFolderExists:'설치되었거나 비활성화된 노드가 같은 폴더 이름을 사용하고 있어요. 해당 노드를 사용하거나 이름을 바꾸세요. 기존 파일은 덮어쓰지 않아요.',invalidFolderName:'경로 구분자·예약 이름·끝의 마침표 없이 폴더 이름 하나만 입력하세요.',
    browseSource:'찾아보기…',chooseNodeSource:'가져올 커스텀 노드 폴더 선택',customizeFolderName:'폴더 이름 변경 (선택)',optionalFolderName:'사용할 폴더 이름',automaticFolderNameHelp:'비워두면 저장소 또는 원본 폴더의 이름을 사용해요. 새 노드 폴더의 이름만 바꾸며 ComfyUI 설치 경로는 바꾸지 않아요.',invalidInstallSource:'올바른 저장소 주소 또는 원본 폴더와 설치 폴더 이름을 확인하세요.',
    registryChooseResult:'검색 결과를 선택하면 게시자, 저장소와 게시된 버전을 확인할 수 있어요.',
  },
});
registerMessages('comfyManager', {
  en: {
    nodeNameConflict:'Name conflict', nodeLinkedFolder:'Linked folder', nodeModifiedFiles:'Modified source files', nodeAdditionalFiles:'Additional local files', nodeAdditionalFilesOnly:'Additional files only', nodeSourceUnchanged:'No source changes', nodeFileReview:'File changes to review',
    nodeEnabledHelp:'Enabled for ComfyUI startup. This does not confirm that the node loaded successfully.', nodeDisabledHelp:'Disabled for the next ComfyUI startup. Restart ComfyUI to apply enable or disable changes.',
    nodeModifiedHelp:'Source files differ from the installed Git revision. This is not a load-error diagnosis. Preserve or resolve these edits before updating.', nodeAdditionalHelp:'Additional files are present, such as caches, build files or personal files. Their presence alone does not indicate a broken node or block an update.', nodeFileReviewHelp:'Local changes were detected, but their type is not known. Refresh the installed information to inspect them.',
    updateHistory:'Update history', nodeHistory:'Node management history', otherHistory:'Other operations', activeUpdateElsewhere:'An update is in progress. Its progress and results are in Updates.', viewUpdates:'View Updates',
    versionNotDeclared: 'Version not provided', updateTo: 'Update to', sameVersionUpdate: 'New changes are available under the same version number.', updateNotChecked: 'Not checked',
    stageInstalling: 'Installing the package', dependencyBaselineRecorded: 'Dependency baseline recorded', dependencyBaselineHelp: 'This records the environment before changes. A comparison with the updated environment has not completed.', recoveryNotNeeded: 'No package or source changes were applied. No environment restoration was needed.',
    completeWithWarnings: 'Completed with existing warnings', operationFailed: 'Operation failed', failureReason: 'Failure reason',
    commandLog: 'Command output', emptyCommandLog: 'No command output was recorded.',
    stageBackup: 'Creating a Python recovery copy', stageDependenciesBefore: 'Checking dependencies before changes', stageDependenciesAfter: 'Comparing dependencies after changes', stageRestoring: 'Restoring the previous environment', stageUpdating: 'Updating package {current} of {total}',
    dependencyResult: 'Dependency verification', dependencyPassed: 'Dependency check passed', dependencyWarning: 'Existing dependency conflicts remain', dependencyFailed: 'New or changed dependency conflicts', dependencyUnverified: 'Dependency verification incomplete',
    dependencyPassedHelp: 'No new dependency conflicts were found. Workflow execution has not been tested.',
    dependencyWarningHelp: 'These conflicts were present before this operation and are unchanged. They do not fail the update. Workflow execution has not been tested.',
    dependencyFailedHelp: 'The comparison found conflicts that were not identical before this operation. These changes were not accepted; check the recovery result below.',
    dependencyUnverifiedBefore: 'The dependency check could not establish a reliable baseline. Package installation and source updates did not proceed.',
    dependencyUnverifiedAfter: 'The dependency check could not verify the changed environment. It was not accepted as successful; check the recovery result below.',
    dependencyIntroduced: 'New or changed conflicts ({count})', dependencyUnchanged: 'Unchanged existing conflicts ({count})', dependencyResolved: 'Resolved during this attempt ({count})', dependencyBaseline: 'Conflicts recorded before changes ({count})',
    dependencyLegacy: 'This operation has no dependency comparison record. Its output is available in Activity history, but it cannot tell us whether a conflict existed before the operation.',
    recoveryUnconfirmed: 'The operation ended before its recovery status was confirmed. Inspect the command output before trying again.',
    recoveryReady: 'The recovery copy is ready.',
    recoveryRestored: 'Restored the previous source and Python environment within this operation’s recovery scope.', recoveryBlocked: 'Recovery needs attention. Inspect the failure reason and command output before trying again.', recoveryRetained: 'Recovery files have been kept for this operation.', recoveryPreparing: 'Preparing recovery files.',
  },
  ko: {
    nodeNameConflict:'이름 중복', nodeLinkedFolder:'연결된 폴더', nodeModifiedFiles:'소스 파일 변경', nodeAdditionalFiles:'추가 로컬 파일', nodeAdditionalFilesOnly:'추가 파일만 있음', nodeSourceUnchanged:'소스 변경 없음', nodeFileReview:'파일 변경 확인 필요',
    nodeEnabledHelp:'ComfyUI 시작 시 불러올 수 있도록 활성화된 상태예요. 실제로 정상 로드됐다는 뜻은 아니에요.', nodeDisabledHelp:'다음 ComfyUI 시작 시 불러오지 않도록 비활성화된 상태예요. 활성화·비활성화 변경은 ComfyUI를 다시 시작하면 반영돼요.',
    nodeModifiedHelp:'설치된 Git 버전과 다른 소스 변경이 있어요. 로딩 오류를 뜻하지는 않으며, 업데이트 전에 변경 내용을 보존하거나 정리해야 해요.', nodeAdditionalHelp:'캐시·빌드 파일이나 개인 파일 같은 추가 파일이 있어요. 추가 파일이 있다는 것만으로 노드에 문제가 있거나 업데이트가 막히지는 않아요.', nodeFileReviewHelp:'로컬 변경이 감지됐지만 종류를 확인하지 못했어요. 설치 정보를 새로고침해 확인하세요.',
    updateHistory:'업데이트 기록', nodeHistory:'노드 관리 기록', otherHistory:'그 밖의 작업', activeUpdateElsewhere:'업데이트가 진행 중이에요. 진행 상황과 결과는 업데이트 화면에서 확인할 수 있어요.', viewUpdates:'업데이트 보기',
    versionNotDeclared: '버전 정보 없음', updateTo: '업데이트 대상', sameVersionUpdate: '버전 번호는 같지만 새로운 변경 사항이 있어요.', updateNotChecked: '확인 전',
    stageInstalling: '패키지 설치 중', dependencyBaselineRecorded: '변경 전 의존성을 기록했어요', dependencyBaselineHelp: '변경 전 환경을 기록한 결과예요. 변경 후 환경과의 비교는 완료되지 않았어요.', recoveryNotNeeded: '패키지와 소스 변경을 적용하지 않아 환경을 복구할 필요가 없었어요.',
    completeWithWarnings: '완료 · 기존 경고 있음', operationFailed: '작업 실패', failureReason: '실패 원인',
    commandLog: '명령 실행 기록', emptyCommandLog: '기록된 명령 출력이 없어요.',
    stageBackup: 'Python 환경 복구본 만드는 중', stageDependenciesBefore: '변경 전 의존성 확인 중', stageDependenciesAfter: '변경 후 의존성 비교 중', stageRestoring: '이전 환경으로 복구 중', stageUpdating: '패키지 업데이트 중 · {current}/{total}',
    dependencyResult: '의존성 검증', dependencyPassed: '의존성 검사 통과', dependencyWarning: '기존 의존성 충돌이 남아 있어요', dependencyFailed: '새로 생기거나 달라진 의존성 충돌', dependencyUnverified: '의존성 검증을 완료하지 못했어요',
    dependencyPassedHelp: '새로운 의존성 충돌은 없어요. 실제 워크플로 실행까지 검사한 것은 아니에요.',
    dependencyWarningHelp: '작업 전부터 있었고 달라지지 않은 충돌이에요. 이 문제만으로 업데이트를 실패 처리하지 않아요. 실제 워크플로 실행까지 검사한 것은 아니에요.',
    dependencyFailedHelp: '작업 전과 같지 않은 충돌을 발견했어요. 변경을 정상 완료로 처리하지 않았으며, 아래에서 복구 결과를 확인할 수 있어요.',
    dependencyUnverifiedBefore: '의존성 검사가 제대로 끝나지 않아 비교 기준을 확보하지 못했어요. 패키지 설치와 소스 업데이트는 진행하지 않았어요.',
    dependencyUnverifiedAfter: '변경된 환경의 의존성을 검증하지 못해 정상 완료로 처리하지 않았어요. 아래에서 복구 결과를 확인하세요.',
    dependencyIntroduced: '새로 생기거나 달라진 충돌 ({count})', dependencyUnchanged: '변경 없이 남아 있는 기존 충돌 ({count})', dependencyResolved: '이번 시도에서 해결된 충돌 ({count})', dependencyBaseline: '변경 전에 기록한 충돌 ({count})',
    dependencyLegacy: '이 작업에는 의존성 비교 기록이 없어요. 전체 출력은 활동 기록에서 확인할 수 있지만, 충돌이 작업 전부터 있었는지는 이 기록만으로 판단할 수 없어요.',
    recoveryUnconfirmed: '복구 상태를 확인하기 전에 작업이 끝났어요. 다시 시도하기 전에 명령 실행 기록을 확인하세요.',
    recoveryReady: '복구본을 준비했어요.',
    recoveryRestored: '이번 작업의 복구 범위에 있는 소스와 Python 환경을 이전 상태로 복원했어요.', recoveryBlocked: '복구에 확인이 필요해요. 다시 시도하기 전에 실패 원인과 명령 실행 기록을 확인하세요.', recoveryRetained: '이번 작업의 복구 파일을 보관하고 있어요.', recoveryPreparing: '복구 파일을 준비하고 있어요.',
  },
});
registerMessages('comfyManager', {
  en: {
    status: 'Status',
    installed: 'Installed nodes', install: 'Install nodes', refresh: 'Refresh local', check: 'Check updates', checking: 'Checking…', search: 'Search installed names or repositories', all: 'All', enabled: 'Enabled', disabled: 'Disabled', reviewStatus: 'Needs review', empty: 'No matching packages.', noRoot: 'Register a local installation in Launcher to manage its packages.', noEnvironment: 'Select a ComfyUI environment first.', detail: 'Package details', select: 'Select a package to inspect its source and actions.', repository: 'Repository', revision: 'Revision', location: 'Folder', dependencies: 'Dependency files', source: 'Source', version: 'Version', clean: 'Clean checkout', dirty: 'Local changes', conflict: 'An enabled and disabled package share this name. Resolve the collision before enabling.', linked: 'Linked package: inspect only.', enable: 'Enable', disable: 'Disable', remove: 'Move to recovery', restore: 'Restore package', dependencyInstall: 'Install requirements', registry: 'Comfy Registry', git: 'Git repository', local: 'Local folder', registrySearch: 'Search Registry', query: 'Package name or keyword', chooseVersion: 'Choose a published version', exactVersion: 'Exact version', published: 'Published package', included: 'Included nodes', unavailable: 'Unavailable', inactive: 'This version is inactive or deprecated.', reviewInstall: 'Review installation', repositoryUrl: 'Repository URL', folderName: 'Package folder name', sourceFolder: 'Source folder', script: 'Run the package’s install.py if present', scriptHelp: 'Review shows whether this script exists. It runs package code in the selected Python environment.', review: 'Review changes', apply: 'Apply reviewed changes', cancel: 'Cancel', close: 'Close', target: 'Target', commands: 'Planned commands', warnings: 'Before applying', backup: 'Recovery point', jobs: 'Recent operations', noJobs: 'No operations yet.', retry: 'Try again', waiting: 'Working…', updateTitle: 'ComfyUI and custom-node updates', updateHelp: 'Check the official stable ComfyUI release and the tracked branch of installed Git packages.', checked: 'Checked {time}', unchecked: 'Check updates to see available versions.', available: 'Update available', current: 'Up to date', ahead: 'Newer than stable', unknown: 'Update status unknown', excluded: 'Excluded', failed: 'Check failed', coreUpdate: 'Review stable Core update', selectedUpdates: 'Review {count} selected updates', selectAvailable: 'Select available nodes', clearSelection: 'Clear selection', fromTo: '{from} → {to}', componentTitle: 'Detected runtime components', componentHelp: 'Local presence only. Component compatibility is preserved through the selected environment.', activity: 'Operation output', complete: 'Complete', running: 'Running', queued: 'Queued', canceled: 'Canceled', interrupted: 'Interrupted', stopped: 'Stopped', retained: 'Recovery retained', restored: 'Restored', blocked: 'Recovery needs attention', progress: 'Stage', copied: 'Copied', truncated: 'Only the first 512 packages are shown.', receipt: 'Installed from Comfy Registry', downloadSize: 'Archive size', packageHelp: 'Published Registry versions are downloaded directly; choosing one does not switch to Git.', requirementsHelp: 'Dependency changes use a dedicated Python recovery copy. Model files and outputs are preserved.', sourceOnly: 'Git and local imports install source first. Install requirements separately after reviewing the package.', detailsUnavailable: 'The package node list could not be retrieved.', startCheck: 'Check available versions', restoredNotice: 'The package list updates automatically when operations finish.', error: 'Unable to complete the action', history: 'History', ready: 'Ready', package: 'Package', update: 'Review update', stable: 'Official stable', sourceChanges: 'Changed files', selectVersion: 'View version', recoveryScope: 'Recovery covers this installation’s Python environment and tracked source. Package scripts can have effects outside those folders.',
  },
  ko: {
    status: '상태',
    installed: '설치된 노드', install: '노드 설치', refresh: '로컬 새로고침', check: '업데이트 확인', checking: '확인 중…', search: '설치된 이름 또는 저장소 검색', all: '전체', enabled: '활성', disabled: '비활성', reviewStatus: '확인 필요', empty: '조건에 맞는 패키지가 없습니다.', noRoot: '런처에서 로컬 설치 환경을 등록하면 패키지를 관리할 수 있습니다.', noEnvironment: '먼저 ComfyUI 실행 환경을 선택하세요.', detail: '패키지 상세', select: '패키지를 선택하면 소스와 작업을 확인할 수 있습니다.', repository: '저장소', revision: '리비전', location: '폴더', dependencies: '의존성 파일', source: '설치 소스', version: '버전', clean: '로컬 변경 없음', dirty: '로컬 변경 있음', conflict: '활성·비활성 패키지의 이름이 겹칩니다. 활성화 전에 충돌을 해결하세요.', linked: '링크된 패키지는 정보만 확인할 수 있습니다.', enable: '활성화', disable: '비활성화', remove: '복구 폴더로 이동', restore: '패키지 복원', dependencyInstall: '의존성 설치', registry: 'Comfy Registry', git: 'Git 저장소', local: '로컬 폴더', registrySearch: '레지스트리 검색', query: '패키지 이름 또는 키워드', chooseVersion: '게시된 버전을 선택하세요', exactVersion: '정확한 버전', published: '게시된 패키지', included: '포함된 노드', unavailable: '사용 불가', inactive: '활성 상태가 아니거나 지원 중단된 버전입니다.', reviewInstall: '설치 검토', repositoryUrl: '저장소 URL', folderName: '패키지 폴더 이름', sourceFolder: '원본 폴더', script: '패키지에 install.py가 있으면 실행', scriptHelp: '검토 화면에서 스크립트 존재 여부를 확인합니다. 선택한 Python 환경에서 패키지 코드를 실행합니다.', review: '변경 검토', apply: '검토한 변경 적용', cancel: '취소', close: '닫기', target: '대상', commands: '실행할 명령', warnings: '적용 전 확인', backup: '복구 지점', jobs: '최근 작업', noJobs: '아직 작업이 없습니다.', retry: '다시 시도', waiting: '처리 중…', updateTitle: 'ComfyUI·커스텀 노드 업데이트', updateHelp: 'ComfyUI 공식 안정 버전과 설치된 Git 패키지의 추적 브랜치를 확인합니다.', checked: '{time} 확인', unchecked: '업데이트를 확인하면 새 버전이 표시됩니다.', available: '업데이트 있음', current: '최신 상태', ahead: '안정 버전보다 최신', unknown: '업데이트 상태 확인 불가', excluded: '대상 제외', failed: '확인 실패', coreUpdate: 'ComfyUI 안정 버전 업데이트 검토', selectedUpdates: '선택한 {count}개 업데이트 검토', selectAvailable: '업데이트 가능한 노드 선택', clearSelection: '선택 해제', fromTo: '{from} → {to}', componentTitle: '감지된 런타임 구성요소', componentHelp: '로컬 설치 여부를 표시합니다. 선택한 환경의 호환성을 유지하며 변경합니다.', activity: '작업 출력', complete: '완료', running: '실행 중', queued: '대기 중', canceled: '취소됨', interrupted: '중단됨', stopped: '종료됨', retained: '복구 지점 보관', restored: '복원됨', blocked: '복구 확인 필요', progress: '단계', copied: '복사됨', truncated: '처음 512개 패키지만 표시합니다.', receipt: 'Comfy Registry에서 설치됨', downloadSize: '아카이브 크기', packageHelp: '레지스트리에 게시된 정확한 버전을 직접 설치합니다. Git 설치로 전환하지 않습니다.', requirementsHelp: '의존성 변경 전에 전용 Python 환경의 복구본을 만듭니다. 모델과 출력 파일은 보존합니다.', sourceOnly: 'Git·로컬 가져오기는 소스를 먼저 설치합니다. 패키지를 확인한 뒤 의존성을 별도로 설치하세요.', detailsUnavailable: '포함된 노드 목록을 가져오지 못했습니다.', startCheck: '새 버전 확인', restoredNotice: '작업이 끝나면 패키지 목록이 자동으로 갱신됩니다.', error: '작업을 완료하지 못했습니다', history: '기록', ready: '준비됨', package: '패키지', update: '업데이트 검토', stable: '공식 안정 버전', sourceChanges: '변경 파일', selectVersion: '버전 확인', recoveryScope: '복구 범위는 이 설치 환경의 Python과 Git 추적 소스입니다. 패키지 스크립트는 다른 폴더에도 영향을 줄 수 있습니다.',
  },
});
registerMessages('comfyManager', {
  en: {
    preservedLocalFiles: 'Local files to preserve ({count})',
    untrackedPreservationHelp: 'These are additional local files, not edits to tracked source. They stay in place. Review checks whether the update would overwrite any of them.',
    untrackedPreserved: 'Additional local files stay in place. You can review this update; only files that conflict with the update will block it.',
  },
  ko: {
    preservedLocalFiles: '보존할 로컬 파일 ({count})',
    untrackedPreservationHelp: '추적 소스를 수정한 것이 아니라 로컬에 추가한 파일이에요. 그대로 보존하며, 업데이트가 덮어쓰는 파일과 충돌하는지 검토할 때 확인해요.',
    untrackedPreserved: '추가한 로컬 파일은 그대로 보존해요. 업데이트 내용을 확인할 수 있으며, 실제로 덮어쓰기 충돌이 있는 파일만 적용을 막아요.',
  },
});
registerMessages('comfyManager', {
  en: { dependencies: 'Dependencies', workingTree: 'Source changes' },
  ko: { dependencies: '의존성', workingTree: '소스 변경 상태' },
});
registerMessages('comfyManager', {
  en: { packageCount: '{count} of {total} installed packages' },
  ko: { packageCount: '설치된 패키지 {total}개 중 {count}개' },
});
registerMessages('comfyManager', {
  en: {
    reasonGitMetadata:'The Git checkout metadata is incomplete or points to another repository.',reasonGitUnavailable:'Git could not be found. Install Git or make it available to AWIW, then check again.',reasonGitInspection:'AWIW could not inspect this Git checkout. The details below explain which check failed.',
    reasonRemoteCheckFailed:'The remote update check also failed.',
    gitStepMetadata:'Checkout metadata',gitStepRoot:'Repository location',gitStepHead:'Installed revision',gitStepBranch:'Current branch',gitStepChanges:'Source changes',gitStepOrigin:'Origin repository',
    refreshInstalled:'Refresh installed info',installedVersion:'Installed version',latestStable:'Latest stable',checkCoreFirst:'Check updates to compare this installation with the latest stable release.',
    coreUpdate:'Review ComfyUI update',selectedUpdates:'Update selected ({count})',selectAvailable:'Select all',availableNodes:'Available node updates ({count})',currentNodes:'Up to date or newer ({count})',otherNodes:'Other installed nodes ({count})',noAvailableUpdates:'No node updates are currently ready for review.',selectUpdate:'Select {name} for update',
    advancedUpdateOptions:'Advanced update options',preparingReview:'Preparing the update review and recovery plan…',applying:'Starting the reviewed operation…',
    runtimePrerequisite:'ComfyUI is running. You can review updates now; stop ComfyUI in Launcher before applying them.',consolePrerequisite:'A console command is using this environment. Finish or stop it in Console before applying changes.',managementPrerequisite:'Another installation operation is active. Wait for it to finish before applying more changes.',applyUnavailable:'Changes cannot be applied yet. Refresh the prerequisites below.',goLauncher:'Go to Launcher',goConsole:'Go to Console',readyToApply:'The environment is ready to apply these reviewed changes.',refreshReadiness:'Refresh prerequisites',reviewTargets:'Update targets ({count})',
    localFiles:'Local files to review ({count})',trackedFiles:'Modified tracked source files',untrackedFiles:'Untracked local files',untrackedHelp:'These files are not tracked by Git. Their presence does not mean that tracked ComfyUI source files were modified.',filesTruncated:'Only part of the local file list is shown.',trackedBlocker:'Tracked source files have local changes. Preserve or resolve these changes before updating.',untrackedBlocker:'Untracked local files are present. Review the files below; automatic source updates are paused to preserve them.',localFilesBlocker:'Local files need to be reviewed and preserved before updating.',
    reasonNotGit:'This installation has no Git checkout to update.',reasonLinked:'This package is a linked directory. AWIW does not update its external source.',reasonDetached:'This checkout is not on a branch. Select the intended branch before updating.',reasonUpstream:'This branch does not track an origin branch. Its update target cannot be determined.',reasonUnofficial:'This checkout is not linked to the official ComfyUI repository. An official stable update cannot be applied here.',reasonDiverged:'Local and remote changes have diverged. Resolve the Git history before updating.',reasonUnknown:'The installed version could not be compared with the remote version.',reasonCheckFailed:'The update check could not finish.',diverged:'Diverged history',
  },
  ko: {
    reasonGitMetadata:'Git 체크아웃 정보가 불완전하거나 다른 저장소를 가리키고 있어요.',reasonGitUnavailable:'Git 실행 파일을 찾지 못했어요. Git을 설치하거나 AWIW에서 사용할 수 있게 한 뒤 다시 확인하세요.',reasonGitInspection:'이 Git 체크아웃을 확인하지 못했어요. 아래 내용에서 실패한 확인 단계를 볼 수 있어요.',
    reasonRemoteCheckFailed:'원격 업데이트 확인도 실패했어요.',
    gitStepMetadata:'체크아웃 정보',gitStepRoot:'저장소 위치',gitStepHead:'설치된 리비전',gitStepBranch:'현재 브랜치',gitStepChanges:'소스 변경 상태',gitStepOrigin:'origin 저장소',
    refreshInstalled:'설치 정보 새로고침',installedVersion:'설치된 버전',latestStable:'최신 안정 버전',checkCoreFirst:'업데이트를 확인하면 설치된 버전과 최신 안정 버전을 비교할 수 있어요.',
    coreUpdate:'ComfyUI 업데이트 검토',selectedUpdates:'선택한 항목 업데이트 ({count})',selectAvailable:'전체 선택',availableNodes:'업데이트 가능한 노드 ({count})',currentNodes:'최신 상태 또는 더 새로운 버전 ({count})',otherNodes:'그 외 설치된 노드 ({count})',noAvailableUpdates:'현재 업데이트를 검토할 수 있는 노드가 없어요.',selectUpdate:'{name} 업데이트 선택',
    advancedUpdateOptions:'고급 업데이트 옵션',preparingReview:'업데이트 내용과 복구 계획을 준비하고 있어요…',applying:'검토한 작업을 시작하고 있어요…',
    runtimePrerequisite:'ComfyUI가 실행 중이에요. 업데이트 내용은 지금 검토할 수 있으며, 적용하기 전에는 런처에서 ComfyUI를 중지하세요.',consolePrerequisite:'콘솔 명령이 이 환경을 사용 중이에요. 변경을 적용하기 전에 콘솔에서 명령을 마치거나 중지하세요.',managementPrerequisite:'다른 설치 작업이 진행 중이에요. 작업이 끝난 뒤 다음 변경을 적용하세요.',applyUnavailable:'아직 변경을 적용할 수 없어요. 아래에서 적용 조건을 다시 확인하세요.',goLauncher:'런처로 이동',goConsole:'콘솔로 이동',readyToApply:'검토한 변경을 적용할 수 있는 상태예요.',refreshReadiness:'적용 조건 다시 확인',reviewTargets:'업데이트 대상 ({count})',
    localFiles:'확인할 로컬 파일 ({count})',trackedFiles:'수정된 Git 추적 소스 파일',untrackedFiles:'Git에서 추적하지 않는 로컬 파일',untrackedHelp:'Git에서 관리하지 않는 파일이에요. 이 파일들이 있다는 것만으로 ComfyUI의 추적 소스가 수정되었다는 의미는 아니에요.',filesTruncated:'로컬 파일 목록의 일부만 표시하고 있어요.',trackedBlocker:'Git 추적 소스에 로컬 변경이 있어요. 변경을 보존하거나 정리한 뒤 업데이트하세요.',untrackedBlocker:'Git에서 추적하지 않는 로컬 파일이 있어요. 파일을 보존하기 위해 자동 소스 업데이트를 보류했으니 아래 목록을 확인하세요.',localFilesBlocker:'업데이트 전에 로컬 파일을 확인하고 보존해야 해요.',
    reasonNotGit:'이 설치에는 업데이트할 Git 저장소가 없어요.',reasonLinked:'외부 폴더로 연결된 패키지예요. AWIW는 연결된 외부 소스를 업데이트하지 않아요.',reasonDetached:'현재 체크아웃이 브랜치에 속하지 않아요. 사용할 브랜치를 지정한 뒤 업데이트하세요.',reasonUpstream:'현재 브랜치가 origin의 브랜치를 추적하지 않아 업데이트 대상을 확인할 수 없어요.',reasonUnofficial:'공식 ComfyUI 저장소에 연결된 체크아웃이 아니어서 공식 안정 버전을 적용할 수 없어요.',reasonDiverged:'로컬과 원격의 변경 이력이 갈라져 있어요. Git 이력을 정리한 뒤 업데이트하세요.',reasonUnknown:'설치된 버전과 원격 버전을 비교하지 못했어요.',reasonCheckFailed:'업데이트 확인을 완료하지 못했어요.',diverged:'변경 이력 충돌',
  },
});
