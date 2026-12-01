'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createYoutubeAuth } = require('../src/publish/youtube-auth.cjs');
const { createYoutubeApi, videoResource } = require('../src/publish/youtube-api.cjs');
const { createPublisher, planSlot, adaptInterval, dailyCapacity, hourScores } = require('../src/publish/scheduler.cjs');

const MIN = 60000;
const T0 = Date.parse('2026-11-19T20:00:00Z');

function memoryCredentials(initial = {}) {
  const values = { ...initial };
  return {
    all: async () => ({ ...values }),
    save: async input => { Object.assign(values, input); },
    remove: async name => { delete values[name]; },
    values,
  };
}

test('o horário respeita o intervalo, a madrugada e prefere as janelas de pico', () => {
  const base = { readyAt: T0, deadline: T0 + 6 * 60 * MIN, interval: 240, score: 80, now: T0 };
  assert.equal(planSlot({ ...base, taken: [] }), T0 + 3 * MIN);
  assert.equal(planSlot({ ...base, taken: [T0 + 5 * MIN] }), T0 + 245 * MIN, '4 h depois do vizinho');
  assert.equal(planSlot({ ...base, deadline: T0 + 200 * MIN, taken: [T0 + 5 * MIN] }), null, 'sem horário livre antes do prazo');
  assert.equal(planSlot({ ...base, interval: 360, score: 95, taken: [T0 + 5 * MIN] }), T0 + 35 * MIN, 'nota 95 usa o piso de 30 min');
  const better = planSlot({ ...base, taken: [], hourScore: time => time >= T0 + 10 * MIN ? 1 : 0 });
  assert.equal(better, T0 + 10 * MIN, 'um horário claramente melhor vence alguns minutos de espera');
  const night = Date.parse('2026-11-20T04:30:00Z');
  assert.equal(planSlot({ ...base, readyAt: night, now: night, deadline: night + 6 * 60 * MIN, taken: [] }), Date.parse('2026-11-20T09:00:00Z'), 'nada entre 01h e 06h');
  assert.equal(planSlot({ ...base, notBefore: T0 + 60 * MIN, taken: [] }), T0 + 63 * MIN, 'não antes do horário pedido');
  assert.equal(planSlot({ ...base, taken: [], full: time => time < T0 + 30 * MIN }), T0 + 30 * MIN, 'dia cheio é pulado');
});

test('a cota do YouTube volta à meia-noite do Pacífico e o limite diário respeita a cota', () => {
  const { nextQuotaReset, QUOTA_DAILY } = require('../src/publish/scheduler.cjs');
  // 20/11/2026 is standard time (UTC-8): midnight Pacific = 08:00Z, plus 5 min of margin.
  const reset = nextQuotaReset(Date.parse('2026-11-20T15:00:00Z'));
  assert.ok(reset >= Date.parse('2026-11-21T08:05:00Z') && reset < Date.parse('2026-11-21T08:20:00Z'));
  assert.equal(QUOTA_DAILY, 10);
});

test('limpeza: candidato só com 7 dias, poucas views, sem curtidas; ocultar e excluir exigem candidato', async () => {
  const database = new DatabaseSync(':memory:');
  let clock = T0 + 10 * 24 * 60 * MIN;
  const calls = [];
  const publisher = createPublisher({ database, auth: { connected: async () => true }, getClips: () => [], jobFor: () => null,
    shortFile: id => `${id}`, read: () => null, write: () => {}, now: () => clock,
    api: { hide: async id => calls.push(['hide', id]), remove: async id => calls.push(['remove', id]), videos: async () => [] } });
  const add = (id, slot, payload) => database.prepare(`INSERT INTO publications (clip_id, mode, status, slot_at, video_id, payload) VALUES (?, 'manual', 'publicado', ?, ?, ?)`)
    .run(id, slot, `v${id}`, JSON.stringify(payload));
  add(1, T0, { views7d: 3 });                 // old, few views: candidate
  add(2, T0, { views7d: 3, likes: 1 });       // has a like: protected
  add(3, T0, { views7d: 500 });               // good: protected
  add(4, clock - 2 * 24 * 60 * MIN, { views7d: 3 }); // only 2 days: protected
  const flags = Object.fromEntries(publisher.list().map(row => [row.clip_id, Boolean(row.cleanup)]));
  assert.deepEqual(flags, { 1: true, 2: false, 3: false, 4: false });
  await assert.rejects(publisher.clean(3, 'hide'), /não é candidato/);
  await assert.rejects(publisher.clean(4, 'erase'), /Só dá para excluir/);
  await publisher.clean(1, 'hide');
  assert.deepEqual(calls, [['hide', 'v1']]);
  assert.equal(publisher.list().find(row => row.clip_id === 1).status, 'privado');
  await publisher.clean(1, 'erase');
  assert.deepEqual(calls.at(-1), ['remove', 'v1']);
  assert.equal(publisher.list().find(row => row.clip_id === 1).status, 'excluido');
});

