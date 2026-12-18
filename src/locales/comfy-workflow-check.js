import { registerMessages } from '../../shared/i18n.js';
registerMessages('comfyWorkflowCheck', {
  en: {
    title: 'Check workflow', help: 'Load exported ComfyUI workflow or API JSON to check its nodes and connections. This check does not generate, upload or save anything.',
    json: 'Workflow JSON', file: 'Load JSON file', close: 'Close', check: 'Check workflow', checking: 'Checking…',
    valid: 'No structural errors found', invalid: 'Workflow needs attention', summary: '{nodes} nodes · {errors} errors · {warnings} warnings',
    warnings: 'Warnings ({count})', limit: 'Use a JSON file smaller than 3.5 MB.', parse: 'Enter valid JSON before checking.',
    scope: 'ComfyUI performs its final checks when you run the workflow. This check cannot confirm model files, custom node execution or available memory.',
    truncated: 'More diagnostics were omitted. Fix the reported problems and check again.', environment: 'Choose a ComfyUI environment first.',
  },
  ko: {
    title: '워크플로 검사', help: 'ComfyUI에서 내보낸 워크플로 또는 API JSON으로 노드와 연결을 확인합니다. 검사만으로 생성하거나 파일을 업로드·저장하지 않습니다.',
    json: '워크플로 JSON', file: 'JSON 파일 불러오기', close: '닫기', check: '워크플로 검사', checking: '검사 중…',
    valid: '구조 오류가 발견되지 않았습니다', invalid: '워크플로를 확인하세요', summary: '노드 {nodes}개 · 오류 {errors}개 · 경고 {warnings}개',
    warnings: '경고 ({count}개)', limit: '3.5 MB 이하의 JSON 파일을 사용하세요.', parse: '올바른 JSON을 입력한 후 검사하세요.',
    scope: '실행 시 ComfyUI에서 최종 검사를 수행합니다. 이 검사로 모델 파일, 커스텀 노드 실행이나 사용 가능한 메모리를 확인할 수는 없습니다.',
    truncated: '추가 진단은 생략했습니다. 표시된 문제를 수정한 후 다시 검사하세요.', environment: '먼저 ComfyUI 환경을 선택하세요.',
  },
});
registerMessages('comfyCanvas', { en: { workflowCheck: 'Check workflow' }, ko: { workflowCheck: '워크플로 검사' } });
