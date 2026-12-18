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
