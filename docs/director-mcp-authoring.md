# Director MCP — 외부 Film 초안 저장

2026-10-21의 단계 B-1 작성·저장 경로와 2026-10-22 B 감사 보완의 현재 계약이다. [단계 A 조사](director-mcp-stage-a.md)에서 확인한 기존 Director 저장 소유자와 앱 MCP registry를 재사용한다. 후속 [B-2 독립 샷 실행](director-mcp-shot-execution.md)과 [B-3 편집·검수·전달](director-mcp-film.md)은 별도 계약이다. 아래 B-1 실기 기록은 당시 결과이며 새 요청 해석·지침 기록의 서비스 재시험이나 Film 완성 검증으로 확대하지 않는다.

## 사용할 수 있는 범위

- 기존 전체 앱 연결에서 `awiw_app_discover`로 `director`를 찾고 `awiw_app_director_capabilities`를 읽는다. ChatGPT·Claude별 새 연결이나 별도 권한을 만들지 않는다. 기존의 좁은 조회·창작 권한을 전체 앱 권한으로 자동 확대하지 않는다.
- Film의 처음 요청, 입력 모드, 필수 조건·참고 근거·창작 선택·불확실한 내용을 구분해 저장한다. 처음 요청과 조건은 계획 저장의 부수 효과로 바꾸거나 삭제하지 않는다.
- 외부 AI가 작성한 이야기와 샷 계획을 기존 Director 정합성 검사로 저장한다. 실제 저장된 정상화 결과와 원래 작성 입력은 구분한다. 원래 입력은 요청 영수증 조회의 `includeInput`을 선택해 확인할 수 있다.
- 저장된 프로젝트·현재 revision을 읽고, 다른 대화나 서비스에서 같은 작품을 이어서 작성한다. 마지막 조회보다 새 버전이면 현재 내용을 다시 읽어야 한다. 완전한 변경 이력이나 채팅 AI의 자동 백그라운드 재개를 보장하지 않는다.
- 앱의 Film → Open saved work에서도 외부 초안을 읽을 수 있다. 이 첫 연결 단위는 읽기 전용이며 로컬 작가, 자동 모델 기본값 적용, 레거시 자동 저장을 실행하지 않는다. 기존 로컬 프로젝트는 원래 편집·저장 경로를 유지한다.

## 정확한 도구와 복구

아래 이름은 기존 전체 앱 gateway가 발견·설명하는 소유자 도구다. `awiw_app_read` 또는 `awiw_app_action`으로 현재 schema에 맞춰 호출한다.

| 도구 | 역할 |
| --- | --- |
| `awiw_app_director_capabilities` | 현재 지원 범위와 미구현 이유 |
| `awiw_app_director_guidance_get` | 필요한 주제의 Film 판단 지침과 정확한 지침·레시피 규칙 영수증 읽기 |
| `awiw_app_director_projects_list` | 외부 Film 초안의 제한된 목록 |
| `awiw_app_director_film_create` | 처음 요청과 조건·참고 이미지로 새 작품 저장 |
| `awiw_app_director_project_get` | 현재 이야기·계획·revision 읽기 |
| `awiw_app_director_plan_save` | 현재 revision에 이야기·계획·요청 해석·적용 지침·수정 선택을 명시 저장. 해석·지침·선택만 저장할 수도 있음 |
| `awiw_app_director_requirements_save` | 후속 사용자 지시 원문·이유를 기록하고 현재 조건 목록을 명시적으로 전체 교체 |
| `awiw_app_director_references_add` | 같은 작품에 새로 준비한 이미지 참조를 검증해 추가하고 기존 참조·최초 입력 모드·원문·계획은 보존 |
| `awiw_app_director_request_get` | 원래 requestId로 저장 영수증과 선택한 원본 작성 입력 회수 |
| `awiw_app_director_resume` | 현재 스냅샷과 다음 작성 행동 조회 |

각 작성 요청에는 한 개의 안정된 소문자 UUID `requestId`를 사용한다. 같은 요청의 응답만 유실됐다면 원래 ID로 영수증을 조회하거나 같은 입력을 다시 보낸다. 같은 ID·같은 입력은 원래 영수증을 반환하고 새 작품이나 revision을 만들지 않는다. 같은 ID에 다른 입력을 넣으면 충돌이다. 오래된 `expectedRevision`으로 새 편집을 덮어쓰지 않는다. 이전 요청의 재전송은 현재 스냅샷을 되돌리지 않는다.

작품 저장과 영수증은 같은 Director SQLite 거래에서 반영한다. 영수증을 찾지 못했다는 사실만으로 과거 작업이 실행되지 않았다고 단정하거나 새 ID로 무조건 반복하지 않는다. 삭제된 작업의 영수증 조회·재전송은 작업을 자동 복원하지 않는다.