test('a capacidade diária cabe entre 06h e 01h conforme o intervalo', () => {
  assert.equal(dailyCapacity(30).max, 38);
  assert.equal(dailyCapacity(60).max, 19);
  assert.equal(dailyCapacity(240).max, 5);
  assert.equal(dailyCapacity(720).max, 2);
  assert.equal(dailyCapacity(60).recommended, 4);
  assert.equal(dailyCapacity(720).recommended, 2);
  assert.deepEqual(dailyCapacity(60).windows, ['11:30 às 13:00', '16:30 às 18:30', '20:00 às 22:30']);
});

test('o intervalo diminui sem perda de alcance e aumenta quando os Shorts próximos rendem menos', () => {
  const make = (gap, views) => ({ gap, views1h: views });
  const even = [...Array(6).fill(0).map(() => make(80, 100)), ...Array(6).fill(0).map(() => make(300, 100))];
  assert.equal(adaptInterval(even, 90).interval, 60);
  const loss = [...Array(6).fill(0).map(() => make(80, 60)), ...Array(6).fill(0).map(() => make(300, 100))];
  assert.equal(adaptInterval(loss, 90).interval, 120);
  assert.equal(adaptInterval(even, 50).interval, 30, 'piso de 30 min');
  assert.equal(adaptInterval(loss, 230).interval, 240, 'teto de 4 h');
  assert.equal(adaptInterval(even.slice(0, 5), 90).interval, 90, 'espera 10 Shorts com métricas');
});

test('o horário aprendido usa mediana, exige amostra e tem peso limitado', () => {
  // Brasília = UTC-3: 22:00Z is 19h, 23:00Z is 20h.
  const at = (hour, day) => Date.parse(`2026-11-${String(day).padStart(2, '0')}T${hour}:10:00Z`);
  const real = [225, 221, 0, 2].map((views1h, i) => ({ slot: at(22, 10 + i), views1h }))
    .concat([1, 0, 1, 1, 1].map((views1h, i) => ({ slot: at(23, 10 + i), views1h })));
  const score = hourScores(real);
  assert.equal(score(at(22, 20)), 0, 'caso real de 19/11: 9 Shorts não bastam para confiar no canal');
  const many = [...Array(12).fill(0).map((_, i) => ({ slot: at(22, 1 + i), views1h: i < 2 ? 5000 : 100 })),
    ...Array(12).fill(0).map((_, i) => ({ slot: at(23, 1 + i), views1h: 100 }))];
  assert.equal(hourScores(many)(at(22, 20)), 0, 'dois Shorts fora da curva não mudam a mediana da hora');
  const strong = [...Array(12).fill(0).map((_, i) => ({ slot: at(22, 1 + i), views1h: 1000 })),
    ...Array(12).fill(0).map((_, i) => ({ slot: at(23, 1 + i), views1h: 100 }))];
  assert.equal(hourScores(strong)(at(22, 20)), 0.5, 'bônus limitado ao tamanho da janela de pico');
  assert.equal(hourScores(strong)(at(15, 20)), 0, 'hora sem 5 Shorts medidos não conta');
});

