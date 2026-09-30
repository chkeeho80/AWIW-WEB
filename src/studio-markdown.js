import MarkdownIt from './vendor/markdown-it.js';
import { parseStudioImageReference } from './studio-image-reference.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const safeLink = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } };
const galleryId = value => parseStudioImageReference(value)?.id;
const source = markdown => String(markdown ?? '').slice(0, 1024 * 1024).replace(/\r\n?/g, '\n');

// Use the editor's CommonMark dialect in both preview and submitted HTML. Raw
// HTML stays text; only an attached Gallery identity can resolve an image URL.
const markdown = new MarkdownIt('commonmark', { html: false, linkify: false, maxNesting: 64 }).enable('strikethrough');
markdown.validateLink = target => !!galleryId(target) || !!safeLink(target);
markdown.renderer.rules.link_open = (tokens, index) => {
  const token = tokens[index], href = safeLink(token.attrGet('href')), title = token.attrGet('title');
  return href ? `<a href="${escape(href)}" rel="noopener noreferrer nofollow" target="_blank"${title ? ` title="${escape(title)}"` : ''}>` : '<a>';
};
markdown.renderer.rules.image = (tokens, index, options, environment, renderer) => {
  const token = tokens[index], reference = parseStudioImageReference(token.attrGet('src')), id = reference?.id;
  const alt = renderer.renderInlineAsText(token.children || [], options, environment), title = token.attrGet('title');
  const resolved = id ? environment.imageUrl?.(id) : null;
  const url = typeof resolved === 'string' ? /^\/api\/gallery\/images\/[a-zA-Z0-9_-]+\/file$/.test(resolved) ? resolved : safeLink(resolved) : null;
  const size = reference?.width ? ` width="${reference.width}" style="width:${reference.width}px;max-width:100%;height:auto"` : '';
  return url ? `<img src="${escape(url)}" alt="${escape(alt)}"${title ? ` title="${escape(title)}"` : ''}${size} loading="lazy">` : `<span class="studio-missing-image">[Image: ${escape(alt || id || '')}]</span>`;
};

export function renderStudioMarkdown(value, { imageUrl = () => null } = {}) {
  return markdown.render(source(value), { imageUrl }).trimEnd();
}

// Submission must select the same images as the preview, including escaped alt
// text and reference syntax, while ignoring examples inside code or plain text.
export function studioMarkdownImageIds(value) {
  const ids = new Set();
  function visit(tokens) {
    for (const token of tokens) {
      if (token.type === 'image') { const id = galleryId(token.attrGet('src')); if (id) ids.add(id); }
      else if (token.children) visit(token.children);
    }
  }
  visit(markdown.parse(source(value), {}));
  return [...ids];
}

