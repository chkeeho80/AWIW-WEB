import { renderAssetDetail } from './asset-detail.js';

// Packages share the Models controller and detail shell. Their component files
// are descriptive evidence, never independent file-operation targets.
export const isModelPackage = item => item?.entryType === 'package' || !!item?.package;
export const canManageModelFile = item => !!item && !isModelPackage(item) && !item.remoteOnly && item.capabilities?.fileActions !== false;
export const canSelectModelFile = item => !!item && !isModelPackage(item) && item.capabilities?.selectable !== false;

export function renderModelPackageDetail({ item, id, presentation, icon, loading = false, error = '' }) {
  const { esc, text, ct, formatBytes, facts, modelTitle, purposeLabel } = presentation;
  const pkg = item.package || {}, files = pkg.files || [];
  const title = modelTitle(item);
  const ready = pkg.modelReady && pkg.runtimeReady;
  const status = !pkg.modelReady ? ct('Model files needed', '모델 파일 필요') : !pkg.runtimeReady ? ct('Runtime needed', '실행 환경 필요') : ct('Ready to use', '사용 준비됨');
  const yesNo = value => value ? ct('Yes', '예') : ct('No', '아니요');
  const roleLabels = { model: ct('Model weights', '모델 가중치'), tokenizer: ct('Tokenizer', '토크나이저'), encoder: ct('Encoder', '인코더'), vocoder: ct('Vocoder', '보코더'), config: ct('Configuration', '설정') };
  const visual = `<div class="no-preview detail-no-preview model-package-summary">${icon('box')}<h3>${esc(title)}</h3><p>${esc((item.purposes || []).map(value => purposeLabel(value)).join(' · '))}</p><span class="status-pill ${ready ? '' : 'warning'}">${esc(status)}</span></div>${facts([[ct('Model files complete', '모델 파일 완비'), yesNo(pkg.modelReady)], [ct('Runtime installed', '실행 환경 설치됨'), yesNo(pkg.runtimeReady)], [ct('Installed file size', '설치된 파일 크기'), formatBytes(item.sizeBytes)]])}`;
  const content = `<p class="model-section-note">${ct('These files form one model package. Its internal files are not standalone models.', '하나의 모델을 구성하는 파일입니다. 내부 파일은 독립적인 생성 모델이 아닙니다.')}</p>${pkg.reason || item.reason ? `<p class="model-notice" role="status">${esc(pkg.reason || item.reason)}</p>` : ''}<h3>${ct('Package files', '구성 파일')}</h3><div class="model-package-files">${files.map(file => { const path = file.relativePath || file.path || file.name; return `<article class="model-package-file" data-model-package-file="${esc(path)}"><div><code>${esc(path)}</code><small>${esc(roleLabels[file.role] || file.role || '')}${file.present ? ' · ' + formatBytes(file.sizeBytes) : ''}</small></div><span class="status-pill ${file.present ? '' : 'warning'}">${ct(file.present ? 'Present' : 'Missing', file.present ? '있음' : '없음')}</span></article>`; }).join('')}</div>`;
  const locations = pkg.locations || [], path = item.path || pkg.path || '';
  const related = `<h3>${ct('Model location', '모델 위치')}</h3><p class="model-path">${esc(path || '—')}</p>${locations.length > 1 ? `<details><summary>${ct('Detected locations', '확인된 위치')}</summary>${locations.map(location => `<p class="model-path">${esc(location.path || location)}</p>`).join('')}</details>` : ''}`;
  const manageRoute = pkg.manageRoute || item.manageRoute;
  const manage = typeof manageRoute === 'string' && manageRoute.startsWith('#') && !/["<>]/.test(manageRoute) ? `<a class="button primary" href="${esc(manageRoute)}">${ct('Manage model', '모델 관리')}</a>` : '';
  const hub = pkg.bundleId ? `<a class="button" href="#comfy/model-hub?bundle=${encodeURIComponent(pkg.bundleId)}&amp;returnTo=assets%2Fmodels">${ct('Open Model Hub', '모델 허브 열기')}</a>` : '';
  return renderAssetDetail({ type: 'model', id, title, subtitle: ct('Model package', '모델 패키지'), visual, content, related, actions: manage + hub, loading, error });
}
