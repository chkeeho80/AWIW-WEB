> 외부 저장소의 로컬 조사 근거: 이 문서의 다른 저장소를 가리키는 절대 경로는 조사 당시 개발 PC에서 확인한 소스 위치입니다. AWIW-WEB 배포본에 포함되거나 다른 PC에서 열리는 링크가 아니며, 현재 웹앱의 동작 검증을 대신하지 않습니다.

# 텍스트·값 노드 10종 정밀 조사

조사 대상은 `C:\GitHub\Anythingwhatiwant`의 현재 canonical V3 factory, feature runtime, frontend, 문서와 테스트다. `docs/DEVELOPMENT_CONTRACT.md`를 먼저 읽었다. 소스·실제 라이브러리·모델·ComfyUI 프로세스는 변경하지 않았다. 아래 경로는 모두 이 저장소 기준이며 링크는 절대경로다.

## 이 그룹에서 먼저 판단할 점

- **기본 이미지 생성에는 Prompt Encoder가 핵심이고 Prompt Generator는 선택 기능이다.** Encoder는 받은 CLIP으로 조건을 만든다. Generator의 기본 `generate`는 별도 생성형 텍스트 모델과 ComfyUI `TextGenerate`, 또는 로컬 Ollama를 요구한다. 이미지 모델의 CLIP/T5가 존재한다고 프롬프트 생성도 된다고 볼 수 없다. 클릭 추가 기본값으로 Generator를 무조건 넣으면 모델 준비가 없는 사용자는 실행 전에 막힐 수 있다.
- **텍스트 노드를 추가한다고 모두 앞뒤로 무선 연결되는 것은 아니다.** Encoder의 자동 positive 공급원은 Generator → Multiline 순서이고, Generator의 user 공급원은 Multiline/Cleanup/Combiner/Card 중 작성 체인의 말단이다. Cleanup 입력과 Combiner 입력에는 자동 target 규칙이 없다. 따라서 Cleanup/Card/Combiner를 Encoder 앞에 원클릭 삽입하려면 삽입 동작이 명시적인 링크를 만들거나 기존 계약에 맞는 별도 작성 체인을 구성해야 한다. [무선 target 선언](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:352), [Generator 작성 소스](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:398), [target 목록](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:466)
- **System Prompt Library와 Prompt Card Library의 복원 계약이 다르다.** 전자는 본문 snapshot을 저장한다. 후자는 로컬 보드·카드·revision만 저장하며 라이브러리가 없거나 수정되면 실행을 차단한다. 이미지 메타데이터를 읽어 입력을 채우는 기능은 이 차이를 드러내야 한다.
- **Seed Memory 문서에 실제 V3 동작과 다른 설명이 남아 있다.** 문서는 큐 접수 때 프런트엔드에서 시드를 확정하고 기록한다고 설명하지만, 현재 V3는 백엔드 실행에서 랜덤값을 뽑으며 frontend는 실행 결과 이벤트로 최근 기록을 갱신한다. 구현 오류라고 단정하는 사항이 아니라 문서 갱신 대상이다.

## 1. Prompt Encoder

**목적·입출력.** `Anythingwhatiwant_PromptEncoder`. 필수 `clip: CLIP`; 직렬화된 `positive_prompt`, `negative_prompt`, `negative_mode(normal/zero_out)`, `generator_enabled`; 선택 STRING 소켓 `positive_in`, `negative_in`, `lora_prompt`. 출력 인덱스는 0 `positive: CONDITIONING`, 1 `negative: CONDITIONING`, 2 `positive_text: STRING`, 3 `negative_text: STRING`이다. [V3 스키마](C:/GitHub/Anythingwhatiwant/nodes/prompt_encoder.py:27)

