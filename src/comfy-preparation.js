import { registerMessages, t } from '../shared/i18n.js';

const statuses = new Set(['not-prepared','queued','running','failed','canceled','interrupted','complete','registration-missing','unsupported']);
const stages = new Set(['preparation','tools','source','python','dependencies','nodes','verify','register','start','accelerators']);
registerMessages('comfyPreparation', {
  en: {
    waiting: 'Preparing required built-in ComfyUI',
    waitingHelp: 'AWIW is preparing its required execution environment automatically. You can keep writing. Open Launcher for progress and logs; generation models are prepared separately.',
    attention: 'Built-in ComfyUI preparation needs attention',
    attentionHelp: 'Open Launcher to see the problem and its recovery steps. Your writing is preserved; generation stays unavailable until preparation is ready.',
    missing: 'Check built-in ComfyUI preparation',
    missingHelp: 'AWIW prepares the required built-in environment when the app starts. Open Launcher to check its status. Generation models are prepared separately in Model Hub.',
    registration: 'Check the built-in ComfyUI registration',
    registrationHelp: 'The built-in preparation record has no current registration. Open Launcher to inspect and recover it before generating.',
    unavailable: 'Built-in setup is unavailable on this PC',
    unavailableHelp: 'Open Launcher for the supported environment and preparation details. No generation has been started.',
    launcher: 'View preparation in Launcher',
    preparation: 'Checking installation prerequisites', tools: 'Preparing installation tools', source: 'Getting ComfyUI source',
    python: 'Preparing isolated Python', dependencies: 'Installing runtime packages', nodes: 'Installing AWIW nodes',
    verify: 'Checking installation', register: 'Registering ComfyUI', start: 'Starting ComfyUI', accelerators: 'Preparing acceleration',
  },
  ko: {
    waiting: '필수 내장 ComfyUI 준비 중',
    waitingHelp: '앱이 필수 실행 환경을 자동으로 준비하고 있어요. 글 작성은 계속할 수 있어요. 런처에서 진행 상황과 로그를 확인하세요. 생성 모델은 별도로 준비해요.',
    attention: '내장 ComfyUI 준비 상태를 확인해 주세요',
    attentionHelp: '런처에서 문제 원인과 복구 방법을 확인하세요. 작성 내용은 유지되며, 준비가 끝나야 생성할 수 있어요.',
    missing: '내장 ComfyUI 준비 상태를 확인하세요',
    missingHelp: '필수 내장 환경은 앱 시작 후 자동으로 준비돼요. 런처에서 현재 상태를 확인하세요. 생성 모델은 모델 허브에서 별도로 준비해요.',
    registration: '내장 ComfyUI 등록 상태를 확인하세요',
    registrationHelp: '내장 준비 기록에 연결된 현재 등록을 찾지 못했어요. 런처에서 확인하고 복구한 뒤 생성하세요.',
    unavailable: '이 PC에서는 내장 환경을 준비할 수 없어요',
    unavailableHelp: '런처에서 지원 환경과 준비 내용을 확인하세요. 생성은 시작하지 않았어요.',
    launcher: '런처에서 준비 상태 보기',
    preparation: '설치 조건 확인 중', tools: '설치 도구 준비 중', source: 'ComfyUI 소스 받는 중',
    python: '독립 Python 준비 중', dependencies: '실행 패키지 설치 중', nodes: 'AWIW 노드 설치 중',
    verify: '설치 확인 중', register: 'ComfyUI 등록 중', start: 'ComfyUI 시작 중', accelerators: '가속 기능 준비 중',
  },
});

// A read projection of the existing installation owner, never a second job store.
export function readBuiltinPreparation(value) {
  if (!value || value.required !== true || !statuses.has(value.status)) return null;
  return { status: value.status, required: true, stage: stages.has(value.stage) ? value.stage : '' };
}
export function builtinPreparationHint(value) {
  const current = readBuiltinPreparation(value);
  const key = !current || current.status === 'not-prepared' ? 'missing'
    : ['queued','running'].includes(current.status) ? 'waiting'
    : ['failed','canceled','interrupted'].includes(current.status) ? 'attention'
    : ['complete','registration-missing'].includes(current.status) ? 'registration' : 'unavailable';
  return {
    title: t('comfyPreparation.' + key),
    detail: t('comfyPreparation.' + key + 'Help'),
    actionLabel: t('comfyPreparation.launcher'),
    stage: current?.stage ? t('comfyPreparation.' + current.stage) : '',
  };
}
