// A comparison is one condition on one saved draft. The same writer and
// medium must be used on both sides. A missing second measurement is not a
// failed repair. Only fixed vocabulary and outcomes may cross this boundary.
const fields={
  image:['imageShape','photoTemperature','photoContrast','photoSaturation'],
  video:['direction','duration','sound'],
  music:['musicLength','musicVocals','musicGenre','tempo'],
  voice:['voiceText','voiceSpeaker','voiceLanguage','voicePace','voiceTone'],
  sfx:['sfxLength','sfxSource','sfxDistance','sfxIntensity','sfxIsolation'],
};
const scenes=['place','object','time','weather','style','subject','detail'];
const phrases={image:scenes,video:scenes,music:['instrument'],voice:['delivery'],sfx:['place','object','detail']};
const media=new Map(Object.entries(fields).flatMap(([kind,topics])=>topics.map(topic=>[topic,kind])));
const valid=new Set(['match','different','missing','uncertain']);

export const isCueTopic=(kind,topic)=>Object.hasOwn(phrases,kind)&&phrases[kind].includes(topic);

export function setupDraftPairs(db){
  // Keep semantic checks out of writer routing and structured-field
  // checks. Historical pairs have no known exposure to a reminder.
  db.exec(`CREATE TABLE IF NOT EXISTS memory_draft_pairs(
    asset TEXT NOT NULL, slot INTEGER NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL,
    topic TEXT NOT NULL, initial TEXT NOT NULL, final TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY(asset,slot)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_draft_age ON memory_draft_pairs(at);
    CREATE INDEX IF NOT EXISTS memory_draft_writer ON memory_draft_pairs(actor,kind,at);
    CREATE TRIGGER IF NOT EXISTS memory_forget_draft_pairs AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_draft_pairs WHERE asset=NEW.asset;
    END;`);
  if(!db.prepare('PRAGMA table_info(memory_draft_pairs)').all().some(col=>col.name==='reminded'))
    db.exec('ALTER TABLE memory_draft_pairs ADD COLUMN reminded INTEGER CHECK(reminded IN (0,1))');
}

const allowed=(kind,{topic,initial,final},blocked)=>
  !blocked.has('medium')&&!blocked.has(topic)&&valid.has(initial)&&valid.has(final)&&
  (media.get(topic)===kind||isCueTopic(kind,topic));

// The ordinary intervention table already holds some structured before/after
// checks. Never record a second copy or guess a reminder from the final text.
export function extraDraftPairs(plan,blocked){
  const kind=plan.stage==='render'?'image':plan.stage;
  const rows=[...plan.pairs];
  if(!plan.focus){
    for(const {topic,state} of plan.checks){
      const after=plan.verified.find(item=>item.topic===topic);
      if(after)rows.push({topic,initial:state,final:after.state});
    }
  }
  return rows.filter(row=>allowed(kind,row,blocked)&&allowed(kind,row,plan.blocked))
    .map(({topic,initial,final,reminded})=>({kind,topic,initial,final,reminded}));
}

export function storeDraftPairs(db,asset,actor,pairs,at){
  if(!pairs.length)return 0;
  const insert=db.prepare(`INSERT OR IGNORE INTO memory_draft_pairs
    (asset,slot,kind,actor,topic,initial,final,at,reminded) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)`);
  let added=0;
  for(const [slot,{kind,topic,initial,final,reminded}] of pairs.entries()){
    added+=insert.run(asset,slot,kind,actor,topic,initial,final,at,reminded??null,asset).changes;
  }
  return added;
}

function transition(initial,final){
  if(initial==='uncertain'||final==='uncertain')return 'uncertain';
  if(initial==='match')return final==='match'?'kept':'regressed';
  return final==='match'?'fixed':'unresolved';
}

export function draftAttribution(db,blocked,writers){
  if(blocked.has('medium'))return [];
  const groups=new Map();
  function observe({kind,actor,topic,initial,final,n}){
    if(!writers.has(actor)||!Object.hasOwn(fields,kind)||!allowed(kind,{topic,initial,final},blocked))return;
    const key=actor+'/'+kind;
    if(!groups.has(key))groups.set(key,{actor,name:writers.get(actor),kind,topics:new Map()});
    const group=groups.get(key);
    if(!group.topics.has(topic))group.topics.set(topic,{topic,kept:0,fixed:0,unresolved:0,regressed:0,uncertain:0});
    group.topics.get(topic)[transition(initial,final)]+=n;
  }
  // Older releases can contribute only when both same-draft checks exist.
  const paired=db.prepare(`SELECT c.actor,c.topic,c.outcome AS initial,a.verified AS final,COUNT(*) AS n
    FROM memory_model_checks c JOIN memory_model_actions a USING(asset,stage,topic)
    WHERE c.stage='draft' AND a.action IN ('plain','remind')
    GROUP BY c.actor,c.topic,c.outcome,a.verified`);
  for(const row of paired.iterate())observe({...row,kind:media.get(row.topic)});
  const extras=db.prepare(`SELECT kind,actor,topic,initial,final,COUNT(*) AS n FROM memory_draft_pairs
    GROUP BY kind,actor,topic,initial,final`);
  for(const row of extras.iterate())observe(row);
  return [...groups.values()].map(({topics,...group})=>({...group,topics:[...topics.values()]}));
}