test('corte de live completa (VOD) nunca é publicado sozinho, mesmo no modo automático', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-vod-publish-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  const clips = [{ id: -1, score: 95, status: 'pending', origin: 'vod', channel: 'x', detectedAt: new Date(T0 - 5 * MIN).toISOString() },
    { id: -2, score: 95, status: 'pending', channel: 'x', detectedAt: new Date(T0 - 5 * MIN).toISOString() }];
  const job = { status: 'working', shortReadyAt: new Date(T0).toISOString(),
    early: { hook: { text: 'Gancho' }, short: { duration: 40 }, youtube: { title: 'T', description: 'D', hashtags: ['#Shorts'] } } };
  const uploads = [];
  const docs = new Map();
  const publisher = createPublisher({ database, getClips: () => clips, jobFor: () => job, shortFile: () => path.join(folder, 'curto.mp4'),
    auth: { connected: async () => true }, now: () => T0, report() {},
    api: { upload: async () => { uploads.push(1); return { id: 'v' + uploads.length }; }, videos: async () => [] },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  await publisher.tick();
  const ids = publisher.list().map(row => row.clip_id);
  assert.deepEqual(ids, [-2], 'só o corte da live ao vivo entra no automático');
});

test('regras salvas na cadência antiga migram para a nova', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-cadence-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  const docs = new Map([['youtube-settings', JSON.stringify({ mode: 'manual', minScore: 80, interval: 300, fixedInterval: null, dailyLimit: 2, test: false })]]);
  const publisher = createPublisher({ database, report() {}, getClips: () => [], jobFor: () => undefined, shortFile: () => '',
    auth: { connected: async () => true }, api: { channel: async () => ({ title: 'Canal' }) }, now: () => T0,
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  const status = await publisher.status();
  assert.deepEqual([status.settings.interval, status.settings.dailyLimit, status.settings.mode, status.settings.minScore], [60, 4, 'manual', 80]);
  publisher.saveSettings({ dailyLimit: 2 });
  assert.equal((await publisher.status()).settings.dailyLimit, 2, 'depois de migrar, a escolha do usuário fica');
  assert.throws(() => publisher.saveSettings({ fixedInterval: 20 }), /30 e 720/);
});

test('um Short viral não pausa novos envios e a capacidade aparece no status', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-viral-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  const publisher = createPublisher({ database, report() {}, getClips: () => [], jobFor: () => undefined, shortFile: () => '',
    auth: { connected: async () => true }, api: { channel: async () => ({ title: 'Canal' }) }, now: () => T0, read: () => undefined, write() {} });
  const insert = database.prepare("INSERT INTO publications (clip_id, mode, status, slot_at, payload) VALUES (?, 'auto', 'publicado', ?, ?)");
  [100, 100, 100, 100, 100].forEach((views, index) => insert.run(-10 - index, T0 - (index + 2) * 24 * 60 * MIN, JSON.stringify({ views1h: views })));
  let status = await publisher.status();
  assert.deepEqual([status.capacity.max, status.capacity.limit, status.capacity.remaining], [19, 4, 4]);
  insert.run(-20, T0 - 3 * 60 * MIN, JSON.stringify({ views1h: 450 }));
  status = await publisher.status();
  assert.equal(status.capacity.viralUntil, undefined);
  assert.equal(status.capacity.remaining, 3);
  const { best, soon } = publisher.preview({ id: -9, score: 80 });
  assert.ok(best < T0 + 21 * 60 * MIN, 'sem pausa de 24 h depois do viral');
  assert.ok(soon && soon <= T0 + 2 * 60 * MIN, 'cabe nas próximas 2 horas');
});

test('o login do Google usa PKCE, guarda o acesso permanente e pede reconexão quando ele é revogado', async () => {
  const credentials = memoryCredentials({ youtubeClientId: 'abc.apps.googleusercontent.com', youtubeClientSecret: 'segredo-123' });
  const calls = [];
  let refreshFails = false;
  const auth = createYoutubeAuth({ credentials, fetcher: async (url, options) => {
    calls.push({ url, body: Object.fromEntries(options.body) });
    if (refreshFails) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    return Response.json({ access_token: 'acesso', refresh_token: 'permanente-1234567890', expires_in: 3600 });
  } });
  const { url, state } = await auth.begin('http://127.0.0.1:4173/oauth/youtube/callback');
  const params = new URL(url).searchParams;
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.match(params.get('scope'), /youtube\.upload/);
  await assert.rejects(auth.finish({ code: 'x', state: 'outro' }), /expirou/);
  const second = await auth.begin('http://127.0.0.1:4173/oauth/youtube/callback');
  await auth.finish({ code: 'codigo', state: second.state });
  const exchange = calls.at(-1).body;
  assert.equal(exchange.grant_type, 'authorization_code');
  assert.equal(createHash('sha256').update(exchange.code_verifier).digest('base64url'), new URL(second.url).searchParams.get('code_challenge'));
  assert.equal(credentials.values.youtubeRefreshToken, 'permanente-1234567890');
  assert.equal(await auth.accessToken(), 'acesso');
  assert.ok(state);

  // Dropping locally (repeated channel, or another hub account still connected) never revokes the shared Google grant.
  const before = calls.length;
  await auth.disconnect({ revoke: false });
  assert.equal(calls.length, before, 'nada vai ao endpoint de revogação');
  assert.equal(credentials.values.youtubeRefreshToken, undefined);
  const third = await auth.begin('http://127.0.0.1:4173/oauth/youtube/callback');
  await auth.finish({ code: 'codigo', state: third.state });
  await auth.disconnect();
  assert.equal(calls.at(-1).url, 'https://oauth2.googleapis.com/revoke');
  assert.equal(credentials.values.youtubeRefreshToken, undefined);
  await auth.begin('http://127.0.0.1:4173/oauth/youtube/callback').then(next => auth.finish({ code: 'codigo', state: next.state }));

  const fresh = createYoutubeAuth({ credentials, fetcher: async () => Response.json({ error: 'invalid_grant' }, { status: 400 }) });
  refreshFails = true;
  await assert.rejects(fresh.accessToken(), /Conecte o canal de novo/);
  assert.equal(credentials.values.youtubeRefreshToken, undefined);
});

test('o upload retomável envia o Short privado com horário de publicação', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-upload-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'curto.mp4');
  writeFileSync(file, Buffer.alloc(1024, 1));
  const calls = [];
  const api = createYoutubeApi({ token: async () => 'acesso', fetcher: async (url, options) => {
    calls.push({ url: String(url), options });
    if (options.method === 'POST') return new Response(null, { status: 200, headers: { Location: 'https://upload.example/sessao' } });
    for await (const chunk of options.body) assert.equal(chunk.length, 1024);
    return Response.json({ id: 'video123' }, { status: 201 });
  } });
  const resource = videoResource({ title: 'A Lúcia <não> queria', description: 'Trecho.', hashtags: ['#snopey', '#Shorts'], publishAt: T0 });
  assert.equal(resource.snippet.title, 'A Lúcia não queria');
  assert.deepEqual(resource.status, { privacyStatus: 'private', selfDeclaredMadeForKids: false, publishAt: new Date(T0).toISOString() });
  assert.equal(videoResource({ title: 'x', publishAt: T0, test: true }).status.publishAt, undefined, 'modo teste não agenda');
  const video = await api.upload({ file, resource });
  assert.equal(video.id, 'video123');
  assert.match(calls[0].url, /uploadType=resumable/);
  assert.equal(calls[0].options.headers['X-Upload-Content-Length'], '1024');
  assert.equal(calls[1].url, 'https://upload.example/sessao');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer acesso');
});

