# Comfy 기능 비교와 런처 레이아웃 수정

확인일: 2026-09-24

> 이 문서는 기능 보완 **이전**의 비교 기록이다. 아래의 ‘현재 웹 상태’는 당시 상태를 뜻한다. 이후 구현과 실제 검증 결과는 [Comfy 기능 구현·검증 기록](comfy-functional-verification.md)을 참고한다. 특히 런처의 중심은 실행 버튼뿐 아니라 실행 중 출력과 사후 오류 기록이라는 사용자 요구를 반영했다.

## 확인 범위

AWIW-Desktop의 실제 QML 화면·서비스 코드와 AWIW-WEB의 화면·백엔드를 비교했다. 기존 문서의 작업 우선순위나 제약을 웹의 요구사항으로 가져오지는 않았다. 기능 비교는 코드 확인이며, 사용자의 실제 ComfyUI 실행·설치·업데이트 검증은 이번 작업에서 수행하지 않았다.

결론: 현재 웹에는 일부 관리 동작이 있지만, Comfy 주요 기능을 충분히 반영한 상태는 아니다. 특히 실제 캔버스, 실행 설정, 지속되는 콘솔 세션은 사용자 의도와 현재 구현 사이에 큰 차이가 있다.

## 확인한 기능 차이

| 영역 | Desktop에서 확인한 기능 | 현재 웹 상태 / 보완점 |
| --- | --- | --- |
| 런처 실행 설정 | 설치별 실행 프리셋 선택·생성·수정·이름 변경·삭제. 메모리, Manager, Attention, 출력·모델 경로, 추가 모델 경로 설정, 고급 인자 검증 | 화면에는 메모리와 Attention 선택만 있다. 백엔드도 고정된 8개 플래그만 허용한다. 저장되는 실행 프로필이 없다. |
| 설정 적용과 재시작 | 실행 중 변경 상태, 1회 재시작, 설정 적용 후 재시작 | 시작·중지 흐름만 있고 설정 변경을 반영하는 재시작 흐름이 없다. |
| 기존 설치 분석 | 웹에서 별도로 요구한 기존 Comfy 설치의 설정 활용이 필요 | 현재 웹 분석은 배치 파일을 텍스트로 보여주며 실행 옵션을 가져오지 않는다. extra_model_paths 설정도 파일 존재만 확인하고 실제 경로를 해석하지 않는다. **기존 설정을 가져왔다고 말할 수 없다.** |
| Workspace | 실제 Comfy 웹 화면을 내장하고 캔버스 노드 삽입, 노드 검색·즐겨찾기, 상태 확인 제공 | 웹은 노드를 카드와 입력칸으로 다시 표현한 자체 편집기다. 사용자가 요구한 실제 Comfy 캔버스가 아니다. |
| Updates | Core stable 버전 확인, 여러 노드 선택·검토, 업데이트 대상 의존성 조정과 복구 흐름 | 현재 브랜치의 개별 Git fast-forward만 제공한다. 의존성 파일이 바뀌는 업데이트는 거부한다. 전체 업데이트 확인·선택 흐름이 부족하다. |
| Custom Nodes 탐색·설치 | Registry 패키지 상세·버전 선택·검토·설치와 설치 정보 기록. 설치된 노드 검색·상태 필터 | Registry 검색 결과에서 Git 저장소 주소를 입력란에 채우는 수준이다. Registry 버전 설치가 없고 설치된 목록의 검색·필터·상세도 부족하다. |
| 비활성 노드 | custom_nodes/.disabled 하위와 이름.disabled 형태를 모두 조회 | 현재 웹 목록은 점으로 시작하는 항목을 제외하므로 .disabled 하위의 기존 노드를 놓친다. |
| 작업 결과 반영 | 작업 결과에서 설치 대상 확인·목록 반영 | 웹에서는 작업 상태만 주기적으로 갱신한다. 설치·비활성화·제거 후 목록이 수동 Inspect 전까지 이전 상태로 남을 수 있다. |
| Console | 유지되는 쉘에 명령 전달, 작업 디렉터리와 환경 상태 유지, 세션별 명령 이력·저장 명령 | 웹의 세션은 작업 기록을 묶는 단위다. 명령마다 별도 프로세스를 실행하고 stdin을 연결하지 않아 일반적인 지속형 콘솔 동작과 다르다. 명령 이력 탐색도 부족하다. |

