import { createHash } from 'node:crypto';

const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = value => typeof value === 'string' && value.trim() ? value.trim().slice(0, 2048) : null;
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const bytes = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const freeBytes = (value, total) => Number.isSafeInteger(value) && value >= 0 && total !== null && value <= total ? value : null;
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const emptyHardware = () => ({ fingerprint:null, gpuName:null, vramBytes:null, vramFreeBytes:null, ramBytes:null, ramFreeBytes:null, deviceType:null, deviceIndex:null });

function bindingSnapshot(value, environmentId) {
  if (!plain(value) || value.environmentId !== environmentId || !text(value.identity)) return null;
  return Object.fromEntries(['registryId','adapterId','environmentId','identity','profileRevision','ownership'].flatMap(key => {
    const item = value[key];
    return typeof item === 'string' || key === 'profileRevision' && Number.isSafeInteger(item) && item >= 0 ? [[key,item]] : [];
  }));
}
const sameBinding = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// Only system_stats from the selected Comfy execution is evidence. Host RAM,
// another installed environment and a larger secondary GPU are not substitutes.
export function videoResourceSnapshot({ environmentId, connection, executionBinding, now = Date.now() } = {}) {
  const checkedAt = timestamp(connection?.checkedAt), bindingValue = executionBinding ?? connection?.executionBinding;
  const binding = bindingSnapshot(bindingValue, environmentId), reportedBinding = bindingSnapshot(connection?.executionBinding, environmentId);
  const result = { version:1, environmentId, checkedAt, executionBinding:binding, hardware:emptyHardware() };
  if (connection?.connection !== 'connected' || connection.id !== undefined && connection.id !== environmentId
    || bindingValue != null && !binding || connection?.executionBinding != null && (!reportedBinding || binding && !sameBinding(binding,reportedBinding))) return result;
  const system = connection?.system?.system, device = connection?.system?.devices?.[0];
  const ramBytes = bytes(system?.ram_total), deviceType = text(device?.type), cpu = deviceType === 'cpu';
  const vramBytes = cpu ? null : bytes(device?.vram_total);
  const hardware = { fingerprint:null, gpuName:text(device?.name), vramBytes, vramFreeBytes:cpu?null:freeBytes(device?.vram_free,vramBytes), ramBytes,
    ramFreeBytes:freeBytes(system?.ram_free,ramBytes), deviceType, deviceIndex:Number.isSafeInteger(device?.index)&&device.index>=0?device.index:null };
  const fresh = checkedAt && Date.parse(checkedAt) <= now + 60000 && now - Date.parse(checkedAt) <= 60000;
  if (fresh && hardware.gpuName && deviceType && (cpu ? ramBytes !== null : vramBytes !== null)) {
    hardware.fingerprint = createHash('sha256').update(JSON.stringify([hardware.gpuName,deviceType,hardware.deviceIndex,vramBytes,ramBytes])).digest('hex');
  }
  result.hardware = hardware; return result;
}

function observationSettings(value) {
  if (!plain(value)) return null;
  const result = {};
  for (const key of ['recipeId','mode','samplingProfileId','decodingProfileId','memoryMode']) if (text(value[key])) result[key] = text(value[key]);
  for (const key of ['width','height','frames','fps','steps','cfg']) if (number(value[key]) !== null) result[key] = value[key];
  if (typeof value.generateAudio === 'boolean') result.generateAudio = value.generateAudio;
  result.models = Object.fromEntries(['primary','secondary','textEncoder','projection','vae','audioVae','videoDecoder'].flatMap(key => text(value.models?.[key]) ? [[key,text(value.models[key])]] : []));
  result.loras = (Array.isArray(value.loras)?value.loras:[]).slice(0,16).filter(row=>plain(row)&&text(row.name)).map(row=>({name:text(row.name),
    ...(number(row.strengthModel)!==null?{strengthModel:row.strengthModel}:{}),...(number(row.strengthClip)!==null?{strengthClip:row.strengthClip}:{}),...(text(row.phase)?{phase:text(row.phase)}:{})}));
  return result;
}

