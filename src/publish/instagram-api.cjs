'use strict';

const { readFile, stat } = require('node:fs/promises');

// Instagram API with Instagram Login, Reels published from a local file with a resumable upload. Rules from (checked 2026-11-21):
// https://developers.facebook.com/docs/instagram-platform/content-publishing
// https://developers.facebook.com/docs/instagram-platform/content-publishing/resumable-uploads
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
// Not confirmed in the docs: resumable upload with an Instagram Login token. If Meta refuses it, the error
// names the step ("criar o Reel" or "enviar o vídeo") so the cause shows in the panel.
const VERSION = 'v27.0';
// Tokens from Instagram Login start with IG and use graph.instagram.com. Tokens from the unified login
// (Facebook Login for Business, start with EAA) use graph.facebook.com with the same Instagram endpoints.
const hostFor = token => /^EAA/.test(token) ? `https://graph.facebook.com/${VERSION}/` : `https://graph.instagram.com/${VERSION}/`;
const MB = 1024 * 1024;
const MAX_SIZE = 300 * MB;

// Caption up to 2200 characters and 30 hashtags.
function caption({ title, description, hashtags = [] }) {
  const tags = [...new Set(hashtags.map(tag => '#' + String(tag).replace(/^#/, '').trim()).filter(tag => tag.length > 1 && tag.toLowerCase() !== '#shorts'))].slice(0, 30);
  const text = [String(title ?? '').trim(), String(description ?? '').trim(), tags.join(' ')].filter(Boolean).join('\n\n');
  return text.slice(0, 2200);
}

function createInstagramApi({ token, userId = async () => undefined, fetcher = fetch }) {
  async function call(path, { method = 'GET', params = {}, step }) {
    const current = await token();
    const url = new URL(path, hostFor(current));
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await fetcher(url, { method, headers: { Authorization: `Bearer ${current}` }, signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      const error = new Error(`O Instagram recusou ${step} (${data.error?.message ?? `HTTP ${response.status}`}).`);
      Object.assign(error, { status: response.status, code: data.error?.code });
      throw error;
    }
    return data;
  }

  async function account() {
    if (/^EAA/.test(await token())) {
      // With a Facebook token, /me is the Facebook user; the Instagram account is read by its id.
      const id = await userId();
      if (!id) throw new Error('Cadastre o ID da conta do Instagram em Credenciais.');
      const data = await call(id, { params: { fields: 'id,username,profile_picture_url' }, step: 'a leitura da conta' });
      return { id: data.id, username: data.username, avatar: data.profile_picture_url };
    }
    const body = await call('me', { params: { fields: 'user_id,username,account_type,profile_picture_url' }, step: 'a leitura da conta' });
    const data = Array.isArray(body.data) ? body.data[0] ?? {} : body;
    return { id: data.user_id, username: data.username, type: data.account_type, avatar: data.profile_picture_url };
  }

  async function quota(userId) {
    const body = await call(`${userId}/content_publishing_limit`, { params: { fields: 'quota_usage,config' }, step: 'a consulta do limite' });
    const row = body.data?.[0] ?? {};
    return { used: row.quota_usage ?? 0, total: row.config?.quota_total };
  }

  async function upload({ userId, file, text }) {
    const { size } = await stat(file);
    if (!size) throw new Error('Arquivo de vídeo vazio.');
    if (size > MAX_SIZE) throw new Error('O Instagram aceita Reels de até 300 MB.');
    const container = await call(`${userId}/media`, { method: 'POST', step: 'criar o Reel',
      params: { media_type: 'REELS', upload_type: 'resumable', caption: text } });
    if (!container.id || !container.uri) throw new Error('O Instagram não abriu o envio do vídeo.');
    const bytes = await readFile(file);
    const response = await fetcher(container.uri, { method: 'POST', body: bytes, signal: AbortSignal.timeout(10 * 60000),
      headers: { Authorization: `OAuth ${await token()}`, offset: '0', file_size: String(size) } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) {
      throw new Error(`O Instagram recusou enviar o vídeo (${result.debug_info?.message ?? result.message ?? `HTTP ${response.status}`}).`);
    }
    return { containerId: container.id };
  }

  // status_code: IN_PROGRESS, FINISHED (ready), ERROR, EXPIRED (24 h without publishing), PUBLISHED.
  async function container(id) {
    const data = await call(id, { params: { fields: 'status_code,status' }, step: 'a consulta do processamento' });
    return { code: data.status_code, detail: data.status };
  }

  async function publish({ userId, containerId }) {
    const data = await call(`${userId}/media_publish`, { method: 'POST', params: { creation_id: containerId }, step: 'publicar o Reel' });
    return { mediaId: data.id };
  }

  async function permalink(mediaId) {
    return (await call(mediaId, { params: { fields: 'permalink' }, step: 'a leitura do link' })).permalink;
  }

  return { account, quota, upload, container, publish, permalink };
}

module.exports = { createInstagramApi, caption, MAX_SIZE };
