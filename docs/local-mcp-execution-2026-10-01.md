# 로컬 MCP: 워크플로 저장·실행·결과 연결

이 문서는 워크플로 실행 단계의 기록이다. 이후 Tasks·Launcher·Settings·Model Hub·Civitai·Curate·Studio·Updates AWIW MCP 도구가 추가됐다. 현재 버전 `0.14.0`, 기본 57개·열두 독립 범위 전체 103개의 시작 옵션은 [Updates·폴더 자동 동기화 AWIW MCP 도구](local-mcp-updates-source-sync-2026-10-02.md)를 참고한다. 아래 기록은 이 단계 당시 범위와 검증 결과다.

2026-10-01. AWIW의 기존 HTTP 연결과 공통 저장소를 사용하는 stdio MCP에 저장·실행 단계를 추가했다. 별도의 Comfy MCP 서버나 데이터베이스를 설치하지 않는다. 기본 연결은 조회 15개이며, 워크플로 저장과 실제 실행은 각각 시작 옵션으로 켠다. ChatGPT/Codex 등 실제 사용 클라이언트의 등록 설정은 자동으로 변경하지 않는다.

## 연결 옵션

Node.js 24 이상, 이 저장소의 의존성 설치, 실행 중인 AWIW가 필요하다. 생성·live 노드 검사에는 선택한 Comfy 환경도 실행 중이어야 한다. 기존 조회 연결은 그대로 사용한다.

```json
{
  "command": "node",
  "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173"]
}
```

| 추가 시작 옵션 | 제공 도구 | 전체 개수 |
| --- | --- | --- |
| 없음 | 조회·진단·워크플로 검사 | 15 |
| `--allow-workflow-write` | 위 도구 + 저장·수정 | 16 |
| `--allow-execution` | 조회 + 생성 제출·소유 작업 취소 | 17 |
| 두 옵션 모두 | 조회 + 저장·수정 + 생성·취소 | 18 |

옵션은 값을 받지 않는 명시적인 flag다. 허용하지 않은 도구는 목록에도 등록되지 않으며 이름을 직접 호출해도 HTTP로 전달되지 않는다. 도구 인자에 scope/URL/명령을 추가해서 권한을 바꿀 수 없다. annotation은 클라이언트 힌트이고 실제 제한은 등록한 도구와 엄격한 입력 schema다. 워크플로 실행은 해당 Comfy에 설치된 노드의 기능을 실행하는 권한이며, 저장 허용과 별개다.

저장·실행까지 사용하는 로컬 클라이언트의 arguments 예시:

```json
{
  "command": "node",
  "args": [
    "C:/GitHub/AWIW-WEB/mcp/stdio.mjs",
    "--url", "http://127.0.0.1:4173",
    "--allow-workflow-write",
    "--allow-execution"
  ]
}
```

`--timeout-ms`는 기존대로 1,000~300,000 사이이며 기본 30초다. 이는 모델 생성 완료를 기다리는 시간 설정이 아니라 개별 API 응답 대기 제한이다. 생성은 제출 응답 후 작업 ID로 조회한다. MCP는 Comfy 시작·종료, Console 명령, 설치, 전체 큐 삭제, 전역 interrupt, 임의 파일 읽기를 제공하지 않는다.

## 추가 도구와 HTTP 공통 경로

기존 조회 도구 11개의 설명은 [첫 조회 단계](local-mcp-readonly-2026-10-01.md)에 있다. 아래 4개 조회와 3개 선택적 변경 도구가 추가된다.

| 도구 | 입력·결과 | 공통 HTTP 경로 |
| --- | --- | --- |
| `awiw_saved_workflow_get` | `workflowId`; 저장된 prompt/graph 원본 | GET `/api/comfy/workflows/:id` |
| `awiw_jobs_list` | `environmentId`, `query/status/offset/limit`; 저장된 소유 작업 요약 | GET `/api/comfy/environments/:id/workflow-jobs` |
| `awiw_job_get` | `environmentId,promptId`; 상태·진행률·관찰 상태 | GET `/api/comfy/environments/:id/workflow-jobs/:promptId` |
| `awiw_job_outputs` | `environmentId,promptId,offset/limit`; 출력 참조 | GET `/api/comfy/environments/:id/workflow-jobs/:promptId/outputs` |
| `awiw_saved_workflow_save` | `name,workflow`, 선택적 `workflowId/environmentId`; 생성 여부·요약 | POST `/api/comfy/workflows?view=summary` |
| `awiw_workflow_submit` | `environmentId,requestId`, `workflow` 또는 `savedWorkflowId`, 선택적 `name`; 소유 작업·재사용 여부 | POST `/api/comfy/environments/:id/workflow-jobs/submit` |
| `awiw_job_cancel` | `environmentId,promptId`; 요청 여부·현재 소유 작업 | POST `/api/comfy/environments/:id/workflow-jobs/:promptId/cancel` |