export const STUDIO_TEMPLATES=[
 {
  id:'guide',name:'Practical guide',nameKo:'실전 가이드',
  description:'Explain one outcome with prerequisites, repeatable steps, and a result readers can check.',
  descriptionKo:'준비 사항부터 따라 할 단계, 결과 확인과 문제 해결까지 하나의 목표를 설명합니다.',
  content:`# [Guide title: the result readers will achieve]

[Opening: who this guide is for, the problem it solves, and what the finished result looks like. State the assumed experience level.]

> Replace every bracketed prompt with your own tested information. Remove instructions and sections you do not need before publishing.

## Before you start

- **Tools:** [Application and version you tested; include any required extensions.]
- **Resources:** [Model/version, input files, and where readers can get them.]
- **Starting point:** [What must already be installed or prepared; note hardware requirements only if verified.]

## Follow these steps

1. **Prepare:** [Name the screen or file to open, the action to take, and the state readers should see afterward.]
2. **Configure:** [List the exact settings you changed and explain why each matters. Separate required values from optional choices.]
3. **Run and check:** [Describe the action that produces the result and a visible sign that it worked.]

[Use Insert image to add your own example at the relevant step. Explain what readers should notice; do not rely on the image alone.]

## Check the result

[Describe a successful result and how to compare it with the starting point. Include a failed case if useful.]

- **If [specific symptom] occurs:** [Give the first check and the correction you tested.]
- **Limits and next step:** [State what this method does not cover and one useful variation to try.]
`,
  contentKo:`# [가이드 제목: 독자가 만들게 될 결과]

[누구를 위한 글인지, 어떤 문제를 해결하는지, 완성하면 무엇을 얻게 되는지 설명하세요. 필요한 사전 지식도 적으세요.]

> 대괄호 안의 안내를 직접 확인한 내용으로 바꾸세요. 게시하기 전에 불필요한 안내와 항목을 지우세요.

## 시작 전 준비

- **도구:** [테스트한 프로그램과 버전, 필요한 확장 기능을 적으세요.]
- **자료:** [모델과 버전, 입력 파일, 다운로드 위치를 적으세요.]
- **시작 상태:** [미리 설치하거나 준비할 것을 적으세요. 하드웨어 요구 사항은 확인한 경우에만 기재하세요.]

## 순서대로 따라 하기

1. **준비:** [어느 화면이나 파일을 열어 무엇을 하는지, 완료 후 어떤 상태여야 하는지 적으세요.]
2. **설정:** [직접 바꾼 설정값과 이유를 적으세요. 반드시 필요한 값과 선택 사항을 구분하세요.]
3. **실행과 확인:** [결과를 만드는 동작과 정상 실행을 확인할 기준을 적으세요.]

[해당 단계에서 이미지 삽입으로 직접 만든 예시를 넣으세요. 이미지에서 무엇을 확인해야 하는지도 설명하세요.]

## 결과 확인과 문제 해결

[성공한 결과의 특징과 시작 상태와의 차이를 설명하세요. 도움이 된다면 실패 사례도 함께 적으세요.]

- **[구체적인 증상]이 생긴다면:** [가장 먼저 확인할 항목과 직접 해결한 방법을 적으세요.]
- **한계와 다음 시도:** [이 방법으로 해결되지 않는 부분과 시도해 볼 변형 한 가지를 적으세요.]
`
 },
 {
  id:'release',name:'Model release',nameKo:'모델 릴리스',
  description:'Introduce a model with verified settings, reproducible examples, and clear version changes.',
  descriptionKo:'모델의 용도, 검증한 설정과 예시, 버전 변경 사항을 재현 가능한 형태로 정리합니다.',
  content:`# [Model name] — [Version]

[Describe the model's intended use, the kind of result it helps create, and who will benefit. For an update, lead with the most useful change.]

> Fill brackets with details from this release. Label untested settings as untested instead of presenting them as recommendations.

## What this release does

- **Model and base:** [Type, exact base model, and the release/version link.]
- **Best suited for:** [Two or three specific subjects or styles demonstrated by your examples.]
- **Known limits:** [Situations where results are unreliable, including compatibility restrictions.]

## Settings I tested

- **Environment:** [Application/version, checkpoint, and other required resources.]
- **Activation:** [Exact trigger words and weight you tested, or state that none are required.]
- **Generation:** [Sampler/scheduler, steps, guidance, resolution, and seed for the example below.]
- **Additional processing:** [Upscaling, inpainting, or other changes; say when an example uses them.]

## Reproduce an example

[Insert your own result with Insert image. Add the prompt, negative prompt if used, and any settings that differ from those above. Explain one detail that illustrates the model's behavior.]

## Changes and usage notes

- **Changed:** [What changed from the previous version, or the scope of this first release.]
- **Tradeoff:** [One improvement and any regression observed in your comparison.]
- **Usage and credits:** [Link the actual license/usage terms and credit required resources or contributors.]

[Close with the specific feedback you need and what information readers should include when reporting a problem.]
`,
  contentKo:`# [모델 이름] — [버전]

[모델의 용도, 잘 만드는 결과, 도움이 될 사용자를 소개하세요. 업데이트라면 가장 유용한 변화부터 설명하세요.]

> 이번 릴리스에서 확인한 내용으로 대괄호를 채우세요. 테스트하지 않은 설정은 권장값처럼 쓰지 말고 미검증임을 표시하세요.

## 모델 소개

- **모델과 기반:** [모델 종류, 정확한 기반 모델, 배포 버전 링크를 적으세요.]
- **잘 맞는 용도:** [예시로 보여 줄 수 있는 구체적인 주제나 스타일을 두세 가지 적으세요.]
- **알려진 한계:** [결과가 불안정한 상황과 호환성 제한을 적으세요.]

## 직접 테스트한 설정

- **환경:** [프로그램과 버전, 체크포인트, 필수 리소스를 적으세요.]
- **적용:** [검증한 트리거 단어와 가중치를 적으세요. 필요 없다면 없다고 명시하세요.]
- **생성:** [아래 예시에 사용한 샘플러, 스케줄러, 스텝, 가이던스, 해상도, 시드를 적으세요.]
- **추가 처리:** [업스케일, 인페인팅 등 후처리를 했다면 해당 예시에 표시하세요.]

## 예시 재현하기

[이미지 삽입으로 직접 만든 결과를 넣으세요. 프롬프트, 사용한 경우 네거티브 프롬프트, 위와 다른 설정값을 적으세요. 모델의 특징이 드러나는 부분 한 가지를 설명하세요.]

## 변경 사항과 사용 안내

- **변경점:** [이전 버전과의 차이 또는 첫 릴리스의 범위를 적으세요.]
- **비교 결과:** [개선한 점과 비교 중 발견한 약점을 함께 적으세요.]
- **사용 조건과 크레딧:** [실제 라이선스와 이용 조건을 연결하고 필요한 출처와 기여자를 표시하세요.]

[어떤 피드백을 원하는지, 문제 제보에 어떤 정보를 포함하면 좋을지 적으세요.]
`
 },
 {
  id:'workflow',name:'Workflow walkthrough',nameKo:'워크플로 따라 하기',
  description:'Help readers run a workflow, understand each stage, and diagnose common failures.',
  descriptionKo:'실행에 필요한 파일과 노드부터 단계별 역할, 설정 변경과 오류 해결까지 안내합니다.',
  content:`# [Workflow name: input → output]

[Explain the task this workflow completes, the input readers supply, and the output they should expect. State the application and version you tested.]

> Replace bracketed prompts with your tested setup. Attach the workflow file or link its source; screenshots alone are not enough to run it.

## Prepare the dependencies

- **Workflow file:** [Filename, version/date, and download link or attachment name.]
- **Models:** [Exact model/version and where each file belongs.]
- **Custom nodes:** [Package names, source links, and versions you tested; state if none are needed.]
- **Inputs and hardware:** [Required input type/dimensions and measured hardware use, if available.]

## Understand the path

1. **Input:** [Name the starting node/group, what to load, and any preparation it performs.]
2. **Main processing:** [Explain the central node/group and how its output depends on the input.]
3. **Output:** [Describe where the final result is saved and how to recognize a successful run.]

[Use Insert image for your own workflow overview or result. Match the labels in your explanation to the actual node/group names.]

## Run it, then change one thing

[Give the smallest sequence of actions needed for a first successful run. Record the seed and example settings.]

- **First useful control:** [Setting name, tested starting value, and the effect of changing it.]
- **Common failure:** [Exact symptom/error, likely dependency or input issue, and the fix you verified.]
- **Limits:** [What inputs or tasks are outside this workflow's tested scope.]
`,
  contentKo:`# [워크플로 이름: 입력 → 출력]

[이 워크플로로 수행할 작업, 사용자가 준비할 입력, 예상 결과를 설명하세요. 테스트한 프로그램과 버전도 적으세요.]

> 대괄호를 직접 확인한 환경으로 채우세요. 실행할 수 있도록 워크플로 파일을 첨부하거나 원본 링크를 넣으세요.

## 실행에 필요한 것

- **워크플로 파일:** [파일 이름, 버전이나 날짜, 다운로드 링크 또는 첨부 이름을 적으세요.]
- **모델:** [정확한 모델과 버전, 각 파일을 놓을 위치를 적으세요.]
- **커스텀 노드:** [패키지 이름, 원본 링크, 검증한 버전을 적으세요. 필요 없다면 없다고 명시하세요.]
- **입력과 하드웨어:** [필요한 입력 형식과 크기, 측정한 경우 하드웨어 사용량을 적으세요.]

## 처리 흐름 이해하기

1. **입력:** [시작 노드나 그룹의 이름, 불러올 자료, 수행하는 전처리를 설명하세요.]
2. **핵심 처리:** [중심 노드나 그룹의 역할과 입력에 따라 결과가 어떻게 달라지는지 설명하세요.]
3. **출력:** [결과가 저장되는 위치와 정상 실행을 확인할 기준을 적으세요.]

[이미지 삽입으로 직접 만든 흐름도나 결과를 넣으세요. 설명의 이름을 실제 노드나 그룹 이름과 맞추세요.]

## 첫 실행과 설정 변경

[첫 결과를 얻는 데 필요한 최소 실행 순서를 적으세요. 예시에 사용한 시드와 설정값을 기록하세요.]

- **먼저 바꿔 볼 설정:** [설정 이름, 검증한 시작값, 값을 바꾸면 달라지는 부분을 설명하세요.]
- **자주 생기는 문제:** [정확한 증상이나 오류, 관련 의존성 또는 입력 문제, 직접 확인한 해결책을 적으세요.]
- **한계:** [테스트한 범위를 벗어나는 입력이나 작업을 명시하세요.]
`
 },
 {
  id:'formatting',name:'Formatting reference',nameKo:'서식 사용 예시',
  description:'Try headings, text styles, lists, quotes, links, and code in an editable example.',
  descriptionKo:'제목, 글자 스타일, 목록, 인용, 링크와 코드 서식을 직접 편집하며 확인합니다.',
  content:`# Formatting reference · Heading 1

This is an editable example. Replace it with your article when you are ready, or keep it as a separate practice draft.

## Text styles · Heading 2

Use **bold** for emphasis, *italic* for a subtle note, ~~strikethrough~~ for a correction, and \`inline code\` for a setting or filename.

### A smaller section · Heading 3

Use headings to group ideas. A short paragraph beneath each heading explains what the reader should learn.

## Lists and quotes

- An unordered list groups related points.
- Select text and use the toolbar to change its style.

1. An ordered list shows a sequence.
2. Give each step a concrete action and expected result.

> A quote can highlight a source or an important note. This paragraph is a formatting example, not a quotation from someone else.

## Links and code

[Civitai home](https://civitai.com) is an example link. Replace the label and destination with the source your article needs.

\`\`\`text
[Example code or configuration goes here.]
[Replace these instructions with your own tested content.]
\`\`\`

---

## Images and editing

Place the cursor where an image belongs, choose **Insert image**, and select your own Gallery image. Add a sentence explaining what it shows. This reference includes no images or personal Gallery data.

Try a change, then use **Undo** to reverse it. You can also use the toolbar to experiment with the formatting above.
`,
  contentKo:`# 서식 사용 예시 · 제목 1

직접 편집해 볼 수 있는 예시입니다. 내용을 실제 글로 바꾸거나 연습용 초안으로 따로 보관하세요.

## 글자 스타일 · 제목 2

강조할 부분은 **굵게**, 짧은 주석은 *기울임*, 수정 흔적은 ~~취소선~~으로 표현할 수 있습니다. 설정이나 파일 이름에는 \`인라인 코드\`를 사용하세요.

### 작은 주제 · 제목 3

제목으로 관련 내용을 묶으세요. 제목 아래에 짧은 설명을 넣으면 독자가 무엇을 읽게 될지 알 수 있습니다.

## 목록과 인용

- 순서 없는 목록은 관련 항목을 묶습니다.
- 글자를 선택한 뒤 도구 모음에서 서식을 바꿔 보세요.

1. 번호 목록은 진행 순서를 보여 줍니다.
2. 각 단계에 구체적인 행동과 예상 결과를 적으세요.

> 인용 블록은 출처가 있는 문장이나 중요한 참고 사항을 강조합니다. 이 문단은 다른 사람의 말을 인용한 것이 아닌 서식 예시입니다.

## 링크와 코드

[Civitai 홈](https://civitai.com)은 링크 예시입니다. 글에 필요한 자료의 이름과 주소로 바꾸세요.

\`\`\`text
[이곳에 코드 또는 설정 예시를 넣으세요.]
[안내 문구는 직접 검증한 내용으로 바꾸세요.]
\`\`\`

---

## 이미지와 편집

이미지를 넣을 위치에 커서를 놓고 **이미지 삽입**을 눌러 자신의 Gallery 이미지를 고르세요. 무엇을 보여 주는 이미지인지 설명도 덧붙이세요. 이 예시에는 이미지나 개인 Gallery 데이터가 포함되어 있지 않습니다.

내용을 바꿔 본 뒤 **실행 취소**로 되돌려 보세요. 도구 모음으로 위의 서식을 직접 적용할 수도 있습니다.
`
 }
];
