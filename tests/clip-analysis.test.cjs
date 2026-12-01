'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { createWindowStats, addMessage, summarize, seedBaseline } = require('../src/monitors/chat-signal.cjs');
const { detectPeak } = require('../src/monitors/detector.js');
const { audioPeak, findPeak, parseLevels } = require('../src/media/audio-peak.cjs');
const { locateMoment } = require('../src/media/prepare-media.cjs');
const { createPreparation } = require('../src/media/preparation.cjs');

const quiet = Array.from({ length: 8 }, () => ({ count: 10, chatters: 8, reactions: 1 }));

test('o chat ignora bots, comandos, repetições e excesso de um mesmo usuário', () => {
  const stats = createWindowStats();
  addMessage(stats, { authorId: 'bot', login: 'Nightbot', text: 'Siga o canal' });
  addMessage(stats, { authorId: '1', login: 'ana', text: '!discord' });
  for (let index = 0; index < 6; index++) addMessage(stats, { authorId: '2', login: 'beto', text: 'KKKKKKK ' + index });
  addMessage(stats, { authorId: '3', login: 'caio', text: 'que isso' });
  addMessage(stats, { authorId: '3', login: 'caio', text: 'Que isso' });
  addMessage(stats, { authorId: '4', login: 'duda', text: 'boa tarde' });
  assert.deepEqual(summarize(stats), { count: 5, reactions: 4, laughs: 3, chatters: 3, reactors: 2 });

  const anonymous = createWindowStats();
  addMessage(anonymous, { text: 'kkkkk' });
  assert.deepEqual(summarize(anonymous), { count: 1, reactions: 1, laughs: 1 });
});

test('o chat reconhece as formas usuais de risada', () => {
  const laughs = ['kkk', 'KKKKKKKKKK', 'kjkjkjkj', 'ksksksks', 'hahahaha', 'huehuehue', 'rsrsrs', 'kakakaka',
    'alanzoLUL alanzoLUL', 'KEKW', 'OMEGALUL', 'LULW', 'ICANT', 'pepeLaugh', 'xD', '[emote:37226:KEKW]',
    '\u{1F602}\u{1F602}', 'morri \u{1F480}', 'to rindo muito', ':face-with-tears-of-joy:'];
  for (const text of laughs) {
    const stats = createWindowStats();
    addMessage(stats, { authorId: '1', text });
    assert.equal(summarize(stats).laughs, 1, text);
  }
  for (const text of ['boa tarde chat', 'qual o jogo?', 'azul', 'kick.com', 'lulu', 'ok']) {
    const stats = createWindowStats();
    addMessage(stats, { authorId: '1', text });
    assert.equal(summarize(stats).laughs, 0, text);
  }
});

test('a onda de risadas do alanzoka vira pico mesmo logo após reconectar', () => {
  // Janelas reais de 19/11/2026: antes do reinício (sem autores) e os primeiros 20 s depois dele.
  const before = [19, 9, 9, 17, 38, 24, 29, 12, 17].map((count, index) =>
    ({ start: index * 10000, end: index * 10000 + 10000, count, streamId: 'live' }));
  const now = before.at(-1).end + 23 * 60000;
  const baseline = [...seedBaseline(before, 'live', now), { count: 39, chatters: 35, reactions: 14 }, { count: 51, chatters: 42, reactions: 17 }];
  const peak = detectPeak({ count: 100, chatters: 87, reactions: 64, laughs: 60, reactors: 60 }, baseline, 3);
  assert.ok(peak, 'a risada às 14:21:53 deveria virar pico');
  assert.equal(peak.signals.trigger, 'volume');
  assert.deepEqual(seedBaseline(before, 'outra-live', now), []);
  assert.deepEqual(seedBaseline(before, 'live', now + 60 * 60000), []);
});

test('em chat grande, uma onda de risadas sem 3x de volume ainda vira pico', () => {
  const busy = Array.from({ length: 8 }, () => ({ count: 85, chatters: 80, reactions: 15, laughs: 10, reactors: 14 }));
  assert.equal(detectPeak({ count: 120, chatters: 110, reactions: 15, laughs: 10, reactors: 14 }, busy, 3), null);
  const wave = detectPeak({ count: 120, chatters: 110, reactions: 70, laughs: 64, reactors: 66 }, busy, 3);
  assert.ok(wave);
  assert.equal(wave.signals.trigger, 'reactions');
  assert.ok(wave.score >= 60, `nota ${wave.score}`);
  assert.equal(detectPeak({ count: 120, chatters: 110, reactions: 70, laughs: 64, reactors: 5 }, busy, 3), null, 'poucas pessoas rindo');
});