function recordedHardware(snapshot, environmentId, finishedAt, now) {
  if (!plain(snapshot) || snapshot.version !== 1 || snapshot.environmentId !== environmentId || !plain(snapshot.hardware)) return null;
  const checkedAt = timestamp(snapshot.checkedAt), finished = Date.parse(finishedAt);
  // Future/owner-conflicting receipts cannot certify the machine of a past job.
  if (!checkedAt || Date.parse(checkedAt) > now+60000 || Date.parse(checkedAt) > finished+60000
    || snapshot.executionBinding != null && !bindingSnapshot(snapshot.executionBinding,environmentId)) return null;
  const h=snapshot.hardware,deviceType=text(h.deviceType),vramBytes=deviceType==='cpu'?null:bytes(h.vramBytes),ramBytes=bytes(h.ramBytes);
  const result={fingerprint:typeof h.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(h.fingerprint)?h.fingerprint:null,gpuName:text(h.gpuName),vramBytes,vramFreeBytes:freeBytes(h.vramFreeBytes,vramBytes),ramBytes,
    ramFreeBytes:freeBytes(h.ramFreeBytes,ramBytes),deviceType,deviceIndex:Number.isSafeInteger(h.deviceIndex)&&h.deviceIndex>=0?h.deviceIndex:null};
  const fingerprint=createHash('sha256').update(JSON.stringify([result.gpuName,deviceType,result.deviceIndex,vramBytes,ramBytes])).digest('hex');
  if (!result.gpuName || !deviceType || (deviceType==='cpu'?ramBytes===null:vramBytes===null) || result.fingerprint!==fingerprint) result.fingerprint=null;
  return result;
}

// Completion observations are history, never a measured maximum or a guarantee
// that any requested duration will fit. They contain no authoring prompt/source.
export function videoDurationGuidance({ environmentId, connection, executionBinding, jobs=[], now=Date.now() } = {}) {
  const current=videoResourceSnapshot({environmentId,connection,executionBinding,now}),observations=[];
  const rows=Array.isArray(jobs)?jobs:Array.isArray(jobs?.items)?jobs.items:[];
  for(const job of rows){
    if(job?.environmentId!==environmentId||job.origin!=='composer-video'||job.status!=='complete'||job.outputsFinalized===false
      ||job.purpose||job.relay||job.director||job.directorVerification||job.directorProjectId)continue;
    const file=(Array.isArray(job.files)?job.files:[]).find(file=>file&&(!file.type||file.type==='output')&&/\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.filename||''));
    const settings=observationSettings(job.settings),finishedAt=timestamp(job.finishedAt||job.completedAt||job.progress?.endedAt);
    if(!file||!settings||!text(job.promptId)||!finishedAt||Date.parse(finishedAt)>now+60000)continue;
    const frames=Number.isSafeInteger(file.frameCount)&&file.frameCount>0?file.frameCount:Number.isSafeInteger(settings.frames)&&settings.frames>0?settings.frames:null;
    const seconds=number(file.duration)>0?file.duration:frames&&number(settings.fps)>0?frames/settings.fps:null;
    if(!frames||!seconds||!Number.isFinite(seconds))continue;
    const hardware=recordedHardware(job.resourceSnapshot,environmentId,finishedAt,now),recordedBinding=bindingSnapshot(job.resourceSnapshot?.executionBinding,environmentId);
    const hardwareMatch=Boolean(current.hardware.fingerprint&&hardware?.fingerprint===current.hardware.fingerprint&&sameBinding(current.executionBinding,recordedBinding));
    const item={promptId:job.promptId,recipeId:settings.recipeId||job.recipeId||'',settings,seconds,frames,finishedAt,hardwareMatch,hardware};
    // Keep at most 100 while scanning, rather than sorting an unbounded job log.
    let first=0,last=observations.length;const ended=Date.parse(finishedAt);
    while(first<last){const middle=(first+last)>>>1;if(Date.parse(observations[middle].finishedAt)>=ended)first=middle+1;else last=middle;}
    if(first<100){observations.splice(first,0,item);if(observations.length>100)observations.pop();}
  }
  return {version:1,environmentId,checkedAt:current.checkedAt,hardware:current.hardware,observations};
}
