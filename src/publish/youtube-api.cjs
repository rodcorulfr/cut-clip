'use strict';

const { createReadStream } = require('node:fs');
const { stat } = require('node:fs/promises');

// YouTube Data API v3. Upload uses the resumable protocol:
// https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
const API = 'https://www.googleapis.com/youtube/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus';

const clean = (value, max) => String(value ?? '').replace(/[<>]/g, '').trim().slice(0, max);

// Title up to 100 characters, description up to 5000 bytes, no < or >.
function videoResource({ title, description, hashtags = [], publishAt, test }) {
  let text = clean(description, 5000);
  const tags = hashtags.map(tag => String(tag).replace(/^#/, '')).filter(Boolean);
  const body = hashtags.length ? `\n\n${hashtags.join(' ')}` : '';
  while (Buffer.byteLength(text + body) > 5000) text = text.slice(0, -1);
  const status = { privacyStatus: 'private', selfDeclaredMadeForKids: false };
  if (publishAt && !test) status.publishAt = new Date(publishAt).toISOString();
  return {
    snippet: { title: clean(title, 100) || 'Corte da live', description: text + body, tags: tags.slice(0, 15),
      categoryId: '20', defaultLanguage: 'pt-BR', defaultAudioLanguage: 'pt-BR' },
    status,
  };
}

function createYoutubeApi({ token, fetcher = fetch }) {
  async function call(url, options = {}, expected = [200]) {
    const response = await fetcher(url, { ...options,
      headers: { Authorization: `Bearer ${await token()}`, ...options.headers },
      signal: options.signal ?? AbortSignal.timeout(30000) });
    if (!expected.includes(response.status)) {
      const data = await response.json().catch(() => ({}));
      const reason = data.error?.errors?.[0]?.reason ?? data.error?.status;
      // The two limits need different fixes: the API project's quota (Google Cloud) or the channel's own upload cap.
      const error = new Error(reason === 'quotaExceeded' ? 'A cota diária da API do YouTube acabou (quotaExceeded, projeto no Google Cloud).'
        : reason === 'uploadLimitExceeded' ? 'O canal atingiu o limite de envios do YouTube (uploadLimitExceeded, limite do canal, não da API).'
        : `O YouTube respondeu com HTTP ${response.status}${reason ? ` (${reason})` : ''}.`);
      Object.assign(error, { status: response.status, reason });
      throw error;
    }
    return response;
  }

  async function channel() {
    const response = await call(API + 'channels?part=snippet&mine=true');
    const item = (await response.json()).items?.[0];
    if (!item) throw new Error('Essa conta Google não tem canal no YouTube.');
    return { id: item.id, title: item.snippet?.title, thumbnail: item.snippet?.thumbnails?.default?.url };
  }

  async function upload({ file, resource, signal }) {
    const { size } = await stat(file);
    const start = await call(UPLOAD, { method: 'POST', body: JSON.stringify(resource), signal,
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(size),
        'X-Upload-Content-Type': 'video/mp4' } });
    const session = start.headers.get('location');
    if (!session) throw new Error('O YouTube não abriu a sessão de upload.');
    const response = await call(session, { method: 'PUT', body: createReadStream(file), duplex: 'half', signal: signal ?? AbortSignal.timeout(15 * 60000),
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) } }, [200, 201]);
    return response.json();
  }

  // 403 here usually means the channel was connected before the full youtube scope was requested.
  const scopeHint = error => {
    if (error.status === 403 && error.reason === 'insufficientPermissions') error.message = 'O canal foi conectado sem permissão para alterar vídeos. Desconecte e conecte de novo em Contas.';
    throw error;
  };

  async function remove(id) {
    await call(API + 'videos?id=' + encodeURIComponent(id), { method: 'DELETE' }, [204]).catch(scopeHint);
  }

  // Makes a published video private. videos.update resets any writable status field left out of the body
  // (docs: developers.google.com/youtube/v3/docs/videos/update), so the current values are read and sent back.
  async function hide(id) {
    const current = (await videos([id]))[0];
    if (!current) throw new Error('O vídeo não existe mais no YouTube.');
    const { embeddable, license, publicStatsViewable, selfDeclaredMadeForKids } = current.status ?? {};
    await call(API + 'videos?part=status', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: { privacyStatus: 'private', embeddable, license, publicStatsViewable, selfDeclaredMadeForKids } }) }).catch(scopeHint);
  }

  async function videos(ids) {
    if (!ids.length) return [];
    const response = await call(API + 'videos?part=statistics%2Cstatus&id=' + ids.map(encodeURIComponent).join(','));
    return (await response.json()).items ?? [];
  }

  return { channel, upload, remove, hide, videos };
}

module.exports = { createYoutubeApi, videoResource };
