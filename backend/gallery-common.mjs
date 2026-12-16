// Small helpers the Gallery service parts share.
import { AUDIO_MIME } from './gallery-audio.mjs';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { relativeKey as relativeKeyOf } from './file-paths.mjs';

export const IMAGE_MIME={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif'};
export const MIME={...AUDIO_MIME,...IMAGE_MIME,'.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.m4v':'video/mp4','.mkv':'video/x-matroska','.avi':'video/x-msvideo'};
export const key=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
export const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
// One way to put a file on the list, whoever adds it (a folder read, a saved picture, a saved film or song):
// the same key, file name, folder and format (.jpeg is kept as jpg, as folder reads always did).
export const fileFormat=relative=>{const ext=path.extname(relative).slice(1).toLowerCase();return ext==='jpeg'?'jpg':ext;};
export function insertFileRow(db,sourceId,relative,info,revision){
  const id='image_'+randomUUID(),format=fileFormat(relative),folder=path.dirname(relative);
  db.prepare('INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,sourceId,relative,relativeKeyOf(relative),path.basename(relative),folder==='.'?'':folder,format,Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),revision,'');
  return{id,source_id:sourceId,format,signature:revision};
}
export function refreshFileRow(db,row,info,revision){
  db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=?").run(Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),revision,row.id);
  return{...row,signature:revision,availability:'available'};
}
export const json=(s,fallback=null)=>{try{return JSON.parse(s);}catch{return fallback;}};
export const now=()=>new Date().toISOString();
export const finite=(n,d,min,max)=>Number.isInteger(Number(n))&&Number(n)>=min&&Number(n)<=max?Number(n):d;
export const metadataRevisionSql=galleryMetadataRevisionSql;
