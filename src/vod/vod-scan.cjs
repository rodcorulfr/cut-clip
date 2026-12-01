'use strict';

// Finds candidate moments in a whole recording from its loudness alone (cheap: audio only, no transcription).
// Reference: .claude/skills/selecao-de-momentos/SKILL.md, sections 1 and 2.
const BLOCK = 30;        // seconds per block of the local baseline
const AROUND = 4;        // blocks on each side that form the local baseline (about 2 minutes)
const MIN_GAIN = 6;      // dB over the local baseline, the same rule as the live audio peak
const MERGE = 45;        // peaks closer than this become one candidate (the loudest wins)
const SUSTAIN_DB = 3;    // dB over the baseline that counts as "still loud"
const SUSTAIN_SPAN = 10; // seconds on each side where loudness is measured as sustained
const EDGE = 20;         // seconds at the very start and end of the recording that are ignored
const RISE = 4;          // dB over the 8 to 30 s before: a burst (scream, laugh), not a long loud stretch (music)
const RISE_FROM = 30;
const RISE_TO = 8;

const median = values => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// 1.5 s moving average, so a single click or pop does not count as a scream.
function smooth(levels) {
  return levels.map((_, index) => {
    const span = levels.slice(Math.max(0, index - 1), index + 2);
    return span.reduce((sum, item) => sum + item.db, 0) / span.length;
  });
}

// Baseline per point: the median of the block medians around it, so a loud section of the live (a game with
// music, a party) does not hide the peaks of a quiet one and the other way around.
function localBaseline(levels, values) {
  if (!levels.length) return [];
  const first = levels[0].time;
  const blocks = [];
  levels.forEach((item, index) => {
    const block = Math.floor((item.time - first) / BLOCK);
    (blocks[block] ||= []).push(values[index]);
  });
  const blockMedian = blocks.map(items => (items?.length ? median(items) : NaN));
  const around = blockMedian.map((_, index) => median(blockMedian.slice(Math.max(0, index - AROUND), index + AROUND + 1).filter(Number.isFinite)));
  return levels.map(item => around[Math.floor((item.time - first) / BLOCK)]);
}

function findCandidates(levels, { duration, limit = 24, minGain = MIN_GAIN } = {}) {
  if (levels.length < 40) return [];
  const end = Number.isFinite(duration) ? duration : levels.at(-1).time;
  const values = smooth(levels);
  const baseline = localBaseline(levels, values);
  const step = levels.length > 1 ? (levels.at(-1).time - levels[0].time) / (levels.length - 1) : 0.5;
  const span = Math.max(1, Math.round(SUSTAIN_SPAN / step));
  const peaks = [];
  for (let index = 1; index < levels.length - 1; index++) {
    const time = levels[index].time;
    if (time < EDGE || time > end - EDGE) continue;
    const gain = values[index] - baseline[index];
    if (gain < minGain || values[index] < values[index - 1] || values[index] < values[index + 1]) continue;
    const previous = values.slice(Math.max(0, index - Math.round(RISE_FROM / step)), Math.max(0, index - Math.round(RISE_TO / step)));
    if (previous.length && values[index] - median(previous) < RISE) continue;
    const near = values.slice(Math.max(0, index - span), index + span + 1);
    const loud = near.filter((value, offset) => value - baseline[Math.max(0, index - span) + offset] >= SUSTAIN_DB).length;
    const sustain = Math.round(loud * step * 10) / 10;
    peaks.push({ time, gain: Math.round(gain * 10) / 10, sustain, strength: Math.round((gain + 0.3 * sustain) * 10) / 10 });
  }
  // Strongest first; a peak near a stronger one is the same moment.
  peaks.sort((a, b) => b.strength - a.strength);
  const kept = [];
  for (const peak of peaks) {
    if (kept.some(other => Math.abs(other.time - peak.time) < MERGE)) continue;
    kept.push(peak);
  }
  return kept.slice(0, limit).map((peak, index) => ({ id: index + 1, centro: peak.time,
    sinais: { volumeDb: peak.gain, sustentado: peak.sustain, forca: peak.strength } }));
}

module.exports = { findCandidates, localBaseline, smooth, median, MERGE, MIN_GAIN };
