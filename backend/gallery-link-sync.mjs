// Keeps the library's links to characters, canvases/productions and Reminique in step with their owners.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { createGalleryCharacterLinks } from './gallery-character-links.mjs';
import { createHash } from 'node:crypto';
import { containsPath as inside, relativeKey as relativeKeyOf, pathKey as key } from './file-paths.mjs';
import { mediaTypeOf } from './gallery-media-types.mjs';
import path from 'node:path';
import { failure, json } from './gallery-common.mjs';

export function createGalleryLinkSync({db,listSources,managedSourceIds,origins,productionLinks,queries,live}){
  let legacyPlaced=false;
  const characterLinks=createGalleryCharacterLinks(db);
  let characterLinksProvider=null,characterRefreshing=null;
  function syncCharacterLinks(rows){const result=characterLinks.replace(rows);if(result.changed)queries.invalidateFolders();return result;}
  function setCharacterLinksProvider(provider){if(provider!==null&&typeof provider!=='function')throw new TypeError('Use a Character relationship provider.');characterLinksProvider=provider;}
  async function refreshCharacterLinks(){
    if(!characterLinksProvider||live.closed)return;
    if(characterRefreshing)return characterRefreshing;
    characterRefreshing=Promise.resolve().then(()=>characterLinksProvider()).then(syncCharacterLinks).catch(()=>{const result=characterLinks.refresh();if(result.changed)queries.invalidateFolders();}).finally(()=>{characterRefreshing=null;});
    return characterRefreshing;
  }
  productionLinks.replace([]);
  let productionLinksProvider=null,productionRefreshing=null,productionProviderRevision=0;
  let productionLinksState={status:'not-configured',count:0};
  const productionStatus=state=>state&&state.status!=='not-configured'&&(state.status!=='ready'||state.count>0)?{productionLinks:state}:{};
  function syncProductionLinks(rows){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const result=productionLinks.replace(rows);if(result.changed)queries.invalidateFolders();
    // (Earlier work is set aside once per start, after the canvases have said what is theirs.)
    if(rows.length&&!legacyPlaced){legacyPlaced=true;try{if(origins.recordLegacy(managedSourceIds()).added)queries.invalidateFolders();}catch{legacyPlaced=false;}}
    productionLinksState={status:'ready',count:result.count};return{...productionLinksState,...result};
  }
  function setProductionLinksProvider(provider){
    if(provider!==null&&typeof provider!=='function')throw new TypeError('Use a production relationship provider.');
    productionLinksProvider=provider;productionProviderRevision++;
    syncProductionLinks([]);productionLinksState={status:provider?'pending':'not-configured',count:0};
  }
  async function refreshProductionLinks({force=false,onStage}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(productionRefreshing)return productionRefreshing;
    if(!productionLinksProvider)return{...productionLinksState};
    const provider=productionLinksProvider,revision=productionProviderRevision;
    productionRefreshing=(async()=>{
      try{
        const rows=await provider({force,...(typeof onStage==='function'?{onStage}:{})});
        if(live.closed||revision!==productionProviderRevision)return{...productionLinksState};
        syncProductionLinks(rows);
      }catch{
        if(live.closed||revision!==productionProviderRevision)return{...productionLinksState};
        // An unavailable derived projection must not hide the user's assets or
        // turn a normal Gallery read into an error. Never copy provider errors.
        syncProductionLinks([]);productionLinksState={status:'unavailable',reason:'production-links-provider-unavailable',count:0};
      }
      return{...productionLinksState};
    })().finally(()=>{productionRefreshing=null;});
    return productionRefreshing;
  }
  function productionAliases({assetIds}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(!Array.isArray(assetIds)||assetIds.length>1000||assetIds.some(id=>typeof id!=='string'||!id||id.length>200))throw failure(400,'Choose bounded exact asset IDs.');
    const rows=db.prepare('SELECT i.id,i.signature,i.relative_path,s.path FROM images i JOIN sources s ON s.id=i.source_id').all();
    const identity=row=>String(row.signature||'').split(':').slice(0,2).join(':');
    const file=row=>key(path.resolve(row.path,row.relative_path));
    const selected=new Set(assetIds);
    return rows.filter(row=>selected.has(row.id)).map(row=>({assetId:row.id,signature:row.signature,
      aliases:rows.filter(other=>other.id!==row.id&&(file(other)===file(row)||(identity(row)!==':'&&identity(row)===identity(other))))
        .map(other=>({assetId:other.id,signature:other.signature})).sort((a,b)=>a.assetId.localeCompare(b.assetId))}));
  }
  // Which library items these files on disk are (null where a file is not listed). Read only; nothing is indexed here.
  function assetsAtFiles(files){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(!Array.isArray(files)||files.length>50000||files.some(file=>typeof file!=='string'||!path.isAbsolute(file)))throw failure(400,'Use bounded absolute file paths.');
    const sources=listSources(),read=db.prepare('SELECT id,signature FROM images WHERE source_id=? AND relative_key=?');
    return files.map(file=>{const full=path.resolve(file);
      for(const s of sources){if(!inside(s.path,full))continue;const relative=path.relative(s.path,full),found=read.get(s.id,relativeKeyOf(relative));if(found)return{assetId:found.id,signature:found.signature};}
      return null;});
  }
  // Only read saved outputs and their exact Library references. Avoid the
  // full gallery, raw file paths and metadata parsing for unrelated files.
  function reminiqueReceipts(collect, evidence) {
    if (evidence) {
      // Classify only owned outputs. A reference or an unrelated version
      // with the same id must not acquire a project's constraints.
      for (const row of db.prepare(`SELECT o.image_id AS id,o.feature,NULL AS role FROM gallery_origin o
          WHERE o.feature IN ('test','film','internal','set-studio')
          UNION ALL SELECT l.image_id AS id,NULL,l.role FROM gallery_production_links l
          JOIN images i ON l.image_id=i.id AND l.signature=i.signature
          WHERE l.generated=1`).iterate()) evidence.catalog(row);
    }
    for (const [table, field, kind] of [
      ['gallery_video_generations','generation','video'],
      ['gallery_music_generations','generation','sound'],
      ['gallery_image_postprocessing','provenance','image'],
      ['gallery_music_videos','provenance','musicVideo'],
      ['gallery_director_films','provenance','film'],
    ]) {
      const pin = kind === 'film' ? '' : ' AND r.signature=i.signature';
      for (const row of db.prepare(`SELECT r.image_id AS id,i.signature,r.${field} AS receipt
          FROM ${table} r JOIN images i ON r.image_id=i.id${pin}
          WHERE i.availability='available'`).iterate()) {
        const value = json(row.receipt);
        if (value) {
          if (evidence?.checkRevisions) evidence.catalog(row);
          collect(kind, row.id, value);
        }
      }
    }
  }
  function reminiqueAssets(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const page = ids.slice(i,i+500);
      const sql = `SELECT i.id,i.file AS name,i.format FROM images i JOIN sources s ON i.source_id=s.id
        WHERE i.id IN (${page.map(() => '?').join(',')}) AND i.availability='available' AND s.status<>'error'`;
      for (const row of db.prepare(sql).iterate(...page)) {
        const media = mediaTypeOf(row.format);
        found.set(row.id, { id:row.id, name:row.name, media });
      }
    }
    return found;
  }
  function productionCatalog({assetIds}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(assetIds!==undefined&&(!Array.isArray(assetIds)||assetIds.length>200000||assetIds.some(id=>typeof id!=='string'||!id||id.length>200)))throw failure(400,'Use bounded exact asset IDs.');
    const select=`SELECT i.id,i.signature,i.format,i.file,i.availability,i.width,i.height,i.modified,i.thumbnail_signature,i.summary,s.status AS source_status
      FROM images i JOIN sources s ON s.id=i.source_id`;
    const requested=assetIds===undefined?null:[...new Set(assetIds)],rows=requested===null?db.prepare(select).all():[];
    if(requested)for(let offset=0;offset<requested.length;offset+=500){const ids=requested.slice(offset,offset+500);rows.push(...db.prepare(select+' WHERE i.id IN('+ids.map(()=>'?').join(',')+')').all(...ids));}
    const items=[];
    for(const r of rows){
      const mediaType=mediaTypeOf(r.format),summary=json(r.summary,{});
      const revision=createHash('sha256').update(r.thumbnail_signature||r.signature).digest('hex').slice(0,16),url=`/api/gallery/images/${encodeURIComponent(r.id)}`;
      items.push({id:r.id,signature:r.signature,format:r.format,file:r.file,title:summary.audio?.title||path.parse(r.file).name,mediaType,width:r.width,height:r.height,modified:r.modified,
        availability:r.source_status==='error'?'unverified':r.availability,thumbnailUrl:url+'/thumbnail?v='+revision,mediaUrl:url+'/file'});
    }
    return{items};
  }
  return{get setCharacterLinksProvider(){return setCharacterLinksProvider;},get refreshCharacterLinks(){return refreshCharacterLinks;},get syncCharacterLinks(){return syncCharacterLinks;},get setProductionLinksProvider(){return setProductionLinksProvider;},get refreshProductionLinks(){return refreshProductionLinks;},get syncProductionLinks(){return syncProductionLinks;},get reminiqueReceipts(){return reminiqueReceipts;},get reminiqueAssets(){return reminiqueAssets;},get productionCatalog(){return productionCatalog;},get productionAliases(){return productionAliases;},get assetsAtFiles(){return assetsAtFiles;},get productionStatus(){return productionStatus;},get productionRefreshing(){return productionRefreshing;},get productionLinksState(){return productionLinksState;}};
}
