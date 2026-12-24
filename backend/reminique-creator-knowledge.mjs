import { createCreatorRefresh } from './reminique-creator-refresh.mjs';
import { creatorRules, creatorReferences } from './reminique-creator-analysis.mjs';
import { receiptKey } from './reminique-keys.mjs';

// One replaceable analysis per local model. Neither personal decisions nor
// copies of the creator's description belong in this index.
const analysisKey='creator-v1';
const partialKey=analysisKey+'-rules';
const fields=new Set(['start','usable','limit','sample','steps','cfg','trigger','prompt','risk','fix','style','pair']);
const states=new Set(['confirmed','conditional','reference','hold']);
const providers=new Set(['local','claude','codex','rule']);

export function setupCreatorKnowledge(db) {
  db.exec('CREATE TABLE IF NOT EXISTS creator_knowledge('+
    'asset TEXT PRIMARY KEY,source_key TEXT NOT NULL,analysis_key TEXT NOT NULL,'+
    'facts TEXT NOT NULL CHECK(json_valid(facts) AND json_type(facts)=\'array\'),updated_at INTEGER NOT NULL) WITHOUT ROWID');
}

// Offsets address the normalized original, never a translated or redacted prompt.
function span(text,quote) {
  if (typeof quote!=='string' || !quote.trim() || quote.length>512) return;
  const at=text.indexOf(quote);
  if (at<0 || text.indexOf(quote,at+1)!==-1) return;
  return [at,at+quote.length,receiptKey(quote)];
}
function restore(text,range) {
  if (!Array.isArray(range)) return;
  const [start,end,digest]=range;
  if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>text.length||end-start>512) return;
  const quote=text.slice(start,end);
  if (receiptKey(quote)===digest) return quote;
}
function valid(f) {
  return providers.has(f?.provider)&&fields.has(f?.field)&&states.has(f.state)&&
    (f.field!=='sample'||f.state==='reference'||f.state==='hold')&&
    (f.state!=='conditional'||!!f.condition);
}
function pack(text,f) {
  if (!valid(f)) return;
  const quote=span(text,f.quote),condition=f.condition==null?null:span(text,f.condition);
  const value=quote && f.value!=null?span(f.quote,f.value):null;
  if (!quote || (f.value!=null&&!value) || (f.condition!=null&&!condition)) return;
  return {provider:f.provider,field:f.field,state:f.state,quote,value,condition};
}
function unpack(text,f) {
  if (!valid(f)) return;
  const quote=restore(text,f.quote),condition=f.condition===null?null:restore(text,f.condition);
  const value=quote && f.value!==null?restore(quote,f.value):null;
  if (quote && (f.value===null||value) && (f.condition===null||condition)) return {provider:f.provider,field:f.field,state:f.state,quote,value,condition};
}

// Only trusted server analyzers can submit classified evidence. A ticket is
// single-use, process-local and superseded by a newer request for this asset.
export function createCreatorKnowledge({source,access,catalog,store,busy,allowed,onPending}) {
  const pending=new Map();
  function current(id,db=access(id)) {
    if (!db) return;
    const item=source(id);
    if (!item) return item;
    const {text,...identity}=item;
    return {db,item,key:receiptKey([identity,receiptKey(text)])};
  }
  const cancel=id=>id===undefined?pending.clear():pending.delete(id);
  function check(db,id) {
    if (!allowed(id)) return false;
    const row=current(id,db);
    if (pending.get(id)?.key!==row?.key) cancel(id);
    if (row===undefined) return false;
    const saved=db.prepare('SELECT source_key,analysis_key FROM creator_knowledge WHERE asset=?').get(id);
    if (row && saved?.source_key===row.key) {
      if (saved.analysis_key===analysisKey) return false;
      if (saved.analysis_key===partialKey) return true;
    }
    if (saved) db.prepare('DELETE FROM creator_knowledge WHERE asset=?').run(id);
    if (!row||!onPending) return !!row;
    const {facts,review}=creatorRules(row.item.text);
    const evidence=facts.map(f=>pack(row.item.text,f)).filter(Boolean);
    const needsAI=review||evidence.length!==facts.length;
    write(row,id,evidence,needsAI?partialKey:analysisKey);
    return needsAI;
  }
  function write(row,id,evidence,key) {
    row.db.prepare('INSERT OR REPLACE INTO creator_knowledge VALUES(?,?,?,?,?)')
      .run(id,row.key,key,JSON.stringify(evidence),Date.now());
  }
  const updates=catalog&&createCreatorRefresh({catalog,store,check,cancel,busy,onPending});
  function begin(id) {
    const row=current(id);
    if (!row) return;
    if (pending.size>=64&&!pending.has(id)) pending.delete(pending.keys().next().value);
    const ticket=Object.freeze({...row.item,asset:id});
    pending.set(id,{ticket:new WeakRef(ticket),key:row.key});
    return ticket;
  }
  function save(ticket,facts) {
    const id=ticket?.asset,job=pending.get(id);
    if (!job||job.ticket.deref()!==ticket) return false;
    pending.delete(id);
    if (!Array.isArray(facts)||!facts.length||facts.length>64) return false;
    const row=current(id);
    if (!row||job.key!==row.key) return false;
    const evidence=facts.map(f=>pack(row.item.text,f)).filter(Boolean);
    if (!evidence.length) return false;
    write(row,id,evidence,analysisKey);
    updates?.complete(id);
    return true;
  }
  function finish(ticket,data,provider) {
    const {text}=ticket;
    const {facts}=creatorRules(text);
    const combined=creatorReferences(data,provider,text,facts);
    if (combined.length===facts.length) {
      // An empty or ungrounded answer is not a successful analysis. Leave
      // the partial row for the next scan without spinning on this model.
      const id=ticket.asset;
      if (pending.get(id)?.ticket.deref()===ticket) {
        pending.delete(id);
        if (provider==='local') updates?.defer(id);
      }
      return false;
    }
    return save(ticket,combined);
  }
  function read(ids) {
    const result=new Map();
    if (!Array.isArray(ids)||ids.length>64) return result;
    let query;
    for (const id of new Set(ids)) {
      const db=access(id);
      if (!db) continue;
      // Misses must not parse model metadata or Civitai's full version document.
      query??=db.prepare('SELECT facts,updated_at,source_key FROM creator_knowledge WHERE asset=? AND analysis_key IN (?,?)');
      const data=query.get(id,analysisKey,partialKey);
      if (!data) continue;
      const row=current(id,db);
      if (!row || data.source_key!==row.key) continue;
      const facts=JSON.parse(data.facts).map(f=>unpack(row.item.text,f)).filter(Boolean);
      if (facts.length) result.set(id,{sourceKey:row.key,updatedAt:data.updated_at,facts});
    }
    return result;
  }
  return {
    begin,save,read,cancel,finish,
    next:()=>updates?.next(),
    waiting:id=>updates?.waiting(id),
    pending:limit=>updates?.pending(limit)??[],
    refresh(id) {
      if (id) updates?.change(id);
      else if (updates) updates.reset();
      else cancel();
    },
    forget(id) {cancel(id);updates?.discard(id);},
    close() {cancel();updates?.close();}
  };
}
