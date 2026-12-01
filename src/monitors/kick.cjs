'use strict';

const { detectPeak } = require('./detector.js');
const { seedBaseline, mergeTopics } = require('./chat-signal.cjs');

const BUCKET = 10000;
const POLL = 2500;
const EVENT_DELAY = 4000;
const RELAY_ERRORS = {
  oauth_refused: 'A Kick recusou o Client ID ou o Client Secret. Confira as credenciais no terminal do receptor.',
  oauth_unavailable: 'O receptor não conseguiu autenticar com a Kick. Confira se id.kick.com está acessível no PC do receptor.',
  channel_lookup: 'O receptor não conseguiu consultar o canal na API da Kick.',
  channel_not_found: 'Canal não encontrado na Kick. Confira o nome ou a URL no cadastro do nicho.',
  subscription_lookup: 'O receptor não conseguiu consultar as inscrições de chat na Kick.',
  subscription_create: 'A Kick não confirmou a inscrição de chat. Confira se Enable webhooks está ligado e se a URL pública termina em /webhook/kick.',
  channel_limit: 'O receptor atingiu o limite de canais monitorados.',
};

async function kickRelayError(response) {
  if (response.status !== 502) return 'O receptor da Kick respondeu com HTTP ' + response.status + '.';
  if (response.headers.get('content-type')?.includes('application/json')) {
    const result = await response.json().catch(() => null);
    if (typeof result?.code === 'string' && Object.hasOwn(RELAY_ERRORS, result.code)) {
      const status = result.upstreamStatus;
      return RELAY_ERRORS[result.code] +
        (Number.isInteger(status) && status >= 400 && status <= 599 ? ' (HTTP ' + status + ' da Kick)' : '');
    }
    return 'O receptor respondeu, mas falhou ao consultar a Kick (HTTP 502). Confira o terminal do receptor.';
  }
  return 'O túnel não conseguiu acessar o receptor da Kick (HTTP 502). Confira se kick-relay.cjs está rodando na porta 8080.';
}

