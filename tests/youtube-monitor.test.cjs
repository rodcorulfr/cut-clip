'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createYoutubeMonitor } = require('../src/monitors/youtube.cjs');
const { createYoutubeQuota, quotaDay } = require('../src/monitors/youtube-quota.cjs');

function memoryStore() {
  const rows = new Map();
  return { read: key => rows.has(key) ? { data: JSON.parse(rows.get(key)) } : undefined,
    write: (key, value) => rows.set(key, value), rows };
}

const CHANNEL = 'UC' + 'a'.repeat(22);
const now = () => new Date(Date.now() - 60000).toISOString();

function rss(ids) {
  return '<feed>' + ids.map(id => `<entry><yt:videoId>${id}</yt:videoId></entry>`).join('') + '</feed>';
}

function video(id, live) {
  return { id, snippet: { title: 'T ' + id, channelTitle: 'Canal' },
    liveStreamingDetails: live ? { actualStartTime: now(), activeLiveChatId: 'chat-' + id, concurrentViewers: String(live) } : {} };
}

function fakeFetch({ feed, uploads = [], videos }) {
  const calls = [];
  const fetcher = async request => {
    const url = new URL(request);
    calls.push(url);
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => body });
    if (url.hostname === 'www.youtube.com') return feed === null ? reply('', 500) : reply(rss(feed));
    const resource = url.pathname.split('/v3/')[1];
    if (resource === 'channels') return reply({ items: [{ id: CHANNEL }] });
    if (resource === 'playlistItems') return reply({ items: uploads.map(id => ({ contentDetails: { videoId: id } })) });
    if (resource === 'videos') {
      const ids = url.searchParams.get('id').split(',');
      return reply({ items: videos.filter(item => ids.includes(item.id)) });
    }
    if (resource === 'liveChat/messages') return reply({ items: [], pollingIntervalMillis: 60000 });
    return reply({ error: { errors: [{ reason: 'unexpected' }] } }, 400);
  };
  return { calls, fetcher };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function monitorFor(target, fake, extra = {}) {
  const streams = [];
  const monitor = createYoutubeMonitor({ target, feed: { windows: [], clips: [] }, persist() {}, threshold: () => 2,
    nextId: () => 1, onStream: stream => streams.push(stream), onPeak() {}, streamKey: id => id, fetcher: fake.fetcher, ...extra });
  return { monitor, streams };
}

async function discover(target, fake) {
  const { monitor, streams } = monitorFor(target, fake);
  monitor.start({ key: 'k'.repeat(20) });
  for (let i = 0; i < 50 && !streams.some(Boolean); i++) await wait(10);
  monitor.stop();
  return streams.find(Boolean);
}

test('com login de publicacao renova o token uma vez no 401 e repete a chamada', async () => {
  const fake = fakeFetch({ feed: ['HHHHHHHHHHH'], videos: [video('HHHHHHHHHHH', 3)] });
  const seen = [];
  const fetcher = async (request, options) => {
    if (new URL(request).hostname === 'www.googleapis.com') {
      seen.push(options.headers.Authorization);
      if (options.headers.Authorization === 'Bearer velho') {
        return { ok: false, status: 401, json: async () => ({ error: { errors: [{ reason: 'authError' }] } }) };
      }
    }
    return fake.fetcher(request, options);
  };
  const tokens = [];
  const getToken = async force => { tokens.push(!!force); return force || tokens.length > 1 ? 'novo' : 'velho'; };
  const { monitor, streams } = monitorFor({ type: 'id', value: CHANNEL, label: CHANNEL }, { fetcher });
  monitor.start({ getToken });
  for (let i = 0; i < 50 && !streams.some(Boolean); i++) await wait(10);
  monitor.stop();
  assert.equal(streams.find(Boolean)?.id, 'youtube:HHHHHHHHHHH');
  assert.deepEqual(seen.slice(0, 2), ['Bearer velho', 'Bearer novo']);
  assert.equal(tokens[1], true);
  assert.equal(monitor.snapshot().error, '');
});

test('login de publicacao revogado para o monitor com mensagem clara', async () => {
  const fake = fakeFetch({ feed: ['IIIIIIIIIII'], videos: [] });
  const getToken = async () => { throw Object.assign(new Error('O acesso ao YouTube expirou ou foi revogado. Conecte o canal de novo em Contas.'), { code: 'invalid_grant' }); };
  const { monitor } = monitorFor({ type: 'id', value: CHANNEL, label: CHANNEL }, fake);
  monitor.start({ getToken });
  for (let i = 0; i < 50 && monitor.snapshot().status !== 'error'; i++) await wait(10);
  assert.equal(monitor.snapshot().status, 'error');
  assert.match(monitor.snapshot().error, /Contas/);
  monitor.stop();
});

