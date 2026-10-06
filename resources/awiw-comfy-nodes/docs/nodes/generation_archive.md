# Generation Archive

최종 `IMAGE`를 PNG, JPEG, WebP 중 하나로 저장하면서, 그 이미지가 실제로 거쳐 온 상류 노드만 추적해 생성 정보를 함께 기록하는 저장 노드입니다.

이 노드는 특정 Image Saver 확장에 기대지 않습니다. ComfyUI가 실행 시 전달하는 `PROMPT`, `DYNPROMPT`, `EXTRA_PNGINFO`, 현재 노드 ID를 이용해 연결된 이미지의 계보를 직접 검사하고 Pillow로 선택한 형식을 저장합니다. `DYNPROMPT`를 함께 사용하므로 실행 중 확장된 서브그래프 노드도 현재 실행 그래프에 존재하면 추적 대상에 포함됩니다. KJNodes 계열의 `SetNode`/`GetNode`처럼 화면에서는 이름으로 이어지지만 실제 링크가 없는 연결도 워크플로 정보에서 짝을 확인해 이미지 계보를 이어서 추적합니다.

Model Studio는 연결된 MODEL 출력 번호를 구분합니다. 보조 모델 출력에 별도 diffusion 모델이 설정되어 있으면 그 파일을, 별도 모델이 없으면 실제 실행과 같은 기본 모델을 기록합니다. Model Studio가 이동한 파일명을 현재 목록에서 유일하게 복구하는 경우에는 복구한 이름으로 기록합니다. 같은 이름의 후보가 여러 개면 추측하지 않고 경고를 남깁니다. checkpoint와 diffusion 해시는 각각 해당 종류의 폴더에서만 찾습니다.

기본 `SamplerCustomAdvanced`는 연결된 `BasicGuider`, `CFGGuider`, `DualModelGuider`의 모델과 conditioning을 추적합니다. 기록의 대표 모델은 conditional 모델이며, 원본 workflow에는 다른 모델 연결도 보존됩니다. negative conditioning을 사용하지 않는 기본 guider는 빈 negative 문자열로 기록하고, 알 수 없는 guider 경로나 순환 연결은 미확인 상태로 남깁니다.

## 사용법

1. 최종 이미지 출력선을 `images`에 직접 연결하거나 `Image source`에서 저장할 IMAGE 출력을 선택합니다. 직접 연결한 선이 언제나 우선합니다.
2. 무선 후보가 하나뿐이면 `AUTO`가 그 출력을 사용합니다. 후보가 여러 개면 임의로 고르지 않고 `CHOOSE` 상태로 대기하며, 다른 워크플로 노드는 그대로 실행됩니다.
3. 샘플러가 하나라면 `Primary sampler`는 `Auto`로 둡니다.
4. 이미지 계보에 샘플러가 여러 개라면 저장 전에 실제 생성 정보를 대표할 샘플러를 선택합니다.
5. `configure`에서 PNG, JPEG, WebP와 형식별 품질을 선택합니다.
6. LoRA Manager가 최종 positive 문자열에 `<lora:name:weight>` 태그를 붙인다면 기본값 그대로 두어 실제 LoRA 파일을 찾고 Resources용 해시로 변환합니다. 강도 배지가 필요할 때만 `LoRA strength`를 켭니다.
7. 워크플로를 실행하면 ComfyUI의 `output/` 아래에 선택한 형식으로 저장됩니다.

`Image source` 목록에는 실제 `IMAGE` 출력을 가진 노드만 나타나며 Set/Get 릴레이 노드는 제외됩니다. 선택할 이미지가 없거나 여러 후보 중 아무것도 고르지 않았다면 이 저장 노드만 `idle`로 끝나고 파일은 만들지 않습니다.

캔버스 노드를 작게 유지하기 위해 ComfyUI 기본 이미지 미리보기 영역은 만들지 않습니다. 저장된 파일 자체와 메타데이터에는 영향이 없습니다.

기본 경로는 다음과 같습니다.

