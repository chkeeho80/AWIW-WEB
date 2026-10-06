# AWIW 실행환경·폴더 정리 및 검증 기록

문서 기준: 2026-10-06. 합의한 개발 8단계의 구현 내용과 확인 기준을 정리한 문서입니다.
설치 완료나 API 응답 확인과 실제 모델 생성 검증은 구분해서 기록합니다.

## 이번 정리에서 완료한 내용

- 예전 개발 폴더 7개를 `.development` 아래로 옮겼습니다. 154,540개 파일의
  이동 전후 해시를 비교해 내용이 그대로 보존됐는지 확인했습니다.
- 개발 스크립트 279개의 경로를 수정했고, 연결된 파일·폴더 참조 192개가
  새 위치에서도 존재하는지 확인했습니다.
- 로컬 AI 실행파일과 다운로드 폴더를 `runtimes/local-ai`로 옮겼습니다.
  모델·설정·설치 기록은 기존 데이터 폴더에 보존했습니다.
- 앱 재시작 후 로컬 AI가 준비 상태이고, 기본 내장 Comfy가 연결된 상태임을
  확인했습니다. 이번 폴더 정리 검증에서는 새 이미지나 영상을 생성하지 않았습니다.
- 새 배포본의 파일 3,040개를 검증했고, 빈 데이터 폴더를 사용하는 별도 환경에서
  앱 기동·이미지 처리·미디어 도구·HTTP 응답·정상 종료를 확인했습니다.

현재 폴더의 역할은 다음과 같습니다.

| 역할 | 위치 |
| --- | --- |
| 앱 소스와 번들 리소스 | `backend`, `src`, `public`, `resources`, `mcp`, 앱 진입 파일 |
| 테스트·개발 도구·문서 소스 | `tests`, `tools`, 개발 스크립트, `docs` |
| 테스트 결과·실험 자료·복구 기록·배포본 | `.development` |
| 내장 Comfy와 로컬 AI 실행환경 | `runtimes/native/ComfyUI`, `runtimes/local-ai` |
| 설정·자산 정보·초안·작업 기록·캐시 | `.awiw-data` 또는 사용자가 지정한 데이터 폴더 |
| 내장 Comfy의 기본 생성 결과 | `output/comfy` |

## 기본 구조와 실제 저장 위치

AWIW의 웹 백엔드, 자산 관리, 초안 저장, 앱 시작·종료 관리와 실행환경 관리는
Node.js를 유지합니다. Comfy/Python은 생성 워크플로를 실행합니다.
앞으로 추가되는 Python 엔진도 공통 실행환경 관리 기능에 연결합니다.
필요한 패키지들이 호환되면 같은 환경을 공유할 수 있으며, 기능마다 별도의
가상환경을 만드는 방식을 기본으로 삼지 않습니다.
AWIW의 데이터베이스와 초안은 앱이 관리합니다.

아래에서 `APP`은 AWIW 설치 폴더를 뜻합니다. `DATA`는 `AWIW_DATA_DIR`로 지정한
데이터 폴더이며, 별도로 지정하지 않으면 `APP/.awiw-data`입니다.
`AWIW_DATA_DIR`을 바꾸면 다른 데이터 폴더를 사용합니다. 기존 데이터를
자동으로 옮기는 기능은 아닙니다.

