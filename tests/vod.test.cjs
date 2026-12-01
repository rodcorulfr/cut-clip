'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, existsSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { findCandidates } = require('../src/vod/vod-scan.cjs');
const { scoreCandidate, chooseMoments } = require('../src/vod/vod-score.cjs');
const { createVodImporter } = require('../src/vod/vod-import.cjs');
const { createPreparation } = require('../src/media/preparation.cjs');

// Loudness every 0.5 s: quiet speech around -40 dB with a little noise, plus the given bursts and stretches.
function levels(duration, { bursts = [], stretches = [] } = {}) {
  const out = [];
  for (let time = 0; time <= duration; time += 0.5) {
    let db = -40 + Math.sin(time * 1.7) * 1.5;
    for (const [from, to, level] of stretches) if (time >= from && time <= to) db = level;
    for (const [at, gain, width = 2] of bursts) if (Math.abs(time - at) <= width) db = Math.max(db, -40 + gain);
    out.push({ time, db });
  }
  return out;
}

const cue = (start, end, text) => ({ start, end, text });

test('a varredura acha os picos de volume, junta os vizinhos e ignora trecho longo de música', () => {
  const data = levels(1500, { bursts: [[300, 16], [320, 11], [700, 13], [1100, 9]], stretches: [[850, 1000, -28]] });
  const found = findCandidates(data, { duration: 1500 });
  const centers = found.map(item => item.centro);
  assert.ok(centers.some(time => Math.abs(time - 300) <= 2), 'pico forte em 300 s');
  assert.ok(!centers.some(time => Math.abs(time - 320) <= 2), 'pico a menos de 45 s do mais forte vira o mesmo momento');
  assert.ok(centers.some(time => Math.abs(time - 700) <= 2), 'pico em 700 s');
  assert.ok(centers.some(time => Math.abs(time - 1100) <= 2), 'pico em 1100 s');
  assert.ok(centers.filter(time => time > 860 && time < 1000).length === 0, 'o meio do trecho de música não vira candidato');
  assert.ok(found[0].sinais.forca >= found.at(-1).sinais.forca, 'mais forte primeiro');
  assert.deepEqual(findCandidates(levels(10)), [], 'gravação curta demais');
  assert.equal(findCandidates(data, { duration: 1500, limit: 2 }).length, 2);
});

test('a nota segue a rubrica: elimina sem fala e premia início claro, desfecho, tipo e gancho', () => {
  const candidate = { id: 1, centro: 100, sinais: { volumeDb: 14, sustentado: 4 } };
  const silent = scoreCandidate({ candidate, cues: [cue(90, 92, 'ai')], channel: 'Bistecone' });
  assert.equal(silent.nota, 0);
  assert.match(silent.eliminado, /pouca fala/);

  const good = [
    cue(55, 58, 'eu tava jogando tranquilo aqui'),
    cue(70, 74, 'O Cariani entrou na call do nada'),
    cue(75, 79, 'e falou que ia me processar'),
    cue(80, 84, 'eu fiquei sem entender nada mesmo'),
    cue(86, 90, 'mano ele mentiu pra todo mundo'),
    cue(96, 99, 'meu deus o Cariani virou policial'),
    cue(101, 104, 'não acredito que ele fez isso'),
    cue(110, 113, 'e o chat inteiro rindo'),
  ];
  const strong = scoreCandidate({ candidate, cues: good, laughs: [{ start: 102, end: 104 }], channel: 'Bistecone' });
  assert.equal(strong.eliminado, null);
  assert.ok(strong.nota >= 60, `nota ${strong.nota}`);
  assert.equal(strong.criterios.desfecho, 15, 'risada logo depois');
  assert.equal(strong.criterios.tipo, 20, 'conflito, reação, transformação e terceiro citado');
  assert.equal(strong.criterios.gancho, 15);
  assert.deepEqual(strong.terceiros, ['Cariani']);

  const flat = [...Array(12)].map((_, index) => cue(42 + index * 5, 46 + index * 5, 'e aí tipo a gente foi lá e voltou'));
  const weak = scoreCandidate({ candidate: { ...candidate, sinais: { volumeDb: 6, sustentado: 0 } }, cues: flat, channel: 'Bistecone' });
  assert.ok(weak.nota < strong.nota - 25, `fraco ${weak.nota} x forte ${strong.nota}`);
  assert.equal(weak.criterios.tipo, 0);
});

