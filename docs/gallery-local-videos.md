# 갤러리 로컬 동영상 지원

작업일: 2026-09-23.

## 원인과 수정

기존 스캔 대상이 PNG·JPG·WebP로 제한돼 있었다. 폴더 트리도 인덱싱된 파일을 기준으로 만들기 때문에, 영상만 들어 있는 하위 폴더는 트리에 나타나지 않았다.

스캔·변경 감시·검색·즐겨찾기·컬렉션·상세정보에 동영상을 포함했다. 등록 가능한 영상 형식은 MP4, WebM, MOV, M4V, MKV, AVI다. 기존 데이터베이스의 파일 목록과 캐시 구조를 함께 사용하고 이미지 기록을 초기화하지 않는다.

## 화면에서 사용하는 방법

- Media 필터에서 전체·이미지·동영상을 선택한다. Format에서 세부 확장자를 고를 수 있다.
- 카드에는 캐시된 WebP 표지, 파일 형식, 재생 시간, 생성 메타데이터·워크플로 유무를 표시한다.
- 마우스를 올리거나 키보드로 카드를 포커스하면 음소거 미리보기를 재생한다. 벗어나면 멈추고 영상 소스를 해제한다. AWIW의 모션 줄이기 설정을 따른다.
- 상세정보와 전체 미리보기는 사용자가 재생을 누른 뒤 시작한다. 브라우저 재생 컨트롤로 일시 정지·탐색·음량을 조절한다.
- 상세정보와 전체 미리보기의 **영상 원본 저장**으로 파일명·확장자·내장 메타데이터를 유지한 원본을 받는다. 브라우저가 코덱을 재생하지 못해도 사용 가능한 원본 파일은 저장할 수 있다. 사라진 파일이나 검증되지 않은 경로에는 저장 버튼을 제공하지 않는다.
- 영상의 ComfyUI prompt/workflow 직접 태그와 VideoHelperSuite의 JSON comment를 읽는다. 생성 메타데이터가 없는 일반 영상은 정상적인 `메타데이터 없음`이며 실패로 처리하지 않는다.
- 모델 연결과 워크플로 열기는 실제 내장 정보가 있을 때 제공한다. 이미지 비교·이미지 정리본 저장·Civitai 이미지 초안에는 영상을 넣지 않는다.

## 처리와 캐시

FFmpeg와 FFprobe를 프로젝트 의존성에 포함했다. 사용자 PC의 특정 실행 파일 경로는 코드에 넣지 않는다. 묶음 도구를 우선 사용하고, 명시적 환경 설정이나 시스템 도구를 대체 수단으로 사용할 수 있다.

검증된 원본 핸들에서 1MiB씩 임시 파일로 복사해 분석하므로 큰 영상 전체를 메모리에 올리지 않는다. 영상 분석은 한 번에 하나씩 실행하고 임시 파일은 작업 후 제거한다. 원본을 바꾸지 않는다. 표지는 기존 갤러리와 동일하게 파일 변경 정보에 연결된 WebP로 저장하며 다음 실행에 재사용한다. 영상 재생은 로컬 파일을 byte range로 제공해 탐색할 수 있게 한다.

기본 자원 제한은 파일 32GiB, 프레임 1억 픽셀, 처리 단계당 120초다. 도구 누락·제한 초과와 실제 손상/디코딩 실패를 구분해 기록한다. 사용자가 다시 스캔하면 영상의 생략 작업도 재시도할 수 있다.

영상 컨테이너가 등록 대상이어도 내부 코덱을 브라우저가 지원하지 않을 수 있다. 이 경우 표지와 메타데이터는 보여주고 원본을 저장해 다른 플레이어에서 재생하도록 안내한다. 모든 코덱을 브라우저용으로 자동 변환하는 기능은 이번 범위에 포함하지 않았다. MP4와 WebM 모두 실제 파일로 분석·표지 생성을 검증했고, 사용자 MP4는 앱 브라우저에서 재생을 확인했다.

## 실제 데이터 확인

등록돼 있던 `D:\Output_Backup`에서 MP4 1,589개·WebM 49개, 합계 **1,638개**를 추가 발견했다. 인덱싱 결과는 기존 이미지 41,637개 유지, 변경 0개, 영상 추가 1,638개, 전체 **43,275개**다. 이 경로는 검증에 사용한 사용자 등록 경로이며 제품 기본값이 아니다.

브라우저에서 `Grok Video`, `LTX2.3_video_backup`, `wan_video_backup` 등의 하위 폴더가 트리에 표시되고 Videos 필터가 1,638개를 반환하는 것을 확인했다.

`025420-LTX23_meta_00001-audio.mp4`로 다음을 확인했다.

