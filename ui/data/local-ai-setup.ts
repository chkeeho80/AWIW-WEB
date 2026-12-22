import {koEn} from '../../shared/i18n.js';

type Setup=(signal?:AbortSignal)=>Promise<void>;
// The shell owns the dialog and its styles. A screen owns only the lifetime of its request.
let open:Setup;
export function bindLocalAiSetup(owner:Setup){open=owner}
export function localAiLabel(){return koEn('이 PC의 AI 준비','Set up AI on this PC')}
export function openLocalAi(signal?:AbortSignal){return open(signal)}