**실행·필수 상태.** 유효한 CLIP의 `tokenize`와 `encode_from_tokens_scheduled`가 필요하다. 외부 입력이 `None`일 때만 로컬 텍스트를 쓰므로 명시적으로 연결된 빈 문자열도 우선한다. positive에는 LoRA 문자열을 붙이고, 그 **동일한 완성 문자열**을 conditioning과 text 출력에 사용한다. `zero_out`은 negative도 먼저 인코딩한 다음 tensor, pooled output, lyrics conditioning을 0으로 만든다. negative 텍스트 자체는 보존한다. 모델 계열을 자동 판정하는 노드가 아니며 negative mode도 명시적으로 설정해야 한다. [실행 분기](C:/GitHub/Anythingwhatiwant/features/PromptEncoder/__init__.py:51), [zero conditioning](C:/GitHub/Anythingwhatiwant/features/PromptEncoder/__init__.py:11)

**저장·프런트엔드.** 로컬 positive/negative 및 모드가 네이티브 입력으로 저장된다. 외부 소스가 사용되어도 로컬 원문은 fallback으로 남는다. 실행 결과에는 `prompt_encoder_effective`로 실제 본문/LoRA/negative를 전달한다. frontend는 Comfy `app/api`, shared V3 panel, live graph, 무선 selection/event 문맥에 의존하므로 독립 웹의 텍스트 편집기 코드처럼 바로 실행할 수 없다. [frontend imports](C:/GitHub/Anythingwhatiwant/web/PromptEncoder/prompt_encoder.js:1), [실제 출력 UI payload](C:/GitHub/Anythingwhatiwant/features/PromptEncoder/__init__.py:86)

**무선·유용 범위.** CLIP은 Model/LoRA의 효과적 CLIP, LoRA 텍스트는 LoRA Studio, positive는 Generator 우선/없으면 Multiline이다. `generator_enabled=false`는 frontend queue wiring을 끄는 설정이다. backend에서 이미 제공된 `positive_in`을 취소하는 스위치로 해석하면 안 된다(실행은 `positive_in`을 우선한다). negative에는 기본 무선 text target이 없다. CONDITIONING 두 출력은 명시된 외부 입력 이름/type으로도 공급하도록 등록되어 있다. 기본 workflow의 공통 프롬프트 입력/실제 사용 텍스트 추적 지점으로 적합하다. [무선 정의](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:237), [입력 우선순위](C:/GitHub/Anythingwhatiwant/features/PromptEncoder/__init__.py:74)

## 2. Prompt Generator + 내부 Finalizer

**목적·입출력.** public `Anythingwhatiwant_PromptGenerator`는 선택 `system_prompt: STRING`, `user_prompt: STRING`, `seed: INT`를 받고 `prompt: STRING` 하나를 출력한다. 저장 입력은 `mode`, `provider`, `clip_name/type/device`, 최대 길이, sampling/temperature/top_k/top_p/min_p/repetition/presence penalty, thinking/template, `seed_value`, strip/trim, 최종 cleanup과 그 규칙들, `ollama_model`이다. 대부분 socketless이며 `seed_value`는 Comfy `control_after_generate`를 갖는다. [V3 입력](C:/GitHub/Anythingwhatiwant/nodes/prompt_generator.py:72), [provider 및 실제 소켓](C:/GitHub/Anythingwhatiwant/nodes/prompt_generator.py:300)

**실행·필수 상태.** `direct`는 사용자 텍스트를 그대로 반환하고 옵션을 켰을 때만 cleanup을 적용하며 provider/model 검사와 로드를 우회한다. `generate/builtin`은 `CLIPLoader → TextGenerate → Anythingwhatiwant_PromptGeneratorFinalize`로 확장한다. 생성형 인코더 초기값은 safetensors 헤더의 architecture를 보고 QWEN3VL_4B→krea2 또는 지원 GEMMA_4→stable_diffusion recipe를 찾는다. 확인된 recipe가 없으면 임의의 CLIP/T5를 고르지 않고 빈 모델 선택을 반환한다. 이는 사용자 설치의 실제 모델 지원을 모두 검증했다는 의미가 아니다. `generate/ollama`는 서버측 prompt AI client를 호출한다. [모델 선택 근거](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:134), [recipe](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:68), [Direct](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:758), [Ollama](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:806), [graph expansion](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:866)

