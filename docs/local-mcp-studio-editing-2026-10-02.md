# Civitai Studio 이미지 순서·제거와 초안 교환

2026-10-02. Studio 화면에 있던 이미지 순서 변경·제거, 카테고리 새로고침, 초안 가져오기·내보내기를 **AWIW 자체 API/MCP**에서 호출할 수 있도록 정리한다. Comfy 자체 MCP와의 연결 작업이 아니다.

## 공통 서비스

기존 Studio의 26개 공통 작업 이름과 화면 API를 유지한다. 이미지 변경은 `saveDraft`의 잠금과 버전 검사 안에서 처리하고, 초안 교환은 `exportDraft`/`importDraft`를 사용한다. SQLite 저장과 검토 영수증 무효화는 기존 트랜잭션을 거친다. 별도 초안 저장소나 이미지 복사 서비스를 만들지 않는다.

| AWIW MCP 도구 | HTTP 계약 (`view=summary`) | 권한과 결과 |
| --- | --- | --- |
| `awiw_civitai_studio_draft_export_read` | GET `/api/civitai/studio/drafts/:draftId/export` | 기본 읽기. 초안 버전에 묶인 JSON 텍스트를 나눠 읽음 |
| `awiw_civitai_studio_draft_images_reorder` | POST `/api/civitai/studio/drafts/:draftId/images/reorder`, `{revision,imageIds}` | `--allow-studio-write`. 현재 첨부 이미지 전체를 정확히 한 번씩 지정한 순서 |
| `awiw_civitai_studio_draft_image_remove` | DELETE `/api/civitai/studio/drafts/:draftId/images/:galleryId`, `{revision}` | `--allow-studio-write`. 해당 초안의 이미지 스냅샷 한 개 제거 |
| `awiw_civitai_studio_draft_import` | POST `/api/civitai/studio/import`, `{document}` | `--allow-studio-write`. 새 로컬 초안을 생성 |
| `awiw_civitai_studio_categories_refresh` | POST `/api/civitai/studio/categories`, `{}` | 별도 `--allow-studio-refresh`. 기존 고정 Civitai 조회로 로컬 카테고리 캐시 갱신 |

재정렬은 이미지 추가·제거를 겸하지 않는다. 제거는 Gallery 원본과 원격 게시물을 삭제하지 않으며 다른 이미지의 프롬프트·리소스·메타데이터·전송 상태를 보존한다. 제거한 이미지가 표지였다면 표지 연결을 지운다. 기존 화면과 동일하게 아티클 본문은 자동으로 다시 쓰지 않는다. 본문의 `gallery:` 참조를 고치려면 명시적 본문 읽기와 초안 수정 도구를 사용한다.

카테고리 새로고침 권한은 Studio 편집·전송이나 Updates 새로고침 권한과 독립적이다. 목록 조회는 저장된 캐시만 읽는다. 새로고침 실패·취소·종료 시 기존 캐시를 유지하고, 동시에 들어온 새로고침이 오래된 응답으로 캐시를 덮어쓰지 않도록 공통 서비스에서 보호한다. 고정 조회는 최대 100개를 요청하며, 공급자가 한도를 넘긴 응답을 보내면 502로 거부하고 기존 캐시를 보존한다.

## 초안 교환 범위

새 도구의 문서는 `awiw-web-studio-v1` 형식을 사용하되 편집 가능한 다음 필드만 제공한다.

- 초안: `format`, `kind`, `title`, `detail`, `content`, `tags`, `rating`, `images`, `coverId`, `category`, `modelVersionId`.
- 이미지: `galleryId`, `positive`, `negative`, `hideMeta`, `resources`.
- 리소스: 버전 ID와 지원되는 유형·가중치·포함 여부·이름 필드.

원시 생성 메타데이터, 이미지 파일명·경로·픽셀, 첨부파일, 렌더링한 HTML, 원격 ID·업로드 상태·검토 영수증은 포함하지 않는다. 작성한 본문과 프롬프트는 명시적으로 읽는 원문이며, 그 안의 Markdown이나 텍스트를 임의로 바꾸지 않는다. 따라서 이 내보내기는 완전한 백업 파일이 아니다. 응답의 `omitted`와 `importRequiresRegisteredGallery`가 이 제한을 표시한다. 기존 화면의 원시 내보내기·가져오기 API는 유지한다.

가져오기는 현재 등록된 Gallery 이미지 ID를 사용한다. 파일을 다운로드하거나 임의 경로를 읽지 않는다. 새 초안 ID를 생성하며 기존 가져오기와 동일하게 원격/전송 상태를 초기화하고 카테고리를 비운다. 카테고리는 현재 캐시에서 다시 선택해야 한다. 원본 초안의 ID·버전·첨부파일을 복원하는 기능이 아니다.

