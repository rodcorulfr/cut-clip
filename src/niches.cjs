'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { kickConfig } = require('./monitors/kick.cjs');
const { youtubeTarget } = require('./monitors/youtube.cjs');
const { createYoutubeQuota } = require('./monitors/youtube-quota.cjs');
const { validCamera } = require('./media/prepare-media.cjs');

const channelName = /^[a-z0-9_-]{2,32}$/;
const hosts = { twitch: ['twitch.tv', 'www.twitch.tv'], kick: ['kick.com', 'www.kick.com'] };
const tokenHash = token => createHash('sha256').update(token).digest('hex');

function channelTarget(platform, value) {
  if (platform === 'youtube') return youtubeTarget(value);
  if (!Object.hasOwn(hosts, platform)) throw new Error('Escolha Twitch, Kick ou YouTube.');
  let slug = String(value ?? '').trim().toLowerCase();
  if (slug.includes('://')) {
    const url = new URL(slug);
    if (url.protocol !== 'https:' || !hosts[platform].includes(url.hostname) || url.username || url.password) {
      throw new Error('Informe a URL oficial do canal.');
    }
    slug = url.pathname.replace(/^\/|\/$/g, '');
  }
  if (!channelName.test(slug)) throw new Error('Informe o nome ou o link completo do canal.');
  return { value: slug, label: slug,
    url: (platform === 'kick' ? 'https://kick.com/' : 'https://www.twitch.tv/') + slug };
}

