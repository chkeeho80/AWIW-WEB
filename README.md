# AWIW WEB

모델·이미지·프롬프트·ComfyUI·Civitai를 하나의 브라우저 UI에서 사용하는 독립적인 로컬 웹앱입니다. 파일·데이터베이스·API 키·외부 연결은 사용자 PC의 백엔드가 관리합니다. Desktop과 Anythingwhatiwant 폴더는 참고 자료이며 실행 의존성이 아닙니다.

앱은 **영어 기본, 한국어 추가 지원**입니다. 사용자를 위한 구현 설명과 확인 문서는 한글로 제공합니다.

## 실행

Node.js 24 이상이 필요합니다.

```powershell
npm ci
npm start
```

아티클 편집기 소스나 편집기 의존성을 변경한 경우 `npm run build:studio`로 로컬 브라우저 번들을 갱신합니다. 일반 실행은 저장소에 포함된 번들을 사용합니다.

[AWIW WEB 열기](http://127.0.0.1:4173). Windows에서는 `start.cmd`를 실행해도 됩니다. 종료는 Ctrl+C입니다.

서버는 localhost에서만 접속할 수 있습니다. `PORT`로 포트를, `AWIW_DATA_DIR`로 데이터 폴더를 바꿀 수 있습니다. 기본 데이터 폴더는 `.awiw-data`입니다. 등록한 자산 폴더는 백엔드가 실행되는 PC의 폴더입니다. 언어는 Settings → General에서 바꾸며 해당 브라우저에 저장됩니다.

전용 노드는 Comfy → Workspace의 **Install AWIW nodes / 전용 노드 설치**에서 선택한 ComfyUI에 설치할 수 있습니다. 노드가 없을 때 워크플로 만들기를 눌러도 설치 안내가 나옵니다. [번들 설치와 기존 파일 보호](docs/bundled-comfy-nodes-2026-09-25.md)

## 작업 공간

| 영역 | 주요 기능 |
| --- | --- |
| Models | 폴더 등록·스캔·감시, 분류·세로형 카드·목록, 메타데이터·해시, Civitai 동기화, 검토 후 파일 이동·이름 변경·격리·복원 |
| Assets · Images / Videos / Music / Prompts | 미디어별 자산 목록, 썸네일·재생·생성 정보, 검색·비교·메모·태그·즐겨찾기·컬렉션, 기록된 설정으로 컴포저에 전달 |
| Composer · Prompt | Natural/Tags 편집, 스타일과 창작 재료, 이미지 분석·리믹스, 자동 저장·복구·가져오기·내보내기 |
| Composer · Image | 클래식 생성 화면, 모델·프롬프트·해상도·샘플링·LoRA·저장 설정, 진행·중단·결과와 설정 재사용 |
| Composer · Video | Wan/LTX 생성, LoRA·LTX 오디오·메모리 설정, 클립 가져오기·타임라인 배치·트리밍·프로젝트 저장·내보내기 |
| Composer · Music | YuE2 생성, 작곡 재료·스타일·목소리 선택, 랜덤·AI 아이디어/가사 후보·다듬기, 길이 추천·재생·저장 |
| Composer · Radio Drama | 줄거리·로컬 AI 대본 제안, 배역별 목소리·연기 지시·대사·쉼 편집, 기존 오디오 배경음악, 한국어·영어 음성 생성과 결과 재사용 |
| Comfy | 환경 연결, 실제 노드 정보·워크플로, 대기열·기록·결과, 검토 후 실행 환경·노드 관리와 명령 실행 |
| Civitai Search | 이름·해시·AIR·ID·URL 검색, 버전·파일·미리보기·보유 정보, 검증된 다운로드 |
| Civitai Curate | 제작자·모델·버전·기본모델·프롬프트 조건 피드, 이미지 상세·관련 모델·캐시 |
| Civitai Studio | 로컬 이미지 게시물·글 초안, Gallery 연결·Markdown·첨부파일, 검토 후 미공개 원격 초안 제출 |
| Civitai Updates | 실제 변경 기록·공지·JustMaier 글, 앱 내부 본문 읽기·검색·필터·캐시 |
| Tasks | 진행·대기·일시정지·확인 필요한 작업, 최근 10분의 완료·취소, 지원되는 작업 제어와 목록에서 닫기 |
| Activity | 카테고리를 통합한 활동 기록, 기간·이름·상태 검색, 변경 위치·대상·실패 사유·실행 로그 |
| Settings | 언어·테마·효과·백엔드 API 키·다운로드 위치 |

## 저장·원본 처리

`.awiw-data`에는 로컬 데이터베이스·환경 설정·작업 기록·격리/복구 정보·캐시가 들어갑니다. 대용량 모델과 이미지 원본은 등록한 폴더에 둡니다. 스캔·메타데이터 읽기·즐겨찾기·메모는 원본을 바꾸지 않습니다. 파일 변경과 소프트웨어 설치는 별도로 내용을 검토하고 실행합니다.

저장된 자산 목록과 썸네일을 먼저 표시하고, 변경 확인·메타데이터·썸네일·Gallery 검색 준비는 진행 상태와 함께 백그라운드에서 처리합니다. Gallery 검색은 전체 메타데이터 JSON을 매번 읽는 대신 별도의 검색 색인을 사용합니다. 기존 데이터도 저장된 정보로 색인을 준비하며, 사용자가 일시정지한 폴더는 자동으로 재개하지 않습니다.

Civitai 키는 로컬 키 파일로 암호화해 백엔드에 저장하며 브라우저로 반환하지 않습니다. 전체 데이터 폴더를 읽을 수 있는 접근까지 막는 보호는 아닙니다. 백업할 때는 서버를 종료하고 데이터 폴더 전체를 함께 복사하세요.

동기화는 식별값을 조회하며 모델 원본을 업로드하지 않습니다. Studio는 사용자가 전송할 내용을 확인하고 직접 제출해야 업로드하며, 공개 게시가 아닌 미공개 초안을 만듭니다.

## 구현·검증 상태

- [Radio Drama: 대본·배역·배경음악과 실제 한국어 생성 검증](docs/composer-radio-2026-09-30.md)
- [Music: YuE2 생성·작곡 보조·음악 자산](docs/composer-music-2026-09-28.md)
- [Video: 생성·클립·타임라인과 출력](docs/composer-video-timeline-2026-09-27.md)
- [이미지·비디오·프롬프트 자산 분리](docs/assets-media-prompts-2026-09-28.md)
- [Composer Image: 실행 서비스 분리·클래식 생성·실제 검증](docs/composer-image-2026-09-27.md)
- [Tasks와 활동 기록 분리·저장·화면 검증](docs/tasks-activity-verification.md)
- [Studio 아티클 본문 직접 편집·자동 저장·검증](docs/studio-rich-editor-2026-09-24.md)
- [구현 범위·실제 확인 결과·남은 부분](docs/web-implementation.md)
- [2차 기능 비교·개선 기록](docs/second-pass-review.md)
- [자산 캐시·백그라운드 준비와 대량 검증](docs/background-assets.md)
- [Gallery 검색 데이터베이스 개선](docs/gallery-search-index.md)
- [여러 폴더 선택·일괄 등록 방법과 검증](docs/multi-folder-registration.md)
- [모델 폴더 자동 Civitai 동기화·진행 상태·검증](docs/automatic-civitai-sync.md)
- [SHA-256 우선 처리·유휴 시간 보조 해시·검증](docs/sha-first-background-hashes.md)
- [모델 분류 기본 접힘·목록 이어 보기·메타데이터 필터](docs/models-browsing.md)
- [모델 동영상 표지·호버 재생·상세 제어·검증](docs/model-video-previews.md)
- [동기화 종료 배너·실패 내역·호버 재생 개선](docs/model-sync-feedback.md)
- [유휴 시간에 모델 영상 표지 미리 준비·캐시 재사용](docs/idle-video-preparation.md)

`npm test`로 자동 검사를 실행합니다. 검사는 분리된 파일·데이터베이스·가상 API를 사용하며 사용자 Comfy 환경에 실제 설치하거나 콘텐츠를 외부로 게시하지 않습니다. 자동 검사 통과와 실제 GPU 생성·인증 업로드 성공은 구분합니다.

## 저장소와 로컬 데이터

이 저장소에는 AWIW-WEB의 소스·테스트·문서·번들 리소스를 보관합니다. `.awiw-data`, `.test-data`, `.tmp`, 설치한 의존성, 모델 가중치, 로컬 인증 파일과 실행 로그는 Git에서 제외됩니다. GitHub에서 소스를 내려받아도 기존 자산 목록·설정·작업 기록·생성 파일은 복원되지 않습니다. 해당 데이터는 별도로 백업하고, 외부 모델·ComfyUI 실행 환경은 앱에서 등록하거나 설치해야 합니다.
