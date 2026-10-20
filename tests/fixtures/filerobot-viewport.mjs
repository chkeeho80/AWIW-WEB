// Model the supported Filerobot bridge, including its live full store and its
// smaller exported designState. Canvas pixels are supplied by the calling test.
const copy = value => JSON.parse(JSON.stringify(value));
function merge(left, right) {
  const result = { ...left };
  for (const [key, value] of Object.entries(right || {})) result[key] = value && typeof value === 'object' && !Array.isArray(value) ? merge(result[key] || {}, value) : value;
  return result;
}

export function createFilerobotViewportFixture({ window, dataUrl, designState = {}, onConstruct = () => {} } = {}) {
  return class FilerobotViewportFixture {
    constructor(element, config) {
      this.config = config;
      element.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 900, bottom: 650, width: 900, height: 650 });
      this.state = {
        ...merge({ imgSrc: config.source, adjustments: { rotation: 0, isFlippedX: false, isFlippedY: false, crop: { x: 0, y: 0, width: null, height: null, ratio: null } }, finetunes: [], finetunesProps: {}, filter: null, annotations: {}, resize: {} }, config.loadableDesignState || designState),
        originalImage: { src: new URL(config.source, window.document.URL).href, width: 640, height: 480 },
        shownImageDimensions: { width: 320, height: 240, x: 20, y: 20, scaledBy: 1 },
        designLayer: {}, canvasWidth: 800, canvasHeight: 600, zoom: { factor: 1, x: 0, y: 0 },
        toolId: config.defaultToolId || 'Crop', feedback: {}, isLoadingGlobally: false, haveNotSavedChanges: false,
      };
      onConstruct(this);
    }
    render() {}
    terminate() { this.terminated = true; }
    updateState(value) {
      const patch = typeof value === 'function' ? value(this.state) : value;
      if (patch) this.state = merge(this.state, patch);
    }
    modify(patch) {
      this.state = merge(this.state, patch); this.state.haveNotSavedChanges = true;
      this.config.onModify?.(this.state);
    }
    getCurrentImgData() {
      const state = this.state;
      const designState = copy(Object.fromEntries(['imgSrc', 'adjustments', 'finetunes', 'finetunesProps', 'filter', 'annotations', 'resize'].map(key => [key, state[key]])));
      designState.shownImageDimensions = { width: state.shownImageDimensions.width, height: state.shownImageDimensions.height, scaledBy: state.shownImageDimensions.scaledBy };
      return { imageData: { imageBase64: dataUrl }, designState, hideLoadingSpinner() {} };
    }
  };
}
