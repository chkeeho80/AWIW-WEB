# Director MCP — 독립 컷 후보 실행

단계 B-2는 외부 Film의 저장된 독립 컷 하나에 대해 후보 생성 접수·추적·복구를 연결한다. 그 다음 선택·사용 구간·기존 영상 후보·파생 참조·합본/저장·외부 검수·완료 게이트는 [B-3 계약](director-mcp-film.md)을 따른다. 이 문서의 생성 성공을 전체 Film 완성으로 확대하지 않는다. 기존 전체 앱 MCP 연결과 승인을 사용하며 일반 영상 컴포저의 단일 영상 경계는 유지한다.

## 사용 순서

1. `awiw_app_director_capabilities`와 현재 환경의 Video 카탈로그를 읽는다. 고정 capability 조회는 모델을 검사하거나 로컬 작가를 실행하지 않는다. 실제 생성 접수에는 선택한 레시피·모델·환경 검증이 적용된다.
2. [작성 도구](director-mcp-authoring.md)로 처음 요청, 조건, 이야기와 샷 계획을 저장한다. 사람의 처음 요청은 요약으로 대체하지 않고 원문으로 보존한다. 기존 자산 참조는 같은 환경의 준비된 이미지와 픽셀 해시 영수증을 사용한다.
3. `awiw_app_director_todos_save`로 샷별 목적과 다음 행동을 먼저 저장한다. `state`는 AI가 작성한 선언이며 실제 작업 상태나 검수 결과와 별개다.
4. 작품의 모델을 바꿀 때는 `awiw_app_director_execution_settings_save`로 `recipeId`와 필요한 `videoSettings`를 명시적으로 저장한다. 모델 변경 시 이전 설정은 초기화하며, 전달한 `videoSettings`는 전체 교체다. 원문·이야기·계획과 이미 접수한 스냅샷은 보존한다. 한도를 원할 때만 같은 도구의 `maxNewCandidates`를 설정한다. 기본 null은 무제한이며 이 필드를 생략하면 기존 정책·버전을 유지한다. 정책 버전과 누적 사용량은 재설정으로 초기화되지 않는다.
5. `awiw_app_director_shot_generate`에 현재 작품 revision, 정책 버전, 예정 todo와 같은 목적, 논리 candidateId, 정확한 생성 문장과 설정을 준다. 자동 문장 재작성·선행 샷 생성·로컬 작가 호출은 없다. 현재는 `connection:'cut'`만 지원하며 continuation을 컷으로 바꾸지 않는다.
6. 반환된 operationId를 `awiw_app_director_operation_get`으로 추적한다. 권장 조회 간격을 지키고, 전체 예정 목록과 접수 목록은 `awiw_app_director_operations_list`의 두 페이지 합계를 각각 확인한다.

작품·예정 작업·실행은 따로 보존한다. 예를 들어 세 개를 계획하고 한 개만 접수한 상태에서 다른 서비스로 이어도 나머지 둘이 실행됐다고 표시하지 않는다. 사용자가 선언한 `done`도 `completionVerified:false`다.

## 입력 모드와 생성·편집 길이

생성 모드의 우선순위는 해당 요청의 `executionInput.settings.mode`, 작품에 저장한 `videoSettings.mode`, 두 값이 모두 없을 때의 입력 참조 기반 추론이다. 작품에 이미 저장한 `image`·`text`·`reference` 선택을 생성 프롬프트만 보냈다는 이유로 다시 추론하지 않는다. 명시된 모드가 선택한 recipe나 소유한 입력과 충돌하면 접수를 거절하고, 참조를 몰래 버리거나 다른 모드로 바꾸지 않는다. 모델 변경은 먼저 같은 작품의 실행 설정에 저장한다.

모델의 최소·최대 프레임 수와 frame grid/FPS는 원본 생성의 제약이고, 계획의 샷 길이와 `sourceIn`·`sourceOut`은 편집에서 사용할 시간이다. 최소 생성 길이가 더 길면 그 최소치 이상인 원본을 생성한 뒤 짧은 구간을 사용할 수 있다. 계획 길이를 native 최소치로 늘려 저장하거나 짧은 컷이라는 이유만으로 모델을 배제하지 않는다. 실제 필수 행동·대사와 트림 경계의 적합성은 결과로 검수하며, 계산 가능한 경로가 있다는 사실은 해당 모델·GPU 실기 통과가 아니다.

