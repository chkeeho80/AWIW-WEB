# 제품 파일·실행 데이터·배포본 구성

이 저장소에는 AWIW의 Node 앱 소스와 개발에 필요한 테스트·빌드 소스를 함께 보관합니다. 개발 중 새로 생성하는 자료는 `.development` 아래에 둡니다. 사용자 데이터와 설치된 실행 엔진은 개발 실험 자료와 구분하며, 임시 자료로 취급해서 정리하지 않습니다.

| 자료 구분 | 위치 | 제품 배포에 포함되는지 |
| --- | --- | --- |
| 제품 코드와 앱에 포함되는 리소스 | `backend`, `src`, `public`, `resources`, `mcp`, 루트 실행 파일, 명시된 실행용 스크립트 | 지정한 제품 경로 목록에 따라 포함 |
| 테스트·빌드·문서 소스 | `tests`, `tools`, 개발용 스크립트, `docs` | 저장소에는 보관하지만 배포에서는 제외 |
| 사용자 데이터베이스·초안·설정·실행 로그 | `.awiw-data` 또는 `AWIW_DATA_DIR` | 포함하지 않음 |
| 설치된 Python 엔진·패키지·모델 | 앱이 관리하는 실행 환경 폴더 또는 사용자가 등록한 위치 | 개발 PC에서 복사해 배포하지 않음 |
| 개발 산출물과 만들어 둔 배포본 | `.development` | 다른 배포본에 복사하지 않음 |
| 과거 개발 실험 자료 | `.development/legacy/{tmp,test-data,codex-temp}` | 증빙·검증 경로를 갱신해 보존하며 배포하지 않음 |
| 개발 검증용 실행 환경 | `.development/fixtures`, 실행 환경 폴더 이름 변경 실험은 `.development/scratch` 아래 | 배포하지 않으며 제품 실행 환경으로 취급하지 않음 |

`resources` 아래의 노드 소스는 제품 리소스입니다. Comfy의 `custom_nodes`에 설치된 복사본도 정상적인 설치 결과입니다. 노드가 Comfy에 설치돼 있다는 이유로 AWIW의 사용자 데이터베이스나 초안 저장 위치까지 Comfy 안으로 옮기지는 않습니다.

`resources/awiw-comfy-nodes`와 `resources/awiw-ace-edit-nodes`는 manifest가 원문 크기·SHA-256을 고정한 패키지입니다. 이 두 경로는 `.gitattributes`의 `-text`로 Git의 줄바꿈 변환에서 제외합니다. 파일마다 승인된 LF·CRLF를 그대로 보존하며, 새 clone이나 archive에서 무결성 검사가 실패했다는 이유로 manifest 해시를 다시 만들지 않습니다. 원문·Git blob·배포할 바이트를 먼저 대조합니다.

## 개발 자료 보관과 복구

새 검증 실행 결과는 `.development/runs`, 성능 시험용 자료와 보고서는 `.development/benchmarks`, 실험 자료는 `.development/scratch`에 보관합니다. 도구에서 출력 폴더를 안전하게 만들어야 할 때는 `tools/development-paths.mjs`의 공통 기능을 사용합니다. 기존 테스트가 잠깐 사용하는 폐기 가능한 시험 자료는 운영체제의 임시 폴더를 계속 사용해도 됩니다. 이런 시험 자료는 제품 파일이나 사용자 데이터가 아닙니다.

```powershell
node tools/development-artifacts.mjs inventory
node tools/development-artifacts.mjs plan-relocation
node tools/development-artifacts.mjs relocate
node tools/development-artifacts.mjs restore-relocation .development/relocations/RELOCATION/manifest.json
node tools/development-artifacts.mjs archive
node tools/development-artifacts.mjs restore .development/archives/ARCHIVE/manifest.json
```

`inventory`는 최상위 항목의 자료 구분, 참조 관계와 파일 정보를 확인해 목록으로 기록합니다. `archive`는 다른 자료와 겹치지 않는 복구용 복사본을 만들고 원본과 SHA-256을 대조한 다음, 이동 가능한 자료를 `.development/archives`로 옮깁니다. 원본 내용이나 복구용 복사본을 삭제하지 않습니다. 코드·문서에서 사용하는 자료, 연결 경로, 분류되지 않은 파일, 사용자 데이터, 소스 파일과 설치된 실행 엔진은 보존합니다. 복구할 위치에 다른 파일이나 폴더가 있으면 덮어쓰지 않습니다.

