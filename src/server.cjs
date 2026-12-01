'use strict';

const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { readFileSync, mkdirSync, existsSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { ROOT, RUNTIME, DATA, PUBLIC, SCRIPTS } = require('./paths.cjs');
const { createTwitchMonitor } = require('./monitors/twitch.cjs');
const { createKickMonitor, kickConfig } = require('./monitors/kick.cjs');
const { createYoutubeMonitor } = require('./monitors/youtube.cjs');
const { createLocalKick } = require('./kick/kick-local.cjs');
const { createCredentials } = require('./credentials.cjs');
const { createTwitchTokens } = require('./monitors/twitch-token.cjs');
const { createYoutubeAuth } = require('./publish/youtube-auth.cjs');
const { createYoutubeApi } = require('./publish/youtube-api.cjs');
const { createChannelMetrics } = require('./publish/youtube-metrics.cjs');
const { createTiktokAuth, REDIRECT_URI: TIKTOK_REDIRECT } = require('./publish/tiktok-auth.cjs');
const { createTiktokApi } = require('./publish/tiktok-api.cjs');
const { createTiktokPublisher } = require('./publish/tiktok.cjs');
const { createInstagramAuth, REDIRECT_URI: INSTAGRAM_REDIRECT } = require('./publish/instagram-auth.cjs');
const { createInstagramApi } = require('./publish/instagram-api.cjs');
const { createInstagramPublisher } = require('./publish/instagram.cjs');
const { createPublisher } = require('./publish/scheduler.cjs');
const { createNiches } = require('./niches.cjs');
const { backupDatabase } = require('./backup.cjs');
const { createBrands, principalAccount } = require('./brands.cjs');
const { createUploadGate } = require('./publish/upload-gate.cjs');
const { createPreparation } = require('./media/preparation.cjs');
const { createLiveCapture } = require('./capture/live-capture.cjs');
const { validCamera, modelFile } = require('./media/prepare-media.cjs');
const { createVodImporter } = require('./vod/vod-import.cjs');
const { mediaFolder, requestMove, applyPending } = require('./media-folder.cjs');

const HOST = '127.0.0.1';
const PORTS = [4173, 4174, 4175, 4176, 4177];
const WORKSPACE_ID = createHash('sha256').update(ROOT.toLowerCase()).digest('hex');
const staticFiles = {
  '/': [path.join(PUBLIC, 'index.html'), 'text/html'],
  '/index.html': [path.join(PUBLIC, 'index.html'), 'text/html'],
  '/styles.css': [path.join(PUBLIC, 'styles.css'), 'text/css'],
  '/app.js': [path.join(PUBLIC, 'app.js'), 'text/javascript'],
  '/detector.js': [path.join(__dirname, 'monitors', 'detector.js'), 'text/javascript'],
  '/editor.js': [path.join(PUBLIC, 'editor.js'), 'text/javascript'],
  '/cut-clip.ico': [path.join(PUBLIC, 'cut-clip.ico'), 'image/x-icon'],
};

function createApplication({ database, origin, dataDirectory = DATA, mediaDirectory = dataDirectory,
  createMonitor = createTwitchMonitor, createKick = createKickMonitor, createYoutube = createYoutubeMonitor,
  createCapture = createLiveCapture, localKick, credentials, onServerControl, openExternal }) {
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS documents (
      name TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1,
      body TEXT NOT NULL
    );
  `);
  const select = database.prepare('SELECT revision, body FROM documents WHERE name = ?');
  const write = database.prepare(`INSERT INTO documents (name, body) VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET body=excluded.body, revision=documents.revision+1`);
  const read = (name, fallback) => {
    const document = select.get(name);
    return document ? { revision: document.revision, data: JSON.parse(document.body) } : fallback;
  };
  const workspace = () => read('workspace', { revision: 0, data: null });
  const capture = createCapture({ dataDirectory: mediaDirectory });
  const twitchFeed = read('twitch')?.data ?? { windows: [], clips: [] };
  const kickFeed = read('kick')?.data ?? { windows: [], clips: [] };
  const allHistoricalIds = [...twitchFeed.clips, ...kickFeed.clips].map(clip => clip.id);
  let lastId = allHistoricalIds.reduce((lowest, id) => Math.min(lowest, id), 0);
  let activeSource = 'twitch';
  let serverAction;
  const capturePeak = (clip, stream) => prep.capturePeak(clip, {
    topic: stream?.game_name,
    camera: read(clip.source === 'kick' ? 'kick-camera-mode' : 'live-camera-mode')?.data,
    capture: capture.request,
  });
  // User-tunable parameters (Configurações > Parâmetros). Add new ones to PARAMETERS with a default and a validator.
  const PARAMETERS = {
    minScore: { fallback: 80, valid: value => Number.isInteger(value) && value >= 0 && value <= 100 },
  };
  // Per Brand (D13): a Brand without its own values uses the Principal ones.
  const parameters = (brandId = 'principal') => {
    const saved = { ...(read('parameters')?.data ?? {}), ...(brandId === 'principal' ? {} : read(`parameters:${brandId}`)?.data ?? {}) };
    return Object.fromEntries(Object.entries(PARAMETERS).map(([name, { fallback, valid }]) =>
      [name, valid(saved[name]) ? saved[name] : fallback]));
  };
  const monitorOptions = {
    threshold: () => workspace().data?.threshold ?? 3,
    minScore: () => parameters().minScore,
    nextId: () => --lastId,
    onStream: capture.setStream,
    onPeak: capturePeak,
  };
  const twitchTokens = credentials && createTwitchTokens({ credentials });
  const twitchMonitor = options => createMonitor({ ...options, renewToken: twitchTokens?.renew });
  const twitch = twitchMonitor({ ...monitorOptions, feed: twitchFeed,
    persist: feed => write.run('twitch', JSON.stringify(feed)) });
  const kick = createKick({ ...monitorOptions, feed: kickFeed,
    persist: feed => write.run('kick', JSON.stringify(feed)) });
  const activeMonitor = () => activeSource === 'kick' ? kick : twitch;
  const niches = createNiches({ read, write: (name, data) => write.run(name, data),
    captureFactory: () => createCapture({ dataDirectory: mediaDirectory }),
    monitors: { twitch: twitchMonitor, kick: createKick, youtube: createYoutube },
    threshold: monitorOptions.threshold, minScore: profileId => parameters(profileId).minScore, nextId: monitorOptions.nextId,
    // youtubeAuth is created below; it is only called once a channel connects.
    youtubeToken: credentials ? force => youtubeAuth.accessToken(force) : undefined,
    onPeak: (clip, stream, channel, channelCapture) => prep.capturePeak(clip, {
      topic: stream?.game_name || '', camera: channel.camera, capture: channelCapture.request,
    }),
  });
  for (const clip of niches.clips()) lastId = Math.min(lastId, clip.id);
  // Brands (D13): publishing accounts per niche profile. Phase 1 only records them; routing comes in phase 2.
  const brands = createBrands({ read, write: (name, data) => write.run(name, data), profiles: () => niches.snapshot() });
  // Brand chosen by hand for a clip (D13), over the Brand of the channel that caught it. Clips no Brand watches
  // (loose Twitch/Kick, imported VODs) start in Principal and can be moved.
  const clipBrands = () => read('clip-brands')?.data ?? {};
  const withBrands = clips => { const chosen = clipBrands(); return clips.map(clip => chosen[clip.id] ? { ...clip, brandId: chosen[clip.id] } : clip); };
  const allLiveClips = () => withBrands([...twitch.snapshot().clips, ...kick.snapshot().clips, ...niches.clips(), ...prep.markers()]);
  // Channels the user left connected are reconnected on the next start with the saved credentials.
  const activeStatuses = ['connecting', 'connected', 'reconnecting'];
  function rememberConnected() {
    const active = niches.snapshot().flatMap(profile => profile.channels
      .filter(channel => activeStatuses.includes(channel.status)).map(channel => ({ profileId: profile.id, channelId: channel.id })));
    write.run('niche-connected', JSON.stringify(active));
  }
  async function restoreConnected() {
    if (!credentials) return;
    const saved = await credentials.all();
    const managed = new Set(managedChannels().map(entry => entry.channelId));
    const profiles = niches.snapshot();
    for (const { profileId, channelId } of read('niche-connected')?.data ?? []) {
      const channel = profiles.find(profile => profile.id === profileId)?.channels.find(item => item.id === channelId);
      if (!channel || channel.status !== 'disconnected' || managed.has(channelId)) continue;
      try {
        niches.connect(profileId, channelId, { twitchToken: saved.twitchToken, youtubeKey: saved.youtubeKey,
          youtubeOAuth: saved.youtubeOAuth, youtubeLogin: Boolean(saved.youtubeRefreshToken), kickRelay: saved.kickRelay, kickKey: saved.kickKey });
      } catch (error) {
        console.error(`Não foi possível reconectar ${channel.target.label}: ${error.message}`);
      }
    }
  }
  const managedChannels = () => read('kick-local-channels')?.data ?? [];
  const saveManagedChannels = channels => write.run('kick-local-channels', JSON.stringify(channels));
  // Kick channels the user disconnected by hand; automatic mode leaves them alone.
  const kickOptedOut = () => new Set(read('kick-auto-off')?.data ?? []);
  const saveKickOptedOut = set => write.run('kick-auto-off', JSON.stringify([...set]));
  function restoreKickChannels() {
    if (!localKick?.snapshot().relayReady) return;
    const { relay, key } = localKick.credentials();
    const off = kickOptedOut();
    const managed = managedChannels();
    let added = false;
    // Automatic mode: every Kick channel in any niche is watched through the local receiver.
    for (const profile of niches.snapshot()) {
      for (const channel of profile.channels) {
        if (channel.platform !== 'kick' || off.has(channel.id) || channel.status !== 'disconnected') continue;
        try {
          niches.connect(profile.id, channel.id, { kickRelay: relay, kickKey: key });
        } catch (error) {
          console.error(`Não foi possível conectar ${channel.id} na Kick: ${error.message}`);
          continue;
        }
        if (!managed.some(entry => entry.channelId === channel.id)) {
          managed.push({ profileId: profile.id, channelId: channel.id });
          added = true;
        }
      }
    }
    if (added) saveManagedChannels(managed);
  }
  const decisions = () => workspace().data?.liveDecisions ?? {};
  const reviewedClips = () => {
    const statuses = decisions();
    return allLiveClips().map(clip => ({ ...clip, status: statuses[clip.id] ?? 'pending' }));
  };
  let publisher;
  const prep = createPreparation({ database, dataDirectory: mediaDirectory, getClips: reviewedClips, onShortReady: () => tickAll() });
  // Clips made from imported VODs share the id sequence with the live ones.
  for (const clip of prep.markers()) lastId = Math.min(lastId, clip.id);
  const vod = createVodImporter({ database, dataDirectory: mediaDirectory, prep, nextId: monitorOptions.nextId, fullScan: true });
  const youtubeAuth = credentials && createYoutubeAuth({ credentials });
  // One publisher per YouTube account of a Brand (D13), sharing the hub upload gate (rules G1 to G4).
  // `publisher` stays the Principal account's, used by the routes that are not per account yet (phase 3).
  const gate = createUploadGate({ read, write: (name, data) => write.run(name, data) });
  const publishers = new Map();
  const youtubeAuths = new Map();
  const oauthAccounts = new Map(); // OAuth state -> account that started the login
  function addPublisher(account) {
    const auth = account.id === principalAccount('youtube') ? youtubeAuth : createYoutubeAuth({ credentials, accountId: account.id });
    youtubeAuths.set(account.id, auth);
    const created = createPublisher({ database, auth, getClips: reviewedClips, accountId: account.id, gate,
      owns: clip => brands.accountFor(clip, 'youtube')?.id === account.id, accountState: () => brands.get(account.id)?.state,
      warmup: time => brands.warmup(account.id, time),
      api: createYoutubeApi({ token: auth.accessToken }), jobFor: prep.job, shortFile: prep.shortFile, longFile: prep.longFile,
      read, write: (name, data) => write.run(name, data),
      // A clip that automatic Instagram posting still needs keeps its video; cleanup purges it once Instagram is settled.
      onConfirmed: id => { if (!reserved(id)) void prep.purgeMedia(id).catch(error => console.error('Limpeza do corte enviado:', error.message)); } });
    publishers.set(account.id, created);
    return created;
  }
  const syncPublishers = () => {
    if (!youtubeAuth) return;
    for (const account of brands.list()) if (account.platform === 'youtube' && !publishers.has(account.id)) addPublisher(account);
  };
  syncPublishers();
  publisher = publishers.get(principalAccount('youtube'));
  const allPublishers = () => [...publishers.values()];
  const tickAll = () => { for (const item of allPublishers()) void item.tick(); };
  const allPublications = () => allPublishers().flatMap(item => item.list());
  // The publisher holding a live record of the clip (on its way, on YouTube or cleaned up there), otherwise the one of
  // the clip's Brand: a canceled or failed record elsewhere does not pull a new attempt back to the old channel.
  const HELD = ['planejado', 'enviando', 'agendado', 'teste', 'publicado', 'travado', 'privado', 'excluido'];
  const publisherOf = (id, clip) => allPublishers().find(item => item.list().some(row => row.clip_id === id && HELD.includes(row.status))) ??
    (clip ? publishers.get(brands.accountFor(clip, 'youtube')?.id) : undefined) ??
    allPublishers().find(item => item.list().some(row => row.clip_id === id)) ?? publisher;
  // Decision D11: a Short on YouTube keeps its local video until Instagram and TikTok (public post) are settled for it,
  // so the clips scheduled now are still there when those accounts can publish.
  const settledOn = (name, clipId, publicOnly) => (read(name)?.data?.posts ?? []).some(post => post.clipId === clipId &&
    !['enviando', 'processando'].includes(post.status) && (!publicOnly || post.privacy !== 'SELF_ONLY'));
  // Instagram and TikTok are one account each, owned by one Brand (D13): they only see that Brand's clips and follow
  // that Brand's YouTube channel. A clip whose Brand has no such account is not held for it.
  const ownerOf = platform => brands.brandOfAccount(principalAccount(platform));
  // The YouTube account they follow is the one that publishes the owner Brand's clips: its own channel or, without one,
  // the Principal channel (D15). They see every clip that goes out through that account, whatever its Brand.
  const followedYoutube = platform => brands.forBrand(ownerOf(platform), 'youtube') ?? brands.forBrand('principal', 'youtube');
  const goesWith = (clip, platform) => brands.accountFor(clip, 'youtube')?.id === followedYoutube(platform)?.id;
  const clipsOf = platform => () => reviewedClips().filter(clip => goesWith(clip, platform));
  const waitsFor = (clipId, platform) => {
    const clip = reviewedClips().find(item => item.id === clipId);
    return !clip || goesWith(clip, platform);
  };
  const reserved = clipId => Boolean(instagram?.holds(clipId)) || (waitsFor(clipId, 'instagram') && !settledOn('instagram-posts', clipId)) ||
    (waitsFor(clipId, 'tiktok') && !settledOn('tiktok-posts', clipId, true));
  const instagramAuth = credentials && createInstagramAuth({ credentials });
  const instagram = instagramAuth && createInstagramPublisher({ auth: instagramAuth, api: createInstagramApi({ token: instagramAuth.accessToken, userId: () => instagramAuth.userId().catch(() => undefined) }),
    read, write: (name, data) => write.run(name, data), getClips: clipsOf('instagram'), jobFor: prep.job, shortFile: prep.shortFile,
    following: () => {
      const mine = new Set(clipsOf('instagram')().map(clip => clip.id));
      return [...(publishers.get(followedYoutube('instagram')?.id)?.confirmed() ?? [])].reverse().filter(id => mine.has(id));
    } });
  const tiktokAuth = credentials && createTiktokAuth({ credentials });
  const tiktok = tiktokAuth && createTiktokPublisher({ auth: tiktokAuth, api: createTiktokApi({ token: tiktokAuth.accessToken }),
    read, write: (name, data) => write.run(name, data), getClips: clipsOf('tiktok'), jobFor: prep.job, shortFile: prep.shortFile });
  const metrics = youtubeAuth && createChannelMetrics({ token: youtubeAuth.accessToken, read, write: (name, data) => write.run(name, data),
    publications: () => publisher?.list() ?? [], folder: path.join(dataDirectory, 'metricas') });
  let metricsTimer;
  let publishTimer;
  let instagramTimer;
  let cleanupTimer;
  let kickTimer;

  // Housekeeping every minute: clips rejected more than 10 minutes ago are deleted for good (the 10 minutes
  // allow undoing a rejection), and clips YouTube already holds lose their local videos.
  const REJECT_GRACE = 10 * 60000;
  async function cleanup() {
    const data = workspace().data;
    const rejectedAt = data?.rejectedAt ?? {};
    // Clips rejected before this rule have no time: the 10 minutes start now.
    const untimed = [...Object.entries(data?.liveDecisions ?? {}),
      ...(data?.clips ?? []).map(clip => [String(clip.id), clip.status])].filter(([id, status]) => status === 'rejected' && !rejectedAt[id]);
    if (untimed.length) {
      const next = structuredClone(data);
      next.rejectedAt = { ...rejectedAt, ...Object.fromEntries(untimed.map(([id]) => [id, new Date().toISOString()])) };
      write.run('workspace', JSON.stringify(next));
      return;
    }
    for (const [id, status] of Object.entries(data?.liveDecisions ?? {})) {
      const at = Date.parse(rejectedAt[id]);
      if (status !== 'rejected' || !Number.isFinite(at) || Date.now() - at < REJECT_GRACE) continue;
      const clipId = Number(id);
      for (const item of allPublishers()) {
        const post = item.list().find(row => row.clip_id === clipId);
        if (post && ['planejado', 'agendado', 'teste'].includes(post.status)) await item.veto(clipId).catch(() => {});
      }
      await removeClip(clipId);
      const current = workspace();
      const next = structuredClone(current.data);
      delete next.liveDecisions[id];
      delete next.rejectedAt?.[id];
      write.run('workspace', JSON.stringify(next));
    }
    // Clips kept in the workspace itself (imported or simulated) leave the database 10 minutes after rejection too.
    const expired = (data?.clips ?? []).filter(clip => clip.status === 'rejected' &&
      Date.now() - Date.parse(rejectedAt[String(clip.id)]) >= REJECT_GRACE);
    if (expired.length) {
      for (const clip of expired) await removeClip(clip.id).catch(error => console.error('Exclusão do corte reprovado:', error.message));
      const next = structuredClone(workspace().data);
      const gone = new Set(expired.map(clip => clip.id));
      next.clips = next.clips.filter(clip => !gone.has(clip.id));
      next.slots = (next.slots ?? []).filter(slot => !gone.has(slot.clipId));
      for (const clip of expired) delete next.rejectedAt?.[String(clip.id)];
      write.run('workspace', JSON.stringify(next));
    }
    for (const id of allPublishers().flatMap(item => item.confirmed())) if (!reserved(id)) await prep.purgeMedia(id);
  }
  const twitchSnapshot = () => {
    const snapshot = twitch.snapshot();
    return { ...snapshot, capture: activeSource === 'twitch' ? capture.snapshot() : { state: 'idle' }, camera: read('live-camera-mode')?.data ?? 'auto',
      whisperModel: existsSync(modelFile()),
      clips: withBrands([...snapshot.clips, ...prep.markers()]), clipBrands: clipBrands() };
  };
  const monitoringSnapshot = () => {
    const snapshot = activeMonitor().snapshot();
    return { ...snapshot, source: activeSource, capture: capture.snapshot(),
      camera: read('live-camera-mode')?.data ?? 'auto', kickCamera: read('kick-camera-mode')?.data ?? 'auto',
      kickConfig: read('kick-config')?.data, kickLocal: localKick?.snapshot(), whisperModel: existsSync(modelFile()), clips: allLiveClips(), clipBrands: clipBrands(),
      windows: [...twitch.snapshot().windows, ...kick.snapshot().windows] };
  };

  function json(response, status, data) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }

  async function body(request) {
    if (!request.headers['content-type']?.startsWith('application/json')) throw new Error('Envie dados em JSON.');
    const parts = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) throw new Error('O tamanho da solicitação excede o limite.');
      parts.push(chunk);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }

  const filled = value => typeof value === 'string' && value.trim() !== '';
  // Fills blank connection fields with the credentials saved in Credenciais.
  async function withSaved(values, names) {
    if (!credentials) return values;
    const saved = await credentials.all();
    const result = { ...values };
    for (const name of names) if (!filled(result[name]) && saved[name]) result[name] = saved[name];
    return result;
  }
  // Saves the fields the user typed when "Salvar em Credenciais" is checked.
  // A failed save never blocks the connection that already started.
  async function remember(values, names) {
    if (!credentials || values?.remember !== 'on') return;
    const typed = Object.fromEntries(names.filter(name => filled(values[name])).map(name => [name, values[name]]));
    if (Object.keys(typed).length) {
      await credentials.save(typed).catch(error => console.error('Não foi possível salvar as credenciais:', error.message));
    }
  }
  const kickLocalSecrets = () => localKick?.secrets?.();

  async function credentialRoutes(request, response, route) {
    if (!credentials) return json(response, 404, { error: 'Endereço desconhecido.' });
    if (request.method === 'GET' && route === '/api/credentials') {
      const kick = kickLocalSecrets();
      const mask = value => value ? { saved: true, hint: value.length > 8 ? '••••' + value.slice(-4) : '••••' } : { saved: false };
      const saved = await credentials.summary();
      saved.youtubeRefreshToken = { saved: saved.youtubeRefreshToken.saved };
      if (saved.tiktokRefreshToken) saved.tiktokRefreshToken = { saved: saved.tiktokRefreshToken.saved };
      if (saved.instagramToken) saved.instagramToken = { saved: saved.instagramToken.saved };
      return json(response, 200, { saved, kickLocal: kick ? {
        clientId: mask(kick.clientId), clientSecret: mask(kick.clientSecret), accessKey: mask(kick.accessKey),
        tunnelToken: mask(kick.tunnelToken), publicOrigin: kick.publicOrigin, webhook: localKick.snapshot().webhook,
      } : undefined });
    }
    // Plain values only leave the server for the local panel itself.
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local para gerenciar credenciais.' });
    try {
      if (request.method === 'POST' && route === '/api/credentials/reveal') {
        const { name } = await body(request) ?? {};
        const kick = typeof name === 'string' && name.startsWith('kickLocal.') ? kickLocalSecrets() : undefined;
        const field = kick && name.slice('kickLocal.'.length);
        // The YouTube refresh token never leaves the vault.
        const value = kick ? (['clientId', 'clientSecret', 'accessKey', 'tunnelToken'].includes(field) ? kick[field] : undefined)
          : ['youtubeRefreshToken', 'tiktokRefreshToken', 'instagramToken'].includes(name) ? undefined : await credentials.get(name);
        if (!value) return json(response, 404, { error: 'Credencial não salva.' });
        return json(response, 200, { value });
      }
      if (request.method === 'PUT' && route === '/api/credentials') {
        const input = await body(request);
        await credentials.save(input);
        // A newly pasted Instagram token starts its 60-day count from now.
        if (input?.instagramToken) { await credentials.remove('instagramTokenAt').catch(() => {}); instagram?.forget(); }
        return json(response, 200, { saved: await credentials.summary() });
      }
      const removal = route.match(/^\/api\/credentials\/([a-zA-Z]+)$/);
      if (request.method === 'DELETE' && removal) {
        await credentials.remove(removal[1]);
        return json(response, 200, { saved: await credentials.summary() });
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      return json(response, 400, { error: error.message });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  function page(response, status, title, message) {
    response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    const escape = value => String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
    response.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Cut Clip</title>
      <body style="font-family:Segoe UI,sans-serif;background:#101114;color:#f3f3f6;display:grid;place-items:center;min-height:90vh">
      <main style="max-width:420px;text-align:center"><h1>${escape(title)}</h1><p>${escape(message)}</p><p>Pode fechar esta janela e voltar ao Cut Clip.</p></main>`);
  }

  async function tiktokRoutes(request, response, route) {
    if (!tiktok) return json(response, 404, { error: 'A publicação no TikTok precisa do Cut Clip no Windows.' });
    if (request.method === 'GET' && route === '/oauth/tiktok/callback') {
      const query = new URL(request.url, origin).searchParams;
      try {
        if (query.get('error')) throw new Error('A autorização foi cancelada no TikTok.');
        await tiktokAuth.finish({ code: query.get('code'), state: query.get('state') });
        tiktok.forget();
        return page(response, 200, 'TikTok conectado', 'O Cut Clip já pode enviar cortes para a sua conta do TikTok.');
      } catch (error) {
        return page(response, 400, 'Não foi possível conectar', error.message);
      }
    }
    if (request.method === 'GET' && route === '/api/tiktok') {
      await tiktok.refresh();
      return json(response, 200, { ...await tiktok.status(), candidates: tiktok.candidates() });
    }
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local para controlar o TikTok.' });
    try {
      if (request.method === 'POST' && route === '/api/tiktok/connect') {
        // TikTok only accepts the redirect registered in the app, which uses port 4173.
        if (new URL(TIKTOK_REDIRECT).origin !== origin) throw new Error(`O login do TikTok só funciona com o Cut Clip na porta 4173. Feche o programa que está usando essa porta e abra o Cut Clip de novo.`);
        return json(response, 200, await tiktokAuth.begin());
      }
      if (request.method === 'DELETE' && route === '/api/tiktok') {
        await tiktokAuth.disconnect();
        tiktok.forget();
        return json(response, 200, await tiktok.status());
      }
      if (request.method === 'POST' && route === '/api/tiktok/publish') {
        const { clipId, privacy } = await body(request) ?? {};
        if (!Number.isInteger(clipId)) throw new Error('Escolha um corte.');
        if (privacy !== undefined && !['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'].includes(privacy)) throw new Error('Privacidade inválida.');
        await tiktok.publish({ clipId, privacy });
        return json(response, 200, { ...await tiktok.status(), candidates: tiktok.candidates() });
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      return json(response, 400, { error: error.message });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  async function instagramRoutes(request, response, route) {
    if (!instagram) return json(response, 404, { error: 'A publicação no Instagram precisa do Cut Clip no Windows.' });
    const full = async () => ({ ...await instagram.status(), candidates: instagram.candidates() });
    if (request.method === 'GET' && route === '/oauth/instagram/callback') {
      const query = new URL(request.url, origin).searchParams;
      try {
        if (query.get('error')) throw new Error('A autorização foi cancelada no Instagram.');
        await instagramAuth.finish({ code: query.get('code'), state: query.get('state') });
        instagram.forget();
        return page(response, 200, 'Instagram conectado', 'O Cut Clip já pode publicar Reels na sua conta do Instagram.');
      } catch (error) {
        return page(response, 400, 'Não foi possível conectar', error.message);
      }
    }
    if (request.method === 'GET' && route === '/api/instagram') {
      await instagram.refresh().catch(() => {});
      return json(response, 200, await full());
    }
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local para controlar o Instagram.' });
    try {
      if (request.method === 'POST' && route === '/api/instagram/connect') {
        const started = await instagramAuth.begin();
        if (!started.manual && new URL(INSTAGRAM_REDIRECT).origin !== origin) throw new Error('O login do Instagram só funciona com o Cut Clip na porta 4173. Feche o programa que está usando essa porta e abra o Cut Clip de novo.');
        return json(response, 200, started);
      }
      if (request.method === 'POST' && route === '/api/instagram/finish') {
        const { address } = await body(request) ?? {};
        await instagramAuth.finishPasted(address);
        instagram.forget();
        return json(response, 200, await full());
      }
      if (request.method === 'DELETE' && route === '/api/instagram') {
        await instagramAuth.disconnect();
        instagram.forget();
        return json(response, 200, await full());
      }
      if (request.method === 'PUT' && route === '/api/instagram/settings') {
        instagram.saveSettings(await body(request) ?? {});
        return json(response, 200, await full());
      }
      if (request.method === 'POST' && route === '/api/instagram/publish') {
        const { clipId } = await body(request) ?? {};
        if (!Number.isInteger(clipId)) throw new Error('Escolha um corte.');
        await instagram.publish({ clipId });
        return json(response, 200, await full());
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      return json(response, 400, { error: error.message });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  // Google revokes the whole grant of the OAuth client for a Google account, so the token is revoked at Google only when
  // no other YouTube account of the hub is connected (it may share that Google login); otherwise it is dropped locally.
  async function disconnectYoutube(accountId, auth) {
    const others = [...youtubeAuths].filter(([id]) => id !== accountId);
    const shared = (await Promise.all(others.map(([, other]) => other.connected().catch(() => false)))).some(Boolean);
    await auth.disconnect({ revoke: !shared });
  }

  // Publishing accounts of each Brand (D13, phase 3). YouTube only for now; TikTok and Instagram per Brand are phase 5.
  async function accountView(account) {
    const item = publishers.get(account.id);
    const status = item ? await item.status().catch(error => ({ error: error.message })) : null;
    // Records the channel of an account connected before D13, so the duplicate check covers it too.
    if (status?.channel?.id && !account.externalId) { try { brands.update(account.id, { externalId: status.channel.id }); } catch {} }
    return { ...account, status };
  }
  async function accountRoutes(request, response, route) {
    if (!publisher) return json(response, 404, { error: 'A publicação precisa do Cut Clip no Windows.' });
    if (request.method === 'GET' && route === '/api/accounts') {
      return json(response, 200, { accounts: await Promise.all(brands.list().map(accountView)) });
    }
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local.' });
    try {
      const brand = route.match(/^\/api\/brands\/([\w-]+)\/accounts$/);
      if (request.method === 'POST' && brand) {
        const input = await body(request) ?? {};
        if (input.platform !== 'youtube') throw new Error('Por enquanto cada Marca conecta só o YouTube.');
        const account = brands.create(brand[1], input);
        syncPublishers();
        return json(response, 201, await accountView(account));
      }
      const handOver = route.match(/^\/api\/accounts\/([\w-]+)\/brand$/);
      if (request.method === 'PUT' && handOver) {
        const target = brands.get(handOver[1]);
        if (!target || target.platform === 'youtube') throw new Error('Só contas do Instagram e do TikTok mudam de Marca por aqui.');
        const { brandId } = await body(request) ?? {};
        return json(response, 200, brands.move(target.id, brandId));
      }
      const match = route.match(/^\/api\/accounts\/([\w-]+)(?:\/(connect|connection|settings|state))?$/);
      const account = match && brands.get(match[1]);
      if (!account) return json(response, 404, { error: 'Conta não encontrada.' });
      const item = publishers.get(account.id);
      const auth = youtubeAuths.get(account.id);
      const [, , action] = match;
      if (request.method === 'POST' && action === 'connect') {
        const started = await auth.begin(`${origin}/oauth/youtube/callback`);
        oauthAccounts.set(started.state, account.id);
        return json(response, 200, started);
      }
      if (request.method === 'DELETE' && action === 'connection') {
        await disconnectYoutube(account.id, auth);
        item.forget();
        brands.update(account.id, { externalId: null });
        return json(response, 200, await accountView(brands.get(account.id)));
      }
      if (request.method === 'PUT' && action === 'settings') {
        item.saveSettings(await body(request) ?? {});
        void item.tick();
        return json(response, 200, await accountView(account));
      }
      if (request.method === 'PUT' && action === 'state') {
        const { state } = await body(request) ?? {};
        // Resuming goes back to the warm-up while its 14 days are not over.
        const resumed = account.warmupStartedAt && Date.now() - Date.parse(account.warmupStartedAt) < 14 * 86400000 ? 'aquecendo' : 'ativa';
        if (!['pausada', 'retomar'].includes(state)) throw new Error('Use pausar ou retomar.');
        brands.update(account.id, { state: state === 'pausada' ? 'pausada' : resumed });
        return json(response, 200, await accountView(brands.get(account.id)));
      }
      if (request.method === 'PATCH' && !action) {
        const { name } = await body(request) ?? {};
        return json(response, 200, await accountView(brands.update(account.id, { name })));
      }
      if (request.method === 'DELETE' && !action) {
        if (item?.list().some(row => ['planejado', 'enviando', 'agendado'].includes(row.status))) throw new Error('Cancele as publicações pendentes desta conta antes de removê-la.');
        if (await auth?.connected()) await disconnectYoutube(account.id, auth);
        brands.remove(account.id);
        publishers.delete(account.id);
        youtubeAuths.delete(account.id);
        return json(response, 200, { ok: true });
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      return json(response, 400, { error: error.message });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  async function youtubeRoutes(request, response, route) {
    if (!publisher) return json(response, 404, { error: 'A publicação no YouTube precisa do Cut Clip no Windows.' });
    if (request.method === 'GET' && route === '/oauth/youtube/callback') {
      const query = new URL(request.url, origin).searchParams;
      try {
        if (query.get('error')) throw new Error('A autorização foi cancelada no Google.');
        // The state says which Brand account started the login; none means the Principal (Destinos page).
        const accountId = oauthAccounts.get(query.get('state')) ?? principalAccount('youtube');
        oauthAccounts.delete(query.get('state'));
        const auth = youtubeAuths.get(accountId);
        const item = publishers.get(accountId);
        if (!auth || !item) throw new Error('A conta que pediu o login não existe mais.');
        await auth.finish({ code: query.get('code'), state: query.get('state') });
        item.forget();
        // The same YouTube channel cannot be two accounts of the hub: the new login is undone.
        const channel = (await item.status()).channel;
        if (channel?.id) {
          try { brands.update(accountId, { externalId: channel.id }); }
          // Local drop only: revoking at Google would also log out the account that already owns this channel.
          catch (error) { await auth.disconnect({ revoke: false }); item.forget(); throw error; }
        }
        void item.tick();
        return page(response, 200, 'Canal conectado', `O Cut Clip já pode enviar Shorts para ${channel?.title ? `o canal ${channel.title}` : 'o seu canal'}.`);
      } catch (error) {
        return page(response, 400, 'Não foi possível conectar', error.message);
      }
    }
    // ?account=<id> picks the Brand account (D13); without it, the Principal channel as before.
    const accountId = new URL(request.url, origin).searchParams.get('account') || principalAccount('youtube');
    const chosen = publishers.get(accountId);
    const chosenAuth = youtubeAuths.get(accountId);
    if (!chosen || !chosenAuth) return json(response, 404, { error: 'Conta não encontrada.' });
    if (request.method === 'GET' && route === '/api/youtube') return json(response, 200, await chosen.status());
    if (request.method === 'GET' && route === '/api/publications') return json(response, 200, { publications: allPublications() });
    if (request.method === 'GET' && route === '/api/youtube/metrics') return json(response, 200, metrics.snapshot() ?? {});
    const slots = route.match(/^\/api\/publications\/(-?\d+)\/preview$/);
    if (request.method === 'GET' && slots) {
      const clip = reviewedClips().find(item => item.id === Number(slots[1]));
      if (!clip) return json(response, 404, { error: 'Corte não encontrado.' });
      return json(response, 200, publisherOf(clip.id, clip).preview(clip));
    }
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local para controlar a publicação.' });
    try {
      if (request.method === 'POST' && route === '/api/youtube/connect') {
        const started = await chosenAuth.begin(`${origin}/oauth/youtube/callback`);
        oauthAccounts.set(started.state, accountId);
        return json(response, 200, started);
      }
      if (request.method === 'DELETE' && route === '/api/youtube') {
        await disconnectYoutube(accountId, chosenAuth);
        chosen.forget();
        try { brands.update(accountId, { externalId: null }); } catch {}
        return json(response, 200, await chosen.status());
      }
      if (request.method === 'PUT' && route === '/api/youtube') {
        chosen.saveSettings(await body(request) ?? {});
        void chosen.tick();
        return json(response, 200, await chosen.status());
      }
      if (request.method === 'POST' && route === '/api/youtube/metrics') return json(response, 200, await metrics.tick({ force: true }));
      if (request.method === 'POST' && route === '/api/publications/validate') {
        // Principal must be connected (error as before); other accounts not connected yet are skipped.
        const report = await publisher.validate();
        for (const item of allPublishers()) if (item !== publisher) report.push(...await item.validate().catch(() => []));
        return json(response, 200, { report, publications: allPublications() });
      }
      const action = route.match(/^\/api\/publications\/(-?\d+)\/(approve|veto|dismiss|hide|erase)$/);
      if (request.method === 'POST' && action) {
        const id = Number(action[1]);
        const owner = publisherOf(id, reviewedClips().find(item => item.id === id));
        if (action[2] === 'hide' || action[2] === 'erase') await owner.clean(id, action[2]);
        else if (action[2] === 'veto') await owner.veto(id);
        else if (action[2] === 'dismiss') {
          // Dismissing a failed publication deletes the clip entirely: record, files and decision.
          for (const item of allPublishers()) item.discard(id);
          await removeClip(id);
          const current = workspace();
          if (current.data) {
            const next = structuredClone(current.data);
            delete next.liveDecisions?.[id];
            delete next.rejectedAt?.[id];
            next.clips = (next.clips ?? []).filter(clip => clip.id !== id);
            next.slots = (next.slots ?? []).filter(slot => slot.clipId !== id);
            write.run('workspace', JSON.stringify(next));
          }
        }
        else {
          const clip = reviewedClips().find(item => item.id === id);
          if (!clip) throw new Error('Corte não encontrado.');
          const { at, version, horizon } = await body(request) ?? {};
          owner.approve(clip, at === undefined || at === null ? undefined : Date.parse(at), ['longo', 'curto'].includes(version) ? version : undefined,
            horizon === 'soon' ? 'soon' : 'best');
        }
        return json(response, 200, { publications: allPublications() });
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      return json(response, 400, { error: error.message });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  async function removeClip(id) {
    if (!niches.removeClip(id)) {
      for (const [name, feed] of [['twitch', twitchFeed], ['kick', kickFeed]]) {
        const index = feed.clips.findIndex(clip => clip.id === id);
        if (index >= 0) {
          feed.clips.splice(index, 1);
          write.run(name, JSON.stringify(feed));
        }
      }
    }
    await prep.removeClip(id);
  }

  // Bulk queue actions: prepare again every clip whose recording still exists; delete failed clips without one.
  async function clipRoutes(request, response, route) {
    if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local.' });
    const jobs = new Map(prep.snapshot().jobs.map(item => [item.clipId, item]));
    // Moves clips to another Brand (D13): { to, from } moves every clip of Brand `from`; { to, ids } only those.
    // Clips already sent to a YouTube account stay on it; only where new publications go changes.
    if (request.method === 'POST' && route === '/api/clips/brand') {
      const { to, from, ids } = await body(request) ?? {};
      const known = new Set(['principal', ...niches.snapshot().map(profile => profile.id)]);
      if (!known.has(to) || (from !== undefined && !known.has(from))) return json(response, 400, { error: 'Marca não encontrada.' });
      const workspaceClips = withBrands(workspace().data?.clips ?? []);
      const pool = [...allLiveClips(), ...workspaceClips];
      const picked = Array.isArray(ids) ? pool.filter(clip => ids.includes(clip.id)) : pool.filter(clip => brands.brandOf(clip) === from);
      const next = { ...clipBrands() };
      for (const clip of picked) next[clip.id] = to;
      write.run('clip-brands', JSON.stringify(next));
      tickAll();
      return json(response, 200, { moved: picked.length });
    }
    if (request.method === 'POST' && route === '/api/clips/redo-all') {
      let queued = 0;
      for (const clip of reviewedClips()) {
        const job = jobs.get(clip.id);
        if (clip.status !== 'rejected' && ['ready', 'failed'].includes(job?.status) && prep.recoverable(clip.id) && prep.retry(clip.id)) queued++;
      }
      return json(response, 200, { queued });
    }
    if (request.method === 'POST' && route === '/api/clips/cleanup') {
      const published = new Set(allPublications().filter(row => row.video_id).map(row => row.clip_id));
      let removed = 0;
      for (const clip of reviewedClips()) {
        if (jobs.get(clip.id)?.status === 'failed' && !prep.recoverable(clip.id) && !published.has(clip.id)) {
          await removeClip(clip.id);
          removed++;
        }
      }
      return json(response, 200, { removed });
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  async function handle(request, response) {
    if (request.headers.host !== new URL(origin).host || (request.headers.origin && request.headers.origin !== origin)) {
      return json(response, 403, { error: 'Abra o Cut Clip pelo endereço local.' });
    }
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https://static-cdn.jtvnw.net https://i.ytimg.com https://yt3.ggpht.com https://*.kick.com https://*.tiktokcdn.com https://*.tiktokcdn-us.com https://*.cdninstagram.com https://*.fbcdn.net; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    const route = request.url.split('?')[0];
    if (request.method === 'GET' && Object.hasOwn(staticFiles, route)) {
      const [filename, type] = staticFiles[route];
      response.writeHead(200, { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      return response.end(readFileSync(filename));
    }
    if (request.method === 'GET' && route === '/api/state') return json(response, 200, workspace());
    if (request.method === 'GET' && route === '/api/health') {
      return json(response, 200, { workspace: WORKSPACE_ID, address: origin,
        control: Boolean(onServerControl), restart: Boolean(onServerControl && process.platform === 'win32'), action: serverAction });
    }
    if (request.method === 'POST' && route === '/api/server-control' && onServerControl) {
      if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local para controlar o servidor.' });
      const { action } = await body(request) ?? {};
      if (!['stop', 'close'].includes(action) && !(action === 'restart' && process.platform === 'win32')) {
        return json(response, 400, { error: 'Comando de encerramento inválido.' });
      }
      if (serverAction) return json(response, 503, { error: 'O servidor já está encerrando.' });
      serverAction = action;
      json(response, 202, { action });
      setImmediate(() => onServerControl(action));
      return;
    }
    if (request.method === 'POST' && route === '/api/open-external') {
      // Login pages open in the user's own Chrome (already signed in), not in the app's isolated window.
      if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local.' });
      if (!openExternal) return json(response, 501, { error: 'Abrir no navegador não está disponível.' });
      const { url } = await body(request) ?? {};
      let target;
      try { target = new URL(url); } catch { return json(response, 400, { error: 'Endereço inválido.' }); }
      if (target.protocol !== 'https:' || !EXTERNAL_HOSTS.has(target.hostname)) return json(response, 400, { error: 'Endereço não permitido.' });
      try {
        await openExternal(target.href);
        return json(response, 200, { opened: true });
      } catch (error) { return json(response, 500, { error: error.message }); }
    }
    if (route === '/api/media-folder') {
      // Folder of the videos (D:\ filled up on 21/11). A change is applied at the next start, moving the files.
      if (request.method === 'GET') return json(response, 200, { ...mediaFolder(dataDirectory), active: mediaDirectory });
      if (request.method === 'PUT') {
        try { return json(response, 200, { ...requestMove(dataDirectory, (await body(request))?.folder), active: mediaDirectory }); }
        catch (error) { return json(response, 400, { error: error.message }); }
      }
    }
    if (route === '/api/parameters') {
      // ?brand=<id>: each Brand has its own parameters (D13); Principal keeps the old document.
      const brandId = new URL(request.url, origin).searchParams.get('brand') || 'principal';
      if (request.method === 'GET') return json(response, 200, parameters(brandId));
      if (request.method === 'PUT') {
        const typed = await body(request);
        const next = { ...parameters(brandId) };
        for (const [name, value] of Object.entries(typed ?? {})) {
          if (!PARAMETERS[name]?.valid(value)) return json(response, 400, { error: 'Parâmetro inválido: ' + name + '.' });
          next[name] = value;
        }
        write.run(brandId === 'principal' ? 'parameters' : `parameters:${brandId}`, JSON.stringify(next));
        return json(response, 200, next);
      }
    }
    if (route === '/api/credentials' || route.startsWith('/api/credentials/')) return credentialRoutes(request, response, route);
    if (route.startsWith('/api/clips/')) return clipRoutes(request, response, route);
    if (route === '/oauth/instagram/callback' || route === '/api/instagram' || route.startsWith('/api/instagram/')) return instagramRoutes(request, response, route);
    if (route === '/oauth/tiktok/callback' || route === '/api/tiktok' || route.startsWith('/api/tiktok/')) return tiktokRoutes(request, response, route);
    if (route === '/oauth/youtube/callback' || route === '/api/youtube' || route.startsWith('/api/youtube/') ||
        route === '/api/publications' || route.startsWith('/api/publications/')) return youtubeRoutes(request, response, route);
    if (request.method === 'GET' && route === '/api/twitch') return json(response, 200, twitchSnapshot());
    if (request.method === 'GET' && route === '/api/monitoring') return json(response, 200, monitoringSnapshot());
    if (request.method === 'PUT' && route === '/api/kick-local' && localKick) {
      try {
        const status = await localKick.configure(await body(request));
        restoreKickChannels();
        return json(response, 200, status);
      }
      catch (error) { return json(response, 400, { error: error.message }); }
    }
    // Retries the automatic Webhook URL update on Kick (opens Chrome on this computer).
    if (request.method === 'POST' && route === '/api/kick-local/sync-webhook' && localKick) {
      if (request.headers.origin !== origin) return json(response, 403, { error: 'Use o painel local.' });
      void localKick.syncWebhook();
      return json(response, 202, localKick.snapshot());
    }
    if (request.method === 'GET' && route === '/api/niches') return json(response, 200, { profiles: niches.snapshot() });
    if (route === '/api/accounts' || route.startsWith('/api/accounts/') || /^\/api\/brands\/[\w-]+\/accounts$/.test(route)) return accountRoutes(request, response, route);
    if (request.method === 'POST' && route === '/api/niches') {
      try { return json(response, 201, niches.createProfile(await body(request))); }
      catch (error) { return json(response, 400, { error: error.message }); }
    }
    const niche = route.match(/^\/api\/niches\/([a-f0-9-]{36})\/(channels|connection)(?:\/([a-f0-9-]{36}))?$/);
    if (niche && (request.method === 'POST' || request.method === 'DELETE')) {
      const [, profileId, operation, channelId] = niche;
      try {
        if (operation === 'channels' && request.method === 'POST' && !channelId) {
          return json(response, 201, niches.addChannel(profileId, await body(request)));
        }
        if (operation === 'connection') {
          if (request.method === 'POST') {
            const typed = await body(request) ?? {};
            const managed = typed.useLocalKick === 'on' && localKick;
            const names = ['twitchToken', 'youtubeKey', 'youtubeOAuth', ...(managed ? [] : ['kickRelay', 'kickKey'])];
            const values = await withSaved(typed, names);
            if (filled(typed.youtubeKey) || filled(typed.youtubeOAuth)) {
              values.youtubeKey = typed.youtubeKey;
              values.youtubeOAuth = typed.youtubeOAuth;
            }
            values.youtubeLogin = Boolean(credentials && await credentials.get('youtubeRefreshToken'));
            const available = niches.snapshot().find(profile => profile.id === profileId)?.channels ?? [];
            if (managed) {
              const auth = localKick.credentials();
              Object.assign(values, { kickRelay: auth.relay, kickKey: auth.key });
            }
            niches.connect(profileId, channelId, values);
            await remember(typed, names);
            const targets = available.filter(channel => channel.platform === 'kick' &&
              (channelId ? channel.id === channelId : values?.kickRelay && ['error', 'disconnected'].includes(channel.status)));
            if (targets.length) {
              const saved = managedChannels().filter(entry => !targets.some(channel => channel.id === entry.channelId));
              if (managed) saved.push(...targets.map(channel => ({ profileId, channelId: channel.id })));
              saveManagedChannels(saved);
              const off = kickOptedOut();
              if (targets.filter(channel => off.delete(channel.id)).length) saveKickOptedOut(off);
            }
          } else {
            niches.disconnect(profileId, channelId);
            const available = niches.snapshot().find(profile => profile.id === profileId)?.channels ?? [];
            const off = kickOptedOut();
            const before = off.size;
            for (const channel of available.filter(item => item.platform === 'kick' && (!channelId || item.id === channelId))) off.add(channel.id);
            if (off.size !== before) saveKickOptedOut(off);
            const saved = managedChannels();
            const keep = saved.filter(entry => entry.profileId !== profileId || (channelId && entry.channelId !== channelId));
            if (keep.length !== saved.length) saveManagedChannels(keep);
          }
          rememberConnected();
          return json(response, request.method === 'POST' ? 202 : 200, { profiles: niches.snapshot() });
        }
      } catch (error) { return json(response, 400, { error: error.message }); }
    }
    if (route === '/api/vod' || route.startsWith('/api/vod/')) {
      try {
        if (request.method === 'GET' && route === '/api/vod') return json(response, 200, { imports: vod.list() });
        if (request.method === 'POST' && route === '/api/vod') return json(response, 201, vod.create(await body(request)));
        const vodRoute = route.match(/^\/api\/vod\/([0-9a-f-]{36})(?:\/(video|choose|retry|curator|auto|widen))?$/);
        if (!vodRoute) return json(response, 404, { error: 'Endereço desconhecido.' });
        const [, vodId, action] = vodRoute;
        if (request.method === 'GET' && !action) {
          const item = vod.get(vodId);
          return item ? json(response, 200, item) : json(response, 404, { error: 'Importação não encontrada.' });
        }
        if (request.method === 'PUT' && action === 'video') return json(response, 202, await vod.storeVideo(request, vodId));
        if (request.method === 'POST' && action === 'choose') return json(response, 200, await vod.choose(vodId, (await body(request))?.ids));
        if (request.method === 'POST' && action === 'retry') return json(response, 202, vod.retry(vodId));
        // The curator's scores: in the body ({ notas: [...] }) or, with an empty body, from notas-curador.json.
        if (request.method === 'POST' && action === 'curator') {
          const payload = request.headers['content-type']?.startsWith('application/json') ? await body(request) : null;
          return json(response, 202, await vod.applyCurator(vodId, payload && Object.keys(payload).length ? payload : undefined));
        }
        if (request.method === 'POST' && action === 'auto') return json(response, 202, vod.useHeuristic(vodId));
        if (request.method === 'POST' && action === 'widen') return json(response, 202, await vod.widen(vodId, (await body(request))?.count));
        if (request.method === 'DELETE' && !action) {
          if (request.headers.origin !== origin) return json(response, 403, { error: 'Origem não permitida.' });
          return json(response, 200, { removed: await vod.remove(vodId) });
        }
        return json(response, 404, { error: 'Endereço desconhecido.' });
      } catch (error) {
        if (error instanceof SyntaxError) throw error;
        return json(response, 400, { error: error.message });
      }
    }
    if (request.method === 'GET' && route === '/api/preparation') return json(response, 200, prep.snapshot());
    if (request.method === 'POST' && route === '/api/preparation/sources') {
      try { return json(response, 201, prep.createSource(await body(request))); }
      catch (error) { return json(response, 400, { error: error.message }); }
    }
    const input = route.match(/^\/api\/preparation\/sources\/([0-9a-f-]{36})\/(captions|video)$/);
    if (request.method === 'PUT' && input) {
      try {
        const source = await prep.storeInput(request, input[1], input[2]);
        prep.trigger();
        return json(response, 200, source);
      } catch (error) { return json(response, 400, { error: error.message }); }
    }
    const editRoute = route.match(/^\/api\/preparation\/(-?\d+)\/edit$/);
    if (request.method === 'PUT' && editRoute) {
      if (request.headers.origin !== origin) return json(response, 403, { error: 'Origem não permitida.' });
      try { return json(response, 200, prep.edit(Number(editRoute[1]), await body(request))); }
      catch (error) { return json(response, 400, { error: error.message }); }
    }
    const retry = route.match(/^\/api\/preparation\/(-?\d+)\/retry$/);
    if (request.method === 'POST' && retry) {
      const id = Number(retry[1]);
      if (prep.retry(id)) return json(response, 202, { queued: true });
      const nicheClip = niches.clips().find(item => item.id === id);
      if (nicheClip && Date.now() - Date.parse(nicheClip.detectedAt) < 115000 && niches.retry(nicheClip)) {
        return json(response, 202, { queued: true });
      }
      const { stream, clips } = activeMonitor().snapshot();
      const clip = clips.find(item => item.id === id && item.streamId === stream?.id);
      if (clip && Date.now() - Date.parse(clip.detectedAt) < 115000 && capturePeak(clip, stream)) {
        return json(response, 202, { queued: true });
      }
      return json(response, 404, { error: 'O momento saiu do buffer da live. Importe uma gravação para preparar esse corte.' });
    }
    const output = route.match(/^\/api\/preparation\/(-?\d+)\/([a-z]+\.[a-z0-9]+)$/);
    if (request.method === 'GET' && output && await prep.serve(request, response, Number(output[1]), output[2], request.url.endsWith('?download=1'))) return;
    if (request.method === 'PUT' && route === '/api/state') {
      const { revision, data } = await body(request);
      const current = workspace();
      if (revision !== current.revision) return json(response, 409, current);
      if (!data || ![2.5, 3, 4].includes(data.threshold) ||
        !['counts', 'clips', 'slots', 'accounts'].every(key => Array.isArray(data[key])) ||
        !data.liveDecisions || typeof data.liveDecisions !== 'object' || Array.isArray(data.liveDecisions)) {
        return json(response, 400, { error: 'Dados de trabalho inválidos.' });
      }
      write.run('workspace', JSON.stringify(data));
      return json(response, 200, { revision: current.revision + 1 });
    }
    if (request.method === 'POST' && route === '/api/twitch') {
      const typed = await body(request) ?? {};
      const { camera } = typed;
      const token = filled(typed.token) ? typed.token.trim().replace(/^oauth:/i, '')
        : (await withSaved({}, ['twitchToken'])).twitchToken;
      if (typeof token !== 'string' || !/^[a-zA-Z0-9]{15,200}$/.test(token)) {
        return json(response, 400, { error: 'Informe um token de acesso de usuário da Twitch ou salve um em Credenciais.' });
      }
      await remember({ remember: typed.remember, twitchToken: filled(typed.token) ? token : '' }, ['twitchToken']);
      if (typeof camera === 'string' && validCamera(camera)) {
        write.run('live-camera-mode', JSON.stringify(camera));
      }
      if (activeSource === 'kick') kick.stop();
      activeSource = 'twitch';
      twitch.start(token);
      return json(response, 202, twitchSnapshot());
    }
    if (request.method === 'DELETE' && route === '/api/twitch') {
      twitch.stop();
      return json(response, 200, twitchSnapshot());
    }
    if (request.method === 'POST' && route === '/api/kick') {
      const payload = await body(request) ?? {};
      let config;
      try {
        const managed = payload.useLocalKick === 'on' && localKick;
        const auth = managed ? localKick.credentials() : {};
        const saved = managed ? {} : await withSaved({ kickRelay: payload.relay, kickKey: payload.key }, ['kickRelay', 'kickKey']);
        config = kickConfig({ ...payload, relay: saved.kickRelay ?? payload.relay, key: saved.kickKey ?? payload.key, ...auth });
        if (!managed) await remember({ remember: payload.remember, kickRelay: payload.relay, kickKey: payload.key }, ['kickRelay', 'kickKey']);
      }
      catch (error) { return json(response, 400, { error: error.message }); }
      if (typeof payload.camera === 'string' && validCamera(payload.camera)) {
        write.run('kick-camera-mode', JSON.stringify(payload.camera));
      }
      write.run('kick-config', JSON.stringify({ channel: config.slug, relay: config.relay }));
      if (activeSource === 'twitch') twitch.stop();
      activeSource = 'kick';
      kick.start(config);
      return json(response, 202, monitoringSnapshot());
    }
    if (request.method === 'DELETE' && route === '/api/monitoring') {
      activeMonitor().stop();
      return json(response, 200, monitoringSnapshot());
    }
    return json(response, 404, { error: 'Endereço desconhecido.' });
  }

  return {
    handle: (request, response) => handle(request, response).catch(error => {
      if (response.headersSent) return response.destroy();
      if (error instanceof SyntaxError || request.url.startsWith('/api/')) {
        return json(response, 400, { error: 'Não foi possível processar a operação.' });
      }
      return json(response, 500, { error: 'Não foi possível abrir o painel.' });
    }),
    start: () => {
      prep.start();
      vod.start();
      cleanupTimer = setInterval(() => void cleanup().catch(error => console.error('Limpeza de cortes:', error.message)), 60000);
      void cleanup().catch(error => console.error('Limpeza de cortes:', error.message));
      if (publisher) {
        publishTimer = setInterval(tickAll, 15000);
        tickAll();
      }
      if (metrics) {
        // Checks every 15 min; collects only when the last run is 6 h old and the channel is connected.
        const collect = () => void youtubeAuth.connected().then(on => on && metrics.tick()).catch(() => {});
        metricsTimer = setInterval(collect, 15 * 60000);
        collect();
      }
      if (instagram) instagramTimer =setInterval(() => void instagram.tick().catch(error => console.error('Instagram:', error.message)), 60000);
      void restoreConnected().catch(error => console.error('Falha ao reconectar canais:', error.message));
      void localKick?.start().then(restoreKickChannels).catch(error => console.error('Falha ao restaurar canais da Kick:', error.message));
      // Picks up Kick channels added to a niche later and the receiver coming back after a failure.
      if (localKick) kickTimer = setInterval(() => {
        void localKick.start().then(restoreKickChannels).catch(error => console.error('Falha ao restaurar canais da Kick:', error.message));
      }, 60000);
    },
    stop: () => {
      clearInterval(kickTimer);
      clearInterval(publishTimer);
      clearInterval(metricsTimer);
      clearInterval(instagramTimer);
      clearInterval(cleanupTimer);
      activeMonitor().stop();
      return Promise.allSettled([capture.stop(), niches.stop(), prep.stop()]);
    },
  };
}

// Login pages the panel may ask to open in the user's own browser.
const EXTERNAL_HOSTS = new Set(['accounts.google.com', 'www.tiktok.com', 'www.instagram.com']);

function chromePath() {
  return [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map(folder => path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    .find(candidate => existsSync(candidate));
}

// Without --user-data-dir Chrome hands the URL to the window the user already has open (new tab).
function openInUserChrome(url) {
  const chrome = chromePath();
  if (!chrome) return Promise.reject(new Error('Chrome não encontrado.'));
  const child = spawn(chrome, ['--new-tab', url], { detached: true, stdio: 'ignore', windowsHide: false });
  return new Promise((resolve, reject) => {
    child.once('spawn', () => { child.unref(); resolve(); });
    child.once('error', reject);
  });
}

function openWindow(url) {
  // Chrome first (any of its usual install folders), Edge only when Chrome is missing.
  const edge = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  const browser = [chromePath(), edge].find(candidate => candidate && existsSync(candidate));
  if (!browser) return console.log(`Abra ${url} no seu navegador.`);
  // Each browser keeps its own profile: a profile written by Edge can conflict when opened by Chrome.
  const profile = path.join(RUNTIME, browser === edge ? 'browser-profile' : 'browser-profile-chrome');
  const window = spawn(browser, [`--user-data-dir=${profile}`, '--no-first-run', '--disable-background-mode', `--app=${url}`],
    { detached: true, stdio: 'ignore', windowsHide: false });
  window.on('error', () => console.log(`Abra ${url} no seu navegador.`));
  window.unref();
}

function runWindowScript(args) {
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = path.join(SCRIPTS, 'Reiniciar_Cut_Clip.ps1');
  const helper = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
    { windowsHide: true, detached: true, stdio: 'ignore', cwd: ROOT });
  return new Promise((resolve, reject) => {
    helper.once('spawn', resolve);
    helper.once('error', reject);
    helper.unref();
  });
}

async function start() {
  const dataDirectory = DATA;
  mkdirSync(dataDirectory, { recursive: true });
  const database = new DatabaseSync(path.join(dataDirectory, 'cut-clip.sqlite'));
  // A copy before any migration; a failed copy is reported but does not stop the app.
  try { backupDatabase(database, path.join(dataDirectory, 'backups')); }
  catch (error) { console.error('Cópia de segurança do banco:', error.message); }
  const localKick = process.platform === 'win32' ? createLocalKick({ dataDirectory }) : undefined;
  const credentials = process.platform === 'win32' ? createCredentials({ dataDirectory }) : undefined;
  const mediaDirectory = applyPending(dataDirectory, database);
  const shouldOpen = process.argv.includes('--open');
  try {
    for (const port of PORTS) {
      const origin = `http://${HOST}:${port}`;
      let closing = false;
      function shutdown(action) {
        if (closing) return;
        closing = true;
        const work = Promise.allSettled([application.stop(), localKick?.stop()]);
        const deadline = setTimeout(() => server.closeAllConnections(), 1500);
        server.close(async () => {
          clearTimeout(deadline);
          await work;
          database.close();
          try {
            if (action === 'restart') await runWindowScript(['-PreviousServerId', String(process.pid)]);
            if (action === 'close' && process.platform === 'win32') await runWindowScript(['-CloseApplication']);
            process.exit(0);
          } catch (error) {
            console.error('Não foi possível executar o script do Cut Clip:', error.message);
            process.exit(1);
          }
        });
      }
      const application = createApplication({ database, origin, dataDirectory, mediaDirectory, localKick, credentials, onServerControl: shutdown,
        openExternal: process.platform === 'win32' ? openInUserChrome : undefined });
      const server = http.createServer({ requestTimeout: 0 }, application.handle);
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(port, HOST, () => {
            server.removeListener('error', reject);
            resolve();
          });
        });
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
        if (await isRunningWorkspace(origin)) {
          database.close();
          console.log(`O Cut Clip já está aberto em ${origin}.`);
          if (shouldOpen) openWindow(origin);
          return;
        }
        continue;
      }
      application.start();
      console.log(`Cut Clip em ${origin}. Mantenha este terminal aberto para continuar monitorando.`);
      if (shouldOpen) openWindow(origin);
      process.once('SIGINT', () => shutdown('stop'));
      return;
    }
    throw new Error(`As portas locais ${PORTS[0]} a ${PORTS.at(-1)} estão ocupadas.`);
  } catch (error) {
    database.close();
    throw error;
  }
}

async function isRunningWorkspace(origin) {
  try {
    const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1200) });
    return response.ok && (await response.json()).workspace === WORKSPACE_ID;
  } catch {
    return false;
  }
}

if (require.main === module) {
  start().catch(error => {
    console.error(`Não foi possível iniciar o Cut Clip. ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { createApplication };
