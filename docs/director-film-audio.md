# Film 오디오 cue·믹싱·관찰 계약

B 보완의 구현 계약이다. C 이후 개발이나 오디오 포함 작품의 실제 완결 시험을 시작하지 않는다. 오디오 제작·편집·검수는 필수 범위이며, 현재 최종 완료 기준은 사용자 검토 대기다. `audioAcceptancePolicy: pending-owner-review`는 cue 삭제/원본 음소거 뒤에도 명시적 오디오 편집에 남는다. 기존 audio/AV 필수조건과 native 소비 검증 차단도 유지한다.

## 제작 결과를 귀속하는 방법

기존 Video/Voice/Music 소유자로 만든 결과를 자산에 저장한 뒤 Film의 `edit_save.audioMix`로 귀속한다. 음악 Repaint 원곡이나 Voice 원본 테이크를 덮어쓰지 않는다. `audio_source_get`으로 현재 revision·오디오 길이·sample rate·channels·시작 시각을 확인한다. 임의 경로·URL은 받지 않는다.

- `schemaVersion:1`, 최대64개 `cues`, `original:{muted,gainDb}`.
- 각 cue의 안정적인 `cueId`, `role:dialogue|music|sfx|ambience`, `source`, `sourceRevision`, `sourceIn/sourceOut`, `timelineStart`, `gainDb`, `fadeIn/fadeOut`.
- 일반 등록 음원은 `source:{kind:asset,assetId}`, 등록 영상의 오디오만 쓰려면 `kind:video-audio`. 전용 영상 소유자로만 접근하며 음원 접근 오류를 영상으로 우회하지 않는다. 오디오 stream 없는 영상은 거절한다.
- `provenance.kind:registered-audio|voice-take|music-generation|music-repaint|video-native-audio`와 선택적인 `operationId/workId/takeId/parentAssetId`. 이 제작 출처는 클라이언트의 귀속 선언이며, 소유자가 검증한 실제 bytes/revision 영수증과 구분한다.
- 대사 cue는 저장된 `shotId`, `dialogueIndex`, `castId`, `utteranceId`에 귀속한다. 필수조건은 `requirementIds`로 연결한다. 과거 대사에 ID가 없으면 서버가 원래 shot/index/대사에 대한 결정적인 ID를 만든다.

## 렌더와 변경 추적

공용 FFmpeg 소유자가 여러 cue의 trim·배치·gain/fade·중첩 믹싱과 원본 오디오 mute/gain을 처리한다. cue 전체가 명시된 Film 길이 안에 있어야 하며 끝부분을 조용히 잘라 맞추지 않는다. 자동 ducking/normalize·음악적 끝맺음 생성은 하지 않는다. 음량이 겹쳐 clipping 위험이 생길 수 있어 별도 측정·검수가 필요하다.

원본 cue의 시각은 **decoded audio 첫 sample 기준**이다. 영상 presentation 시작 PTS와 다를 수 있다. 실제 원본 sample rate, source sample 구간, 48kHz 출력 sample 배치와 시작 PTS를 `audioTimeMap`에 기록한다. 영상의 원래 소리는 기존 placement의 영상 trim과 함께 유지된다. 별도 native cue를 더할 때는 `original.muted` 등을 명시해 중복 여부를 결정한다.

오디오 설정·cue와 revision은 immutable render snapshot·assembly key·결과 영수증·저장 자산에 포함된다. 편집·컴파일·실행 전후 원본을 다시 확인한다. cue 변경은 영향 구간·경계·전체 렌더 재검수에 반영한다. 실제 결함을 고치는 후속 실행에는 기존 repair 비교 계약을 적용하되, 무관한 일반 편집까지 막지 않는다. 기존 오디오 필드 없는 편집/렌더·자산 형식과 이력은 다시 쓰지 않는다.

## 읽기 관찰과 완료의 구분

`audio_measure`는 exact revision과 최대120초 범위에 기존 FFmpeg `ebur128/astats/silencedetect`를 실행한다. 실제 decoded samples·LUFS·peak/RMS·true peak·threshold 무음을 반환한다. 최대2MiB 진단/30초 경과 시간 제한이며, 이 시간은 `setTimeout`으로 센 경과 시간이지 소비한 CPU 시간이 아니다. null 출력으로 원본을 변경하지 않는다. clipping은 sample/true peak 위험 신호이며 실제 clipping sample 개수나 소리 왜곡의 증명이 아니다. `Peak count`를 clipping count로 쓰지 않는다. 무음은 의도적인 쉼일 수 있고 짧은 구간의 LUFS는 불안정하다.

현재 [Voice ASR 시간 정보](voice-transcription-timing.md)는 전체 입력 길이뿐이며 발화·단어 시각을 만들지 않는다. 측정과 전사만으로 연기·음악·AV 항목을 통과시키지 않는다.

`review_save.audioObservations`는 direct-native-consumption / signal-measurement / asr / forced-alignment / audio-model-observation / av-model-observation을 구분하고 exact source revision·range·cue IDs·observer version/model revision·coverage·시간 오차·오류·불확실성을 기록한다. 클라이언트가 적은 관찰과 소유자의 측정 영수증, 외부 AI의 직접 소비를 서로 동일시하지 않는다. 이 형식이나 믹싱 성공은 capability를 verified로 바꾸지 않으며, 최종 오디오 완료 기준의 차단을 해제하지 않는다.

