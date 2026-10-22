# Director MCP — 외부 Film 편집·검수·전달

오디오 cue·믹싱과 읽기 측정은 [Film 오디오 계약](director-film-audio.md)을 따른다. 이 연결은 B 보완이며, 오디오 완료 기준은 사용자 검토 전까지 차단한다.

확인 기준: 2026-10-22. 단계 B-3와 후속 B 감사 보완의 **구현 계약**이다. 아래 실제 서비스 기록은 초기 B-3 당시의 시험 범위다. 당시 ChatGPT·Claude의 순서·라벨이 있는 전체 프레임 native-image 경로는 blind 판독을 확인했고, ChatGPT에서는 별도 무성 4초 기술 작품의 합본·검수·전달과 프레임 단위 피드백 수정을 확인했다. 별도 12초 창작 작품은 보완 결과도 품질 검수에 실패해 미완료로 보존했다. 이 과거 기록은 새 검수 프로필이나 현재 출력 재확인의 서비스 재시험 성공을 뜻하지 않는다. native 연속 영상·음성·시청각 동기 소비는 미확인이다. Director는 실험 기능이고 Music Video·Radio Drama와 기존 로컬 자동 제작 재개는 포함하지 않는다.

기존 전체 앱 MCP 연결에서 `awiw_app_director_capabilities`를 먼저 읽는다. `stage:'B-3-film-review-delivery'`, `reviewSave`, `assembly`, `delivery`, `completionRecording`은 해당 소유자가 연결된 경우의 구현 범위다. `completion:'gated'`와 capability의 `completed:false`는 접속·렌더 성공만으로 작품을 완료 처리하지 않는다는 뜻이다. 작품의 현재 완료 여부는 `film_get`으로 확인한다. 기존 연결·승인은 유지하며 조회·창작 전용 권한을 전체 앱 권한으로 자동 확대하지 않는다.

## 현재 출력과 과거 완료 기록

`film_get`의 `recordedCompleted`는 보존된 전달 기록의 당시 완료 여부다. 현재 `completed`는 현재 검수·행동·편집 기준뿐 아니라 실제 저장 결과의 접근 가능 여부, 자산·원본 revision 일치, 사용 후보와 검수 대상의 현재 기준까지 확인한 결과다. 파일이 사라졌거나 달라졌거나 검사가 실패하면 과거 전달을 지우지 않고 현재 완료를 거절한다. `currentOutput`의 `status`, `accessible`, `revisionMatches`, `reviewsMatch`, `valid`, `checkedAt` 등 실제 반환 필드를 함께 읽는다. 검사 실패를 파일 삭제로 단정하거나 새 파일 생성으로 자동 수리하지 않는다.

`resume`, 작성 응답과 과거 요청 영수증에 포함된 간단한 Film 상태는 `completionScope:'retained-delivery-and-review-records'`, `currentOutput.status:'not-checked'`일 수 있다. 이는 현재 파일 접근을 확인한 결과가 아니다. 현재 결과는 `film_get`의 `completionScope:'current-output-and-retained-current-reviews'`로 재조회한다. 과거 delivery·검수·자산 참조와 당시 성공은 이력으로 계속 읽을 수 있다.

현재 검수 프로필은 `external-film-review-v2`다. 이전 프로필의 판정과 전달을 새 프로필 통과로 바꾸지 않으며, 현재 기준에 다시 필요한 검수는 `reviewReconfirmationRequired` 등으로 구분한다. 과거 기술 작품의 전달 성공과 현재 완료 배지는 같은 주장으로 취급하지 않는다.

## 연결된 흐름

[외부 초안 작성](director-mcp-authoring.md)과 [독립 컷 후보 접수·복구](director-mcp-shot-execution.md)에 다음 기능을 더했다. 이름을 줄여 쓴 도구도 모두 `awiw_app_director_` 접두사를 사용한다. `awiw_app_discover`·`awiw_app_describe`로 현재 schema를 읽고 호출한다.

| 단계 | 도구 | 현재 동작과 경계 |
| --- | --- | --- |
| 주제별 판단 지침 | `guidance_get` | 필요한 Film 주제 한 개와 선택적 작품 ID로 지침 본문·버전·해시를 읽고, 작품의 실제 레시피 규칙 영수증을 조회한다. 생성·검수·편집을 실행하지 않는다. |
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

## 판단 지침과 수정 선택 기록

