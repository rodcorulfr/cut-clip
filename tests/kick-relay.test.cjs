'use strict';

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { setImmediate: settle } = require('node:timers/promises');
const { test } = require('node:test');
const { createKickRelay } = require('../src/kick/kick-relay.cjs');
const { createKickMonitor, kickConfig } = require('../src/monitors/kick.cjs');

const accessKey = 'a'.repeat(32);
const config = kickConfig({ channel: 'coringa', relay: 'http://127.0.0.1:8080', key: accessKey });

function request(relay, url, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = Object.assign(Readable.from([]), { method: 'GET', url, headers });
    relay(request, {
      writeHead(status, headers) { Object.assign(this, { status, headers }); },
      end(body) { resolve(new Response(body, this)); },
      destroy: reject,
    });
  });
}

function receiver(fetcher) {
  return createKickRelay({ clientId: 'client', clientSecret: 'private', accessKey, fetcher });
}

async function monitorOnce(t, fetcher) {
  const monitor = createKickMonitor({ feed: { windows: [], clips: [] }, fetcher, onStream() {} });
  t.after(() => monitor.stop());
  monitor.start(config);
  await settle();
  return monitor.snapshot();
}

test('o receptor distingue chave local recusada e credenciais da Kick recusadas', async t => {
  const relay = receiver(async () => Response.json({ message: 'private' }, { status: 401 }));
  assert.equal((await request(relay, '/health')).status, 204);
  assert.equal((await request(relay, '/monitor?channel=coringa')).status, 401);
  const auth = { authorization: 'Bearer ' + accessKey };
  const failure = await request(relay, '/monitor?channel=coringa', auth);
  assert.equal(failure.status, 502);
  const details = await failure.json();
  assert.equal(details.code, 'oauth_refused');
  assert.equal(details.upstreamStatus, 401);
  assert.doesNotMatch(JSON.stringify(details), /private|Bearer/);
  const state = await monitorOnce(t, (url, options) =>
    request(relay, url.pathname + url.search, { authorization: options.headers.Authorization }));
  assert.equal(state.status, 'reconnecting');
  assert.match(state.error, /Client ID ou o Client Secret.*HTTP 401 da Kick/);
});

test('o monitor indica receptor inacessível com um 502 do túnel e aceita versões antigas do receptor', async t => {
  const proxy = await monitorOnce(t, async () => new Response('Bad Gateway', { status: 502 }));
  assert.equal(proxy.status, 'reconnecting');
  assert.match(proxy.error, /túnel.*porta 8080/);
  const legacy = await monitorOnce(t, async () => Response.json({ error: 'Falha antiga' }, { status: 502 }));
  assert.match(legacy.error, /receptor respondeu.*consultar a Kick/);
});

test('o receptor distingue canal ausente de falha ao inscrever o chat e aceita a inscrição válida', async () => {
  const auth = { authorization: 'Bearer ' + accessKey };
  const url = '/monitor?channel=coringa';
  let channelFound = false;
  let subscriptionAllowed = false;
  const relay = receiver(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/oauth/token') return Response.json({ access_token: 'token', expires_in: 3600 });
    if (path.endsWith('/channels')) return Response.json({ data: channelFound ? [{ broadcaster_user_id: 12 }] : [] });
    assert.ok(path.endsWith('/events/subscriptions'));
    if (options.method !== 'POST') return Response.json({ data: [] });
    return subscriptionAllowed
      ? Response.json({ data: [{ subscription_id: 'sub' }] })
      : Response.json({ message: 'Forbidden' }, { status: 403 });
  });
  assert.equal((await (await request(relay, url, auth)).json()).code, 'channel_not_found');
  channelFound = true;
  const failure = await request(relay, url, auth);
  assert.equal(failure.status, 502);
  assert.equal((await failure.json()).code, 'subscription_create');
  subscriptionAllowed = true;
  const success = await request(relay, url, auth);
  assert.equal(success.status, 200);
  assert.deepEqual((await success.json()).counts, []);
});
