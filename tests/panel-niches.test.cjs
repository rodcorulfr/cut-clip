'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const vm = require('node:vm');
const { createApplication } = require('../src/server.cjs');

const origin = 'http://127.0.0.1:4173';
const host = new URL(origin).host;
const panelCode = readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');

function request(app, route, { method = 'GET', body, headers = {} } = {}) {
  const incoming = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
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

function fixture(t, services = {}) {
  const dataDirectory = mkdtempSync(path.join(tmpdir(), 'cutclip-test-'));
  let database;
  function openServer() {
    database?.close();
    database = new DatabaseSync(path.join(dataDirectory, 'test.sqlite'));
    const server = createApplication({ database, origin, dataDirectory, ...services });
    return Object.assign((route, options) => request(server, route, options), {
      start: server.start, stop: server.stop,
    });
  }
  t.after(() => {
    database?.close();
    rmSync(dataDirectory, { recursive: true, force: true });
  });
  return openServer;
}

function panel(fetch, storage = new Map()) {
  const timers = new Map();
  const intervals = [];
  let retry;
  const view = {
    innerHTML: '', addEventListener() {},
    querySelector() { return { addEventListener(_, callback) { retry = callback; } }; },
  };
  const dialog = {
    innerHTML: '', open: false, setAttribute() {}, classList: { remove() {} },
    showModal() { this.open = true; }, querySelectorAll: () => [], addEventListener() {},
  };
  const closeButton = { disabled: false };
  let closed = false;
  const document = {
    querySelector: id => ({ '#view': view, '#dialog': dialog, '#local-app': closeButton })[id] ?? {},
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: () => ({ set textContent(value) { this.innerHTML = value; } }),
  };
  const context = vm.createContext({
    fetch, document, AbortSignal, location: { protocol: 'http:', hash: '' },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {}, close() { closed = true; } },
    CutClipDetector: { detectPeak: () => null },
    setTimeout(callback, delay) {
      const timer = Symbol();
      timers.set(timer, { callback, delay });
      return timer;
    },
    clearTimeout: timer => timers.delete(timer),
    setInterval: callback => intervals.push(callback),
  });
  const evaluate = code => vm.runInContext(code, context);
  evaluate(panelCode);
  return { evaluate, view, timers, intervals, closed: () => closed, retry: () => retry() };
}

const settle = () => new Promise(setImmediate);

test('Fechar Cut Clip envia um comando de encerramento e fecha a janela apos a confirmacao', async t => {
  const commands = [];
  const fetch = fixture(t, { onServerControl: action => commands.push(action) })();
  const app = panel((route, options) => fetch(route, { ...options, headers: { origin } }));
  await settle();
  const route = '/api/server-control';
  const send = (action, headers) => fetch(route, { method: 'POST', body: JSON.stringify({ action }), headers });
  assert.equal((await send('close')).status, 403);
  assert.equal((await send('close', { origin: 'https://outro.example' })).status, 403);
  assert.equal((await send('arbitrary', { origin })).status, 400);
  assert.deepEqual(commands, []);

  await app.evaluate("actions['close-cut-clip']()");
  await settle();
  assert.equal(app.closed(), true);
  assert.equal((await send('close', { origin })).status, 503);
  assert.deepEqual(commands, ['close']);
});

test('o servidor aceita reinicio pelo painel no Windows', { skip: process.platform !== 'win32' }, async t => {
  const commands = [];
  const fetch = fixture(t, { onServerControl: action => commands.push(action) })();
  const response = await fetch('/api/server-control', {
    method: 'POST', headers: { origin }, body: '{"action":"restart"}',
  });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { action: 'restart' });
  await settle();
  assert.deepEqual(commands, ['restart']);
});

test('paginas de login abrem no Chrome do usuario, so com hosts permitidos', async t => {
  const opened = [];
  const fetch = fixture(t, { openExternal: async url => { opened.push(url); } })();
  const send = (url, headers = { origin }) => fetch('/api/open-external', { method: 'POST', headers, body: JSON.stringify({ url }) });
  const google = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x';
  assert.equal((await send(google, {})).status, 403);
  assert.equal((await send('https://evil.example/login')).status, 400);
  assert.equal((await send('http://accounts.google.com/')).status, 400);
  assert.equal((await send('nao-e-url')).status, 400);
  assert.deepEqual(opened, []);
  assert.equal((await send(google)).status, 200);
  assert.equal((await send('https://www.tiktok.com/v2/auth/authorize/?a=1')).status, 200);
  assert.deepEqual(opened, [google, 'https://www.tiktok.com/v2/auth/authorize/?a=1']);
});

