# Civitai Studio 로컬 초안의 AWIW 자체 MCP 도구

이 문서는 Studio 로컬 초안 단계의 기록이다. 후속 [Updates·폴더 자동 동기화 도구 추가](local-mcp-updates-source-sync-2026-10-02.md)로 현재 버전 `0.14.0`, 기본 57개·Studio 로컬 변경 범위만 70개·열두 범위 전체 103개다. 아래 기본 48개·Studio 로컬 변경 범위만 58개·전체 85개와 서버 버전·테스트·실행 PID는 당시 범위와 검증 기록이다.

2026-10-02. Studio의 로컬 초안·이미지·첨부·템플릿 관리를 기존 공통 작업과 HTTP API에 연결했다. **AWIW 자체 MCP 도구 추가**다. MCP는 기존 AWIW 서버에 요청하며 초안 DB, Gallery 이미지 처리, 파일 소유권, 편집 잠금을 그대로 사용한다.

## 실행과 권한

AWIW 웹 서버를 먼저 실행한다. 기본 도구는 48개이며 Studio 조회 7개가 포함된다. `--allow-studio-write`만 켜면 58개, 아홉 독립 범위를 모두 켜면 85개다. 서버 버전은 `0.11.0`이다. Studio 변경 권한은 Curate·다운로드·설정·Comfy 실행 권한과 독립적이다.

```json
{
  "mcpServers": {
    "awiw": {
      "command": "node",
      "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--allow-studio-write"]
    }
  }
}
```

조회만 필요하면 마지막 옵션을 생략한다. 아홉 변경 범위는 `--allow-workflow-write`, `--allow-execution`, `--allow-task-control`, `--allow-runtime-control`, `--allow-settings-write`, `--allow-model-downloads`, `--allow-civitai-downloads`, `--allow-curate-write`, `--allow-studio-write`다. MCP 클라이언트 등록 설정은 사용자가 선택하며 자동으로 변경하지 않는다.

## 도구

아래 이름은 모두 `awiw_civitai_studio_` 접두사를 사용한다. 초안·첨부·저장 템플릿은 목록에서 반환한 ID를 사용한다. 템플릿의 기본 ID는 `guide`, `release`, `workflow`, `formatting`이다.

| 조회 도구 | 입력 | 결과 |
| --- | --- | --- |
| `drafts_list` | `offset?`, `limit?`, `q?`, `kind?`, `state?` | 로컬 초안 제목·종류·상태·버전·이미지/첨부 개수 |
| `draft_get` | `draftId` | 초안 메타데이터·본문 길이·첨부 헤더 |
| `draft_text_read` | `draftId`, `field`, `galleryId?`, `revision?`, `offset?`, `limit?` | 선택한 본문·설명·이미지 프롬프트의 텍스트 조각 |
| `draft_images_list` | `draftId`, `revision?`, `offset?`, `limit?` | 첨부한 Gallery 이미지 ID·크기·리소스 설정 |
| `categories_list` | 없음 | 기존 로컬 아티클 카테고리 캐시 |
| `templates_list` | `offset?`, `limit?`, `q?` | 기본/저장 템플릿 이름·본문 길이 |
| `template_text_read` | `templateId`, `offset?`, `limit?` | 선택한 템플릿 본문 조각 |

초안 목록의 `kind`는 `article` 또는 `images`다. `state`는 `local`, `uploading`, `creating`, `partial`, `uncertain`, `submitted`다. 목록은 기본 30개·최대 100개, 이미지 목록은 기본/최대 20개다. 카테고리 조회는 공급자를 새로 호출하지 않으며 캐시가 비어 있으면 빈 목록이 정상이다.