test('o detector exige pessoas diferentes e valoriza reações', () => {
  assert.ok(detectPeak(40, Array(8).fill(10), 3), 'contagens simples continuam aceitas');
  assert.equal(detectPeak(6, Array(8).fill(1), 3), null, 'abaixo de 8 mensagens não é pico');
  assert.equal(detectPeak(40, Array(3).fill(10), 3), null, 'menos de 4 janelas de referência');
  assert.ok(detectPeak(40, Array(4).fill(10), 3), 'com 4 janelas já detecta');
  assert.equal(detectPeak({ count: 40, chatters: 5, reactions: 2 }, quiet, 3), null, 'poucas pessoas inundando o chat');
  const plain = detectPeak({ count: 40, chatters: 30, reactions: 0, laughs: 0 }, quiet, 3);
  const funny = detectPeak({ count: 40, chatters: 30, reactions: 30, laughs: 28, reactors: 28 }, quiet, 3);
  assert.ok(plain && funny);
  assert.ok(funny.score > plain.score);
  assert.deepEqual(funny.signals, { reactions: 0.75, laughs: 0.7, trigger: 'volume', chatters: 30, breadth: 3.8, reactionRatio: 15, reactors: 28 });
});

test('o áudio localiza o pico antes da reação do chat', async () => {
  const lines = [];
  for (let time = 0; time < 45; time += 0.5) {
    const level = time >= 32 && time <= 34 ? -12 : time === 10 ? '-inf' : -32;
    lines.push(`frame:${time * 2} pts:${time * 8000} pts_time:${time}`, `lavfi.astats.Overall.RMS_level=${level}`);
  }
  const levels = parseLevels(lines.join('\n'), 100);
  assert.equal(levels[20].db, -90);
  const peak = findPeak(levels, 145);
  assert.equal(peak.found, true);
  assert.ok(peak.at >= 132 && peak.at <= 134.5, `pico em ${peak.at}`);
  assert.ok(peak.gain >= 15);
  assert.equal(findPeak(levels.map(item => ({ ...item, db: -30 })), 145).found, false);

  let args;
  const result = await audioPeak({ video: 'v.mkv', detected: 145, duration: 200, run: async (_, values) => {
    args = values;
    return { stdout: lines.join('\n') };
  } });
  assert.deepEqual(args.slice(0, 6), ['-v', 'error', '-ss', '100', '-t', '45']);
  assert.equal(result.found, true);
});

test('o momento só muda quando o áudio tem um pico claro', async () => {
  const source = { video: 'v', duration: 100, audio: true, detected: 60 };
  const moved = await locateMoment({ source, clip: {}, pivot: 48, findPeak: async () => ({ found: true, at: 51.24, gain: 12 }) });
  assert.equal(moved.pivot, 51.2);
  assert.deepEqual(moved.moment, { estimated: 48, found: true, chat: 60, gain: 12, audio: 51.2 });
  const kept = await locateMoment({ source, clip: {}, pivot: 48, findPeak: async () => ({ found: false, at: 51, gain: 3 }) });
  assert.equal(kept.pivot, 48);
  const silent = await locateMoment({ source: { ...source, audio: false }, clip: {}, pivot: 48, findPeak: async () => assert.fail() });
  assert.equal(silent.moment.found, false);
});

test('o atraso do chat é calibrado por canal a partir dos picos de áudio', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-analysis-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const clips = [];
  const delays = [];
  const measured = [9, 10, 11];
  const prep = createPreparation({ database, dataDirectory: folder, getClips: () => clips,
    inspect: async () => ({ duration: 104, width: 1920, height: 1080, audio: true }),
    render: async ({ source }) => ({ moment: { found: true, chat: source.detected, audio: source.detected - measured.shift() } }) });
  const capture = async (clip, _, { delay }) => {
    delays.push(delay);
    return { video: 'gravacao', pivot: 48, detected: 48 + delay };
  };
  for (let id = 1; id <= 4; id++) {
    const clip = { id: -id, streamId: 's', channelId: 'canal-a', pivot: 100, detectedAt: new Date().toISOString() };
    clips.push(clip);
    await prep.capturePeak(clip, { camera: 'auto', capture });
    await prep.trigger();
  }
  assert.deepEqual(delays, [12, 12, 12, 10]);
  assert.deepEqual(prep.calibration('canal-a'), { delay: 10, samples: 3, calibrated: true });
  assert.deepEqual(prep.calibration('canal-b'), { delay: 12, samples: 0, calibrated: false });
  assert.deepEqual(prep.snapshot().delays, { 'canal-a': { delay: 10, samples: 3, calibrated: true } });
});

