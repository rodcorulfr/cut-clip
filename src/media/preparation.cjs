'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createReadStream, createWriteStream, existsSync, readFileSync, statSync } = require('node:fs');
const { mkdir, readdir, rename, rm, stat, readFile } = require('node:fs/promises');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { writeFileSync } = require('node:fs');
const { validCamera, validHint, landscapeBox, MIN_DURATION, probe, readSrt, prepareClip, applyEdits, command } = require('./prepare-media.cjs');

const FILES = { 'clipe.mp4': 'video/mp4', 'curto.mp4': 'video/mp4', 'legendas.srt': 'application/x-subrip',
  'legendas-curto.srt': 'application/x-subrip', 'publicacao.json': 'application/json', 'capa.jpg': 'image/jpeg' };
// Cover image for the queue card: one frame of the finished video, extracted on first request and kept next to it.
const covers = new Map();
async function ensureCover(folder) {
  const target = path.join(folder, 'capa.jpg');
  const video = path.join(folder, 'clipe.mp4');
  if (existsSync(target) && (!existsSync(video) || statSync(target).mtimeMs >= statSync(video).mtimeMs)) return true;
  if (!existsSync(video)) return false;
  if (!covers.has(folder)) {
    // 3 s in skips the black first frames; 360 px wide is enough for a card and keeps the file small.
    covers.set(folder, command('ffmpeg', ['-v', 'error', '-y', '-ss', '3', '-i', video, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '5', target], { timeout: 20000 })
      .then(() => true, () => false).finally(() => covers.delete(folder)));
  }
  return covers.get(folder);
}
// Chat delay calibration: seconds between the loud moment in the audio and the chat window that flagged it.
const DEFAULT_DELAY = 12;
const DELAY_RANGE = [4, 25];
const DELAY_SAMPLES = 15;
const MIN_SAMPLES = 3;
const WEBCAM_SAMPLES = 5;
const channelKey = clip => String(clip.channelId ?? clip.source ?? 'twitch');