**내부 Finalizer.** `Anythingwhatiwant_PromptGeneratorFinalize`는 public picker용 조작 노드로 취급할 대상이 아니다. 생성 텍스트에서 reasoning을 제거하고 trim, 빈 결과 user fallback, 선택 cleanup을 수행한다. parent locator를 UI payload에 넣어 확장 그래프의 내부 실행 결과가 visible Generator에 귀속되게 하며, parent workflow snapshot을 보정한다. 외부 UI가 실행 이벤트를 단순 node ID만으로 분배하면 결과 미리보기가 누락될 위험이 있다. [내부 스키마](C:/GitHub/Anythingwhatiwant/nodes/prompt_generator.py:359), [finalize](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:625)

**저장.** `awiw_prompt_generator_state.version=1.last_execution`에 최종 value/status/seed/source/cleanup 정보가 저장된다. snapshot의 text는 최대 262,144자다. 결과와 다음 seed 설정은 서로 다른 상태다. [snapshot](C:/GitHub/Anythingwhatiwant/features/PromptGenerator/__init__.py:530), [frontend serialize/configure](C:/GitHub/Anythingwhatiwant/web/PromptGenerator/prompt_generator.js:518)

**무선·유용 범위.** system은 System Prompt Library, user는 Multiline/Cleanup/Combiner/Card 말단, seed는 Seed Memory에서 공급 가능하다. 기본 이미지 생성보다 선택적인 프롬프트 개선 단계에 적합하며, DIRECT는 기존 작성 체인과 Encoder를 연결하는 문자열 전달 용도로도 쓸 수 있다. 단 default는 `generate`이므로 원클릭 추가 시 이 비용과 준비 상태를 구분해야 한다. [무선 규칙](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:398), [기본 mode](C:/GitHub/Anythingwhatiwant/nodes/prompt_generator.py:73)

## 3. Prompt Cleanup

**목적·입출력.** 필수 `text: STRING` 소켓 → `cleaned_text: STRING`. 직렬화 옵션은 `replacement_rules`, match case, whole words, longest first, newline(comma/space/keep), normalize spaces, clean commas, remove invisible, Unicode(NFC/NFKC/off), trim edges. 모델·GPU·전역 라이브러리 없이 동작하는 순수 문자열 변환이다. [스키마](C:/GitHub/Anythingwhatiwant/nodes/prompt_cleanup.py:44)

**실행·저장.** 먼저 cleanup, literal rule 단일 치환, 다시 cleanup을 수행한다. 정규식 편집기가 아니며 검색문자열은 escape해서 처리하고 최대 256규칙/검색문자열 1,024자를 제한한다. malformed rule은 오류다. 조작값은 native widgets에 저장되고 runtime UI는 before/after 길이·치환 수 등의 통계다. 마지막 실제 문자열을 영구 viewer로 저장하는 계약과는 다르다. [변환](C:/GitHub/Anythingwhatiwant/features/PromptCleanup/__init__.py:310), [치환 엔진](C:/GitHub/Anythingwhatiwant/features/PromptCleanup/__init__.py:266), [frontend 실행 상태](C:/GitHub/Anythingwhatiwant/web/PromptCleanup/prompt_cleanup.js:219)

**무선·유용 범위.** output은 Generator user_prompt 후보지만 자신의 필수 `text`를 자동 채우는 target 규칙은 없다. 입력 문자열을 명시 연결하는 삽입 기능이 필요하다. 태그 정리, 복사한 텍스트 정리, 사용자 정의 치환용 선택 단계이며 모델 계열/메타데이터 해석기는 아니다.

## 4. Prompt Combiner

