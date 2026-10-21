# Comfy 업데이트·노드 관리 공통 작업과 실패 복구

2026-10-01. 기존 Comfy 기능을 먼저 정리하는 순서에 따라 Updates·Custom Nodes의 작업 경계, 오류 복구, 화면의 응답 순서와 반복 조회 비용을 확인했다.

## 공통 서비스와 HTTP 경계

`backend/comfy-management.mjs`는 환경 검증, 검토 계획, 작업 잠금, 저장, 실행·취소와 종료를 담당한다. 경로·HTTP 메서드·응답 상태 매핑은 `backend/comfy-management-http.mjs`로 분리했다. `createComfyService()`의 `management`에서 HTTP 라우팅 없이 같은 작업을 호출할 수 있다.

| 공통 작업 | 입력 | 기존 HTTP 경로 끝부분 |
| --- | --- | --- |
| `getInventory` | 환경 ID, 조회 옵션 | `management` GET |
| `getJobs` | 환경 ID, 조회 옵션 | `jobs` GET |
| `checkUpdates` | 환경 ID | `update-check` POST |
| `reviewAction` | 환경 ID, 종류·대상 | `review` POST |
| `applyAction` | 환경 ID, `planId` | `apply` POST |
| `stopOwnedRuntime` | 환경 ID | `stop` POST |
| `runDiagnostic` | 환경 ID, `helper` | `diagnostic` POST |
| `cancelJob` | 환경 ID, `jobId` | `cancel-job` POST |
| `getConsole` | 환경 ID | `console` GET |
| `consoleAction` | 환경 ID, 작업·세션 | `console` POST |
| `searchRegistry` | 환경 ID, `query` | `registry` POST |
| `getRegistryPackage` | 환경 ID, `packageId`·`version` | `registry/:id/versions[/version]` GET |

직접 호출에도 환경·입력 검증, 실행 중 환경 보호, 검토 만료·대상 변경·토큰의 일회성 검증, 작업 잠금과 종료 보호가 동일하게 적용된다. 첫 비동기 대기 전에 입력을 복사하고 반환값도 깊게 복사해 호출자가 검토 증거와 저장된 기록을 바꾸지 못하게 했다. 종료는 이미 접수한 호출과 소유 작업의 정리를 기다린다.

기존 경로·HTTP 응답 상태·기본 출력은 유지했다. `stopOwnedRuntime`은 기존 Management가 소유한 프로세스의 종료 경로다. 현재 Launcher 실행·종료 경로는 계속 Runtime 서비스가 담당한다. 외부 MCP 서버나 공개 도구를 추가한 단계는 아니다.

## 재현하고 수정한 실패 경로

1. 업데이트 실패 후 `restoring` 상태 저장이 실패하면 실제 Git·Python 복구도 건너뛰었다. 상태 저장 오류를 별도로 보관하고 소스와 Python 복구를 계속 수행한다. 실제 복구 충돌과 상태 저장 실패는 구분해 보고하며, 원래 오류 객체와 원인은 유지한다. HEAD·사용자 수정·경로 충돌 검사와 `reset --keep` 보호는 그대로다.
2. 첫 작업 기록 저장이 실패하면 실행하지 않은 작업과 환경 잠금이 남았다. 접수 실패 시 유령 기록·잠금을 정리하고 검토 토큰은 재시도에 사용할 수 있도록 유지한다. 진단 명령과 콘솔 실행도 같은 실패 처리를 적용하고 콘솔 세션을 복원한다.
3. 진단·콘솔 접수 저장 중 취소하면 명령 생성 전의 동기 오류가 완료 처리와 잠금 해제를 건너뛰었다. 동기 오류도 Promise 완료·정리 경로로 보내 취소 기록을 저장하고 잠금과 세션 상태를 정리한다. 콘솔을 끝낸 경우 `ended` 상태를 유지한다.
4. Updates 최초 설치 정보 조회가 실패하면 재시도 버튼이 사라졌다. 초기 실패 화면에도 Refresh를 유지한다.
5. 오래된 주기 조회가 최신 Refresh·Review·Apply·Cancel 결과를 덮었다. 사용자 작업의 응답 세대를 구분해 앞서 시작한 주기 조회와 그 조회에서 파생된 설치 정보 응답을 무시한다.
6. 작업 완료 직후 설치 정보 갱신이 한 번 실패하면 다음 조회에서는 완료 전환을 다시 감지하지 못했다. 갱신 필요 상태를 성공할 때까지 유지하고 다시 시도한다. 검토 창을 열어둔 동안은 목록 교체를 미룬다.

