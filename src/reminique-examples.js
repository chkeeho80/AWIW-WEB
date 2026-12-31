// A model made for a few steps is not run at the values others used with the full one.
const quick=/turbo|lightning|schnell|distill|lcm|hyper/i;
/** `base`: the model it is offered with. */
export function exampleNote(example,L,base='') {
  if (!example) return '';
  const {count,triggers,common}=example;
  const parts=[L(`Civitai 예시 ${count}장`,`${count} Civitai example${count===1?'':'s'}`)];
  if (common && !(quick.test(base) && common.steps>12)) parts.push(L(`${common.count}장에서 ${common.steps}단계 / CFG ${common.cfg}`,
    `${common.steps} steps / CFG ${common.cfg} in ${common.count} examples`));
  if (triggers.length) parts.push(L('배포자 트리거 ','Publisher triggers ')+triggers.join(', '));
  return parts.join(' · ');
}
