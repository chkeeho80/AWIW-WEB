# 프런트엔드 구조와 변경 경계

현재 화면은 `src/app.js`에서 연결합니다. 화면의 라우트·저장 형식·API를 유지한 채 내부 책임을 분리하며, 파일 크기를 줄이기 위해 비동기 저장이나 재생 순서를 함께 바꾸지 않습니다.

## 실험실 화면의 로딩

필름·뮤직비디오·라디오 UI는 해당 화면 진입 또는 기존 자산 전달을 요청할 때 처음 가져옵니다. 개발 보류 상태와 저장 작업·수동 편집은 유지합니다. 일반 자산·컴포저 화면을 열 때 이 세 모듈을 미리 생성하거나 전용 CSS를 내려받지 않습니다.

- [앱 연결](../src/app.js): 기존 라우트와 Gallery/Music의 자산·작업 전달을 유지합니다.
- [지연 로더](../src/lazy-workspace.js): 가져온 모듈과 UI를 재사용하고, 로딩 중 다른 화면으로 이동하면 뒤늦은 표시·이동을 막습니다. 실패하면 현재 언어의 안내와 재시도를 제공합니다.
- [스타일 위치](../index.html): `data-workspace-style` 표시는 원래 CSS 위치를 보존합니다. 스타일을 처음 활성화할 때 그 위치에 넣으므로 화면을 여는 순서가 CSS 우선순위를 바꾸지 않습니다.

실험실 전용 스타일은 한 번 읽은 뒤 문서 안에 남습니다. 공통 화면에서 쓰는 스타일을 전용 스타일로 분류해 제거하거나, 전용 스타일을 무조건 파일 끝에 추가하지 않습니다.

## 영상 컴포저

| 책임 | 파일 | 유지해야 할 계약 |
| --- | --- | --- |
| 화면과 실행 생명주기 | [composer-video.js](../src/composer-video.js) | 저장 요청 순서·revision 충돌·epoch·재생 취소·API 소유 환경 |
| 저장할 데이터·변경 비교·복구 병합 | [composer-video-project-state.js](../src/composer-video-project-state.js) | 편집 내용 보존, 미디어 revision 고정, 화면 URL·경로 제외 |
| 기본 설정·복원·프레임·레시피 전환 | [composer-video-settings.js](../src/composer-video-settings.js) | 과거 저장 설정과 명시적으로 선택한 모델·디코더 유지 |
| 타임라인 표시와 동기 편집 | [composer-video-timeline.js](../src/composer-video-timeline.js) | 클립 선택·순서·trim과 명시적으로 전달한 상태·저장 콜백 |
| 화면 틀 | [composer-video-shell.js](../src/composer-video-shell.js) | 기존 DOM·버튼·dialog와 접근성 이름 유지 |
| 오디오 참조의 저장 데이터 | [composer-video-audio-record.js](../src/composer-video-audio-record.js) | 자산·업로드 참조, trim·fade·음량과 source revision |

[기존 오디오 모듈](../src/composer-video-audio.js)은 오디오 저장 함수의 기존 export를 계속 제공합니다. `restoreVideoDraft`와 `videoFrameCount`의 기존 영상 컴포저 export도 유지합니다. 새 데이터 모듈을 사용한다는 이유로 저장 파일·브라우저 키·API 경로를 바꾸지 않습니다.

저장 타이머·서버 갱신과 로컬 편집 병합·재생 요청의 취소는 중앙 생명주기에서 관리합니다. 타임라인 모듈에 별도 비동기 작업 소유권을 만들거나, 단순히 저장 작업을 열었다는 이유로 정규화된 설정을 자동 재저장하지 않습니다.

## 자산 CSS

[gallery.css](../src/gallery.css)는 재사용하는 자산 목록·상세·미디어·대화상자 구조를, [studio-gallery.css](../src/studio-gallery.css)는 Studio 테마와 이미지·영상·음악 페이지의 표현을 담당합니다. 두 파일 사이에도 공유 상세·도구 모음·패널 스타일이 있으므로, 두 파일을 이어 붙이거나 로딩 순서를 바꾸는 것을 기본 정리 방법으로 삼지 않습니다.

앞선 선언이 같은 조건의 뒤 선언에 완전히 덮이는지 확인한 뒤 제거합니다. 포맷을 바꿀 때도 선택자·조건·규칙 순서는 유지합니다. 변경 전후에는 밝은·어두운 테마와 넓은·좁은 화면에서 실제 계산된 스타일과 배치를 비교합니다. 정적인 비교에서 애니메이션을 멈추는 조치는 시험 화면 안에만 적용합니다.

## 자동 검사 범위

`npm run check:quality`는 기존 백엔드 검사에 새 프런트엔드 검사를 더합니다.

- 최소 린트: 지연 로더와 영상 분리 모듈 5개, 기존 백엔드 모듈 5개.
- 엄격한 타입 검사: 기존 백엔드 데이터 모듈 2개, 프런트엔드의 지연 로더·영상 저장 상태·오디오 저장 데이터 3개.
- 영상 설정·타임라인·화면 틀과 기존 화면 전체가 모두 엄격한 타입 검사를 받는 것은 아닙니다. 검사 대상은 [백엔드 설정](../jsconfig.quality.json), [프런트엔드 설정](../jsconfig.frontend-quality.json), [린트 설정](../eslint.config.mjs)에 명시합니다.

기존 UI·저장·재생 검사와 실제 브라우저 확인을 함께 사용합니다. 자동 검사가 창작물 품질을 보장하거나 생성 모델의 실제 실행을 대신하지는 않습니다. 실행 결과와 한계는 [검증 안내](verification.md), 과거 기록은 [문서 보관함](archive/README.md)을 참고하세요.
