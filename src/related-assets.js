import { escapeHtml } from '../shared/html-escape.js';
const escape = escapeHtml;

export function relatedPreviewUrl(value) {
  return typeof value === 'string' && /^\/api\/(?:civitai\/media\/|models\/|gallery\/images\/)/.test(value) ? value : '';
}

export function handleRelatedPreviewError(event) {
  const image = event.target;
  if (!image?.hasAttribute?.('data-related-preview')) return false;
  image.hidden = true;
  const fallback = image.parentElement?.querySelector('.asset-related-placeholder');
  if (fallback) fallback.hidden = false;
  return true;
}

// Action attributes are supplied by the workspace; all asset text is escaped here.
export function renderRelatedAssetCard({title, subtitle='', preview='', status='', state='', actionAttributes='', actionLabel='', className='', selected=false, badge='', tag='', tagKind='', extra='', icon=()=>''}) {
  const source = relatedPreviewUrl(preview);
  const body = `<span class="asset-related-cover">${source ? `<img src="${escape(source)}" alt="" loading="lazy" decoding="async" data-related-preview>` : ''}<span class="asset-related-placeholder" ${source ? 'hidden' : ''}>${icon('box')}</span>${badge ? `<span class="asset-related-badge">${escape(badge)}</span>` : ''}</span><span class="asset-related-caption"><strong title="${escape(title)}">${escape(title)}</strong>${subtitle ? `<small>${escape(subtitle)}</small>` : ''}${tag ? `<span class="asset-related-tag" data-kind="${escape(tagKind)}">${escape(tag)}</span>` : ''}${status ? `<span class="asset-related-state">${escape(status)}</span>` : ''}</span>`;
  return `<article class="asset-related-card ${escape(className)}${selected ? ' is-current' : ''}" data-related-state="${escape(state)}">${actionAttributes ? `<button type="button" class="asset-related-link" ${actionAttributes} aria-label="${escape(actionLabel || title)}">${body}</button>` : `<div class="asset-related-link">${body}</div>`}${extra}</article>`;
}
