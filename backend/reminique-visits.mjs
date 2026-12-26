import { keyOf } from './reminique-keys.mjs';

const day=86400000;
const invalid=()=>Object.assign(new Error('Invalid dream action.'),{statusCode:400});
const stale=()=>Object.assign(new Error('This dream or work has changed.'),{statusCode:409});

// The only durable links are to specific saved cards. A click, a card and a
// finished result are distinct. Never infer a preference from any of them.
export function createDreamVisits(db,continuity) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dream_visits(
      dream TEXT NOT NULL,work TEXT NOT NULL,offered INTEGER DEFAULT 0,opened INTEGER DEFAULT 0,
      later INTEGER DEFAULT 0,used INTEGER DEFAULT 0,celebrated INTEGER DEFAULT 0,
      PRIMARY KEY(dream,work));
    CREATE TABLE IF NOT EXISTS dream_cards(
      dream TEXT NOT NULL,work TEXT NOT NULL,slot INTEGER NOT NULL,node TEXT NOT NULL,saved_at INTEGER NOT NULL,
      PRIMARY KEY(dream,work,slot));
    CREATE TRIGGER IF NOT EXISTS dream_forget_links AFTER DELETE ON dream_journal BEGIN
      DELETE FROM dream_visits WHERE dream=old.id;
      DELETE FROM dream_cards WHERE dream=old.id;
    END;
  `);
  const read=db.prepare('SELECT * FROM dream_visits WHERE dream=? AND work=?');
  const create=db.prepare('INSERT OR IGNORE INTO dream_visits(dream,work) VALUES(?,?)');
  const linked=db.prepare('SELECT node,slot,saved_at FROM dream_cards WHERE dream=? AND work=?');
  const link=db.prepare('INSERT OR REPLACE INTO dream_cards VALUES(?,?,?,?,?)');
  const recent=db.prepare('SELECT later,opened,used FROM dream_visits WHERE later>0 OR opened>0 OR used>0 ORDER BY MAX(later,opened,used) DESC LIMIT 3');
  const live=db.prepare('SELECT 1 FROM dream_journal WHERE id=?');
  const matches=(dream,slot,node)=>{
    // A canvas made by hand has no text cards: an idea stands there as a picture still to be made.
    if(slot===-1)return node?.kind==='text' && node.text===dream.idea || node?.kind==='image' && node.settings?.prompt===dream.idea;
    const source=dream.sources[slot];
    return !!source?.assetId && source.assetId===node?.assetId && source.kind===node.kind;
  };
  function outputs(dream,board,{node,slot,saved_at}){
    const source=board.nodes.find(n=>n.id===node);
    if(!matches(dream,slot,source)||board.results?.[node]?.earlier)return [];
    if(slot!==-1 && (source.fileId||board.results?.[node]?.status==='done'))return [];
    const outputs=[],own=board.results?.[node];
    if(slot===-1&&source.settings&&own?.status==='done'&&(own.fileId||own.promptId)&&Date.parse(own.at)>=saved_at)outputs.push({to:node,result:own});
    for(const wire of board.wires||[]){
      if(wire.from!==node||wire.to===node)continue;
      const r=board.results?.[wire.to];
      if(r?.status!=='done'||r.earlier||!(r.fileId||r.promptId)||!(Date.parse(r.at)>=saved_at))continue;
      if(['image','video'].includes(source.kind)&&(!Array.isArray(r.inputs)||!r.inputs.includes(node)))continue;
      if(board.nodes.some(n=>n.id===wire.to))outputs.push({to:wire.to,result:r});
    }
    return outputs;
  }
  function status(dream,key,board) {
    const visit=read.get(dream.id,key);
    const slots=[];
    let result=false,focus;
    if(board)for(const {node,slot,saved_at} of linked.all(dream.id,key)) {
      const source=board.nodes.find(n=>n.id===node);
      if(!matches(dream,slot,source))continue;
      focus??={node};
      slots.push(slot);
      // Report a current result on a directly connected card, never that
      // someone finished a film just because they saved a board or added a card.
      const [wire]=outputs(dream,board,{node,slot,saved_at});
      if(wire){result=true;focus={node,...(wire.to===node?{}:{to:wire.to})};}
    }
    return {slots,result,used:!!visit?.used,...(focus?{focus}:{})};
  }
  async function offer(work,signal,journal) {
    const none={invite:false};
    if(!db.prepare('SELECT 1 FROM dream_journal LIMIT 1').get())return none;
    const claim=await continuity.dreamTurn();
    if(!claim)return none;
    const dreams=await journal(work);
    const key=keyOf(work.kind,work.id);
    const history=recent.all();
    const skips=history.filter(row=>row.later>Math.max(row.opened,row.used));
    const now=Date.now();
    if(skips.some(row=>now-row.later<(skips.length>=2?7:3)*day))return none;
    const related=dreams.filter(d=>d.visit && live.get(d.id));
    const finished=related.find(d=>d.visit.result && !read.get(d.id,key)?.celebrated);
    const pick=finished||related.find(d=>!d.visit.used && !d.visit.slots.length && !read.get(d.id,key));
    const turn=pick&&!signal?.aborted&&claim();
    if(!turn)return none;
    create.run(pick.id,key);
    if(finished)db.prepare('UPDATE dream_visits SET celebrated=? WHERE dream=? AND work=?').run(now,pick.id,key);
    else db.prepare('UPDATE dream_visits SET offered=? WHERE dream=? AND work=?').run(now,pick.id,key);
    return {invite:true,...turn,id:pick.id,finished:!!finished,warm:history.some(row=>row.used>row.later)};
  }
  async function handle({body,signal,exact,journal}) {
    const {action,work,id,reply,slot,node}=body;
    if(action==='offer' && exact('work'))return offer(work,signal,journal);
    if(typeof id!=='string' || id.length>80)throw invalid();
    if(action==='respond'){
      if(!exact('work','id','reply') || !['open','later','used','undo'].includes(reply))throw invalid();
    } else if(!['card','linked'].includes(action) || work.kind!=='canvas' ||
        !Number.isInteger(slot) || slot< -1 || slot>2 ||
        !(action==='card'?exact('work','id','slot'):exact('work','id','slot','node') &&
          typeof node==='string' && /^[\w-]{1,160}$/.test(node)))throw invalid();
    let target;
    await journal(work,(d,key,board)=>{if(d.id===id)target={d,key,board};});
    signal?.throwIfAborted();
    if(!target || !live.get(id) || !continuity.enabled())throw stale();
    const {d,key,board}=target;
    const now=Date.now();
    if(action==='respond'){
      if(reply==='open'||reply==='later') {
        const row=read.get(id,key);
        if(!row || (!row.offered&&!row.celebrated))throw stale();
        if(reply==='later')db.prepare('UPDATE dream_visits SET later=? WHERE dream=? AND work=?').run(now,id,key);
        else db.prepare('UPDATE dream_visits SET opened=? WHERE dream=? AND work=?').run(now,id,key);
      } else {
        create.run(id,key);
        db.prepare('UPDATE dream_visits SET used=? WHERE dream=? AND work=?').run(reply==='used'?now:0,id,key);
      }
      return {ok:true};
    }
    if(!board || d.visit.slots.includes(slot))throw stale();
    if(action==='card'){
      if(slot===-1)return {kind:'text',text:d.idea};
      const source=d.sources[slot];
      if(!source?.assetId || !['audio','image','video'].includes(source.kind))throw stale();
      return {kind:source.kind,assetId:source.assetId,title:source.label};
    }
    if(!matches(d,slot,board.nodes.find(n=>n.id===node)))throw stale();
    create.run(id,key);
    link.run(id,key,slot,node,now);
    return {ok:true};
  }
  return {status,handle,outputs};
}
