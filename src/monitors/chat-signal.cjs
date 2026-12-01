'use strict';

// Turns raw chat messages into one summary per 10 s window: real messages, distinct chatters, laughter and reactions.
// Bots, commands, repeated lines and a single user flooding the chat do not inflate the window.
const BOTS = new Set(['nightbot', 'streamelements', 'moobot', 'fossabot', 'streamlabs', 'wizebot', 'soundalerts',
  'botrixoficial', 'kicklet', 'kickbot', 'sery_bot', 'pretzelrocks', 'streamlootsbot', 'commanderroot']);
const PER_AUTHOR = 3;
const BASELINE_AGE = 60 * 60000;

// Laughter as Brazilian chats write it: kkk, kjkj, ksks, hahaha, rsrs, keyboard smash, laugh emotes
// (also with a channel prefix, e.g. alanzoLUL, and Kick's [emote:id:KEKW]) and laughing emoji.
const LAUGH = new RegExp([
  'k{3,}', '[kj]{4,}', '(?:ks|sk){2,}', '(?:ha|he|hi|hu|ah|ka|rs|ua|ash|ush|uash|hua|hue){3,}',
  '(?:lul|lulw|kekw|kek|omegalul|lmao|lmfao|rofl|icant|laugh|laughing|giggle|4head|risada|risadas|risos|rindo|xd)(?![a-z])',
  'tears-of-joy|rolling-on-the-floor-laughing', '[\\u{1F602}\\u{1F923}\\u{1F606}\\u{1F639}\\u{1F480}\\u{2620}]',
].join('|'), 'iu');
// Other strong reactions: shock, hype and people asking for a clip.
const HYPE = new RegExp([
  '\\b(?:pog|poggers|pogchamp|monkas|wtf|omg|clip|clipa|clipem|clipe|clipar)(?![a-z])',
  '\\b(?:caramba|mds|meu deus|nossa|socorro|caraca|carai|caralho|eita|misericordia|que isso|nao acredito)\\b',
  '\\?{2,}', '!{3,}', '[\\u{1F631}\\u{1F62D}\\u{1F525}\\u{1F633}\\u{1F92F}]',
].join('|'), 'iu');

// What the chat is talking about: whole short messages and content words, counted by distinct people.
// Only aggregates are kept (no message is stored with its author).
const STOP = new Set(['que', 'nao', 'sim', 'pra', 'para', 'com', 'uma', 'uns', 'mas', 'tem', 'foi', 'era', 'ele', 'ela', 'isso',
  'esse', 'essa', 'ai', 'ta', 'to', 'mano', 'cara', 'gente', 'chat', 'muito', 'mais', 'como', 'quando', 'onde', 'porque', 'por',
  'dos', 'das', 'nos', 'nas', 'tudo', 'todo', 'toda', 'vai', 'vou', 'voce', 'vc', 'pq', 'tbm', 'kkk', 'aqui', 'agora', 'entao',
  'hoje', 'ainda', 'bem', 'boa', 'bom', 'meu', 'minha', 'deus', 'the', 'and', 'you', 'lol', 'dele', 'dela', 'ser', 'esta', 'tava']);
const PROFANE = /\b(?:porra|caralho|carai|puta|puto|merda|foda|fodase|fdp|cu|buceta|viado|cacete|bosta|arrombad\w*)\b/;
const TOPIC_MIN = 3;

function topicParts(message) {
  const clean = message.replace(/https?:\/\/\S+|@\w+/g, ' ').replace(new RegExp(LAUGH.source, 'giu'), ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || PROFANE.test(clean)) return { words: [] };
  const words = clean.split(' ').filter(word => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word));
  const phrase = clean.split(' ').length >= 2 && clean.split(' ').length <= 6 ? clean : undefined;
  return { phrase, words: [...new Set(words)] };
}

const normalize = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function createWindowStats() {
  return { count: 0, reactions: 0, laughs: 0, authors: new Map(), reactors: new Set(), known: 0, phrases: new Map(), terms: new Map() };
}

function addMessage(stats, { authorId, login, text } = {}) {
  const name = normalize(login);
  const message = normalize(text);
  if (BOTS.has(name) || message.startsWith('!')) return false;
  const key = authorId != null && authorId !== '' ? String(authorId) : name || undefined;
  if (key) {
    const author = stats.authors.get(key) ?? { messages: 0, last: '' };
    if (author.messages >= PER_AUTHOR || (message && author.last === message)) return false;
    author.messages += 1;
    author.last = message;
    stats.authors.set(key, author);
    stats.known += 1;
  }
  stats.count += 1;
  const laugh = LAUGH.test(message);
  if (laugh || HYPE.test(message)) {
    stats.reactions += 1;
    if (key) stats.reactors.add(key);
  }
  if (laugh) stats.laughs += 1;
  if (key) {
    const { phrase, words } = topicParts(message);
    const mark = (map, text) => map.set(text, (map.get(text) ?? new Set()).add(key));
    if (phrase) mark(stats.phrases, phrase);
    for (const word of words) mark(stats.terms, word);
  }
  return true;
}

// chatters and reactors are only reported when every counted message had an author, so partial data never skews the score.
function summarize(stats) {
  const summary = { count: stats.count, reactions: stats.reactions, laughs: stats.laughs };
  if (stats.count && stats.known === stats.count) Object.assign(summary, { chatters: stats.authors.size, reactors: stats.reactors.size });
  const topics = [...[...(stats.phrases ?? [])].map(([text, people]) => ({ text, authors: people.size, kind: 'phrase' })),
    ...[...(stats.terms ?? [])].map(([text, people]) => ({ text, authors: people.size, kind: 'term' }))]
    .filter(topic => topic.authors >= TOPIC_MIN).sort((a, b) => b.authors - a.authors || (a.kind === 'phrase' ? -1 : 1)).slice(0, 6);
  if (topics.length) summary.topics = topics;
  return summary;
}

// Topics of the peak window and the two before it: the chat keeps reacting for 10 to 20 seconds.
function mergeTopics(windows) {
  const merged = new Map();
  for (const topic of windows.flatMap(window => window?.topics ?? [])) {
    const key = topic.kind + ':' + topic.text;
    const current = merged.get(key);
    merged.set(key, { ...topic, authors: (current?.authors ?? 0) + topic.authors });
  }
  return [...merged.values()].sort((a, b) => b.authors - a.authors).slice(0, 8);
}

// After a reconnect, the last windows of the same live are a better reference than an empty one.
function seedBaseline(windows, streamId, now = Date.now()) {
  if (!streamId) return [];
  return (windows ?? []).filter(window => window.streamId === streamId && now - window.end < BASELINE_AGE)
    .slice(-8).map(({ count, chatters, reactions, laughs, reactors }) => ({ count, chatters, reactions, laughs, reactors }));
}

module.exports = { createWindowStats, addMessage, summarize, seedBaseline, mergeTopics };
