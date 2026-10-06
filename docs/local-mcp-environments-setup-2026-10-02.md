# Comfy 환경·Setup: AWIW 자체 API/MCP

2026-10-02. 기존 화면의 환경 등록·부분 수정·삭제·Setup 검사를 공통 owner로 정리하고 AWIW 자체 MCP에 연결했다. 기존 `state.json`과 환경별 busy 판정을 사용한다. 새 환경 저장소나 Comfy MCP 연결을 추가한 작업이 아니다.

## 제공 범위

MCP 서버 버전은 `0.18.0`이다. 기본 도구 67개 중 환경 상세 조회가 새로 추가됐다. `--allow-comfy-environments`를 켜면 환경 연결 확인·변경과 Setup 검사·등록 6개가 추가돼 73개다. Launcher 프리셋 권한만 켜면 71개, Runtime 권한만 켜면 70개이며 전체 16개 범위를 켜면 127개다. 각 권한은 독립적이다.

실행 중인 AWIW에 연결하는 기본 명령은 `node mcp/stdio.mjs --url http://127.0.0.1:4173`다. 환경 변경·명시적 검사를 허용할 클라이언트에만 `--allow-comfy-environments`를 추가한다. 이 옵션은 AWIW나 ComfyUI를 시작하지 않는다.

| AWIW MCP 도구 | 동작 | 권한 |
| --- | --- | --- |
| `awiw_environment_get` | 정확한 환경 ID의 저장 revision, 설정 존재 여부, 마지막 관측 연결 상태 | 기본 조회 |
| `awiw_environment_check` | 등록된 주소에만 `system_stats` 요청 후 연결 상태 갱신 | 환경 권한 |
| `awiw_environment_update` | 이름·정확한 로컬 loopback 포트의 부분 수정 | 환경 권한 |
| `awiw_environment_remove` | 환경 등록 하나 해제 | 환경 권한 |
| `awiw_environment_setup_system` | 기존 고정 OS 검사로 CPU·RAM·GPU·저장 장치 용량 요약 | 환경 권한 |
| `awiw_environment_setup_inspect` | 명시한 기존 로컬 설치·Python 파일 검사와 임시 검토 영수증 | 환경 권한 |
| `awiw_environment_setup_register` | 유효한 검토 영수증으로 로컬 설치 등록 또는 기존 환경 수정 | 환경 권한 |

기존 `awiw_environments_list`에서 정확한 ID를 찾는다. 상세 응답에는 주소 전체·호스트명·로컬 경로·인증 토큰·스크립트·원본 오류를 넣지 않는다. endpoint의 프로토콜·포트, `hasRoot`, `hasPython`, `hasToken`, 연결 상태와 제한된 설치/장치 요약만 제공한다. MCP는 backend 결과를 다시 검사한다.

연결 확인은 저장된 주소·인증값으로 네트워크에 접속하며, 토큰 없는 환경은 기존 WebSocket 관측기를 붙일 수 있다. HTTP 작업이 성공해도 `connection: disconnected`일 수 있으므로 `connection`과 `hasError`를 확인한다. 같은 저장 식별 정보에 대한 동시 확인은 하나의 요청으로 합친다. 환경 수정·삭제 전에 시작된 요청이나 이전 소켓의 늦은 이벤트는 현재 연결 상태와 로그를 덮어쓰지 못한다.

## HTTP와 입력

공통 접두사는 `/api/comfy/environment-management/mcp`다. 상세는 `GET /:environmentId`, 연결 확인·수정·삭제는 각각 `POST /:environmentId/check`, `/update`, `/remove`다. Setup은 `POST /system`, `/inspect`, `/register`다. 경로가 환경 ID를 지정하는 요청은 본문에 ID를 중복하지 않으며, 쿼리·알 수 없는 필드를 거부한다.

수정은 현재 상세의 `expectedRevision`과 `settings: {name?, port?}`를 받는다. 이름은 최대 120자이며 공백만 있는 값·제어 문자·잘못된 Unicode는 거부한다. 포트는 1~65535의 정수이며 정확한 `http` 로컬 loopback 루트 주소에만 적용된다. 생략한 필드와 기존 root/Python/토큰/비공개 설정은 보존한다. 연결 확인·삭제도 현재 `expectedRevision`을 요구한다.

revision은 환경의 저장된 전체 연결 식별 정보와 환경 목록 상태를 반영한다. 비공개 토큰·Python·주소를 바꿔도 오래된 revision은 409로 거부한다. 연결의 마지막 관측 상태는 저장 식별 revision과 별개다. 기존 UI/API가 변경해도 같은 owner와 저장 큐를 사용한다.

