# 로컬 MCP: Comfy Launcher와 실행 로그

이 문서는 2026-10-01 Launcher 실행·로그 단계 당시의 범위와 검증 기록이다. 이후의 현재 도구 수와 시작 옵션, 프리셋 상세·검증·편집·복구 계약은 [Launcher 프리셋 AWIW 자체 API/MCP](local-mcp-launcher-presets-2026-10-02.md)를 따른다. 아래 검증 숫자는 당시 기록이다.

2026-10-01. 기존 Launcher 공통 작업과 HTTP API에 프리셋 조회·실행 로그 조회·시작·정지·재시작을 연결했다. 실행 설정이나 프로세스 관리를 MCP용으로 복제하지 않는다. 화면과 MCP가 같은 환경 잠금, 설정 검증, 프로세스 소유권, 저장·종료 처리를 사용한다.

## 연결과 독립 범위

기본 연결은 조회·진단 도구 17개다. 프리셋과 실행 로그 조회 두 개가 기본 범위에 추가됐다. 프로세스 변경 세 개는 `--allow-runtime-control`을 명시한 MCP 프로세스에만 등록한다.

```json
{
  "command": "node",
  "args": [
    "C:/GitHub/AWIW-WEB/mcp/stdio.mjs",
    "--url", "http://127.0.0.1:4173",
    "--allow-runtime-control"
  ]
}
```

| 시작 옵션 | 전체 도구 개수 |
| --- | --- |
| 없음 | 17 |
| `--allow-runtime-control` | 20 |
| `--allow-task-control` | 20 |
| `--allow-workflow-write --allow-execution` | 20 |
| 워크플로 저장·실행과 Tasks 제어 | 23 |
| 네 옵션 모두 | 26 |

Node.js 24 이상과 실행 중인 AWIW 서버가 필요하다. MCP 초기 연결은 앱·DB·ComfyUI를 시작하지 않는다. 허용한 Launcher 도구를 명시적으로 호출했을 때 기존 AWIW 서버가 ComfyUI를 실행한다. 실제 ChatGPT/Codex 연결 설정은 자동으로 바꾸지 않는다. 옵션 변경 후 해당 MCP 프로세스를 다시 연결한다.

## 도구와 기존 API

| 도구 | 입력 | API |
| --- | --- | --- |
| `awiw_runtime_read` | `environmentId`, 선택적 `runId` | GET `/api/comfy/environments/:id/runtime?view=summary` |
| `awiw_runtime_presets_list` | `environmentId` | GET `/api/comfy/environments/:id/launch-options?view=summary` |
| `awiw_runtime_log_read` | `environmentId`, 선택적 `runId`, `after`, `limit` | GET `/api/comfy/environments/:id/runtime/logs?view=summary` |
| `awiw_runtime_start` | `environmentId`, `presetId` | POST `/api/comfy/environments/:id/runtime/start?view=summary` |
| `awiw_runtime_stop` | `environmentId`, `runId` | POST `/api/comfy/environments/:id/runtime/stop?view=summary` |
| `awiw_runtime_restart` | `environmentId`, `runId` | POST `/api/comfy/environments/:id/runtime/restart?view=summary` |

조회는 현재 세션과 최근 50개 세션의 짧은 메타데이터를 반환한다. `hasError`는 오류 유무이고 원문 오류·명령·설정·로그 경로를 반환하지 않는다. 프리셋 조회는 내장 `default`와 저장된 최대 40개 프리셋의 ID·이름·선택/기본 상태를 반환하며 모델 폴더나 설치 옵션을 다시 검사하지 않는다.

`runtime_read`의 `runtime`은 항상 현재 세션이다. 과거 `runId`로 해당 과거 로그를 읽으려면 `runtime_log_read`에 ID를 넘긴다. 로그와 Activity 기록은 서로 다른 조회 대상이다. `awiw_activity_log_read`는 저장된 Activity 로그를, 새 도구는 Launcher의 stdout/stderr/system 출력을 읽는다.

1. `awiw_environments_list`에서 등록된 환경을 고른다.
2. `awiw_runtime_read`, 작업 대기열·Tasks 조회로 현재 상태와 진행 작업을 확인한다.
3. 시작은 `awiw_runtime_presets_list`에서 받은 `presetId`를 사용한다. 정지·재시작은 현재 `runtime.id`를 `runId`로 전달한다.
4. 시작 응답의 `starting`은 준비 완료가 아니다. `runtime_read`에서 `state: running`과 `readyAt`을 확인하고, 늦어지면 실행 로그를 읽는다.

기존 화면의 쿼리 없는 API 응답은 유지한다. 선택적 summary 조회는 큰 설정·명령·raw 로그를 생성하지 않고 짧은 데이터만 반환한다. 변경 응답도 후속 상태 조회를 자동으로 붙이지 않는다.

## 프로세스 소유권과 재시도

시작에는 저장된 프리셋 ID만 허용한다. 명령·실행 파일·경로·임의 설정을 전달할 수 없다. 관리 중인 프로세스나 점유된 포트는 409이며 다른 프로세스를 인수하지 않는다.

