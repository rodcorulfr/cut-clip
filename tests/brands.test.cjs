'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { mkdtempSync, readdirSync, writeFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { createBrands, scoped } = require('../src/brands.cjs');
const { backupDatabase } = require('../src/backup.cjs');
const { createPublisher } = require('../src/publish/scheduler.cjs');
const { createCredentials } = require('../src/credentials.cjs');

const memoryDocs = () => {
  const docs = new Map();
  return { docs, read: name => (docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined), write: (name, data) => docs.set(name, data) };
};

test('brands: Principal accounts are created once and keep legacy names', () => {
  const store = memoryDocs();
  const brands = createBrands(store);
  assert.deepEqual(brands.list().map(account => account.id), ['principal-youtube', 'principal-tiktok', 'principal-instagram']);
  createBrands(store);
  assert.equal(JSON.parse(store.docs.get('accounts')).length, 3);
  assert.equal(scoped('youtube-uploads', 'principal-youtube'), 'youtube-uploads');
  assert.equal(scoped('youtube-uploads', 'abc-1'), 'youtube-uploads:abc-1');
});

test('brands: one account per platform, clip routed by profile, duplicate channel refused', () => {
  const store = memoryDocs();
  const brands = createBrands({ ...store, profiles: () => [{ id: 'gta' }] });
  const account = brands.create('gta', { platform: 'youtube', name: 'GTA VI Cortes' });
  assert.equal(account.state, 'aquecendo');
  assert.throws(() => brands.create('gta', { platform: 'youtube', name: 'Outro' }), /já tem uma conta/);
  assert.throws(() => brands.create('nope', { platform: 'youtube', name: 'X' }), /Marca não encontrada/);
  assert.equal(brands.accountFor({ profileId: 'gta' }, 'youtube').id, account.id);
  assert.equal(brands.accountFor({ id: 1 }, 'youtube').id, 'principal-youtube');
  assert.equal(brands.accountFor({ profileId: 'gta' }, 'tiktok').id, 'principal-tiktok');
  brands.update('principal-youtube', { externalId: 'UC1' });
  assert.throws(() => brands.update(account.id, { externalId: 'UC1' }), /já está conectado/);
  assert.throws(() => brands.remove('principal-youtube'), /Principal/);
});