**목적·입출력.** `Anythingwhatiwant_PromptCombiner`. STRING `text_1…text_100`을 V3 Autogrow `texts` 입력으로 받고 최소 두 입력을 노출한다. 출력은 `prompt: STRING`. 설정은 separator(comma/space/newline/custom), custom separator, skip empty 및 Cleanup과 같은 옵션이다. [이름 계약](C:/GitHub/Anythingwhatiwant/nodes/prompt_combiner.py:23), [Autogrow와 실행](C:/GitHub/Anythingwhatiwant/nodes/prompt_combiner.py:148)

**실행·저장.** 이름의 숫자 순서대로 정렬하고 `text_01`, 비문자열, 잘못된 동적 키를 거부한다. 선택적으로 빈 입력을 제외한 후 결합한 문자열 전체를 Cleanup 엔진에 보낸다. 따라서 newline/custom separator도 cleanup 옵션의 영향을 받는다. 저장할 것은 실행 옵션뿐 아니라 **동적 소켓 이름과 링크**다. `texts` dict와 kwargs에서 같은 이름을 중복 제공하면 오류다. [순서·결합·공유 cleanup](C:/GitHub/Anythingwhatiwant/features/PromptCombiner/__init__.py:24)

**필수 상태·무선·유용 범위.** 외부 모델/라이브러리는 필요 없다. output은 Generator user_prompt 후보지만 입력들을 자동 배선하는 target은 없다. 독립 프롬프트 조각들을 순서대로 연결하는 선택 기능에 적합하다. 원클릭 삽입 시 어느 기존 문자열을 `text_1`로 잇는지 UI가 구체적으로 결정해야 한다.

## 5. Multiline Text

**목적·입출력.** `text` native multiline 문자열(기본 빈 값, dynamic prompts 활성, socketless), 선택 `text_in: STRING` → `text: STRING`. 외부 값이 존재하면 빈 문자열도 포함해 외부 값을 출력하고 로컬 원문은 남긴다. 모델이나 라이브러리 없이 쓸 수 있는 기본 작성 노드다. [schema](C:/GitHub/Anythingwhatiwant/nodes/multiline_text.py:27), [runtime](C:/GitHub/Anythingwhatiwant/features/MultilineText/__init__.py:8)

**저장·웹 상태.** native `text`에 로컬 원문, `properties.awiw_multiline_v3_last_execution`에 연결 signature와 확인된 외부 결과를 보관한다. source가 달라진 오래된 실행 결과를 그대로 표시하지 않도록 검사한다. `PROMPTS`/`SAVE` 동작은 기존 Asset Studio route와 prompt handoff 요청/대상/해시 계약에 연결되어 있다. 독립 AWIW-WEB에서 해당 버튼을 단순 복사해도 자동으로 같은 서비스가 생기지는 않는다. [external snapshot](C:/GitHub/Anythingwhatiwant/web/MultilineText/multiline_text.js:205), [handoff 문서](C:/GitHub/Anythingwhatiwant/docs/nodes/multiline_text.md:28)

**무선·유용 범위.** Generator user source이고 Generator가 없는 경우 Encoder positive source다. 자기 `text_in`은 명시 연결이며 별도 무선 target은 없다. 쉬운 workflow의 프롬프트 작성부, 이미지에서 읽은 확인된 문자열을 입력하는 대상 후보로 적합하다. `text`의 dynamic prompt 지원 때문에 저장한 표현식과 실행 시 실제 문자열을 구별해야 한다.

## 6. System Prompt Library

**목적·입출력.** 저장된 시스템 지시문을 선택해 `system_prompt: STRING` 출력. 현 V3 입력은 `prompt_name`, **`prompt_content`**, `prompt_revision` 세 개이고 모두 socketless다. 예전처럼 경로 하나만 넣는 API payload는 canonical 계약이 아니다. [snapshot schema](C:/GitHub/Anythingwhatiwant/nodes/system_prompt_library.py:140)

