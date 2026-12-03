import { resolve } from 'node:path';
import { build, type Plugin } from 'vite';

// → docs/spec/10-development.md#the-hosted-demo

const ENTRY = '/demo-entry.ts';
const RESOLVED = '\0demo-entry.ts';
const SHIM = resolve(import.meta.dirname, 'demoBrowser.ts');
const OUT = resolve(import.meta.dirname, '../dist-demo');

const staticDemo: Plugin = {
  name: 'lubbdubb-static-demo',
  enforce: 'pre',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace('src="/src/main.tsx"', `src="${ENTRY}"`),
  },
  resolveId: (id) => (id === ENTRY ? RESOLVED : null),
  load: (id) => (id === RESOLVED ? `import ${JSON.stringify(SHIM)};\nimport '/src/main.tsx';\n` : null),
};

await build({
  configFile: resolve(import.meta.dirname, '../web/vite.config.ts'),
  mode: 'demo',
  base: './',
  plugins: [staticDemo],
  build: { outDir: OUT, emptyOutDir: true },
});
console.log(`[demo] the static cockpit is in ${OUT}`);
