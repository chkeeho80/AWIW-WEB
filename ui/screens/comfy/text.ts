// The shell's own words: the loading line, the link back to the work screen that sent the person to ComfyUI, what it
// says when that screen asked for an environment that is no longer registered, and the "Continue workflow creation"
// strip (moved from src/locales/comfy.js with round 6).
import { registerMessages, t } from '../../../shared/i18n.js';

registerMessages('comfyShell', {
  en: { loading: 'Loading Comfy…', returnToWork: 'Return to your work', targetEnvironmentUnavailable: "The requested ComfyUI environment is no longer registered. Return to your work and select its current environment.",
    resumeWorkflow: 'Continue workflow creation', resumeWorkflowWaiting: 'Start ComfyUI below, then continue with this image and your settings.', resumeWorkflowReady: 'ComfyUI is connected. Your image and workflow settings are ready to continue.',
    resumeBasicWaiting: 'Start ComfyUI below, then continue creating your workflow.', resumeBasicReady: 'ComfyUI is connected. Continue reviewing your workflow settings.', dismissWorkflow: 'Dismiss',
    returnWorkflow: 'Return to workflow', resumePreparationHelp: 'Your workflow selections are kept. Return after preparing the required files or updating ComfyUI.' },
  ko: { loading: 'Comfy 불러오는 중…', returnToWork: '작업으로 돌아가기', targetEnvironmentUnavailable: "요청한 ComfyUI 환경이 더 이상 등록되어 있지 않아요. 작업으로 돌아가 현재 환경을 선택하세요.",
    resumeWorkflow: '워크플로 계속 만들기', resumeWorkflowWaiting: '아래에서 ComfyUI를 실행한 다음, 선택한 이미지와 설정으로 이어서 만드세요.', resumeWorkflowReady: 'ComfyUI에 연결되었습니다. 선택한 이미지와 워크플로 설정으로 이어서 만들 수 있습니다.',
    resumeBasicWaiting: '아래에서 ComfyUI를 실행한 다음, 워크플로를 이어서 만드세요.', resumeBasicReady: 'ComfyUI에 연결되었습니다. 워크플로 설정을 이어서 확인하세요.', dismissWorkflow: '닫기',
    returnWorkflow: '워크플로로 돌아가기', resumePreparationHelp: '워크플로 설정을 보관하고 있어요. 필요한 파일이나 ComfyUI 업데이트를 준비한 뒤 돌아오세요.' },
});

export const tr = (key: string) => t(`comfyShell.${key}`);
