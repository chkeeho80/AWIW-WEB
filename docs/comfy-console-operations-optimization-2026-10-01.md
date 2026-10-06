# Comfy Console: 세션 삭제·복구와 공통 작업 정리

2026-10-01. Updates·Custom Nodes 관리와 별개인 실제 대화형 Console을 확인한 단계다. 기존 화면에는 세션 생성·명령 중단·종료만 있어 종료 기록을 목록에서 삭제할 수 없었다.

## 사용 동작

- 종료된 세션은 상단 **Remove session / 세션 삭제**로 목록에서 지운다. 실행 중인 세션은 먼저 종료해야 한다.
- 삭제한 기록이 있을 때만 기본 접힌 **Removed sessions / 삭제한 세션** 목록이 나타난다. **Restore / 복구**는 같은 세션의 출력과 명령 기록을 되돌리고 그 세션을 선택한다. 셸이나 이전 명령을 실행하지 않는다.
- 삭제 상태는 서버에 저장한다. 다른 화면에서 선택 중인 기록이 삭제됐으면 정상 세션 목록으로 돌아간다.
- 세션이 하나면 드롭다운 대신 제목을 보여준다. 여러 개면 선택할 수 있다.
- 세션을 바꾸거나 Console을 나갔다 돌아와도 해당 화면 controller의 세션별 미전송 입력을 유지한다. 페이지 전체 재시작 후 입력 복구까지 제공하는 저장 기능은 아니다.

기존 정상 세션은 새 세션 생성 시 전체 최대 20개로 관리하는 정책을 유지한다. 삭제 보관 기록은 이 한도에 포함하지 않으며 자동 폐기하지 않는다. 복구 과정에서 다른 기록을 밀어내지 않고, 다음 새 세션 생성 때 기존 한도 정책을 적용한다. 환경별 기록·삭제 목록은 해당 환경에만 표시한다.

## 공통 서비스와 저장

`createComfy(...).terminal`에 고정된 10개 공통 작업을 노출한다.

```js
await comfy.terminal.read(environmentId, { sessionId, after });
await comfy.terminal.createSession(environmentId, { title });
await comfy.terminal.sendCommand(environmentId, { sessionId, command });
await comfy.terminal.sendInput(environmentId, { sessionId, text, newline });
await comfy.terminal.interruptSession(environmentId, { sessionId });
await comfy.terminal.endSession(environmentId, { sessionId });
await comfy.terminal.saveCommand(environmentId, { name, command });
await comfy.terminal.removeCommand(environmentId, { id });
await comfy.terminal.removeSession(environmentId, { sessionId });
await comfy.terminal.restoreSession(environmentId, { sessionId });
```

HTTP 연결은 `backend/comfy-terminal-http.mjs`에 분리한다. 기존 GET·POST 경로와 동작은 유지하고 `delete-session`·`restore-session`을 추가했다. 직접 호출과 HTTP에서 같은 환경·세션·입력 검증과 종료 제한을 적용한다. 입력은 비동기 조회 전에 복사하고 응답도 독립된 복사본으로 반환한다. 향후 MCP가 이 작업들을 호출할 경계이며, 외부 MCP 서버나 새 공개 실행 권한을 추가한 변경은 아니다.

`terminal.json`은 기존 공통 `atomic-state-store.mjs`로 저장한다. 삭제·복구·저장 명령 변경과 신규 세션 접수의 저장이 실패하면 해당 변경만 되돌린다. 동시에 들어오는 다른 세션의 출력을 과거 전체 상태로 덮지 않는다. 종료는 새 호출을 차단하고 접수한 작업, 소유한 셸의 종료 이벤트, 마지막 저장을 기다리며 같은 종료 Promise를 반환한다.

## 재현한 경합과 조회 비용

