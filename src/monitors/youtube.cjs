'use strict';

const { detectPeak } = require('./detector.js');
const { createWindowStats, addMessage, summarize, seedBaseline, mergeTopics } = require('./chat-signal.cjs');
const API = 'https://www.googleapis.com/youtube/v3/';
const WINDOW = 10000;
const CHAT_DELAY = 15000;
const DISCOVERY = 300000;
const DISCOVERY_SOON = 120000;
const UPCOMING = 900000;
// Each chat read costs 5 units: a 10 s floor is about 1,800 units per live hour.
const CHAT_FLOOR = 10000;
const CHAT_COST = 5;
const CHAT_RESERVE = 500;

function youtubeTarget(value) {
  let name = String(value ?? '').trim().normalize('NFC');
  if (name.includes('://')) {
    const url = new URL(name);
    if (url.protocol !== 'https:' || !['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname) ||
        url.username || url.password) throw new Error('Informe uma URL oficial do YouTube.');
    if (url.hostname === 'youtu.be' || url.pathname === '/watch' || url.pathname.startsWith('/live/')) {
      const video = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.split('/').at(-1);
      if (!video || !/^[a-zA-Z0-9_-]{11}$/.test(video)) throw new Error('Informe o link completo da live do YouTube.');
      return { type: 'video', value: video, label: video, url: 'https://www.youtube.com/watch?v=' + video };
    }
    name = decodeURIComponent(url.pathname.replace(/^\/channel\//, '/').split('/')[1] ?? '');
  }
  if (/^UC[a-zA-Z0-9_-]{22}$/.test(name)) {
    return { type: 'id', value: name, label: name, url: 'https://www.youtube.com/channel/' + name };
  }
  if (/^@[\p{L}\p{N}\p{M}_.-]{3,30}$/u.test(name)) {
    return { type: 'handle', value: name, label: name, url: 'https://www.youtube.com/' + encodeURIComponent(name) };
  }
  throw new Error('Informe o @canal, a URL do canal ou o link de uma live do YouTube.');
}

function createYoutubeMonitor({ target, feed, persist, threshold, minScore = () => 0, nextId, onStream, onPeak, streamKey,
  fetcher = fetch, quota, chatFloor = CHAT_FLOOR }) {
  let session;
  let status = 'disconnected';
  let error = '';
  const snapshot = () => ({ status, error, stream: session?.stream ?? null, chat: session?.chat ?? 'waiting',
    windows: feed.windows, clips: feed.clips });

  function stop() {
    const previous = session;
    session = undefined;
    if (previous) {
      previous.controller.abort();
      clearTimeout(previous.timer);
      onStream(null);
    }
    status = 'disconnected';
    error = '';
  }

  async function api(current, resource, params) {
    const request = new URL(API + resource);
    for (const [name, value] of Object.entries(params)) request.searchParams.set(name, value);
    const cost = resource === 'liveChat/messages' ? CHAT_COST : 1;
    if (quota) {
      // 429 keeps the monitor reconnecting every minute instead of stopping; the day rolls over on its own.
      if (!quota.allows(cost)) throw Object.assign(new Error('Cota diária do YouTube esgotada.'), { status: 429 });
      quota.spend(cost);
    }
    const send = async force => {
      let headers;
      if (current.getToken) {
        // Publishing login from Contas: short-lived access token renewed from the saved refresh token.
        let token;
        try { token = await current.getToken(force); } catch (failure) {
          throw Object.assign(new Error(failure.message), { permanent: failure.code === 'invalid_grant' });
        }
        headers = { Authorization: 'Bearer ' + token };
      } else headers = current.oauth ? { Authorization: 'Bearer ' + current.oauth } : { 'X-Goog-Api-Key': current.key };
      return fetcher(request, { headers, redirect: 'error',
        signal: AbortSignal.any([current.controller.signal, AbortSignal.timeout(10000)]) });
    };
    let response = await send(false);
    // One forced renewal on 401: the cached token may have expired or been revoked early.
    if (response.status === 401 && current.getToken) response = await send(true);
    const data = await response.json();
    if (response.ok) return data;
    const reason = data.error?.errors?.[0]?.reason;
    const failure = new Error(reason === 'quotaExceeded' || reason === 'dailyLimitExceeded'
      ? 'Cota do YouTube esgotada.' : 'YouTube respondeu com HTTP ' + response.status + '.');
    failure.status = response.status;
    failure.reason = reason;
    throw failure;
  }

  // Free RSS feed lists the latest uploads, including live and scheduled streams; uploads playlist (1 unit) is the fallback.
  async function recentVideos(current) {
    try {
      const response = await fetcher('https://www.youtube.com/feeds/videos.xml?channel_id=' + current.channelId,
        { redirect: 'error', signal: AbortSignal.any([current.controller.signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error('RSS HTTP ' + response.status);
      const ids = [...(await response.text()).matchAll(/<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/g)].map(match => match[1]);
      if (ids.length) return ids;
    } catch (failure) {
      if (current.controller.signal.aborted) throw failure;
    }
    const uploads = await api(current, 'playlistItems', { part: 'contentDetails',
      playlistId: 'UU' + current.channelId.slice(2), maxResults: '15' });
    return (uploads.items ?? []).map(item => item.contentDetails?.videoId).filter(Boolean);
  }

  async function discover(current) {
    const ids = (await recentVideos(current)).slice(0, 15);
    let soon = false;
    let best;
    if (ids.length) {
      const { items } = await api(current, 'videos', { part: 'liveStreamingDetails', id: ids.join(',') });
      for (const item of items ?? []) {
        const live = item.liveStreamingDetails ?? {};
        if (live.actualStartTime && !live.actualEndTime) {
          const viewers = Number(live.concurrentViewers) || 0;
          if (!best || viewers > best.viewers) best = { id: item.id, viewers };
        } else if (!live.actualStartTime) {
          // Scheduled within 15 min, or late by up to 1 h (abandoned schedules do not keep the fast pace forever).
          const until = Date.parse(live.scheduledStartTime) - Date.now();
          if (until < UPCOMING && until > -3600000) soon = true;
        }
      }
    }
    current.videoId = best?.id;
    current.discoverAfter = Date.now() + (soon ? DISCOVERY_SOON : DISCOVERY);
  }

  function updateStream(current, stream) {
    if (current.stream?.id !== stream?.id) {
      current.page = undefined;
      current.chat = 'waiting';
      current.baseline = seedBaseline(feed.windows, stream?.id);
      current.counts = new Map();
      current.seen = new Set();
      current.cursor = Math.floor(Date.now() / WINDOW) * WINDOW;
      current.lastPeak = 0;
      onStream(stream);
    }
    current.stream = stream;
  }

  function consume(current) {
    const complete = Math.floor((Date.now() - CHAT_DELAY) / WINDOW) * WINDOW;
    const { stream } = current;
    if (complete - current.cursor > 60000) {
      current.cursor = complete;
      current.baseline = [];
      current.counts.clear();
    }
    while (current.cursor < complete) {
      const start = current.cursor;
      const end = start + WINDOW;
      current.cursor = end;
      const summary = summarize(current.counts.get(start) ?? createWindowStats());
      current.counts.delete(start);
      const peak = detectPeak(summary, current.baseline, threshold());
      current.baseline = [...current.baseline.slice(-7), summary];
      const found = !!peak && end - current.lastPeak >= 40000;
      feed.windows = [...feed.windows, { start, end, ...summary, streamId: stream.id, peak: found }].slice(-180);
      let clip;
      // A peak below the minimum score is still marked on the window but never becomes a clip.
      if (found && peak.score >= minScore()) {
        current.lastPeak = end;
        const started = Date.parse(stream.started_at);
        clip = { id: nextId(), index: Math.floor(end / 1000), start: Math.max(0, Math.floor((start - started) / 1000) - 20),
          end: Math.max(0, Math.floor((end - started) / 1000)), pivot: Math.max(0, ((start + end) / 2 - started) / 1000),
          detectedAt: new Date(end).toISOString(), streamId: stream.id, source: 'youtube',
          channel: stream.channel, sourceUrl: stream.url, chatTopics: mergeTopics(current.baseline.slice(-3)), ...peak };
        feed.clips.push(clip);
      }
      persist(feed);
      if (clip) onPeak(clip, stream);
    }
  }

  async function poll(current) {
    let delay = 20000;
    try {
      if (!current.videoId && Date.now() >= current.discoverAfter) {
        if (!current.channelId) {
          const result = await api(current, 'channels', { part: 'id', forHandle: target.value });
          if (!result.items?.[0]) throw Object.assign(new Error('Canal do YouTube não encontrado.'), { permanent: true });
          current.channelId = result.items[0].id;
        }
        await discover(current);
      }
      if (current.videoId && Date.now() >= current.checkAfter) {
        const { items } = await api(current, 'videos', { part: 'snippet,liveStreamingDetails', id: current.videoId });
        if (session !== current) return;
        const video = items?.[0];
        const live = video?.liveStreamingDetails;
        const stream = live?.actualStartTime && !live.actualEndTime ? {
          id: streamKey('youtube:' + video.id), started_at: live.actualStartTime, game_name: video.snippet?.title,
          channel: video.snippet?.channelTitle || target.label, url: 'https://www.youtube.com/watch?v=' + video.id,
          thumbnail: video.snippet?.thumbnails?.medium?.url, viewer_count: Number(live.concurrentViewers) || undefined,
        } : null;
        updateStream(current, stream);
        if (!stream && target.type !== 'video') current.videoId = undefined;
        current.chatId = stream && live.activeLiveChatId;
        current.checkAfter = Date.now() + 30000;
      }
      if (session !== current) return;
      status = 'connected';
      error = '';
      if (!current.stream || !current.chatId) {
        current.chat = current.stream ? 'unavailable' : 'waiting';
        return;
      }
      if (quota && !quota.allows(CHAT_COST, CHAT_RESERVE)) {
        // Chat stops first; the reserve keeps discovery and live checks running until the reset.
        current.chat = 'quota';
        current.page = undefined;
        delay = 60000;
        return;
      }
      const result = await api(current, 'liveChat/messages', { liveChatId: current.chatId, part: 'id,snippet',
        ...(current.page ? { pageToken: current.page } : {}), maxResults: '2000' });
      if (session !== current) return;
      delay = Math.max(chatFloor, Number(result.pollingIntervalMillis) || 5000);
      if (result.offlineAt) {
        updateStream(current, null);
        if (target.type !== 'video') current.videoId = undefined;
        return;
      }
      if (current.page) {
        for (const item of result.items ?? []) {
          if (item.snippet?.type !== 'textMessageEvent') continue;
          const bucket = Math.floor(Date.parse(item.snippet.publishedAt) / WINDOW) * WINDOW;
          if (!Number.isFinite(bucket) || bucket < current.cursor || bucket > Date.now() + WINDOW ||
              !item.id || current.seen.has(item.id)) continue;
          current.seen.add(item.id);
          if (current.seen.size > 12000) current.seen.delete(current.seen.values().next().value);
          if (!current.counts.has(bucket)) current.counts.set(bucket, createWindowStats());
          addMessage(current.counts.get(bucket), { authorId: item.snippet.authorChannelId, text: item.snippet.displayMessage });
        }
        consume(current);
      }
      current.page = result.nextPageToken;
      current.chat = 'receiving';
    } catch (failure) {
      if (session !== current) return;
      if (failure.reason === 'liveChatEnded' || failure.reason === 'liveChatDisabled' || failure.reason === 'liveChatNotFound') {
        current.chat = 'unavailable';
        current.chatId = undefined;
        current.page = undefined;
        return;
      }
      if (failure.status === 401 || failure.status === 403 && !['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(failure.reason) ||
          failure.permanent) {
        stop();
        status = 'error';
      } else {
        status = 'reconnecting';
        delay = failure.status === 403 || failure.status === 429 ? 60000 : 15000;
      }
      error = failure.status === 401 ? (current.getToken ? 'O Google recusou o login do YouTube. Conecte o canal de novo em Contas.'
        : 'O token do YouTube expirou ou foi rejeitado.') :
        failure.status === 403 && status === 'error' ? 'A credencial do YouTube não tem acesso à API ou ao chat.' :
        failure.message === 'fetch failed' || failure.name === 'TimeoutError' ? 'Sem resposta da API do YouTube.' : failure.message;
    } finally {
      if (session === current) current.timer = setTimeout(() => poll(current), delay);
    }
  }

  function start(credentials) {
    stop();
    const current = { ...credentials, controller: new AbortController(),
      videoId: target.type === 'video' ? target.value : undefined,
      channelId: target.type === 'id' ? target.value : undefined, discoverAfter: 0, checkAfter: 0 };
    session = current;
    status = 'connecting';
    void poll(current);
  }

  return { start, stop, snapshot };
}

module.exports = { createYoutubeMonitor, youtubeTarget };
