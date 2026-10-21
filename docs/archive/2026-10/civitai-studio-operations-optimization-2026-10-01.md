# Civitai Studio 공통 작업과 로컬 작성·복구 정리

## 범위와 파일 책임

Curate 다음 단계로 기존 Studio의 이미지 게시물·아티클 초안 작성, Gallery 이미지와 첨부파일, 로컬 템플릿, 모델 리소스 선택, 검토·전송·복구 경계를 정리했다. SQLite 파일과 기존 HTTP 주소, 원격 전송 전 검토 절차를 유지한다.

- `backend/civitai-studio.mjs`: 서비스 조립, 공통 작업, 입력·결과 복사, 초안별 작업 소유권과 종료.
- `backend/civitai-studio-http.mjs`: 기존 주소와 method를 공통 작업으로 연결. GET/HEAD와 경로의 대상 ID를 일관되게 처리한다.
- `backend/civitai-studio-library.mjs`: 로컬 초안·revision·검토 영수증, Gallery 정보 스냅샷, 첨부 준비, 가져오기·복제·삭제와 SQLite 트랜잭션.
- `backend/civitai-studio-validation.mjs`: 입력 제한, 메타데이터 정리, 모델 참조, 업로드 주소·첨부 경로 검증.
- `backend/civitai-studio-media.mjs`: 검토할 원본 읽기, 같은 핸들로 확인한 첨부 다운로드, 검증된 저장소 전송과 업로드 체크포인트.
- `backend/civitai-studio-submission.mjs`: revision에 맞는 검토, 명시적 전송, 확인된 원격 ID와 불확실한 결과의 복구.
- `backend/studio-resource-library.mjs`: 모델 리소스 목록·최근 선택·즐겨찾기·프로필·썸네일 조회.
- `src/civitai-studio.js`: 화면 상태, 자동 저장·복구, 요청·파일 선택 소유권, 편집기 수명과 사용자 작업.
- `src/civitai-studio-view.js`: 현재 상태에서 작성 화면·선택창·검토 화면을 만드는 표현 코드. 저장·요청·이벤트 처리는 컨트롤러에 둔다.

서비스 진입 파일은 39,256바이트에서 6,187바이트로, 화면 컨트롤러는 72,757바이트에서 39,309바이트로 나눴다. 분리한 화면 표현 파일은 35,539바이트다. 전체 코드나 번들 용량 감소를 뜻하는 수치는 아니다.

외부 MCP 서버를 만든 단계는 아니다. 기존 HTTP와 향후 도구 호출이 같은 25개 작업을 이용할 수 있게 내부 실행 경계를 분리했다. 공개 API 인증·권한과 MCP 도구 목록은 별도 설계 범위다.

## 공통 호출 계약

`createCivitaiStudioService(...).operations`는 변경할 수 없는 작업 객체이며 각 함수는 Promise를 반환한다. 입력과 결과는 저장 상태와 분리된 복사본이다. 파일 읽기인 `openAttachment`만 실제 확인된 열린 핸들을 반환하며 호출자가 닫아야 한다. HTTP 서버는 스트림 전송 후 이 핸들을 닫는다.

두 번째 인자 `{signal}`은 취소를 전달한다. 이미 취소된 요청은 작업 전 거부한다. 접수된 로컬 편집·파일 저장은 클라이언트 연결이 끊겨도 끝까지 정리한다. 조회·검토·전송·복구는 취소를 전달하며, 서비스 종료는 새 작업을 막고 진행 중 요청을 중지한 후 접수된 작업이 끝날 때까지 DB를 유지한다. `close()`는 반복 호출해도 같은 완료 Promise를 반환한다.

| 작업 | 주요 입력 | 결과 |
| --- | --- | --- |
| listDrafts / createDraft | `{}` / kind, title, content, imageIds, template | 목록 / 새 로컬 초안 |
| getDraft / saveDraft / removeDraft | draftId, 편집 시 revision과 필드 | 초안 / 저장된 초안 / removed |
| addDraftImages / setArticleCover | draftId, revision, imageIds / imageId | 저장된 초안 |
| addDraftAttachment | draftId, revision, name, base64 | 저장된 초안 |
| duplicateDraft / exportDraft / importDraft | draftId / draftId / document | 복제 초안 / 기존 v1 문서 / 가져온 초안 |
| reviewDraft / submitDraft / recoverDraft | draftId / draftId, revision, nonce / draftId, remoteId | 검토 영수증 / 원격 결과를 기록한 초안 / 복구한 초안 |
| openAttachment / removeAttachment | assetId | 열린 파일 핸들 / 저장된 초안 |
| listCategories / refreshCategories | `{}` | 로컬 목록 / 새로 확인한 목록 |
| listTemplates / saveTemplate | `{}` / name, content | 목록 / 새 로컬 템플릿 |
| listResources | source, q, cursor | 모델 버전 목록과 다음 cursor |
| saveResourceProfile | username | 저장한 공개 사용자 이름과 키 설정 여부 |
| readResourcePreviews | ids | 현재 등급 설정을 반영한 로컬 프록시 썸네일 |
| selectResource / setResourceFavorite | versionId, 즐겨찾기 시 favorite | 저장한 선택·즐겨찾기 항목 |

HTTP prefix는 `/api/civitai/studio/`이며 주소의 초안·첨부·버전 ID가 본문의 같은 필드보다 우선한다. 로컬 편집에는 Civitai 업로드를 호출하는 경로가 없다. 전송은 정확한 revision·원본 파일 내용에 대해 발급된 검토 nonce를 요구한다.

