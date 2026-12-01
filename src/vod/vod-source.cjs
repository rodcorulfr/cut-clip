'use strict';

// Recorded lives by link (YouTube, Twitch, Kick) through yt-dlp: metadata, the audio for the analysis and only
// the chosen stretches in video. Options checked against the yt-dlp 2026.10.26 README.
const path = require('node:path');
const { readdir, rename, rm } = require('node:fs/promises');
const { RUNTIME } = require('../paths.cjs');
const { command } = require('../media/prepare-media.cjs');

const HOSTS = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com)$/i;
const HOUR = 60 * 60000;

function validLink(value) {
  let url;
  try { url = new URL(String(value ?? '').trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !HOSTS.test(url.hostname)) return null;
  return url.toString();
}

const clock = seconds => {
  const total = Math.max(0, Math.round(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map(value => String(value).padStart(2, '0')).join(':');
};

async function videoInfo(url, { run = command, signal } = {}) {
  const { stdout } = await run('yt-dlp', ['-J', '--no-playlist', url], { signal, maxBuffer: 64 * 1024 * 1024, timeout: 5 * 60000 });
  const data = JSON.parse(stdout);
  if (data.is_live) throw new Error('Esta live ainda está no ar. Importe quando ela terminar.');
  const duration = Number(data.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Não foi possível saber a duração desta live.');
  return { title: String(data.title ?? '').slice(0, 150), channel: String(data.channel ?? data.uploader ?? '').slice(0, 60),
    duration, url: data.webpage_url ?? url, platform: String(data.extractor_key ?? '') };
}

// The smallest download that carries the whole voice: an audio-only format, or the worst full format when the
// site offers none.
async function downloadAudio(url, folder, { run = command, signal } = {}) {
  await run('yt-dlp', ['-f', 'ba/w', '--no-playlist', '--no-part', '--newline', '-o', path.join(folder, 'audio.%(ext)s'), url],
    { signal, maxBuffer: 64 * 1024 * 1024, timeout: 3 * HOUR });
  const file = (await readdir(folder)).find(name => /^audio\.\w+$/.test(name));
  if (!file) throw new Error('O yt-dlp não entregou o áudio desta live.');
  return path.join(folder, file);
}

// One stretch in video, cut on exact keyframes so its start matches the requested time.
async function downloadSection(url, from, to, target, { run = command, signal } = {}) {
  const folder = path.dirname(target);
  await run('yt-dlp', ['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--download-sections', `*${clock(from)}-${clock(to)}`,
    '--force-keyframes-at-cuts', '--ffmpeg-location', RUNTIME, '--merge-output-format', 'mp4', '--no-playlist', '--no-part',
    '-o', path.join(folder, 'trecho.%(ext)s'), url], { signal, maxBuffer: 64 * 1024 * 1024, timeout: HOUR });
  const file = (await readdir(folder)).find(name => /^trecho\.\w+$/.test(name));
  if (!file) throw new Error('O yt-dlp não entregou o trecho da live.');
  await rm(target, { force: true });
  await rename(path.join(folder, file), target);
  return target;
}

module.exports = { validLink, videoInfo, downloadAudio, downloadSection, clock };
