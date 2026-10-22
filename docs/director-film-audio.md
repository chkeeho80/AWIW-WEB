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

`audio_measure`는 exact revision과 최대120초 범위에 기존 FFmpeg `ebur128/astats/silencedetect`를 실행한다. 실제 decoded samples·LUFS·peak/RMS·true peak·threshold 무음을 반환한다. 최대2MiB 진단/30초 CPU 제한, null 출력으로 원본을 변경하지 않는다. clipping은 sample/true peak 위험 신호이며 실제 clipping sample 개수나 소리 왜곡의 증명이 아니다. `Peak count`를 clipping count로 쓰지 않는다. 무음은 의도적인 쉼일 수 있고 짧은 구간의 LUFS는 불안정하다.

현재 [Voice ASR 시간 정보](voice-transcription-timing.md)는 전체 입력 길이뿐이며 발화·단어 시각을 만들지 않는다. 측정과 전사만으로 연기·음악·AV 항목을 통과시키지 않는다.

`review_save.audioObservations`는 direct-native-consumption / signal-measurement / asr / forced-alignment / audio-model-observation / av-model-observation을 구분하고 exact source revision·range·cue IDs·observer version/model revision·coverage·시간 오차·오류·불확실성을 기록한다. 클라이언트가 적은 관찰과 소유자의 측정 영수증, 외부 AI의 직접 소비를 서로 동일시하지 않는다. 이 형식이나 믹싱 성공은 capability를 verified로 바꾸지 않으며, 최종 오디오 완료 기준의 차단을 해제하지 않는다.