```text
Anythingwhatiwant/YYYY-MM-DD/HHmmss_Generation.png
```

한 장을 저장할 때는 `Filename prefix`로 만든 이름 뒤에 선택한 `.png`, `.jpg`, `.webp`만 붙으며, ComfyUI식 `_00001_` 카운터는 추가하지 않습니다. 프리픽스 끝에 지원 형식의 확장자가 이미 있으면 중복하지 않고 현재 선택한 확장자로 바꿉니다. 같은 이름이 이미 있으면 기존 파일을 덮어쓰지 않고 새 파일에 `_2`, `_3`을 붙입니다. 따라서 같은 초에 원본용과 보정 결과용 저장 노드가 함께 실행되어도 두 결과가 모두 남습니다. 한 실행에서 이미지가 여러 장일 때도 첫 장은 그대로 저장하고 추가 장에 `_2`, `_3`을 붙입니다. 프리픽스에 `%batch_num%`을 직접 넣으면 자동 배치 표기 대신 그 위치에 0부터 시작하는 배치 번호를 사용합니다.

## 기록하는 정보

설정에 따라 다음 정보를 기록합니다.

- PNG: `prompt`, `workflow`, 기타 `EXTRA_PNGINFO`, `parameters`, `anythingwhatiwant_generation_archive` 텍스트 청크
- WebP: ComfyUI가 읽는 EXIF `prompt`/`workflow`, A1111/Civitai 계열의 EXIF `UserComment`, 버전형 아카이브 JSON
- JPEG: 호환 EXIF `prompt`/`workflow`와 `UserComment`를 기록할 수 있지만, stock ComfyUI의 드래그 앤 드롭 워크플로 복원 형식은 아닙니다. EXIF 전체가 64 KiB를 넘으면 픽셀 저장과 Civitai용 `UserComment`를 우선하고 전체 워크플로 태그를 생략합니다.

정규화 JSON에는 가능한 범위에서 다음을 기록합니다.

- positive / negative prompt
- model 파일명
- model/LoRA 파일의 전체 SHA-256과 Civitai AutoV2 해시
- LoRA 이름과 model/clip 강도
- 최종 positive prompt에서 발견한 LoRA 태그의 원문, 실제 파일 매칭 상태와 파일명
- seed, steps, CFG
- sampler, scheduler, denoise
- 실제 저장 이미지의 width / height
- 후보 샘플러와 선택된 주 샘플러
- 확정하지 못한 값과 그 이유

## 정확성 원칙

전체 워크플로에서 이름이 비슷한 값을 검색하지 않습니다. `images` 연결에서 역방향으로 올라간 노드만 후보로 사용합니다.

상류 샘플러가 여러 개면 임의로 마지막 샘플러를 고르지 않고 선택을 요구합니다. 선택한 샘플러가 현재 이미지 계보 밖에 있거나 삭제된 경우에도 다른 값을 대신 고르지 않습니다.

메타데이터 해석 오류 때문에 생성한 픽셀까지 잃지 않도록, 이 경우 선택한 이미지 형식과 원본 `prompt`/`workflow`, 오류가 적힌 버전형 JSON은 가능한 범위에서 저장합니다. 다만 잘못된 정보로 오해할 수 있는 Civitai용 `parameters`는 넣지 않으며 패널에 `PIXELS · metadata error` 상태를 표시합니다. 주 샘플러를 올바르게 선택한 뒤 다시 실행해야 완전한 생성 정보가 기록됩니다.

`PROMPT`는 실행 전 입력 그래프이지 모든 노드의 실제 출력 기록은 아닙니다. 다음과 같은 값은 정적으로 정확히 복원할 수 없을 수 있습니다.

- Ollama/LLM 노드가 이번 실행에서 생성한 최종 문자열
- 런타임 스냅샷 규격을 지원하지 않는 다른 랜덤 노드가 이번 실행에서 뽑은 값
- 내부 계산 결과만 출력하고 입력값으로 결과를 남기지 않는 커스텀 노드

