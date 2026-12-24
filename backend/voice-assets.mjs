import { restoreVoiceDraft } from '../shared/voice-authoring.js';
// Keep the exact generation-time speech recipe and the immutable private
// reference identity. A preset voice must never replace a missing reference.
export function voiceAudioGeneration(run, referenceSource = null) {
  // Runs from before VoxCPM2 can still be saved: they keep the name of what made them.
  const modelId = run.settings.modelId || 'qwen3-tts-custom-voice';
  return { version: 1, kind: 'voice', engine: modelId.startsWith('voxcpm2') ? 'voxcpm2' : modelId === 'cosyvoice3-0.5b' ? 'cosyvoice3' : 'qwen3-tts', recipeId: modelId,
    runId: run.id, promptId: run.id, fileIndex: 0, createdAt: run.createdAt, settings: structuredClone(run.settings),
    ...(run.result?.audioProcessing && typeof run.result.audioProcessing === 'object' && !Array.isArray(run.result.audioProcessing) ? { audioProcessing: structuredClone(run.result.audioProcessing) } : {}),
    ...(referenceSource ? { referenceSource: structuredClone(referenceSource), source: structuredClone(referenceSource) } : {}) };
}

// Transcriptions are Voice authoring, never image/video Prompt assets. The
// existing shared work owner adds one work without changing any open draft.
export function createVoiceTranscriptSaver({composerWorks,clock=()=>Date.now()}) {
  if(typeof composerWorks?.saveVoiceTranscriptWork!=='function')throw new TypeError('Voice transcription saving requires its shared work owner.');
  return async ({runId,title,text,settings,source}) => {
    const savedAt=new Date(clock()).toISOString(),workId='voice-transcript-'+runId;
    // Match the Voice editor's authoring representation, not the larger public
    // run DTO. Otherwise opening a manual save looks like a new user edit.
    const sourceSnapshot={id:source.id,name:typeof source.name==='string'?source.name.slice(0,300):'',url:'/api/voice/sources/'+encodeURIComponent(source.id)+'/file',
      ...(source.assetId?{assetId:source.assetId}:{}),...(typeof source.revision==='string'?{revision:source.revision}:{}),
      ...(['ko-male','ko-female','en-male','en-female'].includes(source.presetId)?{presetId:source.presetId,presetLabel:source.presetLabel||'',referenceText:source.referenceText||'',...(source.attribution?{attribution:structuredClone(source.attribution)}:{})}:{})};
    const snapshot={mode:'stt',draft:restoreVoiceDraft({text,dial:{},sttLanguage:settings?.language,sttModel:settings?.modelId}),
      textSource:null,source:sourceSnapshot,reference:null,referenceChoice:'auto',referenceAsr:null,referenceTextVersion:0,
      transcript:text,transcriptEdited:true,transcripts:{[runId]:{text,edited:true}},jobIds:[runId],selectedJobId:runId,resultName:title};
    return composerWorks.saveVoiceTranscriptWork({id:workId,title,snapshot,updatedAt:savedAt,savedAt,saveKind:'manual'},runId);
  };
}
