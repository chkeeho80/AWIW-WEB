# AWIW 자체 API/MCP 완료 범위와 남은 작업

현재 연결·권한과 모델 준비 상태는 [로컬 API·MCP 안내](local-mcp.md)를 따른다. 2026-10-19 기준 서버는 0.23.0, 기본 조회 81개·21개 권한 전체 등록 155개이며, 아래 Composer·Assets 전용 도구의 유보 범위는 계속 유지한다.

2026-10-02. 이전 기록의 카테고리 "완료"는 UI/API 공통 작업 정리와 MCP 노출 범위를 혼용했다. 아래 목록은 **현재 코드에 등록된 도구**를 기준으로 한다. 주요 흐름의 연결과 모든 UI/API 기능의 MCP 제공은 별개다. 이번 단계가 끝나도 전체 앱의 MCP 제공 완료를 뜻하지 않는다.

## 고정 점검 기준

각 기능은 화면 동작, 공통 서비스/API, MCP 도구 등록, 실제 프로토콜 호출 검증을 구분한다. 새로운 도구는 입력·결과·변경 권한·실패 복구 범위를 문서화하고 검증한 뒤 완료로 표시한다. 기존 UI/API에만 있는 기능을 완료에 포함하지 않는다. 의도적으로 제한한 항목도 숨기지 않고 아래에 남긴다.

아래의 "연결됨"은 해당 행에 적힌 도구 범위만 뜻한다. 등록 근거는 `mcp/tools.mjs`와 각 도구 모듈이다. 작업 기록마다 전체 카테고리를 다시 완료 선언하지 않고 이 목록을 갱신한다.

| 영역 | UI/API 공통 작업 | 현재 AWIW MCP 범위 | 남은 API 기능 또는 제한 |
| --- | --- | --- | --- |
| Comfy 노드·워크플로·생성 | 기존 서비스/API 있음 | 노드 검색·스키마, 워크플로 검증·목록·개별 조회·저장, AWIW 소유 작업 제출·조회·출력·취소 연결됨 | 브라우저 캔버스 조작은 MCP 계약 밖. 전용 Composer 동작과 generic workflow 제출을 동일하게 취급하지 않음 |
| Comfy 환경·Setup | 공통 환경 owner, 저장 큐·연결 관측과 Setup 검사 | 목록·상세·명시적 연결 확인, 이름/로컬 포트 수정·등록 해제, 시스템 검사·기존 로컬 설치 검토/등록 연결됨 | 원격 주소·토큰 생성/편집 미제공. Python 존재 확인은 실행/의존성 검증이 아니며 Setup은 설치 프로그램이 아님 |
| Launcher | `comfy-runtime-http.mjs`, Runtime 서비스와 프리셋 작업 | 상태·세션 로그, 저장 프리셋 시작·소유 세션 중지·재시작 및 프리셋 상세·네 가지 설정 검증/저장·선택·기본값·삭제 연결됨 | 임의 경로·스크립트 가져오기·모델 경로 YAML·고급 인수 편집 미제공. 프리셋 검증은 실행·의존성·VRAM 적합성 보장이 아님 |
| Comfy 설치·Updates·Custom Nodes | 기존 공통 관리 owner와 MCP 계획/영수증 작업 | 기존 조회 6개에 새 확인·검토·적용·영수증 조회·취소 5개 추가. 원격 확인과 설치 변경 권한을 분리하고 Core/설치 노드 업데이트, 활성화·비활성화·삭제·복구·의존성, 공식 Registry 설치를 검토→적용으로 제공 | 임의 Git/로컬 소스 설치와 기존 legacy 관리 launch 미제공. 실행은 별도 Runtime 도구. 조회가 변경 권한을 부여하지 않음 |
| Comfy 고정 진단 | 기존 관리 owner의 고정 helper·프로세스·잠금·저장 큐 | Python·의존성·패키지·Torch/CUDA 진단의 기록 조회 3개와 별도 권한의 실행·취소 2개 연결 | 임의 코드·인수·경로는 미제공. 최근 관리 기록 100개 안에서 요청 ID 재사용을 보장하며, 진단이 환경/모델 실행 적합성을 보장하지 않음 |
| AWIW 노드 팩 | 공통 node-pack owner, 파일 검증·백업·환경/종료 보호 | 준비 상태, 누락 팩 설치, 환경·파일에 묶인 업데이트 검토·적용 4개 연결됨 | 동봉된 팩과 등록된 로컬 설치에 한정. 의존성 설치·임의 다운로드·Runtime 시작은 없음. 실패한 부분 설치/백업 복구는 앱의 로컬 상세에서 검사 |
| Model Hub | 기존 카탈로그·재고·다운로드 owner | 목록·상세·작업 조회, 파일 검토·다운로드 시작·취소 연결됨 | 파일 존재/검증 상태는 모델 실행·VRAM 적합성 보장이 아님 |
| Terminal·Console | 기존 Terminal owner, 공통 저장 큐·삭제 표시·복구와 별도 요약 경로 | 현재 Console의 세션·출력·명령 이력·저장 명령 조회 6개, 종료된 세션 제거·복구와 저장 명령 삭제 3개 연결됨 | 임의 셸 생성·명령·키 입력·프로세스 제어·명령 저장은 제외. 이전 관리 Console 작업 로그는 기존 관리 조회 도구에서 제공하며 그 세션/명령 저장소는 합치지 않음 |
| Civitai 검색·다운로드 | 기존 catalog/download owner | 검색·URL 해석·버전 파일·목적지·작업 조회, 검토·시작·취소 연결됨 | Assets 개별 모델/Gallery 정보 보강은 뒤로 미룬 범위 |
| Civitai Updates·폴더 동기화 | 기존 Updates·source-sync owner | 캐시 목록·상세·본문, 명시적 새로고침, 폴더 상태·실패 조회·자동 동기화 동의 연결됨 | pause/resume/retry는 별도 Task control 경유. 임의 경로 폴더 등록은 이 도구에 없음 |
| Curate·Collections | `civitai-curate-http.mjs`의 기존 서비스와 공통 query/resource owner | 저장 피드 편집·즐겨찾기·작성자·조회/캐시, 컬렉션 검색·등록·조회/캐시에 저장 전 조건 조회·MCP 백그라운드 시작/조회/취소·이미지 ID별 모델 링크 보강 추가 | 화면 선택은 계약 밖. 조건 그룹의 고정 한도, 임시 cursor와 작업 보존 기간이 적용됨. UI 작업을 새 제어 도구로 취소하지 않으며 임의 metadata/참조/URL/경로를 이미지 보강 입력으로 받지 않음 |
| Studio | `civitai-studio-http.mjs`의 기존 초안·리소스·전송 owner | 초안/text/image patch/cover/첨부/템플릿/리소스, 미공개 제출 검토·전송·복구·상태에 이미지 재정렬·제거, 독립 권한의 카테고리 새로고침, 버전에 묶인 초안 내보내기·새 로컬 초안 가져오기 추가 | 초안 교환은 UTF-8 1 MiB까지의 편집 필드와 등록된 Gallery ID에 한정. raw generation metadata·렌더링 HTML·미디어 파일·첨부파일을 묶는 백업·원격 제출 상태 복원은 미제공 |
| Tasks·Activity | Activity 및 각 Task owner | 목록·상세·로그, 현재 허용된 pause/resume/cancel/retry, 완료 숨기기·일괄 숨기기 연결됨 | 현재 화면의 주요 동작에서 추가 누락을 확인하지 못함. 각 owner의 availableActions가 실제 제어 범위 |
| Settings | 공통 Settings 서비스 | 연결/key/check, 다운로드 라우팅, 콘텐츠 등급, 컴포넌트 표시 설정 연결됨 | 테마·언어·reduced motion은 브라우저 로컬 설정으로 서버 API 범위 밖 |
| Composer·Assets 전용 흐름 | 최근 1차 구현 서비스/API 있음 | 전용 범위 점검은 유보 | 사용자가 기능 방향을 확인한 뒤 진행하기로 한 범위. 워크플로 도구가 있으므로 전용 기능까지 완료됐다고 간주하지 않음 |

