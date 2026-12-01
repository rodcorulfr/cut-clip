'use strict';

const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

// Channel metrics for the agents (decision D12). YouTube Analytics API v2 reports.query:
// https://developers.google.com/youtube/analytics/reference/reports/query (dates are Pacific, YYYY-MM-DD).
// Needs the yt-analytics.readonly scope and the "YouTube Analytics API" enabled in the Google Cloud project.
// Each report runs on its own: one refused report is kept as an error and the others still arrive.
const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const DATA = 'https://www.googleapis.com/youtube/v3/';
const DOC = 'youtube-metrics';
const EVERY = 6 * 3600000;          // full collection every 6 hours; Analytics lags behind by a day or more anyway
const RETENTION_EVERY = 24 * 3600000;
const RETENTION_DAYS = 30;          // retention curve for Shorts published in the last 30 days
const DAILY_DAYS = 90;
const SINCE = '2026-01-01';         // before the channel existed; totals per video cover its whole life

const CORE = 'views,engagedViews,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained,subscribersLost';
const VIDEO = 'views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained,subscribersLost';

const pacificDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(time);

// Rows as objects keyed by column name.
function table(data) {
  const names = (data.columnHeaders ?? []).map(column => column.name);
  return (data.rows ?? []).map(row => Object.fromEntries(row.map((value, index) => [names[index], value])));
}

function reportsFor(today) {
  const from = pacificDay(Date.parse(today) - DAILY_DAYS * 86400000);
  return {
    totals: { startDate: SINCE, endDate: today, metrics: CORE },
    daily: { startDate: from, endDate: today, metrics: CORE, dimensions: 'day,creatorContentType', sort: 'day' },
    videos: { startDate: SINCE, endDate: today, metrics: VIDEO, dimensions: 'video', sort: '-views', maxResults: 200 },
    traffic: { startDate: from, endDate: today, metrics: 'views,engagedViews,estimatedMinutesWatched', dimensions: 'insightTrafficSourceType' },
    trafficDaily: { startDate: from, endDate: today, metrics: 'views,engagedViews', dimensions: 'day,insightTrafficSourceType', sort: 'day' },
    subscribed: { startDate: from, endDate: today, metrics: 'views,estimatedMinutesWatched,averageViewDuration', dimensions: 'subscribedStatus' },
    demographics: { startDate: from, endDate: today, metrics: 'viewerPercentage', dimensions: 'ageGroup,gender' },
    countries: { startDate: from, endDate: today, metrics: 'views,estimatedMinutesWatched', dimensions: 'country', sort: '-views', maxResults: 25 },
    devices: { startDate: from, endDate: today, metrics: 'views,estimatedMinutesWatched', dimensions: 'deviceType' },
    sharing: { startDate: from, endDate: today, metrics: 'shares', dimensions: 'sharingService', sort: '-shares' },
  };
}

