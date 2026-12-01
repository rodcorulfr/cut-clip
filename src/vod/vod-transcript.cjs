'use strict';

// D8 (plano B): transcription of the whole live in blocks, a scan of event and reaction terms over it, and the union
// with the loudness candidates. Game lives saturate the audio, so loudness alone found 3 of 19 reference moments.
const path = require('node:path');
const { existsSync } = require('node:fs');
const { mkdir, readFile, writeFile, rename } = require('node:fs/promises');
const { MERGE } = require('./vod-scan.cjs');

const BLOCK = 600;          // seconds of audio per Whisper run; each finished block is saved, so a crash resumes
const FOLDER = 'transcricao-completa';
const FILE = 'transcricao-completa.json';

// Starting table from the titles of the reference channel (D8). Matched on text without accents, lower case.
const EVENT_TERMS = [
  ['policia', /\bpolicia(l|is)?\b|\bviatura/],
  ['tiroteio', /\btiroteio|\btiros?\b/],
  ['briga', /\bbrig(a|ar|ou|aram)\b/],
  ['batida', /\bbatida\b|\bbat(eu|i)\b/],
  ['assalto', /\bassalt(o|ar|ou|ei)\b/],
  ['roubo', /\broub(ou|ar|ei|aram)\b/],
  ['corrida', /\bcorrida\b/],
  ['atropelou', /\batropel\w*/],
  ['achei', /\bach(ei|ou)\b/],
  ['carro', /\bporsche\b|\bcarr(o|ao)\b/],
  ['morreu', /\bmor(reu|ri)\b/],
  ['matei', /\bmat(ei|ou)\b/],
  ['preso', /\bpres(o|a)\b|\bprend(eu|eram)\b/],
  ['fugir', /\bfug(ir|iu|a)\b/],
];
const REACTION_TERMS = [
  ['olha isso', /\bolha (isso|so|isso aqui)\b/],
  ['meu deus', /\bmeu deus\b/],
  ['que isso', /\bque isso\b/],
];

const plain = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Whisper loops on silence or music: the same line many times close together. Those cues are dropped entirely.
const REPEAT_SPAN = 60;
const REPEAT_COUNT = 4;
function dropHallucinations(cues) {
  const keys = cues.map(cue => plain(cue.text));
  return cues.filter((cue, index) => {
    if (!keys[index]) return false;
    let same = 0;
    for (let other = 0; other < cues.length; other++) {
      if (keys[other] === keys[index] && Math.abs(cues[other].start - cue.start) <= REPEAT_SPAN) same++;
    }
    return same < REPEAT_COUNT;
  });
}

// Each term counts once per cue, so a looping line inside one cue does not inflate the density.
function termHits(cues) {
  const hits = [];
  for (const cue of cues) {
    const text = plain(cue.text);
    for (const [term, pattern] of [...EVENT_TERMS, ...REACTION_TERMS]) {
      if (pattern.test(text)) hits.push({ time: (cue.start + cue.end) / 2, term });
    }
  }
  return hits;
}

const BIN = 5;
const WINDOW = 30;       // seconds where the term density is counted
const LOCAL = 300;       // seconds on each side that form the local mean
const MIN_HITS = 2;
const MIN_RATIO = 2.5;
const EDGE = 20;