test('a escolha pega os melhores, variados e espaçados, sem completar com corte fraco', () => {
  const candidates = [1, 2, 3, 4, 5].map((id, index) => ({ id, centro: [100, 200, 900, 1500, 2100][index] }));
  const scores = [
    { id: 1, nota: 90, tipo: 'conflito' }, { id: 2, nota: 85, tipo: 'reacao' }, { id: 3, nota: 80, tipo: 'conflito' },
    { id: 4, nota: 75, tipo: 'conflito' }, { id: 5, nota: 40, tipo: 'reacao' },
  ];
  assert.deepEqual(chooseMoments(candidates, scores, { count: 5 }), [1, 3], '200 s está a menos de 5 min de 100 s; 3o conflito passa do limite; 40 fica de fora');
  assert.deepEqual(chooseMoments(candidates, scores, { count: 1 }), [1]);
  // In a 10-minute recording the gap shrinks to 100 s (duration / (2 x count), at least 60 s), so 100 s and 200 s both fit.
  assert.deepEqual(chooseMoments(candidates, scores, { count: 3, duration: 600 }), [1, 2, 3]);
  assert.deepEqual(chooseMoments(candidates, scores, { count: 3, duration: 900 }), [1, 3], 'com 15 min o espaço é 150 s; 100 s se sobrepõem');
  // Short live, two strong distinct events 235 s apart (real case of 20/11/2026): both go, they do not overlap.
  const near = [{ id: 1, centro: 1364 }, { id: 2, centro: 1129 }];
  assert.deepEqual(chooseMoments(near, [{ id: 1, nota: 68, tipo: 'reacao' }, { id: 2, nota: 66, tipo: 'reacao' }], { count: 3, duration: 1477 }), [1, 2]);
  assert.deepEqual(chooseMoments(candidates, scores.map(item => ({ ...item, nota: 30 }))), []);
  assert.deepEqual(chooseMoments(candidates, [{ id: 1, nota: 95, tipo: 'reacao', eliminado: 'pouca fala' }]), []);
});

function setup(t, overrides = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-vod-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  const renders = [];
  let prep;
  prep = createPreparation({ database, dataDirectory: folder, getClips: () => prep.markers().map(clip => ({ ...clip, status: 'pending' })),
    inspect: async () => ({ duration: 1500, width: 1920, height: 1080, audio: true }),
    render: async ({ source, clip }) => { renders.push({ source, clip }); return { youtube: { title: 'T' } }; } });
  let id = 0;
  const transcribed = [];
  const importer = createVodImporter({ database, dataDirectory: folder, prep, nextId: () => --id,
    inspect: async () => ({ duration: 1500, width: 1920, height: 1080, audio: true }),
    levels: async () => levels(1500, { bursts: [[300, 16], [700, 13], [1100, 12]] }),
    transcribe: async ({ from, to }) => {
      transcribed.push([from, to]);
      const center = from + 60;
      // The moment at 700 s has no speech; the other two are strong.
      if (Math.abs(center - 700) < 3) return [cue(center - 2, center, 'ai')];
      return [cue(center - 45, center - 42, 'eu tava jogando tranquilo aqui'), cue(center - 30, center - 26, 'O Cariani entrou na call do nada'),
        cue(center - 25, center - 21, 'e falou que ia me processar'), cue(center - 14, center - 10, 'mano ele mentiu pra todo mundo'),
        cue(center - 4, center - 1, 'meu deus o Cariani virou policial'), cue(center + 1, center + 4, '[Risos] não acredito'),
        cue(center + 10, center + 13, 'e o chat inteiro rindo')];
    }, ...overrides });
  const upload = item => {
    const request = Readable.from([Buffer.from('video')]);
    request.headers = { 'content-type': 'application/octet-stream', 'content-length': '5' };
    return importer.storeVideo(request, item.id);
  };
  return { folder, database, prep, importer, renders, transcribed, upload };
}

