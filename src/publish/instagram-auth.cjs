'use strict';

const { randomBytes } = require('node:crypto');

// Business Login for Instagram (Instagram API with Instagram Login). Endpoints and rules from (checked 2026-11-21):
// https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login
// https://developers.facebook.com/docs/instagram-platform/reference/access_token
// https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token
// Code: 1 h, single use. Short token: 1 h. Long token: 60 days; refreshable once it is 24 h old and still valid.
const AUTH = 'https://www.instagram.com/oauth/authorize';
const SHORT = 'https://api.instagram.com/oauth/access_token';
const LONG = 'https://graph.instagram.com/access_token';
const REFRESH = 'https://graph.instagram.com/refresh_access_token';
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];
const REDIRECT_URI = 'http://127.0.0.1:4173/oauth/instagram/callback';
const PENDING_TTL = 10 * 60000;
const DAY = 86400000;
const REFRESH_AFTER = 7 * DAY;

const base64url = buffer => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createInstagramAuth({ credentials, fetcher = fetch, now = Date.now }) {
  const pending = new Map();

  async function saved() {
    const all = await credentials.all();
    if (!all.instagramAppId || !all.instagramAppSecret) throw new Error('Cadastre o App ID e o App Secret do Instagram em Credenciais.');
    return all;
  }

  // The redirect registered in the Meta app; a custom one (for example HTTPS) is finished by pasting the final address.
  const redirectOf = all => all.instagramRedirectUri || REDIRECT_URI;

  async function begin() {
    const all = await saved();
    for (const [state, entry] of pending) if (now() - entry.created > PENDING_TTL) pending.delete(state);
    const state = base64url(randomBytes(24));
    pending.set(state, { created: now() });
    const url = new URL(AUTH);
    url.search = new URLSearchParams({ client_id: all.instagramAppId, redirect_uri: redirectOf(all), response_type: 'code',
      scope: SCOPES.join(','), state, enable_fb_login: 'false' }).toString();
    return { url: url.toString(), state, redirect: redirectOf(all), manual: redirectOf(all) !== REDIRECT_URI };
  }

  async function request(url, options, fallback) {
    const response = await fetcher(url, { ...options, signal: AbortSignal.timeout(15000) });
    const body = await response.json().catch(() => ({}));
    const data = Array.isArray(body.data) ? body.data[0] ?? {} : body;
    if (!response.ok || body.error || body.error_type || !data.access_token) {
      const message = body.error?.message ?? body.error_message;
      const error = new Error(`${fallback}${message ? ` (${message})` : ''}`);
      error.code = body.error?.code ?? body.code;
      throw error;
    }
    return data;
  }

  async function keep(data, userId) {
    const fields = { instagramToken: data.access_token, instagramTokenAt: String(now()) };
    if (userId) fields.instagramUserId = String(userId);
    await credentials.save(fields);
  }

  async function finish({ code, state }) {
    const entry = pending.get(state);
    pending.delete(state);
    if (!entry || now() - entry.created > PENDING_TTL) throw new Error('O login do Instagram expirou. Tente conectar de novo.');
    if (typeof code !== 'string' || !code) throw new Error('O Instagram não devolveu a autorização.');
    const all = await saved();
    const short = await request(SHORT, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: all.instagramAppId, client_secret: all.instagramAppSecret, grant_type: 'authorization_code',
        redirect_uri: redirectOf(all), code: code.replace(/#_$/, '') }) },
    'O Instagram recusou o login. Confira o App ID, o App Secret e a URL de redirecionamento');
    const granted = Array.isArray(short.permissions) ? short.permissions : String(short.permissions ?? '').split(',');
    if (short.permissions && !granted.includes('instagram_business_content_publish')) {
      throw new Error('A permissão de publicar não foi concedida. Conecte de novo e aceite todas as permissões.');
    }
    const url = new URL(LONG);
    url.search = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: all.instagramAppSecret, access_token: short.access_token }).toString();
    await keep(await request(url, { method: 'GET' }, 'O Instagram não liberou o acesso de longa duração'), short.user_id);
  }

  // When the registered redirect is not this server, the user pastes the address the browser ended on.
  async function finishPasted(address) {
    let url;
    try { url = new URL(String(address ?? '').trim()); } catch { throw new Error('Cole o endereço completo que apareceu no navegador depois de autorizar.'); }
    if (url.searchParams.get('error')) throw new Error('A autorização foi cancelada no Instagram.');
    return finish({ code: url.searchParams.get('code'), state: url.searchParams.get('state') });
  }

  async function accessToken() {
    const all = await credentials.all();
    if (!all.instagramToken) throw new Error('Conecte a conta do Instagram em Contas.');
    // Unified-login tokens (EAA...) are system user tokens that do not expire and are not refreshed here.
    if (/^EAA/.test(all.instagramToken)) return all.instagramToken;
    // A token pasted in Credenciais (generated in the Meta app dashboard) has no date yet: it counts from now.
    if (!all.instagramTokenAt) {
      await credentials.save({ instagramTokenAt: String(now()) });
      return all.instagramToken;
    }
    const age = now() - Number(all.instagramTokenAt);
    if (age >= 60 * DAY) {
      await credentials.remove('instagramToken').catch(() => {});
      throw new Error('O acesso ao Instagram expirou (60 dias sem uso). Conecte a conta de novo em Contas.');
    }
    if (age < REFRESH_AFTER) return all.instagramToken;
    const url = new URL(REFRESH);
    url.search = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: all.instagramToken }).toString();
    try {
      const data = await request(url, { method: 'GET' }, 'Não foi possível renovar o acesso ao Instagram');
      await keep(data);
      return data.access_token;
    } catch (error) {
      // A failed refresh keeps the current token while it is still valid.
      if (error.code === 190) { await credentials.remove('instagramToken').catch(() => {}); throw new Error('O acesso ao Instagram foi revogado. Conecte a conta de novo em Contas.'); }
      return all.instagramToken;
    }
  }

  async function userId() {
    const id = (await credentials.all()).instagramUserId;
    if (!id) throw new Error('Conecte a conta do Instagram em Contas.');
    return id;
  }

  // Forgets the token locally. Revoking it is done in Instagram: Settings, Website permissions, Apps and websites.
  async function disconnect() {
    const all = await credentials.all();
    for (const key of ['instagramToken', 'instagramTokenAt', 'instagramUserId']) if (all[key]) await credentials.remove(key);
  }

  return { begin, finish, finishPasted, accessToken, userId, disconnect,
    connected: async () => Boolean((await credentials.all()).instagramToken) };
}

module.exports = { createInstagramAuth, SCOPES, REDIRECT_URI };
