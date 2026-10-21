# Civitai 검색·상세·다운로드 공통 작업 정리

## 범위

기존 Comfy Console 정리 다음 단계다. Civitai Search의 모델·버전·파일 조회, 보유 사본 확인, 다운로드 계획·실행·취소·재시도를 정리한다. Curate·Studio·Updates와 폴더 자동 동기화의 기능 평가는 이후 단계다.

외부 MCP 서버나 공개 API를 추가한 작업은 아니다. HTTP 화면과 향후 도구 호출이 같은 검증과 실행을 쓰도록 내부 경계를 만든다.

## 책임과 호출

- `backend/civitai-catalog.mjs`: 공급자 식별자, 검색·버전 조회, 콘텐츠 등급 및 캐시 결과 투영.
- `backend/civitai-catalog-http.mjs`: 주소·HTTP method·202 응답을 공통 작업에 연결.
- `backend/civitai-owned-files.mjs`: 현재 검증된 SHA256으로 보유 사본 색인을 만들고 결과에 복사.
- `backend/civitai.mjs`: 저장소·다운로드 실행·서비스 수명과 기존 다른 기능의 조립.
- `backend/civitai-client.mjs`: 요청과 본문 수신의 오류·취소·응답 크기 제한.

`createCivitaiService(...).operations`는 고정된 작업 객체다. 각 호출은 Promise를 반환하고 입력 객체를 즉시 복사하며 JSON 결과를 분리한다. 조회 취소 신호는 두 번째 인자의 `{signal}`로 전달한다.

| 작업 | 주요 입력 | 기존 HTTP |
| --- | --- | --- |
| `search` | `q`, `type`, `base`, `username`, `cursor`, `sort` 등 | `GET/HEAD /api/civitai/search` |
| `resolve` | `identity`, 선택적 `scope:'civitai'` | `POST /api/civitai/resolve` |
| `getVersion` | `versionId`, `cached:true`, 선택적 scope | `GET/HEAD /api/civitai/versions/:id` |
| `planDownload` | `versionId`, `fileId`, 선택적 `sourceId` | `POST /api/civitai/download/plan` |
| `startDownload` | 위 입력 및 선택적 `expectedDestination` | `POST /api/civitai/download` → 202 |
| `listJobs` | `{}` | `GET/HEAD /api/civitai/jobs` |
| `getJob` | `jobId` | `GET/HEAD /api/civitai/jobs/:id` |
| `cancelJob` | `jobId` | `POST /api/civitai/jobs/:id/cancel` |
| `retryJob` | `jobId` | `POST /api/civitai/jobs/:id/retry` → 202 |

Search는 저장된 콘텐츠 등급을 항상 적용한다. Assets/Model Hub의 정확한 내부 조회에 쓰는 unscoped resolve/version 동작은 유지한다. 콘텐츠 등급 변경 중 받은 응답은 화면으로 반환하지 않되 공급자 원본 메타데이터 캐시는 유지한다. 오프라인 상세도 현재 보유 사본과 미리보기 설정을 다시 반영한다.

## 확인한 문제와 변경

### 반복 조회

기존 `cacheResult → storeVersion → withOwnedFiles`는 버전마다 전체 로컬 모델을 읽고 파일마다 모델 배열을 다시 돌았다. 실제 서비스 fixture의 **20개 모델 × 3개 버전 × 로컬 582개**에서 전체 목록 조회는 **60회 → 1회**가 됐다. 색인은 요청 안에서만 공유하며 다음 요청에는 파일 이동·삭제·hash pending 변화가 반영된다. 다운로드 계획·전송에서는 사용하지 않는 보유 정보 조회를 생략한다.

이는 조회 횟수 검증이며 실제 네트워크 지연이나 전체 검색 시간이 60배 빨라졌다는 의미는 아니다. 검증되지 않은 해시나 누락 파일을 보유로 인정하지 않고 중복 사본 경로를 유지한다.

### 검색·설정 복구

새 검색이 실패하면 이전 결과·cursor와 새 검색 조건이 섞이던 문제를 수정했다. 결과·성공한 검색 조건·다음 페이지 cursor가 함께 바뀐다. 미제출 입력은 초안으로 유지한다.

