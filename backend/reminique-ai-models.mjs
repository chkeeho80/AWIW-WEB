import { LOCAL_AI_CATALOG } from './local-ai-catalog.mjs';
import { receiptKey } from './reminique-keys.mjs';

// The old key belongs to this exact set of verified weights, binaries,
// preprocessing and output size. No other revision may read its vectors.
const originalWemm='a1390f41f85125eb60fbeb982f09bb799caca542325c1225da40b72421d39468';
const registered=new WeakSet();
const roles=new Map([['embedding',['check','prepare','embed']],['decision',['decide']]]);
const label=value=>typeof value==='string' && value.trim()===value && value.length>0 && value.length<=256;

export function embeddingWidth(engine) {
  const size=engine.dimension??512;
  if (!Number.isInteger(size) || size<1 || size>16384) throw Error('Invalid encoder');
  return size;
}

// Only host code supplies implementations. Never load a path, a prompt or
// executable code from a saved descriptor or an incoming request.
export function connectModel({role,id,revision,protocol,dimension},implementation) {
  const methods=roles.get(role);
  if (!methods || ![id,revision,protocol].every(label) ||
      !methods.every(method=>typeof implementation?.[method]==='function') ||
      (role==='embedding' ? dimension==null : dimension!==undefined)) throw Error('Invalid model contract');
  if (role==='embedding') embeddingWidth({dimension});
  const digest=receiptKey([role,id,revision,protocol,dimension]);
  const key=digest===originalWemm?'wemm-3b-q4km-512-v1':digest;
  const descriptor=Object.freeze({role,id,revision,protocol,dimension,key});
  const model={descriptor,key,dimension};
  for (const method of [...methods,'activity','release']) {
    if (implementation[method]!==undefined) model[method]=implementation[method].bind(implementation);
  }
  if (role==='decision') {
    const decide=model.decide;
    model.decide=async (...args)=>{
      const answer=await decide(...args);
      if (!['S','D','U'].includes(answer)) throw Error('Invalid decision');
      return answer;
    };
  }
  registered.add(model);
  return Object.freeze(model);
}

export function encoderRegistry(primary,alternatives) {
  const registry=new Map();
  for (const item of [primary,...alternatives]) {
    // A single injected runtime can also provide only text comparisons.
    if (item.descriptor || item!==primary) {
      if (!registered.has(item) || item.descriptor.role!=='embedding') throw Error('Invalid encoder contract');
    }
    if ((alternatives.length && !label(item.key)) || registry.has(item.key)) throw Error('Invalid encoder keys');
    registry.set(item.key,item);
  }
  return registry;
}

// Installed local files are pinned. Subscription names are only as precise
// as the model selected in the workspace; a provider default has no version.
export function modelRevision(id,model) {
  return LOCAL_AI_CATALOG.models.find(item=>item.id===id)?.sha256 || model || null;
}
