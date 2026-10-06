# Comfy API·MCP와 AWIW 연결 범위 감사

2026-10-01. Tasks·Activity·Settings 공통 작업 정리 다음 단계로, 현재 AWIW 코드·설치된 ComfyUI·공식 문서와 별도 MCP 구현을 확인했다. 이번 단계는 연결 방향을 정하는 감사다. 제품 실행 코드는 변경하지 않았으며 MCP 설치·공개 listener·모델 다운로드·GPU 생성은 수행하지 않았다.

## 판단

**AWIW는 기존 Comfy HTTP·WebSocket 연결을 유지하고, 향후 AWIW MCP는 AWIW 공통 작업을 호출하는 어댑터로 둔다.** 이는 조사 결과에 따른 설계 권고이며 MCP transport가 이미 구현됐다는 뜻은 아니다.

```mermaid
flowchart LR
  UI[AWIW 화면] --> HTTP[현재 AWIW HTTP 어댑터]
  Client[향후 AI 클라이언트] -.-> MCP[향후 AWIW MCP 어댑터]
  HTTP --> Ops[AWIW 공통 작업]
  MCP -.-> Ops
  Ops --> State[AWIW 설정·워크플로·작업·활동 기록]
  Ops --> Transport[현재 Comfy HTTP·WS 연결]
  Transport --> Comfy[사용자가 등록한 Comfy 환경]
```

다른 Comfy MCP를 중간에 넣어야 native 기능을 쓸 수 있는 구조는 아니다. 별도 MCP의 launch·install·workflow 저장 기능까지 사용하면 Comfy 실행 환경·프로세스·워크플로 저장소·작업 기록의 관리 주체가 AWIW와 겹칠 수 있다. AWIW의 소유 작업·Tasks·자산 관계를 유지하는 경로를 우선한다. 독립적인 Comfy MCP 사용은 가능하지만, 거기서 제출한 작업을 AWIW 생성 기록으로 자동 편입하는 기능은 현재 없다.

## 공식 API와 MCP는 구분한다

| 구현 | 확인한 구조 | AWIW와의 관계 |
| --- | --- | --- |
| Comfy core | HTTP `/object_info`, `/prompt`, `/queue`, `/history`, `/view` 등과 `/ws` | 현재 AWIW가 직접 사용하는 실행 기반 |
| 공식 `Comfy-Org/comfy-mcp` | 별도 로컬 stdio MCP 서버가 `comfy-cli`를 호출 | 공식 구현이 실제로 존재한다. 기본 8188 서버의 내장 `/mcp`와는 다르다 |
| 공식 Comfy Cloud MCP | 원격 HTTP MCP와 Comfy Cloud 실행 환경 | 현재 등록한 로컬 Comfy 실행과 별도 환경 |
| `yutianxiao6/comfyui-mcp` | 커뮤니티 MCP 서버, 자체 workflow 저장소와 선택적 canvas bridge | API 활용 사례지만 AWIW의 실행·기록 관리자를 대신하지 않는다 |

