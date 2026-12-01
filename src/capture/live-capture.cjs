'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } = require('node:fs/promises');
const { setTimeout: wait } = require('node:timers/promises');
const { command, executable } = require('../media/prepare-media.cjs');
const { RUNTIME } = require('../paths.cjs');

const CHANNEL = 'https://www.twitch.tv/alanzoka';
const SEGMENT_NAME = /^live-\d{8}\.ts$/;
const KEEP_SECONDS = 180;
const BEFORE = 48;
const AFTER = 56;
const RETRY_DELAY = 8000;
const DEFAULT_DELAY = 12;

function parseSegments(csv) {
  return csv.split(/\r?\n/).flatMap(line => {
    const [name, start, end] = line.split(',');
    return SEGMENT_NAME.test(name) && Number.isFinite(Number(start)) && Number(end) > Number(start)
      ? [{ name, start: Number(start), end: Number(end) }]
      : [];
  });
}

function streamlinkPath() {
  const filename = process.platform === 'win32' ? 'streamlink.exe' : 'streamlink';
  const portable = path.join(RUNTIME, 'streamlink', 'bin', filename);
  const portableRoot = path.join(RUNTIME, 'streamlink', filename);
  return process.env.CUT_CLIP_STREAMLINK || [portable, portableRoot].find(existsSync) || executable('streamlink');
}

// A restart kills the process before `finally` removes its buffer folder, so old stream-* folders pile up until the
// disk is full. Once per process, before the first recording, folders last written before this process started are
// removed (every capture instance shares the root; active folders are written every few seconds).
const STARTED = Date.now();
const sweeps = new Map();
function sweepStale(root, report) {
  if (!sweeps.has(root)) sweeps.set(root, (async () => {
    for (const name of await readdir(root).catch(() => [])) {
      if (!name.startsWith('stream-')) continue;
      const folder = path.join(root, name);
      const info = await stat(folder).catch(() => null);
      if (info?.isDirectory() && info.mtimeMs < STARTED) await rm(folder, { recursive: true, force: true }).catch(error => report(error.message));
    }
  })());
  return sweeps.get(root);
}

