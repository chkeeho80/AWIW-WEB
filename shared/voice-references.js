import {WHISPER_MODEL,ASR_MODEL,active,tr,validId,voiceRuntime} from './voice-authoring.js';

// A reference transcription belongs to one source revision and one version of the user's words.
// The caller supplies an independent request so a late receipt can still be cancelled.
export function voiceReferences({state,runtime=state,alive,busy,persist,paint,referenceRequest}){
  let referenceEpoch=0,referencePolling=false,referenceOwned=false,referenceAutoPending=false;
  const asrRuntime=id=>voiceRuntime(runtime.catalog,id);
  const referenceMatches=tracker=>!!tracker&&tracker.sourceId===state.reference?.id&&tracker.sourceRevision===(state.reference?.revision||'');
  const referenceActive=tracker=>active(tracker)||tracker?.status==='submitting';
  const cancelReferenceRun=id=>{if(validId(id))void referenceRequest('/api/voice/runs/'+encodeURIComponent(id),{},'DELETE').catch(()=>{});};
  function stopReferenceAsr({forget=false}={}) {
    referenceEpoch++;referencePolling=false;referenceAutoPending=false;
    if(referenceOwned&&referenceActive(state.referenceAsr)){cancelReferenceRun(state.referenceAsr.runId);state.referenceAsr.status='cancelled';}
    referenceOwned=false;if(forget)state.referenceAsr=null;
  }
  function applyReferenceText() {
    const tracker=state.referenceAsr;
    if(!referenceMatches(tracker)||tracker.status!=='complete'||!tracker.recognizedText.trim()||tracker.recognizedText.length>3000)return;
    state.draft.referenceText=tracker.recognizedText;state.referenceTextVersion++;tracker.applied=true;
    persist();paint();
  }
  function acceptReferenceRun(run,tracker) {
    if(run?.kind!=='stt'||run?.purpose!=='reference'||run.source?.id!==tracker.sourceId||(run.source?.revision||'')!==tracker.sourceRevision)throw Error(tr('referenceAsrChanged'));
    tracker.runId=run.id;tracker.status=run.status;tracker.phase=run.phase||run.status;tracker.progress=typeof run.progress==='number'?run.progress:null;
    tracker.error=typeof run.error==='string'?run.error:run.error?.message||'';
    if(run.status==='complete') {
      tracker.recognizedText=typeof run.result?.text==='string'?run.result.text:'';
      if(!tracker.recognizedText.trim())tracker.error=tr('referenceAsrEmpty');
      else if(tracker.recognizedText.length>3000)tracker.error=tr('referenceAsrLong');
      else if(!tracker.applied&&state.referenceTextVersion===tracker.textVersion&&state.draft.referenceText===tracker.initialText&&!tracker.initialText.trim())applyReferenceText();
    }
  }
  async function startReferenceAsr() {
    if(!alive()||!state.reference||busy())return;
    if(runtime.loading){referenceAutoPending=true;return;}
    stopReferenceAsr({forget:true});
    const preferred=state.draft.sttModel,selected=[preferred,preferred===WHISPER_MODEL?ASR_MODEL:WHISPER_MODEL].find(id=>asrRuntime(id)?.ready),own=referenceEpoch;
    const tracker=state.referenceAsr={runId:'',sourceId:state.reference.id,sourceRevision:state.reference.revision||'',modelId:selected||preferred,fallback:!!selected&&selected!==preferred,status:selected?'submitting':'unavailable',phase:'queued',progress:null,textVersion:state.referenceTextVersion,initialText:state.draft.referenceText,recognizedText:'',applied:false,error:''};
    persist();paint();if(!selected)return;
    referenceOwned=true;
    try {
      const response=await referenceRequest('/api/voice/runs',{kind:'stt',purpose:'reference',settings:{modelId:selected,language:'Auto'},sourceId:tracker.sourceId}),run=response.run||response;
      if(own!==referenceEpoch||!alive()||!referenceMatches(tracker)){cancelReferenceRun(run.id);return;}
      acceptReferenceRun(run,tracker);persist();paint();
    }catch(error){if(own===referenceEpoch&&alive()){tracker.status='failed';tracker.error=error.message;persist();paint();}}
  }
  async function pollReferenceAsr() {
    const tracker=state.referenceAsr;
    if(referencePolling||!alive()||!tracker?.runId||!active(tracker)||!referenceMatches(tracker))return;
    referencePolling=true;const own=referenceEpoch;
    try {
      const response=await referenceRequest('/api/voice/runs/'+encodeURIComponent(tracker.runId));
      if(own!==referenceEpoch||!alive()||!referenceMatches(tracker))return;
      acceptReferenceRun(response.run||response,tracker);persist();paint();
    }catch(error){if(own===referenceEpoch&&alive()){tracker.status='failed';tracker.error=error.message;persist();paint();}}
    finally{if(own===referenceEpoch)referencePolling=false;}
  }
  function cancel(){
    if(!referenceOwned&&referenceActive(state.referenceAsr))cancelReferenceRun(state.referenceAsr.runId);
    stopReferenceAsr();if(state.referenceAsr)state.referenceAsr.status='cancelled';persist();paint();
  }
  function resume(){
    if(referenceAutoPending){referenceAutoPending=false;void startReferenceAsr()}
  }
  return {referenceActive,referenceMatches,stopReferenceAsr,applyReferenceText,startReferenceAsr,pollReferenceAsr,cancel,resume};
}
