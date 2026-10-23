const agents = ['codex', 'claude'];
const intents = ['auto', 'discuss', 'edit'];

function policyError(message, code) {
  return Object.assign(new Error(message), { code, statusCode: 400 });
}

function requestLines(content) {
  let fence = null;
  return String(content || '').split(/\r?\n/).flatMap(line => {
    const value = line.trim();
    const marker = value.match(/^(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = { character: marker[1][0], length: marker[1].length };
      else if (marker[1][0] === fence.character && marker[1].length >= fence.length && !value.slice(marker[1].length).trim()) fence = null;
      return [];
    }
    if (fence || value.startsWith('>')) return [];
    // Quoted commands and code are examples, not current user instructions.
    return [value.replace(/`[^`]*`|"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|(?<![\p{L}\p{N}])'[^'\n]*'(?![\p{L}\p{N}])/gu, ' ')];
  });
}

const negative = /(?:수정|변경|개선|구현|개발|생성|추가|삭제|제거|설치|적용|반영|교체|이동|정리|업데이트|리팩터링|저장|복구|연결|고치|만들|바꾸|넣|옮기)\s*(?:은?\s*)?(?:하지\s*(?:말|마)|하지는\s*말|하면\s*안|할\s*필요\s*없)|(?:고치|만들|바꾸|넣|옮기)지\s*(?:말|마)|(?:아직|지금은)\s*(?:개발|수정|작업)\s*(?:금지|보류)|\b(?:do\s+not|don['’]t|never|avoid|without)\b[^.!?]*(?:\b(?:change|chang(?:e|ing)|edit(?:ing)?|modif\w*|fix(?:ing)?|implement\w*|writ\w*|delet\w*|remov\w*)\b)/iu;
const hypothetical = /(?:예를\s*들(?:어|면)|가령|만약|(?:라고|라며|라는\s*(?:말|문장|요청))\s*(?:말|하|했|적|보내)|(?:수정|변경|추가|삭제|반영|고쳐|바꿔|만들어|넣어)[^.!?]*(?:면\s*(?:어떻|어떨|되|될|가능)|(?:라는|란)\s*(?:뜻|의미))|\b(?:if\s+(?:i|we|the\s+user|a\s+user|someone|you)\b|for\s+example|suppose\b|hypothetically\b|what\s+if\b))/iu;
const informational = /(?:어떻게|방법|가능(?:한지|해|하니|할까|할지)|할\s*수\s*있|권한(?:이|은)?\s*(?:있|없)|지원(?:해|하니|하는지)|(?:어떤|무슨)\s*뜻|차이(?:가|는)?\s*(?:뭐|무엇))|\b(?:how\s+(?:would|could|can|do|to)|what\s+(?:would|happens|is|are)|(?:are\s+you\s+)?(?:able|capable)\s+(?:to|of)|(?:have|need)\s+(?:the\s+)?permission|can\s+you\s+(?:edit|modify|change|write|create|delete)\s+(?:files?|code|projects?)[?.!\s]*$)/iu;
const koreanAction = /(?:(?:수정|변경|개선|구현|개발|생성|추가|삭제|제거|설치|적용|반영|교체|이동|정리|업데이트|리팩터링|저장|복구|연결)(?:을?\s*)?(?:해\s*(?:줘|주(?:세요|라|실래(?:요)?|시겠(?:어|어요)|면\s*좋겠(?:어|어요))|줄래(?:요)?|줄\s*수\s*있|보자|봐|주세요|(?=[.!?…~]|ㅋㅋ|ㅎㅎ|$))|하(?:자|세요|도록\s*해))|(?:고쳐|만들어|바꿔|넣어|옮겨|붙여)\s*(?:줘|주(?:세요|라|실래(?:요)?|시겠(?:어|어요))|줄래(?:요)?|줄\s*수\s*있|보자|봐|주세요|(?=[.!?…~]|ㅋㅋ|ㅎㅎ|$)))(?=$|[\s.!?,~…]|ㅋㅋ|ㅎㅎ)/u;
const englishAction = /(?:^|[,;:]\s*|\b(?:please|(?:can|could|would)\s+you|i\s+(?:want|need|would\s+like)\s+you\s+to|let['’]s|go\s+ahead\s+and)\s+)(?:(?:okay|ok|yes|now|then|also|next)[,\s]+)*(?:please\s+)?(?:fix|change|update|edit|modify|implement|build|create|add|remove|delete|refactor|apply|revise|repair|improve|resolve|replace|adjust|rename|move|install)\b/iu;

/** A conservative convenience detector; explicit per-message intent remains authoritative. */
export function detectEditRequest(content) {
  if (typeof content !== 'string' || !content.trim()) return false;
  return requestLines(content).some(line => line.split(/(?<=[.!?。！？])\s+|[。！？]/u).some(sentence => {
    if (!sentence.trim() || negative.test(sentence) || hypothetical.test(sentence) || informational.test(sentence)) return false;
    return koreanAction.test(sentence) || englishAction.test(sentence);
  }));
}

/** Freeze the user's current request and a single writer; peer messages never expand it. */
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
    editAgent = selected === 'auto' ? targeted[0] : selected;
    if (!editAgent || !targeted.includes(editAgent)) {
      throw policyError('설정된 수정 담당 AI를 응답 대상에 포함하거나 수정 담당을 Auto로 바꿔 주세요.', 'EDIT_AGENT_NOT_TARGETED');
    }
  }
  return { requested, authorized, editAgent, scope, intent: taskIntent };
}
