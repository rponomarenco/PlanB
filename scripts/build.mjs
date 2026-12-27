import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (p) => join(root, p);
mkdirSync(at('public'), { recursive: true });
const { build } = require('esbuild');
await build({ entryPoints: [at('web/main.tsx')], outfile: at('public/app.js'), bundle: true, minify: true, jsx: 'automatic', target: ['es2020'],
  nodePaths: (process.env.NODE_PATH || '').split(':').filter(Boolean), define: { 'process.env.NODE_ENV': '"production"' } });
const { compile } = require('tailwindcss');
const tw = await compile(readFileSync(at('web/styles.css'), 'utf8'), { base: root,
  loadStylesheet: async () => ({ base: root, content: readFileSync(require.resolve('tailwindcss/index.css'), 'utf8') }) });
const words = readdirSync(at('web')).filter((f) => f.endsWith('.tsx')).flatMap((f) => readFileSync(at('web/' + f), 'utf8').split(/[\s"'`{}<>=;]+/));
writeFileSync(at('public/app.css'), tw.build([...new Set(words)]));
copyFileSync(at('web/index.html'), at('public/index.html'));
console.log('build ok');
