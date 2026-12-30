// Why an AI could not answer, and what its permission question is about: said in the language of the screen, by the code the server keeps.
import {enKo as tr} from '../../../shared/i18n.js';
import {synaviqueProviderName as name} from '../../../shared/synavique-provider-ids.js';

const object=ai=>ai==='Grok'?'을':'를';
const SAID={
  RATE_LIMITED:(ai)=>tr(ai+' reached its usage limit.',ai+' 사용 한도가 찼어요.'),
  AUTH_REQUIRED:(ai)=>tr(ai+' is signed out.',ai+' 로그인이 풀렸어요.'),
  API_AUTH_DISABLED:(ai,who)=>tr(ai+' is signed in with a paid API key. Sign in with your subscription.',who+' 돈이 드는 API 키로 로그인되어 있어요. 구독 계정으로 로그인해 주세요.'),
  TIMEOUT:(ai,who)=>tr(ai+' stopped answering.',who+' 답이 없어 멈췄어요.'),
  NOT_INSTALLED:(ai,who)=>tr(ai+' is not installed on this PC.',who+' 이 PC에 설치되어 있지 않아요.'),
  CLI_NOT_READY:(ai,who)=>tr(ai+' is not ready yet. Open its settings.',who+' 아직 준비되지 않았어요. 설정을 확인해 주세요.'),
  CLI_START_FAILED:(ai)=>tr(ai+' could not be started.',ai+object(ai)+' 켜지 못했어요.'),
  CLI_CLOSED:(ai,who)=>tr(ai+' closed before the answer was done.',who+' 답을 마치기 전에 꺼졌어요.'),
  NETWORK_ERROR:(ai,who)=>tr(ai+' could not reach its service. Check the internet connection.',who+' 서비스에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'),
  LOCAL_ACCESS_BLOCKED:(ai)=>tr('Windows did not let '+ai+' use something it needs.','Windows가 '+ai+'에 필요한 것을 막았어요.'),
  CLI_OPTION_UNSUPPORTED:(ai)=>tr('This version of '+ai+' is too old or too new for AWIW. Update it.','지금 '+ai+' 버전은 AWIW와 맞지 않아요. 업데이트해 주세요.'),
  CLI_CONFIG_ERROR:(ai,who)=>tr(ai+' could not read its own settings file.',who+' 자기 설정 파일을 읽지 못했어요.'),
  SESSION_NOT_FOUND:(ai,who)=>tr(ai+' lost the thread of this talk. Send it again.',who+' 이 이야기의 이어 쓰기를 잃었어요. 다시 보내 주세요.'),
  OUTPUT_LIMIT:()=>tr('The answer was too long and was stopped.','답이 너무 길어서 멈췄어요.'),
  EMPTY_RESPONSE:(ai,who)=>tr(ai+' ended without an answer.',who+' 답 없이 끝냈어요.'),
  MODEL_UNAVAILABLE:(ai)=>tr('The chosen model is not available in '+ai+'.','고른 모델을 '+ai+'에서 쓸 수 없어요.'),
  APP_MCP_CONNECTION_FAILED:(ai,who)=>tr(ai+' could not connect to AWIW. Nothing was sent.',who+' AWIW에 연결하지 못했어요. 보낸 것은 없어요.'),
};
SAID.CLI_PROTOCOL_ERROR=SAID.ACP_PROTOCOL=(ai)=>tr(ai+' answered in a way AWIW does not know. Update it.',ai+'의 답을 AWIW가 알아듣지 못했어요. '+ai+object(ai)+' 업데이트해 주세요.');
const FAILED=new Set(['PROVIDER_FAILED','CLI_FAILED','ACP_REQUEST_FAILED','ACP_TURN_FAILED']);
/** The AI's own words stay, marked as such: they are often the only hint. */
const own=message=>message&&!/^The (?:AI|CLI|native) /.test(message)?' “'+message+'”':'';

export function failureWords({provider,execution}){
  const {code,message}=execution?.failure||{},ai=name(provider),who=ai+(ai==='Grok'?'이':'가');
  if(SAID[code])return SAID[code](ai,who);
  if(FAILED.has(code)||!message)return tr(ai+' could not answer.',who+' 답하지 못했어요.')+own(message);
  return message;
}
/** Yes and no of a tool come as the bare words true and false. */
export const optionWords=label=>label==='true'?tr('Yes','예'):label==='false'?tr('No','아니요'):label;
