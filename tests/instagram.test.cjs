'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createInstagramAuth, REDIRECT_URI } = require('../src/publish/instagram-auth.cjs');
const { createInstagramApi, caption } = require('../src/publish/instagram-api.cjs');
const { createInstagramPublisher } = require('../src/publish/instagram.cjs');

const DAY = 86400000;

function memoryCredentials(initial = {}) {
  const values = { ...initial };
  return { all: async () => ({ ...values }), save: async input => { Object.assign(values, input); },
    remove: async name => { delete values[name]; }, values };
}

test('login do Instagram: troca o código pelo token de 60 dias e guarda a conta', async () => {
  const credentials = memoryCredentials({ instagramAppId: '1234567890', instagramAppSecret: 'segredo-instagram' });
  const calls = [];
  const auth = createInstagramAuth({ credentials, now: () => 1_700_000_000_000, fetcher: async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).startsWith('https://api.instagram.com/oauth/access_token')) {
      return Response.json({ data: [{ access_token: 'curto-abcdefghijklmnopqrstuvwxyz', user_id: 17841400000, permissions: 'instagram_business_basic,instagram_business_content_publish' }] });
    }
    return Response.json({ access_token: 'longo-abcdefghijklmnopqrstuvwxyz', token_type: 'bearer', expires_in: 5184000 });
  } });
  const { url, state } = await auth.begin();
  const params = new URL(url).searchParams;
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://www.instagram.com/oauth/authorize');
  assert.equal(params.get('redirect_uri'), REDIRECT_URI);
  assert.equal(params.get('scope'), 'instagram_business_basic,instagram_business_content_publish');
  await auth.finish({ code: 'codigo#_', state });
  assert.equal(Object.fromEntries(calls[0].options.body).code, 'codigo');
  const long = new URL(calls[1].url);
  assert.equal(long.origin + long.pathname, 'https://graph.instagram.com/access_token');
  assert.equal(long.searchParams.get('grant_type'), 'ig_exchange_token');
  assert.equal(credentials.values.instagramToken, 'longo-abcdefghijklmnopqrstuvwxyz');
  assert.equal(credentials.values.instagramUserId, '17841400000');
  await assert.rejects(auth.finish({ code: 'x', state }), /expirou/);
});

test('login do Instagram: endereço colado e permissão de publicar obrigatória', async () => {
  const credentials = memoryCredentials({ instagramAppId: '1234567890', instagramAppSecret: 'segredo-instagram', instagramRedirectUri: 'https://exemplo.com/cb' });
  const auth = createInstagramAuth({ credentials, fetcher: async () => Response.json({ access_token: 'curto-abcdefghijklmnopqrstuvwxyz', user_id: 1, permissions: ['instagram_business_basic'] }) });
  const started = await auth.begin();
  assert.equal(started.manual, true);
  await assert.rejects(auth.finishPasted(`https://exemplo.com/cb?code=abc&state=${started.state}`), /permissão de publicar/);
  await assert.rejects(auth.finishPasted('não é endereço'), /Cole o endereço/);
});

test('token do Instagram: renova depois de 7 dias e pede reconexão aos 60', async () => {
  let time = 100 * DAY;
  const credentials = memoryCredentials({ instagramToken: 'antigo-abcdefghijklmnopqrstuvwxyz', instagramTokenAt: String(time) });
  const urls = [];
  const auth = createInstagramAuth({ credentials, now: () => time, fetcher: async url => { urls.push(String(url)); return Response.json({ access_token: 'novo-abcdefghijklmnopqrstuvwxyz', expires_in: 5184000 }); } });
  assert.equal(await auth.accessToken(), 'antigo-abcdefghijklmnopqrstuvwxyz');
  assert.equal(urls.length, 0);
  time += 8 * DAY;
  assert.equal(await auth.accessToken(), 'novo-abcdefghijklmnopqrstuvwxyz');
  assert.match(urls[0], /^https:\/\/graph\.instagram\.com\/refresh_access_token\?grant_type=ig_refresh_token/);
  time += 61 * DAY;
  await assert.rejects(auth.accessToken(), /60 dias/);
  assert.equal(credentials.values.instagramToken, undefined);
});

test('token colado em Credenciais: vale a partir de agora e não é apagado', async () => {
  const credentials = memoryCredentials({ instagramToken: 'colado-abcdefghijklmnopqrstuvwxyz', instagramUserId: '17841400000' });
  const auth = createInstagramAuth({ credentials, now: () => 500 * DAY, fetcher: async () => { throw new Error('sem rede'); } });
  assert.equal(await auth.accessToken(), 'colado-abcdefghijklmnopqrstuvwxyz');
  assert.equal(credentials.values.instagramTokenAt, String(500 * DAY));
  assert.equal(await auth.userId(), '17841400000');
});

