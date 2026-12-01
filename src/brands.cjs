'use strict';

const { randomUUID } = require('node:crypto');

// Brands (Marcas, decision D13, docs/specs/hub-de-contas.md). A Brand is a niche profile (src/niches.cjs, internal name
// kept) plus its publishing accounts, at most one per platform. Watching credentials stay global; only publishing is
// per Brand. The accounts connected before this change belong to the Principal brand and keep their legacy
// credential and document names, so nothing already running changes.
const PRINCIPAL = 'principal';
const PLATFORMS = ['youtube', 'tiktok', 'instagram'];
const STATES = ['aquecendo', 'ativa', 'pausada', 'desconectada'];
const DOC = 'accounts';
const WARMUP_DAYS = 14;
const principalAccount = platform => `${PRINCIPAL}-${platform}`;
const LABELS = { youtube: 'Canal principal', tiktok: 'TikTok principal', instagram: 'Instagram principal' };

// Name of a per-account document or credential. The Principal accounts use the old name (no suffix).
const scoped = (name, accountId) => !accountId || accountId.startsWith(PRINCIPAL + '-') ? name : `${name}:${accountId}`;

function createBrands({ read, write, profiles = () => [], now = () => new Date().toISOString() }) {
  let accounts = read(DOC)?.data ?? [];
  // Migration: the accounts that existed before Brands become the Principal brand's, active, with their history.
  const missing = PLATFORMS.filter(platform => !accounts.some(account => account.id === principalAccount(platform)));
  if (missing.length) {
    accounts = [...accounts, ...missing.map(platform => ({ id: principalAccount(platform), brandId: PRINCIPAL, platform,
      name: LABELS[platform], externalId: null, state: 'ativa', createdAt: now(), warmupStartedAt: null }))];
    write(DOC, JSON.stringify(accounts));
  }
  const save = next => { write(DOC, JSON.stringify(next)); accounts = next; };
  const brandIds = () => new Set([PRINCIPAL, ...profiles().map(profile => profile.id)]);

  // The Brand a clip belongs to: the niche profile that watched it, otherwise Principal (avulsos, VOD, simulations).
  const brandOf = clip => clip?.brandId ?? clip?.profileId ?? PRINCIPAL;
  const list = () => accounts.map(account => ({ ...account }));
  const get = id => accounts.find(account => account.id === id);
  const forBrand = (brandId, platform) => accounts.find(account => account.brandId === brandId && account.platform === platform);
  // A Brand without its own account on a platform publishes through Principal there, as every clip did before D13.
  const accountFor = (clip, platform) => forBrand(brandOf(clip), platform) ?? forBrand(PRINCIPAL, platform) ?? null;

  // Warm-up of a new account (spec 4.1): days 1-3 one Short a day and manual only, days 4-7 two, days 8-14 three,
  // then the account turns 'ativa'. Returns null once warmed up (or for accounts that never warmed up, like Principal).
  function warmup(id, time = Date.now()) {
    const account = get(id);
    if (!account || account.state !== 'aquecendo' || !account.warmupStartedAt) return null;
    const day = Math.floor((time - Date.parse(account.warmupStartedAt)) / 86400000) + 1;
    // Asking about a future day after the ramp does not end the warm-up now; only the present does.
    if (day > WARMUP_DAYS) { if (time <= Date.now() + 60000) update(id, { state: 'ativa' }); return null; }
    return { day, of: WARMUP_DAYS, cap: day <= 3 ? 1 : day <= 7 ? 2 : 3, manual: day <= 3 };
  }

  function create(brandId, input) {
    if (!brandIds().has(brandId)) throw new Error('Marca não encontrada.');
    const platform = input?.platform;
    if (!PLATFORMS.includes(platform)) throw new Error('Escolha YouTube, TikTok ou Instagram.');
    if (forBrand(brandId, platform)) throw new Error('Esta Marca já tem uma conta nessa plataforma.');
    const name = String(input?.name ?? '').trim();
    if (!name || name.length > 60) throw new Error('Informe um nome de conta de até 60 caracteres.');
    const account = { id: randomUUID(), brandId, platform, name, externalId: null, state: 'aquecendo',
      createdAt: now(), warmupStartedAt: now() };
    save([...accounts, account]);
    return { ...account };
  }

  function update(id, input) {
    const account = get(id);
    if (!account) throw new Error('Conta não encontrada.');
    const next = { ...account };
    if (input?.name !== undefined) {
      const name = String(input.name).trim();
      if (!name || name.length > 60) throw new Error('Informe um nome de conta de até 60 caracteres.');
      next.name = name;
    }
    if (input?.state !== undefined) {
      if (!STATES.includes(input.state)) throw new Error('Estado inválido.');
      next.state = input.state;
    }
    if (input?.externalId !== undefined) {
      const external = input.externalId === null ? null : String(input.externalId);
      if (external && accounts.some(other => other.id !== id && other.platform === account.platform && other.externalId === external)) {
        const owner = accounts.find(other => other.externalId === external && other.platform === account.platform);
        throw new Error(`Este canal já está conectado como "${owner.name}".`);
      }
      next.externalId = external;
    }
    save(accounts.map(item => item.id === id ? next : item));
    return { ...next };
  }

  // Hands an account to another Brand (its credentials and history stay; ids keep their legacy names).
  function move(id, brandId) {
    const account = get(id);
    if (!account) throw new Error('Conta não encontrada.');
    if (!brandIds().has(brandId)) throw new Error('Marca não encontrada.');
    if (account.brandId === brandId) return { ...account };
    if (forBrand(brandId, account.platform)) throw new Error('A Marca de destino já tem uma conta nessa plataforma.');
    const next = { ...account, brandId };
    save(accounts.map(item => item.id === id ? next : item));
    return { ...next };
  }

  // Removing is for accounts without pending publications (checked by the caller). Principal accounts stay.
  function remove(id) {
    const account = get(id);
    if (!account) throw new Error('Conta não encontrada.');
    if (account.brandId === PRINCIPAL) throw new Error('As contas da Marca Principal não podem ser removidas.');
    save(accounts.filter(item => item.id !== id));
  }

  // The Brand an account belongs to, or null.
  const brandOfAccount = id => get(id)?.brandId ?? null;
  return { list, get, forBrand, accountFor, brandOf, brandOfAccount, create, update, move, remove, warmup };
}

module.exports = { createBrands, scoped, principalAccount, PRINCIPAL, PLATFORMS, STATES };
