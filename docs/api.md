# API·MCP 연결 계약

[사용 안내](README.md) · **한국어** · [English](api.en.md)

외부 AI에서 AWIW를 사용하려면 [MCP 연결 안내](local-mcp.md)부터 확인하세요. 클라이언트에 실제로 제공되는 도구와 입력 형식은 현재 연결의 discovery·describe 응답을 기준으로 합니다. 문서의 예시나 예전 호출을 그대로 재사용하기 전에 현재 버전과 소유권·자료 참조를 확인하세요.

## YouTube 계정 연결과 채널 관리

**설정 → YouTube**에서 Google OAuth **웹 애플리케이션** 클라이언트 JSON을 등록하고 **Google 계정 연결**을 누릅니다. JSON은 파일 선택으로 한 번만 전송하며 Client ID·Client Secret과 계정 토큰은 Windows 현재 사용자 DPAPI로 보호합니다. 원본 JSON은 소스 저장소 밖에 보관하세요. 환경변수 `AWIW_GOOGLE_CLIENT_ID`와 `AWIW_GOOGLE_CLIENT_SECRET`을 함께 지정해도 됩니다. 환경변수가 있으면 JSON 가져오기보다 우선합니다. `start.cmd`는 `.env` 파일을 자동으로 읽지 않으므로 서버 프로세스에 직접 전달해야 합니다.

승인된 리디렉션 URI는 정확히 `http://127.0.0.1:4173/api/auth/google/callback`입니다. 같은 브라우저에서 `http://127.0.0.1:4173/#settings/youtube`를 열어 연결을 시작하고 돌아옵니다. `localhost`·다른 포트·다른 PC 주소는 이 연결의 콜백으로 사용하지 않습니다. 서버 측 코드 교환 방식이며 Google JavaScript SDK나 승인된 JavaScript 원본 등록은 필요하지 않습니다.

기본 권한은 `youtube.readonly`입니다. Analytics는 `yt-analytics.readonly`, 업로드만 사용하면 `youtube.upload`, 영상 정보·재생목록·댓글 관리는 `youtube.force-ssl`을 선택적으로 추가합니다. 관리 권한이 있으면 별도 업로드 권한을 중복 요청하지 않습니다. 필요한 기능을 선택한 뒤 재연결해 Google에서 직접 동의하세요. 기존 읽기 연결은 권한을 추가하기 전에도 유지됩니다. 앱이 영상 삭제 기능을 제공하지 않아도 Google의 관리 권한 문구에는 더 넓은 기능이 포함될 수 있습니다.

10분 안에 한 번만 사용하는 state, 브라우저에 묶인 HttpOnly·SameSite=Lax 쿠키와 S256 PKCE를 검증합니다. 외부 요청 예외는 등록된 콜백의 최상위 GET 탐색에만 적용합니다. 다른 API의 Host·Origin·요청 헤더 검사는 유지합니다. 만료된 액세스 토큰은 서버에서 갱신하며 승인이 철회·만료되면 재연결을 요청합니다.

| 로컬 경로 | 기능 |
| --- | --- |
| `GET /api/youtube/status` | 비밀값 없는 준비·연결 상태 |
| `POST /api/youtube/client/import` | `{clientJson: string}`으로 JSON 보안 등록 |
| `POST /api/youtube/connect` | 선택적 `{features:["analytics","upload","manage"]}`에 맞는 인증 시작 URL·브라우저 쿠키 발급 |
| `GET /api/auth/google/callback` | 인증 코드 검증·교환 |
| `GET /api/youtube/channels` | `mine=true`인 본인 채널 조회 |
| `GET /api/youtube/uploads` | 본인 채널의 업로드 목록·페이지 조회 |
| `GET /api/youtube/analytics` | `report`, `startDate`, `endDate`, 선택적 `channelId`·`videoIds`로 기간 통계 조회 |
| `GET /api/youtube/videos/:videoId` | 소유한 영상의 수정 가능한 정보 조회 |
| `GET /api/youtube/videos/:videoId/processing` | 소유 영상의 YouTube 처리 상태·추정 진행률·입력 해상도 조회. `data.processing` 응답 |
| `GET /api/youtube/playlists`, `/playlist-items` | 본인 재생목록·선택 목록의 항목 조회 |
| `GET /api/youtube/comments`, `/comment-replies` | 본인 영상의 댓글·답글 조회 |
| `GET /api/youtube/jobs`, `/jobs/:jobId`, `/links` | 실행 상태·불확실한 결과·자산/영상 연결 조회 |
| `POST /api/youtube/mutations/review` | `{action,input}`의 실제 대상 확인. 외부 변경은 하지 않음 |
| `POST /api/youtube/action-card/prepare` | 관리형 ChatGPT 카드의 `{requestId,action,input}` 검토 준비. 등록 영상 업로드·영상 정보/공개 상태·재생목록·답글 지원 |
| `POST /api/youtube/action-card/status` | 같은 `{cardId}`의 결정·진행률·실행 결과 조회. 변경을 재실행하지 않음 |
| `POST /api/youtube/action-card/decide` | 카드의 사람 클릭만 사용하는 앱 UI 전용 승인/거절 |
| `POST /api/youtube/disconnect` | 로컬 계정 연결 제거·Google 승인 철회 시도 |
| `POST /api/youtube/client/remove` | 저장 클라이언트 제거·계정 연결 해제 |

