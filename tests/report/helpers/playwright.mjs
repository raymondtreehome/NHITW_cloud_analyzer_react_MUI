import { createRequire } from 'node:module';

const defaultBases = [import.meta.url, 'file:///opt/homebrew/lib/node_modules/', 'file:///usr/local/lib/node_modules/'];

export function loadPlaywright(bases = defaultBases) {
  for (const base of bases) {
    const require = createRequire(base);
    let entry;
    try {
      entry = require.resolve('playwright');
    } catch (error) {
      if (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND') continue;
      throw error;
    }
    return require(entry);
  }
  return null;
}