문서 전체는 JSON 직렬화 후 UTF-8 1 MiB까지다. 가져오기는 알 수 없는 필드, 잘못된 중첩 값·타입·ID, 중복 이미지/리소스, 지원 한도를 넘는 내용을 Gallery 조회나 저장 전에 거부한다. 내보내기도 한도를 넘으면 일부 문서로 잘라 성공 처리하지 않는다. 이미지 게시물은 최대 20개, 아티클은 최대 100개의 이미지를 사용한다.

내보내기 텍스트 페이지의 `offset`/`nextOffset`/`total`은 UTF-16 단위다. 기본 8,000, 최대 16,000 단위를 읽고 서로게이트 쌍을 완성하기 위해 한 단위 늘어날 수 있다. 첫 페이지의 `revision`을 다음 페이지에 반드시 전달한다. 버전이 바뀌면 409로 거부하므로 다른 편집의 문서가 섞이지 않는다. `hasMore=false`까지 받은 `text`를 순서대로 합친 뒤 JSON으로 읽는다.

## 실패·취소와 적용 범위

오래된 초안 버전과 편집/전송 중인 초안은 409, 잘못된 입력은 400, 없는 초안·이미지는 404로 거부한다. 요약 API의 오류는 내부 경로·토큰·원시 공급자 오류를 반환하지 않는다.

수락된 로컬 편집·가져오기는 호출 연결이 끊겨도 저장을 끝낼 수 있다. MCP는 자동 재시도하지 않는다. 특히 가져오기는 같은 문서를 다시 호출하면 새 초안이 생길 수 있으므로 응답이 불확실하면 `drafts_list`와 `draft_get`으로 저장 결과를 확인한다. 읽기·카테고리 조회에는 원격 제출이 없으며, 실제 제출은 기존 별도 검토·전송 계약을 사용한다.

MCP 버전은 0.22.0이며 기본 도구 78개, 전체 20개 권한을 활성화하면 150개다. Studio 편집 권한만 켜면 94개, Studio 카테고리 새로고침 권한만 켜면 79개다. 도구 수는 제공 기능의 목록이며 앱 전체의 API/MCP 완료 선언은 아니다.

## 검증

- 새 owner/HTTP 16개와 실제 MCP SDK 10개, 총 26개 검사 통과. 기존 Studio 관련 118개 검사와 기존 MCP 375개 검사도 통과했다.
- 독립 권한 20개의 기본·단독·두 권한 조합·전체·각 권한 제외 조합 232개를 확인했다.
- 전체 회귀: `node --test --test-concurrency=4 tests/*.test.mjs`의 4,319개 중 4,316개 통과, 실패 0, 기존 환경 제한 skip 3개. 소요 126.49초. 기록: `.development/legacy/tmp/studio-editing-all-tests-final.log`.
- 첫 기본 병렬 회귀에서는 기존 Windows 콘솔 builtin 중단 검사가 셸 재시작 fallback(`restartCount=1`) 때문에 실패했다. 해당 콘솔 파일 단독 14개와 동시 실행을 4개로 제한한 전체 재검사는 모두 통과했다. 기존 인터럽트 계약은 재시작 fallback을 허용하며 이 경로에서는 셸 변수가 초기화된다. 부하/ConPTY 처리 경합은 가능성이지만 단계 로그가 없으므로 원인을 확정하지 않는다. 콘솔 제품 코드나 테스트의 판정 조건은 변경하지 않았다.
- 기존 skip은 캐시 파일 symlink와 실행 파일 symlink를 만들 수 없는 Windows 계정 조건 2개, Unix venv symlink 전용 검사 1개다.
- 일반 사용자 AWIW 관리 서버를 정상 종료·재실행해 적용했다. 새 서버는 PID 40220, HTTP 200이며 Comfy는 시작하지 않았다.
- 실제 서버에 공식 MCP SDK의 legacy 및 modern(`2026-07-28`) 프로토콜로 연결했다. 각 연결에서 0.22.0/기본 도구 78개를 확인했고, 기존 초안 3개를 편집 필드 JSON으로 끝까지 읽어 확인했다. 각각 텍스트 8,695 UTF-16 단위, 카테고리 캐시 13개를 조회했다. 실제 가져오기·이미지 변경·카테고리 외부 조회·제출은 하지 않았다. 기록: `.development/legacy/tmp/studio-editing-mcp-live-check.json`.
- 적용 전후 기존 초안 3개와 Studio 설정·첨부 목록·템플릿·검토 기록을 포함한 SQLite 테이블 8개, Comfy/Civitai 상태 파일 6개, 소유 첨부파일 목록의 해시가 모두 같았다. 기록: `.development/legacy/tmp/studio-editing-preservation-before.json`, `.development/legacy/tmp/studio-editing-preservation-after.json`.

다음 점검은 [완료 범위 목록](mcp-coverage-checklist-2026-10-02.md)에 남아 있는 Curate 계약의 제한이다. Composer·Assets 전용 기능은 사용자가 방향을 확인한 뒤 진행하기로 한 범위다.