test('sem abridor externo a rota responde 501 e o painel cai no window.open', async t => {
  const fetch = fixture(t)();
  const response = await fetch('/api/open-external', { method: 'POST', headers: { origin }, body: '{"url":"https://accounts.google.com/"}' });
  assert.equal(response.status, 501);
});

test('o painel atual abre e o formulario cria GTA VI no banco temporario', async t => {
  const openServer = fixture(t);
  const fetch = openServer();
  const app = panel(fetch);
  await settle();
  assert.match(app.view.innerHTML, /Monitoramento/);
  assert.equal(app.intervals.length, 4);
  app.evaluate(`location.hash = '#niches'; render();
    formDialog = (_, __, submit) => submit([['name', '  GTA VI  ']]);`);
  assert.match(app.view.innerHTML, /Criar Marca/);
  assert.equal(await app.evaluate("actions['niche-create']()"), undefined);
  app.evaluate('render()');
  assert.match(app.evaluate('location.hash'), /^#niches\/[a-f0-9-]{36}$/);
  assert.match(app.view.innerHTML, /<h1>GTA VI<\/h1>/);
  assert.match(app.view.innerHTML, /Todas as Marcas/);
  app.evaluate("location.hash = '#niches'; render()");
  assert.match(app.view.innerHTML, /<h2>GTA VI<\/h2>/);
  assert.match(app.view.innerHTML, /Abrir Marca/);
  const duplicate = await fetch('/api/niches', { method: 'POST', body: '{"name":"gta vi"}' });
  assert.equal(duplicate.status, 400);
  const invalid = await fetch('/api/niches', { method: 'POST', body: '{"name":" "}' });
  assert.equal(invalid.status, 400);
  const profile = (await (await fetch('/api/niches')).json()).profiles[0];
  for (const [platform, target] of [['twitch', 'alanzoka'], ['kick', 'coringa'], ['youtube', '@canalteste']]) {
    const response = await fetch('/api/niches/' + profile.id + '/channels', {
      method: 'POST', body: JSON.stringify({ platform, target }),
    });
    assert.equal(response.status, 201);
  }
  const restarted = openServer();
  const { profiles } = await (await restarted('/api/niches')).json();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].name, 'GTA VI');
  assert.deepEqual(profiles[0].channels.map(channel => channel.platform), ['twitch', 'kick', 'youtube']);
});

