'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createCredentials } = require('../src/credentials.cjs');
const { createApplication } = require('../src/server.cjs');

const origin = 'http://127.0.0.1:4173';
const host = new URL(origin).host;
const TOKEN = 'abcdefghij0123456789xyz';
// Reversible stand-in for DPAPI so the tests can inspect what reaches the disk.
const fakeProtect = async (operation, text) => operation === 'encrypt'
  ? 'enc:' + Buffer.from(text).toString('base64') : Buffer.from(text.slice(4), 'base64').toString();

function temporary(t) {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-credentials-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function request(app, route, { method = 'GET', body, headers = {} } = {}) {
  const incoming = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    method, url: route, headers: { host, 'content-type': 'application/json', ...headers },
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

function application(t, credentials, starts) {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-credentials-app-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const monitor = ({ feed }) => {
    let status = 'disconnected';
    return {
      start(auth) { starts.push(auth); status = 'connected'; },
      stop() { status = 'disconnected'; },
      snapshot() { return { status, ...feed }; },
    };
  };
  const app = createApplication({ database, origin, dataDirectory: folder, credentials,
    createMonitor: monitor, createKick: monitor, createYoutube: monitor,
    createCapture: () => ({ snapshot: () => ({ state: 'idle' }), setStream() {}, request() {}, stop: async () => {} }) });
  return (route, options) => request(app, route, options);
}

test('o cofre salva cifrado, mostra só o final e restaura ao reabrir', async t => {
  const folder = temporary(t);
  const store = createCredentials({ dataDirectory: folder, protect: fakeProtect });
  await store.save({ twitchToken: 'oauth:' + TOKEN, youtubeKey: '   ' });
  const summary = await store.summary();
  assert.deepEqual({ saved: summary.twitchToken.saved, hint: summary.twitchToken.hint }, { saved: true, hint: '••••9xyz' });
  assert.equal(summary.youtubeKey.saved, false);
  assert.ok(!readFileSync(path.join(folder, 'credenciais.dpapi'), 'utf8').includes(TOKEN));

  const reopened = createCredentials({ dataDirectory: folder, protect: fakeProtect });
  assert.equal(await reopened.get('twitchToken'), TOKEN);
  await assert.rejects(reopened.save({ twitchToken: 'curto' }), /token da Twitch/);
  await assert.rejects(reopened.save({ kickRelay: 'http://exemplo.com/webhook' }), /receptor/);
  await reopened.remove('twitchToken');
  assert.equal((await reopened.summary()).twitchToken.saved, false);
});

test('o cofre usa a protecao real do Windows', { skip: process.platform !== 'win32' }, async t => {
  const folder = temporary(t);
  await createCredentials({ dataDirectory: folder }).save({ twitchToken: TOKEN });
  assert.ok(!readFileSync(path.join(folder, 'credenciais.dpapi'), 'utf8').includes(TOKEN));
  assert.equal(await createCredentials({ dataDirectory: folder }).get('twitchToken'), TOKEN);
});

test('a API mostra as credenciais só para o painel local e conecta com o token salvo', async t => {
  const starts = [];
  const credentials = createCredentials({ dataDirectory: temporary(t), protect: fakeProtect });
  const call = application(t, credentials, starts);

  const saved = await call('/api/credentials', { method: 'PUT', body: { twitchToken: TOKEN }, headers: { origin } });
  assert.equal(saved.status, 200);
  const summary = await (await call('/api/credentials')).json();
  assert.equal(summary.saved.twitchToken.hint, '••••9xyz');
  assert.ok(!JSON.stringify(summary).includes(TOKEN));

  const reveal = options => call('/api/credentials/reveal', { method: 'POST', body: { name: 'twitchToken' }, ...options });
  assert.equal((await reveal()).status, 403);
  assert.equal((await reveal({ headers: { origin: 'https://outro.example' } })).status, 403);
  assert.deepEqual(await (await reveal({ headers: { origin } })).json(), { value: TOKEN });

  assert.equal((await call('/api/twitch', { method: 'POST', body: { token: '' } })).status, 202);
  assert.equal(starts.at(-1), TOKEN);

  const other = 'zyxwvutsrq9876543210abc';
  assert.equal((await call('/api/twitch', { method: 'POST', body: { token: other, remember: 'on' } })).status, 202);
  assert.equal(starts.at(-1), other);
  assert.equal(await credentials.get('twitchToken'), other);

  assert.equal((await call('/api/credentials/twitchToken', { method: 'DELETE', headers: { origin } })).status, 200);
  const missing = await call('/api/twitch', { method: 'POST', body: { token: '' } });
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /Credenciais/);
});

test('Nichos conecta canais pendentes com as credenciais salvas', async t => {
  const starts = [];
  const credentials = createCredentials({ dataDirectory: temporary(t), protect: fakeProtect });
  await credentials.save({ twitchToken: TOKEN });
  const call = application(t, credentials, starts);
  const profile = await (await call('/api/niches', { method: 'POST', body: { name: 'GTA VI' } })).json();
  await call(`/api/niches/${profile.id}/channels`, { method: 'POST', body: { platform: 'twitch', target: 'xarola_' } });
  const connected = await call(`/api/niches/${profile.id}/connection`, { method: 'POST', body: {} });
  assert.equal(connected.status, 202);
  assert.deepEqual(starts, [TOKEN]);
});

test('canais deixados conectados voltam sozinhos ao reabrir o servidor', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-restore-'));
  const credentials = createCredentials({ dataDirectory: temporary(t), protect: fakeProtect });
  await credentials.save({ twitchToken: TOKEN });
  const starts = [];
  const monitor = ({ feed }) => {
    let status = 'disconnected';
    return { start(auth) { starts.push(auth); status = 'connected'; }, stop() { status = 'disconnected'; },
      snapshot() { return { status, ...feed }; } };
  };
  const databases = [];
  const open = () => {
    const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
    databases.push(database);
    const app = createApplication({ database, origin, dataDirectory: folder, credentials, createMonitor: monitor,
      createCapture: () => ({ snapshot: () => ({ state: 'idle' }), setStream() {}, request() {}, stop: async () => {} }) });
    return Object.assign((route, options) => request(app, route, options), { app });
  };
  t.after(async () => {
    for (const database of databases) database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const first = open();
  const profile = await (await first('/api/niches', { method: 'POST', body: { name: 'GTA VI' } })).json();
  const channel = await (await first(`/api/niches/${profile.id}/channels`, { method: 'POST', body: { platform: 'twitch', target: 'alanzoka' } })).json();
  await first(`/api/niches/${profile.id}/channels`, { method: 'POST', body: { platform: 'twitch', target: 'xarola_' } });
  assert.equal((await first(`/api/niches/${profile.id}/connection/${channel.id}`, { method: 'POST', body: {} })).status, 202);
  assert.deepEqual(starts, [TOKEN]);

  const reopened = open();
  reopened.app.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(starts, [TOKEN, TOKEN], 'só o canal que estava conectado volta');
  const channels = (await (await reopened('/api/niches')).json()).profiles[0].channels;
  assert.deepEqual(channels.map(item => item.status), ['connected', 'disconnected']);
  await reopened.app.stop();
});

test('sem cofre, as rotas de credenciais nao existem', async t => {
  const call = application(t, undefined, []);
  assert.equal((await call('/api/credentials')).status, 404);
});
