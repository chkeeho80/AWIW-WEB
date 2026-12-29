import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { referenceFor } from './reminique-assist.mjs';
import { fail } from './app-error.mjs';
import { handoverReason, quietLimit } from './ai-quiet.mjs';

// Picks the AI that answers app features. A paid AI signed in on this PC
// answers first, in the order the canvas uses too; without one, the small
// AI on this PC answers; with neither, features that need AI say so.
// (Order and names from the owner's own comparison on one scene. Grok gave no answer to a long request in over ten
// minutes: it answers only where the person names it.)
export const BRAIN_ORDER = Object.freeze(['claude', 'gemini', 'codex']);
export const PAID_NAMES = { claude: 'Claude', codex: 'Codex', grok: 'Grok', gemini: 'Gemini' };

// A paid answer is text; the JSON object in it is read and held to the schema.
export function readJsonAnswer(text, schema) {
  const source = String(text || '');
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const candidates = [fenced, source].filter(Boolean);
  for (const candidate of candidates) {
    const start = candidate.indexOf('{'), end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    let value; try { value = JSON.parse(candidate.slice(start, end + 1)); } catch { continue; }
    validateLocalAiOutput(value, schema);
    return value;
  }
  throw fail(422, 'The AI answer had no readable result.', 'invalid-ai-output');
}

// An AI that stopped, ran out of its limit or lost its login is asked last for this long.
const REST = 10 * 60_000;

