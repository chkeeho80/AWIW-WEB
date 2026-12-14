import { randomUUID } from 'node:crypto';
import { skipsMemory } from './reminique-context.mjs';
import { createRelationship, dayRequest } from './reminique-relationship.mjs';

// Short, direct explanations only. Never assign a deletion to a nearby file,
// interpret a question, or let an AI, pasted transcript or example teach us.
const choices=[
  ['direction','portrait',/^(?:세로(?:형|로)?\s*(?:영상|비디오)|vertical videos?|portrait videos?)/i],
  ['direction','landscape',/^(?:가로(?:형|로)?\s*(?:영상|비디오)|horizontal videos?|landscape videos?)/i],
  ['imageShape','portrait',/^(?:세로(?:형|로)?\s*(?:이미지|그림|사진)|(?:vertical|portrait) (?:images?|pictures?))/i],
  ['imageShape','landscape',/^(?:가로(?:형|로)?\s*(?:이미지|그림|사진)|(?:horizontal|landscape) (?:images?|pictures?))/i],
  ['tempo','fast',/^(?:빠른\s*(?:음악|곡|노래)|fast music)/i],
  ['tempo','slow',/^(?:느린\s*(?:음악|곡|노래)|slow music)/i],
  ['sound','silent',/^(?:(?:무음|소리 없는)\s*영상|silent videos?)/i],
  ['duration','short',/^(?:짧은\s*영상|short videos?)/i],
  ['duration','long',/^(?:긴\s*영상|long videos?)/i],
];
// Only complete, explicit statements. A problem with one result pauses
// that value as a default without assigning the opposite preference.
export const isObjection=row=>row.cause==='avoid'||row.cause==='mismatch';
const reaction=/^(?:안\s*좋아(?:해|합니다)|좋아하지\s*않(?:아|습니다)|선호하지\s*않(?:아|습니다)|싫(?:어|다|어요|습니다)|별로(?:야|예요)|(?:맘|마음)에\s*안\s*들어)(?:요)?$/;
const pastReaction=/^(?:싫었(?:어|던\s*거야)|별로였어|(?:맘|마음)에\s*안\s*들었어)(?:요)?$/;
const lengthIssue=/^(?:(?:영상|비디오|클립)(?:이|가|은|는)?\s*)?(?:너무\s*)?(짧아서|길어서|(?:짧은|긴)\s*(?:영상|클립|비디오)?\s*(?:게|것이|건|이|가))\s*(.+)$/;
function lengthFeedback(words) {
  const m=lengthIssue.exec(words);
  if(!m || !(pastReaction.test(m[2])||reaction.test(m[2])))return;
  return {topic:'duration',value:m[1].startsWith('짧')?'short':'long'};
}
function target(words){
  const match=choices.find(([,,pattern])=>words.match(pattern)?.[0].length===words.length);
  if(match)return {topic:match[0],value:match[1]};
  if(words==='세로'||words==='가로')return {topic:'direction',value:words==='세로'?'portrait':'landscape'};
}
function objection(line){
  const row=(what,cause)=>({action:'choose',...what,cause});
  const text=line.replace(/^(?:내가|난|나는|제가|저는|요즘은?|이제는?)\s*/,'');
  const english=/^i (?:dislike|don['’]t like|do not like|don['’]t prefer|do not prefer) (.+)$/i.exec(text);
  if(english){
    const what=target(english[1]);
    if(what&&/^[a-z ]+$/i.test(english[1]))return row(what,'avoid');
    return;
  }
  const last=/^(?:the |my )?(?:last|previous) (?:clip|video) was too (short|long)$/i.exec(text);
  if(last)return row({topic:'duration',value:last[1].toLowerCase()},'mismatch');
  const specific=/^(?:(?:저번|지난번|전에|아까|어제)(?:에)?\s*(?:만든\s*)?|그\s*)(?:영상|비디오|클립)(?:은|이|가|는)?\s*(.+)$/.exec(text);
  if(specific){
    const what=lengthFeedback(specific[1]);
    if(what)return row(what,'mismatch');
    return;
  }
  // A contrast can withdraw an earlier objection. Never convert its first
  // half into a positive preference or loosen a client's constraint.
  const contrast=/^(.+?)(?:이|가|은|는)?\s*(?:싫(?:은|었던)|(?:맘|마음)에\s*안\s*(?:드는|들었던))\s*(?:게|건|것이|것은)\s*아니라[, ]*(.+)$/.exec(text);
  if(contrast){
    const clarified=target(contrast[1]),what=lengthFeedback(contrast[2]);
    if(!clarified||!what||clarified.topic!=='direction')return;
    return {...row(what,'mismatch'),clarified};
  }
  for(const [topic,value,pattern] of choices){
    const head=pattern.exec(text);
    if(!head)continue;
    const tail=text.slice(head[0].length).replace(/^(?:은|는|을|를|이|가)?\s*/,'');
    if(reaction.test(tail))return row({topic,value},'avoid');
  }
}
const cleanup=[
  ['space',/^(?:(?:저장|디스크|하드)?\s*(?:공간|용량)(?:이|을|가)?\s*(?:모자라서|없어서|부족해서|부족으로|때문에|확보하려고|확보를? 위해|비우려고|아끼려고)|to (?:free up|save) (?:disk )?space|because i (?:ran out of|needed) (?:disk )?space)$/i],
  ['duplicate',/^(?:중복(?:이라서?|이어서|이니까)|같은 게 있어서|because (?:it was a duplicate|they were duplicates))$/i],
  ['finished',/^(?:(?:프로젝트|작업)(?:이|가)? 끝나서|because the project (?:was over|ended))$/i],
  ['defect',/^(?:(?:소리|음질|오디오|화질|화면|영상)(?:이|가)?\s*(?:깨져서|깨졌어서|끊겨서)|because the (?:sound|audio|video) was (?:broken|distorted))$/i],
];
const causes=[
  ['shorts',/^(?:(?:유튜브\s*)?(?:쇼츠|숏츠|릴스)(?:용|용으로|용이라서?|에 올리려고| 때문에)|for (?:youtube )?(?:shorts|reels))$/i],
  ['brief',/^(?:(?:의뢰인|고객|클라이언트)(?:이|가)?\s*(?:요청해서|원해서|요청으로|요청이라서?|요구사항이라서?)|납품용(?:으로|이라서?)?|for (?:a |the |my )?client|because (?:a |the |my )?client (?:asked for|required) (?:it|them))$/i],
  ['trial',/^(?:(?:테스트|실험)(?:용|로|용으로|용이라서?|하려고|해 보려고|해보려고| 삼아)?|시험 삼아|(?:as|for) (?:a |an )?(?:test|experiment))$/i],
];
const deletion=/^(?:지웠어|지웠어요|지운 거야|지운 거예요|삭제했어|삭제했어요|삭제한 거야|삭제했습니다|지웠습니다)$/;
const retry=/^(?:다시 (?:만들었어|만들었어요|만든 거야|뽑았어|생성했어)|재생성했어)$/;
const object=/^(?:(?:그|이|저|아까 그|어제 만든|아까 만든)\s*)?(?:(?:세로|가로)\s*)?(?:영상|작품|파일|사진|그림|이미지|음악|노래|결과물|거|걸)(?:은|는|을|를|이|가)?\s*/;
function neutral(action,words) {
  const cause=cleanup.find(([,pattern])=>pattern.test(words))?.[0];
  if (cause) return {action,cause,topic:'',value:''};
}
export function explainedChoice(text) {
  if (typeof text!=='string' || !text || text.length>180 || /[\n\r?？]/.test(text) || skipsMemory(text)) return;
  const line=text.trim().replace(/[.!~ㅋㅎ ]+$/u,'').normalize('NFKC').replace(/\s+/g,' ')
    .replace(/^(?:응|아니|맞아|사실|그냥)[, ]+/, '');
  const negative=objection(line);
  if(negative)return negative;
  const first=line.replace(/^(?:내가|난|나는|제가|저는)\s*/,'')
    .replace(/^(?:아까|어제|이번에는|이번엔|이번에|그때|요즘|이제는|이제)\s*/,'');
  const words=first.replace(/^그건\s*/,'').replace(object,'').replace(/^(?:맘에 안 들어서|마음에 안 들어서|싫어서|별로라서)\s*(?:지운|삭제한)\s*(?:게|건) 아니라\s*/,'');
  const english=/^i (deleted|removed|redid|remade) (?:it|them|the (?:file|video|image)) (.+)$/i.exec(line);
  if (english) return neutral(/deleted|removed/i.test(english[1])?'delete':'retry',english[2]);
  const past=/^(.+?)\s*(지웠.+|지운 .+|삭제.+|다시 .+|재생성.+)$/.exec(words);
  if (past && (deletion.test(past[2]) || retry.test(past[2])))
    return neutral(deletion.test(past[2])?'delete':'retry',past[1].trim());
  const explicit=/^(?:지운|삭제한)\s*(?:건|이유는) (.+?)(?:이야|야|이었어|였어|이었어요|였어요)$/.exec(words);
  if (explicit) return neutral('delete',explicit[1].replace(/때문$/,'때문에'));
  const en=/^i (?:only )?(made|chose|used|prefer|like) (.+)$/i.exec(line);
  const subject=(en?.[2]||first).replace(/^(?:그|이번|이)\s+/,'');
  for (const [topic,value,pattern] of choices) {
    const match=pattern.exec(subject);
    if (!match) continue;
    const tail=subject.slice(match[0].length).replace(/^(?:은|는|을|를|이|가)?\s*/,'');
    // A choice made just for this occasion is not a general preference.
    if (en ? /^(?:prefer|like)$/i.test(en[1]) && !tail :
      /^(?:(?:원래|평소에도|평소에|이제|이제는|개인적으로|더) )?(?:좋아|좋아요|좋아해|좋아해요|선호해|선호해요|내 취향이야)$/.test(tail))
      return /(?:이번|그때|어제|아까|오늘)/.test(line)?undefined:{action:'choose',topic,value,cause:'personal'};
    const why=en?tail:tail.replace(/^(?:(?:만든|고른|선택한|쓴) (?:건|이유는) |그냥 )/,'')
      .replace(/\s*(?:만들었어|만들었어요|고른 거야|만든 거야|만든 거예요|골랐어|선택했어|썼어|쓴 거야|한 거야|이었어|였어|이야|야)$/,'')
      .replace(/때문$/,'때문에');
    if (why===tail && !en) return;
    const cause=causes.find(([,p])=>p.test(why))?.[0];
    if (cause && (cause!=='shorts' || ['direction','duration','sound'].includes(topic)))
      return {action:'choose',topic,value,cause};
    return;
  }
}

