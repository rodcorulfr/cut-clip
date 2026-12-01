'use strict';

// Finds the loudest moment (a scream, laughter, an explosion) shortly before the chat reacted.
// The chat reacts 2 to 30 s after the event, so only that span is searched; the 15 s before it set the baseline.
const SEARCH_FROM = 30;
const SEARCH_TO = 2;
const BASELINE = 15;
const STEP = 0.5;
const MIN_GAIN = 6;
const FILTER = 'aresample=16000,asetnsamples=n=8000,astats=metadata=1:reset=1:measure_overall=RMS_level:measure_perchannel=none,' +
  'ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-';

function parseLevels(text, offset) {
  const levels = [];
  let time;
  for (const line of text.split(/\r?\n/)) {
    const frame = line.match(/pts_time:(-?[\d.]+)/);
    if (frame) time = Number(frame[1]);
    const level = line.match(/lavfi\.astats\.Overall\.RMS_level=(\S+)/);
    if (level && Number.isFinite(time)) {
      const value = Number(level[1]);
      levels.push({ time: offset + time, db: Number.isFinite(value) ? Math.max(-90, value) : -90 });
    }
  }
  return levels;
}

function findPeak(levels, detected) {
  if (levels.length < 20) return null;
  // 1.5 s moving average so a single click or pop does not win.
  const smooth = levels.map((_, index) => {
    const span = levels.slice(Math.max(0, index - 1), index + 2);
    return span.reduce((sum, item) => sum + item.db, 0) / span.length;
  });
  const sorted = [...smooth].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length / 2)];
  let best = -1;
  levels.forEach((item, index) => {
    if (item.time >= detected - SEARCH_FROM && item.time <= detected - SEARCH_TO && (best < 0 || smooth[index] > smooth[best])) best = index;
  });
  if (best < 0) return null;
  const gain = Math.round((smooth[best] - baseline) * 10) / 10;
  return { found: gain >= MIN_GAIN, at: levels[best].time, gain };
}

async function audioPeak({ video, detected, duration, signal, run }) {
  const from = Math.max(0, detected - SEARCH_FROM - BASELINE);
  const to = Math.min(duration, detected);
  if (to - from < 20) return null;
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(to - from), '-i', video,
    '-vn', '-af', FILTER, '-f', 'null', '-'], { signal, maxBuffer: 16 * 1024 * 1024 });
  return findPeak(parseLevels(stdout, from), detected);
}

// Loudness every 0.5 s over a stretch of the recording, used to find where the fun is concentrated.
async function audioLevels({ video, from, to, signal, run }) {
  if (to - from < 5) return [];
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(to - from), '-i', video,
    '-vn', '-af', FILTER, '-f', 'null', '-'], { signal, maxBuffer: 32 * 1024 * 1024 });
  return parseLevels(stdout, from);
}

module.exports = { audioPeak, audioLevels, findPeak, parseLevels, STEP };