| 자료·기능 | 실제 위치 | 교체·보존 기준 |
| --- | --- | --- |
| Node 앱과 브라우저 화면 | `APP/backend`, `src`, `public`, `mcp`, 앱 진입 파일 | 검증한 앱 배포본으로 교체 |
| 번들 Comfy 노드와 프로세스 관리 도구 | `APP/resources/awiw-comfy-nodes`, `resources/comfy-managed-process.ps1` | 앱 소스로 관리하며, 설치된 노드 사본은 Comfy의 `custom_nodes`에 배치 |
| 자산 정보·프롬프트·초안 | `DATA/library.sqlite3`, Gallery 데이터베이스·캐시, `prompts.sqlite3`, `composer-works.json` | 실행 엔진을 교체해도 보존 |
| 통합 실행환경 선택과 작업 처리 기록 | `DATA/execution-environments.json` | 초안의 새 실행은 현재 선택한 환경을 사용하고, 이미 제출한 작업은 당시 실행환경 기록을 유지 |
| Comfy 등록 정보·워크플로·작업 기록 | `DATA/comfy/state.json` | 식별값과 기록을 보존하며, 환경 등록만으로 파일을 이동하지 않음 |
| 가져온 모델의 경로 설정 | `DATA/comfy/launch-configs/migration-models-DIGEST.yaml` | 앱이 관리하는 설정 파일이며, 대상 환경에서 선택한 실행 프리셋에 연결 |
| Comfy 미디어와 프로젝트 자료 | `DATA/comfy/results`, `image-edits`, `video-sources`, `video-projects`, `video-project-media`, `video-deliveries` | 앱이 관리하며, 외부 Comfy 설치 폴더에 새 저장 의존성을 만들지 않음 |
| AWIW 내장 Comfy의 기본 생성 결과 | `APP/output/comfy` | 엔진 폴더와 앱 내부 데이터 폴더로부터 분리된 출력 위치 |
| 로컬 AI 실행파일과 다운로드 | `APP/runtimes/local-ai/SPEC_ID`와 그 안의 `downloads` | 앱이 관리하는 llama.cpp 실행환경이며, 여러 AI 보조 기능이 공유 |
| 로컬 AI 모델·설치 기록·선택 설정 | `DATA/local-ai/{models,installed.json,preferences.json}` | 실행파일 교체와 별개로 모델 선택과 사용자 설정을 보존 |
| AWIW가 실행한 노드의 사용자 자료 | `AWIW_NODE_DATA_DIR`로 지정한 `DATA/node-data` | 이 변수를 지정하지 않고 따로 실행한 Comfy는 자신의 기존 저장 위치를 사용 |
| 내장 엔진 설치 | `APP/runtimes/native/ComfyUI`; Python은 `ComfyUI/venv/Scripts/python.exe` | 엔진 소스와 패키지를 보관하며, 개발 PC의 설치본을 배포본에 복사하지 않음 |
| 내장 설치 도구·다운로드·설치 확인 기록 | `APP/runtimes/native/tools`, `downloads`, `.awiw-managed-install.json`, `installed-packages.json` | Comfy 소스 폴더와 분리하며, 실패한 설치 후보도 진단을 위해 기록·보존 |
| 내장 설치 진행 기록 | `DATA/comfy/managed-setup.json` | 기록된 설치를 재개하며, 다른 파일이 들어 있는 폴더를 임의로 설치본으로 채택하지 않음 |
| 새 유지보수 복구 자료 | 환경별 하위 폴더를 사용하는 `DATA/recovery/comfy`, `DATA/recovery/awiw-nodes` | 처리 기록과 복구 사본을 보존하며, 예전 백업도 읽을 수 있음 |
| 가져오기 계획·처리 기록·복사한 모델 | `DATA/migration`, `DATA/model-library/imports/REVIEW_ID` | 선택한 항목만 가져오고 원본은 제자리에 보존 |
| 등록한 모델 파일과 생성 결과 | 등록된 자산 폴더와 설정된 Comfy 출력 폴더 | 직접 복사하지 않은 파일은 원래 경로에 계속 의존 |
| 테스트·빌드 소스 | 저장소의 `tests`, `tools`, `docs`, 개발 스크립트 | 유용한 개발 소스로 보관하며 앱 배포본에서는 제외 |
| 개발 중 생성한 자료 | 저장소의 `.development/{runs,benchmarks,scratch,fixtures,inventories,relocations,archives,cache,releases}` | 앱 소스나 사용자 데이터로 배포하지 않음 |
| 보존한 예전 개발 자료 | 저장소의 `.development/legacy/{tmp,test-data,codex-temp}` | 예전 루트 임시 폴더에서 이동했으며, 문서와 검증 스크립트의 경로도 함께 수정 |

## 개발 8단계와 확인 기준