test('um corte pronto pode ser refeito enquanto a gravação original existe', async t => {
  const { mkdirSync, writeFileSync } = require('node:fs');
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-redo-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const clip = { id: -1, streamId: 's', channelId: 'canal', pivot: 100, detectedAt: new Date().toISOString() };
  let renders = 0;
  const prep = createPreparation({ database, dataDirectory: folder, getClips: () => [clip],
    inspect: async () => ({ duration: 104, width: 1920, height: 1080, audio: true }),
    render: async () => ({ attempt: ++renders }) });
  await prep.capturePeak(clip, { camera: 'auto', capture: async () => ({ video: 'gravacao', pivot: 48, detected: 60 }) });
  await prep.trigger();
  assert.equal(prep.snapshot().jobs[0].status, 'ready');
  assert.equal(prep.retry(-1), false, 'sem a gravação no disco');
  const source = prep.snapshot().sources[0].id;
  mkdirSync(path.join(folder, 'preparacao', 'origens', source), { recursive: true });
  writeFileSync(path.join(folder, 'preparacao', 'origens', source, 'gravacao'), 'video');
  assert.equal(prep.retry(-1), true);
  await prep.trigger();
  assert.equal(prep.snapshot().jobs[0].publication.attempt, 2);
});

test('a webcam detectada em cortes anteriores do canal vira a posição de reserva, pela mediana', async t => {
  const { validHint } = require('../src/media/prepare-media.cjs');
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-webcam-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => { database.close(); rmSync(folder, { recursive: true, force: true }); });
  const clips = [-1, -2, -3, -4, -5].map(id => ({ id, streamId: 's', channelId: 'snopey', pivot: 100, detectedAt: new Date().toISOString() }));
  const seen = [];
  const samples = [];
  const boxes = { '-1': { x: .70, y: .55, w: .28, h: .25 }, '-2': { x: .02, y: .02, w: .2, h: .2 }, '-3': { x: .71, y: .56, w: .27, h: .25 } };
  const prep = createPreparation({ database, dataDirectory: folder, getClips: () => clips,
    inspect: async () => ({ duration: 104, width: 1920, height: 1080, audio: true }),
    render: async ({ clip }) => {
      seen.push(clip.webcamHint);
      samples.push(clip.webcamSamples);
      return { webcam: boxes[clip.id] ? { mode: 'auto', ...boxes[clip.id], detected: boxes[clip.id] } : { mode: 'full-frame' } };
    } });
  for (const clip of clips.slice(0, 4)) {
    await prep.capturePeak(clip, { camera: 'auto', capture: async () => ({ video: 'gravacao', pivot: 48, detected: 60 }) });
    await prep.trigger();
  }
  assert.equal(seen[0], undefined, 'sem histórico, nada a usar');
  assert.deepEqual(seen[1], { x: .70, y: .55, w: .28, h: .25 }, 'uma detecção basta para o canal');
  assert.deepEqual(seen[3], { x: .70, y: .55, w: .27, h: .25 }, 'a detecção errada do canto não move a mediana');
  assert.deepEqual(samples, [undefined, 1, 2, 3], 'o número de detecções que sustentam a posição');
  const { landscapeBox, overlap } = require('../src/media/prepare-media.cjs');
  assert.equal(landscapeBox({ w: .191, h: .292 }, 1920, 1080), true, 'webcam do Alanzoka com 1,16');
  assert.equal(landscapeBox({ w: .192, h: .519 }, 1920, 1080), false, 'moldura que engoliu o aviso de sub (0,66)');
  assert.ok(overlap({ x: .773, y: .447, w: .219, h: .29 }, { x: .773, y: .447, w: .191, h: .29 }) > .8);
  assert.ok(overlap({ x: .773, y: .447, w: .219, h: .29 }, { x: .1, y: .1, w: .2, h: .2 }) === 0);
  assert.equal(validHint({ x: .7, y: .5, w: .28, h: .25 }), true);
  assert.equal(validHint({ x: .9, y: .5, w: .28, h: .25 }), false, 'sai do quadro');
  assert.equal(validHint({ x: .7, y: .5, w: .02, h: .02 }), false, 'pequena demais');
  assert.equal(validHint(undefined), false);
});

