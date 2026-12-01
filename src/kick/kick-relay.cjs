'use strict';

const http = require('node:http');
const { createHash, timingSafeEqual, verify } = require('node:crypto');
const { createWindowStats, addMessage, summarize } = require('../monitors/chat-signal.cjs');

const API = 'https://api.kick.com/public/v1';
const EVENT = 'chat.message.sent';
const BUCKET = 10000;
const RETENTION = 120000;

// Kick's thumbnail may come as a URL string or as an object with a src; keep only https URLs on kick.com hosts.
function kickImage(value) {
  const raw = typeof value === 'string' ? value : value?.src ?? value?.url;
  if (typeof raw !== 'string' || raw.length > 1000) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'kick.com' || url.hostname.endsWith('.kick.com')) ? url.href : '';
  } catch { return ''; }
}

class RelayFailure extends Error {
  constructor(code, upstreamStatus) {
    super(code);
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

function createKickRelay({ clientId, clientSecret, accessKey, fetcher = fetch, now = Date.now }) {
  if (!clientId || !clientSecret || !accessKey || accessKey.length < 32) {
    throw new Error('Configure KICK_CLIENT_ID, KICK_CLIENT_SECRET e CUT_CLIP_KICK_KEY (mínimo 32 caracteres).');
  }
  const keyHash = createHash('sha256').update('Bearer ' + accessKey).digest();
  const channels = new Map();
  const pending = new Map();
  const subscriptions = new Map();
  const seen = new Map();
  let credential;
  let publicKey;

  async function fetchJson(url, options = {}) {
    const response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      const error = new Error('A API da Kick respondeu com HTTP ' + response.status + '.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function api(route, failureCode, options = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!credential || credential.expires <= now()) {
        let token;
        try {
          token = await fetchJson('https://id.kick.com/oauth/token', {
            method: 'POST',
            body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
          });
        } catch (error) {
          const refused = [400, 401, 403].includes(error.status);
          throw new RelayFailure(refused ? 'oauth_refused' : 'oauth_unavailable', error.status);
        }
        if (!token?.access_token || !Number.isFinite(Number(token.expires_in))) {
          throw new RelayFailure('oauth_unavailable');
        }
        credential = { token: token.access_token, expires: now() + Math.max(1, Number(token.expires_in) - 60) * 1000 };
      }
      try {
        return await fetchJson(API + route, { ...options, headers: {
          Authorization: 'Bearer ' + credential.token, ...options.headers,
        } });
      } catch (error) {
        if (error.status !== 401 || attempt) throw new RelayFailure(failureCode, error.status);
        credential = undefined;
      }
    }
  }

  async function load(slug) {
    let channel = channels.get(slug);
    if (channel && channel.updated + 15000 > now()) return channel;
    if (pending.has(slug)) return pending.get(slug);
    if (!channel && channels.size + pending.size >= 32) throw new RelayFailure('channel_limit');
    const task = (async () => {
      const { data } = await api('/channels?slug=' + encodeURIComponent(slug), 'channel_lookup');
      if (!Array.isArray(data)) throw new RelayFailure('channel_lookup');
      const entry = data?.[0];
      if (!entry) throw new RelayFailure('channel_not_found');
      const broadcaster = Number(entry.broadcaster_user_id);
      if (!Number.isSafeInteger(broadcaster) || broadcaster <= 0) throw new RelayFailure('channel_lookup');
      if (!channel || channel.subscriptionChecked + 300000 <= now()) {
        const feed = await api('/events/subscriptions?broadcaster_user_id=' + broadcaster, 'subscription_lookup');
        if (!Array.isArray(feed.data)) throw new RelayFailure('subscription_lookup');
        let subscription = feed.data?.find(item => (item.event ?? item.name) === EVENT &&
          (item.broadcaster_user_id == null || Number(item.broadcaster_user_id) === broadcaster));
        if (!subscription) {
          const created = await api('/events/subscriptions', 'subscription_create', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ broadcaster_user_id: broadcaster, events: [{ name: EVENT, version: 1 }], method: 'webhook' }),
          });
          subscription = created.data?.[0];
        }
        const id = subscription?.subscription_id ?? subscription?.id;
        if (!id) throw new RelayFailure('subscription_create');
        if (channel?.subscriptionId) subscriptions.delete(channel.subscriptionId);
        channel = { ...channel, broadcaster, subscriptionId: id, subscriptionChecked: now(),
          counts: channel?.counts ?? new Map(), lastChat: channel?.lastChat ?? null };
        subscriptions.set(id, channel);
      }
      const started = Date.parse(entry.stream?.start_time);
      const stream = entry.stream?.is_live && Number.isFinite(started) ? {
        id: `kick:${broadcaster}:${started}`, started_at: new Date(started).toISOString(),
        game_name: entry.category?.name ?? '', channel: slug, source: 'kick',
        url: 'https://kick.com/' + slug,
        // Panel preview: only an https image hosted by Kick, and the current audience when Kick reports it.
        ...(kickImage(entry.stream.thumbnail) ? { thumbnail: kickImage(entry.stream.thumbnail) } : {}),
        ...(Number.isSafeInteger(entry.stream.viewer_count) && entry.stream.viewer_count >= 0 ? { viewer_count: entry.stream.viewer_count } : {}),
      } : null;
      if (stream?.id !== channel.stream?.id) channel.counts.clear();
      Object.assign(channel, { stream, updated: now() });
      channels.set(slug, channel);
      return channel;
    })().finally(() => pending.delete(slug));
    pending.set(slug, task);
    return task;
  }

  async function webhook(request) {
    const id = request.headers['kick-event-message-id'];
    const timestamp = request.headers['kick-event-message-timestamp'];
    const signature = request.headers['kick-event-signature'];
    const time = Date.parse(timestamp);
    if (typeof id !== 'string' || !id || typeof signature !== 'string' ||
      !Number.isFinite(time) || time < now() - RETENTION || time > now() + 30000) return 401;
    const parts = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 65536) return 413;
      parts.push(chunk);
    }
    const raw = Buffer.concat(parts);
    const signed = Buffer.concat([Buffer.from(id + '.' + timestamp + '.'), raw]);
    if (!publicKey || publicKey.expires < now()) {
      const { data } = await fetchJson(API + '/public-key');
      publicKey = { value: data.public_key, expires: now() + 300000 };
    }
    if (!verify('RSA-SHA256', signed, publicKey.value, Buffer.from(signature, 'base64'))) return 401;
    if (request.headers['kick-event-type'] !== EVENT) return 204;
    const channel = subscriptions.get(request.headers['kick-event-subscription-id']);
    if (!channel || seen.has(id)) return 204;
    const event = JSON.parse(raw);
    if (Number(event.broadcaster?.user_id) !== channel.broadcaster) return 204;
    for (const [message, received] of seen) {
      if (received >= now() - RETENTION) break;
      seen.delete(message);
    }
    if (seen.size >= 100000) return 503;
    seen.set(id, now());
    const bucket = Math.floor(time / BUCKET) * BUCKET;
    for (const start of channel.counts.keys()) {
      if (start < now() - RETENTION) channel.counts.delete(start);
    }
    if (!channel.counts.has(bucket)) channel.counts.set(bucket, createWindowStats());
    addMessage(channel.counts.get(bucket), { authorId: event.sender?.user_id, login: event.sender?.username, text: event.content });
    channel.lastChat = now();
    return 204;
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/health') {
      response.writeHead(204, { 'Cache-Control': 'no-store' });
      return response.end();
    }
    if (request.method === 'POST' && url.pathname === '/webhook/kick') {
      response.writeHead(await webhook(request));
      return response.end();
    }
    if (request.method !== 'GET' || url.pathname !== '/monitor') {
      response.writeHead(404);
      return response.end();
    }
    const supplied = createHash('sha256').update(request.headers.authorization ?? '').digest();
    if (!timingSafeEqual(supplied, keyHash)) {
      response.writeHead(401);
      return response.end();
    }
    const slug = url.searchParams.get('channel');
    if (!slug || !/^[a-z0-9_-]{2,32}$/.test(slug)) {
      response.writeHead(400);
      return response.end();
    }
    const channel = await load(slug);
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    const recent = [...channel.counts].filter(([start]) => start >= now() - RETENTION).map(([start, stats]) => [start, summarize(stats)]);
    response.end(JSON.stringify({ stream: channel.stream, now: now(), lastChat: channel.lastChat,
      counts: recent.map(([start, summary]) => [start, summary.count]),
      signals: recent.map(([start, { chatters, reactions, laughs, reactors, topics }]) => [start, { chatters, reactions, laughs, reactors, topics }]) }));
  }

  return (request, response) => handle(request, response).catch(failure => {
    if (response.headersSent) return response.destroy();
    const details = failure instanceof RelayFailure ? { code: failure.code, upstreamStatus: failure.upstreamStatus } : {};
    response.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ error: 'O receptor não conseguiu processar o evento ou consultar a Kick.', ...details }));
  });
}

if (require.main === module) {
  const handle = createKickRelay({ clientId: process.env.KICK_CLIENT_ID,
    clientSecret: process.env.KICK_CLIENT_SECRET, accessKey: process.env.CUT_CLIP_KICK_KEY });
  const server = http.createServer({ requestTimeout: 15000 }, handle);
  server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', () => {
    console.log('Receptor da Kick ativo. Teste em http://127.0.0.1:' + server.address().port + '/health');
  });
}

module.exports = { createKickRelay };
