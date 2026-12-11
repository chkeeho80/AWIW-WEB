import { registerMessages } from '../i18n.js';
registerMessages('comfyCanvas',{
 en:{collapseTools:'Collapse workflow tools',expandTools:'Expand workflow tools',fromImage:'From image metadata',fromTemplate:'From a template',nodeGuide:'Explore AWIW nodes',environmentExecutions:'This environment',lastCheck:'Last workflow check',checkValid:'No structural errors',checkInvalid:'Check required',checkCounts:'Nodes {nodes} · Errors {errors} · Warnings {warnings}',noCheck:'No workflow checked yet.',checkScope:'Files, node execution and memory are checked when ComfyUI runs.',installedVersion:'Installed version',bundledVersion:'Included with AWIW',reviewNodes:'Review AWIW nodes'},
 ko:{collapseTools:'워크플로 도구 접기',expandTools:'워크플로 도구 펼치기',fromImage:'이미지 생성 정보에서 만들기',fromTemplate:'템플릿에서 만들기',nodeGuide:'AWIW 노드 알아보기',environmentExecutions:'이 환경의 실행',lastCheck:'방금 검사한 워크플로',checkValid:'구조 오류 없음',checkInvalid:'확인 필요',checkCounts:'노드 {nodes} · 오류 {errors} · 경고 {warnings}',noCheck:'아직 검사한 워크플로가 없어요.',checkScope:'모델 파일·노드 실행·메모리는 ComfyUI 실행 시 최종 확인해요.',installedVersion:'설치된 버전',bundledVersion:'앱에 포함된 버전',reviewNodes:'전용 노드 검토'}
});
registerMessages('comfyCanvas', {
  en:{dockNew:'New workflow',dockFromImage:'From a picture',pictureUse:'Open its workflow',pictureHelp:'Opens the workflow stored in the picture. With none, a new one is drafted from its recorded prompt and settings.',pictureNoInfo:'This picture has no workflow or generation record.',dockGuide:'Node guide',dockMore:'Checks and runs',workflowTools:'Workflow tools',canvasTools:'Canvas and connection controls'},
  ko:{dockNew:'새 워크플로',dockFromImage:'그림에서 가져오기',pictureUse:'이 그림의 워크플로 열기',pictureHelp:'그림에 들어 있는 워크플로를 엽니다. 없으면 남아 있는 프롬프트와 설정으로 새로 짭니다.',pictureNoInfo:'이 그림에는 워크플로나 생성 기록이 없습니다.',dockGuide:'노드 안내',dockMore:'검사와 실행 기록',workflowTools:'워크플로 도구',canvasTools:'캔버스와 연결 관리'}
});
registerMessages('comfyCanvas', {
  en:{nodesUpdate:'AWIW nodes · update available'},ko:{nodesUpdate:'전용 노드 · 업데이트 있음'}
});
registerMessages('comfyCanvas', {
  en: {connectedShort:'Connected',templates:'Create workflow',nodes:'AWIW nodes',nodesReady:'AWIW nodes · ready',nodesInstall:'Install AWIW nodes',nodesStart:'AWIW nodes · start required'},
  ko: {connectedShort:'연결됨',templates:'워크플로 만들기',nodes:'전용 노드',nodesReady:'전용 노드 · 준비됨',nodesInstall:'전용 노드 설치',nodesStart:'전용 노드 · 실행 확인'}
});
registerMessages('comfyCanvas', {
  en: {cancelReload:'Cancel',reloading:'Reloading canvas…',reloaded:'Canvas reloaded.',reloadFailed:'Canvas reload could not be confirmed. Check ComfyUI and try again.',reloadUnconfirmed:'Reload did not finish. Existing canvas connected. Save your workflow and try again.'},
  ko: {cancelReload:'취소',reloading:'캔버스 새로고침 중…',reloaded:'캔버스를 새로고침했습니다.',reloadFailed:'캔버스 새로고침 완료를 확인하지 못했습니다. ComfyUI 상태를 확인한 후 다시 시도하세요.',reloadUnconfirmed:'새로고침이 완료되지 않았습니다. 기존 캔버스는 연결돼 있습니다. 워크플로를 저장하고 다시 시도하세요.'}
});
registerMessages('comfyCanvas', {
  en: {reloadConfirmNative:'ComfyUI may also ask whether to leave the page. Canceling that prompt keeps the current canvas open.'},
  ko: {reloadConfirmNative:'ComfyUI 자체에서도 페이지 이동 여부를 물을 수 있습니다. 그 확인을 취소하면 기존 캔버스가 유지됩니다.'}
});
registerMessages('comfyCanvas', {
  en: { offTitle:'ComfyUI is off', offBody:'Once it is on, the canvas opens right here. This page looks again every ten seconds.', offGo:'Switch it on in Launcher', offCheck:'Look now', title:'ComfyUI workspace', checking:'Checking ComfyUI…', offline:'ComfyUI is not running or cannot be reached. Start it in Launcher and check the execution log.', launcher:'Go to Launcher', check:'Check connection', reload:'Reload canvas', reloadConfirm:'Reload the ComfyUI canvas? Save your workflow in ComfyUI first. Unsaved changes may be lost.', fullscreen:'Full screen', pending:'Workflow from AWIW', send:'Save to Comfy workflows', export:'Download workflow JSON', dismiss:'Dismiss', saved:'Saved in ComfyUI as {path}. Open it from the ComfyUI workflow browser. Refresh that list if necessary.', unsupported:'This workspace supports local ComfyUI installations without an API token. Check the registered address in Launcher.', ready:'ComfyUI connected', retained:'The canvas stays open when you switch AWIW workspaces.', loading:'Loading the ComfyUI web interface…', stale:'Connection interrupted. The current canvas is kept open; check the Launcher log.', noEnvironment:'Register a ComfyUI installation in Launcher first.' },
  ko: { offTitle:'ComfyUI가 꺼져 있어요', offBody:'켜지면 바로 이 자리에 캔버스가 열려요. 10초마다 다시 살펴보고 있어요.', offGo:'런처에서 켜기', offCheck:'지금 살펴보기', title:'ComfyUI 작업 공간', checking:'ComfyUI 연결 확인 중…', offline:'ComfyUI가 실행 중이 아니거나 연결할 수 없습니다. 런처에서 실행하고 실행 로그를 확인하세요.', launcher:'런처로 이동', check:'연결 확인', reload:'캔버스 새로고침', reloadConfirm:'ComfyUI 캔버스를 새로고침할까요? 먼저 ComfyUI에서 워크플로를 저장하세요. 저장하지 않은 변경 내용이 사라질 수 있습니다.', fullscreen:'전체 화면', pending:'AWIW에서 가져온 워크플로', send:'Comfy 워크플로에 저장', export:'워크플로 JSON 다운로드', dismiss:'닫기', saved:'ComfyUI의 {path}에 저장했습니다. ComfyUI 워크플로 목록에서 여세요. 필요하면 목록을 새로고침하세요.', unsupported:'현재 작업 공간은 API 토큰을 사용하지 않는 로컬 ComfyUI를 지원합니다. 런처에서 등록 주소를 확인하세요.', ready:'ComfyUI 연결됨', retained:'AWIW의 다른 메뉴로 이동해도 캔버스를 유지합니다.', loading:'ComfyUI 웹 화면을 불러오는 중…', stale:'연결이 끊겼습니다. 현재 캔버스는 유지됩니다. 런처 로그를 확인하세요.', noEnvironment:'먼저 런처에서 ComfyUI 설치 폴더를 등록하세요.' }
});