실행 이력 근거의 명시적 검사는 `max-native-submissions`, `preserve-candidate`, `preserve-reference`, `audio-stream-absence`, `budget`이다. 생성 횟수는 실제 작업 회계와 대조하고, 두 보존 검사는 같은 작품의 최초 영수증·revision과 현재 소유자 바이트를 확인한다. `audio-stream-absence`는 현재 렌더에 오디오 스트림이 없다는 측정만 확인하며 청취·음량·연기를 판단하지 않는다. 오디오 스트림이 있는데 작거나 무음처럼 들린다는 이유로 통과시키지 않는다. 지원 계량기가 없는 예산이나 구체 검사가 없는 실행 조건은 unknown으로 남는다. 조건 분류와 검사는 명시적으로 기록하며 서버가 문장을 해석해 자동으로 바꾸지 않는다.

`awiw_app_director_guidance_get`의 `topic`은 `start`, `planning`, `film-review`, `repair-choice`, `duration`, `stop-resume`, `recipe-rules` 중 하나다. 한 번에 필요한 주제만 읽으며 지침 버전은 `director-film-guidance-v1`, 각 본문의 식별자는 `contentDigest`다. 선택적 `projectId`는 해당 외부 작품의 환경·레시피에만 연결된다. `recipe-rules`는 실제 카탈로그의 `recipeVersion`과 정확한 규칙의 `rulesDigest`를 반환한다. 카탈로그에 버전이 없으면 `recipeVersion:null`을 유지한다. `recipeRulesAvailability`가 미확보를 표시하면 레시피가 검증됐다고 해석하지 않는다. 규칙 해시는 모델 파일 바이트나 GPU 적합성을 보증하지 않는다.

필요한 주제 영수증을 `appliedGuidance`로 계획 또는 판정에 기록한다. 초안 저장은 불완전한 기록을 허용하지만 새 native 후보 접수에는 현재 `planning`·`recipe-rules` 영수증과 정확한 레시피 규칙 영수증이 필요하다. 새 판정에는 제출하거나 작품에 저장한 유효한 `film-review` 영수증이 필요하다. **fail·uncertain 관찰은 수정 대안이나 `repair-choice` 없이 즉시 저장할 수 있다.** 서버는 버전·주제 해시와 제공한 레시피 영수증의 실제 일치를 검사하며 생성 시점의 지침과 레시피 규칙을 불변 snapshot에 고정한다. 과거 기록을 읽는 것은 새 실행 접수와 구분한다. 지침을 기록했다는 사실과 AI가 읽고 올바르게 판단했다는 사실은 다르다.

수정 대안 비교는 관찰 저장이 아니라 **해당 결함을 고치는 실행 전**에 한다. `edit_save`·`render`·`shot_generate`의 `repairs`는 `[{judgmentId,appliedGuidance,decisions}]`이며 정확한 기존 판정 ID, 현재 `repair-choice` 영수증과 각 부정 항목의 `defectId/options/chosenAction/reason`을 연결한다. 항목마다 두 개 이상의 서로 다른 관련 대안을 비교하고 실행에 맞는 행동을 선택해야 한다. 재사용·트림/다른 사용 구간·다른 후보·시드 변경·참조/지시 변경·모델 변경·허용된 계획 변경 중 결함과 조건에 맞게 고른다. 고정된 비용 순위·시도 횟수·수정 순서는 없으며 중단 결정은 새 실행 허가가 아니다. 기존 판정의 선택적 `repairDecisions`는 보존하지만 그 기록만으로 후속 실행을 승인하거나 결함을 해결 처리하지 않는다.

새 fail·uncertain이 현재 사용 배치·경계·전체 결과에 적용되면 `observations/unresolvedObservationIds`에 남고 현재 완료를 막는다. 사용하지 않은 후보의 실패는 관계없는 현재 완성본을 무효화하지 않는다. 관련 없는 일반 편집은 가능하지만 기준 변경이나 새 pass만으로 기존 관찰을 지울 수 없다. 알려진 실패 배치의 변경 등 구조적으로 해당 결함을 겨냥한 실행은 비교 계획을 요구한다. 이후 실제 실행과 현재 검수를 연결해야 해결되며, `review_save.repairs`는 명시적으로 비교한 재사용/측정 재확인 경로에 사용한다. 과거 전달·판정은 불변 이력으로 보존한다. 서버가 전체 결과의 의미적 수정 의도나 선택의 창작적 타당성을 자동으로 알아낸다는 뜻은 아니다.

