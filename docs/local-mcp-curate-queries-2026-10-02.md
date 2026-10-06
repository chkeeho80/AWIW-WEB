# Curate 조건 조회·백그라운드 작업·이미지 리소스

2026-10-02. 기존 Curate 화면의 저장 전 조건 조회, 백그라운드 조회와 이미지 리소스 확인을 **AWIW 자체 API/MCP**로 제공한다. Comfy 자체 MCP를 연결하는 작업이 아니다.

## 공통 서비스와 호출 범위

기존 `createCivitaiCurate`의 26개 작업과 화면 API를 유지한다. 새 요약 작업은 같은 query engine, 임시 작업 Map, provider page buffers, 저장 피드와 리소스 resolver를 사용한다. 별도 피드 저장소·Task 실행기·이미지 인덱스·영속 작업 ledger를 추가하지 않는다. 입력 검증, 요약 출력, HTTP와 MCP 방어 projection은 목적에 맞는 파일로 나눈다.

| AWIW MCP 도구 | HTTP 계약 (`view=summary`) | 범위 |
| --- | --- | --- |
| `awiw_civitai_curate_rules_query` | POST `/api/civitai/curate/conditions/query` | 기본 읽기. 저장하지 않은 명시적 조건으로 foreground 조회 |
| `awiw_civitai_curate_query_get` | GET `/api/civitai/curate/queries/:jobId` | 기본 읽기. MCP로 시작한 임시 작업의 진행과 결과 한 페이지 |
| `awiw_civitai_curate_image_resources_resolve` | POST `/api/civitai/curate/resources`, `{imageId}` | 기본 읽기. 현재 콘텐츠 등급으로 실제 이미지 ID 확인 후 모델 링크 보강 |
| `awiw_civitai_curate_query_start` | POST `/api/civitai/curate/queries` | 독립 `--allow-curate-queries`. 연결 종료 후에도 진행할 수 있는 조회 시작 |
| `awiw_civitai_curate_query_cancel` | DELETE `/api/civitai/curate/queries/:jobId`, `{}` | 같은 독립 권한. 해당 MCP 작업만 취소 요청 |

기존 foreground provider 조회가 기본 읽기에서 가능했던 것과 동일하게 조건 조회·이미지 보강도 기본 읽기로 제공한다. 백그라운드 시작·취소 권한은 피드 편집, 컬렉션 등록, Task 제어, Studio 전송 권한과 독립적이다. MCP 도구 discovery는 HTTP·provider 요청을 하지 않는다. HTTP API는 기존 로컬 앱 연결 보호를 사용하며 MCP의 CLI flag를 HTTP 인증으로 취급하지 않는다.

조건은 작성자·모델 리소스·베이스 모델 각각 최대 8개, 포함·제외 검색어 각각 최대 12개다. 작성자는 `{username,userId?}`, 모델은 `{kind:'model',modelId,...}` 또는 `{kind:'version',modelVersionId,modelId?,...}`로 명시한다. 최대 512개 조합을 기존 lazy-stream 조회로 처리한다. 빈 조건의 의미, 정렬·기간, 병합·중복 제거·로컬 프롬프트 필터는 기존 화면과 같다. 저장하지 않은 조회는 피드·선택 상태·저장 피드 캐시를 만들지 않는다. 기존 UI의 더 큰 legacy 피드는 보존하며 새 요약 계약 한도를 넘으면 일부 조건으로 잘라 실행하지 않고 거부한다.

`limit`은 기본 24, 최대 50이다. provider cursor나 임의 URL을 받지 않는다. AWIW가 반환한 `curate_<UUID>`만 다음 페이지에 사용한다. cursor는 조건·피드 버전·등급 선택에 묶인 임시 값이며 성공하면 소비된다. 다음 페이지 응답을 잃었거나 409가 나면 최초 페이지에서 다시 조회한다. 자동 페이지 탐색이나 자동 재실행은 없다.

