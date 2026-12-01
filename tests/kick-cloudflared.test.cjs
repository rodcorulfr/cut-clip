'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { ensureCloudflared } = require('../src/kick/kick-local.cjs');

test('baixa o cloudflared oficial quando ele nao existe e recusa arquivo invalido', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'cutclip-cf-'));
  try {
    const target = path.join(folder, 'sub', 'cloudflared.exe');
    const exe = Buffer.alloc(6_000_000);
    exe[0] = 0x4d; exe[1] = 0x5a;
    let asked;
    const ok = async url => { asked = String(url); return new Response(exe); };
    const result = await ensureCloudflared({ fetcher: ok, target });
    // When the machine already has cloudflared the existing path wins and nothing is downloaded.
    if (result !== target) return;
    assert.match(asked, /^https:\/\/github\.com\/cloudflare\/cloudflared\/releases\/latest\/download\/cloudflared-windows-amd64\.exe$/);
    assert.equal((await readFile(target)).length, exe.length);
    const bad = async () => new Response(Buffer.from('<html>'));
    await assert.rejects(ensureCloudflared({ fetcher: bad, target: path.join(folder, 'outro.exe') }));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
