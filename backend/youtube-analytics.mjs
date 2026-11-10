// Report combinations follow Google's channel report tables. Keep the query
// surface fixed: account ownership, OAuth, refresh and network policy remain
// with the existing YouTube owner, never a caller-supplied URL or metric list.
export const YOUTUBE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';
const PATH = '/api/youtube/analytics';
const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const DAY_MS = 86400000;
const METRICS = ['views','estimatedMinutesWatched','averageViewDuration','averageViewPercentage','subscribersGained','subscribersLost'];
const INTEGER = new Set(['views','subscribersGained','subscribersLost']);
const REPORTS = Object.freeze({
  summary:{dimensions:[],metrics:METRICS,rowLimit:1},
  daily:{dimensions:['day'],metrics:METRICS,sort:'day',rowLimit:3660},
  videos:{dimensions:['video'],metrics:METRICS,sort:'-views',rowLimit:200},
  retention:{dimensions:['elapsedVideoTimeRatio'],metrics:['audienceWatchRatio','relativeRetentionPerformance'],sort:'elapsedVideoTimeRatio',rowLimit:1000},
  traffic:{dimensions:['insightTrafficSourceType'],metrics:['views','estimatedMinutesWatched'],sort:'-views',rowLimit:200},
});
const ERRORS = {
  youtube_analytics_invalid_request:[400,'Choose a supported YouTube Analytics report, owned videos and a valid date range of at most 3660 days.'],
  youtube_analytics_unsupported:[400,'YouTube does not support this Analytics report for the selected criteria.'],
  youtube_analytics_invalid_response:[502,'YouTube returned an incomplete or unsupported Analytics report format.'],
  youtube_analytics_failed:[502,'The YouTube Analytics report could not be read.'],
  youtube_analytics_closed:[503,'The YouTube Analytics service is closing.'],
  youtube_channel_not_owned:[404,'Choose one of the connected account’s YouTube channels.'],
  youtube_video_not_owned:[404,'Choose videos owned by the selected YouTube channel.'],
  youtube_auth_required:[401,'Connect the YouTube account again before reading Analytics.'],
  youtube_scope_required:[403,'Authorize YouTube Analytics read-only permission before reading reports.'],
  youtube_permission_denied:[403,'The connected account cannot read this YouTube Analytics report.'],
  youtube_api_disabled:[403,'Enable YouTube Analytics API for this Google client project.'],
  youtube_quota_exceeded:[429,'The YouTube API quota or request limit was reached. Try again later.'],
  youtube_network:[502,'YouTube Analytics could not be reached. Check the connection and try again.'],
  youtube_canceled:[499,'The YouTube Analytics request was canceled.'],
  youtube_not_configured:[409,'Register a Google web application client before reading YouTube Analytics.'],
  youtube_connection_busy:[409,'Wait for the current YouTube account connection change to finish.'],
};
const fail = code => Object.assign(new Error((ERRORS[code] || ERRORS.youtube_analytics_failed)[1]),{statusCode:(ERRORS[code] || ERRORS.youtube_analytics_failed)[0],code:Object.hasOwn(ERRORS,code)?code:'youtube_analytics_failed'});
const plain = value => value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw fail('youtube_analytics_invalid_request');
  const number = Date.parse(value+'T00:00:00.000Z');
  if (!Number.isFinite(number) || new Date(number).toISOString().slice(0,10)!==value) throw fail('youtube_analytics_invalid_request');
  return number;
}
function input(query,now) {
  const entries = query instanceof URLSearchParams ? [...query.entries()] : plain(query) ? Object.entries(query) : null;
  if (!entries || new Set(entries.map(([key])=>key)).size!==entries.length || entries.some(([key,value])=>!['report','channelId','startDate','endDate','videoIds'].includes(key)||typeof value!=='string')) throw fail('youtube_analytics_invalid_request');
  const value = Object.fromEntries(entries),report = value.report || 'summary';
  if (!Object.hasOwn(REPORTS,report) || value.channelId!==undefined&&!CHANNEL.test(value.channelId)) throw fail('youtube_analytics_invalid_request');
  const start = date(value.startDate),end = date(value.endDate),today = date(new Date(now).toISOString().slice(0,10));
  if (start>end || end>today || (end-start)/DAY_MS+1>3660) throw fail('youtube_analytics_invalid_request');
  const videoIds = value.videoIds===undefined ? [] : value.videoIds.split(',');
  if (videoIds.length>20 || new Set(videoIds).size!==videoIds.length || videoIds.some(id=>!VIDEO.test(id)) || report==='retention'&&videoIds.length!==1) throw fail('youtube_analytics_invalid_request');
  return {report,channelId:value.channelId,startDate:value.startDate,endDate:value.endDate,videoIds,requestedDays:(end-start)/DAY_MS+1};
}
function expectedColumns(definition) {
  return [...definition.dimensions.map(name=>({name,columnType:'DIMENSION',dataType:name==='elapsedVideoTimeRatio'?'FLOAT':'STRING'})),...definition.metrics.map(name=>({name,columnType:'METRIC',dataType:INTEGER.has(name)?'INTEGER':'FLOAT'}))];
}
function table(raw,definition,selected) {
  if (!plain(raw) || raw.rows!==undefined&&!Array.isArray(raw.rows)) throw fail('youtube_analytics_invalid_response');
  const source = raw.rows || [],expected = expectedColumns(definition);
  if (source.length>definition.rowLimit || raw.columnHeaders===undefined&&source.length) throw fail('youtube_analytics_invalid_response');
  if (raw.columnHeaders!==undefined && (!Array.isArray(raw.columnHeaders) || raw.columnHeaders.length!==expected.length || raw.columnHeaders.some((column,index)=>!plain(column)||column.name!==expected[index].name||!(expected[index].columnType==='METRIC'&&!INTEGER.has(column.name)?['INTEGER','FLOAT']: [expected[index].dataType]).includes(column.dataType)||column.columnType!==undefined&&column.columnType!==expected[index].columnType))) throw fail('youtube_analytics_invalid_response');
  const columns = raw.columnHeaders ? raw.columnHeaders.map((column,index)=>({...expected[index],dataType:column.dataType})) : expected;
  const rows = source.map(row=>{
    if (!Array.isArray(row) || row.length!==expected.length) throw fail('youtube_analytics_invalid_response');
    return row.map((value,index)=>{
      const column = columns[index];
      if (column.columnType==='METRIC' && value===null) return null;
      if (column.dataType==='STRING') {
        if (typeof value!=='string' || value.length>128 || /[\x00-\x1f\x7f]/.test(value)) throw fail('youtube_analytics_invalid_response');
        if (column.name==='day') {
          let parsed;try {parsed=date(value);} catch {throw fail('youtube_analytics_invalid_response');}
          if (parsed<date(selected.startDate)||parsed>date(selected.endDate)) throw fail('youtube_analytics_invalid_response');
        }
        if (column.name==='video' && (!VIDEO.test(value)||selected.videoIds.length&&!selected.videoIds.includes(value))) throw fail('youtube_analytics_invalid_response');
        return value;
      }
      if (typeof value!=='number' || !Number.isFinite(value) || value<0 || column.dataType==='INTEGER'&&!Number.isSafeInteger(value) || column.name==='elapsedVideoTimeRatio'&&value>1) throw fail('youtube_analytics_invalid_response');
      return value;
    });
  });
  return {columns,rows};
}

