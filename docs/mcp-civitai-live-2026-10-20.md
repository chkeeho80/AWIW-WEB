# Civitai Curate·Studio 실제 MCP 확인

기존 AWIW 연결과 전체 앱 권한으로 조회·등록·미공개 초안 전송을 확인했다. 새 도구·OAuth scope·커넥터 등록은 추가하지 않았다.

## 피드와 컬렉션

- 실제 저장 목록은 `Feed1`과 기존 컬렉션 `Share some love 💖` 한 개였다.
- 공급자 검색에서 `3Humps1Kiss`를 정확한 사용자 ID `5323623`으로 확인한 뒤 `Feed1`에 추가했다. 기존 `tehalex86`, `Yarrow1000`과 정렬·기간·기타 조건은 보존했다. 제작자 3명, revision 4다.
- 사용자가 지정한 `https://civitai.red/collections/5205910`의 컬렉션 ID를 기존 등록 도구에 전달했다. `Highly creative` · `Daalis` · 공개 이미지 컬렉션으로 확인되어 로컬 등록됐다. 기존 컬렉션도 남아 총 2개다. 외부 컬렉션의 내용은 수정하지 않았다.
- 저장 피드, 해당 유저만 지정한 임시 조건, 등록 컬렉션을 실제 공급자에서 조회했다. 모두 `partial:false`, `stale:false`, `cached:false`, `hasError:false`였다. 표지 `previewStatus:unavailable`과 실제 컬렉션 이미지 조회 성공은 별개다.
- ChatGPT 웹에도 자연어로 현재 저장 목록만 요청했다. 같은 MCP 연결에서 피드 상세의 3명과 두 컬렉션을 조회하여 답했다. 추가 등록·변경은 요청하지 않았다.

## Studio와 실제 발견한 결함

기존 단일 이미지 초안 `studio_5e9b05cf-2b13-47b4-8b31-f76064d610bf`의 담요 속 골든리트리버 이미지, 프롬프트·설정·선택 리소스를 먼저 읽었다. 원본은 `image_6e2206a6-309f-4a4b-94c6-6a51a652b5a6`, 파일명은 `2026-08-05-222101_civitai_paraonly.jpg`다.

정확한 파일·내용을 검토한 뒤 MCP owner request를 만들고 사용자가 AWIW에서 직접 승인했다. 이미지 업로드와 미공개 게시물 `31768156` 생성은 성공했으나, 뒤의 `post.addResourceToImage` 요청은 공급자 400으로 실패했다. 사용자도 Civitai의 실제 초안 저장을 확인했다. 전체 생성 실패로 취급하지 않고 알려진 같은 원격 ID를 보존했다.

공식 생성 경로는 이미지 메타데이터의 리소스를 생성 시 연결한다. 기존 코드는 그 링크를 확인하지 않고 다시 수동 연결했다. [공식 생성·리소스 처리](https://raw.githubusercontent.com/civitai/civitai/main/src/server/services/post.service.ts), [공식 편집 응답 선택 필드](https://raw.githubusercontent.com/civitai/civitai/main/src/server/selectors/post.selector.ts)

공통 전송 경로를 수정해 남은 리소스 처리 전에 `post.getEdit`로 같은 미공개 게시물과 이미지 ID·업로드 UUID·순서·종류를 확인하고, MCP는 인증 소유자도 확인한다. 실제 `resourceHelper`의 리소스만 완료 기록으로 인정하며 빠진 링크만 추가한다. 전체 응답이 유효하기 전에는 완료 기록을 바꾸지 않는다. 제출 원문·메타데이터·payload digest는 바꾸지 않았다.

수정 배포 후 기존 키·주소·자동 연결·Claude 승인 수와 원본 이미지 재사용 설정을 대조해 보존을 확인했다. 같은 내용의 새 검토 영수증을 사용자에게 다시 승인받아 같은 원격 초안을 재개했다. 최종 MCP 결과는 `submitted`, `hasError:false`, 이미지 1/1·메타데이터 1/1, `nextAction:complete`, `unpublished:true`이며 원격 ID는 여전히 `31768156`이다. Studio 재열기에서도 `Civitai draft #31768156 · Unpublished`를 확인했다. 새 이미지 업로드·새 게시물 생성은 없었다.

## 검증과 보존

신규 회귀 17개와 관련 Studio·HTTP·MCP stdio 검사를 합쳐 78개 통과. 자동 연결 중복 방지, 실제 누락 링크만 전송, 소유자·이미지·공개 상태 불일치 거절, 같은 부분 완료 초안 재개를 포함한다.

새 생성·모델 다운로드·자산 등록·삭제는 하지 않았다. 추가한 유저 선택자·컬렉션 등록과 미공개 초안은 사용자가 요청한 결과이므로 보존한다. 원본 이미지와 기존 Studio 작성 설정도 보존한다. 증빙과 manifest는 `.development/runs/mcp-civitai-curate-studio-2026-10-20/`에 있다. 외부 Civitai 페이지의 자동 브라우저 열람은 사이트 안전 정책으로 차단되어 재시도하지 않았으며, 원격 검증은 승인된 기존 MCP 전송 경로의 구조화된 편집 API와 사용자의 직접 확인을 사용했다.
