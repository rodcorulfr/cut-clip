'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { mediaFolder, requestMove, applyPending } = require('../src/media-folder.cjs');

test('media folder: a new folder is pending, then moved at start and removed from the old one', () => {
  const data = mkdtempSync(path.join(os.tmpdir(), 'cutclip-data-'));
  const target = path.join(mkdtempSync(path.join(os.tmpdir(), 'cutclip-videos-')), 'videos');
  mkdirSync(path.join(data, 'preparacao', 'clipes', '-1'), { recursive: true });
  writeFileSync(path.join(data, 'preparacao', 'clipes', '-1', 'clipe.mp4'), 'x');
  mkdirSync(path.join(data, 'vod', 'abc'), { recursive: true });
  writeFileSync(path.join(data, 'vod', 'abc', 'audio.mp4'), 'a');
  writeFileSync(path.join(data, 'cut-clip.sqlite'), '');
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE vod_imports (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)');
  database.prepare("INSERT INTO vod_imports VALUES ('abc', 'x', ?)").run(JSON.stringify({ audioFile: path.join(data, 'vod', 'abc', 'audio.mp4') }));

  assert.equal(mediaFolder(data).current, data);
  assert.throws(() => requestMove(data, 'relativo'), /caminho completo/);
  assert.throws(() => requestMove(data, path.join(data, 'vod', 'x')), /dentro das pastas/);
  assert.equal(requestMove(data, target).pending, target);
  assert.equal(existsSync(path.join(data, 'preparacao')), true); // nothing moves before the restart

  assert.equal(applyPending(data, database), target);
  assert.equal(readFileSync(path.join(target, 'preparacao', 'clipes', '-1', 'clipe.mp4'), 'utf8'), 'x');
  assert.equal(existsSync(path.join(data, 'preparacao')), false);
  assert.equal(existsSync(path.join(data, 'vod')), false);
  assert.equal(existsSync(path.join(data, 'cut-clip.sqlite')), true); // the database stays
  assert.equal(JSON.parse(database.prepare('SELECT payload FROM vod_imports').get().payload).audioFile, path.join(target, 'vod', 'abc', 'audio.mp4'));
  assert.deepEqual(mediaFolder(data), { current: target, pending: null });
  assert.equal(applyPending(data, database), target); // nothing pending: no-op
});