**실행·필수 상태·저장.** 최초 선택/신규 생성 기본값은 라이브러리에서 readable record를 materialize한다. 그러나 queue validation/execute는 저장된 본문과 nonempty revision 및 UTF-8 1MiB 제한을 검사하고 그 본문을 출력한다. 파일이 삭제되어도 유효 snapshot이면 실행 가능하다. 실행 시 최근 선택 경로를 best-effort로 기록하는 부수효과는 있다. 실제 저장 폴더는 `features/SystemPromptLibrary/prompts`; 최근 값은 `.library_state.json`; UI 저장 API는 optimistic revision 검사를 갖는다. [snapshot validation](C:/GitHub/Anythingwhatiwant/nodes/system_prompt_library.py:80), [execute](C:/GitHub/Anythingwhatiwant/nodes/system_prompt_library.py:179), [파일 위치·제한](C:/GitHub/Anythingwhatiwant/docs/nodes/system_prompt_library.md:48)

**무선·유용 범위.** Generator system_prompt 후보. frontend의 미저장 draft와 실행 output snapshot이 분리되어 있다. 웹에서 “편집 중인 내용”을 queue input에 자동 반영하면 기존 계약을 바꾼다. 기본 이미지 생성에 필수는 아니며 프롬프트 생성의 지시문 preset 기능에 적합하다. [UI 안내/상태](C:/GitHub/Anythingwhatiwant/web/SystemPromptLibrary/system_prompt_library.js:817)

## 7. Prompt Card Library

**목적·입출력.** 보드/카드를 관리하고 선택 카드의 본문을 `text: STRING`으로 출력한다. canonical 입력은 `board_id`, `card_id`, `card_revision`이며 본문 snapshot 입력은 없다. 신규 노드는 최근 카드 또는 첫 가용 카드로 시작한다. browse/edit와 출력의 **Use** 선택은 분리되어 있다. [schema](C:/GitHub/Anythingwhatiwant/nodes/prompt_card_library.py:148), [default 선택](C:/GitHub/Anythingwhatiwant/nodes/prompt_card_library.py:29)

**실행·필수 상태·저장.** 실행 시 실제 로컬 JSON 라이브러리의 board/card를 다시 읽고 revision을 비교한다. 삭제/이동/수정된 카드에 다른 값을 대체하지 않고 명확한 오류를 낸다. canonical execute가 돌려주는 값은 해당 live card content다. 정상 위치는 ComfyUI user directory 아래 `Anythingwhatiwant/PromptCardLibrary/prompt_boards.json`, Comfy 경로 모듈 없을 때 feature data 경로로 fallback한다. 카드 1MiB, 전체 16MiB/128 boards/board당 2,000 cards 제한과 원자적 저장이 있다. [reference resolve](C:/GitHub/Anythingwhatiwant/features/PromptCardLibrary/__init__.py:887), [execute](C:/GitHub/Anythingwhatiwant/nodes/prompt_card_library.py:201), [storage](C:/GitHub/Anythingwhatiwant/features/PromptCardLibrary/__init__.py:50), [제한](C:/GitHub/Anythingwhatiwant/docs/nodes/prompt_card_library.md:105)

**무선·유용 범위.** Generator user_prompt 후보. 참조만 workflow/image에 저장하므로 이미지 파일만 받아 다른 설치에서 즉시 실행할 수 있다는 보장은 없다. 카드 라이브러리 전체를 이미지에 넣지 않는 것은 명시적인 설계다. 웹의 Saved Prompts/카드 선택 기능에 유용하지만 원클릭 사용/메타데이터 채움에서 “로컬 카드 필요”, “revision 변경” 상태를 표시해야 한다. [휴대성 계약](C:/GitHub/Anythingwhatiwant/docs/nodes/prompt_card_library.md:65), [웹 상태 및 API](C:/GitHub/Anythingwhatiwant/web/PromptCardLibrary/prompt_card_library.js:13)

## 8. Seed Memory