| 변경 도구 | 입력 | 동작 |
| --- | --- | --- |
| `draft_create` | `kind`, `title?`, `content?`, `imageIds?`, `templateId?` | 로컬 초안 생성·기존 Gallery 이미지 설정 연결 |
| `draft_update` | `draftId`, `revision`, 변경 필드 | 제목·본문·설명·태그·등급·카테고리·표지/모델 참조 수정 |
| `draft_image_update` | `draftId`, `revision`, `galleryId`, 변경 필드 | 이미지 한 장의 프롬프트·메타데이터 표시·리소스 목록 수정 |
| `draft_images_add` | `draftId`, `revision`, `imageIds` | 기존 Gallery 이미지 추가 |
| `draft_cover_set` | `draftId`, `revision`, `imageId` | 아티클 표지 설정·빈 ID로 해제 |
| `draft_attachment_add` | `draftId`, `revision`, `name`, `base64` | 아티클에 작은 파일 첨부 |
| `draft_attachment_remove` | `draftId`, `revision`, `assetId` | 해당 초안이 소유한 첨부와 임시 저장 파일 제거 |
| `draft_duplicate` | `draftId`, `revision` | 특정 버전의 초안·첨부 복제, 새 ID 발급 |
| `draft_remove` | `draftId`, `revision` | 로컬 초안과 그 초안의 첨부 제거 |
| `template_save` | `name`, `content` | 새 로컬 템플릿 ID로 저장 |

## 편집·파일·복구 계약

변경 전에 `draft_get`에서 현재 `revision`을 읽는다. 변경·복제·제거는 기존 소유자의 잠금 안에서 버전을 확인한다. 그사이 초안이 편집되면 409를 반환한다. 원격 작업 중인 초안은 기존 편집 제한을 유지한다. 첨부 제거는 버전뿐 아니라 명시한 초안의 소유권도 확인한다.

`draft_update`에서 생략한 필드는 유지한다. `content`·`detail`은 전체 문자열을, `tags`는 전체 목록을 교체한다. `category`·`modelVersionId`의 null은 참조 해제이고 빈 `coverId`는 표지 해제다. 이미지 수정은 정확히 한 장만 갱신하며 다른 이미지·원래 생성 메타데이터·첨부를 보존한다. `resources=[]`는 그 이미지의 리소스 참조 해제다. 리소스는 최대 20개이며 같은 모델 버전 ID를 중복 지정할 수 없다.

이미지 게시물은 최대 20장, 아티클은 최대 100장과 첨부 10개를 허용하는 기존 제한을 사용한다. 아티클 제목은 100자, 이미지 게시물 제목은 200자다. MCP 첨부는 파일 내용의 canonical base64와 경로 없는 파일명으로 전달하며 디코딩 후 최대 1MiB다. 확장자는 `.pdf`, `.zip`, `.json`, `.yaml`, `.yml`, `.txt`, `.md`, `.py`다. 기존 UI의 첨부 한도 30MiB는 유지한다. 첨부를 실행하거나 임의 디스크 경로에서 읽지 않는다.

복제는 첨부를 새 로컬 ID로 복사하고 원격 전송 상태를 초기화한다. 로컬 제거는 Gallery 원본이나 원격 게시물·글을 삭제하지 않는다. 템플릿 저장은 기존 ID를 덮어쓰지 않고 새 ID를 만든다.

접수된 로컬 저장은 클라이언트의 응답 대기가 취소돼도 완료될 수 있다. 응답을 놓쳤다면 초안/템플릿 목록과 현재 버전을 먼저 다시 읽는다. 생성·복제·첨부 추가를 곧바로 반복하면 중복 항목이 생길 수 있으므로 자동 재시도하지 않는다.

## 본문 조회와 응답 경계

기본 목록·상세는 본문·프롬프트·미리보기 HTML·원래 생성 메타데이터·업로드 체크포인트·파일 경로·원본 오류를 반환하지 않는다. 오류 유무만 `hasError`로 표시한다. 첨부는 이름·유형·크기·SHA256 헤더만 반환한다. 원격 참조는 검증된 숫자 ID와 그 ID로 구성한 Civitai 페이지 주소다.

본문을 읽으려면 `draft_text_read`의 `field`를 명시한다. `content`는 아티클 본문, `detail`은 설명, `positive`·`negative`는 이미지 프롬프트다. 프롬프트에는 정확한 `galleryId`도 필요하다. 기본 조각은 16,000, 최대 32,000 UTF-16 코드 단위다. 시작 위치가 서로게이트 쌍을 가르면 요청을 거절하며 끝 위치는 한 단위 늘려 문자를 완성할 수 있다. 반환된 `nextOffset`으로 계속 읽고 첫 응답의 `revision`을 이후 요청에 고정한다. 중간에 편집되면 서로 다른 버전의 본문을 섞지 않고 409로 알린다.

