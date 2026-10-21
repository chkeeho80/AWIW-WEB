import { filterActiveAppTasks } from './app-runtime.mjs';

const liveStates = new Set(['starting', 'starting-slow', 'running', 'stopping']);
const titles = {
  execution: ['ComfyUI generation', 'ComfyUI 생성'], 'model-download': ['Model download', '모델 다운로드'],
  download: ['Civitai download', 'Civitai 다운로드'], sync: ['Model metadata sync', '모델 메타데이터 동기화'],
  'core-update': ['ComfyUI update', 'ComfyUI 업데이트'], 'nodes-update': ['Custom node update', '커스텀 노드 업데이트'],
  'video-sequence': ['Video scene generation', '영상 장면 생성'], 'video-export': ['Video export', '영상 내보내기'],
  'asset-move': ['Asset file move', '자산 파일 이동'], 'asset-deletion': ['Asset file deletion', '자산 파일 삭제'],
  'model-operation': ['Model file operation', '모델 파일 변경'],
  ai: ['Prompt generation', '프롬프트 생성'], 'prompt-reference': ['Reference image analysis', '레퍼런스 이미지 분석'],
  voice: ['Voice generation or transcription', '음성 생성 또는 받아쓰기'],
  'radio-ai': ['Radio script generation', '라디오 대본 생성'], 'music-ai': ['Lyrics generation', '가사 생성'],
  'video-ai': ['Video concept generation', '영상 구상 생성'], 'prompt-assist': ['Edit prompt preparation', '편집 프롬프트 준비'],
  'director-ai': ['Director story planning', '디렉터 이야기 계획'],
  'director-operation': ['Director shot generation', '디렉터 샷 생성'],
  'director-film-render': ['Director film assembly', '디렉터 필름 조립'],
  'image-remix': ['Image remix suggestions', '이미지 리믹스 후보'],
  'image-edit-guidance': ['Editing image analysis', '편집 이미지 분석'],
  'studio-submit': ['Civitai draft submission', 'Civitai 초안 전송'],
};

function task(owner, item, override) {
  const action = override || item.action || item.kind || owner, label = titles[action] || [item.titleEn || 'ComfyUI operation', item.titleKo || 'ComfyUI 작업'];
  return { id: owner + ':' + (item.id || item.promptId || ''), action, status: item.status || item.state,
    titleEn: label[0], titleKo: label[1], ...(item.background === true ? { background: true } : {}) };
}

