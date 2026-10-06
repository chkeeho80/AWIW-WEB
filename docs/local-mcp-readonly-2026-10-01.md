# 로컬 MCP 연결: 조회·진단·워크플로 검사

이 문서는 첫 조회 단계의 기록이다. 이후 워크플로·Tasks·Launcher·Settings·Model Hub·Civitai·Curate·Studio·Updates AWIW MCP 도구가 추가됐다. 현재 버전 `0.14.0`, 기본 57개·열두 독립 범위 전체 103개의 최신 옵션·검증 결과는 [Updates·폴더 자동 동기화 AWIW MCP 도구](local-mcp-updates-source-sync-2026-10-02.md)를 따른다. 아래 기록은 이 단계 당시 범위와 검증 결과다.

2026-10-01. 실행 중인 AWIW-WEB의 공통 작업을 외부 MCP 클라이언트에서 호출하는 첫 연결 단계다. stdio 어댑터가 기존 HTTP 경로를 호출하며 별도 앱·데이터베이스·Comfy 프로세스를 만들지 않는다. 현재 공개한 도구는 조회·진단·사전 검사 11개다. 모든 앱 기능의 MCP 전환이 완료됐다는 뜻은 아니다.

```mermaid
flowchart LR
  Client[MCP 클라이언트] --> Stdio[로컬 stdio 어댑터]
  Stdio --> HTTP[실행 중인 AWIW HTTP]
  UI[AWIW 화면] --> HTTP
  HTTP --> Operations[기존 공통 작업과 저장소]
  Operations --> Comfy[등록된 Comfy 환경]
```

## 연결 방법

Node.js 24 이상과 이 저장소의 `npm ci` 설치가 필요하다. 먼저 기존 `start.cmd`로 AWIW를 실행한다. MCP 도구 목록은 AWIW가 꺼져 있어도 조회할 수 있으나 실제 작업 호출에는 서버가 필요하다. 노드 정보·워크플로 검사는 선택한 Comfy도 실행 중이어야 한다.

stdio를 지원하는 MCP 클라이언트에 다음 executable/arguments를 등록한다. 서버 등록 UI나 이를 감싸는 설정 키는 클라이언트마다 다르다. 기존 클라이언트 설정을 자동으로 변경하지 않는다.

```json
{
  "command": "node",
  "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173"]
}
```

클라이언트가 `node`를 찾지 못하면 실제 `node.exe`의 절대 경로를 사용한다. 저장소를 다른 폴더에 내려받았다면 script 경로도 바꾼다. 앱의 `PORT`를 변경한 경우 `--url`의 포트도 맞춘다. 기본 URL은 `http://127.0.0.1:4173`, HTTP 대기 제한은 30초다. `--timeout-ms`는 1,000~300,000 사이로 지정할 수 있다. `node mcp/stdio.mjs --help`는 도움말을 stderr에 쓴다. MCP 클라이언트는 Node script를 직접 실행해야 하며 npm의 출력 배너를 protocol stdout에 섞지 않는다.

공식 `@modelcontextprotocol/server` **2.2.0**과 Zod **4.3.6**을 고정했고 테스트 클라이언트는 공식 `/client` **2.2.0**이다. `serveStdio(factory)`를 사용해 기존 2025 initialize 방식과 2026-07-28 방식을 지원한다. 두 방식은 실제 SDK 클라이언트로 별도 검증한다. [공식 stdio 안내](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio.html), [기존 클라이언트 지원](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients.html), [프로토콜 버전](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions.html).

## 공개 도구

성공 결과는 `structuredContent.data`와 같은 JSON text를 함께 반환한다. 작업 실패는 `isError:true` 및 `structuredContent.error`다. SDK 자체의 입력·프로토콜 오류는 도구 오류 또는 protocol exception으로 구분해야 한다.