이런 값을 추측해서 잘못 기록하지 않고 `UNRESOLVED_RUNTIME`으로 표시합니다. `Anythingwhatiwant`의 `Number Slider`는 실제 RANDOM 값을, `Sampler Studio`는 AUTO/PRESET에서 확정된 실제 샘플링 설정을 실행 중 전달합니다. 이 노드는 자기 IMAGE 계보에 해당하는 값만 저장용 스냅샷에 반영합니다. 최종 positive/negative 문자열이 동적으로 생성된다면 선택 입력 슬롯에 그 문자열을 직접 연결하면 정확한 실행값이 우선 기록됩니다.

최종 positive 문자열의 `<lora:name:model_strength>` 또는 `<lora:name:model_strength:clip_strength>` 태그도 검사합니다. 태그에는 보통 확장자와 하위 폴더가 없으므로 ComfyUI의 실제 `loras` 파일 목록에서 정확한 상대 경로, 확장자를 제외한 상대 경로, 유일한 basename 순서로 찾습니다. 같은 이름의 파일이 여러 폴더에 있거나 파일을 찾지 못하면 잘못된 해시를 추측하지 않습니다. 이 경우 태그를 그대로 남기고 패널에 경고합니다.

`LoRA tags`가 `OFF`이면 정상적으로 파일과 해시를 찾은 태그만 Civitai용 표시 프롬프트에서 제거하고, `ON`이면 가중치를 포함한 원문을 유지합니다. ComfyUI의 원본 `prompt`/`workflow`와 정규화 아카이브 JSON에는 어느 설정에서도 실제 최종 문자열을 그대로 보존하므로 워크플로 재현 정보는 사라지지 않습니다.

## 설정

- `Filename prefix`: 저장 하위 경로와 파일명 앞부분
- `Image format`: `PNG`, `JPEG`, `WEBP`
- `PNG compression`: 항상 무손실입니다. `0`은 가장 빠르고 파일이 큰 쪽, `9`는 더 느리고 파일이 작은 쪽입니다.
- `JPEG quality`: `1`부터 `100`. 기본 `95`이며 RGBA 입력은 흰색 배경에 합성한 RGB 4:4:4 JPEG로 저장합니다.
- `WebP quality`: 손실 모드에서는 시각 품질, 무손실 모드에서는 압축 노력입니다. 둘 다 `0`부터 `100`이며 기본은 `95`입니다.
- `LOSSY / LOSSLESS`: WebP의 손실·무손실 모드 전환
- `Workflow JSON`: `prompt`, `workflow`, 기타 ComfyUI 정보를 보존. ComfyUI 안으로 다시 끌어 워크플로를 복원하려면 PNG 또는 WebP를 사용해야 합니다. 이미지 생성 계보에 있는 `Number Slider`가 RANDOM이었다면 저장용 복사본만 실제 실행값의 FIXED 상태로, `Sampler Studio`가 AUTO/PRESET이었다면 실제 적용된 설정의 CUSTOM 상태로 고정합니다.
- `Civitai parameters`: 호환용 `parameters` 텍스트를 기록
- `LoRA tags`: 기본은 `OFF`. `OFF`이면 해시화에 성공한 `<lora:...>` 태그를 Civitai에 보이는 positive prompt에서 숨기고, `ON`이면 가중치를 포함한 태그 원문도 함께 유지합니다. Resources 연결과 강도 배지에는 영향을 주지 않습니다.
- `LoRA strength`: 기본은 `OFF`. `OFF`이면 전체 SHA-256을 `Hashes`에 기록해 Civitai Resources 연결만 유지하고 강도 배지는 표시하지 않습니다. `ON`이면 AddNet 호환 메타데이터에 전체 SHA-256과 실제 model 강도를 기록해 `0.8` 같은 값을 정확히 표시합니다. `LoRA tags`와 독립적으로 켜고 끌 수 있습니다.

파일명에는 다음 토큰을 사용할 수 있습니다.