function createPreparation({ database, dataDirectory, getClips, inspect = probe, render = prepareClip, onShortReady = () => {} }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS manual_clip_marks (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS media_sources (id TEXT PRIMARY KEY, stream_id TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS preparations (
      clip_id INTEGER PRIMARY KEY, source_id TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_delays (channel TEXT NOT NULL, clip_id INTEGER NOT NULL, delay REAL NOT NULL, measured_at TEXT NOT NULL,
      PRIMARY KEY (channel, clip_id));
    CREATE TABLE IF NOT EXISTS clip_edits (clip_id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS channel_webcams (channel TEXT NOT NULL, clip_id INTEGER NOT NULL, payload TEXT NOT NULL, measured_at TEXT NOT NULL,
      PRIMARY KEY (channel, clip_id));
  `);
  const recentWebcams = database.prepare('SELECT payload FROM channel_webcams WHERE channel = ? ORDER BY measured_at DESC LIMIT ?');
  const saveWebcam = database.prepare('INSERT OR REPLACE INTO channel_webcams(channel, clip_id, payload, measured_at) VALUES (?, ?, ?, ?)');
  const getEdits = database.prepare('SELECT payload FROM clip_edits WHERE clip_id = ?');
  const saveEdits = database.prepare('INSERT OR REPLACE INTO clip_edits(clip_id, payload) VALUES (?, ?)');
  const editsOf = id => { const row = getEdits.get(id); return row ? JSON.parse(row.payload) : undefined; };
  const recentDelays = database.prepare('SELECT delay FROM chat_delays WHERE channel = ? ORDER BY measured_at DESC LIMIT ?');
  const saveDelay = database.prepare('INSERT OR REPLACE INTO chat_delays(channel, clip_id, delay, measured_at) VALUES (?, ?, ?, ?)');
  const delayChannels = database.prepare('SELECT DISTINCT channel FROM chat_delays');

  function calibration(key) {
    const samples = recentDelays.all(key, DELAY_SAMPLES).map(row => row.delay).sort((a, b) => a - b);
    if (samples.length < MIN_SAMPLES) return { delay: DEFAULT_DELAY, samples: samples.length, calibrated: false };
    const middle = samples.length / 2;
    const median = samples.length % 2 ? samples[Math.floor(middle)] : (samples[middle - 1] + samples[middle]) / 2;
    const delay = Math.round(Math.min(DELAY_RANGE[1], Math.max(DELAY_RANGE[0], median)) * 10) / 10;
    return { delay, samples: samples.length, calibrated: true };
  }
  const delays = () => Object.fromEntries(delayChannels.all().map(({ channel }) => [channel, calibration(channel)]));

  function learnDelay(clip, publication) {
    const moment = publication?.moment;
    if (!moment?.found || !Number.isFinite(moment.chat) || !Number.isFinite(moment.audio)) return;
    const measured = moment.chat - moment.audio;
    if (measured >= DELAY_RANGE[0] - 2 && measured <= DELAY_RANGE[1] + 5) {
      saveDelay.run(channelKey(clip), clip.id, Math.round(measured * 10) / 10, new Date().toISOString());
    }
  }

  // Webcam position of a channel: the median of its last detections, so one wrong detection cannot move it.
  function webcamHint(key) {
    const boxes = recentWebcams.all(key, WEBCAM_SAMPLES).map(row => JSON.parse(row.payload)).filter(validHint);
    if (!boxes.length) return undefined;
    const middle = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
    return { samples: boxes.length, box: Object.fromEntries(['x', 'y', 'w', 'h'].map(name => [name, middle(boxes.map(box => box[name]))])) };
  }
  // Learns the raw detection (a usable landscape box), even when a settled position overruled it for that clip.
  function learnWebcam(clip, publication) {
    const found = publication?.webcam?.detected;
    if (!found) return;
    const { x, y, w, h } = found;
    saveWebcam.run(channelKey(clip), clip.id, JSON.stringify({ x, y, w, h }), new Date().toISOString());
  }

  const root = path.join(dataDirectory, 'preparacao');
  const sourceFolder = id => path.join(root, 'origens', id);
  const outputFolder = id => path.join(root, 'clipes', String(id));
  const listSources = database.prepare('SELECT id, payload FROM media_sources ORDER BY rowid DESC');
  const getSource = database.prepare('SELECT id, payload FROM media_sources WHERE id = ?');
  const insertSource = database.prepare('INSERT INTO media_sources(id, stream_id, payload) VALUES (?, ?, ?)');
  const updateSource = database.prepare('UPDATE media_sources SET payload = ? WHERE id = ?');
  const findJob = database.prepare('SELECT source_id, status, payload FROM preparations WHERE clip_id = ?');
  const listJobs = database.prepare('SELECT clip_id, status, payload FROM preparations ORDER BY rowid DESC');
  const insertJob = database.prepare('INSERT OR REPLACE INTO preparations(clip_id, source_id, status, payload) VALUES (?, ?, ?, ?)');
  const updateJob = database.prepare('UPDATE preparations SET status = ?, payload = ? WHERE clip_id = ?');
  const claimJob = database.prepare("UPDATE preparations SET status = 'working', payload = ? WHERE clip_id = ? AND status = 'queued'");
  const selectMarkers = database.prepare('SELECT payload FROM manual_clip_marks ORDER BY id');
  const markers = () => selectMarkers.all().map(row => JSON.parse(row.payload));
  const inputs = () => listSources.all().map(row => ({ id: row.id, ...JSON.parse(row.payload) }));
  const editedIds = () => new Set(database.prepare('SELECT clip_id FROM clip_edits').all().map(row => row.clip_id));
  const jobs = () => {
    const edited = editedIds();
    return listJobs.all().map(row => ({ clipId: row.clip_id, status: row.status, ...JSON.parse(row.payload),
      ...(edited.has(row.clip_id) ? { edited: editsOf(row.clip_id) } : {}) }));
  };
  const snapshot = () => ({ sources: inputs(), jobs: jobs(), delays: delays() });
  const activeUploads = new Set();
  const activeCaptures = new Map();
  const controller = new AbortController();
  let timer;
  let work;

  function createSource(input) {
    if (!input || !getClips().some(clip => clip.streamId === input.streamId)) throw new Error('Selecione uma transmissão da fila.');
    const { streamId, offset, camera } = input;
    if (!Number.isFinite(offset) || offset < 0 || !validCamera(camera)) throw new Error('Informe o tempo inicial e a posição da webcam.');
    const name = String(input.name ?? '').trim().slice(0, 150);
    if (!name) throw new Error('Selecione um arquivo de vídeo.');
    const id = randomUUID();
    const source = { streamId, offset, camera, name, topic: String(input.topic ?? '').trim().slice(0, 80), captions: false };
    insertSource.run(id, streamId, JSON.stringify(source));
    return { id, ...source };
  }

  async function storeInput(request, id, kind) {
    const row = getSource.get(id);
    if (!row) throw new Error('Origem não encontrada.');
    const source = JSON.parse(row.payload);
    if (source.duration || activeUploads.has(id)) throw new Error('Esta origem já foi enviada ou está em processamento.');
    if (request.headers['content-type'] !== 'application/octet-stream') throw new Error('Selecione um arquivo local válido.');
    const limit = kind === 'video' ? 50 * 1024 ** 3 : 2 * 1024 ** 2;
    if (Number(request.headers['content-length']) > limit) throw new Error('O arquivo excede o tamanho aceito.');
    const folder = sourceFolder(id);
    const final = path.join(folder, kind === 'video' ? 'gravacao' : 'origem.srt');
    const partial = `${final}.part`;
    let bytes = 0;
    const meter = new Transform({ transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > limit) return callback(new Error('O arquivo excede o tamanho aceito.'));
      callback(null, chunk);
    } });
    activeUploads.add(id);
    try {
      await mkdir(folder, { recursive: true });
      await pipeline(request, meter, createWriteStream(partial));
      if (!bytes) throw new Error('O arquivo está vazio.');
      if (kind === 'captions') {
        if (!readSrt(await readFile(partial, 'utf8')).length) throw new Error('O arquivo SRT precisa conter legendas com tempos válidos.');
        source.captions = true;
      } else {
        const media = await inspect(partial);
        if (media.duration < MIN_DURATION) throw new Error('Selecione uma gravação de pelo menos 61 s que cubra o momento.');
        Object.assign(source, media);
      }
      await rename(partial, final);
      updateSource.run(JSON.stringify(source), id);
      return { id, ...source };
    } finally {
      activeUploads.delete(id);
      await rm(partial, { force: true });
    }
  }

  function capturePeak(clip, { topic, camera, capture }) {
    if (activeCaptures.has(clip.id)) return false;
    const existing = findJob.get(clip.id);
    if (existing && existing.status !== 'failed') return false;
    const id = randomUUID();
    const folder = sourceFolder(id);
    insertJob.run(clip.id, '', 'capturing', '{}');
    const task = (async () => {
      try {
        const { delay } = calibration(channelKey(clip));
        const { video, pivot, detected } = await capture(clip, folder, { delay });
        const media = await inspect(video);
        if (media.duration < MIN_DURATION) throw new Error('O trecho capturado ficou abaixo de 61 s.');
        const source = {
          streamId: clip.streamId, targetClipId: clip.id, autoPivot: pivot, chatDelay: delay,
          detected: Number.isFinite(detected) ? detected : pivot + delay,
          name: `Captura automática · ${clip.channel ?? 'Alanzoka'}`,
          offset: Math.max(0, clip.pivot - pivot),
          camera: validCamera(camera) ? camera : 'auto',
          topic: String(topic ?? '').slice(0, 80), captions: false, ...media,
        };
        database.exec('BEGIN');
        try {
          insertSource.run(id, source.streamId, JSON.stringify(source));
          insertJob.run(clip.id, id, 'queued', '{}');
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        trigger();
      } catch (error) {
        updateJob.run('failed', JSON.stringify({ error: error.message }), clip.id);
        for (const filename of ['segments.ffconcat', 'gravacao']) {
          await rm(path.join(folder, filename), { force: true }).catch(console.error);
        }
      }
    })();
    activeCaptures.set(clip.id, task);
    task.then(() => activeCaptures.delete(clip.id), error => {
      activeCaptures.delete(clip.id);
      console.error(error);
    });
    return task;
  }

  function enqueue() {
    const sources = inputs().filter(source => source.duration);
    const clips = getClips().filter(clip => clip.status !== 'rejected');
    for (const clip of clips) {
      const pivot = clip.pivot ?? clip.end - 5;
      const existing = findJob.get(clip.id);
      if (existing && existing.status !== 'failed') continue;
      const previous = existing ? sources.findIndex(input => input.id === existing.source_id) : -1;
      const newerSources = previous < 0 ? sources : sources.slice(0, previous);
      const source = newerSources.find(input => input.targetClipId === undefined && input.streamId === clip.streamId &&
        pivot - input.offset >= 5 && pivot - input.offset <= input.duration - 2);
      if (source) insertJob.run(clip.id, source.id, 'queued', '{}');
    }
    return clips;
  }

  async function tick() {
    const clips = enqueue();
    // Fresh peaks first (they have 30 minutes to reach YouTube), then the newest; redone clips wait behind them.
    const fresh = item => Date.now() - Date.parse(item.detectedAt) < 30 * 60000;
    const clip = clips.filter(item => findJob.get(item.id)?.status === 'queued')
      .sort((a, b) => (fresh(b) - fresh(a)) || ((b.score ?? 0) - (a.score ?? 0))
        || ((Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0)))[0];
    if (!clip) return;
    const queued = findJob.get(clip.id);
    const { previous } = JSON.parse(queued.payload);
    if (!claimJob.run(JSON.stringify({ stage: 'preparação', previous }), clip.id).changes) return;
    const row = getSource.get(queued.source_id);
    const source = JSON.parse(row.payload);
    const folder = sourceFolder(row.id);
    source.video = path.join(folder, 'gravacao');
    source.captions = source.captions ? path.join(folder, 'origem.srt') : null;
    try {
      // Once the short version exists, the job carries it so it can be published while the long one renders.
      let early;
      // The last hooks of the same channel, so the same title does not come out again and again.
      const suffix = clip.channel ? ` | ${clip.channel}` : undefined;
      const recentHooks = suffix ? jobs().filter(item => item.status === 'ready' && item.clipId !== clip.id &&
        item.publication?.youtube?.title?.endsWith(suffix) && item.publication.hook?.text)
        .slice(0, 10).map(item => item.publication.hook.text) : [];
      const hint = webcamHint(channelKey(clip));
      const publication = await render({ source, clip: { ...clip, recentHooks, edits: editsOf(clip.id), webcamHint: hint?.box, webcamSamples: hint?.samples }, folder: outputFolder(clip.id), signal: controller.signal,
        progress: stage => updateJob.run('working', JSON.stringify({ stage, previous, ...early }), clip.id),
        onShortReady: ready => {
          early = { early: ready, shortReadyAt: ready.shortReadyAt };
          updateJob.run('working', JSON.stringify({ stage: 'versão longa', previous, ...early }), clip.id);
          onShortReady(clip);
        } });
      updateJob.run('ready', JSON.stringify({ publication, preparedAt: new Date().toISOString(), shortReadyAt: publication.shortReadyAt }), clip.id);
      learnDelay(clip, publication);
      learnWebcam(clip, publication);
    } catch (error) {
      if (controller.signal.aborted) updateJob.run('queued', JSON.stringify(previous ? { previous } : {}), clip.id);
      else updateJob.run('failed', JSON.stringify({ error: error.message, previous }), clip.id);
    }
  }

  function trigger() {
    if (!work && !controller.signal.aborted) {
      work = tick().catch(error => console.error(`Fila de mídia: ${error.message}`)).finally(() => { work = undefined; });
    }
    return Promise.allSettled([work, ...activeCaptures.values()]);
  }

  function start() {
    database.exec("UPDATE preparations SET status = 'queued' WHERE status = 'working'");
    // Webcams detected before this memory existed seed it, so a channel does not start from zero.
    const byId = new Map(getClips().map(clip => [clip.id, clip]));
    for (const row of listJobs.all().filter(item => item.status === 'ready')) {
      const clip = byId.get(row.clip_id);
      const publication = JSON.parse(row.payload).publication;
      // Sources are 16:9, so the pixel aspect of a stored box is w * 16 / (h * 9); portrait boxes are not learned.
      if (clip && publication?.webcam?.mode === 'auto' && landscapeBox(publication.webcam, 16, 9)) {
        const { x, y, w, h } = publication.webcam;
        database.prepare('INSERT OR IGNORE INTO channel_webcams(channel, clip_id, payload, measured_at) VALUES (?, ?, ?, ?)')
          .run(channelKey(clip), clip.id, JSON.stringify({ x, y, w, h }), (JSON.parse(row.payload).preparedAt ?? new Date().toISOString()));
      }
    }
    // Clips queued again without their previous version (older Cut Clip) get it back from publicacao.json.
    const restore = database.prepare('UPDATE preparations SET payload = ? WHERE clip_id = ?');
    for (const row of listJobs.all().filter(item => item.status === 'queued')) {
      const payload = JSON.parse(row.payload);
      const file = path.join(outputFolder(row.clip_id), 'publicacao.json');
      if (payload.previous) {
        restore.run(JSON.stringify({ previous: payload.previous }), row.clip_id);
        continue;
      }
      if (!existsSync(file) || !existsSync(path.join(outputFolder(row.clip_id), 'clipe.mp4'))) continue;
      try {
        const publication = JSON.parse(readFileSync(file, 'utf8'));
        restore.run(JSON.stringify({ previous: { publication, preparedAt: statSync(file).mtime.toISOString() } }), row.clip_id);
      } catch { /* A damaged file only means this clip shows no preview until it is ready again. */ }
    }
    database.prepare("UPDATE preparations SET status = 'failed', payload = ? WHERE status = 'capturing'")
      .run(JSON.stringify({ error: 'O Cut Clip foi fechado antes de terminar a captura deste pico.' }));
    timer = setInterval(trigger, 2500);
    trigger();
  }

  // Failed jobs are retried; ready ones are prepared again (for example, to get the short version),
  // but only while the original recording is still on disk.
  function retry(id, { discard = false } = {}) {
    const job = findJob.get(id);
    if (!['failed', 'ready'].includes(job?.status) || !job.source_id) return false;
    if (!existsSync(path.join(sourceFolder(job.source_id), 'gravacao'))) return false;
    // The current version stays watchable while the new one is prepared, unless the user's edit made it obsolete.
    const payload = JSON.parse(job.payload);
    const previous = discard ? undefined
      : payload.publication ? { publication: payload.publication, preparedAt: payload.preparedAt } : payload.previous;
    if (discard) {
      for (const file of ['clipe.mp4', 'curto.mp4', 'estilo.ass', 'estilo-curto.ass']) {
        void rm(path.join(outputFolder(id), file), { force: true }).catch(console.error);
      }
    }
    updateJob.run('queued', JSON.stringify(previous ? { previous } : {}), id);
    trigger();
    return true;
  }

  // Saves the title, description and on-screen text the user wrote. Title and description apply at once;
  // a new on-screen text needs the video rendered again, which keeps the current version watchable meanwhile.
  function edit(id, input = {}) {
    const job = findJob.get(id);
    if (!job) throw new Error('Este corte ainda não foi preparado.');
    const text = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : undefined;
    const edits = { title: text(input.title, 100), description: typeof input.description === 'string' ? input.description.trim().slice(0, 4000) : undefined,
      hook: text(input.hook, 90) };
    saveEdits.run(id, JSON.stringify(edits));
    const payload = JSON.parse(job.payload);
    const current = payload.publication;
    const rerender = Boolean(edits.hook) && edits.hook !== current?.screen?.text;
    if (job.status === 'ready' && current) {
      // Without a new hook the title follows the user's title only; the video stays as it is.
      applyEdits(current, { title: edits.title, description: edits.description }, current.youtube?.title?.split(' | ').at(-1));
      if (edits.hook && !rerender) applyEdits(current, edits, current.youtube?.title?.split(' | ').at(-1));
      updateJob.run('ready', JSON.stringify(payload), id);
      const file = path.join(outputFolder(id), 'publicacao.json');
      if (existsSync(file)) writeFileSync(file, JSON.stringify(current, null, 2), 'utf8');
    }
    if (!rerender) return { rerender: false };
    if (!retry(id, { discard: true })) {
      if (['queued', 'working'].includes(job.status)) return { rerender: true };
      throw new Error('O texto do vídeo não pode ser trocado: a gravação original já foi apagada. O título e a descrição foram salvos.');
    }
    return { rerender: true };
  }

  async function serve(request, response, id, filename, download) {
    const current = findJob.get(id);
    // A clip being prepared again still serves its previous version.
    if (!Object.hasOwn(FILES, filename) || !current || (current.status !== 'ready' && !JSON.parse(current.payload).previous)) return false;
    if (filename === 'capa.jpg' && !(await ensureCover(outputFolder(id)))) return false;
    if (!existsSync(path.join(outputFolder(id), filename))) return false;
    const target = path.join(outputFolder(id), filename);
    const { size } = await stat(target);
    // The panel redraws often; the cover URL carries the preparation time, so it can be cached without going stale.
    const headers = { 'Content-Type': FILES[filename], 'Accept-Ranges': 'bytes', 'Cache-Control': filename === 'capa.jpg' ? 'private, max-age=86400' : 'no-store' };
    if (download) headers['Content-Disposition'] = `attachment; filename="${filename}"`;
    let start = 0;
    let end = size - 1;
    if (request.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (match && !match[1] && match[2]) start = Math.max(0, size - Number(match[2]));
      if (match && match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      }
      if (!match || (!match[1] && !match[2]) || start > end) {
        response.writeHead(416, { 'Content-Range': `bytes */${size}` });
        response.end();
        return true;
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = end - start + 1;
    response.writeHead(request.headers.range ? 206 : 200, headers);
    await pipeline(createReadStream(target, { start, end }), response);
    return true;
  }

  function stop() {
    clearInterval(timer);
    controller.abort();
    return work;
  }

  // A clip can be prepared again only while its recording is on disk.
  function recoverable(id) {
    const row = findJob.get(id);
    return Boolean(row?.source_id && existsSync(path.join(sourceFolder(row.source_id), 'gravacao')));
  }

  // Removes the preparation of a clip and its own files. Imported recordings shared by other clips are kept.
  async function removeClip(id) {
    const row = findJob.get(id);
    database.prepare('DELETE FROM preparations WHERE clip_id = ?').run(id);
    database.prepare('DELETE FROM clip_edits WHERE clip_id = ?').run(id);
    if (row?.source_id) {
      const source = getSource.get(row.source_id);
      if (source && JSON.parse(source.payload).targetClipId === id) {
        database.prepare('DELETE FROM media_sources WHERE id = ?').run(row.source_id);
        await rm(sourceFolder(row.source_id), { recursive: true, force: true });
      }
    }
    await rm(outputFolder(id), { recursive: true, force: true });
  }

  // After YouTube confirms the upload, the clip's videos and recording leave the disk; only publicacao.json
  // stays so the publishing board keeps the title and links.
  async function purgeMedia(id) {
    const row = findJob.get(id);
    if (!row) return false;
    const payload = JSON.parse(row.payload);
    if (payload.mediaRemoved) return false;
    if (row.source_id) {
      const source = getSource.get(row.source_id);
      if (source && JSON.parse(source.payload).targetClipId === id) await rm(sourceFolder(row.source_id), { recursive: true, force: true });
    }
    const folder = outputFolder(id);
    if (existsSync(folder)) {
      for (const name of await readdir(folder)) {
        if (name !== 'publicacao.json') await rm(path.join(folder, name), { recursive: true, force: true });
      }
    }
    updateJob.run(row.status, JSON.stringify({ ...payload, previous: undefined, mediaRemoved: new Date().toISOString() }), id);
    return true;
  }

  const job = id => {
    const row = findJob.get(id);
    return row && { clipId: id, status: row.status, ...JSON.parse(row.payload) };
  };

  // Whole recordings imported as a VOD: the file is written straight into the source folder, and the moments
  // the VOD importer chose become clips of that source. enqueue() then queues them like any imported recording.
  const vodFile = id => path.join(sourceFolder(id), 'gravacao');
  function addVodSource(id, source) {
    insertSource.run(id, source.streamId, JSON.stringify({ ...source, captions: false }));
  }
  function addVodClips(clips) {
    const insert = database.prepare('INSERT OR REPLACE INTO manual_clip_marks(id, payload) VALUES (?, ?)');
    database.exec('BEGIN');
    try {
      for (const clip of clips) insert.run(clip.id, JSON.stringify(clip));
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
    trigger();
  }
  // The VOD file leaves the disk only when none of its clips is waiting for or in preparation.
  async function removeVodSource(id) {
    const row = getSource.get(id);
    if (!row) return false;
    const busy = listJobs.all().some(item => ['queued', 'working'].includes(item.status) &&
      database.prepare('SELECT source_id FROM preparations WHERE clip_id = ?').get(item.clip_id)?.source_id === id);
    if (busy) throw new Error('Há cortes desta live em preparação. Aguarde terminarem para apagar a gravação.');
    database.prepare('DELETE FROM media_sources WHERE id = ?').run(id);
    await rm(sourceFolder(id), { recursive: true, force: true });
    return true;
  }
  return { markers, snapshot, createSource, storeInput, capturePeak, serve, retry, edit, editsOf, start, stop, trigger, calibration, job, recoverable, removeClip, purgeMedia,
    vodFile, addVodSource, addVodClips, removeVodSource,
    shortFile: id => path.join(outputFolder(id), 'curto.mp4'), longFile: id => path.join(outputFolder(id), 'clipe.mp4') };
}

module.exports = { createPreparation };
