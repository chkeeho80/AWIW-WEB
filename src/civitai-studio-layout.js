import {studioMarkdownImageIds} from './studio-markdown.js';

/** The owner supplies a read-only canonical projection for legacy snapshots.
 * Authored resources remain independent and are never inferred here. */
export function studioImageReferences(image){
 const evidence=image?.referenceEvidence;
 return evidence?.version===1&&['current','unavailable'].includes(evidence.status)&&Array.isArray(evidence.references)?evidence.references:image?.references||[];
}

/** Presentation checks are advisory; the existing review owner remains final. */
export function studioImageReadiness(image){
  const resources=(image?.resources||[]).filter(row=>row.included!==false&&Number.isSafeInteger(Number(row.versionId))&&Number(row.versionId)>0);
  const unresolved=studioImageReferences(image).filter(row=>!Number.isSafeInteger(Number(row.versionId))||Number(row.versionId)<1);
  return {status:!resources.length?'missing':unresolved.length?'attention':'ready',resources,unresolved};
}

export function studioArticleStats(content=''){
  const text=String(content),headings=[...text.matchAll(/^(#{1,3})\s+(.+)$/gm)].map((row,index)=>({index,level:row[1].length,text:row[2].replace(/[*_`]/g,'')}));
  return {characters:text.replace(/\s/g,'').length,headings,images:studioMarkdownImageIds(text).length,minutes:text.trim()?Math.max(1,Math.ceil(text.replace(/\s/g,'').length/700)):0};
}

export function studioSuggestedTags(draft){
  const used=new Set((draft.tags||[]).map(value=>value.toLowerCase())),words=[...String(draft.content||'').matchAll(/(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{1,47})/gu)].map(row=>row[1]);
  return [...new Set(words)].filter(value=>!used.has(value.toLowerCase())).slice(0,6);
}