작품에 필요한 노래·배경음악·효과음·대사는 제작·편집·AI 검수와 완료 범위에 포함된다. 무음 기술 시험은 일부 경로의 검증이며 오디오 미지원 작품을 무음 완료로 바꾸는 근거가 아니다. 사용자 직접 청취나 수용 클릭을 필수 검수 단계로 대신하지 않는다. 현재 빠진 오디오 제작·믹싱 연결과 관찰 도구는 별도 설계·검증이 필요하며, native 소비·전사·기술 측정·모델 관찰은 서로 다른 근거다.

잔여 생성 한도는 계속 제작하라는 허락이 아니다. 명시적 STOP과 “한 번 보완하고 또 실패하면 중지” 같은 조건을 지킨다. 해당 실패 뒤 한도가 남아 있어도 새 후보를 만들지 않는다. 지침·결정을 저장하는 요청이 생성이나 자동 재시도를 시작하지는 않는다.

## 검수와 완료의 제한

2026-10-22 ChatGPT·Claude 양쪽에서 **모든 디코딩 프레임을 순서·라벨이 있는 native-image 페이지로 전달하는 경로**의 blind 판독을 확인해 기본 `pixels`·`temporal`을 `verified`로 표시한다. 짧은 합성 시험에서 확인한 이 전달·소비 경로이며 native 연속 영상 재생을 뜻하지 않는다. 같은 날 기존 연결로 3초 WAV를 실제 발급한 시험에서 claude.ai 원격 커넥터는 `Audio content (audio/wav) is not currently supported.`를 반환했고, `audio:unsupported`로 기록한다. ChatGPT 웹 플러그인에서는 성공한 part의 실제 audio 블록/`content_items`를 관찰하지 못했으므로 `audio:unverified`를 유지한다. 두 연결의 `audiovisual`도 `unverified`다. 이 결과를 모든 서비스 모델·API의 영구적인 능력으로 일반화하지 않는다. 실제 호출자의 `film_get.mediaCapabilities`와 manifest의 한계를 먼저 읽으며, 사용자 UI 재생이나 AI 자기 선언만으로 검증된 능력으로 바꾸지 않는다.

호스트가 지원하는 MCP 미디어를 정규화하면 native 블록이 `content_items` 배열로 전달되고 `content` 자체는 문자열일 수 있다. 관리형 ChatGPT의 읽기 진입점은 native 경로를 보존하도록 선택적 `outputSchema`를 생략하지만, 이것만으로 오디오 수용을 보장하지 않는다. 원본 MCP `content`와 호스트의 `content_items`를 모두 확인하고 실제 native 블록을 지원되는 시각·청각 입력으로 소비해야 한다. JSON 영수증·파일명·해시·base64 텍스트는 판독이 아니다. native 블록 발급 자체가 지각이나 검수 성공을 증명하지 않으며, 소비 경로가 없거나 해당 능력이 미검증이면 불확실·미평가 상태를 유지한다. [MCP 규격의 AudioContent 지원](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)과 개별 호스트의 실제 소비는 별개다.

의도적인 무성 작품은 실제 source에도 소리가 없는지 확인하고 `sound:{}` 또는 빈 문자열 값, `dialogue:[]`, 생성 설정 `generateAudio:false`로 표현한다. `없음(무성)`·`none` 같은 비어 있지 않은 sound 문장은 음향 의도로 취급해 검수를 요구한다. 부정 문구를 파싱하거나 원래 데이터를 바꾸지 않으며, 실제 audio stream이 있으면 빈 sound여도 검수한다. 기존 작품의 사운드 필수조건을 낮추는 우회가 아니다.

- `frames`는 표본 정지 프레임이다. 중간 동작·음성·연기·립싱크 통과 근거가 아니다.
- `temporal`은 구간의 **모든 디코딩 프레임과 원래 PTS**를 순서가 표시된 컨택트 시트 여러 부분으로 전달한다. 모든 필요한 페이지·타일을 읽어야 하며 native 연속 영상 재생과 같지 않다. 세부 형상에는 별도 큰 프레임이 필요할 수 있다.
- `audio`는 별도 16kHz mono PCM 자료다. JSON 바이트·전사문·사진·사용자용 플레이어로 실제 청취·가창·연기·립싱크 검수를 대신하지 않는다. 원음 마스터링 품질 검사도 아니다.
- `review_save`의 **통과 기록**에는 현재 원본·판정 기준·발급 자료의 전체 필요 범위와 해당 modality의 검증된 소비 능력이 필요하다. 미검증 항목은 차단·불확실·미평가로 남기며 실패·불확실 판정 자체의 저장을 통과로 취급하지 않는다. 소유자가 AI의 실제 지각이나 판정 정확성까지 보증하는 것은 아니다.

