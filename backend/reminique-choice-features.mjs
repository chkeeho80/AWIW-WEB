import { forecastChoice } from './reminique-choice-judgment.mjs';
import { selectPreference } from './reminique-choice-preference.mjs';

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

// Only receive the rows that survived the journal's privacy, revision and
// test filters. Look up missing vectors in the existing asset index in bulk.
export function choiceFeatures(db,source,rows,candidates) {
  if(!source?.current())return;
  const vectors=new Map(),scored=recordedChoiceFeatures(db,source,rows);
  for(const row of rows){
    const saved=scored.get(row.seq);
    if(saved)row.candidates.forEach((c,i)=>vectors.set(c.version,saved[i]));
  }
  const missing=[...candidates,...rows.flatMap(r=>r.candidates)].filter(c=>!vectors.has(c.version));
  if(missing.length)for(const [key,v] of source.lookup(missing))vectors.set(key,v);
  // Index lookups can supply missing features, never a track record for
  // a different encoder. Credit requires a forecast from this model.
  const history=rows.map(r=>({...r,decision:scored.has(r.seq)?r.decision:undefined,
    semantic:subset(r.candidates,vectors)}));
  function predict(list,now) {
    const values=subset(list,vectors);
    const choice=selectPreference(values,history,now);
    return choice?{candidates:list,...choice}:forecastChoice(list,rows,now);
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
