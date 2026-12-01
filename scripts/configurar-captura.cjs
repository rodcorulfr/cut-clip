'use strict';

const path = require('node:path');
const { homedir } = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { existsSync, createReadStream, createWriteStream } = require('node:fs');
const { cp, copyFile, mkdir, mkdtemp, readdir, rename, rm } = require('node:fs/promises');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const exec = promisify(execFile);
const { RUNTIME: runtime } = require('../src/paths.cjs');
const downloads = path.join(homedir(), 'Downloads');
const MODEL_HASH = '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe';
// SHA256 published on https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.bin
const SMALL_MODEL_HASH = '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b';
const STREAMLINK_RELEASE = '8.6.3-1';
const STREAMLINK_ZIP = `streamlink-${STREAMLINK_RELEASE}-py315-x86_64.zip`;
const STREAMLINK_HASH = '3b1f1470d4b135080a8107ca2917379ca3ff5acadbcdc215568b79eea1450497';

async function verified(file, expected) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== expected.toLowerCase()) throw new Error(`SHA-256 incorreto para ${path.basename(file)}.`);
}

async function request(url, timeout = 30000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) }).catch(error => {
    throw new Error(`Sem acesso a ${new URL(url).hostname}: ${error.cause?.message ?? error.message}`);
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} de ${new URL(url).hostname}.`);
  return response;
}

async function download(url, file, hash) {
  const response = await request(url, 600000);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
  if (hash) await verified(file, hash);
  return file;
}

async function archiveFor(folder, repository, pattern) {
  const response = await request(`https://api.github.com/repos/${repository}/releases/latest`);
  const release = await response.json();
  const asset = release.assets?.find(item => pattern.test(item.name));
  if (!asset) throw new Error(`Pacote Windows x64 indisponível em ${repository}.`);
  const hash = asset.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1];
  return download(asset.browser_download_url, path.join(folder, path.basename(asset.name)), hash);
}

async function verifiedDownload(folder, name, url, hash) {
  const local = path.join(downloads, name);
  const staged = path.join(folder, name);
  if (existsSync(local)) {
    await copyFile(local, staged);
    await verified(staged, hash);
    return staged;
  }
  return download(url, staged, hash);
}

async function findFile(folder, filename) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const match = entries.find(entry => entry.isFile() && entry.name.toLowerCase() === filename);
  return match && path.join(match.parentPath, match.name);
}

async function unpack(folder, name, archive) {
  const expanded = path.join(folder, name);
  await mkdir(expanded);
  await exec('tar.exe', ['-xf', archive, '-C', expanded], { windowsHide: true });
  return expanded;
}

async function setup() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('O configurador requer Windows x64.');
  await mkdir(runtime, { recursive: true });
  const folder = await mkdtemp(path.join(runtime, 'instalacao-'));
  try {
    const streamlink = path.join(runtime, 'streamlink');
    if (![path.join(streamlink, 'bin', 'streamlink.exe'), path.join(streamlink, 'streamlink.exe'),
      path.join(runtime, 'streamlink.exe')].some(existsSync)) {
      console.log('Instalando Streamlink para a captura da Twitch...');
      const archive = await verifiedDownload(folder, STREAMLINK_ZIP,
        `https://github.com/streamlink/windows-builds/releases/download/${STREAMLINK_RELEASE}/${STREAMLINK_ZIP}`, STREAMLINK_HASH);
      const expanded = await unpack(folder, 'streamlink', archive);
      const exe = await findFile(expanded, 'streamlink.exe');
      if (!exe) throw new Error('O pacote Streamlink não contém streamlink.exe.');
      const bin = path.dirname(exe);
      const root = path.basename(bin).toLowerCase() === 'bin' ? path.dirname(bin) : bin;
      await cp(root, streamlink, { recursive: true });
    }

    const whisper = path.join(runtime, 'whisper-cli.exe');
    if (!existsSync(whisper)) {
      console.log('Instalando Whisper.cpp para as legendas...');
      const archive = await archiveFor(folder, 'ggml-org/whisper.cpp', /^whisper-bin-(?:win-)?x64\.zip$/i);
      const expanded = await unpack(folder, 'whisper', archive);
      const exe = await findFile(expanded, 'whisper-cli.exe');
      if (!exe) throw new Error('O pacote Whisper não contém whisper-cli.exe.');
      const bin = path.dirname(exe);
      for (const file of await readdir(bin)) {
        if (file.toLowerCase().endsWith('.dll')) await copyFile(path.join(bin, file), path.join(runtime, file));
      }
      await copyFile(exe, whisper);
    }

    const model = path.join(runtime, 'ggml-base.bin');
    console.log('Verificando o modelo multilíngue do Whisper...');
    if (!existsSync(model)) {
      const downloaded = await verifiedDownload(folder, 'ggml-base.bin',
        'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin', MODEL_HASH);
      await rename(downloaded, model);
    } else {
      await verified(model, MODEL_HASH);
    }

    // Optional, larger and more accurate model for Portuguese (488 MB). Used automatically when present.
    if (process.argv.includes('--modelo-small')) {
      const small = path.join(runtime, 'ggml-small.bin');
      console.log('Verificando o modelo small do Whisper (488 MB)...');
      if (!existsSync(small)) {
        const downloaded = await verifiedDownload(folder, 'ggml-small.bin',
          'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin', SMALL_MODEL_HASH);
        await rename(downloaded, small);
      } else {
        await verified(small, SMALL_MODEL_HASH);
      }
    }

    for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
      const target = path.join(runtime, name);
      if (existsSync(target)) continue;
      const bundled = existsSync(streamlink) && await findFile(streamlink, name);
      if (bundled) {
        await copyFile(bundled, target);
      } else {
        await exec(name, ['-version'], { windowsHide: true }).catch(() => {
          throw new Error(`Coloque ${name} do pacote FFmpeg release essentials na pasta .runtime.`);
        });
      }
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

setup().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
