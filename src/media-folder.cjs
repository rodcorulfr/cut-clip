'use strict';

const path = require('node:path');
const { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } = require('node:fs');

// Folder of the videos (live buffer, preparation, VOD). The database, credentials and backups stay in dados/.
// The choice lives in dados/pastas.json: { videos, pending }. A new folder is saved as `pending` and applied at the
// next start, before anything opens a video, so no file is in use while it moves.
const FOLDERS = ['buffer-live', 'preparacao', 'vod'];
const FILE = 'pastas.json';

const config = dataDirectory => {
  try { return JSON.parse(readFileSync(path.join(dataDirectory, FILE), 'utf8')); } catch { return {}; }
};
const save = (dataDirectory, next) => writeFileSync(path.join(dataDirectory, FILE), JSON.stringify(next, null, 2));
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (child, parent) => { const rel = path.relative(path.resolve(parent), path.resolve(child)); return rel && !rel.startsWith('..') && !path.isAbsolute(rel); };

function mediaFolder(dataDirectory) {
  const { videos, pending } = config(dataDirectory);
  return { current: videos || dataDirectory, pending: pending || null };
}

function validate(dataDirectory, target) {
  const folder = String(target ?? '').trim();
  if (!folder || !path.isAbsolute(folder)) throw new Error('Informe o caminho completo da pasta, por exemplo E:\\CutClip.');
  const { current } = mediaFolder(dataDirectory);
  if (FOLDERS.some(name => same(folder, path.join(current, name)) || inside(folder, path.join(current, name)))) {
    throw new Error('A nova pasta não pode ficar dentro das pastas de vídeo atuais.');
  }
  if (!existsSync(path.parse(path.resolve(folder)).root)) throw new Error('Essa unidade de disco não existe.');
  return path.resolve(folder);
}

// Saves the folder to use from the next start. Returns the state.
function requestMove(dataDirectory, target) {
  const folder = validate(dataDirectory, target);
  const state = config(dataDirectory);
  if (same(folder, state.videos || dataDirectory)) delete state.pending; else state.pending = folder;
  save(dataDirectory, state);
  return mediaFolder(dataDirectory);
}

// Moves one entry: rename on the same disk, otherwise copy and then delete the old copy.
function moveEntry(from, to) {
  if (!existsSync(to)) {
    try { renameSync(from, to); return; } catch (error) { if (error.code !== 'EXDEV') throw error; }
    cpSync(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    rmSync(from, { recursive: true, force: true });
    return;
  }
  if (!statSync(from).isDirectory()) throw new Error(`Já existe um arquivo diferente em ${to}.`);
  for (const name of readdirSync(from)) moveEntry(path.join(from, name), path.join(to, name));
  rmSync(from, { recursive: true, force: true });
}

// Applies a pending move at start. VOD imports keep absolute audio paths, so those are rewritten too.
function applyPending(dataDirectory, database, report = console.error) {
  const state = config(dataDirectory);
  const from = state.videos || dataDirectory;
  const to = state.pending;
  if (!to) return from;
  try {
    mkdirSync(to, { recursive: true });
    // The live buffer only holds the last minutes of the previous run: it is dropped, not moved (a moved copy would look
    // newer than this start and escape the stale-buffer sweep in live-capture.cjs).
    rmSync(path.join(from, 'buffer-live'), { recursive: true, force: true });
    for (const name of FOLDERS) if (existsSync(path.join(from, name))) moveEntry(path.join(from, name), path.join(to, name));
    database.exec('CREATE TABLE IF NOT EXISTS vod_imports (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)');
    const rows = database.prepare('SELECT id, payload FROM vod_imports').all();
    const update = database.prepare('UPDATE vod_imports SET payload = ? WHERE id = ?');
    for (const row of rows) {
      const payload = JSON.parse(row.payload);
      if (typeof payload.audioFile === 'string' && inside(payload.audioFile, from)) {
        payload.audioFile = path.join(to, path.relative(from, payload.audioFile));
        update.run(JSON.stringify(payload), row.id);
      }
    }
  } catch (error) {
    // Whatever moved stays in the new folder; the next start tries again with the rest.
    report(`Mover os vídeos para ${to}: ${error.message}`);
    return from;
  }
  save(dataDirectory, { ...state, videos: same(to, dataDirectory) ? undefined : to, pending: undefined });
  return to;
}

module.exports = { mediaFolder, requestMove, applyPending, FOLDERS };
