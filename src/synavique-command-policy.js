/** Inspect one Claude Bash rule; this is not a shell sandbox or an approval. */
export function inspectCommandRule(value, { exact = false } = {}) {
  const invalid = (code, message) => ({ valid: false, kind: null, code, message });
  if (typeof value !== 'string' || !value.trim() || value.length > 240) return invalid('INVALID_COMMAND_RULE', '명령은 1~240자의 개별 명령으로 입력해 주세요.');
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)) return invalid('COMMAND_CONTROL_CHARACTER', '명령 한 항목에 줄바꿈이나 제어 문자를 넣을 수 없습니다.');
  const command = value.trim();
  // The CLI accepts a list of rules. A comma can end Bash(...) even though
  // this application passes the argument directly without invoking a shell.
  if (/[,()]/.test(command)) return invalid('COMMAND_RULE_SEPARATOR', '쉼표와 괄호는 명령 허용 규칙에 사용할 수 없습니다.');
  if (/[;&|<>$`^%!]/.test(command)) return invalid('COMMAND_SHELL_OPERATOR', '연결·리다이렉션·변수 치환 없이 명령을 각각 입력해 주세요.');
  if (/^(?:[A-Za-z_][A-Za-z0-9_]*=|(?:env|export|set)\s+[A-Za-z_][A-Za-z0-9_]*=)/i.test(command)) return invalid('COMMAND_ENV_ASSIGNMENT', '환경 변수 대입을 명령 허용 규칙에 넣을 수 없습니다.');
  let quote = null;
  for (let index = 0; index < command.length; index++) {
    const character = command[index];
    if ((character === '"' || character === "'") && command[index - 1] === '\\') return invalid('COMMAND_QUOTING', '이스케이프된 따옴표가 없는 명령을 입력해 주세요.');
    if (quote) { if (character === quote) quote = null; }
    else if (character === '"' || character === "'") quote = character;
  }
  if (quote) return invalid('COMMAND_QUOTING', '명령의 따옴표를 닫아 주세요.');
  const patterned = /[*?\[\]{}]/.test(command);
  if (/^[*?:\s]+$/.test(command)) return invalid('COMMAND_GLOBAL_RULE', '모든 명령을 허용하는 규칙은 지원하지 않습니다.');
  if (exact && patterned) return invalid('COMMAND_PATTERN_NOT_EXACT', '새 명령 후보에는 와일드카드나 접두사 패턴을 사용할 수 없습니다.');
  return { valid: true, kind: patterned ? 'legacy-pattern' : 'exact', command, code: null, message: '' };
}