test('importar uma live: varre, transcreve só os candidatos, dá nota e manda os melhores para a fila', async t => {
  const { folder, prep, importer, renders, transcribed, upload } = setup(t);
  assert.throws(() => importer.create({ name: 'live.mp4' }), /canal/);
  assert.throws(() => importer.create({ name: 'live.mp4', channel: 'Bistecone', count: 16 }), /3 a 15/);
  assert.throws(() => importer.create({ name: 'live.mp4', channel: 'Bistecone', count: 2 }), /3 a 15/);
  assert.throws(() => importer.create({ name: 'live.mp4', channel: 'Bistecone', sourceUrl: 'ftp://x' }), /https/);
  const item = importer.create({ judge: 'heuristica', name: 'live.mp4', channel: 'Bistecone', topic: 'GTA VI', count: 3, sourceUrl: 'https://www.twitch.tv/videos/1' });
  assert.equal(item.status, 'aguardando');
  await upload(item);
  await importer.wait(item.id);

  const done = importer.get(item.id);
  assert.equal(done.status, 'pronto', done.error);
  assert.equal(done.candidates.length, 3);
  assert.equal(transcribed.length, 3, 'uma janela por candidato, nunca a live inteira');
  assert.ok(transcribed.every(([from, to]) => to - from <= 120));
  assert.equal(done.chosen.length, 2, 'o momento sem fala não vira corte');
  assert.ok(existsSync(path.join(folder, 'vod', item.id, 'candidatos.json')));
  const notes = JSON.parse(readFileSync(path.join(folder, 'vod', item.id, 'notas.json'), 'utf8'));
  assert.ok(notes.every(note => note.juiz === 'heuristica' && note.criterios));
  assert.ok(!('transcricao' in importer.list()[0].candidates[0]), 'a lista não carrega as transcrições');

  const clips = prep.markers();
  assert.equal(clips.length, 2);
  assert.ok(clips.every(clip => clip.origin === 'vod' && clip.streamId === `vod:${item.id}` && clip.channel === 'Bistecone'
    && clip.sourceUrl === 'https://www.twitch.tv/videos/1' && clip.score >= 60 && Math.abs(clip.end - clip.pivot - 10) <= 0.5 && Number.isInteger(clip.start) && Number.isInteger(clip.end)), JSON.stringify(clips));

  // The queue prepares them from the shared VOD file, with the pivot on the loud moment.
  await prep.trigger();
  await prep.trigger();
  assert.equal(renders.length, 2);
  assert.ok(renders.every(({ source }) => source.offset === 0 && source.vodId === item.id && source.video.endsWith('gravacao') && source.topic === 'GTA VI'));
  assert.deepEqual(renders.map(({ clip }) => clip.pivot).sort((a, b) => a - b), done.chosen.map(id => done.candidates.find(c => c.id === id).centro).sort((a, b) => a - b));

  // The user sends one more moment, even below the cut.
  const extra = done.candidates.find(candidate => !done.chosen.includes(candidate.id));
  const after = await importer.choose(item.id, [extra.id]);
  assert.equal(after.clipIds.length, 3);
  await assert.rejects(importer.choose(item.id, [extra.id]), /ainda não viraram corte/);
  assert.equal(prep.markers().length, 3);

  await prep.trigger();
  assert.equal(await importer.remove(item.id), true);
  assert.equal(existsSync(prep.vodFile(item.id)), false, 'a gravação sai do disco');
  assert.equal(importer.list().length, 0);
  assert.equal(prep.markers().length, 3, 'os cortes continuam');
});

