'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createTiktokAuth, REDIRECT_URI } = require('../src/publish/tiktok-auth.cjs');
const { createTiktokApi, chunkPlan, caption } = require('../src/publish/tiktok-api.cjs');
const { createTiktokPublisher } = require('../src/publish/tiktok.cjs');

const MB = 1024 * 1024;

function memoryCredentials(initial = {}) {
  const values = { ...initial };
  return { all: async () => ({ ...values }), save: async input => { Object.assign(values, input); },
    remove: async name => { delete values[name]; }, values };
}

test('login do TikTok: PKCE em hex, redirect fixo e refresh token sempre renovado', async () => {
  const credentials = memoryCredentials({ tiktokClientKey: 'awabcdef1234567', tiktokClientSecret: 'segredo-tiktok-1' });
  const calls = [];
  let n = 0;
  const auth = createTiktokAuth({ credentials, fetcher: async (url, options) => {
    calls.push({ url, body: Object.fromEntries(options.body) });
    n += 1;
    return Response.json({ access_token: `acesso-${n}`, refresh_token: `refresh-token-numero-${n}-abcdef`, expires_in: 86400,
      open_id: 'o1', scope: 'user.info.basic,video.publish' });
  } });
  const { url, state } = await auth.begin();
  const params = new URL(url).searchParams;
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(params.get('redirect_uri'), REDIRECT_URI);
  assert.equal(params.get('scope'), 'user.info.basic,video.publish');
  await auth.finish({ code: 'codigo', state });
  const exchange = calls.at(-1);
  assert.equal(exchange.url, 'https://open.tiktokapis.com/v2/oauth/token/');
  assert.equal(exchange.body.grant_type, 'authorization_code');
  assert.equal(createHash('sha256').update(exchange.body.code_verifier).digest('hex'), params.get('code_challenge'));
  assert.equal(credentials.values.tiktokRefreshToken, 'refresh-token-numero-1-abcdef');
  assert.equal(await auth.accessToken(), 'acesso-1');
  await assert.rejects(auth.finish({ code: 'x', state }), /expirou/, 'state usado uma vez só');

  const fresh = createTiktokAuth({ credentials, fetcher: async (url, options) => {
    calls.push({ url, body: Object.fromEntries(options.body) });
    return Response.json({ access_token: 'novo', refresh_token: 'refresh-token-rotacionado-xyz', expires_in: 86400 });
  } });
  assert.equal(await fresh.accessToken(), 'novo');
  assert.equal(calls.at(-1).body.grant_type, 'refresh_token');
  assert.equal(credentials.values.tiktokRefreshToken, 'refresh-token-rotacionado-xyz');
  await fresh.disconnect();
  assert.equal(credentials.values.tiktokRefreshToken, undefined);
});

test('login recusado sem a permissão de publicar', async () => {
  const credentials = memoryCredentials({ tiktokClientKey: 'awabcdef1234567', tiktokClientSecret: 'segredo-tiktok-1' });
  const auth = createTiktokAuth({ credentials, fetcher: async () => Response.json({ access_token: 'a', refresh_token: 'refresh-token-abcdefghijk', scope: 'user.info.basic' }) });
  const { state } = await auth.begin();
  await assert.rejects(auth.finish({ code: 'c', state }), /permissão de publicar/);
  assert.equal(credentials.values.tiktokRefreshToken, undefined);
});

test('divisão em partes segue as regras do TikTok', () => {
  assert.deepEqual(chunkPlan(3 * MB), { chunkSize: 3 * MB, count: 1 });
  assert.deepEqual(chunkPlan(40 * MB), { chunkSize: 40 * MB, count: 1 });
  assert.deepEqual(chunkPlan(105 * MB), { chunkSize: 10 * MB, count: 10 }, 'resto vai junto da última parte');
  assert.equal(caption({ title: 'Gancho forte', hashtags: ['#Shorts', 'casimiro', '#futebol'] }), 'Gancho forte #casimiro #futebol');
});

test('envio direto: init com tamanho certo, PUT com Content-Range e status', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-tiktok-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'curto.mp4');
  writeFileSync(file, Buffer.alloc(2048, 1));
  const calls = [];
  const api = createTiktokApi({ token: async () => 'tok', fetcher: async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/video/init/')) return Response.json({ data: { publish_id: 'p1', upload_url: 'https://upload.example/x?id=1' }, error: { code: 'ok' } });
    if (url.startsWith('https://upload.example')) return new Response(null, { status: 201 });
    return Response.json({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] }, error: { code: 'ok' } });
  } });
  const info = { privacy: ['SELF_ONLY'], commentDisabled: false, duetDisabled: true, stitchDisabled: true };
  await assert.rejects(api.upload({ file, title: 't', privacy: 'PUBLIC_TO_EVERYONE', info }), /não está disponível/);
  const { publishId } = await api.upload({ file, title: 'Título', privacy: 'SELF_ONLY', info });
  assert.equal(publishId, 'p1');
  const init = JSON.parse(calls[0].options.body);
  assert.deepEqual(init.source_info, { source: 'FILE_UPLOAD', video_size: 2048, chunk_size: 2048, total_chunk_count: 1 });
  assert.equal(init.post_info.privacy_level, 'SELF_ONLY');
  assert.equal(calls[1].options.headers['Content-Range'], 'bytes 0-2047/2048');
  assert.equal((await api.status('p1')).status, 'PUBLISH_COMPLETE');
});

test('regras de envio: nunca repete, 30 min entre envios e falha não é reenviada', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-tiktok-pub-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const id of [1, 2, 3]) writeFileSync(path.join(folder, `${id}.mp4`), 'v');
  const docs = new Map();
  let clock = Date.parse('2026-11-21T15:00:00Z');
  let fail = false;
  const uploads = [];
  const publisher = createTiktokPublisher({ auth: { connected: async () => true },
    api: { creator: async () => ({ privacy: ['SELF_ONLY'], maxDuration: 600 }), status: async () => ({ status: 'PUBLISH_COMPLETE', postIds: [] }),
      upload: async input => { uploads.push(input); if (fail) throw new Error('recusado'); return { publishId: `p${uploads.length}` }; } },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data),
    getClips: () => [1, 2, 3].map(id => ({ id, status: 'approved', score: 80 })),
    jobFor: () => ({ early: { short: { duration: 70 }, youtube: { title: 'Gancho', hashtags: ['#Shorts'] } } }),
    shortFile: id => path.join(folder, `${id}.mp4`), now: () => clock });
  await publisher.publish({ clipId: 1 });
  assert.equal(uploads[0].privacy, 'SELF_ONLY');
  assert.equal(uploads[0].title, 'Gancho');
  await assert.rejects(publisher.publish({ clipId: 1 }), /não repete/);
  await assert.rejects(publisher.publish({ clipId: 2 }), /30 min/);
  clock += 31 * 60000;
  fail = true;
  await assert.rejects(publisher.publish({ clipId: 2 }), /recusado/);
  clock += 31 * 60000;
  await assert.rejects(publisher.publish({ clipId: 2 }), /não repete/, 'falha não é reenviada sozinha');
  assert.deepEqual(publisher.candidates().map(clip => clip.id), [3]);
  await publisher.refresh();
  const status = await publisher.status();
  assert.deepEqual(status.posts.map(post => [post.clipId, post.status]), [[2, 'falhou'], [1, 'publicado']]);
});
