import {studioArticleStats} from './civitai-studio-layout.js';
import {logicalRect} from './ui-geometry.js';

/** Transient controls around the persistent editor; all mutations use its
 * transactions so history, input composition and serialized Markdown survive. */
export function createStudioArticleTools({root,getEditor,getDraft,onImage=()=>{},onLink=()=>{},translate:tr=(en)=>en}={}){
  const doc=root?.ownerDocument,win=doc?.defaultView,editor=getEditor();
  if(!doc||!editor?.getBlocks)return {refresh(){},dispose(){}};
  const events=new win.AbortController(),signal=events.signal,surface=root.querySelector('.studio-writing-surface'),bubble=root.querySelector('[data-s-format-bubble]'),gutter=root.querySelector('[data-s-block-gutter]'),menu=root.querySelector('[data-s-block-menu]'),outline=root.querySelector('[data-s-outline]');
  let blockIndex=0,dragged=null,outlineKey='',frame;
  const icon=name=>`<img class="icon" src="/public/icons/${({type:"file","heading-1":"file","heading-2":"file","heading-3":"file","list-ordered":"list",quote:"feather",code:"command",minus:"remove-formatting","arrow-up":"chevron-up","arrow-down":"chevron-down"})[name]||name}.svg" alt="">`;
  const editable=()=>{const state=getEditor()?.getSelection();return state&&!state.readOnly&&!state.composing;};
  const blocks=()=>getEditor()?.getBlocks()||[];
  const blockAt=target=>blocks().find(row=>row.dom===target||row.dom?.contains?.(target));
  function refresh(){
    if(!surface?.isConnected)return;
    const current=getEditor(),selection=current?.getSelection(),items=blocks(),headings=items.filter(row=>row.type==='heading'),stats=studioArticleStats(getDraft()?.content||'');
    const status=root.querySelector('[data-s-article-stats]');if(status)status.textContent=stats.characters.toLocaleString()+tr(' characters','자')+' · '+tr('Headings','소제목')+' '+headings.length+' · '+tr('Images','이미지')+' '+stats.images;
    const time=root.querySelector('[data-s-reading-time]');if(time)time.textContent=stats.minutes?tr('About '+stats.minutes+' min read','예상 읽기 '+stats.minutes+'분')+' · '+tr('Images','이미지')+' '+stats.images:tr('Your article','내 아티클');
    const minutes=root.querySelector('[data-s-preview-minutes]');if(minutes)minutes.textContent=stats.minutes+' '+tr('min read','분');
    const listing=root.querySelector('[data-s-listing-title]');if(listing)listing.textContent=getDraft()?.title||tr('Untitled article','제목 없는 아티클');
    const key=JSON.stringify(headings.map(row=>[row.index,row.text,row.level]));
    if(outline&&outlineKey!==key){outlineKey=key;outline.replaceChildren(...headings.map(row=>{const button=doc.createElement('button');button.type='button';button.dataset.sHeading=String(row.index);button.dataset.level=String(row.level);button.textContent=row.text||tr('Untitled heading','제목 없음');button.title=button.textContent;return button;}));}
    for(const item of outline?.querySelectorAll('button')||[])item.setAttribute('aria-current',String(Number(item.dataset.sHeading)===selection?.blockIndex));
    const range=win.getSelection?.(),active=range&&!range.isCollapsed&&current.dom.contains(range.anchorNode)&&current.dom.contains(range.focusNode)&&editable();
    if(bubble){bubble.hidden=!active;if(active){const selected=range.getRangeAt(0),bounds=logicalRect(surface),reader=logicalRect(surface.closest('.studio-article-page')||surface);if(selected.getBoundingClientRect){const rect=logicalRect(selected,win),size=logicalRect(bubble),height=size.height||40,width=size.width||Math.min(600,bounds.width),minTop=reader.top+8,maxTop=Math.max(minTop,reader.bottom-height-8),above=rect.top-height-8,top=Math.max(minTop,Math.min(maxTop,above>=minTop?above:rect.bottom+8)),minLeft=reader.left+8,maxLeft=Math.max(minLeft,reader.right-width-8);bubble.style.top=top-bounds.top+'px';bubble.style.left=Math.max(minLeft,Math.min(maxLeft,rect.left))-bounds.left+'px';}}}
    if(gutter){const item=items[blockIndex]||items[selection?.blockIndex||0];gutter.hidden=!editable()||!item;if(item?.dom?.getBoundingClientRect){const rect=logicalRect(item.dom),bounds=logicalRect(surface);gutter.style.top=Math.max(0,rect.top-bounds.top)+'px';}}
  }
  const refreshSoon=()=>{win.cancelAnimationFrame(frame);frame=win.requestAnimationFrame(refresh);};
  function showMenu(moving=false){
    if(!menu||!editable())return;menu.replaceChildren();
    const commands=moving?[['up',tr('Move up','위로 이동'),'arrow-up'],['down',tr('Move down','아래로 이동'),'arrow-down']]:[['paragraph',tr('Text','본문'),'type'],['h1',tr('Heading 1','제목 1'),'heading-1'],['h2',tr('Heading 2','제목 2'),'heading-2'],['h3',tr('Heading 3','제목 3'),'heading-3'],['bullet-list',tr('Bulleted list','글머리 목록'),'list'],['numbered-list',tr('Numbered list','번호 목록'),'list-ordered'],['quote',tr('Quote','인용'),'quote'],['code-block',tr('Code block','코드 블록'),'code'],['horizontal-rule',tr('Divider','구분선'),'minus'],['image',tr('Library image','라이브러리 이미지'),'image'],['model-link',tr('Civitai model link','Civitai 모델 링크'),'link']];
    for(const [kind,label,asset]of commands){const button=doc.createElement('button');button.type='button';button.className='button';button.dataset.sBlock=kind;button.innerHTML=icon(asset);button.append(doc.createTextNode(label));if(kind==='up')button.disabled=blockIndex===0;if(kind==='down')button.disabled=blockIndex>=blocks().length-1;menu.append(button);}
    menu.style.top=(parseFloat(gutter?.style.top)||0)+28+'px';menu.hidden=false;menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  }
  root.addEventListener('mousedown',event=>{if(event.target.closest('[data-s-writing],[data-s-block],[data-s-format-menu]'))event.preventDefault();},{signal});
  root.addEventListener('click',event=>{
    const heading=event.target.closest('[data-s-heading]');if(heading){getEditor().selectBlock(Number(heading.dataset.sHeading));refreshSoon();return;}
    const trigger=event.target.closest('[data-s-writing]');if(trigger){const selection=getEditor()?.getSelection();if(trigger.dataset.sWriting==='insert'&&!trigger.closest('[data-s-block-gutter]'))blockIndex=selection?.blockIndex||0;showMenu(trigger.dataset.sWriting==='move');return;}
    const button=event.target.closest('[data-s-block]');if(!button||button.disabled||!editable())return;
    const kind=button.dataset.sBlock;menu.hidden=true;
    if(kind==='up'||kind==='down')getEditor().moveBlock(blockIndex,blockIndex+(kind==='up'?-1:1));
    else if(kind==='image'){getEditor().selectBlock(blockIndex);onImage();}
    else if(kind==='model-link'){getEditor().insertBlock('paragraph',{afterIndex:blockIndex});onLink();}
    else getEditor().insertBlock(kind,{afterIndex:blockIndex});refreshSoon();
  },{signal});
  editor.dom.addEventListener('pointermove',event=>{const item=blockAt(event.target);if(item){blockIndex=item.index;refreshSoon();}},{signal});
  editor.dom.addEventListener('keydown',event=>{if(event.isComposing||!editable())return;if(event.key==='Escape'){if(menu)menu.hidden=true;if(bubble)bubble.hidden=true;return;}const selection=getEditor().getSelection(),item=blocks()[selection.blockIndex];if(event.key==='/'&&selection.empty&&!item?.text.trim()){event.preventDefault();blockIndex=selection.blockIndex;showMenu();}},{signal});
  gutter?.addEventListener('dragstart',event=>{if(!editable()){event.preventDefault();return;}dragged={id:getDraft()?.id,index:blockIndex,editor:getEditor()};event.dataTransfer?.setData('text/plain','awiw-article-block');if(event.dataTransfer)event.dataTransfer.effectAllowed='move';},{signal});
  editor.dom.addEventListener('dragover',event=>{if(dragged?.editor===getEditor()&&dragged.id===getDraft()?.id&&editable())event.preventDefault();},{signal});
  editor.dom.addEventListener('drop',event=>{const item=blockAt(event.target),source=dragged;dragged=null;if(!source||!item||source.id!==getDraft()?.id||source.editor!==getEditor()||!editable())return;event.preventDefault();getEditor().moveBlock(source.index,item.index);refreshSoon();},{signal});
  doc.addEventListener('dragend',()=>{dragged=null;},{signal});doc.addEventListener('selectionchange',refreshSoon,{signal});
  doc.addEventListener('mousedown',event=>{if(menu&&!event.target.closest('[data-s-block-menu],[data-s-block-gutter],[data-s-writing]'))menu.hidden=true;},{signal});
  root.querySelector('.studio-article-page')?.addEventListener('scroll',refreshSoon,{signal,passive:true});win.addEventListener('resize',refreshSoon,{signal});refresh();
  return {refresh:refreshSoon,dispose(){events.abort();win.cancelAnimationFrame(frame);dragged=null;}};
}