- 세션 선택 중 이전 조회가 끝나지 않았으면 새 선택의 조회가 건너뛰어지고 이전 세션 버튼이 남았다. 선택 직후 이전 출력·실행 버튼을 해제하고 가장 최근 선택을 이어서 읽는다. 오래된 조회의 오류도 화면을 덮지 않는다.
- 종료 대기 중 `ready` 상태만 보고 새 명령을 허용했다. 소유 셸의 `stopping` 및 세션별 중단·종료 전환을 확인해 해당 입력을 거절한다. 중단 중 재시작과 종료가 겹쳐 종료 후 다시 살아나는 경로도 차단한다.
- 종료 요청의 입력 전송이 실패했는데 살아 있는 셸에 `stopping`이 남으면 재시도 버튼까지 비활성화됐다. 같은 소유 셸이 아직 실행·쓰기 가능한 경우만 종료 전 상태를 복구해 재시도하게 한다. 이미 종료되거나 입력이 파괴된 셸은 다시 쓰기 가능하게 표시하지 않는다.
- Windows PTY의 `started`와 첫 출력이 같은 IPC 처리 묶음에 도착하면 await 이후 구독 전 첫 프롬프트를 잃을 수 있었다. 구독 전 도착한 데이터와 빠른 종료 결과를 보존하고 도착 순서대로 전달한다. 기존 VT 파싱과 마지막 화면 저장은 유지한다.
- 실행·시작·중단 중 출력은 기존 650ms 간격과 증분 커서를 유지한다. 유휴·종료 상태는 최소 3초 간격으로 읽고 숨겨진 화면의 주기 조회는 건너뛴다. 다시 보일 때 조회한다. 유휴 상태의 예정 조회 횟수는 약 4.6분의 1이지만 실제 처리 시간 향상 벤치마크는 아니다.

## 검증

- 최종 전체 검사: **3,275개 중 3,273개 통과, 실패 0개, 건너뜀 2개**. Windows ConPTY 프로세스 종료 권한을 확인할 수 있는 일반 사용자 실행 환경에서 완료했다. 로그: `.development/legacy/tmp/comfy-console-all-tests-normal.log`(Git 제외).
- 기존 실제 Windows 셸 검사 14개는 작업 폴더·환경 유지, Unicode·공백 경로, 입력, 중단·자식 프로세스 종료와 원문 보존을 확인한다. 새 서비스 검사 14개는 직접·HTTP 동일 계약, 환경 접근 제한, 삭제·복구·재시작 보존, 상태 저장 실패 보상, 20개 정상 기록 정책, 입력/출력 복사, 종료 대기와 경합을 확인한다. 프런트엔드 17개와 Windows IPC 4개 검사도 포함됐다.
- 대기열이 비었음을 확인해 AWIW 서버를 정상 재시작하고 기존 **MyComfyUI** 프리셋·실행 옵션으로 복구했다. 기존 콘솔 세션 4개 각각과 저장 명령 전체의 SHA-256을 비교해 변화 없음을 확인했다.
- 별도 **AWIW console check · 2026-10-01** 세션 하나로 실제 브라우저에서 Python 버전 조회, 한국어·이모지 응답 입력, 긴 명령 중단과 종료를 실행했다. 입력 응답은 명령 기록에 들어가지 않았고 중단 후 같은 셸이 유지됐으며 재시작 횟수는 0이었다.
- 해당 테스트 세션만 화면에서 삭제·복구했다. 복구된 전체 세션 응답이 삭제 전 종료 응답과 같았고, 명령 재실행이나 새 셸은 없었다. 다시 삭제한 뒤 페이지 재접속에서 삭제 상태 유지와 서버 파일 저장을 확인했다. 마지막 상태는 기존 정상 기록 4개와 복구 가능한 테스트 기록 1개다.
- 1920×1080에서 삭제·복구 버튼과 하단 입력란이 화면 안에 있고 가로 넘침이 없음을 확인했다. 최종 코드의 새 브라우저 탭에서 Console → Launcher → Console 재진입도 정상이며 브라우저 오류는 0개였다. 증거: `.development/legacy/tmp/comfy-console-after-2026-10-01.png`, 복구된 원문 화면 `.development/legacy/tmp/comfy-console-restored-2026-10-01.png`.
- 마지막 확인에서 ComfyUI는 기존 프리셋으로 실행 중이고 생성 대기열은 비어 있었다. 사용자 기존 세션에는 명령·삭제를 실행하지 않았다. `git diff --check` 통과. 커밋·푸시는 하지 않았다.

## 변경 파일

서비스: `backend/comfy-terminal.mjs`, `backend/comfy-terminal-http.mjs`, `backend/comfy-windows-console.mjs`, `backend/comfy.mjs`.

화면: `src/comfy-terminal.js`, `src/comfy-terminal.css`, `src/locales/comfy-terminal.js`.

검사: `tests/comfy-terminal-operations.test.mjs`, `tests/comfy-terminal.test.mjs`, `tests/comfy-terminal-frontend.test.mjs`, `tests/comfy-windows-console.test.mjs`, `tests/comfy-operations.test.mjs`와 공통 저장·서버 수명 검사.