test('importar pelo link: baixa só o áudio, analisa e baixa em vídeo só os trechos escolhidos', async t => {
  const calls = [];
  let failSection = false;
  const fakeSource = {
    ...require('../src/vod/vod-source.cjs'),
    videoInfo: async url => { calls.push(['info', url]); return { title: 'Live de GTA VI', channel: 'Bistecone', duration: 1500, url, platform: 'TwitchVod' }; },
    downloadAudio: async (url, folder) => {
      calls.push(['audio']);
      const file = path.join(folder, 'audio.m4a');
      require('node:fs').writeFileSync(file, 'audio');
      return file;
    },
    downloadSection: async (url, from, to, target) => {
      if (failSection) throw new Error('falha de rede');
      calls.push(['trecho', from, to]);
      require('node:fs').writeFileSync(target, 'video');
      return target;
    },
  };
  const { prep, importer, renders } = setup(t, { source: fakeSource,
    inspect: async file => ({ duration: file.endsWith('gravacao') ? 210 : 1500, width: 1920, height: 1080, audio: true }) });
  assert.throws(() => importer.create({ url: 'https://exemplo.com/live' }), /YouTube, da Twitch ou da Kick/);
  assert.throws(() => importer.create({ url: 'http://www.twitch.tv/videos/1' }), /YouTube, da Twitch ou da Kick/);
  const item = importer.create({ judge: 'heuristica', url: 'https://www.twitch.tv/videos/123', count: 3 });
  assert.equal(item.kind, 'link');
  assert.equal(item.status, 'processando', 'a análise começa sem upload');
  await importer.wait(item.id);
  const done = importer.get(item.id);
  assert.equal(done.status, 'pronto', done.error);
  assert.equal(done.name, 'Live de GTA VI');
  assert.equal(done.channel, 'Bistecone', 'canal vem dos dados da live quando não foi informado');
  assert.deepEqual(calls.slice(0, 2).map(call => call[0]), ['info', 'audio']);
  const sections = calls.filter(call => call[0] === 'trecho');
  assert.equal(sections.length, done.chosen.length, 'só os trechos escolhidos em vídeo');
  for (const [, from, to] of sections) assert.ok(to - from <= 211, `${from}-${to}`);
  assert.equal(done.sections.length, done.chosen.length);

  // Each clip is prepared from its own stretch, placed at its time in the live.
  await prep.trigger();
  await prep.trigger();
  assert.equal(renders.length, 2);
  for (const { source, clip } of renders) {
    const section = done.sections.find(entry => entry.candidate === clip.vodCandidate);
    assert.equal(source.offset, section.from);
    assert.ok(clip.pivot - source.offset >= 5 && clip.pivot - source.offset <= source.duration - 2);
  }

  // A failed download of an extra moment can be retried and resumes.
  const extra = done.candidates.find(candidate => !done.chosen.includes(candidate.id));
  failSection = true;
  await importer.choose(item.id, [extra.id]);
  await importer.wait(item.id);
  assert.equal(importer.get(item.id).status, 'falhou');
  failSection = false;
  importer.retry(item.id);
  await importer.wait(item.id);
  assert.equal(importer.get(item.id).status, 'pronto');
  assert.equal(importer.get(item.id).clipIds.length, 3);
  assert.equal(calls.filter(call => call[0] === 'audio').length, 1, 'o áudio não é baixado de novo');

  await prep.trigger();
  assert.equal(await importer.remove(item.id), true);
  assert.ok(done.sections.every(section => !existsSync(prep.vodFile(section.id))), 'os trechos saem do disco');
});

test('modo curador: para em "aguardando curador", valida as notas, aplica a escolha e leva o gancho para o corte', async t => {
  const { folder, prep, importer, upload } = setup(t);
  const item = importer.create({ name: 'live.mp4', channel: 'Bistecone', count: 3 });
  assert.equal(item.judge, 'curador', 'curador é o padrão');
  await upload(item);
  await importer.wait(item.id);
  const waiting = importer.get(item.id);
  assert.equal(waiting.status, 'aguardando curador');
  assert.equal(prep.markers().length, 0, 'nada vai para a fila antes do curador');
  const work = path.join(folder, 'vod', item.id);
  const request = JSON.parse(readFileSync(path.join(work, 'pedido-curador.json'), 'utf8'));
  assert.equal(request.saida, 'notas-curador.json');
  assert.equal(importer.waiting().length, 1);
  await assert.rejects(importer.choose(item.id, [1]), /ainda não terminou/);
  await assert.rejects(importer.applyCurator(item.id), /ainda não gravou/);
  await assert.rejects(importer.applyCurator(item.id, { notas: [{ id: 999 }] }), /não existe/);
  await assert.rejects(importer.applyCurator(item.id, { notas: [] }), /vazia/);

  // The curator promotes the silent moment the heuristic dropped and caps an inflated criterion.
  const [a, b, c] = waiting.candidates.map(candidate => candidate.id);
  const full = { autossuficiente: 25, inicio: 15, desfecho: 15, tipo: 20, gancho: 15, intensidade: 10 };
  require('node:fs').writeFileSync(path.join(work, 'notas-curador.json'), JSON.stringify({ notas: [
    { id: a, criterios: { ...full, tipo: 50 }, nota: 999, tipo: 'conflito', gancho: 'O Cariani virou policial?', titulo: 'T' },
    { id: b, criterios: { ...full, desfecho: 5 }, tipo: 'reacao', gancho: 'Uma frase longa demais para caber na tela do corte de jeito nenhum' },
    { id: c, criterios: full, eliminado: 'precisa de contexto', tipo: 'misterio' },
  ] }));
  await importer.applyCurator(item.id);
  await importer.wait(item.id);
  const done = importer.get(item.id);
  assert.equal(done.status, 'pronto', done.error);
  const score = id => done.scores.find(entry => entry.id === id);
  assert.equal(score(a).nota, 100, 'nota é a soma com teto, não o valor escrito');
  assert.equal(score(c).nota, 0);
  assert.ok(done.scores.every(entry => entry.juiz === 'curador'));
  assert.ok(done.heuristicScores.every(entry => entry.juiz === 'heuristica'), 'a nota automática fica registrada');
  assert.deepEqual([...done.chosen].sort(), [a, b].sort());
  const clips = prep.markers();
  assert.equal(clips.find(clip => clip.vodCandidate === a).suggestedHook, 'O Cariani virou policial?');
  await assert.rejects(importer.applyCurator(item.id), /não está aguardando/);

  // Fallback without the curator.
  const other = setup(t);
  const second = other.importer.create({ name: 'b.mp4', channel: 'X' });
  await other.upload(second);
  await other.importer.wait(second.id);
  other.importer.useHeuristic(second.id);
  await other.importer.wait(second.id);
  assert.equal(other.importer.get(second.id).status, 'pronto');
  assert.equal(other.importer.get(second.id).judge, 'heuristica');
  assert.equal(other.prep.markers().length, 2);
});

