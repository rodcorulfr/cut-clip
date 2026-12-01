'use strict';

// Imports a whole recorded live (VOD) and turns it into 3 to 5 clips: loudness over the whole audio, transcription
// only around the candidates, a score per candidate and a varied choice. Spec: docs/specs/importar-vod.md.
// Two ways in: a local file (phase 1) or a link to a recorded live (phase 2, yt-dlp): by link only the audio is
// downloaded for the analysis and only the chosen stretches in video.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createWriteStream, existsSync } = require('node:fs');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { RUNTIME } = require('../paths.cjs');
const { audioLevels } = require('../media/audio-peak.cjs');
const { probe, readSrt, cleanCues, command, validCamera } = require('../media/prepare-media.cjs');
const { findCandidates, MERGE } = require('./vod-scan.cjs');
const { transcribeWhole, findTermCandidates, unionCandidates, cuesBetween } = require('./vod-transcript.cjs');
const { scoreCandidate, chooseMoments, parseCuratorScores, BEFORE, AFTER } = require('./vod-score.cjs');
const WAITING = 'aguardando curador';
const CURATOR_FILE = 'notas-curador.json';
const vodSource = require('./vod-source.cjs');

const MIN_VOD = 180;            // seconds: anything shorter is a clip, not a live
const MAX_SIZE = 80 * 1024 ** 3;
// Candidates transcribed per VOD (each window is about 2 minutes, ~45 s of Whisper): about 5 per clip asked,
// since a strict curator approves few (2 of 22 in the first real test). 15 clips = 75 windows.
const MIN_COUNT = 3;
const MAX_COUNT = 15;
const candidateLimit = count => Math.min(90, Math.max(24, count * 5));
const MAX_CLIPS = 20;
const SECTION_BEFORE = 100;     // seconds of video downloaded before a chosen moment (the render needs context)
const SECTION_AFTER = 110;      // and after it (long version up to 3 minutes)
// The base model is enough to judge a window and several times faster than the small one used in the final render.
const triageModel = () => process.env.CUT_CLIP_WHISPER_TRIAGE || path.join(RUNTIME, 'ggml-base.bin');

async function transcribeWindow({ video, from, to, folder, signal, run = command }) {
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(from), '-i', video, '-t', String(to - from), '-vn', '-ac', '1', '-ar', '16000',
    '-c:a', 'pcm_s16le', 'janela.wav'], { cwd: folder, signal });
  // Default 4 threads: 8 was slower on an 8-thread PC (measured 20/11/2026: 142 s against 122 s for 2 minutes).
  await run('whisper-cli', ['-m', triageModel(), '-l', 'pt', '-f', 'janela.wav', '-osrt', '-of', 'janela'], { cwd: folder, signal });
  const cues = readSrt(await readFile(path.join(folder, 'janela.srt'), 'utf8'));
  await rm(path.join(folder, 'janela.wav'), { force: true });
  return cues.map(cue => ({ ...cue, start: cue.start + from, end: cue.end + from }));
}

