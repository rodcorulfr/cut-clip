'use strict';

const path = require('node:path');
const { existsSync } = require('node:fs');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { findWebcam } = require('./camera-framing.cjs');
const { audioPeak, audioLevels } = require('./audio-peak.cjs');
const { RUNTIME } = require('../paths.cjs');

const exec = promisify(execFile);
const MIN_DURATION = 61;
const LEAD = 2.5;
const HOOK_DURATION = 10;
const CAMERAS = {
  'bottom-left': [.02, .69], 'bottom-right': [.70, .69],
  'top-left': [.02, .03], 'top-right': [.70, .03],
};
const validCamera = camera => camera === 'auto' || Object.hasOwn(CAMERAS, camera);
// Width over height in pixels: the webcam strip is 1080x688 (1.57), so a box taller than wide cannot fill it.
const landscapeBox = (box, width, height) => (box.w * width) / (box.h * height) >= 1;
const overlap = (a, b) => {
  const inside = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return inside / (a.w * a.h + b.w * b.h - inside);
};
// A remembered webcam box (fractions of the frame) must be a plausible rectangle inside it.
const validHint = box => Boolean(box) && ['x', 'y', 'w', 'h'].every(key => Number.isFinite(box[key])) &&
  box.x >= 0 && box.y >= 0 && box.w >= .08 && box.w <= .55 && box.h >= .08 && box.h <= .6 && box.x + box.w <= 1.01 && box.y + box.h <= 1.01;

function executable(name) {
  const filename = process.platform === 'win32' ? `${name}.exe` : name;
  const local = path.join(RUNTIME, filename);
  return existsSync(local) ? local : filename;
}

