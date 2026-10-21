# Civitai Curate 공통 작업과 저장·복구 정리

## 범위와 파일 책임

기존 Search 다음 단계로 Curate의 피드·컬렉션 목록, 필터 조회, 캐시 복원, 이미지 상세·관련 모델을 정리했다. 최근 Composer·Assets는 이번 범위에서 제외한다.

- `backend/civitai-curate.mjs`: 서비스 조립, 공통 작업, 콘텐츠 등급 및 종료 경계.
- `backend/civitai-curate-http.mjs`: 기존 주소·method를 공통 작업으로 연결.
- `backend/civitai-curate-library.mjs`: 피드·선택·즐겨찾기·캐시·카탈로그의 원자적 저장과 복원.
- `backend/civitai-curate-rules.mjs`: 선택자 검증, 조건 정규화와 프롬프트 필터.
- `backend/civitai-curate-images.mjs`: 공급자 메타데이터·모델 참조·이미지 표시 데이터.
- `backend/civitai-curate-resources.mjs`: 선택한 이미지의 관련 모델 확인과 제한된 원격 조회.
- 기존 queries/provider/buffers 모듈: 다중 소스 병합, 요청 공유, 취소, 디스크 버퍼.
- `backend/civitai-collections.mjs`: Civitai 이미지 컬렉션 검증·등록·조회와 캐시.

기존 main 모듈의 helper export, HTTP 주소, JSON 파일 형식은 유지한다. 외부 MCP 서버를 배포한 작업은 아니며, HTTP와 향후 도구 호출이 같은 검증·저장·조회 작업을 사용할 수 있게 내부 경계를 만든 것이다.

## 호출 계약

`createCivitaiCurate(...).operations`는 고정된 21개 작업이다. 입력 객체를 접수할 때 복사하고, 결과도 저장 상태에서 분리한다. 모든 호출은 Promise를 반환한다. 두 번째 인자 `{signal}`로 조회를 취소할 수 있다. 이미 접수한 파일 변경은 저장 완료까지 정리하며, 응답이 끊겼다고 저장된 변경을 되돌리지는 않는다.

| 작업 | 입력 | 기존 HTTP |
| --- | --- | --- |
| listFeeds | `{}` | GET/HEAD feeds |
| saveFeed | name, rules, 선택적 id/revision/mature | POST feeds |
| selectFeed | id 또는 null | POST selection |
| setFavorite | feedId, favorite | POST feeds/:id/favorite |
| addCreator | feedId, username, 선택적 userId | POST feeds/:id/creators |
| removeFeed | feedId | DELETE feeds/:id |
| readFeedCache | feedId | GET/HEAD feeds/:id/cache |
| queryFeed / startFeedQuery | feedId 또는 rules, limit, cursor, refresh | POST query, background 분기 |
| getFeedQuery / cancelFeedQuery | jobId | GET/HEAD 또는 DELETE queries/:id |
| getCatalog | `{}` | GET/HEAD catalog |
| searchCreators | query | POST creators |
| findResources | identity | POST resource |
| resolveImageResources | references, 선택적 imageId/remote | POST resources |
| listCollections | `{}` | GET/HEAD collections |
| registerCollection | identity | POST collections/register |
| searchCollections | query, sort, cursor | POST collections/search |
| queryCollection | collectionId, limit, cursor, refresh | POST collections/:id/query |
| readCollectionCache | collectionId, 선택적 mature | GET/HEAD collections/:id/cache |
| unregisterCollection | collectionId | DELETE collections/:id |

모든 HTTP 경로 앞에는 `/api/civitai/curate/`가 붙는다. 컬렉션 등록 해제는 로컬 등록을 제거하며 Civitai 원본에는 쓰기 요청을 보내지 않는다. 콘텐츠 등급 선택은 기존 공통 정책을 적용한다.

## 확인한 문제와 변경

