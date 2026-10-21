# Comfy 공통 서비스 경계와 Launcher 로그 정리

2026-10-01. 최근 Composer·Assets는 사용 방향을 다시 확인한 뒤 다듬고, 먼저 기존 Comfy 기능과 그 다음 Civitai를 정리한다는 우선순위를 적용했다.

## 변경한 책임

기존 `backend/comfy.mjs`에는 환경 등록·로컬 설치 검사·워크플로 저장·네트워크 전송·HTTP 라우팅·실행 상태 관찰이 같이 들어 있었다. 서비스가 공개한 기능도 대부분 `handle({method,path,...})`를 호출해야 쓸 수 있었다.

| 파일 | 책임 |
| --- | --- |
| `backend/comfy-transport.mjs` | URL 검증, 인증 헤더, 업로드·응답 크기 제한, 타임아웃, 요청 중단 |
| `backend/comfy-catalog.mjs` | 환경 등록·수정·제거·설치 검사, 저장 워크플로·Workspace 전달 |
| `backend/comfy-http.mjs` | 기존 HTTP 주소·메서드·query와 공통 서비스 호출·응답 상태 코드 연결 |
| `backend/comfy.mjs` | 서비스 조립·실행 상태·작업 소유권·관찰·출력 캐시·종료 순서 |
| `src/comfy-launcher-log-format.js` | Unicode·ANSI 정리, 메시지 분류, stdout/stderr별 조각 복원 |
| `src/comfy-launcher.js` | Launcher 설정·화면 수명·사용자 동작·로그 조회 순서 |

작업 전 `comfy.mjs` 54,386바이트에서 44,816바이트로, Launcher 31,917바이트에서 27,861바이트로 책임을 나눴다. 전체 코드량이나 실행 시간을 그만큼 줄였다는 의미가 아니다. 기능별 파일 경계와 실제 비동기 오류 수정이 이번 단계의 효과다.

## 내부 호출 계약

`createComfyService()`의 반환 서비스에 다음 경계를 추가했다. HTTP는 이 메서드를 그대로 사용한다.

- `environments`: `list`, `get`, `save`, `remove`, `inspectSystem`, `inspectInstallation`, `registerLocal`.
- `workflows`: `list`, `save`, `remove`, `sendToWorkspace`.
- `execution`: `check`, `schema`, `inventory`, `queue`, `history`, `submit`, `cancel`, `events`, `output`, `prepareLoraTransfer`.

`save`·`registerLocal`은 `{created,item}`을 반환하고 HTTP 어댑터가 200/201을 선택한다. `submit`은 기존 Comfy 확인 응답(`prompt_id`, `number`)을 반환하고 HTTP가 202로 전달한다. `output`은 검증한 파일의 읽기 핸들과 MIME을 반환한다. 호출자가 사용 후 핸들을 닫아야 한다.

읽기 결과와 비동기 작업 입력은 스냅샷으로 분리했다. 다른 호출자가 반환값이나 제출 직후 입력을 바꿔도 저장된 환경·워크플로·작업이 바뀌지 않는다. 토큰·client ID는 공개 환경에 포함하지 않고, 토큰을 생략한 수정은 기존 토큰을 보존한다. 실행 중 환경 수정·제거 제한과 작업 취소 소유권 검사는 HTTP와 내부 호출에 동일하게 적용된다.

일반 `execution.submit`은 기존처럼 workflow/name만 실행에 전달한다. 호출자가 Composer origin·설정을 넣어 내부 생성 경로를 위조할 수 없다. Composer 서비스는 기존 전용 내부 제출 경로를 사용한다.

이 경계는 향후 API/MCP 어댑터의 재사용 기반이다. 이번 작업은 외부 MCP 서버·도구 공개나 Launcher·Updates·Model Hub 전체의 MCP 변환까지 완료한 것이 아니다.

## Launcher에서 수정한 오류

로그 이력을 바꾸는 동안 이전 polling 요청이 진행 중이면, 새 조회가 버려지고 이전 로그가 새 선택 아래에 표시됐다. 임시 API와 지연 응답으로 재현한 뒤 수정했다.