정확한 프레임 끝 시각과 FFprobe의 소수점 길이 표기가 1마이크로초 이내에서 다르면 자료의 실제 사용 범위만 측정 길이로 맞춘다. manifest와 파생 참조 영수증에는 원래 요청 범위와 정규화 근거를 함께 남기며, 원본 편집 범위·프레임 수·기존 manifest는 바꾸지 않는다. 이 정밀도보다 큰 범위 초과는 계속 거절하며 빈 꼬리나 추가 프레임을 만들어 검수하지 않는다.

완료 게이트는 모든 사용 배치, 실제 인접 경계, 정확한 전체 저장 결과와 필수 사용자 조건의 **현재 통과 판정**을 요구한다. 파일 생성·렌더·저장 성공이나 검수 기록의 존재만으로 완료하지 않는다. 이후 기준·편집 변경, 미완료 다음 행동 또는 현재 판정의 변경은 이전 전달을 보존하면서 현재 완료 상태를 무효화할 수 있다. 음성·시청각 동기 등 필요한 소비 능력이 미검증이면 해당 검수를 통과했다고 소개하지 않는다.

현재 whole profile은 각 필수조건의 `evidence.modalities`를 사용한다. `pixels`, `temporal`, `audio`, `audiovisual`, `execution-history`를 구분하며 여러 종류를 지정하면 모두 필요하다. 분류가 없는 조건은 `unclassified`로 남아 pass를 거절한다. 영상 프레임으로 소리·예산·원본 보존 조건까지 통과시키지 않는다. 미지원·미확인 자료를 가진 조건은 fail·uncertain·not-evaluated로 기록할 수 있으나 완료 조건에서는 빠지지 않는다.

`execution-history`의 `max-native-submissions`는 해당 작품의 실제 접수 시도·예약과 소유자 누적 사용량을 대조하고, `preserve-candidate`는 같은 작품 후보의 정확한 원본이 여전히 접근 가능한지 확인한다. `budget`은 현재 권위 있는 단위별 비용 계측기가 없어 unknown이며 AI의 비용 주장만으로 pass가 되지 않는다. 실행 근거가 없거나 불일치하면 통과를 거절한다. 후속 지시로 바뀐 조건은 적용 시점과 대체 관계도 구분한다.

