# Comfy 워크플로 사전 검사와 제한된 노드 정보 조회

2026-10-01. 기존 생성·저장 흐름과 별개로 검사 작업을 공통 서비스 경계에 추가했다. 화면과 향후 MCP 어댑터가 같은 검사를 호출하며, 검사 성공을 실행 성공으로 표현하지 않는다. 외부 MCP 서버나 도구 transport를 설치·공개한 단계는 아니다.

## 책임과 연결

| 파일 | 책임 |
| --- | --- |
| `backend/comfy-workflow-validation.mjs` | 안전한 JSON 복사, 기존 워크플로 변환, 구조·선언 스키마 검사, 진단 한도 |
| `backend/comfy-node-query.mjs` | 노드 검색·페이지와 선택 노드의 제한된 입력·출력 정보 투영 |
| `backend/comfy-inspection-operations.mjs` | 환경 접수·입력 복사, 읽기 공유·취소·종료 상태, 공통 작업 |
| `backend/comfy-inspection-http.mjs` | 새 HTTP 경로·메서드·query 변환 |
| `backend/comfy.mjs` | 기존 transport와 검사 경계 조립, `service.inspection` 공개 |
| `src/comfy-workflow-check.js` | 워크스페이스 검사 대화상자와 늦은 응답 차단 |

새 작업은 `app.comfy.inspection` 또는 `createComfyService()`의 `inspection`으로 호출한다. 공개 작업 객체는 frozen이며 요청과 반환 데이터는 분리한다.

```js
const nodes = await app.comfy.inspection.searchNodes({ environmentId, query: 'sampler', limit: 20 });
const node = await app.comfy.inspection.describeNode({ environmentId, classType: 'KSampler' });
const report = await app.comfy.inspection.validateWorkflow({ environmentId, workflow }, { signal });
```

| HTTP | 작업 |
| --- | --- |
| `GET /api/comfy/environments/:id/nodes?query=&category=&offset=&limit=` | `searchNodes` |
| `GET /api/comfy/environments/:id/nodes/:classType` | `describeNode` |
| `POST /api/comfy/environments/:id/validate-workflow` body `{workflow}` 또는 `{prompt}` | `validateWorkflow` |

URL 환경이 body보다 우선한다. 등록되지 않은 환경과 노드는 404, 잘못된 입력은 400, 잘못된 메서드는 405, 접수 전 취소는 499, 종료 중 새 호출은 503이다. 기존 전체 `/schema` 응답과 실행·저장 경로는 변경하지 않는다. 사전 검사는 선택 사항이며 기존 Composer 생성에 새 필수 단계를 붙이지 않는다.

## 검사 범위

API prompt, `{prompt}` envelope와 기존 `normalizeWorkflow`가 지원하는 Comfy 그래프 JSON을 검사한다. 필수 입력, 클래스, 링크 대상·출력 슬롯, 알려진 타입, 숫자 범위, 콤보 선택, 순환, 출력 노드를 진단하며 선택된 중첩 V3 dynamiccombo 분기를 확인한다. 지원하지 않는 subgraph·bypass·reroute 변환은 기존 변환기의 설명을 오류로 반환한다.

반환값은 `{environmentId, valid, format, nodeCount, outputNodeIds, errors, warnings, truncated, scope:'structure-and-schema', nativeValidation:'not-run'}`이다. 각 진단은 `{code,message,nodeId?,input?}`이다. 워크플로는 2,000노드·UTF-8 JSON 3.5MB·깊이 64·필드 200,000개로 제한한다. 참조되는 스키마는 총 32MB, 진단은 총 100개로 제한하고 경고로 한도가 찬 경우 오류를 우선 남긴다. 순환 검사는 반복형 탐색이어서 긴 연결 체인에서 호출 스택을 소비하지 않는다.

`valid`는 구조·선언 스키마 오류가 발견되지 않았다는 뜻이다. 노드 코드나 `VALIDATE_INPUTS`를 실행하지 않는다. 커스텀 검증이 선언 제약을 바꾸거나, lazy·wildcard·union·동적 입력이 실행 중 결정되는 경우를 재현하지 않는다. 네이티브에서 변환 가능한 primitive와 `__value__`는 경고를 제공한다. 출력에 연결되지 않은 노드까지 검사하므로 네이티브 실행보다 엄격할 수 있다. 모델·파일 존재, VRAM/RAM, 결과 품질, 런타임 호환성을 보장하지 않으며 최종 검사는 ComfyUI 실행에 남는다.

AWIW는 `GET object_info` 또는 선택된 `GET object_info/:classType`만 요청한다. `/prompt`, 업로드, prepare, 사용자 파일 저장, 큐 취소, 모델 로드는 호출하지 않는다. 현재 설치된 ComfyUI의 전체 `object_info`는 자체 백그라운드 자산 스캔을 시작할 수 있고 커스텀 노드의 스키마 제공 코드를 호출한다. 따라서 네이티브 내부까지 무부작용이라고 보장하지 않는다. 선택 조회 endpoint를 지원하지 않는 404/405에서만 전체 조회로 fallback한다.

## 제한된 노드 조회

