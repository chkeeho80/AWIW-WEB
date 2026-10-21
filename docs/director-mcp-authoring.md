# Director MCP — 외부 Film 초안 저장

2026-10-21의 단계 B-1 작성·저장 계약이다. [단계 A 조사](director-mcp-stage-a.md)에서 확인한 기존 Director 저장 소유자와 앱 MCP registry를 재사용한다. 후속 [B-2 독립 샷 실행](director-mcp-shot-execution.md)은 별도 계약이며, **Film 제작 완결 경로는 아직 아니다.**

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
| `awiw_app_director_projects_list` | 외부 Film 초안의 제한된 목록 |
| `awiw_app_director_film_create` | 처음 요청과 조건·참고 이미지로 새 작품 저장 |
| `awiw_app_director_project_get` | 현재 이야기·계획·revision 읽기 |
| `awiw_app_director_plan_save` | 현재 revision에 이야기, 계획 또는 둘을 원자적으로 저장 |
| `awiw_app_director_request_get` | 원래 requestId로 저장 영수증과 선택한 원본 작성 입력 회수 |
| `awiw_app_director_resume` | 현재 스냅샷과 다음 작성 행동 조회 |

각 작성 요청에는 한 개의 안정된 소문자 UUID `requestId`를 사용한다. 같은 요청의 응답만 유실됐다면 원래 ID로 영수증을 조회하거나 같은 입력을 다시 보낸다. 같은 ID·같은 입력은 원래 영수증을 반환하고 새 작품이나 revision을 만들지 않는다. 같은 ID에 다른 입력을 넣으면 충돌이다. 오래된 `expectedRevision`으로 새 편집을 덮어쓰지 않는다. 이전 요청의 재전송은 현재 스냅샷을 되돌리지 않는다.

작품 저장과 영수증은 같은 Director SQLite 거래에서 반영한다. 영수증을 찾지 못했다는 사실만으로 과거 작업이 실행되지 않았다고 단정하거나 새 ID로 무조건 반복하지 않는다. 삭제된 작업의 영수증 조회·재전송은 작업을 자동 복원하지 않는다.

## 참고 자료와 한계

참고 모드는 현재 선택한 환경이 소유한 캐시 이미지 원본만 사용하며 실제 bytes의 SHA-256을 기록한다. 임의 파일 경로·URL·base64·채팅 첨부 토큰을 이 도구에 넣는 방식은 지원하지 않는다. 참고 자료의 존재 검사는 외부 AI가 이미지를 실제 보고 분석했다는 증거가 아니다.

등록 이미지는 자산 검색의 `assetId`로 기존 `awiw_app_video_source_prepare({environmentId, assetId})`를 명시 호출한 뒤 사용한다. 그 응답의 `data.id`(native payload의 최상위 `id`)를 같은 환경의 `references[].sourceId`에 넣는다. Gallery 폴더의 `sourceId`, 이미지의 `assetId`, 준비된 캐시 ID는 서로 다르다. 준비 도구는 이미지를 생성하지 않으며 이 단계에서 Film 생성기가 자동으로 준비를 대신하지 않는다. 최종 SHA-256 근거는 Film 저장 성공 후의 `authoring.referenceReceipts`에서 확인한다.

새 캐시 준비는 멱등 작업이 아니다. 응답이 유실돼 ID를 확보하지 못했다면 같은 요청을 무조건 반복하지 않는다. 이미 확보한 캐시 ID가 있을 때만 같은 준비 도구의 `{environmentId, sourceId}`로 원본을 검증할 수 있다. 현재 capability의 `referencePreparation`에서 이 절차와 복구 한계를 읽는다.

현재 작성 형식의 샷 길이는 4–15초다. 이는 기존 저장 normalizer의 범위이며 모든 영상 모델의 실제 생성 가능 범위를 뜻하지 않는다. 생성 연결 시에는 선택한 recipe의 현재 제약을 별도로 확인해야 한다.

이야기의 `endingPrompt`는 기존 생성 형식에 따라 영어로 작성한다. 이야기 제목·시나리오·대사나 원문 요청을 영어로 번역하라는 뜻은 아니다. 인물이 없는 작품은 `characters: []`로 저장할 수 있다. 선택 사항인 카메라 문서는 실제 schema의 `shotSize`, `angle`, `movement`, `focusEntityId` 등을 사용하며 자유로운 `framing` 필드로 대체하지 않는다. 현재 capability와 도구 schema에서 정확한 선택 값을 읽는다.

B-1 당시에는 생성도 미지원이었다. 후속 B-2의 독립 컷 후보 실행은 [별도 계약](director-mcp-shot-execution.md)으로 `generation:'scoped'`를 반환한다. 미디어 검수 자료·외부 판정 저장·수정 의존성·후보 선택·조립·완성본 저장 및 Music Video·Radio는 아직 연결되지 않았다. `reviewSave`, `assembly`, `delivery`, `completed`는 false다. 초안 저장, 파일 출력 또는 정지 프레임 관찰을 작품 완성으로 기록하지 않는다. 기존 사용자 작품·미디어·공유 영상 기반은 보존하며 일반 Video Composer는 단일 영상으로 유지한다.

## 검증 기록

2026-10-21 실제 ChatGPT·Claude의 기존 연결에서 각각 새 외부 Film 초안을 만들고, 원문·필수 조건·이야기·5초씩 두 샷을 저장한 뒤 다시 읽었다. 첫 호출에서 드러난 영문 결말·카메라 필드 명세 누락을 보완한 다음, 같은 두 작품에서 저장 성공을 확인했다. 실패했던 초안을 새 작품으로 대체하지 않았다.

등록 이미지 참조 시험에서는 ChatGPT가 Gallery 폴더 ID를 캐시 ID로 혼동해 저장하지 못했다. 기존 캐시 준비 도구의 입력·응답 ID·복구 한계를 capability와 생성 도구 설명에 명시한 뒤, 같은 요청에서 이미지 준비·참조 작품 저장·이야기와 두 샷 저장·재조회를 확인했다. 원본·준비된 캐시·Director 참조 영수증의 이미지 바이트 SHA-256도 일치했다. 이미지나 영상을 새로 생성하지 않았다.

이 참조 시험에서 AI는 처음 채팅을 요약한 요청문과 빈 조건 목록을 보냈다. 엔진의 접수 입력 보존은 확인했지만, 사용자의 최초 요청을 그대로 전달하거나 조건을 자료별로 분류했다는 검증은 통과하지 못했다. Claude의 교차 조회도 저장 내용 읽기에 한하며 이미지 픽셀을 직접 판독한 검증은 아니다.

로컬 모의 검사, 실제 서비스 호출, 서버 재시작 후 재조회, 해당 커밋의 원격 CI는 서로 다른 확인이다. 재시작·중복 요청·CI의 최종 결과는 작업별 완료 기록에 별도로 남긴다. 이 도구 목록과 작성 실기는 실제 미디어 생성·품질 또는 세 장르 전체의 완료를 뜻하지 않는다.