**목적·입출력.** `mode(FIXED/RANDOM EACH RUN)`, `seed` → `seed: INT`. 범위는 0…2^50이며 입력 `-1`은 랜덤 sentinel로 허용한다. Comfy의 독립 `control_after_generate`는 false다. 랜덤 모드 또는 -1이면 backend `secrets.randbelow(MAX_SEED+1)`를 한 번 뽑고 연결된 소비자가 같은 값을 받는다. fingerprint는 랜덤일 때 NaN으로 cache reuse를 막는다. [range](C:/GitHub/Anythingwhatiwant/features/SeedMemory/__init__.py:9), [선택 및 schema](C:/GitHub/Anythingwhatiwant/nodes/seed_memory.py:44), [fingerprint/execute](C:/GitHub/Anythingwhatiwant/nodes/seed_memory.py:118)

**저장·필수 상태.** 설정과 최근 최대 다섯 실행 시드를 `awiw_seed_memory_state` 및 frontend history property에 보관한다. 실행 시 actual seed로 API prompt와 workflow metadata를 FIXED 상태로 보정한다. 라이브 랜덤 설정과 이미지 재현용 snapshot은 다른 상태다. frontend 최근 기록은 `onExecuted`에서 갱신하며 WebCrypto는 수동 `NEW FIXED RANDOM`에 쓴다. 모델·파일 라이브러리 의존성이 없다. [serialize](C:/GitHub/Anythingwhatiwant/web/SeedMemory/seed_memory.js:183), [실행 history](C:/GitHub/Anythingwhatiwant/web/SeedMemory/seed_memory.js:258), [수동 랜덤](C:/GitHub/Anythingwhatiwant/web/SeedMemory/seed_memory.js:372)

**무선·유용 범위.** Sampler Studio/Prompt Generator seed의 source다. 재현 seed를 공통 관리하는 기본 workflow 옵션으로 적합하다. API 입력의 64bit seed를 무조건 이 노드 범위로 손실 변환하면 안 되며, 메타데이터에서 수용 범위를 확인해야 한다. 문서의 “큐 접수된 시드” 및 “큐마다 frontend 안전 표본 추출” 설명은 현 실행시점 계약으로 갱신 필요하다. [현재 문서](C:/GitHub/Anythingwhatiwant/docs/nodes/seed_memory.md:9)

## 9. Number Slider

**목적·입출력.** `is_int`, `randomize`, `value`, `min_value`, `max_value`, `precision`, `step` → `number: FLOAT,INT` union. frontend에서 현재 타입을 표시하며 타입 변경 시 비호환 연결만 해제한다. 입력 범위 ±1e9, precision 0…4다. [schema](C:/GitHub/Anythingwhatiwant/nodes/number_slider.py:106), [limits](C:/GitHub/Anythingwhatiwant/features/NumberSlider/__init__.py:12)

**실행·저장.** fixed는 범위와 precision으로 보정한다. random INT는 유효 정수, FLOAT는 precision의 유효 decimal tick 중 균등 추출한다. `step`은 UI 조작 간격이며 랜덤 간격이 아니다. seed가 없는 난수이므로 값 자체를 기록해야 재현할 수 있다. random이면 runtime sidecar `anythingwhatiwant_runtime_v1`에 actual number를 기록한다. Generation Archive가 저장 복사본을 actual fixed로 바꾸는 계약이며 라이브 fixed value는 덮어쓰지 않는다. [실행](C:/GitHub/Anythingwhatiwant/nodes/number_slider.py:47), [sidecar](C:/GitHub/Anythingwhatiwant/nodes/number_slider.py:223), [Archive 계약](C:/GitHub/Anythingwhatiwant/docs/nodes/number_slider.md:49)

**필수 상태·무선·유용 범위.** 모델 의존성은 없다. 현재 wireless provider registry에 Number Slider는 등록되어 있지 않다. 따라서 값을 추가하는 것만으로 cfg/steps 같은 수치 입력에 자동 적용되지 않으며 명시 연결해야 한다. 공용 수치 조절/실험용 선택 노드이고 기본 이미지 workflow에서 각 노드의 로컬 수치를 대체해야 할 필수 요소는 아니다.