test('API do Instagram: cria o Reel, envia o arquivo e publica', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-ig-'));
  try {
    const file = path.join(folder, 'curto.mp4');
    writeFileSync(file, Buffer.alloc(2048, 1));
    const calls = [];
    const api = createInstagramApi({ token: async () => 'tok', fetcher: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('/media?')) return Response.json({ id: 'c1', uri: 'https://rupload.facebook.com/ig-api-upload/v27.0/c1' });
      if (String(url).startsWith('https://rupload')) return Response.json({ success: true });
      if (String(url).includes('media_publish')) return Response.json({ id: 'm1' });
      return Response.json({ status_code: 'FINISHED' });
    } });
    assert.deepEqual(await api.upload({ userId: '99', file, text: 'oi' }), { containerId: 'c1' });
    const create = new URL(calls[0].url);
    assert.equal(create.pathname, '/v27.0/99/media');
    assert.equal(create.searchParams.get('media_type'), 'REELS');
    assert.equal(create.searchParams.get('upload_type'), 'resumable');
    assert.equal(calls[1].options.headers.Authorization, 'OAuth tok');
    assert.equal(calls[1].options.headers.file_size, '2048');
    assert.equal(calls[1].options.headers.offset, '0');
    assert.equal((await api.container('c1')).code, 'FINISHED');
    assert.deepEqual(await api.publish({ userId: '99', containerId: 'c1' }), { mediaId: 'm1' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('token do login unificado (EAA): usa graph.facebook.com e lê a conta pelo ID', async () => {
  const urls = [];
  const api = createInstagramApi({ token: async () => 'EAAtokenabcdefghijklmnop', userId: async () => '17841439180909115',
    fetcher: async url => { urls.push(new URL(String(url))); return Response.json({ id: '17841439180909115', username: 'cutclip_of' }); } });
  assert.equal((await api.account()).username, 'cutclip_of');
  assert.equal(urls[0].origin + urls[0].pathname, 'https://graph.facebook.com/v27.0/17841439180909115');
  const credentials = memoryCredentials({ instagramToken: 'EAAtokenabcdefghijklmnop', instagramTokenAt: '1' });
  const auth = createInstagramAuth({ credentials, now: () => 900 * DAY, fetcher: async () => { throw new Error('não deve renovar'); } });
  assert.equal(await auth.accessToken(), 'EAAtokenabcdefghijklmnop');
});

test('legenda do Instagram: tira #shorts, sem repetir tags e no máximo 2200 caracteres', () => {
  const text = caption({ title: 'Título', description: 'Texto', hashtags: ['#shorts', 'gameplay', '#gameplay', 'Reels'] });
  assert.equal(text, 'Título\n\nTexto\n\n#gameplay #Reels');
  assert.equal(caption({ title: 'x'.repeat(3000) }).length, 2200);
});

test('publicador do Instagram: regras D7, modo automático segue o YouTube e segura o vídeo', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-ig-'));
  try {
    const shortFile = id => path.join(folder, `${id}.mp4`);
    for (const id of [1, 2]) writeFileSync(shortFile(id), 'v');
    const docs = {};
    let time = Date.parse('2026-11-21T15:00:00Z');
    const uploads = [];
    const states = { c1: 'IN_PROGRESS' };
    const done = [];
    const publisher = createInstagramPublisher({
      auth: { connected: async () => true, userId: async () => '99' },
      api: { account: async () => ({ username: 'cortes' }), upload: async ({ file }) => { uploads.push(file); return { containerId: `c${uploads.length}` }; },
        container: async id => ({ code: states[id] }), publish: async () => ({ mediaId: 'm1' }), permalink: async () => 'https://instagram.com/reel/x' },
      read: name => docs[name] ? { data: JSON.parse(docs[name]) } : undefined, write: (name, data) => { docs[name] = data; },
      getClips: () => [{ id: 1, score: 80 }, { id: 2, score: 70 }], jobFor: () => ({ final: { youtube: { title: 'T' }, short: { duration: 40 } } }),
      shortFile, following: () => [2, 1], onDone: id => done.push(id), now: () => time });

    assert.equal(publisher.holds(2), false);
    await publisher.tick();
    assert.equal(uploads.length, 0);
    publisher.saveSettings({ auto: true });
    assert.equal(publisher.holds(2), true);
    await publisher.tick();
    assert.deepEqual(uploads, [shortFile(2)]);
    await assert.rejects(publisher.publish({ clipId: 2 }), /30 min/);
    time += 31 * 60000;
    await assert.rejects(publisher.publish({ clipId: 2 }), /não repete/);
    states.c1 = 'FINISHED';
    await publisher.refresh();
    const first = JSON.parse(docs['instagram-posts']).posts[0];
    assert.equal(first.status, 'publicado');
    assert.equal(first.link, 'https://instagram.com/reel/x');
    assert.deepEqual(done, [2]);
    assert.equal(publisher.holds(2), false);
    publisher.saveSettings({ daily: 1 });
    await assert.rejects(publisher.publish({ clipId: 1 }), /Limite de 1/);
    assert.throws(() => publisher.saveSettings({ daily: 11 }), /1 a 10/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('modo automático do Instagram não queima cortes enquanto a Meta bloqueia a conta', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-ig-'));
  try {
    const shortFile = id => path.join(folder, `${id}.mp4`);
    writeFileSync(shortFile(1), 'v');
    const docs = { 'instagram-settings': JSON.stringify({ auto: true, daily: 3 }) };
    let blocked = true;
    const uploads = [];
    const publisher = createInstagramPublisher({
      auth: { connected: async () => true, userId: async () => '99' },
      api: { account: async () => { if (blocked) throw new Error('O Instagram recusou a leitura da conta (API access blocked.).'); return { username: 'cortes' }; },
        upload: async ({ file }) => { uploads.push(file); return { containerId: 'c1' }; } },
      read: name => docs[name] ? { data: JSON.parse(docs[name]) } : undefined, write: (name, data) => { docs[name] = data; },
      getClips: () => [{ id: 1, score: 80 }], jobFor: () => ({ final: { youtube: { title: 'T' }, short: { duration: 40 } } }),
      shortFile, following: () => [1], now: () => Date.parse('2026-11-28T15:00:00Z') });
    await publisher.tick();
    assert.equal(uploads.length, 0);
    assert.equal(docs['instagram-posts'], undefined, 'nenhuma falha registrada');
    blocked = false;
    await publisher.tick();
    assert.deepEqual(uploads, [shortFile(1)]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
