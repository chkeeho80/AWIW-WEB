# Civitai Hubs API 조사

확인일: 2026-09-24. 공식 개발자 문서와 공개 소스만 읽었다. 사용자 계정·API 키는 사용하지 않았으며 Hub 생성·수정·팔로우, 실제 인증 호출, 제품 코드는 변경하지 않았다.

## 결론

**Hubs 자체는 구현되어 있지만, 외부 서비스용으로 문서화된 REST v1 Hub API는 확인되지 않았다.** 내부 tRPC에는 필요한 기능과 토큰 권한 선언이 있다. 따라서 AWIW에서 연결할 기술적 가능성은 있으나, 공개 API와 같은 안정성을 약속하거나 현재 사용자 키로 이미 연동된다고 말할 단계는 아니다.

- 공식 [REST 리소스 목록](https://github.com/civitai/civitai-developer-docs/blob/f039dab35b0e0ccf534e3b70981037f5b8a5de97/site/reference/index.md)에 Hubs가 없다.
- 공개 앱 저장소의 `src/pages/api/v1` 경로에서도 Hub 라우트를 찾지 못했다.
- [REST images 입력 스키마](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/pages/api/v1/images/index.ts)에 `hubId`가 없다. `/api/v1/images?hubId=...`를 Hub 피드 지원으로 간주하면 안 된다.

## 현재 공개 안내

2026-08-27 공식 [Hubs 출시 안내](https://civitai.com/articles/34441)의 공개 설명은 다음과 같다. 해당 문서는 공식 `/api/v1/articles/34441` 응답 본문으로 확인했다.

- 작가·모델·특정 모델 버전을 소스로 모아 이미지 피드를 만든다. 안내 기준으로 이미지용 기능이다.
- 새 Hub는 기본 비공개이며, 공개하면 링크 공유와 다른 사용자의 팔로우·복사가 가능하다.
- 직접 만든 Hub는 20개, 팔로우는 50개, Hub당 소스는 50개까지다.
- 컬렉션은 아직 소스로 지원하지 않는다. 계획에 있지만 바로 추가되는 기능으로 안내하지 않는다.
- 시험 운영 중인 기능이며, 반응에 따라 변경하거나 제거할 수 있다고 설명한다.

이것은 사이트의 제품 기능에 대한 근거다. 외부 앱에 동일한 공개 API 계약이 제공된다는 뜻은 아니다. 아래의 태그·제외 규칙·초기 구성 템플릿 등은 이 출시 안내의 약속으로 확대하지 않고, 조사 시점의 공개 소스에서 확인한 항목으로 구분한다.

## 공식 소스에서 확인한 내부 기능

[userHub 라우터](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/routers/user-hub.router.ts)는 `/api/trpc/userHub.<procedure>`에 연결된다.

| 기능 | 프로시저 | 소스에 선언된 권한 |
| --- | --- | --- |
| 공유 Hub 읽기 | `getById({key})` | 공개 Hub는 비로그인 읽기 가능, 토큰 사용 시 `UserRead` |
| 내 Hub·팔로우 목록 | `getAll`, `getFollowed` | 인증 + `UserRead` |
| 소스 찾기·후보·포함 상태 | `sourceScope`, `sourceCandidates`, `resolveSource`, `sourceState` | 인증 + `UserRead` |
| 생성·수정·삭제·소스 추가/삭제·정렬 | `upsert`, `delete`, `addSource`, `removeSource`, `setOrder` | 인증 + `UserWrite` |
| 팔로우·해제 | `follow({key})`, `unfollow({key})` | 인증 + `UserWrite` |
| Hub 이미지 피드 | `image.getInfinite({hubId,...})` | 공개 읽기 경로, 토큰 사용 시 `MediaRead` |

공개 링크의 `key`는 숫자 ID와 다르다. `getById`로 얻은 Hub의 숫자 ID를 피드 조회에 사용한다. 임의 ID 탐색이나 비공개 Hub 접근은 검증하지 않았다. 피드 정의는 [이미지 스키마](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/schema/image.schema.ts)와 [이미지 라우터](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/routers/image.router.ts)에 있다.

## 인증과 안정성의 경계

- 모든 Hub 프로시저에 `userHubs` feature flag가 적용된다. 공개 소스에 함수가 있다는 사실만으로 특정 배포·계정에서 사용할 수 있음을 보장하지 않는다. [tRPC 공통 처리](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/trpc.ts)
- 내부 tRPC는 허용 Origin을 검사한다. 정상 Bearer 인증 요청은 해당 검사의 예외로 처리된다. 익명 외부 호출은 공개 Hub라도 거절될 수 있다. Origin을 가장하는 우회는 제안하지 않는다. [요청 컨텍스트](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/createContext.ts)
- Hub 라우터에는 API 키/OAuth를 일괄 거절하는 `blockApiKeys`가 없다. 필요한 범위가 있는 토큰을 받도록 작성되어 있으나 실제 인증 연동 성공은 미검증이다.
- 공식 문서는 외부 앱에 개인 API 키보다 OAuth를 권장한다. `UserRead=1`, `UserWrite=2`, `MediaRead=32`다. 전용 Hub 범위가 아니라 프로필·설정과 공유하는 범위이므로 연결 UI에서 실제 수행할 작업을 명확히 설명해야 한다. [인증 문서](https://github.com/civitai/civitai-developer-docs/blob/f039dab35b0e0ccf534e3b70981037f5b8a5de97/site/guide/authentication.md), [범위 문서](https://github.com/civitai/civitai-developer-docs/blob/f039dab35b0e0ccf534e3b70981037f5b8a5de97/site/oauth/scopes.md)
- 내부 tRPC는 REST v1과 별도이며 Hub 전용 버전 계약은 확인되지 않았다. 경로·입력·직렬화·feature flag 변경에 대한 대응이 필요하다.

## 현재 Hub의 조합 방식

[스키마](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/schema/user-hub.schema.ts)와 [서비스](https://github.com/civitai/civitai/blob/1abd6539a21c4e3b2825f5f5690bee5221d3b817/src/server/services/user-hub.service.ts) 기준:

- 작가, 모델, 특정 모델 버전, 이미지 태그를 소스로 모은다.
- 일반 소스와 태그 그룹은 OR로 합치고, 같은 태그 그룹 내부는 AND로 묶는다. 제외 소스는 별도로 적용한다.
- 소스 활성/비활성, 표시명, 공개/비공개, 정렬·기간·미디어 종류·기본 모델 등의 필터를 저장한다.
- 내 모델, 팔로우 작가, 북마크에서 초기 구성을 만들 수 있다. 초기 구성은 해당 시점의 복사이며 이후 추가된 모델을 자동으로 포함한다는 뜻은 아니다.
- 내 Hub 20개, 팔로우 50개, Hub당 소스 50개와 제외 소스 20개 제한이 있다.
- `HUB_COLLECTION_SOURCES_ENABLED=false`: 컬렉션 소스는 아직 사용할 수 없다. enum과 처리 코드에 존재한다는 이유로 지원한다고 표시하면 안 된다.

## AWIW Curate에 적용할 가치

현재 `backend/civitai-curate.mjs`의 `compileCurateStreams()`는 작가 × 모델/버전 × 기본 모델을 조합한다. 즉 작가와 모델을 함께 선택하면 해당 작가가 그 모델로 만든 이미지로 좁힌다. Hub의 소스 합집합과 의미가 다르므로, **공식 Hub를 현재 로컬 피드로 그대로 변환하면 결과가 달라질 수 있다.**

1. Curate에서 **모아 볼 소스**와 **결과를 좁힐 필터**를 분리한다. 작가·모델을 각각 모으는 흐름과 둘을 교차하는 조건을 명시적으로 구분한다.
2. 현재 공개 REST 이미지 API로 가능한 작가·모델·버전 기반 로컬 피드는 유지할 수 있다. 이는 Civitai 계정 Hub 동기화와 별개다. [공개 이미지 API](https://github.com/civitai/civitai-developer-docs/blob/f039dab35b0e0ccf534e3b70981037f5b8a5de97/site/reference/images.md)
3. 직접 Hub 연결은 별도 어댑터로 격리한다. 먼저 Hub URL 또는 내 Hub 읽기와 피드 표시부터 검증하고, 로컬 사본과 원격 Hub를 구분한다. 생성·수정·팔로우는 원격 계정 변경이므로 사용자가 의도한 동작에서만 실행한다.
4. 공식 REST Hub 지원 또는 공식 연동 확인이 생기면 어댑터를 교체한다. 현재 단계에서 내부 tRPC를 제품 전체의 필수 의존성으로 두는 것은 피하는 편이 낫다.

이 문서는 구현 제안과 읽기 전용 조사 결과다. 운영 사이트에서 인증된 Hub 조회·쓰기와 실제 피드 동등성은 아직 검증하지 않았다.