## 10. Any Value to Text

**목적·입출력.** 저장된 `last_value: STRING`, 선택 wildcard `source` → `text: STRING`. `is_output_node=True`여서 값 관찰을 실행 종점으로 쓸 수 있다. source가 없는 경우 최근 값을 반환한다. 연결된 source가 있으면 bounded plain text로 변환한다. [schema/execute](C:/GitHub/Anythingwhatiwant/nodes/any_value_to_text.py:41)

**실행·저장.** 객체/배열은 읽기 쉬운 텍스트, tensor는 shape/dtype 요약이다. 최대 262,144자/collection 4,096항목/깊이 8과 개별 leaf 등의 별도 한도가 있다. `awiw_any_value_to_text_state.values.last_value`, native widget, workflow snapshot와 runtime sidecar에 결과를 저장한다. 따라서 원본 객체/이미지/latent를 손실 없이 보존하거나 메타데이터를 역파싱하는 기능으로 사용할 수 없다. [limits/summary](C:/GitHub/Anythingwhatiwant/features/AnyValueToText/__init__.py:22), [stringifier](C:/GitHub/Anythingwhatiwant/features/AnyValueToText/__init__.py:239), [frontend serialize](C:/GitHub/Anythingwhatiwant/web/AnyValueToText/any_value_to_text.js:141)

**필수 상태·무선·유용 범위.** 별도 모델 의존성이 없고 source는 명시 연결한다. text 출력은 wireless provider registry에 등록되어 있으나 일반 작성 체인에서 Generator user/Encoder positive의 기본 후보로 선언되어 있지는 않다. 결과 확인/디버깅용 선택 기능에 적합하다.

## 확인된 문서 차이 및 통합 리스크

| 구분 | 근거 있는 판단 | 웹 통합 시 의미 |
|---|---|---|
| 명확한 문서 차이 | Seed Memory 문서 9/13/19/21행과 실제 backend random/onExecuted history가 다름 | “큐에 넣었다”와 “실제 사용했다”를 분리해야 함 |
| 모델 준비 필요 | Generator generate 기본값, 호환 생성형 encoder를 못 찾으면 빈 선택, loader/type 검증 존재 | 기본 생성 workflow에 강제로 넣지 말고 실제 준비 상태를 보여야 함 |
| 자동 연결 범위 | Encoder positive AUTO는 Generator/Multiline, Cleanup/Combiner 입력 target은 없음 | 모든 노드가 추가 즉시 wire-free로 완성된다고 안내하면 안 됨 |
| 복원 휴대성 | Card는 라이브 reference; System Library는 executable content snapshot | 이미지 채움에서 부족한 로컬 자산과 재선택을 표시 |
| 결과/설정 분리 | Generator last_execution, Seed actual snapshot, Number runtime sidecar | 화면의 현재 NEXT/랜덤 설정과 이미지 actual 값을 구분 |
| 외부 웹 결합 | 이 frontend들은 `/scripts/app.js`, `/scripts/api.js`, Comfy lifecycle/event/graph/DOM panel에 결합 | 순수 엔진/schema는 재사용 가능하지만 UI 모듈은 독립 웹에 바로 import할 수 없음 |
| 모델 계열 처리 | Encoder는 받은 clip에 일반 scheduled encoding 수행, family를 자동 recipe화하지 않음 | 모델 계열별 설정은 모델/샘플링 쪽 recipe와 함께 검증 필요 |

그 외 해당 feature 문서의 핵심 동작은 조사한 코드와 대체로 일치했다. 이 평가는 실제 GPU 생성·브라우저 실사용·전체 node pack release 검증을 의미하지 않는다.

## 실행한 검증