공식성·local/cloud 구분은 [공식 MCP 문서](https://docs.comfy.org/agent-tools/mcp), API 동작은 [공식 routes 문서](https://github.com/Comfy-Org/docs/blob/main/development/comfyui-server/comms_routes.mdx)에서 확인했다. 공식 로컬 서버의 CLI wrapper·프로세스 관리 방식은 [프로젝트 설명](https://github.com/Comfy-Org/comfy-mcp)과 [서버 소스](https://github.com/Comfy-Org/comfy-mcp/blob/main/src/comfy_mcp/server.py)를 읽었다. 온라인 문서는 이날 조회한 내용이며 앞으로 변경될 수 있다. 별도 MCP의 설치·handshake·실행 성공을 직접 검증한 것은 아니다.

MCP는 도구 호출 규약이다. AI가 사용 가능한 노드·모델을 확인하고 그래프를 작성해 실행할 수 있도록 도구를 제공하는 것이며, MCP 설치 자체가 워크플로 작성 AI 엔진을 추가하는 것은 아니다. 참고할 만한 기능은 환경 확인, 노드·모델 탐색, 그래프 작성·사전검사, 제출, 상태·출력 조회다.

## 현재 AWIW에서 재사용할 수 있는 기능

| 기능 | 공통 호출·실제 책임 | 코드 |
| --- | --- | --- |
| 환경 등록·조회 | `environments`가 환경 선택·주소 검증·토큰 보호·변경 제한을 담당 | `backend/comfy-catalog.mjs:25`, `:127` |
| 저장 workflow·Workspace 전달 | `workflows`가 저장·제거·Comfy userdata 파일 전달을 담당. 열린 canvas를 직접 바꾸는 기능과 구분 | `backend/comfy-catalog.mjs:93`, `:118` |
| live 노드 스키마 | `execution.schema`가 실제 `/object_info` 조회 | `backend/comfy.mjs:497` |
| 설치팩 inventory | `execution.inventory`는 로컬 설치 폴더·custom_nodes 항목·버전 조회. 전체 모델 파일 목록이 아니다 | `backend/comfy.mjs:340` |
| 제출·소유 기록 | `execution.submit`은 지원 graph를 정규화하고 native `/prompt`로 제출한 뒤 확인된 prompt ID를 AWIW에 저장 | `backend/comfy.mjs:130`, `:500` |
| 큐·이력·진행 | native 상태에 `own` 표시. WS는 확인된 소유 prompt 상태를 갱신. 공개 `execution.events`는 조회 snapshot | `backend/comfy.mjs:235`, `:274`, `:297`, `:451`, `:469` |
| 취소 | 저장된 AWIW 제출 기록 확인 → 특정 prompt 취소. 구버전은 정확한 대기 ID만 삭제하며 전체 interrupt로 대체하지 않음 | `backend/comfy.mjs:402` |
| 결과 | 이력에 기록된 파일과 안전한 경로만 선택. Comfy `/view`를 캐시해 읽기 핸들·MIME 반환 | `backend/comfy.mjs:98`, `:477`, `backend/comfy-workflows.mjs:70` |
| 업데이트·노드 관리 | 기존 검토·적용·잠금·취소를 `management` 공통 작업으로 호출 가능 | `backend/comfy-management.mjs:392` |
| Console | 세션·명령·로그·중단·삭제·복구 공통 작업 존재 | `backend/comfy-terminal.mjs:374` |
| Model Hub | catalog·bundle·inventory·검토된 다운로드·job 제어 작업 존재 | `backend/comfy-model-hub.mjs` |
| Composer 생성 | Image·Video·Music·Radio의 `catalog/prepare/generate/listJobs/getJob`은 직접 포트가 이미 있음 | 각 `backend/comfy-*-service.mjs` |
| 영구 활동·로그 | 이전 단계의 Activity 목록·상세·증분 로그 사용 | `backend/activity-operations.mjs` |

현재 `app.operations`에는 Activity·Settings가 있고, Comfy는 `app.comfy.environments/workflows/execution/management/terminal` 등으로 접근한다. 같은 최상위 registry 아래에 모든 기능이 통합됐거나, 완성된 외부 MCP 도구 목록이 존재하는 상태는 아니다.

## 미완료 계약과 구현 순서

### 1. Launcher·리소스 경계를 먼저 완성한다

Launcher의 runtime 상태·로그·시작·종료·재시작·프리셋·실행 옵션은 아직 `handle({method,path,...})`의 dispatch에 묶여 있다(`backend/comfy-runtime.mjs:303`). 리소스 snapshot도 `comfy.handle`에서 연결한다(`backend/comfy.mjs:529`). Node pack·영상 프로젝트·메모리 경로 중 직접 호출 포트가 없는 부분도 별도 점검이 필요하다.

다음 구현 단위는 Launcher와 리소스의 공통 작업 분리다. 기존 AWIW 소유 프로세스·프리셋·환경 잠금·접수된 호출 종료 대기를 그대로 공유하고 HTTP는 경로와 응답 변환만 담당하게 한다. 공식 MCP의 CLI lifecycle과 AWIW runtime을 동시에 같은 프로세스 관리자로 사용하지 않는다.

### 2. 도구가 쓸 수 있는 제한된 조회·사전검사를 만든다

- 환경 ID를 필수로 받는 노드 검색·개별 스키마·모델 선택 조회. 현재 전체 schema를 매번 AI에게 넘기기보다 검색 조건·개수 제한·선택된 노드 상세를 반환한다. native `/models/{folder}`와 기존 Model Hub/자산 식별 기능을 재사용하고 별도 파일 스캔 저장소를 만들지 않는다.
- 기능 지원 상태는 `supported/unsupported/unknown`을 구분한다. 설치 버전만으로 특정 작업 취소·인증 WS·노드 지원을 확정하지 않으며, 상태 조회를 위해 실행·중단 요청을 시험하지 않는다.
- `validateWorkflow`는 실행·업로드·저장 없이 가능한 구조·live schema 사전검사 범위를 명시한다. 현재 `validatePrompt/normalizeWorkflow`는 부분 검사·변환이며, 타입·필수 입력·출력 슬롯·custom validation 전체를 보장하는 native 실행 검증기가 아니다(`backend/comfy-workflows.mjs:4`, `:21`).
- **native `POST /prompt`는 검증에 성공하면 실제 큐에 등록한다.** 검증 전용 호출로 쓰지 않는다. 사전검사가 통과해도 모델 로딩·VRAM·실행 성공을 보장하지 않으며 최종 검증은 제출 시 Comfy가 수행한다. [공식 routes 문서](https://github.com/Comfy-Org/docs/blob/main/development/comfyui-server/comms_routes.mdx)

`prepare`도 검사 전용 함수와 동일하지 않다. Video는 시작 이미지를 upload하고 Radio는 BGM을 stage한다(`backend/comfy-video-service.mjs:89`, `backend/comfy-radio-service.mjs:34`). 이들을 읽기 전용 validation에 연결하지 않는다. API graph가 가장 직접적인 제출 형식이며, 현재 LiteGraph 변환은 subgraph·bypass/reroute·지원하지 않는 widget을 명시적으로 거절한다.

### 3. 실행·결과·기록 계약을 연결한다

실행은 제출 확인 prompt ID를 먼저 돌려주고, 후속 상태·결과 조회를 분리한다. 요청 연결 종료와 생성 작업 취소를 같은 뜻으로 취급하지 않는다. 기존 Task 제어와 같은 소유 ID 취소를 사용한다.

결과는 `environmentId/promptId/outputIndex` 같은 참조로 유지한다. 현재 FileHandle을 MCP JSON으로 직렬화하거나 원본 파일 경로를 임의로 열게 하지 않는다. MCP 어댑터가 나중에 정해진 미디어/resource 응답으로 바꾸며 핸들 해제·응답 크기·범위를 책임진다. 로컬 HTTP 결과 주소가 원격 AI 클라이언트에서 바로 접근 가능한 주소라는 가정도 하지 않는다.

`execution.events`는 최대 300개의 메모리 로그와 작업 snapshot이다. 영구 기록은 Activity의 공통 조회·증분 로그를 이용한다. 토큰이 설정된 Comfy 환경은 현재 `attachEvents`가 WS를 열지 않으므로 로컬 무토큰 환경의 진행 확인 결과를 모든 원격 환경에 일반화하지 않는다(`backend/comfy.mjs:274`).

### 4. 그 위에 MCP transport를 붙인다

앞 경계가 준비되면 MCP는 입력 schema·응답·취소·미디어 변환을 담당하는 어댑터로 구현한다. 현재 localhost HTTP 요청 보호를 MCP 인증으로 간주하지 않으며 연결 방식에 맞는 접근 범위를 별도로 정한다. 조회·생성·파일 변경·환경 설치·임의 Console 명령을 같은 권한으로 일괄 공개하지 않고 기존 검토·적용 계약을 보존한다.

커뮤니티 구현의 `interrupt`와 `clear_queue`는 각각 prompt ID 없는 전체 실행 중단과 전체 대기열 비우기를 호출한다. 이것을 AWIW의 소유 작업 취소로 그대로 relay하지 않는다. [해당 client 소스](https://github.com/yutianxiao6/comfyui-mcp/blob/main/src/comfyui_mcp/client.py)

## 실제 로컬 확인

- 앱 재시작으로 내려간 AWIW를 기존 관리 스크립트로 복구했다. Comfy도 기존 **MyComfyUI** 저장 프리셋·메모리·attention·출력 옵션 그대로 시작해 AWIW 소유 실행 상태를 확인했다. `.development/legacy/tmp/comfy-api-mcp-restored.json`.
- 설치된 ComfyUI는 **0.37.0**, checkout `73c9bad4d21e7addbe1d13bc92eee0f1431b017d`다. `server.py`의 routes와 설치 custom node Python·requirements·metadata 검색에서 MCP 제공 구현을 찾지 못했다. 해당 Comfy venv의 `comfy.exe`·`comfy-mcp.exe`도 없다. 이는 이 설치의 확인 범위이며 다른 위치에 설치된 패키지까지 없다는 주장과 다르다.
- native GET `/system_stats`, `/object_info`, `/queue`, `/features`, `/api/jobs`, `/history?max_items=5`가 모두 200이다. `/mcp` GET은 404다. 이것만으로 모든 가능한 MCP transport 부재를 증명하는 대신 설치 코드·문서와 함께 해석했다.
- AWIW `/schema`의 **1,305개 노드 이름**이 native `/object_info`와 같고 KSampler·SaveImage·CheckpointLoaderSimple schema도 일치했다. inventory의 **8개 항목은 설치팩·파일 항목**이며 live node 수나 전체 모델 수가 아니다.
- AWIW 연결 상태 `connected`, WS 연결 `true`, 대기열 실행 0개·대기 0개다. 이벤트 조회에서 AWIW 기록 34개가 보인다. 재시작한 native history는 0개이므로 영구 AWIW 기록과 native 프로세스 이력이 같다는 가정도 하지 않는다. 증거: `.development/legacy/tmp/comfy-api-mcp-live-verified.json`.
- 조회 검증과 감사 문서·README 링크만 추가했다. 제출·업로드·취소·메모리 해제·파일 이동·설치·Cloud 연결은 실행하지 않았다. 이번 단계에서 제품 코드를 바꾸지 않아 전체 테스트를 반복 실행하지 않았다. GPU 생성, MCP handshake, 인증 원격 WS, 출력 다운로드의 새 검증 결과를 주장하지 않는다.

최근 Composer·Assets의 기능 방향·개선 평가는 위 공통 경계 정리 이후에 진행한다.