test('mais cortes: até 15, cerca de 5 momentos por corte, e ampliar transcreve só os momentos novos', async t => {
  // 30 bursts, 50 s apart, in a 1500 s live.
  const bursts = Array.from({ length: 30 }, (_, index) => [40 + index * 48, 14 - (index % 5)]);
  const { folder, importer, upload, transcribed } = setup(t, { levels: async () => levels(1500, { bursts }) });
  const item = importer.create({ name: 'live.mp4', channel: 'X', count: 3 });
  await upload(item);
  await importer.wait(item.id);
  const first = importer.get(item.id);
  assert.equal(first.status, 'aguardando curador');
  assert.equal(first.candidates.length, 24, '3 cortes transcrevem o mínimo de 24 momentos');
  assert.equal(transcribed.length, 24);

  await assert.rejects(importer.widen(item.id, 3), /maior que 3/);
  await assert.rejects(importer.widen(item.id, 16), /até 15/);
  const curatorFile = path.join(folder, 'vod', item.id, 'notas-curador.json');
  require('node:fs').writeFileSync(curatorFile, '{"notas":[]}');
  await importer.widen(item.id, 10);
  assert.equal(existsSync(curatorFile), false, 'a avaliação antiga sai: o curador julga a lista toda de novo');
  await importer.wait(item.id);
  const wider = importer.get(item.id);
  assert.equal(wider.status, 'aguardando curador');
  assert.equal(wider.count, 10);
  assert.ok(wider.candidates.length > 24 && wider.candidates.length <= 50, `${wider.candidates.length} momentos`);
  assert.equal(transcribed.length, wider.candidates.length, 'só os momentos novos foram transcritos');
  assert.deepEqual(wider.candidates.slice(0, 24).map(c => c.id), first.candidates.map(c => c.id), 'os momentos antigos mantêm o id');
  assert.equal(new Set(wider.candidates.map(c => c.id)).size, wider.candidates.length);
  const request = JSON.parse(readFileSync(path.join(folder, 'vod', item.id, 'pedido-curador.json'), 'utf8'));
  assert.equal(request.count, 10);
});

test('com muitos cortes, o limite por tipo cresce (40% de um tipo)', () => {
  const candidates = Array.from({ length: 12 }, (_, index) => ({ id: index + 1, centro: 1000 + index * 400 }));
  const scores = candidates.map(candidate => ({ id: candidate.id, nota: 90 - candidate.id, tipo: 'reacao' }));
  assert.equal(chooseMoments(candidates, scores, { count: 3, duration: 6000 }).length, 2, '3 cortes: no máximo 2 do mesmo tipo');
  assert.equal(chooseMoments(candidates, scores, { count: 10, duration: 6000 }).length, 4, '10 cortes: até 4 do mesmo tipo');
});