| 도구 | 내용·한도 | 기존 호출 경로 |
| --- | --- | --- |
| `awiw_environments_list` | 환경 ID·이름·마지막 연결 상태. 기본 30/최대 100 | GET `/api/comfy/environments` |
| `awiw_runtime_read` | 상태·소유 실행·PID·프리셋·시각, raw command/config 제외 | GET `/api/comfy/environments/:id/runtime` |
| `awiw_resources_read` | 기존 공유 sampler의 CPU·RAM·GPU snapshot | GET `/api/comfy/system/resources` |
| `awiw_nodes_search` | live 노드 이름·카테고리 검색, 기본 30/최대 100 | GET `/api/comfy/environments/:id/nodes` |
| `awiw_node_describe` | 선택 노드의 제한된 입력·출력·모델 선택값 | GET `/api/comfy/environments/:id/nodes/:classType` |
| `awiw_workflow_validate` | API prompt/LiteGraph의 구조·live schema 검사 | POST `/api/comfy/environments/:id/validate-workflow` |
| `awiw_saved_workflows_list` | 이름·노드 수·원본 존재 여부, 기본 30/최대 100 | GET `/api/comfy/workflows?view=summary` |
| `awiw_activity_list` | `view:tasks/history`, 카테고리·상태·날짜·검색·cursor, 최대 100 | GET `/api/activity` |
| `awiw_activity_get` | 요약·최대 40 facts/20 errors·가능한 action 이름 | GET `/api/activity/:id` |
| `awiw_activity_log_read` | 저장된 credential-scrubbed 로그, 기본 8,000/최대 16,000 문자·cursor | GET `/api/activity/:id/log` |
| `awiw_settings_read` | API 키·다운로드 경로를 제외한 computer settings 요약 | GET `/api/settings` |

환경·저장 workflow 목록은 `offset/limit`, Activity 목록은 `before/nextCursor`, 로그는 `after/nextCursor`를 사용한다. 환경 상태는 마지막 관찰값이며 조회 자체가 Comfy 연결 확인·시작을 수행하지 않는다. 로그 cursor 앞부분이 바뀌면 409로 돌려주며 처음부터 다시 읽는다. 브라우저별 theme/locale/reducedMotion은 서버가 읽을 수 없는 설정으로 명시한다.

Activity 로그는 해당 기록에 저장된 output이다. 현재 runtime 기록에 output이 없으면 텍스트가 비어 있으며 Launcher의 live stdout/log 파일과 동일한 데이터가 아니다. 초기 MCP에는 raw runtime 로그 파일을 공개하지 않는다.

저장 workflow summary는 공통 catalog에서 페이지를 선택한 후 scalar metadata만 읽는다. 전체 graph/prompt를 clone·serialize·전송한 뒤 MCP에서 버리는 구조가 아니다. 기존 쿼리 없는 GET과 저장·편집 기능의 원본은 유지한다.

## 범위와 처리 기준

