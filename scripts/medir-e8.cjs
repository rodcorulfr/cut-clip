'use strict';

// E8: transcribes a whole imported live (resumable, in dados/vod/<id>/transcricao-completa/) and measures how many
// reference moments fall within 60 s of a candidate: volume only, terms only and the union, with N=75 and N=150.
// Does not touch candidatos.json or the notes. Usage: node scripts/medir-e8.cjs <id> <ref1,ref2,...>
const path = require('node:path');
const { existsSync } = require('node:fs');
const { readFile, writeFile } = require('node:fs/promises');
const { audioLevels } = require('../src/media/audio-peak.cjs');
const { probe, command } = require('../src/media/prepare-media.cjs');
const { transcribeWindow } = require('../src/vod/vod-import.cjs');
const { findCandidates } = require('../src/vod/vod-scan.cjs');
const { transcribeWhole, findTermCandidates, unionCandidates } = require('../src/vod/vod-transcript.cjs');

async function main() {
  const [id, list] = process.argv.slice(2);
  const refs = list.split(',').map(Number);
  const folder = path.join(__dirname, '..', 'dados', 'vod', id);
  const video = path.join(folder, 'audio.mp4');
  const { duration } = await probe(video);
  const started = Date.now();
  const cues = await transcribeWhole({ video, duration, folder, transcribe: transcribeWindow, run: command,
    onProgress: ({ done, total }) => console.log(`${new Date().toISOString()} bloco ${done}/${total} (${Math.round((Date.now() - started) / 1000)} s)`) });
  const levelsFile = path.join(folder, 'e8-volume.json');
  let levels;
  if (existsSync(levelsFile)) levels = JSON.parse(await readFile(levelsFile, 'utf8'));
  else {
    levels = await audioLevels({ video, from: 0, to: duration, run: command });
    await writeFile(levelsFile, JSON.stringify(levels), 'utf8');
  }
  const hit = candidates => refs.filter(ref => candidates.some(candidate => Math.abs(candidate.centro - ref) <= 60));
  const result = { id, duration, refs, n: {} };
  for (const limit of [75, 150]) {
    const volume = findCandidates(levels, { duration, limit });
    const terms = findTermCandidates(cues, { duration, limit });
    const union = unionCandidates(volume, terms, { limit });
    const unionAll = unionCandidates(volume, terms, { limit: Infinity });
    result.n[limit] = {
      volume: { total: volume.length, acertos: hit(volume) },
      termos: { total: terms.length, acertos: hit(terms) },
      uniao: { total: union.length, acertos: hit(union) },
      uniaoSemCorte: { total: unionAll.length, acertos: hit(unionAll) },
    };
  }
  await writeFile(path.join(folder, 'e8-medicao.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log(JSON.stringify(result, null, 2));
}

main().catch(error => { console.error(error); process.exit(1); });
