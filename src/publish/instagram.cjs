'use strict';

const { existsSync } = require('node:fs');
const { caption } = require('./instagram-api.cjs');

// Instagram Reels with the D7 send-safety rules (docs/estrategia/decisoes.md): never resend on its own, one upload
// at a time, at least 30 min between uploads, a daily cap (Brasilia) counting failures. The cap starts low (3) because
// the account is new and needs warming up; it goes up to 10 in Contas.
// Automatic mode follows the YouTube scheduler: a clip YouTube already accepted goes to Instagram next, oldest first.
// While a followed clip waits, its local video is kept (holds) and released with onDone once Instagram is settled.
const GAP = 30 * 60000;
const MAX_DAILY = 10;
const DOC = 'instagram-posts';
const SETTINGS = 'instagram-settings';
const DEFAULTS = { auto: false, daily: 3 };
const brasiliaDay = time => new Date(time - 3 * 3600000).toISOString().slice(0, 10);

function createInstagramPublisher({ auth, api, read, write, getClips, jobFor, shortFile, following = () => [], onDone = () => {}, now = Date.now }) {
  let busy = false;
  let account;
  const posts = () => read(DOC)?.data?.posts ?? [];
  const save = list => write(DOC, JSON.stringify({ posts: list }));
  const patch = (record, fields) => save(posts().map(post => post.clipId === record.clipId && post.at === record.at ? { ...post, ...fields } : post));
  const settings = () => ({ ...DEFAULTS, ...(read(SETTINGS)?.data ?? {}) });
  const metaOf = clipId => jobFor(clipId)?.early ?? jobFor(clipId)?.final;

  function saveSettings(input) {
    const next = { ...settings() };
    if (input.auto !== undefined) next.auto = Boolean(input.auto);
    if (input.daily !== undefined) {
      if (!Number.isInteger(input.daily) || input.daily < 1 || input.daily > MAX_DAILY) throw new Error(`O limite diário do Instagram vai de 1 a ${MAX_DAILY}.`);
      next.daily = input.daily;
    }
    write(SETTINGS, JSON.stringify(next));
    return next;
  }

  async function connected() {
    try { return await auth.connected(); } catch { return false; }
  }

  function gate() {
    const list = posts();
    const last = list.reduce((max, post) => Math.max(max, post.at), 0);
    const today = list.filter(post => brasiliaDay(post.at) === brasiliaDay(now())).length;
    if (busy) return { reason: 'Já existe um envio ao Instagram em andamento.' };
    if (now() - last < GAP) return { reason: `Espere 30 min entre envios ao Instagram. Próximo a partir de ${new Date(last + GAP).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}.`, nextAt: last + GAP };
    if (today >= settings().daily) return { reason: `Limite de ${settings().daily} envios ao Instagram por dia atingido.` };
    return {};
  }

  async function status() {
    const isConnected = await connected();
    if (isConnected && !account) {
      try { account = await api.account(); } catch (error) { return { ...summary(isConnected), account: { error: error.message } }; }
    }
    return { ...summary(isConnected), account };
  }

  function summary(isConnected) {
    const list = posts();
    const last = list.reduce((max, post) => Math.max(max, post.at), 0);
    // byClip: the latest state of every clip ever sent, for the publishing calendar (one entry per clip).
    return { connected: isConnected, settings: settings(), posts: list.slice(-20).reverse(), busy, maxDaily: MAX_DAILY,
      byClip: Object.fromEntries(list.map(post => [post.clipId, post.status])),
      today: list.filter(post => brasiliaDay(post.at) === brasiliaDay(now())).length, nextAt: last ? last + GAP : undefined };
  }

  function candidates() {
    const sent = new Set(posts().map(post => post.clipId));
    return getClips().filter(clip => clip.status !== 'rejected' && !sent.has(clip.id) && existsSync(shortFile(clip.id)))
      .map(clip => ({ id: clip.id, channel: clip.channel, score: clip.score, title: metaOf(clip.id)?.instagram?.title ?? metaOf(clip.id)?.youtube?.title ?? `Corte ${clip.id}` }));
  }

  // True while automatic mode still intends to send this clip, so its local video must stay on disk.
  function holds(clipId) {
    if (!settings().auto) return false;
    if (posts().some(post => post.clipId === clipId && post.status !== 'enviando' && post.status !== 'processando')) return false;
    return existsSync(shortFile(clipId));
  }

  async function send(clipId) {
    const blocked = gate();
    if (blocked.reason) throw new Error(blocked.reason);
    if (posts().some(post => post.clipId === clipId)) throw new Error('Este corte já foi enviado ao Instagram. O Cut Clip não repete envios.');
    const file = shortFile(clipId);
    if (!getClips().some(clip => clip.id === clipId) || !existsSync(file)) throw new Error('O Short deste corte ainda não está pronto.');
    const meta = metaOf(clipId);
    const duration = meta?.short?.duration;
    if (duration && (duration < 3 || duration > 900)) throw new Error('O Instagram aceita Reels de 3 s a 15 min.');
    const text = caption({ title: meta?.instagram?.title ?? meta?.youtube?.title ?? meta?.hook?.text,
      description: meta?.instagram?.description, hashtags: meta?.instagram?.hashtags ?? meta?.youtube?.hashtags });
    const record = { clipId, at: now(), status: 'enviando' };
    save([...posts(), record]);
    busy = true;
    try {
      const userId = await auth.userId();
      const { containerId } = await api.upload({ userId, file, text });
      patch(record, { containerId, status: 'processando' });
      return { containerId };
    } catch (error) {
      patch(record, { status: 'falhou', reason: error.message });
      // The account is read again before the next automatic send (a block may have started).
      account = undefined;
      onDone(clipId);
      throw error;
    } finally {
      busy = false;
    }
  }

  const publish = ({ clipId }) => send(clipId);

  // Publishes containers that finished processing. Meta asks for at most one status query a minute per container.
  async function refresh() {
    for (const post of posts().filter(item => item.status === 'processando' && item.containerId)) {
      if (post.checkedAt && now() - post.checkedAt < 60000) continue;
      try {
        const state = await api.container(post.containerId);
        if (state.code === 'FINISHED') {
          const { mediaId } = await api.publish({ userId: await auth.userId(), containerId: post.containerId });
          let link;
          try { link = await api.permalink(mediaId); } catch { link = undefined; }
          patch(post, { status: 'publicado', mediaId, link, checkedAt: now() });
          onDone(post.clipId);
        } else if (state.code === 'ERROR' || state.code === 'EXPIRED') {
          patch(post, { status: 'falhou', reason: `O Instagram não processou o vídeo (${state.detail ?? state.code}).`, checkedAt: now() });
          onDone(post.clipId);
        } else {
          patch(post, { checkedAt: now() });
        }
      } catch (error) {
        // A refused publish is not retried (D7); network errors try again on the next minute.
        if (error.status >= 400 && error.status < 500) { patch(post, { status: 'falhou', reason: error.message, checkedAt: now() }); onDone(post.clipId); }
        else patch(post, { checkedAt: now() });
      }
    }
  }

  // Automatic mode: the oldest clip YouTube took that Instagram has not seen yet.
  async function tick() {
    await refresh().catch(() => {});
    if (!settings().auto || busy || gate().reason || !await connected()) return;
    // While Meta refuses even to read the account (e.g. "API access blocked"), sending would only burn clips:
    // a failure is never retried (D7). Automatic mode waits and checks the account again on the next round.
    try { account ??= await api.account(); } catch { return; }
    const sent = new Set(posts().map(post => post.clipId));
    const next = following().find(id => !sent.has(id) && existsSync(shortFile(id)));
    if (next === undefined) return;
    await send(next).catch(error => console.error('Envio ao Instagram:', error.message));
  }

  return { status, candidates, publish, refresh, tick, holds, saveSettings, forget: () => { account = undefined; } };
}

module.exports = { createInstagramPublisher, GAP, MAX_DAILY };
