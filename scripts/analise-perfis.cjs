// Analise estatistica de reels coletados de perfis de cortes.
// Entrada: dados/analise-perfis/grid-<perfil>.csv e meta-<perfil>.txt
// Uso: .runtime\node.exe scripts\analise-perfis.cjs [AAAA-MM-DD da coleta]
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'dados', 'analise-perfis');
const COLETA = new Date((process.argv[2] || '2026-11-20') + 'T12:00:00Z');
const IDADE_MIN = 3; // dias: reels mais novos ainda estao acumulando views

const num = (s) => {
  if (!s) return NaN;
  s = String(s).replace(/,/g, '').trim();
  const m = s.match(/^([\d.]+)([KM]?)$/);
  if (!m) return NaN;
  return parseFloat(m[1]) * (m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1);
};
const median = (a) => {
  const b = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const h = b.length >> 1;
  return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
};
const rank = (a) => {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
const spearman = (x, y) => {
  const rx = rank(x), ry = rank(y), n = x.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  let num_ = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num_ += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; }
  return num_ / Math.sqrt(dx * dy);
};

function parseMeta(line) {
  const p = line.split('|');
  const code = p[0].replace(/^﻿/, '').trim();
  const dur = parseFloat(p[1]);
  let author, date, caption;
  const rest = p.slice(2).join('|');
  const old = rest.match(/^[\d.,KM]+ likes, [\d.,KM]+ comments - (\S+) on ([A-Za-z]+ \d+, \d+)(?::\s*"?(.*))?$/);
  if (old) { author = old[1]; date = old[2]; caption = (old[3] || ''); }
  else { author = p[2]; date = p[3]; caption = p.slice(4).join('|'); }
  caption = caption.replace(/#\S+/g, '').replace(/"\.?\s*$/, '').replace(/\s+/g, ' ').trim();
  return { code, dur, author: (author || '').trim(), date: new Date(date + ' 12:00 UTC'), caption };
}

const NOMES = { cortesdocasimiro: /casimiro|caz[eé]/i, cortescoringa: /coringa/i, paulinholokocortes: /paulinho|paulo/i };

function features(r, perfil) {
  const c = r.caption;
  const letras = c.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const maius = letras ? letras.replace(/[^A-ZÀ-Þ]/g, '').length / letras.length : 0;
  return {
    collab: r.author !== perfil,
    caps: maius > 0.6,
    kkk: /k{4,}/i.test(c),
    pergunta: /\?/.test(c),
    nome: NOMES[perfil] ? NOMES[perfil].test(c) : false,
    gta: /gta/i.test(c),
    futebol: /vasco|gol|brasileir|real madrid|futebol|copa|raphinha|mbapp/i.test(c),
    final: /^o final/i.test(c),
    reacao: /rea[cç][aã]o|reagi|ficou (em choque|malu)|n[aã]o esperava|sem acreditar|quase passou mal/i.test(c),
    curta: c.length > 0 && c.length <= 40,
  };
}

const faixa = (d) => d < 15 ? 'a <15s' : d < 30 ? 'b 15-30s' : d < 45 ? 'c 30-45s' : d < 60 ? 'd 45-60s' : d < 90 ? 'e 60-90s' : 'f 90s+';

const perfis = fs.readdirSync(DIR).filter((f) => f.startsWith('grid-')).map((f) => f.slice(5, -4));
const todos = [];
for (const perfil of perfis) {
  const grid = new Map();
  for (const l of fs.readFileSync(path.join(DIR, `grid-${perfil}.csv`), 'utf8').split(/\r?\n/).slice(1)) {
    const [code, likes, comments, views] = l.split(';');
    if (code) grid.set(code.trim(), { likes: num(likes), comments: num(comments), views: num(views) });
  }
  const metas = fs.readFileSync(path.join(DIR, `meta-${perfil}.txt`), 'utf8').split(/\r?\n/).filter((l) => l.includes('|')).map(parseMeta);
  const linhas = [];
  for (const m of metas) {
    const g = grid.get(m.code);
    if (!g) continue;
    const idade = Math.round((COLETA - m.date) / 864e5);
    linhas.push({ perfil, ...m, ...g, idade, maduro: idade >= IDADE_MIN });
  }
  const med = median(linhas.filter((r) => r.maduro).map((r) => r.views));
  for (const r of linhas) {
    r.rel = r.views / med;
    r.likeRate = r.likes / r.views;
    r.commentRate = r.comments / r.views;
    Object.assign(r, features(r, perfil));
    todos.push(r);
  }
}

const maduros = todos.filter((r) => r.maduro && Number.isFinite(r.dur) && Number.isFinite(r.rel));
const resumo = (rows) => ({ n: rows.length, relMediana: +median(rows.map((r) => r.rel)).toFixed(2), acimaDe2x: +(rows.filter((r) => r.rel >= 2).length / (rows.length || 1)).toFixed(2), likeRate: +median(rows.map((r) => r.likeRate)).toFixed(4), commentRate: +median(rows.map((r) => r.commentRate)).toFixed(5) });
const grupo = (rows, fn) => {
  const out = {};
  for (const r of rows) (out[fn(r)] ||= []).push(r);
  return Object.fromEntries(Object.entries(out).sort().map(([k, v]) => [k, resumo(v)]));
};

const rel = {
  coleta: COLETA.toISOString().slice(0, 10),
  total: todos.length,
  maduros: maduros.length,
  porPerfil: Object.fromEntries(perfis.map((p) => {
    const rows = todos.filter((r) => r.perfil === p && r.maduro);
    return [p, { n: rows.length, viewsMediana: median(rows.map((r) => r.views)), duracaoMediana: median(rows.map((r) => r.dur)), collabs: rows.filter((r) => r.collab).length }];
  })),
  duracao: grupo(maduros, (r) => faixa(r.dur)),
  duracaoPorPerfil: Object.fromEntries(perfis.map((p) => [p, grupo(maduros.filter((r) => r.perfil === p), (r) => faixa(r.dur))])),
  spearmanDuracaoRel: Object.fromEntries([['todos', maduros], ...perfis.map((p) => [p, maduros.filter((r) => r.perfil === p)])].map(([k, rows]) => [k, +spearman(rows.map((r) => r.dur), rows.map((r) => r.rel)).toFixed(3)])),
  spearmanComentRel: +spearman(maduros.map((r) => r.commentRate), maduros.map((r) => r.rel)).toFixed(3),
  spearmanLikeRel: +spearman(maduros.map((r) => r.likeRate), maduros.map((r) => r.rel)).toFixed(3),
  flags: Object.fromEntries(['collab', 'caps', 'kkk', 'pergunta', 'nome', 'gta', 'futebol', 'final', 'reacao', 'curta'].map((f) => [f, { sim: resumo(maduros.filter((r) => r[f])), nao: resumo(maduros.filter((r) => !r[f])) }])),
  flagsSemCollab: Object.fromEntries(['caps', 'kkk', 'pergunta', 'nome', 'gta', 'futebol', 'reacao', 'curta'].map((f) => { const b = maduros.filter((r) => !r.collab); return [f, { sim: resumo(b.filter((r) => r[f])), nao: resumo(b.filter((r) => !r[f])) }]; })),
  top: Object.fromEntries(perfis.map((p) => [p, maduros.filter((r) => r.perfil === p).sort((a, b) => b.rel - a.rel).slice(0, 8).map((r) => ({ code: r.code, rel: +r.rel.toFixed(2), views: r.views, dur: r.dur, author: r.author, caption: r.caption.slice(0, 90) }))])),
  bottom: Object.fromEntries(perfis.map((p) => [p, maduros.filter((r) => r.perfil === p).sort((a, b) => a.rel - b.rel).slice(0, 6).map((r) => ({ code: r.code, rel: +r.rel.toFixed(2), views: r.views, dur: r.dur, author: r.author, caption: r.caption.slice(0, 90) }))])),
};

fs.writeFileSync(path.join(DIR, 'relatorio.json'), JSON.stringify(rel, null, 2));
fs.writeFileSync(path.join(DIR, 'dataset.csv'), ['perfil;code;author;date;idade;dur;views;likes;comments;rel;collab;caption', ...todos.map((r) => [r.perfil, r.code, r.author, r.date.toISOString().slice(0, 10), r.idade, r.dur, r.views, r.likes, r.comments, r.rel.toFixed(3), r.collab, r.caption.replace(/;/g, ',')].join(';'))].join('\n'));
console.log(JSON.stringify(rel, null, 1));