1. **앱·사용자 데이터·개발 자료를 구분합니다.**
   `tools/development-artifacts.mjs inventory`로 폴더의 역할을 확인합니다.
   분류하지 못한 파일, 등록한 사용자 자료, 다른 문서나 코드가 참조하는 검증 자료는
   보존합니다. 이름이 점으로 시작한다는 이유만으로 지워도 되는 폴더로 판단하지 않습니다.
   예전 루트의 `.tmp`, `.test-data`, `.codex-temp`는 `.development/legacy`로
   옮겼고, 과거 자료를 가리키는 경로도 수정했습니다.
   개발용 Comfy 설치 테스트 환경과 폴더 이름 변경 실험 자료는 각각
   `.development/fixtures`, `.development/scratch`에 보관합니다.
   새 검증 결과·성능 측정 자료·실험 자료는 `.development/runs`, `benchmarks`,
   `scratch`에 만듭니다.

2. **AWIW의 데이터를 교체 가능한 엔진 밖에 둡니다.**
   앱 데이터는 `DATA`를 사용하고, AWIW가 실행하는 Comfy 노드에는
   `AWIW_NODE_DATA_DIR`을 전달합니다. 별도로 실행한 외부 Comfy의 기존 자료를
   가져오기 과정에서 몰래 이동하지 않습니다.
   새 복구 자료는 `DATA/recovery`에 저장합니다. 기존 `awiw-backups`와
   `.awiw-node-backups`를 읽을 수 있다고 해서 해당 폴더를 지워도 되는 것은 아닙니다.
   확인 기준은 테스트용 엔진을 교체해도 초안, 자산 폴더 등록과 과거 작업의
   실행환경 식별값이 보존되는 것입니다.

3. **공통 실행환경·작업 관리 기능을 사용합니다.**
   `backend/execution-environments.mjs`와 `comfy-execution-adapter.mjs`가
   등록한 Comfy 환경을 공통 목록에 연결합니다.
   작업 시작 전 설치 폴더·Python·GPU의 사용권을 예약하고, 유지보수나 가져오기는
   이미 실행 중인 작업의 사용권을 존중합니다. Comfy에 제출한 작업과 대기열의
   실제 상태는 Comfy가 제공하는 정보를 기준으로 판단합니다.
   재시작 후 상태가 불분명한 작업은 확인될 때까지 사용권을 유지하며,
   자동으로 다시 실행하거나 취소하지 않습니다.
   동시 실행 승인, Comfy 작업의 소유 관계, 재시작과 취소 테스트를 확인합니다.
   `backend/local-ai-execution-adapter.mjs`는 CPU/GPU 보조 환경을
   `defaultEligible: false`로 등록하므로, 생성용 기본 환경으로 선택되지 않습니다.
   llama.cpp 작업 프로세스는 시작 전에 자원을 예약하고, 모델이 메모리에 남아 있는
   유휴 상태에서도 그 예약을 유지합니다. 다른 기능이 이 프로세스를 종료할 수 있는
   시점은 실행 중·대기 중 요청이 모두 끝난 유휴 상태뿐이며, 해당 실행환경이 직접
   시작한 프로세스여야 합니다. 종료가 확인되고 자원 상태를 다시 읽은 뒤 다음 작업을
   승인합니다. CPU 전용 작업은 GPU를 예약하지 않습니다.
   종료를 확인하지 못했거나 이전 프로세스가 남아 있으면 예약을 유지하며,
   새 프로세스가 예전 PID를 임의로 채택하거나 종료하지 않습니다.