function createChannelMetrics({ token, read, write, publications = () => [], folder, fetcher = fetch, now = Date.now, report = console.error }) {
  let busy;

  async function get(url) {
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = data.error?.errors?.[0]?.reason ?? data.error?.status ?? '';
      const message = response.status === 403 && /insufficient|PERMISSION/i.test(`${reason} ${data.error?.message ?? ''}`)
        ? 'Sem permissão de Analytics. Ative a YouTube Analytics API no Google Cloud e conecte o canal de novo em Contas.'
        : `HTTP ${response.status}${reason ? ` (${reason})` : ''}: ${data.error?.message ?? 'erro'}`;
      throw Object.assign(new Error(message), { status: response.status, reason });
    }
    return data;
  }
  const query = params => get(`${ANALYTICS}?${new URLSearchParams({ ids: 'channel==MINE', ...params })}`).then(table);

  // Joins each video with what Cut Clip knows about it: clip, title, slot, interval since the previous Short, platform.
  function joined(videos) {
    const byVideo = new Map(publications().filter(row => row.video_id).map(row => [row.video_id, row]));
    return videos.map(item => {
      const row = byVideo.get(item.video);
      return row ? { ...item, clipId: row.clip_id, title: row.payload?.title, channel: row.payload?.channel, status: row.status,
        slotAt: row.slot_at ? new Date(row.slot_at).toISOString() : null, gapMinutes: row.payload?.gap ?? null,
        views1h: row.payload?.views1h ?? null, views24h: row.payload?.views24h ?? null, views7d: row.payload?.views7d ?? null,
        engagedShare: item.views ? Math.round((item.engagedViews / item.views) * 1000) / 1000 : null } : item;
    });
  }

  async function collect({ force = false } = {}) {
    const previous = read(DOC)?.data ?? {};
    const current = now();
    if (!force && previous.collectedAt && current - Date.parse(previous.collectedAt) < EVERY) return previous;
    const today = pacificDay(current);
    const next = { collectedAt: new Date(current).toISOString(), periodDays: DAILY_DAYS, errors: {}, retention: previous.retention ?? {} };
    try {
      const data = await get(`${DATA}channels?part=snippet,statistics,contentDetails&mine=true`);
      const item = data.items?.[0];
      next.channel = item && { id: item.id, title: item.snippet?.title, createdAt: item.snippet?.publishedAt,
        subscribers: Number(item.statistics?.subscriberCount ?? 0), views: Number(item.statistics?.viewCount ?? 0),
        videos: Number(item.statistics?.videoCount ?? 0), hiddenSubscribers: Boolean(item.statistics?.hiddenSubscriberCount) };
    } catch (error) { next.errors.channel = error.message; }
    // API off in the Cloud project or scope missing: every report would fail the same way, so the rest is skipped.
    let blocked;
    for (const [name, params] of Object.entries(reportsFor(today))) {
      if (blocked) { next[name] = previous[name] ?? []; continue; }
      try { next[name] = await query(params); }
      catch (error) {
        next[name] = previous[name] ?? [];
        if (error.status === 403) { blocked = error.message; next.errors.analytics = error.message; }
        else next.errors[name] = error.message;
      }
    }
    if (Array.isArray(next.totals)) next.totals = next.totals[0] ?? {};
    next.videos = joined(next.videos ?? []);
    // Retention curves of recent Shorts: one call per video (the report takes a single video id), at most once a day each.
    const recent = publications().filter(row => row.video_id && row.status === 'publicado' && row.slot_at && current - row.slot_at < RETENTION_DAYS * 86400000);
    for (const row of blocked ? [] : recent) {
      const known = next.retention[row.video_id];
      // An empty curve (Analytics still processing) is asked again on the next run, not a day later.
      if (known?.points?.length && current - Date.parse(known.at) < RETENTION_EVERY) continue;
      try {
        const points = await query({ startDate: SINCE, endDate: today, filters: `video==${row.video_id}`, dimensions: 'elapsedVideoTimeRatio',
          metrics: 'audienceWatchRatio,relativeRetentionPerformance' });
        next.retention[row.video_id] = { at: new Date(current).toISOString(), clipId: row.clip_id, title: row.payload?.title, points };
      } catch (error) { next.errors[`retention:${row.video_id}`] = error.message; }
    }
    if (!blocked) for (const id of Object.keys(next.retention)) if (!recent.some(row => row.video_id === id)) delete next.retention[id];
    write(DOC, JSON.stringify(next));
    // Plain file for the agents (analista-dados, estrategista-viral): read with any tool, no API call.
    if (folder) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, 'youtube.json'), JSON.stringify(next, null, 2));
    }
    return next;
  }

  function tick(options) {
    busy ??= collect(options).catch(error => { report(`Métricas do YouTube: ${error.message}`); throw error; }).finally(() => { busy = undefined; });
    return busy;
  }

  return { tick, snapshot: () => read(DOC)?.data ?? null };
}

module.exports = { createChannelMetrics, reportsFor, table, DOC };
