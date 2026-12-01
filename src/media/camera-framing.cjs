'use strict';

const path = require('node:path');
const { readFile, rm, writeFile } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const SAMPLES = 7;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const brighten = Uint8Array.from({ length: 256 }, (_, value) => Math.round(255 * (value / 255) ** .62));

function groupFaces(faces, frameCount) {
  return faces.map(anchor => {
    const matches = new Map();
    for (const face of faces) {
      const distance = Math.hypot(face.x - anchor.x, face.y - anchor.y);
      if (distance > anchor.w * 1.25 || face.w < anchor.w * .55 || face.w > anchor.w * 1.7) continue;
      if (!matches.has(face.frame) || matches.get(face.frame).distance > distance) {
        matches.set(face.frame, { ...face, distance });
      }
    }
    const group = [...matches.values()];
    return {
      x: median(group.map(face => face.x)), y: median(group.map(face => face.y)),
      w: median(group.map(face => face.w)), h: median(group.map(face => face.h)),
      support: group.length / frameCount,
    };
  }).filter(face => face.support >= .5);
}

function edgeMap(samples, width, height, vertical) {
  const lineCount = vertical ? width : height;
  const stride = (vertical ? height : width) + 1;
  const prefix = new Float32Array(lineCount * stride);
  const pixelStride = vertical ? 1 : width;
  for (let line = 2; line < lineCount - 2; line++) {
    for (let tick = 0; tick < stride - 1; tick++) {
      const index = vertical ? tick * width + line : line * width + tick;
      let sum = 0;
      for (const frame of samples) {
        const jump = Math.abs(frame[index + pixelStride] - frame[index - pixelStride]);
        const near = (Math.abs(frame[index + 2 * pixelStride] - frame[index + pixelStride]) +
          Math.abs(frame[index - pixelStride] - frame[index - 2 * pixelStride])) * .5;
        sum += clamp(jump - near - 8, 0, 72);
      }
      const at = line * stride + tick;
      prefix[at + 1] = prefix[at] + sum / samples.length;
    }
  }
  return (line, start, end) => {
    if (line < 2 || line >= lineCount - 2) return 4;
    const low = clamp(Math.round(start), 0, stride - 2);
    const high = clamp(Math.round(end), low + 1, stride - 1);
    const base = line * stride;
    return (prefix[base + high] - prefix[base + low]) / (high - low);
  };
}

function candidateLines(min, max, limit, strength) {
  const lines = [];
  for (let line = Math.max(2, Math.ceil(min)); line <= Math.min(limit - 2, max); line++) {
    lines.push({ line, score: strength(line) });
  }
  lines.sort((a, b) => b.score - a.score);
  const result = [];
  for (const { line } of lines) {
    if (result.every(other => Math.abs(line - other) > 4)) result.push(line);
    if (result.length >= 6) break;
  }
  if (min <= 2) result.push(0);
  if (max >= limit - 2) result.push(limit);
  return result;
}

function rectangleNear(face, vertical, horizontal, width, height) {
  const { x, y, w, h } = face;
  const v = line => vertical(line, y - h * .8, y + h * 1.3);
  const e = line => horizontal(line, x - w, x + w);
  const lefts = candidateLines(x - w * 4.5, x - w * .55, width, v);
  const rights = candidateLines(x + w * .55, x + w * 4.5, width, v);
  const tops = candidateLines(y - h * 2.6, y - h * .65, height, e);
  const bottoms = candidateLines(y + h * .55, y + h * 3.4, height, e);
  let best;
  for (const left of lefts) for (const right of rights) {
    const boxWidth = right - left;
    if (boxWidth < w * 1.65 || boxWidth > width * .52) continue;
    for (const top of tops) for (const bottom of bottoms) {
      const boxHeight = bottom - top;
      const aspect = boxWidth / boxHeight;
      if (aspect < .65 || aspect > 2.8 || boxHeight > height * .58 || boxHeight < h * 1.45) continue;
      const faceHeight = (y - top) / boxHeight;
      if (faceHeight > .73) continue;
      const sides = [vertical(left, top, bottom), vertical(right, top, bottom),
        horizontal(top, left, right), horizontal(bottom, left, right)];
      const edges = [...sides].sort((a, b) => b - a);
      if (edges[2] < 3.5) continue;
      const length = clamp(Math.sqrt(boxWidth * boxHeight / (w * h)) / 3.2, .55, 1.45);
      const strength = (sides.reduce((sum, edge) => sum + Math.min(edge, 28), 0) / 4) * length;
      const center = Math.abs((x - left) / boxWidth - .5);
      const score = strength + face.support * 7 - center * 7 - Math.abs(faceHeight - .36) * 5;
      if (!best || score > best.score) best = { x: left, y: top, w: boxWidth, h: boxHeight, score };
    }
  }
  return best;
}