const retention=30*86400000;
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
export function createReasonJournal(db) {
  db.exec("CREATE TABLE IF NOT EXISTS choice_reasons (slot TEXT PRIMARY KEY, message TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, action TEXT NOT NULL, cause TEXT NOT NULL, topic TEXT NOT NULL, value TEXT NOT NULL, at TEXT NOT NULL);"+
    "CREATE TABLE IF NOT EXISTS choice_reason_settings (id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);"+
    "INSERT OR IGNORE INTO choice_reason_settings VALUES(1,1,0);"+
    "CREATE TABLE IF NOT EXISTS choice_question_settings (id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL,next_at INTEGER NOT NULL);"+
    "INSERT OR IGNORE INTO choice_question_settings VALUES(1,1,0,0)");
  const settings=()=>db.prepare('SELECT enabled,revision FROM choice_reason_settings WHERE id=1').get();
  const relationship=createRelationship(db);
  function questions() {
    const {enabled,revision,nextAt}=db.prepare('SELECT enabled,revision,next_at nextAt FROM choice_question_settings WHERE id=1').get();
    return {enabled:!!enabled,revision,nextAt};
  }
  const prune=db.prepare('DELETE FROM choice_reasons WHERE at<=?');
  const cutoff=()=>new Date(Date.now()-retention).toISOString();
  prune.run(cutoff());
  const select=db.prepare("SELECT c.token,c.action,c.cause,c.topic,c.value,c.at FROM choice_reasons c JOIN messages m ON m.id=c.message JOIN rooms r ON r.id=m.room_id "+
    "WHERE c.at>? AND c.cause<>'superseded' AND r.deleted_at IS NULL AND r.purpose='general' AND m.role='user' AND m.status='complete' AND m.created_at=c.at ORDER BY m.seq DESC");
  function read(hidden=[],includeRelationship=true) {
    const {enabled,revision}=settings();
    const items=select.all(cutoff()).filter(row=>!hidden.includes(row.topic));
    const state={enabled:!!enabled,revision,questions:questions(),items};
    if (includeRelationship) {
      state.relationship=relationship.read();
      state.questions.nextAt=Math.max(state.questions.nextAt,state.relationship.until,state.relationship.quietUntil);
    }
    return state;
  }
  function save(message,option,history) {
    if (option?.mode!=='auto' || !Number.isSafeInteger(option.revision) || option.topics ||
        message.role!=='user' || message.status!=='complete' || message.attachments.length || !settings().enabled) return;
    const quietToday=dayRequest(message.content);
    if (quietToday!==undefined && history?.allowsReason?.(option.revision,'')) {
      const {revision,quietUntil}=relationship.read();
      if (!quietToday && !quietUntil) return;
      relationship.update({revision,quietToday});
      return {quietToday};
    }
    const row=explainedChoice(message.content);
    if (!row || !history?.allowsReason?.(option.revision,row.topic)) return;
    if(row.clarified&&!history.allowsReason(option.revision,row.clarified.topic))delete row.clarified;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result=write(message,row,false);
      if(row.clarified)history.clarifyCompanion?.(row.clarified,Date.parse(message.createdAt));
      db.exec('COMMIT');
      return result;
    } catch (error) {db.exec('ROLLBACK');throw error;}
  }
  // Retire the actual objection instead of masking it with the later
  // length feedback. Forgetting that feedback must not reactivate it.
  function clarify({topic,value},at) {
    db.prepare("UPDATE choice_reasons SET cause='corrected' WHERE slot=? AND at<=? AND cause IN ('avoid','mismatch') "+
      "AND message IN (SELECT m.id FROM messages m JOIN rooms r ON m.room_id=r.id WHERE r.deleted_at IS NULL AND r.purpose='general')")
      .run(topic+'/'+value,at);
  }
  function write(message,row,fromQuestion) {
    prune.run(cutoff());
    const {topic,value,cause,action}=row;
    const slot=topic?topic+'/'+value:action+'/'+cause;
    // Still one slot per topic/value. Forgetting the replacement must not
    // make an older, contradictory declaration become current again.
    if(cause==='personal')
      db.prepare("UPDATE choice_reasons SET cause='superseded' WHERE topic=? AND cause='personal' AND value<>?").run(topic,value);
    const token=randomUUID();
    db.prepare("INSERT INTO choice_reasons VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET message=excluded.message,token=excluded.token,cause=excluded.cause,at=excluded.at")
      .run(slot,message.id,token,action,cause,topic,value,message.createdAt);
    if(row.clarified)clarify(row.clarified,message.createdAt);
    const mode=relationship.record(message.id,fromQuestion?'answered':'told');
    return {action,cause,topic,value,token,revision:settings().revision,mode};
  }
  function update(body) {
    if (!body || Object.keys(body).length!==2 || !Number.isSafeInteger(body.revision) || body.revision<0)
      throw fail(400,'Invalid reason settings.');
    let changes;
    if (typeof body.asking==='boolean') {
      ({changes}=db.prepare('UPDATE choice_question_settings SET enabled=?,revision=revision+1 WHERE id=1 AND revision=?').run(+body.asking,body.revision));
    } else if (typeof body.enabled==='boolean') {
      ({changes}=db.prepare('UPDATE choice_reason_settings SET enabled=?,revision=revision+1 WHERE id=1 AND revision=?').run(+body.enabled,body.revision));
    } else if (typeof body.forget==='string' && /^[0-9a-f-]{36}$/.test(body.forget)) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row=db.prepare('DELETE FROM choice_reasons WHERE token=? AND (SELECT revision FROM choice_reason_settings WHERE id=1)=? RETURNING message').get(body.forget,body.revision);
        if (row) relationship.forget(row.message);
        changes=!!row;
        db.exec('COMMIT');
      } catch (error) {db.exec('ROLLBACK');throw error;}
    } else throw fail(400,'Invalid reason option.');
    if (!changes) throw fail(409,'Reason changed.');
    return {ok:true};
  }
  // One device-wide interval. No question text, silence history, or guesses
  // about the user's mood are stored. A second tab cannot claim the same turn.
  function latest(room,user,reply) {
    return !!db.prepare("SELECT 1 FROM messages m JOIN rooms r ON r.id=m.room_id JOIN messages u ON u.id=m.parent_id "+
      "WHERE r.id=? AND r.deleted_at IS NULL AND r.purpose='general' AND u.id=? AND u.room_id=r.id AND u.role='user' AND u.status='complete' "+
      "AND m.id=? AND m.role='assistant' AND m.status='complete' AND m.seq=(SELECT max(seq) FROM messages WHERE room_id=r.id)").get(room,user,reply);
  }
  function claim(revision,interval=7*86400000) {
    const now=Date.now();
    return !!db.prepare('UPDATE choice_question_settings SET next_at=?,revision=revision+1 WHERE enabled=1 AND revision=? AND next_at<=?')
      .run(now+interval,revision,now).changes;
  }
  function respond(revision,message,action,row) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const until=Date.now()+(action==='answer'?1:14)*86400000;
      const {changes}=db.prepare('UPDATE choice_question_settings SET next_at=?,enabled=?,revision=revision+1 WHERE enabled=1 AND revision=?')
        .run(action==='mute'?0:until,action==='mute'?0:1,revision);
      if (!changes) throw fail(409,'Question changed.');
      const explanation=action==='answer'?write(message,row,true):null;
      if (action==='skip') relationship.record(message.id,'skipped');
      db.exec('COMMIT');
      return explanation?{ok:true,explanation}:{ok:true};
    } catch (error) {db.exec('ROLLBACK');throw error;}
  }
  return {read,save,clarify,update,latest,claim,respond,updateRelationship:relationship.update,recordStar:relationship.recordStar};
}

