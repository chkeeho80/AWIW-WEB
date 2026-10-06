# 로컬 MCP: 기존 Tasks 제어 연결

이 문서는 Tasks 단계 당시 범위와 검증 기록이다. 이후 Launcher·Settings·Model Hub·Civitai·Curate·Studio·Updates AWIW MCP 도구가 추가돼 현재 버전 `0.14.0`, 기본 57개, 열두 독립 범위를 모두 허용하면 103개다. 최신 옵션은 [Updates·폴더 자동 동기화 AWIW MCP 도구](local-mcp-updates-source-sync-2026-10-02.md)를 따른다.

2026-10-01. 기존 Tasks 화면·공통 작업·HTTP API에 MCP 어댑터를 연결했다. 일시정지·재개·취소·재시도와 완료 기록 숨기기를 새로 구현하거나 다른 저장소로 옮긴 작업이 아니다. 시작 옵션 `--allow-task-control`을 추가한 MCP 프로세스만 세 변경 도구를 등록한다.

## 연결과 범위

기본 연결은 조회·진단 도구 15개다. 기존 워크플로 저장과 실행 범위는 각각 독립적이며, Tasks 제어를 허용해도 워크플로 제출이나 저장 도구가 자동으로 생기지 않는다.

```json
{
  "command": "node",
  "args": [
    "C:/GitHub/AWIW-WEB/mcp/stdio.mjs",
    "--url", "http://127.0.0.1:4173",
    "--allow-task-control"
  ]
}
```

| 시작 옵션 | 전체 도구 개수 |
| --- | --- |
| 없음 | 15 |
| `--allow-task-control` | 18 |
| `--allow-workflow-write --allow-execution` | 18 |
| 위 세 옵션 모두 | 21 |

Tasks 제어 범위는 등록된 기존 작업을 다시 시작하거나 취소할 수 있는 권한이다. 재개·재시도는 작업 소유자에 따라 다운로드·동기화·외부 요청을 실행할 수 있다. 워크플로 실행 범위의 `awiw_job_cancel`은 AWIW가 제출한 생성 작업을 지정해 취소하고, `awiw_task_control`은 Activity의 작업 ID로 기존 소유자의 지원 동작을 선택한다.

Node.js 24 이상과 실행 중인 AWIW가 필요하다. MCP는 AWIW·ComfyUI를 시작하거나 별도 DB를 열지 않는다. 변경 도구는 허용 옵션이 없으면 목록에 없으며, 이름을 직접 호출해도 HTTP 요청을 보내지 않는다. 실제 ChatGPT/Codex 연결 설정을 자동으로 바꾸지 않는다. 시작 옵션 변경 후에는 해당 MCP 프로세스를 다시 연결한다.

## 도구와 기존 HTTP 경로

| 도구 | 입력 | 기존 API |
| --- | --- | --- |
| `awiw_task_control` | `activityId`, `action: pause/resume/cancel/retry` | POST `/api/activity/:id/control?view=summary` |
| `awiw_task_dismiss` | `activityId` | POST `/api/activity/:id/dismiss?view=summary` |
| `awiw_tasks_dismiss_completed` | 빈 객체 | POST `/api/activity/dismiss-completed?view=summary` |

`activityId`는 조회 결과의 소문자 32자리 hex ID다. 작업 소유자의 job ID나 URL을 대신 넣지 않는다. 모든 입력은 엄격한 객체이며 URL·명령·요청 본문·강제 옵션을 추가할 수 없다. HTTP 변경 요청의 기존 `x-awiw-request: 1` 표식을 유지한다.

1. `awiw_activity_list` 또는 `awiw_activity_get`으로 대상과 `availableActions`를 읽는다.
2. 지원하는 동작을 `awiw_task_control`로 호출한다. 서버는 전달 시점의 최신 저장된 제어 정보를 다시 읽고 알려진 작업 소유자에게만 전달한다.
3. `awiw_activity_get`으로 상태·진행률·지원 동작을 다시 확인한다. 확인 응답은 실행 완료를 뜻하지 않는다.

지원하지 않는 동작·낡은 상태·알 수 없는 소유자는 409, 없는 기록은 404다. 활성 작업은 숨길 수 없다. 완료·취소·실패·일부 실패·중단 기록은 개별 숨기기가 가능하며, 전체 숨기기는 아직 숨기지 않은 완료·취소 기록만 처리한다. 실패·일부 실패·중단 알림은 전체 숨기기로 없어지지 않는다. 숨긴 기록과 저장된 로그는 Activity 이력에 남는다.

## 짧은 처리 확인 응답

작업 소유자의 제어 결과에는 큰 workflow·파일 경로·설정이 포함될 수 있다. 처리 성공 뒤 응답 제한에 걸리는 일을 피하기 위해 기존 HTTP 경로에 선택적 `view=summary`를 추가했다. 쿼리를 생략한 기존 화면 호출의 응답은 유지한다. 변경 요청은 중복·알 수 없는 query와 다른 view 값을 실행 전에 거부한다.