전체 검수에는 `request-interpretation`도 포함한다. [작성 계약의 요청 출처 연결](director-mcp-authoring.md#요청-원문과-해석-연결)이 미완성·미확인 상태이거나 계획이 현재 해석에 연결되지 않았다면 pass를 거절한다. 이는 보관된 입력의 명시적 분류 검사이며 실제 첫 채팅의 진본성이나 모든 의미 조건의 올바른 해석을 서버가 인증하는 것은 아니다.

미해결 피드백은 같은 결과를 다시 전달하거나 편집을 저장했다고 사라지지 않는다. `next_actions_save`는 현재 `requestId`·`expectedRevision`과 `items[{id,state,reason,reviewIds?,renderOperationId?}]`로 이미 존재하는 사용자 행동만 갱신하고 결정·원래 요청·변경 주체를 보존한다. ID 삭제·신규 행동 생성이나 `review-current-edit` 같은 자동 검수 항목의 수동 해제 도구가 아니다. 피드백 행동을 `done`으로 하려면 그 피드백 이후에 현재 전체 render를 통과한 검수와 동일한 현재 render 참조가 필요하며, 이전 검수를 그대로 연결해 처리 완료로 만들지 않는다. 미완료 행동이 남으면 `deliver`는 완료를 거절한다. 실제 ChatGPT 시험에서는 미해결 피드백과 새 버전의 누락 경계 검수를 각각 차단했고, 현재 자료를 다시 판독·저장한 뒤에만 V2 전달이 성공했다.

## 원본·버전·복구

작품 revision, 요청 UUID, 후보 operation, 원본 revision, 렌더 operation과 전달 버전은 별도 식별자다. 영상의 `sourceRevision`은 미디어 소유자가 발급한 **불투명한 버전 식별자**이며 원본 바이트 SHA-256을 보장하지 않는다. `awiw_app_director_candidate_source_get({projectId,assetId})`의 값을 후보 등록에 사용하고, 결과 미리보기의 presentation revision이나 직접 계산한 파일 해시로 대체하지 않는다. 파생 이미지 캐시의 바이트 SHA 근거와도 구분한다.

응답을 잃었으면 원래 `requestId`와 operation ID로 회수한다. `unknown`은 실행 중·실패·미실행을 보장하지 않으며 새 ID로 반복하거나 최근 출력을 임의로 연결하지 않는다. 대기 취소와 정확한 작업 취소도 구분한다. 내부 Video child는 공개 편집 우회 경로가 아니다.

`locate`는 원래 전달의 출력 프레임 구간·배치·원본 사용 구간을 반환한다. FPS 변환의 프레임 반복·드롭 대응은 기록하지 않으므로 원본 시각은 표시된 경우에도 nominal estimate이며 정확한 디코딩 PTS가 아니다. 출력 컨테이너 끝의 대응 불명 구간에 원본 시각을 외삽하지 않는다.

원본 후보·자산·실패 검수·과거 전달·피드백을 보존한다. 보관된 revision 이전의 이력 누락이나 빈 페이지를 변경 없음의 증거로 삼지 않는다. 앱에서는 저장된 외부 계획과 관련 상태를 읽고 외부 편집·검수는 MCP로 수행한다. 일반 Video Composer는 단일 영상 제작에 집중한다.

## 구현 검사와 실제 서비스 확인

아래 서비스 기록은 초기 B-3의 과거 검증이다. 후속 B 감사 보완의 현재 파일 검사·새 조건 분류·요청 해석·지침 영수증은 각 구현 계약으로 읽으며, 이 문서에서 새 실제 서비스 통과나 CI 결과를 선언하지 않는다. 실제 MCP audio 청취와 `audio`·`audiovisual`의 소비 검증은 계속 미완료다. 로컬 WAV 포장·HTTP 전달·플레이어 재생을 외부 AI 청취 PASS로 합산하지 않는다.

로컬 자동 검사와 실제 CPU FFmpeg 합본·저장·재열기 검사는 [미디어 검사](../tests/director-mcp-film-media.test.mjs), [소유자·완료 게이트 검사](../tests/director-mcp-film-owner.test.mjs), [자료 포장 검사](../tests/director-mcp-evidence.test.mjs), [파생 참조 검사](../tests/director-mcp-derived-references.test.mjs), [MCP 계약 검사](../tests/mcp-app-director-film.test.mjs)에 있다. 로컬 모의 클라이언트와 자동 정답 검사는 실제 서비스의 소비를 대신하지 않는다. 2026-10-22 두 서비스의 native-image blind 판독과 ChatGPT의 무성 기술 작품 전달·수정은 별도 실제 시험이다. V1의 96프레임 중 마지막 한 프레임만 제외한 V2 95프레임을 저장·검수·전달했고, 앞 두 배치·V1 전달·그 버전 3.98초 피드백·원본 파일을 보존했다. 이 수정에는 새 영상 생성이 없었다.

V2 전달 뒤 관리형 AWIW를 재시작하고 기존 ChatGPT 연결에서 같은 완료 상태·두 전달 버전·피드백 처리·생성 사용량 0과 V1의 원래 시각 대응을 다시 읽었다. 주소 재등록·OAuth 재승인·새 렌더 없이 같은 V2 자산의 새 미리보기도 회수했다. 이는 요청한 재개 후 재조회 실기이며 호스트가 사용자 요청 없이 자동으로 판단을 재개한다는 보장은 아니다.

새 12초 창작 시험에서는 참조 이미지와 native 영상 생성, 실제 실패 판정, 파생 끝 프레임을 다음 샷 시작 참조로 쓰는 연결, 후속 조건 변경과 제한된 보완 실행까지 이어졌지만 두 번째 컷의 형상 안정성이 끝내 통과하지 못했다. 별도 4초 기술 작품으로 원래 창작 요구를 대체하거나 품질 실패를 지우지 않았다. Claude는 이 창작 작품의 작성·참조 준비·첫 생성 접수까지 수행한 뒤 서비스 사용량 한도에 도달했고 ChatGPT가 같은 작업을 이어 받았다. Claude의 전체 Film 최종 전달·수정 후 재호출은 미검증이며, 두 서비스의 완전한 동등성이나 음성·시청각 소비 성공을 주장하지 않는다.

[단계 A](director-mcp-stage-a.md)의 첨부·장기 실행 한계는 유지한다. 채팅 첨부 원본의 AWIW source import는 없고 등록 자산·준비된 source만 사용한다. 서버 operation의 내구성·재시작 회수는 외부 AI의 턴 종료 후 자동 판단 재개·알림 보장이 아니다. Music Video·Radio, 곡/가사 정렬·립싱크 제작 및 장기 자율 완주는 이번 구현으로 지원한다고 표시하지 않는다.
