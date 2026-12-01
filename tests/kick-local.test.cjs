'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createLocalKick } = require('../src/kick/kick-local.cjs');

test('a Kick local protege as credenciais e restaura a mesma chave ao reabrir',
  { skip: process.platform !== 'win32' }, async t => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'cutclip-kick-test-'));
    const listeners = [];
    const tunnels = [];
    function makeController() {
      return createLocalKick({
        dataDirectory,
        openRelay: () => Object.assign(new EventEmitter(), {
          listen(port, host, ready) { listeners.push({ port, host }); ready(); },
          close(done) { done(); },
        }),
        openTunnel: token => {
          const child = Object.assign(new EventEmitter(), {
            connected: true, disconnect() { this.connected = false; },
          });
          tunnels.push({ token, child });
          return child;
        },
        // Never touch the real Kick page from tests.
        syncWebhook: async () => ({ ok: true }),
      });
    }
    const first = makeController();
    const reopened = makeController();
    t.after(async () => {
      await Promise.all([first.stop(), reopened.stop()]);
      await rm(dataDirectory, { recursive: true, force: true });
    });
    await first.start();
    assert.equal(first.snapshot().state, 'unconfigured');
    const clientSecret = 'segredo-teste-do-cliente';
    const tunnelToken = 'token-teste-do-tunel';
    await assert.rejects(first.configure({ clientId: 'client', clientSecret, tunnelToken }), /endereço HTTPS/);
    const status = await first.configure({ clientId: 'client', clientSecret });
    assert.equal(status.state, 'starting_tunnel');
    assert.deepEqual(listeners[0], { host: '127.0.0.1', port: 8080 });
    tunnels[0].child.emit('message', 'https://local-test.trycloudflare.com');
    assert.equal(first.snapshot().webhook, 'https://local-test.trycloudflare.com/webhook/kick');
    const { key } = first.credentials();
    assert.match(key, /^[a-f0-9]{64}$/);
    const protectedFile = path.join(dataDirectory, 'kick-local.dpapi');
    assert.ok(!(await readFile(protectedFile, 'utf8')).includes(clientSecret));
    assert.ok(!(await readFile(protectedFile, 'utf8')).includes(key));
    await first.stop();
    assert.equal(tunnels[0].child.connected, false);
    await reopened.start();
    assert.equal(reopened.credentials().key, key);
    await reopened.configure({ clientId: 'client', clientSecret, tunnelToken, publicOrigin: 'https://kick.example.test' });
    assert.equal(tunnels.at(-1).token, tunnelToken);
    tunnels.at(-1).child.emit('message', 'ready');
    assert.equal(reopened.snapshot().webhook, 'https://kick.example.test/webhook/kick');
    assert.ok(!(await readFile(protectedFile, 'utf8')).includes(tunnelToken));
  });

test('o túnel temporário atualiza sozinho a Webhook URL na Kick e o túnel fixo não',
  { skip: process.platform !== 'win32' }, async t => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'cutclip-kick-sync-'));
    const tunnels = [];
    const synced = [];
    let answer = { ok: false, reason: 'login', error: 'Entre na Kick no Chrome do Cut Clip.' };
    const controller = createLocalKick({
      dataDirectory,
      openRelay: () => Object.assign(new EventEmitter(), { listen(port, host, ready) { ready(); }, close(done) { done(); } }),
      openTunnel: () => {
        const child = Object.assign(new EventEmitter(), { connected: true, disconnect() { this.connected = false; } });
        tunnels.push(child);
        return child;
      },
      syncWebhook: async url => { synced.push(url); return answer; },
    });
    t.after(async () => { await controller.stop(); await rm(dataDirectory, { recursive: true, force: true }); });
    await controller.configure({ clientId: 'client', clientSecret: 'segredo-teste' });
    tunnels.at(-1).emit('message', 'https://primeiro-teste.trycloudflare.com');
    assert.equal(controller.snapshot().webhookSync.state, 'updating');
    await controller.syncWebhook();
    assert.deepEqual(synced, ['https://primeiro-teste.trycloudflare.com/webhook/kick']);
    assert.equal(controller.snapshot().webhookSync.state, 'error');
    assert.equal(controller.snapshot().webhookSync.reason, 'login');
    answer = { ok: true };
    assert.equal((await controller.syncWebhook()).state, 'ok');
    assert.equal(synced.length, 2);
    // A fixed tunnel keeps its address, so nothing is updated on Kick.
    await controller.configure({ clientId: 'client', clientSecret: 'segredo-teste', tunnelToken: 'token', publicOrigin: 'https://kick.example.test' });
    tunnels.at(-1).emit('message', 'ready');
    await controller.syncWebhook();
    assert.equal(synced.length, 2);
    assert.equal(controller.snapshot().webhookSync, undefined);
  });
