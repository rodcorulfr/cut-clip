'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { scoped } = require('../brands.cjs');

// OAuth 2.0 for installed apps (Google "Desktop app" client) with PKCE and a loopback redirect to the
// local Cut Clip server. Endpoints from https://developers.google.com/identity/protocols/oauth2/native-app
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
// videos.update (make private) and videos.delete need the full youtube scope; youtube.upload alone cannot change or remove a video.
// A channel connected before this scope existed must be connected again to use the cleanup.
// yt-analytics.readonly feeds the channel metrics (decision D12); a channel connected before it must connect again.
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/yt-analytics.readonly'];
const PENDING_TTL = 10 * 60000;

const base64url = buffer => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createYoutubeAuth({ credentials, fetcher = fetch, now = Date.now, accountId }) {
  // Each Brand account has its own refresh token (D13); the Principal account keeps 'youtubeRefreshToken'.
  const TOKEN_KEY = scoped('youtubeRefreshToken', accountId);
  const pending = new Map();
  let access;

  async function client() {
    const saved = await credentials.all();
    if (!saved.youtubeClientId || !saved.youtubeClientSecret) {
      throw new Error('Cadastre o Client ID e o Client Secret do Google em Credenciais.');
    }
    return { id: saved.youtubeClientId, secret: saved.youtubeClientSecret, refresh: saved[TOKEN_KEY] };
  }

  async function begin(redirectUri) {
    const { id } = await client();
    for (const [key, entry] of pending) if (now() - entry.created > PENDING_TTL) pending.delete(key);
    const state = base64url(randomBytes(24));
    const verifier = base64url(randomBytes(48));
    pending.set(state, { verifier, redirectUri, created: now() });
    const url = new URL(AUTH);
    url.search = new URLSearchParams({
      client_id: id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '), state,
      code_challenge: base64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
      // select_account always shows the account and brand channel picker, so the right channel can be chosen.
      access_type: 'offline', prompt: 'select_account consent',
    }).toString();
    return { url: url.toString(), state };
  }

  async function token(body) {
    const response = await fetcher(TOKEN, { method: 'POST', body: new URLSearchParams(body),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error === 'invalid_grant'
        ? 'O acesso ao YouTube expirou ou foi revogado. Conecte o canal de novo em Contas.'
        : 'O Google recusou o login do YouTube. Confira o Client ID e o Client Secret.');
      error.code = data.error;
      throw error;
    }
    return data;
  }

  async function finish({ code, state }) {
    const entry = pending.get(state);
    pending.delete(state);
    if (!entry || now() - entry.created > PENDING_TTL) throw new Error('O login do YouTube expirou. Tente conectar de novo.');
    if (typeof code !== 'string' || !code) throw new Error('O Google não devolveu a autorização.');
    const { id, secret } = await client();
    const data = await token({ client_id: id, client_secret: secret, code, code_verifier: entry.verifier,
      grant_type: 'authorization_code', redirect_uri: entry.redirectUri });
    if (!data.refresh_token) throw new Error('O Google não enviou o acesso permanente. Remova o Cut Clip das permissões da sua conta Google e conecte de novo.');
    await credentials.save({ [TOKEN_KEY]: data.refresh_token });
    access = { token: data.access_token, expires: now() + (Number(data.expires_in) || 3600) * 1000 };
  }

  // force skips the cache: used after a 401 on a token that should still be valid.
  async function accessToken(force = false) {
    if (!force && access && access.expires - 60000 > now()) return access.token;
    const { id, secret, refresh } = await client();
    if (!refresh) throw new Error('Conecte o canal do YouTube em Contas.');
    try {
      const data = await token({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' });
      access = { token: data.access_token, expires: now() + (Number(data.expires_in) || 3600) * 1000 };
      return access.token;
    } catch (error) {
      if (error.code === 'invalid_grant') await credentials.remove(TOKEN_KEY).catch(() => {});
      throw error;
    }
  }

  // revoke: false only drops the local token. Google revokes the whole grant of this client for the Google account,
  // so revoking one account's token also logs out every other hub account that the same Google login authorized.
  async function disconnect({ revoke = true } = {}) {
    const saved = await credentials.all();
    access = undefined;
    if (saved[TOKEN_KEY]) {
      if (revoke) {
        await fetcher(REVOKE, { method: 'POST', body: new URLSearchParams({ token: saved[TOKEN_KEY] }),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000) }).catch(() => {});
      }
      await credentials.remove(TOKEN_KEY);
    }
  }

  return { begin, finish, accessToken, disconnect,
    connected: async () => Boolean((await credentials.all())[TOKEN_KEY]) };
}

module.exports = { createYoutubeAuth, SCOPES };
