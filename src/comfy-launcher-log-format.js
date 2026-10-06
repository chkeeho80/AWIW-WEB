const escapeLogHtml = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Process text stays untouched in storage. Only printable text and an allowlist
// of SGR foreground/bold styles reach the UI; terminal links/commands never do.
function readableComfyOutput(value, preserveStyles = false) {
  const sequences = /(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c|$)|(?:\u001b[PX^_]|\u0090|\u0098|\u009e|\u009f)[\s\S]*?(?:\u001b\\|\u009c|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[@-~]?/g;
  return String(value ?? '').replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*$/,'').replace(sequences, token => preserveStyles && /^(?:\u001b\[|\u009b)[\d;]*m$/.test(token) ? token : '')
    .replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009a\u009c-\u009f]/g,'');
}
export function cleanComfyOutput(value) { return readableComfyOutput(value); }
export function classifyComfyOutput(value, stream = '') {
  const text = cleanComfyOutput(value).trim();
  if (!text) return '';
  const explicit=text.match(/\[(error|critical|fatal|warning|warn|info|information|debug|trace|success|done|ok)\]|(?:^|\s)(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\s*[:：]|^(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\b/i);
  if(explicit){
    const label=(explicit[1]||explicit[2]||explicit[3]).toLowerCase();
    return ({error:'error',critical:'error',fatal:'error',warning:'warning',warn:'warning',info:'info',information:'info',debug:'debug',trace:'debug',success:'success',done:'success',ok:'success'})[label];
  }
  if(/(?:^|\s|\])ℹ(?:️)?/.test(text))return 'info';
  if (/\[(?:error|critical|fatal)\]|^(?:error|critical|fatal)\b|\b(?:error|critical|fatal)\s*[:：]|\b(?:[A-Z][A-Za-z]*(?:Error|Exception)|Traceback)\s*[:(]|\(IMPORT FAILED\)|\b(?:failed to|cannot|could not)\s+(?:import|load|start|initialize|connect)\b|\bexited with code\s+[1-9]\d*\b|^(?:오류|실패)\s*[:：]/i.test(text)) return 'error';
  if (/\[(?:warn|warning)\]|\b(?:warning|warn)\s*[:：]|^(?:warning|warn)\b|\b(?:\w*DeprecationWarning|\w*FutureWarning)\b|\b(?:is|are|has been|will be)\s+deprecated\b|^(?:경고)\s*[:：]/i.test(text)) return 'warning';
  if (/\[(?:debug|trace)\]|^(?:DEBUG|TRACE)\s*[:：]/i.test(text)) return 'debug';
  if (/\[(?:info|information)\]|^INFO\b|(?:^|\s|\])ℹ(?:️)?/i.test(text)) return 'info';
  if (/\[(?:done|success|ok)\]|\bsuccessfully\b|\b(?:startup tasks|security scan|installation|download)\b.*\bcompleted\b|\b(?:server (?:is )?ready|prompt executed in|to see the gui go to|exited with code 0)\b|^(?:완료|성공)\s*[:：]/i.test(text)) return 'success';
  return stream === 'system' ? 'info' : '';
}
export function formatComfyLogLines(value, escapeHtml = escapeLogHtml) {
  const source = readableComfyOutput(value, true), rows = [{text:'',html:''}];
  const colors = ['', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', ''];
  let color = '', bold = false, offset = 0;
  const append = text => {
    const parts = text.split('\n');
    for (let i=0;i<parts.length;i++) {
      if (i) rows.push({text:'',html:''});
      const part=parts[i], row=rows.at(-1), classes=[color?'cl-ansi-'+color:'',bold?'cl-ansi-bold':''].filter(Boolean).join(' ');
      row.text+=part;
      row.html+=part ? classes?`<span class="${classes}">${escapeHtml(part)}</span>`:escapeHtml(part) : '';
    }
  };
  for (const match of source.matchAll(/(?:\u001b\[|\u009b)([\d;]*)m/g)) {
    append(source.slice(offset,match.index));offset=match.index+match[0].length;
    const codes=match[1]?match[1].split(';').map(Number):[0];
    for(let i=0;i<codes.length;i++) {
      const code=codes[i];
      if(code===0){color='';bold=false;}
      else if(code===1)bold=true;
      else if(code===22)bold=false;
      else if(code===39)color='';
      else if(code>=30&&code<=37)color=colors[code-30];
      else if(code>=90&&code<=97)color=code===90?'muted':colors[code-90];
      else if(code===38||code===48){
        // Consume the entire extended color so RGB values cannot become SGR commands.
        const mode=codes[++i];
        if(mode===5){const index=codes[++i];if(code===38)color=index===8?'muted':index>=0&&index<16?colors[index%8]:'';}
        else if(mode===2){i+=3;if(code===38)color='';}
      }
    }
  }
  append(source.slice(offset));
  return rows;
}
export function formatComfyLogEntries(entries, escapeHtml = escapeLogHtml) {
  const groups=[], streams=new Map();
  for(const [index,entry] of entries.entries()) {
    let group=streams.get(entry.stream);
    // stdout/stderr entries are arbitrary pipe chunks, not complete lines.
    // System events are separate messages even when they have no final newline.
    if(!group||entry.stream==='system') {
      group={stream:entry.stream,text:'',parts:[]};groups.push(group);
      if(entry.stream!=='system')streams.set(entry.stream,group);
    }
    group.parts.push({entry,index,start:group.text.length});group.text+=entry.text;
  }
  return groups.flatMap(group=>{
    const starts=[0,...Array.from(group.text.matchAll(/\r\n?|\n/g),match=>match.index+match[0].length)];
    let part=0;
    return formatComfyLogLines(group.text,escapeHtml).flatMap((line,index,lines)=>{
      if(index===lines.length-1&&!line.text&&index>0)return [];
      const offset=starts[index]||0;
      while(part+1<group.parts.length&&group.parts[part+1].start<=offset)part++;
      return [{...group.parts[part].entry,...line,level:classifyComfyOutput(line.text,group.stream),order:group.parts[part].index}];
    });
  }).sort((a,b)=>a.order-b.order).map(({order,...row})=>row);
}