## 남은 순서

1. 사용자와 유보한 Composer·Assets 기능 방향 확인 후 전용 API/MCP 범위 점검.

AWIW 노드 팩의 준비·설치/업데이트 검토·적용과 환경/Setup의 로컬 등록·부분 수정·연결 확인·저장/종료 경합, 현재 Console의 기록 조회·제거·복구, 고정 진단의 조회·실행·취소, Studio 편집·교환과 Curate의 남은 조회 작업은 정리했다. 원격 주소·토큰 변경과 Launcher의 임의 경로·스크립트·고급 인수, 임의 셸·Git/로컬 소스 설치는 별도 제한 범위이며 임의 명령 실행 도구로 대체하지 않는다.

이 순서는 누락을 새 기능처럼 제시하기 위한 목록이 아니라, 기존 UI/API와 MCP 제공의 차이를 드러내는 목록이다. 각 단계의 구현·검증 결과를 확인한 뒤 다음 항목으로 이동한다.

## 관련 기록

- [Comfy 공통 관리 작업](archive/2026-10/comfy-management-operations-optimization-2026-10-01.md)
- [기존 Comfy API·공식 MCP 조사](comfy-api-mcp-integration-audit-2026-10-01.md)
- [이번 설치·관리 조회 도구](local-mcp-comfy-management-2026-10-02.md)
- [새 업데이트 확인·설치 변경 검토와 적용](local-mcp-comfy-maintenance-2026-10-02.md)
- [Launcher 프리셋 상세·검증·편집·선택·삭제](local-mcp-launcher-presets-2026-10-02.md)
- [환경·Setup 공통 owner와 검사·등록·변경 도구](local-mcp-environments-setup-2026-10-02.md)
- [AWIW 노드 팩 공통 보호와 준비·설치·업데이트 도구](local-mcp-node-pack-2026-10-02.md)
- [현재 Console의 기록 조회·출력·명령 이력·제거·복구 도구](local-mcp-console-records-2026-10-02.md)
- [Comfy 고정 진단의 기록·실행·취소 도구](local-mcp-comfy-diagnostics-2026-10-02.md)
- [Studio 이미지 재정렬·제거·카테고리 새로고침·초안 가져오기와 내보내기](local-mcp-studio-editing-2026-10-02.md)
- [Curate 저장 전 조건 조회·백그라운드 작업·이미지 리소스 보강](local-mcp-curate-queries-2026-10-02.md)
- [Civitai Updates·폴더 동기화 도구](local-mcp-updates-source-sync-2026-10-02.md)

Comfy 자체 MCP를 AWIW에 연결한 목록이 아니다. AWIW 앱의 기존 서비스를 외부 클라이언트가 **AWIW 자체 MCP**로 호출하는 범위를 기록한다.
