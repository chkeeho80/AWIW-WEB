# Comfy 설치·업데이트 상태를 읽는 AWIW 자체 MCP

2026-10-02. AWIW MCP 0.15.0에 조회 도구 6개를 추가한다. UI/API의 기존 Comfy 관리 owner를 그대로 사용하며 MCP 프로세스에 DB·별도 스캔 엔진·관리 작업 저장소를 만들지 않는다. Comfy 자체 MCP 서버를 연결하는 기능이 아니다.

이 문서는 0.15.0 조회 단계의 기록이다. 이후 추가한 새 원격 확인과 설치 변경 권한·영수증은 [0.16.0 유지보수 기록](local-mcp-comfy-maintenance-2026-10-02.md)을 따른다.

## 도구와 조회 범위

모든 도구는 기본 read-only 카탈로그에 포함된다. 기존 12개 변경 권한 옵션은 유지하며 새 유지보수 변경 권한은 추가하지 않는다. 기본 도구는 63개, 모든 기존 변경 권한을 켜면 109개다.

| 도구 | 입력 | 결과 |
| --- | --- | --- |
| `awiw_comfy_management_read` | `environmentId`, 선택적 `offset`, `limit` | 설치 Core 버전·revision, custom nodes의 활성/비활성·버전·출처·변경 상태, 주요 라이브러리 버전, 마지막 업데이트 확인 시각/비교와 실행 보호 상태 |
| `awiw_comfy_management_jobs_list` | `environmentId`, 선택적 `status` | 해당 환경의 최근 관리 작업 최대 40개. 출력·명령·절대 경로는 제외 |
| `awiw_comfy_management_job_get` | `environmentId`, `jobId` | 같은 환경에 속하며 최근 40개 안에 남은 작업의 상태·복구/stage |
| `awiw_comfy_management_job_log_read` | `environmentId`, `jobId`, 선택적 `offset`, `limit`, `revision` | 보관된 출력의 비밀값 제거 후 텍스트 페이지. 최초 페이지 뒤에는 반환된 revision으로 이어 읽음 |
| `awiw_comfy_registry_search` | `environmentId`, `query` | 기존 Comfy Registry 검색 결과의 ID·이름·설명·작성자 요약 |
| `awiw_comfy_registry_package_get` | `environmentId`, `packageId`, 선택적 정확한 `version` | Registry 패키지와 버전 목록 또는 특정 버전·포함 노드 요약 |

설치 노드 페이지는 기본 30개, 최대 100개다. 반환된 `nextOffset`으로 이어 읽는다. `nodesTruncated`는 기존 owner의 512개 보관 상한을 나타내며 `hasMore`는 현재 페이지 이후 보관 목록에 항목이 남았다는 뜻이다. ID는 자르지 않으며 표시 텍스트를 줄인 경우 `textTruncated`를 표시한다. Registry 버전 목록은 최대 100개를 요약하며 `versionCount`/`versionsTruncated`로 제한을 알린다. 이 카운트는 원래 owner가 반환한 범위에 대한 값이고 전체 Registry 이력 보장은 아니다.

## 기존 API와 공유하는 경계

전용 GET 경로는 `/api/comfy/environments/:id/management/mcp`, `/jobs`, `/jobs/:jobId`, `/jobs/:jobId/log`, `/registry`, `/registry/:packageId`다. 뒤의 경로들은 모두 `/management/mcp` 아래에 있다. 기존 UI 관리 경로와 기본 응답은 유지한다. 임의 path·URL·명령·실행 파일·body·scope를 도구 입력으로 받지 않는다.

`getInventory`, `getJobs`, `searchRegistry`, `getRegistryPackage`를 재사용한다. 설치 정보는 현재 로컬 폴더/Git 상태를 읽고 기존 실행 여부 확인을 수행한다. 원격 업데이트 확인을 새로 실행하지 않는다. `check`가 없으면 아직 확인된 원격 비교가 없는 상태이고, 있으면 `checkedAt` 시각의 비교다. 현재 체크아웃 변경/비활성/linked/충돌 등은 기존 owner의 최신 blocker 처리와 동일하다. 목록의 설치 가능/변경 가능 표시는 MCP에서 설치를 허용한다는 뜻이 아니다.

업데이트 비교는 기존 owner의 메모리 캐시이므로 AWIW 재시작 후 `check:null`일 수 있다. 조회가 이 캐시를 채우기 위해 원격 확인을 자동으로 실행하지는 않는다.