// Peaks of term density against the local mean, strongest first, merged at 45 s.
function findTermCandidates(cues, { duration, limit = 75 } = {}) {
  const clean = dropHallucinations(cues);
  const hits = termHits(clean);
  const end = Number.isFinite(duration) ? duration : (clean.at(-1)?.end ?? 0);
  const bins = Math.ceil(end / BIN) + 1;
  if (!hits.length || bins < 3) return [];
  const count = new Array(bins).fill(0);
  for (const hit of hits) count[Math.min(bins - 1, Math.floor(hit.time / BIN))]++;
  const half = Math.round(WINDOW / BIN / 2);
  const prefix = [0];
  for (const value of count) prefix.push(prefix.at(-1) + value);
  const sum = (from, to) => prefix[Math.min(bins, to)] - prefix[Math.max(0, from)];
  const density = count.map((_, index) => sum(index - half, index + half + 1));
  const localBins = Math.round(LOCAL / BIN);
  const peaks = [];
  for (let index = 0; index < bins; index++) {
    const time = index * BIN + BIN / 2;
    if (time < EDGE || time > end - EDGE) continue;
    const value = density[index];
    if (value < MIN_HITS) continue;
    if (value < (density[index - 1] ?? 0) || value < (density[index + 1] ?? 0)) continue;
    const from = Math.max(0, index - localBins);
    const to = Math.min(bins, index + localBins + 1);
    // Mean density per window of the surroundings (hits around / number of windows that fit).
    const mean = (sum(from, to) / (to - from)) * (2 * half + 1);
    if (value < MIN_RATIO * mean) continue;
    const near = hits.filter(hit => Math.abs(hit.time - time) <= WINDOW / 2);
    // Centre on the hits themselves, not on the bin edge.
    const centre = Math.round(near.reduce((total, hit) => total + hit.time, 0) / near.length);
    peaks.push({ time: centre, hits: value, mean: Math.round(mean * 100) / 100, terms: [...new Set(near.map(hit => hit.term))],
      strength: Math.round((value - mean) * 100) / 100 });
  }
  peaks.sort((a, b) => b.strength - a.strength || b.hits - a.hits);
  const kept = [];
  for (const peak of peaks) {
    if (kept.some(other => Math.abs(other.time - peak.time) < MERGE)) continue;
    kept.push(peak);
  }
  return kept.slice(0, limit).map((peak, index) => ({ id: index + 1, centro: peak.time,
    sinais: { termos: peak.terms, termosQtd: peak.hits, termosMedia: peak.mean, termosForca: peak.strength } }));
}

// Union of loudness and term candidates, merged at 45 s. Moments in both come first, then the two lists alternate by
// rank, up to the limit. The loudness centre wins when both exist (a scream marks the moment better than a word).
function unionCandidates(volume, terms, { limit = 75 } = {}) {
  const usedTerms = new Set();
  const both = [];
  const volumeOnly = [];
  for (const candidate of volume) {
    const match = terms.find(other => !usedTerms.has(other) && Math.abs(other.centro - candidate.centro) < MERGE);
    if (match) {
      usedTerms.add(match);
      both.push({ centro: candidate.centro, origem: 'ambos', sinais: { ...candidate.sinais, ...match.sinais } });
    } else volumeOnly.push({ centro: candidate.centro, origem: 'volume', sinais: { ...candidate.sinais } });
  }
  const termsOnly = terms.filter(other => !usedTerms.has(other)).map(other => ({ centro: other.centro, origem: 'termos', sinais: { ...other.sinais } }));
  const ordered = [...both];
  for (let index = 0; index < Math.max(volumeOnly.length, termsOnly.length); index++) {
    if (volumeOnly[index]) ordered.push(volumeOnly[index]);
    if (termsOnly[index]) ordered.push(termsOnly[index]);
  }
  const kept = [];
  for (const candidate of ordered) {
    if (kept.length >= limit) break;
    if (kept.some(other => Math.abs(other.centro - candidate.centro) < MERGE)) continue;
    kept.push(candidate);
  }
  return kept.map((candidate, index) => ({ id: index + 1, ...candidate }));
}

// The cues of the whole transcription that fall inside a window (reused as the candidate's transcription).
const cuesBetween = (cues, from, to) => cues.filter(cue => cue.end > from && cue.start < to);

// Whole live in blocks with the same Whisper path as the candidate windows. Each block is written as it finishes
// (FOLDER/bloco-<start>.json); a run that stops resumes at the first missing block.
async function transcribeWhole({ video, duration, folder, transcribe, signal, run, onProgress = () => {}, block = BLOCK }) {
  const work = path.join(folder, FOLDER);
  await mkdir(work, { recursive: true });
  const total = Math.ceil(duration / block);
  const cues = [];
  for (let index = 0; index < total; index++) {
    signal?.throwIfAborted();
    const from = index * block;
    const to = Math.min(duration, from + block);
    const file = path.join(work, `bloco-${String(from).padStart(6, '0')}.json`);
    let part;
    if (existsSync(file)) part = JSON.parse(await readFile(file, 'utf8'));
    else {
      onProgress({ done: index, total });
      part = await transcribe({ video, from, to, folder: work, signal, run });
      await writeFile(`${file}.tmp`, JSON.stringify(part), 'utf8');
      await rename(`${file}.tmp`, file);
    }
    cues.push(...part);
  }
  onProgress({ done: total, total });
  await writeFile(path.join(folder, FILE), JSON.stringify(cues), 'utf8');
  return cues;
}

module.exports = { transcribeWhole, findTermCandidates, unionCandidates, dropHallucinations, termHits, cuesBetween, plain,
  EVENT_TERMS, REACTION_TERMS, BLOCK, FILE, FOLDER };
