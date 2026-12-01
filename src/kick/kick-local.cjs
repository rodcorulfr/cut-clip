'use strict';

const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { fork, spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { createKickRelay } = require('./kick-relay.cjs');
const { RUNTIME, SCRIPTS } = require('../paths.cjs');
const { protect: protectWindows } = require('../protect.cjs');

const address = 'http://127.0.0.1:8080';
const protect = (operation, input) =>
  protectWindows(operation, input, 'O Windows não conseguiu acessar as credenciais da Kick deste usuário.');

function cloudflaredPath() {
  const candidates = [
    path.join(RUNTIME, 'cloudflared.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'cloudflared', 'cloudflared.exe'),
  ];
  return candidates.find(candidate => candidate && existsSync(candidate)) ?? 'cloudflared.exe';
}

// Kick has no API for the app's Webhook URL, so a temporary tunnel address is saved on
// kick.com/settings/developer by scripts/Atualizar_Webhook_Kick.ps1 (Chrome + Windows UI Automation).
function updateKickWebhook(url) {
  // The test runner must never change the real Kick app.
  if (process.env.NODE_TEST_CONTEXT) return Promise.resolve({ ok: false, error: 'Desativado nos testes.' });
  return new Promise(resolve => {
    const script = path.join(SCRIPTS, 'Atualizar_Webhook_Kick.ps1');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Url', url],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { output = (output + chunk).slice(-4096); });
    const timer = setTimeout(() => child.kill(), 180000);
    child.once('error', () => { clearTimeout(timer); resolve({ ok: false, error: 'Não foi possível abrir o PowerShell.' }); });
    child.once('exit', () => {
      clearTimeout(timer);
      const line = output.trim().split(/\r?\n/).reverse().find(text => text.startsWith('{'));
      try { resolve(JSON.parse(line)); } catch { resolve({ ok: false, error: 'A atualização da Kick não respondeu a tempo.' }); }
    });
  });
}

function createLocalKick({ dataDirectory, protectConfig = protect, openRelay = handler => http.createServer(handler),
  openTunnel = (token) => fork(__filename, [], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { ...process.env, TUNNEL_TOKEN: token } }), syncWebhook = updateKickWebhook } = {}) {
  const file = path.join(dataDirectory, 'kick-local.dpapi');
  let config;
  let relay;
  let tunnel;
  let retry;
  let tunnelDeadline;
  let running;
  let configuring;
  let status = { state: 'unconfigured' };
  // State of the automatic Webhook URL update on Kick (temporary tunnel only).
  let webhookSync;
  let syncing;

  function syncKickWebhook() {
    const webhook = status.webhook;
    if (!webhook || !/\.trycloudflare\.com\//.test(webhook)) return Promise.resolve(webhookSync);
    if (syncing?.webhook === webhook) return syncing.promise;
    webhookSync = { state: 'updating', webhook };
    const promise = Promise.resolve().then(() => syncWebhook(webhook)).catch(() => ({ ok: false })).then(result => {
      // A newer tunnel address replaced this one while Kick was being updated.
      if (status.webhook !== webhook) return webhookSync;
      webhookSync = result?.ok ? { state: 'ok', webhook, at: Date.now() }
        : { state: 'error', webhook, reason: result?.reason, error: result?.error ?? 'Não foi possível atualizar a Webhook URL na Kick.' };
      return webhookSync;
    }).finally(() => { if (syncing?.promise === promise) syncing = undefined; });
    syncing = { webhook, promise };
    return promise;
  }

  function startTunnel() {
    const child = openTunnel(config.tunnelToken);
    tunnel = child;
    status = { state: 'starting_tunnel', relayReady: true };
    tunnelDeadline = setTimeout(() => { if (child.connected) child.disconnect(); }, 45000);
    tunnelDeadline.unref();
    child.on('message', message => {
      if (tunnel !== child) return;
      if (message === 'downloading') {
        // The first run downloads cloudflared; give it its own deadline.
        clearTimeout(tunnelDeadline);
        status = { state: 'downloading_tunnel', relayReady: true };
      } else if (message === 'downloaded') {
        status = { state: 'starting_tunnel', relayReady: true };
        tunnelDeadline = setTimeout(() => { if (child.connected) child.disconnect(); }, 45000);
        tunnelDeadline.unref();
      } else if (message === 'ready' && config.publicOrigin) {
        clearTimeout(tunnelDeadline);
        status = { state: 'ready', relayReady: true, webhook: config.publicOrigin + '/webhook/kick' };
      } else if (typeof message === 'string' && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(message)) {
        clearTimeout(tunnelDeadline);
        status = { state: 'ready', relayReady: true, webhook: message + '/webhook/kick' };
        void syncKickWebhook();
      }
    });
    const failed = (missing = false) => {
      if (tunnel !== child) return;
      clearTimeout(tunnelDeadline);
      tunnel = undefined;
      status = { state: 'error', relayReady: true, error: missing
        ? 'Não foi possível baixar o cloudflared. Confira a internet; o Cut Clip tenta de novo sozinho.'
        : 'O túnel da Kick foi interrompido. Tentando novamente.' };
      retry = setTimeout(startTunnel, 15000);
      retry.unref();
    };
    child.on('message', message => { if (message === 'missing') failed(true); });
    child.once('error', () => failed());
    child.once('exit', () => failed());
  }

  function stop() {
    clearTimeout(retry);
    clearTimeout(tunnelDeadline);
    const child = tunnel;
    tunnel = undefined;
    if (child?.connected) child.disconnect();
    const server = relay;
    relay = undefined;
    if (server) return new Promise(resolve => server.close(resolve));
  }

  async function start() {
    if (running) return running;
    if (relay) return;
    running = (async () => {
      try {
        if (!existsSync(file)) return;
        config = JSON.parse(await protectConfig('decrypt', await readFile(file, 'utf8')));
        const handler = createKickRelay(config);
        const server = openRelay(handler);
        relay = server;
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(8080, '127.0.0.1', resolve);
        });
        startTunnel();
      } catch (error) {
        await stop();
        status = { state: 'error', error: error.code === 'EADDRINUSE'
          ? 'A porta 8080 já está em uso. Encerre o receptor anterior para o Cut Clip assumir.'
          : 'Não foi possível iniciar o receptor local da Kick. Confira a configuração.' };
      }
    })().finally(() => { running = undefined; });
    return running;
  }

  async function configure(input) {
    await running;
    const clientId = String(input?.clientId ?? '').trim();
    const clientSecret = String(input?.clientSecret ?? '').trim();
    const tunnelToken = String(input?.tunnelToken ?? '').trim();
    const publicUrl = String(input?.publicOrigin ?? '').trim();
    if (!/^[\x21-\x7e]{1,512}$/.test(clientId) || !/^[\x21-\x7e]{1,512}$/.test(clientSecret)) {
      throw new Error('Preencha o Client ID e o Client Secret da Kick.');
    }
    let publicOrigin = '';
    if (publicUrl || tunnelToken) {
      let url;
      try { url = new URL(publicUrl); } catch { /* Report the field error below. */ }
      if (!tunnelToken || url?.protocol !== 'https:' || url.username || url.password ||
          url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Informe o token e o endereço HTTPS público do túnel fixo, sem o caminho do webhook.');
      }
      publicOrigin = url.origin;
    }
    const secret = await protectConfig('encrypt', JSON.stringify({
      clientId, clientSecret, accessKey: config?.accessKey ?? randomBytes(32).toString('hex'), tunnelToken, publicOrigin,
    }));
    const pending = file + '.' + randomBytes(6).toString('hex') + '.tmp';
    try {
      await writeFile(pending, secret, { flag: 'wx' });
      await rename(pending, file);
    } finally {
      await rm(pending, { force: true });
    }
    await stop();
    await start();
    return status;
  }

  return { start, stop, syncWebhook: syncKickWebhook,
    snapshot: () => (webhookSync && webhookSync.webhook === status.webhook ? { ...status, webhookSync } : status), configure(input) {
    if (configuring) throw new Error('Já existe uma configuração da Kick em andamento.');
    configuring = configure(input).finally(() => { configuring = undefined; });
    return configuring;
  }, credentials() {
    if (!status.relayReady) throw new Error(status.error ?? 'Aguarde o receptor local da Kick iniciar.');
    return { relay: address, key: config.accessKey };
  }, secrets() {
    // Saved configuration for the Credenciais screen; undefined until the receiver is configured.
    if (!config) return undefined;
    return { clientId: config.clientId, clientSecret: config.clientSecret, accessKey: config.accessKey,
      tunnelToken: config.tunnelToken, publicOrigin: config.publicOrigin };
  } };
}

