# 공유 JavaScript 모듈의 정적 검사

Node 24 이상에서 `npm ci` 후 `npm run check:quality`로 실행합니다. `npm run lint`와 `npm run typecheck`를 따로 실행할 수도 있습니다. CI도 같은 명령을 실행하고 결과를 검사 보고서에 보관합니다.

린트는 아래 지정된 파일에서 미정의 변수, 사용하지 않는 변수·매개변수·catch 오류, 도달할 수 없는 코드를 검사합니다. 스타일 변경이나 자동 수정은 하지 않습니다.

- `backend/atomic-file-replace.mjs`
- `backend/comfy-video-project-records.mjs`
- `backend/comfy-inspection-memory.mjs`
- `backend/comfy-video-director-verification.mjs`
- `backend/director-inspection-memory.mjs`
- `src/lazy-workspace.js`
- `src/composer-video-project-state.js`
- `src/composer-video-audio-record.js`
- `src/composer-video-settings.js`
- `src/composer-video-single.js`
- `src/composer-video-archive.js`
- `src/composer-video-shell.js`

타입 검사는 아래 두 설정으로 나눠 `strict`·`checkJs`를 적용합니다. JSDoc으로 실제 소비하는 입력과 반환 계약을 설명하며 JavaScript를 변환하거나 출력하지 않습니다.

- [백엔드 설정](../jsconfig.quality.json): `atomic-file-replace.mjs`와 `comfy-video-project-records.mjs` 두 파일. Node 선언도 검사하며 `skipLibCheck: false`를 유지합니다.
- [프런트엔드 설정](../jsconfig.frontend-quality.json): `lazy-workspace.js`, `composer-video-project-state.js`, `composer-video-audio-record.js` 세 파일. DOM·DOM.Iterable 선언을 사용하고 Node 자동 선언은 제외합니다. 이 설정의 `skipLibCheck: true`는 라이브러리 선언을 생략하며, 대상 JavaScript의 엄격한 검사는 유지합니다.

공유 메모리와 Director 재수출을 따라 앱 전체를 검사하거나, 영상 설정·미디어 도구·화면 틀까지 모두 타입 검사하는 설정은 아닙니다. 새 모듈의 역할과 변경 경계는 [프런트엔드 구조](frontend-structure.md)를 참고하세요.

주석은 기존 런타임 검증을 대신하지 않습니다. 해석하지 않는 메타데이터는 `unknown`으로 유지하고, 저장 형식·해시 입력·재시도·예외 동작은 바꾸지 않습니다. 전체 동작 검사는 [검증 안내](verification.md)의 JavaScript·Python·배포 시작 검사를 함께 봅니다. 정적 검사 통과가 실제 모델 품질이나 앱 전체의 타입 안전성을 보장하지는 않습니다.
