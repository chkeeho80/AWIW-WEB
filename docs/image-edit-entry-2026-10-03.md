# Image 생성·편집 독립 진입

2026-10-03. Image Composer 상단에 고정된 Create / Edit 탭을 추가했다. 생성 결과가 없어도 Edit에서 자산 또는 로컬 이미지를 불러와 기존 편집 기능을 사용할 수 있다.

## 사용 흐름

- **Edit → Choose from assets**: 등록된 이미지 자산을 검색하고 페이지를 이동하여 원본을 선택한다. 사용 가능한 PNG·JPEG·WebP·AVIF 이미지만 선택할 수 있다.
- **Edit → Browse files / 끌어놓기**: 컴퓨터의 이미지 하나를 가져온다. 파일당 최대 10 MiB이며 기존 서버가 실제 형식·이미지 크기를 검증하고 편집용 원본을 별도로 보관한다.
- 기존 생성 결과와 자산 상세 화면의 **Edit image**도 동일한 편집기로 연결된다.
- **Change image**는 원본 선택 화면으로 돌아간다. **Continue editing**으로 기존 작업을 다시 볼 수 있다. 다른 원본을 선택했을 때 선택 영역·수정 문장·결과 등이 있으면 교체 확인을 거친다.

Create / Edit 전환은 패널의 표시만 바꾼다. 생성 초안, 편집 캔버스, 선택 영역, 수정 문장, 영어 확인 상태, 결과 및 진행 중 작업을 다시 열거나 제출하지 않는다. 진행 중이거나 제출 여부가 불확실한 편집은 원본 교체를 차단한다. 새 원본을 명시적으로 열면 작업 유형은 Modify, 수정 문장과 선택 영역은 빈 상태로 시작한다.

편집 세션은 앱 내 탭 및 화면 이동 동안 메모리에서 유지된다. 브라우저 전체 새로고침 후 편집 세션 복원은 이번 변경에 포함하지 않는다. 생성 초안의 기존 브라우저 저장 방식은 유지한다.

## 코드 경계

`src/image-edit-source-picker.js`는 자산 조회·파일 읽기·선택만 담당한다. `src/composer-image.js`는 탭, 교체 확인, 환경 확인과 진입 경로를 연결한다. `src/image-editor.js`와 기존 source API가 편집용 원본 생성, 모델 준비 상태 및 편집 실행을 계속 담당한다. 별도 편집 엔진·모델·서버 API를 추가하지 않았다.

파일 읽기와 서버 불러오기에는 개별 revision과 abort 처리를 적용했다. 새 원본을 선택한 뒤 오래된 파일 읽기가 완료돼도 새 원본을 덮어쓰지 않는다. 원본 불러오기를 화면 이동으로 중단하면 돌아온 후 해당 요청을 재개하며, 이전 응답은 무시한다. 생성 요청은 자동 재제출하지 않는다.

## 검증

다음 관련 검사 **239개 통과**:

```powershell
node --test tests/composer-image-ui.test.mjs tests/image-editor-ui.test.mjs tests/image-edit-source-picker-ui.test.mjs tests/comfy-image-edit-service.test.mjs tests/gallery-ui.test.mjs
```

실행 중인 서버의 실제 앱을 별도 브라우저 탭에서 확인했다. 자산 검색 → 원본 가져오기, 브러시 선택 및 설명 입력 → 생성 버튼 활성화, Create / Edit 왕복 후 작업 유지, 로컬 PNG 가져오기, 원본 교체 취소 및 승인 후 초기화를 확인했다. 실제 GPU 편집 생성은 실행하지 않았으며 편집 품질·엔진 동작은 변경하지 않았다.

- [1080 편집 시작](screenshots/image-edit-entry-2026-10-03/01-edit-start-1080.png)
- [자산 검색](screenshots/image-edit-entry-2026-10-03/02-assets-picker-1080.png)
- [자산 편집](screenshots/image-edit-entry-2026-10-03/03-asset-edit-1080.png)
- [로컬 파일 편집](screenshots/image-edit-entry-2026-10-03/04-local-file-edit-1080.png)
- [4K 화면](screenshots/image-edit-entry-2026-10-03/05-edit-4k.png): 작업 폭 1510px 유지, 수평 넘침 없음.
- [800px 화면](screenshots/image-edit-entry-2026-10-03/06-edit-narrow.png): 한 열로 배치하고 내용 영역을 스크롤한다.
- [원본 변경 시작 화면](screenshots/image-edit-entry-2026-10-03/07-change-source-1080.png)

이번 적용은 정적 프런트엔드 변경으로 서버 재시작이 필요 없다. 기존 편집 작업을 마친 뒤 페이지를 새로고침하면 새 탭이 표시된다. 사용자 기존 탭을 새로고침하거나 생성·모델 해제·ComfyUI 캔버스 변경을 수행하지 않았다.
