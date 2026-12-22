export const preference='awiw.composer.image.reminique.pairs';
const star='awiw.reminique.star';
const basename=name=>name.split(/[\\/]/).pop().toLowerCase();
export function pairEnabled(storage){
    try {return storage?.getItem(preference)!=='off';} catch {return true;}
}
export function pairVisible(storage){
    try {return !JSON.parse(storage?.getItem(star)||'{}')?.hidden;} catch {return false;}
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
