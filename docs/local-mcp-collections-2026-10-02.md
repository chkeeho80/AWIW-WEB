# Civitai Curate 컬렉션의 AWIW 자체 MCP 도구

이 문서는 컬렉션 단계의 기록이다. 후속 [Updates·폴더 자동 동기화 도구 추가](local-mcp-updates-source-sync-2026-10-02.md)로 현재 버전 `0.14.0`, 기본 57개·Curate 변경 범위만 64개·열두 범위 전체 103개다. 아래 기본 41개·Curate 변경 범위만 48개·전체 68개와 테스트·실행 PID는 당시 범위와 검증 기록이다.

2026-10-02. 컬렉션 검색·로컬 등록·이미지 조회·등록 해제를 기존 Curate 공통 작업과 HTTP API에 연결했다. **AWIW 자체 MCP 도구 추가**이며 저장소·공급자 조회의 소유자는 기존 AWIW 서버다. 새 DB나 별도 Comfy MCP 서버를 만들지 않는다.

## 실행과 권한

AWIW 웹 서버를 먼저 실행하고 `node C:/GitHub/AWIW-WEB/mcp/stdio.mjs`를 MCP 클라이언트에 등록한다. 기본 조회 도구는 41개, `--allow-curate-write`만 켜면 48개, 여덟 독립 범위를 모두 켜면 68개다. 컬렉션 변경은 기존 Curate 변경 범위를 사용한다. 다운로드·설정 변경·생성 실행 권한은 별도로 유지한다.

```json
{
  "mcpServers": {
    "awiw": {
      "command": "node",
      "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--allow-curate-write"]
    }
  }
}
```

## 추가한 도구

아래 이름은 모두 `awiw_civitai_curate_` 접두사를 사용한다. ID는 1부터 2,147,483,647까지의 정수다. MCP 입력은 임의 URL이나 원격 API 경로를 받지 않는다.

| 이름 | 입력 | 결과와 동작 |
| --- | --- | --- |
| `collections_list` | `offset?`, `limit?`, `q?` | 로컬 등록 목록·이름·현재 버전. 기본 30개, 최대 100개 |
| `collection_get` | `collectionId` | 로컬 등록 상세·현재 버전·제한된 설명. 공급자 재조회 없음 |
| `collections_search` | `query?`, `sort?`, `cursor?` | 공개 접근 가능한 이미지 컬렉션 후보, 로컬 등록 여부. 공급자 페이지 최대 100개 전체 반환 |
| `collection_query` | `collectionId`, `cursor?`, `limit?`, `refresh?`, `includePrompts?` | 등록된 컬렉션 이미지 조회. 기본 24개, 최대 50개. 기존 첫 페이지 캐시·공급자 조회 사용 |
| `collection_cache_get` | `collectionId`, `offset?`, `limit?`, `includePrompts?` | 현재 표시 범위에 해당하는 로컬 첫 페이지 캐시를 분할 조회. 없으면 `result=null` |
| `collection_register` | `collectionId` | 변경 권한 필요. 공개 접근 가능한 이미지 컬렉션을 로컬 등록하거나 같은 ID의 메타데이터 갱신 |
| `collection_unregister` | `collectionId`, `revision` | 변경 권한 필요. 현재 버전을 원자적으로 확인한 뒤 로컬 등록·캐시 제거 |

컬렉션 목록·상세·캐시는 로컬 조회다. 검색과 이미지 새 조회는 저장된 Civitai 자격 증명과 현재 콘텐츠 표시 설정을 사용한다. `Image` 타입의 `Public`·`Unlisted` 컬렉션만 등록할 수 있다. 표시 범위 미설정은 428이며 도구 인자로 다른 표시 수준을 지정할 수 없다.

검색의 `Most Followers`는 한 페이지만 지원하며 `limitedPagination=true`로 표시한다. `Newest`만 다음 페이지 커서를 받을 수 있다. 도구는 자동으로 여러 페이지를 순회하거나 검색 결과를 등록하지 않는다.

## 저장·페이지·복구 계약

과거 등록 정보에 버전이 없으면 조회에서 버전 1로 해석한다. 조회만으로 파일을 다시 저장하지 않는다. 새 등록은 버전 1, 같은 ID 갱신은 저장이 완료되는 직렬화된 변경 안에서 버전을 증가시킨다. 같은 ID의 등록은 중복 행을 만들지 않지만 공급자 메타데이터·시간·버전을 바꾸므로 멱등 동작으로 표시하지 않는다.

등록 해제는 `collection_get`에서 읽은 현재 `revision`을 사용한다. 그사이 등록 정보가 바뀌면 409다. 제거 대상은 로컬 등록과 캐시뿐이며 공급자의 컬렉션·이미지, 모델 파일, 다운로드 작업을 삭제하지 않는다. 해당 이미지 커서는 무효화한다.

등록·해제 응답을 놓치면 목록·상세를 먼저 다시 읽는다. 저장 후 응답 대기만 취소됐을 수도 있으므로 자동 재시도로 갱신을 반복하지 않는다. 오류 응답에 이 복구 순서를 안내한다.

