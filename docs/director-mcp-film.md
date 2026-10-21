# Director MCP — 외부 Film 편집·검수·전달

확인 기준: 2026-10-22. 단계 B-3의 **구현 계약**이며, ChatGPT·Claude의 순서·라벨이 있는 전체 프레임 native-image 경로는 실제 blind 판독을 확인했다. native 연속 영상·음성·시청각 동기 소비는 미확인이고 전체 Film 제작·수정·완성 실기는 진행 중이다. 아래 기능이나 로컬 검사 통과를 작품 완성 또는 판정 정확성 보증으로 읽지 않는다. Director는 실험 기능이고 Music Video·Radio Drama와 기존 로컬 자동 제작 재개는 포함하지 않는다.

기존 전체 앱 MCP 연결에서 `awiw_app_director_capabilities`를 먼저 읽는다. `stage:'B-3-film-review-delivery'`, `reviewSave`, `assembly`, `delivery`, `completionRecording`은 해당 소유자가 연결된 경우의 구현 범위다. `completion:'gated'`와 capability의 `completed:false`는 접속·렌더 성공만으로 작품을 완료 처리하지 않는다는 뜻이다. 작품의 현재 완료 여부는 `film_get`으로 확인한다. 기존 연결·승인은 유지하며 조회·창작 전용 권한을 전체 앱 권한으로 자동 확대하지 않는다.

## 연결된 흐름

[외부 초안 작성](director-mcp-authoring.md)과 [독립 컷 후보 접수·복구](director-mcp-shot-execution.md)에 다음 기능을 더했다. 이름을 줄여 쓴 도구도 모두 `awiw_app_director_` 접두사를 사용한다. `awiw_app_discover`·`awiw_app_describe`로 현재 schema를 읽고 호출한다.

| 단계 | 도구 | 현재 동작과 경계 |
| --- | --- | --- |
| 후속 조건 변경 | `requirements_save` | 후속 사용자 지시 원문과 이유를 남기고 전체 조건 목록을 명시 교체한다. 최초 요청·이전 입력·판정·원본은 보존하며 지시의 출처는 클라이언트 신고이지 서버의 사람 인증이 아니다. |
| 후속 이미지 참조 | `references_add` | 같은 작품의 환경에서 준비한 새 이미지 source를 실제 바이트로 검증해 총 9개까지 추가한다. 기존 ID·source·영수증이나 최초 입력 모드·원문·계획을 교체하지 않으며, 새 참조의 사용은 계획/생성 설정에서 별도로 선택한다. |
| 기존 영상 후보 | `candidate_source_get`, `candidate_adopt`, `candidate_get` | 먼저 작품·자산 ID로 Film 미디어 소유자의 현재 `sourceRevision`을 읽어 그대로 후보 등록에 쓴다. 새 생성이나 품질 통과가 아니며 원본을 복제·삭제하지 않는다. 생성 후보와 등록 자산 후보의 출처를 구분한다. |
| 선택·사용 구간·배치 | `edit_save`, `film_get` | 후보·원본 revision과 `sourceIn`·`sourceOut`을 지정해 순서를 저장한다. 현재 합본은 연속 컷만 지원하며 자동 후보 선택, 암묵적 빈 구간·겹침·전환 효과는 없다. |
| 검수 자료 | `evidence_prepare`, `evidence_get`, `evidence_part_get` | 후보·실제 사용 구간·인접 경계·합본의 원본 revision과 시간 범위를 고정한다. 준비한 자료, 호출자에게 발급된 부분, AI가 소비했다고 밝힌 부분은 별개다. |
| 외부 판정 저장 | `review_save` | 항목별 `pass`·`fail`·`uncertain`·`not-evaluated`, 관찰·다음 행동과 소비 자료를 보존한다. 현재 기준·필요 범위·발급 자료·클라이언트 능력을 검증하며 과거 실패를 덮어 통과시키지 않는다. |
| 파생 이미지 참조 | `reference_prepare` | 현재 검수한 앞선 배치의 첫/마지막 실제 표시 프레임을 기존 이미지 source cache에 저장해 뒤 샷 참조에 연결한다. 원본 영상·사용 구간·프레임 번호·시각·검수·대상 샷을 함께 기록하며 뒤 샷을 자동 생성하지 않는다. |
| 합본·저장·회수 | `render`, `film_operation_get`, `film_operation_cancel`, `render_save` | 기존 미디어 소유자로 합본하고 검수 전 자산으로 저장한다. 저장 실패는 성공이 아니며 같은 렌더의 저장만 회수한다. 일반 Video에 Arrange Clips 편집을 복원하지 않는다. |
| 완료 기록 | `deliver` | 현재 편집과 일치하는 저장 결과에 필요한 검수가 모두 통과한 경우만 해당 버전의 전달·완료를 기록한다. 새 렌더나 검수를 몰래 실행하지 않는다. |
| 미완료 행동 처리 | `next_actions_save` | 기존 사용자 next action ID의 상태와 이유만 명시 갱신한다. 삭제·새 ID·자동 검수 항목 수동 해제는 없으며 피드백 done에는 피드백 이후의 현재 전체 결과 통과 검수와 같은 현재 render 참조가 필요하다. |
| 피드백·이력 | `feedback_save`, `locate`, `film_history_list`, `film_record_get`, `changes_list` | 피드백 원문과 시각을 원래 전달 버전에 귀속한다. 현재 편집으로 과거 타임코드를 재해석하지 않으며 목록 요약·전체 기록·변경 페이지를 구분한다. |

