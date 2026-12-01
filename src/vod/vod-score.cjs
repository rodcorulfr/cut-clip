'use strict';

// Local (heuristic) judge of candidate moments: rubric of .claude/skills/selecao-de-momentos/SKILL.md, section 3.
// It reads only the transcription around each candidate and the loudness signals; a language model or the
// curador-cortes agent can replace it later (docs/specs/importar-vod.md, 7.2).
const BEFORE = 60;
const AFTER = 60;
const MIN_WORDS = 12;
const MIN_SCORE = 60;
const MIN_GAP = 300;
const MAX_PER_TYPE = 2;
const NO_OVERLAP = 120; // seconds: two clips this far apart do not share footage (each takes about 1 minute around its moment)

const FAMILIES = {
  conflito: /\b(briga|brigou|brigar|discut\w*|xing\w*|ment(e|iu|ira|iroso)|culpa|cala a boca|treta|amea[cç]\w*|odeio|raiva)\b/giu,
  reacao: /\b(meu deus|caramba|caraca|n[aã]o acredito|socorro|que isso|mano do c[eé]u|olha isso|pelo amor de deus)\b/giu,
  marco: /\b(recorde|milh[aã]o|milh[oõ]es|mil pessoas|primeira vez|comprei|ganhei|ganhamos|perdi tudo|zerei|consegui)\b/giu,
  misterio: /\b(o que [eé] isso|como assim|ningu[eé]m|segredo|mist[eé]rio|estranho|bizarro)\b/giu,
  desafio: /\b(desafio|aposta|apostei|valendo|se eu perder|quem perder)\b/giu,
  transformacao: /\b(virou|virei|transformou|transformei)\b/giu,
};
const CONNECTOR = /^(e|a[ií]|ent[aã]o|mas|porque|pq|que|tipo|ele|ela|isso|aquilo|da[ií])\b/iu;
const STOP_NAMES = new Set(['Deus', 'Senhor', 'Brasil', 'Mano', 'Cara', 'Gente', 'Velho', 'Meu', 'Minha', 'Nossa', 'Bom', 'Boa', 'Ok', 'Sim', 'Não']);

