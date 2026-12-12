// Taking pictures off a character: the ones that were made along the way and are no longer needed (candidates that
// were not chosen, earlier versions of a reference view, old display pictures). The pictures a character stands on
// (its chosen face, its current reference views, its scene outfits) are never taken off here.
// A picture taken off is then sent to the Recycle Bin through the app's own reviewed deletion, unless something else
// in the app still uses it; in that case it only leaves this character.
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

export function createCharacterPictureRemoval({characters,usedAssets,recycle}={}){
  let busy=false;
  async function remove(body={}){
    const characterId=String(body.characterId||''),assetIds=[...new Set(Array.isArray(body.assetIds)?body.assetIds:[])];
    if(!ID.test(characterId))throw fail(400,'Choose a character.');
    if(!assetIds.length||assetIds.length>200||assetIds.some(id=>typeof id!=='string'||!ID.test(id)))throw fail(400,'Name the pictures to take off, by asset id (at most 200).');
    if(busy)throw fail(409,'Pictures are being taken off a character right now. Try again in a moment.');
    busy=true;
    try{
      const wanted=new Set(assetIds);let unlinked=[];
      for(let attempt=0;;attempt++){
        const saved=await characters().get(),state=structuredClone(saved.state),row=state.items.find(item=>item.id===characterId);
        if(!row||row.purgedAt)throw fail(404,'This character is not saved in the app.');
        if(row.deletedAt)throw fail(409,'This character is in the trash. Bring it back first.');
        const jobs=Array.isArray(row.jobs)?row.jobs:[],running=jobs.filter(job=>!['complete','failed','canceled'].includes(job.status));
        if(running.length)throw fail(409,'A picture is being made for this character. Wait until it is finished.');
        const standing=new Set([row.canonicalId,...Object.values(row.references||{}).map(item=>item?.assetId),
          ...(Array.isArray(row.outfits)?row.outfits:[]).flatMap(outfit=>[outfit?.assetId,...(Array.isArray(outfit?.tries)?outfit.tries.map(item=>item?.assetId):[])])].filter(Boolean));
        const held=new Set([...(row.candidates||[]),...(row.covers||[]),...Object.values(row.referenceHistory||{}).flat(),...jobs].map(item=>item?.assetId).filter(Boolean));
        for(const id of wanted){
          if(standing.has(id))throw fail(409,'Picture '+id+' is one this character stands on (its chosen face, a current reference view or an outfit). It was not taken off, and nothing was changed.');
          if(!held.has(id))throw fail(404,'Picture '+id+' does not belong to this character. Nothing was changed.');
        }
        const keep=item=>!wanted.has(item?.assetId);
        row.candidates=(row.candidates||[]).filter(keep);
        if(Array.isArray(row.covers))row.covers=row.covers.filter(keep);
        if(wanted.has(row.coverId))row.coverId='';
        for(const role of Object.keys(row.referenceHistory||{}))row.referenceHistory[role]=(row.referenceHistory[role]||[]).filter(keep);
        row.jobs=jobs.filter(keep);
        row.updatedAt=new Date().toISOString();row.saveKind='auto';delete row.savedAt;
        try{await characters().save({revision:saved.revision,state});unlinked=[...wanted];break;}
        catch(error){if(error.code!=='CHARACTER_CONFLICT'||attempt>=3)throw error;}
      }
      // Whatever still uses a picture keeps its file.
      let inUse;
      try{inUse=await usedAssets();}catch(error){return {characterId,unlinked,recycled:[],kept:unlinked.map(assetId=>({assetId,why:'usage-unknown'})),message:error.message};}
      const free=unlinked.filter(id=>!inUse.has(id)),recycled=free.length?await recycle(free):[],done=new Set(recycled);
      return {characterId,unlinked,recycled,kept:unlinked.filter(id=>!done.has(id)).map(assetId=>({assetId,why:inUse.has(assetId)?'used-elsewhere':'not-removed'}))};
    }finally{busy=false;}
  }
  return {remove};
}