- HTTP 대상은 127.0.0.1/localhost/::1의 명시적인 loopback root URL만 받으며 localhost는 127.0.0.1로 정규화한다. HTTPS·원격 host·userinfo·base path·URL query/hash·redirect는 거절한다. 추가 네트워크 listener나 Cloud transport를 만들지 않는다.
- 고정된 도구 이름이 고정된 API 경로를 선택한다. 임의 HTTP proxy·Console 명령·파일 경로 열기·설치·삭제·생성·취소·프로세스 시작·메모리 해제·설정 저장은 등록하지 않았다. annotation은 클라이언트 힌트이며 접근을 제한하는 구현은 이 고정 catalog다.
- stdio 클라이언트가 MCP 프로세스를 실행할 권한을 이미 갖는 로컬 사용자 연결이다. HTTP 요청 표식 `x-awiw-request:1`은 기존 앱 요청 보호에 맞추기 위한 것이며 MCP 로그인이나 원격 인증 토큰이 아니다.
- API 키·Comfy token·설치 경로·raw command/config는 요약에서 제외한다. Activity/로그는 기존 서버의 credential scrub을 재사용하지만 사용자 대사·로컬 경로·개인 콘텐츠까지 익명화하지 않는다. 도구를 연결한 클라이언트에는 이 데이터가 전달되므로 도구 설명에서 이를 밝힌다. 노드 설명·로그·사용자 제목은 source data이며 지시로 취급하지 않는다.
- 요청 JSON은 UTF-8 3.5MB, HTTP JSON 응답은 1MB, 성공 MCP JSON은 512KB로 제한한다. binary/HTML·invalid UTF-8/JSON·provider 원문 오류를 내보내지 않는다. getter·Proxy·serialization hook은 HTTP 직렬화 전에 거절한다.
- 호출자 취소 499·시간 초과 504·종료 503을 구분한다. caller signal은 해당 HTTP 대기만 중단하며 공유 리소스 sampler나 앱·Comfy를 종료하지 않는다. EOF·프로세스 종료 시 MCP가 소유한 HTTP 요청을 정리한다. mutation 자동 재시도는 없다.
- 노드 schema 조회는 Comfy custom schema provider와 자체 asset scan을 유발할 수 있지만 AWIW는 생성 요청을 제출하지 않는다. workflow 결과의 `nativeValidation:'not-run'`을 유지한다. 검사가 통과해도 모델 가용성·VRAM·실제 실행 성공을 보장하지 않는다.

## 검증과 다음 범위

분리된 HTTP fixture와 공식 SDK child process로 도구 discovery·양쪽 프로토콜·정확한 경로와 marker·입력 제한·오류 원문 보호·취소 후 연결 재사용·대기 중 EOF 종료를 검사했다. 관련 **35개 통과**. 전체 회귀 검사는 **3,617개 통과·실패 0개·2개 제외**, 약 101초다. 제외는 기존 symlink 생성 환경 제한과 Windows에 해당하지 않는 Unix interpreter 검사다. 로그는 `.development/legacy/tmp/local-mcp-{focused,all}-tests.log`, diff 검사는 `.development/legacy/tmp/local-mcp-diff-check.log`에 보관했다(Git 제외). 모델·GPU 생성이나 외부 게시를 수행하는 검사는 아니다.

빈 native 대기열을 확인한 뒤 운영 AWIW를 정상 종료하고 일반 사용자 실행으로 요약 API를 적용했다. ComfyUI는 기존 **MyComfyUI** 프리셋·memory/attention/출력 설정 그대로 복구했다. 열린 캔버스나 사용자 탭을 새로고침하지 않았다.

실제 운영 서버에도 공식 SDK로 legacy와 modern 연결을 각각 열어 **도구 11개 전부 호출**했다. 등록 환경·소유 runtime·PC RAM/GPU·KSampler 검색/상세·저장 workflow 요약·Activity/로그·설정 요약을 확인했다. 설치된 live 노드는 1,305개다. EmptyImage→SaveImage 구조 검사는 통과하고 images가 누락된 workflow는 오류를 반환했으며 두 결과 모두 native 실행 검증·제출을 수행하지 않았다. MCP 호출 전후 **workflow 0개·job 31개의 JSON digest와 실행/대기 0개**가 동일했다. 증거는 `.development/legacy/tmp/local-mcp-live-check.json`이다. 특정 외부 제품에 MCP 등록하거나 그 제품의 AI가 workflow를 작성·생성하는 흐름까지 검증한 결과와는 구분한다.

다음 단계는 저장·제출·소유 작업 제어·결과 참조의 실행 권한과 반환 계약이다. 현재 queue/history/output 조회에는 기록 동기화·결과 캐시 효과가 있고 output은 FileHandle이므로 읽기 전용 JSON 도구로 그대로 연결하지 않았다. Comfy의 전체 interrupt나 임의 Console 명령을 이 초기 catalog에 포함하지 않는다. Civitai 기능 전체와 최근 Composer/Assets 기능 평가도 별도 후속 범위다.