## Setup 검사와 등록

`setup_inspect`는 절대 로컬 `path`와 선택적 `python` 경로를 받는다. UNC·네트워크·장치 경로 및 제어 문자는 거부한다. 실제 canonical 경로도 같은 제한을 적용한다. 제한된 파일 읽기로 설치 형태·버전·Python 존재 여부·노드/설정/스크립트 개수와 알려진 issue code를 요약한다. Python을 실행하지 않으므로 파일 존재가 Python 버전·패키지·실행 가능성의 검증은 아니다. launch script의 설정도 가져오지 않는다.

검토 결과의 `reviewId`, `reviewDigest`, `catalogRevision`은 해당 프로세스에서 10분간 유효하다. 미완료 검토는 최대 24개이며 앱 재시작 후에는 다시 검사해야 한다. 등록은 검사 결과와 canonical 설치/Python 파일 식별 정보를 다시 확인하고, 동일 설치 경로의 중복 등록을 차단한다. 검사 요약·설치/Python 식별 정보·환경 목록 변경이나 저장 대기 중 영수증 만료도 변경을 거부한다. 설치 전체 소스의 내용 해시를 검증하는 계약은 아니다.

새 등록은 `mode: create`, `reviewId`, `reviewDigest`, `expectedCatalogRevision`, 호출자가 만든 소문자 UUID `requestId`, `name`, `port`를 받는다. 저장 후 그 `requestId`가 지속적인 `environmentId`가 된다. 수정은 `mode: update`와 같은 검토 정보, 기존 `environmentId`, `expectedRevision`, `name`, `port`를 받는다. 로컬 설치의 root/Python 변경은 이 검토 경로로만 제공한다.

Setup의 시스템 검사는 기존 고정 OS 명령이나 `nvidia-smi`를 실행할 수 있다. 호출자가 임의 명령·실행 파일·저장 장치 경로를 지정하지 못한다. 장치 정보가 없거나 VRAM 값이 확인돼도 실제 생성 적합성·가용 메모리 보장을 뜻하지 않는다.

이 도구는 검사·등록 기능이다. 설치 파일 다운로드, 의존성 설치, ComfyUI 시작·종료, 생성은 수행하지 않는다. 환경 삭제도 등록만 해제하며 설치·Python·모델·결과·워크플로 파일과 기존 기록은 지우지 않는다. 기존 브라우저의 원격 주소·토큰 설정 API는 유지하지만, 그 입력은 이번 MCP 계약에 포함하지 않았다.

## 저장·소유권·실패 복구

환경별 예약은 Console·관리 작업·소유 Runtime·Model Hub·영상 프로젝트 등 기존 busy owner와 공유한다. 변경이 진행 중이면 같은 환경의 실행/관리 작업을 동시에 시작하지 못하고, 사용 중인 환경은 수정·삭제하지 못한다. 신규 등록끼리도 검사 후 등록을 직렬 처리하여 같은 설치의 동시 중복 등록을 막는다.

환경·생성 작업·워크플로는 같은 상태 파일의 공통 저장 큐를 사용한다. 큐 실행 시점에 최신 상태를 복사하므로 대기하던 작업 저장이 이전 환경 목록을 다시 덮어쓰지 않는다. 연속된 대기 중 일반 저장은 최신 상태와 결과를 공유하지만 환경 변경 앞뒤 저장은 합치지 않는다. 진행 상태 100회 변경 검사에서 실행 중 저장 1회와 대기 저장 1회로 최신 정보를 유지했다. 후보 환경은 디스크 저장과 최종 guard가 성공한 뒤 메모리에 공개한다. 저장 중 식별 정보·busy·영수증이 바뀌면 직전 성공 체크포인트를 복원한다. 복원까지 실패하면 두 오류를 함께 보고하며 후보를 정상 결과로 공개하지 않는다.

클라이언트 대기가 취소되거나 응답을 잃어도 받아들인 저장은 마무리될 수 있다. 새 등록은 원래 `requestId`를 `environmentId`로 조회하고 목록을 확인한다. 404 하나만으로 진행 중인 저장이 실패했다고 판단하지 않는다. 확인 없이 생성 요청을 반복하거나 새 UUID로 등록하지 않는다. 같은 UUID가 이미 저장됐다면 409다. 수정·삭제 후에는 원래 ID와 목록을 다시 읽어 확인한다.

종료는 먼저 받아들인 생성 요청의 확인 저장을 기다리고, 연결을 중단한 뒤 환경 owner의 작업을 기다린다. 마지막으로 공통 상태 저장 큐와 원자적 저장소를 flush한다. 연결 확인이 느린 응답을 기다리는 동안 owner 종료가 네트워크 timeout에 묶이지 않는다.

