export function exampleNote(example,L) {
  if (!example) return '';
  const {count,triggers,common}=example;
  const parts=[L(`Civitai 예시 ${count}장`,`${count} Civitai example${count===1?'':'s'}`)];
  if (common) parts.push(L(`${common.count}장에서 ${common.steps}단계 / CFG ${common.cfg}`,
    `${common.steps} steps / CFG ${common.cfg} in ${common.count} examples`));
  if (triggers.length) parts.push(L('배포자 트리거 ','Publisher triggers ')+triggers.join(', '));
  return parts.join(' · ');
}
