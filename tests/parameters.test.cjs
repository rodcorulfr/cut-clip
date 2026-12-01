'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { setImmediate: settle } = require('node:timers/promises');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createApplication } = require('../src/server.cjs');
const { createKickMonitor, kickConfig } = require('../src/monitors/kick.cjs');

const origin = 'http://127.0.0.1:4173';
const host = new URL(origin).host;

function request(app, route, { method = 'GET', body } = {}) {
  const incoming = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    method, url: route, headers: { host, 'content-type': 'application/json' },
  });
  return new Promise((resolve, reject) => {
    const response = {
      setHeader() {},
      writeHead(status) { this.status = status; },
      end(text) { resolve(new Response(text, { status: this.status })); },
      destroy: reject,
    };
    app.handle(incoming, response);
  });
}

function application(t) {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-parameters-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const monitor = ({ feed }) => ({ start() {}, stop() {}, snapshot: () => ({ status: 'disconnected', ...feed }) });
  const app = createApplication({ database, origin, dataDirectory: folder,
    createMonitor: monitor, createKick: monitor, createYoutube: monitor,
    createCapture: () => ({ snapshot: () => ({ state: 'idle' }), setStream() {}, request() {}, stop: async () => {} }) });
  return (route, options) => request(app, route, options);
}

test('a nota mínima começa em 80, é salva e recusa valores inválidos', async t => {
  const call = application(t);
  assert.deepEqual(await (await call('/api/parameters')).json(), { minScore: 80 });
  const saved = await call('/api/parameters', { method: 'PUT', body: { minScore: 65 } });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { minScore: 65 });
  assert.deepEqual(await (await call('/api/parameters')).json(), { minScore: 65 });
  for (const minScore of [101, -1, 80.5, '80', null]) {
    assert.equal((await call('/api/parameters', { method: 'PUT', body: { minScore } })).status, 400, String(minScore));
  }
  assert.equal((await call('/api/parameters', { method: 'PUT', body: { desconhecido: 1 } })).status, 400);
  assert.deepEqual(await (await call('/api/parameters')).json(), { minScore: 65 }, 'valor inválido não altera o salvo');
});

// Runs a Kick monitor over two windows: 40 messages (score 56) and then 100 messages (score 100),
// both against a baseline of 10 messages.
async function peaksWith(t, minScore) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const now = Date.now();
  const streamId = 'kick:1';
  const feed = { clips: [], windows: Array.from({ length: 8 }, (_, index) =>
    ({ count: 10, streamId, start: now - 120000 + index * 10000, end: now - 110000 + index * 10000, peak: false })) };
  const first = Math.floor((now - 20000 - 4000) / 10000) * 10000;
  let calls = 0;
  const fetcher = async () => {
    calls++;
    const at = calls === 1 ? now - 20000 : now;
    return Response.json({ now: at, lastChat: at, stream: { id: streamId, channel: 'coringa', started_at: new Date(now - 3600000).toISOString() },
      counts: [[first, 40], [first + 10000, 100]] });
  };
  const peaks = [];
  const monitor = createKickMonitor({ feed, fetcher, threshold: () => 3, persist() {}, onStream() {}, nextId: (() => { let id = 0; return () => --id; })(),
    minScore: () => minScore, onPeak: clip => peaks.push(clip) });
  t.after(() => monitor.stop());
  monitor.start(kickConfig({ channel: 'coringa', relay: 'http://127.0.0.1:8080', key: 'a'.repeat(32) }));
  for (let step = 0; step < 5; step++) await settle();
  t.mock.timers.tick(2500);
  for (let step = 0; step < 5; step++) await settle();
  return { peaks, windows: feed.windows.filter(window => window.start >= first) };
}

test('um pico abaixo da nota mínima fica marcado, mas só gera clipe quem alcança a nota', async t => {
  const strict = await peaksWith(t, 80);
  assert.deepEqual(strict.windows.map(window => window.peak), [true, true], 'os dois picos continuam marcados');
  assert.deepEqual(strict.peaks.map(clip => clip.score), [100]);
});

test('com a nota mínima baixa, o primeiro pico já gera clipe', async t => {
  const loose = await peaksWith(t, 50);
  assert.equal(loose.peaks[0].score, 56);
});
