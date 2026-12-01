'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, existsSync, readdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { findCandidates } = require('../src/vod/vod-scan.cjs');
const { findTermCandidates, unionCandidates, dropHallucinations, transcribeWhole, cuesBetween } = require('../src/vod/vod-transcript.cjs');

const cue = (start, end, text) => ({ start, end, text });
// Calm talk every 20 s over the whole recording.
const talk = duration => [...Array(Math.floor(duration / 20))].map((_, index) => cue(index * 20, index * 20 + 3, 'a gente vai la pegar a missao'));

test('audio saturado: o volume nao acha o evento e os termos acham', () => {
  const duration = 3600;
  // Compressed game audio: always at 0 dB with tiny ripples, the event only 2 dB above.
  const levels = [];
  for (let time = 0; time <= duration; time += 0.5) levels.push({ time, db: -1 + Math.sin(time) * 0.3 + (Math.abs(time - 1800) < 5 ? 1 : 0) });
  assert.equal(findCandidates(levels, { duration }).length, 0, 'volume sozinho nao acha');
  const cues = [...talk(duration), cue(1795, 1798, 'olha isso a policia chegou'), cue(1799, 1802, 'meu Deus ele bateu o Porsche'),
    cue(1804, 1806, 'que isso mano')];
  const found = findTermCandidates(cues, { duration });
  assert.equal(found.length, 1);
  assert.ok(Math.abs(found[0].centro - 1800) <= 10, `centro ${found[0].centro}`);
  assert.ok(found[0].sinais.termos.includes('policia') && found[0].sinais.termos.includes('carro'));
});

test('alucinacao repetida do Whisper nao vira candidato', () => {
  const duration = 3600;
  const loop = [...Array(12)].map((_, index) => cue(900 + index * 4, 903 + index * 4, 'Meu Deus.'));
  assert.equal(dropHallucinations(loop).length, 0);
  const kept = dropHallucinations([cue(10, 12, 'meu deus'), cue(500, 502, 'meu deus')]);
  assert.equal(kept.length, 2, 'repeticao espalhada fica');
  assert.deepEqual(findTermCandidates([...talk(duration), ...loop], { duration }), []);
  // One looping line inside a single cue counts once per term.
  assert.deepEqual(findTermCandidates([...talk(duration), cue(2000, 2010, 'meu deus meu deus meu deus meu deus')], { duration }), []);
});

test('fusao dos sinais a 45 s marca a origem e respeita o limite', () => {
  const volume = [{ centro: 1000, sinais: { volumeDb: 12 } }, { centro: 3000, sinais: { volumeDb: 8 } }];
  const terms = [{ centro: 1030, sinais: { termos: ['policia'] } }, { centro: 2000, sinais: { termos: ['briga'] } }, { centro: 3060, sinais: { termos: ['achei'] } }];
  const union = unionCandidates(volume, terms);
  assert.deepEqual(union.map(item => [item.centro, item.origem]), [[1000, 'ambos'], [3000, 'volume'], [2000, 'termos'], [3060, 'termos']]);
  assert.equal(union[0].sinais.volumeDb, 12);
  assert.deepEqual(union[0].sinais.termos, ['policia']);
  assert.deepEqual(union.map(item => item.id), [1, 2, 3, 4]);
  assert.equal(unionCandidates(volume, terms, { limit: 2 }).length, 2);
});

test('transcricao completa em blocos retoma de onde parou e serve de transcricao dos candidatos', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cutclip-vodt-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const calls = [];
  const transcribe = async ({ from, to }) => {
    calls.push(from);
    if (from === 1200 && calls.length === 3) throw new Error('caiu');
    return [cue(from + 1, from + 3, `bloco ${from}`), cue(to - 3, to - 1, 'fim')];
  };
  const progress = [];
  await assert.rejects(transcribeWhole({ video: 'v', duration: 1500, folder, transcribe, block: 600, onProgress: item => progress.push(item) }), /caiu/);
  assert.deepEqual(calls, [0, 600, 1200]);
  assert.equal(readdirSync(path.join(folder, 'transcricao-completa')).filter(name => name.endsWith('.json')).length, 2);
  const cues = await transcribeWhole({ video: 'v', duration: 1500, folder, transcribe, block: 600 });
  assert.deepEqual(calls, [0, 600, 1200, 1200], 'so o bloco que faltava');
  assert.equal(cues.length, 6);
  assert.ok(existsSync(path.join(folder, 'transcricao-completa.json')));
  assert.deepEqual(progress[0], { done: 0, total: 3 });
  assert.deepEqual(cuesBetween(cues, 590, 700).map(item => item.text), ['fim', 'bloco 600']);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(transcribeWhole({ video: 'v', duration: 1500, folder, transcribe, signal: controller.signal }));
});
