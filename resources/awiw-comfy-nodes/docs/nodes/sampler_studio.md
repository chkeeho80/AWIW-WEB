# Sampler Studio

ComfyUI 기본 KSampler의 샘플링 경로를 그대로 쓰는 샘플러 노드입니다.
모양과 조작은 기본 노드와 같습니다.

- 노드 위치: `Add Node > Anythingwhatiwant > Sampling > Sampler Studio`
- 입력: `model`, `positive`, `negative`, `latent_image`, 선택형 `seed`, `unconditional_model`, `sigmas`
- 출력: `latent`

## 값

steps, cfg, sampler_name, scheduler, denoise를 노드에 그대로 적습니다. 적힌 값이
실행되는 값입니다.

- **Model Studio와 함께 쓸 때**: 프리셋은 Model Studio에서 고르고, 이 노드의 값이
  함께 바뀝니다. 이 노드에는 preset 줄이 나오지 않습니다.
- **다른 로더와 함께 쓸 때**: 이 노드에 preset 줄이 나옵니다. 고르기만 할 수 있고
  새 프리셋은 Model Studio에서 만듭니다.

## KSampler에 없는 스케줄

scheduler 목록에는 ComfyUI가 별도 노드로 두는 스케줄도 있습니다. 그림 크기는 latent에서
읽습니다. 이 노드들이 없는 ComfyUI에서는 목록에 나오지 않습니다.

| scheduler | 같은 ComfyUI 노드 | 공식 값 |
| --- | --- | --- |
| `flux2` | Flux2Scheduler | Klein 증류판 4스텝·CFG 1, base 20스텝·CFG 5 |
| `ideogram4` | Ideogram4Scheduler (mu 0, std 1.75) | 20스텝·CFG 7 |
| `ideogram4_quality` | Ideogram4Scheduler (mu 0, std 1.5) | 48스텝·CFG 7 |
| `ideogram4_turbo` | Ideogram4Scheduler (mu 0.5, std 1.75) | 12스텝·CFG 7 |
| `ideogram4_6` | Ideogram4Scheduler (mu 1.25, std 2.25, alpha 0.25) | 12스텝·CFG 1 |

`ideogram4` 셋은 공식 워크플로처럼 마지막 30%를 CFG 3으로 만들고 네거티브 글을 쓰지 않습니다.
고르면 노드에 그렇게 표시됩니다.

Ideogram 4의 프롬프트는 JSON으로 씁니다. 보통 문장은 문제없는 내용도 모델이 스스로
"Image blocked by safety filter"라는 회색 그림을 내는 일이 많습니다. 공식 워크플로에서도 같습니다.
Ideogram 4.6은 보통 문장으로도 됩니다.

- `unconditional_model`: 네거티브 쪽을 맡는 두 번째 모델입니다. 선이 없으면 이 샘플러의 모델이
  나온 바로 그 Model Studio의 두 번째 모델을 저절로 받습니다. 두 번째 모델이 없으면 비어 있습니다.
- `sigmas`: 다른 스케줄러 노드의 스텝을 씁니다. 연결하면 steps, scheduler, denoise 줄이 사라집니다.
- Chroma와 Qwen Image처럼 shift가 정해진 모델은 Model Studio가 맞춥니다. 다른 로더를 쓰면
  `ModelSamplingAuraFlow`를 앞에 두라는 안내가 표시됩니다.

프리셋 보관함과 공식 프리셋의 출처는 [Model Studio](model_studio.md)에 있습니다.

## 모델 연결

실제 `model` 선이 있으면 언제나 그 선을 씁니다. 선이 없으면 가까운 범위의 유일한
LoRA Studio, 없으면 유일한 Model Studio의 기본 모델을 무선으로 씁니다. 어느 노드에서
오는지는 입력 이름 옆에 `model · LoRA Studio`처럼 표시됩니다. 후보가 둘 이상이면
임의로 고르지 않습니다. 노드를 우클릭해 `AWIW model ←` 목록에서 고르십시오. 고른 값은
노드·출력 번호·출력 이름까지 워크플로에 저장되며, 그 출력이 사라지면 다른 모델로
조용히 바꾸지 않습니다.

## 시드

`seed` 입력을 연결하면 노드의 시드 줄이 사라지고 연결된 값을 씁니다. 같은 범위에 활성
`Seed Memory`가 하나이고 선이 없으면 무선으로 연결합니다. 시드를 매번 바꾸는 동안에는
마지막 실행 시드가 `last seed` 줄에 표시되고, 누르면 그 시드로 고정합니다.

시드는 브라우저에서 정확히 표현하는 정수 범위
`0..9007199254740991`을 사용합니다. 이 범위의 큰 값도 입력·실행·워크플로 복원에서
잘라내거나 반올림하지 않습니다.
Seed Memory 노드의 별도 `2^50` 실행·히스토리 범위는 그대로 유지합니다.
숫자 기반 브라우저 통신에서 정확성을 확인할 수 없는 더 큰 실행 Seed는 `last seed`에
표시하거나 저장하지 않습니다.

## 실시간 미리보기

`PREVIEW ON`은 ComfyUI의 기본 latent preview callback을 사용합니다.
`PREVIEW OFF`는 중간 latent 이미지를 디코딩하고 브라우저로 보내는 작업만 생략하며
실행 step 진행률은 계속 보고합니다. 전역 preview 설정을 바꾸지 않으므로 다른
샘플러 노드와 동시에 실행되어도 서로 설정을 건드리지 않습니다.

이 값은 최종 latent 결과에 영향을 주지 않습니다.

## 이전 워크플로

예전에 `auto`로 저장한 워크플로는 `values` 줄에 `auto`가 남아 실행할 때 모델에 맞는
값을 고릅니다. `custom`으로 바꾸면 노드에 적힌 값을 씁니다. 예전 `preset` 방식은 노드에
함께 저장된 그때의 값으로 실행합니다.

## 저장과 재현

실행할 때 실제 적용한 값을 함께 전달합니다. `Generation Archive`가 같은 이미지 계보에
있으면 PNG/WebP의 저장용 prompt와 workflow에 그 값을 적으므로, 나중에 프리셋을 바꾸거나
지워도 당시 steps·CFG·sampler·scheduler·denoise를 확인할 수 있습니다.
