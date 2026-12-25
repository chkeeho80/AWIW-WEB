import { localDay } from '../shared/local-day.js';
import { musicBpmPattern } from './home-media.mjs';
import { framing } from './reminique-picture.mjs';
import { exactSeconds, requestedSound } from './reminique-video.mjs';
import { exactLength, quantities, requestWords } from './reminique-intent.mjs';

// A direct selection or an unambiguous instruction can supply one side.
// Never use a default, model suggestion, lyric or inferred preference.
export function settingText(idea){
  return requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」/g,' '));
}
export function knownSettings(kind,idea,fixed={}){
  return readSettings(kind,quantities(settingText(idea)),fixed);
}
function readSettings(kind,text,fixed){
  if(!['video','music','image','sfx'].includes(kind))return {};
  const settings={...fixed};
  function add(key,value){
    if(value===undefined)return;
    if(settings[key]!==undefined&&settings[key]!==value)delete settings[key];
    else settings[key]=value;
  }
  if(kind==='image')add('shape',framing(text));
  else if(kind==='sfx')add('seconds',exactLength(text));
  else if(kind==='video'){
    add('shape',framing(text.replace(/(가로|세로|정사각형?)(?=영상|비디오|쇼츠|릴스)/g,'$1 ')
      .replace(/\b(vertical|horizontal|square)(?=[- ](?:video|clip|reel|short)s?\b)/gi,'$1 format')));
    add('generateAudio',requestedSound(text));
    if(!/초\s*씩/.test(text))add('seconds',exactSeconds(text));
  }else{
    if(!/초\s*씩/.test(text))add('seconds',exactLength(text));
    const [hit,other]=text.matchAll(musicBpmPattern);
    const uncertain=/최대|최소|이하|이상|대신|아닌|아니|제외|정도|내외|초과|미만|약\s*\d|\b(?:except|avoid|instead|roughly)\b/i.test(text);
    if(hit&&!other&&!uncertain&&!/(?:\d\s*[-~〜–]|\b(?:not|between|under|over|above|below|from|to))\s*$/i.test(text.slice(0,hit.index))&&
       !/^\s*(?:말고|이상|이하|미만|[-~〜–]\s*\d|\b(?:to|and)\s+\d+)/i.test(text.slice(hit.index+hit[0].length)))add('bpm',Number(hit[1]||hit[2]));
  }
  return settings;
}

// Daily rows alone cannot prove two controls belong to the same scene.
// Keep a separate short-lived binding. Removal, replacement, erasure and
// pruning all revoke it with the underlying setting.
export function setupEditUnits(db){
  db.exec('CREATE TABLE IF NOT EXISTS memory_edit_units('+
    'asset TEXT NOT NULL,field TEXT NOT NULL,unit TEXT NOT NULL,PRIMARY KEY(asset,field)) WITHOUT ROWID;'+
    'CREATE TRIGGER IF NOT EXISTS memory_drop_unit AFTER DELETE ON memory_manual_edits BEGIN '+
    'DELETE FROM memory_edit_units WHERE asset=OLD.asset AND field=OLD.field; END;'+
    'CREATE TRIGGER IF NOT EXISTS memory_replace_unit AFTER UPDATE ON memory_manual_edits BEGIN '+
    'DELETE FROM memory_edit_units WHERE asset=OLD.asset AND field=OLD.field; END;');
}

export function bindEdit(db,asset,entry,matches){
  const {kind,field,asset:unit}=entry;
  if(kind!=='video'&&kind!=='music')return;
  // The editor may save each control separately. Only join the earlier
  // selection if it is still present on this exact saved scene.
  const prior=db.prepare('SELECT field,value FROM memory_edit_units JOIN memory_manual_edits USING(asset,field) WHERE asset=? AND unit=?').all(asset,unit);
  for(const row of prior){
    if(!matches({...entry,field:row.field},JSON.parse(row.value),entry.item))
      db.prepare('DELETE FROM memory_edit_units WHERE asset=? AND field=?').run(asset,row.field);
  }
  db.prepare('INSERT OR REPLACE INTO memory_edit_units VALUES(?,?,?)').run(asset,field,unit);
}

// Rows are already checked for visibility, age, value type and genre.
// Each ordered pair is evaluated independently, with no transitive guesses.
export function combinationReader(report,known,record){
  const siblings=new Map(),groups=new Map();
  function note({asset,unit,kind,scene,field,value,at,id}){
    if(!['video','music'].includes(kind)||(!report&&!Object.keys(known).length))return;
    if(!unit&&asset.startsWith('work:'))return;
    const key=JSON.stringify([asset,unit,kind,scene,localDay(at)]);
    const others=siblings.get(key)||[];
    const current={field,value};
    function pair(given,target){
      if(!report&&known[given.field]!==given.value)return;
      const name=JSON.stringify([kind,scene,given,target.field]);
      if(!groups.has(name))groups.set(name,{kind,scene,given,field:target.field,dates:new Map()});
      record(groups.get(name).dates,id,at,target.value);
    }
    for(const other of others){
      pair(current,other);
      pair(other,current);
    }
    others.push(current);
    siblings.set(key,others);
  }
  return {groups,note};
}

export function conditionalEdits(edits,pairs){
  return edits.map(row=>{
    const candidates=pairs.filter(pair=>pair.kind===row.kind&&pair.scene===row.scene&&pair.field===row.field&&
      !pair.singleWork&&!(row.value!==undefined&&pair.agreesWith===row.value));
    if(!candidates.length)return row;
    // Two different explicit cues can predict contradictory values.
    // A local choice or hold also takes priority over wider correlations.
    const [first]=candidates;
    if(candidates.some(c=>c.value!==first.value))return {...row,value:undefined};
    if(first.value===undefined)return {...row,value:undefined};
    if(row.local&&!first.local&&row.value!==first.value)return row;
    return {...first,state:candidates.find(c=>c.state)?.state||(row.value===first.value?row.state:undefined)};
  });
}
