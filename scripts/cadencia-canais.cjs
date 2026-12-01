// Coleta horarios de publicacao dos Shorts de canais publicos do YouTube e mede a cadencia.
// Uso: .runtime\node.exe scripts\cadencia-canais.cjs @Clipadone @OutroCanal ... [--max=200]
// Saida: dados/analise-perfis/cadencia-<handle>.json (lista crua) e um resumo no console.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const HEADERS = { 'user-agent': UA, 'accept-language': 'pt-BR,pt;q=0.9', cookie: 'CONSENT=YES+1; SOCS=CAI' };
const OUT = path.join(__dirname, '..', 'dados', 'analise-perfis');

function extractJson(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  let s = html.indexOf('{', i), depth = 0, inStr = false, esc = false;
  for (let j = s; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) return JSON.parse(html.slice(s, j + 1)); }
  }
  return null;
}

function walk(node, fn) {
  if (!node || typeof node !== 'object') return;
  fn(node);
  for (const k in node) walk(node[k], fn);
}

function collectIds(data, ids, conts) {
  walk(data, (n) => {
    if (n.reelItemRenderer?.videoId) ids.add(n.reelItemRenderer.videoId);
    const sl = n.shortsLockupViewModel;
    if (sl) { const v = sl.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId; if (v) ids.add(v); }
    if (n.continuationCommand?.token) conts.push(n.continuationCommand.token);
  });
}

async function listShorts(handle, max) {
  const res = await fetch(`https://www.youtube.com/${handle}/shorts`, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${handle}`);
  const html = await res.text();
  const data = extractJson(html, 'var ytInitialData');
  if (!data) throw new Error(`sem ytInitialData em ${handle}`);
  const key = /"INNERTUBE_API_KEY":"([^"]+)"/.exec(html)?.[1];
  const ver = /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/.exec(html)?.[1];
  const ids = new Set(); let conts = [];
  collectIds(data, ids, conts);
  while (ids.size < max && conts.length && key) {
    const token = conts.pop(); conts = [];
    const r = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${key}`, {
      method: 'POST', headers: { ...HEADERS, 'content-type': 'application/json' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: ver, hl: 'pt', gl: 'BR' } }, continuation: token }),
    });
    if (!r.ok) break;
    const before = ids.size;
    collectIds(await r.json(), ids, conts);
    if (ids.size === before) break;
  }
  return [...ids].slice(0, max);
}

async function videoInfo(id) {
  const res = await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: HEADERS });
  const html = await res.text();
  const pub = /"(?:uploadDate|publishDate)":"([^"]+)"/.exec(html)?.[1] || null;
  const views = Number(/"viewCount":"(\d+)"/.exec(html)?.[1] || NaN);
  const len = Number(/"lengthSeconds":"(\d+)"/.exec(html)?.[1] || NaN);
  return { id, publishedAt: pub, views, lengthSeconds: len };
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { id: items[k], error: String(e) }; } } }));
  return out;
}

const brtHour = (d) => (d.getUTCHours() + 21) % 24;
const brtDay = (d) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

function summarize(handle, vids) {
  const ok = vids.filter((v) => v.publishedAt && v.publishedAt.includes('T')).map((v) => ({ ...v, t: new Date(v.publishedAt) })).sort((a, b) => a.t - b.t);
  const gaps = []; for (let i = 1; i < ok.length; i++) gaps.push((ok[i].t - ok[i - 1].t) / 60000);
  const perDay = {}; for (const v of ok) perDay[brtDay(v.t)] = (perDay[brtDay(v.t)] || 0) + 1;
  const first = ok[0] && brtDay(ok[0].t), last = ok.at(-1) && brtDay(ok.at(-1).t);
  const days = first ? Math.round((new Date(last) - new Date(first)) / 864e5) + 1 : 0;
  const counts = Object.values(perDay);
  const hours = Array(24).fill(0); for (const v of ok) hours[brtHour(v.t)]++;
  const gapBuckets = { '<15min': 0, '15-30': 0, '30-60': 0, '1-2h': 0, '2-4h': 0, '4-12h': 0, '12h+': 0 };
  for (const g of gaps) gapBuckets[g < 15 ? '<15min' : g < 30 ? '15-30' : g < 60 ? '30-60' : g < 120 ? '1-2h' : g < 240 ? '2-4h' : g < 720 ? '4-12h' : '12h+']++;
  return {
    handle, coleta: new Date().toISOString().slice(0, 10), comHorario: ok.length, semHorario: vids.length - ok.length,
    periodo: [first, last], dias: days,
    postsPorDiaCorrido: days ? +(ok.length / days).toFixed(2) : null,
    postsPorDiaAtivo: { mediana: median(counts), max: Math.max(...counts), diasAtivos: counts.length },
    intervaloMin: { p10: pct(gaps, 0.1), mediana: median(gaps), p90: pct(gaps, 0.9), minimo: Math.min(...gaps) },
    intervalos: gapBuckets,
    horasBrasilia: Object.fromEntries(hours.map((n, h) => [String(h).padStart(2, '0'), n]).filter(([, n]) => n)),
    viewsMediana: median(ok.map((v) => v.views).filter(Number.isFinite)),
  };
}

(async () => {
  const args = process.argv.slice(2);
  const max = Number((args.find((a) => a.startsWith('--max=')) || '--max=150').slice(6));
  const handles = args.filter((a) => a.startsWith('@'));
  fs.mkdirSync(OUT, { recursive: true });
  for (const h of handles) {
    try {
      const ids = await listShorts(h, max);
      const vids = await pool(ids, 4, videoInfo);
      const sum = summarize(h, vids);
      fs.writeFileSync(path.join(OUT, `cadencia-${h.slice(1).toLowerCase()}.json`), JSON.stringify({ resumo: sum, videos: vids }, null, 1));
      console.log(JSON.stringify(sum));
    } catch (e) { console.log(JSON.stringify({ handle: h, erro: String(e.message || e) })); }
  }
})();
