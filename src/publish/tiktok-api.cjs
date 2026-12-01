'use strict';

const { open, stat } = require('node:fs/promises');

// TikTok Content Posting API, Direct Post with FILE_UPLOAD. Rules from (checked 2026-11-21):
// https://developers.tiktok.com/doc/content-posting-api-reference-direct-post
// https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
// https://developers.tiktok.com/doc/content-posting-api-reference-query-creator-info
// https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
const API = 'https://open.tiktokapis.com/v2/';
const MB = 1024 * 1024;
const CHUNK = 10 * MB;
const ERRORS = {
  // The account itself must be private (TikTok app: Settings, Privacy, Private account), not only the post.
  unaudited_client_can_only_post_to_private_accounts: 'App ainda sem auditoria do TikTok: a conta precisa estar como privada no app do TikTok (Configurações, Privacidade, Conta privada).',
  privacy_level_option_mismatch: 'A privacidade escolhida não está disponível para essa conta do TikTok.',
  spam_risk_too_many_posts: 'A conta atingiu o limite diário de posts pela API do TikTok.',
  spam_risk_user_banned_from_posting: 'O TikTok bloqueou novos posts dessa conta.',
  reached_active_user_cap: 'O app atingiu a cota diária de usuários do TikTok.',
  access_token_invalid: 'O acesso ao TikTok expirou. Conecte a conta de novo em Contas.',
  scope_not_authorized: 'A conta foi conectada sem permissão de publicar. Conecte de novo e aceite todas as permissões.',
  rate_limit_exceeded: 'Muitas chamadas ao TikTok em pouco tempo. Tente de novo em alguns minutos.',
};

// Chunks: at least 5 MB and at most 64 MB; files under 5 MB must go whole; the remainder joins the last chunk.
// Clips up to 64 MB go in a single request, which fits every Short Cut Clip renders.
function chunkPlan(size) {
  if (!Number.isFinite(size) || size <= 0) throw new Error('Arquivo de vídeo vazio.');
  if (size <= 64 * MB) return { chunkSize: size, count: 1 };
  const count = Math.floor(size / CHUNK);
  if (count > 1000) throw new Error('O vídeo é grande demais para o TikTok.');
  return { chunkSize: CHUNK, count };
}

// Title (the caption) up to 2200 UTF-16 units, hashtags included.
function caption({ title, hashtags = [] }) {
  const tags = hashtags.map(tag => '#' + String(tag).replace(/^#/, '')).filter(tag => tag.length > 1 && tag.toLowerCase() !== '#shorts');
  const text = [String(title ?? '').trim(), tags.join(' ')].filter(Boolean).join(' ');
  return text.slice(0, 2200);
}

function createTiktokApi({ token, fetcher = fetch }) {
  async function call(path, body) {
    const response = await fetcher(API + path, { method: 'POST', body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json; charset=UTF-8' },
      signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => ({}));
    const code = data.error?.code;
    if (!response.ok || (code && code !== 'ok')) {
      const error = new Error(ERRORS[code] ?? `O TikTok respondeu com HTTP ${response.status}${code ? ` (${code})` : ''}.`);
      Object.assign(error, { status: response.status, code });
      throw error;
    }
    return data.data ?? {};
  }

  async function creator() {
    const data = await call('post/publish/creator_info/query/');
    return { username: data.creator_username, nickname: data.creator_nickname, avatar: data.creator_avatar_url,
      privacy: data.privacy_level_options ?? [], maxDuration: data.max_video_post_duration_sec,
      commentDisabled: Boolean(data.comment_disabled), duetDisabled: Boolean(data.duet_disabled), stitchDisabled: Boolean(data.stitch_disabled) };
  }

  async function upload({ file, title, privacy, info }) {
    const { size } = await stat(file);
    const { chunkSize, count } = chunkPlan(size);
    if (!info.privacy.includes(privacy)) throw new Error(ERRORS.privacy_level_option_mismatch);
    const init = await call('post/publish/video/init/', {
      post_info: { title, privacy_level: privacy, disable_comment: info.commentDisabled,
        disable_duet: info.duetDisabled, disable_stitch: info.stitchDisabled },
      source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: count },
    });
    if (!init.upload_url || !init.publish_id) throw new Error('O TikTok não abriu o envio do vídeo.');
    const handle = await open(file, 'r');
    try {
      for (let index = 0; index < count; index += 1) {
        const first = index * chunkSize;
        const last = index === count - 1 ? size - 1 : first + chunkSize - 1;
        const buffer = Buffer.alloc(last - first + 1);
        await handle.read(buffer, 0, buffer.length, first);
        let response;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          response = await fetcher(init.upload_url, { method: 'PUT', body: buffer, signal: AbortSignal.timeout(5 * 60000),
            headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(buffer.length), 'Content-Range': `bytes ${first}-${last}/${size}` } });
          if (response.status < 500) break;
        }
        const expected = index === count - 1 ? [201] : [206];
        if (!expected.includes(response.status)) {
          throw new Error(response.status === 403 ? 'O link de envio do TikTok expirou. Tente de novo.' : `O envio ao TikTok falhou (HTTP ${response.status}).`);
        }
      }
    } finally {
      await handle.close();
    }
    return { publishId: init.publish_id };
  }

  async function status(publishId) {
    const data = await call('post/publish/status/fetch/', { publish_id: publishId });
    return { status: data.status, reason: data.fail_reason, postIds: data.publicaly_available_post_id ?? [] };
  }

  return { creator, upload, status };
}

module.exports = { createTiktokApi, chunkPlan, caption };