과거 실험 폴더에는 문서에서 연결한 증빙과 복구에 필요한 기록이 들어 있습니다. 이 자료는 내용을 보존한 채 `.development/legacy`로 옮겼으며, 문서의 증빙 경로와 검증 스크립트 참조도 함께 갱신했습니다. 제품 실행 환경은 `runtimes/native`와 `runtimes/local-ai`에, 사용자 데이터와 생성 결과는 각각 `.awiw-data`와 `output`에 그대로 둡니다. 개발 검증용 환경을 옮기는 작업에 외부 Comfy 설치나 사용자 데이터 이동까지 포함되는 것은 아닙니다.

`plan-relocation`은 이동할 대상을 읽기만 하면서 확인합니다. `relocate`는 명시적으로 지정한 과거 개발 자료의 루트 폴더, 설치 확인용 실행 환경, 실행 환경 폴더 이름 변경 실험만 다룹니다. 어떤 폴더도 옮기기 전에 파일·폴더 이름·크기·SHA-256을 `.development/relocations/ID/manifest.json`에 기록합니다. 다른 위치를 가리키는 연결 경로나 이미 사용 중인 목적지는 거부하고, 이동 후에는 폴더 전체를 다시 검증합니다. 실패하면 복구 기록을 남기고 검증된 내용에 한해 원래 위치로 되돌리기를 시도합니다. `restore-relocation`은 기록과 선택된 자료 전체를 먼저 검증한 뒤 복구하며, 원래 위치에 새로 생긴 폴더를 덮어쓰지 않습니다. 기존 `archive` 명령은 이동 가능한 개별 자료의 복구용 복사본을 만드는 별도 방식으로 유지합니다.

이번 폴더 이동을 완료한 기록은 `.development/relocations/2026-10-06T06-57-37-477Z-a1ed0b8f-2fc3-43f7-b56a-09fb2b5d1ac1/manifest.json`입니다. 이동 후 확인에서는 이전 경로가 남지 않았고, 스크립트와 연결 대상이 존재하며, 제품 실행 환경과 사용자 데이터가 보존된 것을 확인했습니다. 결과는 `.development/runs/folder-consolidation-result.json`에 있습니다.

## 독립 실행 배포본 만들기

```powershell
node tools/build-release.mjs
node tools/build-release.mjs verify .development/releases/AWIW-BUILD
node tools/verify-release-startup.mjs .development/releases/AWIW-BUILD
```

배포 도구는 `.development/releases` 아래에 항상 새 폴더를 만들며, 이전 배포본을 덮어쓰지 않습니다. 다음 순서로 구성합니다.

1. `.gitignore`가 아니라 `tools/release-policy.json`의 규칙으로 제품 파일을 선택합니다. Comfy 노드 리소스는 `node-only-manifest.json`의 파일 목록과 해시로만 선택합니다. 목록에 없는 개인 프롬프트, 노드 데이터나 수정된 기본 제공 파일이 배포본에 임의로 들어갈 수 없습니다.
2. 원본 소스는 바꾸지 않고, 브라우저 편집기에 필요한 묶음 파일을 배포 폴더 안에서 새로 만듭니다.
3. `package-lock.json`에 따라 설치된 제품 실행용 패키지를 복사하고 각각의 설치 버전을 확인합니다. 개발 전용 패키지와 패키지에 딸린 테스트는 제외합니다.
4. 배포본을 만드는 PC의 Node 실행 파일과 그 버전에 맞는 배포 라이선스를 포함합니다. Windows에서는 앱에 포함된 Node 실행 파일을 우선 사용합니다. 라이선스는 공식 Node 배포 버전에서 받아 보관하며, 인터넷을 사용할 수 없는 경우 같은 버전의 라이선스 파일을 `--node-license FILE`로 지정할 수 있습니다.
5. 운영체제·프로세서 종류·Node 버전과 ABI·의존성 버전, 모든 배포 파일의 SHA-256과 크기를 `release-manifest.json`에 기록합니다. ABI는 실행 파일과 모듈 사이의 호환성을 구분하는 정보입니다.
6. 배포 파일을 허용된 경로 목록과 검증 기록에 대조합니다. 알 수 없는 파일, 인증 정보, 모델 가중치, 데이터베이스, 다른 위치를 가리키는 연결 경로 또는 해시가 맞지 않는 파일이 있으면 검증에 실패합니다.
7. `third-party-notices.json`에 패키지 버전·무결성 정보·선언된 라이선스와 실제 포함된 고지 파일의 경로·해시를 기록합니다. 라이선스 선언은 있지만 고지 파일이 없으면 그 사실도 명시합니다. 이 목록은 법률 검토 결과나 포함된 실행 파일의 대응 소스 제공을 의미하지 않습니다. 별도로 설치하는 Comfy·Git·Python의 원래 라이선스 파일은 앱이 관리하는 해당 실행 환경 설치 위치에 유지합니다.

