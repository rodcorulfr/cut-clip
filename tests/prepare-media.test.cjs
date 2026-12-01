'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { captionFile, chooseRange, shortRange, widenRange, cleanCues, findMotif, metadataFor, MIN_DURATION, hookEvent, hookUntil, gameName } = require('../src/media/prepare-media.cjs');

test('a captura automática começa mais perto da fala quando havia silêncio', () => {
  const cues = [{ start: 5, end: 8, text: 'O começo.' }, { start: 70, end: 74, text: 'A conclusão.' }];
  const automatic = chooseRange(cues, 22, 85, { tightenOpening: true });
  const imported = chooseRange(cues, 22, 85);
  assert.equal(automatic.start, 4.55);
  assert.equal(imported.start, 2.5);
  assert.ok(automatic.end - automatic.start >= MIN_DURATION);
});

test('a captura automática começa na condição levantada pela fala e mantém o pico', () => {
  const cues = [
    { start: 10, end: 14, text: 'Eu tô falando aqui, tá bom.' },
    { start: 19, end: 22, text: 'Se não tiver isso, nem pode ser chamado de GTA.' },
    { start: 34, end: 38, text: 'Aconteceu a corrida.' },
    { start: 78, end: 82, text: 'Foi aí que chegamos.' },
  ];
  const range = chooseRange(cues, 36, 102, { tightenOpening: true });
  assert.equal(range.start, 18.65);
  assert.equal(range.hook.kind, 'condition');
  assert.ok(range.start < 36 && range.end > 36 && range.end - range.start >= MIN_DURATION);
  assert.match(metadataFor(cues, range, 36, 'GTA V').youtube.title, /^Se não tiver isso, nem pode ser chamado de GTA/);
});

test('a pergunta dentro de uma legenda longa usa o tempo das palavras', () => {
  const cues = [
    { start: 5, end: 26, text: 'Conversa anterior. Como a polícia chegou tão rápido? A ação continua.' },
    { start: 80, end: 83, text: 'O fim da ação.' },
  ];
  const words = 'Como a polícia chegou tão rápido?'.split(' ').map((text, index) =>
    ({ text, start: 18 + index * .3, end: 18.25 + index * .3 }));
  const range = chooseRange(cues, 34, 102, { tightenOpening: true, words });
  assert.equal(range.start, 17.65);
  assert.deepEqual(range.hook, { text: 'Como a polícia chegou tão rápido?', kind: 'question' });
});

test('o texto editorial exige evidência no trecho e exclui acontecimentos fora do corte', () => {
  const range = { start: 0, end: 45, contextStart: 0 };
  const cues = [
    { start: 5, end: 6, text: 'Polícia!' },
    { start: 31, end: 37, text: 'O cara deu tiro e eu fui fugir.' },
  ];
  assert.deepEqual(metadataFor(cues, range, 21, 'GTA V').hook, {
    text: 'Como isso virou uma perseguição?', kind: 'editorial',
  });
  const neutral = metadataFor(cues, { ...range, end: 20 }, 10, 'GTA V');
  assert.equal(neutral.hook, null);
  assert.match(neutral.youtube.title, /^GTA V \|/);
});

test('o gancho na tela segue os modelos virais e nunca inventa um acontecimento', () => {
  const range = { start: 0, end: 45, contextStart: 0 };
  const chaos = [{ start: 10, end: 14, text: 'Polícia! Polícia!' }, { start: 31, end: 37, text: 'Começou a dar tiro e eu atropelei oito.' }];
  const statement = metadataFor(chaos, range, 12, 'Grand Theft Auto VI');
  assert.deepEqual(statement.hook, { text: 'Quando alguém te perguntar o que é GTA 6', sub: '(mande esse clipe pra ele)', kind: 'content' });
  assert.equal(statement.screen, statement.hook);
  assert.match(statement.youtube.title, /^Quando alguém te perguntar o que é GTA 6 \|/);

  const curiosity = [{ start: 1, end: 7, text: 'A curiosidade é que não pode copiar carros.' }, { start: 8, end: 12, text: 'O motivo são os processos.' }];
  assert.equal(metadataFor(curiosity, range, 6, 'GTA V').hook.text, 'Você sabia disso sobre o GTA 5?');

  const laugh = metadataFor([{ start: 2, end: 4, text: 'Bom dia.' }], range, 10, '', { signals: { laughs: 0.6 } });
  assert.equal(laugh.hook.text, 'O chat não aguentou de rir');

  const quiet = metadataFor([{ start: 2, end: 4, text: 'Polícia!' }], range, 10, 'GTA V');
  assert.equal(quiet.hook, null, 'uma palavra só não basta');
  assert.deepEqual(quiet.screen, { text: 'Espera até o final', kind: 'fallback' });
  assert.match(quiet.youtube.title, /^GTA V \|/);
});

