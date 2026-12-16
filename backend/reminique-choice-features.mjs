import { choiceOf } from './reminique-choice-judgment.mjs';
import { choicePredictor } from './reminique-choice-adjustment.mjs';

// One normalized block per independent comparison. Its lifetime is owned
// entirely by memory_image_choices, including room, exclusion and time limits.
export function setupChoiceFeatures(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_choice_features(
    seq INTEGER PRIMARY KEY,model TEXT NOT NULL,vectors BLOB NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_choice_features_drop AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_choice_features WHERE seq=OLD.seq;
    END;`);
}

const dimension=512;
const valid=v=>v instanceof Float32Array&&v.length===dimension&&Math.abs(Math.hypot(...v)-1)<.01;
const subset=(list,map)=>{
  const values=list.map(c=>map.get(c.version));
  return values.every(valid)?values:undefined;
};

export function saveChoiceFeatures(db,seq,source,vectors) {
  if(!source?.current()||!vectors?.every(valid))return;
  const bytes=Buffer.concat(vectors.map(v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength)));
  db.prepare(`INSERT OR IGNORE INTO memory_choice_features(seq,model,vectors)
    SELECT seq,?,? FROM memory_image_choices WHERE seq=?`).run(source.model,bytes,seq);
}

// Read only current-model measurements saved with still-eligible choices.
export function recordedChoiceFeatures(db,source,rows) {
  const saved=new Map();
  if(!rows.length||!source?.current())return saved;
  const bySeq=new Map(rows.map(r=>[r.seq,r]));
  const query=db.prepare('SELECT seq,vectors FROM memory_choice_features WHERE model=? AND seq IN (SELECT value FROM json_each(?))');
  for(const item of query.iterate(source.model,JSON.stringify([...bySeq.keys()]))){
    const list=bySeq.get(item.seq).candidates;
    const data=item.vectors;
    if(data.byteLength!==list.length*dimension*4)continue;
    const values=new Float32Array(data.buffer,data.byteOffset,list.length*dimension);
    const vectors=list.map((_,i)=>values.subarray(i*dimension,(i+1)*dimension));
    if(vectors.every(valid))saved.set(item.seq,vectors);
  }
  return saved;
}

// The report and real forecasts must examine the same pre-choice guesses
// and same-model measurements. Index-only rows may help fit preferences,
// but cannot verify a past prediction by another encoder.
export function choiceEvidence(db,source,rows,candidates=[]) {
  const saved=recordedChoiceFeatures(db,source,rows),alternatives=new Map();
  // An index check is useful only for an actual miss by the current
  // encoder. Otherwise keep the lightweight missing-features lookup.
  const check=rows.some(r=>saved.has(r.seq)&&r.decision==='preference'&&choiceOf(r)!==null&&choiceOf(r)!==r.pick);
  let index=new Map();
  if(source?.current()&&(check||candidates.length)){
    try{
      const wanted=rows.filter(r=>saved.has(r.seq)?check:candidates.length);
      index=new Map(source.lookup([...candidates,...wanted.flatMap(r=>r.candidates)]));
    }catch{ /* A missing index is not evidence of disagreement. */ }
  }
  if(check){
    const ids=JSON.stringify([...saved.keys()]);
    for(const row of db.prepare('SELECT * FROM memory_choice_alternatives WHERE seq IN (SELECT value FROM json_each(?))').iterate(ids)){
      alternatives.set(row.seq,row.alternative);
    }
  }
  const evidence=rows.map(r=>{
    const semantic=saved.get(r.seq);
    return semantic?{...r,semantic,reference:check?subset(r.candidates,index):undefined,alternative:alternatives.get(r.seq)}:r;
  });
  return {evidence,index,count:saved.size};
}

export function choiceFeatures(db,source,rows,candidates) {
  if(!source?.current())return;
  const {evidence,index}=choiceEvidence(db,source,rows,candidates);
  const vectors=new Map(index);
  for(const row of evidence){
    if(row.semantic)row.candidates.forEach((c,i)=>vectors.set(c.version,row.semantic[i]));
  }
  const history=evidence.map(r=>r.semantic?r:{...r,decision:undefined,semantic:subset(r.candidates,vectors)});
  let time,content,preview;
  function predict(list,now,prior) {
    if(time!==now){
      time=now;
      content=choicePredictor(history,now,true,evidence);
      preview=undefined;
    }
    if(!prior)preview??=choicePredictor(rows,now);
    const check=prior??preview(list);
    const choice=content(list,subset(list,vectors),check,subset(list,index));
    return choice?{candidates:list,...choice}:check;
  }
  async function complete(buffers,signal) {
    const unseen=candidates.filter(c=>!vectors.has(c.version));
    if(unseen.length){
      const inputs=unseen.map(c=>buffers.get(c.id));
      if(!inputs.every(Boolean))return;
      const extra=await source.analyze(inputs,signal);
      if(extra)unseen.forEach((c,i)=>vectors.set(c.version,extra[i]));
    }
    if(source.current())return subset(candidates,vectors);
  }
  return {predict,complete};
}