`awiw_app_director_guidance_get`의 `planning`, `recipe-rules`와 필요한 `duration`, `repair-choice`, `stop-resume` 지침을 읽는다. 새 native 후보 접수에는 `plan_save`로 저장한 현재 `planning`·`recipe-rules`의 `appliedGuidance`와 정확한 레시피 규칙 영수증이 필요하다. 이 기록을 실제 생성 시점의 레시피와 대조하고 불변 실행 snapshot에 지침과 `recipeRules`를 고정한다. 레시피 카탈로그의 버전이 없으면 `recipeVersion:null`과 정확한 `rulesDigest`를 사용한다. 현재 규칙과 일치하지 않는 적용 영수증을 임의의 새 버전명으로 통과시키지 않는다. 과거 snapshot은 보존·열람하지만 기록이 없는 구형 대기 작업을 새로 제출하는 우회는 허용하지 않는다. [Film 지침 계약](director-mcp-film.md#판단-지침과-수정-선택-기록)을 함께 따른다.

잔여 한도와 사용자 제작 허용 범위는 별개다. 명시적 STOP이나 지정된 보완 실패 후 중단 조건은 한도가 남아 있어도 지킨다. 생성 수·시드·참조·모델·계획 변경을 고정 순서나 횟수로 반복하지 않고 실제 결함별 대안과 선택 이유를 기록한다.

## 중복·충돌·재시작

모든 변경은 소문자 UUID requestId를 사용한다. 응답을 잃었으면 같은 ID의 `request_get`과 현재 `resume`를 읽는다. 새 ID를 만들어 재시도하지 않는다. 동일 ID·동일 입력은 원래 영수증을 반환한다. 같은 작품·샷의 활성/불명 작업은 계획 버전이 바뀌어도 새 접수를 막는다. 논리 후보 ID도 기존 작업에 계속 귀속된다.

접수 시 원문 요청 영수증, 불변 실행 스냅샷, 샷 잠금, 한도 예약, todo 연결과 작품 revision을 같은 SQLite 거래에 저장한다. 하위 Video child와 native 예약은 작품·작업·스냅샷 해시로 묶는다. native 제출 직전 준비 상태를 먼저 영속화하며 반복 검사에도 사용량은 한 번만 정산한다.

접수 응답이 불명확하거나 재시작 후 정확한 native 작업을 찾지 못하면 `unknown`으로 보존한다. 최근 작업을 검색해 임의로 연결하거나 자동 재생성하지 않는다. 완료 증거를 Director가 확정할 때까지 native 기록을 일반 작업 기록 정리에서 보존한다. `unknown`은 생성 중이라는 보장도, 실패해서 다시 실행해도 된다는 뜻도 아니다.

호출자의 대기 취소는 작업 취소가 아니다. `operation_cancel`은 정확한 작업만 대상으로 한다. ACK가 없는 작업 때문에 환경 전체를 interrupt하지 않는다. 확실히 제출되지 않은 경우만 예약을 반환하고, 제출 준비 이후 실패·취소·ACK 불명도 제출 시도 한 번으로 센다. 이는 GPU 시간 계측값이 아니다.

## 결과의 의미와 보존

후보 생성의 `succeeded`는 해당 native 영상 파일을 회수했다는 뜻이다. 결과에는 원본 파일 식별자, 불변 설정·출처, 계획한 사용 구간과 실제 측정 정보를 구분해 기록한다. 측정이 불가하면 `unavailable`이며 미디어 검수 통과로 대체하지 않는다. 계획을 바꾼 뒤 도착한 결과는 원래 스냅샷과 함께 보존하고 `stale`로 표시한다.

후보 생성 결과의 `reviewStatus:'not-evaluated'`, `filmStatus:'awaiting-ai'`, `completed:false`는 유지된다. 후속 편집·합본·판정·전달은 B-3의 별도 요청과 완료 게이트로 수행하며 자동 선택하지 않는다. 2026-10-22 ChatGPT·Claude의 순서·라벨이 있는 전체 프레임 native-image blind 판독 확인과 아직 미확인인 native 연속 영상·음성·시청각 소비를 구분한다. 이 확인은 판정 정확성 보증이나 전체 Film 실기 완료가 아니다. Music Video·Radio는 여전히 이 경로에 포함하지 않는다.

`operations_list`와 응답·재개의 `execution` 요약은 `scope:'native-shot-generation'`인 생성 기록·예정 작업·한도 목록이다. 이 요약은 편집·검수·합본·전달의 지원 여부나 Film 전체 완료 여부를 판정하지 않는다. `completionAuthority:'film-state'`와 `filmStateReadReference`가 가리키는 `awiw_app_director_film_get`으로 현재 파일 접근·버전과 필수 검수까지 확인한 Film 상태를 읽고, 연결된 기능은 `capabilities`에서 확인한다. 요약의 `currentOutput.status:'not-checked'`나 과거 `recordedCompleted:true`는 현재 출력 검증이 아니다. Film이 완료되어도 개별 후보의 생성 영수증을 검수·완료 영수증으로 바꾸지 않으며, 같은 응답에서도 생성 결과와 작품의 현재 완료는 서로 다른 대상을 뜻한다.

앱의 Film 화면에서는 저장 계획을 읽을 수 있고 Tasks에는 별도 샷 실행 활동이 표시된다. 상세 실행·결과는 MCP의 정확한 operation 조회로 확인한다. 내부 Video child는 일반 영상 목록의 새 편집 작업으로 노출하지 않으며 공개 편집·복제·삭제·내보내기로 변경할 수 없다. 기존 사용자 작품·자산·원본과 일반 Video·기존 MV/Director 공유 미디어 경로는 보존한다.

현재 B 감사 보완의 모드·규칙 영수증·현재 파일 검사 계약을 초기 B-2/B-3의 서비스 결과와 합쳐 성공으로 표시하지 않는다. MCP audio·시청각 소비는 미확인이고 실제 청취 검증은 미완료다. Music Video·Radio와 장기 무인 판단 재개는 이 보완의 지원 범위가 아니다.