function createLiveCapture({ dataDirectory, report = console.error, spawnProcess = spawn }) {
  const root = path.join(dataDirectory, 'buffer-live');
  let current;
  let status = { state: 'idle' };
  let worker;
  const pending = new Set();

  async function readSegments(run) {
    const csv = await readFile(path.join(run.folder, 'segments.csv'), 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    const segments = parseSegments(csv);
    const latest = segments.at(-1);
    if (latest) {
      const file = await stat(path.join(run.folder, latest.name));
      // Map the media timeline to arrival time. Keep room around the spike for delivery latency.
      run.anchor = file.mtimeMs / 1000 - latest.end;
    }
    return segments;
  }

  async function prune(run, segments) {
    const oldest = segments.find(segment => segment.end >= segments.at(-1).end - KEEP_SECONDS);
    if (!oldest || run.readers) return;
    for (const name of await readdir(run.folder)) {
      if (run.readers) break;
      if (SEGMENT_NAME.test(name) && name < oldest.name) await rm(path.join(run.folder, name), { force: true });
    }
  }

  async function record(session) {
    const signal = session.controller.signal;
    await mkdir(root, { recursive: true });
    await sweepStale(root, report);
    while (!signal.aborted) {
      const folder = await mkdtemp(path.join(root, 'stream-'));
      const run = { folder, readers: 0 };
      session.run = run;
      const ffmpeg = process.env.CUT_CLIP_FFMPEG || executable('ffmpeg');
      const source = spawnProcess(streamlinkPath(), [
        '--no-config', '--loglevel', 'warning', '--ffmpeg-ffmpeg', ffmpeg, '--stdout', session.url, '720p60,720p,best',
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const segmenter = spawnProcess(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0?',
        '-c', 'copy', '-f', 'segment', '-segment_time', '4', '-reset_timestamps', '1',
        '-segment_list', 'segments.csv', '-segment_list_size', '100', '-segment_list_flags', '+live',
        'live-%08d.ts',
      ], { cwd: folder, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      const dropped = new AbortController();
      let reason = 'Sem vídeo da live. Reconectando à captura.';
      const closeOf = (child, label) => new Promise(resolve => {
        child.once('error', error => {
          reason = error.code === 'ENOENT'
            ? `Instale ${label} para ativar a captura automática.`
            : `Falha ao iniciar ${label}. A captura será retomada automaticamente.`;
          dropped.abort();
        });
        child.once('close', () => { dropped.abort(); resolve(); });
      });
      const children = Promise.all([closeOf(source, 'o Streamlink'), closeOf(segmenter, 'o FFmpeg')]);
      segmenter.stdin.on('error', () => dropped.abort());
      source.stdout.pipe(segmenter.stdin);
      const active = AbortSignal.any([signal, dropped.signal]);
      let lastSegment = '';
      let lastData = Date.now();
      try {
        while (!active.aborted) {
          await wait(2000, undefined, { signal: active });
          const segments = await readSegments(run);
          const latest = segments.at(-1);
          if (latest && latest.name !== lastSegment) {
            lastSegment = latest.name;
            lastData = Date.now();
            if (current === session) status = { state: 'recording' };
          }
          if (Date.now() - lastData > 45000) break;
          await prune(run, segments);
        }
      } catch (error) {
        if (!active.aborted) report(error.message);
      } finally {
        run.ended = true;
        source.kill();
        segmenter.kill();
        await children;
        if (current === session) status = { state: 'retrying', message: reason };
        if (run.drain) await run.drain;
        await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(error => report(error.message));
      }
      if (!signal.aborted) await wait(RETRY_DELAY, undefined, { signal });
    }
  }

  function setStream(stream) {
    if (stream?.id === current?.id) return;
    current?.controller.abort();
    current = undefined;
    status = { state: 'idle' };
    if (!stream) return;
    const session = { id: stream.id, url: stream.url ?? CHANNEL, controller: new AbortController() };
    current = session;
    status = { state: 'starting' };
    worker = Promise.resolve(worker).then(() => {
      if (!session.controller.signal.aborted) return record(session);
    }).catch(error => {
      if (!session.controller.signal.aborted) {
        status = { state: 'error', message: 'Não foi possível gravar o buffer local da Twitch.' };
        report(error.message);
      }
    });
  }

  // chatDelay: seconds between the moment on screen and the chat window that flagged it, calibrated per channel.
  async function capture(session, clip, folder, chatDelay = DEFAULT_DELAY) {
    const detected = Date.parse(clip.detectedAt) / 1000;
    const center = detected - chatDelay;
    const signal = session.controller.signal;
    // A chat response arrives after the event. The post-roll also absorbs video delivery delay.
    const deadline = detected + 115;
    await mkdir(folder, { recursive: true });
    while (!signal.aborted && Date.now() / 1000 < deadline) {
      const run = session.run;
      if (run && !run.ended && run.anchor !== undefined) {
        const segments = await readSegments(run);
        const centerInMedia = center - run.anchor;
        const selected = segments.filter(segment => segment.end > centerInMedia - BEFORE &&
          segment.start < centerInMedia + AFTER);
        const first = selected[0];
        const last = selected.at(-1);
        const continuous = selected.every((segment, index) =>
          index === 0 || Math.abs(segment.start - selected[index - 1].end) < 0.5);
        if (first && last.end >= centerInMedia + AFTER && centerInMedia - first.start >= 15 && continuous) {
          run.readers++;
          run.drain ??= new Promise(resolve => { run.release = resolve; });
          try {
            const manifest = path.join(folder, 'segments.ffconcat');
            const video = path.join(folder, 'gravacao');
            const files = selected.map(segment => {
              const file = path.join(run.folder, segment.name).replaceAll('\\', '/').replaceAll("'", "'\\''");
              return `file '${file}'`;
            });
            await writeFile(manifest, files.join('\n') + '\n');
            await command('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', manifest,
              '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-f', 'matroska', video], { signal });
            return { video, pivot: centerInMedia - first.start, detected: centerInMedia - first.start + chatDelay };
          } finally {
            if (--run.readers === 0) {
              run.release();
              run.drain = undefined;
            }
          }
        }
      }
      await wait(2000, undefined, { signal });
    }
    throw new Error(status.message ?? 'O buffer da live não teve vídeo contínuo suficiente para esse pico.');
  }

  function request(clip, folder, { delay: chatDelay } = {}) {
    if (current?.id !== clip.streamId) return Promise.reject(new Error('A live desse pico está desconectada.'));
    const task = capture(current, clip, folder, Number.isFinite(chatDelay) ? chatDelay : DEFAULT_DELAY).catch(error => {
      if (error.name === 'AbortError') throw new Error('A captura foi interrompida ao desconectar a live.');
      throw error;
    });
    pending.add(task);
    task.then(() => pending.delete(task), () => pending.delete(task));
    return task;
  }

  return {
    setStream, request, snapshot: () => status,
    stop: () => { setStream(null); return Promise.allSettled([worker, ...pending]); },
  };
}

module.exports = { createLiveCapture };