const words = text => (text.match(/[\p{L}\p{N}']+/gu) ?? []);
const inside = (cues, from, to) => cues.filter(cue => cue.end > from && cue.start < to);

// Gap of silence between consecutive cues inside [from, to]; the start of a thought usually follows one.
function bestGap(cues, from, to) {
  let best = { size: 0, at: null };
  for (let index = 1; index < cues.length; index++) {
    const at = cues[index].start;
    if (at < from || at > to) continue;
    const size = at - cues[index - 1].end;
    if (size > best.size) best = { size, at };
  }
  return best;
}

// Someone named in the middle of a sentence. Whisper also capitalizes misheard words ("Paglio", "Desdama"), so a
// name only counts when it comes back at least twice in the text: a real person being talked about is named again.
function thirdParties(text, channel, minCount = 2) {
  const own = new Set(words(channel ?? '').map(item => item.toLowerCase()));
  const counts = new Map();
  for (const match of text.matchAll(/(?<=\p{Ll}[\s,]+)(\p{Lu}\p{Ll}{2,})/gu)) {
    const name = match[1];
    if (!STOP_NAMES.has(name) && !own.has(name.toLowerCase())) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  // Every mention counts, also at the start of a sentence; the mid-sentence one only proves it is a name.
  const mentions = name => (text.match(new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'gu')) ?? []).length;
  return [...counts.keys()].filter(name => mentions(name) >= minCount);
}

function scoreCandidate({ candidate, cues, laughs = [], channel }) {
  const center = candidate.centro;
  const window = inside(cues, center - BEFORE, center + AFTER);
  const text = window.map(cue => cue.text).join(' ');
  const total = words(text).length;
  const criterios = { autossuficiente: 0, inicio: 0, desfecho: 0, tipo: 0, gancho: 0, intensidade: 0 };
  if (total < MIN_WORDS) {
    return { id: candidate.id, nota: 0, criterios, eliminado: 'pouca fala (música, jogo ou silêncio)', tipo: null, juiz: 'heuristica' };
  }

  // Start of a thought: a clear pause 5 to 45 s before the moment.
  const gap = bestGap(cues, center - 45, center - 5);
  criterios.inicio = gap.size >= 0.7 ? 15 : gap.size >= 0.4 ? 8 : 0;
  const start = gap.at ?? center - 30;
  const opening = cues.find(cue => cue.start >= start - 0.05);

  // Self-contained: enough speech before the moment and an opening that does not lean on what came before.
  const before = words(inside(cues, start, center).map(cue => cue.text).join(' ')).length;
  criterios.autossuficiente = (before >= 8 ? 15 : before >= 4 ? 8 : 0) + (opening && !CONNECTOR.test(opening.text.trim()) ? 10 : 0);

  // Payoff: laughter right after the moment, or at least a pause that closes it.
  const laughed = laughs.some(item => item.start >= center - 5 && item.start <= center + 30);
  const close = bestGap(cues, center + 5, center + 35);
  criterios.desfecho = laughed ? 15 : close.size >= 1 ? 8 : 0;

  // Kind of content that tends to break out (clip-expert 2.5).
  const hits = Object.fromEntries(Object.entries(FAMILIES).map(([name, pattern]) => [name, (text.match(pattern) ?? []).length]));
  const names = thirdParties(text, channel);
  if (names.length) hits.terceiro = names.length;
  const kinds = Object.entries(hits).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  criterios.tipo = kinds.length >= 2 ? 20 : kinds.length === 1 ? 12 : 0;

  // A specific frame-1 hook: a short line near the moment, stronger when it names someone or carries a reaction.
  const near = inside(cues, center - 15, center + 15).filter(cue => { const count = words(cue.text).length; return count >= 3 && count <= 10; });
  const strong = near.find(cue => Object.values(FAMILIES).some(pattern => new RegExp(pattern.source, 'iu').test(cue.text)) ||
    names.some(name => new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u').test(cue.text)));
  criterios.gancho = strong ? 15 : near.length ? 8 : 0;

  const signals = candidate.sinais ?? {};
  criterios.intensidade = Math.max(0, Math.min(10, Math.round((signals.volumeDb ?? 0) - 4 + (signals.sustentado ?? 0) / 3 + (laughed ? 2 : 0))));

  const nota = Object.values(criterios).reduce((sum, value) => sum + value, 0);
  return { id: candidate.id, nota, criterios, eliminado: null, tipo: kinds[0]?.[0] ?? 'outro', terceiros: names, gancho: strong?.text ?? near[0]?.text ?? null,
    inicio: Math.round(start * 10) / 10, juiz: 'heuristica' };
}

// The best 3 to 5, varied: score order, at most two of the same kind, apart in time. Never fills up with weak ones.
// The gap is five minutes in a long live and shrinks in a short recording, so a 15-minute file still gives its best moments.
function chooseMoments(candidates, scores, { count = 3, minScore = MIN_SCORE, duration, minGap = Number.isFinite(duration) ? Math.min(MIN_GAP, Math.max(60, duration / (count * 2))) : MIN_GAP,
  // Two of a kind keeps 3 to 5 clips varied; with 10 to 15 clips from a long live, about 40% of one kind is allowed.
  maxPerType = Math.max(MAX_PER_TYPE, Math.ceil(count * 0.4)) } = {}) {
  const byId = new Map(candidates.map(item => [item.id, item]));
  const chosen = [];
  const perType = {};
  const approved = [...scores].filter(item => !item.eliminado && item.nota >= minScore).sort((a, b) => b.nota - a.nota);
  // First pass keeps the preferred spacing; if that leaves good moments out, a second pass only demands that the
  // clips do not overlap (two strong, distinct events 4 minutes apart in a short live both deserve to go).
  for (const gap of [minGap, Math.min(minGap, NO_OVERLAP)]) {
    for (const score of approved) {
      if (chosen.length >= count) break;
      const candidate = byId.get(score.id);
      if (!candidate || chosen.includes(score.id) || chosen.some(other => Math.abs(byId.get(other).centro - candidate.centro) < gap)) continue;
      if ((perType[score.tipo] ?? 0) >= maxPerType) continue;
      perType[score.tipo] = (perType[score.tipo] ?? 0) + 1;
      chosen.push(score.id);
    }
  }
  return chosen;
}

// Scores written by the curador-cortes agent (notas-curador.json). Points per criterion are capped by the rubric and
// the score is always their sum, so a typo in "nota" cannot push a weak moment through. Moments the curator left out
// count as not evaluated.
const CAPS = { autossuficiente: 25, inicio: 15, desfecho: 15, tipo: 20, gancho: 15, intensidade: 10 };
const KINDS = ['conflito', 'reacao', 'marco', 'misterio', 'desafio', 'transformacao', 'terceiro', 'outro'];
function parseCuratorScores(raw, candidates) {
  const list = Array.isArray(raw) ? raw : raw?.notas;
  if (!Array.isArray(list) || !list.length) throw new Error('A avaliação do curador está vazia ou fora do formato.');
  const ids = new Set(candidates.map(candidate => candidate.id));
  const byId = new Map();
  for (const entry of list) {
    const id = Number(entry?.id);
    if (!ids.has(id)) throw new Error(`O curador avaliou um momento que não existe nesta live (id ${entry?.id}).`);
    const criterios = Object.fromEntries(Object.entries(CAPS).map(([name, cap]) => {
      const value = Math.round(Number(entry.criterios?.[name] ?? 0));
      return [name, Number.isFinite(value) ? Math.max(0, Math.min(cap, value)) : 0];
    }));
    const eliminado = entry.eliminado ? String(entry.eliminado).slice(0, 160) : null;
    const text = value => (typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim() : null);
    byId.set(id, { id, criterios, eliminado, nota: eliminado ? 0 : Object.values(criterios).reduce((sum, value) => sum + value, 0),
      tipo: KINDS.includes(entry.tipo) ? entry.tipo : 'outro', gancho: text(entry.gancho)?.slice(0, 90) ?? null,
      titulo: text(entry.titulo)?.slice(0, 100) ?? null, justificativa: text(entry.justificativa)?.slice(0, 400) ?? null, juiz: 'curador' });
  }
  return candidates.map(candidate => byId.get(candidate.id) ?? { id: candidate.id, nota: 0, criterios: Object.fromEntries(Object.keys(CAPS).map(name => [name, 0])),
    eliminado: 'não avaliado pelo curador', tipo: 'outro', gancho: null, juiz: 'curador' });
}

module.exports = { scoreCandidate, chooseMoments, parseCuratorScores, thirdParties, bestGap, MIN_SCORE, BEFORE, AFTER, CAPS, KINDS };
