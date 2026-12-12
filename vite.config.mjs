import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vite';

// Art, models, surfaces and audio sit in public/ under fixed names. Each URL the game asks for carries a short hash of
// the file's contents (?v=...), so a changed file has a new address: players get it on their next load, and the
// service worker can keep every versioned file for good.
const DIRS = ['art', 'models', 'tex', 'audio', 'icons'];
const ID = 'virtual:asset-versions';

function hashes(publicDir) {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(publicDir, p).split('\\').join('/')] = createHash('sha1').update(readFileSync(p)).digest('hex').slice(0, 8);
    }
  };
  for (const d of DIRS) walk(join(publicDir, d));
  return out;
}

function assetVersions() {
  let map = {};
  return {
    name: 'asset-versions',
    enforce: 'pre',
    configResolved(config) {
      map = hashes(config.publicDir);
    },
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(map)};` : undefined),
    // The stylesheet's own url(/art/...) references get the same treatment.
    transform(code, id) {
      if (!id.endsWith('.css')) return;
      return code.replace(/url\(\/((?:art|tex)\/[^)?]+)\)/g, (m, p) => (map[p] ? `url(/${p}?v=${map[p]})` : m));
    },
  };
}

export default defineConfig({ plugins: [assetVersions()] });