async function command(tool, args, options = {}) {
  const variable = `CUT_CLIP_${tool.toUpperCase().replace('-', '_')}`;
  try {
    return await exec(process.env[variable] || executable(tool), args, {
      maxBuffer: 6 * 1024 * 1024, timeout: 20 * 60000, windowsHide: true, ...options,
    });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Dependência ausente: ${tool}. Consulte o README.`);
    if (error.name === 'AbortError') throw error;
    const details = error.stderr?.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 240);
    throw new Error(`${tool} falhou ao processar a gravação.${details ? ` ${details}` : ''}`);
  }
}

function modelFile() {
  // The small model transcribes Portuguese better; the base one stays as the fallback.
  const small = path.join(RUNTIME, 'ggml-small.bin');
  return process.env.CUT_CLIP_WHISPER_MODEL || (existsSync(small) ? small : path.join(RUNTIME, 'ggml-base.bin'));
}

function liveRange(cues, pivot, duration, words) {
  try {
    return chooseRange(cues, pivot, duration, { tightenOpening: true, words });
  } catch {
    if (duration < MIN_DURATION) throw new Error('O buffer da live não contém 61 s de vídeo.');
    const start = Math.max(0, Math.min(pivot - 25, duration - MIN_DURATION - 0.2));
    return { start, end: Math.min(duration, start + 62), contextStart: start + LEAD, boundary: 'janela do pico no chat' };
  }
}

async function probe(filename) {
  const { stdout } = await command('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', filename]);
  const data = JSON.parse(stdout);
  const duration = Number(data.format?.duration);
  const video = data.streams?.find(stream => stream.codec_type === 'video' && stream.width);
  if (!Number.isFinite(duration) || !video) {
    throw new Error('O arquivo precisa conter vídeo com duração conhecida. Tente usar um MP4.');
  }
  return { duration, width: video.width, height: video.height, audio: data.streams.some(stream => stream.codec_type === 'audio') };
}

function readSrt(text) {
  const cues = [];
  const time = value => {
    const [h, m, s] = value.replace(',', '.').split(':').map(Number);
    return h * 3600 + m * 60 + s;
  };
  for (const block of text.replace(/^\uFEFF/, '').replaceAll('\r', '').trim().split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const index = lines.findIndex(line => line.includes('-->'));
    if (index < 0) continue;
    const match = lines[index].match(/(\d+:\d{2}:\d{2}[,.]\d{3})\s+-->\s+(\d+:\d{2}:\d{2}[,.]\d{3})/);
    if (!match) continue;
    const start = time(match[1]);
    const end = time(match[2]);
    const caption = lines.slice(index + 1).join(' ').replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    if (end > start && caption) cues.push({ start, end, text: caption });
  }
  return cues.sort((a, b) => a.start - b.start);
}

const normalizeSpeech = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function headlineLines(text) {
  const clean = text.replace(/[{}\\\r\n]/g, '').trim().toLocaleUpperCase('pt-BR');
  if (clean.length <= 27) return [clean];
  const words = clean.split(/\s+/);
  let best;
  for (let index = 1; index < words.length; index++) {
    const lines = [words.slice(0, index).join(' '), words.slice(index).join(' ')];
    if (lines.some(line => line.length > 27)) continue;
    if (!best || Math.abs(lines[0].length - lines[1].length) < Math.abs(best[0].length - best[1].length)) best = lines;
  }
  return best ?? [];
}

// Swearing reads badly out of context and limits reach on the platforms, so it never becomes a hook.
const PROFANITY = /\b(?:porra|caralho|carai|puta|puto|merda|foda|fodase|fdp|cu|buceta|viado|cacete|bosta|desgraca|arrombad\w*)\b/;
const profane = text => PROFANITY.test(normalizeSpeech(text));

// Text written on screen weighs on YouTube's age restriction, so swear words in captions are masked
// ("PORRA" becomes "P***A"). The audio is not changed.
const PROFANE_WORD = /^(?:porra|caralho|carai|caraio|puta|puto|putaria|merda|foda|fodase|foder|fudeu|fudido|fdp|cu|buceta|viado|cacete|bosta|desgraca\w*|arrombad\w*)$/;
function maskProfanity(text) {
  return String(text).replace(/\p{L}+/gu, word => !PROFANE_WORD.test(normalizeSpeech(word)) ? word
    : word.length <= 2 ? word[0] + '*' : word[0] + '*'.repeat(word.length - 2) + word.at(-1));
}

// Whisper writes sound annotations such as [Risos] or [Música]. They never go on screen or into titles,
// but laughter markers are kept: they show where the streamer is laughing.
const ANNOTATION = /\[[^\]]*\]|\((?:risos?|risadas?|m[uú]sica[^)]*|aplausos)\)/gi;
const LAUGH_MARK = /\[(?:risos?|risadas?|rindo|gargalhadas?|laughter|laughs?|laughing)\]|\((?:risos?|risadas?)\)/i;

function cleanCues(cues) {
  const laughs = cues.filter(cue => LAUGH_MARK.test(cue.text)).map(({ start, end }) => ({ start, end }));
  const clean = cues.map(cue => ({ ...cue, text: cue.text.replace(ANNOTATION, ' ').replace(/\s+/g, ' ').trim() }))
    .filter(cue => /[\p{L}\p{N}]/u.test(cue.text));
  return { cues: clean, laughs };
}

// The running joke of a clip: a word said over and over ("Lúcia, vem!" ten times).
const COMMON = new Set(['vem', 'aqui', 'cara', 'mano', 'meu', 'deus', 'que', 'isso', 'nao', 'sim', 'vai', 'vamos', 'olha', 'sai',
  'esse', 'essa', 'isso', 'tudo', 'agora', 'gente', 'velho', 'mais', 'muito', 'tambem', 'voce', 'ele', 'ela', 'eles', 'elas',
  'minha', 'nossa', 'nosso', 'pra', 'para', 'com', 'uma', 'uns', 'umas', 'mas', 'tem', 'ter', 'foi', 'era', 'ser', 'esta', 'estou',
  'ta', 'to', 'ai', 'la', 'ja', 'so', 'bem', 'bom', 'boa', 'certo', 'entao', 'porque', 'como', 'onde', 'quando', 'cade', 'ainda',
  'aquele', 'aquela', 'aquilo', 'dele', 'dela', 'pelo', 'pela', 'num', 'numa', 'quem', 'qual', 'vou', 'vamo', 'bora', 'beleza']);
const CALLS = /\b(?:vem|vamos|vamo|volta|sobe|anda|corre|espera|bora|entra)\b/;

// Only names count as a running joke: a word written with a capital letter in the middle of a sentence
// ("Vá, Lúcia, lúcia!"). Common words that happen to repeat ("faz", "isso") are ignored.
function findMotif(cues, from, to, chatTerms = new Set()) {
  const found = new Map();
  for (const cue of cues) {
    if (cue.end <= from || cue.start >= to) continue;
    for (const sentence of cue.text.split(/[.!?…]+\s*/)) {
      sentence.split(/[^\p{L}\p{N}]+/u).filter(Boolean).forEach((raw, index) => {
        const key = normalizeSpeech(raw);
        if (key.length < 3 || COMMON.has(key) || PROFANITY.test(key) || /^\d+$/.test(key)) return;
        const entry = found.get(key) ?? { word: raw, count: 0, times: [], calls: 0, named: false };
        entry.count += 1;
        entry.times.push(cue.start);
        if (CALLS.test(normalizeSpeech(cue.text))) entry.calls += 1;
        if (/^\p{Lu}/u.test(raw)) {
          entry.word = raw;
          if (index > 0) entry.named = true;
        }
        // Several people in the chat writing the same word also proves it is the subject.
        if (chatTerms.has(key)) entry.named = true;
        found.set(key, entry);
      });
    }
  }
  const best = [...found.values()].filter(entry => entry.named).sort((a, b) => b.count - a.count)[0];
  if (!best || best.count < (best.calls >= 2 ? 4 : 5)) return null;
  const word = best.word[0].toLocaleUpperCase('pt-BR') + best.word.slice(1);
  return { ...best, word };
}

function motifHook(motif) {
  if (!motif) return null;
  if (motif.calls >= 2) {
    const article = /a$/i.test(motif.word) ? 'A' : 'O';
    return { text: `${article} ${motif.word} não queria ir de jeito nenhum`, sub: `(chamou ${motif.count} vezes)`, kind: 'motif' };
  }
  // A repeated word without a call ("vem", "vamos") gives no story; the next candidate is used instead.
  return null;
}

function speechHook(text) {
  const clean = text.trim().replace(/^[-–—\s]+/, '').replace(/^(?:gente|mano|cara|então|pera)[,!]\s+/i, '');
  if (clean.split(/\s+/).length < 4 || !headlineLines(clean).length || profane(clean)) return null;
  const phrase = normalizeSpeech(clean);
  if (/^(?:por que|como (?!assim\b)|o que|sera que|qual|quais|quem|quando)\b/.test(phrase)
      && (/\?$/.test(clean) || /^(?:sera que|por que|como e que)\b/.test(phrase))
      && !/\b(?:ne|hein)\??$/.test(phrase) && !/^(?:o que (?:foi|houve)|quem e)\b/.test(phrase)) {
    return { text: clean.replace(/[.!…]+$/, '').replace(/\?$/, '') + '?', kind: 'question' };
  }
  if (/^se\b.+\b(?:nao|nem|nunca|so)\b/.test(phrase) && /[,;]|\b(?:entao|nem|vai|pode|tem que|acontece)\b/.test(phrase)) {
    return { text: clean, kind: 'condition' };
  }
  if (/^(?:olha (?:o que|como)|repara (?:no que|como)|duvido que|ninguem espera)\b/.test(phrase)) {
    return { text: clean, kind: 'anticipation' };
  }
  return null;
}

function openingPhrases(cues, words) {
  if (!words.length) return cues.map(cue => {
    const text = cue.text.match(/^[^.!?…]+[.!?…]?/)?.[0] ?? cue.text;
    return { ...cue, text };
  });
  const phrases = [];
  let phrase;
  for (const word of words) {
    if (!phrase || word.start - phrase.end > .7 || /[.!?…]["”']?$/.test(phrase.text)) {
      phrase = { ...word };
      phrases.push(phrase);
    } else {
      phrase.text += ' ' + word.text;
      phrase.end = word.end;
    }
  }
  return phrases;
}

function editorialHook(cues, range) {
  const speech = normalizeSpeech(cues.filter(cue => cue.start >= range.start && cue.end <= range.end)
    .map(cue => cue.text).join(' '));
  if (/\b(?:policia|policiais|procurad[oa]s?)\b/.test(speech) &&
      /\b(?:fugi|fugir|fugiram|fugiu|foge|fugindo|perseguicao|perseguindo)\b/.test(speech)) {
    return { text: 'Como isso virou uma perseguição?', kind: 'editorial' };
  }
  if (/\b(?:plano|estrategia|a ideia era)\b/.test(speech) &&
      /\b(?:deu errado|falhou|nao funcionou|saiu errado)\b/.test(speech)) {
    return { text: 'Onde foi que o plano deu errado?', kind: 'editorial' };
  }
  if (/\b(?:fps|quadros por segundo|playstation|console)\b/.test(speech) &&
      /\b(?:lag|lagando|travando|travou)\b/.test(speech)) {
    return { text: 'Dá pra jogar com esse lag?', kind: 'editorial' };
  }
  return null;
}

// Short game name for on-screen text: "Grand Theft Auto VI" becomes "GTA 6".
function gameName(topic) {
  const value = String(topic ?? '').trim();
  const gta = value.match(/\b(?:gta|grand theft auto)\s*(vi|v|iv|6|5|4)\b/i);
  if (gta) return 'GTA ' + ({ vi: 6, v: 5, iv: 4 }[gta[1].toLowerCase()] ?? gta[1]);
  return value && value.length <= 18 ? value : '';
}

// Hooks in the style of viral cuts: a statement that frames what is coming, backed by words in the clip
// or by the chat. Each family needs two different terms so a single shout does not decide the hook.
const HOOK_FAMILIES = [
  { terms: ['policia', 'procurad', 'tiro', 'atirando', 'atropel', 'explod', 'fugindo', 'fugir', 'perseguicao', 'bateu', 'capotou', 'acidente', 'roubando', 'assalto'],
    hook: game => game ? { text: `Quando alguém te perguntar o que é ${game}`, sub: '(mande esse clipe pra ele)' }
      : { text: 'Isso saiu do controle muito rápido', sub: '(espera até o final)' } },
  { terms: ['susto', 'assustei', 'medo', 'cagar', 'tremendo', 'pulei', 'jumpscare', 'que isso'],
    hook: () => ({ text: 'Ele não estava pronto pra isso', sub: '(nem eu)' }) },
  { terms: ['morri', 'morreu', 'perdi', 'errei', 'deu ruim', 'deu errado', 'bugou', 'bugado', 'caiu', 'falhou'],
    hook: () => ({ text: 'Deu tudo errado no final', sub: '(espera até o final)' }) },
  { terms: ['curiosidade', 'sabia que', 'o motivo', 'por isso que', 'o segredo', 'detalhe', 'explicar', 'na verdade'],
    hook: game => ({ text: game ? `Você sabia disso sobre o ${game}?` : 'Você sabia disso?' }) },
  { terms: ['nao acredito', 'impossivel', 'insano', 'absurdo', 'impressionante', 'olha isso', 'olha o detalhe', 'que lindo'],
    hook: game => ({ text: game ? `O ${game} consegue fazer isso` : 'Olha o que acabou de acontecer', sub: '(olha esse detalhe)' }) },
];

// The line the streamer said right at the moment, quoted: it tells the viewer what happened,
// so "the chat laughed" is no longer the only context.
const FILLER = /^(?:gente|mano|cara|mds|meu deus|ah|eh|ai|po|pô|tipo|né|então|olha)[,!.\s]+/i;
const ENGLISH = /\b(?:the|you|we|i'm|it's|gonna|what|this|that's|here|get|let's|around|don't|can't|your|with|have|just|now|oh|shit)\b/;
// A line the curador-cortes agent chose after reading the transcription (VOD imports). It goes first, as long as it fits
// the on-screen headline and has no profanity; otherwise the usual candidates decide.
function curatorHook(clip) {
  const text = String(clip.suggestedHook ?? '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 54 || profane(text) || !headlineLines(text).length) return null;
  return { text, kind: 'curador' };
}

function quoteHook(cues, pivot, mustInclude) {
  let best;
  for (const cue of cues) {
    if (cue.end < pivot - (mustInclude ? 15 : 10) || cue.start > pivot + (mustInclude ? 5 : 4)) continue;
    if (mustInclude && !normalizeSpeech(cue.text).includes(mustInclude)) continue;
    for (const sentence of cue.text.split(/(?<=[.!?…])\s+/)) {
      let text = sentence.trim().replace(/^[-–—"“”'\s]+|["“”'\s]+$/g, '');
      // Game cutscenes are in English; only the streamer's own Portuguese reaction gives context.
      if (ENGLISH.test(normalizeSpeech(text))) continue;
      while (FILLER.test(text)) text = text.replace(FILLER, '');
      text = text.replace(/[.…]+$/, '').trim();
      const words = text.split(/\s+/).filter(Boolean);
      if (words.length < 3 || words.length > 10 || profane(text) || text.length > 54 || !headlineLines(text).length) continue;
      const content = words.filter(word => normalizeSpeech(word).replace(/\W/g, '').length >= 4 && !COMMON.has(normalizeSpeech(word))).length;
      if (content < 2) continue;
      const score = content * 2 + (/[!?]$/.test(text) ? 3 : 0) - Math.abs((cue.start + cue.end) / 2 - (pivot - 2)) / 2;
      if (!best || score > best.score) best = { score, text: text[0].toLocaleUpperCase('pt-BR') + text.slice(1) };
    }
  }
  return best && { text: `"${best.text}"`, kind: 'quote' };
}

// What the chat wrote at the peak explains why it reacted:
// - a short message many people sent at once becomes the hook ("ELE CAIU DA MOTO" from the whole chat);
// - a word many people wrote that the streamer also said picks the streamer's line to quote,
//   which also survives transcription mistakes elsewhere in the sentence.
function chatHook(clip, cues, pivot) {
  const topics = clip.chatTopics ?? [];
  if (!topics.length) return null;
  const chatters = Number(clip.signals?.chatters);
  const strong = topic => topic.authors >= Math.max(4, Number.isFinite(chatters) ? Math.ceil(chatters * 0.15) : 4);
  const phrase = topics.find(topic => topic.kind === 'phrase' && strong(topic) && !PROFANITY.test(topic.text) &&
    topic.text.split(' ').length >= 2 && headlineLines(topic.text).length);
  if (phrase) return { text: `"${phrase.text[0].toLocaleUpperCase('pt-BR')}${phrase.text.slice(1)}"`, sub: '(o chat inteiro)', kind: 'chat-quote' };
  if (!Number.isFinite(pivot)) return null;
  for (const term of topics.filter(topic => topic.kind === 'term' && topic.authors >= 3)) {
    const quote = quoteHook(cues, pivot, term.text);
    if (quote) return { ...quote, kind: 'chat-confirmed' };
  }
  return null;
}

function contentHook(cues, range, topic, clip = {}, pivot) {
  const speech = ' ' + normalizeSpeech(cues.filter(cue => cue.end > range.start && cue.start < range.end).map(cue => cue.text).join(' ')) + ' ';
  const game = gameName(topic);
  for (const family of HOOK_FAMILIES) {
    const found = family.terms.filter(term => new RegExp('\\b' + term).test(speech));
    if (found.length >= 2) return { ...family.hook(game), kind: 'content' };
  }
  if (clip.signals?.laughs >= 0.3) {
    const quote = Number.isFinite(pivot) ? quoteHook(cues, pivot) : null;
    // The quote stands on its own: a fixed support line repeated on every clip became noise.
    return quote ?? { text: 'O chat não aguentou de rir', sub: '(espera até o final)', kind: 'chat' };
  }
  return null;
}

// Short version for YouTube Shorts. Instead of a fixed window around the chat peak, it looks for the
// stretch where the fun is concentrated: the streamer laughing ([Risos] in the transcript), the running
// joke being repeated, and the audio getting loud. The window keeps the setup and the climax.
// Up to 58 s: long enough for a running joke with its climax, still under the 1 minute after which
// YouTube blocks monetization of Shorts with claimed content.
const SHORT_MIN = 25;
const SHORT_MAX = 58;
const sentenceEnd = text => /[.!?…][”'"]?$/.test(text.trim());

// Interest per second: laughter, repetitions of the running joke and loudness above the clip's median.
function interestCurve({ from, to, laughs = [], levels = [], motif }) {
  const first = Math.floor(from);
  const size = Math.max(1, Math.ceil(to) - first);
  const bins = new Float64Array(size);
  const at = time => Math.floor(time) - first;
  for (const laugh of laughs) {
    for (let second = Math.floor(laugh.start); second < Math.max(laugh.end, laugh.start + 1); second++) {
      if (at(second) >= 0 && at(second) < size) bins[at(second)] += 1;
    }
  }
  for (const time of motif?.times ?? []) if (at(time) >= 0 && at(time) < size) bins[at(time)] += 1.5;
  if (levels.length) {
    const sorted = levels.map(level => level.db).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const loud = new Float64Array(size);
    const samples = new Float64Array(size);
    for (const level of levels) {
      if (at(level.time) < 0 || at(level.time) >= size) continue;
      loud[at(level.time)] += Math.min(1.5, Math.max(0, level.db - median) / 6);
      samples[at(level.time)] += 1;
    }
    for (let index = 0; index < size; index++) if (samples[index]) bins[index] += loud[index] / samples[index];
  }
  const prefix = new Float64Array(size + 1);
  bins.forEach((value, index) => { prefix[index + 1] = prefix[index] + value; });
  const clamp = value => Math.min(size, Math.max(0, value - first));
  return (start, end) => prefix[Math.round(clamp(end))] - prefix[Math.round(clamp(start))];
}

function shortRange(cues, pivot, duration, { words = [], long, laughs = [], levels = [], motif } = {}) {
  if (Math.min(duration, pivot + 40) - Math.max(0, pivot - 40) < SHORT_MIN) return null;
  const interest = interestCurve({ from: 0, to: duration, laughs, levels, motif });
  const phrases = openingPhrases(cues, words).map((phrase, index, list) => ({ phrase, gap: phrase.start - (list[index - 1]?.end ?? 0) }));
  const starts = phrases.filter(({ phrase }) => phrase.start >= pivot - 40 && phrase.start <= pivot - 3)
    .map(({ phrase, gap }) => ({ at: Math.max(0, phrase.start - 0.35), context: phrase.start, gap }));
  if (long?.hook && long.contextStart >= pivot - 40 && long.contextStart <= pivot - 2) {
    starts.push({ at: Math.max(0, long.contextStart - 0.35), context: long.contextStart, gap: 1, hook: true });
  }
  const fallback = Math.max(0, pivot - 12);
  if (!starts.length) starts.push({ at: fallback, context: fallback, gap: 0 });
  const ends = [...cues.map(cue => ({ at: cue.end + 0.3, sentence: sentenceEnd(cue.text) })),
    ...laughs.map(laugh => ({ at: laugh.end + 0.2, sentence: true }))];
  // A running joke escalates: its last repetition is the payoff, so the short should end on it
  // even if part of the setup has to go when the whole joke does not fit.
  const lastCall = motif?.times.filter(time => time >= pivot - 40 && time <= pivot + 55).at(-1);
  const payoff = lastCall === undefined ? undefined : cues.find(cue => cue.start <= lastCall && cue.end > lastCall)?.end ?? lastCall;
  if (payoff !== undefined) {
    // Starts that reach the payoff within the limit, even a little after the loudest moment.
    for (const { phrase, gap } of phrases) {
      if (phrase.start >= payoff - SHORT_MAX + 0.5 && phrase.start <= Math.min(payoff - SHORT_MIN, pivot + 10) &&
          !starts.some(start => start.context === phrase.start)) starts.push({ at: Math.max(0, phrase.start - 0.35), context: phrase.start, gap });
    }
  }

  // Only stretches more interesting than this clip's average are worth extra seconds. A running joke is
  // funny from start to end, so there the average weighs less and the short keeps more of the build-up.
  const span = [Math.max(0, pivot - 40), Math.min(duration, pivot + 55)];
  const average = interest(span[0], span[1]) / Math.max(1, span[1] - span[0]) * (payoff === undefined ? 1 : 0.6);
  let best;
  for (const start of starts) {
    const options = ends.filter(end => end.at - start.at >= SHORT_MIN && end.at - start.at <= SHORT_MAX && end.at >= pivot + 3 && end.at <= duration);
    if (!options.length) options.push({ at: Math.min(duration, Math.max(start.at + 30, pivot + 4)), sentence: false });
    for (const end of options) {
      const length = end.at - start.at;
      if (length < SHORT_MIN - 0.01 || end.at > duration + 0.01) continue;
      const score = interest(start.at, end.at) - (average + 0.12) * length + (end.sentence ? 1.5 : 0) +
        (start.gap >= 0.7 ? 1 : 0) + (start.hook ? 2 : 0) - (interest(end.at, end.at + 2) > 1.5 ? 1.5 : 0) +
        (payoff !== undefined && end.at >= payoff && start.at < lastCall ? 8 : 0);
      if (!best || score > best.score) best = { score, start, end };
    }
  }
  if (!best) return null;
  return { start: best.start.at, end: best.end.at, contextStart: best.start.context,
    boundary: best.end.sentence ? 'fim da frase com a graça concentrada' : 'janela curta', hook: long?.hook };
}

// The long version also keeps the start of the running joke and the laughter right after its end.
function widenRange(range, { motif, laughs = [], cues, duration }) {
  const widened = { ...range };
  const first = motif?.times.find(time => time >= range.start - 25);
  if (first !== undefined && first < range.start) {
    widened.start = Math.max(0, first - 0.4);
    widened.contextStart = first;
  }
  const after = [...laughs.map(laugh => laugh.end + 0.2), ...(motif?.times ?? []).map(time =>
    (cues.find(cue => cue.start <= time && cue.end > time)?.end ?? time) + 0.3)]
    .filter(time => time > range.end && time <= Math.min(duration, range.end + 12));
  if (after.length) widened.end = Math.min(duration, Math.max(...after));
  return widened;
}

function chooseRange(cues, pivot, duration, { tightenOpening = false, words = [] } = {}) {
  const boundaries = cues.map((cue, index) => {
    const gap = cue.start - (cues[index - 1]?.end ?? 0);
    return { cue, gap, lead: tightenOpening && gap >= 1.6 ? .45 : LEAD };
  });
  const openings = boundaries.filter(({ cue, lead }) => cue.start >= lead && cue.start <= pivot - 2 &&
    cue.start >= pivot - 50 && cue.start - lead + MIN_DURATION <= duration);
  openings.sort((a, b) => openingScore(b) - openingScore(a));
  function openingScore({ cue, gap }) {
    return Math.min(2, gap) * 8 - Math.abs(cue.start - (pivot - 17));
  }
  const ranked = tightenOpening ? openingPhrases(cues, words).flatMap(cue => {
    const hook = speechHook(cue.text);
    const lead = Math.min(.35, cue.start);
    return hook && cue.start >= pivot - 38 && cue.start <= pivot - 2 &&
      cue.start - lead + MIN_DURATION <= duration ? [{ cue, lead, hook }] : [];
  }).sort((a, b) => openingScore({ cue: b.cue, gap: 0 }) - openingScore({ cue: a.cue, gap: 0 })) : [];
  for (const { cue, lead, hook } of [...ranked, ...openings]) {
    const start = cue.start - lead;
    const firstEnd = Math.max(start + MIN_DURATION + .2, pivot + 8);
    const nearby = cues.filter(entry => entry.end >= firstEnd && entry.end <= Math.min(duration, start + 110));
    const finish = nearby.find(entry => /[.!?…][”'\"]?$/.test(entry.text)) ?? nearby[0];
    if (finish) return { start, end: Math.min(duration, finish.end + .3), contextStart: cue.start, boundary: 'fim de fala', hook };
    const last = cues.findLast(entry => entry.end >= pivot && entry.end <= duration);
    if (last && firstEnd <= duration && firstEnd - last.end < 4 && last.end <= firstEnd) {
      return { start, end: firstEnd, contextStart: cue.start, boundary: 'fim da janela após a última fala', hook };
    }
  }
  throw new Error('A gravação ou a transcrição não oferece contexto suficiente para 61 s. Importe um trecho maior que cubra o momento.');
}

// Keeps only the streamer's voice: game dialogue is in English or sits well below the microphone,
// which is usually the loudest voice in the mix.
const VOICE_GAP = 9;
function englishCue(text) {
  const words = normalizeSpeech(text).split(/\s+/).filter(Boolean);
  const hits = words.filter(word => ENGLISH.test(word)).length;
  return hits >= 2 || (words.length > 0 && hits / words.length >= .25);
}
function streamerCues(cues, levels = []) {
  const portuguese = cues.filter(cue => !englishCue(cue.text));
  if (levels.length < 10 || portuguese.length < 3) return portuguese;
  const loudness = cue => {
    const inside = levels.filter(level => level.time >= cue.start && level.time <= cue.end);
    return inside.length ? inside.reduce((sum, level) => sum + level.db, 0) / inside.length : undefined;
  };
  const measured = portuguese.map(cue => ({ cue, db: loudness(cue) }));
  const known = measured.map(item => item.db).filter(Number.isFinite).sort((a, b) => a - b);
  if (known.length < 3) return portuguese;
  const voice = known[Math.floor(known.length * .75)];
  return measured.filter(item => !Number.isFinite(item.db) || item.db >= voice - VOICE_GAP).map(item => item.cue);
}
const wordsInside = (words, cues) => words.filter(word => cues.some(cue => word.start < cue.end + .2 && word.end > cue.start - .2));

// Text the user wrote in the review screen replaces the automatic hook, title and description.
function applyEdits(publication, edits = {}, channel = 'Alanzoka') {
  const hook = edits.hook?.trim();
  const title = edits.title?.trim();
  const description = edits.description?.trim();
  const oldHook = publication.hook?.text;
  if (hook) {
    publication.hook = { text: hook, kind: 'manual' };
    publication.screen = { ...publication.screen, text: hook, kind: 'manual', sub: undefined };
  }
  const finalTitle = title || (hook ? `${hook} | ${channel}` : undefined);
  for (const platform of ['youtube', 'instagram', 'tiktok']) {
    const item = publication[platform];
    if (!item) continue;
    if (finalTitle) item.title = finalTitle;
    // Without a description of the user's, the automatic one follows the new hook.
    if (hook && !description && oldHook && item.description) item.description = item.description.split(oldHook).join(hook);
    if (description) {
      const source = platform === 'youtube' ? /\n\nLive original: .*$/s.exec(item.description)?.[0] ?? '' : '';
      item.description = description + source;
    }
  }
  if (hook || title || description) publication.edits = { hook, title, description };
  return publication;
}

function captionFile(cues, range) {
  const stamp = value => new Date(Math.max(0, Math.round(value * 1000))).toISOString().slice(11, 23).replace('.', ',');
  return cues.filter(cue => cue.end > range.start && cue.start < range.end).map((cue, index) => {
    const start = stamp(Math.max(0, cue.start - range.start));
    const end = stamp(Math.min(cue.end, range.end) - range.start);
    return `${index + 1}\n${start} --> ${end}\n${maskProfanity(cue.text)}\n`;
  }).join('\n');
}

function speechWords(transcription, offset) {
  return (transcription.transcription ?? []).flatMap(segment => {
    const words = [];
    for (const token of segment.tokens ?? []) {
      const value = token.text.trim();
      if (!value || /^\[_.*\]$/.test(value)) continue;
      const word = words.at(-1);
      const start = offset + Number(token.offsets?.from) / 1000;
      const end = offset + Number(token.offsets?.to) / 1000;
      if (word && !/^\s/.test(token.text)) {
        word.text += value;
        if (end > word.end) word.end = end;
      } else words.push({ start, end, text: value });
    }
    // Drop sound annotations such as [Risos] that Whisper writes between words.
    return words.filter(word => Number.isFinite(word.start) && word.end > word.start && !/[[\]]/.test(word.text));
  }).sort((a, b) => a.start - b.start);
}

function shortCaptionGroups(cues) {
  return cues.flatMap(cue => {
    const words = cue.text.split(/\s+/);
    const groupSize = Math.min(3, Math.max(2, Math.ceil(.35 * words.length / (cue.end - cue.start))));
    const groups = [];
    for (let index = 0; index < words.length; index += groupSize) {
      const end = Math.min(index + groupSize, words.length);
      const at = position => cue.start + (cue.end - cue.start) * position / words.length;
      groups.push({ start: at(index), end: at(end), text: words.slice(index, end).join(' ') });
    }
    return groups;
  });
}

const cleanAss = value => value.replace(/[{}\\\r\n]/g, '').trim();

// On-screen hook, as in the reference cuts: visible from the first frame, right below the webcam.
// Questions use the red box and stay until the end (the clip answers them); statements use yellow
// text with a white line under it and leave right after the moment they announce.
function hookEvent(screen, until, webcam) {
  if (!screen?.text) return null;
  const upper = value => cleanAss(value).toLocaleUpperCase('pt-BR');
  const lines = headlineLines(screen.text);
  const text = lines.length ? lines.map(upper).join('\\N') : upper(screen.text);
  const question = /\?$/.test(screen.text.trim());
  const y = webcam ? 700 : 360;
  const body = question ? text : text + (screen.sub ? `\\N{\\fs36\\c&HFFFFFF&\\bord3}${upper(screen.sub)}` : '');
  return { start: 0, end: until, style: question ? 'Question' : 'Statement', text: `{\\an8\\pos(540,${y})\\fad(0,300)}${body}` };
}

function hookUntil(screen, range, pivot) {
  const length = range.end - range.start;
  // Questions and running-joke premises frame the whole clip; other statements leave after the moment.
  if (/\?$/.test(screen?.text?.trim() ?? '') || screen?.kind === 'motif') return length;
  return Math.min(length, Math.max(HOOK_DURATION, pivot - range.start + 1.5));
}

function visualCaptions(cues, range, webcam, hook) {
  const stamp = value => new Date(Math.max(0, Math.round(value * 1000))).toISOString().slice(12, 22);
  const dialogue = (start, end, style, text) => `Dialogue: 0,${stamp(start)},${stamp(end)},${style},,0,0,0,,${text}`;
  const events = cues.map((cue, index) => {
    const start = Math.max(0, cue.start - range.start);
    const end = Math.min(range.end, cue.end, cues[index + 1]?.start ?? Infinity) - range.start;
    if (end <= start) return '';
    const position = webcam ? 604 : 1530;
    return dialogue(start, end, 'Speech', `{\\an2\\pos(540,${position})}` + cleanAss(maskProfanity(cue.text)).toLocaleUpperCase('pt-BR'));
  }).filter(Boolean);
  if (hook) events.unshift(dialogue(hook.start, hook.end, hook.style, hook.text));
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Speech,Arial,54,&H0000E8FF,&H0000E8FF,&H00141215,&H00000000,-1,-1,0,0,100,100,0,0,1,5,1,2,30,30,0,1
Style: Question,Arial Black,58,&H00FFFFFF,&H00FFFFFF,&H00261ED8,&H00261ED8,-1,-1,0,0,100,100,0,0,3,14,0,8,50,50,0,1
Style: Statement,Arial Black,62,&H001AC2FF,&H001AC2FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,8,40,40,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${events.join('\n')}
`;
}

function metadataFor(cues, range, pivot, topic, clip = {}) {
  const opening = openingPhrases(cues, []).find(cue => Math.abs(cue.start - range.contextStart) < .02 && cue.end <= range.end);
  const chatTerms = new Set((clip.chatTopics ?? []).filter(item => item.kind === 'term' && item.authors >= 3).map(item => item.text));
  const motif = findMotif(cues, range.start, range.end, chatTerms);
  // Candidates in order of evidence; a hook used by one of this channel's last clips is skipped when another exists.
  const candidates = [curatorHook(clip), motifHook(motif), range.hook, opening && speechHook(opening.text), chatHook(clip, cues, pivot),
    editorialHook(cues, range), contentHook(cues, range, topic, clip, pivot)].filter(Boolean);
  const recent = new Set((clip.recentHooks ?? []).map(text => normalizeSpeech(text)));
  const hook = candidates.find(item => !recent.has(normalizeSpeech(item.text))) ?? candidates[0] ?? null;
  const channel = clip.channel ?? 'Alanzoka';
  const title = `${hook?.text ?? (topic || 'Momento da live')} | ${channel}`;
  const tags = ['#' + channel.replace(/[^\p{L}\p{N}_]/gu, '')];
  if (/\b(gta|grand theft auto)\s*(vi|6)\b/i.test(topic)) tags.push('#GTA6');
  else if (topic) {
    const topicTag = topic.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 35);
    if (topicTag) tags.push(`#${topicTag}`);
  }
  const description = topic ? `Trecho da live de ${topic} de ${channel}.` : `Trecho da live de ${channel}.`;
  const shortDescription = hook ? `${description} ${hook.text}` : description;
  const source = clip.sourceUrl ?? (clip.source === 'kick' ? 'https://kick.com/' + clip.channel : 'https://www.twitch.tv/alanzoka');
  return {
    youtube: { title, description: `${shortDescription}\n\nLive original: ${source}`, hashtags: [...tags, '#Shorts'] },
    instagram: { title, description: shortDescription, hashtags: [...tags, '#Reels'] },
    tiktok: { title, description: shortDescription, hashtags: tags },
    hook,
    // The on-screen hook always exists; without evidence it only promises the ending, never invents an event.
    screen: hook ?? { text: 'Espera até o final', kind: 'fallback' },
    context: { start: range.start, end: range.end, lead: range.contextStart - range.start, basis: range.boundary },
  };
}