// This adapter only inspects existing owners. It never starts, cancels, or adopts
// a Comfy process and does not turn the server controls into a general proxy.
export function createAppRuntimeSources({ civitai, comfy, modelHub, modelActions, assetMoves, assetDeletions,
  promptReferences, promptAi, radioAi, musicAi, voice, videoIdeas, director, imageRemix, imageEditPromptAssist, imageEditGuidance, studio } = {}) {
  let pendingComfySnapshot;
  function readComfy() {
    if (pendingComfySnapshot) return pendingComfySnapshot;
    pendingComfySnapshot = (async () => {
      const environments = comfy?.listEnvironments?.() || [];
      return Promise.all(environments.map(async environment => {
        let runtime;
        try {
          runtime = (await comfy.runtime.readRuntime({ environmentId: environment.id, view: 'summary' })).runtime;
          if (!runtime || typeof runtime.owned !== 'boolean' || typeof runtime.state !== 'string') throw new Error('ComfyUI did not return runtime ownership.');
        }
        catch { return { environment, runtimeUnavailable: true }; }
        const owned = runtime?.owned === true && liveStates.has(runtime.state);
        if (!owned && environment.connection !== 'connected') return { environment, runtime, owned, reachable: false };
        try {
          const queue = await comfy.execution.queue(environment.id);
          if (!Array.isArray(queue?.items) || queue.items.some(item => !item || typeof item !== 'object'
            || !['running', 'pending', 'queued'].includes(item.status))) throw new Error('ComfyUI did not return a queue.');
          return { environment, runtime, owned, reachable: true, queue: queue.items };
        } catch { return { environment, runtime, owned, reachable: false, queueUnavailable: true }; }
      }));
    })();
    const current = pendingComfySnapshot;
    void current.finally(() => { if (pendingComfySnapshot === current) pendingComfySnapshot = undefined; }).catch(() => {});
    return current;
  }

  async function getActiveTasks() {
    const tasks = [], states = await readComfy();
    const comfyJobs = comfy?.activityJobs?.() || [];
    const addJobs = (owner, service, action) => {
      for (const item of service?.activityJobs?.() || []) tasks.push(task(owner, item, action));
    };
    addJobs('civitai', civitai);
    addJobs('model-hub', modelHub, 'model-download');
    addJobs('references', promptReferences, 'prompt-reference');
    addJobs('prompt-ai', promptAi, 'ai');
    addJobs('radio-ai', radioAi, 'radio-ai');
    addJobs('music-ai', musicAi, 'music-ai');
    addJobs('voice', voice, 'voice');
    addJobs('video-ai', videoIdeas, 'video-ai');
    addJobs('director-ai', director, 'director-ai');
    addJobs('director-operation', director?.mcpExecution, 'director-operation');
    addJobs('director-film', director?.mcpFilm, 'director-film-render');
    addJobs('image-remix', imageRemix, 'image-remix');
    addJobs('image-edit-guidance', imageEditGuidance, 'image-edit-guidance');
    for (const [owner, service, action] of [['model-files', modelActions, 'model-operation'],
      ['asset-moves', assetMoves, 'asset-move'], ['asset-deletions', assetDeletions, 'asset-deletion']]) {
      for (const item of service?.activityOperations?.() || []) tasks.push(task(owner, item, action));
    }
    for (const event of comfy?.videos?.projects?.activityEvents?.() || []) {
      tasks.push(task('video-project', event.data || {}, event.kind === 'video-project-export' ? 'video-export' : 'video-sequence'));
    }
    for (const draft of studio?.activityDrafts?.() || []) tasks.push(task('studio', draft, 'studio-submit'));
    const verifiedQueues = new Map(states.filter(item => Array.isArray(item.queue)).map(item => [item.environment.id, item.queue]));
    for (const item of comfyJobs) {
      const currentQueue = verifiedQueues.get(item.environmentId);
      // Startup retains unconfirmed jobs from the previous session. A current,
      // successfully read native queue can prove those records are no longer
      // generating. Keep genuinely active and pre-submission reservations.
      const staleExecution = item.activityUnverified === true && (item.action || item.kind) === 'execution'
        && ['queued', 'running'].includes(item.status) && typeof item.promptId === 'string' && item.promptId
        && currentQueue && !currentQueue.some(queued => queued.promptId === item.promptId);
      if (!staleExecution) tasks.push(task('comfy', item));
    }
    const knownQueueIds = new Set(comfyJobs.filter(job => ['queued', 'running'].includes(job.status))
      .map(job => job.environmentId + ':' + job.promptId));
    for (const state of states) {
      const environment = state.environment;
      if (state.runtimeUnavailable) {
        tasks.push({ id: 'comfy-runtime-check:' + environment.id, action: 'runtime-check', status: 'running',
          titleEn: 'ComfyUI ownership could not be checked', titleKo: 'ComfyUI 실행 소유권을 확인할 수 없어요' });
      } else if (state.owned && state.queueUnavailable) {
        tasks.push({ id: 'comfy-queue-check:' + environment.id, action: 'queue-check', status: 'running',
          titleEn: 'The running ComfyUI queue could not be checked', titleKo: '실행 중인 ComfyUI 대기열을 확인할 수 없어요' });
      }
      for (const queued of state.queue || []) {
        if (knownQueueIds.has(environment.id + ':' + queued.promptId)) continue;
        tasks.push(task('comfy-native:' + environment.id, { id: queued.promptId || String(queued.number), status: queued.status }, 'execution'));
      }
      if (imageEditPromptAssist?.busy?.(environment.id)) tasks.push(task('prompt-assist', { id: environment.id, status: 'running' }, 'prompt-assist'));
      if (imageEditGuidance?.busy?.(environment.id) && !tasks.some(item => item.action === 'image-edit-guidance' && ['queued', 'running'].includes(item.status))) tasks.push(task('image-edit-guidance', { id: environment.id, status: 'running' }, 'image-edit-guidance'));
      for (const [name, service] of [['video', comfy.videos], ['video-prompt', comfy.videoPrompts], ['video-ideas', comfy.videoIdeasRuntime], ['image-remix', comfy.imageRemixRuntime], ['music', comfy.music], ['radio', comfy.radio]]) {
        if (service?.isPreparing?.(environment.id)) tasks.push({ id: 'comfy-preparing:' + name + ':' + environment.id,
          action: 'generation-preparation', status: 'running', titleEn: 'ComfyUI generation preparation', titleKo: 'ComfyUI 생성 준비' });
      }
    }
    return filterActiveAppTasks(tasks);
  }

  async function getComfyImpact() {
    const states = await readComfy();
    return { ownedComfy: states.filter(item => item.owned).map(item => ({ name: item.environment.name || 'ComfyUI' })),
      externalComfyCount: states.filter(item => !item.owned && item.reachable).length };
  }

  return { getActiveTasks, getComfyImpact };
}