test('o monitoramento reutiliza as sessoes e separa a atividade por canal do nicho', async t => {
  const starts = [];
  const updateCounts = new Map();
  const restartStream = new Map();
  function monitor(platform, count) {
    return ({ target, feed, streamKey, persist, nextId }) => {
      let status = 'disconnected';
      let stream;
      return {
        start() {
          starts.push(platform);
          status = 'connected';
          stream = { id: streamKey(platform + ':live'), channel: target.label };
          const start = Date.UTC(2026, 10, 19);
          const addWindow = value => {
            const time = start + feed.windows.length * 10000;
            feed.windows.push({ streamId: stream.id, start: time, end: time + 10000, count: value });
            persist(feed);
          };
          feed.clips.push({ id: nextId(), detectedAt: new Date(start).toISOString() });
          addWindow(count);
          updateCounts.set(platform, addWindow);
          restartStream.set(platform, () => { stream = { ...stream, id: streamKey(platform + ':next-live') }; });
        },
        stop() { status = 'disconnected'; stream = undefined; },
        snapshot() { return { status, stream, chat: 'receiving', ...feed }; },
      };
    };
  }
  const fetch = fixture(t, {
    createKick: monitor('kick', 42), createYoutube: monitor('youtube', 7),
    createCapture: () => ({ snapshot: () => ({ state: 'recording' }), stop: async () => {} }),
  })();
  const post = async (route, data) => {
    const response = await fetch(route, { method: 'POST', body: JSON.stringify(data) });
    assert.ok(response.ok);
    return response.json();
  };
  const profile = await post('/api/niches', { name: 'GTA VI' });
  const base = '/api/niches/' + profile.id;
  const kick = await post(base + '/channels', { platform: 'kick', target: 'coringa' });
  const youtube = await post(base + '/channels', { platform: 'youtube', target: '@canalteste' });
  const connection = base + '/connection';
  await post(connection, { kickRelay: 'https://example.test', kickKey: 'a'.repeat(32), youtubeKey: 'a'.repeat(20) });
  const storage = new Map();
  const app = panel(fetch, storage);
  await settle();
  assert.equal(app.evaluate('source'), kick.id);
  // Channel picker: one card per niche channel with its platform tag and niche name.
  assert.match(app.view.innerHTML, /tag-kick">Kick<\/span>[\s\S]*?<strong>coringa<\/strong><small>GTA VI · /);
  assert.match(app.view.innerHTML, /tag-youtube">YouTube<\/span>[\s\S]*?<strong>@canalteste<\/strong><small>GTA VI · /);
  assert.match(app.view.innerHTML, new RegExp(`aria-pressed="true" data-action="monitor-pick" data-id="${kick.id}"`));
  assert.match(app.view.innerHTML, /Chat da Kick recebendo mensagens/);
  assert.match(app.view.innerHTML, /Captura automática ativa/);
  assert.match(app.view.innerHTML, /Mensagens na última janela<\/p><strong>42/);
  assert.match(app.view.innerHTML, /Momentos detectados<\/p><strong>1/);
  assert.doesNotMatch(app.view.innerHTML, /Conectar Kick/);

  app.evaluate("location.hash = '#niches'; render()");
  assert.match(app.view.innerHTML, /2 ao vivo/);
  assert.match(app.view.innerHTML, /href="#niches\/[a-f0-9-]{36}"/);
  assert.match(app.view.innerHTML, /Canais ao vivo<\/span><strong>2<small> de 2/);
  assert.match(app.view.innerHTML, /msgs \/ 10 s/);
  app.evaluate(`location.hash = '#niches/${profile.id}'; render()`);
  assert.match(app.view.innerHTML, /<h1>GTA VI<\/h1>/);
  assert.match(app.view.innerHTML, /class="channel-card state-live"/);
  assert.match(app.view.innerHTML, /Mensagens por 10 s<\/span><strong>49/);
  assert.match(app.view.innerHTML, /data-action="niche-monitor"[^>]*>Monitorar</);
  app.evaluate(`actions['channel-filter']('error')`);
  assert.match(app.view.innerHTML, /aria-selected="true" data-action="channel-filter" data-id="all"/);
  app.evaluate(`actions['niche-monitor']('${youtube.id}'); location.hash = '#monitor'; render()`);
  assert.match(app.view.innerHTML, /<h2>@canalteste<\/h2>/);
  assert.match(app.view.innerHTML, /Mensagens na última janela<\/p><strong>7/);
  updateCounts.get('youtube')(12);
  await app.evaluate('refreshNiches()');
  assert.match(app.view.innerHTML, /Mensagens na última janela<\/p><strong>12/);
  assert.equal(app.evaluate('source'), youtube.id);

  const reopened = panel(fetch, storage);
  await settle();
  assert.equal(reopened.evaluate('source'), youtube.id);
  restartStream.get('youtube')();
  await reopened.evaluate('refreshNiches()');
  assert.match(reopened.view.innerHTML, /Última atividade registrada/);
  assert.match(reopened.view.innerHTML, /Mensagens na última janela registrada<\/p><strong>12/);
  assert.match(reopened.view.innerHTML, /Atividade do chat, com 2 intervalos/);
  updateCounts.get('youtube')(9);
  await reopened.evaluate('refreshNiches()');
  assert.match(reopened.view.innerHTML, /Mensagens na última janela<\/p><strong>9/);
  assert.match(reopened.view.innerHTML, /Atividade do chat, com 1 intervalos/);
  assert.doesNotMatch(reopened.view.innerHTML, /Última atividade registrada/);

  assert.equal((await fetch(connection + '/' + youtube.id, { method: 'DELETE' })).status, 200);
  await app.evaluate('refreshNiches()');
  assert.match(app.view.innerHTML, /Desconectado/);
  assert.equal(app.evaluate('source'), youtube.id);
  assert.deepEqual(starts, ['kick', 'youtube']);
});

test('o painel antigo abre via Twitch e explica a ausencia da API de nichos', async t => {
  const fetch = fixture(t)();
  const calls = [];
  const app = panel((route, options) => {
    calls.push([route, options.method]);
    if (['/api/monitoring', '/api/niches'].includes(route)) return Promise.resolve(new Response('Not found', { status: 404 }));
    return fetch(route, options);
  });
  await settle();
  assert.match(app.view.innerHTML, /Monitoramento/);
  assert.equal(app.evaluate('live.source'), 'twitch');
  await app.evaluate('actions.disconnect()');
  assert.ok(calls.some(([route, method]) => route === '/api/twitch' && method === 'DELETE'));
  app.evaluate(`location.hash = '#niches'; render();
    formDialog = (_, __, submit) => submit([['name', 'GTA VI']]);`);
  assert.match(app.view.innerHTML, /suporte a Marcas/);
  assert.doesNotMatch(app.view.innerHTML, /Criar Marca/);
  assert.match(await app.evaluate("actions['niche-create']()"), /suporte a Marcas/);
});

test('Nichos reutiliza o receptor automatico sem expor a chave e respeita a desconexao', async t => {
  const starts = [];
  const key = 'a'.repeat(32);
  const kickLocal = {
    snapshot: () => ({ state: 'ready', relayReady: true, webhook: 'https://kick.example.test/webhook/kick' }),
    start: async () => {},
    configure: async () => kickLocal.snapshot(),
    credentials: () => ({ relay: 'http://127.0.0.1:8080', key }),
  };
  const openServer = fixture(t, { localKick: kickLocal, createKick: ({ feed }) => {
    let status = 'disconnected';
    return {
      start(config) { starts.push(config); status = 'connected'; },
      stop() { status = 'disconnected'; },
      snapshot() { return { status, ...feed }; },
    };
  } });
  let fetch = openServer();
  async function send(route, method, data, expected) {
    const response = await fetch(route, { method, body: JSON.stringify(data) });
    assert.equal(response.status, expected);
    const result = await response.text();
    assert.ok(!result.includes(key));
    return JSON.parse(result);
  }
  const profile = await send('/api/niches', 'POST', { name: 'Kick' }, 201);
  const base = '/api/niches/' + profile.id;
  const channel = await send(base + '/channels', 'POST', { platform: 'kick', target: 'coringa' }, 201);
  const route = base + '/connection/' + channel.id;
  await send(route, 'POST', { useLocalKick: 'on' }, 202);
  assert.deepEqual(starts, [{ slug: 'coringa', relay: 'http://127.0.0.1:8080', key }]);
  const app = panel(fetch);
  await settle();
  app.evaluate(`location.hash = '#niches/${profile.id}'; render()`);
  // The webhook URL is shown only in Fontes de live, not inside the niche.
  assert.doesNotMatch(app.view.innerHTML, /https:\/\/kick.example.test\/webhook\/kick/);
  app.evaluate(`location.hash = '#credentials'; render()`);
  assert.match(app.view.innerHTML, /https:\/\/kick.example.test\/webhook\/kick/);
  fetch = openServer();
  fetch.start();
  await settle();
  assert.equal(starts.length, 2);
  await send(route, 'DELETE', undefined, 200);
  await fetch.stop();
  fetch = openServer();
  await send('/api/kick-local', 'PUT', { clientId: 'id', clientSecret: 'secret' }, 200);
  assert.equal(starts.length, 2);
});

for (const automatic of [true, false]) {
  test('o painel volta a abrir com tentativa ' + (automatic ? 'automatica' : 'manual'), async t => {
    const fetch = fixture(t)();
    let offline = true;
    const app = panel(async (route, options) => {
      if (offline) throw new Error('Offline');
      return fetch(route, options);
    });
    await settle();
    assert.match(app.view.innerHTML, /Tentar novamente/);
    assert.equal(app.intervals.length, 0);
    assert.equal(app.timers.size, 1);
    const [{ callback, delay }] = app.timers.values();
    assert.equal(delay, 5000);
    offline = false;
    if (automatic) await callback();
    else await app.retry();
    assert.match(app.view.innerHTML, /Monitoramento/);
    assert.equal(app.intervals.length, 4);
    assert.equal(app.timers.size, 0);
  });
}