Analytics는 요약·일별·영상별 비교·시청자 유지율·유입 경로를 지원합니다. `videoIds`는 쉼표로 구분한 본인 영상 최대 20개이며 유지율은 정확히 1개를 선택합니다. 기간은 최대 3660일, 영상 순위는 최대 200행입니다. 시청 시간은 분, 평균 시청 지속 시간은 초입니다. 응답의 `no_data`, 누락 값, 최근 데이터 지연·개인정보 보호 제한을 실제 측정값 0으로 해석하지 마세요. 수익 권한은 요청하지 않습니다.

외부 변경은 영상 업로드·선택한 정보/공개 상태 수정, 재생목록 생성·영상 추가·항목 제거, 댓글 답글 작성으로 한정합니다. 로컬 화면·일반 MCP 호스트는 기존 `/api/mcp/operations/request`와 로컬 사용자 승인을 유지합니다. 관리형 ChatGPT 전체 앱 연결은 그 6개 로컬 승인용 도구 대신 `awiw_youtube_action_prepare/get`을 직접 제공하며, 사람이 카드에서 승인한 정확한 작업을 로컬 창 조작 없이 실행합니다. `action`은 `upload`, `video_update`, `playlist_create`, `playlist_add`, `playlist_remove`, `comment_reply`입니다. 공개 업로드·공개 전환·공개 댓글도 해당 카드에서 명시적으로 승인해야 합니다. 비공개 전용 카드에서도 `publishAt`을 지정해 처음에는 비공개로 업로드하고 해당 시각에 공개하도록 승인할 수 있습니다. 기존 비공개 영상은 `video_update`에 `videoId`와 `publishAt`만 보내 예약을 설정·변경합니다. `null`은 예약 취소이며 비공개를 유지합니다. `GET /api/youtube/videos/{videoId}`의 `item.schedule`에서 현재 상태를 조회합니다. 영상 삭제·댓글 삭제·재생목록 자체 삭제는 없습니다.

`/api/youtube/action-card/*`는 현재 인증된 관리형 연결의 내부 승인 bridge가 필수인 보호 경로입니다. `decide`는 앱 UI 전용이고 일회용 키는 모델에게 보이는 응답이나 일반 gateway에 노출하지 않습니다. 이 경로는 일반 API 인증의 대체 수단이 아닙니다. Host·Origin·요청 헤더 검사는 그대로이며, `approved:true`나 JSON으로 만든 승인 객체는 권한 증명이 아닙니다. 승인 당시의 원격 정보·Google 계정·대화 실행·연결·업로드 자산이 바뀌면 거절하고, 승인 전 카드는 최대 10분 뒤나 서버/연결 재시작 시 만료합니다. 채팅의 Always allow 설정도 사람의 카드 승인을 생략하지 않습니다. OAuth 등록·로그인·추가 동의 흐름은 바뀌지 않습니다.

업로드는 등록된 AWIW 영상 자산을 선택하며 기본 공개 상태는 **비공개**입니다. 일반 변경 카드에서는 `privacyStatus`를 명시하고, 비공개 shortcut은 `private`로 고정합니다. 성공 후 원래 자산 ID와 YouTube 영상 ID를 연결합니다. 승인된 변경은 `jobId`로 추적하며 같은 `requestId`·`cardId`/`operationId`·작업 ID를 유지하세요. 네트워크 오류·재시작으로 결과가 불확실하면 새 ID로 자동 재시도하지 않습니다. 비업로드 변경도 대상 ID와 요청한 내용을 확인한 완료 결과가 필요하며, 성공 응답만으로 확인되지 않으면 같은 대상을 읽어 검증하거나 불확실 상태로 남깁니다. 재확인은 외부 변경을 다시 보내는 과정이 아닙니다. 읽기는 일시적 오류만 제한적으로 다시 시도하고, 할당량·권한 오류는 별도로 표시합니다. API 할당량과 Google 프로젝트 상태에 따른 업로드 제약은 계속 적용됩니다.