- 1408×2048, 약 15.04초, 약 23.2MiB, H.264와 오디오.
- 캐시 표지 로드, 카드 포커스 미리보기에서 실제 로컬 영상 재생.
- 상세정보 재생 완료 및 일시 정지, 정상적인 브라우저 재생 상태.
- ComfyUI 워크플로·API 그래프와 생성 모델 참조 확인.
- 원본 변경 없음. 나머지 영상은 백그라운드에서 메타데이터·표지 준비를 계속한다.

## 테스트

최종 전체 테스트: **760개 중 759개 통과, 실패 0개, 환경상 건너뜀 1개**. `node --test --test-concurrency=4 tests/*.test.mjs`로 확인했다. 기본 병렬 실행에서는 기존 통합 테스트의 임시 포트/시간 초과가 발생해 해당 테스트 단독과 제한된 병렬 실행으로 재확인했다.

포함한 검증: 영상 전용 하위 폴더, 이미지/영상 혼합 목록, 형식 필터, WebP 캐시, 재시작, 추가·삭제 감시, 원본 불변, 실제 MP4/WebM 디코딩, Comfy 태그, 종료 취소, 자원 제한, HTTP 부분 전송·HEAD·범위 오류, 재생 UI와 이미지 전용 동작의 분리.

마지막 문구 정리 후 갤러리 UI 테스트 62개도 모두 통과했다. 실행 기록은 `.development/legacy/test-data/gallery-video-full-tests.log`, `.development/legacy/test-data/gallery-video-library-tests.log`, `.development/legacy/test-data/gallery-video-ui-tests.log`에 있다.

도구 배포 참고: [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static), [ffprobe-installer](https://github.com/SavageCore/node-ffprobe-installer).

## 2026-10-03: 원본 저장과 상세 전환 점검

1. **목록 → 상세 확대 — 겹침 수정.** 기존 이미지 전용 숨김 선택자가 영상 포스터와 플레이어를 제외해 도착 위치에 큰 포스터가 먼저 보였다. 전환 컨트롤러가 영상 미디어 전체의 표시를 소유하도록 바꿨다. 비동기 메타데이터 갱신에도 숨김 상태를 넘겨주고, 완료·실패·취소·목록 복귀 시 복원한다. 이미지의 비동기 원본 디코딩으로 노드가 교체되는 경우도 복원한다.
2. **상세·전체 미리보기 → 원본 저장 — 정상.** 기존 검증된 `/api/gallery/images/:id/file` URL과 HTML `download`를 사용한다. 표지 파일이나 변환본을 저장하지 않는다. 파일 URL과 파일명이 있는 사용 가능한 영상에만 표시하고 영어·한국어 문구를 제공한다.
3. **영상 재생·이미지 상세·목록 복귀 — 회귀 확인.** 운영 브라우저에서 1920×1080 확대 전후 화면, 전체 미리보기 재생 완료와 닫기, 기존 이미지 확대·원본 디코딩·목록 복귀를 확인했다. 키보드 포커스 복원, 모션 줄이기, 실패·취소, 비동기 갱신과 영상 플레이어·재생 위치 보존은 DOM 회귀 테스트로 확인했다.

실제 `AWIW_Video_00002_.mp4` 원본 저장은 **64,243바이트**, 다운로드 전후 SHA256 `1bb0650f4a5489a55ebf5914f1c69bf828ce8c3b97a4d80af192f2f0f78d203e`가 일치했다. 전체 미리보기의 영상은 1.5625초 끝까지 재생됐고 오류가 없었다. 현재 브라우저의 오류·경고 로그도 비어 있었다. 프런트엔드 변경으로 서버·ComfyUI 재시작은 필요하지 않았다. 운영 자산 파일·초안·메타데이터는 수정하지 않았다.

관련 테스트 **162/162 통과**:

```powershell
node --test tests/asset-detail-motion-dom.test.mjs tests/asset-detail-motion.test.mjs tests/asset-detail-render.test.mjs tests/asset-video.test.mjs tests/asset-dom.test.mjs tests/motion.test.mjs tests/gallery-detail-cache.test.mjs tests/gallery-comparison.test.mjs tests/gallery-preview.test.mjs tests/gallery-ui.test.mjs tests/gallery-video-library.test.mjs
```

이번 실행의 확인 자료:

- [수정 전: 영상 포스터 두 겹](../.development/legacy/tmp/video-assets-audit/04-before-opening.png)
- [수정 후: 움직이는 포스터 한 장](../.development/legacy/tmp/video-assets-audit/05-after-opening.png)
- [1080p 상세 화면의 원본 저장](../.development/legacy/tmp/video-assets-audit/07-detail-1080.png)
- [전체 미리보기](../.development/legacy/tmp/video-assets-audit/06-full-preview.png)
- [원본 파일 비교 결과](../.development/legacy/tmp/video-assets-audit/download-verification.json)

모든 영상 코덱을 브라우저에서 재생하는 기능을 추가한 것은 아니다. 이번 브라우저 재생 검증은 기존 테스트 MP4를 이용했고, 접근성은 DOM·키보드·포커스 검증이며 별도 스크린리더 검증은 하지 않았다.