4. **제품 최초 실행 시 내장 Comfy를 준비합니다.**
   런처와 서버 시작 관리 기능이 Node 앱 기동 후 `prepareDefault()`를 호출합니다.
   `createApp()` 자체는 엔진을 설치하지 않으므로, 설치 오류가 발생해도 앱에서
   상태와 복구 방법을 볼 수 있습니다.
   현재 자동 준비는 Windows x64를 지원합니다. 시스템 점검 결과에 따라
   CUDA 13.0, CUDA 12.8 또는 CPU를 선택하고, Git 소스를 복제한 뒤
   Python 환경과 번들 AWIW 노드를 설치합니다. 생성 모델은 포함하지 않습니다.
   새 설치 대상의 관리 권한, 체크섬, 중단·재개, 의존성, 노드·API 준비 상태와
   프로세스 관리 권한을 확인합니다. 이미 다른 파일이 있거나 경로가 다른 곳으로
   연결된 대상은 덮어쓰지 않고 거부합니다.
   관리형 `start.cmd`/`npm start`의 작업 프로세스도 HTTP 응답 준비와 기존 관리
   실행환경 복원 후 같은 준비 기능을 호출합니다. 오류는 앱을 닫지 않고 표시합니다.
   `AWIW_PREPARE_BUILTIN=0`은 테스트·개발 중 자동 준비를 끄는 설정입니다.
   일반 사용자 설치에서 사용하는 기본 정책은 아닙니다.
   최초 설치는 엔진을 시작해서 동작을 확인합니다. 이후 평소 앱을 시작할 때는
   설치된 엔진을 보존하되 자동으로 실행하지 않으며, 런처에서 Start를 누릅니다.
   앱의 관리형 재시작은 재시작 직전에 AWIW가 실행·관리하던 환경을 복원합니다.
   최종 통합 검증에서 출력 폴더가 보존된 상태로 이 복원 동작을 확인했습니다.

5. **내장·외부 환경 선택을 명확하게 합니다.**
   사용자는 기존 Comfy를 등록하고 다음 실행에 사용할 기본 환경을 선택할 수 있습니다.
   등록만으로 기존 Python 환경을 복사하거나 모든 AWIW 기능을 지원한다고 판단하지 않습니다.
   기능 점검은 아직 확인하지 못한 상태와 필요한 노드가 없는 상태를 구분합니다.
   노드 지원 여부를 확인한 뒤에도 각 생성 워크플로가 필요한 모델과 입력을 따로 검사합니다.
   기본 환경이 없으면 사용자가 직접 선택할 때까지 없는 상태로 둡니다.
   설치 식별값과 실행 설정 기록을 사용해, 예전 작업이 교체된 엔진으로 잘못 전달되는 것을
   막습니다. 작성한 초안은 계속 재사용할 수 있습니다. 실행 중이 아닌 컴포저는 새 실행 전에
   현재 선택한 환경과 실제 모델 목록을 다시 확인합니다.
   저장한 영상 프로젝트는 원본·결과 파일의 소유 정보를 유지하고, 새로 실행할 영상 작업에는
   선택한 실행환경을 기록합니다.
   등록, 선택·삭제와 교체 테스트에서 제출된 작업의 연결 정보가 보존되고,
   저장한 초안은 현재 선택한 환경으로 실행할 수 있는지 확인합니다.

6. **검토 후 선택한 자료만 가져옵니다.**
   `backend/comfy-environment-migration.mjs`는 등록된 로컬 환경 두 곳을 검토하고,
   선택한 모델 폴더, 워크플로 JSON, 실행 프리셋 항목과 알려진 AWIW 노드·프롬프트
   파일만 가져옵니다. `venv`나 임의의 외부 `custom_nodes` 전체를 복사하지 않습니다.
   모델 **연결** 방식은 기존 경로를 등록합니다. 따라서 그 원본 설치 폴더를 지우면
   연결된 모델도 사용할 수 없게 됩니다. 모델 **복사** 방식은 검증한 사본을
   `DATA/model-library/imports`에 저장합니다. 두 방식 모두 원본은 보존합니다.
   충돌하는 노드 자료를 덮어쓰지 않습니다.
   가져온 모델 종류에 맞는 앱 전용 YAML 설정을 만들고,
   `--extra-model-paths-config`로 대상 실행 프리셋에 연결합니다.
   외부 Comfy의 기존 YAML 파일은 다시 쓰지 않습니다.
   처리 기록에는 설정 상태, 건너뛴 폴더와 `restartRequired`를 남깁니다.
   대상 환경이 실행 중이면 직접 재시작해야 할 수 있으며, 가져오기가 자동으로
   재시작하지는 않습니다. 경로 변경·링크, 충돌, 취소·재개와 Comfy의 기본 가져오기
   결과가 모호한 경우도 원본·대상 자료를 지우지 않고 처리하는지 확인합니다.