```json
{"activityId":"0123456789abcdef0123456789abcdef","action":"cancel","dispatched":true,"requested":true}
```

`dispatched:true`는 기존 소유자의 호출이 오류 없이 반환됐다는 뜻이다. `requested`는 소유자가 boolean으로 반환했을 때만 포함한다. `requested:false`도 그대로 보존한다. 취소·재시도 완료 상태나 raw job 결과를 추정해 반환하지 않는다. 추가 GET을 자동으로 붙이지 않으므로 이미 실행한 제어가 후속 조회 실패 때문에 실패로 바뀌지 않는다.

개별 숨기기는 `activityId,status,dismissedAt,historyRetained:true`, 전체 숨기기는 `dismissed,historyRetained:true`를 반환한다. MCP는 전체 기록·로그·소유자의 설정이나 명령을 변경 응답에 전달하지 않는다.

## 응답 손실과 재시도

Tasks 제어는 idempotent가 아니다. 특히 재시도는 새로운 소유 작업을 만들 수 있고 워크플로 제출의 `requestId` 중복 방지와 같은 보장은 없다. MCP 대기 취소·시간 초과·연결 끊김 후에는 작업 상태를 먼저 다시 읽고 반복할지 판단한다. MCP가 자동으로 재시도하거나 이미 접수된 동작을 되돌리지 않는다. 불확실한 제어 오류에는 이 확인 절차를 안내하며 공급자의 오류·경로·비밀값을 그대로 전달하지 않는다.

확인 중 Model Hub의 `partial` 작업에 재시도를 표시하지만 실제 소유자가 거부하는 불일치도 발견했다. 지원하는 실패·취소·중단 상태에만 재시도를 표시하도록 맞췄다.

## 검증

추가 검사는 격리된 SQLite와 실제 Activity 서비스·소유자 디스패처·HTTP 호스트를 사용한다. 고비용 작업 소유자만 대체하며 실제 사용자 다운로드·생성을 실행하지 않는다. 공식 SDK legacy와 2026-07-28 연결에서 상태 변화와 다음 지원 동작, 오래된 제어 거부, 독립 범위, 기록 유지, 입력 거부, 4 MiB 이상 소유자 응답의 짧은 결과를 검증한다.

- 새 검증 18개 모두 통과: `mcp-task-tools` 5개, 실제 서비스 HTTP 4개, 공식 SDK stdio 9개. 제어·숨기기·기록 유지와 큰 소유자 응답을 검증했다.
- 실제 AWIW에서 공식 SDK legacy/2026-07-28 양쪽 모두 Tasks 범위의 도구 18개 발견, 기존 Activity 읽기와 지원하지 않는 동작 409·없는 기록 404를 확인했다. 잘못된 summary query 400으로 새 HTTP 코드가 로드됐음을 확인했다. 사용자 작업을 재시도·취소하거나 기록을 숨기는 실험은 하지 않았다.
- AWIW를 정상 종료 후 일반 사용자 환경에서 다시 실행했고, AWIW 소유 MyComfyUI를 같은 프리셋·메모리·attention·출력 위치 설정으로 복구했다. 워크플로 0개·생성 작업 33개의 ID가 유지되며 대기열은 비어 있다. 열어둔 브라우저 캔버스는 새로고침하지 않았다. 실제 증거: `.development/legacy/tmp/local-mcp-tasks-live-check.json`.
- 최종 전체 `node --test --test-concurrency=4 tests/*.test.mjs`: **3,672개 중 3,670개 통과·실패 0개·기존 조건부 건너뛰기 2개**, 103.3초. 로그: `.development/legacy/tmp/mcp-task-all-tests-final.log`. 구문 검사와 `git diff --check` 통과.
- 최초 제한된 실행 환경에서는 기존 Windows 실제 콘솔 검사가 종료되지 않아 그 검사 프로세스만 정리하고 일반 사용자 환경에서 다시 실행했다. 첫 일반 사용자 전체 검사에서는 기존 `comfy-operations`의 두 fixture 연결이 502로 실패했다. 단독 7개 검사는 통과했고, 이후 전체 3,670개가 통과했다. 접속 실패 원인은 확정하지 않았으며 해당 검사나 Comfy 연결 코드를 변경·제외하지 않았다. 초기 기록: `.development/legacy/tmp/mcp-task-all-tests.log`, `.development/legacy/tmp/mcp-task-all-tests-normal.log`, 단독 재확인: `.development/legacy/tmp/mcp-task-comfy-recheck.log`.

이번 검증은 연결·제어·저장 이력의 정확성을 확인한 것이며 생성 품질이나 앱 전체 성능의 개선을 증명하는 벤치마크는 아니다. 다음 순서는 기존 Launcher 작업의 시작·정지·재시작·로그를 MCP에 연결하는 단계다.