배포본은 의존성 설치와 검토를 마친 저장소에서 만듭니다. 먼저 `npm ci`와 테스트를 완료해야 합니다. 파일 복사 중 소스가 바뀌면 생성을 중단합니다. 미완성 배포 폴더는 문제 확인용으로 남기며 공개하지 않습니다. 해당 운영체제와 프로세서에서 사용할 수 있는 선택적 실행 의존성도 포함하고, 설치되지 않은 선택적 의존성은 별도로 기록합니다. 따라서 선택 기능이 실제로 포함돼 있는지 알 수 없는 상태를 지원 완료로 표시하지 않습니다.

완성된 폴더는 배포본을 만든 운영체제와 프로세서에서 자체 실행할 수 있는 앱입니다. 개발 저장소나 시스템에 별도로 설치한 Node가 필요하지 않습니다. 이미 설치된 Comfy/Python 환경과 사용자 모델을 포함해 보내지는 않습니다. 내장 엔진은 AWIW의 첫 설치 과정에서 준비합니다. 기존 앱 폴더를 무작정 덮어쓰지 않아야 하며, 앱 파일을 교체해도 사용자 데이터와 앱이 관리하는 실행 환경은 보존돼야 합니다.

배포 검증에는 새로운 데이터 폴더로 앱을 오프라인에서 시작하기, 정적 파일·API 응답 확인, 실제 실행용 모듈 확인, 정상 종료가 포함됩니다. 이 검사에서는 대형 AI 엔진을 설치하거나 실행하지 않고, 실제 사용자 데이터도 읽지 않습니다. 엔진 설치와 실제 모델 생성은 별도의 확인 과정으로 검증합니다.

2026-10-06에 검증한 배포본은 `.development/releases/AWIW-2026-10-06T06-56-08-186Z-2fd5dcd7-fa7a-4a1b-be86-09bfea86b1e7`입니다. Windows x64용이며 검증된 배포 파일 3,040개, 총 390,926,718바이트, 포함된 Node 버전은 25.2.1입니다. 새 데이터로 시작한 검사에서 실제 이미지 처리, ffmpeg/ffprobe, HTTP·정적 파일 응답과 종료가 모두 통과했습니다. 실행 환경의 루트 경로도 개발 설치와 분리돼 있었고, 이 검사 중 엔진 설치는 수행하지 않았습니다. 증빙은 `.development/runs/release-startup-capc06/result.json`입니다.

2026-10-20 안정화에서는 고정 번들의 Git 줄바꿈 문제까지 수정한 제품 코드로 배포본을 다시 만들었습니다. Windows x64·Node 25.2.1, 파일 4,427개·407,040,794바이트의 manifest 검증과 새 데이터의 독립 기동이 통과했습니다. 이미지 처리·ffmpeg/ffprobe·HTTP 응답을 확인했으며, 사용자 모델·키·등록 폴더를 복사하거나 엔진을 설치하지 않았습니다. 실행한 소스와 배포 경로는 `.development/runs/stabilization-round2-2026-10-20/release-final-build-result.json`, 기동 결과는 같은 폴더의 `release-final-startup-result.json`에 기록했습니다. 이 결과는 전체 테스트나 원격 CI 통과를 뜻하지 않습니다. 제품 소스를 변경하면 배포본을 다시 만들고 이 검증도 다시 수행합니다.

2026-10-21 용량 정리에서는 앞서 검증한 과거 배포본을 포함한 이전 사본 6개의 실행 파일만 제거했습니다. 해당 폴더의 manifest·고지·독립 기동 증빙과 미완성 사본의 고유 소스는 보존하며, 각 폴더의 `PAYLOAD_REMOVED.md`는 그 사본을 더 이상 실행할 수 없음을 표시합니다. 위의 기동 결과는 당시 검증 기록입니다. 현재 온전히 보관한 로컬 배포본은 `.development/releases/AWIW-2026-10-20T17-34-07-007Z-7b350326-109f-4945-ad6c-b9aeca6b801f`이며, 정리 전후 manifest 검증이 통과했습니다. 보관본이 현재 소스의 새 배포를 대신하지는 않습니다. 정확한 제거·보존 범위와 재생성 경로는 `.development/runs/capacity-cleanup-2026-10-21/report.md`에 기록합니다.
