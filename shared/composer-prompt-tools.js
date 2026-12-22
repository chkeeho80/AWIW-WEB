// Trigger insertion only adds missing phrases; it never rewrites user text.
export function hasPromptTrigger(prompt, trigger) {
  const comparable=value=>String(value||'').normalize('NFC').replace(/\s*,\s*/g,',');
  const words=comparable(trigger).trim();
  if(!words)return false;
  const pattern=words.split(/\s+/u).map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+');
  return new RegExp('(^|[^\\p{L}\\p{N}_])'+pattern+'(?=$|[^\\p{L}\\p{N}_])','iu').test(comparable(prompt));
}

export function insertPromptTriggers(prompt, triggers) {
  let result=String(prompt||'');
  for(const item of triggers||[]){
    const trigger=typeof item==='string'?item.trim():'';
    if(!trigger||hasPromptTrigger(result,trigger))continue;
    const base=result.trimEnd();
    result=base+(base?(/[\n,;.!?]$/.test(base)?' ':', '):'')+trigger;
  }
  return result;
}

// Used only to translate a folder-picker selection into a relative output path.
// The service validates the resulting setting again before compiling a graph.
export function relativeOutputFolder(root, selected) {
  const normalize=value=>{const path=String(value||'').replaceAll('\\','/');return path==='/'?path:path.replace(/\/+$/,'');};
  const base=normalize(root),target=normalize(selected),windows=/^(?:[a-z]:|\/\/)/i.test(base);
  if(!base||!target)return null;
  const a=windows?base.toLowerCase():base,b=windows?target.toLowerCase():target;
  if(b===a)return '.';
  const prefix=a==='/'?'/':a+'/';
  if(!b.startsWith(prefix))return null;
  const relative=target.slice(prefix.length);
  if(relative.split('/').some(part=>!part||part==='.'||part==='..'))return null;
  return relative;
}