1. 피드 저장 promise가 한 번 실패하면 다음 저장과 종료까지 실패하던 문제를 고쳤다. 변경을 별도 초안에 적용하고 파일 교체 성공 후 상태를 공개한다. 실패한 편집·즐겨찾기·삭제는 화면 상태나 피드 revision을 바꾸지 않으며 재시도할 수 있다.
2. 컬렉션 등록·해제·캐시도 저장 실패 시 메모리에만 반영되던 문제를 같은 방식으로 고쳤다. 캐시만 저장할 때는 실행 중 조회가 참조하는 등록 항목 identity를 유지한다.
3. 직접 호출의 입력·결과 변조가 이후 저장에 섞이지 않도록 했다. 동시 creator 추가는 최신 저장 조건에 병합하고, 오래된 편집 revision은 기존처럼 409로 거부한다.
4. 피드 조회 캐시를 쓰기 직전 현재 피드 revision과 조건을 다시 확인한다. 오프라인 fallback에는 요청한 limit을 적용하되 다음 페이지에서 limit을 바꾸는 동작은 유지한다.
5. foreground 조회의 요청 취소를 공급자까지 전달한다. 종료는 진행 중 작업을 취소하고 늦은 응답·저장을 정리한 뒤 완료한다. API key 변경은 피드뿐 아니라 컬렉션과 관련 모델 캐시·세션도 무효화한다. 캐시 초기화에 실패하면 성공적으로 재시도할 때까지 이전 인증 환경의 피드 캐시·조회 결과를 사용하지 않는다.
6. 초기 피드 목록을 못 읽었을 때 이미지 조회로 오류를 지우던 Retry를 별도 `Retry library`로 고쳤다. 실제 목록을 다시 읽으며, 작성 중 조건과 저장 선택은 보존한다.
7. 컬렉션 등록 해제 시 잘못된 snapshot key를 지우던 문제를 고쳤다. 재등록하면 이전 이미지 대신 새 조회를 실행하고, 해제 요청이 실패하면 현재 목록과 이미지를 유지한다.

조회 쪽의 기존 요청 공유·동시 실행 한도·버퍼 제한·다중 소스 순서는 유지한다. 성능 향상 비율이나 생성 속도를 측정한 작업은 아니며, 줄인 반복 조회와 고친 저장·복구 결함을 구분한다.

## 검증

2026-10-01에 수정한 서버를 적용하고 다음을 확인했다.

- 전체 검사 `node --test --test-concurrency=8 tests/*.test.mjs`: 3,362개 중 3,360개 통과, 실패 0개, 조건부 건너뛰기 2개. 실행 시간 약 64.6초. 로그는 로컬 `.development/legacy/tmp/civitai-curate-all-tests.log`에 남겼다.
- 이번 회귀 검사 48개를 추가했다. 원자적 저장 실패와 재시도, 동시 수정, 오래된 revision, 직접 호출·HTTP의 21개 작업 동작 일치, 연결 종료 시 upstream 취소, 인증 변경 시 캐시 초기화 실패와 재시도, 초기 목록 복구와 작성 중 조건 보존, 컬렉션 해제·재등록 경합을 검사했다. 변경한 모듈 문법 검사와 `git diff --check`도 통과했다.
- 실제 Curate 화면에서 기존 피드의 조건 복원, 캐시 24장 표시 후 새 조회, 이미지 상세의 프롬프트·생성 설정·관련 모델 표시, 등록 컬렉션 24장 복원을 확인했다. 브라우저 오류는 없었다. 확인용 탭의 임시 선택은 원래 피드·컬렉션 선택으로 되돌렸다.
- 운영 자료를 전후 읽기 전용 요약으로 비교했다. 피드 1개와 등록 컬렉션 1개, 선택한 피드, 콘텐츠 등급, Civitai 설정 3개, jobs 3개, 모델 match 587개가 보존됐다. 기존 피드에 없던 즐겨찾기 값은 `favorite:false`로 명시됐으며, 이 기본값 추가를 제외한 피드 내용은 동일했다. 이미지 캐시와 카탈로그 갱신 시각은 화면 조회에 따라 정상 갱신됐다.
- AWIW 서버 재시작 후 저장된 `MyComfyUI` 프리셋을 다시 실행했고 준비 완료 및 생성 대기열 0건을 확인했다. 이번 작업에서는 모델 다운로드나 미디어 생성을 실행하지 않았다.

실패·재등록·취소 경합은 격리된 fixture를 사용했다. 실제 사용자 피드나 컬렉션을 삭제하거나 Civitai 원본을 변경하지 않았다. 화면 확인 캡처는 로컬 `.development/legacy/tmp/civitai-curate-verified.png`에 남겼다.
