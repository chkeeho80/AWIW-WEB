// This is an optional read after a confirmed upload, never approval or a write.
import {YOUTUBE_PROCESSING_FAILURE_REASONS,YOUTUBE_PROCESSING_NOTICES} from './youtube-video-processing.mjs';
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const video=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{11}$/.test(value);
const channel=value=>typeof value==='string'&&/^UC[A-Za-z0-9_-]{22}$/.test(value);
const nullable=(value,values)=>value===null||values.includes(value);
const integerString=value=>value===null||typeof value==='string'&&/^(?:0|[1-9]\d{0,19})$/.test(value)&&BigInt(value)<=18446744073709551615n;
const unavailable=videoId=>({status:'unavailable',videoId});
const failureReasons=new Set(YOUTUBE_PROCESSING_FAILURE_REASONS);
const noticeCodes=new Set(YOUTUBE_PROCESSING_NOTICES);

export function projectYouTubeCardProcessing(value,{videoId,channelId}){
 if(!video(videoId)||!channel(channelId)||!plain(value)||value.status!=='available'||value.videoId!==videoId||value.channelId!==channelId
  ||typeof value.checkedAt!=='string'||value.checkedAt.length>40||!Number.isFinite(Date.parse(value.checkedAt))
  ||!nullable(value.uploadStatus,['uploaded','processed','failed','rejected','deleted'])||!nullable(value.processingStatus,['processing','succeeded','failed','terminated'])
  ||value.processingComplete!==null&&typeof value.processingComplete!=='boolean'||!nullable(value.definition,['hd','sd'])
  ||value.ultraHdReady!==null||value.ultraHdReadiness!=='not_exposed_by_youtube_data_api')return unavailable(videoId);
 let processingProgress=null,sourceResolution=null;
 if(value.processingProgress!==null){const p=value.processingProgress;if(!plain(p)||!integerString(p.partsProcessed)||!integerString(p.partsTotal)||!integerString(p.timeLeftMs)||p.percent!==null&&(typeof p.percent!=='number'||!Number.isFinite(p.percent)||p.percent<0||p.percent>100))return unavailable(videoId);processingProgress={partsProcessed:p.partsProcessed,partsTotal:p.partsTotal,timeLeftMs:p.timeLeftMs,percent:p.percent};}
 if(value.sourceResolution!==null){const r=value.sourceResolution;if(!plain(r)||!Number.isSafeInteger(r.width)||r.width<1||r.width>4294967295||!Number.isSafeInteger(r.height)||r.height<1||r.height>4294967295||typeof r.ultraHdInput!=='boolean')return unavailable(videoId);sourceResolution={width:r.width,height:r.height,ultraHdInput:r.ultraHdInput};}
 return {status:'available',videoId,channelId,url:'https://www.youtube.com/watch?v='+encodeURIComponent(videoId),checkedAt:value.checkedAt,uploadStatus:value.uploadStatus,processingStatus:value.processingStatus,processingComplete:value.processingComplete,processingProgress,sourceResolution,definition:value.definition,ultraHdReady:null,ultraHdReadiness:'not_exposed_by_youtube_data_api',failureReason:failureReasons.has(value.failureReason)?value.failureReason:null,notices:Array.isArray(value.notices)?[...new Set(value.notices.filter(code=>noticeCodes.has(code)))]:[]};
}

// Request and account checks are injected by the owning card service. The read
// happens outside its serialized journal queue and cannot modify a stored row.
export async function readYouTubeCardProcessing(readProcessing,{videoId,channelId,signal}){
 if(!video(videoId)||!channel(channelId))return unavailable(videoId);
 try{return projectYouTubeCardProcessing(await readProcessing(videoId,{signal}),{videoId,channelId});}
 catch{return unavailable(videoId);}
}
