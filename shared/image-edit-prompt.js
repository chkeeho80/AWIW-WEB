const hangul = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/u;
// Match the service's immutable quoted lettering and name handling.
const quoted = /"[^"]{1,8000}"|“[^”]{1,8000}”|‘[^’]{1,8000}’|(?<![\p{L}\p{N}])'[^']{1,8000}'(?![\p{L}\p{N}])/gu;
export function imageEditNeedsPreparation({ replacementPrompt = '', scenePrompt = '' } = {}) {
  return [replacementPrompt, scenePrompt].some(value => hangul.test(value.replace(quoted, '')));
}