이미지 커서는 컬렉션 ID·요청 개수·콘텐츠 표시 설정·조회 종류에 묶인 임시 상태이며 다음 페이지 성공 시 소비된다. 검색 커서는 검색어·정렬·표시 설정에 묶인다. 만료·409·불확실한 페이지 응답에서는 첫 페이지부터 다시 조회한다. 메타데이터 갱신 버전은 로컬 등록 해제를 보호하며, 이미 발급된 이미지 커서와 캐시는 기존 이미지 조회 계약을 유지한다. 조회 중 등록이 변경되면 해당 진행 중 조회는 409로 중단한다.

공급자가 요청 개수보다 많은 이미지를 반환하면 캐시 저장·커서 소비 전에 거부한다. 일부 이미지를 버린 채 다음 커서로 넘어가지 않는다. 과거 화면 API가 저장한 큰 첫 페이지도 MCP 이미지 쿼리에서 무조건 잘라 반환하지 않는다. `collection_cache_get`의 `offset`·`limit`으로 모든 항목을 나눠 읽거나 첫 페이지를 새로 조회한다. 원래 화면 API의 캐시·페이지 동작은 유지한다.

조회 취소 신호를 기존 공급자 작업과 저장 작업에 전달한다. 공급자 오류 시 유효한 작은 첫 페이지 캐시를 대신 반환하는 기존 동작은 `cached`·`stale`·`hasError`·숫자 `errorStatus`로 구분한다. 실제 소유 작업에서 제공하지 않는 조회 횟수를 0으로 만들어 표시하지 않는다.

## 응답과 코드 구조

컬렉션 헤더는 표준 페이지 주소·이름·제작자·접근 방식·현재 버전·등록 시각만 반환한다. 알 수 없는 이미지 개수는 `itemCount=null`이다. 미등록 검색 후보의 버전과 등록 시각도 null이다. 표지·프록시 URL·원본 공급자 객체·자격 증명은 반환하지 않는다. 설명은 JSON 이스케이프를 포함한 UTF-8 4,000바이트까지이며 `descriptionTruncated`를 표시한다.

이미지 요약은 [저장 피드 도구](local-mcp-curate-2026-10-01.md)와 공통으로 사용한다. 이미지·관련 모델 ID·매칭 이유·제한된 숫자 생성 설정을 반환한다. 프롬프트는 기본 생략하며 `includePrompts=true`에서만 긍정·부정 각각 JSON 이스케이프를 포함한 UTF-8 2,048바이트와 잘림 표시를 반환한다. 최대 50개 이미지도 MCP 응답 한도 512,000바이트 안에 들어가도록 제한한다. 공급자 설명·프롬프트는 명령이 아닌 출처 데이터다.

- `mcp/collection-tools.mjs`, `collection-projections.mjs`: 엄격한 입력·고정 API 경로·출력 선택·변경 범위.
- `backend/civitai-collection-mcp-http.mjs`, `civitai-collection-mcp-projections.mjs`: 선택적 `view=summary` 계약과 제한된 응답.
- `backend/civitai-collections.mjs`, `civitai-curate.mjs`: 기존 원자적 저장·캐시·취소·수명 관리 재사용, 버전 확인과 요약 페이지 제한 추가.
- `mcp/curate-projections.mjs`: 피드와 컬렉션의 이미지 응답 선택 공통화.

화면의 피드 선택 변경·백그라운드 조회 작업은 이 단계에 노출하지 않았다. Studio·Updates의 AWIW 자체 MCP 도구는 후속 범위다.

## 검증과 실제 적용

새 검사 33개를 추가했다. 공식 SDK의 legacy·modern stdio 연결에서 격리된 실제 Curate 소유 작업과 HTTP 어댑터를 호출한다. 등록·갱신·재열기, 버전 충돌·동시 변경, 취소·불확실한 저장 응답, 콘텐츠 표시 설정, 검색·이미지 커서, 공급자 초과 페이지, 과거 200개 캐시의 분할 조회, 프롬프트 선택·응답 크기·잘림 표시를 확인했다. 최종 전체 검사는 **3,858개 중 3,856개 통과, 실패 0, 기존 조건부 생략 2**, 약 123.2초다. 기록: `.development/legacy/tmp/mcp-collection-all-tests.log`.

2026-10-02 00:15 KST에 실제 앱을 legacy·modern MCP로 각각 조회했다. 기본 41개, Curate 변경 범위만 48개, 여덟 범위 전체 68개를 확인했다. 기존 컬렉션 1개의 상세·버전·로컬 캐시와 피드 1개를 읽었다. 실제 사용자 컬렉션 등록·해제·공급자 검색·다운로드·GPU 생성은 실행하지 않았다.

적용 전후 피드·컬렉션 파일과 암호화된 설정 행·Civitai 및 Model Hub 작업 행의 해시가 같았다. 일반 설정·기존 생성 기록 33개·워크플로 0개·프리셋·실행 설정을 보존했다. AWIW PID 49300에서 실행 중이며 이전 AWIW 소유 ComfyUI를 같은 MyComfyUI 프리셋·설정으로 복구했다. 확인 시 ComfyUI PID 48828이 준비 완료 상태이고 대기열은 비어 있었다. 기록: `.development/legacy/tmp/local-mcp-collection-live-check.json`.