후속 지시로 조건을 바꾸려면 `requirements_save`에 `requestId`, `expectedRevision`, 수정하지 않은 `userInstruction`, 변경 `reason`, 전체 새 `requirements`를 전달한다. 생략한 조건을 자동 병합하지 않으며 빈 목록은 현재 조건 전체 해제다. 최초 `originalRequest`, create 때의 조건과 이전 requirements 요청 입력은 기존 journal에 보존하고 `request_get(includeInput:true)`로 읽는다. `requirementsVersion`은 조건 저장마다 증가한다. 새 지시는 **클라이언트가 사용자 지시라고 신고한 입력**이며 서버가 사람이 직접 확인했다고 인증하지 않는다. 사람의 지시 없이 필수조건을 낮추거나 plan_save에 권위·조건 변경 필드를 끼워 넣지 않는다.

실제 조건 내용이 바뀌면 현재 검수 기준·render/delivery가 이전 조건의 통과로 유지되지 않는다. 생성 snapshot도 조건 fingerprint로 대조하며, 구형 snapshot은 조건 변경 이력이 생겼으면 보수적으로 stale로 본다. 원본 후보·실패 판정·과거 전달은 삭제하지 않고 새 기준으로 명시 재사용할 수 있다. 조건만 저장해도 생성·렌더가 시작되지는 않는다.

## 요청 원문과 해석 연결

`originalRequest`와 후속 `userInstruction`은 소유자가 받은 문자열을 그대로 저장하고, `authoring.requestSources`는 원문과 해당 `requestId`를 보존한다. 외부 AI는 `requestInterpretation.mappings[{sourceRequestId,quote,occurrence?,kind,requirementIds}]`로 원문의 구절을 정확히 인용하는 방식을 우선 사용한다. 같은 구절이 반복되면 왼쪽부터 센 1기준 `occurrence`를 지정한다(겹치는 일치도 포함). 서버가 실제 원문에서 일치하는 UTF-16 범위를 계산해 저장하므로 AI가 문자 위치를 셀 필요가 없다. 반복 구절의 순번 누락·존재하지 않는 인용·순번은 저장 전에 거절한다. 인용문을 정규화하거나 문장부호를 일괄 생략하지 않는다.

기존 `start/end` 입력도 유지한다. `start`는 포함하고 `end`는 제외하는 JavaScript 문자열 인덱스다. 인용과 위치를 함께 주면 계산된 범위가 정확히 같아야 한다. 작업에는 기존 형식의 위치를 저장하고 요청 이력에는 제출한 인용 입력도 그대로 보존한다. 필수 구간은 현재 `required` 조건 ID에 연결하며 `sourceIds`의 이미지 참조 연결과 혼동하지 않는다. `requestTrace.uncovered`는 대응되지 않은 구간의 `sourceRequestId/start/end/text`를 반환한다. AI는 이 남은 원문을 읽고 의미 누락인지 판단해 명시적으로 분류해야 하며, 쉼표 같은 문장부호도 자동 통과시키지 않는다. 기존 공백 처리와 원문 보존·출처·조건 소유권 검사는 유지한다. 오류의 `requestMapping`은 안전하게 제한한 구간 순번·일치 횟수·출처 ID만 반환하며 원문이나 경로를 오류로 반사하지 않는다.

`requestTrace`는 미연결 원문 구간·필수조건 ID·잘못된 참조·미확인 분류를 공개한다. 현재 원문과 조건의 해석을 `plan_save`로 계획에 연결해야 전체 검수의 `request-interpretation`을 통과할 수 있다. 미완성 초안은 저장할 수 있지만 빈 조건 목록만으로 원문 조건을 모두 처리했다고 간주하지 않는다. 반대로 실제 원문과 필수조건이 없는 자유 창작은 빈 목록이라는 이유만으로 사용자 확인을 요구하지 않는다.

이 연결은 **클라이언트가 제출한 원문의 명시적 해석**이다. 서버는 전달받은 텍스트 보존·구간·ID와 현재 계획 연결을 검사한다. 첫 채팅을 직접 받았다고 인증하거나 의미상 모든 조건을 올바르게 분류했다고 보증하지 않는다. `originalChatAuthenticityVerifiedByServer:false`, `semanticCompletenessVerifiedByServer:false`를 유지한다. 최초 채팅을 요약해 전송한 과거 시험은 새 해석 필드가 생겼다는 이유로 진본 원문 검증 통과가 되지 않는다.