기존 `/environments/:id/jobs`는 설치·업데이트 관리 작업 목록으로 유지한다. 생성 작업 경로를 분리해 이전 화면과 API가 다른 목록을 받지 않게 했다. 기존 workflow 목록·저장·삭제의 no-view 응답도 유지한다.

작업 목록은 저장된 요약만 페이지로 선택하며 native history/queue를 전부 읽지 않는다. 최신 상태는 개별 작업 조회에서 확인한다. 기본 30/최대 100이며 상태는 `submitting/unknown/queued/running/complete/failed/canceled`, 생략하면 전체다. prompt·graph·설정·provider exception·설치 경로는 작업 요약에 포함하지 않는다. 원본 workflow는 명시적인 단일 조회에서만 반환한다.

## 제출과 중복 방지

권장 순서는 환경 조회 → 노드 검색·선택 노드 설명 → 워크플로 검사 → 필요하면 저장 → 제출 → 작업 상태 조회 → 출력 참조 조회다. API prompt 또는 지원되는 LiteGraph graph를 사용할 수 있다. 검사 결과의 `nativeValidation:'not-run'`은 기존대로이며 실제 실행·모델·VRAM 가용성을 보장하는 값이 아니다.

```json
{
  "environmentId": "selected-environment-id",
  "requestId": "one-stable-id-for-this-generation",
  "savedWorkflowId": "saved-workflow-id",
  "name": "First generation"
}
```

하나의 의도된 생성에 하나의 `requestId`를 사용한다. 환경+요청 ID 예약을 native 제출 전에 기존 AWIW 상태 저장소에 저장하고, 동시 요청은 같은 제출을 기다린다. 확정된 응답을 잃었거나 MCP 대기가 시간 초과됐다면 **동일한 입력과 동일한 요청 ID로 다시 호출**하면 이미 제출한 작업을 반환한다. 같은 ID로 다른 이름·workflow를 보내면 409다. 저장된 workflow를 수정한 뒤에는 새로운 생성 ID를 사용한다.

native POST를 보냈는데 Comfy가 prompt ID를 확정해 주지 않으면 `unknown` 예약을 유지하고 409로 막는다. 이 경우 자동으로 다시 생성하지 않는다. 작업 목록에서 해당 요청 ID를 확인하고 Comfy 상태를 별도로 확인해야 한다. 확정되지 않은 작업에 성공한 prompt ID를 만들어 내지 않는다. native 제출 전 입력·연결 실패 또는 명확한 입력 거절은 재시도할 수 있다. 변경 API에 자동 재시도는 없다.

중복 방지는 기존 작업 기록을 유지하는 기간에 적용된다. 기존 owner는 최근 약 2,000개와 비디오 프로젝트가 참조하는 작업을 보존한다. 삭제·보존 기간을 지난 ID를 영구적인 중복 방지 키로 사용하는 계약은 아니다. 워크플로 저장은 별도의 생성 요청 ID를 받지 않으므로 생성 응답이 불확실할 때는 목록을 먼저 확인하고 무조건 재저장하지 않는다.

## 관찰·결과·취소

상태는 저장된 작업 값과 `observation`을 함께 반환한다. `stored`는 저장된 값, `history`는 native history에서 확인, `queued/running`은 live queue에서 확인, `missing`은 현재 native 기록에 없음, `unavailable`은 연결을 확인할 수 없음을 뜻한다. native history에서 사라졌다는 이유만으로 이미 저장한 파일 참조를 지우거나 성공을 추정하지 않는다. 원래 Composer 작업과 일반 workflow 작업 모두 공통 진행률·출력 기록을 사용한다.

출력 참조의 URL은 다음과 같은 **로컬 AWIW HTTP 상대 경로**다.

```text
/api/comfy/environments/selected-environment-id/output?promptId=owned-prompt-id&index=0
```

파일 이름·종류·출력 index를 함께 반환한다. 공개 링크나 MCP resource가 아니며, 원격 서비스가 이 PC의 loopback URL을 바로 다운로드할 수 있다는 의미가 아니다. 출력 참조 조회는 미디어를 다운로드하거나 base64로 전송하지 않는다. 실제 파일 요청은 기존 output handler를 사용하며 파일이 삭제됐거나 접근이 불가능하면 실패할 수 있다.