연결 해제 시 먼저 로컬 토큰을 제거하고 Google 승인 철회를 시도합니다. 철회는 같은 Google 프로젝트의 다른 클라이언트 승인에도 영향을 줄 수 있으며 실패 여부를 별도로 알립니다. 외부 사용자 동의 화면이 **Testing** 상태라면 [Google 정책상 갱신 토큰이 7일 후 만료](https://developers.google.com/identity/protocols/oauth2#expiration)될 수 있습니다. 실제 계정 동의·Google 조회·승인한 외부 변경의 성공은 격리 테스트와 별도로 확인해야 합니다.

업로드 파일은 최대 32 GiB이며 8 MiB 단위로 전송합니다. `308 Resume Incomplete`는 자동 리디렉션으로 따라가지 않고 검증한 `Range`의 실제 수신 바이트로 다음 위치와 `bytesSent`를 갱신합니다. 잘못된 범위·진전 없는 응답은 완료로 처리하지 않습니다. 마지막 응답이 유실되거나 결과가 불확실하면 원래의 암호화된 세션에 빈 `PUT`으로 상태만 조회할 수 있으며, 이 확인은 파일 재전송이나 새 업로드가 아닙니다. 100% 수신, YouTube 업로드 목록의 항목/영상 ID 생성, 업로드 완료 확정은 서로 다릅니다. 요청한 채널·공개 상태와 맞는 완료 결과가 확인돼야 성공입니다. 재생·처리 완료 시점은 Google 측 처리 상태에 따라 다를 수 있습니다.

처리 조회는 같은 계정·본인 영상에 한정한 읽기이며 Google의 `uploadStatus`, `processingStatus`, `processingComplete`, 추정 `processingProgress`, 원본 `sourceResolution`을 반환합니다. 같은 계정/영상 요청은 최대 20초 캐시를 공유합니다. 승인 카드의 최상위 `processing`은 완료된 업로드에만 선택적으로 붙는 조회 정보로 카드 장부에 저장하지 않습니다. 조회 실패·잘못된 대상 응답은 `status:unavailable`로 표시하며 전송 완료나 승인 결과를 뒤집거나 재업로드하지 않습니다. 원본 4K·일반 HD 표시와 재생용 4K 준비는 다릅니다. API가 해상도별 변환본 준비를 제공하지 않으므로 `ultraHdReady:null`, `ultraHdReadiness:"not_exposed_by_youtube_data_api"`를 유지합니다. 추정 진행률·시간이 없거나 상태가 모순되면 처리 완료를 임의로 추정하지 않습니다.

작업 장부는 최대 10,000건·32 MiB로, 한도에 도달하면 기존 요청 ID를 지우는 대신 새 변경을 거절합니다. 각 승인 카드 장부는 최대 1,000건·16 MiB입니다. 활성 변경 중에는 계정 교체·연결 해제를 할 수 없습니다. 재생목록 영상 추가와 답글 작성은 실행 직전에 대상을 다시 확인하지만 Google이 부모 항목에 대한 원자적 변경 조건을 제공하지 않는 한 원격 동시 변경을 완전히 막을 수는 없습니다.

## 전체 앱 연결과 기록

- [전체 기능 MCP 계약](local-mcp-partner-2026-10-19.md): 기능별 도구, 권한과 실행 조건.
- [MCP 실행 기록](mcp-execution-history.md): 작업 주체, 실행 결과와 복구.
- [이벤트 전달](mcp-events.md): 구독, 연결 종료와 중복 전달 처리.
- [음성 전사의 시간 정보](voice-transcription-timing.md): 관찰할 수 있는 범위와 정확한 시간 정보의 한계.

- [미디어 결과 읽기와 표시](mcp-media-results.md): 실제 자료 전달, 선택적 표시와 클라이언트 한계.

## Edit의 공통 편집 계약

**만들기 → 이미지**는 새 이미지 생성, **편집 → 이미지**는 기존 이미지 편집, **편집 → 영상**은 기존 영상의 마무리를 담당합니다. 화면 분리는 기존 이미지 자산·저장 작업·프리셋·편집 소유권을 다른 처리기로 복제하지 않습니다. 이미지의 기존 `/api/image-postprocessing/*`와 네이티브 편집 MCP 경로는 유지됩니다. 화면 이동만으로 생성·렌더링을 시작하지 않습니다.

이미지의 기본 변환은 `awiw_app_postprocess_source_create`로 등록 자산을 준비한 뒤 `awiw_app_postprocess_transform_preview` / `awiw_app_postprocess_transform_save`로 실행합니다. 자르기·크기 변경·90도 회전·뒤집기·기본 색상 조절을 순서대로 적용합니다. 자르기 좌표는 각 변환 시점의 중간 이미지 픽셀 기준입니다. 저장에는 같은 `requestId`를 재사용해 불확실한 응답을 회수하며 원본은 덮어쓰지 않습니다. 브라우저 편집기의 임의 상태나 FFmpeg 필터 문자열을 MCP에 전달하는 방식은 지원하지 않습니다.

내 서명은 `awiw_app_signature_list`로 저장된 서명과 밝은 색·어두운 색을 읽고, `awiw_app_signature_draw`(펜·굵은 펜·펜촉·세필·붓·원 로고)로 후보를 그린 뒤 `awiw_app_signature_save`로 저장합니다. 색은 `awiw_app_signature_update`로 바꿉니다. `awiw_app_signature_stamp_image`는 등록 이미지 한 장에 서명을 찍어 새 PNG 사본으로 저장하며 원본과 생성 메타데이터를 그대로 둡니다(여러 장은 장마다 호출). 사본에는 위치와 실제로 쓴 색(`toneUsed`, `brightness`)이 기록됩니다. 영상에는 같은 배치를 `awiw_app_video_edit_work_update`의 `settings.watermark` `{enabled:true,type:"signature",signature}`로 넣습니다. 내보낼 때 영상 전체에 한 번 그리며, `tone:"auto"`는 영상 곳곳 다섯 장면의 평균 밝기로 색을 정합니다.

### 영상 편집 API

영상 편집은 `/api/edit-video`의 동일한 소유자를 수동 화면·시나비크·외부 MCP에서 사용합니다. 기본 편집·출력에는 실행 중인 ComfyUI나 생성 모델이 필요하지 않습니다.

| 요청 | 역할 |
| --- | --- |
| `GET /capabilities` | 실제 폰트, 기본 설정, 크기·길이·업로드 한도와 지원 범위 |
| `POST /sources` | `{assetId}`로 등록 영상의 변경되지 않은 원본을 편집 소스로 준비 |
| `POST /images` | 등록 이미지 또는 명시적으로 전달한 이미지 바이트를 워터마크로 준비 |
| `POST /uploads`, `POST /uploads/:id/chunks`, `POST /uploads/:id/complete` | 파일 크기를 먼저 선언하고 순서대로 로컬 파일을 분할 전송·검증 |
| `POST /uploads/:id/cancel` | 해당 미완료 업로드의 비공개 사본만 취소 |
| `GET /works`, `POST /works`, `GET /works/:id`, `PUT /works/:id` | 저장 작업 목록·생성·읽기·현재 리비전에서 수정 |
| `POST /works/:id/render`, `GET /jobs/:id`, `POST /jobs/:id/cancel` | 저장된 정확한 리비전의 미리보기·전체 출력·진행 상태·중지 |
| `POST /jobs/:id/save` | 성공한 전체 출력을 원본과 별개의 영상 자산으로 등록 |
| `POST /works/:id/trash`, `/restore`, `/purge` | 휴지통·복원·휴지통에 있는 편집 작업 기록만 영구 삭제 |
| `POST /color-match` | 같은 장면·구도의 두 SDR 소스에서 고정 RGB 보정 제안 계산 |

표의 경로는 `/api/edit-video` 뒤에 붙습니다. 소스와 결과의 `/file`, `/poster` 주소는 응답이 제공한 정확한 URL을 사용합니다. 원본 입력에는 임의 파일 경로나 원격 URL을 받지 않습니다. 파일 업로드는 로컬 AWIW로의 자료 전달이며 외부 서비스 업로드가 아닙니다.

작업 수정은 `expectedRevision`으로 다른 창의 저장과 충돌을 확인합니다. 전달한 `settings`는 전체 교체이므로 기존 설정을 읽고 변경할 항목을 반영합니다. 생성과 렌더링은 별도 요청입니다. 자막 SRT의 시간은 **원본 영상 기준**, 미리보기 `start`는 **자른 편집 구간의 시작 기준**입니다. 잘라낸 앞부분과 미리보기 위치는 실제 렌더링이 보정합니다. 수동 자막·SRT를 제공하며 이 버전은 자동 전사·단어별 정렬을 실행하지 않습니다.

`settings.subtitles.position`은 생략하거나 `null`, 또는 `{x, y}`로 설정합니다. 각 좌표는 0–1이며 **출력 화면에서 자막 블록의 아래쪽 중앙**을 가리킵니다. 예를 들어 `{x: 0.5, y: 0.9}`는 가로 중앙·세로 90% 지점입니다. 생략·`null`이면 기존 아래 중앙 정렬과 `subtitles.margin`을 유지합니다. SRT 내용은 일반 텍스트로 처리하며 ASS 위치·스타일 명령을 실행하지 않습니다. 화면에서 직접 옮기는 편집 미리보기는 브라우저의 배치 보조 기능이고, `/render`의 인코딩 결과와 구분됩니다.

렌더링은 `requestId`와 정확한 작업 리비전을 고정합니다. 응답이 끊기면 같은 요청·작업 ID로 기존 기록을 확인하고 새 렌더링을 중복 접수하지 않습니다. 미리보기는 최대 30초의 확인용 결과이고, 전체 `export`가 성공한 뒤 별도 저장해야 자산으로 등록됩니다. 기본 저장 위치는 앱 출력의 `Edit/Video`이며 선택한 다른 폴더는 해당 저장에만 적용됩니다. 저장된 자산에는 원본 소스 리비전·작업 리비전·효과 설정을 기록합니다.

휴지통과 영구 삭제는 **편집 작업 기록**에 적용됩니다. 가져온 원본 사본과 원래 자산, 이미 저장된 결과 파일·자산을 지우지 않습니다. 결과 자산은 자산 관리에서 별도로 다룹니다. 실행 중인 작업은 완료하거나 중지한 뒤 휴지통으로 이동합니다.

### 영상 편집 MCP

현재 연결에서 `awiw_app_video_edit_*`를 검색하고 정확한 스키마를 읽습니다. 일반 순서는 `capabilities` → `sources_put` → `work_create` / `work_get` / `work_update` → `render` → `job_get` → `job_save`입니다. `job_cancel`, 파일 분할 전송 도구, 워터마크 `image_put`, 작업의 `trash` / `restore` / `purge`도 같은 소유자를 호출합니다. 실제 응답으로 받은 소스 ID·작업 ID·리비전·작업 요청 ID를 유지하세요. 저장된 자산은 기존 미디어 결과 읽기·표시 도구로 확인합니다.

`color_match`는 원본 소스의 디코딩된 RGB 샘플을 비교한 **제안**입니다. 작업을 자동 수정하거나 품질 통과로 기록하지 않습니다. 제안을 적용한 실제 출력에서 피부·하늘·옷·연결부와 전체 시간 구간을 확인해야 합니다. 인물·물체 이동이나 의도적인 조명이 다르면 수치가 오해를 일으킬 수 있습니다. 처리 성공·음성 트랙 존재·수치 개선만으로 영상·오디오 품질을 통과시킬 수 없습니다.

## Director Film

Director의 새 작품은 연결된 감독 AI를 통해 제작합니다. 앱의 전용 대화에서도 같은 제작 계약을 사용하며, 앱은 제작 상태·캔버스·결과·피드백을 보여줍니다. 현재 지원 범위와 한계는 [지원 안내](current-support.md)를 확인하세요.

- [초안 작성](director-mcp-authoring.md): 요청·이야기·장면·소재 계획의 저장.
- [장면 생성과 복구](director-mcp-shot-execution.md): 생성 접수, 상태 확인과 중단 후 회수.
- [편집·검수·결과 전달](director-mcp-film.md): 사용 구간, 연결 판단, 수정과 결과 버전.
- [소리 계획과 자료](director-film-audio.md): 오디오 참조·편집·측정과 확인 범위.

성공한 도구 호출이나 자료 참조만으로 실제 화면·소리의 품질이 검증된 것은 아닙니다. 관찰한 자료, 수정한 버전과 확인하지 못한 항목을 구분해야 합니다.