하나의 조회 작업이 최신 선택을 이어서 읽으며, 이전 이력의 늦은 응답·오류는 적용하지 않는다. 시작·종료 응답도 이전 polling이 덮어쓰지 못하게 한다. 다른 작업이 진행 중인 상태에서 이력을 바꿔도 조회가 빠지지 않고, 초기 로딩 실패 후 Refresh가 진행 중 조회에 합쳐져도 설정 로딩을 재시도한다. 환경이나 화면을 떠난 뒤 응답이 도착해도 새 화면에 적용하지 않는다.

로그 파서는 동작을 바꾸지 않고 분리했다. 기존 네 가지 export는 Launcher에서 재수출해 호출부 호환을 유지한다.

## 검증

- 기존 API와 직접 서비스 호출을 함께 검사했다. 등록·토큰 보호·실행 중 변경 제한·저장 복원·입력/반환값 보존·작업 소유권·완료 관찰·정확한 결과 파일·Workspace 전달을 확인했다.
- 전송 계층은 로컬 가짜 HTTP 서버로 인증 헤더·redirect 거부·JSON 오류·전송 크기·multipart 제한·timeout·종료 시 취소를 검사했다.
- Launcher는 선택 변경·늦은 오류·다른 작업 중 이력 변경·초기 실패 복구·시작·종료·remount·늦은 시작 응답을 지연 회귀 검사로 확인했다.
- Comfy 대상 검사: **147개 통과, 실패 0개**. `.development/legacy/tmp/comfy-operations-final-targeted-tests.log`(Git 제외).

전체 회귀 검사: **3,140개 통과, 실패 0개, 2개 제외**(Windows에서 실행하지 않는 Unix venv symlink 검사와 이 호스트에서 생성할 수 없는 파일 symlink 검사). 최종 전체 로그는 `.development/legacy/tmp/comfy-operations-final-all-tests.log`에 남겼다. 초기 제한된 프로세스 권한의 전체 실행은 Windows 프로세스 종료 검사를 완료하지 못해 중단하고, 일반 사용자 실행 환경에서 전체 검사를 완료했다. 마지막 Launcher 수정 후 대상 검사 147개도 다시 통과했다.

운영 AWIW 서버를 정상 종료 후 일반 사용자 권한으로 다시 실행해 적용했다. 환경 1개·작업 기록 31개를 보존했고, `state.json`·`runtime.json`·`management.json`·`terminal.json` 네 파일의 바이트 수와 SHA-256이 적용 전후 동일했다. 환경 목록·저장 워크플로·runtime·launch-options 네 API 응답도 JSON digest가 동일했다. 증거는 `.development/legacy/tmp/comfy-operations-proof/{before,after}.json`, 비교 스크립트는 `.development/legacy/tmp/comfy-operations-proof.mjs`에 있다(Git 제외).

실제 브라우저에서 MyComfyUI 설정을 확인하고 로그 이력을 두 번 빠르게 바꿨다. 최종 선택한 9월 30일 11:21:42 이력, 표시 로그의 시작 시간, 전체 로그 다운로드의 run ID가 일치했으며 화면 오류와 console error는 없었다. 임시 검증 탭은 닫고 기존 사용자 탭은 유지했다. ComfyUI 시작·GPU 생성·모델 설치 없이 검증했다. `git diff --check`도 통과했다.

## 다음 작업

외부 Upscale 경로 제거는 별도로 진행한다. 현재 V3 스키마·UI·실행 코드·Workspace 사전 검사에 연결되어 있고, 기존 `widgets_values` 21개 중 외부 필드 7개를 빼면 위치가 달라진다. 저장된 워크플로의 배율·타일·시드를 보존하는 JS/Python 변환과 사전 검사·계약·번들 검증을 함께 처리해야 한다. 이번 단계에서 노드 번들이나 설치본은 수정하지 않았다.

이후 Comfy의 나머지 기능 점검과 Civitai를 진행하고, 최근 Composer·Assets는 기능 방향 확인 후 다듬는다. 기존 대용량 Gallery 데이터의 일괄 이관은 별도 범위로 유지한다.