export function createYouTubeAnalytics({youtube,now=Date.now}={}) {
  if (!youtube || ['authenticatedRequest','getOwnedChannels','getOwnedVideo','captureAuthorization','assertAuthorization'].some(name=>typeof youtube[name]!=='function') || typeof now!=='function') throw new TypeError('Use the existing authorized YouTube owner for Analytics reads.');
  let closed = false;
  const controllers = new Set(),pending = new Set();
  const assertOpen = signal => {if (closed) throw fail('youtube_analytics_closed');if (signal?.aborted) throw fail('youtube_canceled');};
  async function read(query,signal) {
    assertOpen(signal);const selected = input(query,now()),definition = REPORTS[selected.report],authorizationContext = await youtube.captureAuthorization();
    const context = {signal,authorizationContext},owned = await youtube.getOwnedChannels(context);assertOpen(signal);await youtube.assertAuthorization(authorizationContext);
    const selectedChannel = selected.channelId ? owned.items?.find(row=>row.id===selected.channelId) : owned.items?.[0];
    if (!selectedChannel || !CHANNEL.test(selectedChannel.id)) throw fail('youtube_channel_not_owned');
    for (const videoId of selected.videoIds) {
      const video = await youtube.getOwnedVideo(videoId,context);assertOpen(signal);await youtube.assertAuthorization(authorizationContext);
      if (video?.id!==videoId || (video.snippet?.channelId || video.channelId)!==selectedChannel.id) throw fail('youtube_video_not_owned');
    }
    const reportQuery = {ids:'channel=='+selectedChannel.id,startDate:selected.startDate,endDate:selected.endDate,metrics:definition.metrics.join(','),maxResults:String(definition.rowLimit),
      ...(definition.dimensions.length?{dimensions:definition.dimensions.join(',')}:{}),...(definition.sort?{sort:definition.sort}:{}),...(selected.videoIds.length?{filters:'video=='+selected.videoIds.join(',')}:{}),prettyPrint:'false'};
    const raw = await youtube.authenticatedRequest({resource:'analytics',path:'/reports',query:reportQuery,method:'GET',requiredScopes:[YOUTUBE_ANALYTICS_SCOPE],...context});assertOpen(signal);await youtube.assertAuthorization(authorizationContext);
    const result = table(raw,definition,selected),status = result.rows.length?'ok':'no_data';
    return {report:selected.report,channelId:selectedChannel.id,startDate:selected.startDate,endDate:selected.endDate,videoIds:selected.videoIds,status,...result,rowCount:result.rows.length,
      ...(selected.report==='summary'?{totals:result.rows.length?Object.fromEntries(definition.metrics.map((name,index)=>[name,result.rows[0][index]])):null}:{}),
      availability:{state:status==='ok'?'returned':'not_returned',complete:null,reason:status==='no_data'?'no_rows_returned':result.rows.some(row=>row.some(value=>value===null))?'some_values_not_returned':null},
      limits:{maxRows:definition.rowLimit,maxDateRangeDays:3660,maxVideoIds:20},timeZone:'America/Los_Angeles',
      notices:['analytics_data_may_be_delayed_or_suppressed','missing_rows_do_not_mean_zero',...((selected.report==='videos'||selected.videoIds.length)&&definition.metrics.includes('subscribersGained')?['video_subscribers_count_watch_page_actions_only']:[])]};
  }
  async function handle({method,path,query=new URLSearchParams(),signal}={}) {
    if (path!==PATH) return null;
    if (method!=='GET') throw Object.assign(new Error('Use GET to read YouTube Analytics reports.'),{statusCode:405,code:'youtube_method_not_allowed'});
    assertOpen(signal);const controller = new AbortController(),abort=()=>controller.abort();controllers.add(controller);signal?.addEventListener('abort',abort,{once:true});
    const task = read(query,controller.signal);pending.add(task);
    try {return {data:await task,headers:{'Cache-Control':'no-store'}};}
    catch (error) {if (controller.signal.aborted) throw fail('youtube_canceled');throw fail(error?.code);}
    finally {pending.delete(task);controllers.delete(controller);signal?.removeEventListener('abort',abort);}
  }
  return {handle,async close(){closed=true;for(const controller of controllers)controller.abort();await Promise.allSettled([...pending]);}};
}