// Moves the pivot to the loudest moment before the chat reacted, when the audio shows a clear rise.
async function locateMoment({ source, clip, pivot, signal, findPeak }) {
  const detected = Number.isFinite(source.detected) ? source.detected
    : Number.isFinite(clip.end) ? clip.end - (source.offset ?? 0) : undefined;
  const moment = { estimated: Math.round(pivot * 10) / 10, found: false };
  if (!Number.isFinite(detected) || !source.audio) return { pivot, moment };
  moment.chat = Math.round(detected * 10) / 10;
  try {
    const peak = await findPeak({ video: source.video, detected, duration: source.duration, signal, run: command });
    if (peak) Object.assign(moment, { gain: peak.gain, audio: Math.round(peak.at * 10) / 10, found: peak.found });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
  }
  return { pivot: moment.found ? moment.audio : pivot, moment };
}

async function prepareClip({ source, clip, folder, signal, progress, findPeak = audioPeak, onShortReady }) {
  await mkdir(folder, { recursive: true });
  progress('análise do áudio');
  const located = await locateMoment({ source, clip, signal, findPeak,
    pivot: source.autoPivot ?? ((clip.pivot ?? clip.end - 5) - source.offset) });
  const { pivot } = located;
  let cues;
  let words = [];
  progress('transcrição');
  if (source.captions) {
    cues = readSrt(await readFile(source.captions, 'utf8'));
  } else {
    if (!existsSync(modelFile())) throw new Error('Configure o modelo multilíngue do Whisper ou importe uma legenda SRT para esta gravação.');
    if (!source.audio) throw new Error('A gravação está sem áudio. Importe uma versão com áudio ou uma legenda SRT.');
    const offset = Math.max(0, pivot - 52);
    const length = Math.min(source.duration - offset, 145);
    await command('ffmpeg', ['-v', 'error', '-y', '-ss', String(offset), '-i', source.video,
      '-t', String(length), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', 'janela.wav'], { cwd: folder, signal });
    await command('whisper-cli', ['-m', path.resolve(modelFile()), '-l', 'pt', '-f', 'janela.wav', '-osrt', '-ojf', '-of', 'transcricao'], { cwd: folder, signal });
    cues = readSrt(await readFile(path.join(folder, 'transcricao.srt'), 'utf8')).map(cue => ({ ...cue, start: cue.start + offset, end: cue.end + offset }));
    const details = JSON.parse(await readFile(path.join(folder, 'transcricao.json'), 'utf8'));
    words = speechWords(details, offset);
  }
  const cleaned = cleanCues(cues);
  cues = cleaned.cues;
  const { laughs } = cleaned;
  let levels = [];
  if (source.audio) {
    try {
      levels = await audioLevels({ video: source.video, from: Math.max(0, pivot - 60), to: Math.min(source.duration, pivot + 60), signal, run: command });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
    }
  }
  const base = source.autoPivot === undefined ? chooseRange(cues, pivot, source.duration)
    : liveRange(cues, pivot, source.duration, words);
  const motif = findMotif(cues, base.start - 25, base.end + 12);
  const range = widenRange(base, { motif, laughs, cues, duration: source.duration });
  // Captions and hooks come only from the streamer's voice, never from the game dialogue.
  const voice = streamerCues(cues, levels);
  const publication = applyEdits(metadataFor(voice, range, pivot, source.topic, clip), clip.edits, clip.channel ?? 'Alanzoka');
  publication.moment = { ...located.moment, delay: source.chatDelay, score: clip.score, signals: clip.signals };
  const captions = captionFile(voice, range);
  publication.hasCaptions = Boolean(captions);
  await writeFile(path.join(folder, 'legendas.srt'), captions, 'utf8');

  const camera = source.camera ?? 'auto';
  let webcam;
  let remembered = false;
  let detected;
  if (camera === 'auto') {
    progress('detecção da webcam');
    const { width, height } = source.width && source.height ? source : await probe(source.video);
    const found = await findWebcam({ video: source.video, range, width, height, folder, command, signal });
    // A portrait box is a frame that swallowed the alert strip under the webcam: the cover crop of the top strip
    // would show only the middle of it (half a face). Such a detection is never used or learned.
    detected = found && landscapeBox(found, width, height) ? found : undefined;
    // The streamer's webcam rarely moves between lives, so what this channel's earlier clips found backs up a
    // missed detection (dark scene, glasses, frameless webcam) and overrules one that disagrees with a settled position.
    const hint = validHint(clip.webcamHint) ? clip.webcamHint : undefined;
    const settled = hint && (clip.webcamSamples ?? 0) >= 3;
    if (detected && !(settled && overlap(detected, hint) < .5)) webcam = detected;
    else if (hint) {
      webcam = hint;
      remembered = true;
    }
  } else {
    const [x, y] = CAMERAS[camera];
    webcam = { x, y, w: .28, h: .28 };
  }
  publication.webcam = webcam ? { mode: remembered ? 'remembered' : camera, ...webcam, ...(detected ? { detected } : {}) } : { mode: 'full-frame' };
  const spoken = words.length ? wordsInside(words, voice) : shortCaptionGroups(voice);
  // The short version goes first: it is the one published on YouTube Shorts within 30 minutes of the peak.
  // It is a bonus, though: if it cannot be made, the long one is still delivered.
  const short = shortRange(cues, pivot, source.duration, { words, long: range, laughs, levels, motif });
  if (short) {
    progress('versão curta');
    try {
      await writeFile(path.join(folder, 'legendas-curto.srt'), captionFile(voice, short), 'utf8');
      const rendered = await renderVersion({ source, range: short, pivot, screen: publication.screen, webcam, spoken, folder, signal,
        file: 'curto.mp4', ass: 'estilo-curto.ass' });
      publication.short = { duration: rendered.duration, start: short.start, end: short.end, until: rendered.until, basis: short.boundary };
      publication.shortReadyAt = new Date().toISOString();
      onShortReady?.(structuredClone(publication));
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      publication.short = { error: error.message };
    }
  } else publication.short = { error: 'A gravação não tem contexto suficiente para a versão curta.' };

  progress('versão longa');
  const long = await renderVersion({ source, range, pivot, screen: publication.screen, webcam, spoken, folder, signal,
    file: 'clipe.mp4', ass: 'estilo.ass' });
  if (long.duration < MIN_DURATION) throw new Error('O MP4 final ficou abaixo de 61 s. Use uma gravação com mais contexto.');
  publication.duration = long.duration;
  publication.screen = { ...publication.screen, until: long.until };
  await writeFile(path.join(folder, 'publicacao.json'), JSON.stringify(publication, null, 2), 'utf8');
  return publication;
}

async function renderVersion({ source, range, pivot, screen, webcam, spoken, folder, signal, file, ass }) {
  const until = hookUntil(screen, range, pivot);
  const hook = hookEvent(screen, until, webcam);
  const hasSpeech = spoken.some(cue => cue.end > range.start && cue.start < range.end);
  const burn = Boolean(hasSpeech || hook);
  if (burn) await writeFile(path.join(folder, ass), visualCaptions(spoken, range, webcam, hook), 'utf8');
  const captionsFilter = burn ? `,ass=${ass}` : '';
  // Translucent band behind the yellow statement, like the shadow under the text in the reference cut.
  const lines = Math.max(1, headlineLines(screen.text).length) + (screen.sub ? 0.7 : 0);
  const banner = hook?.style === 'Statement'
    ? `,drawbox=x=0:y=${webcam ? 688 : 340}:w=1080:h=${Math.round(lines * 76 + 34)}:color=black@0.38:t=fill:enable='lt(t,${until})'` : '';
  let gameplayX = '(iw-ow)/2';
  if (webcam && webcam.x + webcam.w <= .33) gameplayX = `max((iw-ow)/2,iw*${webcam.x + webcam.w}+4)`;
  if (webcam && webcam.x >= .67) gameplayX = `min((iw-ow)/2,iw*${webcam.x}-ow-4)`;
  const composite = webcam ? [
    '[0:v:0]fps=30,split=2[face][game]',
    `[face]crop=trunc(iw*${webcam.w}/2)*2:trunc(ih*${webcam.h}/2)*2:iw*${webcam.x}:ih*${webcam.y},scale=1080:688:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1080:688,setsar=1[top]`,
    `[game]scale=1080:1232:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1080:1232:'${gameplayX}',setsar=1[bottom]`,
    `[top][bottom]vstack=inputs=2${banner}${captionsFilter}[out]`,
  ].join(';') : [
    '[0:v:0]fps=30,split=2[background][source]',
    '[background]scale=270:480:force_original_aspect_ratio=increase:force_divisible_by=2,crop=270:480,boxblur=16:2,scale=1080:1920,setsar=1[blur]',
    '[source]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[full]',
    `[blur][full]overlay=(W-w)/2:(H-h)/2${banner}${captionsFilter}[out]`,
  ].join(';');
  await command('ffmpeg', ['-v', 'error', '-y', '-ss', String(range.start), '-i', source.video,
    '-t', String(range.end - range.start), '-filter_complex', composite, '-map', '[out]', '-map', '0:a:0?',
    '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file], { cwd: folder, signal });
  const rendered = await probe(path.join(folder, file));
  return { duration: rendered.duration, until: Math.round(until * 10) / 10 };
}

module.exports = { validCamera, validHint, landscapeBox, overlap, maskProfanity, MIN_DURATION, probe, readSrt, chooseRange, shortRange, widenRange, cleanCues, findMotif, captionFile,
  metadataFor, prepareClip, locateMoment, streamerCues, applyEdits,
  hookEvent, hookUntil, gameName, command, executable, modelFile };
