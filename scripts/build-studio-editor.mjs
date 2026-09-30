import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';

await mkdir(new URL('../src/vendor/', import.meta.url), { recursive: true });
const common = { bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'eof' };
await build({ ...common, stdin: { contents: "export { default } from 'markdown-it';", resolveDir: process.cwd(), sourcefile: 'markdown-it-entry.js' }, outfile: 'src/vendor/markdown-it.js' });
await build({ ...common, entryPoints: ['src/studio-rich-editor.js'], outfile: 'src/vendor/studio-rich-editor.js' });
console.log('Studio editor bundles updated.');