// youtubeToken(force): access token from the publishing login in Contas (youtube.readonly scope), or undefined.
function createNiches({ read, write, captureFactory, monitors, threshold, minScore, nextId, onPeak, youtubeToken }) {
  let profiles = read('niche-profiles')?.data ?? [];
  const sessions = new Map();
  const feeds = new Map();
  const outstanding = new Set();
  for (const profile of profiles) for (const channel of profile.channels) {
    feeds.set(channel.id, read('niche-feed:' + channel.id)?.data ?? { windows: [], clips: [] });
  }
  // One daily budget for every YouTube channel: the API quota belongs to the key/project, not to a channel.
  const youtubeQuota = createYoutubeQuota({ read, write });
  const getProfile = id => profiles.find(profile => profile.id === id);
  const clips = () => [...feeds.values()].flatMap(feed => feed.clips);

  function createProfile(input) {
    const name = String(input?.name ?? '').trim();
    if (!name || name.length > 60) throw new Error('Informe um nome de Marca de até 60 caracteres.');
    if (profiles.some(profile => profile.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe uma Marca com esse nome.');
    const profile = { id: randomUUID(), name, channels: [] };
    const updated = [...profiles, profile];
    write('niche-profiles', JSON.stringify(updated));
    profiles = updated;
    return profile;
  }

  function addChannel(profileId, input) {
    const profile = getProfile(profileId);
    if (!profile) throw new Error('Marca não encontrada.');
    const { platform, target, camera = 'auto' } = input ?? {};
    const resolved = channelTarget(platform, target);
    if (!validCamera(camera)) throw new Error('Informe a posição da webcam.');
    if (profile.channels.some(channel => channel.platform === platform &&
        (platform === 'youtube' && resolved.type !== 'handle'
          ? channel.target.value === resolved.value : channel.target.value.toLowerCase() === resolved.value.toLowerCase()))) {
      throw new Error('Esse canal já está no perfil.');
    }
    const channel = { id: randomUUID(), platform, target: resolved, camera };
    const updated = profiles.map(item => item.id === profileId
      ? { ...item, channels: [...item.channels, channel] } : item);
    write('niche-profiles', JSON.stringify(updated));
    profiles = updated;
    feeds.set(channel.id, { windows: [], clips: [] });
    return channel;
  }

  function credentials(channel, input) {
    if (channel.platform === 'kick') return kickConfig({ channel: channel.target.value, relay: input.kickRelay, key: input.kickKey });
    if (channel.platform === 'twitch') {
      const token = String(input.twitchToken ?? '').trim().replace(/^oauth:/i, '');
      if (!/^[a-zA-Z0-9]{15,200}$/.test(token)) throw new Error('Informe um token da Twitch com acesso ao chat.');
      return token;
    }
    const key = String(input.youtubeKey ?? '').trim();
    const oauth = String(input.youtubeOAuth ?? '').trim();
    const valid = value => /^[a-zA-Z0-9_.-]{15,2048}$/.test(value);
    // API key first (its own quota), then the publishing login (renews itself), then a pasted token (expires in about 1 h).
    if (valid(key)) return { key };
    if (input.youtubeLogin && youtubeToken) return { getToken: youtubeToken };
    if (valid(oauth)) return { oauth };
    throw new Error('Conecte o YouTube em Contas ou informe uma chave da API do YouTube.');
  }

  function stopChannel(id) {
    const current = sessions.get(id);
    if (!current) return;
    sessions.delete(id);
    current.monitor.stop();
    const work = current.capture.stop();
    outstanding.add(work);
    void Promise.resolve(work).finally(() => outstanding.delete(work)).catch(console.error);
  }

  function startChannel(profile, channel, auth) {
    stopChannel(channel.id);
    const feed = feeds.get(channel.id);
    const capture = captureFactory();
    const monitor = monitors[channel.platform]({
      // minScore(profileId): each Brand has its own parameters (D13).
      feed, threshold, minScore: () => minScore(profile.id), nextId, login: channel.target.value, target: channel.target,
      streamKey: id => `${channel.id}:${id}`, onStream: capture.setStream,
      ...(channel.platform === 'youtube' ? { quota: youtubeQuota } : {}),
      persist: updated => {
        const clip = updated.clips.at(-1);
        if (clip && !clip.profileId) {
          Object.assign(clip, { profileId: profile.id, channelId: channel.id, source: channel.platform,
            channel: clip.channel ?? channel.target.label, sourceUrl: clip.sourceUrl ?? channel.target.url,
            pickedAt: new Date().toISOString() });
        }
        write('niche-feed:' + channel.id, JSON.stringify(updated));
      },
      onPeak: (clip, stream) => onPeak(clip, stream, channel, capture),
    });
    sessions.set(channel.id, { monitor, capture, twitchKey: channel.platform === 'twitch' ? tokenHash(auth) : undefined });
    monitor.start(auth);
  }

  function connect(profileId, channelId, input) {
    const profile = getProfile(profileId);
    if (!profile) throw new Error('Marca não encontrada.');
    const values = input ?? {};
    const supplied = { twitch: values.twitchToken, kick: values.kickRelay || values.kickKey,
      youtube: values.youtubeKey || values.youtubeOAuth || values.youtubeLogin };
    const channels = channelId ? profile.channels.filter(channel => channel.id === channelId) :
      profile.channels.filter(channel => supplied[channel.platform] && (!sessions.has(channel.id) ||
        ['error', 'disconnected'].includes(sessions.get(channel.id).monitor.snapshot().status)));
    if (!channels.length) throw new Error(channelId ? 'Canal não encontrado no perfil.' : 'Informe a credencial de uma plataforma com canais pendentes.');
    const plan = channels.map(channel => [channel, credentials(channel, values)]);
    const batch = new Set(plan.map(([channel]) => channel.id));
    const twitch = new Map();
    for (const [id, item] of sessions) {
      if (!batch.has(id) && item.twitchKey && !['error', 'disconnected'].includes(item.monitor.snapshot().status)) {
        twitch.set(item.twitchKey, (twitch.get(item.twitchKey) ?? 0) + 1);
      }
    }
    for (const [channel, auth] of plan) {
      if (channel.platform !== 'twitch') continue;
      const key = tokenHash(auth);
      const count = (twitch.get(key) ?? 0) + 1;
      if (count > 3) throw new Error('Neste modo, cada token da Twitch permite até três conexões simultâneas.');
      twitch.set(key, count);
    }
    for (const [channel, auth] of plan) startChannel(profile, channel, auth);
  }

  function disconnect(profileId, channelId) {
    const profile = getProfile(profileId);
    if (!profile) throw new Error('Marca não encontrada.');
    for (const channel of profile.channels) if (!channelId || channelId === channel.id) stopChannel(channel.id);
  }

  function snapshot() {
    return profiles.map(profile => ({ ...profile, channels: profile.channels.map(channel => {
      const current = sessions.get(channel.id);
      const monitor = current?.monitor.snapshot();
      const history = feeds.get(channel.id).windows;
      const streamId = monitor?.stream?.id;
      const activeWindows = streamId ? history.filter(window => window.streamId === streamId) : [];
      const lastStreamId = history.at(-1)?.streamId;
      const windows = (activeWindows.length ? activeWindows : history.filter(window => window.streamId === lastStreamId)).slice(-32);
      return { ...channel, status: monitor?.status ?? 'disconnected', error: monitor?.error,
        stream: monitor?.stream, chat: monitor?.chat, windows, lastCount: activeWindows.at(-1)?.count ?? 0,
        capture: current?.capture.snapshot(), ...(channel.platform === 'youtube' ? { quota: youtubeQuota.snapshot() } : {}) };
    }) }));
  }

  function retry(clip) {
    const current = sessions.get(clip.channelId);
    const stream = current?.monitor.snapshot().stream;
    const channel = getProfile(clip.profileId)?.channels.find(item => item.id === clip.channelId);
    if (!current || !channel || stream?.id !== clip.streamId) return false;
    return onPeak(clip, stream, channel, current.capture);
  }

  function removeClip(id) {
    for (const [channelId, feed] of feeds) {
      const index = feed.clips.findIndex(clip => clip.id === id);
      if (index < 0) continue;
      feed.clips.splice(index, 1);
      write('niche-feed:' + channelId, JSON.stringify(feed));
      return true;
    }
    return false;
  }

  function stop() {
    for (const id of [...sessions.keys()]) stopChannel(id);
    return Promise.allSettled([...outstanding]);
  }

  return { createProfile, addChannel, connect, disconnect, snapshot, clips, retry, stop, removeClip };
}

module.exports = { createNiches };