test('publications: old table migrates to the Principal account and accounts stay apart', () => {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE publications (clip_id INTEGER PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL, score REAL,
    deadline_at INTEGER, slot_at INTEGER, video_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, error TEXT, payload TEXT NOT NULL DEFAULT '{}')`);
  database.prepare("INSERT INTO publications (clip_id, mode, status, slot_at, video_id) VALUES (-5, 'manual', 'publicado', 1000, 'v1')").run();
  const store = memoryDocs();
  const options = { database, auth: { connected: async () => true }, getClips: () => [], jobFor: () => null, shortFile: () => '', report() {}, ...store };
  const principal = createPublisher(options);
  const other = createPublisher({ ...options, accountId: 'gta-1' });
  assert.equal(principal.list().length, 1);
  assert.equal(principal.list()[0].account_id, 'principal-youtube');
  assert.equal(other.list().length, 0);
  other.saveSettings({ dailyLimit: 2 });
  assert.ok(store.docs.has('youtube-settings:gta-1'));
  assert.ok(!store.docs.has('youtube-settings'));
  // Running again does not migrate twice.
  createPublisher(options);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM publications').get().n, 1);
});

test('upload gate: one at a time, 10 min between accounts, hub cap, project pause', () => {
  const { createUploadGate, ACROSS, HUB_DAILY } = require('../src/publish/upload-gate.cjs');
  const store = memoryDocs();
  let time = Date.UTC(2026, 10, 22, 15, 0);
  const gate = createUploadGate({ ...store, now: () => time });
  const release = gate.begin('a', time);
  assert.match(gate.blocked('b', time), /em andamento/);
  release();
  assert.match(gate.blocked('b', time + 5 * 60000), /entre contas/);
  assert.equal(gate.blocked('a', time + 5 * 60000), ''); // same account: only D7 applies, in the scheduler
  assert.equal(gate.blocked('b', time + ACROSS * 60000), '');
  store.write('hub-uploads', JSON.stringify(Array.from({ length: HUB_DAILY }, (_, index) => ({ at: time - index * 1000, accountId: 'a' }))));
  assert.match(gate.blocked('a', time + 60000), /por dia no hub/);
  store.write('hub-uploads', '[]');
  gate.pauseProject(time + 3600000);
  assert.match(gate.blocked('a', time), /cota do projeto/);
  time += 3600001;
  assert.equal(gate.blocked('a', time), '');
});

test('publisher: other Brand clip, paused account and hub gate block publishing', async () => {
  const database = new DatabaseSync(':memory:');
  const store = memoryDocs();
  const clip = { id: -9, score: 90, profileId: 'gta', detectedAt: new Date().toISOString() };
  const base = { database, auth: { connected: async () => true }, getClips: () => [clip], jobFor: () => null, shortFile: () => '', report() {}, ...store };
  const principal = createPublisher({ ...base, owns: item => item.profileId !== 'gta' });
  assert.throws(() => principal.approve(clip), /outra Marca/);
  const paused = createPublisher({ ...base, accountId: 'gta-1', owns: () => true, accountState: () => 'pausada' });
  assert.throws(() => paused.approve(clip), /pausada/);
});

test('warm-up: ramp 1, 2, 3 per day, manual first, then active; publisher holds the cap', () => {
  const store = memoryDocs();
  const start = Date.UTC(2026, 0, 2, 12); // in the past, so asking about day 15 ends the warm-up
  const brands = createBrands({ ...store, profiles: () => [{ id: 'gta' }], now: () => new Date(start).toISOString() });
  const account = brands.create('gta', { platform: 'youtube', name: 'GTA' });
  const day = n => start + (n - 1) * 86400000 + 1000;
  assert.deepEqual([1, 3, 4, 7, 8, 14].map(n => brands.warmup(account.id, day(n)).cap), [1, 1, 2, 2, 3, 3]);
  assert.equal(brands.warmup(account.id, day(2)).manual, true);
  assert.equal(brands.warmup(account.id, day(4)).manual, false);
  assert.equal(brands.warmup(account.id, day(15)), null);
  assert.equal(brands.get(account.id).state, 'ativa');
  assert.equal(brands.warmup('principal-youtube'), null);
  const database = new DatabaseSync(':memory:');
  const publisher = createPublisher({ database, auth: { connected: async () => true }, getClips: () => [], jobFor: () => null, shortFile: () => '',
    report() {}, ...memoryDocs(), api: { channel: async () => ({ id: 'UC2' }) }, accountId: 'gta-1', warmup: () => ({ cap: 1, manual: true }) });
  return publisher.status().then(status => { assert.equal(status.capacity.limit, 1); assert.equal(status.warmup.cap, 1); });
});

test('backup: copy is written and only the newest are kept', () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'cutclip-backup-'));
  const database = new DatabaseSync(':memory:');
  database.exec("CREATE TABLE t (x); INSERT INTO t VALUES (1)");
  for (let index = 0; index < 4; index++) backupDatabase(database, folder, { now: Date.UTC(2026, 10, 21, 10, 0, index), keep: 2 });
  const files = readdirSync(folder).sort();
  assert.deepEqual(files, ['cut-clip-20261121-100002.sqlite', 'cut-clip-20261121-100003.sqlite']);
  assert.equal(new DatabaseSync(path.join(folder, files[1])).prepare('SELECT x FROM t').get().x, 1);
});

test('credentials: scoped publishing tokens are validated like the base field', async () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'cutclip-cred-'));
  writeFileSync(path.join(folder, '.keep'), '');
  const credentials = createCredentials({ dataDirectory: folder, protect: async (_mode, value) => value });
  await credentials.save({ 'youtubeRefreshToken:gta-1': 'x'.repeat(30) });
  assert.equal(await credentials.get('youtubeRefreshToken:gta-1'), 'x'.repeat(30));
  await assert.rejects(credentials.save({ 'youtubeRefreshToken:gta-1': 'short' }), /inválido/);
  await assert.rejects(credentials.get('twitchToken:gta-1'), /desconhecida/);
});
