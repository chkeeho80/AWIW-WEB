# Launcher와 PC 리소스 공통 작업 경계

2026-10-01. Comfy 자체 API·공식 MCP 감사에서 남은 Launcher/runtime와 PC 리소스 읽기 경계를 정리했다. 기존 화면의 HTTP 경로를 유지하면서 향후 어댑터가 같은 작업을 직접 호출할 수 있게 했다. 외부 MCP 서버를 설치하거나 공개한 단계는 아니다.

## 파일 책임

| 파일 | 책임 |
| --- | --- |
| `backend/comfy-runtime.mjs` | 프리셋·실행 상태 저장, 환경별 잠금, AWIW 소유 프로세스, 준비 확인, 로그, 종료 대기 |
| `backend/comfy-runtime-operations.mjs` | Launcher 공통 호출 접수, 입력·환경·결과 복사, 취소·종료 상태 확인, 진행 호출 추적 |
| `backend/comfy-runtime-http.mjs` | 기존 Launcher HTTP 경로·메서드·query·응답 상태와 공통 작업 연결 |
| `backend/comfy-resource-operations.mjs` | 환경과 무관한 PC 리소스 읽기, 반환값 분리, 호출자별 대기 취소 |
| `backend/comfy-resources.mjs` | 기존 CPU·RAM·GPU 샘플러, 2초 캐시, 공유 GPU 조회, 실패 시 재조회 간격, 소유 조회 프로세스 종료 |
| `backend/comfy-http.mjs` | 리소스 GET 경로와 공통 읽기 연결 |
| `backend/comfy.mjs` | 서비스 조립, 공개 경계, 부모 종료 상태 전달 |

다른 화면이나 도구가 리소스를 읽어도 샘플러·타이머·설정 저장소를 추가로 만들지 않는다. 화면 레이아웃과 생성 기능은 이번 변경 대상이 아니다.

## 내부 호출 계약

`createApp()`의 `app.comfy` 또는 `createComfyService()`의 반환 서비스에 `runtime`, `resources`를 제공한다. HTTP 어댑터도 아래 함수를 호출한다.

| 경계 | 작업 |
| --- | --- |
| `runtime` | `readRuntime`, `readRuntimeLogs`, `openRuntimeLog` |
| `runtime` | `readLaunchOptions`, `previewLaunchOptions`, `updateLaunchPreset` |
| `runtime` | `startRuntime`, `restartRuntime`, `stopRuntime` |
| `runtime` | `importLaunchScript`, `createModelPathConfig` |
| `resources` | `readResources` |

```js
const runtime = await app.comfy.runtime.readRuntime({ environmentId });
const logs = await app.comfy.runtime.readRuntimeLogs({ environmentId, runId });
const options = await app.comfy.runtime.readLaunchOptions({ environmentId });
const resources = await app.comfy.resources.readResources({}, { signal });
```

모든 메서드는 Promise를 반환한다. 공개 작업 목록은 frozen 객체이며 일반 입력·반환값은 복사한다. Launcher는 등록된 `environmentId`를 요구하고, 로그 `runId`는 해당 환경에 속해야 한다. HTTP에서는 URL의 환경이 body보다 우선한다. 기존 GET/POST 로그 조회, body/query의 runId 우선순위, 시작·재시작의 202 응답을 유지한다.

`readResources()`는 빈 입력을 받는다. Comfy가 꺼져 있거나 등록된 환경이 없어도 현재 PC를 조회한다. 메모리 사용량·부하 등은 기존 리소스 응답 모양을 유지하며 다른 호출자가 반환값을 바꿔도 공유 캐시는 바뀌지 않는다.

`openRuntimeLog({environmentId,runId})`는 `{handle,mime,downloadName}`을 반환한다. 이는 JSON 결과가 아닌 파일 자원 전달이며 소비자가 `finally`에서 handle을 닫아야 한다. 향후 MCP는 파일 핸들을 그대로 직렬화하지 않고 별도 출력 참조로 연결해야 한다.

## 접수·취소·종료

Launcher는 접수 전에 취소된 AbortSignal을 499로 거절한다. 이미 접수한 시작·저장 등은 호출자가 연결을 끊어도 완료하고, 종료 시 그 호출들을 기다린다. 읽기 접근으로 파일 변경·프로세스 실행을 우회하지 않는다. 시작·재시작·설정 변경은 기존 환경 잠금과 실행 조건을 공통으로 적용하며, AWIW가 시작하지 않은 프로세스를 종료·재시작하지 않는다.

리소스는 읽기만 하므로 호출자가 대기를 중단할 수 있다. 그 취소가 다른 호출자가 공유 중인 GPU 조회를 죽이지 않는다. 공유 조회 프로세스의 종료 책임은 원래 모니터 소유자에 남는다. 늦은 조회 실패를 처리하고 abort listener도 해제한다.