Desktop에도 관리되는 설치·런타임 등 동작 조건이 있다. 위 표는 해당 기능이 모든 외부 설치에서 검증됐다는 뜻이 아니다. 웹에서는 사용자가 고른 기존 설치를 기준으로 다시 설계하고 실제 실행을 검증해야 한다.

## 이미 있는 기능과 의도적으로 바꾼 범위

- 웹에는 기존 설치 등록, Python 경로 확인, 일부 옵션으로 실행 계획 검토·시작·중지, 작업 로그, Git·로컬 폴더 노드 설치, enable/disable, 제거·복원, 별도 requirements 설치 기능이 있다. 화면·백엔드 구현이 있다는 것과 사용자 Comfy에서의 동작 검증은 구분한다.
- AWIW 전용 Comfy를 자동 설치하는 기존 흐름은 그대로 가져올 대상이 아니다. 합의대로 기존 설치 등록을 우선하고, 새 설치는 공식 설치 안내와 PC 정보에 따른 안내로 제공한다.

## 코드 근거

- 런처 프리셋: [ComfyLaunchOptionsEditor.qml](../../AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml), 165–169 및 256–355행.
- 실행 옵션: [comfy_launch_options.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_launch_options.py), 149–204행. 재시작 UI: [ComfyRuntimePage.qml](../../AWIW-Desktop/src/awiw_desktop/qml/ComfyRuntimePage.qml), 441–467행.
- 웹 실행 UI: [src/comfy.js](../src/comfy.js), runtimeControls. 플래그 제한과 명령 구성: [backend/comfy-management.mjs](../backend/comfy-management.mjs), 94–99행.
- 웹 설치 분석의 현재 한계: [backend/comfy-inspection.mjs](../backend/comfy-inspection.mjs), 98–103 및 126–137행.
- 실제 캔버스: [ComfyEmbeddedSurface.qml](../../AWIW-Desktop/src/awiw_desktop/qml/ComfyEmbeddedSurface.qml), 122–154행. 웹 자체 편집기: [src/comfy.js](../src/comfy.js), workspace 함수.
- 업데이트: [comfy_updates_check.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_updates_check.py), 334행 이후. [comfy_update_backend.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_update_backend.py), 1316행 이후. 웹 Git 업데이트 제한: [backend/comfy-management.mjs](../backend/comfy-management.mjs), 125–135행.
- Registry 버전 설치: [comfy_custom_node_install.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_custom_node_install.py), versions 1174행, review 1387행, apply 1734행, 설치 정보 기록 1895행. 웹 registry endpoint는 검색만 제공하며 선택 시 Git 주소를 채운다.
- 비활성 폴더: [comfy_custom_nodes.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_custom_nodes.py), 962–980행. 웹 targetInfo: [backend/comfy-management.mjs](../backend/comfy-management.mjs), 76행.
- 콘솔: [Desktop core/comfy_console.py](../../AWIW-Desktop/src/awiw_desktop/core/comfy_console.py), 359–374 및 532–598행. 웹 runCommand 및 consoleAction: [backend/comfy-management.mjs](../backend/comfy-management.mjs), 66–70 및 211–233행.

## 이번에 수정하고 확인한 레이아웃

- 환경 선택칸의 무제한 폭 확장을 없애고 상태·연결 확인·주소를 별도 정렬 영역으로 묶었다.
- 나란히 놓인 패널에 전역 세로 여백이 중복 적용되던 문제를 없앴다. 패널 간격은 그리드가 관리한다.
- 실행 옵션 두 선택칸의 폭을 균형 있게 제한하고 버튼과 높이를 맞췄다.
- 등록 목록과 정보 패널의 제목·버튼을 정리했다. 좁은 화면에서는 패널과 실행 옵션이 순서대로 줄바꿈된다.
- 실제 등록된 ComfyUI 화면에서 두 패널의 위·아래 좌표가 같고, 실행 옵션과 버튼 높이가 모두 42px임을 확인했다. 1440·900·640·390px에서 내용의 가로 넘침이 없음을 확인했다.
- 기존 프런트엔드·설치 안내 테스트 16개 통과. 새 설치·업데이트·실행 기능을 추가한 작업은 아니다.

다음 기능 구현은 기존 설치 설정 확인 → 실행 옵션·프로필 → 실제 Comfy 캔버스 → 업데이트·노드 관리·지속형 콘솔 순으로 연결해서 검증하는 것이 적절하다. Desktop 화면을 복제하는 대신 위 기능의 목적을 웹 환경에서 충족해야 한다.
