import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { normalizeCachedGeneration } from './gallery-metadata.mjs';
import { galleryModelCheck } from './gallery-relations-index.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { imageModelReader } from './reminique-image-knowledge.mjs';
import { pictureResources, recordedParameters } from './reminique-knowledge.mjs';
import { pairingScope } from './reminique-library-scope.mjs';

const fields=['Size','Steps','CFG','Sampler','Scheduler'];

// Per-request only. What one current picture recorded about how it was made.
function pictureRecords({db,library,localFilenameAnswersFor,excluded,tests,canvas}) {
  let reader,query,whole,scope,names;
  // Without the settings, pictures with the same record are read once.
  const named=new Map();
  return (id,revision,full=true)=>{
    if (!revision || excluded.has(id) || tests?.has(revisionKey(id,revision))) return;
    if (!reader) {
      scope=pairingScope(excluded,{canvas});
      reader=imageModelReader({getModel:key=>library.getModel(key),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
      query=columns=>db.prepare(`SELECT ${columns} FROM images i JOIN sources s ON s.id=i.source_id
        JOIN gallery_relation_documents d ON d.image_id=i.id
        WHERE i.id=? AND i.signature=? AND ${scope.sql}`);
    }
    if (!full) {
      names??=query('i.file,d.relations');
      const record=names.get(id,revision,...scope.args);
      if (record && !named.has(record.relations)) named.set(record.relations,
        pictureResources({file:record.file,originalMetadata:{},relations:JSON.parse(record.relations)},reader,false));
      return record && named.get(record.relations);
    }
    whole??=query(`i.file,i.metadata,i.modified,d.relations,EXISTS(SELECT 1 FROM gallery_image_postprocessing p
      WHERE p.image_id=i.id AND p.signature=i.signature) postprocessed`);
    const record=whole.get(id,revision,...scope.args);
    if (!record) return;
    const relations=JSON.parse(record.relations);
    if (!Array.isArray(relations) || !relations.length || relations.length>200) return;
    const cached=decodeGalleryMetadata(record.metadata);
    if (!Array.isArray(cached?.parameters) || !Array.isArray(cached.references)) return;
    const originalMetadata=normalizeCachedGeneration(cached,{filename:record.file});
    if (originalMetadata.status==='invalid') return;
    return {postprocessed:!!record.postprocessed,at:Date.parse(record.modified),words:originalMetadata.positive||'',parameters:recordedParameters(originalMetadata),
      ...pictureResources({file:record.file,originalMetadata,relations},reader)};
  };
}

const plain=file=>!!file && !/[:\\/\p{Cc}\p{Cf}]/u.test(file);
const once=parameters=>parameters.filter(p=>fields.includes(p.label) && parameters.filter(q=>q.label===p.label).length===1);

// Pictures of a day someone named, the newest first.
export function picturesMade(db,{from,to,excluded,canvas}) {
  const scope=pairingScope(excluded,{canvas});
  return db.prepare(`SELECT i.id,i.signature AS revision FROM images i JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE ${scope.sql} AND i.modified>=? AND i.modified<? ORDER BY i.modified DESC LIMIT 120`).all(...scope.args,new Date(from).toISOString(),new Date(to).toISOString());
}

/** The size and the day of what was made in the last months; for films also how long they are. */
export function recentMade(db,{media,excluded}) {
  const scope=pairingScope(excluded,{}),since=new Date(Date.now()-90*86_400_000).toISOString(),row=({id,modified,...rest})=>({id,at:Date.parse(modified),...rest});
  if (media==='image') return db.prepare(`SELECT i.id,i.signature AS revision,i.modified,i.width,i.height FROM images i JOIN sources s ON s.id=i.source_id JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE ${scope.sql} AND i.modified>=? ORDER BY i.modified DESC LIMIT 4000`).all(...scope.args,since).map(row);
  return db.prepare(`SELECT i.id,i.modified,i.width,i.height,json_extract(g.generation,'$.settings.frames')*1.0/nullif(json_extract(g.generation,'$.settings.fps'),0) AS seconds
    FROM gallery_video_generations g JOIN images i ON i.id=g.image_id AND i.signature=g.signature WHERE i.availability='available' AND i.modified>=? AND json_valid(g.generation)
      AND coalesce(json_extract(g.generation,'$.creationSource'),'') NOT IN ('test','automatic') ORDER BY i.modified DESC LIMIT 1000`).all(since).filter(({id})=>!excluded.has(id)).map(row);
}

// The words of the pictures that were made to be looked at, in pages so that a large library holds nothing up. Folders the app
// fills by itself (edits, character sheets, what an AI ordered) say nothing of what the person wanted to see.
const byItself=/(?:^|[\\/])(?:Edits|Image edits|MCP Images|Characters|Director|Canvas|Showcase)(?:[\\/]|$)/i;
export function* wordsWritten(db,{excluded}) {
  const scope=pairingScope(excluded,{}),page=db.prepare(`SELECT i.rowid AS pos,i.id,i.signature,i.relative_path AS path,i.modified,substr(json_extract(i.metadata,'$.positive'),1,4000) AS words
    FROM images i JOIN sources s ON s.id=i.source_id JOIN gallery_relation_documents d ON d.image_id=i.id WHERE ${scope.sql} AND json_valid(i.metadata) AND i.rowid>? ORDER BY i.rowid LIMIT 400`);
  for (let after=-1;;) {
    const rows=page.all(...scope.args,after);
    if (!rows.length) return;
    after=rows.at(-1).pos;
    yield rows.filter(row=>row.words && !byItself.test(row.path));
  }
}

// The model and LoRAs a picture names, with the file here that each one is.
// A file that only shares the name says so: the person decides by using it.
export function createUsedReader(options) {
  const read=pictureRecords(options);
  const stem=name=>name.split(/[\\/]/).pop().replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf|sft)$/i,'').toLowerCase();
  const entry=row=>{
    const model=row.model || (row.state==='candidate' && row.candidates.length===1 ? row.candidates[0] : null);
    const file=model && model.fileRevision && plain(model.file) ? model : null;
    return {name:file?.file||row.name,model:file,byName:!!file && !row.model,strength:row.strength};
  };
  // `full` also reads the strengths and settings of that one picture.
  return ({id,revision},full=true)=>{
    let picture;
    try {picture=read(id,revision,full);}
    catch {return;} // An unreadable record says nothing about how it was made.
    if (!picture) return;
    const named=new Map(),loras=new Map();
    for (const row of picture.rows) {
      const into=row.group==='loras' ? loras : ['checkpoints','diffusion'].includes(row.group) ? named : null;
      if (!into || !row.name) continue;
      const item=entry(row),key=item.model?.id||stem(item.name);
      if (!into.has(key) || (into.get(key).byName && !item.byName)) into.set(key,item);
    }
    // The same model is often recorded twice, by its title and by its file.
    const bases=[...named.values()],known=bases.filter(b=>b.model);
    const base=known.length===1 ? known[0] : bases.length===1 ? bases[0] : null;
    if (!base) return;
    const settings=Object.fromEntries(once(picture.parameters||[]).map(p=>[p.label,p.value]));
    return {base,loras:[...loras.values()],settings,at:picture.at,words:picture.words,
      key:JSON.stringify([stem(base.name),...[...loras.values()].map(l=>stem(l.name)).sort()])};
  };
}
