// Makes the library table's list (gallery-table.mjs) away from the server's own thread. Over 40,000 pictures, reading
// every row and each picture's base model takes a second or more; on the server's thread nothing else answered meanwhile.
// It reads the catalog on its own read-only connection and writes nothing but the kept list file beside the far tiles.
import {parentPort} from 'node:worker_threads';
import {promises as fs} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {browseScope,galleryBasesSql} from './gallery-queries.mjs';
import {createGalleryModelFamilyIndex} from './gallery-model-families.mjs';
import {normalizeSearch} from './gallery-search.mjs';
import {tableRowsSql,tableList,keptListBody} from './gallery-table.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

let db=null,openedAt='',bases=null,characters='[]';
function open(location){
  if(db&&openedAt===location)return db;
  try{db?.close();}catch{/* already closed */}
  db=new DatabaseSync(location,{readOnly:true});openedAt=location;
  db.exec('PRAGMA busy_timeout=5000');
  // The server's connection hides pictures that belong to a character; the ids it uses come with each job.
  db.function('awiw_gallery_character_ids',()=>characters);
  db.function('awiw_gallery_base_key',{deterministic:true},value=>normalizeSearch(value));
  bases=db.prepare(galleryBasesSql(createGalleryModelFamilyIndex(db)));
  return db;
}
async function keep(file,made){
  const temporary=file+'.'+randomUUID()+'.tmp';
  try{await fs.writeFile(temporary,keptListBody(made),{flag:'wx'});await replaceAtomicFile(temporary,file);}
  catch{/* the next list made is kept instead */}finally{await fs.unlink(temporary).catch(()=>{});}
}
parentPort.on('message',async job=>{
  try{
    characters=typeof job.characters==='string'?job.characters:'[]';
    const catalog=open(job.location),media=browseScope({mediaType:job.mediaType||'image'});
    let rows;try{rows=catalog.prepare(tableRowsSql(media,'INDEXED BY images_table_cover')).all(...media.args);}catch{rows=catalog.prepare(tableRowsSql(media,'')).all(...media.args);}
    const resolved=new Map();for(const row of bases.all())resolved.set(row.id,row.base);
    const made=tableList(rows,resolved,job.mediaType,job.revision);
    parentPort.postMessage({id:job.id,made});
    await keep(job.listFile,made);
  }catch(error){parentPort.postMessage({id:job.id,error:String(error?.message||error)});}
});
