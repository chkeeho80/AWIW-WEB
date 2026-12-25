import { receiptKey } from './reminique-keys.mjs';
import { VOICE_ASR_MODEL, VOICE_WHISPER_MODEL } from './voice-model-catalog.mjs';
import { voiceDelivery } from './reminique-voice-features.mjs';

const recognizers=[VOICE_ASR_MODEL,VOICE_WHISPER_MODEL];
export const voiceReviewer=receiptKey(['voice-review-v1',...recognizers]);

// Only unambiguous Korean spelling. Digits, mixed scripts and stage notes
// cannot be compared to a spoken reading by stripping characters.
function syllables(value){
  const line=String(value??'').normalize('NFC');
  if(/[^가-힣\s.,!?…“”"'‘’]/u.test(line))return '';
  return line.replace(/[^가-힣]/g,'');
}

export function reviewableVoice(run){
  const count=syllables(run.settings.text).length;
  return count>=6&&run.result.duration>=1&&run.result.duration<=30;
}

// These are positive timing/phonation cues, not emotions or dislikes.
// Ambiguous or contradictory instructions get no delivery credit.
function supported(direction,count,{seconds,periodic}){
  if(/\b(?:not|no|without|avoid|never|don't)\b/i.test(direction))return false;
  const fast=/\b(?:fast|quickly|rapidly|briskly)\b/i.test(direction);
  const slow=/\b(?:slow|slowly|unhurried)\b/i.test(direction);
  const whisper=/\b(?:whisper(?:ing|ed)?|hushed)\b/i.test(direction);
  if(fast&&slow)return false;
  if(whisper)return periodic<=.2;
  const speed=count/seconds;
  return periodic>=.35&&(fast&&speed>=6&&speed<=10||slow&&speed>=2&&speed<=4.5);
}

export async function assessVoice(runtime,file,run,signal,canContinue){
  const actual=syllables(run.settings.text);
  const delivery=await voiceDelivery(file,signal);
  if(!delivery||!reviewableVoice(run))return 0;
  for(const modelId of recognizers){
    signal.throwIfAborted();
    if(!await canContinue())return;
    await file.assertCurrent();
    const read=await runtime.transcribe({modelId,language:'Korean',inputPath:file.path,device:'cpu',purpose:'voice-review'},{signal});
    await file.assertCurrent();
    if(read.modelId!==modelId||syllables(read.text)!==actual)return 0;
  }
  return supported(run.settings.direction,actual.length,delivery)?2:1;
}
