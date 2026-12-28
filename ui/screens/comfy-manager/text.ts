// The words of the two management screens (custom nodes, updates) in English and Korean, under "comfyManager." in the
// app's one dictionary. Moved from src/locales/comfy-manager.js (2026-12-20).
import { registerMessages, t } from '../../../shared/i18n.js';
registerMessages('comfyManager',{
 en:{sourceLocalFolder:'Local folder',sourceUnverified:'Unverified',sourceDetachedShort:'Pinned revision · no tracking branch',sourceReviewTitle:'Local source changes',sourceLoading:'Reading local changes…',sourceTrackedFiles:'Tracked files',sourceUntrackedFiles:'Untracked files',sourceNoFiles:'No local file changes.',sourcePatch:'Tracked-file patch',sourceNoPatch:'No tracked-file diff to display.',sourceDownloadPatch:'Save patch',sourcePatchScope:'The patch contains tracked-file changes. Untracked files are listed separately and are not included.',sourcePatchUnavailable:'A complete patch cannot be exported for this source.',sourcePatchTruncated:'This preview was truncated. Saving an incomplete patch is disabled.',sourceBlockedTitle:'Automatic update is blocked',sourceLocalChangesBlocker:'Local edits must be preserved or merged before an automatic update.',sourceDetachedBlocker:'This revision is pinned without a tracking branch. Automatic updates need a tracking branch.',sourceRecoveryReview:'Review move to recovery',sourceRecoveryHelp:'Moving to recovery preserves the complete package folder. It is optional and does not reinstall or discard these edits.',sourceRecoveryUnavailable:'Moving this package is unavailable.',sourceStopFirst:'Stop the environment in Launcher before reviewing a move to recovery.',},
 ko:{sourceLocalFolder:'로컬 폴더',sourceUnverified:'미확인',sourceDetachedShort:'고정 리비전 · 추적 브랜치 없음',sourceReviewTitle:'로컬 소스 변경',sourceLoading:'로컬 변경을 읽는 중…',sourceTrackedFiles:'추적 파일',sourceUntrackedFiles:'미추적 파일',sourceNoFiles:'로컬 변경 파일이 없어요.',sourcePatch:'추적 파일 패치',sourceNoPatch:'표시할 추적 파일 차이가 없어요.',sourceDownloadPatch:'패치 저장',sourcePatchScope:'패치에는 추적 파일의 변경만 포함됩니다. 미추적 파일은 목록에만 표시되며 포함되지 않아요.',sourcePatchUnavailable:'이 소스에서는 완전한 패치를 내보낼 수 없어요.',sourcePatchTruncated:'차이 미리보기가 잘렸어요. 불완전한 패치 저장은 비활성화됩니다.',sourceBlockedTitle:'자동 업데이트 제한',sourceLocalChangesBlocker:'자동 업데이트 전에 로컬 변경을 보존하거나 병합해야 해요.',sourceDetachedBlocker:'추적 브랜치 없이 특정 리비전에 고정되어 있어요. 자동 업데이트에는 추적 브랜치가 필요합니다.',sourceRecoveryReview:'복구 폴더로 이동 검토',sourceRecoveryHelp:'복구 폴더로 이동하면 패키지 폴더 전체를 보존합니다. 선택 사항이며 재설치하거나 변경을 버리는 동작이 아니에요.',sourceRecoveryUnavailable:'이 패키지는 복구 폴더로 옮길 수 없어요.',sourceStopFirst:'복구 폴더로 이동을 검토하려면 먼저 런처에서 환경을 중지하세요.',}
});
registerMessages('comfyManager',{
 en:{reasonLocalSource:'Local source · no Git checkout',reasonCheckoutIncomplete:'Incomplete Git checkout',reasonCheckoutUnchecked:'Git inspection failed',reasonDetachedShort:'Detached checkout',reasonTrackingShort:'Different tracking source',reasonUnofficialShort:'Unofficial core source',reasonDivergedShort:'Branches diverged',reasonVersionUnknownShort:'Version not confirmed',reasonCheckFailedShort:'Update check failed',reasonAdditionalPreserved:'Additional files · preserved',reasonDetails:'View reason',verificationScope:'Verification scope',completeWarningsShort:'Complete · warnings',},
 ko:{reasonLocalSource:'로컬 소스 · Git 없음',reasonCheckoutIncomplete:'Git 정보 불완전',reasonCheckoutUnchecked:'Git 확인 실패',reasonDetachedShort:'브랜치 연결 없음',reasonTrackingShort:'추적 출처가 다름',reasonUnofficialShort:'비공식 본체 소스',reasonDivergedShort:'브랜치 변경이 갈라짐',reasonVersionUnknownShort:'버전 확인 전',reasonCheckFailedShort:'업데이트 확인 실패',reasonAdditionalPreserved:'추가 파일 · 보존',reasonDetails:'사유 보기',verificationScope:'검사 범위',completeWarningsShort:'완료 · 경고',}
});
registerMessages('comfyManager',{
 en:{customNodeTitle:'Custom nodes',coreTitle:'ComfyUI core',frontend:'Frontend',notChecked:'Not checked',notes:'Notes',excludedUpdates:'Not included in this update',noMatchingUpdates:'No packages in this view.',selectedCount:'{count} selected',lastOperation:'Last operation',previousOperations:'Previous operations',dependencyNewCount:'New conflicts',dependencyExistingCount:'Existing conflicts',dependencyResolvedCount:'Resolved',awiwNodes:'AWIW nodes',awiwPackHelp:'Bundled with AWIW. Review source files and recovery before updating.',packInspect:'View node pack',packLoaded:'Loaded',packMissing:'Not installed',packPresent:'Present'},
 ko:{customNodeTitle:'커스텀 노드',coreTitle:'ComfyUI 본체',frontend:'프런트엔드',notChecked:'확인 전',notes:'메모',excludedUpdates:'업데이트에서 빠진 것',noMatchingUpdates:'이 조건에 맞는 패키지가 없어요.',selectedCount:'{count}개 선택',lastOperation:'마지막 작업',previousOperations:'이전 작업',dependencyNewCount:'새로 생긴 충돌',dependencyExistingCount:'남은 기존 충돌',dependencyResolvedCount:'해결',awiwNodes:'AWIW 전용 노드',awiwPackHelp:'앱에 포함된 노드예요. 업데이트 전에 변경 파일과 복구 위치를 검토하세요.',packInspect:'전용 노드 확인',packLoaded:'불러옴',packMissing:'설치 안 됨',packPresent:'파일 있음'}
});
registerMessages('comfyManager', {
  en: {
    stopAndUpdate:'Stop ComfyUI & update', stopAndUpdateHelp:'This stops the ComfyUI session started by AWIW, then applies this update. ComfyUI stays stopped afterwards; start it in Launcher when needed.', runtimeCanStopForUpdate:'ComfyUI is running without active generation. Review the update to stop ComfyUI and apply it here.', generationBeforeUpdate:'Generation is running, queued or being prepared. Wait for it to finish before stopping ComfyUI and updating.', externalRuntimeBeforeUpdate:'ComfyUI is running outside AWIW. Stop it in its own launcher before applying the update.', stageStoppingRuntime:'Stopping ComfyUI before the update',
    liveProgress:'Update in progress', elapsed:'Elapsed {time}', waitingCommandOutput:'Waiting for command output…', inventoryAfterUpdate:'Installed package details will refresh when this operation finishes.', progressReconnecting:'Could not refresh update progress. Reconnecting… The last known stage and output remain below.',
    activityHistory:'Activity history', closeResult:'Close result', outputInActivity:'Full output and earlier results are available in Activity history.', 
  },
  ko: {
    stopAndUpdate:'ComfyUI 중지 후 업데이트', stopAndUpdateHelp:'AWIW에서 실행한 ComfyUI를 중지한 뒤 업데이트합니다. 업데이트가 끝나도 중지 상태로 유지되며, 필요할 때 런처에서 다시 시작하세요.', runtimeCanStopForUpdate:'ComfyUI가 실행 중이지만 진행 중인 생성은 없어요. 업데이트 검토 창에서 ComfyUI를 중지하고 바로 업데이트할 수 있어요.', generationBeforeUpdate:'생성이 진행·대기 중이거나 준비 중이에요. 작업이 끝난 뒤 ComfyUI를 중지하고 업데이트할 수 있어요.', externalRuntimeBeforeUpdate:'AWIW 밖에서 실행한 ComfyUI예요. 실행한 프로그램에서 직접 중지한 뒤 업데이트를 적용하세요.', stageStoppingRuntime:'업데이트를 위해 ComfyUI 중지 중',
    liveProgress:'업데이트 진행 중', elapsed:'경과 {time}', waitingCommandOutput:'명령 출력을 기다리는 중…', inventoryAfterUpdate:'설치된 패키지 정보는 현재 작업이 끝나면 갱신합니다.', progressReconnecting:'진행 상태를 가져오지 못해 다시 연결 중입니다. 아래에는 마지막으로 확인한 단계와 출력을 표시합니다.',
    activityHistory:'활동 기록', closeResult:'결과 닫기', outputInActivity:'전체 출력과 이전 결과는 활동 기록에서 확인할 수 있어요.', 
  },
});
registerMessages('comfyManager', {
  en: {
    nodeLinkedFolder:'Linked folder', nodeModifiedFiles:'Modified source files', 
    versionNotDeclared: 'Version not provided', sameVersionUpdate: 'New changes are available under the same version number.', updateNotChecked: 'Not checked',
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
    dependencyLegacy: 'This operation has no dependency comparison record. Its output is available in Activity history, but it cannot tell us whether a conflict existed before the operation.',
    recoveryUnconfirmed: 'The operation ended before its recovery status was confirmed. Inspect the command output before trying again.',
    recoveryReady: 'The recovery copy is ready.',
    recoveryRestored: 'Restored the previous source and Python environment within this operation’s recovery scope.', recoveryBlocked: 'Recovery needs attention. Inspect the failure reason and command output before trying again.', recoveryRetained: 'Recovery files have been kept for this operation.', recoveryPreparing: 'Preparing recovery files.',
  },
  ko: {
    nodeLinkedFolder:'연결된 폴더', nodeModifiedFiles:'소스 파일 변경', 
    versionNotDeclared: '버전 정보 없음', sameVersionUpdate: '버전 번호는 같지만 새로운 변경 사항이 있어요.', updateNotChecked: '확인 전',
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
    dependencyLegacy: '이 작업에는 의존성 비교 기록이 없어요. 전체 출력은 활동 기록에서 확인할 수 있지만, 충돌이 작업 전부터 있었는지는 이 기록만으로 판단할 수 없어요.',
    recoveryUnconfirmed: '복구 상태를 확인하기 전에 작업이 끝났어요. 다시 시도하기 전에 명령 실행 기록을 확인하세요.',
    recoveryReady: '복구본을 준비했어요.',
    recoveryRestored: '이번 작업의 복구 범위에 있는 소스와 Python 환경을 이전 상태로 복원했어요.', recoveryBlocked: '복구에 확인이 필요해요. 다시 시도하기 전에 실패 원인과 명령 실행 기록을 확인하세요.', recoveryRetained: '이번 작업의 복구 파일을 보관하고 있어요.', recoveryPreparing: '복구 파일을 준비하고 있어요.',
  },
});
registerMessages('comfyManager', {
  en: {
    status: 'Status',
    installed: 'Installed nodes', install: 'Install nodes', refresh: 'Refresh local', check: 'Check updates', checking: 'Checking…', search: 'Search installed names or repositories', empty: 'No matching packages.', revision: 'Revision', dependencies: 'Dependency files', source: 'Source', version: 'Version', clean: 'Clean checkout', dirty: 'Local changes', conflict: 'An enabled and disabled package share this name. Resolve the collision before enabling.', linked: 'Linked package: inspect only.', remove: 'Move to recovery', restore: 'Restore package', git: 'Git repository', local: 'Local folder',  unavailable: 'Unavailable', script: 'Run the package’s install.py if present', scriptHelp: 'Review shows whether this script exists. It runs package code in the selected Python environment.', review: 'Review changes', apply: 'Apply reviewed changes', cancel: 'Cancel', close: 'Close', target: 'Target', commands: 'Planned commands', backup: 'Recovery point', noJobs: 'No operations yet.', retry: 'Try again', waiting: 'Working…', checked: 'Checked {time}', unchecked: 'Check updates to see available versions.', available: 'Update available', current: 'Up to date', ahead: 'Newer than stable', unknown: 'Update status unknown', excluded: 'Excluded', failed: 'Check failed', coreUpdate: 'Review stable Core update', selectedUpdates: 'Review {count} selected updates', selectAvailable: 'Select available nodes', clearSelection: 'Clear selection', componentTitle: 'Detected runtime components', complete: 'Complete', running: 'Running', queued: 'Queued', canceled: 'Canceled', interrupted: 'Interrupted', stopped: 'Stopped', blocked: 'Recovery needs attention', progress: 'Stage', requirementsHelp: 'Dependency changes use a dedicated Python recovery copy. Model files and outputs are preserved.',  error: 'Unable to complete the action', ready: 'Ready', update: 'Review update', recoveryScope: 'Recovery covers this installation’s Python environment and tracked source. Package scripts can have effects outside those folders.',
  },
  ko: {
    status: '상태',
    installed: '설치된 노드', install: '노드 설치', refresh: '로컬 새로고침', check: '업데이트 확인', checking: '확인 중…', search: '설치된 이름 또는 저장소 검색', empty: '조건에 맞는 패키지가 없습니다.', revision: '리비전', dependencies: '의존성 파일', source: '설치 소스', version: '버전', clean: '로컬 변경 없음', dirty: '로컬 변경 있음', conflict: '활성·비활성 패키지의 이름이 겹칩니다. 활성화 전에 충돌을 해결하세요.', linked: '링크된 패키지는 정보만 확인할 수 있습니다.', remove: '복구 폴더로 이동', restore: '패키지 복원', git: 'Git 저장소', local: '로컬 폴더',  unavailable: '사용 불가', script: '패키지에 install.py가 있으면 실행', scriptHelp: '검토 화면에서 스크립트 존재 여부를 확인합니다. 선택한 Python 환경에서 패키지 코드를 실행합니다.', review: '변경 검토', apply: '검토한 변경 적용', cancel: '취소', close: '닫기', target: '대상', commands: '실행할 명령', backup: '복구 지점', noJobs: '아직 작업이 없습니다.', retry: '다시 시도', waiting: '처리 중…', checked: '{time} 확인', unchecked: '업데이트를 확인하면 새 버전이 표시됩니다.', available: '업데이트 있음', current: '최신 상태', ahead: '안정 버전보다 최신', unknown: '업데이트 상태 확인 불가', excluded: '대상 제외', failed: '확인 실패', coreUpdate: 'ComfyUI 안정 버전 업데이트 검토', selectedUpdates: '선택한 {count}개 업데이트 검토', selectAvailable: '업데이트 가능한 노드 선택', clearSelection: '선택 해제', componentTitle: '감지된 런타임 구성요소', complete: '완료', running: '실행 중', queued: '대기 중', canceled: '취소됨', interrupted: '중단됨', stopped: '종료됨', blocked: '복구 확인 필요', progress: '단계', requirementsHelp: '의존성 변경 전에 전용 Python 환경의 복구본을 만듭니다. 모델과 출력 파일은 보존합니다.',  error: '작업을 완료하지 못했습니다', ready: '준비됨', update: '업데이트 검토', recoveryScope: '복구 범위는 이 설치 환경의 Python과 Git 추적 소스입니다. 패키지 스크립트는 다른 폴더에도 영향을 줄 수 있습니다.',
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
  en: { dependencies: 'Dependencies',  },
  ko: { dependencies: '의존성',  },
});
registerMessages('comfyManager', {
  en: {
    reasonGitMetadata:'The Git checkout metadata is incomplete or points to another repository.',reasonGitUnavailable:'Git could not be found. Install Git or make it available to AWIW, then check again.',reasonGitInspection:'AWIW could not inspect this Git checkout. The details below explain which check failed.',
    reasonRemoteCheckFailed:'The remote update check also failed.',
    gitStepMetadata:'Checkout metadata',gitStepRoot:'Repository location',gitStepHead:'Installed revision',gitStepBranch:'Current branch',gitStepChanges:'Source changes',gitStepOrigin:'Origin repository',
    installedVersion:'Installed version',latestStable:'Latest stable',checkCoreFirst:'Check updates to compare this installation with the latest stable release.',
    coreUpdate:'Review ComfyUI update',selectedUpdates:'Update selected ({count})',selectAvailable:'Select all',selectUpdate:'Select {name} for update',
    preparingReview:'Preparing the update review and recovery plan…',applying:'Starting the reviewed operation…',
    runtimePrerequisite:'ComfyUI is running. You can review updates now; stop ComfyUI in Launcher before applying them.',consolePrerequisite:'A console command is using this environment. Finish or stop it in Console before applying changes.',managementPrerequisite:'Another installation operation is active. Wait for it to finish before applying more changes.',applyUnavailable:'Changes cannot be applied yet. Refresh the prerequisites below.',goLauncher:'Go to Launcher',goConsole:'Go to Console',readyToApply:'The environment is ready to apply these reviewed changes.',refreshReadiness:'Refresh prerequisites',reviewTargets:'Update targets ({count})',
    localFiles:'Local files to review ({count})',trackedFiles:'Modified tracked source files',untrackedFiles:'Untracked local files',filesTruncated:'Only part of the local file list is shown.',trackedBlocker:'Tracked source files have local changes. Preserve or resolve these changes before updating.',localFilesBlocker:'Local files need to be reviewed and preserved before updating.',
    reasonNotGit:'This installation has no Git checkout to update.',reasonLinked:'This package is a linked directory. AWIW does not update its external source.',reasonDetached:'This checkout is not on a branch. Select the intended branch before updating.',reasonUpstream:'This branch does not track an origin branch. Its update target cannot be determined.',reasonUnofficial:'This checkout is not linked to the official ComfyUI repository. An official stable update cannot be applied here.',reasonDiverged:'Local and remote changes have diverged. Resolve the Git history before updating.',reasonUnknown:'The installed version could not be compared with the remote version.',reasonCheckFailed:'The update check could not finish.',diverged:'Diverged history',
  },
  ko: {
    reasonGitMetadata:'Git 체크아웃 정보가 불완전하거나 다른 저장소를 가리키고 있어요.',reasonGitUnavailable:'Git 실행 파일을 찾지 못했어요. Git을 설치하거나 AWIW에서 사용할 수 있게 한 뒤 다시 확인하세요.',reasonGitInspection:'이 Git 체크아웃을 확인하지 못했어요. 아래 내용에서 실패한 확인 단계를 볼 수 있어요.',
    reasonRemoteCheckFailed:'원격 업데이트 확인도 실패했어요.',
    gitStepMetadata:'체크아웃 정보',gitStepRoot:'저장소 위치',gitStepHead:'설치된 리비전',gitStepBranch:'현재 브랜치',gitStepChanges:'소스 변경 상태',gitStepOrigin:'origin 저장소',
    installedVersion:'설치된 버전',latestStable:'최신 안정 버전',checkCoreFirst:'업데이트를 확인하면 설치된 버전과 최신 안정 버전을 비교할 수 있어요.',
    coreUpdate:'ComfyUI 업데이트 검토',selectedUpdates:'선택한 항목 업데이트 ({count})',selectAvailable:'전체 선택',selectUpdate:'{name} 업데이트 선택',
    preparingReview:'업데이트 내용과 복구 계획을 준비하고 있어요…',applying:'검토한 작업을 시작하고 있어요…',
    runtimePrerequisite:'ComfyUI가 실행 중이에요. 업데이트 내용은 지금 검토할 수 있으며, 적용하기 전에는 런처에서 ComfyUI를 중지하세요.',consolePrerequisite:'콘솔 명령이 이 환경을 사용 중이에요. 변경을 적용하기 전에 콘솔에서 명령을 마치거나 중지하세요.',managementPrerequisite:'다른 설치 작업이 진행 중이에요. 작업이 끝난 뒤 다음 변경을 적용하세요.',applyUnavailable:'아직 변경을 적용할 수 없어요. 아래에서 적용 조건을 다시 확인하세요.',goLauncher:'런처로 이동',goConsole:'콘솔로 이동',readyToApply:'검토한 변경을 적용할 수 있는 상태예요.',refreshReadiness:'적용 조건 다시 확인',reviewTargets:'업데이트 대상 ({count})',
    localFiles:'확인할 로컬 파일 ({count})',trackedFiles:'수정된 Git 추적 소스 파일',untrackedFiles:'Git에서 추적하지 않는 로컬 파일',filesTruncated:'로컬 파일 목록의 일부만 표시하고 있어요.',trackedBlocker:'Git 추적 소스에 로컬 변경이 있어요. 변경을 보존하거나 정리한 뒤 업데이트하세요.',localFilesBlocker:'업데이트 전에 로컬 파일을 확인하고 보존해야 해요.',
    reasonNotGit:'이 설치에는 업데이트할 Git 저장소가 없어요.',reasonLinked:'외부 폴더로 연결된 패키지예요. AWIW는 연결된 외부 소스를 업데이트하지 않아요.',reasonDetached:'현재 체크아웃이 브랜치에 속하지 않아요. 사용할 브랜치를 지정한 뒤 업데이트하세요.',reasonUpstream:'현재 브랜치가 origin의 브랜치를 추적하지 않아 업데이트 대상을 확인할 수 없어요.',reasonUnofficial:'공식 ComfyUI 저장소에 연결된 체크아웃이 아니어서 공식 안정 버전을 적용할 수 없어요.',reasonDiverged:'로컬과 원격의 변경 이력이 갈라져 있어요. Git 이력을 정리한 뒤 업데이트하세요.',reasonUnknown:'설치된 버전과 원격 버전을 비교하지 못했어요.',reasonCheckFailed:'업데이트 확인을 완료하지 못했어요.',diverged:'변경 이력 충돌',
  },
});
registerMessages('comfyManager',{
 en:{upTitle:'Updates',backupsSummary:'Recovery copies {count} · {size}',backupsClose:'Back to earlier work',backupsTitle:'Recovery copies',backupsHelp:'Before each update AWIW copies the whole ComfyUI Python environment. If the update fails, it is put back from this copy at once. Copies of finished updates are not used again; the newest one stays just in case.',backupsMeasuring:'measuring…',backupsKeep:'Stays · newest',backupsInUse:'In use',backupsWillGo:'Remove',backupsStays:'Stays',backupsFree:'Removing {count} frees {size}.',backupsPickNone:'Choose the copies to remove.',backupsRemove:'Remove',backupsRemovingNow:'Removing…',backupsRemoving:'Removing {count} · {size} being freed',upReading:'Reading what is installed…',upOnBase:'{count} resting on the core',upCoreKind:'the base every node rests on',upCalmChecked:'{count} up to date',upCalmUnchecked:'{count} more · not checked yet',upPast:'Earlier work · newest first',upSumNodes:'{available} to update · {current} current · {excluded} left out'},
 ko:{upTitle:'업데이트',backupsSummary:'되돌리기용 백업 {count}개 · {size}',backupsClose:'이전 작업으로',backupsTitle:'되돌리기용 백업',backupsHelp:'업데이트할 때마다 AWIW가 ComfyUI 실행 환경(Python)을 통째로 복사해 둬요. 업데이트가 실패하면 그 자리에서 이 사본으로 되돌려요. 끝난 업데이트의 사본은 다시 쓰이지 않아요. 가장 최근 것 하나는 만일을 위해 남겨요.',backupsMeasuring:'크기 재는 중…',backupsKeep:'남김 · 가장 최근',backupsInUse:'사용 중',backupsWillGo:'지움',backupsStays:'남김',backupsFree:'{count}개를 지우면 {size}가 비어요.',backupsPickNone:'지울 백업을 고르세요.',backupsRemove:'지우기',backupsRemovingNow:'지우는 중…',backupsRemoving:'{count}개 지우는 중 · {size} 비우는 중',upReading:'설치된 내용을 읽고 있어요…',upOnBase:'본체 위에 얹힌 것 {count}개',upCoreKind:'모든 노드가 올라앉은 바닥',upCalmChecked:'최신 {count}개',upCalmUnchecked:'그 밖의 {count}개 · 아직 확인 전',upPast:'지난 작업 · 최근 순',upSumNodes:'올릴 것 {available}개 · 최신 {current}개 · 빠진 것 {excluded}개'}
});
registerMessages('comfyManager', {
  en: { jobCore: 'Update ComfyUI to {name}', jobPackages: 'Update custom nodes · {name}', 
    runtimeMoving: 'ComfyUI is starting or stopping. Updates can be applied when it is done.', runtimeChanged: 'The ComfyUI session has changed. Check again before updating.', runtimeUnchecked: 'What ComfyUI is working on could not be checked, so nothing will be stopped. Try again in a moment.' },
  ko: { jobCore: 'ComfyUI {name} 업데이트', jobPackages: '커스텀 노드 {name}개 업데이트', 
    runtimeMoving: 'ComfyUI가 켜지거나 꺼지는 중이에요. 끝나면 업데이트할 수 있어요.', runtimeChanged: 'ComfyUI 실행이 바뀌었어요. 업데이트하기 전에 다시 확인해 주세요.', runtimeUnchecked: 'ComfyUI가 하던 일을 확인하지 못해서 아무것도 끄지 않았어요. 잠시 뒤 다시 해 주세요.' },
});
registerMessages('comfyManager', { en: { reasonRegistryVersion: 'Updated on the Custom nodes screen' }, ko: { reasonRegistryVersion: '커스텀 노드 화면에서 올릴 수 있어요' } });

export const tr = (key: string, values?: Record<string, string | number>) => t(`comfyManager.${key}`, values);
const JOBS: [RegExp, string][] = [[/^Update ComfyUI to official stable v?(.+)$/, 'jobCore'], [/^Update (\d+) selected custom-node package/, 'jobPackages']];
/** The server names its jobs in English and keeps them so in the records. A name it did not compose, such as a package's own, stays as it is. */
export function jobName(name = '') {
  for (const [match, key] of JOBS) { const found = match.exec(name); if (found) return tr(key, { name: found[1] }); }
  return name;
}