test('perguntas ficam até o fim; afirmações saem depois do momento', () => {
  const range = { start: 100, end: 160 };
  const question = { text: 'Como a Rockstar consegue fazer isso?' };
  const statement = { text: 'Quando alguém te perguntar o que é GTA 6', sub: '(mande esse clipe pra ele)' };
  assert.equal(hookUntil(question, range, 120), 60);
  assert.equal(hookUntil(statement, range, 120), 21.5);
  assert.equal(hookUntil(statement, range, 102), 10);
  const box = hookEvent(question, 60, { x: 0 });
  assert.equal(box.style, 'Question');
  assert.match(box.text, /\\pos\(540,700\).*COMO A ROCKSTAR\\NCONSEGUE FAZER ISSO\?$/);
  const yellow = hookEvent(statement, 21.5, null);
  assert.equal(yellow.style, 'Statement');
  assert.match(yellow.text, /\\pos\(540,360\).*QUANDO ALGUÉM TE\\NPERGUNTAR O QUE É GTA 6\\N\{.*\}\(MANDE ESSE CLIPE PRA ELE\)$/);
  assert.equal(gameName('Grand Theft Auto VI'), 'GTA 6');
  assert.equal(gameName('Um título de live muito longo para caber'), '');
});

test('a versão curta fica entre 25 e 58 s, inclui o momento e termina em fim de frase', () => {
  const cues = [
    { start: 10, end: 14, text: 'Bom, vamos lá.' },
    { start: 30, end: 33, text: 'Olha esse carro aqui' },
    { start: 34, end: 38, text: 'Polícia! Polícia!' },
    { start: 40, end: 50, text: 'meu deus eu atropelei' },
    { start: 52, end: 58, text: 'Não pode iniciar a tarefa enquanto é procurado.' },
    { start: 60, end: 75, text: 'Depois disso a gente segue.' },
  ];
  const short = shortRange(cues, 42, 120);
  assert.ok(short.start < 42 && short.end > 45, 'contém o momento');
  assert.ok(short.end - short.start >= 25 && short.end - short.start <= 58);
  assert.match(cues.find(cue => Math.abs(cue.end + 0.3 - short.end) < 0.01).text, /[.!?]$/);

  const hooked = shortRange(cues, 42, 120, { long: { hook: { text: 'Como?' }, contextStart: 30 } });
  assert.equal(hooked.start, 29.65);
  assert.deepEqual(hooked.hook, { text: 'Como?' });

  const silent = shortRange([], 42, 120);
  assert.equal(silent.start, 30);
  assert.equal(silent.end, 60);
  assert.equal(shortRange([], 10, 20), null);
});

test('marcações do Whisper saem da legenda e as risadas viram sinal', () => {
  const { cues, laughs } = cleanCues([
    { start: 0, end: 2, text: '[Risos]' },
    { start: 2, end: 5, text: 'Caralho, é a Lúcia! [Risos]' },
    { start: 5, end: 7, text: '[MÚSICA DE FUNDO]' },
    { start: 7, end: 9, text: '(risos)' },
  ]);
  assert.deepEqual(cues, [{ start: 2, end: 5, text: 'Caralho, é a Lúcia!' }]);
  assert.deepEqual(laughs, [{ start: 0, end: 2 }, { start: 2, end: 5 }, { start: 7, end: 9 }]);
});

