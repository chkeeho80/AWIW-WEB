// Compare observations of one work only. Counts and numeric changes are
// observations, not evidence of taste, intent, visibility or success.
const measures={
  edit:['width','height','subtitles','fontSize','outline','brightness','bars','muted','gainDb'],
  image:['width','height','steps','cfg','loras'],
  motion:['width','height','seconds'],music:['bpm','steps'],voice:['reference'],
  video:['clips','timeline','scenes'],character:['references'],canvas:['cards'],
};
const scalar=x=>Number.isFinite(x)||typeof x==='boolean';
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const validBasis=b=>b==='saved'||b==='displayed';

function differences(a,b){
  const changes=[];
  for(const field of measures[a.kind]){
    const from=a[field],to=b[field];
    if(scalar(from)&&scalar(to)&&from!==to)changes.push({field,from,to});
  }
  // Keep equality tokens local. Never return a model name, hash, source
  // identity, text, path or other user-controlled value.
  for(const field of ['model','engine','adapters','caption','voiceRef']){
    if(digest(a[field])&&digest(b[field])&&a[field]!==b[field])changes.push({field});
  }
  if(a.kind==='edit'&&digest(a.frame)&&digest(b.frame)&&a.frame!==b.frame&&
     !changes.some(c=>['brightness','bars','width','height'].includes(c.field)))changes.push({field:'frame'});
  return changes;
}

function captionDecision(row,a,b){
  const reasons=row.failure?.reasons;
  if(row.topic!=='caption'||row.failure?.source!=='user'||!Array.isArray(reasons)||!reasons.length)return 'hold';
  if(!a.subtitles||!b.subtitles||!digest(a.caption)||a.caption!==b.caption||
      !digest(a.frame)||a.frame!==b.frame||!a.width||!a.height||a.width!==b.width||a.height!==b.height||
      a.outline!==b.outline||!Number.isFinite(a.outline)||!Number.isFinite(a.fontSize)||!Number.isFinite(b.fontSize)||
      a.fontSize<8||b.fontSize<8||a.fontSize>256||b.fontSize>256)return 'hold';
  // A brighter master image need not mean a brighter caption background.
  // A remaining independent condition still rules out a retry.
  if(reasons.some(r=>r?.condition==='어두운 배경'))return 'keep';
  if(reasons.length!==1||reasons[0]?.condition!=='작은 글자'||
     !['글자가 복잡해 보임','읽기 어려움'].includes(reasons[0].outcome))return 'hold';
  if(b.fontSize<=a.fontSize)return 'keep';
  if(b.revision===a.revision||a.outline<=0||row.label!=='자막에 검은 테두리 추가')return 'hold';
  return 'review';
}

export function compareSituation(row,key,a,b){
  if(!a||!b||!key||row.workKey!==key||row.rejected||row.past||a.kind!==b.kind||
     !Object.hasOwn(measures,a.kind)||!validBasis(a.basis)||!validBasis(b.basis))return;
  const changes=differences(a,b);
  const result={basis:b.basis,changes,state:changes.length?'changed':'same'};
  if(a.kind==='edit'){
    if(!digest(a.source)||a.source!==b.source)return {basis:b.basis,changes:[],state:'hold',reason:'source'};
    if(!Number.isSafeInteger(a.revision)||!Number.isSafeInteger(b.revision)||b.revision<a.revision||
        (b.basis==='displayed'&&b.revision!==b.savedRevision)){
      return {basis:b.basis,changes:[],state:'hold',reason:'older'};
    }
    if(a.basis!==b.basis)return {...result,state:'hold',reason:'basis'};
    if(a.basis==='displayed'&&(!digest(a.result)||!digest(b.result)||a.mode!==b.mode||
        (a.mode==='preview'&&(!digest(a.range)||a.range!==b.range))))return {...result,state:'hold',reason:'range'};
    if(row.kind==='remedy')result.state=captionDecision(row,a,b);
  }else if(row.kind==='remedy'){
    // Tempo is not backing-track loudness. A new engine or a different
    // reference is not proof that a speech, lighting or sound issue is gone.
    result.state='hold';
  }
  if(result.state==='same'){
    const fields=[...measures[a.kind],'model','engine','adapters','voiceRef','caption','frame'];
    // No common field is not a match. In particular, older entries may
    // predate reference fingerprints or have a now-missing model.
    if(!fields.some(k=>a[k]!=null&&b[k]!=null)||fields.some(k=>(a[k]==null)!==(b[k]==null)))result.state='hold';
  }
  return result;
}