`PYTHONDONTWRITEBYTECODE=1`, 기본 Python 3.13, `python -B -m unittest discover -s tests -p <각 파일>` 방식으로 파일별 분리 실행했다. `tests/_awiw_package.py`는 root product entrypoint를 실행하지 않는 package import root다. CLIP/GraphBuilder는 fake, System/Card 저장은 테스트 TemporaryDirectory를 사용했다. 모델 다운로드·GPU 생성·ComfyUI 시작은 수행하지 않았다.

**Python 합계: 18파일, 179 tests, 실행 통과 102, skip 73, error 4.** error 4는 모두 `test_prompt_generator_behavior.py`가 설치되지 않은 `comfy_api.v0_0_2/latest`를 요청한 `V3APIUnavailableError`다. 나머지 파일은 같은 환경을 skip으로 처리한다. 따라서 이를 전체 V3 통과로 표시하면 안 된다. 이 호스트에서 generator pure runtime 25개는 통과했지만 native V3 클래스 API 검증 4개는 수행 불가였다.

**제한적인 재검증:** 조사 과정에서 확인한 `C:\ComfyUI\venv\Scripts\python.exe`로 같은 Generator behavior 파일만 다시 실행한 결과 **29/29 통과, skip 0, exit 0**이다. 처음의 네 error는 해당 재검증에서 해소되어 현재 고유 테스트 기준으로 확인된 통과는 106, 미실행 skip은 73이다. 다만 이 파일의 pack-loader 검증 중 optional beta57 scheduler 및 AssetStudio/ResourcePulse/UpdateHub import가 `torch` 재import의 `RuntimeError: function '_has_torch_function' already has a docstring` 로그를 남겼다. unittest가 이를 실패로 집계하지 않았으므로 29/29를 “모든 optional service가 정상 로드됨”으로 해석하면 안 된다. ComfyUI 서버를 기동하거나 모델을 실행한 것은 아니다.

| Python 파일 | 총수 | skip | error |
|---|---:|---:|---:|
| test_prompt_encoder.py / test_prompt_encoder_behavior.py | 3 / 13 | 3 / 1 | 0 |
| test_prompt_generator.py / test_prompt_generator_behavior.py | 6 / 29 | 6 / 0 | 0 / 4 |
| test_prompt_cleanup.py / test_prompt_cleanup_behavior.py | 3 / 22 | 3 / 1 | 0 |
| test_prompt_combiner.py / test_prompt_combiner_behavior.py | 3 / 10 | 3 / 1 | 0 |
| test_multiline_text.py | 3 | 3 | 0 |
| test_system_prompt_library.py / test_system_prompt_library_behavior.py | 4 / 22 | 3 / 2 | 0 |
| test_prompt_card_library.py / test_prompt_card_library_behavior.py | 5 / 18 | 2 / 18 | 0 |
| test_seed_memory.py / test_seed_memory_behavior.py | 4 / 12 | 4 / 1 | 0 |
| test_number_slider.py / test_number_slider_behavior.py | 4 / 14 | 4 / 14 | 0 |
| test_any_value_to_text.py | 4 | 4 | 0 |

**Node frontend isolated harness: 9파일 모두 exit 0.** `test_prompt_encoder_v3_panel_features_frontend.mjs`, `test_prompt_generator_v3_panel_features_frontend.mjs`, `test_text_nodes_v3_panels_frontend.mjs`, `test_system_prompt_library_panel_frontend.mjs`, `test_prompt_card_library_frontend.mjs`, `test_prompt_card_library_interaction_frontend.mjs`, `test_prompt_card_library_races_frontend.mjs`, `test_control_value_v3_panels_frontend.mjs`, `test_prompt_handoff_frontend.mjs`를 실행했다. wrapper가 다른 suite를 재수입하는 경우가 있으므로 독립 assertion 개수로 합산하지 않았다. DOM stub에서 상태 보존·수정·revision race·실행 결과·handoff 경로를 확인한 결과이며 실제 ComfyUI 브라우저 smoke 결과는 아니다.

