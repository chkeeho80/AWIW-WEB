# Models 목록·상세 조회 및 코드 분리

2026-09-30의 첫 구조 개선 단계다. Models 화면의 동작과 저장된 자산 관계를 유지하면서 화면 책임과 조회 데이터를 나눴다.

## 화면 코드

| 파일 | 책임 |
| --- | --- |
| `src/models.js` | 상태, 요청 취소, 목록 갱신과 페이지 확장, 폴더 관리, 사용자 동작과 이벤트 연결 |
| `src/models-presentation.js` | 이름·분류·상태·크기 표시와 이미지·영상 미리보기의 공통 규칙 |
| `src/models-list-view.js` | 카드·목록, 분류와 폴더 탐색, 필터·진행 표시·페이지 영역 |
| `src/models-detail-view.js` | 상세 개요, 원본 메타데이터·파일·해시, 예제와 관련 자산 |

기존 `models.js`는 118,189바이트였고 분리 후 77,458바이트다. 분리는 책임과 가독성을 개선한다. 전송량 개선은 아래의 목록 JSON 응답에서 측정한다.

기존 요청 취소와 폴링, 카드·미디어 DOM 재사용, 목록 이어 보기, 선택과 파일 작업을 유지한다. 상세를 열면 전체 기록을 별도 조회하고, 이후 요약 목록 갱신이 상세 메타데이터를 덮어쓰지 않는다.

## 공통 조회 서비스와 HTTP 연결

`backend/model-queries.mjs`의 `createModelQueries`는 HTTP 객체 없이 `list(query)`와 `read(id)`를 제공한다. 현재 HTTP 경로가 두 메서드를 사용하고, 향후 API/MCP 어댑터도 같은 메서드를 호출할 수 있다. 입력 검증과 조회 결과 구성은 이 서비스에서 처리한다.

| 호출 | 결과 |
| --- | --- |
| `GET /api/models` 또는 `view=full` | 기존 전체 목록 응답 |
| `GET /api/models?view=summary` | 목록 카드에 필요한 요약 응답 |
| `GET /api/models/:id` | 기존 전체 상세 응답 |

Models 화면의 목록 요청만 `view=summary`를 사용한다. 다른 목록 소비자는 기존 전체 응답을 계속 받는다. 필터, 정렬, 페이지 범위, 총개수와 facets는 기존 Library 조회 규칙을 공유한다.

요약에는 자산 ID·원본 경로·파일 revision, 이름과 버전, 분류·가용 상태, 해시 상태, 썸네일·영상 주소와 트리거를 유지한다. 원본 메타데이터·sidecar 본문, 긴 설명, 예제 전체, Civitai 파일 전체는 상세 조회에서 제공한다.

Library는 목록용 SQL projection으로 원본 메타데이터 본문을 Node 객체로 읽지 않는다. Civitai도 한 페이지의 저장된 일치 정보를 일괄 조회하고 표시할 첫 커버만 정규화한다. 출처 우선순위 적용 후에도 최종 요약 필드 목록을 적용한다. 조회 자체는 원격 동기화와 새 활동 기록을 만들지 않는다.

손상된 메타데이터 JSON은 기존 빈 메타데이터 fallback을 유지한다. 이전 영상 캐시도 기존 이미지 정규화를 거쳐 상세와 동일한 포스터·영상 주소를 제공한다. 변경된 파일의 stale 상태와 미디어 비활성화 설정도 유지한다.

실제 화면 검증에서 트리거 전달 버튼이 없는 번역 키를 표시하던 것도 발견했다. 기존 번역인 `usePrompt`를 사용해 `Use in Prompt` / `Prompt에서 사용`으로 표시한다.

## 검증

### 실제 목록 응답

같은 로컬 데이터에서 기본 전체 응답과 요약 응답을 비교했다. 변경 전에 저장한 모델 카드 정보와도 별도 비교했다. 다섯 조건 모두 모델 ID와 순서, 경로·파일 revision, 이름·버전·분류·해시·미리보기·트리거, 총개수와 facets가 유지됐다.