검색 기본값은 30개, 최대 100개이며 classType 정렬·query 검색·category 필터·offset 페이지를 제공한다. 목록은 클래스·표시 이름·분류·요약·출력 여부·deprecated/experimental만 반환한다. 모델 메뉴 전체나 Python module 경로를 목록에 붙이지 않는다.

선택 노드의 `inputs.required/optional/hidden`은 배열이다. 입력 총 256개, 출력 128개, 메뉴 100개, 문자열 1,000자, dynamic 분기 깊이 3 및 분기 개수 한도를 적용한다. 상대 모델 파일 이름은 유지하고 절대 경로와 명백한 secret/token/API key 기본값은 제외한다. 잘린 메뉴는 `{items,total,truncated}`로 표시하고, unfamiliar·생략·제한된 스키마는 `compatibility.status:'partial'` 이유를 남긴다. `supported`도 스키마 투영 가능 여부이며 실행 가능 보장이 아니다.

동시에 진행 중인 전체 스키마 읽기만 환경 ID·URL·token별 공유한다. 완료 후 삭제하여 오래된 모델 목록을 캐시하지 않는다. 별도 샘플러·타이머·DB·백그라운드 검사 작업은 추가하지 않는다. 호출자 취소는 자신의 대기만 중단하고 다른 호출자가 공유한 읽기는 종료하지 않는다. 부모 transport 종료가 네트워크 요청을 정리하며, 종료 후 늦게 완료된 값은 공개하지 않는다.

## 화면

Comfy Workspace의 ‘워크플로 검사’에서 내보낸 JSON 파일을 브라우저에서 읽거나 JSON을 붙여넣는다. 검사 버튼을 눌러야 공통 API를 호출한다. 파일을 서버에 업로드하지 않고 캔버스를 교체·새로고침·저장하지 않는다. 노드·입력별 오류와 접힌 경고 목록을 제공한다. JSON을 수정하거나 대화상자를 닫거나 환경을 바꾸면 늦은 검사·파일 읽기 결과를 버린다.

## 검증

검사기·노드 투영·직접/HTTP·실제 DOM 상호작용 검사에서 입력/반환값 분리, getter 비실행, 한도·타입·동적 분기, 독립 취소, 공유 읽기, 종료 후 접수 차단을 확인한다. 임시 Comfy 서버에서 모든 네이티브 요청이 GET object_info이고 저장된 workflow/jobs JSON이 그대로인 것도 확인한다. 운영 적용 결과와 전체 회귀 검사 결과는 아래에 기록한다.

관련 검사 **45개 통과**. 전체 회귀 검사 **3,582개 통과·실패 0개·2개 제외**, 약 116초. 제외는 기존의 파일 symlink 생성 제한과 Windows에 해당하지 않는 Unix interpreter symlink 검사다. 결과는 `.development/legacy/tmp/workflow-inspection-all-tests.log`에 보관했다(Git 제외). `git diff --check`도 통과했다.

빈 생성 대기열을 확인한 뒤 운영 AWIW를 정상 종료하고 일반 사용자 환경에서 적용했다. AWIW 소유 ComfyUI는 동일한 MyComfyUI 프리셋과 설정으로 복구해 Ready를 확인했다. 기존 로그 바이트 구간과 GET/POST 조회 결과를 보존했다. 적용 전후 DB 비교에서 모델 폴더 23개·모델 기록 664개·동기화 기록 586개·Updates 146개·미디어 72개와 동기화 설정·완료 결과가 동일했다. 동기화 실패·대기는 0개였다.

실제 Comfy 노드 1,305개를 대상으로 기존 전체 스키마, 제한 검색, KSampler 상세와 사전 검사를 확인했다. EmptyImage→SaveImage 예제의 구조는 통과했고, 잘못된 width와 누락된 images 입력은 노드별 오류를 반환했다. 실제 생성은 하지 않았다. 검사 호출 전후 저장된 workflow 0개·job 31개의 JSON 및 빈 대기열이 동일했다. 증거는 `.development/legacy/tmp/workflow-inspection-check.json`, `.development/legacy/tmp/workflow-inspection-{before,after}.json`, `.development/legacy/tmp/workflow-inspection-live-{before,after}.json`에 있다.

별도 임시 브라우저 탭에서도 새 버튼으로 정상·오류 보고서를 확인하고 기존 캔버스로 돌아왔다. 검증 탭은 닫았고 사용자의 기존 탭은 새로고침하지 않았다. 화면은 `.development/legacy/tmp/workflow-inspection-ui.jpg`와 `.development/legacy/tmp/workflow-inspection-ui-errors.jpg`에 보관했다. 브라우저 로그에는 내장 Comfy frontend의 초기화 시점 메시지 `ComfyApp graph accessed before initialization`이 두 번 있었으나, 이후 네이티브 캔버스와 노드·실행 도구가 정상 표시됨을 확인했다. 이를 이번 검사 기능의 오류로 단정하거나 console error가 없다고 기록하지 않는다.

## 다음 범위

지금까지 정리한 공통 작업의 읽기·변경·실행 권한, 오류·취소·자원 반환 계약을 외부 API/MCP 도구 계약으로 연결한다. 외부 transport 공개 및 연결 검증은 별도 작업이며 최근 Composer·Assets 기능 방향 검토는 기존 순서대로 이후에 진행한다.