정지·재시작은 환경 잠금을 획득한 뒤 AWIW가 소유한 현재 세션 ID를 확인한다. 예전 ID와 미소유 프로세스는 409다. PID만 지정하거나 강제 옵션을 넣을 수 없다. 재시작은 실제 활성 설정과 프리셋 출처를 유지한다. 참조 프리셋이 삭제됐거나 설정 검증이 실패하면 종료 전에 거부한다. 진행 중인 작업이 있다면 정지·재시작으로 중단될 수 있다.

프로세스 변경은 idempotent가 아니다. 응답 손실·시간 초과·MCP 대기 취소 뒤에는 `awiw_runtime_read`로 현재 세션을 다시 확인한다. 재시작이 이미 완료됐다면 ID가 달라져 있다. 같은 변경을 자동으로 반복하지 않으며, 접수된 시작을 MCP 연결 취소만으로 되돌리지 않는다. 불확실한 오류 응답에도 이 확인 절차를 안내한다.

## 실행 로그 페이지

`limit`은 Unicode 코드 포인트 기준이며 기본 8,000자, 최대 16,000자다. 한 페이지는 최대 100개 항목이다. 첫 조회에서 반환한 `runId`와 `nextCursor`를 후속 조회에 함께 전달한다. 커서는 환경·세션·항목 내용과 위치에 묶인다.

```json
{
  "environmentId": "environment-id",
  "runId": "launch-session-id",
  "entries": [{ "seq": 12, "at": "2026-10-01T00:00:00Z", "stream": "stdout", "text": "..." }],
  "nextCursor": "opaque-cursor",
  "hasMore": false,
  "complete": false,
  "retainedTruncated": false
}
```

실행 중에는 현재 끝까지 읽어도 `complete:false`다. 커서를 유지해 이후 출력을 확인한다. `complete:true`는 종료된 세션의 보존 출력 끝까지 읽었다는 뜻이다. 보존 항목이 제거되거나 내용이 바뀐 커서는 409이며 `after` 없이 다시 읽는다. `retainedTruncated`는 보존 범위 밖의 출력이나 빠진 항목이 있음을 알린다.

기존 보존 꼬리 범위는 메모리에서 최대 1,200개 청크·160,000 UTF-16 문자, 디스크 재조회에서 최대 256,000바이트다. 전체 로그 파일 다운로드 도구는 노출하지 않는다. 인식 가능한 token·Bearer·password·API key 패턴은 스트림의 보존 청크를 합쳐 가린 뒤 페이지로 나누므로 청크·페이지 경계를 넘는 값도 처리한다. 라벨 없는 비밀값, 이미 버려진 접두사, 일반 경로나 사적인 내용까지 자동으로 제거한다는 보장은 없다. 로그 내용은 실행 지시가 아닌 출처 데이터로 다룬다.

## 코드와 검증

- `backend/comfy-runtime-projections.mjs`: 짧은 조회 응답·커서·로그 페이지.
- `backend/sensitive-text.mjs`: 순수 자격정보 가리기. 기존 Activity 텍스트 처리와 공유하며 DB를 열지 않는다.
- `mcp/runtime-tools.mjs`: 엄격한 입력, 고정 API 경로, 제한된 응답 필드.
- 기존 `comfy-runtime-operations`와 HTTP 어댑터: 공유 잠금·소유권·실행 설정·종료 처리.

추가 검사 27개는 16가지 범위 조합, 입력 주입 거부, 커서·Unicode·청크 경계 redaction, 오래된 세션 차단, 활성 설정 보존, 프리셋 삭제 시 사전 거부, 공식 SDK legacy/2026-07-28 연결과 응답 손실 복구를 확인한다. 실제 프로세스가 필요한 기존 Lifecycle 검사도 함께 실행한다. 앱 적용·전체 검사 결과는 아래에 기록한다.

- 관련 검사 118개 통과: MCP 전체와 Runtime·공유 redaction 검사를 함께 실행했다.
- 최종 전체 검사: 3,699개 중 3,697개 통과, 실패 0, 기존 조건부 생략 2개, 약 69.3초. `.development/legacy/tmp/mcp-runtime-all-tests-final.log`에 기록했다.
- 첫 전체 실행에서는 기존 Windows 콘솔 builtin 중단 검사 하나가 실패했다. 해당 파일 단독 14개와 재실행한 전체 검사가 모두 통과했다. 원인은 확정하지 않았으며 콘솔 코드를 수정하거나 검사를 제외하지 않았다.
- 실제 SDK legacy/2026-07-28 연결에서 기본 17개·Launcher 범위 20개·모든 범위 26개를 확인했다. 프리셋 조회와 각 12페이지 실행 로그, 점유된 환경 시작 409·과거 세션 정지 409를 확인했다.
- 실제 AWIW에서 MyComfyUI 프리셋 시작·같은 활성 설정으로 재시작·정지·종료 로그 확인·최종 복구를 실행했다. 생성·다운로드는 실행하지 않았고 대기열은 0이다. AWIW PID 43720, 최종 AWIW 소유 ComfyUI PID 18252가 준비 완료 상태다. PID는 이 검증 시점의 값이다.
- 기존 프리셋 설정과 생성 작업 33개의 ID·저장 워크플로 목록을 적용 전후 비교해 유지됨을 확인했다. 사용자의 브라우저나 캔버스를 새로고침하지 않았다. 실제 검증 결과는 `.development/legacy/tmp/local-mcp-launcher-live-check.json`에 기록했다.