부모 Comfy 서비스의 stop/close가 시작되면 새 Launcher·리소스 호출을 503으로 거절한다. Runtime 소유자의 종료 차례가 늦어져도 새 시작 요청을 받지 않는다. 이미 접수한 작업과 소유 프로세스를 정리한 뒤 상태 저장을 마친다.

## 프리셋 저장 오류 수정

기존 저장은 먼저 메모리의 프리셋을 수정한 뒤 디스크에 기록했다. 디스크 저장이 실패해도 실패한 값이 읽기에 나타나거나 이후 다른 환경의 저장에 섞일 수 있었다.

이제 후보 설정을 복사해 검증하고, 상태 저장에 성공한 뒤에만 공개한다. Runtime 상태 checkpoint와 프리셋 저장은 하나의 소유 저장 대기열로 순서화한다. 환경별 동작 잠금은 유지하며 로그 파일 append는 이 대기열과 별도로 처리한다. 저장 성공 후 모델 경로 검사에서 오류가 나면 이미 완료한 저장까지 되돌리지는 않는다.

옵션 읽기도 첫 비동기 파일 검사 전에 프리셋 목록·선택 ID·설정을 같은 시점에 복사한다. 동시에 프리셋이 삭제되거나 저장되어도 한 응답 안에 이전 설정과 새 목록이 섞이지 않는다.

## 검증

별도 임시 폴더와 가짜 프로세스·GPU 조회로 직접/HTTP 호출 일치, 입력·반환값 분리, 로그 환경 범위, 파일 핸들 소유권, 잠금, 저장 실패와 환경 간 동시 저장, 늦은 취소, 부모 종료 접수 차단을 검사했다. 기존 Launcher 화면·실제 프로세스 fixture 검사도 함께 수행한다.

최종 전체 회귀 검사: **3,540개 통과, 실패 0개, 2개 제외**, 약 101초. 제외는 이 호스트에서 만들 수 없는 파일 symlink 검사와 Windows에 해당하지 않는 Unix venv interpreter symlink 검사다. `.development/legacy/tmp/launcher-resources-final-all-tests.log`에 결과를 보관했다(Git 제외). 처음 전체 실행에서는 기존 Video 취소 fixture 한 건에서 HTTP 연결 오류가 발생했다. 해당 파일의 독립 실행 21개와 병렬 수를 낮춘 전체 재검사는 모두 통과했다. 오류 원인을 이번 Launcher 변경으로 확정하거나 테스트를 제외하지 않았다.

새 Runtime 계약 검사는 최종 12개 모두 통과했다. 기존 화면·리소스·Comfy 공통 서비스·수명주기 검사도 통과했고, `git diff --check`를 확인했다.

생성 대기열이 비어 있는 상태에서 운영 AWIW를 정상 종료하고 일반 사용자 권한으로 다시 실행했다. AWIW 소유 Comfy도 동일한 MyComfyUI 프리셋·설정으로 재시작해 Ready를 확인했다. 이전 로그의 전체 기존 바이트 구간을 SHA-256으로 비교했고, 이전 세션의 GET/POST 로그 조회 결과도 동일했다. 리소스 API는 GPU 1개를 정상 조회했고 잘못된 쓰기 요청은 405였다. 생성·모델 다운로드·사용자 프리셋 변경은 수행하지 않았다.

적용 전후 DB 내용 비교에서 모델 폴더 23개·모델 기록 664개·동기화 기록 586개·Civitai Updates 146개·관련 미디어 72개와 동기화 설정·완료 결과를 보존했다. sync 실패·대기 항목은 모두 0개였다. 현재 프로세스 PID와 신규 실행 이력은 재시작으로 바뀌며, 이것을 기존 기록 손실로 비교하지 않는다. 증거는 `.development/legacy/tmp/launcher-resources-{before,after}.json`, `.development/legacy/tmp/launcher-resources-live-{before,after}.json`에 있다.

별도 검증용 브라우저 탭에서 적용 후 Launcher의 Connected·Ready·MyComfyUI 선택과 실시간 리소스 표시를 확인했다. 브라우저 console error는 없었고 검증 탭은 닫았다. 사용자의 기존 탭은 새로고침하지 않았다.

## 다음 범위

워크플로 사전 검사와 제한된 노드/입력 정보 조회를 정리한다. 검사만 요청했을 때 큐 제출·파일 업로드를 수행하지 않는 경계를 먼저 마련하고, 그 다음 외부 API/MCP 도구 계약을 연결한다. 최근 Composer·Assets의 기능 방향 검토는 기존 우선순위대로 이후에 진행한다.