### 서버 측정값을 검수 기록에서 인용하기

`audio_measure`가 성공하면 별도의 `measurementReceipt`를 발급하고 실제 결과를 Film DB에 보존한다. 발급은 source owner의 exact revision·범위 검증 이후에만 수행하며, 작품 편집 revision이나 기존 관찰 기록은 바꾸지 않는다. 기존 `observationId`나 클라이언트가 계산한 hash만으로는 서버 발급을 증명할 수 없다.

`signal-measurement` 관찰의 선택적 `measurementReference`에 반환된 `receiptId`, `resultDigest`, `source`, `sourceRevision`, `range`를 그대로 넣고, `quotedValues:[{path,value}]`로 실제 필드를 인용한다. 예를 들어 `loudness.integratedLufs`, `coverage.decodedSamples`, `clipping.possible`의 반환값을 사용할 수 있다. 서버는 같은 Film·환경의 원래 발급 기록, 저장 결과 digest, source kind/asset ID/revision, 측정 범위와 모든 인용값을 대조한다. 같은 ID에 다른 값·범위·소스·관찰 도구·coverage를 붙이거나 임의 ID를 보내면 거절한다.

확인된 인용은 해당 항목의 별도 `serverMeasurement`에 `server-verified-technical-measurement-only`로 남는다. 클라이언트의 `findings` 전체가 검증됐다는 뜻이 아니며, `establishesNativeConsumption:false`, `creativeJudgmentVerified:false`, `pending-owner-review`가 유지된다. 영수증 없는 과거·새 관찰은 클라이언트 선언으로 남고, 과거 기록을 소급해서 승격하지 않는다.

영상 owner revision과 해당 파일의 audio owner revision은 다를 수 있다. 같은 자산 ID의 현재 오디오 stream 또는 명시한 retained cue의 정확한 소스·trim을 확인해 연결하며, 두 revision을 같은 값으로 바꾸지 않는다. 오디오의 decoded 첫 sample 시계도 영상 presentation 시계와 구분한다. 기술 측정 연결만으로 영상 구간·AV 동기·직접 청취 coverage를 확보했다고 기록하지 않는다.

### cue 길이의 사전 검사와 남은 컨테이너 경계

편집 저장 시 실제 원본 sample rate와 48kHz 출력 grid로 trim·배치의 sample 수를 검사한다. 연속적인 초 단위로는 맞아도 반올림한 sample 합이 넘으면 저장 전에 거절한다. 렌더 요청의 FPS가 정해지면 clip별 frame 반올림으로 얻은 출력 길이를 사용해 FFmpeg 실행 전에 다시 검사한다. 편집 저장 시점에는 아직 고르지 않은 렌더 FPS의 결과를 확정할 수 없다.

현재 MP4 mux/concat 경로에서는 예상 frame 길이와 최종 container duration이 1 sample 달라지는 사례가 남는다. 단순히 총 길이를 container tick으로 반올림하는 공식도 모든 경우에 맞지 않았다. 이 경계는 렌더 후 실제 probe에서도 계속 엄격하게 거절한다. 길이를 자동으로 줄이거나 허용 오차를 넓히지 않으며, 완전히 사전 확정하려면 packet PTS·concat time base와 출력 sample 길이를 함께 다루는 별도 렌더 계약 검토가 필요하다.

## ChatGPT 자동 오디오 입력의 확인 범위

2026-10-22 공식 문서 재확인에서는 Film exact 오디오를 기존 ChatGPT 플러그인의 호스트 모델 입력으로 자동 첨부하는 지원 계약을 확보하지 못했다. 현재 native MCP audio는 `NOT-VERIFIED`이며, 공개 계약을 찾지 못했다는 이유만으로 `UNSUPPORTED`로 바꾸지 않는다. 새 지원 근거나 다른 전달 방식 없이 같은 native 시험을 반복하지 않는다.

과거 수동 WAV 첨부에서 영어 말소리와 비언어 대조를 구분한 제한된 성공은 자동 MCP 전달 성공과 별개다. 사용자 수동 첨부나 직접 청취를 Film 필수 검수로 추가하지 않는다. [공식 Plugin reference](https://developers.openai.com/plugins/reference)의 upload/select/download·fileId는 파일 운송 계약이며, `openai/fileParams`는 모델에서 도구로 파일을 보내는 입력이다. `sendFollowUpMessage`의 문서화된 인자는 prompt이며, widget state의 미디어 ID는 imageIds다. 이들을 오디오 입력 계약으로 일반화하지 않는다.

[별도 Audio API](https://developers.openai.com/api/docs/guides/audio-chat-completions)의 `input_audio`는 다른 유료 관찰자 경로다. 사용하려면 별도 자격 증명·외부 전송·종량과금 승인이 필요하며, 관찰자 결과를 받은 채팅 AI 자신이 직접 들었다고 기록하지 않는다. 한국어·효과음·음악·감정·AV/입동기는 각각 실제 blind 근거가 필요하다. 운송 성공과 내용 판별 성공을 나눠 기록한다.