## 확인한 문제와 변경

1. **선택 목록 오류가 로컬 초안 복원을 막았다.** 초안 목록·카테고리·템플릿의 로딩 실패를 분리했다. 초안 목록의 재시도는 실제 목록을 다시 읽으며, 뒤늦은 초기 응답은 이미 시작한 편집이나 새 선택을 덮어쓰지 않는다.
2. **이전 Gallery 검색이나 파일 읽기가 새 화면에 적용될 수 있었다.** 검색 취소와 요청 순서 검증을 추가했다. 첨부파일·가져오기 읽기는 시작할 때의 초안 소유권을 유지하며, 초안을 바꾼 뒤 늦게 끝나도 새 초안에 끼워 넣지 않는다.
3. **여러 SQL 변경 중 하나가 실패해도 일부 기록이 남았다.** 초안과 revision·검토 영수증·첨부 행을 SAVEPOINT로 함께 변경한다. 모델 최근 선택·즐겨찾기와 제한 정리, 기존 초안 리소스 가져오기와 완료 표기도 함께 저장한다. 실패하면 전체 변경이 되돌아가고 재시도할 수 있다.
4. **실패한 가져오기·복제에서 빈 초안이나 일부 첨부만 남았다.** 입력·이미지·파일 복사 준비가 성공한 다음 한 번에 DB에 반영한다. 독점 생성한 첨부만 정리하며 부분 디스크 쓰기 실패나 복제 실패가 원본을 지우지 않는다.
5. **종료가 진행 중 로컬 작업을 기다리지 않았다.** 공통 작업이 끝날 때까지 DB를 열어 두고, 서버의 요청 생산자 중지 단계에도 Studio를 연결했다. 늦은 카테고리 응답은 종료 중 캐시에 쓰지 않는다.
6. **파일 검증 뒤 다시 연 다른 핸들로 다운로드했다.** 파일 확인과 전송을 같은 핸들로 처리한다. 짧은 OS 읽기는 이어서 읽고, 실제 내용 변경·취소·실패에는 핸들을 닫는다.
7. **취소 후 원격 확인과 복구 경계가 불명확했다.** 이미 확인된 원격 ID나 메타데이터 반영은 먼저 기록하고 취소를 처리한다. 명시적 재개는 확인된 단계를 반복하지 않는다. 원격 생성 결과가 불확실하면 자동으로 재생성하지 않으며, 이미 기록된 아티클을 다른 같은 제목의 ID로 바꿔 복구할 수 없다.
8. **일부 입력이 일반 서버 오류나 잘못된 값으로 처리됐다.** 상속된 속성 이름을 등급으로 받지 않고 순환·BigInt 메타데이터와 잘못된 템플릿 입력을 400으로 거부한다. Gallery의 오디오도 이미지 게시물에 추가하지 않는다. 비동기 키 공급자의 빈 결과를 설정된 키로 오인하지 않는다.

SQLite WAL·기존 데이터 형식·원본 파일·로컬 자동 저장의 복구 사본을 유지한다. 생성 성능이나 네트워크 속도를 측정한 작업은 아니며, 코드 분리와 실패·복구 경합 수정을 성능 향상 수치로 표현하지 않는다.

## 검증

- 전체 `node --test --test-concurrency=8 tests/*.test.mjs`: **3,424개 중 3,422개 통과, 실패 0개, 기존 조건부 건너뛰기 2개**. 실행 시간 56.8초. 기록: `.development/legacy/tmp/civitai-studio-all-tests.log`.
- 이번 단계의 회귀 검사 62개: 공통 작업과 실제 HTTP 대응, SQL 실패 후 되돌리기·재시도, 실패한 가져오기·복제·파일 쓰기의 소유권, 종료·취소와 늦은 응답, 확인된 원격 결과와 불확실한 결과의 재개, 화면 초기 복원·검색·파일 읽기 소유권을 확인했다.
- 변경 모듈의 구문 검사와 `git diff --check` 통과.
- 적용한 서버의 별도 검증 탭에서 기존 아티클 본문·서식 편집기와 카테고리 목록이 복원되는 것을 확인했다. 로컬 초안 선택창과 Gallery 표지 선택창이 열리고 닫히며, 기존 초안 선택과 내용은 유지된다. 브라우저 오류 로그는 0개다. 화면 기록: `.development/legacy/tmp/civitai-studio-verified.png`.
- 재시작 전후 Studio DB의 6개 테이블 내용 해시가 모두 같다. 초안 3개, 모델 리소스 4개, 설정 3개와 첨부·검토·템플릿 테이블을 대조했다. 기록: `.development/legacy/tmp/studio-before.json`, `.development/legacy/tmp/studio-after.json`.
- AWIW를 재시작하고 이전에 실행 중이던 **MyComfyUI**를 같은 저장 프리셋으로 복구했다. 소유 프로세스가 실행 상태이며 생성 대기열은 비어 있다. 기록: `.development/legacy/tmp/studio-comfy-restored.json`.

실패·부분 쓰기·원격 전송은 격리된 파일·DB와 가짜 공급자로 검사했다. 실제 UI 확인은 기존 초안을 수정하지 않는 조회로 진행했다. 이번 작업에서 실제 Civitai 전송이나 GPU 생성을 실행하지 않았다.
