// The words of the window with a node's own file changes (source.ts) in English and Korean, under "comfyManager." in the
// app's one dictionary.
import { registerMessages, t } from '../../../shared/i18n.js';
registerMessages('comfyManager', {
  en: {
    sourceLocalFolder: 'Local folder', sourceUnverified: 'Unverified', sourceDetachedShort: 'Pinned revision · no tracking branch',
    sourceReviewTitle: 'Local source changes', sourceLoading: 'Reading local changes…', sourceTrackedFiles: 'Tracked files', sourceUntrackedFiles: 'Untracked files',
    sourceNoFiles: 'No local file changes.', sourcePatch: 'Tracked-file patch', sourceNoPatch: 'No tracked-file diff to display.', sourceDownloadPatch: 'Save patch',
    sourcePatchScope: 'The patch contains tracked-file changes. Untracked files are listed separately and are not included.',
    sourcePatchUnavailable: 'A complete patch cannot be exported for this source.',
    sourcePatchTruncated: 'This preview was truncated. Saving an incomplete patch is disabled.', sourceBlockedTitle: 'Automatic update is blocked',
    sourceLocalChangesBlocker: 'Local edits must be preserved or merged before an automatic update.',
    sourceDetachedBlocker: 'This revision is pinned without a tracking branch. Automatic updates need a tracking branch.', refresh: 'Refresh local', revision: 'Revision',
    source: 'Source', git: 'Git repository', close: 'Close',
  },
  ko: {
    sourceLocalFolder: '로컬 폴더', sourceUnverified: '미확인', sourceDetachedShort: '고정 리비전 · 추적 브랜치 없음', sourceReviewTitle: '로컬 소스 변경', sourceLoading: '로컬 변경을 읽는 중…',
    sourceTrackedFiles: '추적 파일', sourceUntrackedFiles: '미추적 파일', sourceNoFiles: '로컬 변경 파일이 없어요.', sourcePatch: '추적 파일 패치', sourceNoPatch: '표시할 추적 파일 차이가 없어요.',
    sourceDownloadPatch: '패치 저장', sourcePatchScope: '패치에는 추적 파일의 변경만 포함됩니다. 미추적 파일은 목록에만 표시되며 포함되지 않아요.', sourcePatchUnavailable: '이 소스에서는 완전한 패치를 내보낼 수 없어요.',
    sourcePatchTruncated: '차이 미리보기가 잘렸어요. 불완전한 패치 저장은 비활성화됩니다.', sourceBlockedTitle: '자동 업데이트 제한', sourceLocalChangesBlocker: '자동 업데이트 전에 로컬 변경을 보존하거나 병합해야 해요.',
    sourceDetachedBlocker: '추적 브랜치 없이 특정 리비전에 고정되어 있어요. 자동 업데이트에는 추적 브랜치가 필요합니다.', refresh: '로컬 새로고침', revision: '리비전', source: '설치 소스', git: 'Git 저장소', close: '닫기',
  },
});
export const tr = (key: string, values?: Record<string, string | number>) => t(`comfyManager.${key}`, values);