7. **업데이트와 복구를 검증합니다.**
   최초 설치는 공식 Comfy의 정식 안정 버전 태그를 특정 커밋으로 확정해 기록하고,
   검토한 Python·연산 장치 설정을 유지합니다. 계속 바뀌는 Git 브랜치를 그대로
   사용하거나 모든 의존성을 자동으로 올리지 않습니다.
   현재 대체 설치 기준은 Comfy `v0.38.0`, 커밋
   `6b747c0428c343e1417219641db93a4fb7cb69ae`, Python `3.13.16`,
   Torch `2.11.0`, torchvision `0.26.0`, torchaudio `2.11.0`입니다.
   버전 조회가 실패하면 기록된 대체 버전을 사용합니다. 선택한 설치 후보의 호환성
   실패가 확인되면 실패한 후보를 보존하고 대체 버전으로 한 번 재시도합니다.
   다운로드 오류나 설치 중단만으로 선택한 버전을 몰래 바꾸지 않습니다.
   설치된 패키지 버전과 요구사항 파일의 해시는 기록하지만, 향후 pip가 선택하는
   모든 패키지까지 완전히 고정해 동일한 설치를 보장하는 구조는 아닙니다.
   기존 업데이트 기능에는 Git·의존성 검토와 백업·복원 보호가 있습니다.
   최초 설치의 대체 버전 재시도가 모든 향후 업데이트의 자동 복구를 보장하지는 않습니다.
   환경을 사용하는 작업이 모두 끝난 상태에서 API·노드 구조와 관련 생성 워크플로를
   다시 검증한 뒤 업데이트된 환경을 사용 가능한 것으로 판단합니다.

8. **앱 배포본을 따로 만들고 검증합니다.**
   `tools/release-policy.json`이 배포할 앱 파일의 허용 목록입니다.
   `tools/build-release.mjs`는 `.development/releases/AWIW-*`에 새 배포본을 만들고,
   그 안에서 브라우저 번들을 다시 빌드한 뒤 버전이 고정된 운영용 Node 의존성과
   해당 Node 실행파일·라이선스를 포함합니다.
   사용자 데이터, 설치된 엔진, 모델 파일, 테스트·빌드 소스와 개발 생성 자료는 제외합니다.
   `release-manifest.json`에는 모든 파일의 해시와 패키지·플랫폼·Node 버전을 기록합니다.
   검증 과정은 예상 밖 파일이나 파일 변조를 거부합니다.
   `third-party-notices.json`에는 외부 패키지가 명시한 라이선스와 실제로 포함한
   고지 파일의 경로·해시를 기록하며, 고지 파일이 없는 경우도 표시합니다.
   이 기록은 파일과 출처를 확인하는 목록입니다. 법률 검토 결과나 바이너리의
   대응 소스코드 제공 문서는 아닙니다.
   Comfy 노드 자료는 검토된 노드 전용 목록과 해시에 포함된 파일만 선택합니다.
   번들 Resolution 기본값과 예제 프롬프트는 앱 파일로 포함하고,
   목록에 없는 개인 노드 자료·프롬프트는 제외합니다.
   앱을 업데이트할 때는 `DATA`와 앱이 관리하는 실행환경 폴더를 보존해야 합니다.
   번들 Node로 빈 데이터 폴더에서 기동하고, 이미지·미디어 의존성, HTTP·정적 파일
   응답, 정상 종료와 배포 파일이 바뀌지 않았는지 확인합니다.
   이 기동 검증에서는 엔진 설치나 GPU 생성을 실행하지 않습니다.

## 정리·빌드·복원 명령

```powershell
node tools/development-artifacts.mjs inventory
node tools/development-artifacts.mjs plan-relocation
node tools/development-artifacts.mjs relocate
node tools/development-artifacts.mjs restore-relocation .development/relocations/RELOCATION/manifest.json
node tools/development-artifacts.mjs archive
node tools/development-artifacts.mjs restore .development/archives/ARCHIVE/manifest.json
node tools/build-release.mjs
node tools/build-release.mjs verify .development/releases/AWIW-BUILD
node tools/verify-release-startup.mjs .development/releases/AWIW-BUILD
```

