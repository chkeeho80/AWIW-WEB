const agents = ['codex', 'claude'];
const intents = ['auto', 'discuss', 'edit'];

function policyError(message, code) {
  return Object.assign(new Error(message), { code, statusCode: 400 });
}

function requestLines(content) {
  let fence = null;
  const lines = String(content || '').split(/\r?\n/).flatMap(line => {
    const value = line.trim();
    const marker = value.match(/^(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = { character: marker[1][0], length: marker[1].length };
      else if (marker[1][0] === fence.character && marker[1].length >= fence.length && !value.slice(marker[1].length).trim()) fence = null;
      return [];
    }
    if (fence || value.startsWith('>')) return [];
    return [value];
  });
  // Strip paired quotes across lines as well: a quoted instruction is still
  // an example when a pasted paragraph wraps before the closing quote.
  return lines.join('\n').replace(/`[^`\n]*`|"[^"]*"|“[^”]*”|‘[^’]*’|(?<![\p{L}\p{N}])'[^']*'(?![\p{L}\p{N}])/gu, ' ').split('\n');
}

const negative = /(?:수정|변경|개선|구현|개발|생성|추가|삭제|제거|설치|적용|반영|교체|이동|정리|업데이트|리팩터링|저장|복구|연결|고치|만들|바꾸|넣|옮기)\s*(?:은?\s*)?(?:하지\s*(?:말|마)|하지는\s*말|하면\s*안|할\s*필요\s*없)|(?:고치|만들|바꾸|넣|옮기)지\s*(?:말|마)|(?:아직|지금은)\s*(?:개발|수정|작업)\s*(?:금지|보류)|\b(?:do\s+not|don['’]t|never|avoid|without)\b[^.!?]*(?:\b(?:change|chang(?:e|ing)|edit(?:ing)?|modif\w*|fix(?:ing)?|implement\w*|writ\w*|delet\w*|remov\w*)\b)/iu;
const hypothetical = /(?:예를\s*들(?:어|면)|가령|만약|(?:라고|라며|라는\s*(?:말|문장|요청))\s*(?:말|하|했|적|보내)|(?:수정|변경|추가|삭제|반영|고쳐|바꿔|만들어|넣어)[^.!?]*(?:면\s*(?:어떻|어떨|되|될|가능)|(?:라는|란)\s*(?:뜻|의미))|\b(?:if\s+(?:i|we|the\s+user|a\s+user|someone|you)\b|for\s+example|suppose\b|hypothetically\b|what\s+if\b))/iu;
const informational = /(?:어떻게|방법|가능(?:한지|해|하니|할까|할지)|할\s*수\s*있|권한(?:이|은)?\s*(?:있|없)|지원(?:해|하니|하는지)|(?:어떤|무슨)\s*뜻|차이(?:가|는)?\s*(?:뭐|무엇))|\b(?:how\s+(?:would|could|can|do|to)|what\s+(?:would|happens|is|are)|(?:are\s+you\s+)?(?:able|capable)\s+(?:to|of)|(?:have|need)\s+(?:the\s+)?permission|can\s+you\s+(?:edit|modify|change|write|create|delete)\s+(?:files?|code|projects?)[?.!\s]*$)/iu;
const koreanAction = /(?:(?:수정|변경|개선|구현|개발|생성|추가|삭제|제거|설치|적용|반영|교체|이동|정리|업데이트|리팩터링|저장|복구|연결)(?:을?\s*)?(?:해\s*(?:줘|주(?:세요|라|실래(?:요)?|시겠(?:어|어요)|면\s*좋겠(?:어|어요))|줄래(?:요)?|줄\s*수\s*있|보자|봐|주세요|(?=[.!?…~]|ㅋㅋ|ㅎㅎ|$))|하(?:자|세요|도록\s*해))|(?:고쳐|만들어|바꿔|넣어|옮겨|붙여)\s*(?:줘|주(?:세요|라|실래(?:요)?|시겠(?:어|어요)|면\s*좋겠(?:어|어요))|줄래(?:요)?|줄\s*수\s*있|보자|봐|주세요|(?=[.!?…~]|ㅋㅋ|ㅎㅎ|$)))(?=$|[\s.!?,~…]|ㅋㅋ|ㅎㅎ)/u;
const scopedUploadAction = /올려\s*(?:줘|주세요|봐|보자|줄래(?:요)?)(?=$|[\s.!?,~…]|ㅋㅋ|ㅎㅎ)/u;
// A named file plus “make/edit it for me?” is a polite action request. Keep
// generic capability questions (“can you edit files?”) and quoted examples out.
const politeArtifactRequest = /(?:\breadme(?:\.[a-z]+)?\b|리드미(?:\s*문서|\s*파일)?|[\w-]+\.(?:[cm]?[jt]sx?|json|css|html|md|py|ya?ml)|(?:마크다운|텍스트|설정)\s*파일)[^.!?\n]{0,80}?(?:(?:수정|변경|작성|저장)해|만들어|고쳐)\s*줄\s*수\s*있을까(?:요)?(?:라는\s*거야)?(?=$|[\s.!?,~…])/iu;
const capabilityFraming = /권한|읽기\s*전용|(?:현재|지금|이|현재의)\s*(?:환경|모드|설정|연결\s*상태)|가능\s*(?:여부|한지)|지원\s*(?:여부|하는지)|할\s*수\s*있(?:는|어)/iu;
// Asking to perform a bounded file-write trial is different from asking
// whether writing is possible. Require a local folder, file operation and an
// execution imperative; “check/tell me if it works” alone is not permission.
const localTrialFolder = /(?:프로젝트|작업|시험|테스트|격리|임시)(?:\s*(?:전용|시험|테스트))?\s*(?:폴더|디렉터리)/u;
const fileWriteTrial = /(?:파일|리드미|\breadme\b)[^.!?\n]{0,160}(?:생성|수정|변경|작성|편집|만들|고치)/iu;
const trialExecution = /(?:^|\s)(?:해|(?:생성|수정|변경|작성|편집|실행|수행|시도)해|만들어|고쳐|테스트(?:를\s*)?해)\s*(?:보고\s*(?:결과(?:를)?\s*)?(?:알려|말해)\s*줘|봐|보자|줘|주세요)(?=$|[\s.!?,~…]|ㅋㅋ|ㅎㅎ)/u;
const englishAction = /(?:^|[,;:]\s*|\b(?:please|(?:can|could|would)\s+you|i\s+(?:want|need|would\s+like)\s+you\s+to|let['’]s|go\s+ahead\s+and)\s+)(?:(?:okay|ok|yes|now|then|also|next)[,\s]+)*(?:please\s+)?(?:fix|change|update|edit|modify|implement|build|create|add|remove|delete|refactor|apply|revise|repair|improve|resolve|replace|adjust|rename|move|install)\b/iu;

// These describe this request as a whole. A later output-format request must
// not turn an investigation-only/no-code request back into file edit access.
const readOnlyRequest = /읽기\s*전용으로\s*(?:조사|검토|분석|확인|논의|진행)|(?:조사|검토|분석|확인|설명|보고|논의)(?:[와과·,/\s]+(?:조사|검토|분석|확인|설명|보고|논의|제안))*(?:만|까지만)\s*(?:해|하(?:고|자|세요)|진행)|(?:^|[.!?\n])\s*(?:(?:please|for\s+now|this\s+time)[,\s]+)*read[- ]only\s+(?:review|investigation|analysis)\b|\b(?:(?:review|investigate|research|discuss|explain|report)\s+only|(?<![\w-])only\s+(?:review|investigate|research|discuss|explain|report))\b/iu;
const projectEditBan = /(?:코드|파일|프로젝트)(?:[·,/와과\s]+(?:코드|파일|프로젝트|설정|권한|연결))*(?:는|은|을|를|의)?\s*(?:수정|변경|편집)(?:은|을|는)?\s*(?:하지\s*(?:말|마)|없이|금지)|\b(?:do\s+not|don['’]t|never)\s+(?:edit|change|modify|write|fix)\s+(?:any\s+|the\s+)?(?:code|files?|project|codebase)\b|\b(?:(?:do\s+not|don['’]t|never)\s+(?:make|perform)\s+|no\s+|without\s+)(?:any\s+)?(?:code|file|project)\s+(?:changes?|edits?)\b/iu;
const unscopedEditBan = /(?:^|[.!?。！？\n,;])\s*(?:(?:이번에는|지금은|아직|당장은|일단|현재는)\s*)?(?:수정|변경|편집|구현|개발|작업)(?:은|는|을|를)?\s*(?:하지\s*(?:말|마)|금지|보류)|(?:^|[.!?\n,;])\s*(?:please\s+)?(?:do\s+not|don['’]t|never)\s+(?:(?:edit|change|modify|implement|develop|write)(?:\s+anything(?:\s+else)?)?|(?:make|perform)\s+(?:any\s+)?(?:changes?|edits?))\s*(?:[.!?\n,;]|$)/iu;
const future = /(?:나중에|추후|언젠가|내일|다음\s*(?:번|에))|\b(?:later|eventually|tomorrow|next\s+time|in\s+the\s+future)\b/iu;
const reportedContinuation = /^(?:라는\s*(?:예시|예|문장|표현)|라는\s*말|라고\s*(?:했|말)|is\s+(?:an?\s+)?(?:example|quote))/iu;
const reportedInstruction = /^(?:the\s+)?(?:reviewer|agent|assistant|user|someone|they|he|she)\s+(?:said|asked|suggested|wrote|requested)\b/iu;
const answerTarget = /(?:답변|응답|대답|설명|요약|개선안|제안(?:서)?|검토\s*(?:결과|의견)|보고서|문장|목록|아이디어)|(?:^|\s)표(?:를|만|도|로|에|$|\s)|\b(?:answer|response|reply|summary|proposal|report|explanation|table|list|wording|sentence|ideas?)\b/iu;
const projectTarget = /(?:파일|프로젝트|레이아웃|사이드바|버튼|선택기|옵션|기능|화면|설정|구현|버그)|\b(?:files?|project|codebase|sidebar|layout|button|selector|option|feature|implementation|bug|readme)\b|(?:[\w-]+\.(?:[cm]?[jt]sx?|json|css|html|md|py|ya?ml))\b/iu;
const namedArtifact = /(?:답변|요약|개선안|보고서|제안서)\s*파일|\b(?:readme|(?:answer|summary|proposal|report)\s+file)\b|(?:[\w-]+\.(?:[cm]?[jt]sx?|json|css|html|md|py|ya?ml))\b/iu;
const projectDestination = /(?:사이드바|화면|버튼|설정|컴포넌트|레이아웃|UI)(?:에서|에)(?!\s*(?:대한|관한|대해))\s*|\b(?:in|to|within|on)\s+(?:the\s+)?(?:sidebar|layout|page|settings|component|UI)\b/iu;

function linkedLocalFileWork(sentence) {
  // "Create/edit the file, then tell me its content/path" is an execution
  // request even when only the final reporting verb has an imperative ending.
  // Keep capability/method questions and reports about already finished work out.
  if (!localTrialFolder.test(sentence) || informational.test(sentence) || /해도\s*(?:되|돼|괜찮)/u.test(sentence)
    || /(?:생성|수정|편집|변경|작성)(?:했|시켰)|만들었|고쳤|바꿨|이미|완료(?:했|된|한)|기록돼|했다(?:고|는)|(?:라면|한다면)|(?:생성|수정|변경|편집)(?:하|시키)면/u.test(sentence)) return false;
  if (/(?:내가|제가|사용자가)[^.!?]{0,100}(?:파일|리드미)[^.!?]{0,60}(?:생성|수정|만들)/u.test(sentence)) return false;
  if (/(?:내가|제가|사용자가)\s*(?:직접\s*)?(?:할|하겠|하니|수행할|만들|생성|수정)/u.test(sentence)
    || /(?:생성|작성|수정|편집|변경|저장)(?:하는|한다는|하라는|시키는|시킨다는|하던|할)\s*(?:절차|설명|예시|문장|답변|방법|과정|원리)/u.test(sentence)) return false;
  const operation = /(?:파일|리드미)[^.!?\n]{0,120}?(?:(?:생성|작성|수정|편집|변경|저장)(?:하(?:고|면서|여)|해(?:서|놓고|두고)|시(?:키(?:고|면서)|켜서))|(?:만들|고치|바꾸)(?:고|면서))/u;
  const report = /(?:결과|내용|문구|경로|주소|파일|상태)[^.!?\n]{0,120}?(?:알려|말해|보여|보고해|공유해|올려)\s*(?:줘|주세요|주라|줄래(?:요)?|봐)(?=$|[\s.!?,~…]|ㅋㅋ|ㅎㅎ)/u;
  const action = operation.exec(sentence);
  return Boolean(action && report.test(sentence.slice(action.index + action[0].length)));
}

function asksForProjectWork(sentence) {
  // Explicitly changing an answer/table/proposal isn't permission to change
  // project files. A named project artifact (e.g. README.md) is different.
  if (answerTarget.test(sentence) && !namedArtifact.test(sentence) && !projectDestination.test(sentence)) return false;
  if (/(?:경로|주소|링크)[^.!?\n]{0,35}올려/u.test(sentence) && !koreanAction.test(sentence) && !englishAction.test(sentence)) return false;
  if (/정리\s*해/u.test(sentence) && !projectTarget.test(sentence)) return false;
  return koreanAction.test(sentence) || englishAction.test(sentence) || projectTarget.test(sentence) && scopedUploadAction.test(sentence);
}

/** A conservative convenience detector; explicit per-message intent remains authoritative. */
export function detectEditRequest(content) {
  if (typeof content !== 'string' || !content.trim()) return false;
  const lines = requestLines(content);
  const request = lines.join('\n');
  if (readOnlyRequest.test(request) || projectEditBan.test(request) || unscopedEditBan.test(request)) return false;
  const sentences = lines.flatMap(line => line.split(/(?<=[.!?。！？])\s+|[。！？]/u)).filter(sentence => sentence.trim());
  return sentences.some((sentence, index) => {
    if (reportedInstruction.test(sentence.trim()) || reportedContinuation.test(sentences[index + 1]?.trim() || '')) return false;
    // A contrast can limit a prohibition to one target. Do not split an
    // unqualified "don't change A and fix B" into a newly allowed action.
    return sentence.split(/\bbut\b/iu).some(contrast => {
      if (!contrast.trim() || negative.test(contrast) || hypothetical.test(contrast) || future.test(contrast)) return false;
      if (linkedLocalFileWork(contrast)) return true;
      if (localTrialFolder.test(contrast) && fileWriteTrial.test(contrast) && trialExecution.test(contrast)
        && (!answerTarget.test(contrast) || namedArtifact.test(contrast) || projectDestination.test(contrast))) return true;
      if (politeArtifactRequest.test(contrast) && !capabilityFraming.test(request) && !/어떻게|방법|가능한지|알려\s*줘|설명해/iu.test(contrast)) return true;
      if (informational.test(contrast)) return false;
      if (scopedUploadAction.test(contrast) && asksForProjectWork(contrast)) return true;
      return contrast.split(/\b(?:and(?:\s+then)?|then)\s+|(?:하고|하면서|그리고)\s*/iu).some(clause => asksForProjectWork(clause.trim()));
    });
  });
}

function directRoleRequest(scope) {
  return requestLines(scope).filter(line => !negative.test(line) && !hypothetical.test(line) && !future.test(line) && !reportedInstruction.test(line)).join('\n');
}

function independentFileTrial(scope) {
  const text = directRoleRequest(scope);
  const each = /각자|각각|각\s*AI|\beach\s+(?:AI|agent|assistant)|\bone\s+for\s+each|\bindependently\b/iu.test(text);
  const local = localTrialFolder.test(text) || /\b(?:project\s+(?:folder|directory)|workspace|test\s+(?:folder|directory))\b/iu.test(text);
  const trial = /시험|테스트|임시|동작|해보고|\b(?:test|trial|temporary|verify)\b/iu.test(text);
  const create = /생성|만들|\bcreat\w*\b/iu.test(text);
  const edit = /수정|변경|편집|\b(?:edit|modif\w*)\b/iu.test(text);
  const file = /파일|\bfiles?\b/iu.test(text);
  const shared = /(?:같은|동일한|공통|공유)\s*(?:\S+\s+){0,2}파일|\b(?:same|shared|common)\b[^.!?\n]{0,40}\bfile\b/iu.test(text);
  return each && local && trial && file && create && edit && !shared && !readOnlyRequest.test(text) && !projectEditBan.test(text);
}

function requestedWriter(scope) {
  const text = directRoleRequest(scope);
  const found = new Set();
  for (const match of text.matchAll(/(?:\b(codex|claude)\b|(코덱스|클로드))\s*(?:가|는|에게|한테|should|must|will)?\s*/giu)) {
    const prefix = text.slice(0, match.index);
    if (/(?:codex|claude|코덱스|클로드)\s*(?:와|과|및|and)\s*$/iu.test(prefix)) continue;
    const tail = text.slice(match.index + match[0].length).split(/(?:codex|claude|코덱스|클로드)|[!?。\n]|\.(?=\s|$)/iu)[0];
    if (asksForProjectWork(tail) && !informational.test(tail) && !reportedInstruction.test(tail.trim())) {
      found.add(/claude|클로드/iu.test(match[0]) ? 'claude' : 'codex');
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

export function canEditTask(task, provider, automatic = false) {
  return task?.authorized === true && (task.editMode === 'independent-trials'
    ? !automatic && task.editAgents?.includes(provider) === true
    : task.editAgent === provider);
}

/** Freeze current user scope; independent trials never authorize peer-driven edits. */
export function resolveTaskPolicy({ content, target = 'both', settings = {}, taskIntent = 'auto' } = {}) {
  if (!intents.includes(taskIntent)) throw policyError('요청 방식을 확인해 주세요.', 'INVALID_TASK_INTENT');
  const scope = typeof content === 'string' ? content : '';
  const requested = taskIntent === 'edit' || taskIntent === 'auto' && detectEditRequest(scope);
  const authorized = requested && settings.permissions?.mode === 'work';
  let editAgent = null;
  if (authorized) {
    const selected = settings.editAgent || 'auto';
    if (!['auto', ...agents].includes(selected)) throw policyError('수정 담당 AI를 확인해 주세요.', 'INVALID_EDIT_AGENT');
    const targeted = target === 'both' ? agents : agents.includes(target) ? [target] : [];
    if (target === 'both' && independentFileTrial(scope)) {
      return { requested, authorized, editAgent: null, scope, intent: taskIntent, editMode: 'independent-trials', editAgents: [...targeted] };
    }
    editAgent = requestedWriter(scope) || (selected === 'auto' ? targeted[0] : selected);
    if (!editAgent || !targeted.includes(editAgent)) {
      throw policyError('설정된 수정 담당 AI를 응답 대상에 포함하거나 수정 담당을 Auto로 바꿔 주세요.', 'EDIT_AGENT_NOT_TARGETED');
    }
  }
  return { requested, authorized, editAgent, scope, intent: taskIntent };
}
