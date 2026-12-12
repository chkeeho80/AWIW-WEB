# AWIW 로컬 API·MCP 연결

MCP 서버의 도구 목록과 제공 범위는 현재 앱 factory와 선택한 권한에서 확인한다. 기본 조회 연결과 전체 앱 기능 사용은 다르므로 아래의 제공 범위와 준비 상태를 함께 확인한다.

ChatGPT·Claude 웹과 로컬 stdio의 **AWIW 전체 기능 사용**(`app-use`)은 [Partner MCP 안내](local-mcp-partner-2026-10-19.md)를 참고한다. 설정·로그·Comfy 관리·등록 환경의 로컬 콘솔 명령·Civitai·자산·컴포저를 같은 앱 권한으로 연결한다. 도구 목록은 실제 factory에서 계산하며, 현재 연결의 discovery·describe 응답으로 확인한다. 관리형 ChatGPT 터널과 인증된 Claude 전체 앱 연결의 삭제·설치·외부 전송·콘솔 명령 등은 정확한 작업·인자를 기존 보호 실행 경로로 접수하며, 로컬 AWIW의 승인 버튼을 다시 누르지 않는다. 확인창 표시는 채팅 서비스의 **매번 확인 / Always allow** 정책을 따르고, 서버 기록이 사람의 개별 클릭이나 채팅 원문을 증명하지는 않는다. 직접 등록한 로컬 stdio는 기존 로컬 실행 확인 방식을 기본으로 유지한다. 최초 OAuth 연결 승인은 실행 확인과 별개이며 기존 방식을 유지한다. 기존 조회·창작 토큰은 자동으로 전체 앱 권한으로 확대되지 않으며, 기존 주소·등록을 유지한 채 전체 앱 권한으로 한 번 전환한다. 이후 같은 앱 권한으로 추가되는 도구에는 새 scope가 필요하지 않지만 서비스의 도구 목록 Refresh는 필요할 수 있다. 기존 로컬 기본·startup 옵션은 그대로 유지한다.

## 작업 화면에서 레미니크 부르기

화면 오른쪽의 작은 별을 누르거나 **Alt+Shift+R**을 누르면 하던 작업 위에 레미니크가 열립니다. 별을 끌어 양쪽 가장자리로 옮기거나 대화 설정에서 숨길 수 있습니다. 숨긴 별은 같은 단축키나 **기억 지도 → 창작 흐름 → 레미니크 부르기**로 다시 꺼냅니다.

**Enter**로 보내고 **Shift+Enter**로 줄을 바꿉니다. **Esc**나 접기 버튼으로 대화를 접어도 같은 탭에서 화면을 옮기는 동안 초안과 대화는 남습니다. 접어 둔 사이 답변이 오면 별에 작은 점이 생깁니다. 답변을 중단하면 보낸 문장이 입력창에 돌아옵니다. 새로고침하거나 탭을 닫으면 이 대화는 사라집니다. 대화 설정에서 지울 수도 있습니다.

대화창에 표시된 앱 AI로 현재 문장과 같은 AI와 주고받은 최근 최대 네 번의 문답, 작업 영역 종류, 언어를 보냅니다. 앱 AI 자동 참고가 켜져 있으면 창작 요청에 관련 흐름을 추가할 수 있습니다. 보내기 전에 연결 AI가 달라지면 다시 확인해야 합니다. 이미 전달한 내용은 구독 AI 쪽에 남을 수 있습니다.

레미니크는 이 창에서 대화와 아이디어 제안을 합니다. 별도의 시나비크 방을 만들지 않으며 화면, 파일, 다른 창의 초안을 읽거나 작업을 실행하지 않습니다. **내 창작 흐름 보기**는 AI 연결 없이 이 기기에서 자동 참고가 허용된 요약을 확인합니다. 이 버튼으로 연 요약은 대화 내역에 넣어 보내지 않습니다.

## 앱에서 창작 흐름 참고하기

**레미니크 → 기억 지도 → 창작 흐름 → 앱 AI 자동 참고**를 켜면 시나비크, 홈, 디렉터 필름과 스토리, 이미지·영상·음악 만들기에서 작업에 필요한 요약을 참고합니다. 예를 들어 홈에서 영상 구도를 정하지 않았을 때 최근에 만든 영상과 직접 고른 영상의 방향을 참고할 수 있습니다. 설정값이나 작업물을 직접 바꾸는 기능은 없습니다. 사진 판독, 번역, 검수에는 취향을 넣지 않습니다.

기본값은 켜짐입니다. 시나비크의 자동 참고와 같은 설정이며 항목별 제외도 함께 적용합니다. 한 요청만 건너뛰려면 “이번에는 레미니크를 참고하지 마”라고 덧붙이세요. 기록이 부족하거나 읽을 수 없을 때는 요약 없이 진행합니다. 앱에서 선택한 구독 AI도 요약을 받을 수 있습니다. **외부 AI와 공유 · MCP**만 끄면 앱 안에서 계속 참고합니다.

### 특정 작업에서만 내린 선택

시나비크 일반 대화에서 “세로 영상은 쇼츠용으로 만든 거야”라고 알려 주세요. 세로 영상이 최근 작업의 다수를 차지해도 앱은 쇼츠나 릴스를 요청할 때만 그 방향을 자동으로 참고합니다. 의뢰나 실험 때문에 쓴 값도 평소 취향으로 추천하지 않습니다. 통계는 유지됩니다. “용량이 부족해서 지웠어”는 공간 정리로만 기억합니다. 삭제나 재시도만으로 싫어하는 이유를 추측하지 않습니다.

**기억 지도 → 창작 흐름 → 선택 이유**에서 확인하거나 끌 수 있습니다. 처음에는 켜져 있습니다. 기록과 자동 참고를 켜고 시나비크에 보낸 새 메시지 중 짧고 명확한 한국어·영어 표현 일부를 알아봅니다. 첨부가 있는 메시지나 이전 대화를 다시 분석하지 않습니다. 같은 선택에 대해서는 최근 설명 한 건을 30일간 반영합니다. “난 세로 영상이 좋아”라고 정정하면 일반 통계를 다시 참고할 수 있습니다. 시나비크에서 **이번만**을 고르면 직접 선택한 항목을 보낼 수 있습니다.

이유를 인식하면 입력창 아래에 표시합니다. **이유 잊기**를 누르거나 기억 지도에서 개별 기록을 지울 수 있습니다. 원래 대화는 선택한 AI에 평소처럼 전달되며 이유를 잊어도 대화는 남습니다. 해당 대화방을 휴지통에 넣으면 반영을 멈추고 영구 삭제하면 연결된 이유도 지워집니다. 레미니크는 이유를 분류한 코드만 원본 메시지에 연결합니다. 외부 MCP 창작 흐름 조회에는 이유와 조건이 걸린 값을 모두 생략합니다.

### 레미니크가 가끔 이유를 물을 때

시나비크의 **레미니크 → 앱 전체에서 자동 → 한 가지 제안**을 고르면 답변 아래에 가끔 짧은 질문이 나타납니다. 기본값인 **조용히 참고**와 **이번만**에서는 묻지 않습니다. 기억 지도 → 창작 흐름 → 선택 이유의 **가끔 이유 묻기**를 끄면 제안은 유지하면서 질문만 멈출 수 있습니다. 기록, 자동 참고, 이유 기억을 꺼도 묻지 않습니다.

예를 들어 최근 영상 방향이 가로에서 세로로 바뀌어 이번 창작에 그 흐름을 참고했다면 이유를 물을 수 있습니다. 이전과 최근 모두 최소 3일에 걸쳐 과반인 값이 있어야 합니다. “그 영상 지웠어”처럼 이유 없이 삭제나 재시도를 직접 말한 경우에도 물을 수 있습니다. 파일을 삭제하는 것만으로 질문하지 않습니다. 입력 중이거나, 급하다고 말했거나, AI가 이미 질문했거나, 이유를 알고 있다면 지나갑니다.

답은 선택 사항입니다. 버튼으로 고른 이유는 현재 대화에 연결해 30일간 참고합니다. 질문과 선택한 답은 AI에게 새 메시지로 전송되지 않습니다. 답하면 하루, 그냥 지나치면 7일, **건너뛰기**를 누르면 최소 14일 동안 다른 대화방에서도 묻지 않습니다. **더 묻지 않기**를 누르면 직접 다시 켤 때까지 멈춥니다. 지나친 질문은 취향에 영향을 주지 않습니다.

### 대화의 변화

**기억 지도 → 창작 흐름 → 대화의 변화**에서 날짜별 빛을 누르면 그날 어떤 반응이 있었는지 볼 수 있습니다. **반응에 맞춰 조절**은 처음에 켜져 있습니다. 최근 90일 안에 반응한 마지막 5일 중 같은 반응이 3일 이상일 때만 바뀝니다. 하루에 여러 번 같은 반응을 보여도 하루로 세며, 서로 다른 반응이 섞인 날은 어느 쪽에도 더하지 않습니다. 무응답과 대화의 감정은 판단에 쓰지 않습니다.

- 먼저 이유를 설명한 날이 많으면 마지막 설명부터 이틀간 기다립니다. 직접 건너뛴 날이 많으면 마지막 건너뛰기부터 28일간 쉽니다. 두 경우 모두 이 경향이 이어지는 동안에는 창작 흐름이 바뀐 경우에만 묻습니다.
- 답한 날이 많으면 질문 말투가 조금 부드러워지고 선택한 이유를 어떻게 참고할지 알려 줍니다. 사용자가 정한 질문 설정과 기본 대기 시간이 항상 우선합니다.

**오늘은 질문 쉬기**는 앱을 실행하는 컴퓨터의 자정까지 모든 방에 적용됩니다. 기록·자동 참고·이유 기억을 켠 시나비크 일반 대화에서는 “오늘은 묻지 마” 또는 “이제 다시 물어봐도 돼”라고 한 문장으로 보내도 됩니다. 대화에 쓴 문장은 선택한 AI에도 전달됩니다.

반응 기록에는 원본 메시지와의 연결, 반응 종류와 시각만 남습니다. AI 요청이나 외부 MCP 응답에 이 기록을 추가하지 않습니다. 조절을 끄면 새 반응을 기록하지 않고 기본 간격을 따릅니다. **반응 기록 초기화**는 휴지통에 있는 방까지 반응 기록만 지웁니다. 대화, 선택 이유, 오늘 쉬기와 기본 대기 시간은 유지됩니다.

## 외부 AI에서 레미니크 창작 흐름 참고하기

**AWIW 전체 기능 사용** 연결에서는 “평소 작업하던 느낌으로 영상을 기획해 줘”처럼 요청할 수 있습니다. 외부 AI가 `awiw_reminique_context`를 호출하면 최근 작업일의 경향과 이전에 비해 달라진 점을 읽습니다. 어떤 도구를 실제로 호출할지는 연결한 AI가 결정합니다. 필요하면 “AWIW 레미니크에서 영상 흐름을 먼저 확인해 줘”라고 요청하세요.

**레미니크 → 기억 지도 → 창작 흐름 → 외부 AI와 공유 · MCP**는 처음에 켜져 있습니다. 이 스위치만 꺼도 시나비크에서 계속 참고할 수 있습니다. 기록을 멈추거나 시나비크에서 자동 참고를 끄면 외부 조회도 멈춥니다. 숨긴 흐름과 자동 참고에서 제외한 항목은 전달하지 않습니다. 이미 받은 요약은 외부 대화에 남을 수 있습니다.

이 도구는 한 번에 한 분야의 요약만 읽습니다. 대화 원문, 작품명, 파일과 경로는 주고받지 않습니다. 다른 MCP 도구의 자산 접근 권한은 그대로 유지됩니다. 게이트웨이를 쓰는 연결에서는 `awiw_app_discover`로 도구를 찾고 `awiw_app_read`로 호출합니다. `domain`은 영상 `video`, 이미지 `image`, 음악 `music`, 캐릭터 `character`, 결과물 종류 `medium` 중 하나입니다.

## YouTube 계정 조회와 보호된 관리