- `%date%`, `%date:yyyy-MM-dd%`
- `%time`, `%time%` — Image Saver 호환 기본 형식 `YYYY-MM-DD-HHmmss`
- `%time:HH-mm-ss%`
- `%time_format<%Y%m%d_%H%M%S>` — Python `strftime` 형식
- `%seed%`
- `%model%`
- `%sampler%`, `%scheduler%`
- `%width%`, `%height%`

## 형식별 범위

PNG는 항상 무손실이며 큰 워크플로도 가장 안정적으로 보존합니다. WebP는 손실·무손실을 모두 지원하고 ComfyUI 워크플로와 Civitai용 `UserComment`를 함께 넣습니다. 이 두 형식은 stock ComfyUI의 워크플로 재로딩 대상입니다.

런타임 스냅샷은 노드 ID와 이미지 계보로 제한합니다. 현재 작업 중인 워크플로와 다른 저장 분기는 바꾸지 않으며, 전달에 사용한 임시 데이터도 이미지 메타데이터에 남기지 않습니다. 현재 지원하는 Set/Get 연결도 이미지 계보에 포함해 추적합니다.

JPEG도 작은 `prompt`/`workflow`를 EXIF에 넣지만 stock ComfyUI가 JPEG에서 워크플로를 다시 불러오지는 않습니다. 또한 EXIF의 65,533바이트 제한을 넘으면 저장 자체를 실패시키지 않고 먼저 전체 워크플로, 그다음 버전형 아카이브 JSON을 생략합니다. 최종 `UserComment` 자체도 한도를 넘는 극단적으로 긴 프롬프트라면 모든 EXIF를 생략하고 픽셀만 저장하며 패널에 경고합니다. 워크플로 복원이 중요하면 PNG 또는 WebP를 사용해야 합니다.

노드 안의 대형 이미지 미리보기, 자동 폴더 분류, 임의 EXIF 편집 같은 종합 Image Saver 기능은 포함하지 않습니다.

`Civitai parameters`가 켜져 있으면 추적한 모델과 LoRA 파일, 그리고 최종 positive prompt의 LoRA 태그와 일치하는 파일을 ComfyUI의 `checkpoints`, `diffusion_models`, `loras` 경로에서 찾아 전체 SHA-256을 계산합니다. 첫 저장은 큰 모델 파일을 한 번 읽기 때문에 시간이 더 걸릴 수 있지만, 이후에는 파일 크기와 수정 시각을 확인하는 영구 캐시를 재사용합니다. 모든 형식에 호환용 `Model hash`와 전체 SHA-256 기반 `Hashes`가 기록되며, Civitai에 정확히 같은 파일 버전이 등록되어 있다면 업로드 시 Resources와 대조할 수 있습니다. 같은 이름의 다른 파일이거나 Civitai에 등록되지 않은 파일은 해시가 있어도 Resources로 연결되지 않습니다.

LoRA에는 `Lora hashes`를 기록하지 않습니다. Civitai는 이 항목에 별도 가중치가 없으면 강도를 기본값 `1`로 해석할 수 있기 때문입니다. `LoRA strength`가 `OFF`이면 `Hashes`만으로 Resources를 연결해 강도 배지를 숨기고, `ON`이면 AddNet 호환 항목에 각 LoRA의 전체 SHA-256과 실제 `strength_model`을 함께 기록합니다. model 강도와 clip 강도가 서로 다를 때 Civitai에 표시되는 값은 model 강도이며, 정규화 아카이브 JSON에는 두 값 모두 그대로 보존됩니다.

`LoRA tags`는 Civitai용 positive prompt에 태그 원문을 남길지 여부만 정하고, `LoRA strength`는 Resources의 강도 배지만 정합니다. 따라서 태그를 숨긴 채 강도만 표시하거나, 태그를 남긴 채 강도 배지는 숨기는 조합도 사용할 수 있습니다.

ComfyUI를 `--disable-metadata`로 실행하면 전역 정책을 존중해 선택한 형식의 픽셀만 저장하고 메타데이터는 넣지 않습니다.