// Preserve the portable Markdown formatting utility for existing callers.
const clamp = (value, length) => Math.max(0, Math.min(length, Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0));
const lineMarker = /^(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;

function webLink(value) {
  const raw = String(value ?? '').trim();
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href.replaceAll('(', '%28').replaceAll(')', '%29');
  } catch { return null; }
}

// Pure textarea edits: callers retain focus/scroll and restore the returned selection.
// An unknown action or invalid explicit link URL leaves the document unchanged.
export function applyArticleFormat(value, selectionStart, selectionEnd, action, options = {}) {
  const text = String(value ?? '');
  let start = clamp(selectionStart, text.length), end = clamp(selectionEnd, text.length);
  if (start > end) [start, end] = [end, start];
  const unchanged = () => ({ text, selectionStart: start, selectionEnd: end });
  const replace = (from, to, insert, selectedFrom = 0, selectedTo = insert.length) => ({
    text: text.slice(0, from) + insert + text.slice(to),
    selectionStart: from + selectedFrom,
    selectionEnd: from + selectedTo,
  });

  function wrap(marker, placeholder) {
    let from = start, to = end;
    // Keep surrounding whitespace outside inline formatting.
    if (to > from) {
      const selected = text.slice(from, to), leading = selected.match(/^\s*/)[0].length;
      from += leading;
      to = Math.max(from, to - selected.match(/\s*$/)[0].length);
    }
    const selected = text.slice(from, to);
    // Inline marks belong to text lines, including when a range spans several
    // paragraphs. Avoid creating Markdown delimiters across blank blocks.
    if (selected.includes('\n')) {
      const replacement = selected.split('\n').map(line => line.trim() ? applyArticleFormat(line, 0, line.length, action).text : line).join('\n');
      return replace(from, to, replacement);
    }
    const runBefore = text.slice(0, from).match(/\*+$/)?.[0].length || 0;
    const runAfter = text.slice(to).match(/^\*+/)?.[0].length || 0;
    const surrounded = text.slice(from - marker.length, from) === marker && text.slice(to, to + marker.length) === marker;
    // A single asterisk inside **bold** is not an italic delimiter.
    if (surrounded && (marker !== '*' || (runBefore % 2 && runAfter % 2))) {
      return replace(from - marker.length, to + marker.length, selected);
    }
    if (selected.length > marker.length * 2 && selected.startsWith(marker) && selected.endsWith(marker) &&
        (marker !== '*' || (!selected.startsWith('**') && !selected.endsWith('**')) || (selected.startsWith('***') && selected.endsWith('***')))) {
      return replace(from, to, selected.slice(marker.length, -marker.length));
    }
    const body = selected || placeholder;
    return replace(from, to, marker + body + marker, marker.length, marker.length + body.length);
  }

  function editLines(kind) {
    const first = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    // Selecting through a newline does not format the following unselected line.
    const lastPosition = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const next = text.indexOf('\n', lastPosition), last = next < 0 ? text.length : next;
    const lines = text.slice(first, last).split('\n');
    const matches = line => kind === 'quote' ? /^>\s?/.test(line) : kind === 'bullet-list' ? /^[-*+]\s+/.test(line) : kind === 'numbered-list' ? /^\d+[.)]\s+/.test(line) : new RegExp(`^#{${kind.slice(1)}}\\s+`).test(line);
    const nonempty = lines.filter(line => line.trim());
    const remove = kind === 'paragraph' || (nonempty.length > 0 && nonempty.every(matches));
    let counter = 0, oldOffset = first, newOffset = first;
    const edits = lines.map(line => {
      const oldPrefix = line.match(kind === 'quote' ? /^>\s?/ : lineMarker)?.[0] || '';
      const content = line.slice(oldPrefix.length);
      const empty = lines.length > 1 && !line.trim();
      const prefix = remove ? '' : kind === 'quote' ? '> ' : kind === 'bullet-list' ? '- ' : kind === 'numbered-list' ? `${empty ? counter : ++counter}. ` : '#'.repeat(Number(kind.slice(1))) + ' ';
      const actualPrefix = empty && kind !== 'quote' ? '' : prefix;
      const body = lines.length === 1 && !content && !remove ? (kind.startsWith('h') ? 'Heading' : kind === 'quote' ? 'Quote' : 'List item') : content;
      const entry = { oldOffset, newOffset, oldPrefix: oldPrefix.length, prefix: actualPrefix.length, oldLength: line.length, newLength: actualPrefix.length + body.length, value: actualPrefix + body };
      oldOffset += line.length + 1;
      newOffset += entry.value.length + 1;
      return entry;
    });
    const inserted = edits.map(edit => edit.value).join('\n');
    if (start === end && lines.length === 1 && !lines[0]) return replace(first, last, inserted, edits[0].prefix, inserted.length);
    const map = point => {
      const edit = edits.find(item => point <= item.oldOffset + item.oldLength) || edits.at(-1);
      if (point > last) return point + inserted.length - (last - first);
      return edit.newOffset + edit.prefix + Math.max(0, Math.min(edit.newLength - edit.prefix, point - edit.oldOffset - edit.oldPrefix));
    };
    return { text: text.slice(0, first) + inserted + text.slice(last), selectionStart: map(start), selectionEnd: map(end) };
  }

  function block(content, editableFrom, editableTo) {
    const before = text.slice(0, start), after = text.slice(end);
    const leading = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trailing = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const replacement = leading + content + trailing;
    return replace(start, end, replacement, editableFrom === null ? replacement.length : leading.length + editableFrom, editableTo === null ? replacement.length : leading.length + editableTo);
  }

  function currentLink() {
    const expression = /(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((https?:\/\/[^\s)]*)\)/g;
    for (const match of text.matchAll(expression)) {
      const from = match.index, to = from + match[0].length;
      if (start >= from && end <= to) return { from, to, label: match[1] };
    }
    return null;
  }

  switch (action) {
    case 'bold': return wrap('**', 'bold text');
    case 'italic': return wrap('*', 'italic text');
    case 'strike': return wrap('~~', 'text');
    case 'h1': case 'h2': case 'h3': case 'paragraph':
    case 'quote': case 'bullet-list': case 'numbered-list': return editLines(action);
    case 'inline-code': {
      const selected = text.slice(start, end);
      const before = text.slice(0, start).match(/(`+) ?$/), after = text.slice(end).match(/^ ?(`+)/);
      if (before && after && before[1] === after[1]) return replace(start - before[0].length, end + after[0].length, selected);
      const included = selected.match(/^(`+)([\s\S]+?)\1$/);
      if (included) return replace(start, end, included[2].replace(/^ (.*) $/s, '$1'));
      const body = selected || 'code';
      const marker = '`'.repeat(Array.from(body.matchAll(/`+/g)).reduce((longest, match) => Math.max(longest, match[0].length), 0) + 1);
      const padding = body.startsWith('`') || body.endsWith('`') || (body.startsWith(' ') && body.endsWith(' ') && body.trim()) ? ' ' : '';
      return replace(start, end, marker + padding + body + padding + marker, marker.length + padding.length, marker.length + padding.length + body.length);
    }
    case 'code-block': {
      const body = text.slice(start, end) || 'code';
      const before = text.slice(0, start).match(/(^|\n)(`{3,})[^\n]*\n$/), after = text.slice(end).match(/^\n(`{3,})(?=\n|$)/);
      if (before && after && before[2] === after[1]) return replace(start - before[0].length + before[1].length, end + after[0].length, body);
      const included = body.match(/^(`{3,})[^\n]*\n([\s\S]*?)\n\1$/);
      if (included) return replace(start, end, included[2]);
      const fence = '`'.repeat(Array.from(body.matchAll(/`+/g)).reduce((longest, match) => Math.max(longest, match[0].length), 2) + 1);
      const language = /^[a-zA-Z0-9_+-]{1,30}$/.test(options.language || '') ? options.language : '';
      const opening = fence + language + '\n';
      return block(opening + body + '\n' + fence, opening.length, opening.length + body.length);
    }
    case 'horizontal-rule': return block('---', null, null);
    case 'link': {
      const existing = currentLink(), explicit = Object.hasOwn(options, 'url');
      const url = explicit ? webLink(options.url) : 'https://';
      if (!url) return unchanged();
      const label = existing ? existing.label.replace(/\\([\[\]])/g, '$1') : text.slice(start, end) || String(options.label || 'link text');
      const from = existing?.from ?? start, to = existing?.to ?? end;
      const escapedLabel = label.replace(/([\[\]])/g, '\\$1');
      const insert = `[${escapedLabel}](${url})`;
      return replace(from, to, insert, explicit ? 1 : escapedLabel.length + 3, explicit ? 1 + escapedLabel.length : insert.length - 1);
    }
    case 'unlink': {
      const existing = currentLink();
      return existing ? replace(existing.from, existing.to, existing.label.replace(/\\([\[\]])/g, '$1')) : unchanged();
    }
    default: return unchanged();
  }
}