function createVodImporter({ database, dataDirectory, prep, nextId, inspect = probe, levels = audioLevels, transcribe = transcribeWindow,
  source = vodSource, run = command, now = () => new Date(), fullScan = false }) {
  database.exec('CREATE TABLE IF NOT EXISTS vod_imports (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)');
  const getRow = database.prepare('SELECT payload FROM vod_imports WHERE id = ?');
  const listRows = database.prepare('SELECT payload FROM vod_imports ORDER BY created_at DESC');
  const insertRow = database.prepare('INSERT INTO vod_imports(id, created_at, payload) VALUES (?, ?, ?)');
  const updateRow = database.prepare('UPDATE vod_imports SET payload = ? WHERE id = ?');
  const deleteRow = database.prepare('DELETE FROM vod_imports WHERE id = ?');
  const workFolder = id => path.join(dataDirectory, 'vod', id);
  const running = new Map();
  const uploads = new Set();

  const get = id => { const row = getRow.get(id); return row ? JSON.parse(row.payload) : undefined; };
  const save = item => { updateRow.run(JSON.stringify(item), item.id); return item; };
  const patch = (id, changes) => { const item = get(id); return item ? save({ ...item, ...changes }) : undefined; };
  // The list stays light: transcriptions are only in the work folder and in get().
  const summary = item => item && ({ ...item, candidates: (item.candidates ?? []).map(({ transcricao, ...rest }) => rest) });
  const isLink = item => item.kind === 'link';
  const analysisFile = item => (isLink(item) ? item.audioFile : prep.vodFile(item.id));

  // One background task per import at a time; a failure or a cancel is recorded on the import itself.
  function runTask(id, work) {
    if (running.has(id)) return running.get(id).task;
    const controller = new AbortController();
    const task = (async () => {
      try { await work(controller.signal); } catch (error) {
        if (controller.signal.aborted) patch(id, { status: 'cancelado', stage: 'cancelado', progress: null });
        else patch(id, { status: 'falhou', stage: 'falhou', error: error.message, progress: null });
      }
    })();
    running.set(id, { task, controller });
    task.finally(() => running.delete(id));
    return task;
  }

  function create(input = {}) {
    const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const link = text(input.url, 500);
    const url = link ? source.validLink(link) : null;
    if (link && !url) throw new Error('Use o link https de uma live gravada do YouTube, da Twitch ou da Kick.');
    const channel = text(input.channel, 60);
    if (!url && !channel) throw new Error('Informe o nome do canal do streamer.');
    const name = text(input.name, 150);
    if (!url && !name) throw new Error('Selecione o arquivo da live.');
    const count = Number(input.count ?? 3);
    if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) throw new Error(`Escolha de ${MIN_COUNT} a ${MAX_COUNT} cortes.`);
    const camera = input.camera ?? 'auto';
    if (!validCamera(camera)) throw new Error('Posição da webcam inválida.');
    const sourceUrl = url ?? text(input.sourceUrl, 300);
    if (sourceUrl && !/^https:\/\/\S+$/i.test(sourceUrl)) throw new Error('O link da live precisa começar com https://.');
    // Who picks the moments: the curador-cortes agent in Claude Code (default) or the app's own heuristic score.
    const judge = input.judge === 'heuristica' ? 'heuristica' : 'curador';
    const item = { id: randomUUID(), kind: url ? 'link' : 'arquivo', judge, name: name || url, channel, topic: text(input.topic, 80), camera, count,
      sourceUrl: sourceUrl || null, status: url ? 'processando' : 'aguardando', stage: url ? 'na fila' : 'aguardando o arquivo', createdAt: now().toISOString() };
    insertRow.run(item.id, item.createdAt, JSON.stringify(item));
    if (url) void analyze(item.id);
    return item;
  }

  async function storeVideo(request, id) {
    const item = get(id);
    if (!item) throw new Error('Importação não encontrada.');
    if (isLink(item) || item.status !== 'aguardando' || uploads.has(id)) throw new Error('Esta live já foi enviada.');
    if (request.headers['content-type'] !== 'application/octet-stream') throw new Error('Selecione um arquivo local válido.');
    if (Number(request.headers['content-length']) > MAX_SIZE) throw new Error('O arquivo excede o tamanho aceito.');
    const final = prep.vodFile(id);
    const partial = `${final}.part`;
    let bytes = 0;
    const meter = new Transform({ transform(chunk, encoding, callback) {
      bytes += chunk.length;
      callback(bytes > MAX_SIZE ? new Error('O arquivo excede o tamanho aceito.') : null, chunk);
    } });
    uploads.add(id);
    try {
      await mkdir(path.dirname(final), { recursive: true });
      await pipeline(request, meter, createWriteStream(partial));
      if (!bytes) throw new Error('O arquivo está vazio.');
      const media = await inspect(partial);
      if (!media.audio) throw new Error('A gravação está sem áudio.');
      if (media.duration < MIN_VOD) throw new Error('Envie a live completa (pelo menos 3 minutos).');
      await rename(partial, final);
      const next = save({ ...item, media, duration: media.duration, status: 'processando', stage: 'na fila' });
      void analyze(id);
      return summary(next);
    } finally {
      uploads.delete(id);
      await rm(partial, { force: true });
    }
  }

  // By link: metadata first (title, channel, duration), then the audio only.
  async function fetchAudio(id, signal) {
    const item = get(id);
    const folder = workFolder(id);
    if (item.audioFile && existsSync(item.audioFile)) return;
    patch(id, { stage: 'lendo os dados da live' });
    const info = await source.videoInfo(item.sourceUrl, { run, signal });
    if (info.duration < MIN_VOD) throw new Error('O link aponta para um vídeo curto. Use a live completa (pelo menos 3 minutos).');
    patch(id, { name: info.title || item.name, channel: item.channel || info.channel || 'Streamer', duration: info.duration,
      sourceUrl: info.url, platform: info.platform, stage: 'baixando o áudio da live' });
    const audioFile = await source.downloadAudio(item.sourceUrl, folder, { run, signal });
    patch(id, { audioFile });
  }

  // Loudness over the whole audio, the strongest candidates for the clip count asked, and a transcription of each
  // window. Candidates already transcribed (an import being widened) are kept; only the new ones are transcribed.
  async function scan(id, signal) {
    const item = get(id);
    const folder = workFolder(id);
    const video = analysisFile(item);
    patch(id, { stage: 'medindo o volume da live', progress: null });
    const measured = await levels({ video, from: 0, to: item.duration, signal, run });
    const limit = candidateLimit(item.count);
    let found = findCandidates(measured, { duration: item.duration, limit });
    // D8: the whole live is transcribed once (resumable) and term peaks join the loudness peaks.
    let whole = null;
    if (fullScan) {
      patch(id, { stage: 'transcrevendo a live inteira', progress: { done: 0, total: 1 } });
      whole = await transcribeWhole({ video, duration: item.duration, folder, transcribe, signal, run,
        onProgress: progress => patch(id, { stage: 'transcrevendo a live inteira', progress }) });
      found = unionCandidates(found, findTermCandidates(whole, { duration: item.duration, limit }), { limit });
    }
    const kept = item.candidates ?? [];
    let next = kept.reduce((top, candidate) => Math.max(top, candidate.id), 0);
    const fresh = found.filter(candidate => !kept.some(other => Math.abs(other.centro - candidate.centro) < MERGE))
      .map(candidate => ({ ...candidate, id: ++next }));
    const candidates = [...kept, ...fresh];
    if (!candidates.length) throw new Error('Nenhum momento com volume acima do normal foi encontrado nesta live.');
    const missing = candidates.filter(candidate => !candidate.transcricao);
    for (const [index, candidate] of missing.entries()) {
      patch(id, { stage: kept.length ? 'transcrevendo os momentos novos' : 'transcrevendo os momentos', progress: { done: index, total: missing.length } });
      const from = Math.max(0, candidate.centro - BEFORE);
      const to = Math.min(item.duration, candidate.centro + AFTER);
      const raw = whole ? cuesBetween(whole, from, to) : await transcribe({ video, from, to, folder, signal, run });
      const { cues, laughs } = cleanCues(raw);
      Object.assign(candidate, { inicio: from, fim: to, transcricao: cues, risadas: laughs });
      // Saved as it goes, so a widening cut short keeps what was already transcribed.
      save({ ...get(id), candidates });
    }
    patch(id, { stage: 'dando nota aos momentos', progress: null });
    return candidates;
  }

  // More clips for a live still waiting for the curator: a higher count, more candidates, the old curator file dropped
  // (the curator judges the whole list again). Audio and transcriptions already made are reused.
  async function widen(id, count) {
    const item = get(id);
    if (!item) throw new Error('Importação não encontrada.');
    if (item.status !== WAITING) throw new Error('Só dá para pedir mais cortes enquanto a live aguarda o curador.');
    const target = Number(count);
    if (!Number.isInteger(target) || target <= item.count || target > MAX_COUNT) throw new Error(`Escolha um número maior que ${item.count} e até ${MAX_COUNT}.`);
    if (!existsSync(analysisFile(item) ?? '')) throw new Error('O áudio desta live não está mais no disco. Importe de novo.');
    await rm(path.join(workFolder(id), CURATOR_FILE), { force: true });
    patch(id, { count: target, status: 'processando', stage: 'na fila', error: null });
    void analyze(id);
    return summary(get(id));
  }

  function analyze(id) {
    return runTask(id, async signal => {
      const folder = workFolder(id);
      await mkdir(folder, { recursive: true });
      patch(id, { status: 'processando', progress: null, error: null });
      if (isLink(get(id))) await fetchAudio(id, signal);
      const item = get(id);
      const candidates = await scan(id, signal);
      const scores = candidates.map(candidate => scoreCandidate({ candidate, cues: candidate.transcricao, laughs: candidate.risadas, channel: item.channel }));
      await writeFile(path.join(folder, 'candidatos.json'), JSON.stringify(candidates, null, 2), 'utf8');
      await writeFile(path.join(folder, 'notas.json'), JSON.stringify(scores, null, 2), 'utf8');
      save({ ...get(id), candidates, scores });
      if (item.judge === 'curador') {
        // The curador-cortes agent reads candidatos.json and writes notas-curador.json; /curar-vod applies it.
        await writeFile(path.join(folder, 'pedido-curador.json'), JSON.stringify({ id, name: item.name, channel: item.channel, topic: item.topic,
          count: item.count, duration: item.duration, candidatos: 'candidatos.json', notasHeuristica: 'notas.json', saida: CURATOR_FILE,
          rubrica: '.claude/skills/selecao-de-momentos/SKILL.md' }, null, 2), 'utf8');
        save({ ...get(id), chosen: [], clipIds: [], pending: [], progress: null, status: WAITING,
          stage: 'Aguardando o curador. No Claude Code, digite /curar-vod' });
        return;
      }
      await decide(id, scores, signal);
    });
  }

  // Picks the moments from a set of scores and sends them to the queue (downloading the stretches by link).
  async function decide(id, scores, signal) {
    const item = get(id);
    const chosen = chooseMoments(item.candidates, scores, { count: item.count, duration: item.duration });
    save({ ...item, scores, chosen: [], clipIds: [], pending: chosen, progress: null, status: 'processando' });
    if (chosen.length) await materialize(id, signal);
    patch(id, { status: 'pronto', pending: [], stage: chosen.length ? `${chosen.length} cortes enviados para a fila`
      : 'Nenhum momento passou da nota 60. Escolha manualmente entre os candidatos.', finishedAt: now().toISOString() });
  }

  // Applies the curator's scores (body or notas-curador.json in the work folder). The heuristic scores stay as a record.
  async function applyCurator(id, raw) {
    const item = get(id);
    if (!item) throw new Error('Importação não encontrada.');
    if (item.status !== WAITING) throw new Error('Esta live não está aguardando o curador.');
    let input = raw;
    if (!input) {
      const file = path.join(workFolder(id), CURATOR_FILE);
      if (!existsSync(file)) throw new Error('O curador ainda não gravou a avaliação. No Claude Code, digite /curar-vod.');
      try { input = JSON.parse(await readFile(file, 'utf8')); } catch { throw new Error(`O arquivo ${CURATOR_FILE} não é um JSON válido.`); }
    }
    const scores = parseCuratorScores(input, item.candidates);
    save({ ...item, heuristicScores: item.scores, judgedAt: now().toISOString() });
    patch(id, { status: 'processando', stage: 'aplicando a avaliação do curador', error: null });
    void runTask(id, signal => decide(id, scores, signal));
    return summary(get(id));
  }

  // Fallback when the curator is not available: the app's own scores decide.
  function useHeuristic(id) {
    const item = get(id);
    if (!item) throw new Error('Importação não encontrada.');
    if (item.status !== WAITING) throw new Error('Esta live não está aguardando o curador.');
    patch(id, { judge: 'heuristica', status: 'processando', stage: 'usando a nota automática', error: null });
    void runTask(id, signal => decide(id, item.scores, signal));
    return summary(get(id));
  }

  // Turns the pending candidates into clips. A file is one source for all of them; by link, each chosen moment
  // gets its own video stretch as a source, placed at its time in the live (offset) so the queue finds it.
  async function materialize(id, signal) {
    let item = get(id);
    const ids = item.pending ?? [];
    const streamId = `vod:${id}`;
    const byId = new Map(item.candidates.map(candidate => [candidate.id, candidate]));
    if (!isLink(item) && !item.sourceRegistered) {
      prep.addVodSource(id, { streamId, vodId: id, name: `Live completa · ${item.name}`, offset: 0, camera: item.camera, topic: item.topic, ...item.media });
      item = save({ ...item, sourceRegistered: true });
    }
    if (isLink(item)) {
      for (const [index, candidateId] of ids.entries()) {
        if ((item.sections ?? []).some(section => section.candidate === candidateId)) continue;
        patch(id, { stage: 'baixando os trechos escolhidos', progress: { done: index, total: ids.length } });
        const candidate = byId.get(candidateId);
        const from = Math.max(0, Math.floor(candidate.centro - SECTION_BEFORE));
        const to = Math.min(item.duration, Math.ceil(candidate.centro + SECTION_AFTER));
        const sectionId = randomUUID();
        const target = prep.vodFile(sectionId);
        await mkdir(path.dirname(target), { recursive: true });
        try {
          await source.downloadSection(item.sourceUrl, from, to, target, { run, signal });
          const media = await inspect(target);
          prep.addVodSource(sectionId, { streamId, vodId: id, name: `Live completa · ${item.name} · ${source.clock(from)}`, offset: from,
            camera: item.camera, topic: item.topic, ...media });
        } catch (error) {
          await rm(path.dirname(target), { recursive: true, force: true });
          throw error;
        }
        item = save({ ...get(id), sections: [...(get(id).sections ?? []), { id: sectionId, candidate: candidateId, from, to }] });
      }
    }
    const scores = new Map(item.scores.map(score => [score.id, score]));
    const detectedAt = now().toISOString();
    const clips = ids.filter(candidateId => !(item.chosen ?? []).includes(candidateId)).map(candidateId => {
      const candidate = byId.get(candidateId);
      const score = scores.get(candidateId);
      // end feeds the audio peak search (30 to 2 s before it), so the pivot settles on the loud moment itself.
      return { id: nextId(), index: Math.round(candidate.centro), streamId, source: 'vod', origin: 'vod', vodId: id, vodCandidate: candidateId,
        channel: item.channel, sourceUrl: item.sourceUrl ?? undefined, start: Math.max(0, Math.round(candidate.centro - 30)),
        end: Math.round(candidate.centro + 10), pivot: candidate.centro, detectedAt, score: score?.nota ?? 0,
        // The curator's line becomes the first hook candidate of the render (prepare-media checks length and profanity).
        ...(score?.juiz === 'curador' && score.gancho ? { suggestedHook: score.gancho } : {}),
        signals: { ...candidate.sinais, criterios: score?.criterios, tipo: score?.tipo, juiz: score?.juiz } };
    });
    if (clips.length) prep.addVodClips(clips);
    const current = get(id);
    return save({ ...current, chosen: [...(current.chosen ?? []), ...clips.map(clip => clip.vodCandidate)],
      clipIds: [...(current.clipIds ?? []), ...clips.map(clip => clip.id)], pending: [], progress: null });
  }

  async function choose(id, ids) {
    const item = get(id);
    if (!item) throw new Error('Importação não encontrada.');
    if (item.status !== 'pronto') throw new Error('A análise desta live ainda não terminou.');
    const valid = new Set((item.candidates ?? []).map(candidate => candidate.id));
    const fresh = [...new Set(ids ?? [])].filter(candidateId => valid.has(candidateId) && !(item.chosen ?? []).includes(candidateId));
    if (!fresh.length) throw new Error('Selecione momentos que ainda não viraram corte.');
    if ((item.chosen ?? []).length + fresh.length > MAX_CLIPS) throw new Error(`No máximo ${MAX_CLIPS} cortes por live.`);
    if (!isLink(item) && !existsSync(prep.vodFile(id))) throw new Error('A gravação desta live já foi apagada.');
    save({ ...item, pending: fresh });
    if (!isLink(item)) return summary(await materialize(id));
    // By link the stretches are downloaded in the background; the panel follows the stage.
    patch(id, { status: 'processando', stage: 'baixando os trechos escolhidos', error: null });
    void runTask(id, async signal => {
      await materialize(id, signal);
      patch(id, { status: 'pronto', stage: `${get(id).clipIds.length} cortes enviados para a fila`, finishedAt: now().toISOString() });
    });
    return summary(get(id));
  }

  // A failed or cancelled import resumes where it stopped: chosen stretches still to download, or the analysis.
  function retry(id) {
    const item = get(id);
    if (!item || !['falhou', 'cancelado'].includes(item.status)) throw new Error('Só uma análise que falhou ou foi cancelada pode ser refeita.');
    if (!isLink(item) && !existsSync(prep.vodFile(id))) throw new Error('A gravação desta live já foi apagada. Importe de novo.');
    patch(id, { status: 'processando', stage: 'na fila', error: null });
    if (item.scores && item.pending?.length) {
      void runTask(id, async signal => {
        await materialize(id, signal);
        patch(id, { status: 'pronto', stage: `${get(id).clipIds.length} cortes enviados para a fila`, finishedAt: now().toISOString() });
      });
    } else void analyze(id);
    return summary(get(id));
  }

  async function remove(id) {
    const item = get(id);
    if (!item) return false;
    running.get(id)?.controller.abort();
    await running.get(id)?.task;
    if (isLink(item)) {
      for (const section of item.sections ?? []) await prep.removeVodSource(section.id);
    } else if (item.sourceRegistered) await prep.removeVodSource(id);
    else await rm(path.dirname(prep.vodFile(id)), { recursive: true, force: true });
    await rm(workFolder(id), { recursive: true, force: true });
    deleteRow.run(id);
    return true;
  }

  // An analysis cut short by closing the app can be retried; files already downloaded are reused.
  function start() {
    for (const row of listRows.all()) {
      const item = JSON.parse(row.payload);
      if (item.status === 'processando') save({ ...item, status: 'falhou', stage: 'falhou', error: 'O Cut Clip foi fechado durante a análise. Clique em Refazer.' });
    }
  }

  const list = () => listRows.all().map(row => summary(JSON.parse(row.payload)));
  const wait = id => running.get(id)?.task;
  return { create, storeVideo, analyze, widen, applyCurator, useHeuristic, choose, retry, remove, start, list, get, wait,
    workFolder, waiting: () => list().filter(item => item.status === WAITING) };
}

module.exports = { createVodImporter, transcribeWindow, MIN_VOD, SECTION_BEFORE, SECTION_AFTER };