`archive`는 이동 가능한 임시 자료의 복구 사본을 만들고 SHA-256을 비교한 뒤
이동합니다. `restore`는 복원 대상 위치에 다른 파일이 있거나 복구 사본이 바뀌었으면
복원을 거부합니다. 자료를 삭제하는 기능이 아니라 되돌릴 수 있는 이동 기능입니다.
배포에 포함할 파일은 `.gitignore`가 아닌 별도 허용 목록으로 결정합니다.
빌드 도구의 자세한 설명은 [배포본 구성과 검증](release-packaging.md)을 참고하세요.

명시적으로 선택한 폴더를 옮기는 `relocate`는 `.development/relocations`에
별도 검증 기록을 만듭니다. 어떤 폴더도 옮기기 전에 선택한 모든 원본 파일의 해시를
계산하고, 이동 후 다시 비교합니다. 빈 폴더를 포함해 폴더 이름과 구조도 보존합니다.
대상은 검토한 예전 개발 폴더와 개발용 실행환경 자료로 제한됩니다.
`restore-relocation`은 모든 대상 경로와 해시를 먼저 검증하고, 복원 위치에
다른 파일이 있으면 거부합니다. 사용자 데이터베이스, 등록된 모델 폴더나 외부 Comfy
설치 폴더는 이 이동 대상에 포함하지 않습니다.

## 폴더 정리 결과와 확인 기록

개발 폴더 7개, 파일 154,540개의 이동을 완료했고 기록된 해시와 비교했습니다.
예전 경로가 남아 있지 않으며, 수정한 스크립트 279개와 연결 대상 192개가
새 경로에서 존재하는지 확인했습니다. `runtimes`에는 `native`와 `local-ai`만
남아 있고, 사용자 모델과 관련 설정·기록은 보존했습니다.

- 이동·복구 기록:
  `.development/relocations/2026-10-06T06-57-37-477Z-a1ed0b8f-2fc3-43f7-b56a-09fb2b5d1ac1/manifest.json`
- 이동 후 경로·보존 확인:
  `.development/runs/folder-consolidation-result.json`
- 앱 재시작 후 실제 상태 확인:
  `.development/runs/folder-cleanup-live-check.json`

실제 상태 확인에서는 로컬 AI의 준비 상태와 선택한 모델,
`runtimes/native/ComfyUI`에 있는 기본 내장 Comfy의 연결을 확인했습니다.
이 확인 과정에서 새 생성 작업은 제출하지 않았습니다.

로컬 AI 실행파일·다운로드 이동에서는 103개 파일을 `APP/runtimes/local-ai`로
옮기고 해시를 검증했습니다. 모델·설치 기록·선택 설정은 `DATA/local-ai`에
남겼습니다. 관리형 앱 재시작 후 기본·대체 실행환경 모두 설치된 것으로 인식됐고,
서비스는 준비 상태를 반환했습니다. 설치 인식과 준비 상태를 확인한 것이며,
폴더 정리 검증을 위해 새 모델 추론은 실행하지 않았습니다.
보존·이동 기록은 다음 파일에 있습니다.

`.development/archives/local-ai-location-2026-10-06T06-51-51.591Z/manifest.json`

## 기능·통합 검증 기록

패키징, 앱 시작·종료, 활동 기록, 실행환경 관리와 컴포저 저장·복원 테스트를
포함해 검증했습니다. 환경·소유 관계·출력·시작 및 종료 관련 최종 집중 검증은
73/73개, 백엔드·작업 연결·최초 준비 관련 통합 검증은 130/130개,
컴포저·편집기 화면 회귀 테스트는 454/454개가 통과했습니다.
테스트 묶음 사이에 중복이 있으므로 이 숫자를 하나의 합계로 더하지 않습니다.

로컬 AI 시작·종료 테스트는 추론하지 않는 실제 Node 자식 프로세스의 종료,
유휴·실행 중 사용권 예약, CPU/GPU 자원 충돌, 확인되지 않은 종료와 남은
프로세스 보호도 확인합니다. 이 테스트에서는 llama.cpp 실행이나 모델 로딩을
하지 않습니다. 새 배포본의 빈 데이터 기동 검증은 이미지 처리, ffmpeg/ffprobe,
빈 자산·Comfy 목록과 생성용 기본 환경이 자동으로 선택되지 않는 것을 확인합니다.
등록된 로컬 AI 보조 환경은 생성용 환경으로 취급하지 않습니다.
설치 검증 기록에는 `scope: api-and-node-schemas`, `generationValidated: false`를
명시해 검증 범위를 구분합니다.