const CLOUDFLARED_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

// Downloads the official cloudflared release into .runtime when it is not installed anywhere.
async function ensureCloudflared({ fetcher = fetch, target = path.join(RUNTIME, 'cloudflared.exe') } = {}) {
  const found = cloudflaredPath();
  if (found !== 'cloudflared.exe') return found;
  const response = await fetcher(CLOUDFLARED_URL, { redirect: 'follow', signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error('download HTTP ' + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  // A Windows executable starts with "MZ"; the release is tens of megabytes.
  if (data.length < 5_000_000 || data[0] !== 0x4d || data[1] !== 0x5a) throw new Error('download inválido');
  await mkdir(path.dirname(target), { recursive: true });
  const pending = target + '.' + randomBytes(6).toString('hex') + '.tmp';
  try {
    await writeFile(pending, data, { flag: 'wx' });
    await rename(pending, target);
  } finally {
    await rm(pending, { force: true });
  }
  return target;
}

if (require.main === module && process.connected) void (async () => {
  // IPC closes even when Windows terminates the panel process without a shutdown event.
  const named = Boolean(process.env.TUNNEL_TOKEN);
  let binary = cloudflaredPath();
  if (binary === 'cloudflared.exe') {
    process.send('downloading');
    try { binary = await ensureCloudflared(); } catch {
      if (process.connected) process.send('missing', () => { if (process.connected) process.disconnect(); });
      return;
    }
    if (!process.connected) return;
    process.send('downloaded');
  }
  const child = spawn(binary, named ? ['tunnel', 'run'] : ['tunnel', '--url', address],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  process.once('disconnect', () => child.kill());
  let last = '';
  let url;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    last = (last + chunk).slice(-4096);
    url ??= last.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0];
    if (last.includes('Registered tunnel connection') && (named || url) && process.connected) {
      process.send(named ? 'ready' : url);
      child.stderr.removeAllListeners('data');
      child.stderr.resume();
    }
  });
  child.once('error', error => {
    if (process.connected) process.send(error.code === 'ENOENT' ? 'missing' : 'failed', () => {
      if (process.connected) process.disconnect();
    });
  });
  child.once('exit', () => { if (process.connected) process.disconnect(); });
})();

module.exports = { createLocalKick, ensureCloudflared };