function kickConfig({ channel, relay, key }) {
  let slug = String(channel ?? '').trim().toLowerCase();
  if (slug.includes('://')) {
    const url = new URL(slug);
    if (url.protocol !== 'https:' || !['kick.com', 'www.kick.com'].includes(url.hostname)) {
      throw new Error('Informe o nome do canal ou a URL oficial da Kick.');
    }
    slug = url.pathname.replace(/^\/|\/$/g, '');
  }
  if (!/^[a-z0-9_-]{2,32}$/.test(slug)) throw new Error('Informe um canal válido da Kick.');
  let origin;
  try { origin = new URL(relay); }
  catch { throw new Error('Informe a URL HTTPS do receptor da Kick.'); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  if (!(origin.protocol === 'https:' || (loopback && origin.protocol === 'http:')) ||
      origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Informe apenas o endereço do receptor HTTPS da Kick.');
  }
  if (typeof key !== 'string' || key.length < 32 || key.length > 512 || /[^!-~]/.test(key)) {
    throw new Error('Informe a chave de acesso do receptor da Kick.');
  }
  return { slug, relay: origin.origin, key };
}

function createKickMonitor({ feed, persist, threshold, minScore = () => 0, nextId, onStream, onPeak, fetcher = fetch, streamKey = id => id }) {
  let session;
  let status = 'disconnected';
  let error = '';

  function snapshot() {
    return { status, error, stream: session?.stream ?? null, channel: session?.slug,
      chat: session?.lastChat ? 'receiving' : 'waiting', windows: feed.windows, clips: feed.clips };
  }

  function stop() {
    if (session) {
      const previous = session;
      session = undefined;
      previous.controller.abort();
      clearTimeout(previous.timer);
      onStream(null);
    }
    status = 'disconnected';
    error = '';
  }

  function addWindow(current, start, summary) {
    const { stream } = current;
    const end = start + BUCKET;
    const streamStart = Date.parse(stream.started_at);
    const peak = detectPeak(summary, current.baseline, threshold());
    current.baseline = [...current.baseline.slice(-7), summary];
    const window = { start, end, ...summary, streamId: stream.id, source: 'kick', channel: stream.channel, peak: false };
    feed.windows = [...feed.windows, window].slice(-180);
    let clip;
    // A peak below the minimum score is still marked on the window but never becomes a clip.
    if (peak && end - current.lastPeak >= 40000) window.peak = true;
    if (peak && peak.score >= minScore() && end - current.lastPeak >= 40000) {
      current.lastPeak = end;
      clip = { id: nextId(), index: Math.floor(end / 1000),
        start: Math.max(0, Math.floor((start - streamStart) / 1000) - 20),
        end: Math.max(0, Math.floor((end - streamStart) / 1000)),
        pivot: Math.max(0, ((start + end) / 2 - streamStart) / 1000),
        detectedAt: new Date(end).toISOString(), streamId: stream.id, source: 'kick',
        channel: stream.channel, sourceUrl: stream.url, chatTopics: mergeTopics(current.baseline.slice(-3)), ...peak };
      feed.clips.push(clip);
    }
    persist(feed);
    if (clip) onPeak(clip, stream);
  }

  async function poll(current) {
    try {
      const url = new URL('/monitor', current.relay);
      url.searchParams.set('channel', current.slug);
      const response = await fetcher(url, { redirect: 'error', headers: { Authorization: 'Bearer ' + current.key },
        signal: AbortSignal.any([current.controller.signal, AbortSignal.timeout(12000)]) });
      if (session !== current) return;
      if (response.status === 401 || response.status === 403) {
        stop();
        status = 'error';
        error = 'O receptor recusou a chave de acesso da Kick.';
        return;
      }
      if (!response.ok) throw new Error(await kickRelayError(response));
      const result = await response.json();
      if (session !== current) return;
      if (!Number.isFinite(result.now) || Math.abs(result.now - Date.now()) > 30000 || !Array.isArray(result.counts)) {
        throw new Error('A resposta ou o relógio do receptor da Kick está inválido.');
      }
      const stream = result.stream ? { ...result.stream, url: 'https://kick.com/' + current.slug } : null;
      if (stream && (typeof stream.id !== 'string' || !stream.id.startsWith('kick:') ||
          stream.channel !== current.slug || !Number.isFinite(Date.parse(stream.started_at)))) {
        throw new Error('O receptor devolveu uma transmissão inválida.');
      }
      if (stream) stream.id = streamKey(stream.id);
      const complete = Math.floor((result.now - EVENT_DELAY) / BUCKET) * BUCKET;
      if (stream?.id !== current.stream?.id) {
        current.baseline = seedBaseline(feed.windows, stream?.id);
        current.lastPeak = 0;
        current.cursor = complete;
        onStream(stream);
      }
      current.stream = stream;
      current.lastChat = Number.isFinite(result.lastChat) && result.now - result.lastChat < 60000;
      status = 'connected';
      error = '';
      if (!stream) return;
      if (complete - current.cursor > 30000) {
        current.baseline = [];
        current.cursor = complete;
      }
      const counts = new Map(result.counts);
      // Receivers from before the chat analysis send only counts; newer ones add chatters and reactions.
      const signals = new Map(Array.isArray(result.signals) ? result.signals : []);
      const whole = value => Number.isSafeInteger(value) && value >= 0;
      while (current.cursor < complete) {
        const count = counts.get(current.cursor);
        const summary = { count: whole(count) ? count : 0 };
        const signal = signals.get(current.cursor);
        for (const key of ['reactions', 'laughs']) if (whole(signal?.[key])) summary[key] = Math.min(signal[key], summary.count);
        for (const key of ['chatters', 'reactors']) if (whole(signal?.[key]) && summary.count) summary[key] = Math.min(signal[key], summary.count);
        const topics = Array.isArray(signal?.topics) ? signal.topics.filter(topic => typeof topic?.text === 'string' && topic.text.length <= 80 &&
          whole(topic.authors) && ['phrase', 'term'].includes(topic.kind)).slice(0, 6) : [];
        if (topics.length) summary.topics = topics;
        addWindow(current, current.cursor, summary);
        current.cursor += BUCKET;
      }
    } catch (failure) {
      if (session !== current) return;
      status = 'reconnecting';
      error = failure.message === 'fetch failed' || failure.name === 'TimeoutError'
        ? 'Sem resposta do receptor da Kick. Tentando reconectar.' : failure.message;
    } finally {
      if (session === current) current.timer = setTimeout(() => poll(current), status === 'reconnecting' ? 5000 : POLL);
    }
  }

  function start(config) {
    stop();
    const current = { ...config, controller: new AbortController(), stream: null, baseline: [], lastPeak: 0 };
    session = current;
    status = 'connecting';
    void poll(current);
  }

  return { start, stop, snapshot };
}

module.exports = { createKickMonitor, kickConfig };
