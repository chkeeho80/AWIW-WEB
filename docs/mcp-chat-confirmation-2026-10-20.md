# 채팅 서비스의 MCP 실행 확인

## 동작

관리되는 ChatGPT 터널과 인증된 Claude 웹 전체 앱 연결은 실행 확인을 채팅 서비스에서 끝낸다. 기존 등록·주소·암호화 보관 키·OAuth scope·승인을 유지한다. 로컬 AWIW의 실행 승인 버튼을 다시 누르지 않는다. 직접 로컬 STDIO의 기본 정책과 기존 로컬 대기 요청은 보존한다.

`awiw_app_owner_request`의 이름과 입력 schema는 바꾸지 않았다. 보호된 작업을 읽기/일반 변경 진입 도구로 우회할 수 없다. 실제 실행이 가능한 진입 도구에는 `readOnlyHint:false`, `destructiveHint:true`, `openWorldHint:true`를 표시한다. Claude의 직접 도구에도 같은 실행 확인 안내를 적용한다. 도구 설명과 설정 화면은 현재 실행 위치에 맞춘다.

ChatGPT 터널의 고정 실행 환경과 Claude의 인증된 `partner/app-use` 서버 factory만 `executionConfirmation:client`를 선택한다. 호출자가 도구 입력에 확인 방식이나 `confirm:true`를 넣어 이를 선택할 수 없다. 읽기 전용·Creative·기존 좁은 scope는 확대하지 않는다.

허용된 보호 호출은 내부 `/api/mcp/operations/host-request`를 사용한다. 기존 owner가 정확한 인자·검토 대상을 고정하고 실행 직전에 다시 확인한다. 같은 요청 ID의 재호출은 보관된 결과를 반환한다. 다른 인자나 다른 확인 방식의 ID 재사용은 거절한다. 응답 유실·재시작 후 불명확한 실행은 자동 재시도하지 않는다. 영수증에는 `confirmationSource:client`를 남기며 비밀 인자는 저장하지 않는다. 승인/거절을 임의로 수행하는 MCP 도구는 추가하지 않았다. 클라이언트 영수증은 `requiresLocalApproval:false`와 상태별 `nextAction`을 제공한다. 실행 중은 같은 기록의 완료까지 조회할 단계이며 승인 대기가 아니다. 기존 로컬 대기 기한은 이 실행 결과에 표시하지 않는다.

## 신뢰 경계

이 방식은 인증된 MCP 클라이언트의 실행 정책을 신뢰한다. 서버가 사람의 클릭이나 채팅 원문을 증명받는 방식이 아니다. ChatGPT와 Claude에서 매번 확인/한 번 허용/항상 허용을 선택하는 정책이 적용되며, ‘항상 허용’은 확인을 생략할 수 있다. 모델이 작성한 확인 불리언은 승인 증거로 사용하지 않는다.

공식 근거: [ChatGPT 도구 annotations와 서버 권한 검증](https://developers.openai.com/plugins/reference#annotations), [Claude 커넥터 도구 권한](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities). 최초 연결 OAuth 승인과 개별 도구 실행 확인은 별개다.

## 실제 검증

관련 검사 246개와 최초 OAuth 안내 수정 후 별도 OAuth 검사 29개가 통과했다. 읽기/일반 변경 경로의 보호 도구 거절, 양 SDK 시대·STDIO·관리 터널·OAuth HTTP 어댑터, 정확한 인자·중복 실행 방지·검토 대상 변경·종료·재시작 복구를 포함한다. 기존 OAuth 검사 두 곳은 이미 추가된 공통 미리보기 도구 두 개를 기대 목록에서 빠뜨리고 있어, 현행 전체 목록과 좁은 토큰의 차이를 정확히 대조하도록 맞췄다.

유휴 관리 서버 재시작 전후로 기존 ChatGPT 터널 ID·자동 시작·키 보관 상태, Claude 주소·자동 시작·승인 수, 기존 Studio 원본 자산 재사용 digest가 모두 일치했다. 같은 ChatGPT 플러그인의 도구 목록만 갱신했다. 새 등록·키·OAuth 재승인은 없었다.

ChatGPT에서는 Civitai 미리보기 설정을 읽고 켜져 있는 값을 그대로 다시 저장하는 요청을 시험했다. 채팅 안의 ‘한 번만 허용 / 거부 / 항상 허용’ 실제 확인창을 관찰했다. 이 동일 값 요청을 한 번 허용해 `84e537c1-9c50-4cc6-ae79-c7a08b4bf127`의 `completed`, `confirmationSource:client` 영수증과 저장 후 `mediaEnabled:true`를 확인했다. 로컬 대기 요청은 0건이며, API 키나 다른 설정은 제출하지 않았다. 새 외부 이미지 업로드·삭제·설치는 하지 않았다.

Claude의 기존 커넥터·대화에서도 같은 자연어 요청을 실행했다. 기존 무료 사용량 중단 기록이 있었지만 이번 요청은 사용 가능했다. 설정 조회와 보호된 저장 도구에 대한 채팅 내 확인창을 관찰하고 각각 한 번만 허용했다. 제출 인자는 `{mediaEnabled:true}`뿐이었다. `7c9e2b1a-4d35-4f6e-9a83-5b1f0e2d7c48`이 `completed`, `confirmationSource:client`로 기록됐고 로컬 대기는 0건이다. 최초 답변이 running에서 멈춰 같은 기록을 다시 조회하도록 요청했다. Claude도 완료 기록과 유지된 설정을 읽고 최종 완료를 답했다. 이 실제 사용 문제를 바탕으로 위 nextAction·로컬 승인 불필요·완료까지 조회 안내를 추가했다.

이 안내를 포함한 최종 배포 후에도 기존 연결·승인·원본 자산의 보존을 대조했다. 같은 AWIW MCP 연결로 위 ChatGPT 실행 영수증을 다시 읽어 `completed`, `requiresLocalApproval:false`, `nextAction:complete`를 확인했다. 재시작이나 기록 재조회로 저장을 재실행하지 않았다.

재시작 직후 이 대화의 커넥터에서 병렬로 보낸 두 조회 중 descriptor 조회는 성공하고 설정 읽기는 시간 초과했다. 이를 즉시 연결 성공으로 취급하지 않았다. 이후 실제 ChatGPT에서 설정 읽기·실행 확인·저장·완료 영수증·재조회가 성공했다. 터널 소유자의 해당 호출 응답은 정상 처리됐다.

## 피드 이미지

컬렉션 전용 제한은 없다. 기존 등록 피드 목록 → 선택 피드 조회 → 정확한 이미지 ID의 픽셀 읽기 → 공통 미리보기 경로를 사용한다. 실제 Feed1에서 `146202534`, `146202525`, `146202523` 세 장의 네이티브 WebP를 읽었다. ChatGPT는 같은 세 장을 추천/대안으로 구성하고, `tehalex86`의 요정 그림을 손끝의 빛·역광·레이스·반투명 날개·배경 심도의 조화로 추천했다. 두 장의 기반 모델 정보가 비어 있는 것은 추측하지 않는다.

증빙·연결 전후 스냅샷·manifest는 `.development/runs/mcp-chat-confirmation-2026-10-20/`에 있다. 시험용 모델 다운로드·새 생성 미디어·Gallery 자산 등록·파일/자산 삭제는 없다.