**설정 → YouTube**에서 연결한 계정의 `awiw_youtube_*` 도구는 같은 앱 서비스를 사용합니다. 읽기 도구는 상태·본인 채널/업로드·Analytics·영상 정보·재생목록/항목·댓글/답글·작업 상태·자산 연결을 제공합니다. OAuth 시작·JSON 등록은 로컬 설정에서 진행하며 토큰/비밀값은 반환하지 않습니다. 이 연결은 외부 AI가 AWIW에 접속하는 MCP OAuth와 별개입니다. [설정과 최소 권한](api.md#youtube-계정-연결과-채널-관리)을 참고하세요.

YouTube 변경은 영상 업로드·정보/공개 상태 수정, 재생목록 생성·항목 추가/제거, 댓글 답글 작성으로 한정합니다. **관리형 ChatGPT 전체 앱 연결은 아래 승인 카드로 실행**하며, 기존 로컬 승인용 6개 도구를 중복 노출하지 않습니다. 다른 호스트와 로컬 stdio에는 기존 `awiw_youtube_video_upload`, `awiw_youtube_video_update`, `awiw_youtube_playlist_create`, `awiw_youtube_playlist_video_add`, `awiw_youtube_playlist_video_remove`, `awiw_youtube_comment_reply` 및 로컬 AWIW 승인 정책을 유지합니다. 그 경로에서는 같은 `approvalRequestId`로 `awiw_operation_get`, 반환된 `jobId`로 `awiw_youtube_job_get`을 조회합니다. 재생목록 항목 제거는 영상 자체를 보존하며 영상·댓글·재생목록 자체 삭제는 제공하지 않습니다.

## ChatGPT 카드로 YouTube 변경 승인

AI 사용(YouTube의 변경되거나 합성된 콘텐츠) 입력 이름은 **`syntheticMedia`**입니다. 비공개 전용 `awiw_youtube_private_upload_prepare`에는 최상위 인자로, 일반 `awiw_youtube_action_prepare`의 `upload`·`video_update`에는 `input.syntheticMedia`로 전달합니다. `true`는 예, `false`는 아니요이며, YouTube의 `status.containsSyntheticMedia`에 대응합니다. `madeForKids` 시청자층과는 별개이고, 생략하면 업로드 선언을 보내지 않으며 수정에서는 기존 값을 유지합니다. 승인 카드에서 선택과 수정 전후 값을 확인하세요. 기존 값은 `awiw_youtube_video_get`의 `item.status.containsSyntheticMedia`로 확인하며, 속성이 없는 응답을 아니요로 해석하지 않습니다.

ChatGPT 도구 인자에 `syntheticMedia`가 없으면 오래된 도구 정의일 수 있습니다. 최신 코드로 **MCP 연결을 재시작한 뒤 ChatGPT의 해당 연결에서 Refresh하고 새 대화에서 인자 목록을 다시 확인**하세요. 설명·태그에 AI 사용 문구를 적는 것은 해당 선언을 전송하는 것과 다릅니다. 이 갱신이나 카드 준비 자체로 업로드·설정 변경이 실행되지는 않습니다.

승인 카드 오류의 `operation`·`stage`는 입력 검증, 서버 요청, 응답 검증 중 어디에서 실패했는지 구분합니다. 확인된 계정·권한·자산·할당량 오류는 안전한 원인 코드로 전달하며, Google 원문·개인 경로·키는 노출하지 않습니다. `requestId`는 카드 준비 요청 ID이고 `cardId`와 다릅니다. 준비가 실패해 `cardId`를 받지 못했다면 요청 ID를 `get`에 넣지 말고, 원인을 바로잡은 뒤 같은 요청 ID와 동일 인자로 준비 결과를 확인하세요. 결정 응답이 끊겼다면 같은 카드/작업을 조회하며 승인을 반복하거나 새 업로드를 자동 생성하지 않습니다.

관리형 ChatGPT 전체 앱 연결에서 `awiw_youtube_action_prepare`에 `{requestId,action,input}`을 전달합니다. `action`은 `upload`, `video_update`, `playlist_create`, `playlist_add`, `playlist_remove`, `comment_reply` 중 하나입니다. 준비는 실제 변경을 실행하지 않습니다. 카드에 표시된 채널·대상·변경 전후 내용·공개 상태를 사람이 확인하고 승인하면, 휴대폰에서도 로컬 AWIW 창을 열지 않고 해당 작업만 실행합니다. 공개 업로드나 공개 전환도 각각의 카드에서 명시적으로 승인해야 합니다. 업로드는 이미 등록된 AWIW 영상 자산만 받으며, 이 일반 카드의 `privacyStatus`는 `private`·`unlisted`·`public` 중 하나를 명시합니다.

`awiw_youtube_action_get`으로 같은 `cardId`의 결정과 `jobId`를 조회합니다. 승인 버튼의 `awiw_youtube_action_decide`는 앱 UI 전용이며 모델이나 일반 도구 gateway에는 노출하지 않습니다. 숨겨진 일회용 키와 현재 인증된 관리형 연결·대화 실행·Google 계정·전체 검토 내용에 묶인 서버 권한을 사용합니다. AI의 `approved:true`, 직렬화한 승인 객체나 일반 HTTP 요청은 승인이 아닙니다. 대상·검토 내용·계정·업로드 파일이 바뀌면 승인하지 않으며, 승인 전 10분이 지나거나 서버/연결이 재시작되면 다시 검토합니다. `Always allow`로 카드의 사람 승인을 생략하지 않습니다.

같은 `requestId`·`cardId`/`operationId`·`jobId`를 유지하세요. 같은 승인 재호출은 새 작업을 만들지 않으며, 중단·재시작·타임아웃 후에도 불확실한 작업을 자동 재실행하지 않습니다. `complete`와 `changeExecuted:true`가 확인되기 전에는 성공으로 해석하지 마세요. 조회·검토·실행 응답에 잘못된 대상이나 확인되지 않은 결과가 있으면 실패/불확실 상태를 유지합니다. PC의 AWIW 서버와 관리형 연결은 계속 실행 중이어야 하며, 최초 Google 연결과 추가 권한 동의는 기존 **설정 → YouTube** 흐름을 사용합니다. 카드와 앱 UI 전용 호출을 지원하지 않는 호스트에 인증 우회 경로를 제공하지 않습니다.

## ChatGPT 카드로 실제 비공개 업로드

관리형 ChatGPT 전체 앱 연결에서 `awiw_youtube_private_upload_prepare`로 카드를 표시합니다. 등록된 영상 자산·본인 채널·제목·설명·태그·시청자층을 검토한 뒤 **비공개 업로드 승인**을 누르면 로컬 AWIW 창을 열지 않고 업로드합니다. 선택형 `madeForKids`는 `true`이면 아동용, `false`이면 아동용 아님입니다. 생략하면 카드에는 미지정으로 표시하고 YouTube에 해당 설정을 보내지 않습니다. AI가 사용자 대신 값을 추정하지 않으며 선택한 값은 승인 내용에 포함됩니다. 예약을 원할 때는 `publishAt`에 한국 시각(예: `2030-02-01T09:00`) 또는 시차가 있는 ISO 시각을 입력합니다. 카드에 표시된 한국 시각과 **예약 공개 업로드 승인**을 확인하면 처음에는 비공개로 올라가고 그 시각에 YouTube가 공개합니다. 생략하면 일반 비공개 업로드입니다. 이미 올라간 비공개 영상은 `awiw_youtube_action_prepare`의 `video_update`에 `input.videoId`와 `input.publishAt`만 지정하세요. 시각을 바꾸면 예약 변경, 명시적인 `null`은 취소입니다. 현재 상태는 `awiw_youtube_video_get`의 `item.schedule`로 조회합니다. 공개한 적 있는 영상은 예약할 수 없습니다. 아래의 `approval_probe`는 별도 무업로드 시험이며 실제 업로드 승인이 아닙니다.

AI는 승인용 일회용 키를 받지 않습니다. 숨겨진 카드 메타데이터·현재 인증된 관리형 연결·등록 파일 fingerprint·Google 연결과 전체 검토 내용에 묶인 서버 권한만 실행을 허용합니다. 승인 시 검토를 다시 확인하며 파일이나 계정이 바뀌면 실행하지 않습니다. 카드 준비는 업로드를 시작하지 않습니다. 승인 전 10분 만료나 연결 재시작 후에는 다시 검토해야 합니다.

승인 후 `cardId`와 같은 `operationId`, 반환된 `jobId`로 추적합니다. `awiw_youtube_private_upload_get`으로 같은 카드의 진행 상태와 완료 영상 ID를 조회합니다. 결과가 불확실하거나 서버가 재시작돼도 자동으로 새 업로드를 만들지 않습니다. 새 `requestId`로 다시 보내지 말고 기존 카드·작업 상태를 먼저 확인하세요. Google 응답에서 비공개가 확인됐을 때만 성공으로 표시합니다. 이 비공개 전용 shortcut과 일반 변경 카드는 별도 요청이므로 같은 영상을 양쪽에서 다시 준비하지 마세요.

진행률의 `bytesSent`는 Google이 확인한 수신 바이트이며 단순 파일 읽기나 송신 예정량이 아닙니다. `308 Resume Incomplete`를 자동 리디렉션으로 따라가지 않고, 검증한 `Range`에 따라 같은 세션을 이어갑니다. 전송 후 응답이 유실되면 원래 세션에 빈 `PUT`으로 상태만 물을 수 있으며, 이 조회는 파일 재전송이나 새 세션 생성이 아닙니다. 100% 수신과 업로드 완료 확정은 구분합니다. YouTube 업로드 목록에 항목·제목·영상 ID가 먼저 나타나도 파일 전송 완료의 근거가 되지 않습니다. Google의 확인된 완료 결과를 받아야 카드가 완료됩니다.

전송 완료 후에는 `awiw_youtube_video_processing_get`에 본인 `videoId`를 전달해 **YouTube 처리 중 / 처리 완료 / 처리 실패**를 조회할 수 있습니다. 일반·비공개 업로드 카드도 같은 `processing` 상태를 선택적으로 표시합니다. 처리 조회가 실패해도 이미 확인된 전송 완료가 취소되지는 않으며, `processing.status:unavailable`은 처리 상태 확인 불가를 뜻합니다. 처리 진행률·남은 시간은 Google의 추정치이고 정보가 없거나 서로 모순되면 완료로 단정하지 않습니다. 원본 `sourceResolution`이 4K이거나 `definition:hd`여도 재생용 2160p 준비를 증명하지 않습니다. YouTube Data API는 해상도별 준비 완료를 제공하지 않아 `ultraHdReady`는 항상 `null`, `ultraHdReadiness`는 `not_exposed_by_youtube_data_api`입니다. 실제 4K 재생 가능 여부는 YouTube 플레이어/Studio에서 확인하세요.

## ChatGPT 안에서 승인 카드 시험

관리형 ChatGPT 전체 앱 연결에는 `awiw_youtube_approval_probe_prepare`와 `awiw_youtube_approval_probe_get`이 있습니다. 기존 등록 영상 자산과 본인 채널의 비공개 업로드 검토를 카드로 표시합니다. 카드의 **시험 승인 / 거절**은 승인 전달만 기록하며 **영상을 업로드하지 않습니다**. 이 시험 카드를 실제 변경 카드의 승인이나 원격 업로드 완료로 해석하지 마세요.

승인 버튼은 앱 UI 전용 도구를 호출합니다. 일회용 키는 AI에게 보이는 응답에서 제외하고 숨겨진 카드 메타데이터로만 전달합니다. `approved:true` 같은 인자로 승인할 수 없습니다. 요청은 현재 관리형 연결 실행·채널·자산 파일·제목·설명·태그에 묶이며 10분 후 또는 서버/연결 재시작 시 승인할 수 없습니다. 같은 결정의 재호출은 새 작업을 만들지 않습니다. 응답이 불확실하면 같은 `probeId` 상태를 조회하세요. 연결이 다시 시작됐다면 새 시험 카드를 요청하세요.

ChatGPT가 도구 목록을 저장해 둔 경우 앱 설정에서 Refresh가 필요합니다. 카드와 UI 전용 도구 지원은 호스트에 달려 있습니다. 카드가 없거나 버튼을 사용할 수 없다면 로컬 승인 정책을 우회하지 않습니다. 시험은 기존 Google 업로드 사전 검토 권한을 요구하며 토큰이나 클라이언트 비밀값을 반환하지 않습니다.

## 기존 앱에 연결하기

전체 앱 연결에는 **캐릭터** 조회·새 버전·후보 생성·참조 준비·교정 결과 연결 도구도 포함됩니다. 먼저 Character 카탈로그에서 선택 환경의 준비 상태를 확인하고 저장 캐릭터를 읽습니다. 화면과 MCP는 같은 생성 설정과 저장 서비스를 사용합니다. 생성 요청 ID를 유지한 채 상태를 조회하면 완료 결과를 저장·연결하며, 응답이 끊겼다고 새 요청으로 다시 생성하지 않습니다. 참조 승인은 실제 이미지를 확인한 뒤 별도로 기록합니다.

**AI 인플루언서**도 전체 앱 연결에서 사용할 수 있습니다. 예를 들어 “저장된 캐릭터로 세로 영상을 만들고, 손을 흔들며 ‘좋은 아침’이라고 말하게 해줘”처럼 요청할 수 있습니다. AI는 `influencer_catalog`로 현재 환경과 옵션을 확인하고, `influencer_work_create/get/update`로 같은 저장 작품의 캐릭터·동작·장소·대사·노래·소리와 출력 설정을 작성합니다. `influencer_preflight`는 승인된 참조의 Picture 순서와 실제 생성 프롬프트·준비 상태를 생성 없이 확인합니다. 실행은 기존 `influencer_production_generate/get/stop/select`를 사용하고, 완료 영상은 공통 미디어 미리보기로 보여줍니다. 웹앱 전용 채팅과 외부 MCP는 같은 제작 서비스를 사용하며, 연결된 채팅의 기존 허용 권한이 적용됩니다.

시나비크와 AI 인플루언서의 전용 채팅은 현재 앱이 연결한 로컬 `awiw_synavique_app`을 사용합니다. 다른 전역 AWIW 연결은 서로 다른 설치·자료를 가리킬 수 있으므로 대신 사용하지 않습니다. 제공 도구와 실행 승인은 별개이며 기존 클라이언트의 권한 확인을 따릅니다.

실행 주체·활동 기록·영수증 보존과 손상 복구는 [MCP 실행 이력과 복구](mcp-execution-history.md)를 참고한다. 실제 도구의 효과·확인 분류와 입력은 현재 MCP 카탈로그에서 확인한다.

### ChatGPT 터널 키의 만료와 연결 상태

설정의 **OpenAI 터널 연결**은 ChatGPT·Codex의 원격 터널 경로이며, **Codex 로컬 연결**은 이 PC의 앱·CLI에 등록하는 stdio 경로다. 터널 화면 오른쪽 위의 **연결 가이드**에서 처음 연결과 키 교체 절차를 볼 수 있다. **터널 시크릿키 (API key)**에는 [Runtime API keys](https://platform.openai.com/settings/organization/api-keys)에서 만든 secret key 값을 입력한다. 기존 터널의 조직을 선택하고 Restricted, Tunnels Read + Use로 발급한다.

현재 실행 키의 최소 권한으로 만료일을 자동 조회하는 공식 경로는 확인되지 않았다. **키 만료 기록**에서 발급 화면에 표시된 날짜나 ‘만료 없음’을 직접 기록하면 오른쪽에 남은 달력 날짜를 표시한다. ‘미기록’은 만료 없음과 다르다. 이 정보는 사용자 기록이며 OpenAI가 검증한 유효기간이나 키 사용 허가가 아니다. 실제 유효성은 기존 연결 검사로 확인하고, 날짜 기록만으로 연결을 끊거나 키를 연장하지 않는다. 실행 중에도 키 재입력·중지 없이 기록만 바꿀 수 있으며, 새 키를 저장하면 이전 키의 날짜는 승계하지 않는다. 세션 전용 키의 기록은 세션과 함께 사라지고 PC에 저장한 키의 기록은 해당 암호화 자격증명 파일과 함께 보존된다.

‘이 PC에 연결 키 저장’은 Windows 계정으로 암호화해 보관한다는 뜻이며, 발급처에서 정한 만료 시간을 연장하지 않는다. 만료·폐기된 키는 터널을 중지하고 유효한 Tunnels Read·Use 키를 입력·저장한 뒤 다시 시작한다. 기존 터널 ID와 ChatGPT 플러그인 등록·OAuth 승인을 다시 만들 필요는 없다.

공식 클라이언트의 `/healthz`는 프로세스 생존, `/readyz`는 MCP 시작 준비를 나타낸다. 이 둘이 정상이어도 중계 서버에 실제로 접속했다고 단정할 수 없다. AWIW는 소유한 클라이언트의 `/health?details=true`에서 최근 정상 폴링 시각·현재 상태·연속 실패를 제한된 크기로 읽어 중계 접속도 확인한다. 원문 로그·요청 인자·키는 연결 상태에 저장하지 않는다. 실패나 오래된 성공 시각은 ‘준비 완료’로 표시하지 않는다.

실행 중 ‘Check’도 최근 중계 접속을 다시 확인한다. 중지 상태의 공식 `doctor`는 설정 검증이며, 실제 연결을 확인하려면 터널을 시작한 뒤 ChatGPT에서 MCP 도구를 호출한다. 중계 접속 확인과 실제 대화에서의 호출 성공은 별개다. 상세 상태 형식을 읽을 수 없는 클라이언트 버전은 접속을 추측하지 않고 확인 불가로 남긴다. [OpenAI 공식 터널 안내](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)를 함께 참고한다.

기존 곡의 구간 수정·끝부분 이어쓰기는 [Music Repaint 안내](music-repaint.md)를 참고한다. 기존 앱 권한에서 등록 음악 자산을 소스로 사용하며, 지원 런타임의 실제 준비 상태를 먼저 확인한다.

로컬 MCP는 실행 중인 AWIW의 기존 HTTP 서비스를 호출하는 stdio 어댑터다. 자체 데이터베이스나 별도 AWIW 서버를 만들지 않는다. 아래의 선택형 원격 MCP도 같은 도구 구현을 사용한다. 앱을 먼저 `npm start` 또는 Windows의 `start.cmd`로 실행한다. Comfy 관련 도구는 등록된 환경 ID를 선택하며, 실행·노드 조회에는 해당 환경의 상태도 확인해야 한다.

일반 사용자는 `start.cmd`로 앱 전용 Node와 실행용 의존성을 준비한 뒤, 설정 화면이 생성한 MCP 실행 파일·인수를 등록한다. 아래는 stdio 등록 형식의 예시이며, 이를 감싸는 설정 키는 클라이언트마다 다르다.

Windows 소스의 `start.cmd`는 시스템 Node 설치 여부와 관계없이 전용 Node를 `runtimes/node` 아래에 자동 준비해 사용한다. 준비된 실행용 패키지는 manifest로 확인한 `node/node.exe`를 사용하며, 직접 개발용 CLI를 실행하는 경로는 별도다. [첫 실행 준비와 복구](first-run.md)에서 받은 파일에 맞는 경로를 확인한다.

```json
{
  "command": "node",
  "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173"]
}
```

앱을 다른 폴더에 두었다면 `mcp/stdio.mjs` 경로를 바꾼다. 클라이언트가 `node`를 찾지 못하면 실제 Node 실행 파일의 절대 경로를 사용한다. Node가 포함된 배포본은 앱 폴더의 `node/node.exe`를 사용할 수 있다. npm 실행 배너가 protocol stdout에 섞이지 않도록 클라이언트에서 Node와 script를 직접 실행한다.

기본 주소는 `http://127.0.0.1:4173`이며 앱의 `PORT`를 바꿨다면 `--url`도 같은 포트로 지정한다. `AWIW_DATA_DIR`은 **AWIW 서버의 데이터 폴더 설정**이다. MCP에 별도 데이터 폴더를 만들어 연결하지 않는다. MCP 연결에 사용하는 옵션은 `--url`, `--timeout-ms`와 아래 권한 플래그다.

- `--url`: HTTP loopback root 주소만 허용한다. `127.0.0.1`, `localhost`, `::1`을 지원하고 `localhost`는 `127.0.0.1`로 정규화한다. 원격 주소·HTTPS·경로·query/hash·userinfo·redirect는 받지 않는다. Comfy의 8188/8189가 아니라 **AWIW 서버 주소**를 지정한다.
- `--timeout-ms`: 기본 30,000ms, 허용 범위 1,000~300,000ms. 호출 대기 시간이며 생성 작업의 실행 제한이 아니다.
- `node mcp/stdio.mjs --help`: 현재 코드의 옵션 설명을 stderr로 출력한다.

등록 후 `awiw_environments_list`, `awiw_settings_read`, `awiw_model_hub_list` 같은 조회부터 확인한다. 도구 목록은 AWIW가 꺼져 있어도 표시되지만 실제 호출에는 앱 서버가 필요하다. 기존 initialize 방식과 `2026-07-28` 프로토콜을 지원한다.

MCP 어댑터 코드를 업데이트했다면 클라이언트의 해당 연결을 중지한 뒤 다시 연결해 새 MCP 프로세스를 실행한다. 이번 준비 상태 전달 수정에는 AWIW 서버나 ComfyUI 재시작이 필요하지 않다.

## 공통 MCP와 서비스별 연결 방식

AWIW의 도구·입력 검증·권한은 공통 MCP 계약이며, 연결 방식과 외부 서비스의 계정 권한은 별개다. [MCP 표준](https://modelcontextprotocol.io/specification/latest/basic/transports)은 로컬 자식 프로세스를 실행하는 STDIO와 원격 MCP endpoint를 사용하는 Streamable HTTP를 구분한다. 현재 AWIW의 `http://127.0.0.1:4173`은 **앱 내부 REST 주소**이며 Streamable HTTP MCP endpoint가 아니다. 원격 MCP 미리보기를 직접 시작하면 별도 loopback 포트에 제한된 MCP listener를 만들고 그 경로만 터널에 연결한다.

| 연결 | AWIW에서 제공하는 경로 |
| --- | --- |
| STDIO를 지원하는 로컬 AI 클라이언트 | 위의 `mcp/stdio.mjs` 실행 명령을 등록한다. 클라이언트가 MCP 자식 프로세스를 실행하며 OpenAI 터널이 필요하지 않다. |
| ChatGPT 웹 | 공식 [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)이 고정된 AWIW MCP 자식 프로세스에 전달한다. 터널 관리·키·조직 및 워크스페이스 연결은 OpenAI 전용이다. |
| Claude 웹 | 아래의 **Claude 웹 원격 MCP OAuth 연결**에서 Cloudflare Quick Tunnel의 임시 주소 또는 Tailscale Funnel의 기기 HTTPS 주소를 선택한다. OAuth는 서비스별 정확한 callback을 검사한다. OpenAI 터널 ID나 키를 공유하지 않는다. |
| Grok 웹 | 아래의 **Grok 웹 연결 안내**에서 Claude와 같은 HTTPS listener·주소·권한 설정을 재사용한다. 각 서비스의 OAuth 승인은 별도다. 연결 권한과 등록 도구 수만으로 실제 생성·미디어 표시·재시작 복원이 검증된 것은 아니다. |

예를 들어 [Claude Desktop의 로컬 MCP](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)는 로컬 실행이나 데스크톱 확장 패키지를 사용한다. [Claude의 원격 커넥터](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)는 Anthropic 클라우드에서 접근하므로 같은 방식으로 취급하지 않는다.

### 설정 화면에서 로컬 앱 선택하기

**Settings → AI connections → Desktop MCP apps**에서 사용할 앱을 선택하면 해당 형식의 설정과 등록·확인 방법을 볼 수 있다. 복사할 실행 파일·MCP 파일·작업 폴더·포트는 현재 실행 중인 AWIW에서 자동 생성한다. 예시 경로나 Comfy의 모델 폴더가 아니다. 배포본의 내장 Node로 AWIW를 실행했다면 MCP 설정에도 그 내장 Node 경로가 들어간다.

| 앱 | 등록 위치와 확인 |
| --- | --- |
| Claude Desktop | Settings → Developer → Edit Config의 `mcpServers`에 `awiw-local`을 추가한다. 앱을 완전히 종료한 뒤 다시 실행하고 연결 도구를 확인한다. 절대 실행 파일·인수를 사용하므로 이 형식에는 `cwd`를 넣지 않는다. |
| Codex | Settings → MCP servers에서 등록하거나 `~/.codex/config.toml`에 해당 TOML 항목을 추가한다. 연결을 재시작하고 도구 목록을 확인한다. |
| Gemini CLI | `~/.gemini/settings.json`의 `mcpServers`에 항목을 추가한다. Gemini CLI를 다시 실행하고 `/mcp`로 상태를 확인한다. [공식 안내](https://geminicli.com/docs/tools/mcp-server/)를 참고한다. |
| 기타 로컬 MCP 앱 | 공통 JSON의 실행 파일·인수·작업 폴더를 앱의 STDIO 설정에 맞게 등록한다. 앱별 입력 형식과 권한 승인은 다를 수 있다. |

복사는 다른 앱에 자동 등록하거나 연결을 허용하는 작업이 아니다. 기존 설정 파일 전체를 덮어쓰지 말고 AWIW 항목을 추가한다. 앱 폴더를 옮기거나 AWIW 포트를 바꾸면 새 실행 상태에서 설정을 다시 복사해 외부 앱의 기존 등록을 갱신한다. 이 화면에서 전체 앱 기능을 선택하지 않은 로컬 설정은 아래 계획용 조회 프로파일을 사용한다. 선택한 권한과 실제 등록 목록을 함께 확인한다.

### 계획용 조회 프로파일

외부 AI에 모델·노드 정보를 읽고 프롬프트나 워크플로를 준비하는 범위만 제공하려면 공통 STDIO에 `--profile planning-readonly`를 추가한다.

```json
{
  "command": "node",
  "args": ["C:/GitHub/AWIW-WEB/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173", "--profile", "planning-readonly"]
}
```

이 프로파일은 클라이언트의 표시 필터가 아니라 **서버 등록 자체를 아래 조회 기능으로 제한**한다. 변경 권한 플래그와 함께 사용하면 시작을 거부한다. 프로파일을 생략한 기존 연결은 기본 조회 도구와 독립 권한 플래그를 그대로 사용한다. 현재 도구 목록은 연결의 discovery 응답으로 확인한다.

- `awiw_environments_list`, `awiw_runtime_read`
- `awiw_model_hub_list`, `awiw_model_hub_bundle_get`
- `awiw_nodes_search`, `awiw_node_describe`, `awiw_workflow_validate`

노드 조회와 워크플로 검사는 선택한 Comfy 환경에 접속할 수 있지만 생성 작업을 제출하지 않는다. 생성·저장·다운로드·설치·설정 변경·Activity/로그 읽기는 이 프로파일에 포함하지 않는다. 모델 준비 상태와 검사 성공은 실제 생성 성공·품질·VRAM 적합성을 보장하지 않는다.

### AWIW가 관리하는 ChatGPT 웹 터널

관리형 터널은 현재 **Windows x64**에서 제공한다. 다른 플랫폼에서도 위의 일반 STDIO 연결은 별도로 사용할 수 있다. 기본은 사용자가 직접 시작하는 방식이며, **AWIW 시작 시 자동 연결**을 선택하고 설정을 저장하면 다음 AWIW 실행·서버 재시작 때 기존 연결을 복원한다. 기존 사용자 설정에 자동 연결을 임의로 켜지는 않는다.

관리형 OpenAI 터널은 일반 STDIO와 같은 도구 구현을 쓰되, `mcp/tunnel-stdio.mjs`를 인수 없이 실행한다. 기본은 위의 `planning-readonly`이며, 아래의 이미지 생성·저장 옵션을 명시적으로 저장한 경우에만 `image-create` 도구를 제공한다. 실제 등록 목록은 현재 연결에서 확인한다. 이 선택은 AWIW가 `AWIW_TUNNEL_PROFILE`로 자식 프로세스에 전달한다. 이 자식 프로세스는 `AWIW_TUNNEL_AWIW_URL`로 전달된 HTTP loopback 앱 주소만 사용하고, OpenAI 터널·다른 제공자의 자격증명을 포함한 불필요한 환경 변수를 공통 STDIO 모듈 로드 전에 제거한다. 이 환경 정리는 일반 `mcp/stdio.mjs` 연결에는 적용하지 않는다.

AWIW의 터널 시작·중지·상태 관리는 로컬 공식 클라이언트의 실행을 관리하는 기능이다. OpenAI의 최초 터널 등록, 필요한 계정 권한과 ChatGPT 플러그인 연결을 대신 허용하지 않는다. 터널 실행 키는 공식 `tunnel-client`가 사용하며 AWIW의 조회 도구에 전달할 필요가 없다.

실행 키는 기본적으로 **현재 AWIW 세션의 메모리에만 보관**하고 앱을 종료하면 다시 입력한다. Windows에서 사용자가 기억하기를 선택한 경우에만 현재 Windows 계정의 DPAPI로 보호해 저장하며, 일반 설정·프로파일에는 키 원문을 저장하지 않는다. 저장한 키를 지워도 OpenAI에서 발급한 키 자체가 폐기되지는 않는다. 키의 만료·권한 변경은 OpenAI에서 관리한다.

이미 입력한 키의 보관 방식은 **터널 실행 중에도** ‘이 PC에 연결 키 저장’을 바꾸고 ‘연결 설정 저장’으로 적용한다. 키를 다시 입력하거나 터널을 중지할 필요가 없다. 저장 옵션을 끄면 로컬 암호문만 제거하고 현재 연결과 세션 키는 유지한다. 터널 ID 변경·키 교체·키 제거는 연결 중지 후 진행한다.

**AWIW 시작 시 자동 연결**은 공식 클라이언트와 터널 ID가 준비돼 있고, 키가 이 Windows 계정의 DPAPI로 저장된 경우에만 켤 수 있다. 세션 키를 자동으로 디스크에 저장하지 않는다. 이 옵션도 실행 중인 터널을 끊지 않고 별도로 저장할 수 있으며, 옵션을 끄더라도 현재 연결은 유지한다. 키 저장을 끄거나 키를 제거하면 자동 연결도 꺼진다. 자동 연결은 저장한 설정으로 기존 터널을 실행하는 동작이며 새 터널·키·플러그인을 만들거나 외부 권한을 추가하지 않는다.

복원은 실제 AWIW 서버가 loopback 주소에서 준비된 뒤 실행한다. 생성자나 상태 조회만으로 연결·다운로드를 시작하지 않는다. 설치 파일·저장 키·네트워크·OpenAI의 키 만료나 권한 때문에 연결이 실패해도 AWIW 자체는 계속 실행하며, 설정 화면에서 실패 이유를 확인하고 다시 시작할 수 있다. 이 옵션은 Windows 로그인 시 AWIW 프로그램 자체를 실행시키는 설정과는 별개다.

최초 연결은 다음 순서로 준비한다.

1. [OpenAI Platform의 Tunnels](https://platform.openai.com/settings/organization/tunnels)에서 터널을 만들거나 선택하고 사용할 조직과 ChatGPT 워크스페이스 연결을 확인한다. 터널 생성·수정 권한과 실행 권한은 별도다.
2. 해당 터널을 읽고 사용할 수 있는 **Tunnels Read + Use** 실행 키를 준비한다. 장기 실행용으로 Admin 키를 사용하지 않는다. 계정의 키 입력·발급과 외부 서비스 동의는 사용자가 처리한다.
3. AWIW에서 공식 클라이언트를 설치하고 터널 ID와 실행 키를 입력한 뒤 연결 검사와 시작을 진행한다. 별도 PowerShell 창을 유지할 필요가 없다.
4. [ChatGPT Plugins](https://chatgpt.com/plugins)에서 custom MCP의 연결 방식을 Tunnel로 선택해 같은 ID를 등록하고, 대화에서 실제 조회 도구를 호출한다. 표시 이름은 **AWIW**를 사용하고, 전체 앱 연결의 설명은 [전체 기능 연결 안내](local-mcp-partner-2026-10-19.md)를 따른다. AWIW에서 시작하는 것만으로 이 외부 플러그인 등록이 완료되지는 않는다.

상태는 **앱 응답**, **터널 실행·준비 상태**, **외부 서비스에서 실제 도구 호출 성공**을 구분한다. 로컬 터널이 healthy/ready라고 해서 ChatGPT 플러그인의 등록·권한·실제 호출까지 확인된 것은 아니다. OpenAI 터널을 실행해도 선택한 프로파일 밖의 조회·변경 도구를 자동으로 공개하지 않는다.

#### 선택형 이미지 생성·저장 권한

**ChatGPT 도구 권한 → 이미지 생성·저장 허용**은 기본으로 꺼져 있다. 켜면 기존 조회 도구에 `awiw_image_catalog`, `awiw_image_generate`, `awiw_image_job_get`, `awiw_image_save`를 추가한 **`image-create`** 프로파일을 제공한다. 화면의 로컬 MCP 복사 설정과 Claude의 조회 전용 연결·OAuth 승인은 바뀌지 않는다.

1. AWIW에서 ChatGPT 터널을 **Stop**한 뒤 이미지 생성·저장 옵션을 선택하고 **연결 설정 저장**을 누른다. 저장한 터널 ID·실행 키·자동 연결 설정은 유지하며 키를 다시 입력할 필요가 없다.
2. **Start tunnel**로 새 도구 목록을 실행한다. [ChatGPT Plugins](https://chatgpt.com/plugins)의 기존 연결을 열어 **Refresh**하고 선택한 프로파일의 현재 도구 목록이 표시되는지 확인한다. 새 대화를 열고 입력창에서 `@`로 해당 플러그인을 선택한다. 도구 변경 후 Refresh와 새 대화가 필요하다는 [OpenAI 공식 연결 안내](https://developers.openai.com/plugins/deploy/connect-chatgpt)를 따른다.
3. 환경과 `awiw_image_catalog`에서 모델 준비 상태·지원 recipe·기본 설정을 읽고 프롬프트를 작성한다. `awiw_image_generate`로 한 장을 생성하고 `awiw_image_job_get`으로 결과를 확인한 뒤, 사용자가 요청한 `awiw_image_save`로 해당 출력 한 장을 기존 이미지 자산에 저장한다. 생성 완료와 자산 저장은 별도 단계다.

이 권한은 기존 이미지 컴포저의 단일 이미지 생성과 그 결과 저장에만 사용한다. 모델 다운로드·설치, 런타임 실행, 임의 workflow·파일 경로·외부 URL 전달, LoRA·refiner·upscale, 기존 자산 삭제·덮어쓰기와 디렉터 실행은 포함하지 않는다. 필요한 모델이 없으면 준비 상태를 알리며 이 프로파일로 자동 설치하지 않는다. 옵션을 끄려면 같은 중지·저장·시작 절차를 거친 뒤 ChatGPT의 도구 목록도 갱신한다.

생성에는 소문자 UUID 형식의 **`requestId`를 한 번 정해 유지**한다. 응답이 끊기거나 시간 초과로 접수 여부가 불확실하면 원래 ID로 `awiw_image_job_get`부터 조회한다. 상태가 미확정인 동안 새 ID로 재생성하지 않는다. 같은 요청을 다시 전달할 때도 원래 ID와 내용을 유지한다. 저장 응답이 불확실할 때도 같은 ID로 저장 영수증을 먼저 확인한다. 중복 방지는 기존 작업 기록이 보존된 범위에서 제공하며, 오래된 기록이 없다는 이유로 실행되지 않았다고 판단하거나 자동 재생성하지 않는다. MCP 대기 취소가 이미 접수된 Comfy 생성을 취소한다는 뜻은 아니다.

### Claude 웹 원격 MCP OAuth 연결

**Settings → AI connections → Web service → Claude web**에서 사용자가 연결 방식을 선택하고 동의해 시작한다. 현재 관리형 실행은 **Windows x64**에서 제공한다. 처음에는 자동으로 시작하지 않으며, Tailscale 방식에서만 사용자가 별도로 자동 시작을 저장할 수 있다. 어느 방식을 골라도 기존 ChatGPT 연결의 터널 ID·실행 키·설정을 공유하거나 변경하지 않는다. Grok web 안내도 같은 원격 연결 owner를 사용하며 서비스 선택만으로 설정·주소·승인을 변경하거나 재연결하지 않는다.

| 연결 방식 | 준비와 주소 | AWIW 재시작 후 |
| --- | --- | --- |
| **임시 주소 · Cloudflare Quick Tunnel** | 검증된 공식 `tunnel-client` 배포의 `cloudflared`를 재사용한다. Cloudflare 계정·도메인은 필요 없다. | 새 주소가 발급되고 이전 승인 정보가 폐기된다. Claude에서 새 URL을 등록·승인한다. |
| **같은 주소 유지 · Tailscale Funnel** | 공식 Tailscale 앱 설치·로그인·이 PC의 HTTPS/Funnel 허용이 필요하다. 별도 도메인 없이 이 기기의 `*.ts.net` 주소를 사용한다. | 기기·tailnet 이름을 유지하면 같은 주소를 사용한다. **이 PC에 외부 서비스 승인 저장**을 켰을 때만 승인 정보를 복원한다. |

이 경로는 AWIW의 화면·REST 포트 전체를 공개하지 않는다. `127.0.0.1`의 별도 임의 포트에 MCP와 OAuth용 listener를 열고, 이 listener만 선택한 터널에 연결한다. 기본 `/mcp`는 위의 **계획용 조회 프로파일**를 유지한다. 이미지 옵션을 켠 경우에만 같은 listener의 `/mcp-image`를 별도로 제공한다. 그 밖에는 인증 방식 검색 metadata와 OAuth 등록·승인 endpoint만 공개한다. 요청과 응답은 선택한 중계 서비스를 거쳐 외부 AI 서비스에 전달된다.

OAuth 프로토콜 처리는 기존 구현인 [`oidc-provider` 9.12.2](https://github.com/panva/node-oidc-provider)를 사용한다. Authorization Code와 PKCE로 외부 클라이언트를 연결하고, 실제 도구 사용 권한은 **로컬 AWIW 화면에서 PC 사용자가 승인한 요청에만** 부여한다. AWIW에 외부 서비스의 계정 비밀번호를 입력하거나 AWIW 회원 계정을 만드는 기능이 아니다. 클라이언트가 제공한 이름만 믿지 말고, 방금 자신이 시작한 요청인지와 callback 주소·권한 범위를 함께 확인한다. Claude의 정확한 callback은 `https://claude.ai/api/mcp/auth_callback`과 `https://claude.com/api/mcp/auth_callback`이다. Grok의 정확한 callback은 아래 안내에 별도로 적었다. 임의 callback URL이나 모든 외부 서비스에 자동 허용하지 않는다. callback을 지원하는 코드가 있다는 사실과 해당 서비스의 실제 도구 호출 검증은 구분한다.

OAuth 실행에는 **Node.js 24 LTS를 권장**한다. 앱의 일반 최소 조건인 `>=24`와 OAuth 라이브러리의 지원 조건은 같지 않다. Node.js 25처럼 LTS가 아닌 버전에서는 `oidc-provider`가 unsupported runtime 경고를 출력하며, 동작 시험이 통과해도 제작자가 지원하는 실행 환경으로 간주하지 않는다. 이 연결 기능은 사용자의 Node 설치나 AWIW 실행 런타임을 자동 교체하지 않는다.

기본 도구 사용 권한은 **`awiw:planning:read`**다. 이미지용 주소에는 별도의 **`awiw:image:create`** 승인이 추가로 필요하다. `offline_access`는 승인받은 동일 권한의 토큰 갱신용 범위이며 새 도구를 허용하지 않는다. OAuth 접근 토큰은 opaque token으로 발급하며, 화면·일반 상태 응답에 원문을 표시하지 않는다. 사용자가 토큰을 복사할 필요도 없다.

**Claude의 선택적 이미지 생성·저장:** 연결을 중지하고 **이미지 생성·저장 허용 → 연결 설정 저장 → 연결 시작** 순서로 적용한다. 기존 조회 주소 `/mcp`·커넥터·OAuth 승인은 유지된다. 새 **이미지 주소 복사**로 `/mcp-image`를 별도 Claude 커넥터에 등록하고, 로컬 AWIW에 표시되는 새 이미지 권한 요청을 직접 승인한다. 이미지 커넥터는 `image-create`의 조회·이미지 레시피·한 장 생성·작업 확인·해당 결과 자산 등록 도구를 제공한다. 다운로드·삭제·설정 변경·디렉터 권한은 포함하지 않는다. 설치된 Image Composer 레시피와 위 ChatGPT 이미지 경로의 동일한 생성·저장 구현을 재사용한다.

Claude 계정에서 커스텀 커넥터 개수를 제한할 수 있다. 별도 조회 연결과 이미지 연결을 동시에 등록할 수 없다면 사용자가 원할 때 기존 등록을 이미지 주소로 교체해 조회와 이미지 도구를 함께 사용할 수 있다. 제거·재등록이 필요한 경우 기존 채팅과 AWIW의 조회 승인 기록은 남지만 Claude의 기존 등록·도구별 권한은 유지되지 않을 수 있다. AWIW는 이 교체를 자동으로 실행하지 않는다.

토큰은 정확한 resource와 scope에 묶인다. 조회 토큰·준비 검사 키로는 이미지 주소에 접근할 수 없고, 이미지 토큰도 조회 주소의 기존 승인으로 취급하지 않는다. 이전 조회 승인이 토큰 갱신만으로 이미지 권한을 얻지 못한다. 옵션을 끄면 이미지 접근을 차단하지만 저장한 조회·이미지 승인 기록 자체를 삭제하지는 않는다. 재시작 시 저장한 옵션을 복원하며, 유효한 이미지 승인은 옵션을 다시 켰을 때 사용할 수 있다. 옵션의 활성화·OAuth 승인·실제 생성 성공은 각각 따로 확인한다. 이 분리는 [MCP의 resource 및 audience 검증 원칙](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization)을 따른다.

Quick Tunnel 또는 승인 저장을 끈 Tailscale 연결은 등록·승인·토큰을 현재 서버 메모리에만 보관한다. **Stop 또는 AWIW 서버 종료 시 폐기**하므로 다시 승인해야 한다. Tailscale에서 **이 PC에 외부 서비스 승인 저장**을 명시적으로 켜면 OAuth 등록·승인·유효한 토큰과 서버 식별 정보를 현재 Windows 계정의 DPAPI로 보호한 암호문으로 저장한다. OpenAI 실행 키 저장과는 별도다. 저장한 정보는 같은 HTTPS issuer에만 복원하며, 손상되거나 다른 주소의 정보라면 조용히 덮어쓰지 않고 복원을 거부한다.

저장은 무기한 승인이 아니다. 접근 토큰은 짧게 만료되며, 승인·갱신 토큰은 **최초 승인부터 최대 30일**이다. 토큰을 갱신해도 이 절대 한도가 늘어나지 않으며, 만료 후에는 Claude에서 로그인·승인을 다시 진행한다. 연결을 중지하면 저장 여부와 관계없이 MCP listener부터 닫아 현재 도구 접근을 차단한다. 저장을 켠 경우에만 다음 시작에 유효한 승인을 복원한다.

Tailscale에서 **승인 저장**과 **자동 시작**을 모두 켜 둔 정상 연결의 공유 프로세스가 예기치 않게 종료되면, 같은 주소와 저장된 승인으로 5·15·30·60·120초 간격으로 최대 5회 재연결한다. 60초 이상 정상 연결을 유지한 뒤에는 재시도 한도를 새로 시작한다. 수동 중지·설정 변경·주소 변경·권한/인증/프로토콜 오류는 자동 재연결을 멈춘다. Quick Tunnel은 대상이 아니며, 실패한 생성·업로드 등 도구 작업을 자동으로 다시 실행하지 않는다.

연결 상세에서 **자동 재연결**과 **마지막 연결 중단**을 확인할 수 있다. 로컬 데이터 폴더의 `ai-connections/remote/connection-events.jsonl`에는 종료 시각·코드·시그널, 식별된 원인 범주와 재시도 결과를 최대 128KiB·1,000건으로 보관한다. 토큰·주소·도구 입력·프로세스 출력 원문은 기록하지 않는다. 종료 코드와 출력만으로 직접 원인을 식별할 수 없으면 원인을 알 수 없는 상태로 남긴다.

**Approval**은 선택한 서비스·주소·현재 권한에 맞는 유효한 OAuth 승인이 있을 때, **Call**은 해당 연결에서 실제 도구 호출을 오류 없이 처리했을 때 표시된다. 다른 서비스의 승인 수나 준비 확인 요청은 대신 사용하지 않는다. ChatGPT의 **In ChatGPT**와 **Actual call**도 현재 소유한 터널의 실제 목록/호출 응답을 기준으로 표시하며 플러그인 관리 화면의 설치 상태를 조회하는 기능은 아니다. 새 터널에서는 새 호출로 확인한다. 호출 체크는 영상 생성·업로드 같은 장기 작업 전체의 완료를 뜻하지 않으므로 작업 결과는 별도로 조회한다.

연결 준비는 다음 세 단계로 표시한다. 주소가 출력되거나 터널 프로세스가 실행된 것만으로 준비 완료라고 판단하지 않는다.

| 단계 | 확인하는 내용 | 기본 대기 한도 |
| --- | --- | --- |
| 터널 연결 | Quick Tunnel의 edge 등록 또는 Tailscale Funnel의 공개 HTTPS 준비 안내를 확인 | 60초 |
| DNS 준비 | 현재 PC의 DNS 조회에서 선택한 공개 hostname의 IP 주소가 확인되는지 검사 | 300초 |
| HTTPS 응답 | 외부 HTTPS `/mcp`에 인증된 `tools/list`를 요청해 선택한 조회 프로파일의 정확한 도구 목록이 반환되는지 검사 | 60초 |

위의 **터널·DNS·HTTPS 확인에는 합계 최대 420초(7분)의 대기 한도**를 둔다. 런타임 파일 검증이나 로컬 listener 준비 같은 사전 작업까지 포함해 Start 요청 전체가 반드시 420초 안에 끝난다는 뜻은 아니다. 매번 한도만큼 기다리는 기능이 아니라 준비된 즉시 다음 단계로 넘어간다. DNS가 일시적으로 확인되지 않으면 해당 단계의 남은 시간 안에서 다시 조회하며, HTTPS 확인 중 DNS 오류가 발생해도 기존 대기 한도를 새로 늘리지 않는다. 기다리는 중에도 **Stop**을 사용할 수 있다. 확인 단계의 제한 시간을 넘기면 실패한 단계와 이유를 표시하고 해당 연결을 중지한다. 이 시간은 외부 DNS 게시나 캐시 갱신이 반드시 끝난다는 보장이 아니다.

현재 관리형 Quick Tunnel은 [Cloudflare가 안내하는 HTTP/2 전송](https://developers.cloudflare.com/tunnel/troubleshooting/)을 명시해 사용한다. Cloudflare 연결 등록 뒤 DNS 확인을 시작하지만, **edge 연결·현재 PC의 DNS 응답·HTTPS MCP 응답은 각각 별도 증거**다. DNS 단계 실패만으로 Cloudflare 전체 장애를 단정하거나 OAuth 실패로 분류하지 않는다. HTTPS 준비 완료 역시 OAuth 승인이나 Claude의 실제 도구 호출 성공을 뜻하지 않는다.

Claude에서 확인할 순서는 다음과 같다.

1. AWIW에서 연결 방식을 선택하고 **연결 설정 저장**으로 적용한다. Quick Tunnel은 공용 런타임을 준비하고, Tailscale은 아래의 최초 설정을 마친다. 선택한 조회 도구 연결에 동의한 뒤 **Start connection**을 누른다. **터널 연결 → DNS 준비 → HTTPS 응답**의 확인 상태를 보고 **HTTPS connection confirmed**가 될 때까지 기다린다. 실패하면 표시된 단계와 이유를 먼저 확인한다.
2. [Claude 커넥터 설정](https://claude.ai/customize/connectors)에서 표시된 HTTPS `/mcp` 주소를 [커스텀 커넥터로 추가](https://claude.com/docs/connectors/custom/add-unlisted)한다. 인증 방식을 선택하는 화면이 나오면 **OAuth / Sign in**을 선택한다. 이전의 No sign-in + 수동 Authorization 헤더 복사 방식은 사용하지 않는다.
3. OAuth 페이지를 열어 둔 채 로컬 AWIW 화면으로 돌아온다. **OAuth 연결 승인 요청**에서 방금 시작한 요청의 callback 주소와 조회 권한을 확인한 뒤 승인하거나 거부한다. 이후 OAuth 페이지와 Claude로 돌아가 연결을 마친다. [Claude 공식 인증 안내](https://claude.com/docs/connectors/building/authentication)를 함께 참고한다.
4. Claude에서 선택한 프로파일의 현재 도구 목록이 표시되는지 확인하고 `awiw_environments_list` 같은 조회를 실제로 호출한다. **HTTPS 준비·OAuth 승인·Claude 실제 도구 호출 성공은 별도 확인**이다. AWIW의 HTTPS 확인은 인증된 `tools/list`와 선택한 프로파일의 정확한 도구 목록을 확인하는 단계이며, 그것만으로 Claude 계정 연결이나 실제 호출을 완료했다고 표시하지 않는다.
5. 사용 후에는 AWIW에서 **Stop**을 누른다. Quick Tunnel은 다음 시작에 새 URL을 등록·승인해야 한다. Tailscale은 주소를 유지하며, 승인 저장을 켰다면 유효한 기존 승인을 복원한다. **저장한 외부 서비스 승인 모두 해제**는 중지 후 공유 저장소의 모든 원격 서비스 승인을 해제하므로 Claude 하나의 해제로 취급하지 않는다.

### Grok 웹 연결 안내

**Settings → AI connections → Web service → Grok web**을 선택한다. Claude와 같은 `/api/ai-connections/remote` owner를 사용하며 Quick Tunnel 또는 Tailscale Funnel, 공개 주소, 도구 권한, 암호화한 승인 저장소를 공유한다. 이미 Claude용 HTTPS 연결이 준비돼 있다면 Grok 때문에 새 터널을 만들거나 기존 연결을 중지하지 않는다. ChatGPT의 공식 터널·저장 키·자동 연결은 별도로 유지한다. Quick Tunnel의 주소 변경과 Tailscale의 주소·저장 승인 복원 조건은 위와 같다.

1. 공유 연결의 **HTTPS 연결 확인됨** 상태와 저장한 도구 권한을 확인한다. Grok의 전체 앱 연결에는 **AWIW 전체 기능 사용**이 선택된 Partner 주소 `/mcp-image`를 사용한다. `/mcp`의 계획용 조회 프로파일은 유지되지만, 이 설정에서 Grok의 조회 전용 연결까지 검증한 것은 아니다.
2. [Grok Connectors](https://grok.com/connectors)의 사용자 지정 연결 화면에서 **Name**과 **Server URL**을 입력하고 **Add Connector**를 누른다. 실제 확인한 폼에는 별도 OAuth 인증 선택 항목이 없으며 OAuth 팝업이 자동으로 열린다. 같은 URL의 기존 연결이 있으면 불필요한 중복 등록을 피한다. [Grok 공식 안내](https://docs.x.ai/grok/connectors)를 참고한다.
3. OAuth 페이지를 열어둔 채 AWIW의 **OAuth 연결 승인 요청**으로 돌아온다. Grok의 실제 callback은 `https://grok.com/connectors-oauth-exchange-code/`이며 코드에서는 `https://console.x.ai/connectors-oauth-exchange-code/`도 정확한 허용 목록으로 지원한다. hostname·경로·마지막 `/`까지 확인하며 비슷한 임의 주소를 허용하지 않는다. 전체 앱 연결을 요청했다면 `/mcp-image` 자원과 `awiw:planning:read awiw:app:use` 권한을 확인한 뒤 해당 요청만 승인한다. 조회 권한만 표시되면 전체 앱 승인이 완료됐다고 간주하지 않는다.
4. Grok으로 돌아가 도구 목록을 확인하고 새 대화의 `@` 목록에서 **AWIW**를 선택한 뒤, 자산이나 모델 준비 상태 등 변경 없는 조회를 요청한다. 전체 앱 연결은 기능 검색·입력 형식 확인·조회·일반 작업·보호 작업의 진입 도구와 미디어 표시·UI 전용 읽기 도구를 사용한다. 현재 기능은 `awiw_app_discover`로 검색하고 `awiw_app_describe`로 확인하며, 진입 도구 수와 전체 기능 수를 혼동하지 않는다. 2026-10-20 당시 Expert 모드의 조회 시험은 해당 시점·모드의 결과다. 현재 연결의 조회·생성·미디어 표시·재시작 복원은 각각 확인하며, 한 번의 성공을 모든 모드나 작업의 검증으로 확대하지 않는다.

DCR 요청에서 `scope`를 생략한 경우 현재 지원·요청 가능한 범위를 등록 기본값으로 사용한다. 명시한 `metadata.scope`, 기존 grant·토큰은 그대로 유지하며 소유자의 정확한 OAuth 동의는 여전히 필요하다. 전체 앱 기본 scope를 조회 전용 `/mcp` 자원에 그대로 보내면 자원·권한 불일치로 거절하는 것이 맞다. 이 거절을 피하려고 조회 자원의 권한을 넓히거나 Grok 조회 전용 모드까지 성공했다고 표시하지 않는다.

화면의 승인 수는 Claude·Grok 등 **외부 서비스 전체 합계**다. 기존 Claude 승인이 있다는 이유로 Grok도 승인됐다고 판단하지 않는다. 서비스마다 자체 OAuth 등록·승인이 필요하며, 연결 설정 저장이나 안내 전환은 자동 승인이 아니다. 공유 연결을 중지하면 두 서비스의 접근이 함께 멈추고, **저장한 외부 서비스 승인 모두 해제**는 공유한 모든 원격 승인을 해제한다. 기본 설정·주소·과거 승인·ChatGPT 연결을 새 서비스 추가 과정에서 임의로 초기화하지 않는다.

### Gemini 웹 연결

설정 → AI 연결 → **Gemini web**은 Claude·Grok과 같은 HTTPS 주소와 원격 연결 owner를 사용하지만 OAuth 승인은 서비스별로 확인한다. 전체 승인 수나 다른 서비스의 호출 성공을 Gemini의 승인·호출로 표시하지 않는다. 기존 **Gemini CLI**의 로컬 stdio 설정은 별도로 유지한다.

1. Gemini의 **맞춤설정 → 커넥터 → 맞춤 앱**을 연다. 같은 주소로 등록된 AWIW가 있으면 유지하고, 새 연결에만 앱 기능 주소를 등록한다.
2. Gemini에서 로그인 안내를 따르고, 요청이 생기면 AWIW에서 클라이언트·돌아갈 주소·권한을 검토한다. 기존 등록이나 다른 서비스의 승인을 일괄 해제하지 않는다.
3. 새 **작업(Spark)**을 시작하고 **@AWIW**를 선택한 뒤 읽기 전용 상태 조회부터 요청한다. 일반 채팅의 도구 제공 여부는 계정·모델에 따라 다를 수 있으며, 작업 모드의 결과와 구분해 확인한다.
4. 승인, 도구 목록 전달, 실제 호출 성공을 각각 확인한다. 체크는 현재 원격 서버와 선택한 권한 주소에서 확인한 Gemini 근거이며, 이후 모든 생성·미리보기·외부 변경의 성공을 보증하지 않는다.

[Google 연결 안내](https://support.google.com/gemini/answer/17209137?hl=en). 계정·지역·기능 제공 상태에 따라 메뉴가 다를 수 있다.

### 임시 주소의 유지 범위와 고정 주소 선택

[Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)은 Cloudflare 계정이나 도메인 없이 임시 주소를 제공하지만 고정 주소나 서비스 가용성을 보장하지 않으며 SSE를 지원하지 않는다. 따라서 이 MCP는 **POST 요청에 JSON 응답**을 사용하고 GET SSE·스트리밍 구독을 제공하지 않는다.

연결은 브라우저 탭이 아니라 **실행 중인 AWIW 서버가 소유**한다. AWIW 서버와 현재 연결을 계속 실행하면 브라우저를 모두 닫아도 같은 URL을 유지한다. **Quick Tunnel은** 연결 중지나 AWIW 재시작 후 기존 URL을 복구할 수 없다. URL이 바뀌면 OAuth issuer·MCP resource도 달라지므로 이전 클라이언트 등록·승인·토큰을 새 주소로 옮겼다고 간주하지 않는다. Claude의 기존 등록을 새 URL로 다시 등록하고 승인해야 한다. OAuth를 붙인 것 자체가 고정 주소 문제를 해결한 것은 아니다.

재시작 뒤에도 같은 HTTPS 주소를 쓰려면 사용자가 소유하거나 선택한 외부 연결이 필요하다.

| 선택 | 필요한 준비 | 주소와 주의점 |
| --- | --- | --- |
| [Cloudflare named tunnel](https://developers.cloudflare.com/tunnel/get-started/) | Cloudflare 계정과 Cloudflare에 등록된 도메인 | 지정한 hostname을 유지한다. 현재 공용 실행 파일을 재사용할 수 있지만 계정·도메인 설정과 실행 자격증명이 별도로 필요하다. |
| [Tailscale Funnel](https://tailscale.com/kb/1223/funnel) | Tailscale 계정, 클라이언트 설치·로그인, Funnel 허용 | 자체 도메인 없이 기기 이름 기반 `*.ts.net` HTTPS 주소를 사용한다. 기기·tailnet 이름이나 등록을 바꾸면 주소도 바뀔 수 있다. |
| [ngrok dev domain](https://ngrok.com/docs/gateway/domains) | ngrok 계정, agent 설치와 authtoken | 무료 계정에도 고정 dev domain을 제공한다. [무료 범위와 브라우저 경고](https://ngrok.com/docs/pricing-limits/free-plan-limits)가 있으며 OAuth 승인 페이지에서 최초 방문 경고가 나타날 수 있다. |

현재 AWIW가 실행을 관리하는 방식은 **Quick Tunnel과 Tailscale Funnel**이다. 이 표의 Cloudflare named tunnel과 ngrok는 대안 정보이며 AWIW에 해당 연결 기능이 구현됐다는 뜻은 아니다. 외부 계정 생성·로그인·공개 허용은 사용자가 처리한다. 기존 OpenAI Secure MCP Tunnel은 OpenAI 제품의 전용 연결 경로이므로 Claude용 일반 공개 주소로 재사용하지 않는다.

### Tailscale 최초 설정과 재시작 확인 절차

화면 위의 **다음 단계** 카드는 현재 설치·로그인·연결 준비·승인 상태에 따라 필요한 행동과 해당 위치를 안내한다. 로그인 감지와 상태 확인만 자동이며, 외부 공개 연결 시작과 새 OAuth 승인은 사용자가 직접 선택한다.

1. AWIW에서 **같은 주소 유지 · Tailscale Funnel**을 선택하고, [공식 Windows Tailscale 앱](https://tailscale.com/download)을 설치한다. 작업 표시줄의 숨겨진 아이콘(∧)에서 Tailscale 앱을 열어 로그인한다. 이 AWIW 화면이 표시되는 동안 설치·로그인·주소 상태를 처음에는 5초 간격으로 확인하고, 오래 기다리면 최대 30초 간격으로 늦춘다. 숨긴 화면에서는 조회를 쉬고 다시 돌아오면 즉시 확인하므로, 수동 새로고침 없이 **로그인됨 · PC 주소 확인됨**과 현재 기기의 `*.ts.net` 주소를 불러온다. AWIW는 공식 설치 위치의 CLI에서 현재 기기 주소만 읽으며 Tailscale API 키 입력을 요구하지 않는다. 사용자·다른 기기 목록·IP 주소·로그인용 AuthURL은 표시하지 않으며, Claude를 사용자의 tailnet에 가입시킬 필요는 없다.
2. AWIW에서 **같은 주소 유지 · Tailscale Funnel**을 선택한다. 재시작 후 승인도 복원하려면 **이 PC에 외부 서비스 승인 저장**을 켜고 **연결 설정 저장**을 누른다. 이 동작은 연결을 시작하거나 새 Claude 요청을 승인하지 않는다.
3. 선택한 조회 도구의 외부 연결에 동의하고 **Start connection**을 누른다. 첫 실행에 HTTPS/Funnel 허용이 필요하면 AWIW가 해당 시도를 중지하고 **이 PC의 HTTPS / Funnel 허용** 링크를 표시한다. 공식 Tailscale 페이지에서 사용자가 허용한 뒤 AWIW에서 다시 시작한다. 이 외부 서비스 허용과 AWIW의 Claude OAuth 승인은 별개다.
4. AWIW는 **전용 MCP listener**를 대상으로 foreground Funnel 한 개를 실행한다. 사용자가 이미 Tailscale의 443 포트를 다른 공유에 쓰고 있으면 덮어쓰지 않고 시작을 거부한다. 전역 `reset`이나 다른 공유를 끄는 명령을 사용하지 않는다. **Stop**과 정상적인 AWIW 종료는 AWIW가 실행한 해당 프로세스만 종료한다. Tailscale의 `--bg` 공유를 영구 등록하는 구현은 아니다.
5. HTTPS 준비가 확인되면 **주소 복사**와 **Claude 커넥터 열기**를 사용해 `/mcp` 주소를 사용자 지정 커넥터에 등록한다. OAuth / Sign in에서는 **지금 로그인 + 자동으로 등록(DCR)** 을 선택하고 연결한다. OAuth 페이지를 열어둔 채 AWIW로 돌아와 해당 요청의 돌아갈 주소·권한을 확인하고 직접 승인한 다음, Claude에서 연결을 완료하고 실제 조회를 확인한다. 같은 주소의 기존 커넥터나 저장한 승인이 있으면 재사용하며, 중지·재시작했다는 이유만으로 중복 등록하거나 승인을 해제하지 않는다. **Stop → Start** 후 같은 주소인지, Claude 재등록 없이 실제 조회가 되는지 확인한다. 이어서 AWIW를 정상 재시작하고 같은 검사를 반복한다. 저장한 승인 복원과 실제 Claude 호출 성공은 각각 확인해야 하며, 단위 검사나 HTTPS 준비만으로 성공을 기록하지 않는다.
6. 필요하면 연결을 중지한 상태에서 **AWIW 시작 시 연결**을 켜고 설정을 저장한다. 이 옵션은 Tailscale과 승인 저장을 선택했을 때만 사용할 수 있다. 다음 AWIW 서버 시작 시 저장한 방식으로 공개 연결을 준비하며, 외부 AI의 새 승인 요청은 자동으로 허용하지 않는다. PC가 켜져 있는 것만으로 AWIW가 자동 실행되는 기능은 아니다. PC 재부팅 후에는 AWIW와 Tailscale이 모두 실행되고 로그인·네트워크가 준비돼 있어야 한다.

**Stop**은 현재 접근을 일시 중지한다. 승인 저장을 켰다면 암호화된 기존 승인 정보는 유지한다. **저장한 외부 서비스 승인 모두 해제**는 중지 상태에서 이 PC의 공유 저장소에 있는 등록·승인·토큰을 모두 제거하므로 Claude·Grok 등 각 서비스에서 다시 승인해야 한다. 외부 서비스의 커넥터 목록 자체를 삭제하거나 Tailscale 계정을 로그아웃하지는 않는다. **이 PC에 외부 서비스 승인 저장**을 끄고 설정을 저장하는 것은 기존 암호문을 삭제하는 동작이 아니므로, 남은 저장 정보까지 지우려면 승인 해제를 별도로 사용한다.

Tailscale 기기·tailnet 이름이나 등록을 바꾸면 주소가 달라질 수 있다. 이 경우 기존 OAuth 정보를 새 issuer에 자동으로 옮기지 않는다. 기기 로그인 만료·공유 허용 취소·네트워크 장애가 있으면 주소가 같아도 연결되지 않을 수 있다. 현재 PC의 DNS와 HTTPS 확인은 외부 Claude 서버에서의 접속 증명이 아니므로 실제 도구 조회를 마지막 단계로 확인한다.

## 변경 권한은 필요한 것만 선택하기

프로파일을 생략한 기본 도구는 조회·검사 범위다. 실제 목록은 현재 연결의 discovery 응답으로 확인한다. 일부 명시적 조회는 Civitai·Registry 또는 등록된 Comfy에 접속하므로, 기본 연결이 항상 오프라인이라는 뜻은 아니다. 변경 도구는 아래 플래그를 클라이언트의 `args`에 추가하고 MCP 연결을 다시 시작해야 등록된다. 권한은 서로 독립적이며 하나를 켜도 나머지를 켜지 않는다.

| 플래그 | 추가로 허용하는 범위 |
| --- | --- |
| `--allow-workflow-write` | 저장된 Comfy 워크플로 생성·수정 |
| `--allow-execution` | 워크플로 제출, 정확한 AWIW 소유 생성 작업 취소 |
| `--allow-task-control` | 현재 가능한 Tasks 일시정지·재개·취소·재시도와 완료 숨기기 |
| `--allow-runtime-control` | 저장 프리셋 실행, 정확한 AWIW 소유 Comfy 세션 중지·재시작 |
| `--allow-settings-write` | 서버 공통 설정 변경, 명시적인 Civitai 연결 확인 |
| `--allow-model-downloads` | Model Hub 파일 검토·다운로드 시작·해당 다운로드 취소 |
| `--allow-civitai-downloads` | Civitai 모델 파일 검토·다운로드 시작·해당 다운로드 취소 |
| `--allow-curate-write` | 저장 피드 편집, 컬렉션 등록·새로고침·등록 해제 |
| `--allow-studio-write` | 로컬 Studio 초안·이미지·첨부·템플릿 편집, 초안 가져오기 |
| `--allow-studio-submit` | 검토한 내용을 Civitai **미공개 초안**으로 전송, 불확실한 전송 상태 복구 |
| `--allow-updates-refresh` | Civitai 소식 피드·아티클 캐시 새로고침 |
| `--allow-source-sync` | 이미 등록한 모델 폴더의 자동 메타데이터 동기화 동의 변경 |
| `--allow-comfy-update-check` | 공식 원격 버전·Git 메타데이터를 통한 Comfy 업데이트 확인 |
| `--allow-comfy-maintenance` | 검토한 Comfy·노드 설치/업데이트·유지보수 적용과 해당 작업 취소 |
| `--allow-launcher-presets` | 명명된 Launcher 설정 저장·선택·기본값 지정·삭제 |
| `--allow-comfy-environments` | 등록 환경 연결 확인·부분 수정·제거, 로컬 설치 검토·등록 |
| `--allow-comfy-node-pack` | 동봉 AWIW 노드 팩의 누락 설치·업데이트 검토·적용 |
| `--allow-console-records` | 종료된 Console 세션 기록 제거·복원, 저장 명령 기록 삭제 |
| `--allow-comfy-diagnostics` | 고정 Python·의존성·패키지·Torch 진단 실행·해당 작업 취소 |
| `--allow-studio-refresh` | Studio의 원격 카테고리 목록 새로고침 |
| `--allow-curate-queries` | 별도 Curate 조회 작업 시작·해당 작업 취소, 이미지 리소스 정보 보강 |

허용한 플래그에 따라 등록되는 도구가 달라지므로 현재 연결의 discovery·describe 응답을 확인한다. 모든 플래그를 붙이는 것을 권장하지 않는다. 임의 셸 실행·명령 입력·파일 경로 열기·임의 HTTP proxy 권한은 제공하지 않는다. 각 작업의 검토 영수증·revision·requestId·소유권 제한은 플래그와 별도로 적용된다.

클라이언트의 대기 취소나 시간 초과가 이미 접수된 생성·다운로드·설치·전송을 되돌리지는 않는다. 각 도구가 반환한 원래 ID로 상태를 먼저 조회한다. 응답을 못 받았다는 이유만으로 새 ID나 새 검토를 만들어 반복하지 않는다.

## Model Hub: 파일 준비와 앱 실행 준비 구분

`awiw_model_hub_list`와 `awiw_model_hub_bundle_get`은 기존 Model Hub에서 읽은 두 가지 상태를 구분해 전달한다.

| 필드 | 의미 |
| --- | --- |
| `purposes` | 묶음의 용도 목록. 이미지·영상·음악·음성 등이며 체크포인트·LoRA 같은 모델 종류와 별도다. |
| `availabilityStatus`, `availability` | **선택한 Comfy 환경**의 공식 배포 파일 확인 상태와 필수 구성요소의 누락·확인 수. |
| `runtimeAvailability` | 해당 정보가 있는 Voice 묶음의 **앱 전체 실행 준비 상태**. `scope`는 `application`이며 모든 묶음에 있다고 가정하지 않는다. |
| `runtimeAvailability.ready` | 현재 앱이 해당 모델과 실행 환경을 함께 사용할 준비가 됐는지. `modelReady`와 `runtimeReady`를 별도로 제공한다. |
| `runtimeAvailability.inSelectedEnvironment` | 앱에서 사용하는 모델이 현재 선택한 Comfy 환경의 모델 경로에 포함되는지. |
| `runtimeAvailability.verification` | 앱의 준비 상태 근거. `compatible-layout`은 필요한 파일 구성이 맞는다는 뜻이며 공식 파일 SHA 검증이나 실제 생성 완료를 대신하지 않는다. |

예를 들어 선택한 Comfy에는 Qwen TTS 파일이 없어 `availabilityStatus`가 `missing`이어도, 다른 등록 위치의 완전한 모델을 앱 전체에서 사용해 `runtimeAvailability.ready`는 `true`일 수 있다. 두 사실을 합쳐 하나를 지우거나, 선택 환경의 `missing`만 보고 음성 생성이 불가능하다고 판단하지 않는다. 이 요약에는 모델·Python의 실제 로컬 경로나 API 키가 포함되지 않는다.

파일 확인·준비 상태는 VRAM 적합성, 실용적인 속도, 생성 성공이나 품질 검증을 보장하지 않는다. 런타임이 실제로 실행 중인지도 별도로 조회한다.

## Music Video 제작

전체 앱 연결의 기존 `app-use` 권한으로 Music Video의 제작 기능을 사용한다. 별도 Creative 권한이나 새 인증을 추가하지 않는다. 도구 목록이 오래된 경우 연결의 도구 목록을 새로고침하고, `awiw_app_discover`에서 `awiw_music_video_`를 검색한 뒤 `awiw_app_describe`의 현재 입력 형식을 따른다. 일반 Video 도구로 Music Video 작업을 처리하지 않는다.

1. `awiw_music_video_capabilities`로 제공 기능과 순서를 확인하고 기존 Video 카탈로그에서 준비된 모델·환경을 고른다. `awiw_music_video_status`는 선택 기능인 로컬 작가와 별도로 `lyrics`에 가사 정렬 모델의 준비 상태를 제공한다. `awiw_music_video_works_list`로 기존 작업을 찾거나, `awiw_music_video_source_get`으로 저장된 곡의 정보를 확인하고 `awiw_music_video_work_create`로 작업을 만든다.
2. `awiw_music_video_work_get`으로 현재 revision·operation 상태를 확인하고 `awiw_music_video_scene_get`으로 필요한 장면 범위만 읽는다. `awiw_music_video_settings_update`, `awiw_music_video_cast_set`, `awiw_music_video_layout`으로 생성 설정·승인 캐릭터 참조·시간축을 정한다.
3. 외부 AI가 작성한 장면 프롬프트·연출은 `awiw_music_video_work_update`로 반영한다. 기존 로컬 작가를 선택한다면, 준비된 환경에서 `awiw_music_video_plan`으로 계획을 미리 만들고 발급된 계획만 `awiw_music_video_plan_apply`로 적용하거나 `awiw_music_video_scenes_write`로 장면 문구를 작성한다.
4. `awiw_music_video_generate`로 필요한 컷을 생성하고 `awiw_music_video_take_select`로 사용할 테이크를 고른다. `awiw_music_video_save`는 선택한 컷을 원곡과 함께 앱의 기본 출력 폴더에 저장한다. 선택 기능인 `awiw_music_video_produce`는 기존 계획을 이어 쓰거나 필요한 경우 로컬 작가로 계획한 뒤 생성·저장까지 진행한다. 생성·조립·저장 성공은 얼굴 유지·연기·립싱크·음향 품질의 자동 승인이 아니다.

목록과 긴 필드는 페이지·범위 단위로 조회한다. 생성 요청의 응답을 잃어버렸다면 작업 생성에 썼던 UUID `requestId`를 보존하고, 목록의 `creationRequestId`와 작업 상태부터 확인한다. 같은 ID와 같은 인자의 작업 생성은 재시작 뒤에도 기존 작업으로 복구하며, 다른 ID로 중복 생성하지 않는다. 그 밖의 변경은 최신 작업 revision과 operation 상태를 읽어 결과를 확인한 뒤 진행한다. 중지는 `awiw_music_video_stop`에 현재 작업의 정확한 `operationId`와 revision을 함께 전달한다. MCP 대기를 취소했다고 이미 접수된 생성이 취소되는 것은 아니다.

이 연결은 기존 제작 기능을 외부 AI가 호출하는 경로다. Music Video 전용 채팅 UI나 보류 중인 AI 편집 기능을 추가하지 않으며, Radio Drama의 새 제작 지원 범위도 바꾸지 않는다.

### MV 가사 자막

완성본 탭 오른쪽에서 **자막 없음 / MP4에 넣기**, 글꼴(Pretendard·마루부리·SUITE·김정철손글씨), 스타일·재질·크기·위치를 고른다. 원곡에 연결된 현재 가사 시간 정보를 미리보기, SRT/VTT, MP4 출력이 함께 사용한다. 기존 영상은 덮어쓰지 않으며 자막을 넣은 출력은 별도 MP4로 저장한다. 글꼴·재질·모션 변경은 장면 클립을 재생성하지 않는다.

- `awiw_music_video_subtitle_fonts`: 포함된 글꼴과 고정 ID 조회.
- `awiw_music_video_lyrics_find`: 원곡과 저장된 가사 원문을 `qwen3-forced-aligner-0.6b`로 자동 정렬한다. `status.lyrics.ready`를 확인하고, 미준비 시 Model Hub의 같은 ID 묶음을 별도로 준비한다. `modelReady`·`runtimeReady`와 `maxDurationSeconds`를 구분하며 현재 정렬 한도는 180초이다. 모델 준비·다운로드나 장면 생성은 이 호출에 포함되지 않는다. 접수 후 `work_get`으로 원 operation을 조회하고 `lyrics_get`으로 줄·섹션 시간과 `timingBasis`·`alignmentVersion`·`wordCount`·`quality`를 확인한다.
- `awiw_music_video_subtitles_get`: `workId`, `format:'srt'|'vtt'`로 UTF-8 파일 내용·이름 조회. 렌더링·설정 변경 없음.
- `awiw_music_video_lyrics_timing`: 현재 `workId,revision,sourceRevision`과 `lines:[{index,start,end}]`로 기존 가사 줄의 시간만 보정한다. `index`는 `lyrics_get`의 전체 줄 목록 기준 0부터 시작하며 시간은 원곡 기준 초 단위이다. 줄 순서·원곡 길이를 벗어나거나 중복된 인덱스, 원곡 불일치, 작업 중 변경은 거절한다. 가사 원문·장면·테이크·기존 완성본은 유지한다.
- `awiw_music_video_subtitles_update`: 현재 revision과 공통 `subtitles:{mode,fontId,preset,material?,fontSize,position,placement,fadeIn,fadeOut}` 저장. `mode`는 `off`/`burn`, `preset`은 `clean`/`cinema`/`stage`, 크기는 1080p 기준24–80이다. 글꼴 ID는 `pretendard`/`maruburi`/`suite`/`kimjungchul`이다. 위치는 `bottom`/`center`/`top`/`custom`이며 사용자 위치는 `placement:{x,y}`(영상 기준 0.05–0.95), 페이드는 초 단위0–2이다. 이후 기존 `awiw_music_video_save`로 새 출력한다.
- `awiw_music_video_scene_subtitles_set`: `workId,revision,sceneId,subtitles`로 장면별 부분 설정을 교체한다. 지정한 항목만 공통값을 덮어쓰고 생략한 항목은 계속 공통값을 따른다. `null`/빈 객체는 공통값으로 복원한다. `mode:'off'`는 해당 장면만 숨기고, `'burn'`은 공통이 꺼져 있어도 해당 장면을 표시한다. `scene_get`의 `subtitleOverride`와 `subtitles`로 개별값과 실제 적용값을 확인한다.

장면 상세에서 자막을 켜고 끄거나 위치·글꼴·페이드를 개별 조절하고 실제 영상 위에서 드래그할 수 있다. 컷을 넘어 이어지는 같은 가사는 페이드를 다시 시작하지 않는다. 장면 분할은 설정을 양쪽에 이어받고, 병합은 앞 장면 설정을 유지한다. 새 장면 구성은 이전 장면 설정을 재사용하지 않는다. SRT/VTT에도 장면별 숨김은 반영되지만 글꼴·위치·페이드는 MP4에만 적용된다.

자동 가사 정렬은 원문에서 `[verse]` 같은 섹션 태그만 제외해 원음과 함께 모델에 전달하고, 반환된 단어 시각을 원래 가사 줄·섹션에 연결한다. 10초 ASR 전사 구간의 문자 등분이나 누락 줄의 시간 보간은 사용하지 않는다. 원문 누락·타임코드 붕괴 등 유효하지 않은 결과는 기존 가사 시간을 유지한 채 실패로 표시한다. 모델 미준비·길이 초과는 접수 전에 거절하고, 중단·원음 변경·실패 시에도 기존 분석을 보존한다. `quality`의 재시도·단어 수는 처리 기록이며 노래 정밀도 점수는 아니다.

자동 재정렬 뒤 남은 문제행은 준비된 `whisper-large-v3-turbo`의 실제 단어 시각을 원문과 엄격히 대응시킨 경우에만 보정한다. 모델이 없거나 대응이 충분하지 않으면 기존 시간을 보존한 채 실패하며, ASR 문장으로 가사를 교체하거나 타임코드를 등분하지 않는다. 사용한 경우 `quality.asrRepairCount`(0–8), `repairModelId:'whisper-large-v3-turbo'`, `repairMethod:'asr-word-timestamps'`로 근거를 구분한다. 이 기록도 실제 노래 정밀도의 보장은 아니다.

장면 상세의 가사 옆 시간 범위를 누르면 시작·끝을 보정하거나 현재 재생 위치를 적용할 수 있다. 보정한 줄만 수동 확인 기록으로 구분한다. 다시 자동 정렬을 실행해 성공하면 수동 보정을 포함한 이전 분석을 교체하지만, 작품을 여는 것만으로 예전 분석을 재계산하지 않는다. 시간 수정은 미리보기·SRT/VTT·다음 MP4 출력에 반영되고 기존 완성 MP4 파일을 바꾸지 않는다.

글자의 **재질**과 **움직임**은 따로 선택한다. `material:'plain'|'gold'|'ink-paper'`에서 기본은 기존 일반 자막이다. `gold`는 금속빛의 명암·결을 읽는 구간에도 유지하고, `ink-paper`는 먹빛 글자 뒤 국소 영역에만 부드러운 종이 워시를 만든다. 재질을 고르는 것만으로 입자 모션을 추가하지 않는다. 장면에서도 재질을 따로 지정하거나 공통값을 따른다.

시험용 모션 효과도 공통·장면별로 선택할 수 있다. `effects:{enter,exit,intensity,color?}`에서 등장/퇴장은 `none`/`light-trails`(빛 궤적이 글자로 모이는 연출)/`light`(기존 빛 입자)/`sand`(모래)/`embers`(불씨)/`ink`(잉크), 세기는0–1, 색상은 선택적 `#RRGGBB`이다. 색상을 생략하면 효과별 기본색을 쓴다. `fadeIn`/`fadeOut`은 효과의 등장/퇴장 시간으로도 사용하며0초면 즉시 전환한다. 화면에서 새 효과를 선택할 때만 해당 시간이0이면0.6초를 넣는다. MCP에서는 원하는 지속시간을 함께 지정한다. 장면에서는 효과 내부 항목도 각각 공통값을 상속하며 `none`을 명시해 상속된 효과를 끌 수 있다.

`awiw_music_video_subtitle_effects`는 현재 등록된 재질·효과·기본색·실험 상한을 읽기 전용으로 알려준다. 재질과 모션은 로컬에서 실제 한글 글꼴의 RGBA 마스크를 만들고 같은 계산을 미리보기와 MP4에 사용한다. 기존 장면을 재생성하지 않는다. 효과는 스타일화된2D 연출이며 SRT/VTT·YouTube 소프트 자막에는 포함되지 않는다. 큰 글자/긴 문장에는 마스크2,097,152픽셀·한 변4096 등의 상한이 있고, 초과하면 크기 조절 안내와 함께 실패한다. 새 효과는 등록 목록과 프레임 계산기를 추가하는 방식으로 확장할 수 있다.

가사 타이밍이 없거나 원곡과 맞지 않으면 다운로드·자막 합성을 거절한다. 기존 영상 재생은 유지한다. 강제 정렬도 모델의 추정이며 늘인 음·반주·발음·겹치는 보컬 때문에 오차가 남을 수 있다. 실제 곡과 비교해야 하며 단어별 노래방 자막은 제공하지 않는다. SRT/VTT는 텍스트와 타이밍만 담고 MP4 글꼴·재질·모션을 유지하지 않는다. YouTube에는 별도 자막 파일로 직접 등록할 수 있으며 자동 업로드 기능은 추가하지 않는다. 글꼴 원본·출처·각 글꼴의 개별 라이선스는 `resources/fonts/mv-subtitles/`에 포함한다. 김정철손글씨는 정림건축의 자체 라이선스와 공식 원문 PDF를 함께 보존한다.

## 제공 범위와 아직 제공하지 않는 범위

현재 MCP는 Comfy 환경·노드·워크플로·AWIW 소유 작업, Launcher·유지보수·Model Hub, Tasks·Settings, Civitai·Curate·Collections·Studio·Updates와 Music Video 제작의 명명된 작업을 제공한다. 정확한 기능과 입력은 `awiw_app_discover`와 `awiw_app_describe`로 확인한다.

전체 앱 연결에서는 홈페이지 Featured Images·저장한 Curate 피드·등록한 컬렉션의 이미지 목록을 조회할 수 있다. `awiw_civitai_curate_featured_query`, `awiw_civitai_curate_feeds_list`, `awiw_civitai_curate_collections_list`로 시작하고 선택한 이미지 ID를 `awiw_civitai_image_results_get`에 전달해 실제 픽셀을 확인한다. 목록 메타데이터만 읽은 것은 이미지 판독이 아니다. 기존 콘텐츠 등급·온라인 미리보기 설정을 따르며 피드 편집·자산 등록·모델 다운로드는 하지 않는다.

Composer·Assets의 현재 연결은 [Partner 연결 범위와 권한 안내](local-mcp-partner-2026-10-19.md)을 기준으로 확인한다. `app-use` 권한에는 이미지·영상·음악·Voice 생성/저장, 저장 작업과 자산 조회·재사용 등이 연결돼 있다. 도구 등록·준비 상태 조회와 실제 생성·저장·재사용 성공은 구분한다. 브라우저에서 픽셀을 렌더링하는 크롭·색보정 등의 기능을 서버 저장 API 호출만으로 재현했다고 보지 않는다. 삭제·설치·외부 업로드 등은 기존 실행 승인을 거친다.

실험용 외부 Director의 현재 범위는 [Film 편집·검수·전달 계약](director-mcp-film.md)을 따른다. 작성·독립 컷 접수 이후 명시적 선택/사용 구간·기존 영상 자산 후보·파생 참조·합본/저장·검수 판정·완료 상태·전달 버전별 피드백을 기존 전체 앱 권한으로 연결한다. 숨은 로컬 작가나 일반 Video의 Arrange Clips 편집을 추가하지 않는다. native 연속 영상·음성·시청각 소비는 미확인이며, 이 연결은 AI의 판정 정확성을 보증하지 않는다. 신규 진행형 Film은 제작 중 현재 장면·연결 판단을 승계하고 출력 기술 조건을 확인해 완료하며, 최종 전체 재검수·수용을 기본 관문으로 요구하지 않는다. 지원되지 않는 소리·AV는 완료와 별도로 미확인 표시하고 pass로 바꾸지 않으며, 기존 계약·명시된 필수조건·실제 결함 차단은 유지한다. 채팅 첨부 원본 import와 외부 AI의 장기 자동 재개는 제공·보장하지 않으며 Music Video·Radio 및 기존 로컬 자동 제작은 이 외부 Film 경로에 포함하지 않는다.

AWIW의 내부 HTTP API는 앱과 MCP가 공유하는 구현 경로다. 모든 내부 endpoint를 외부용 안정 API로 보장하거나 자유로운 원격 접속을 허용하지 않는다. MCP는 고정된 도구와 입력만 받아 해당 기존 서비스로 전달한다.

## 연결 구현과 계약

- 등록 도구·기본 범위: [`mcp/tools.mjs`](../mcp/tools.mjs), 서버 버전: [`mcp/server.mjs`](../mcp/server.mjs).
- 권한 플래그·옵션: [`mcp/scopes.mjs`](../mcp/scopes.mjs), [`mcp/cli.mjs`](../mcp/cli.mjs).
- 계획용 프로파일·고정 터널 진입점: [`mcp/profiles.mjs`](../mcp/profiles.mjs), [`mcp/tunnel-stdio.mjs`](../mcp/tunnel-stdio.mjs).
- 원격 MCP 미리보기의 listener·JSON 전송: [`backend/remote-ai-connections.mjs`](../backend/remote-ai-connections.mjs), [`mcp/remote-http.mjs`](../mcp/remote-http.mjs), Tailscale 실행·상태: [`backend/tailscale-funnel.mjs`](../backend/tailscale-funnel.mjs), OAuth: [`backend/remote-mcp-oauth.mjs`](../backend/remote-mcp-oauth.mjs), 보호된 승인 저장: [`backend/remote-mcp-oauth-storage.mjs`](../backend/remote-mcp-oauth-storage.mjs), 설정 화면: [`src/remote-ai-connection-settings.js`](../src/remote-ai-connection-settings.js).
- Model Hub 요약: [`backend/comfy-model-hub-projections.mjs`](../backend/comfy-model-hub-projections.mjs), [`mcp/model-hub-projections.mjs`](../mcp/model-hub-projections.mjs).

영상 `upscale_catalog`는 엔진별 출력·준비 상태와 한도를 제공합니다. Video `project_export`와 Edit의 `settings.upscale`에서 `target`은 기본 `2x`이며 RTX VSR만 `4k`를 지원합니다. 4K는 3840×2160에 원본 비율을 유지하고 검은 여백을 중앙 배치합니다. 1~4배 확대·입력 4메가픽셀·최대 1시간/60FPS 조건을 지키며, RTX는 프레임 단위 메모리로 처리하고 SeedVR2는 기존 전체 구간 제한을 유지합니다. 엔진 자동 대체·임의 축소·HDR·프레임 생성은 하지 않습니다.