## 반복 조회 비용

화면의 `management`·`jobs` 조회에만 `?includeCompletedOutput=0`을 사용한다. 직접 호출에서는 `{ includeCompletedOutput: false }`다. 완료·실패·취소 작업의 `output` 필드만 생략하며 실행 중 출력, 나머지 상태, 기본 API 출력과 영구 기록은 유지한다.

현재 로컬 환경의 같은 관리 기록 3개·설치 노드 7개로 재시작 전후와 기본·작은 응답을 비교했다. 크기는 HTTP JSON 본문의 UTF-8 바이트 수다.

| 조회 | 기존 기본 응답 | 화면의 작은 응답 | 감소 |
| --- | ---: | ---: | ---: |
| 작업 상태 `jobs` | 67,238 B | 7,091 B | 89.5% |
| 설치 정보 `management` | 73,703 B | 13,556 B | 81.6% |

재시작 후 기본 응답 크기도 기존과 같았다. 출력 필드 제거 외에는 기본·작은 응답이 동일한지 실제 API에서 비교했다. 조회 시간은 단일 관측이라 속도 향상의 벤치마크로 제시하지 않는다. 설치 정보를 만드는 Git·파일 조회 비용까지 없앤 변경은 아니다.

## 검증과 실제 적용

- 복구 검사는 임시 Git 저장소와 Python 환경 파일로 Core·여러 노드·사용자 파일 충돌·상태 저장 실패를 확인했다. 원래 사용자 파일과 실패한 환경의 복구 증거를 유지했다.
- 서비스 경계 검사는 직접·HTTP 호출의 동일한 결과, 환경·잠금·검토 토큰·만료·중첩 입력/출력 변조·종료와 실제 파일 저장 실패를 확인했다.
- 화면 검사는 지연·실패 응답을 주입해 오래된 조회, 초기 실패 후 Refresh, 완료 후 갱신 재시도와 검토 창 유지 등을 확인했다.
- 최종 전체 검사: **3,245개 중 3,243개 통과, 실패 0개, 건너뜀 2개**. 제한된 실행 환경에서 Windows 터미널 검사가 종료되지 않아 해당 테스트 프로세스만 종료하고 일반 Windows 사용자 실행 환경에서 전체 검사를 다시 완료했다. 최종 로그: `.development/legacy/tmp/comfy-management-all-tests-normal.log`.
- AWIW 서버를 정상 재시작하고 기존 MyComfyUI 프리셋·실행 옵션으로 복구했다. 환경 등록 정보·저장 워크플로·프리셋의 해시, 관리 기록 3개 전체, 설치 노드 개수 7개를 비교해 유지됨을 확인했다. 생성 대기열은 전후 모두 비어 있었다.
- 실제 브라우저에서 연결 확인, Updates의 Refresh·설치 버전·실행 중 적용 안내, Custom Nodes 목록을 확인했고 브라우저 오류는 없었다. 화면 증거: `.development/legacy/tmp/comfy-management-after-2026-10-01.png`(Git 제외). 실제 사용자 환경에 업데이트·노드 설치·제거·의존성 설치나 GPU 생성을 실행한 검증은 아니다.
- `git diff --check` 통과. 이 단계에서 커밋·푸시는 하지 않았다.

## 변경 파일과 다음 순서

서비스·복구: `backend/comfy-management.mjs`, `backend/comfy-management-http.mjs`, `backend/comfy-manager-operations.mjs`, `backend/comfy.mjs`.

화면: `src/comfy-manager.js`. 관련 검사: `tests/comfy-management-operations.test.mjs`, `tests/comfy-management.test.mjs`, `tests/comfy-manager-operations.test.mjs`, `tests/comfy-manager-updates-ui.test.mjs`, `tests/comfy-operations.test.mjs`.

이 단계에서 빠뜨린 실제 대화형 Console은 [콘솔 정리 기록](comfy-console-operations-optimization-2026-10-01.md)에서 추가로 확인한다. 이후 Civitai 조회·다운로드·동기화·Studio의 공통 작업과 HTTP 경계, 중복 책임, 실패·재시도·복구 흐름을 순차적으로 살펴본다. 최근 Composer·Assets의 기능 방향 점검은 사용자와 정한 대로 이후에 진행한다.