async function detectFaces(rawFile, width, height, signal) {
  const script = await readFile(path.join(__dirname, 'camera-faces.ps1'), 'utf8');
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')], {
    windowsHide: true, timeout: 18000, signal,
    env: { ...process.env, CUT_CLIP_FRAME_WIDTH: String(width), CUT_CLIP_FRAME_HEIGHT: String(height),
      CUT_CLIP_FRAME_FILE: rawFile },
  });
  return stdout.trim().split(/\r?\n/).flatMap(line => {
    const [frame, x, y, w, h] = line.trim().split(/\s+/).map(Number);
    return w >= 12 && h > 0 ? [{ frame, x: x + w / 2, y: y + h / 2, w, h }] : [];
  });
}

async function cornerFaces(samples, width, height, rawFile, signal) {
  const scale = .52;
  const origins = [[0, 0], [1 - scale, 0], [0, 1 - scale], [1 - scale, 1 - scale]];
  const pixels = width * height;
  const enlarged = Buffer.allocUnsafe(pixels * origins.length * samples.length);
  origins.forEach(([left, top], region) => {
    const columns = Array.from({ length: width }, (_, x) => Math.floor(left * width + x * scale));
    const rows = Array.from({ length: height }, (_, y) => Math.floor(top * height + y * scale) * width);
    samples.forEach((sample, frame) => {
      let index = (region * samples.length + frame) * pixels;
      for (const row of rows) for (const column of columns) enlarged[index++] = brighten[sample[row + column]];
    });
  });
  await writeFile(rawFile, enlarged);
  return (await detectFaces(rawFile, width, height, signal)).map(face => {
    const [left, top] = origins[Math.floor(face.frame / samples.length)];
    return { frame: face.frame % samples.length, x: left * width + face.x * scale,
      y: top * height + face.y * scale, w: face.w * scale, h: face.h * scale };
  });
}

function bestRectangle(faces, samples, width, height, vertical, horizontal) {
  const groups = groupFaces(faces.filter(face => face.w <= width * .28), samples.length);
  const found = groups.map(face => rectangleNear(face, vertical, horizontal, width, height))
    .filter(Boolean).sort((a, b) => b.score - a.score);
  const box = found[0];
  if (!box || box.score < 14) return null;
  const other = found.find(candidate => candidate.x >= box.x + box.w || box.x >= candidate.x + candidate.w ||
    candidate.y >= box.y + box.h || box.y >= candidate.y + candidate.h);
  return other && box.score - other.score < 3 ? null : box;
}

async function findWebcam({ video, range, width, height, folder, command, signal }) {
  if (process.platform !== 'win32' || !width || !height) return null;
  const sampleWidth = Math.min(640, Math.floor(width / 4) * 4);
  const sampleHeight = Math.max(2, Math.round(height * sampleWidth / width / 2) * 2);
  if (sampleWidth < 80 || sampleHeight > 960) return null;
  const rawFile = path.join(folder, 'quadros-webcam.gray');
  try {
    const duration = range.end - range.start;
    await command('ffmpeg', ['-v', 'error', '-y', '-ss', String(range.start), '-i', video, '-t', String(duration),
      '-an', '-vf', `fps=${SAMPLES / duration},scale=${sampleWidth}:${sampleHeight},format=gray`,
      '-frames:v', String(SAMPLES), '-pix_fmt', 'gray', '-f', 'rawvideo', rawFile], { signal });
    const raw = await readFile(rawFile);
    const pixels = sampleWidth * sampleHeight;
    const frameCount = Math.floor(raw.length / pixels);
    if (!frameCount) return null;
    const samples = Array.from({ length: frameCount }, (_, index) => raw.subarray(index * pixels, (index + 1) * pixels));
    const vertical = edgeMap(samples, sampleWidth, sampleHeight, true);
    const horizontal = edgeMap(samples, sampleWidth, sampleHeight, false);
    const original = await detectFaces(rawFile, sampleWidth, sampleHeight, signal);
    const box = bestRectangle(original, samples, sampleWidth, sampleHeight, vertical, horizontal) ??
      bestRectangle([...original, ...await cornerFaces(samples, sampleWidth, sampleHeight, rawFile, signal)],
        samples, sampleWidth, sampleHeight, vertical, horizontal);
    if (!box) return null;
    return { x: box.x / sampleWidth, y: box.y / sampleHeight, w: box.w / sampleWidth, h: box.h / sampleHeight };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn('Detecção de webcam:', error.message.split('\n')[0]);
    return null;
  } finally {
    await rm(rawFile, { force: true }).catch(() => {});
  }
}

module.exports = { findWebcam };
