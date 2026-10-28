import { fileURLToPath } from 'node:url';
import { buildStudioBrowserBundles } from '../tools/studio-browser-bundles.mjs';

const result = await buildStudioBrowserBundles({ root: fileURLToPath(new URL('../', import.meta.url)) });
console.log(`Studio editor bundles and upstream notices updated (${result.packages.length} packages).`);