다운로드 폴더/설정 초기 조회 실패를 검색 오류와 분리하고 화면 안에 재시도를 제공한다. 검색 성공이 이 오류를 지우지 않는다. 설정을 복구하기 전에는 다운로드만 제한하며 검색·상세 조회는 가능하다. 복구 후 선택 버전·초안·스크롤을 유지하고 사라진 폴더 선택은 자동 위치로 되돌린다.

### 종료·작업 상태·오류

진행 중 상세 조회 뒤 서비스가 먼저 종료되어 닫힌 DB에 쓰던 문제를 해결했다. HTTP 및 직접 호출의 진행 작업을 취소·대기한 뒤 DB를 닫고 반복 close는 같은 Promise를 반환한다. 취소는 499, 종료 후 신규 호출은 503으로 처리한다.

작업 반환값과 활동 콜백은 실제 실행 객체와 분리했다. 반환 receipt에 `committed:true`를 쓰거나 입력을 바꿔 거짓 완료나 다른 파일 실행을 유발할 수 없다. 최초 running 저장과 최종 저장 실패에서도 실행 등록이 해제되어 명시적 재시도가 가능하다.

공급자 JSON/HTML 및 모델 파일 본문 수신 중 네트워크 오류는 알려진 오류 코드와 안전한 안내로 변환한다. 임의 원문 URL·가짜 토큰이 오류/작업 기록에 남지 않도록 검증했다. 취소, 크기 제한, HTTP 상태, Retry-After와 SHA256 실패를 구분한다. 리디렉션 본문 정리 오류가 다운로드 결과를 덮지 않는다.

기존 파일 소속·SHA256 검증, 경로/폴더 교체 검사, 원자적 파일 공개와 재시작 복구는 유지한다.

## 검증

- 전체 회귀 검사: **3,313개 중 3,311개 통과, 실패 0개, 조건부 건너뜀 2개**. 로그: `.development/legacy/tmp/civitai-catalog-all-tests.log`.
- 전체 검사 이후 보완한 리디렉션 본문 정리 오류까지 다운로드 네트워크 검사 **5개 통과**. 로그: `.development/legacy/tmp/civitai-download-network-final.log`.
- 신규 공통 작업 11개는 HTTP/직접 호출 일치, 취소·반복 close·닫힌 DB 접근 방지, 입력/receipt/활동 이벤트 분리, SQLite 저장 실패 후 재시도를 확인한다.
- 관련 UI 검사 47개, 보유 증거/조회 비용 검사 13개도 통과했다. 신규 회귀는 실제 임시 SQLite·작은 다운로드 본문·현재 보유 증거를 사용한다.
- 실행 서버에 적용한 뒤 `model:2954443` 실제 검색에서 Qwen Image 2.1의 버전·8개 파일·보유 텍스트 인코더/VAE/디퓨전 파일 표시를 확인했다. 보유 여부 재조회와 다운로드 위치 검토를 확인하고 전송 전에 취소했다. 브라우저 오류 0개.
- 재시작 전후 Civitai 설정 3개·기존 작업 3개·모델 연결 587개의 전체 기록 digest가 같았다. 저장 기록은 기존 0개를 유지했다. 조회한 공급자 버전 캐시의 추가/갱신은 정상적으로 발생했다.
- AWIW와 소유 ComfyUI를 다시 실행했고 MyComfyUI의 기존 설정으로 running을 확인했다. 생성 대기열은 비어 있다. 실제 모델 전송은 작은 fixture로 확인했으며 운영 모델을 테스트 목적으로 추가 다운로드하지 않았다.

실제 확인 화면: `.development/legacy/tmp/civitai-catalog-verified.png`(Git 제외). 공개 게시·공급자 쓰기·콘텐츠 등급/사용자 다운로드 설정 변경은 수행하지 않았다.

## 다음 단계

Civitai Curate의 목록·필터·저장/복원·실패 흐름과 공통 API 작업 경계를 확인한다. 이후 Studio·Updates·자동 동기화를 순서대로 평가한다.
