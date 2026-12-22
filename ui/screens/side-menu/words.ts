// What the menu says about the work going on.
import { enKo as tr, getLocale } from '../../../shared/i18n.js';
import type { Work } from '../../data/active-work.ts';

const STAGES: Record<string, [string, string]> = {
  submitting: ['Submitting', '작업 전달 중'], checking: ['Checking status', '상태 확인 중'],
  preparing: ['Preparing', '준비 중'], loading: ['Loading model', '모델 로딩 중'], starting: ['Starting', '시작 중'], stopping: ['Stopping', '종료 중'],
  generating: ['Generating', '생성 중'], sampling: ['Sampling', '생성 중'], decoding: ['Decoding', '복원 중'], saving: ['Saving', '저장 중'],
  encoding: ['Encoding inputs', '입력 준비 중'], 'preparing-sampling': ['Preparing generation', '생성 준비 중'], polishing: ['Refining', '정제 중'],
  upscaling: ['Upscaling', '확대 중'], 'starting-slow': ['Still starting', '시작 중'],
  downloading: ['Downloading', '다운로드 중'], scanning: ['Scanning', '스캔 중'], indexing: ['Indexing', '등록 중'],
  metadata: ['Reading metadata', '메타데이터 읽는 중'], thumbnails: ['Preparing thumbnails', '썸네일 준비 중'], syncing: ['Syncing', '동기화 중'],
  planning: ['Planning the shoot', '촬영 계획 중'], shooting: ['Shooting the stand-in', '회색 세트 촬영 중'],
  picture: ['Drawing the first picture', '첫 장면 그림 중'], realizing: ['Making the video', '실사화 중'],
  waiting: ['Waiting', '대기 중'], exporting: ['Exporting', '내보내는 중'],
  preparation: ['Checking installation prerequisites', '설치 조건 확인 중'], tools: ['Preparing installation tools', '설치 도구 준비 중'],
  source: ['Preparing source files', '소스 파일 준비 중'], python: ['Preparing isolated Python', '독립 Python 준비 중'],
  dependencies: ['Installing runtime packages', '실행 패키지 설치 중'], nodes: ['Installing AWIW nodes', 'AWIW 노드 설치 중'],
  verify: ['Checking installation', '설치 확인 중'], register: ['Registering the environment', '실행 환경 등록 중'],
  start: ['Starting the environment', '실행 환경 시작 중'], accelerators: ['Preparing acceleration', '가속 기능 준비 중'],
};

export const number = (value: number, digits = 0) =>
  value.toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** `mode`: how far it is, or still waiting, or running without saying how far. */
export function workWords({ primary, percent, total, stale }: Work) {
  const item = primary!, name = tr(item.titleEn, item.titleKo) || item.titleEn || item.titleKo || tr('Background task', '백그라운드 작업');
  const title = item.target && item.target !== name ? `${name} · ${item.target}` : name;
  const stage = stale ? tr('Status update delayed', '상태 갱신 지연') : item.status === 'queued' ? tr('Queued', '대기 중')
    : tr(...STAGES[item.phase ?? ''] ?? ['Running', '진행 중'] as [string, string]);
  const { progress } = item, many = total > 1;
  const steps = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const far = percent === null ? '' : progress?.unit === 'steps' ? `${steps(progress.completed)}/${steps(progress.total)} ${tr('steps', '스텝')}` : `${Math.floor(percent)}%`;
  const scope = progress?.scope === 'node' ? tr('Current node', '현재 노드') : tr('Current stage', '현재 단계');
  const farther = far ? `${scope}${progress?.label ? ` · ${progress.label}` : ''}: ${far}` : tr('Progress is not available for this stage.', '현재 단계는 진행률을 제공하지 않아요.');
  return {
    title, stage, far, scope, farther, percent,
    more: many ? tr(`+${total - 1}`, `외 ${total - 1}개`) : '',
    mode: percent !== null ? 'far' : item.status === 'queued' || stale ? 'waiting' : 'moving',
    help: [title, stage, farther, many ? tr(`${total} active tasks`, `${total}개 작업 진행 중`) : '', tr('Open Records for details', '누르면 기록에서 자세히 볼 수 있어요')].filter(Boolean),
    said: `${title} · ${stage}${many ? tr(` · ${total} tasks`, ` · ${total}개 작업`) : ''}`,
  };
}
