# Voice 받아쓰기 시간 정보

현재 Qwen3-ASR 0.6B와 Whisper large-v3-turbo의 Voice 경로는 전체 문장과 입력 오디오의 `frames/sampleRate` 길이(초)를 반환한다. 파일 길이는 발화·단어 시작과 끝의 측정이 아니다. Whisper의 30초 처리 창도 발화 경계가 아니다.

새 STT 결과와 MCP 결과는 `timing.status: unavailable`, `scope: whole-input-duration-only`, `segmentTimestamps: false`, `wordTimestamps: false`, `accuracy: not-measured`를 명시한다. Qwen은 별도 forced aligner 미설정, Whisper는 timestamp 출력 미사용이 이유다. 텍스트 길이로 시각을 추정하지 않는다. 과거 기록은 다시 쓰지 않는다.

설치된 ASR의 파일·런타임 준비 상태와 실제 추론·정렬 정확도는 별개다. timestamp 출력이나 추가 정렬기를 사용하려면 별도 검증이 필요하다. 받아쓰기와 입력 길이만으로 연기·음악·시청각 동기를 검수 통과시키지 않는다.