test('nichos usam o login de publicacao quando nao ha chave nem token colado', () => {
  const { createNiches } = require('../src/niches.cjs');
  const store = memoryStore();
  const started = [];
  const monitor = () => ({ start: auth => started.push(auth), stop() {}, snapshot: () => ({ status: 'connecting' }) });
  const youtubeToken = async () => 'token';
  const niches = createNiches({ ...store, captureFactory: () => ({ setStream() {}, stop() {}, snapshot: () => ({}) }),
    monitors: { youtube: monitor }, threshold: () => 2, minScore: () => 0, nextId: () => 1, onPeak() {}, youtubeToken });
  const profile = niches.createProfile({ name: 'Teste' });
  const channel = niches.addChannel(profile.id, { platform: 'youtube', target: '@canalteste' });
  assert.throws(() => niches.connect(profile.id, channel.id, {}), /chave da API/);
  niches.connect(profile.id, undefined, { youtubeLogin: true });
  assert.equal(started[0].getToken, youtubeToken);
  niches.connect(profile.id, channel.id, { youtubeLogin: true, youtubeKey: 'k'.repeat(20) });
  assert.equal(started[1].key, 'k'.repeat(20));
});

test('o dia da cota vira a meia-noite do Pacifico', () => {
  // 07:59 UTC on 21/11 is still 20/11 in Los Angeles (UTC-8); 08:00 UTC is 21/11.
  assert.equal(quotaDay(Date.UTC(2026, 10, 21, 7, 59)), '2026-11-20');
  assert.equal(quotaDay(Date.UTC(2026, 10, 21, 8, 0)), '2026-11-21');
});

test('contador soma, persiste, zera no dia novo e respeita a reserva', () => {
  const store = memoryStore();
  let clock = Date.UTC(2026, 10, 21, 12);
  const quota = createYoutubeQuota({ ...store, limit: 1000, now: () => clock });
  quota.spend(5);
  quota.spend(1);
  assert.equal(quota.snapshot().used, 6);
  assert.equal(createYoutubeQuota({ ...store, limit: 1000, now: () => clock }).snapshot().used, 6);
  quota.spend(490);
  assert.equal(quota.allows(5, 500), false);
  assert.equal(quota.allows(1), true);
  clock += 86400000;
  assert.equal(quota.snapshot().used, 0);
  assert.equal(quota.allows(5, 500), true);
});

test('monitor contabiliza 1 unidade por consulta e 5 por leitura do chat', async () => {
  const store = memoryStore();
  const quota = createYoutubeQuota({ ...store });
  const fake = fakeFetch({ feed: ['FFFFFFFFFFF'], videos: [video('FFFFFFFFFFF', 3)] });
  const { monitor } = monitorFor({ type: 'id', value: CHANNEL, label: CHANNEL }, fake, { quota });
  monitor.start({ key: 'k'.repeat(20) });
  for (let i = 0; i < 50 && !fake.calls.some(url => url.pathname.endsWith('/messages')); i++) await wait(10);
  await wait(20);
  monitor.stop();
  // videos.list (discovery) + videos.list (check) + liveChat/messages; RSS is free.
  assert.equal(quota.snapshot().used, 1 + 1 + 5);
});

test('sem cota de reserva o chat pausa e a descoberta continua', async () => {
  const quota = createYoutubeQuota({ ...memoryStore(), limit: 400 });
  const fake = fakeFetch({ feed: ['GGGGGGGGGGG'], videos: [video('GGGGGGGGGGG', 3)] });
  const { monitor, streams } = monitorFor({ type: 'id', value: CHANNEL, label: CHANNEL }, fake, { quota });
  monitor.start({ key: 'k'.repeat(20) });
  for (let i = 0; i < 50 && !streams.some(Boolean); i++) await wait(10);
  await wait(30);
  assert.equal(monitor.snapshot().chat, 'quota');
  monitor.stop();
  assert.ok(!fake.calls.some(url => url.pathname.endsWith('/messages')));
});

test('descobre a live pelo RSS sem usar search.list', async () => {
  const fake = fakeFetch({ feed: ['AAAAAAAAAAA', 'BBBBBBBBBBB'], videos: [video('AAAAAAAAAAA'), video('BBBBBBBBBBB', 50)] });
  const stream = await discover({ type: 'handle', value: '@canal', label: '@canal' }, fake);
  assert.equal(stream.id, 'youtube:BBBBBBBBBBB');
  assert.ok(!fake.calls.some(url => url.pathname.endsWith('/search')));
  assert.ok(fake.calls.some(url => url.searchParams.get('channel_id') === CHANNEL));
});

test('usa a playlist de uploads quando o RSS falha', async () => {
  const fake = fakeFetch({ feed: null, uploads: ['CCCCCCCCCCC'], videos: [video('CCCCCCCCCCC', 10)] });
  const stream = await discover({ type: 'id', value: CHANNEL, label: CHANNEL }, fake);
  assert.equal(stream.id, 'youtube:CCCCCCCCCCC');
  const playlist = fake.calls.find(url => url.pathname.endsWith('/playlistItems'));
  assert.equal(playlist.searchParams.get('playlistId'), 'UU' + CHANNEL.slice(2));
});

test('com duas lives ativas escolhe a de mais espectadores', async () => {
  const fake = fakeFetch({ feed: ['DDDDDDDDDDD', 'EEEEEEEEEEE'], videos: [video('DDDDDDDDDDD', 5), video('EEEEEEEEEEE', 900)] });
  const stream = await discover({ type: 'id', value: CHANNEL, label: CHANNEL }, fake);
  assert.equal(stream.id, 'youtube:EEEEEEEEEEE');
});