개별 상태·출력·취소는 AWIW 소유 기록을 먼저 확인한다. 다른 환경/다른 클라이언트가 제출한 job ID는 native 요청 전에 404다. 취소는 기존 targeted native job cancel을 사용한다. 이를 지원하지 않는 Comfy에서는 큐에 대기 중인 정확한 ID만 제거하고, 실행 중인 작업은 409로 반환한다. 다른 실행을 중단하는 전역 interrupt로 대체하지 않는다.

호출자 signal/EOF/시간 초과는 MCP의 **대기**를 중단한다. 이미 접수된 생성이나 취소를 되돌리지 않으며, 생성 취소가 필요하면 별도의 소유 작업 취소 도구를 호출한다. jobs owner는 접수한 작업을 추적하고 서버 종료 시 상태 저장소 종료 전에 정리한다. 미확정 `submitting` 예약은 재시작 후 `unknown`으로 복구한다. native 작업 ID가 정해지기 전의 예약은 별도 진행 중 Activity 기록으로 발행하지 않아 같은 제출이 두 기록으로 남지 않게 했다.

백그라운드 관찰은 환경당 최대 8개 작업씩 순환한다. 작업이 2,000개 남아 있어도 한 polling 주기마다 모든 작업의 history를 병렬 조회하지 않는다. 기존 native batch history 40개와 명시적인 Composer 조회 동작은 유지한다.

## 응답 한도와 검증

HTTP 요청 JSON은 UTF-8 3.5MB, stdio 어댑터 HTTP 응답은 4MB다. 일반 도구 성공 결과는 512KB, 단일 workflow 원본 읽기는 4MB까지 허용한다. workflow 공통 읽기 자체는 선택한 record 3.5MB 한도를 적용하고, summary 저장은 변환된 prompt+graph가 그 한도를 넘기면 변경 전에 거절한다. 큰 원본을 text와 structured data에 중복 전송하지 않고 `structuredContent.data`에 한 번만 넣으며 text는 작은 요약이다. 작업·로그 요약 도구의 필드·페이지 한도는 유지한다.

자동 검증은 별도 임시 상태와 native/API fixture를 사용한다. 공식 SDK의 legacy와 2026-07-28 연결로 도구 발견·scope 거절·저장→제출→상태→출력→취소를 확인하며, 동시 요청·재시작 후 동일 요청 ID·불확실한 native 응답·외부 작업 거절·대기 취소·종료 경합을 별도로 검사한다. 실제 사용자 데이터·모델을 자동 테스트에 사용하지 않는다.

검증 결과:

- 전체 회귀: **3,654개 중 3,652개 통과, 실패 0, 환경 조건에 따른 기존 skip 2**. `.development/legacy/tmp/mcp-execution-all-tests.log`에 결과가 있다.
- 공식 SDK legacy/2026-07-28 연결 모두 실제 AWIW에서 18개 도구 발견, 저장·원본 읽기·사전 검사·제출·상태·출력 참조 확인 성공.
- `EmptyImage → SaveImage` 모델 없는 실제 Comfy 실행 2건: 각각 64×64 PNG, 427 bytes. AWIW output 경로에서 PNG 헤더와 크기를 확인했다. GPU 모델 생성 품질을 검증한 것은 아니다.
- 같은 요청 ID를 별도 SDK 연결에서도 재사용해 동일 prompt ID를 받았고 native 작업은 총 2건만 추가됐다. 완료된 작업 취소는 `requested:false`, 소유하지 않은 ID 조회는 404였다. 대기 중/실행 중 취소는 isolated native fixture에서 검증했다.
- 테스트용 saved workflow 2개는 검증 후 정확한 ID로 삭제했다. 원래 saved workflow 개수는 0으로 유지, 작업 기록은 31→33, native 큐는 0이다. 기존 관리 작업 `/jobs`도 원래 응답 구조를 유지한다.
- 서버를 적용하고 기존 MyComfyUI 프리셋으로 Comfy를 다시 실행해 owned runtime `running`과 ready 시각을 확인했다. 실제 사용 클라이언트 등록·외부 공개는 하지 않았다.

상세 로컬 증거는 `.development/legacy/tmp/local-mcp-execution-live-check.json`, 테스트 PNG는 `.development/legacy/tmp/mcp-execution-legacy.png`와 `.development/legacy/tmp/mcp-execution-modern.png`다. 임시 증거·사용자 데이터는 Git에 포함하지 않는다.
