// Starts the app (ui/screens/app-shell) and hands it what still lives in src/: Reminique, which is developed on its own,
// and Director › Stories, whose purpose is to be decided. This file goes when they do.
import { svg } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import { escapeHtml as esc } from '../shared/html-escape.js';
import { getLocale, koEn } from '../shared/i18n.js';
import { startApp } from '../ui/screens/app-shell/index.ts';
import { isMotionReduced } from './motion.js';
import { mountCompanion } from './reminique-companion.js';
import { bindReminiqueComposer } from './reminique-pair-draft.js';

const fetcher = (...request) => fetch(...request);

// Their styles stand at fixed places in index.html, whatever page opens first.
const styles = new Map();
function style(path) {
  if (!styles.has(path)) styles.set(path, new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: path, onload: () => resolve() });
    link.onerror = () => { link.remove(); styles.delete(path); reject(new Error('A stylesheet could not be loaded: ' + path)); };
    document.querySelector(`[data-workspace-style="${path}"]`).before(link);
  }));
  return styles.get(path);
}
/** An old page fills a named element of its own. */
const page = (id, { mount, unmount }) => host => {
  const place = Object.assign(document.createElement('div'), { id });
  host.append(place);
  mount(place);
  return unmount;
};

startApp({
  async memory() {
    const [parts] = await Promise.all([import('./reminique-beside.js'), style('/src/reminique.css')]);
    const { openReminique, memoryIcon, chooseOnePicture, mountAssistantPairs, showPictureReview, rememberPictureReview, reviewJob } = parts;
    return {
      workControls: parts.createWorkControls,
      picture: { chooseOnePicture: request => chooseOnePicture({ ...request, esc }), takeOnePicture: parts.takeOnePicture, recordReview: rememberPictureReview, review: showPictureReview },
      home: { pictureChoice: parts.pictureChoice, pictureWriter: parts.pictureWriter, writerLabel: parts.writerLabel, reviewLabel: parts.reviewLabel, reviewCues: parts.reviewCues,
        variationPicker: parts.variationPicker, mountAssistantPairs: options => mountAssistantPairs({ fetcher, esc, L: koEn, ...options }),
        review: (job, closed) => reviewJob(document.body, job, fetcher, closed) },
      library: { memoryIcon: () => svg`${unsafeSVG(memoryIcon)}`, openReminique: request => openReminique({ esc, ...request }) },
      talk: { mountAssistantPairs },
      director: { recallFor: parts.createDirectorRecall },
    };
  },
  async space() {
    const [{ createMemorySpace }] = await Promise.all([import('./reminique-space.js'), style('/src/reminique.css'), style('/src/reminique-space.css')]);
    return page('reminique-content', createMemorySpace({ escapeHtml: esc }));
  },
  async stories(tools) {
    const [{ createDirectorStories }] = await Promise.all([import('./director-stories.js'), style('/src/director-stories.css')]);
    return page('director-stories-content', createDirectorStories({ escapeHtml: esc, ...tools }));
  },
  onRecommendedPair: bindReminiqueComposer,
  companion: () => mountCompanion({ getLocale, isMotionReduced }),
});