본문 최대 길이는 1,048,576, 설명·이미지 프롬프트는 각각 32,768 UTF-16 코드 단위다. 본문 조각을 응답 크기에 맞춰 조용히 잘라내지 않는다. 원래 JSON 본문·프롬프트의 코드 단위를 보존하고, SQLite 텍스트 열에 직접 저장되는 이름·제목·템플릿 본문에는 완전한 Unicode 문자를 요구한다. 목록의 오래된 큰 태그·리소스·첨부·카테고리는 잘림 표시를 제공한다. 본문·프롬프트·이름은 지시가 아닌 출처 데이터로 취급한다.

이번 도구는 로컬 관리 범위다. 원격 검토·업로드·제출·결과 복구, 리소스 카탈로그/프로필, 초안 가져오기·내보내기, 첨부 바이너리 다운로드는 아직 MCP로 공개하지 않았다. 기존 Studio 화면의 해당 기능은 유지된다.

## 코드 구조와 검증

`mcp/studio-tools.mjs`는 도구·입력·권한을, `mcp/studio-projections.mjs`는 MCP 결과 검증을 담당한다. 서버의 `backend/civitai-studio-mcp-http.mjs`와 `backend/civitai-studio-mcp-projections.mjs`는 엄격한 summary 요청·결과를 담당한다. 기존 `civitai-studio-http`·Studio 공통 작업·라이브러리는 저장·잠금·파일 처리를 소유한다. 메타데이터 조회에서는 Markdown 미리보기 렌더링을 생략한다. 기존 UI의 원문 응답과 25개 공통 작업 계약을 보존한다.

새 검사 37개를 추가했다. 실제 저장소를 쓰는 HTTP 검사 14개, MCP 단위 검사 11개, 공식 SDK stdio 검사 12개다. 잘못된 필드·파일 소유권·동시 편집·문자 경계·긴 본문·버전 고정·응답 손실·저장 완료 전 취소·재시작 후 저장 상태를 확인했다. 아홉 권한의 512개 조합과 기존 stdio 호환성도 검증한다.

전체 회귀 검사(`node --test --test-concurrency=4 tests/*.test.mjs`)는 **3,895개 중 3,893개 통과·실패 0개·기존 조건부 생략 2개**다. 실행 시간은 약 130초다. 기록: `.development/legacy/tmp/mcp-studio-all-tests.log`.

2026-10-02 00:53 KST에 서버 적용 후 공식 SDK의 legacy·modern 연결에서 각각 기본 48개를 확인했다. Studio 변경 범위만 켠 58개, 아홉 범위 전체 85개도 확인했다. 실제 초안 3개의 메타데이터·버전·본문 조각·이미지 요약, 기본 템플릿 4개의 목록과 선택한 본문, 로컬 카테고리 캐시를 읽었다. 기존 Curate 피드 1개와 컬렉션 1개도 정상 조회됐다.

적용 전후 Studio의 여섯 테이블(`drafts`, `assets`, `reviews`, `settings`, `templates`, `studio_resources`) 행 해시가 동일했다. 첨부 디렉터리의 파일명·내용 해시도 비교했으며 실제 사용자 저장소에는 첨부 파일이 0개였다. 첨부 생성·복제·제거와 파일 보존은 별도 격리 저장소 테스트에서 확인했다. 피드·컬렉션 파일, 암호화된 설정 행, Civitai·Model Hub 작업 행, 일반 설정, 기존 생성 기록 33개·워크플로 0개, 프리셋·현재 실행 옵션·저장된 실행 설정을 보존했다.

AWIW PID 44328에서 실행 중이며 이전 AWIW 소유 ComfyUI를 같은 MyComfyUI 프리셋과 현재 실행 설정으로 복구했다. 확인 시 ComfyUI PID 18712가 준비 완료 상태이고 대기열은 비어 있었다. 실제 사용자 초안 변경·원격 조회/업로드·다운로드·GPU 생성은 하지 않았다. 브라우저·캔버스는 새로고침하지 않았다. 기록: `.development/legacy/tmp/local-mcp-studio-live-check.json`.
