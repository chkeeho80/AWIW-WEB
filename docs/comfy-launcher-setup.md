# Comfy Launcher 초기 설정 구현·검증 기록

작성일: 2026-09-24

## 이번에 바뀐 흐름

Launcher 첫 진입에는 두 가지 선택을 제공합니다.

- **I already have ComfyUI**: 기존 폴더 선택 → 폴더 분석 → 결과 확인 → 등록.
- **I need to install ComfyUI**: 사양 확인 → 공식 설치 방식 안내 → 설치 완료 후 폴더 선택·등록.

새 Comfy 환경을 AWIW가 직접 설치하던 화면은 제거했습니다. 기존 공개 API의 자동 설치 요청도 안내 화면을 이용하도록 응답합니다. Python 환경 생성, Torch 다운로드, 패키지 설치를 이 안내에서 실행하지 않습니다.

등록 여부와 상관없이 자산관리와 프롬프트 등 다른 카테고리는 계속 사용할 수 있습니다. 첫 진입이나 안내를 여는 것만으로 하드웨어 조회·폴더 분석을 시작하지 않습니다.

## 사양 확인과 설치 안내

하드웨어 확인 버튼을 누르면 로컬 백엔드가 운영체제, CPU와 논리 코어 수, RAM, GPU 이름, 확인 가능한 VRAM·드라이버, 선택한 드라이브의 여유 공간을 읽습니다. 설치 위치를 지정하지 않으면 현재 AWIW 실행 폴더가 속한 디스크를 확인하고 실제 확인한 경로를 표시합니다.

Windows에서는 NVIDIA 조회 도구와 시스템 GPU 목록을 조합합니다. 잘못된 VRAM 값이 나올 수 있는 Windows의 AdapterRAM 값을 그대로 사용하지 않습니다. macOS의 통합 메모리도 GPU 전용 메모리로 표시하지 않습니다.

정보를 얻지 못하면 확인되지 않은 것으로 표시합니다. GPU 조회 실패를 GPU 없음 또는 CPU 전용 컴퓨터로 단정하지 않습니다. 일부 조회가 실패해도 이미 확인한 RAM·GPU·디스크 결과는 표시합니다.

추천은 공식 Portable 또는 수동 설치 안내를 고르는 수준입니다. 실제 GPU 이름을 함께 보여주며, 정확한 GPU·드라이버 지원 여부는 공식 안내에서 확인하도록 합니다. CUDA·Python 버전을 제품에 고정하거나 생성 속도·가능 해상도를 보장하지 않습니다.

- [공식 Windows Portable 안내](https://docs.comfy.org/installation/comfyui_portable_windows)
- [공식 수동 설치 안내](https://docs.comfy.org/installation/manual_install)
- [공식 시스템 요구사항](https://docs.comfy.org/installation/system_requirements)

## 기존 폴더 분석·등록

일반 Comfy 루트와 Portable의 바깥 폴더를 구분합니다. 현재 운영체제에 맞는 `.venv`, `venv`, Portable 내장 Python 후보를 찾고 버전·기본 폴더 경로·설치된 커스텀 노드 목록을 확인합니다. Python을 찾지 못하면 직접 지정한 뒤 다시 분석할 수 있습니다.

분석 중 Python이나 배치파일을 실행하지 않습니다. 모델 파일의 내용을 읽거나 자산 전체를 다시 스캔하지 않습니다. 커스텀 노드는 디스크에 설치된 목록이며 실제로 로드에 성공했다는 뜻은 아닙니다.

다른 폴더를 선택하면 이전 폴더의 Python 선택을 재사용하지 않습니다. 등록 직전에 백엔드에서 경로를 다시 확인하고, 동일한 Comfy 폴더의 중복 등록을 막습니다. 등록은 AWIW의 연결 정보만 저장하며 Comfy 실행은 시작하지 않습니다.

## 아직 자동으로 가져오지 않는 정보

- `extra_model_paths.yaml` 등의 존재와 위치는 표시하지만, 내부의 외부 모델·노드 경로를 해석하여 적용하지는 않습니다.
- 발견한 실행 스크립트는 검토용 텍스트로 보여줍니다. 기존 배치파일의 모든 실행 옵션을 자동 적용하지 않습니다.
- 이 단계는 초기 안내·환경 분석·등록에 관한 작업입니다. 기존 Workspace의 카드형 편집기를 실제 Comfy 캔버스로 교체하는 작업과 Console·Updates·Custom Nodes의 본격적인 보완은 포함하지 않습니다.
- 실제 사용자의 Comfy 폴더 등록·실행은 다음 확인 단계입니다. 이 작업 중에는 사용자의 Comfy를 등록하거나 시작하거나 변경하지 않았습니다.

## 검증 결과

- Comfy 관련 테스트 **53개 중 52개 통과, 실패 0개**. Unix의 Python 심볼릭 링크 검사 1개는 Windows에서 제외했습니다.
- 실제 PC의 읽기 전용 사양 조회는 약 1초였습니다. CPU·RAM·NVIDIA GPU·VRAM·디스크를 읽었고, 제한된 시스템 GPU 목록 조회는 부분 조회 실패로 표시했습니다.
- 별도 데이터 폴더와 테스트용 설치 폴더를 사용한 브라우저 확인에서 분석 → 등록 → 새로고침 후 등록 유지까지 확인했습니다. 테스트용 Python 파일은 실행하지 않았습니다.
- 영어·한국어 화면, 폴더 탐색, 하드웨어 추천, 640px 화면에서 가로 넘침 없는 배치를 확인했습니다.
- 실제 사용 화면의 Comfy 등록 목록은 빈 상태로 유지했습니다. 자산·프롬프트 데이터는 초기화하지 않았습니다.

검증 자료: `.development/legacy/test-data/comfy-launcher-setup/tests.log`, `hardware.json`, `01-entry.png`, `02-hardware.png`, `03-inspection.png`, `04-korean-narrow.png`, `05-final-entry.png`.
