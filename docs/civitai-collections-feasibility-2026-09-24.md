# Civitai 공개 컬렉션 활용 검토

확인일: 2026-09-24. Hub 연동은 제외한다. 이번 작업은 읽기 전용 조사이며 제품 코드와 사용자 컬렉션·피드는 변경하지 않았다.

## 직접 확인한 범위

- 공식 `GET /api/v1/collections`는 공개 컬렉션 이름 검색과 최신순·팔로워순 목록을 지원한다. 이름, 설명, 종류, 작성자, 항목 수, 조회 가능한 표지 정보를 받을 수 있다.
- 익명으로 팔로워순 3개를 실제 조회했다. 모델 컬렉션 `9677464`는 `Nova Series`, 항목 수 33개로 반환됐다.
- 해당 컬렉션의 `GET /api/v1/collections/9677464`를 실제 조회했다. 이름, 설명, 종류, 작성자, 태그 등이 반환되며 내부 모델 ID 목록은 포함되지 않았다.
- 공식 컬렉션 REST는 공개 컬렉션만 제공한다. 개인 API 키를 넣어도 비공개 컬렉션을 읽는 방식이 아니다.
- 공식 이미지·모델 REST 문서에는 컬렉션 내용 조회를 위한 `collectionId`가 없다. 임의의 쿼리 값을 붙이고 응답이 온다는 이유만으로 컬렉션 필터가 적용됐다고 판단하지 않는다.
- 공식 사이트 소스에서 사용하는 `model.getAll`에 공개 컬렉션 ID와 작은 조회 개수를 넣어 인증·쿠키·Origin 헤더 없이 요청한 결과 HTTP 401과 공개 API 사용 안내가 반환됐다. 따라서 내부 경로가 존재한다는 것만으로 AWIW에서 내용 열람이 검증됐다고 말할 수 없다. 정상 인증 방식의 내용 조회는 아직 검증하지 않았다.
- 사이트는 이미지에 `image.getInfinite`, 모델에 `model.getAll`, 게시물에 `post.getInfinite`, 기사에 `article.getInfinite`의 컬렉션 조건을 사용한다. 이들은 외부용 REST와 구분되는 내부 통신이다.
- 홈페이지 추천 컬렉션은 `homeBlock` 내부 기능에서 별도의 추천 후보군을 순환해 표시한다. 공개 REST의 팔로워순 목록과 동일하지 않다. 추천 후보군 전체의 관리용 조회는 운영자 전용이므로 외부 연동 대상으로 삼지 않는다.

## 제품 방향 제안

1. **컬렉션 탐색**: 이름 검색과 제공되는 정렬로 공개 컬렉션을 찾는다. Civitai 메인 추천 컬렉션과 팔로워순 컬렉션은 같은 목록이라고 표시하지 않는다.
2. **컬렉션 등록**: 공개 컬렉션 주소나 ID를 추가하고 카드에 표지·이름·작성자·종류·항목 수를 표시한다.
3. **로컬 모음집**: 사용자가 여러 원격 컬렉션을 AWIW 안에서 원하는 이름의 묶음으로 관리한다. 원격 컬렉션을 수정하거나 Civitai 계정에서 자동으로 팔로우하는 동작과 구분한다.
4. **AWIW 안의 내용 열람**: 실제 컬렉션 구성원의 조회가 검증된 뒤 연결한다. 이미지 컬렉션은 이미지 상세·프롬프트로, 모델 컬렉션은 모델 상세·다운로드로 연결한다. 해당 모델로 생성된 모든 이미지는 모델 컬렉션에 담긴 항목 자체와 다르므로 대체 결과로 표시하지 않는다.
5. **빠른 재접속**: 저장한 목록과 썸네일을 먼저 표시하고 필요할 때 변경 여부를 조회한다. 등록 즉시 모든 원본을 내려받지는 않는다.

공개 컬렉션 탐색·등록·로컬 모음집은 현재 공식 API로 구축할 수 있다. 사용자 의도대로 AWIW 안에서 내용을 끝까지 보는 기능은 실제 항목 조회 연동을 먼저 검증해야 한다. UI만 만들어 내용 열람까지 완성됐다고 보고하지 않는다.

## 근거

- [공식 Collections API](https://github.com/civitai/civitai-developer-docs/blob/main/site/reference/collections.md)
- [공식 Images API](https://github.com/civitai/civitai-developer-docs/blob/main/site/reference/images.md)
- [공식 Models API](https://github.com/civitai/civitai-developer-docs/blob/main/site/reference/models.md)
- [공식 컬렉션 라우터 소스](https://github.com/civitai/civitai/blob/main/src/server/routers/collection.router.ts)
- [컬렉션 화면의 유형별 피드 연결](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/components/Collections/Collection.tsx)
- [홈페이지 추천 컬렉션 처리](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/services/home-block.service.ts)
