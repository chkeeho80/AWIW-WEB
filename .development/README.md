# 로컬 개발 자료 보관 위치

이 폴더는 실험 파일·검증 로그·시험용 데이터·스크린샷·자료 목록·복구용 보관본·배포 결과를 모아 두는 공통 위치입니다. 내용은 제품 소스가 아니며 제품에 포함해 배포하지 않습니다. 이 폴더에서 Git으로 관리하는 파일은 이 README뿐입니다.

- `runs/`: 임시 시험 자료와 테스트 로그
- `benchmarks/`: 성능 시험 자료와 보고서
- `scratch/`: 로컬 실험 자료
- `fixtures/`: 개발 검증용 실행 환경
- `legacy/{tmp,test-data,codex-temp}/`: 보존한 과거 실험 자료와 증빙
- `inventories/`: 사용자 파일 내용을 포함하지 않는 경로 분류 목록
- `relocations/`: 지정한 폴더의 이동 기록·파일 해시·복구용 검증 기록
- `archives/`: 되돌릴 수 있는 정리 기록과 원본 복구용 복사본
- `cache/`: 해당 버전의 Node 배포 라이선스를 포함한 빌드용 다운로드
- `releases/`: 보관 배포본과 과거 배포 검증 기록. 실행 파일 정리 여부는 내부 README와 각 폴더의 `PAYLOAD_REMOVED.md`에서 확인

제품·사용자 데이터는 `.awiw-data` 또는 설정된 AWIW 데이터 폴더에, 생성 결과는 `output/comfy`에 보관합니다. 설치된 실행 엔진은 `runtimes` 아래에 둡니다. 앱이 관리하는 Comfy는 `runtimes/native/ComfyUI`, 로컬 AI 실행 파일과 다운로드는 `runtimes/local-ai`에 있습니다. 이 위치들은 개발 실험 자료가 아닙니다.

과거 루트의 `.tmp`, `.test-data`, `.codex-temp`는 `legacy/` 안으로 옮겼으며, 문서와 검증 스크립트의 참조 경로도 갱신했습니다. 설치 확인용 실행 환경은 `fixtures/managed-comfy-smoke`에, 실행 환경 폴더 이름 변경 실험은 `scratch/runtime-rename-probes`에 보관합니다. 개발 자료의 내용은 보존했으며, 사용자 데이터베이스·모델이나 외부 Comfy 설치를 가져오거나 옮기지는 않았습니다. 제품 실행 환경의 루트에는 현재 `native/`와 `local-ai/`만 있습니다.

정리 전에는 `node tools/development-artifacts.mjs inventory`로 자료 목록을 확인합니다. `archive` 명령은 이동 가능하고 다른 곳에서 참조하지 않는 자료만 옮깁니다. 먼저 검증된 복구용 복사본과 파일 목록을 만들며, 자료를 삭제하지 않습니다.

명시적으로 선택한 과거 개발 폴더와 개발 검증용 실행 환경은 `plan-relocation`으로 대상을 확인한 뒤 `relocate`로 옮깁니다. 이동하기 전에 모든 원본 파일과 폴더를 기록하고, 이동 후에는 같은 해시로 목적지의 내용을 확인합니다. 이 저장소 안에서 기존 폴더를 옮기는 작업이므로 대형 시험용 실행 환경을 별도로 복제하지 않습니다.

```powershell
node tools/development-artifacts.mjs plan-relocation
node tools/development-artifacts.mjs relocate
node tools/development-artifacts.mjs restore-relocation .development/relocations/RELOCATION/manifest.json
```

복구할 때도 선택된 자료 전체를 먼저 검증합니다. 원래 위치에 다른 파일이나 폴더가 있거나 내용이 바뀌었으면 복구를 거부합니다. `archives/`에는 복구용 복사본을 사용하는 별도 기록을 보관하고, `relocations/`에는 기존 폴더 전체를 옮긴 기록을 보관합니다.

이번 정리를 완료한 기록은 `relocations/2026-10-06T06-57-37-477Z-a1ed0b8f-2fc3-43f7-b56a-09fb2b5d1ac1/manifest.json`입니다. 이동 후 경로·해시·보존 여부 확인은 `runs/folder-consolidation-result.json`, 실제 실행 환경의 상태 확인은 `runs/folder-cleanup-live-check.json`에 기록돼 있습니다.

2026-10-21 용량 정리는 [작업 기록](runs/capacity-cleanup-2026-10-21/report.md)과 [파일별 계획](runs/capacity-cleanup-2026-10-21/exact-deletion-plan.json)에 남깁니다. 사용하지 않는 미완료 다운로드, 활성 사본과 해시가 같은 시험 모델, 이전 배포본의 실행 파일을 정리하며 기존 manifest·검증 기록·복구 원본은 보존합니다. 기존 증빙 폴더의 이름과 상대 링크는 유지합니다.

새 작업은 `runs/<작업명>/` 안에서 필요한 하위 폴더(`reports`, `downloads`, `outputs`, `fixtures`)만 만들어 모읍니다. 모델을 계속 사용할 때는 제품 실행 환경의 사본을 보존 대상으로 명시하고, 시험 사본을 지울 때 연결된 자산 기록을 함께 확인합니다. `archive`는 복구용 복사본을 추가하는 명령이므로 디스크 용량을 줄이는 명령으로 사용하지 않습니다.
