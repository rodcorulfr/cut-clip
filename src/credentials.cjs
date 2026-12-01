'use strict';

const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { readFile, rename, rm, writeFile } = require('node:fs/promises');
const { protect: protectWindows } = require('./protect.cjs');

// Platform credentials the user types when connecting. Saved encrypted for the current Windows user.
const FIELDS = {
  twitchToken: value => {
    const token = value.replace(/^oauth:/i, '');
    if (!/^[a-zA-Z0-9]{15,200}$/.test(token)) throw new Error('Informe um token da Twitch com acesso ao chat.');
    return token;
  },
  twitchClientId: value => {
    if (!/^[a-z0-9]{20,40}$/.test(value)) throw new Error('Informe o Client ID do app da Twitch.');
    return value;
  },
  twitchClientSecret: value => {
    if (!/^[a-z0-9]{20,60}$/.test(value)) throw new Error('Informe o Client Secret do app da Twitch.');
    return value;
  },
  twitchRefreshToken: value => {
    if (!/^[a-z0-9]{20,100}$/.test(value)) throw new Error('Informe o Refresh Token gerado pelo Twitch CLI.');
    return value;
  },
  youtubeKey: value => {
    if (!/^[a-zA-Z0-9_.-]{15,2048}$/.test(value)) throw new Error('Informe uma chave da API do YouTube válida.');
    return value;
  },
  youtubeOAuth: value => {
    if (!/^[a-zA-Z0-9_.-]{15,2048}$/.test(value)) throw new Error('Informe um token OAuth do YouTube válido.');
    return value;
  },
  kickRelay: value => {
    let url;
    try { url = new URL(value); } catch { throw new Error('Informe o endereço do receptor da Kick.'); }
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Informe apenas o endereço do receptor HTTPS da Kick.');
    }
    return url.origin;
  },
  youtubeClientId: value => {
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(value)) throw new Error('Informe o Client ID do Google (termina em .apps.googleusercontent.com).');
    return value;
  },
  youtubeClientSecret: value => {
    if (!/^[!-~]{10,200}$/.test(value)) throw new Error('Informe o Client Secret do Google.');
    return value;
  },
  // Saved by the OAuth flow only; never revealed in the panel.
  youtubeRefreshToken: value => {
    if (!/^[!-~]{20,2048}$/.test(value)) throw new Error('Token do YouTube inválido.');
    return value;
  },
  tiktokClientKey: value => {
    if (!/^[a-zA-Z0-9]{10,64}$/.test(value)) throw new Error('Informe o Client key do app do TikTok.');
    return value;
  },
  tiktokClientSecret: value => {
    if (!/^[!-~]{10,200}$/.test(value)) throw new Error('Informe o Client secret do app do TikTok.');
    return value;
  },
  // Saved by the OAuth flow only; never revealed in the panel.
  tiktokRefreshToken: value => {
    if (!/^[!-~]{20,4096}$/.test(value)) throw new Error('Token do TikTok inválido.');
    return value;
  },
  instagramAppId: value => {
    if (!/^\d{6,25}$/.test(value)) throw new Error('Informe o App ID do Instagram (só números).');
    return value;
  },
  instagramAppSecret: value => {
    if (!/^[!-~]{10,200}$/.test(value)) throw new Error('Informe o App Secret do Instagram.');
    return value;
  },
  // Optional: the redirect registered in the Meta app when it is not the local callback (for example HTTPS).
  instagramRedirectUri: value => {
    let url;
    try { url = new URL(value); } catch { throw new Error('Informe a URL de redirecionamento cadastrada no app da Meta.'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error('Informe a URL de redirecionamento cadastrada no app da Meta.');
    return url.toString();
  },
  // Saved by the OAuth flow only; never revealed in the panel.
  instagramToken: value => {
    if (!/^[!-~]{20,4096}$/.test(value)) throw new Error('Token do Instagram inválido.');
    return value;
  },
  instagramTokenAt: value => {
    if (!/^\d{10,16}$/.test(value)) throw new Error('Data do token do Instagram inválida.');
    return value;
  },
  instagramUserId: value => {
    if (!/^\d{3,30}$/.test(value)) throw new Error('Conta do Instagram inválida.');
    return value;
  },
  kickKey: value => {
    if (value.length < 32 || value.length > 512 || /[^!-~]/.test(value)) throw new Error('Informe a chave de acesso do receptor da Kick.');
    return value;
  },
};

const hint = value => value.length > 8 ? '••••' + value.slice(-4) : '••••';

// Publishing tokens of a Brand account (decision D13) are saved as "<field>:<accountId>" and checked like the field.
// The Principal accounts keep the plain names. Only tokens the OAuth flows save can be scoped.
const SCOPED = ['youtubeRefreshToken', 'tiktokRefreshToken', 'instagramToken', 'instagramTokenAt', 'instagramUserId'];
function validator(name) {
  if (Object.hasOwn(FIELDS, name)) return FIELDS[name];
  const match = /^([a-zA-Z]+):([a-z0-9-]{1,64})$/.exec(String(name));
  return match && SCOPED.includes(match[1]) ? FIELDS[match[1]] : undefined;
}

function createCredentials({ dataDirectory, protect = protectWindows }) {
  const file = path.join(dataDirectory, 'credenciais.dpapi');
  let values;
  let loading;
  let writes = Promise.resolve();

  async function load() {
    if (values) return values;
    loading ??= (async () => {
      values = existsSync(file) ? JSON.parse(await protect('decrypt', await readFile(file, 'utf8'))) : {};
      return values;
    })().finally(() => { loading = undefined; });
    return loading;
  }

  async function persist(next) {
    const secret = await protect('encrypt', JSON.stringify(next));
    const pending = file + '.' + randomBytes(6).toString('hex') + '.tmp';
    try {
      await writeFile(pending, secret, { flag: 'wx' });
      await rename(pending, file);
    } finally {
      await rm(pending, { force: true });
    }
    values = next;
  }

  // Serializes writes so two quick saves never overwrite each other.
  function update(change) {
    const work = writes.then(async () => persist(change({ ...(await load()) })));
    writes = work.catch(() => {});
    return work;
  }

  return {
    names: Object.keys(FIELDS),
    async summary() {
      const current = await load();
      return Object.fromEntries(Object.keys(FIELDS).map(name => [name,
        current[name] ? { saved: true, hint: hint(current[name]), updatedAt: current.updatedAt?.[name] } : { saved: false }]));
    },
    async get(name) {
      if (!validator(name)) throw new Error('Credencial desconhecida.');
      return (await load())[name];
    },
    async all() {
      return { ...(await load()) };
    },
    async save(input) {
      const entries = Object.entries(input ?? {}).filter(([name, value]) =>
        validator(name) && typeof value === 'string' && value.trim());
      if (!entries.length) throw new Error('Preencha ao menos uma credencial.');
      const checked = entries.map(([name, value]) => [name, validator(name)(value.trim())]);
      const now = new Date().toISOString();
      return update(current => {
        const updatedAt = { ...current.updatedAt };
        for (const [name, value] of checked) {
          current[name] = value;
          updatedAt[name] = now;
        }
        return { ...current, updatedAt };
      });
    },
    remove(name) {
      if (!validator(name)) return Promise.reject(new Error('Credencial desconhecida.'));
      return update(current => {
        const updatedAt = { ...current.updatedAt };
        delete current[name];
        delete updatedAt[name];
        return { ...current, updatedAt };
      });
    },
  };
}

module.exports = { createCredentials };