Registry 두 도구만 기존 공식 Registry 공급자에 읽기 요청을 보낸다. 다운로드·의존성 설치·업데이트 검토·apply·진단·콘솔 실행은 없다. MCP wait를 취소해도 이미 시작한 내부 조회는 owner의 기존 timeout/lifecycle 경계에서 정리된다. 이후 호출을 종료 중인 owner에 새로 접수하지 않는다.

## 출력과 개인정보

구조화된 요약은 root/python/target/commands/repository/download URL·raw provider errors를 제외한다. 버전·상태·원인 코드와 `hasError`로 구분하며 원문 로그는 명시적 log 도구로만 읽는다. 서버 projection에 더해 MCP 경계에서도 허용 필드·응답 ID·페이지 구조를 확인한다.

로그는 기존 owner가 보관한 최대 60,000 UTF-16 code unit의 tail이다. `retainedMayBeTruncated`를 확인해야 하며 전체 파일 다운로드가 아니다. 비밀값을 전체 보관 텍스트에서 먼저 제거한 뒤 SHA-256 revision과 페이지를 만든다. offset은 UTF-16 기준이며 surrogate pair를 나누지 않는다. offset>0에는 정확한 revision이 필요하고, 다른 revision/잘린 tail/바뀐 출력은 409로 거절한다. active 작업은 `hasMore:false`여도 종료되지 않을 수 있다. 로그에는 로컬 경로나 개인 내용이 남을 수 있고, 알려진 패턴 제거가 모든 비밀 문자열을 찾아낸다는 보장은 없다. 텍스트는 지시가 아닌 원자료로 취급한다.

## 완료 범위

이번 단계는 위 6개 **조회 도구**다. 전체 Comfy MCP 또는 전체 앱의 MCP 동등성 완료가 아니다. 다음 항목과 의도적 제한은 [고정 범위 목록](mcp-coverage-checklist-2026-10-02.md)에 기록한다.

## 실행 보호와 검증

조회 경로를 기존 관리 경로 앞에서 비동기로 기다리지 않도록 분기해, UI/API 변경 요청의 즉시 잠금 동작을 유지한다. 터미널 명령·세션 생성은 비동기 busy 확인 전에 환경을 예약한다. 설치 변경은 이 예약도 busy로 인식하며, 같은 세션의 중복 명령·종료는 차단한다. 확인 실패 시 예약을 해제하고 종료 중에는 접수한 작업을 정리한다.

- 실제 공통 owner/HTTP 관리 검사 40/40 통과. 기존 즉시 잠금 기대를 유지하면서 새 조회도 같은 잠금을 관측하는지 확인했다.
- MCP 입력·응답 검사 9/9 통과. 전체 Unicode 페이지 크기, 식별자, 잘못된 응답과 로그 continuation을 검증했다.
- 공식 MCP SDK의 legacy/modern 프로토콜 검사 4/4 통과. 기본 카탈로그 63개, 기존 모든 변경 권한 조합의 카탈로그 109개를 확인했다.
- 터미널·설치 보호 검사 25/25 통과. 실제 동시 접수, 기다리는 명령/생성 예약, 실패 시 해제, 같은 세션 보호, 다른 환경 독립성, 종료 시 정리를 확인했다.

- 전체 `node --test --test-concurrency=4 --test-timeout=60000 tests/*.test.mjs`: 총 4,046개 중 4,044개 통과, 실패 0개, 환경 조건으로 2개 건너뜀. 해당 조건은 Windows 파일 symlink 생성 권한과 Unix venv 전용 검사다. 기록: `.development/legacy/tmp/comfy-management-mcp-all-final-tests-rerun.log`.
- 최종 코드를 AWIW 서버에 적용하고 실제 서버에서 공식 SDK 두 프로토콜로 6개 조회 도구를 확인했다. Core 0.37.0, 설치 노드 7개, 관리 작업·로그 각 3개를 기존 UI 응답과 대조했다. 공식 Registry의 `comfyui-impact-pack` 검색·버전 59개·8.28.3 포함 노드 요약도 읽었다. 포함 노드 100개는 상한으로 표시하며 전체 목록이라고 주장하지 않는다. 기록: `.development/legacy/tmp/comfy-management-mcp-live-check.json`.
- 재시작 전후 관리·터미널·환경·런처·Curate·Collections 상태 파일 6개와 Civitai 설정/Updates/Studio의 DB 테이블 7개를 해시·행 개수로 비교해 동일함을 확인했다. Comfy는 원래 중지된 상태를 유지했고 생성·설치·원격 업데이트 확인은 실행하지 않았다. 기록: `.development/legacy/tmp/comfy-management-mcp-before.json`, `.development/legacy/tmp/comfy-management-mcp-after.json`.
