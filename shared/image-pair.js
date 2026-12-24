export const preference='awiw.composer.image.reminique.pairs';
export const starPreference='awiw.reminique.star';
const basename=name=>name.split(/[\\/]/).pop().toLowerCase();
export function pairEnabled(storage){
    try {return storage?.getItem(preference)!=='off';} catch {return false;}
}
export function pairVisible(storage){
    try {return !JSON.parse(storage?.getItem(starPreference)||'{}')?.hidden;} catch {return false;}
}
// A storage event only reaches other tabs. Notify this tab on a local change too.
const changed='awiw-memory-suggestions-changed';
export function invalidateSuggestions(){globalThis.window?.dispatchEvent?.(new Event(changed))}
export function watchSuggestions(win,signal,clear,pairs=false){
    win?.addEventListener?.(changed,clear,{signal});
    win?.addEventListener?.('storage',event=>{
        if(event.key===null||event.key===starPreference||(pairs&&event.key===preference))clear();
    },{signal});
}
export function suggestionsVisible(win){
    try{return pairVisible(win?.localStorage)}catch{return false}
}
export function setPairEnabled(storage,value){storage?.setItem(preference,value?'on':'off')}
export function pairText(prompt){
    const text=prompt.trim().replace(/\s+/g,' ');
    if (text.length<2 || text.length>2000 || !/[\p{L}\p{N}]/u.test(text) || /<[|_]|<embedding>|[\p{Cc}\p{Cf}]/u.test(text)) return '';
    return text;
}
export function otherPairs(items,work){
      return items.filter(row=>basename(work.modelName||'')!==basename(row.base) ||
        !work.loras.some(name=>basename(name)===basename(row.file)));
}
