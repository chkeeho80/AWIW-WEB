# Gallery 메타데이터 저장·복원 정리 — 2026-10-01

신규 메타데이터 준비 작업은 같은 그래프를 원문과 객체로 중복 저장하지 않는다. 원본의 `raw.workflow` / `raw.prompt`를 유지하고, 거기서 정확하게 복원할 수 있는 `workflow` / `promptGraph`만 저장 참조로 바꾼다. 화면·공통 서비스·HTTP 응답은 복원된 기존 형식을 계속 사용한다.

기존 캐시 전체를 이관하거나 DB를 비우지 않았다. reader revision을 올리지 않았고, startup·상세 조회가 기존 기록을 새 저장 형식으로 다시 쓰지도 않는다. 기존 기록은 원본 파일이 변경되어 정상 메타데이터 준비가 필요한 경우에 새 형식으로 저장될 수 있다. 이번 변경은 운영 DB 파일 자체가 바로 작아지는 작업이 아니다.

## 구현 경계

- `backend/gallery-metadata-codec.mjs`: 저장 직전 인코딩과 캐시 읽기 직후 복원. DB·파일·네트워크 작업은 하지 않는다.
- `backend/gallery-metadata.mjs`: 기존 Python 비유한 JSON 값 처리까지 포함하는 `parseGenerationJson`을 공유한다. 해석 규칙을 codec에 따로 복제하지 않는다.
- `backend/gallery.mjs`: 준비 작업의 저장과 상세·수동 모델 연결의 읽기에 codec을 사용한다. 워크플로 유무 플래그는 metadata와 같은 UPDATE에서 기록한다.
- `backend/gallery-records.mjs`: 예전 요약 플래그가 없는 캐시를 읽는 JS fallback에도 같은 복원 함수를 사용한다.

각 raw 키는 기존 정규화처럼 대소문자를 구분하지 않는 마지막 키가 기준이다. parsed raw와 캐시 그래프의 JSON 직렬화가 같을 때만 참조로 바꾸므로 그래프 속성 순서와 원문 공백·개행·Unicode까지 보존한다. raw가 객체이면 객체 형식도 유지한다. 불일치하는 그래프는 독립 객체로 남는다.

내부 표식 `__awiwGalleryMetadata`는 storage version 1과 최대 두 개의 raw 키 참조를 갖는다. 복원 후 공개 메타데이터에서는 제거된다. 표식 키의 입력 충돌은 원래 값을 escape해서 복원하고, 지원하지 않는 version·잘못된 참조는 caller fallback으로 처리한다. 일반 기록은 실제 UTF-8 크기가 줄어들 때만 작은 형식을 사용한다.

`positive`, `negative`, `parameters`, `references`, Music 설정과 tags는 기존 JSON 경로에 남는다. 검색은 이 필드만 읽고 관계 색인은 검색의 references projection을 계속 쓴다. 목록·presence SQL은 함께 저장된 작은 summary 플래그를 먼저 읽으므로 큰 그래프를 복원하지 않는다. 기존 SQL trigger·색인·스키마 변경은 필요하지 않았다.

복원은 `gallery.detail` 서비스 경계에서 끝난다. 원문 표시·메타데이터 JSON export·주석·프롬프트 remix·Comfy 워크플로/API graph 열기·음악/라디오 설정 재사용·Civitai Studio는 기존 데이터 형식을 사용한다. 향후 API/MCP도 저장 표식을 직접 해석하는 대신 같은 서비스 경계를 재사용할 수 있다. 외부 MCP listener나 공개 문서 발행은 추가하지 않았다.

## 운영 캐시의 제한된 표본 측정

운영 DB는 적용 전 약 7.01GB였다. 읽기 전용 연결과 기존 presence/media 색인으로 최대 24개를 선택했고, 실제 표본은 23개였다. 큰 메타데이터 전체를 스캔하거나 DB를 복사하지 않았다. 표본 변환은 메모리에서만 수행했다.

| 표본 종류 | 개수 | 메타데이터 저장 바이트 절감 |
| --- | ---: | ---: |
| 이미지, 두 그래프 포함 | 8 | 45.792% |
| 이미지, workflow만 포함 | 3 | 34.768% |
| 이미지, 그래프 없음 | 4 | 0% |
| 영상 | 4 | 41.249% |
| 오디오 | 4 | 38.803% |
| 합계 | 23 | **41.995%** |

합계는 **4,666,072 → 2,706,561바이트**, 1,959,511바이트 감소였다. 23개 모두 encode/decode 후 JSON 직렬화가 원래 객체와 같았다. 한 번의 측정에서 합계 encode 43.991ms·decode 8.863ms였다. 이는 표본 관측값이며 전체 DB의 예상 절감률·여러 PC의 성능 보장·HTTP 속도 개선 수치가 아니다. 전체 DB의 기존 중복 제거와 물리적 공간 회수는 백업·중단 후 재개·호환성 검증을 갖춘 별도 이관으로 남긴다.

## 검증과 적용

- 새 codec 검사 11개: 원문·키 순서·키 충돌·nonfinite 값·작은 기록·불일치 그래프·손상 참조·입력 불변성.
- 새 서비스 검사 4개: 실제 CRC PNG 준비/저장/복원, 상세 보기 전 배지·presence·검색·모델 관계, 편집 원본 바이트, 주석/reset, 수동 모델 연결/해제, 기존 plain JSON과 작은 형식이 섞인 cache 재시작. 반복 상세 조회는 원본 파일을 다시 열지 않고 두 저장 본문을 바꾸지 않았다.
- 전체 검사: **3,116개 중 3,114개 통과, 실패 0개, 기존 플랫폼 조건 skip 2개**.
- 적용 전후 상세 응답 9개는 JSON 본문 digest·크기가 같았다. 목록·검색·필터 18개는 모두 내용을 유지했고, 15개는 본문 digest가 같았다. 폴더 응답 3개는 정상 재시작 변경 확인의 runId·시각 필드만 달랐다. 27개 route 모두 HTTP 200이었다.
- Gallery 43,290개 카탈로그·signature/revision, Library 664개 카탈로그·해시·분류, 등록 폴더 23개·컴포넌트 루트 17개 digest가 같았다. 표본 23개의 저장 metadata TEXT·signature·revision도 바뀌지 않았다. 전체 7GB 본문을 checksum한 검사는 아니다.
- 브라우저에서 이미지 상세·워크플로/API graph 버튼·생성 파라미터·원본 필드 표시를 확인했고 console error는 없었다. 실제 GPU 재생성과 export 파일 다운로드는 하지 않았다.
- AWIW 서버에 적용하고 health HTTP 200을 확인했다. ComfyUI는 꺼져 있던 상태를 유지했다.

근거는 Git 제외 `.development/legacy/tmp`의 `gallery-metadata-stage-{sample,before,after,comparison,codec,groups,response-diffs}.json`, `catalog-state-metadata-stage-{before,after}.json`, `gallery-metadata-stage-all-tests.log`에 있다. `.development/legacy/tmp/gallery-metadata-sample.mjs`로 제한된 표본과 응답 비교를 재실행할 수 있다.

다음 구조 정리 대상은 Video 등 큰 화면 모듈의 순수 데이터·표시·controller 책임 분리다. 기존 기록 일괄 이관·VACUUM·외부 Upscale 정리·새 기능 구현은 이 단계에 포함하지 않았다.
