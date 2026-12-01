'use strict';

// Probe for liveChatMessages.streamList over gRPC, without dependencies (node:http2 + hand-written protobuf).
// Not used by the app. Field numbers come from stream_list.proto in
// https://developers.google.com/youtube/v3/live/streaming-live-chat (package youtube.api.v3).
//
// Usage (PowerShell):
//   Uses the key saved in Credenciais; to override: $env:YT_API_KEY = '<chave>' (or $env:YT_OAUTH = '<token>')
//   .\.runtime\node.exe scripts\sonda-youtube-streamlist.cjs <videoId ou link da live> [minutos=30]

const http2 = require('node:http2');

const HOST = 'https://youtube.googleapis.com';
const PATH = '/youtube.api.v3.V3DataLiveChatMessageService/StreamList';
let auth = null;

// Env vars first; otherwise the key saved in the app (dados/credenciais.dpapi, Windows DPAPI). Never printed.
async function loadAuth() {
  let key = process.env.YT_API_KEY;
  let oauth = process.env.YT_OAUTH;
  let source = 'variável de ambiente';
  if (!key && !oauth) {
    const { createCredentials } = require('../src/credentials.cjs');
    const credentials = createCredentials({ dataDirectory: require('node:path').join(__dirname, '..', 'dados') });
    const saved = await credentials.all();
    key = saved.youtubeKey;
    oauth = saved.youtubeOAuth;
    source = 'Credenciais do Cut Clip';
    if (!key && !oauth && saved.youtubeRefreshToken) {
      // Publishing login (Contas) includes youtube.readonly; same refresh the app does before an upload.
      const { createYoutubeAuth } = require('../src/publish/youtube-auth.cjs');
      oauth = await createYoutubeAuth({ credentials }).accessToken();
      source = 'login de publicação do YouTube';
    }
  }
  // API key preferred: a pasted OAuth token expires in about 1 h.
  auth = key ? { 'x-goog-api-key': key } : oauth ? { authorization: 'Bearer ' + oauth } : null;
  if (auth) console.log('Credencial:', key ? 'chave da API' : 'token OAuth', '(' + source + ')');
}

// ---- protobuf (proto2 wire format) ----
function varint(value) {
  const bytes = [];
  let n = BigInt(value);
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n) byte |= 0x80;
    bytes.push(byte);
  } while (n);
  return Buffer.from(bytes);
}

const stringField = (field, text) => {
  const data = Buffer.from(text, 'utf8');
  return Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
};

function decode(buffer) {
  const fields = new Map();
  let offset = 0;
  const readVarint = () => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      const byte = buffer[offset++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return result;
      shift += 7n;
    }
  };
  while (offset < buffer.length) {
    const tag = readVarint();
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    let value;
    if (wire === 0) value = readVarint();
    else if (wire === 2) {
      const length = Number(readVarint());
      value = buffer.subarray(offset, offset + length);
      offset += length;
    } else if (wire === 1) { value = buffer.subarray(offset, offset + 8); offset += 8; }
    else if (wire === 5) { value = buffer.subarray(offset, offset + 4); offset += 4; }
    else throw new Error('Wire type desconhecido: ' + wire);
    if (!fields.has(field)) fields.set(field, []);
    fields.get(field).push(value);
  }
  return fields;
}

const text = (fields, field) => fields.get(field)?.[0]?.toString('utf8');

function parseResponse(buffer) {
  const response = decode(buffer);
  const items = (response.get(1007) ?? []).map(raw => {
    const message = decode(raw);
    const snippet = message.has(2) ? decode(message.get(2)[0]) : new Map();
    return { id: text(message, 101), type: Number(snippet.get(1)?.[0] ?? 0n), publishedAt: text(snippet, 4),
      author: text(snippet, 301), message: text(snippet, 16) };
  });
  return { items, nextPageToken: text(response, 100602), offlineAt: text(response, 2) };
}

// ---- helpers ----
function videoIdFrom(value) {
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) return value;
  const url = new URL(value);
  return url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.split('/').at(-1);
}

async function liveChatId(videoId) {
  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'liveStreamingDetails');
  url.searchParams.set('id', videoId);
  const response = await fetch(url, { headers: auth });
  const data = await response.json();
  if (!response.ok) throw new Error('videos.list HTTP ' + response.status + ': ' + JSON.stringify(data.error?.errors ?? data));
  const chat = data.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
  if (!chat) throw new Error('Esse vídeo não tem chat ao vivo ativo.');
  return chat;
}