test('o gancho do curador vai primeiro no corte, se couber na tela e não tiver palavrão', () => {
  const { metadataFor } = require('../src/media/prepare-media.cjs');
  const cues = [cue(10, 14, 'olha só o que aconteceu aqui agora'), cue(15, 19, 'ele caiu do prédio inteiro')];
  const range = { start: 10, end: 40, contextStart: 10, boundary: 'teste' };
  const with_ = hook => metadataFor(cues, range, 15, 'GTA VI', { channel: 'Bistecone', suggestedHook: hook });
  assert.equal(with_('O Cariani virou policial?').hook.text, 'O Cariani virou policial?');
  assert.equal(with_('O Cariani virou policial?').hook.kind, 'curador');
  assert.match(with_('O Cariani virou policial?').youtube.title, /^O Cariani virou policial\? \| Bistecone$/);
  assert.notEqual(with_('Uma frase longa demais para caber na tela do corte de jeito nenhum').hook?.kind, 'curador');
  assert.notEqual(with_('Que porra foi essa').hook?.kind, 'curador');
  assert.notEqual(with_(undefined).hook?.kind, 'curador');
});

test('falhas: sem áudio, curta demais, sem picos, app fechado no meio e refazer', async t => {
  const silentFile = setup(t, { inspect: async () => ({ duration: 1500, width: 1920, height: 1080, audio: false }) });
  await assert.rejects(silentFile.upload(silentFile.importer.create({ name: 'a.mp4', channel: 'X' })), /sem áudio/);

  const short = setup(t, { inspect: async () => ({ duration: 60, width: 1920, height: 1080, audio: true }) });
  const item = short.importer.create({ name: 'a.mp4', channel: 'X' });
  await assert.rejects(short.upload(item), /pelo menos 3 minutos/);
  assert.equal(existsSync(short.prep.vodFile(item.id)), false, 'arquivo recusado não fica no disco');

  const flat = setup(t, { levels: async () => levels(1500) });
  const quiet = flat.importer.create({ judge: 'heuristica', name: 'a.mp4', channel: 'X' });
  await flat.upload(quiet);
  await flat.importer.wait(quiet.id);
  assert.equal(flat.importer.get(quiet.id).status, 'falhou');
  assert.match(flat.importer.get(quiet.id).error, /Nenhum momento/);

  const { importer, upload, database } = setup(t);
  const live = importer.create({ judge: 'heuristica', name: 'a.mp4', channel: 'X' });
  await upload(live);
  await importer.wait(live.id);
  const row = JSON.parse(database.prepare('SELECT payload FROM vod_imports WHERE id = ?').get(live.id).payload);
  database.prepare('UPDATE vod_imports SET payload = ? WHERE id = ?').run(JSON.stringify({ ...row, status: 'processando' }), live.id);
  importer.start();
  assert.equal(importer.get(live.id).status, 'falhou');
  assert.match(importer.get(live.id).error, /Refazer/);
  importer.retry(live.id);
  await importer.wait(live.id);
  assert.equal(importer.get(live.id).status, 'pronto');
  assert.throws(() => importer.retry(live.id), /falhou ou foi cancelada/);
});

test('com fullScan a live inteira e transcrita em blocos, os termos somam candidatos e a transcricao e reaproveitada', async t => {
  const blocks = [];
  const { importer, upload } = setup(t, { fullScan: true, transcribe: async ({ from, to }) => {
    blocks.push([from, to]);
    const out = [];
    for (let time = from; time < to; time += 20) out.push(cue(time, time + 3, 'a gente vai la pegar a missao'));
    if (from <= 1000 && to > 1000) out.push(cue(995, 998, 'olha isso a policia'), cue(1000, 1003, 'meu Deus bateu o carro'));
    return out;
  } });
  const item = importer.create({ judge: 'curador', name: 'live.mp4', channel: 'Bistecone', count: 3 });
  await upload(item);
  await importer.wait(item.id);
  const done = importer.get(item.id);
  assert.equal(done.status, 'aguardando curador', done.error);
  assert.deepEqual(blocks, [[0, 600], [600, 1200], [1200, 1500]], 'so os blocos, nenhuma janela extra');
  const byTerms = done.candidates.find(candidate => Math.abs(candidate.centro - 1000) < 15);
  assert.equal(byTerms?.origem, 'termos');
  assert.ok(byTerms.transcricao.some(line => /policia/.test(line.text)));
  assert.ok(done.candidates.some(candidate => candidate.origem === 'volume'));
});
