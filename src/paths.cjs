'use strict';

const path = require('node:path');
const { readFileSync } = require('node:fs');

// Single source of truth for project folders. Source files live in src/, everything else is relative to the root.
const ROOT = path.resolve(__dirname, '..');

// Data folder (database, credentials, backups; videos too unless dados/pastas.json says otherwise). Moved to F: on
// 21/11/2026 when D: filled up. Order: CUT_CLIP_DATA, then the path in pasta-dados.txt at the root, then <root>/dados.
// <root>/dados is kept as a junction to the same folder, so scripts that build that path still work.
function dataFolder() {
  if (process.env.CUT_CLIP_DATA) return path.resolve(process.env.CUT_CLIP_DATA);
  try {
    const saved = readFileSync(path.join(ROOT, 'pasta-dados.txt'), 'utf8').trim();
    if (saved && path.isAbsolute(saved)) return path.resolve(saved);
  } catch {}
  return path.join(ROOT, 'dados');
}

module.exports = {
  ROOT,
  RUNTIME: path.join(ROOT, '.runtime'),
  DATA: dataFolder(),
  PUBLIC: path.join(ROOT, 'public'),
  SCRIPTS: path.join(ROOT, 'scripts'),
};
