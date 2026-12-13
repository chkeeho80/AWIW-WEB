import {promises as fs,constants,readFileSync} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {browseScope} from './gallery-queries.mjs';

// The Library "table": every picture of the library on one surface.
// A screen cannot ask for 40,000 thumbnails, so each picture also has a tiny 16x16 "far tile"
// made from its already cached thumbnail. The far tiles are sent as a few sheets; the screen
// draws from those while far away and asks for real thumbnails only for what it is close to.
// Nothing here reads an original file or changes the library catalog.
const CELL=16,SHEET_CELLS=128,PER_SHEET=SHEET_CELLS*SHEET_CELLS,SHEET_PIXELS=CELL*SHEET_CELLS;
const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});

export function createGalleryTable({db,dataDir,catalogRevision,openCachedThumbnail,thumbnailName,resolveBases=()=>new Map(),isClosed=()=>false,loadSharp=()=>import('sharp').then(module=>module.default)}){
  const directory=path.join(dataDir,'gallery-table');
  let tiles=null,ready=null,sharpPromise=null,building=null,tilesVersion=0,stopped=false;
  const indexes=new Map(),sheets=new Map(),saved=new Set();let covered=false;
  const tileChanges=()=>tiles.prepare('SELECT changes FROM meta WHERE id=1').get().changes;
  const nextVersion=()=>{tilesVersion++;try{tiles?.prepare('UPDATE meta SET version=? WHERE id=1').run(tilesVersion);}catch{/* closing */}sheets.clear();};
  // The list as last made is kept in a file beside the far tiles, so the first visit after a restart reads it instead of
  // working through 40,000 pictures again. It is used only while the catalog's table revision is still the same.
  const listFile=mediaType=>path.join(directory,`list-${mediaType}.json`);
  function restoreList(mediaType,revision){
    try{
      const kept=JSON.parse(readFileSync(listFile(mediaType),'utf8'));
      if(kept?.format!==1||kept.revision!==revision||kept.mediaType!==mediaType||!Array.isArray(kept.data?.ids)||!Array.isArray(kept.thumbs)||kept.thumbs.length!==kept.data.ids.length)return null;
      saved.add(mediaType+'|'+revision);
      return{revision,key:kept.key,mediaType,thumbs:kept.thumbs,list:kept.data.ids.map((id,at)=>({id,thumbnail_signature:kept.thumbs[at]})),data:kept.data};
    }catch{return null;}
  }
  async function saveList(made){
    const mark=made.mediaType+'|'+made.revision;if(saved.has(mark))return;saved.add(mark);
    const target=listFile(made.mediaType),temporary=target+'.'+randomUUID()+'.tmp';
    try{
      await fs.mkdir(directory,{recursive:true});
      await fs.writeFile(temporary,JSON.stringify({format:1,revision:made.revision,key:made.key,mediaType:made.mediaType,thumbs:made.thumbs,data:made.data}),{flag:'wx'});
      await fs.rename(temporary,target);
    }catch{saved.delete(mark);}finally{await fs.unlink(temporary).catch(()=>{});}
  }
  async function open(){
    ready??=(async()=>{
      await fs.mkdir(directory,{recursive:true});
      tiles=new DatabaseSync(path.join(directory,'far-tiles.sqlite3'));
      tiles.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS tiles(id TEXT PRIMARY KEY,signature TEXT NOT NULL,rgb BLOB NOT NULL)');
      // A new tiles file starts its version from the clock, so a browser never mistakes its sheets for an older file's.
      // What survives a restart: the version the screen asks sheets by, a count of every tile written, and which list and
      // tiles each sheet file on disk was drawn from. A sheet whose record still matches is sent as it is.
      tiles.exec(`CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,changes INTEGER NOT NULL);
        INSERT OR IGNORE INTO meta VALUES(1,${Math.floor(Date.now()/1000)},0);
        CREATE TRIGGER IF NOT EXISTS tiles_written_insert AFTER INSERT ON tiles BEGIN UPDATE meta SET changes=changes+1 WHERE id=1; END;
        CREATE TRIGGER IF NOT EXISTS tiles_written_update AFTER UPDATE ON tiles BEGIN UPDATE meta SET changes=changes+1 WHERE id=1; END;
        CREATE TRIGGER IF NOT EXISTS tiles_written_delete AFTER DELETE ON tiles BEGIN UPDATE meta SET changes=changes+1 WHERE id=1; END;
        CREATE TABLE IF NOT EXISTS sheet_files(name TEXT PRIMARY KEY,mark TEXT NOT NULL,changes INTEGER NOT NULL)`);
      tilesVersion=tiles.prepare('SELECT version FROM meta WHERE id=1').get().version;
    })();
    await ready;
  }
  function rows(mediaType){
    const media=browseScope({mediaType:mediaType||'image'});
    // Every column the table needs is read from one index. The image rows carry each picture's whole metadata, and
    // reading past it for 40,000 pictures took seconds every time anything in the library had been written.
    const select=by=>`SELECT i.id,i.file,i.folder,i.width,i.height,i.modified,i.favorite,json_extract(i.summary,'$.baseModel') AS base,i.thumbnail_signature,s.name AS source
      FROM images i ${by} JOIN sources s ON s.id=i.source_id WHERE i.availability='available' AND s.status<>'error'${media.sql?' AND '+media.sql:''}
      ORDER BY i.modified DESC,i.id ASC`;
    try{
      if(!covered){db.exec("CREATE INDEX IF NOT EXISTS images_table_cover ON images(id,source_id,availability,folder,format,favorite,width,height,modified,file,thumbnail_signature,json_extract(summary,'$.baseModel'))");covered=true;}
      return db.prepare(select('INDEXED BY images_table_cover')).all(...media.args);
    }catch{return db.prepare(select('')).all(...media.args);}
  }
  // One compact list of everything: columns, not objects, so 40,000 pictures stay a few megabytes.
  function index(mediaType='image'){
    const revision=catalogRevision(),cached=indexes.get(mediaType);
    if(cached?.revision===revision)return cached;
    const restored=restoreList(mediaType,revision);if(restored){indexes.set(mediaType,restored);return restored;}
    const bases=resolveBases(),list=rows(mediaType),folders=[],folderAt=new Map(),models=[],modelAt=new Map();
    const place=(names,at,value)=>{let found=at.get(value);if(found===undefined){found=names.length;names.push(value);at.set(value,found);}return found;};
    const ids=[],files=[],w=[],h=[],t=[],folder=[],model=[],favorite=[],thumbs=[];
    for(const r of list){
      ids.push(r.id);files.push(r.file);w.push(r.width||0);h.push(r.height||0);t.push(Math.round(Date.parse(r.modified)/1000)||0);
      folder.push(place(folders,folderAt,r.folder?r.source+' / '+r.folder.split(/[\\/]/).filter(Boolean).join(' / '):r.source));
      // The base model the library's own model tree files this picture under; a picture without one keeps an empty name.
      model.push(place(models,modelAt,bases.get(r.id)||typeof r.base==='string'&&r.base.trim().toLowerCase()||''));
      if(r.favorite)favorite.push(ids.length-1);thumbs.push(r.thumbnail_signature||'');
    }
    const made={revision,key:createHash('sha256').update(mediaType+'|'+revision).digest('hex').slice(0,16),mediaType,list,thumbs,
      data:{ids,files,w,h,t,folder,model,favorite,folders,models,cell:CELL,sheetCells:SHEET_CELLS,sheets:Math.ceil(ids.length/PER_SHEET)}};
    indexes.set(mediaType,made);saveList(made);return made;
  }
  function progress(current){
    // Counting ready tiles reads every tile's signature; the count is kept until a tile is written or the list changes.
    const changes=tileChanges();
    if(current.progress?.changes===changes)return current.progress.value;
    const value=countTiles(current);current.progress={changes,value};return value;
  }
  function countTiles(current){
    const known=new Map(tiles.prepare('SELECT id,signature FROM tiles').all().map(row=>[row.id,row.signature]));
    let done=0,waiting=0;
    for(let at=0;at<current.list.length;at++){const sig=current.thumbs[at];if(!sig)continue;if(known.get(current.list[at].id)===sig)done++;else waiting++;}
    return{known,done,waiting};
  }
  async function farTile(sharp,r){
    const cached=await openCachedThumbnail(thumbnailName(r,r.thumbnail_signature));if(!cached)return null;
    try{
      const input=await cached.handle.readFile();
      // "fill": the whole picture squeezed into the square, so the screen can stretch it back to its real shape.
      const rgb=await sharp(input,{failOn:'none',limitInputPixels:4000000}).resize(CELL,CELL,{fit:'fill',kernel:'cubic'}).flatten({background:'#111112'}).removeAlpha().raw().toBuffer();
      return rgb.length===CELL*CELL*3?rgb:null;
    }finally{await cached.handle.close();}
  }
  // Makes the missing far tiles in the background, a few at a time, from thumbnails that already exist.
  function build(mediaType){
    if(building)return building;
    building=(async()=>{
      await open();const current=index(mediaType),{known}=progress(current);
      const queue=current.list.filter((r,at)=>current.thumbs[at]&&known.get(r.id)!==current.thumbs[at]);
      if(!queue.length)return;
      sharpPromise??=loadSharp();const sharp=await sharpPromise;
      const write=tiles.prepare('INSERT INTO tiles(id,signature,rgb) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET signature=excluded.signature,rgb=excluded.rgb');
      let next=0,since=0;
      const worker=async()=>{
        while(next<queue.length&&!stopped&&!isClosed()){
          const r=queue[next++];
          try{const rgb=await farTile(sharp,r);if(rgb&&!stopped){write.run(r.id,r.thumbnail_signature,rgb);if(++since>=400){since=0;nextVersion();}}}
          catch{/* A thumbnail that cannot be read keeps its grey tile; the next pass tries again. */}
          if(next%64===0)await new Promise(resolve=>setImmediate(resolve));
        }
      };
      await Promise.all([worker(),worker(),worker()]);
      nextVersion();
    })().catch(()=>{}).finally(()=>{building=null;});
    return building;
  }
  async function status(mediaType='image'){
    await open();const current=index(mediaType),{done,waiting}=progress(current);
    if(waiting&&!building)build(mediaType);
    return{key:current.key,count:current.list.length,tiles:{ready:done,waiting,building:Boolean(building),version:tilesVersion}};
  }
  async function read(mediaType='image'){
    await open();const current=index(mediaType),{done,waiting}=progress(current);
    if(waiting&&!building)build(mediaType);
    // The same list in the same state is the same answer object, so the server can send the body it already packed.
    const mark=[done,waiting,Boolean(building),tilesVersion].join(':');
    if(current.answer?.mark!==mark)current.answer={mark,value:{key:current.key,...current.data,tiles:{ready:done,waiting,building:Boolean(building),version:tilesVersion}}};
    return current.answer.value;
  }
  // One sheet of far tiles, in the same order as the list. JPEG 4:4:4: its 8x8 blocks line up with the 16px cells, so tiles do not bleed into each other.
  async function sheet(mediaType='image',page=0){
    await open();const current=index(mediaType),pages=Math.ceil(current.list.length/PER_SHEET);
    if(!Number.isInteger(page)||page<0||page>=Math.max(1,pages))throw failure(404,'This part of the library table does not exist.');
    const name=`sheet-${mediaType}-${page}.jpg`,mark=current.key+':'+tilesVersion+':'+page;
    const changes=tileChanges(),record=tiles.prepare('SELECT mark,changes FROM sheet_files WHERE name=?').get(name);
    if(sheets.get(name)!==mark&&record?.mark===mark&&record.changes===changes&&await fs.access(path.join(directory,name)).then(()=>true,()=>false))sheets.set(name,mark);
    if(sheets.get(name)!==mark){
      sharpPromise??=loadSharp();const sharp=await sharpPromise;
      const pixels=Buffer.alloc(SHEET_PIXELS*SHEET_PIXELS*3,0x12),read=tiles.prepare('SELECT signature,rgb FROM tiles WHERE id=?');
      for(let cell=0;cell<PER_SHEET;cell++){
        const at=page*PER_SHEET+cell;if(at>=current.list.length)break;
        const tile=read.get(current.list[at].id);if(!tile||tile.signature!==current.thumbs[at])continue;
        const rgb=Buffer.from(tile.rgb.buffer,tile.rgb.byteOffset,tile.rgb.byteLength),x=(cell%SHEET_CELLS)*CELL,y=Math.floor(cell/SHEET_CELLS)*CELL;
        for(let line=0;line<CELL;line++)rgb.copy(pixels,((y+line)*SHEET_PIXELS+x)*3,line*CELL*3,(line+1)*CELL*3);
      }
      const output=await sharp(pixels,{raw:{width:SHEET_PIXELS,height:SHEET_PIXELS,channels:3}}).jpeg({quality:86,chromaSubsampling:'4:4:4'}).toBuffer();
      const temporary=path.join(directory,'.'+name+'.'+randomUUID()+'.tmp');
      try{await fs.writeFile(temporary,output,{flag:'wx'});await fs.rename(temporary,path.join(directory,name));}finally{await fs.unlink(temporary).catch(()=>{});}
      sheets.set(name,mark);
      tiles.prepare('INSERT INTO sheet_files(name,mark,changes) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET mark=excluded.mark,changes=excluded.changes').run(name,mark,changes);
    }
    const handle=await fs.open(path.join(directory,name),constants.O_RDONLY),info=await handle.stat();
    return{handle,mime:'image/jpeg',size:info.size,cacheKey:mark};
  }
  function close(){stopped=true;try{tiles?.close();}catch{/* already closed */}tiles=null;}
  return{read,status,sheet,close};
}