파생 참조는 원본 선택·revision·trim·검수 기준·대상 샷의 의존 관계를 기록한다. 원본이나 기준이 바뀌면 사용 중인 참조와 종속 실행이 stale로 표시되거나 새 접수가 거절된다. 좋은 원본·이전 캐시는 보존하며 다시 검수·준비할지는 외부 AI와 사용자가 결정한다. 일반 등록 이미지의 source 준비는 여전히 응답 유실 시 무조건 반복할 수 없고, 정확한 파생 프레임 준비의 멱등성과 혼동하지 않는다.

`reference_prepare(edge:'end')`는 **이전 배치의 마지막 표시 프레임**을 추출해 다음 샷의 **시작 이미지 `sourceId`**로 쓰는 기능이며, 다음 클립의 마지막 프레임 제약인 `lastSourceId`·`recipe.supportsLastFrame`과 별개다. 선택한 recipe의 이미지/시작 source 지원을 확인해 다음 생성을 명시 요청하며, `supportsLastFrame:false`만으로 이 시작 이미지 재사용이 막히는 것은 아니고 자동 후속 생성도 하지 않는다.

조건 변경은 `requestId`, `expectedRevision`, 수정하지 않은 후속 `userInstruction`, `reason`, 전체 `requirements`를 받는다. 생략한 조건을 자동 병합하지 않으며 빈 목록은 전체 해제다. 실제 조건 내용이 바뀌면 이전 검수/전달 기준과 생성 snapshot의 현재 여부를 다시 판단한다. 최초 요청을 수정하거나 사용자가 바꾸지 않은 필수조건을 AI가 임의로 없애는 수단이 아니다. 정확한 과거 입력은 `request_get(includeInput:true)`로 회수한다.

## 검수와 완료의 제한

2026-10-22 ChatGPT·Claude 양쪽에서 **모든 디코딩 프레임을 순서·라벨이 있는 native-image 페이지로 전달하는 경로**의 blind 판독을 확인해 기본 `pixels`·`temporal`을 `verified`로 표시한다. 짧은 합성 시험에서 확인한 이 전달·소비 경로의 범위이며, native 연속 영상 재생·음성 청취·시청각 동기 소비는 미확인으로 `audio`·`audiovisual`은 `unverified`다. 서비스 전체의 영구적인 능력이나 모든 작품의 판정 정확성을 보증하지 않는다. 실제 호출자의 `film_get.mediaCapabilities`와 manifest의 한계를 먼저 읽으며, 사용자용 UI 재생이나 AI의 자기 선언만으로 다른 능력을 검증된 것으로 바꾸지 않는다.

