const PREFIX='/api/youtube/private-upload-card/';
const noStore={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const fail=(statusCode,code)=>Object.assign(new Error('The private-upload card request could not be accepted.'),{statusCode,code});
export function createYouTubeUploadCardHttp({cards,authorizeKey}){
 if(!cards||typeof authorizeKey!=='function')throw new TypeError('Use a private upload-card owner.');
 return {async handle({method,path,body,signal,approvalCardKey}){
  if(!path.startsWith(PREFIX))return null;
  const authorization=authorizeKey(approvalCardKey);
  if(!authorization?.principal||!authorization.connectionPrincipal)throw fail(403,'youtube_upload_card_forbidden');
  if(method!=='POST'||!['prepare','status','decide'].includes(path.slice(PREFIX.length)))throw fail(400,'youtube_upload_card_invalid_request');
  const options={principal:authorization.principal,connectionPrincipal:authorization.connectionPrincipal,...(signal?{signal}:{})};
  let data;
  if(path===PREFIX+'prepare')data=await cards.prepare(body,options);
  else if(path===PREFIX+'decide')data=await cards.decide(body,options);
  else{
   if(!body||Object.getPrototypeOf(body)!==Object.prototype||Object.keys(body).length!==1||typeof body.cardId!=='string')throw fail(400,'youtube_upload_card_invalid_request');
   data=await cards.status(body.cardId,options);
  }
  return {data,headers:noStore};
 },close:()=>cards.close()};
}
