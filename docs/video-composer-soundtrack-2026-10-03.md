# 영상 컴포저: 사운드트랙 하나 추가

## 사용 흐름

클립 조립 화면의 **사운드트랙**에서 뮤직·라디오 자산이나 외부 오디오를 선택한다. 타임라인에 시작할 위치, 트랙 음량, 영상 원본 음량을 정하고, 접힌 설정에서 오디오의 사용 구간과 페이드 인·아웃을 수정한다. 타임라인 아래에는 실제로 재생될 구간이 표시된다.

타임라인 재생은 클립의 구간과 순서에 맞춰 추가 음원을 함께 재생한다. 일시 정지·탐색·클립 전환도 동기화한다. 보관함의 개별 클립 미리보기는 원래 소리를 유지한다. 프로젝트를 바꾸거나 다른 화면으로 이동하면 추가 음원 재생을 정리한다.

전체 타임라인을 MP4, WebM 또는 AVI로 내보내면 사운드트랙을 포함한다. 최종 타임라인 업스케일에도 같은 설정이 적용된다. 개별 클립 내보내기·업스케일에는 타임라인의 사운드트랙을 적용하지 않는다. 움직이는 WebP는 소리를 포함할 수 없어, 사운드트랙이 있는 프로젝트에서는 다른 형식을 선택하도록 안내한다.

## 시간과 음량

- 오디오 시작·끝은 **원본 음원의 사용 구간**, 타임라인 시작은 **영상에 들어갈 위치**다.
- 0 dB는 원래 음량이며 음수일수록 작다. 추가 음원은 기본 −12 dB, 영상 원본은 기본 0 dB다.
- 페이드는 선택한 오디오 구간 안에 들어가야 한다. 영상이 더 짧아 실제 들리는 구간이 줄면, 두 페이드도 같은 비율로 줄여 그 구간 안에서 끝낸다.
- 음원이 먼저 끝나면 원래 영상 소리만 남는다. 음원이 더 길면 영상 끝에서 잘린다. 첫 버전에는 반복 재생을 넣지 않았다.

## 저장과 소스 소유권

프로젝트의 `audioTrack`은 기본 `null`이며 기존 프로젝트는 그대로 열린다. 하나의 자산 ID 또는 환경에 속한 업로드 ID, 시간·음량 설정, 서버에서 확인한 파일 정보와 revision을 저장한다. 저장과 내보내기는 기존 프로젝트의 revision 검사와 작업 잠금을 공유한다. 소스가 바뀌거나 사라졌으면 현재 파일을 다시 선택하도록 안내한다.

등록된 자산은 Gallery의 원본·루트·파일 식별자 검사를 거쳐 읽는다. 외부 파일은 앱 데이터의 `comfy/video-audio-sources`에 별도로 복사하며 환경별로 접근을 제한한다. 사용자가 준 파일명·경로·URL을 FFmpeg 입력 경로로 직접 사용하지 않는다. 업로드 후 실제 오디오를 읽지 못하면 방금 만든 복사본을 정리한다. 트랙 제거는 원본 자산이나 저장된 업로드 파일을 삭제하지 않는다.

지원 형식은 WAV, MP3, FLAC, OGG/OGA, OPUS, M4A, AAC다. 외부 업로드는 32 MiB, 등록 자산은 128 MiB, 음원 길이는 1시간까지다. 입력 형식 이름만 확인하지 않고 FFprobe로 실제 오디오 스트림을 확인한다.

## API와 코드 경계

등록된 Comfy 환경 ID는 기존 프로젝트의 작업 범위다. 음원 추가와 일반 내보내기에는 ComfyUI 실행이나 GPU 모델이 필요하지 않다.

```text
POST /api/comfy/environments/:env/video/audio/sources
  { name, dataUrl }
  -> { source: {kind: "upload", uploadId}, duration, filename,
       mimeType, revision, size, url }

POST /api/comfy/environments/:env/video/audio/probe
  { source: {kind: "asset", assetId} | {kind: "upload", uploadId},
    sourceRevision? }
  -> { duration, filename, mimeType, revision, url }

GET /api/comfy/environments/:env/video/project-audio-sources/
    :kind/:id/file?revision=:revision
  -> 오디오 파일, HEAD와 byte range 지원
```

기존 프로젝트 생성·저장 API에 다음 값을 함께 보낸다. `sourceInfo`에서 클라이언트가 보내는 값은 revision만 사용하고 재생 URL·길이는 서버가 확인한다.

```js
audioTrack: {
  source: { kind: 'asset', assetId: 'image_...' },
  sourceInfo: { revision: '64자리 lowercase SHA256' },
  trimStart: 0, trimEnd: null, offset: 0,
  volumeDb: -12, originalVolumeDb: 0,
  fadeIn: 0, fadeOut: 0
}
```

화면·미리보기는 `src/composer-video-audio.js`, 설정 계약은 `backend/comfy-video-audio-track.mjs`, 합성 계획은 `backend/comfy-video-audio-filter.mjs`, 외부 파일 소유권은 `backend/comfy-video-audio-sources.mjs`가 맡는다. 프로젝트 서비스가 저장·작업 상태를 소유하고 기존 미디어 서비스가 직렬화된 FFmpeg 처리를 수행한다. 추가 합성 단계에서는 영상 스트림을 복사해 불필요한 영상 재압축을 피한다.

## 검증

실제 FFmpeg로 만든 합성 영상·음원을 사용해 trim, 지연, 원본/추가 음원의 독립 음량, 페이드, 무음 클립, MP4·WebM·AVI, 업스케일 후 합성을 확인했다. 프로젝트 저장·재접속·기존 데이터·동시 수정, 변조된 소스 정보와 변경된 파일 거부도 자동 테스트로 확인했다.

- 관련 회귀 검사 239개가 모두 통과했다. 이후 WebP 거부 시 export 기록을 예약하지 않는 검사를 추가한 프로젝트 검사 65개와 마지막 화면 수정 검사 15개도 통과해, 이번 검증에서 다룬 서로 다른 테스트는 240개다.
- 실제 HTTP 서버에서 업로드·probe·range 재생·프로젝트 저장·다시 열기·파일 변경 거부·합성을 확인했다. 유효한 18 MiB 음원 업로드와 32 MiB 초과 요청 거부도 검증했다.
- 별도 데이터 디렉터리의 검증 서버에서 4초 클립 두 개, 10초 음원으로 타임라인 재생을 확인했다. 음원 2–9초 구간을 타임라인 1초부터 넣고 음량 −12/−18 dB, 페이드 0.5/1초를 설정했다. 브라우저에서 두 클립을 넘어 재생하고 영상 끝에서 멈췄으며, 같은 설정이 들어간 8초 MP4를 실제로 저장했다.
- 자산 선택, 외부 파일 선택, 새로고침 후 설정 복원을 확인했다. 1920×1080과 3840×2160에서 가로 화면 넘침이 없고 브라우저 오류 로그도 없었다.
- 운영 서버는 작업·Comfy 대기열이 비어 있는 상태에서 관리형 재시작으로 적용했다. 저장된 Comfy 실행 설정이 복원됐고, 새 화면 파일 200 응답과 오디오 API의 입력 검사 400 응답을 확인했다. 이번 작업에서 GPU 생성은 수행하지 않았다.

화면 증빙: [1080 화면](screenshots/video-soundtrack-2026-10-03/timeline-1080.png), [4K 화면](screenshots/video-soundtrack-2026-10-03/timeline-4k.png). 사용자 프로젝트와 분리된 합성 검증 자료를 사용했다.
