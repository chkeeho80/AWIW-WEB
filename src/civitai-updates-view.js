import { getLocale } from './i18n.js';
import { updateTopics, meaningfulUpdateLabel } from './civitai-update-labels.js';
import { contentRatingSummary } from './civitai-content-ratings.js';

const labels={all:['All','전체'],changelog:['Changelog','변경 기록'],announcement:['Announcements','공지'],justmaier:['JustMaier','JustMaier 글'],civitaiofficial:['CivitaiOfficial','CivitaiOfficial 글'],articles:['Official article','공식 글']};
const tr=(en,ko)=>getLocale()==='ko'?ko:en;
const label=key=>labels[key]?.[getLocale()==='ko'?1:0]||key;

// Updates as a front page: everything that is new since the last visit on one sheet,
// what was seen before as quiet lists by month, and an article opens as a reading column.
export function createCivitaiUpdatesViews({state,escapeHtml,now,since=()=>0}) {
  const e=value=>escapeHtml(String(value??'')),identity=item=>item.source+':'+item.id;
  const locale=()=>getLocale()==='ko'?'ko-KR':'en-US';
  const date=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleDateString(locale(),{month:'short',day:'numeric'}):'—';
  const time=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString(locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  const week=7*86400000;
  const fresh=item=>{const published=Date.parse(item?.publishedAt);return Number.isFinite(published)&&published<=now()&&published>(since()||now()-week);};
  const tool=(text,action,extra='')=>`<button class="un-tool" type="button" data-cu-action="${action}" ${extra}>${text}</button>`;
  const filtered=()=>Boolean(state.query||state.type||state.tag||state.source!=='all');
  const visibleItems=()=>state.catalog.items;
  const sourceOf=item=>{const source=label(['justmaier','civitaiofficial'].includes(item.source)?'articles':item.source);return item.author&&item.author!=='Civitai'?source+' · '+item.author:source;};
  const meta=item=>`<span class="un-meta">${e(sourceOf(item))} · ${e(date(item.publishedAt))}${fresh(item)?`<b>${e(tr('New','새 글'))}</b>`:''}${item.sticky?`<i>${e(tr('Pinned','고정'))}</i>`:''}${!item.bodyCached?`<i>${e(tr('Not saved yet','아직 저장 안 됨'))}</i>`:''}</span>`;

  function titleView() {
    const items=visibleItems(),count=items.filter(fresh).length,last=since();
    const heading=state.loading&&!items.length?tr('Reading the news…','소식을 불러오는 중…'):count?tr(`${count} new`,`새 소식 ${count}개`):filtered()?tr(`${items.length} found`,`찾은 글 ${items.length}개`):tr('Nothing new','새 소식 없음');
    const window=last?tr(`since you were last here before today, on ${date(new Date(last).toISOString())}`,`오늘 이전에 마지막으로 들른 ${date(new Date(last).toISOString())} 뒤로`):tr('in the last 7 days','최근 7일 동안');
    const only=[state.source!=='all'?label(state.source):'',state.type,state.tag,state.query?`“${state.query}”`:''].filter(Boolean);
    const sub=only.length?`${e(tr('Showing only','이것만 보는 중'))} · ${e(only.join(' · '))} ${tool(e(tr('Show everything','전부 보기')),'clear')}`:count?e(tr(`Everything posted ${window} is on this one page.`,`${window} 올라온 글이 이 한 장에 다 있습니다.`)):e(tr(`Nothing was posted ${window}. What you have seen before is below.`,`${window} 올라온 글이 없습니다. 전에 보신 글은 아래에 있습니다.`));
    return `<h1>${e(heading)}</h1><p class="un-sub">${sub}</p>`;
  }
  function sourcesView() {
    const total=Object.values(state.catalog.counts).reduce((sum,value)=>sum+(Number(value)||0),0);
    return ['all','announcement','justmaier','civitaiofficial','changelog'].map(source=>`<button type="button" class="un-word" data-cu-action="source" data-value="${source}" aria-pressed="${state.source===source}">${e(label(source))}<small>${source==='all'?total:state.catalog.counts[source]||0}</small></button>`).join('');
  }
  function facetsView() {
    const types=state.catalog.facets.types.filter(meaningfulUpdateLabel),tags=state.catalog.facets.tags.filter(meaningfulUpdateLabel);
    return `${types.map(type=>`<button type="button" class="un-word" data-cu-action="type" data-value="${e(state.type===type?'':type)}" aria-pressed="${state.type===type}">${e(type)}</button>`).join('')}${tags.length?`<button type="button" class="un-word" data-cu-action="topics" aria-expanded="${state.topicsOpen}" aria-pressed="${Boolean(state.tag)}">${e(state.tag?tr('Topic','주제')+' · '+state.tag:tr('Topics','주제'))}</button>`:''}`;
  }
  function topicsView() {
    if(!state.topicsOpen)return '';
    const tags=state.catalog.facets.tags.filter(meaningfulUpdateLabel);
    return `<small>${e(tr(`${tags.length} topics · pick one to see only its news`,`주제 ${tags.length}개 · 고르면 그 주제의 글만 봅니다`))}</small><span class="un-topic-words">${tool(e(tr('Any topic','아무 주제나')),'tag',`data-value="" aria-pressed="${!state.tag}"`)}${tags.map(tag=>tool(e(tag),'tag',`data-value="${e(tag)}" aria-pressed="${state.tag===tag}"`)).join('')}</span>`;
  }
  function statusView() {
    const failed=state.catalog.sources.filter(feed=>feed.error);
    return `${state.error?`<p class="un-warn" role="alert">${e(state.error)} ${tool(e(tr('Read the saved list again','저장된 목록 다시 읽기')),'retry-catalog')}</p>`:''}${failed.map(feed=>`<p class="un-warn" role="alert">${e(label(feed.id))} · ${e(feed.count?tr(`Could not be reached. The ${feed.count} saved posts can still be read.`,`연결하지 못했습니다. 저장된 ${feed.count}개는 계속 읽을 수 있습니다.`):feed.error)} ${tool(e(tr('Try again','다시 시도')),'refresh-source',`data-value="${e(feed.id)}" ${state.refreshing?'disabled':''}`)}</p>`).join('')}`;
  }
  function frontView() {
    const items=visibleItems().filter(fresh);
    return items.map((item,index)=>{
      const whole=String(item.bodyExcerpt||'').replace(/\s+/g,' ').trim(),limit=index?220:420,cut=whole.length>limit?whole.slice(0,limit):whole,excerpt=cut&&(cut!==whole||!/[.!?…。)\]"'”’]$/.test(cut))?cut.replace(/\s+\S*$/,'')+'…':cut;
      return `<button type="button" class="un-a${index?'':' is-hero'}${item.previewUrl?' has-pic':''}" data-cu-action="select" data-value="${identity(item)}" style="animation-delay:${Math.min(index,12)*60}ms">${item.previewUrl?`<span class="un-pic"><img src="${e(item.previewUrl)}" alt="" loading="lazy" decoding="async"></span>`:''}${meta(item)}<strong>${e(item.title)}</strong>${excerpt?`<span class="un-excerpt">${e(excerpt)}</span>`:''}</button>`;
    }).join('');
  }
  function monthOf(item) {
    if(item.sticky)return tr('Pinned','고정');
    return Number.isFinite(Date.parse(item.publishedAt))?new Date(item.publishedAt).toLocaleDateString(locale(),{year:'numeric',month:'long'}):'—';
  }
  function seenView() {
    const all=visibleItems(),items=all.filter(item=>!fresh(item)),groups=[];
    for(const item of items){const key=monthOf(item);if(groups.at(-1)?.key!==key)groups.push({key,items:[]});groups.at(-1).items.push(item);}
    if(!all.length)return `<p class="un-empty">${e(state.loading?tr('Reading the news…','소식을 불러오는 중…'):state.refreshing?tr('Reading Civitai…','Civitai에서 읽어오는 중…'):filtered()?tr('No saved news matches this.','여기에 맞는 저장된 소식이 없습니다.'):tr('No news saved yet. Fetch it once.','저장된 소식이 아직 없습니다. 한 번 받아오세요.'))}${!state.loading&&!state.refreshing&&!filtered()?' '+tool(e(tr('Fetch the news','소식 받아오기')),'refresh'):''}</p>`;
    return `${items.length&&items.length<all.length?`<p class="un-cut">${e(tr('From here on, what you have seen before','여기부터는 전에 보신 글'))}</p>`:''}${groups.map(group=>`<section><h2>${e(group.key)}</h2><ul>${group.items.map(item=>`<li><button type="button" data-cu-action="select" data-value="${identity(item)}"><strong>${e(item.title)}</strong>${meta(item)}</button></li>`).join('')}</ul></section>`).join('')}`;
  }
  function footView() {
    const articles=state.catalog.sources.find(feed=>feed.id==='articles');
    const lines=[state.catalog.observedAt?tr('Last checked ','마지막 확인 ')+time(state.catalog.observedAt):'',articles?tr(`Article text saved on this PC ${articles.archived||0} / ${articles.count||0}`,`이 PC에 저장된 글 본문 ${articles.archived||0} / ${articles.count||0}`)+(articles.archivePending?tr(` · saving ${articles.archivePending} more`,` · ${articles.archivePending}개 저장 중`):''):'',tr('Saved news can be read without the internet.','저장된 글은 인터넷 없이도 읽을 수 있습니다.')].filter(Boolean);
    return `<span>${lines.map(e).join('</span><span>')}</span>`;
  }
  function toolsView() {
    return `<span class="un-busy" role="status">${state.loading?e(tr('Reading saved news…','저장된 소식을 읽는 중…')):state.refreshing?e(tr('Checking Civitai…','Civitai 확인 중…')):''}</span>${tool(e(state.refreshing?tr('Fetching…','받아오는 중…'):tr('Fetch new posts','새 글 받아오기')),'refresh',state.refreshing?'disabled':'')}`;
  }
  function readerView() {
    if(!state.selected)return '';
    const item=state.detail?.item,items=visibleItems(),index=items.findIndex(entry=>identity(entry)===state.selected),current=items[index],next=index>=0?items[index+1]:null;
    const page=item?.pagePath||current?.pagePath;
    const body=!item?`<h2>${e(current?.title||'')}</h2><p class="un-note">${e(state.reading?tr('Bringing the text…','본문을 불러오는 중…'):tr('The text has not been saved yet. Use “Fetch this post again”.','아직 저장되지 않은 본문입니다. “이 글 다시 받기”를 눌러 보세요.'))}</p>`:`${item.bodyCached&&item.bodyUpdatedAt!==item.updatedAt?`<p class="un-warn">${e(tr('This post changed on Civitai. You are reading the text saved earlier.','Civitai에서 글이 바뀌었습니다. 전에 저장한 본문을 보고 있습니다.'))} ${tool(e(tr('Read the latest text','새 본문 읽기')),'refresh-detail',state.reading?'disabled':'')}</p>`:''}${meta(item)}<h2>${e(item.title)}</h2>${item.updatedAt!==item.publishedAt?`<p class="un-note">${e(tr('Edited ','수정 ')+date(item.updatedAt))}</p>`:''}${state.detail.warning?`<p class="un-warn" role="status">${e(state.detail.warning)} ${e(tr('Showing the saved text.','저장한 본문을 보여 드립니다.'))}</p>`:''}${item.previewUrl?`<img class="un-cover" src="${e(item.previewUrl)}" alt="">`:''}${item.mediaHidden?`<p class="un-note">${e(tr('Some pictures in this post are hidden by your content rating choice.','콘텐츠 등급 설정에 따라 일부 그림을 숨겼습니다.'))}</p>`:''}<div class="un-prose cu-prose">${item.bodyHtml||`<p>${e(item.body||tr('This post has no text.','본문 글이 없는 소식입니다.'))}</p>`}</div>${updateTopics(item).length?`<p class="un-tags">${updateTopics(item).map(tag=>tool(e(tag),item.tags.includes(tag)?'tag':'type',`data-value="${e(tag)}"`)).join('')}</p>`:''}${item.bodyTruncated?`<p class="un-note">${e(tr('This long post was shortened when it was saved on this PC.','긴 글이라 이 PC에는 일부만 저장했습니다.'))}</p>`:''}${item.bodyFetchedAt?`<p class="un-note">${e(tr('Text saved ','본문 저장 ')+time(item.bodyFetchedAt))}</p>`:''}`;
    return `<div class="un-reader-scroll" data-cu-scroll="reader" aria-busy="${state.reading}"><aside class="un-outline cu-reader-outline" hidden><h3>${e(tr('In this post','이 글의 차례'))}</h3><nav data-cu-toc aria-label="${e(tr('Contents of this post','글 차례'))}"></nav></aside><div class="un-col">${state.detailError?`<p class="un-warn" role="alert">${e(state.detailError)}${item?' '+e(tr('The saved text is still below.','저장된 본문은 아래에 그대로 있습니다.')):''}</p>`:''}${body}${next?`<button type="button" class="un-next" data-cu-action="select" data-value="${identity(next)}"><small>${e(tr('Next','다음 글'))}${fresh(next)?' · '+e(tr('new','새 글')):''}</small><strong>${e(next.title)}</strong></button>`:''}</div></div><div class="un-reader-tools">${tool(`${e(tr('Back to the front page','첫 장으로'))}<kbd>Esc</kbd>`,'close-detail')}${tool(e(state.reading?tr('Fetching…','받아오는 중…'):tr('Fetch this post again','이 글 다시 받기')),'refresh-detail',state.reading?'disabled':'')}${page?`<a class="un-tool" href="https://civitai.com${e(page)}" target="_blank" rel="noopener noreferrer">${e(tr('Open on Civitai','Civitai에서 열기'))} ↗</a>`:''}</div>`;
  }
  const ratingsText=()=>`${tr('Showing','보는 등급')} · ${contentRatingSummary(state.ratings)}`;
  const views=()=>({title:titleView(),sources:sourcesView(),facets:facetsView(),topics:topicsView(),status:statusView(),front:frontView(),seen:seenView(),foot:footView(),tools:toolsView(),reader:readerView()});
  function render() {
    const view=views(),slot=(name,tag='div',extra='')=>`<${tag} data-un="${name}" ${extra}>${view[name]}</${tag}>`;
    return `<div class="un" data-read="${Boolean(state.selected)}"><div class="un-page" data-cu-scroll="list"><div class="un-sheet"><header class="un-head"><div class="un-headline"><small class="un-eyebrow">${e(tr('Civitai news','Civitai 소식'))}</small>${slot('title')}</div><div class="un-side"><button type="button" class="un-tool un-ratings" data-cu-action="content-ratings" title="${e(tr('Choose which content ratings to show','표시할 콘텐츠 등급 고르기'))}">${e(ratingsText())}</button>${slot('sources','nav',`class="un-words" aria-label="${e(tr('Where the news comes from','소식 출처'))}"`)}<form class="un-find"><input class="un-field" name="q" value="${e(state.query)}" aria-label="${e(tr('Find in titles and saved text','제목과 저장된 본문에서 찾기'))}" placeholder="${e(tr('Find in titles and saved text','제목 · 저장된 본문에서 찾기'))}" autocomplete="off">${slot('facets','span','class="un-words"')}</form>${slot('tools','div','class="un-words"')}</div></header>${slot('topics','div',`class="un-topics" ${state.topicsOpen?'':'hidden'}`)}${slot('status','div','class="un-status"')}${slot('front','div','class="un-front"')}${slot('seen','div','class="un-seen"')}${slot('foot','footer','class="un-foot"')}</div></div>${slot('reader','article',`class="un-reader" aria-label="${e(tr('Post','글 본문'))}" ${state.selected?'':'hidden'}`)}</div>`;
  }
  return {render,views,visibleItems,ratingsText};
}