test('a captura ao vivo espera o buffer sem quebrar e para ao desconectar', async t => {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const { createLiveCapture } = require('../src/capture/live-capture.cjs');
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-capture-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const spawnProcess = () => Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stdin: new PassThrough(),
    kill() { setImmediate(() => this.emit('close')); },
  });
  const capture = createLiveCapture({ dataDirectory: folder, report() {}, spawnProcess });
  capture.setStream({ id: 'live', url: 'https://www.twitch.tv/teste' });
  const clip = { id: -1, streamId: 'live', detectedAt: new Date().toISOString() };
  const task = capture.request(clip, path.join(folder, 'saida'), { delay: 9 });
  let settled;
  task.then(() => { settled = 'ok'; }, error => { settled = error.message; });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(settled, undefined, 'a captura deve continuar esperando o vídeo');
  await capture.stop();
  await task.catch(() => {});
  assert.equal(settled, 'A captura foi interrompida ao desconectar a live.');
});

test('o chat vira tópicos: o que várias pessoas escrevem, sem risadas, links e palavrões', () => {
  const { mergeTopics } = require('../src/monitors/chat-signal.cjs');
  const stats = createWindowStats();
  ['ELE CAIU DA MOTO KKKK', 'ele caiu da moto', 'Ele caiu da moto!!', 'ele caiu da moto kkkkk', 'caiu da moto', 'lucia KEKW'].forEach((text, index) =>
    addMessage(stats, { authorId: String(index), text }));
  for (let index = 0; index < 5; index++) addMessage(stats, { authorId: 'spam', text: 'compre aqui ' + index });
  addMessage(stats, { authorId: 'a', text: 'https://site.com porra caralho' });
  addMessage(stats, { authorId: 'b', text: 'https://site.com porra caralho' });
  addMessage(stats, { authorId: 'c', text: 'https://site.com porra caralho' });
  const { topics } = summarize(stats);
  assert.deepEqual(topics.find(topic => topic.kind === 'phrase'), { text: 'ele caiu da moto', authors: 4, kind: 'phrase' });
  assert.ok(topics.some(topic => topic.text === 'caiu' && topic.authors === 5));
  assert.ok(!topics.some(topic => /compre|porra|site/.test(topic.text)), 'uma pessoa só, palavrão ou link não viram tópico');
  const merged = mergeTopics([{ topics: [{ text: 'caiu', authors: 3, kind: 'term' }] }, { topics: [{ text: 'caiu', authors: 4, kind: 'term' }] }]);
  assert.deepEqual(merged, [{ text: 'caiu', authors: 7, kind: 'term' }]);
});

test('depois de confirmado no YouTube, o corte perde os vídeos locais e mantém só o publicacao.json', async t => {
  const { mkdirSync, writeFileSync, existsSync, readdirSync } = require('node:fs');
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-purge-'));
  const database = new DatabaseSync(path.join(folder, 'test.sqlite'));
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const clip = { id: -1, streamId: 's', channelId: 'c', pivot: 100, detectedAt: new Date().toISOString() };
  const prep = createPreparation({ database, dataDirectory: folder, getClips: () => [clip],
    inspect: async () => ({ duration: 104, width: 1920, height: 1080, audio: true }), render: async () => ({ youtube: { title: 'T' } }) });
  await prep.capturePeak(clip, { camera: 'auto', capture: async () => ({ video: 'gravacao', pivot: 48, detected: 60 }) });
  await prep.trigger();
  const source = prep.snapshot().sources[0].id;
  const sourceDir = path.join(folder, 'preparacao', 'origens', source);
  const outputDir = path.join(folder, 'preparacao', 'clipes', '-1');
  mkdirSync(sourceDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });
  for (const name of ['clipe.mp4', 'curto.mp4', 'publicacao.json', 'janela.wav']) writeFileSync(path.join(outputDir, name), 'x');
  writeFileSync(path.join(sourceDir, 'gravacao'), 'video');
  assert.equal(await prep.purgeMedia(-1), true);
  assert.deepEqual(readdirSync(outputDir), ['publicacao.json']);
  assert.equal(existsSync(sourceDir), false);
  assert.ok(prep.job(-1).mediaRemoved);
  assert.equal(prep.retry(-1), false, 'sem gravação não dá para refazer');
  assert.equal(await prep.purgeMedia(-1), false, 'não repete');
});