test('o agendador publica até 30 min após o pico, espaça os Shorts e respeita o veto', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  let now = T0;
  const docs = new Map();
  const uploads = [];
  const removed = [];
  const states = new Map();
  const api = {
    channel: async () => ({ title: 'Canal' }),
    upload: async ({ resource }) => {
      uploads.push(resource);
      const id = 'v' + uploads.length;
      states.set(id, 'private');
      return { id };
    },
    remove: async id => { removed.push(id); },
    videos: async ids => ids.map(id => ({ id, status: { privacyStatus: states.get(id) }, statistics: { viewCount: '500' } })),
  };
  const clip = (id, score, minutesAgo = 5) => ({ id, score, status: 'pending', channel: 'snopey', detectedAt: new Date(now - minutesAgo * MIN).toISOString() });
  const clips = [clip(-1, 80), clip(-2, 75), clip(-3, 50), clip(-4, 85)];
  const jobs = new Map();
  for (const item of clips) {
    const dir = path.join(folder, String(item.id));
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'curto.mp4'), 'video');
    const hook = item.id === -4 ? null : { text: 'Gancho' };
    jobs.set(item.id, { status: 'working', shortReadyAt: new Date(now).toISOString(),
      early: { hook, short: { duration: 40 }, youtube: { title: 'Título ' + item.id, description: 'D', hashtags: ['#Shorts'] } } });
  }
  const publisher = createPublisher({ database, getClips: () => clips, jobFor: id => jobs.get(id), shortFile: id => path.join(folder, String(id), 'curto.mp4'),
    auth: { connected: async () => true }, api, now: () => now, report() {},
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  publisher.saveSettings({ test: false });

  await publisher.tick();
  const rows = new Map(publisher.list().map(row => [row.clip_id, row]));
  assert.equal(rows.get(-1).status, 'agendado');
  assert.equal(rows.get(-1).slot_at, T0 + 3 * MIN);
  assert.equal(rows.get(-2).status, 'expirado', 'o segundo corte não cabe: o intervalo padrão é de 1 h e o prazo é de 30 min');
  assert.equal(rows.has(-3), false, 'nota abaixo do mínimo não vai sozinho');
  assert.equal(rows.has(-4), false, 'sem gancho real não vai sozinho');
  assert.equal(uploads[0].status.publishAt, new Date(T0 + 3 * MIN).toISOString());

  clips[2].score = 95;
  clips[2].detectedAt = new Date(now - 29 * MIN).toISOString();
  await publisher.tick();
  assert.equal(publisher.list().find(row => row.clip_id === -3).status, 'expirado', 'passou do prazo de 30 min');

  now = T0 + 4 * MIN;
  states.set('v1', 'public');
  await publisher.tick();
  assert.equal(publisher.list().find(row => row.clip_id === -1).status, 'publicado');

  // Manual publishing without a time takes the next free slot, even beyond the 30-minute window.
  const busy = publisher.approve(clips[2]);
  assert.equal(busy.slot_at, T0 + 180 * MIN, 'aprovação manual às 17h (Brasília): vai para as 20h, a hora de maior audiência das próximas 24 h');
  database.prepare('DELETE FROM publications WHERE clip_id = ?').run(clips[2].id);
  const manual = publisher.approve(clips[3], T0 + 50 * MIN);
  assert.equal(manual.status, 'planejado');
  await publisher.tick();
  assert.equal(publisher.list().find(row => row.clip_id === -4).status, 'planejado', 'só sobe perto do horário e 30 min depois do envio anterior');
  now = T0 + 40 * MIN;
  await publisher.tick();
  assert.equal(publisher.list().find(row => row.clip_id === -4).status, 'agendado');
  assert.throws(() => publisher.approve(clips[3]), /já está no YouTube/);
  await publisher.veto(-4);
  assert.deepEqual(removed, ['v2']);
  assert.equal(publisher.list().find(row => row.clip_id === -4).status, 'cancelado');
});

