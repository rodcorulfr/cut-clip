'use strict';

const { existsSync } = require('node:fs');
const { caption } = require('./tiktok-api.cjs');

// Manual TikTok posting with the D7 send-safety rules (docs/estrategia/decisoes.md):
// never resend on its own, one upload at a time, at least 30 min between upload calls, at most 10 calls a day
// (Brasilia), failures included. Calls are recorded in the `tiktok-posts` document before each upload.
const GAP = 30 * 60000;
const DAILY = 10;
const DOC = 'tiktok-posts';
const brasiliaDay = time => new Date(time - 3 * 3600000).toISOString().slice(0, 10);

function createTiktokPublisher({ auth, api, read, write, getClips, jobFor, shortFile, now = Date.now }) {
  let busy = false;
  let info;
  const posts = () => read(DOC)?.data?.posts ?? [];
  const save = list => write(DOC, JSON.stringify({ posts: list }));
  const update = (publishId, fields) => save(posts().map(post => post.publishId === publishId ? { ...post, ...fields } : post));

  async function status() {
    let connected = false;
    try { connected = await auth.connected(); } catch { connected = false; }
    let account;
    if (connected) {
      try { info = await api.creator(); account = info; } catch (error) { account = { error: error.message }; }
    }
    const list = posts();
    const last = list.reduce((max, post) => Math.max(max, post.at), 0);
    // byClip: latest state per clip for the publishing calendar; a private (SELF_ONLY) post counts as 'privado'.
    const byClip = Object.fromEntries(list.map(post => [post.clipId, post.status === 'publicado' && post.privacy === 'SELF_ONLY' ? 'privado' : post.status]));
    return { connected, account, byClip, posts: list.slice(-20).reverse(), today: list.filter(post => brasiliaDay(post.at) === brasiliaDay(now())).length,
      dailyLimit: DAILY, nextAt: last ? last + GAP : undefined, busy };
  }

  // Clips that can go to TikTok: approved or pending live clips with a rendered Short not sent yet.
  function candidates() {
    const sent = new Set(posts().map(post => post.clipId));
    return getClips().filter(clip => clip.status !== 'rejected' && !sent.has(clip.id) && existsSync(shortFile(clip.id)))
      .map(clip => {
        const meta = jobFor(clip.id)?.early ?? jobFor(clip.id)?.final;
        return { id: clip.id, channel: clip.channel, score: clip.score, title: meta?.youtube?.title ?? meta?.hook?.text ?? `Corte ${clip.id}` };
      });
  }

  async function publish({ clipId, privacy }) {
    if (busy) throw new Error('Já existe um envio ao TikTok em andamento.');
    const list = posts();
    if (list.some(post => post.clipId === clipId)) throw new Error('Este corte já foi enviado ao TikTok. O Cut Clip não repete envios.');
    const last = list.reduce((max, post) => Math.max(max, post.at), 0);
    if (now() - last < GAP) throw new Error(`Espere 30 min entre envios ao TikTok. Próximo a partir de ${new Date(last + GAP).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}.`);
    if (list.filter(post => brasiliaDay(post.at) === brasiliaDay(now())).length >= DAILY) throw new Error('Limite de 10 envios ao TikTok por dia atingido.');
    const clip = getClips().find(item => item.id === clipId);
    const file = shortFile(clipId);
    if (!clip || !existsSync(file)) throw new Error('O Short deste corte ainda não está pronto.');
    info ??= await api.creator();
    const level = privacy ?? 'SELF_ONLY';
    const meta = jobFor(clipId)?.early ?? jobFor(clipId)?.final;
    const duration = meta?.short?.duration;
    if (info.maxDuration && duration > info.maxDuration) throw new Error(`O TikTok aceita até ${info.maxDuration} s nessa conta; o corte tem ${Math.round(duration)} s.`);
    const title = caption({ title: meta?.youtube?.title ?? meta?.hook?.text, hashtags: meta?.youtube?.hashtags });
    const record = { clipId, at: now(), privacy: level, status: 'enviando' };
    save([...list, record]);
    busy = true;
    try {
      const { publishId } = await api.upload({ file, title, privacy: level, info });
      save(posts().map(post => post.clipId === clipId && post.at === record.at ? { ...post, publishId, status: 'processando' } : post));
      return { publishId };
    } catch (error) {
      save(posts().map(post => post.clipId === clipId && post.at === record.at ? { ...post, status: 'falhou', reason: error.message } : post));
      throw error;
    } finally {
      busy = false;
    }
  }

  // Polls the processing posts (status fetch allows 30 calls a minute per token).
  async function refresh() {
    for (const post of posts().filter(item => item.status === 'processando' && item.publishId)) {
      try {
        const result = await api.status(post.publishId);
        if (result.status === 'PUBLISH_COMPLETE') update(post.publishId, { status: 'publicado', postIds: result.postIds });
        else if (result.status === 'FAILED') update(post.publishId, { status: 'falhou', reason: result.reason });
      } catch { /* keeps the status; next refresh tries again */ }
    }
  }

  return { status, candidates, publish, refresh, forget: () => { info = undefined; } };
}

module.exports = { createTiktokPublisher };