// Merge only fixed labels. The evidence counts always describe behaviour,
// never the user's words. No statement or reason is exported through MCP.
export function applyReasons(data,settings,companion=[]) {
  if (!settings?.enabled) return;
  const time=row=>typeof row.at==='number'?row.at:Date.parse(row.at)||0;
  const rows=[...settings.items,...companion].sort((a,b)=>time(b)-time(a));
  const latest=new Map();
  for(const row of rows){
    if(!row.topic||row.cause==='corrected'||data.hidden.includes(row.topic))continue;
    const key=row.topic+'/'+row.value;
    if(!latest.has(key))latest.set(key,row);
  }
  const stated=new Map();
  for(const row of latest.values()){
    if(row.cause==='personal'&&!stated.has(row.topic))stated.set(row.topic,row.value);
  }
  if(stated.size)data.preferences=Object.fromEntries(stated);
  for (const item of data.items) {
    const topic=({pickedVideo:'direction',pickedImage:'imageShape'})[item.topic]||item.topic;
    const limited=value=>latest.get(topic+'/'+value);
    const current=limited((item.assessment||item.recent).top);
    if(stated.has(topic)){item.stated=stated.get(topic);continue;}
    if (current) item.deferred=current.cause==='shorts'?'shorts':isObjection(current)?current.cause:'auto';
    if (limited(item.assessment?item.assessment.previous?.top:item.earlier.top)) item.deferPrevious=true;
  }
}