export function createAiBrain({ providerHealth, runPaid, localRuntime, draftSettings, now = Date.now }) {
  const resting = new Map();
  let handed = null;
  async function local() {
    let status = null;
    try { status = localRuntime ? await localRuntime.status() : null; } catch { status = null; }
    if (!status) return { supported: false, ready: false, modelId: null, missingBytes: 0, preparing: false };
    const selected = (status.models || []).filter(model => model.selected);
    const installed = selected.filter(model => model.installed);
    // The larger text model writes better; any installed selected model will do.
    const modelId = (installed.find(model => model.id === 'qwen3-8b') || installed[0])?.id || null;
    const missingBytes = selected.filter(model => !model.installed).reduce((n, model) => n + Number(model.bytes || 0), 0)
      + (status.runtime?.installed ? 0 : Number(status.runtime?.bytes || 0));
    return { supported: status.supported !== false && status.status !== 'unsupported', ready: status.ready === true && !!modelId,
      modelId, missingBytes, preparing: status.status === 'preparing' || status.preparation?.status === 'running' };
  }
  async function choose({ force = false } = {}) {
    let providers = [];
    try { providers = (await providerHealth(force))?.providers || []; } catch { providers = []; }
    const signedIn = new Set(providers.filter(item => item.installed && item.authenticated).map(item => item.id));
    const rests = id => (resting.get(id) || 0) > now();
    const connected = [...BRAIN_ORDER.filter(id => !rests(id)), ...BRAIN_ORDER.filter(rests), ...Object.keys(PAID_NAMES).filter(id => !BRAIN_ORDER.includes(id))].filter(id => signedIn.has(id));
    const onPc = await local();
    if (BRAIN_ORDER.includes(connected[0])) return { kind: 'paid', provider: connected[0], name: PAID_NAMES[connected[0]], connected, local: onPc };
    if (onPc.ready) return { kind: 'local', modelId: onPc.modelId, name: 'local', connected, local: onPc };
    return { kind: 'none', connected, local: onPc };
  }
  // One question with a JSON answer, from whichever AI choose() picks. A feature that lets the person pick among
  // the signed-in paid AIs names one with provider; a name that is not signed in falls back to the first.
  // onText hears a paid AI's answer as it is written, piece by piece.
  // When the app itself picked the AI and it stops, is at its limit or lost its login, the next connected one answers the
  // same question from its beginning (onHandover: what onText heard so far is void). One that a person picked, or whose
  // answer must come from it (expectedBrain), is never swapped.
  async function ask({ system, prompt, schema, maxTokens = 1600, signal, provider = '', creativeTask, expectedBrain, writer, attachments, onText, onHandover } = {}) {
    if (typeof system !== 'string' || typeof prompt !== 'string' || !prompt.trim()) throw fail(400, 'Ask the AI with a system text and a prompt.', 'invalid-ai-request');
    if (!schema || typeof schema !== 'object') throw fail(400, 'Give the answer schema.', 'invalid-ai-request');
    // Drafting and optional pair reviews pass a server-built router.
    // Other callers, including a pinned provider or companion, keep their contract.
    const route = !provider && expectedBrain===undefined ? writer : null;
    let brain;
    if (route?.deviceOnly) {
      const pc=await local();
      brain={kind:pc.ready?'local':'none',modelId:pc.modelId,local:pc,connected:[]};
    } else brain=await choose();
    let chosen = brain.connected.includes(provider) ? provider : brain.provider, mayHand = chosen !== provider && expectedBrain === undefined;
    if (expectedBrain!==undefined && expectedBrain!==(brain.kind==='paid'?chosen:brain.kind==='local'?'local/'+brain.modelId:null))
      throw fail(409,'The available AI changed. Check it before sending again.','brain-changed');
    if (brain.kind!=='none' && creativeTask) system=await referenceFor(system,creativeTask,signal);
    signal?.throwIfAborted();
    const snapshot=route && (creativeTask || route.pinModel) && draftSettings
      ? (route.deviceOnly ? {} : await draftSettings()) : undefined;
    if (route) {
      signal?.throwIfAborted();
      const pick=await route.select(brain,snapshot);
      signal?.throwIfAborted();
      route.guard();
      if (pick?.writerOffer) return pick;
      if (pick?.id==='original') return {brain:{kind:'none',writerReason:'original'}};
      if (pick) {
        if (brain.local.ready && brain.local.modelId===pick.id) {
          chosen=undefined;
          brain={kind:'local',modelId:pick.id,name:'local',connected:brain.connected,local:brain.local};
        } else if (brain.connected.includes(pick.id)) {
          chosen=pick.id;mayHand=pick.reason!=='chosen';
        } else throw fail(409,'The writer is no longer available.','writer-changed');
        brain.writerReason=pick.reason;
      }
    }
    // Only after choosing the actual writer and resolving this request's defaults.
    // A local brief must never change the provider or trigger a second call.
    const drafted=()=>brain.kind!=='none' && typeof creativeTask?.prepareDraft==='function'
      && creativeTask.prepareDraft({kind:brain.kind,provider:chosen,modelId:brain.modelId},system,schema) || {system,schema};
    if (brain.kind === 'paid') {
      const tried = [], others = mayHand ? brain.connected.filter(id => id !== chosen && BRAIN_ORDER.includes(id)) : [];
      for (;;) {
        try { return await askPaid(drafted()); }
        catch (error) {
          const reason = signal?.aborted ? '' : handoverReason(error);
          if (reason) resting.set(chosen, now() + REST);
          if (!reason) throw error;
          tried.push(PAID_NAMES[chosen]);
          if (!others.length) throw tried.length > 1 ? fail(503, `None of the connected AIs could answer: ${tried.join(', ')}.`, 'no-ai-answered') : error;
          const from = chosen; chosen = others.shift();
          handed = { id: (handed?.id || 0) + 1, from: PAID_NAMES[from], to: PAID_NAMES[chosen], reason, at: new Date(now()).toISOString() };
          onHandover?.({ from, to: chosen, name: PAID_NAMES[chosen], reason });
        }
      }
    }
    async function askPaid({ system, schema }) {
      // (The small AI on this PC reads words only.)
      const text = await runPaid({ provider: chosen, signal, quiet: quietLimit(chosen), ...(attachments?{attachments}:{}), ...(onText?{onText}:{}), ...(snapshot?{draftSettings:{model:snapshot.models?.[chosen],reasoning:snapshot.reasoning?.[chosen]}}:{}),
        prompt: `${system}\n\nAnswer with one JSON object only, matching this JSON schema:\n${JSON.stringify(schema)}\n\n${prompt}` });
      return { brain: publicBrain({ ...brain, provider: chosen, name: PAID_NAMES[chosen] }), data: readJsonAnswer(text, schema) };
    }
    if (brain.kind === 'local') {
      const draft = drafted(), data = await localRuntime.generate({ modelId: brain.modelId, schema: draft.schema, maxTokens, signal,
        messages: [{ role: 'system', content: draft.system }, { role: 'user', content: prompt }] });
      return { brain: publicBrain(brain), data };
    }
    throw fail(409, 'No AI is available: sign in to a paid AI on this PC or prepare the small local AI.', 'no-ai');
  }
  const publicBrain = brain => ({ kind: brain.kind, ...(brain.provider ? { provider: brain.provider } : {}), ...(brain.modelId ? { modelId: brain.modelId } : {}),
    ...(brain.name ? { name: brain.name } : {}), ...(brain.writerReason?{writerReason:brain.writerReason}:{}),
    connected: brain.connected, local: brain.local });
  async function handle(method, pathname, query) {
    if (pathname !== '/api/ai/brain') return undefined;
    if (method !== 'GET') throw fail(405, 'Read the AI choice with GET.', 'method');
    const refresh = (query instanceof URLSearchParams ? query.get('refresh') : query?.refresh) === '1';
    return publicBrain(await choose({ force: refresh }));
  }
  /** The last time one AI took over from another, for the app to say so. */
  return { choose, ask, handle, handover: () => handed };
}