### 내장 Comfy의 실제 생성 검증

내장 설치 통합 검증에서 Comfy `v0.39.0`, 커밋
`b0b743566f65daafc423b4fea8a2fbda94b3384a`를 로컬 포트 `8189`에 설치했습니다.
CUDA 텐서 연산과 AWIW 노드 22개의 구조를 확인했습니다.
이는 실제 검증에서 선택된 설치 후보이며, 위에 적은 대체 설치 버전이나
앞으로 모든 최초 설치가 사용할 고정 버전을 뜻하지는 않습니다.

실제 Krea2 이미지 워크플로는 `512 x 512`, 8스텝으로 29.2초에 이미지를 생성했습니다.
작업 프롬프트 ID의 앞부분은 `17bca404`입니다.
그 이미지를 사용한 LTX 영상 워크플로는 최초 모델 컴파일을 포함해 223.584초에
`512 x 384`, 49프레임, 24 fps의 H.264 MP4를 생성했습니다.
영상 길이는 2.041667초입니다. 두 작업은 같은 내장 실행환경에 연결됐습니다.
기록은 `.development/runs/builtin-generation/proof.json`에 있습니다.
이 결과는 해당 이미지·영상 워크플로를 검증한 것이며, 모든 모델 종류나
외부 설치 환경의 동작을 검증한 것은 아닙니다.

이전 출력 위치 변경 검증에서는 두 번째 Krea2 이미지가 18.928초에 완료됐습니다.
프롬프트 ID의 앞부분은 `705ddd10`입니다. 당시 파일은 `DATA/outputs/comfy`에
저장됐고 앱이 Gallery에 등록·색인했습니다. 현재 기본 출력 위치는
`APP/output/comfy`입니다.
관리형 앱 재시작 후에도 파일 해시, HTTP로 조회한 결과와 Gallery 자산 ID가
유지됐습니다. 기록은 `.development/runs/builtin-owned-generation/proof.json`에
있습니다. Comfy를 종료한 뒤 앱을 재시작해도 과거 이미지·영상을 HTTP로
조회할 수 있는지 확인했습니다.

## 현재 배포본 검증

이번에 검증한 새 배포본은 다음 폴더입니다.

`.development/releases/AWIW-2026-10-06T06-56-08-186Z-2fd5dcd7-fa7a-4a1b-be86-09bfea86b1e7`

- 파일 목록과 해시를 확인한 파일: 3,040개
- 총 용량: 390,926,718바이트
- 대상 환경: Windows x64
- 포함한 Node 버전: 25.2.1

파일 무결성과 빈 데이터 폴더를 사용하는 기동 검증을 통과했습니다.
이미지 처리, ffmpeg/ffprobe 실행, HTTP·정적 파일 응답과 정상 종료를 확인했습니다.
사용자 자산 폴더와 Comfy 등록 정보는 각각 0개였고, 기본 생성 환경으로 선택되지 않는
보조 환경 2개만 등록됐습니다. 생성용 기본 환경과 진행 중인 실행 승인 작업은 없었습니다.
검증용 실행환경 폴더는 개발 설치본과 분리했고, 네트워크를 사용하지 않는 이 검증에서는
엔진 설치를 수행하지 않았습니다.
결과는 `.development/runs/release-startup-capc06/result.json`에 있습니다.

이전에 만든 03:42 배포본과 `.development/runs/final-release-{integrity,startup}.json`은
과거 검증 자료로 보존합니다. 폴더 정리와 이후 컴포저 수정 이전의 자료이므로
현재 배포본을 뜻하지 않습니다.

추가 모델 종류의 생성 검증과 사용자가 실제로 설치하는 화면·흐름의 확인은 별도로
진행해야 합니다. 앞으로 앱 소스를 바꾸면 배포본을 새로 만들고 파일·기동 검증을
다시 수행합니다.
