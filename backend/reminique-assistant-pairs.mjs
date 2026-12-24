import { wantsImagePair } from '../shared/reminique-pair-intent.js';
import { requestWords, skipsSuggestions } from './reminique-intent.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

// These are built-in recipe identifiers, not values copied from a model's
// name, metadata, triggers or an asset. The writer cannot apply a LoRA.
const homeModels=new Map([['krea2-turbo','krea2'],['z-image-turbo','z-image-turbo'],['moss-image-sft','moss-image']]);
const families=new Set([...homeModels.keys(),'sd15-checkpoint','sdxl-checkpoint','flux1-dev','flux3-image-klein',
  'qwen-image','qwen-image-2.1','anima-base-v1','z-image-base']);

export function pairGuidance(surface,candidates,owned) {
  for (const {recipeId} of candidates) {
    if (!families.has(recipeId)) continue;
    if (surface==='synavique') {
      return `<reminique_image_pair>
이번 이미지 요청에 맞는 보유 모델과 LoRA 조합 후보의 기본 레시피는 ${recipeId}입니다. 지정한 모델이나 조건이 없을 때만 참고하세요. 파일과 실행 가능 여부는 아직 확인하지 않았습니다. 파일명과 트리거를 추측하거나 사용자 선택 없이 LoRA를 적용하지 마세요. 이 참고는 실행이나 설정 변경 권한을 추가하지 않습니다.
</reminique_image_pair>`;
    }
    const id=homeModels.get(recipeId);
    if (id && owned?.includes(id)) return `For a still image only, a local model and LoRA pairing suggests the available model id "${id}". Treat it as a tie-breaker only. Respect all explicit choices. Home uses the base model alone. Do not insert or claim to use a LoRA or trigger word.`;
  }
  return '';
}

// Optional context must not block an ordinary send. Re-evaluate availability
// at the point of use, also on native session retries.
export async function readAssistantPair(load,{surface,text,revision,owned},signal) {
  if (!isWorkspaceRequest() || !wantsImagePair(surface,text) || skipsSuggestions(text)) return '';
  if (surface==='synavique' && !Number.isSafeInteger(revision)) return '';
  const timeout=AbortSignal.timeout(2400);
  const bound=signal?AbortSignal.any([signal,timeout]):timeout;
  let stop;
  try {
    bound.throwIfAborted();
    const interrupted=new Promise(resolve=>{
      stop=()=>resolve('');
      bound.addEventListener('abort',stop,{once:true});
    });
    const read=async()=>{
      const owner=await load();
      bound.throwIfAborted();
      const candidates=await owner.pairRecipes(requestWords(text),revision,bound);
      if (bound.aborted) return '';
      return pairGuidance(surface,candidates,owned);
    };
    return await Promise.race([read(),interrupted]);
  } catch {return '';}
  finally {bound.removeEventListener('abort',stop);signal?.throwIfAborted();}
}
