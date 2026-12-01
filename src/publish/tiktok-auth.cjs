'use strict';

const { createHash, randomBytes } = require('node:crypto');

// TikTok Login Kit for Desktop with PKCE and a loopback redirect to the local Cut Clip server.
// Endpoints and rules from https://developers.tiktok.com/doc/login-kit-desktop and
// https://developers.tiktok.com/doc/oauth-get-a-user-access-token (checked 2026-11-21).
const AUTH = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN = 'https://open.tiktokapis.com/v2/oauth/token/';
const SCOPES = ['user.info.basic', 'video.publish'];
// The redirect URI must match the one registered in the TikTok app exactly, so the port is fixed.
const REDIRECT_URI = 'http://127.0.0.1:4173/oauth/tiktok/callback';
const PENDING_TTL = 10 * 60000;

const base64url = buffer => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createTiktokAuth({ credentials, fetcher = fetch, now = Date.now }) {
  const pending = new Map();
  let access;

  async function client() {
    const saved = await credentials.all();
    if (!saved.tiktokClientKey || !saved.tiktokClientSecret) {
      throw new Error('Cadastre o Client key e o Client secret do TikTok em Credenciais.');
    }
    return { key: saved.tiktokClientKey, secret: saved.tiktokClientSecret, refresh: saved.tiktokRefreshToken };
  }

  async function begin() {
    const { key } = await client();
    for (const [state, entry] of pending) if (now() - entry.created > PENDING_TTL) pending.delete(state);
    const state = base64url(randomBytes(24));
    const verifier = base64url(randomBytes(48));
    pending.set(state, { verifier, created: now() });
    const url = new URL(AUTH);
    url.search = new URLSearchParams({
      client_key: key, scope: SCOPES.join(','), response_type: 'code', redirect_uri: REDIRECT_URI, state,
      // TikTok's desktop flow asks for the hex encoding of SHA256(verifier), not base64url as in RFC 7636.
      code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256',
    }).toString();
    return { url: url.toString(), state };
  }

  async function token(body) {
    const response = await fetcher(TOKEN, { method: 'POST', body: new URLSearchParams(body),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error || !data.access_token) {
      const error = new Error(data.error === 'invalid_grant'
        ? 'O acesso ao TikTok expirou ou foi revogado. Conecte a conta de novo em Contas.'
        : `O TikTok recusou o login${data.error ? ` (${data.error})` : ''}. Confira o Client key e o Client secret.`);
      error.code = data.error;
      throw error;
    }
    return data;
  }

  // Each refresh returns a new refresh token and invalidates the old one, so it is saved every time.
  async function keep(data) {
    if (data.refresh_token) await credentials.save({ tiktokRefreshToken: data.refresh_token });
    access = { token: data.access_token, openId: data.open_id, expires: now() + (Number(data.expires_in) || 7200) * 1000 };
  }

  async function finish({ code, state }) {
    const entry = pending.get(state);
    pending.delete(state);
    if (!entry || now() - entry.created > PENDING_TTL) throw new Error('O login do TikTok expirou. Tente conectar de novo.');
    if (typeof code !== 'string' || !code) throw new Error('O TikTok não devolveu a autorização.');
    const { key, secret } = await client();
    const data = await token({ client_key: key, client_secret: secret, code, grant_type: 'authorization_code',
      redirect_uri: REDIRECT_URI, code_verifier: entry.verifier });
    const granted = String(data.scope ?? '').split(',');
    if (!granted.includes('video.publish')) throw new Error('A permissão de publicar vídeos não foi concedida. Conecte de novo e aceite todas as permissões.');
    await keep(data);
  }

  async function accessToken() {
    if (access && access.expires - 60000 > now()) return access.token;
    const { key, secret, refresh } = await client();
    if (!refresh) throw new Error('Conecte a conta do TikTok em Contas.');
    try {
      await keep(await token({ client_key: key, client_secret: secret, grant_type: 'refresh_token', refresh_token: refresh }));
      return access.token;
    } catch (error) {
      if (error.code === 'invalid_grant') await credentials.remove('tiktokRefreshToken').catch(() => {});
      throw error;
    }
  }

  // Forgets the tokens locally. Revoking the access itself is done in the TikTok app (Settings, Security, Manage app permissions).
  async function disconnect() {
    access = undefined;
    if ((await credentials.all()).tiktokRefreshToken) await credentials.remove('tiktokRefreshToken');
  }

  return { begin, finish, accessToken, disconnect,
    connected: async () => Boolean((await credentials.all()).tiktokRefreshToken) };
}

module.exports = { createTiktokAuth, SCOPES, REDIRECT_URI };