호스트가 MCP 결과를 정규화하면 원래 `content`의 native image/audio 블록이 `content_items` 배열로 전달되고 `content` 자체는 문자열일 수 있다. 관리형 ChatGPT의 읽기 진입점은 이 native 경로를 보존하도록 선택적 `outputSchema`를 생략하지만, 반환 형식은 호스트마다 다를 수 있다. 원본 MCP `content` 또는 호스트의 `content_items`에서 실제 native 블록을 찾아 원형 그대로 지원되는 시각·청각 입력으로 소비해야 한다. JSON 영수증·파일명·해시·base64 텍스트를 읽거나 `content` 문자열만 보고 블록이 없다고 판단하는 것은 판독이 아니다. native 블록 발급 자체가 지각이나 검수 성공을 증명하지 않으며, 소비 경로가 없거나 해당 능력이 미검증이면 불확실·미평가 상태를 유지한다.

의도적인 무성 작품은 실제 source에도 소리가 없는지 확인하고 `sound:{}` 또는 빈 문자열 값, `dialogue:[]`, 생성 설정 `generateAudio:false`로 표현한다. `없음(무성)`·`none` 같은 비어 있지 않은 sound 문장은 음향 의도로 취급해 검수를 요구한다. 부정 문구를 파싱하거나 원래 데이터를 바꾸지 않으며, 실제 audio stream이 있으면 빈 sound여도 검수한다. 기존 작품의 사운드 필수조건을 낮추는 우회가 아니다.

- `frames`는 표본 정지 프레임이다. 중간 동작·음성·연기·립싱크 통과 근거가 아니다.
- `temporal`은 구간의 **모든 디코딩 프레임과 원래 PTS**를 순서가 표시된 컨택트 시트 여러 부분으로 전달한다. 모든 필요한 페이지·타일을 읽어야 하며 native 연속 영상 재생과 같지 않다. 세부 형상에는 별도 큰 프레임이 필요할 수 있다.
- `audio`는 별도 16kHz mono PCM 자료다. JSON 바이트·전사문·사진·사용자용 플레이어로 실제 청취·가창·연기·립싱크 검수를 대신하지 않는다. 원음 마스터링 품질 검사도 아니다.
- `review_save`의 **통과 기록**에는 현재 원본·판정 기준·발급 자료의 전체 필요 범위와 해당 modality의 검증된 소비 능력이 필요하다. 미검증 항목은 차단·불확실·미평가로 남기며 실패·불확실 판정 자체의 저장을 통과로 취급하지 않는다. 소유자가 AI의 실제 지각이나 판정 정확성까지 보증하는 것은 아니다.

완료 게이트는 모든 사용 배치, 실제 인접 경계, 정확한 전체 저장 결과와 필수 사용자 조건의 **현재 통과 판정**을 요구한다. 파일 생성·렌더·저장 성공이나 검수 기록의 존재만으로 완료하지 않는다. 이후 기준·편집 변경, 미완료 다음 행동 또는 현재 판정의 변경은 이전 전달을 보존하면서 현재 완료 상태를 무효화할 수 있다. 음성·시청각 동기 등 필요한 소비 능력이 미검증이면 해당 검수를 통과했다고 소개하지 않는다.

현재 whole profile은 필수조건을 모두 `temporal` 항목으로 제공하며 조건의 의미를 자동 분류하거나 검증하지 않는다. 원본 보존·예산·중복 금지·실행 순서 같은 제어/이력 조건은 영상에서 관찰한 사실로 소개하지 않고 정확한 작품·요청·operation·이력 기록을 따로 대조해야 한다. 프레임 자료의 소비와 판정 저장 성공은 그 비시각 조건을 서버가 입증했다는 뜻이 아니다. 후속 지시로 바뀐 조건은 적용 시점과 대체 관계도 구분한다.

