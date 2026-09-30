// Provider HTML is parsed into a small output vocabulary. No provider tag,
// attribute, CSS, ID, handler or embedded document is copied verbatim.
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const entities = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',hellip:'…',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',bull:'•',copy:'©'};
export function decodeUpdateText(value) {
  return String(value).replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole,key) => {
    if(key[0]!=='#') return entities[key.toLowerCase()] ?? whole;
    const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
    return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'�';
  }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
}
function attribute(raw,name) {
  const match=new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'<>`=]+))','i').exec(raw);
  return match?decodeUpdateText(match[1]??match[2]??match[3]??''):'';
}
export function updateLink(raw) {
  try { const u=new URL(raw,'https://civitai.com'); return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null; } catch { return null; }
}
export function updateMedia(raw) {
  const url=updateLink(raw); if(!url)return null;
  return ['image.civitai.com','images.civitai.com'].includes(new URL(url).hostname)?url:null;
}
export function updateRichText(value,{mediaUrl=()=>null,maximum=131072}={}) {
  if(typeof value!=='string')return {html:'',text:'',truncated:false};
  const allowed=new Set('p h1 h2 h3 h4 h5 h6 strong b em i u s ul ol li blockquote pre code hr br table thead tbody tr th td a'.split(' '));
  const blocks=new Set('p h1 h2 h3 h4 h5 h6 ul ol li blockquote pre hr br table tr'.split(' '));
  const suppressed=new Set('script style iframe object embed template svg math form video audio'.split(' '));
  const stack=[];let html='',text='',skip='',depth=0,truncated=value.length>1048576;
  for(const match of value.slice(0,1048576).matchAll(/<!--[\s\S]*?(?:-->|$)|<[^>]*(?:>|$)|[^<]+|</g)) {
    const token=match[0];
    if(token.startsWith('<!--'))continue;
    const tag=/^<\s*(\/?)\s*([a-z][a-z0-9]*)\b([^>]*)>$/i.exec(token);
    if(skip){if(tag?.[2].toLowerCase()===skip){if(tag[1])depth--;else depth++;if(depth<=0)skip='';}continue;}
    if(tag&&suppressed.has(tag[2].toLowerCase())&&!tag[1]){skip=tag[2].toLowerCase();depth=1;continue;}
    if(html.length+token.length*6>maximum||text.length>maximum){truncated=true;break;}
    if(!tag){const decoded=decodeUpdateText(token);html+=escape(decoded);text+=decoded;continue;}
    const [,closing,rawName,attrs]=tag,name=rawName.toLowerCase();
    if(blocks.has(name))text+='\n';
    if(name==='img'&&!closing){const alt=attribute(attrs,'alt').slice(0,512),url=updateMedia(attribute(attrs,'src')),src=url?mediaUrl(url):null;if(src)html+='<img src="'+escape(src)+'" alt="'+escape(alt)+'" loading="lazy">';if(alt)text+=' '+alt+' ';continue;}
    if(!allowed.has(name))continue;
    if(closing){const index=stack.lastIndexOf(name);if(index>=0)while(stack.length>index)html+='</'+stack.pop()+'>';continue;}
    if(stack.length>=64){truncated=true;continue;}
    if(name==='a'){const href=updateLink(attribute(attrs,'href'));if(!href)continue;html+='<a href="'+escape(href)+'" target="_blank" rel="noopener noreferrer">';}
    else html+='<'+name+'>';
    if(!['hr','br'].includes(name))stack.push(name);
  }
  while(stack.length)html+='</'+stack.pop()+'>';
  return {html,text:text.replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,maximum),truncated};
}
