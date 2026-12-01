'use strict';

// Renews the Twitch user access token with the refresh token when it expires.
// https://dev.twitch.tv/docs/authentication/refresh-tokens/ : POST id.twitch.tv/oauth2/token, form-encoded.
// The refresh token may change on every use, so the new one is always saved. One renewal is shared by
// every channel: a refresh token allows at most 50 valid access tokens at once.
const TOKEN = 'https://id.twitch.tv/oauth2/token';

function createTwitchTokens({ credentials, fetcher = fetch }) {
  let running;

  async function available() {
    const saved = await credentials.all();
    return Boolean(saved.twitchClientId && saved.twitchRefreshToken);
  }

  async function refresh() {
    const saved = await credentials.all();
    if (!saved.twitchClientId || !saved.twitchRefreshToken) {
      throw new Error('Cadastre o Client ID, o Client Secret e o Refresh Token da Twitch em Credenciais para renovar o token sozinho.');
    }
    const body = new URLSearchParams({ client_id: saved.twitchClientId, grant_type: 'refresh_token', refresh_token: saved.twitchRefreshToken });
    if (saved.twitchClientSecret) body.set('client_secret', saved.twitchClientSecret);
    const response = await fetcher(TOKEN, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      const error = new Error(response.status === 400 || response.status === 401
        ? 'A Twitch recusou o Refresh Token. Gere um novo com o Twitch CLI e atualize em Credenciais.'
        : 'Não foi possível renovar o token da Twitch agora.');
      error.status = response.status;
      throw error;
    }
    await credentials.save({ twitchToken: data.access_token, ...(data.refresh_token ? { twitchRefreshToken: data.refresh_token } : {}) });
    return data.access_token;
  }

  // staleToken: the token that just failed. If another channel already renewed it, reuse the new one.
  async function renew(staleToken) {
    if (running) return running;
    const saved = await credentials.all();
    if (saved.twitchToken && saved.twitchToken !== staleToken) return saved.twitchToken;
    running = refresh().finally(() => { running = undefined; });
    return running;
  }

  return { renew, available };
}

module.exports = { createTwitchTokens };