test('a piada repetida vira o gancho e a versão curta termina no desfecho dela', () => {
  // Corte do snopey de 19/11: "Lúcia, vem!" por mais de um minuto, com o clímax no fim.
  const calls = [22, 24, 28, 55, 63, 73, 74, 93, 99, 101, 103, 105];
  const cues = calls.map(start => ({ start, end: start + 2, text: start < 50 ? 'Caralho, é a Lúcia!' : start > 90 ? 'Vá, Lúcia, vem!' : 'Lúcia, vem aqui!' }));
  cues.push({ start: 38, end: 40, text: 'O que está porra da missão, caralho?' }, { start: 107, end: 109, text: 'Meu Deus do céu!' });
  cues.sort((a, b) => a.start - b.start);
  const range = { start: 35.8, end: 101.6, contextStart: 38.3 };
  const publication = metadataFor(cues, range, 56.3, 'Grand Theft Auto VI');
  assert.deepEqual(publication.hook, { text: 'A Lúcia não queria ir de jeito nenhum', sub: '(chamou 7 vezes)', kind: 'motif' });
  assert.equal(hookUntil(publication.hook, { start: 50, end: 107 }, 56.3), 57, 'a premissa fica até o fim');

  const motif = findMotif(cues, 0, 120);
  assert.equal(motif.count, 12);
  const laughs = [30, 60, 80, 95, 104].map(start => ({ start, end: start + 2 }));
  const short = shortRange(cues, 56.3, 112, { laughs, motif });
  assert.ok(short.end >= 107, `termina no desfecho, não em ${short.end}`);
  assert.ok(short.end - short.start <= 58);

  const wide = widenRange(range, { motif, laughs, cues, duration: 112 });
  assert.equal(wide.start, 21.6, 'a longa começa na primeira Lúcia');
  assert.ok(wide.end > 101.6, 'e segue até a risada depois do fim');
});

test('ganchos com palavrão não são usados', () => {
  const range = { start: 0, end: 70, contextStart: 5 };
  const cues = [{ start: 5, end: 9, text: 'O que está porra da missão, caralho?' }, { start: 20, end: 24, text: 'Vamos embora.' }];
  assert.equal(metadataFor(cues, range, 30, 'GTA V').hook, null);
});

test('palavras comuns repetidas não viram piada; só nomes', () => {
  const common = Array.from({ length: 8 }, (_, index) => ({ start: index * 5, end: index * 5 + 2, text: index % 2 ? 'Faz isso agora.' : 'Ele faz de novo.' }));
  assert.equal(findMotif(common, 0, 60), null);
  const lowercaseName = Array.from({ length: 6 }, (_, index) => ({ start: index * 5, end: index * 5 + 2, text: 'Lúcia vem!' }));
  assert.equal(findMotif(lowercaseName, 0, 60), null, 'só no começo da frase não prova que é nome');
  lowercaseName.push({ start: 40, end: 42, text: 'Vá, Lúcia, lúcia!' });
  assert.equal(findMotif(lowercaseName, 0, 60).word, 'Lúcia');
});


test('com o chat rindo, o gancho cita o que o streamer disse no momento, ignorando o jogo em inglês', () => {
  const range = { start: 0, end: 70, contextStart: 0 };
  const cues = [
    { start: 30, end: 33, text: "- We're not gonna track any attention in this thing" },
    { start: 34, end: 37, text: 'Mano, ele roubou o caminhão de sorvete!' },
    { start: 60, end: 62, text: 'Bom.' },
  ];
  const hook = metadataFor(cues, range, 38, 'GTA V', { signals: { laughs: 0.5 } }).hook;
  assert.deepEqual(hook, { text: '"Ele roubou o caminhão de sorvete!"', kind: 'quote' });
});

