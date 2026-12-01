'use strict';

const { detectPeak } = require('./detector.js');
const { createWindowStats, addMessage, summarize, seedBaseline, mergeTopics } = require('./chat-signal.cjs');

const LOGIN = 'alanzoka';
const EVENTSUB = 'wss://eventsub.wss.twitch.tv/ws';
const HELIX = 'https://api.twitch.tv/helix';
const WINDOW_SECONDS = 10;

function createTwitchMonitor({ feed, persist, threshold, minScore = () => 0, onStream = () => {}, onPeak = () => {},
  login = LOGIN, streamKey = id => id,
  nextId = () => -(Math.abs(feed.clips.at(-1)?.id ?? 0) + 1),
  fetcher = fetch, Socket = WebSocket, renewToken, now = Date.now }) {
  let session;
  let status = 'disconnected';
  let error = '';

  function snapshot() {
    return { status, error, stream: session?.stream ?? null, windows: feed.windows, clips: feed.clips };
  }

  function stop() {
    const previous = session;
    session = undefined;
    status = 'disconnected';
    error = '';
    if (!previous) return;
    clearInterval(previous.worker);
    clearInterval(previous.poll);
    clearTimeout(previous.retry);
    clearTimeout(previous.watchdog);
    for (const socket of previous.sockets) socket.close();
    previous.controller.abort();
    onStream(null);
  }

  function fail(current, message) {
    if (session !== current) return;
    stop();
    status = 'error';
    error = message;
  }

  // An expired token is renewed in place: the video buffer keeps recording and only the chat reconnects.
  // At most one renewal every 2 minutes, so a token that keeps failing ends in a visible error.
  async function reauth(current, message) {
    if (session !== current) return false;
    if (!renewToken || current.renewing || now() - (current.renewedAt ?? 0) < 120000) {
      if (!current.renewing) fail(current, message);
      return false;
    }
    current.renewing = true;
    try {
      const token = await renewToken(current.token);
      if (session !== current) return false;
      current.token = token;
      current.renewedAt = now();
      if (current.headers) current.headers.Authorization = `Bearer ${token}`;
      return true;
    } catch (failure) {
      fail(current, failure.message);
      return false;
    } finally {
      current.renewing = false;
    }
  }

  async function request(current, url, options = {}) {
    const response = await fetcher(url, {
      ...options,
      signal: AbortSignal.any([current.controller.signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok) {
      const failure = new Error('Falha na API da Twitch.');
      failure.status = response.status;
      throw failure;
    }
    return response.json();
  }

  function addWindow(current) {
    if (session !== current || !current.stream || status !== 'connected') return;
    const end = Date.now();
    const start = current.windowStartedAt;
    const summary = summarize(current.stats);
    current.stats = createWindowStats();
    current.windowStartedAt = end;
    if (end - start < WINDOW_SECONDS * 900 || end - start > WINDOW_SECONDS * 1500) {
      current.baseline = [];
      return;
    }
    const stream = current.stream;
    const previous = current.baseline;
    const peak = detectPeak(summary, previous, threshold());
    feed.windows.push({ start, end, ...summary, streamId: stream.id, peak: false });
    feed.windows = feed.windows.slice(-180);
    current.baseline = [...previous.slice(-7), summary];
    let clip;
    // A peak below the minimum score is still marked on the window but never becomes a clip.
    if (peak && end - current.lastPeak >= 40000) feed.windows.at(-1).peak = true;
    if (peak && peak.score >= minScore() && end - current.lastPeak >= 40000) {
      current.lastPeak = end;
      const streamStart = Date.parse(stream.started_at);
      clip = {
        id: nextId(),
        index: Math.floor(end / 1000),
        start: Math.max(0, Math.floor((start - streamStart) / 1000) - 20),
        end: Math.max(0, Math.floor((end - streamStart) / 1000)),
        detectedAt: new Date(end).toISOString(),
        streamId: stream.id,
        pivot: Math.max(0, ((start + end) / 2 - streamStart) / 1000),
        chatTopics: mergeTopics([...previous.slice(-2), summary]),
        ...peak,
      };
      feed.clips.push(clip);
    }
    persist(feed);
    if (clip) onPeak(clip, stream);
  }

  function resetWindow(current) {
    current.baseline = seedBaseline(feed.windows, current.stream?.id);
    current.stats = createWindowStats();
    current.lastPeak = 0;
    current.windowStartedAt = Date.now();
  }

  async function loadStream(current) {
    const { data } = await request(current, `${HELIX}/streams?user_id=${encodeURIComponent(current.channelId)}`, { headers: current.headers });
    if (session !== current) return;
    const raw = data[0];
    const stream = raw ? { ...raw, id: streamKey(raw.id), url: 'https://www.twitch.tv/' + login } : null;
    const changed = stream?.id !== current.stream?.id;
    current.stream = stream;
    if (changed) {
      resetWindow(current);
      onStream(stream);
    }
  }

  function scheduleRetry(current) {
    if (session !== current || current.retry) return;
    status = 'reconnecting';
    resetWindow(current);
    current.retry = setTimeout(() => {
      current.retry = undefined;
      connect(current);
    }, 3500);
  }

  function connect(current, url = EVENTSUB, oldSocket) {
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'wss:' || endpoint.hostname !== 'eventsub.wss.twitch.tv') {
      return fail(current, 'A Twitch retornou um endereço de reconexão inválido.');
    }
    const socket = new Socket(endpoint);
    current.sockets.add(socket);
    if (!oldSocket) current.socket = socket;
    let interval = 12000;
    const heartbeat = () => {
      clearTimeout(current.watchdog);
      current.watchdog = setTimeout(() => {
        if (session === current && current.socket === socket) socket.close();
      }, interval);
    };
    if (!oldSocket) heartbeat();
    socket.addEventListener('close', () => {
      current.sockets.delete(socket);
      if (current.socket === socket) {
        clearTimeout(current.watchdog);
        scheduleRetry(current);
      }
    });
    socket.addEventListener('message', async event => {
      if (session !== current) return;
      try {
        const { metadata, payload } = JSON.parse(event.data);
        if (metadata.message_type === 'session_welcome') {
          interval = (payload.session.keepalive_timeout_seconds ?? 10) * 1000 + 2000;
          if (oldSocket) {
            current.socket = socket;
            oldSocket.close();
          } else {
            await request(current, `${HELIX}/eventsub/subscriptions`, {
              method: 'POST',
              headers: { ...current.headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'channel.chat.message', version: '1',
                condition: { broadcaster_user_id: current.channelId, user_id: current.userId },
                transport: { method: 'websocket', session_id: payload.session.id },
              }),
            });
            if (session !== current || current.socket !== socket || socket.readyState !== 1) return;
            resetWindow(current);
          }
          status = 'connected';
          heartbeat();
        } else if (current.socket === socket) {
          heartbeat();
          if (metadata.message_type === 'session_reconnect') connect(current, payload.session.reconnect_url, socket);
          if (metadata.message_type === 'revocation' && await reauth(current, 'A Twitch revogou o acesso ao chat. Conecte com um token válido.')) socket.close();
          if (metadata.message_type === 'notification' && payload.subscription?.type === 'channel.chat.message' && current.stream && status === 'connected') {
            if (!current.seen.has(metadata.message_id)) {
              const message = payload.event ?? {};
              addMessage(current.stats, { authorId: message.chatter_user_id, login: message.chatter_user_login, text: message.message?.text });
              current.seen.add(metadata.message_id);
              if (current.seen.size > 12000) current.seen.delete(current.seen.values().next().value);
            }
          }
        }
      } catch (failure) {
        if (session !== current) return;
        if (failure.status === 401 || failure.status === 403) {
          if (await reauth(current, 'A Twitch recusou a inscrição no chat. Confira o token e o escopo user:read:chat.')) socket.close();
        } else socket.close();
      }
    });
  }

  async function initialise(current, token) {
    try {
      const account = await request(current, 'https://id.twitch.tv/oauth2/validate', { headers: { Authorization: `OAuth ${token}` } });
      if (session !== current) return;
      if (!account.user_id || !account.scopes?.includes('user:read:chat')) return fail(current, 'O token precisa ser de usuário e ter o escopo user:read:chat.');
      current.userId = account.user_id;
      current.headers = { 'Client-Id': account.client_id, Authorization: `Bearer ${token}` };
      const { data } = await request(current, `${HELIX}/users?login=${encodeURIComponent(login)}`, { headers: current.headers });
      if (session !== current) return;
      if (!data[0]) return fail(current, 'O canal da Twitch não foi encontrado.');
      current.channelId = data[0].id;
      await loadStream(current);
      if (session !== current) return;
      connect(current);
      current.worker = setInterval(() => addWindow(current), WINDOW_SECONDS * 1000);
      current.poll = setInterval(async () => {
        try { await loadStream(current); }
        catch (failure) {
          // Renewed headers are used by the next Helix poll and by the chat subscription.
          if (failure.status === 401 || failure.status === 403) {
            if (await reauth(current, 'O acesso à Twitch expirou ou foi revogado.')) current.socket?.close();
          }
          // A transient Helix request failure does not end the live stream.
        }
      }, 30000);
    } catch (failure) {
      if (failure.status === 401 && await reauth(current, 'Token da Twitch inválido ou expirado.')) return initialise(current, current.token);
      if (session === current && status !== 'error') {
        fail(current, failure.status === 401 ? 'Token da Twitch inválido ou expirado.' : 'Não foi possível acessar a Twitch. Confira a conexão e tente novamente.');
      }
    }
  }

  function start(token) {
    stop();
    const current = { controller: new AbortController(), sockets: new Set(), seen: new Set(), stream: null, token };
    session = current;
    status = 'connecting';
    resetWindow(current);
    void initialise(current, token);
  }

  return { snapshot, start, stop };
}

module.exports = { createTwitchMonitor };
