# Gallery·Library 조회와 스키마 분리

2026-10-01. 자산의 기존 조회 계약을 유지하면서 DB 초기화, 목록 조회, 표시용 데이터 변환을 역할별로 분리했다. 실제 운영 목록에서 느린 조회를 측정하고, Gallery의 일부 정렬과 준비 실패 집계 경로를 개선했다.

## 코드 책임

| 모듈 | 책임 |
| --- | --- |
| `backend/library-schema.mjs` | 기존 테이블·색인·추가 컬럼, user_version 4, 중단 작업 복구와 분류 마이그레이션 |
| `backend/library-queries.mjs` | 모델 목록·상세·리소스·해시 후보 조회, 현재 파일 revision에 맞는 Civitai·provenance 증거 |
| `backend/gallery-schema.mjs` | Gallery 기본 카탈로그·컬렉션·준비 작업 스키마와 추가 컬럼 초기화 |
| `backend/gallery-queries.mjs` | 미디어 목록·폴더·컬렉션·준비 상태 조회와 기존 폴더 집계 캐시 |
| `backend/gallery-records.mjs` | 목록·상세·관련 자산이 공유하는 순수 요약 DTO 및 워크플로 플래그 |

Library·Gallery의 원본 파일 접근, 스캔·해시·준비 worker, 폴더 감시, leases, 이동·삭제 작업은 기존 서비스에 남는다. 파생 검색·presence·관계 색인의 스키마도 각 기존 모듈이 계속 관리한다.

`library.mjs`는 75,417바이트에서 54,765바이트로 줄었다. `gallery.mjs`는 현재 74,122바이트이고 새 Gallery 모듈 세 개는 각각 약 5–11KB다. 이 수치는 책임 분리의 결과이며 파일 크기 감소 자체를 속도 향상으로 해석하지 않는다.

HTTP는 같은 조회 함수를 사용한다. Gallery는 `gallery.queries`로 직접 읽기 포트를 제공하고, Library 조회 모듈은 기존 `library.listModels/getModel` 등의 서비스 메서드에 연결된다. 모델의 provider·hash 장식은 앞 단계의 `modelQueries`에서 계속 처리한다. 향후 API/MCP 어댑터가 SQL이나 파일 작업을 별도로 복제하지 않고 이 경계를 재사용할 수 있다.

Gallery 기본 스키마 초기화는 savepoint 실패 시 rollback한다. Gallery 초기 색인·캐시 검증과 Library 스키마·조회 factory 초기화 실패는 소유한 DB 연결을 닫는다. Library는 cleanup도 실패하면 두 원인을 보존한다.

## 실제로 줄인 조회 비용

폴더 선택·이름순·크기순 목록은 SQLite가 큰 메타데이터가 포함된 행을 읽고 정렬하는 실행 계획을 선택할 수 있었다. 현재는 기존 `images_presence_catalog`에서 정렬된 페이지 ID를 먼저 선택하는 MATERIALIZED CTE를 사용한다. 바깥 `CROSS JOIN`은 SQLite가 그 페이지보다 이미지 본문을 먼저 읽지 않도록 읽기 순서를 유지한다. 본문과 예전 워크플로 JSON fallback은 선택한 페이지에서만 읽는다.

Presence 필터도 같은 페이지 경계를 유지한다. 기존에 빠른 일반 최신순·오래된순은 날짜 색인 경로를 유지한다. 준비 실패 수는 전체 이미지와 준비 작업을 조인하는 대신 기존 `preparation_pending` 색인에서 실패한 작업을 먼저 고른다. 새 색인이나 집계 캐시는 추가하지 않았다.

운영 데이터 43,290개(이미지 41,638·영상 1,643·오디오 9), 모델 586개·컴포넌트 78개에서 같은 HTTP GET을 비교했다. 페이지는 60개, 초기 요청은 따로 기록하고 이어지는 5회 요청의 중앙값을 사용했다. 서버 재시작의 기존 자동 변경 확인이 진행 중인 첫 측정은 별도 보관하고, 완료된 상태에서 최종 비교했다.

| 조회 | 변경 전 | 변경 후 |
| --- | ---: | ---: |
| 등록 폴더를 선택한 이미지 최신 목록 | 709.9ms | 57.4ms |
| 이미지 이름순 | 206.7ms | 52.1ms |
| 이미지 크기순 | 276.3ms | 55.1ms |
| 이미지 전체 최신 목록 | 39.0ms | 40.3ms |
| 이미지 워크플로 있음 필터 | 308.9ms | 310.1ms |
| 모델 요약 목록 | 173.3ms | 169.9ms |
| 컴포넌트 요약 목록 | 13.0ms | 12.8ms |

같은 PC와 데이터에서 얻은 관측값이며 다른 라이브러리·저장장치의 보장값은 아니다. 워크플로 필터와 모델 목록은 이번 변경에서 큰 속도 개선이 확인되지 않았다.

실제 DB를 읽기 전용으로 분해 측정한 Library 조회에서는 family 관련 두 GROUP BY가 각각 약 74–75ms를 사용했고, `qwen` 검색은 같은 증거 필터를 여러 집계에서 반복했다. 변경 revision에 맞춘 집계 재사용은 후속 후보로 남긴다. 현재 파일 존재 여부·provider 갱신·해시 변경을 무시하는 캐시는 도입하지 않았다.

## 유지 여부와 검증

- 18가지 HTTP 조회는 모두 200이었다. 목록·페이지 순서·필터·facets·폴더 집계·준비 상태가 유지됐다. 15개 응답 본문은 바이트 기준으로 같고, 폴더 응답 3개는 기존 재시작 변경 확인의 runId·시각 필드만 제외하면 같았다.
- 실제 Gallery 43,290개 ID와 카탈로그 필드·메타데이터 signature/revision, Library 664개 ID·해시·분류, 23개 등록 폴더와 17개 컴포넌트 루트의 비교 digest가 적용 전후 같았다.
- 전체 검사: **3,101개 중 3,099개 통과, 실패 0개, 기존 플랫폼 조건 skip 2개**.
- 새 검사는 기존 schema 재실행·migration rollback·초기화 실패 DB cleanup, provider revision/provenance 증거, nonzero 준비 실패의 미디어·폴더·즐겨찾기·컬렉션 범위, 페이지 실행 계획과 캐시 무효화를 확인한다.
- 브라우저에서 이미지 폴더 선택·이름순·하위 폴더 한 항목·384px 썸네일, 영상 1,643개·오디오 9개, 모델 586개·Qwen 검색 15개, 컴포넌트 78개 표시를 확인했다. 확인한 페이지의 console error는 없었다.
- AWIW 서버에 적용했고 HTTP health 200을 확인했다. ComfyUI는 꺼져 있던 상태를 유지했다.

측정·비교 스크립트와 로그는 Git 제외 디렉터리 `.development/legacy/tmp`에 있다: `gallery-library-{before,after}.json`, `gallery-library-comparison.json`, `catalog-state-{before,after}.json`, `gallery-page-strategies.json`, `library-query-cost.json`, `gallery-library-stage-all-tests.log`.

대용량 메타데이터의 codec·저장 방식 변경, VACUUM, 원본 재생성, 외부 API/MCP 공개 및 문서 발행은 이번 범위에 포함하지 않았다. 다음 저장·읽기 정리에서도 현재 검색·presence·관계 색인이 사용하는 JSON과 revision 계약을 함께 확인해야 한다.