test('no modo teste o Short sobe privado sem agendamento', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-test-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  const uploads = [];
  const publisher = createPublisher({ database, report() {},
    getClips: () => [{ id: -1, score: 90, status: 'pending', detectedAt: new Date(T0).toISOString() }],
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { hook: { text: 'G' }, short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), auth: { connected: async () => true }, now: () => T0,
    api: { upload: async ({ resource }) => { uploads.push(resource); return { id: 'v1' }; }, videos: async () => [] },
    read: () => undefined, write() {} });
  await publisher.tick();
  assert.equal(publisher.list()[0].status, 'teste');
  assert.equal(uploads[0].status.publishAt, undefined);
  assert.equal(uploads[0].status.privacyStatus, 'private');
});

test('o envio confirmado pelo YouTube avisa para limpar o corte, mas não no modo teste', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-confirm-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  const confirmed = [];
  const docs = new Map();
  const publisher = createPublisher({ database, report() {}, onConfirmed: id => confirmed.push(id),
    getClips: () => [{ id: -1, score: 90, status: 'pending', detectedAt: new Date(T0).toISOString() }],
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { hook: { text: 'G' }, short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), auth: { connected: async () => true }, now: () => T0,
    api: { upload: async () => ({ id: 'v1' }), videos: async () => [] },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  await publisher.tick();
  assert.deepEqual(confirmed, [], 'modo teste não apaga');
  database.exec('DELETE FROM publications');
  docs.delete('youtube-uploads');
  publisher.saveSettings({ test: false });
  await publisher.tick();
  assert.deepEqual(confirmed, [-1]);
  assert.deepEqual(publisher.confirmed(), [-1]);
});

test('no modo manual, aprovar não agenda; só o clique em publicar ou agendar', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-approval-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  const clips = [{ id: -1, score: 95, status: 'pending', detectedAt: new Date(T0).toISOString() },
    { id: -2, score: 40, status: 'approved', detectedAt: new Date(T0 - 3 * 60 * MIN).toISOString() }];
  const docs = new Map();
  const publisher = createPublisher({ database, report() {}, getClips: () => clips,
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { hook: null, short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), auth: { connected: async () => true }, now: () => T0,
    api: { upload: async () => ({ id: 'v' + Math.random() }), videos: async () => [] },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  publisher.saveSettings({ mode: 'manual', test: false });
  await publisher.tick();
  assert.deepEqual(publisher.list(), [], 'aprovar só move para a pilha Aprovado: nada é agendado sozinho no modo manual');
  publisher.approve(clips[1], T0 + 10 * MIN);
  await publisher.tick();
  const rows = publisher.list();
  assert.deepEqual(rows.map(row => row.clip_id), [-2], 'só o aprovado e agendado por clique entra, mesmo sem gancho e com nota baixa');
  assert.equal(rows[0].status, 'agendado');
});

test('a versão longa pode ser escolhida para o YouTube e é a enviada', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-long-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  writeFileSync(path.join(folder, 'curto.mp4'), 'curto');
  writeFileSync(path.join(folder, 'clipe.mp4'), 'longo');
  const files = [];
  const docs = new Map();
  let duration = 95;
  const publisher = createPublisher({ database, report() {},
    getClips: () => [{ id: -1, score: 90, status: 'pending', detectedAt: new Date(T0).toISOString() }],
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { hook: { text: 'G' }, duration, short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), longFile: () => path.join(folder, 'clipe.mp4'),
    auth: { connected: async () => true }, now: () => T0,
    api: { upload: async ({ file }) => { files.push(path.basename(file)); return { id: 'v1' }; }, videos: async () => [] },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  publisher.saveSettings({ mode: 'manual', test: false });
  duration = 200;
  assert.throws(() => publisher.approve({ id: -1, score: 90, detectedAt: new Date(T0).toISOString() }, undefined, 'longo'), /3 minutos/);
  duration = 95;
  const row = publisher.approve({ id: -1, score: 90, detectedAt: new Date(T0).toISOString() }, T0 + 10 * MIN, 'longo');
  assert.equal(JSON.parse(row.payload).version, 'longo');
  await publisher.tick();
  assert.deepEqual(files, ['clipe.mp4']);
});

test('dispensar uma publicação com erro apaga o registro, mas não a de um Short no YouTube', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-discard-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  const publisher = createPublisher({ database, report() {}, getClips: () => [], jobFor: () => null, shortFile: () => '',
    auth: { connected: async () => false }, api: {}, now: () => T0, read: () => undefined, write() {} });
  const insert = database.prepare("INSERT INTO publications(clip_id, mode, status, payload) VALUES (?, 'manual', ?, '{}')");
  insert.run(-1, 'falhou');
  insert.run(-2, 'agendado');
  publisher.discard(-1);
  assert.equal(publisher.list().some(row => row.clip_id === -1), false);
  assert.throws(() => publisher.discard(-2), /está no YouTube/);
});

test('segurança: um envio por vez, perto do horário, 30 min entre envios, sem repetir falha e pausa até a cota voltar', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-limit-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  let now = T0;
  let calls = 0;
  let fail = true;
  const docs = new Map();
  const clips = [-1, -2, -3].map(id => ({ id, score: 90, status: 'approved', detectedAt: new Date(T0).toISOString() }));
  const publisher = createPublisher({ database, report() {}, getClips: () => clips,
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { hook: null, short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), auth: { connected: async () => true }, now: () => now,
    api: { channel: async () => ({ id: 'c', title: 'Canal' }), upload: async () => { calls++; if (fail) throw Object.assign(new Error('429'), { status: 429, reason: 'rateLimitExceeded' }); return { id: 'v' + calls }; }, videos: async () => [] },
    read: name => docs.has(name) ? { data: JSON.parse(docs.get(name)) } : undefined, write: (name, data) => docs.set(name, data) });
  publisher.saveSettings({ mode: 'manual', test: false });
  publisher.approve(clips[0], T0 + 10 * MIN);
  // The quota pause ends at midnight Pacific (T0 + 12 h 5 min); the other two are reserved after it.
  publisher.approve(clips[1], T0 + 760 * MIN);
  publisher.approve(clips[2], T0 + 790 * MIN);
  await publisher.tick();
  assert.equal(calls, 1, 'agendar três não envia três: só o mais próximo sobe');
  const refused = publisher.list().find(row => row.clip_id === -1);
  assert.equal(refused.status, 'falhou', 'uma recusa não é repetida sozinha');
  assert.match(refused.error, /429/);
  assert.ok((await publisher.status()).limitUntil > now + 60 * MIN, 'limite do YouTube pausa até a cota voltar');
  now += 31 * MIN;
  await publisher.tick();
  assert.equal(calls, 1, 'dentro da pausa ninguém tenta');

  fail = false;
  now = T0 + 745 * MIN;
  await publisher.tick();
  assert.equal(calls, 2, 'fim da pausa: o próximo sobe');
  now = T0 + 766 * MIN;
  await publisher.tick();
  assert.equal(calls, 2, 'menos de 30 min desde o último envio: espera');
  now = T0 + 776 * MIN;
  await publisher.tick();
  assert.equal(calls, 3);
  assert.ok(publisher.list().filter(row => row.clip_id !== -1).every(row => row.video_id), 'os dois seguintes subiram, um de cada vez');

  // A manual slot that passed without the upload becomes a failure with the last error kept.
  database.prepare("UPDATE publications SET status='planejado', video_id=NULL, error='HTTP 429' WHERE clip_id=-1").run();
  now = T0 + 700 * MIN;
  await publisher.tick();
  const stale = publisher.list().find(row => row.clip_id === -1);
  assert.equal(stale.status, 'falhou');
  assert.match(stale.error, /passou antes do envio.*HTTP 429/);
});

test('a prévia mostra o melhor horário em 24 h e o mais rápido em 2 h', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-publisher-preview-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  writeFileSync(path.join(folder, 'curto.mp4'), 'video');
  const publisher = createPublisher({ database, report() {}, getClips: () => [],
    jobFor: () => ({ status: 'ready', preparedAt: new Date(T0).toISOString(), publication: { short: { duration: 30 }, youtube: { title: 'T', description: '', hashtags: [] } } }),
    shortFile: () => path.join(folder, 'curto.mp4'), auth: { connected: async () => false }, api: {}, now: () => T0,
    read: () => undefined, write() {} });
  const clip = { id: -1, score: 80, detectedAt: new Date(T0).toISOString() };
  assert.deepEqual(publisher.preview(clip), { best: T0 + 180 * MIN, soon: T0 + 3 * MIN });
  const row = publisher.approve(clip, undefined, undefined, 'soon');
  assert.equal(row.slot_at, T0 + 3 * MIN);
});