미해결 피드백은 같은 결과를 다시 전달하거나 편집을 저장했다고 사라지지 않는다. `next_actions_save`는 현재 `requestId`·`expectedRevision`과 `items[{id,state,reason,reviewIds?,renderOperationId?}]`로 이미 존재하는 사용자 행동만 갱신하고 결정·원래 요청·변경 주체를 보존한다. ID 삭제·신규 행동 생성이나 `review-current-edit` 같은 자동 검수 항목의 수동 해제 도구가 아니다. 피드백 행동을 `done`으로 하려면 그 피드백 이후에 현재 전체 render를 통과한 검수와 동일한 현재 render 참조가 필요하며, 이전 검수를 그대로 연결해 처리 완료로 만들지 않는다. 미완료 행동이 남으면 `deliver`는 완료를 거절한다. 실제 서비스의 이 후속 처리 시험도 진행 중이다.

## 원본·버전·복구

작품 revision, 요청 UUID, 후보 operation, 원본 revision, 렌더 operation과 전달 버전은 별도 식별자다. 영상의 `sourceRevision`은 미디어 소유자가 발급한 **불투명한 버전 식별자**이며 원본 바이트 SHA-256을 보장하지 않는다. `awiw_app_director_candidate_source_get({projectId,assetId})`의 값을 후보 등록에 사용하고, 결과 미리보기의 presentation revision이나 직접 계산한 파일 해시로 대체하지 않는다. 파생 이미지 캐시의 바이트 SHA 근거와도 구분한다.

응답을 잃었으면 원래 `requestId`와 operation ID로 회수한다. `unknown`은 실행 중·실패·미실행을 보장하지 않으며 새 ID로 반복하거나 최근 출력을 임의로 연결하지 않는다. 대기 취소와 정확한 작업 취소도 구분한다. 내부 Video child는 공개 편집 우회 경로가 아니다.

`locate`는 원래 전달의 출력 프레임 구간·배치·원본 사용 구간을 반환한다. FPS 변환의 프레임 반복·드롭 대응은 기록하지 않으므로 원본 시각은 표시된 경우에도 nominal estimate이며 정확한 디코딩 PTS가 아니다. 출력 컨테이너 끝의 대응 불명 구간에 원본 시각을 외삽하지 않는다.

원본 후보·자산·실패 검수·과거 전달·피드백을 보존한다. 보관된 revision 이전의 이력 누락이나 빈 페이지를 변경 없음의 증거로 삼지 않는다. 앱에서는 저장된 외부 계획과 관련 상태를 읽고 외부 편집·검수는 MCP로 수행한다. 일반 Video Composer는 단일 영상 제작에 집중한다.

## 구현 검사와 실제 서비스 확인

로컬 자동 검사와 실제 CPU FFmpeg 합본·저장·재열기 검사는 [미디어 검사](../tests/director-mcp-film-media.test.mjs), [소유자·완료 게이트 검사](../tests/director-mcp-film-owner.test.mjs), [자료 포장 검사](../tests/director-mcp-evidence.test.mjs), [파생 참조 검사](../tests/director-mcp-derived-references.test.mjs), [MCP 계약 검사](../tests/mcp-app-director-film.test.mjs)에 있다. 로컬 모의 클라이언트와 자동 정답 검사는 실제 서비스의 소비를 대신하지 않는다. 별도로 2026-10-22 두 서비스에서 순서·라벨이 있는 전체 프레임 native-image의 blind 판독을 확인했지만 음성·시청각 소비와 전체 Film 제작·수정·완성 실기는 진행 중이며, 이 문서는 그 통과나 모든 판정의 정확성을 주장하지 않는다.

[단계 A](director-mcp-stage-a.md)의 첨부·장기 실행 한계는 유지한다. 채팅 첨부 원본의 AWIW source import는 없고 등록 자산·준비된 source만 사용한다. 서버 operation의 내구성·재시작 회수는 외부 AI의 턴 종료 후 자동 판단 재개·알림 보장이 아니다. Music Video·Radio, 곡/가사 정렬·립싱크 제작 및 장기 자율 완주는 이번 구현으로 지원한다고 표시하지 않는다.
