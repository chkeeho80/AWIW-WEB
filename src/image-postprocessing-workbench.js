import {imagePostprocessingToolRail} from './image-postprocessing-tools.js';
import {renderIcon} from './icons.js';
import {renderComposerIconButton} from './composer-controls.js';
import {renderComposerExecution} from './composer-execution.js';

export function imagePostprocessingWorkbench({tr,esc,renderSaveButton,outputControls}) {
  const icon=(action,name,label)=>renderComposerIconButton({icon:name,label:tr(label),attributes:`data-ipp-action="${action}"`});
  const view=(mode,label)=>`<button type="button" class="button" data-ipp-view="${mode}" aria-pressed="${mode==='edit'}">${esc(tr(label))}</button>`;
  return `<section class="ipp-workspace edit-workbench" data-ipp-layout="14b" data-ipp-has-image="false" aria-busy="false">
    <header class="ipp-header"><div class="ipp-source" data-ipp-source></div></header>
    <p class="ipp-source-notice" data-ipp-hdr-source-note role="note" hidden></p>
    <div class="ipp-layout">
      <aside class="ipp-tools-panel">${imagePostprocessingToolRail(tr)}</aside>
      <main class="ipp-main">
        <div class="es-wash" aria-hidden="true"><img alt="" data-es-wash></div>
        <div class="es-panel">
        <div class="ipp-properties-heading"><strong data-ipp-property-title>${esc(tr('toolColor'))}</strong>
          <button type="button" class="button ipp-color-reset" data-ipp-action="reset-color">${esc(tr('resetColor'))}</button>
          <button type="button" class="button ipp-tool-reset" data-ipp-action="reset-crop">${esc(tr('resetCrop'))}</button>
          <button type="button" class="button ipp-tool-reset" data-ipp-action="reset-filter">${esc(tr('resetFilter'))}</button>
          <button type="button" class="button ipp-tool-reset" data-ipp-action="reset-size">${esc(tr('resetResize'))}</button>
          <label class="button ipp-lut-import" title="${esc(tr('importLut'))}">${esc(tr('importLutShort'))}<input type="file" data-ipp-lut-file aria-label="${esc(tr('importLut'))}" accept=".cube"></label>
          <div class="ipp-property-choices" data-ipp-native-tool role="group" aria-label="${esc(tr('property'))}" hidden></div>
          <div class="ipp-flips" data-ipp-flips hidden><button type="button" class="button" data-ipp-flip="x">${esc(tr('flipHorizontal'))}</button><button type="button" class="button" data-ipp-flip="y">${esc(tr('flipVertical'))}</button></div>
        </div>
        <div class="ipp-adjustments" data-ipp-adjustments></div>
        <div class="ipp-owned-inspector" data-ipp-crop></div>
        <div class="ipp-owned-inspector" data-ipp-filters></div>
        <div class="ipp-owned-inspector" data-ipp-resize></div>
        <div class="ipp-owned-inspector ipp-sig-inspector" data-ipp-signature hidden></div>
        <div class="ipp-lut-inspector" data-ipp-lut-inspector hidden><div class="ipp-lut-controls">
          <label class="sr-only"><span>${esc(tr('lut'))}</span><select data-ipp-lut aria-label="${esc(tr('lut'))}"></select></label>
          <div class="ipp-lut-list" data-ipp-lut-list></div>
          <div class="ipp-lut-preview-controls"><label class="ipp-strength"><span>${esc(tr('strength'))}<output data-ipp-strength-value>100%</output></span><input type="range" data-ipp-strength min="0" max="100" step="1" value="100"></label>
          <div class="ipp-lut-preview-action"><button type="button" class="button" data-ipp-action="preview">${esc(tr('preview'))}</button><span data-ipp-lut-preview-status></span></div><p class="ipp-panel-note">${esc(tr('previewHelp'))}</p></div>
        </div></div>
        <p class="ipp-empty-tool-note" data-ipp-empty-tool-note hidden></p>
        </div>
        <div class="ipp-editor" data-ipp-editor></div>
        <div class="ipp-canvas-toolbar">
          <div class="ipp-view-modes" role="group" aria-label="${esc(tr('viewMode'))}">${view('edit','viewEdit')}<button type="button" class="button" data-ipp-action="show-lut-preview" aria-pressed="false" hidden>${esc(tr('lutPreviewMode'))}</button>${view('original','viewOriginal')}${view('compare','viewCompare')}</div>
          <span class="ipp-canvas-size" data-ipp-canvas-size></span>
          <div class="ipp-view-actions"><button type="button" class="button" data-ipp-action="fit" title="${esc(tr('viewHelp'))}">${esc(tr('viewFit'))}</button><button type="button" class="button" data-ipp-action="actual" title="${esc(tr('viewActualHelp'))}">1:1</button>${icon('pan','scan', 'viewPan')}${icon('undo','undo-2','undo')}${icon('redo','redo-2','redo')}</div>
        </div>
        <div class="ipp-canvas-tool-overlay" data-ipp-resize-diagram hidden></div>
        <div class="ipp-lut-ramp-overlay" data-ipp-lut-ramp-overlay hidden><span data-ipp-lut-ramp-title></span><canvas width="180" height="12" data-ipp-lut-before-ramp aria-label="${esc(tr('lutToneOriginal'))}"></canvas><canvas width="180" height="12" data-ipp-lut-after-ramp aria-label="${esc(tr('lutToneApplied'))}"></canvas><small>${esc(tr('lutRampCaption'))}</small></div>
        <div class="ipp-empty" data-ipp-empty><div class="ipp-empty-source" data-ipp-empty-source><div class="es-glow" aria-hidden="true"></div><div class="es-frame"><div><h2>${esc(tr('stagePick'))}</h2><p>${esc(tr('stagePickHint'))}</p></div></div><div class="es-prints" data-es-prints></div><div class="ipp-empty-actions"><button type="button" class="button primary" data-ipp-action="add-assets">${renderIcon('grid-2x2',{size:18})}${esc(tr('addFromAssets'))}</button><button type="button" class="button" data-ipp-action="add-file">${renderIcon('folder',{size:18})}${esc(tr('addFromFile'))}</button><span class="es-recent-note" data-es-recent-note hidden>${esc(tr('stageRecent'))}</span></div></div><p data-ipp-empty-status role="status" hidden></p></div>
        <div class="ipp-preview" data-ipp-preview hidden><div class="ipp-preview-heading"><button class="button" type="button" data-ipp-action="editing">${esc(tr('returnToEditing'))}</button></div><p class="ipp-preview-stale" data-ipp-stale hidden>${esc(tr('previewStale'))}</p><img data-ipp-preview-image alt="${esc(tr('preview'))}"></div>
      </main>
      <aside class="ipp-summary" aria-label="${esc(tr('appliedEdits'))}">
        <header class="ipp-summary-heading"><h2>${esc(tr('appliedEdits'))}</h2><span class="ipp-work-save">${renderSaveButton()}</span></header>
        <div data-ipp-summary data-es-none="${esc(tr('stageNoChanges'))}"></div>
        <section class="ipp-save-settings"><h3>${esc(tr('output'))}</h3><div class="ipp-output-size"><span>${esc(tr('savedPixels'))}</span><strong data-ipp-output-dimensions>—</strong></div>${outputControls()}</section>
        <div class="ipp-save-bottom"><p class="ipp-error" role="alert" data-ipp-error hidden></p><div class="ipp-result" data-ipp-result hidden></div>
          ${renderComposerExecution({label:tr('save'),className:'ipp-save-dock',attributes:'data-ipp-execution',titleAttributes:'data-ipp-status',actions:`<button type="button" class="button primary" data-ipp-action="save">${esc(tr('save'))}</button>`})}
        </div>
      </aside>
    </div>
  </section>`;
}
