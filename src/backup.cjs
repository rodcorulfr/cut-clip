'use strict';

const path = require('node:path');
const { mkdirSync, readdirSync, rmSync } = require('node:fs');

// Copy of the SQLite database taken on every start, before any table migration runs (plan docs/specs/hub-de-contas.md,
// phase 0). VACUUM INTO writes a consistent copy even with WAL on. The newest KEEP copies stay.
const KEEP = 10;
const stamp = time => new Date(time).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

function backupDatabase(database, folder, { now = Date.now(), keep = KEEP } = {}) {
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `cut-clip-${stamp(now)}.sqlite`);
  database.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = readdirSync(folder).filter(name => /^cut-clip-\d{8}-\d{6}\.sqlite$/.test(name)).sort().reverse().slice(keep);
  for (const name of old) rmSync(path.join(folder, name), { force: true });
  return file;
}

module.exports = { backupDatabase, KEEP };
