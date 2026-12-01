'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createChannelMetrics, table } = require('../src/publish/youtube-metrics.cjs');

const NOW = Date.parse('2026-11-21T18:00:00Z');

function setup({ fail = [] } = {}) {
  const docs = new Map();
  const calls = [];
  const fetcher = async url => {
    const parsed = new URL(url);
    calls.push(parsed);
    const dims = parsed.searchParams.get('dimensions') ?? '';
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (parsed.pathname.endsWith('/channels')) return ok({ items: [{ id: 'UC1', snippet: { title: 'ClipCut' }, statistics: { subscriberCount: '12', viewCount: '2000', videoCount: '15' } }] });
    if (fail.includes(dims)) return { ok: false, status: 400, json: async () => ({ error: { message: 'The query is not supported.', errors: [{ reason: 'badRequest' }] } }) };
    if (dims === 'video') return ok({ columnHeaders: [{ name: 'video' }, { name: 'views' }, { name: 'engagedViews' }], rows: [['vid1', 1000, 400], ['other', 5, 5]] });
    if (dims === 'elapsedVideoTimeRatio') return ok({ columnHeaders: [{ name: 'elapsedVideoTimeRatio' }, { name: 'audienceWatchRatio' }], rows: [[0.01, 1.2], [1, 0.3]] });
    if (!dims) return ok({ columnHeaders: [{ name: 'views' }], rows: [[2000]] });
    return ok({ columnHeaders: [{ name: 'x' }], rows: [['a']] });
  };
  const folder = mkdtempSync(path.join(os.tmpdir(), 'metricas-'));
  const publications = () => [{ clip_id: -1, video_id: 'vid1', status: 'publicado', slot_at: NOW - 86400000, payload: { title: 'Corte', gap: 30, views1h: 200 } }];
  const metrics = createChannelMetrics({ token: async () => 't', read: name => (docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined),
    write: (name, body) => docs.set(name, body), publications, folder, fetcher, now: () => NOW, report: () => {} });
  return { metrics, calls, folder };
}

test('table vira linhas com nome de coluna', () => {
  assert.deepEqual(table({ columnHeaders: [{ name: 'day' }, { name: 'views' }], rows: [['2026-11-20', 3]] }), [{ day: '2026-11-20', views: 3 }]);
});

test('coleta canal, relatorios, junta com a publicacao e grava o arquivo dos agentes', async () => {
  const { metrics, calls, folder } = setup();
  const data = await metrics.tick();
  assert.equal(data.channel.subscribers, 12);
  assert.equal(data.totals.views, 2000);
  const video = data.videos.find(item => item.video === 'vid1');
  assert.equal(video.clipId, -1);
  assert.equal(video.gapMinutes, 30);
  assert.equal(video.engagedShare, 0.4);
  assert.equal(data.retention.vid1.points.length, 2);
  assert.ok(calls.every(url => !url.searchParams.get('ids') || url.searchParams.get('ids') === 'channel==MINE'));
  assert.ok(calls.some(url => url.searchParams.get('filters') === 'video==vid1'));
  assert.equal(JSON.parse(readFileSync(path.join(folder, 'youtube.json'), 'utf8')).channel.title, 'ClipCut');
});

test('um relatorio recusado vira erro e os outros chegam', async () => {
  const { metrics } = setup({ fail: ['ageGroup,gender'] });
  const data = await metrics.tick();
  assert.match(data.errors.demographics, /HTTP 400/);
  assert.equal(data.videos.length, 2);
});

test('API desligada no Cloud: para na primeira recusa 403', async () => {
  const docs = new Map();
  let analytics = 0;
  const fetcher = async url => {
    if (url.includes('/channels')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
    analytics++;
    return { ok: false, status: 403, json: async () => ({ error: { message: 'disabled', errors: [{ reason: 'accessNotConfigured' }] } }) };
  };
  const metrics = createChannelMetrics({ token: async () => 't', read: name => (docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined),
    write: (name, body) => docs.set(name, body), fetcher, now: () => NOW, report: () => {},
    publications: () => [{ clip_id: -1, video_id: 'v', status: 'publicado', slot_at: NOW - 3600000, payload: {} }] });
  const data = await metrics.tick();
  assert.equal(analytics, 1);
  assert.match(data.errors.analytics, /accessNotConfigured/);
});

test('nao coleta de novo antes de 6 horas, a nao ser forcado', async () => {
  const { metrics, calls } = setup();
  await metrics.tick();
  const count = calls.length;
  await metrics.tick();
  assert.equal(calls.length, count);
  await metrics.tick({ force: true });
  assert.ok(calls.length > count);
});