필수조건은 `evidence.modalities`에 `pixels`, `temporal`, `audio`, `audiovisual`, `execution-history` 중 필요한 근거 종류를 기록한다. 분류를 생략한 조건도 초안에 보존하지만 전체 검수에서는 미분류 상태로 pass를 거절한다. 실제 서버 근거가 필요한 실행 횟수·원본 보존·예산의 범위와 제한은 [Film 검수 계약](director-mcp-film.md#검수와-완료의-제한)을 따른다.

적용한 지침은 `appliedGuidance`, 결함별 대안과 선택 이유는 선택적 `repairDecisions`로 계획에 기록할 수 있다. 초안 저장의 선택 사항과 새 실행·판정의 필수 조건은 구분한다. 새 native 후보에는 `planning`·`recipe-rules`와 정확한 레시피 영수증이, 새 판정에는 `film-review`가 필요하다. fail·uncertain 관찰은 수정 대안 없이 저장하며, 이후 해당 결함을 고치는 실행의 `repairs`에 정확한 판정 ID·`repair-choice` 영수증·대안 비교를 연결한다. 관련 없는 일반 편집이 결함을 해결한 것으로 표시되지는 않는다. 현재 지침은 `director-film-guidance-v1`이며 주제별 본문 해시와 실제 카탈로그의 레시피 버전·규칙 해시를 사용한다. 레시피가 버전을 제공하지 않으면 `null`을 보존한다. 기록은 지침 소비나 창작 판단의 정확성을 인증하지 않는다. [주제별 조회와 수정 선택 계약](director-mcp-film.md#판단-지침과-수정-선택-기록)에서 필요한 주제와 영수증 필드를 확인한다.

## 참고 자료와 한계

참고 모드는 현재 선택한 환경이 소유한 캐시 이미지 원본만 사용하며 실제 bytes의 SHA-256을 기록한다. 임의 파일 경로·URL·base64·채팅 첨부 토큰을 이 도구에 넣는 방식은 지원하지 않는다. 참고 자료의 존재 검사는 외부 AI가 이미지를 실제 보고 분석했다는 증거가 아니다.

등록 이미지는 자산 검색의 `assetId`로 기존 `awiw_app_video_source_prepare({environmentId, assetId})`를 명시 호출한 뒤 사용한다. 그 응답의 `data.id`(native payload의 최상위 `id`)를 같은 환경의 `references[].sourceId`에 넣는다. Gallery 폴더의 `sourceId`, 이미지의 `assetId`, 준비된 캐시 ID는 서로 다르다. 준비 도구는 이미지를 생성하지 않으며 이 단계에서 Film 생성기가 자동으로 준비를 대신하지 않는다. 최종 SHA-256 근거는 Film 저장 성공 후의 `authoring.referenceReceipts`에서 확인한다.

이미 저장한 작품에 나중에 만든 이미지나 다른 등록 이미지를 쓰려면, 같은 작품에 연결된 환경에서 source를 준비한 뒤 `references_add`에 `requestId`, 현재 `expectedRevision`, `reason`, 새 항목만 담은 `references[{id,sourceId,label,role,description?}]`를 전달한다. 준비된 source만 있고 작품의 참조 영수증이 없으면 생성 입력으로 사용할 수 없다. 기존 ID나 sourceId를 교체·재명명하지 않고 총 9개 이하로 추가하며, 기존 참조의 실제 이미지 바이트도 다시 확인한다. 오래된 revision이나 바뀐 원본은 저장하지 않는다. 최초 `inputMode:'blank'`는 그대로이며 처음 요청·이야기·계획·이전 참조 영수증을 다시 쓰지 않는다. 성공한 뒤 `plan_save` 또는 생성 설정에서 새 참조를 명시 선택해야 하며, 등록만으로 이야기 작성·후보 생성·검수 통과가 되지 않는다. 정확한 추가 요청 원문은 `request_get(includeInput:true)`로 읽고, 응답 유실은 원래 요청 ID·같은 입력으로 회수한다.

새 캐시 준비는 멱등 작업이 아니다. 응답이 유실돼 ID를 확보하지 못했다면 같은 요청을 무조건 반복하지 않는다. 이미 확보한 캐시 ID가 있을 때만 같은 준비 도구의 `{environmentId, sourceId}`로 원본을 검증할 수 있다. 현재 capability의 `referencePreparation`에서 이 절차와 복구 한계를 읽는다.

외부 Film 편집 계획의 샷 길이는 양수이며 최대 1440초이고, 기존 짧은 영상을 사용하는 2초 컷 같은 편집 길이를 그대로 보존한다. 이는 native 생성 가능 범위가 아니다. 실제 후보 접수는 선택한 recipe의 현재 frame·길이 제약을 별도로 검사한다. 모델의 최소 생성 길이가 편집 길이보다 길면 더 긴 원본을 생성하고 필요한 사용 구간을 트림할 수 있다. 실제 행동·필수 대사가 그 구간에 남는지는 별도로 검수하며 이 가능성을 모델별 실기 통과로 주장하지 않는다. 기존 로컬 Director의 정규화 범위는 이 외부 편집 옵션으로 바꾸지 않는다.

의도적으로 무성인 새 작품이고 실제 source에도 오디오가 없다면 샷은 `sound:{}` 또는 각 sound 값 `''`, `dialogue:[]`로 쓰고 생성 설정은 `generateAudio:false`로 저장한다. `sound`에 `없음(무성)`, `none`, `silence` 같은 설명을 넣으면 **비어 있지 않은 음향 의도**로 보존되므로 audio 검수가 필요하다. 자연어의 부정을 파싱하거나 기존 값을 자동 변환하지 않는다. 실제 source에 오디오가 있으면 빈 sound 설정이어도 해당 검수가 필요하다. 이 표현 안내는 이미 의도한 무음을 정확히 적는 방법이며, 기존 B2 작품 등 사용자의 소리·대사 조건을 지우라는 뜻이 아니다.

이야기의 `endingPrompt`는 기존 생성 형식에 따라 영어로 작성한다. 이야기 제목·시나리오·대사나 원문 요청을 영어로 번역하라는 뜻은 아니다. 인물이 없는 작품은 `characters: []`로 저장할 수 있다. 선택 사항인 카메라 문서는 실제 schema의 `shotSize`, `angle`, `movement`, `focusEntityId` 등을 사용하며 자유로운 `framing` 필드로 대체하지 않는다. 현재 capability와 도구 schema에서 정확한 선택 값을 읽는다.

B-1 당시에는 생성도 미지원이었다. 현재는 B-2의 `generation:'scoped'`와 [B-3의 선택·사용 구간·기존 자산 후보·파생 참조·합본/저장·외부 판정·완료 게이트](director-mcp-film.md)가 live capability에 따라 연결된다. `reviewSave`·`assembly`·`delivery`의 구현 여부와 개별 작품의 실제 완료는 별개다. 2026-10-22 ChatGPT·Claude의 순서·라벨이 있는 전체 프레임 native-image 경로는 blind 판독을 확인했다. native 연속 영상·음성·시청각 소비는 미확인이고 판정 정확성 보증이나 전체 Film 실기 완료는 아니다. 초안·파일·렌더 성공이나 표본 정지 프레임 관찰을 작품 완성으로 기록하지 않는다. 기존 사용자 작품·원본·실패 이력과 일반 Video의 단일 영상 경계를 보존한다. Music Video·Radio와 위 첨부·장기 자동 재개 한계는 유지한다.

## 검증 기록

이 절은 초기 B-1의 과거 서비스 결과다. 현재 B 감사 보완의 구현·로컬 계약 검사와 실제 외부 서비스 확인은 구분한다. 실제 MCP 오디오·시청각 소비는 미확인이고 Music Video·Radio의 후속 개발은 이 보완으로 시작하지 않는다.

2026-10-21 실제 ChatGPT·Claude의 기존 연결에서 각각 새 외부 Film 초안을 만들고, 원문·필수 조건·이야기·5초씩 두 샷을 저장한 뒤 다시 읽었다. 첫 호출에서 드러난 영문 결말·카메라 필드 명세 누락을 보완한 다음, 같은 두 작품에서 저장 성공을 확인했다. 실패했던 초안을 새 작품으로 대체하지 않았다.

등록 이미지 참조 시험에서는 ChatGPT가 Gallery 폴더 ID를 캐시 ID로 혼동해 저장하지 못했다. 기존 캐시 준비 도구의 입력·응답 ID·복구 한계를 capability와 생성 도구 설명에 명시한 뒤, 같은 요청에서 이미지 준비·참조 작품 저장·이야기와 두 샷 저장·재조회를 확인했다. 원본·준비된 캐시·Director 참조 영수증의 이미지 바이트 SHA-256도 일치했다. 이미지나 영상을 새로 생성하지 않았다.

이 참조 시험에서 AI는 처음 채팅을 요약한 요청문과 빈 조건 목록을 보냈다. 엔진의 접수 입력 보존은 확인했지만, 사용자의 최초 요청을 그대로 전달하거나 조건을 자료별로 분류했다는 검증은 통과하지 못했다. Claude의 교차 조회도 저장 내용 읽기에 한하며 이미지 픽셀을 직접 판독한 검증은 아니다.

로컬 모의 검사, 실제 서비스 호출, 서버 재시작 후 재조회, 해당 커밋의 원격 CI는 서로 다른 확인이다. 재시작·중복 요청·CI의 최종 결과는 작업별 완료 기록에 별도로 남긴다. 이 도구 목록과 작성 실기는 실제 미디어 생성·품질 또는 세 장르 전체의 완료를 뜻하지 않는다.