## 모듈과 검증

- `backend/comfy-environment-operations.mjs`: 기존 UI/API와 자동화의 환경 admission·예약·부분 수정·등록·삭제.
- `backend/comfy-environment-mcp-actions.mjs`: 제한된 이름/포트 변경, 검토 영수증과 등록 작업.
- `backend/comfy-environment-mcp-projections.mjs`, `comfy-environment-mcp-http.mjs`: 입력·출력 요약과 HTTP 경계.
- `backend/comfy-state-commit.mjs`: 기존 환경/작업/워크플로 상태의 공유 저장 큐.
- `mcp/environment-tools.mjs`, `environment-projections.mjs`: 독립 권한과 MCP 계약·결과 재검사.

권한 검사는 기본·전체·16개 단독·16개 하나 제외·120개 두 범위 조합을 합친 154개 구성을 사용한다. 모든 지수적 조합을 검사한다는 뜻은 아니다. 기존 UI API의 부분 수정·등록도 새 owner를 사용한다.

최종 검증:

- 환경 owner·Setup·설치 검사·연결·저장·소유권·종료 및 모든 기존 MCP 관련 검사 **424개 중 423개 통과, Unix 전용 1개 skip, 실패 0개**. 두 공식 SDK 프로토콜은 실제 임시 backend owner를 통해 등록·부분 수정·해제, 비공개 필드 보존, 원래 UUID의 재시작 후 복구를 확인했다. 기록: `.development/legacy/tmp/comfy-environment-related-tests-final.log`.
- 최종 전체 회귀 검사 **4,194개 중 4,191개 통과, 실패 0개, skip 3개**. skip은 Unix venv symlink와 Windows 계정의 파일 symlink 제한 검사다. 첫 전체 실행에서 기능은 정상이고 기존 검사의 오류 문구 대소문자 기대만 달랐던 한 건을, 409와 owned runtime 안내를 함께 확인하도록 조정했다. 최종 기록: `.development/legacy/tmp/comfy-environment-all-tests-final2.log`. 이전 단계 Radio malformed stdout 임시 파일 잠금은 이번 두 전체 실행에서는 재현하지 않았으며, 해당 코드 수정이나 문제 해결을 선언한 것은 아니다.
- 실행 중 등록 환경 삭제 보호를 포함한 기존 관리 검사 **9개 통과**. 변경된 공통 안내 문구에도 HTTP 409와 owned runtime 안내가 유지됨을 검사한다. 기록: `.development/legacy/tmp/comfy-environment-management-regression.log`.
- 실제 AWIW 관리 서버를 정상 종료한 뒤 일반 사용자로 다시 실행했다. 공식 SDK legacy 및 `2026-07-28` 연결에서 `0.18.0`, 기본 67개·환경 권한 73개·전체 127개를 확인했다. 현재 등록 설치는 Comfy `0.37.0`, Python 후보 1개, Custom Nodes 7개로 인식했다. 없는 ID 404·오래된 revision의 확인/수정/삭제 409, path-free 검사/시스템 결과와 변경 없는 재조회를 확인했다. 실제 사용자 환경 저장·삭제와 ComfyUI 실행은 0회다. 기록: `.development/legacy/tmp/comfy-environment-mcp-live-check.json`.
- 적용 전후 설정 파일 6개와 DB 테이블 7개의 해시가 일치했고 설치 Core/노드 소스 상태도 유지됐다. ComfyUI는 정지 상태이며 브라우저·캔버스는 새로고침하지 않았다. 기록: `.development/legacy/tmp/environment-preservation-before.json`, `.development/legacy/tmp/environment-preservation-after.json`.
- 관련 JavaScript 16개 문법, 신규 파일 14개와 tracked diff 공백 검사는 통과했다. 실제 설치·GPU 생성은 이 단계의 검증 범위가 아니다.

## 남은 범위

원격 주소/인증값의 생성·편집, 임의 스크립트 설정 가져오기와 Python/의존성 실행 검증은 이 계약 밖이다. AWIW 노드 팩의 준비 상태·설치/업데이트 검토·적용은 다음 별도 단계다. Terminal/Console 및 사용자와 유보한 Composer/Assets 전용 MCP 범위도 전체 완료로 간주하지 않는다.

관련 기록: [고정 완료 범위와 남은 작업](mcp-coverage-checklist-2026-10-02.md), [이전 Launcher 프리셋 단계](local-mcp-launcher-presets-2026-10-02.md).