test('o chat explica a risada: frase em coro, termo confirmado pela fala e títulos sem repetição', () => {
  const range = { start: 0, end: 70, contextStart: 0 };
  const cues = [{ start: 30, end: 33, text: 'Bom dia, pessoal.' }, { start: 34, end: 37, text: 'A moto voou no mar, mano!' }];
  const laughs = { laughs: 0.5, chatters: 20 };
  const chorus = metadataFor(cues, range, 38, 'GTA V', { signals: laughs, chatTopics: [{ text: 'ele caiu no mar', authors: 6, kind: 'phrase' }] });
  assert.deepEqual(chorus.hook, { text: '"Ele caiu no mar"', sub: '(o chat inteiro)', kind: 'chat-quote' });
  const confirmed = metadataFor(cues, range, 38, 'GTA V', { signals: laughs, chatTopics: [{ text: 'moto', authors: 5, kind: 'term' }] });
  assert.deepEqual(confirmed.hook, { text: '"A moto voou no mar, mano!"', kind: 'chat-confirmed' });
  const varied = metadataFor(cues, range, 38, 'GTA V', { signals: laughs, chatTopics: [{ text: 'ele caiu no mar', authors: 6, kind: 'phrase' }],
    recentHooks: ['"Ele caiu no mar"'] });
  assert.notEqual(varied.hook.text, '"Ele caiu no mar"', 'o mesmo título não sai de novo no canal');
});


test('palavrões são mascarados nas legendas sem alterar o resto do texto', () => {
  const { maskProfanity } = require('../src/media/prepare-media.cjs');
  assert.equal(maskProfanity('Porra, é na minha moto, caralho!'), 'P***a, é na minha moto, c*****o!');
  assert.equal(maskProfanity('Vai tomar no cu'), 'Vai tomar no c*');
  assert.equal(maskProfanity('Computador e putaria'), 'Computador e p*****a', 'só palavras inteiras');
  const srt = captionFile([{ start: 1, end: 3, text: 'Que merda!' }], { start: 0, end: 10 });
  assert.match(srt, /Que m\*\*\*a!/);
});



test('a legenda fica só com a voz do streamer: fala do jogo em inglês ou baixa sai', () => {
  const { streamerCues } = require('../src/media/prepare-media.cjs');
  const cues = [
    { start: 0, end: 2, text: 'Olha o doguinho ali' },
    { start: 2, end: 4, text: "What are you doing here, get out" },
    { start: 4, end: 6, text: 'Bateu no cachorro, mano' },
    { start: 6, end: 8, text: 'Vamos embora daqui agora' },
    { start: 8, end: 10, text: 'Ele mereceu demais' },
  ];
  const levels = Array.from({ length: 100 }, (_, index) => ({ time: index / 10, db: index >= 60 && index < 80 ? -40 : -18 }));
  assert.deepEqual(streamerCues(cues, levels).map(cue => cue.start), [0, 4, 8]);
  assert.deepEqual(streamerCues(cues).map(cue => cue.start), [0, 4, 6, 8]);
});

test('os textos editados substituem gancho, título e descrição', () => {
  const { applyEdits } = require('../src/media/prepare-media.cjs');
  const publication = () => ({ hook: { text: 'O chat não aguentou de rir' }, screen: { text: 'O chat não aguentou de rir', sub: 'x' },
    youtube: { title: 'O chat não aguentou de rir | crozaoo', description: 'Auto.\n\nLive original: https://twitch.tv/crozaoo' },
    tiktok: { title: 'a', description: 'b' } });
  const edited = applyEdits(publication(), { hook: 'Bateu no doguinho e teve o que mereceu' }, 'crozaoo');
  assert.equal(edited.screen.text, 'Bateu no doguinho e teve o que mereceu');
  assert.equal(edited.screen.sub, undefined);
  assert.equal(edited.youtube.title, 'Bateu no doguinho e teve o que mereceu | crozaoo');
  const full = applyEdits(publication(), { hook: 'Texto', title: 'Meu título', description: 'Minha descrição' }, 'crozaoo');
  assert.equal(full.youtube.title, 'Meu título');
  assert.equal(full.youtube.description, 'Minha descrição\n\nLive original: https://twitch.tv/crozaoo');
  assert.equal(full.tiktok.description, 'Minha descrição');
});
