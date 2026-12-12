import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const renderer = new URL('../src/scripts/renderer/', import.meta.url);

// Renderer logic tests run in Node. JSX uses the same transform as the
// browser build, and stylesheet imports carry no logic in the Node process.
registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith(renderer.href)) return nextLoad(url, context);
    const file = fileURLToPath(url);
    if (file.endsWith('.jsx')) {
      const { code: source } = transformSync(readFileSync(file, 'utf8'), {
        loader: 'jsx', jsx: 'automatic', format: 'esm', sourcefile: file, sourcemap: 'inline',
      });
      return { source, format: 'module', shortCircuit: true };
    }
    if (file.endsWith('.css')) return { source: 'export {};', format: 'module', shortCircuit: true };
    return nextLoad(url, context);
  },
});

await import(new URL('test/setup.js', renderer));