function streamOnce(session, chatId, pageToken, stats, deadline) {
  return new Promise(resolve => {
    const body = Buffer.concat([stringField(1, chatId), stringField(100, 'id'), stringField(100, 'snippet'),
      ...(pageToken ? [stringField(99, pageToken)] : [])]);
    const frame = Buffer.concat([Buffer.from([0]), Buffer.alloc(4), body]);
    frame.writeUInt32BE(body.length, 1);
    const request = session.request({ ':method': 'POST', ':path': PATH, 'content-type': 'application/grpc', te: 'trailers', ...auth });
    stats.calls++;
    const opened = Date.now();
    let pending = Buffer.alloc(0);
    let next = pageToken;
    let offline = false;
    const timer = setTimeout(() => request.close(http2.constants.NGHTTP2_CANCEL), Math.max(0, deadline - Date.now()));
    request.on('response', headers => {
      if (headers[':status'] !== 200) console.log('HTTP', headers[':status'], headers['grpc-status'] ?? '', headers['grpc-message'] ?? '');
    });
    request.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 5 && pending.length >= 5 + pending.readUInt32BE(1)) {
        const length = pending.readUInt32BE(1);
        if (pending[0]) throw new Error('Mensagem comprimida não suportada pela sonda.');
        const response = parseResponse(pending.subarray(5, 5 + length));
        pending = pending.subarray(5 + length);
        stats.responses++;
        const texts = response.items.filter(item => item.type === 1);
        stats.messages += texts.length;
        for (const item of texts) {
          const lag = (Date.now() - Date.parse(item.publishedAt)) / 1000;
          if (Number.isFinite(lag)) stats.lags.push(lag);
        }
        if (response.nextPageToken) next = response.nextPageToken;
        if (response.offlineAt) offline = true;
        console.log(new Date().toISOString().slice(11, 19), 'resposta', stats.responses, '|', response.items.length, 'itens,',
          texts.length, 'texto', response.offlineAt ? '| offline ' + response.offlineAt : '');
      }
    });
    request.on('trailers', trailers => {
      stats.lastStatus = trailers['grpc-status'];
      if (trailers['grpc-status'] && trailers['grpc-status'] !== '0') {
        console.log('gRPC status', trailers['grpc-status'], decodeURIComponent(trailers['grpc-message'] ?? ''));
      }
    });
    request.on('error', error => console.log('Erro no stream:', error.message));
    request.on('close', () => {
      clearTimeout(timer);
      console.log('Stream fechado após', Math.round((Date.now() - opened) / 1000), 's');
      resolve({ next, offline, failed: stats.lastStatus && stats.lastStatus !== '0' });
    });
    request.end(frame);
  });
}

async function main() {
  const [target, minutesArg] = process.argv.slice(2);
  await loadAuth();
  if (!auth || !target) {
    console.log('Sem credencial do YouTube: salve uma chave em Credenciais no app, ou defina $env:YT_API_KEY. Passe o id ou link da live.');
    process.exitCode = 1;
    return;
  }
  const minutes = Number(minutesArg) || 30;
  const chatId = await liveChatId(videoIdFrom(target));
  console.log('Chat:', chatId, '| duração:', minutes, 'min');
  const stats = { calls: 0, responses: 0, messages: 0, lags: [], lastStatus: undefined };
  const started = Date.now();
  const deadline = started + minutes * 60000;
  const session = http2.connect(HOST);
  session.on('error', error => console.log('Erro na sessão HTTP/2:', error.message));
  let token;
  while (Date.now() < deadline) {
    const result = await streamOnce(session, chatId, token, stats, deadline);
    token = result.next;
    if (result.offline || result.failed) break;
    if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 1000));
  }
  session.close();
  const lags = stats.lags.sort((a, b) => a - b);
  const elapsed = (Date.now() - started) / 60000;
  console.log('\n--- Resumo ---');
  console.log('Duração:', elapsed.toFixed(1), 'min');
  console.log('Chamadas StreamList abertas:', stats.calls, '(se cobrado por chamada: ' + stats.calls * 5 + ' unidades + 1 do videos.list)');
  console.log('Respostas recebidas:', stats.responses, '| mensagens de texto:', stats.messages);
  if (lags.length) console.log('Atraso da mensagem (s): mediana', lags[Math.floor(lags.length / 2)].toFixed(1), '| p90', lags[Math.floor(lags.length * 0.9)].toFixed(1));
  console.log('Polling atual no mesmo período, a cada 10 s:', Math.round(elapsed * 6) * 5, 'unidades');
  console.log('Confira o consumo real em Google Cloud > APIs > YouTube Data API v3 > Cotas.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