## 백그라운드 영수증과 복구

시작 입력은 새 의도를 구분할 `requestId` 소문자 UUID와 **저장된 `feedId`+현재 `feedRevision` 또는 명시적 `rules` 중 하나**다. `cursor`, `limit`, `refresh`를 지정할 수 있다. 저장된 피드에 수동 조건을 덮어쓰거나 콘텐츠 등급을 override할 수 없다.

작업 ID는 `query_<requestId>`다. 기존 Map 안에 같은 ID가 남아 있고 정규화된 조건·버전·등급 선택이 같으면 재호출은 기존 영수증만 반환한다(`reused=true`). 다른 의도는 409다. 중복 시작과 페이지 예약은 provider 요청 전에 검사한다. 별도의 영속 ledger를 만들지 않으므로 **이 보장은 유지된 임시 기록 안에서만 유효하다.**

영수증은 `running`·`done`·`failed`, 진행 수, `ephemeral=true`, `expiresAt`, `cancelRequested`, `canCancel`, 안전한 `issueCode`와 선택적 결과를 반환한다. 실행 중에는 `expiresAt=null`이다. 동시에 최대 8개를 실행하고 최대 32개 기록을 유지하며, 완료 후 10분이 지나거나 capacity로 퇴출되면 사라진다. 실행은 최대 15분이다. 앱 재시작·설정 캐시 reset도 작업을 제거한다.

시작 응답을 놓치면 원래 요청 ID로 `query_get`을 확인한다. 404는 이전에 조회가 실행되지 않았다는 증거가 아니다. 만료·reset·재시작 후 동일 ID를 다시 시작하면 새 조회가 될 수 있으므로 불확실한 요청을 자동 재시도하거나 새 UUID로 바꾸지 않는다. 이미 수락된 작업은 호출 연결의 취소만으로 중지되지 않는다.

취소는 MCP로 만든 해당 작업에만 적용한다. `cancelRequested=true`는 중지 요청을 기록했다는 뜻이며 provider 종료 완료 증거가 아니다. 완료된 작업은 취소해도 유지한다. UI에서 만든 작업, 일반 Tasks와 Comfy 프로세스를 이 도구로 제어하지 않는다. 등급 또는 저장 피드 버전이 바뀌면 이전 결과는 409로 거부한다.

결과 읽기는 `offset` 0~50, `limit` 1~50(기본 24)로 나눈다. `total`·`hasMore`가 현재 임시 결과의 크기를 표시한다. 실행 중 partial 결과는 갱신될 수 있으므로 일관된 전체 결과를 원하면 완료 후 읽는다. 시작 영수증의 결과는 생성 요청의 `limit`을 사용한다.

## 이미지 보강과 출력 제한

이미지 보강은 positive numeric `imageId` 하나만 받는다. caller의 리소스·hash·파일명·경로·URL·원시 generation metadata를 신뢰하지 않는다. 고정 `/api/v1/images` 조회에서 정확한 ID와 이미지 유형, 현재 콘텐츠 등급을 확인한 뒤 그 이미지의 리소스만 기존 resolver에 전달한다. 없는 ID·다른 ID·현재 등급에서 숨긴 이미지는 404, 잘못된 provider page는 502다. 확인한 이미지에 연결 정보가 없으면 기존 public image-page fallback을 사용할 수 있다.

선택한 이미지의 정규화된 참조는 최대 40개, 미확인 identity의 원격 보강은 최대 8개다. `referenceCount`는 이 제한 안에서 정규화된 개수이며, `referenceLimitReached=true`이면 40개 제한에 도달해 원본에 더 있을 수 있다. 로컬 후보는 참조마다 최대 8개와 전체 후보 수·truncation flag를 반환한다. 로컬 존재는 다시 확인하고 현재 등급 선택에 묶인 원격 정보는 최대 10분 캐시에서 재사용할 수 있다. 등급·credential reset·취소·종료 경합 후 늦은 응답은 재사용하지 않는다.