| 조건 | 페이지 항목 | 전체 응답, 바이트 | 요약 응답, 바이트 | 감소 |
| --- | ---: | ---: | ---: | ---: |
| 기본 전체 자산 | 24 | 1,092,724 | 72,915 | 93.33% |
| Models 범위 | 60 | 3,251,090 | 174,148 | 94.64% |
| Models / LoRAs | 24 | 1,200,205 | 73,397 | 93.88% |
| Models / 이름순 | 24 | 1,716,293 | 73,443 | 95.72% |
| Models / 메타데이터 있음 | 24 | 1,148,859 | 74,117 | 93.55% |

전송 시간은 처음 한 번의 측정에 편차가 있어, 두 조건을 예열 후 전체/요약 순서를 번갈아 일곱 번 더 측정했다. Models 60개 중앙값은 326ms / 253ms, 메타데이터 필터 24개는 491ms / 505ms였다. 실행 중인 앱의 백그라운드 작업이 있는 소규모 측정이므로 모든 조회의 속도 개선으로 일반화하지 않는다. 필터 SQL의 비용은 후속 DB 개선 단계에서 별도로 측정한다.

비교 자료와 스크립트는 Git에서 제외된 `.development/legacy/tmp/model-query-before.json`, `.development/legacy/tmp/model-query-after.json`, `.development/legacy/tmp/model-query-timing.json`, `.development/legacy/tmp/verify-model-queries.mjs`에 있다.

### 자동 검사

- `node --test --test-concurrency=4 tests/*.test.mjs`: 3,054개 중 3,051개 통과, 환경별 검사 2개 생략, Windows 터미널 종료 검사 1개에서 제한 실행 권한의 `taskkill` 접근 거부 발생.
- 해당 `tests/comfy-terminal.test.mjs`를 일반 사용자 실행 환경에서 제한 시간을 두고 재실행: 14개 모두 통과. 재검증을 합친 전체 결과는 **3,052개 통과, 2개 생략**이다. Unix 전용 검사와 이 환경에서 만들 수 없는 파일 symlink 검사를 생략했다.
- 트리거 버튼 문구 수정 후 상세·요약 UI 검사 46개 모두 통과.
- 새 계약 검사는 공통 서비스와 HTTP의 동등성, 기존 전체 응답, 필터·페이지·facet, 손상된 JSON·이전 영상 캐시, 잘못된 직접 입력, 원격 요청·활동 기록 없이 조회되는 동작을 포함한다.
- 새 요약 UI 검사는 전체 상세 로드, 이후 목록 갱신 시 상세 보존, 영상·해시·출처·프롬프트/LoRA 전달·파일 삭제 검토 경로를 포함한다.

로그는 `.development/legacy/tmp/models-optimization-all-tests.log`, `.development/legacy/tmp/models-optimization-terminal-tests.log`, `.development/legacy/tmp/models-optimization-detail-tests.log`에 있다. 기존 터미널 구현은 이 단계에서 변경하지 않았다.

### 적용과 브라우저 확인

생성 중인 ComfyUI가 없음을 확인하고 서버에 적용했다. 실제 Models 화면에서 검색·정렬·메타데이터 필터, 카드 이름·버전·표지, 상세 설명·예제 4개·트리거, 원본 경로와 계산된 해시, 목록 복귀를 확인했다. 검증 탭의 브라우저 오류는 없었다. 검증 화면은 `.development/legacy/tmp/models-query-proof.jpg`에 저장했다.

## 다음 범위

이번 단계에는 DB 스키마·기존 데이터 이관과 외부 MCP 서버 공개가 포함되지 않는다. 모델 조회 서비스의 분리를 시작으로, 다음 단계에서 Comfy 상태 저장과 서버 lifecycle을 정리한다. 외부 API/MCP 문서는 기능과 호출 계약이 정리된 뒤 작성한다.