결과는 typed 모델/버전/hash 참조, 로컬 asset ID·confidence·짧은 근거, provider 모델/버전 이름만 제공한다. 경로·파일명 필드·preview/download URL·원시 metadata·provider 오류는 제외하고 경로·credential 형태의 label은 비운다. label은 JSON escaping을 포함한 byte 한도를 사용한다. 원격 조회로 기존 공통 provider 캐시가 갱신될 수 있으나 다운로드·Assets 수정·이미지 생성은 요청하지 않는다.

조회 결과의 프롬프트는 기본 제외한다. foreground 또는 `query_get`에서 `includePrompts=true`를 명시하면 positive/negative 각각 최대 2,048 JSON byte와 truncation flag를 반환한다. canonical Civitai image-page URL은 ID에서 만들어 제공하며 signed media URL은 반환하지 않는다. 이미지 리소스 보강은 프롬프트를 반환하지 않는다.

## 검증

- 새 backend 30개(조회 작업 19·이미지 리소스 11)와 공식 SDK를 사용한 MCP 10개가 통과했다. 동시 request ID 재사용, cursor 예약·소비, 완료 후 피드 버전 변경, 같은 mask의 등급 revision 변경, 원격 응답·취소·reset·종료 경합, provider 오류·호출 응답 유실·작업 한도·만료·재시작과 출력 제한을 확인했다.
- MCP 버전은 `0.23.0`이다. 기본 도구 81개, `allowCurateQueries`만 활성화하면 83개, 전체 독립 권한을 활성화하면 155개다. 독립 권한 21개의 단독·쌍·전체·각 제외 등 254조합을 검사했다. 새 조회 제어는 정확히 `true`인 해당 권한으로만 열리고 discovery에는 HTTP 호출이 없었다.
- 전체 회귀는 `node --test --test-concurrency=4 tests/*.test.mjs`: **4,359개 중 4,356 통과·실패 0·기존 환경 skip 3**, 약 134.49초다. skip은 기존 symlink 지원/권한 차이 세 건이다. 로그는 `.development/legacy/tmp/curate-query-all-tests.log`에 있다.
- 정상 종료 후 AWIW 서버에 적용했다. ComfyUI는 중지 상태를 유지했다. 실제 공식 SDK legacy·modern 연결에서 기본 81개와 독립 권한 83개 등록, 기존 피드 1개와 로컬 캐시 이미지 24개 읽기, 없는 임시 영수증 404, 잘못된 HTTP 입력 3건 400을 확인했다. 실제 provider 조회·피드 쓰기·다운로드·이미지 생성은 하지 않았다. 검증 스크립트가 최초 HTTP 요청의 필수 AWIW 헤더를 빠뜨려 403을 받았고, 기존 보호 규칙에 맞춰 헤더를 추가한 재검증은 통과했다.
- Comfy 및 Civitai 상태 JSON 6개와 settings/Updates/Studio SQLite 8개 테이블의 개수·내용 hash, 첨부 목록을 적용 전후 비교해 일치함을 확인했다. 모든 생성/취소/provider 동작 테스트는 격리된 state와 fake provider를 사용했다. 기존 사용자 피드·게시물·Gallery/Comfy 작업은 변경하지 않았다.

주요 검증 파일은 `tests/civitai-curate-query-tools.test.mjs`, `tests/civitai-curate-resource-summary.test.mjs`, `tests/mcp-curate-query-stdio.test.mjs`다. 실제 연결과 보존 검증은 `.development/legacy/tmp/curate-query-live.mjs`, `.development/legacy/tmp/curate-query-preservation.mjs`에 남겼다. 기존 Curate 화면과 Collections의 관련 회귀도 통과했으며, 브라우저 선택 상태나 유보한 Composer·Assets의 전용 흐름까지 완료한 것으로 취급하지 않는다.
