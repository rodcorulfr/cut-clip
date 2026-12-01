'use strict';

const STORAGE = 'cut-clip-v1';
const MONITOR_SOURCE = 'cut-clip-monitor-source';
const serverMode = location.protocol === 'http:' || location.protocol === 'https:';
const TWITCH = 'https://www.twitch.tv/alanzoka';
const PAGE_NAMES = { home: 'Início', monitor: 'Monitoramento', niches: 'Marcas', queue: 'Fila de cortes', editor: 'Editor de clipes', calendar: 'Publicações', accounts: 'Destinos', credentials: 'Fontes de live', parameters: 'Parâmetros' };
const CREDENTIALS = [
  ['Twitch', [['twitchToken', 'Token de usuário (user:read:chat)'], ['twitchClientId', 'Client ID do app (renovação automática)'],
    ['twitchClientSecret', 'Client Secret do app'], ['twitchRefreshToken', 'Refresh Token']]],
  ['YouTube', [['youtubeKey', 'Chave da API do YouTube'], ['youtubeOAuth', 'Token OAuth de leitura']]],
  ['Kick · receptor externo', [['kickRelay', 'Endereço do receptor'], ['kickKey', 'Chave do receptor']]],
  ['YouTube · publicação no seu canal', [['youtubeClientId', 'Client ID do Google'], ['youtubeClientSecret', 'Client Secret do Google']]],
  ['TikTok · publicação na sua conta', [['tiktokClientKey', 'Client key do TikTok'], ['tiktokClientSecret', 'Client secret do TikTok']]],
  ['Instagram · publicação de Reels', [['instagramToken', 'Token de acesso do Instagram'], ['instagramUserId', 'ID da conta do Instagram'],
    ['instagramAppId', 'App ID do Instagram (opcional)'], ['instagramAppSecret', 'App Secret do Instagram (opcional)'],
    ['instagramRedirectUri', 'URL de redirecionamento (opcional)']]],
];
const INSTAGRAM_GUIDE = {
  title: 'Acesso do Instagram para publicar',
  steps: ['Caminho mais simples (apps novos da Meta): no app CutClip, abra Casos de uso > API do Instagram > API setup with Unified login > 2. Gerar tokens de acesso.',
    'Na linha da conta, clique em Gerar token, copie e cole em "Token de acesso do Instagram". Cole o número embaixo do nome da conta em "ID da conta do Instagram". O resto é opcional.',
    'Caminho antigo, só se o app tiver o login do Instagram:',
    'A conta do Instagram precisa ser Profissional (Criador de conteúdo ou Empresa).',
    'Em developers.facebook.com, crie um app com o caso de uso "API do Instagram com login do Instagram".',
    'Em Configurar login comercial do Instagram, cadastre a URL de redirecionamento http://127.0.0.1:4173/oauth/instagram/callback. Se a Meta só aceitar HTTPS, cadastre uma URL HTTPS sua, preencha o campo opcional aqui com ela e, depois de autorizar, cole no Cut Clip o endereço que aparecer no navegador.',
    'Em Funções do app, adicione a conta do Instagram como testadora e aceite o convite no Instagram (Configurações, Apps e sites).',
    'Copie o App ID e o App Secret do Instagram (não os do Facebook) e cole aqui. Depois clique em Conectar Instagram em Contas.'],
  link: ['Abrir apps da Meta for Developers', 'https://developers.facebook.com/apps'],
};
const INSTAGRAM_STATUS = { enviando: 'Enviando', processando: 'Processando no Instagram', publicado: 'Publicado', falhou: 'Falhou' };
const TIKTOK_GUIDE = {
  title: 'Acesso do TikTok para publicar',
  steps: ['Em developers.tiktok.com, abra o app CutClip e a aba Sandbox (ou Production, depois da auditoria).',
    'Em Credentials, copie o Client key e o Client secret e cole aqui.',
    'No Login Kit, a Redirect URI de Desktop precisa ser http://127.0.0.1:4173/oauth/tiktok/callback.',
    'Em Contas, clique em Conectar TikTok e autorize com a conta cadastrada como usuário de teste.',
    'Até a auditoria do TikTok, os vídeos sobem só como privados.'],
  link: ['Abrir apps do TikTok for Developers', 'https://developers.tiktok.com/apps'],
};
const TIKTOK_STATUS = { enviando: 'Enviando', processando: 'Processando no TikTok', publicado: 'Publicado', falhou: 'Falhou' };
const TIKTOK_PRIVACY = { SELF_ONLY: 'Só eu', MUTUAL_FOLLOW_FRIENDS: 'Amigos', FOLLOWER_OF_CREATOR: 'Seguidores', PUBLIC_TO_EVERYONE: 'Público' };
const GOOGLE_GUIDE = {
  title: 'Acesso do Google para publicar',
  steps: ['No Google Cloud Console, crie um projeto (ex.: Cut Clip).',
    'Em APIs e serviços → Biblioteca, ative a "YouTube Data API v3".',
    'Em Tela de consentimento OAuth, escolha Externo, preencha nome e e-mail e adicione você como usuário. Depois clique em Publicar app (Em produção); em Teste o acesso expira a cada 7 dias.',
    'Em Credenciais → Criar credenciais → ID do cliente OAuth, escolha "App para computador". Copie o Client ID e o Client Secret e cole aqui.',
    'Em Contas, clique em Conectar canal do YouTube e autorize com a conta do canal.',
    'Para publicar vídeos públicos, peça a auditoria da API do YouTube. Até a aprovação, deixe o modo teste ligado: os Shorts sobem privados.'],
  link: ['Abrir credenciais do Google Cloud', 'https://console.cloud.google.com/apis/credentials'],
};
const PUBLISH_STATUS = { planejado: 'Na fila do YouTube', enviando: 'Enviando ao YouTube', agendado: 'Agendado no YouTube', publicado: 'Publicado no YouTube',
  teste: 'Enviado em teste (privado)', cancelado: 'Publicação cancelada', expirado: 'Fora da janela de 30 min', falhou: 'Falha ao publicar', travado: 'Travado como privado',
  privado: 'Tornado privado (limpeza)', excluido: 'Excluído do YouTube (limpeza)' };
const KICK_LOCAL = [['clientId', 'Client ID'], ['clientSecret', 'Client Secret'], ['accessKey', 'Chave do receptor'], ['tunnelToken', 'Token do túnel fixo']];
// Short how-to per credential. Commands come from the official docs (Twitch CLI) or this project's scripts.
const KICK_APP_GUIDE = {
  title: 'Client ID e Client Secret da Kick',
  steps: ['Ative a verificação em duas etapas (2FA) na sua conta da Kick.',
    'Abra Configurações → Developer e crie um app. Copie o Client ID e o Client Secret.',
    'Aqui no Cut Clip, clique em Configurar Kick e cole os dois valores.',
    'No app da Kick, clique em Edit, ligue Enable Webhooks e cole a Webhook URL mostrada nesta tela.'],
  link: ['Abrir configurações de Developer da Kick', 'https://kick.com/settings/developer'],
};
const GUIDES = {
  twitchToken: {
    title: 'Token da Twitch',
    steps: ['Registre um app no console da Twitch com a URL de redirecionamento http://localhost:3000 e copie o Client ID e o Client Secret.',
      'Instale o Twitch CLI pelo Scoop:',
      'Configure o CLI com o seu app:',
      'Gere o token. O navegador abre para você autorizar; copie o valor de "User Access Token" e cole em Adicionar.',
      'O token expira (veja "Expires At"). Quando a conexão falhar, gere outro e use Alterar.'],
    commands: { 1: ['scoop bucket add twitch https://github.com/twitchdev/scoop-bucket.git', 'scoop install twitch-cli'],
      2: ['twitch configure -i SEU_CLIENT_ID -s SEU_CLIENT_SECRET'], 3: ['twitch token -u -s user:read:chat'] },
    link: ['Documentação do comando token', 'https://dev.twitch.tv/docs/cli/token-command/'],
  },
  youtubeKey: {
    title: 'Chave da API do YouTube',
    steps: ['Crie um projeto no Google Cloud Console.', 'Ative a "YouTube Data API v3" na biblioteca de APIs.',
      'Em Credenciais, clique em Criar credenciais → Chave de API e restrinja a chave à YouTube Data API v3.',
      'Copie a chave e cole em Adicionar. A busca automática de lives consome cota da API.'],
    link: ['Abrir credenciais do Google Cloud', 'https://console.cloud.google.com/apis/credentials'],
  },
  youtubeOAuth: {
    title: 'Token OAuth do YouTube',
    steps: ['Prefira a Chave da API: ela não expira e basta para monitorar o chat.',
      'Use este campo só se você já tem um token OAuth de leitura do YouTube gerado por outra ferramenta.'],
    link: ['Guia da YouTube Data API', 'https://developers.google.com/youtube/v3/getting-started'],
  },
  kickRelay: {
    title: 'Endereço do receptor externo da Kick',
    steps: ['Use só se o receptor roda em outro servidor. Com o receptor local, deixe em branco.',
      'Informe o endereço HTTPS público do receptor, sem /webhook/kick.',
      'Para subir o receptor neste computador, rode na pasta do Cut Clip e use http://127.0.0.1:8080:'],
    commands: { 2: ['powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\Iniciar_Receptor_Kick.ps1'] },
  },
  kickKey: {
    title: 'Chave do receptor externo da Kick',
    steps: ['É a mesma chave configurada no receptor (CUT_CLIP_KICK_KEY), com pelo menos 32 caracteres.',
      'O script Iniciar_Receptor_Kick.ps1 gera e mostra a chave. Para gerar uma manualmente, rode na pasta do Cut Clip:'],
    commands: { 1: ['.\\.runtime\\node.exe -p "require(\'node:crypto\').randomBytes(32).toString(\'hex\')"'] },
  },
  youtubeClientId: GOOGLE_GUIDE,
  youtubeClientSecret: GOOGLE_GUIDE,
  tiktokClientKey: TIKTOK_GUIDE,
  tiktokClientSecret: TIKTOK_GUIDE,
  instagramToken: INSTAGRAM_GUIDE,
  instagramUserId: INSTAGRAM_GUIDE,
  instagramAppId: INSTAGRAM_GUIDE,
  instagramAppSecret: INSTAGRAM_GUIDE,
  instagramRedirectUri: INSTAGRAM_GUIDE,
  'kickLocal.clientId': KICK_APP_GUIDE,
  'kickLocal.clientSecret': KICK_APP_GUIDE,
  'kickLocal.accessKey': {
    title: 'Chave do receptor local',
    steps: ['O Cut Clip gera essa chave sozinho ao configurar a Kick. Não é preciso fazer nada.',
      'Use Copiar só se for conectar um receptor externo com a mesma chave.'],
  },
  'kickLocal.tunnelToken': {
    title: 'Token do túnel fixo',
    steps: ['Opcional. Sem ele, o Cut Clip abre um túnel temporário e a Webhook URL muda a cada abertura.',
      'Para um endereço fixo, crie um túnel no Cloudflare com destino http://127.0.0.1:8080 e copie o token do túnel.',
      'Em Configurar Kick, abra "Usar um túnel fixo do Cloudflare" e informe o endereço público e o token.'],
  },
};
let guideCommands = [];
const CREDENTIAL_LABELS = Object.fromEntries([...CREDENTIALS.flatMap(([, fields]) => fields),
  ...KICK_LOCAL.map(([name, label]) => ['kickLocal.' + name, label])]);
const STATUS = { pending: 'Para revisar', approved: 'Aprovado', rejected: 'Descartado' };
const PLATFORMS = ['YouTube Shorts', 'Instagram Reels', 'TikTok'];

// Each value is the simulated number of chat messages in a ten-second window.
const sample = [22, 28, 24, 27, 31, 25, 32, 26, 34, 139, 73, 34, 27, 31, 24, 28,
  28, 34, 30, 112, 64, 31, 26, 29, 24, 28, 31, 29, 36, 167, 80, 34,
  29, 27, 45, 33, 31, 126, 62, 29, 22, 29, 31, 34, 27, 29, 35, 155, 65, 30];

function simulateWindow(data) {
  const index = data.counts.length;
  const count = sample[index % sample.length];
  const peak = CutClipDetector.detectPeak(count, data.counts.slice(-8), data.threshold);
  data.counts.push(count);
  const last = data.clips.at(-1);
  if (!peak || (last && index - last.index < 4)) return;
  data.clips.push({
    id: index + 1,
    index,
    start: Math.max(0, index * 10 - 20),
    end: index * 10 + 10,
    ...peak,
    status: 'pending',
  });
}

function initialState() {
  const data = { counts: [], clips: [], slots: [], accounts: [], liveDecisions: {}, threshold: 3 };
  for (let index = 0; index < 32; index++) simulateWindow(data);
  return data;
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE));
    if (saved && Array.isArray(saved.counts) && Array.isArray(saved.clips) &&
      Array.isArray(saved.slots) && Array.isArray(saved.accounts) && Number.isFinite(saved.threshold)) return { liveDecisions: {}, ...saved };
  } catch { /* A fresh session works even when browser storage is unavailable. */ }
  return initialState();
}

let state = readState();
let revision = 0;
let saveEpoch = 0;
let writes = Promise.resolve();
let live = { status: 'disconnected', stream: null, windows: [], clips: [] };
let ready = !serverMode;
let legacyMonitoring = false;
let nichesUnavailable = false;
let preparation = { sources: [], jobs: [] };
let source = 'demo';
let monitorPlatform = '';
let sourceChosen = false;
let savedSource = '';
try { savedSource = localStorage.getItem(MONITOR_SOURCE) ?? ''; } catch { /* Storage is optional. */ }
const SOURCES = { twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube', vod: 'Live completa' };
let vodImports = [];
let vodUnavailable = true;
const NICHE_RESTART = 'Reinicie o Cut Clip para carregar a versão do servidor com suporte a Marcas.';
const liveSource = clip => clip.source ?? 'twitch';
const channelName = clip => clip?.channel ?? 'Alanzoka';
let niches = [];
let vault = { saved: {}, unavailable: true };
let youtube = { unavailable: true };
let tiktok = { unavailable: true };
let instagram = { unavailable: true };
let publications = [];
// A clip may have records on two accounts (D13): the live one wins over a canceled one.
const publicationFor = clip => {
  const rows = publications.filter(item => item.clip_id === clip.id);
  return rows.find(item => item.status !== 'cancelado') ?? rows[0];
};
const clockTime = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const revealed = new Map();
const hasSaved = name => Boolean(vault.saved[name]?.saved);
const rememberField = () => vault.unavailable ? '' : '<label><input type="checkbox" name="remember" checked> Salvar neste computador</label>';
let selectedNiche = '';
let queueNiche = '';

// Active Brand (D13): picked in the sidebar, every page shows and acts inside it. Principal holds the clips that no
// Brand watches (Twitch/Kick avulsas, simulations, imported VODs) and the accounts connected before Brands existed.
const BRAND_KEY = 'cutclip.brand';
const PRINCIPAL = 'principal';
let brandId = PRINCIPAL;
let brandSaved = false; // without a saved choice, the first Brand with a connected channel becomes the active one
try { brandSaved = Boolean(localStorage.getItem(BRAND_KEY)); brandId = localStorage.getItem(BRAND_KEY) || PRINCIPAL; } catch { /* Storage is optional. */ }
const brandList = () => [{ id: PRINCIPAL, name: 'Principal' }, ...niches.map(profile => ({ id: profile.id, name: profile.name }))];
const brandName = () => brandList().find(item => item.id === brandId)?.name ?? 'Principal';
const brandProfile = () => niches.find(profile => profile.id === brandId);
const clipBrand = clip => live.clipBrands?.[clip?.id] ?? clip?.brandId ?? clip?.profileId ?? PRINCIPAL;
const inBrand = clip => clipBrand(clip) === brandId;
const brandClips = () => allClips().filter(inBrand);
const brandYoutube = () => brandAccounts.find(account => account.brandId === brandId && account.platform === 'youtube');
const youtubeAccountId = () => brandYoutube()?.id ?? 'principal-youtube';
// A publication belongs to the Brand that owns its channel: what went out on ClipCut stays under Principal even if
// the clip later moved to another Brand. Records on a Brand with no channel of its own follow the clip's Brand.
function postBrand(post) {
  const account = brandAccounts.find(item => item.id === post.account_id);
  if (account && account.brandId !== PRINCIPAL) return account.brandId;
  const clip = findClip(post.clip_id);
  const owner = clip ? clipBrand(clip) : PRINCIPAL;
  return brandAccounts.some(item => item.brandId === owner && item.platform === 'youtube') ? PRINCIPAL : owner;
}
const brandPublications = () => publications.filter(post => postBrand(post) === brandId);
// Instagram and TikTok accounts belong to one Brand each (principal-instagram, principal-tiktok keep their ids).
const ownsPlatform = platform => (brandAccounts.find(account => account.id === `principal-${platform}`)?.brandId ?? PRINCIPAL) === brandId;
function renderBrandPicker() {
  const select = document.querySelector('#brand-select');
  if (!select) return;
  if (!brandList().some(item => item.id === brandId) && niches.length) brandId = PRINCIPAL;
  const html = options(brandList().map(item => [item.id, item.name]), brandId);
  if (select.innerHTML !== html) select.innerHTML = html;
  select.value = brandId;
}
function setBrand(id, { quiet = false } = {}) {
  if (id === brandId) return;
  brandId = id;
  try { localStorage.setItem(BRAND_KEY, id); } catch { /* Keep the choice for this session. */ }
  selectedNiche = id === PRINCIPAL ? '' : id;
  queueNiche = '';
  queueChannel = '';
  for (const key of listPages.keys()) listPages.delete(key);
  // The monitor follows the Brand: one of its channels (live first), otherwise the simulation.
  const channels = brandProfile()?.channels ?? [];
  if (!['demo', 'twitch', 'kick'].includes(source) && !channels.some(channel => channel.id === source)) {
    source = channels.find(channelActive)?.id ?? channels[0]?.id ?? 'demo';
  }
  if (!quiet) render();
  void Promise.all([refreshYoutube(), refreshParameters()]).then(() => { if (!dialog.open) render(); });
}
let timer;
let noticeTimer;
let filter = 'pending';
let order = 'score';
const view = document.querySelector('#view');
const dialog = document.querySelector('#dialog');
// Closing a dialog only hides it: the video of the review screen would keep playing out of sight.
// This runs for every way of closing (buttons, Esc, approve, reject).
dialog.addEventListener('close', () => {
  for (const media of dialog.querySelectorAll('video, audio')) {
    media.pause();
    media.removeAttribute('src');
    media.load();
  }
});
const notice = document.querySelector('#notice');
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const time = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium' });
const brasilia = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });
const brasiliaShort = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

function pickedAt(clip) {
  const timestamp = Date.parse(clip.pickedAt ?? clip.detectedAt);
  return Number.isFinite(timestamp) ? 'Capturado em ' + brasilia.format(timestamp) + ' (Brasília)' : '';
}

function preparedAt(job) {
  const timestamp = Date.parse(job?.preparedAt);
  return Number.isFinite(timestamp) ? 'Vídeo gerado em ' + brasilia.format(timestamp) + ' (Brasília)' : '';
}

function allClips() {
  const liveClips = live.clips.map(clip => ({ ...clip, status: state.liveDecisions[clip.id] ?? 'pending' }));
  return [...state.clips, ...liveClips];
}

function findClip(id) {
  return allClips().find(clip => clip.id === id);
}

function prepFor(clip) {
  return preparation.jobs.find(job => job.clipId === clip.id);
}

// While a clip is prepared again, its previous version stays watchable.
function watchable(clip) {
  const job = prepFor(clip);
  if (job?.mediaRemoved) return { ...job, status: 'removed' };
  if (!job || job.status === 'ready' || !job.previous?.publication) return job;
  return { ...job, status: 'ready', publication: job.previous.publication, preparedAt: job.previous.preparedAt, refreshing: job.status };
}

function ordering(a, b) {
  const tier = clip => prepFor(clip)?.status === 'ready' ? 3 : clip.manual ? 2 : clip.detectedAt ? 1 : 0;
  const hook = clip => prepFor(clip)?.publication?.hook ? 1 : 0;
  return tier(b) - tier(a) || (order === 'score' ? hook(b) - hook(a) || b.score - a.score : 0) || b.index - a.index;
}

async function api(route, method = 'GET', payload) {
  const response = await fetch(`/api/${route}`, {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: method === 'GET' ? AbortSignal.timeout(5000) : undefined,
  }).catch(() => { throw new Error('O servidor local não respondeu.'); });
  const result = await response.json().catch(() => null);
  if ((!response.ok && response.status !== 409) || result === null) {
    const error = new Error(result?.error ?? `Resposta inesperada do servidor (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return { result, conflict: response.status === 409 };
}

async function monitoringStatus(method = 'GET') {
  try {
    const { result } = await api('monitoring', method);
    legacyMonitoring = false;
    return result;
  } catch (error) {
    if (error.status !== 404) throw error;
    const { result } = await api('twitch', method);
    legacyMonitoring = true;
    return { ...result, source: 'twitch' };
  }
}

function escapeHtml(value) {
  const span = document.createElement('span');
  span.textContent = String(value);
  return span.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function clock(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  return [hours, minutes, remainder].map(value => String(value).padStart(2, '0')).join(':');
}

function skeleton() {
  const kpi = '<div class="sk sk-kpi"></div>';
  return `<div class="sk-page" aria-hidden="true">
    <div class="sk sk-title"></div><div class="sk sk-subtitle"></div>
    <div class="sk-kpis">${kpi.repeat(4)}</div>
    <div class="sk sk-panel"></div><div class="sk sk-panel"></div>
  </div><p class="visually-hidden" role="status">Abrindo o espaço de trabalho…</p>`;
}

function tell(message, tone = 'info') {
  notice.textContent = message;
  notice.dataset.tone = tone;
  notice.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, tone === 'error' ? 6000 : 3600);
}

function save(message) {
  if (serverMode) {
    const data = structuredClone(state);
    const epoch = saveEpoch;
    writes = writes.then(async () => {
      if (epoch !== saveEpoch) return;
      const { result, conflict } = await api('state', 'PUT', { revision, data });
      revision = result.revision;
      if (conflict) {
        saveEpoch++;
        state = result.data ?? initialState();
        if (dialog.open) dialog.close();
        render();
        return tell('Outra janela alterou os dados. O painel foi atualizado. Repita a última ação.', 'error');
      }
      if (message) tell(message, 'success');
    }).catch(() => tell('Alteração pendente. Verifique o aplicativo local antes de fechar esta janela.', 'error'));
    return;
  }
  try {
    localStorage.setItem(STORAGE, JSON.stringify(state));
    if (message) tell(message, 'success');
  } catch {
    tell('O armazenamento do navegador está indisponível. As alterações valem nesta sessão.', 'error');
  }
}

function heading(title, subtitle, action = '') {
  return `<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}

function kickSetupPanel() {
  const kick = live.kickLocal;
  if (!kick) return '';
  // The receiver lives in Fontes de live; here only a one-line alert when it needs attention.
  const problem = kick.error ?? (kick.state === 'unconfigured' ? 'Receptor da Kick não configurado.' : '');
  return problem ? `<p class="panel error" role="alert">${escapeHtml(problem)} <a href="#credentials">Abrir Fontes de live →</a></p>` : '';
}

function kickReceiverFields(relayName, keyName, required, address = '') {
  const local = live.kickLocal?.relayReady;
  const saved = hasSaved('kickRelay') && hasSaved('kickKey');
  const need = required && !local && !saved ? 'required' : '';
  const hint = saved ? ' placeholder="Usar o salvo neste computador"' : '';
  const fields = `<label>Endereço do receptor da Kick<input type="url" name="${relayName}" value="${saved ? '' : escapeHtml(address)}" ${need}${hint}></label>
    <label>Chave do receptor da Kick<input type="password" name="${keyName}" autocomplete="off" spellcheck="false" ${need}${hint}></label>`;
  return local ? `<label><input type="checkbox" name="useLocalKick" checked> Usar receptor local da Kick</label>
    <details><summary>Usar outro receptor</summary>${fields}</details>` : fields;
}

function chooseMonitorSource(value) {
  source = value;
  sourceChosen = true;
  savedSource = value;
  try { localStorage.setItem(MONITOR_SOURCE, value); } catch { /* Keep the selection for this session. */ }
}

function clipRow(clip) {
  const job = prepFor(clip);
  const title = job?.publication?.youtube.title ?? clip.title ?? 'Pico de atividade no chat';
  const detail = clip.manual ? 'Marcado para revisão' : `${clip.detectedAt ? `${SOURCES[liveSource(clip)]} · ${channelName(clip)}` : 'Simulação'} · ${number.format(clip.ratio)}× o ritmo habitual`;
  const progress = { capturing: 'Capturando o trecho da live', queued: 'Na fila de preparação', working: `Em ${job?.stage}`, failed: 'Preparação precisa de atenção', ready: 'Vídeo pronto' };
  const post = publicationFor(clip);
  const media = clip.detectedAt ? ` · ${progress[job?.status] ?? 'Aguardando gravação'}` : '';
  const youtubeBadge = post ? `<p class="publish publish-${post.status}">${escapeHtml(PUBLISH_STATUS[post.status] ?? post.status)}${post.slot_at && ['planejado', 'enviando', 'agendado', 'publicado'].includes(post.status) ? ' · ' + clockTime.format(post.slot_at) : ''}</p>` : '';
  return `<article class="item row">
    <div class="item-copy"><div class="identifier">${clock(clip.start)} – ${clock(clip.end)}</div>
    <h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)} · ${STATUS[clip.status]}${escapeHtml(media)}</p>
    ${[pickedAt(clip), preparedAt(job)].filter(Boolean).map(stamp => `<p>${escapeHtml(stamp)}</p>`).join('')}${youtubeBadge}</div>
    <div class="actions">${clip.manual ? '' : `<span class="score" aria-label="Prioridade ${clip.score} de 100">${clip.score}<small>Prioridade</small></span>`}
    <button ${job?.status === 'ready' ? 'class="primary"' : ''} data-action="review" data-id="${clip.id}">${job?.status === 'ready' ? 'Assistir e revisar' : clip.detectedAt ? 'Ver momento' : 'Revisar'}</button></div>
  </article>`;
}

// Channel picker: one card per niche channel (live first) with platform chips, instead of a long select.
function monitorPicker(nicheSources) {
  const rank = item => ({ live: 0, waiting: 1, error: 2, offline: 3 })[item.metrics.state] ?? 4;
  const all = nicheSources.map(item => ({ ...item, metrics: channelMetrics(item.channel) }))
    .sort((a, b) => rank(a) - rank(b) || (Number(b.channel.stream?.viewer_count) || 0) - (Number(a.channel.stream?.viewer_count) || 0));
  const shown = all.filter(item => !monitorPlatform || item.channel.platform === monitorPlatform);
  const chips = [['all', 'Todos', all.length], ...['twitch', 'kick', 'youtube'].map(key => [key, SOURCES[key], all.filter(item => item.channel.platform === key).length])]
    .filter(([key, , total]) => key === 'all' || total)
    .map(([key, label, total]) => {
      const live = key === 'all' ? all.filter(item => item.metrics.live).length : all.filter(item => item.channel.platform === key && item.metrics.live).length;
      const pressed = (monitorPlatform || 'all') === key;
      return `<button type="button" class="chip-filter ${key !== 'all' ? 'chip-' + key : ''}" aria-pressed="${pressed}" data-action="monitor-platform" data-id="${key}">
        ${label} <span>${total}</span>${live ? `<b class="chip-live">${live} ao vivo</b>` : ''}</button>`;
    }).join('');
  const card = ({ profile, channel, metrics }) => {
    const name = channel.stream?.channel ?? channel.target.label;
    const image = metrics.live ? previewImage(channel.stream) : '';
    const viewers = Number(channel.stream?.viewer_count);
    const status = metrics.live ? (Number.isFinite(viewers) && viewers > 0 ? `${number.format(viewers)} espectadores` : 'Ao vivo') : CHANNEL_STATES[metrics.state];
    return `<button type="button" class="pick-card state-${metrics.state}" aria-pressed="${channel.id === source}" data-action="monitor-pick" data-id="${escapeHtml(channel.id)}">
      <span class="pick-thumb">${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` :
        `<span class="preview-fallback platform-${channel.platform}"><span>${escapeHtml(name.replace(/^@/, '')[0]?.toUpperCase() ?? '?')}</span></span>`}
        <span class="tag tag-${channel.platform}">${SOURCES[channel.platform]}</span>${metrics.live ? '<span class="pick-live"><i class="pulse"></i>AO VIVO</span>' : ''}</span>
      <span class="pick-body"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(profile.name)} · ${escapeHtml(status)}</small>
      ${metrics.ready ? `<small class="pick-ready">${metrics.ready} para revisar</small>` : ''}</span></button>`;
  };
  const extra = [['demo', 'Simulação'], ['twitch', 'Twitch avulsa'], ['kick', 'Kick avulsa']]
    .map(([key, label]) => `<button type="button" class="ghost" aria-pressed="${source === key}" data-action="monitor-pick" data-id="${key}">${label}</button>`).join('');
  return `<section class="monitor-picker" aria-label="Escolher canal">
    ${all.length ? `<div class="chip-row" role="toolbar" aria-label="Filtrar por plataforma">${chips}</div>
    <div class="pick-grid">${shown.filter(item => item.metrics.state !== 'offline').map(card).join('') ||
      '<p class="pick-none">Nenhum canal conectado nesta plataforma.</p>'}</div>
    ${shown.some(item => item.metrics.state === 'offline') ? `<div class="pick-offline"><span>Desconectados</span>${shown.filter(item => item.metrics.state === 'offline')
      .map(({ channel }) => `<button type="button" class="pick-mini" aria-pressed="${channel.id === source}" data-action="monitor-pick" data-id="${escapeHtml(channel.id)}">
        <i class="dot-${channel.platform}"></i>${escapeHtml(channel.stream?.channel ?? channel.target.label)}</button>`).join('')}</div>` : ''}` :
    '<div class="empty"><p>Nenhum canal cadastrado. Crie uma Marca e adicione canais da Twitch, Kick ou YouTube.</p><a class="button primary" href="#niches">Ir para Marcas</a></div>'}
    <div class="picker-extra"><span>Outras fontes</span>${extra}</div></section>`;
}

function monitorPage() {
  // Only the active Brand's channels; Principal keeps the loose Twitch/Kick sources and the simulation.
  const nicheSources = niches.filter(profile => profile.id === brandId).flatMap(profile => profile.channels.map(channel => ({ profile, channel })));
  const nicheSource = nicheSources.find(item => item.channel.id === source);
  const nicheChannel = nicheSource?.channel;
  const isLive = source !== 'demo';
  const platformKey = nicheChannel?.platform ?? source;
  const isKick = platformKey === 'kick';
  const selected = nicheChannel ?? (live.source === source ? live : { status: 'disconnected' });
  const platform = SOURCES[platformKey] ?? 'Twitch';
  const channel = nicheChannel ? selected.stream?.channel || nicheChannel.target.label :
    isKick ? selected.channel ?? live.kickConfig?.channel ?? 'Escolha um canal' : 'Alanzoka';
  const channelUrl = nicheChannel?.target.url ?? (isKick
    ? 'https://kick.com/' + encodeURIComponent(selected.channel ?? live.kickConfig?.channel ?? '') : TWITCH);
  const sourceWindows = nicheChannel ? nicheChannel.windows ?? [] : live.windows.filter(window => liveSource(window) === source);
  const latestStream = selected.stream?.id ?? sourceWindows.at(-1)?.streamId;
  const windows = nicheChannel ? sourceWindows : sourceWindows.filter(window => window.streamId === latestStream).slice(-32);
  const historical = nicheChannel && windows.length && windows.at(-1).streamId !== selected.stream?.id;
  const counts = isLive ? windows.map(window => window.count) : state.counts.slice(-32);
  const clips = allClips().filter(clip => nicheChannel ? clip.channelId === nicheChannel.id :
    isLive ? clip.detectedAt && !clip.profileId && liveSource(clip) === source : !clip.detectedAt);
  const reviewable = clips.filter(clip => clip.status === 'pending' && (!isLive || prepFor(clip)?.status === 'ready'));
  // Green bars become clips only after capture and preparation (a few minutes); say so instead of showing nothing.
  const preparing = isLive ? clips.filter(clip => ['capturing', 'queued', 'working'].includes(prepFor(clip)?.status)).length : 0;
  const failed = isLive ? clips.filter(clip => clip.status === 'pending' && prepFor(clip)?.status === 'failed').length : 0;
  const pipeline = [preparing ? `${preparing} ${preparing === 1 ? 'pico sendo preparado' : 'picos sendo preparados'}` : '',
    failed ? `${failed} ${failed === 1 ? 'pico falhou' : 'picos falharam'} na preparação` : ''].filter(Boolean).join(' · ');
  const recent = reviewable.sort(ordering).slice(0, 3);
  const detected = new Set(clips.map(clip => clip.index));
  const limit = Math.max(...counts, 1);
  const offset = state.counts.length - counts.length;
  const bars = counts.map((count, index) => {
    const timestamp = isLive ? time.format(windows[index].start) : clock((offset + index) * 10);
    const peak = isLive ? windows[index].peak : detected.has(offset + index);
    return `<span class="bar ${peak ? 'peak' : ''}" style="height:${count / limit * 100}%" title="${timestamp} · ${count} mensagens"></span>`;
  }).join('');
  const labels = isLive && windows.length ? [time.format(windows[0].start), time.format(windows.at(-1).end)] : [clock(offset * 10), clock(state.counts.length * 10)];
  const category = isLive ? selected.stream?.game_name || `Monitoramento ${platform}` : 'Grand Theft Auto VI · Cenário de teste';
  const liveLabels = { disconnected: 'Desconectado', connecting: 'Conectando', reconnecting: 'Reconectando', error: 'Falha na conexão', connected: selected.stream ? 'Ao vivo' : 'Conectado · Offline' };
  const active = isLive ? selected.status === 'connected' && selected.stream : timer;
  const mainAction = nicheSource ? `<a class="button" href="#niches/${nicheSource.profile.id}" data-action="monitor-niche" data-id="${nicheSource.profile.id}">Gerenciar na Marca</a>` :
    isLive ? channelActive(selected) ?
    '<button data-action="disconnect">Desconectar</button>' : `<button class="primary" data-action="connect"${isKick && legacyMonitoring ? ' disabled' : ''}>Conectar ${platform}</button>` :
    `<button class="primary" data-action="simulate">${timer ? 'Pausar' : 'Iniciar simulação'}</button>`;
  view.innerHTML = heading('Monitoramento', 'Acompanhe o chat e encontre momentos para revisar.',
    '<button data-action="settings">⚙ Configurar detector</button>') + `
    ${serverMode ? monitorPicker(nicheSources) : ''}
    <section class="hero" aria-label="Canal monitorado"><div class="source"><div class="avatar" aria-hidden="true">${nicheChannel ? platform[0] : isKick ? 'K' : 'A'}</div>
    <div><div class="platform">${platform.toUpperCase()}</div><h2>${escapeHtml(channel)}</h2><p>${escapeHtml(category)}</p></div></div>
    <div class="actions"><span class="status ${active ? '' : 'neutral'}"><i class="dot ${active ? '' : 'off'}"></i>${isLive ? liveLabels[selected.status] : timer ? 'Simulando' : 'Simulação pausada'}</span>
    <a class="button ghost" href="${escapeHtml(channelUrl)}" target="_blank" rel="noopener noreferrer" title="Abre o canal no site da ${platform}">Ver no site ↗</a>
    ${mainAction}</div></section>
    ${isKick ? kickSetupPanel() : ''}
    ${isKick && !nicheChannel && legacyMonitoring ? '<p class="panel" role="status">Reinicie o Cut Clip para carregar a versão do servidor com suporte à Kick.</p>' : ''}
    ${isLive && selected.error ? `<p class="panel error" role="alert">${escapeHtml(selected.error)}</p>` : ''}
    ${isKick && selected.status === 'connected' ? `<p role="status">${selected.chat === 'receiving' ? 'Chat da Kick recebendo mensagens.' : 'Aguardando mensagens do webhook da Kick.'}</p>` : ''}
    ${isLive && selected.capture?.message ? `<p class="panel" role="status">${escapeHtml(selected.capture.message)}</p>` : ''}
    ${isLive && selected.capture?.state === 'recording' ? '<p role="status">Captura automática ativa. Os picos são preparados na Fila de cortes.</p>' : ''}
    ${isLive && selected.capture?.state === 'starting' ? '<p role="status">Iniciando o buffer de vídeo da live.</p>' : ''}
    ${isLive && live.whisperModel === false ? '<p class="panel" role="status">Execute scripts\\Configurar_Captura_Twitch.cmd na pasta do Cut Clip para instalar o modelo de legendas.</p>' : ''}
    <div class="metrics"><div class="metric"><p>${historical ? 'Mensagens na última janela registrada' : 'Mensagens na última janela'}</p><strong>${counts.at(-1) ?? 0}</strong></div>
    <div class="metric"><p>Momentos detectados</p><strong>${clips.length}</strong></div>
    <div class="metric"><p>Para revisar</p><strong>${reviewable.length}</strong></div></div>
    <section class="panel"><div class="section-head"><div><h2>Atividade do chat</h2><p>${historical
      ? 'Última atividade registrada em ' + brasilia.format(windows.at(-1).end) + ' (Brasília)'
      : 'Mensagens por intervalo de 10 segundos'}</p></div>
    <div class="legend"><i class="dot"></i>Chat &nbsp; <i class="dot peak"></i>Pico detectado</div></div>
    ${counts.length ? `<div class="chart" role="img" aria-label="Atividade do chat, com ${counts.length} intervalos. Pico de ${limit} mensagens.">${bars}</div>
    <div class="chart-labels"><span>${labels[0]}</span><span>${labels[1]}</span></div>` :
      `<p class="empty">${selected.stream ? 'Aguardando a primeira janela de mensagens do chat.' : 'As janelas aparecem enquanto o canal estiver ao vivo.'}</p>`}</section>
    <section><div class="section-head"><h2>Próximos cortes para revisar</h2><a class="text-button" href="#queue"${nicheSource ? ` data-action="monitor-queue" data-id="${nicheSource.profile.id}"` : ''}>Ver fila →</a></div>
    ${pipeline ? `<p role="status" class="pipeline">${escapeHtml(pipeline)}. ${failed ? 'Veja o motivo na Fila de cortes, filtro Para revisar.' : 'Eles aparecem aqui quando o vídeo ficar pronto.'}</p>` : ''}
    <div class="list">${recent.length ? recent.map(clipRow).join('') : '<p class="empty">Nenhum corte aguardando revisão.</p>'}</div></section>`;
}

function options(entries, current) {
  return entries.map(([value, label]) => `<option value="${escapeHtml(value)}" ${String(current) === String(value) ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

const cameraOptions = [['auto', 'Detectar automaticamente'], ['bottom-left', 'Inferior esquerda'],
  ['bottom-right', 'Inferior direita'], ['top-left', 'Superior esquerda'], ['top-right', 'Superior direita']];

function ago(timestamp) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  return date.format(timestamp);
}

// Kanban card shared by the queue and the publishing board.
function kanbanCard(clip, actions) {
  const job = prepFor(clip);
  const shown = watchable(clip);
  const post = publicationFor(clip);
  const title = shown?.publication?.youtube?.title ?? clip.title ?? 'Pico de atividade no chat';
  const progress = { capturing: 'Capturando a live', queued: 'Na fila de preparação', working: `Em ${job?.stage ?? 'preparação'}`,
    failed: 'Preparação falhou', ready: 'Vídeo pronto' };
  const refreshing = shown?.refreshing ? (job.status === 'working' ? `Atualizando: ${job.stage}` : 'Na fila para atualizar') : '';
  const state = clip.detectedAt ? refreshing || progress[job?.status] || 'Aguardando gravação' : 'Simulação';
  const captured = Date.parse(clip.pickedAt ?? clip.detectedAt);
  const failed = job?.status === 'failed';
  // A reserved Short that YouTube has not accepted yet: show why and when the next try happens.
  const waiting = post?.status === 'planejado' && post.error;
  const retryAt = post?.payload?.retryAt;
  const waitingText = waiting ? `Ainda não foi enviado ao YouTube (tentativa ${post.attempts}): ${post.error}${retryAt > Date.now() ? ` Nova tentativa às ${brasiliaShort.format(retryAt).slice(-5)}.` : ''}` : '';
  const error = failed ? job.error : ['falhou', 'expirado', 'travado'].includes(post?.status) ? post.error : post?.cleanup ? `Candidato à limpeza: ${post.cleanup}` : waitingText;
  const when = post?.slot_at ? brasiliaShort.format(post.slot_at) : '';
  const whenLabel = { publicado: 'Publicado em', cancelado: 'Era para' }[post?.status] ?? (['falhou', 'expirado', 'travado'].includes(post?.status) ? 'Previsto para' : 'Publica em');
  // The length shown is the version reserved for YouTube: the long one (61 s to 3 min) when the user chose it.
  const longVersion = post?.payload?.version === 'longo';
  const duration = longVersion ? shown?.publication?.duration : shown?.publication?.short?.duration;
  const statusText = post ? (waiting ? 'Reservado, envio pendente' : PUBLISH_STATUS[post.status] ?? post.status) : state;
  // Scene preview: one frame of the finished video (served as capa.jpg), with channel, score and length over it.
  const coverReady = shown?.status === 'ready' || Boolean(shown?.publication);
  const stamp = encodeURIComponent(shown?.preparedAt ?? job?.updatedAt ?? '');
  const length = Number.isFinite(duration) ? `${Math.round(duration)} s` : clock(clip.end - clip.start);
  return `<article class="card ${failed || error ? 'card-error' : ''}">
    <div class="card-cover">${coverReady ? `<img src="/api/preparation/${encodeURIComponent(clip.id)}/capa.jpg?v=${stamp}" alt="" loading="lazy">` : ''}
      <div class="card-top"><span class="tag tag-${liveSource(clip)}">${escapeHtml(channelName(clip))}</span>
      ${clip.manual ? '' : `<span class="card-score" title="${escapeHtml(`Nota ${clip.score} de 100${Number.isFinite(clip.ratio) ? ` · ${number.format(clip.ratio)}× a média do chat` : ''}`)}">Nota ${clip.score}</span>`}</div>
      <span class="card-length">${escapeHtml(length)}</span></div>
    <h3>${escapeHtml(title.replace(/ \| [^|]+$/, ''))}</h3>
    ${when ? `<p class="card-when" title="Horário de Brasília"><span>${whenLabel}</span> <b>${escapeHtml(when)}</b></p>` : ''}
    <p class="card-meta" title="${escapeHtml(`${statusText} · ${clip.detectedAt ? 'Live' : 'Simulação'} ${clock(clip.start)} – ${clock(clip.end)}${Number.isFinite(captured) ? ` · capturado ${brasilia.format(captured)}` : ''}`)}"><span class="card-live">${clip.detectedAt ? 'Live' : 'Simulação'} ${clock(clip.start)}</span>${Number.isFinite(duration) ? ` · ${Math.round(duration)} s` : ` · ${clock(clip.end - clip.start)}`}${Number.isFinite(captured) ? ` · ${ago(captured)}` : ''}<br>${escapeHtml(statusText)}</p>
    ${Number.isFinite(post?.payload?.views) ? `<p class="card-views"><b>${number.format(post.payload.views)}</b> visualizações${post.payload.likes ? ` · <b>${number.format(post.payload.likes)}</b> curtidas` : ''}</p>` : ''}
    ${error ? `<p class="card-error-text">${escapeHtml(error)}</p>` : ''}
    <div class="card-actions">${actions}</div></article>`;
}

function kanbanColumn(title, cards, empty, tone = '') {
  return `<section class="column ${tone}"><header><h2>${title}</h2><span>${cards.length}</span></header>
    <div class="column-cards">${cards.length ? cards.join('') : `<p class="column-empty">${empty}</p>`}</div></section>`;
}

// A clip leaves "Aprovado" once it is on its way to YouTube; it then lives on the publishing board.
const onYoutube = clip => ['planejado', 'enviando', 'agendado', 'teste', 'publicado', 'falhou', 'expirado', 'travado'].includes(publicationFor(clip)?.status);

// A cover that fails to load (no video yet) leaves the styled placeholder instead of a broken image icon.
// Inline onerror handlers are blocked by the panel's Content-Security-Policy, so this listens in the capture phase.
document.addEventListener('error', event => { if (event.target?.closest?.('.card-cover')) event.target.remove(); }, true);

// Pagination shared by long lists: each list keeps its own page across the panel's periodic re-renders.
const listPages = new Map();
const PAGE_SIZES = [10, 20, 50];
let pageSize = 20;
try { pageSize = PAGE_SIZES.includes(Number(localStorage.getItem('cutclip.pageSize'))) ? Number(localStorage.getItem('cutclip.pageSize')) : 20; } catch { /* Storage is optional. */ }
function paginate(key, items) {
  const size = pageSize;
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(listPages.get(key) ?? 1, pages);
  listPages.set(key, page);
  const slice = items.slice((page - 1) * size, page * size);
  const sizes = `<label class="pager-size">Mostrar<select data-page-size>${PAGE_SIZES.map(value => `<option value="${value}"${value === size ? ' selected' : ''}>${value}</option>`).join('')}</select>por página</label>`;
  if (items.length <= PAGE_SIZES[0]) return { slice, pager: '' };
  if (pages === 1) return { slice, pager: `<nav class="pager" aria-label="Paginação"><span class="pager-info">${items.length} itens</span>${sizes}</nav>` };
  const button = (target, label, extra = '') => `<button type="button" class="pager-btn${target === page ? ' is-current' : ''}" data-action="list-page" data-id="${key}:${target}"
    ${target < 1 || target > pages ? 'disabled' : ''}${target === page ? ' aria-current="page"' : ''} ${extra}>${label}</button>`;
  // Window of pages around the current one, with first and last always reachable.
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
  const parts = numbers.map((n, index) => (index && n - numbers[index - 1] > 1 ? '<span class="pager-gap">…</span>' : '') + button(n, n));
  const from = (page - 1) * size + 1;
  const pager = `<nav class="pager" aria-label="Paginação"><span class="pager-info">${from}–${from + slice.length - 1} de ${items.length}</span>
    ${sizes}<div class="pager-buttons">${button(page - 1, '‹', 'aria-label="Página anterior"')}${parts.join('')}${button(page + 1, '›', 'aria-label="Próxima página"')}</div></nav>`;
  return { slice, pager };
}

let queueChannel = '';
let queueTab = 'review';

function queuePage() {
  // Only the active Brand's clips and streamers (D13).
  const pool = (brandProfile()?.channels ?? []).map(channel => [channel.id, `${channel.target.label} · ${SOURCES[channel.platform]}`]);
  if (queueChannel && !pool.some(([id]) => id === queueChannel)) queueChannel = '';
  const clips = brandClips().filter(clip => !queueChannel || clip.channelId === queueChannel).sort(ordering);
  const streamerFilter = pool.length ? `<label>Streamer<select id="queue-channel">${options([['', 'Todos da Marca'], ...pool], queueChannel)}</select></label>` : '';
  const review = id => `<button data-action="review" data-id="${id}">${watchable(findClip(id))?.status === 'ready' ? 'Assistir' : 'Ver'}</button>`;
  const rejectIcon = id => `<button class="no icon-button" data-action="quick-reject" data-id="${id}" title="Reprovar" aria-label="Reprovar">✕</button>`;
  const retry = clip => prepFor(clip)?.status === 'failed' ? `<button data-action="retry-preparation" data-id="${clip.id}">Tentar de novo</button>` : '';
  const pendingActions = clip => `${review(clip.id)}${retry(clip)}<button class="ok" data-action="quick-approve" data-id="${clip.id}" title="Aprovar">Aprovar</button>
     ${rejectIcon(clip.id)}`;
  // Clips whose texts the user edited wait in their own column: they are on the way to being published.
  const isEdited = clip => Boolean(prepFor(clip)?.edited);
  // Only clips with a finished video can be reviewed; the rest wait in Preparando.
  const isReady = clip => !clip.detectedAt || prepFor(clip)?.status === 'ready';
  const open = clips.filter(clip => clip.status === 'pending' && !onYoutube(clip));
  const waiting = open.filter(isReady);
  const stage = { queued: 'Na fila de preparação', working: 'Gerando o vídeo', capturing: 'Capturando o vídeo da live', failed: 'A preparação falhou' };
  const preparing = open.filter(clip => !isReady(clip)).map(clip => {
    const job = prepFor(clip);
    const label = job?.status === 'working' && job.stage ? `Gerando: ${job.stage}` : stage[job?.status] ?? 'Aguardando a gravação';
    const actions = job?.status === 'failed'
      ? `${review(clip.id)}${retry(clip)}${rejectIcon(clip.id)}`
      : `<span class="card-countdown">${escapeHtml(label)}${isEdited(clip) ? ' · texto editado' : ''}</span>`;
    return kanbanCard(clip, actions);
  });
  const pending = waiting.filter(clip => !isEdited(clip)).map(clip => kanbanCard(clip, pendingActions(clip)));
  const edited = waiting.filter(isEdited).map(clip => kanbanCard(clip,
    `${pendingActions(clip)}<button data-action="edit-texts" data-id="${clip.id}" title="Editar título, descrição e texto do vídeo">Editar</button>`));
  const approved = clips.filter(clip => clip.status === 'approved' && !onYoutube(clip)).map(clip => kanbanCard(clip,
    `${review(clip.id)}${retry(clip)}${youtube.connected && Number.isFinite(prepFor(clip)?.publication?.short?.duration)
      ? `<button class="primary" data-action="publish-now" data-id="${clip.id}">Publicar</button><button data-action="publish-at" data-id="${clip.id}">Agendar</button>` : ''}
     <button data-action="quick-restore" data-id="${clip.id}" title="Voltar para Revisar">Voltar</button>`));
  const rejected = clips.filter(clip => clip.status === 'rejected').slice(0, 40).map(clip => {
    const at = Date.parse(state.rejectedAt?.[clip.id]);
    const left = Number.isFinite(at) ? Math.max(0, Math.ceil((at + 10 * 60000 - Date.now()) / 60000)) : null;
    const note = left === null ? '' : `<span class="card-countdown is-danger">${left ? `Excluído em ${left} min` : 'Excluindo...'}</span>`;
    return kanbanCard(clip, `${review(clip.id)}<button data-action="quick-restore" data-id="${clip.id}">Restaurar</button>${note}`);
  });
  const stale = job => !Number.isFinite(job.publication?.short?.duration) || job.publication?.screen?.kind === 'chat';
  const outdated = brandClips().filter(clip => clip.status !== 'rejected' && prepFor(clip)?.status === 'ready' && stale(prepFor(clip))).length;
  // One stage at a time: tabs with counts instead of five crowded columns side by side.
  const stages = [['review', 'Revisar', pending, 'Nenhum corte pronto para revisar.', ''], ['preparing', 'Preparando', preparing, 'Nada sendo preparado.', 'column-wait'],
    ['edited', 'Editado', edited, 'Cortes com textos editados aparecem aqui.', 'column-edit'],
    ['approved', 'Aprovado', approved, 'Cortes aprovados sem horário. Publique ou agende daqui.', 'column-ok'], ['rejected', 'Reprovado', rejected, 'Nenhum corte reprovado.', 'column-no']];
  const more = [serverMode && niches.length ? `<button data-action="move-brand" title="Passa os cortes desta Marca para outra; os próximos envios vão para o canal dela">Mover cortes para outra Marca</button>` : '',
    `<button data-action="redo-all" title="Prepara de novo todos os cortes que ainda têm a gravação; os que falharam sem gravação são excluídos">Reprocessar todos</button>`,
    outdated ? `<button data-action="refresh-format" title="Gera de novo com o gancho novo e a versão curta">Atualizar ${outdated} para o novo formato</button>` : '',
    serverMode && live.clips.length ? '<button data-action="add-recording">Importar gravação de um pico</button>' : '',
    '<a class="button" href="#calendar">Ver publicações</a>'].filter(Boolean).join('');
  const destination = brandYoutube()?.status?.channel?.title ?? brandAccounts.find(item => item.id === 'principal-youtube')?.status?.channel?.title;
  view.innerHTML = heading('Fila de cortes', `Cortes da Marca ${escapeHtml(brandName())}.${destination ? ` Publicação no YouTube: ${escapeHtml(destination)}.` : ''}`,
    `<div class="actions"><details class="menu"><summary class="button">Mais ações</summary><div class="menu-list">${more}</div></details>
    ${serverMode && !vodUnavailable ? '<button class="primary" data-action="vod-import">Importar live completa</button>' : ''}</div>`) + `
    ${vodPanel()}
    <div class="queue-bar"><div class="tabs" role="tablist" aria-label="Etapas da fila">${stages.map(([key, label, cards]) =>
      `<button type="button" role="tab" class="tab" aria-selected="${queueTab === key}" data-action="queue-tab" data-id="${key}">${label}<span>${cards.length}</span></button>`).join('')}</div>
    <div class="filters">${streamerFilter}
    <label>Ordenar<select id="order">${options([['score', 'Prioridade'], ['latest', 'Mais recentes']], order)}</select></label></div></div>
    ${stages.map(([key, label, cards, empty, tone]) => {
      // Only the visible stage is paginated; hidden stages keep their full list for the tests and accessibility tree.
      const { slice, pager } = queueTab === key ? paginate('queue-' + key, cards) : { slice: cards, pager: '' };
      return `<div class="stage" role="tabpanel" data-list="queue-${key}"${queueTab === key ? '' : ' hidden'}>${kanbanColumn(label, slice, empty, tone).replace(`<span>${slice.length}</span>`, `<span>${cards.length}</span>`)}${pager}</div>`;
    }).join('')}`;
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Sao_Paulo' });
const dayLabelFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

// Home: where the clips are published and how they perform, plus an estimated return from a user-entered RPM.
// Views come from each published Short (YouTube Data API, refreshed by the scheduler); Instagram and TikTok
// only report what was sent, so their reach stays empty instead of being invented.
let homeDays = 7;
let ytMetrics = null;
let rpm = { youtube: '', instagram: '', tiktok: '' };
try { rpm = { ...rpm, ...JSON.parse(localStorage.getItem('cutclip.rpm') ?? '{}') }; } catch { /* Storage is optional. */ }
async function refreshYoutubeMetrics() {
  try { const { result } = await api('youtube/metrics'); ytMetrics = result; } catch { ytMetrics = null; }
}
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function homePage() {
  const DAY = 86400000;
  const since = Date.now() - homeDays * DAY;
  const inPeriod = at => Number.isFinite(at) && at >= since && at <= Date.now();
  const own = brandPublications();
  const yt = own.filter(post => post.status === 'publicado' && inPeriod(post.slot_at));
  const ytViews = yt.reduce((sum, post) => sum + (Number(post.payload?.views) || 0), 0);
  const ytLikes = yt.reduce((sum, post) => sum + (Number(post.payload?.likes) || 0), 0);
  const igPosts = ownsPlatform('instagram') ? (instagram.posts ?? []).filter(post => inPeriod(post.at)) : [];
  const ttPosts = ownsPlatform('tiktok') ? (tiktok.posts ?? []).filter(post => inPeriod(post.at)) : [];
  const ready = brandClips().filter(clip => clip.status === 'pending' && (!clip.detectedAt || prepFor(clip)?.status === 'ready')).length;
  const upcoming = own.filter(post => ['planejado', 'enviando', 'agendado'].includes(post.status) && post.slot_at - Date.now() < DAY).length;
  // Channel metrics (D12) are collected for the Principal channel only until phase 4.
  const subscribers = youtubeAccountId() === 'principal-youtube' ? ytMetrics?.channel?.subscribers : undefined;
  const kpi = (label, value, note = '', tone = '') => `<div class="kpi ${tone}"><span>${label}</span><strong>${value}</strong>${note ? `<small class="kpi-note">${note}</small>` : ''}</div>`;

  // Views per day of publication, for the bar chart.
  const days = Array.from({ length: homeDays }, (_, index) => dayKeyFormat.format(Date.now() - (homeDays - 1 - index) * DAY));
  const perDay = days.map(key => yt.filter(post => dayKeyFormat.format(post.slot_at) === key).reduce((sum, post) => sum + (Number(post.payload?.views) || 0), 0));
  const peak = Math.max(1, ...perDay);
  const chart = `<div class="home-chart" role="img" aria-label="Views dos Shorts por dia de publicação">${perDay.map((value, index) =>
    `<div class="home-bar" title="${escapeHtml(days[index].split('-').reverse().slice(0, 2).join('/'))}: ${number.format(value)} views"><span style="height:${Math.max(2, value / peak * 100)}%"></span>
      <small>${escapeHtml(days[index].slice(8))}</small></div>`).join('')}</div>`;
  const top = [...yt].sort((a, b) => (Number(b.payload?.views) || 0) - (Number(a.payload?.views) || 0)).slice(0, 3).map(post => {
    const clip = findClip(post.clip_id) ?? { id: post.clip_id, channel: post.payload?.channel, title: post.payload?.title };
    const title = (watchable(clip)?.publication?.youtube?.title ?? clip.title ?? 'Corte').replace(/ \| [^|]+$/, '');
    return `<li><span class="tag tag-${liveSource(clip)}">${escapeHtml(channelName(clip))}</span><span class="home-top-title">${escapeHtml(title)}</span>
      <b>${number.format(Number(post.payload?.views) || 0)}</b>${post.video_id ? `<a class="button icon-button" href="https://www.youtube.com/shorts/${encodeURIComponent(post.video_id)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir no YouTube">↗</a>` : ''}</li>`;
  }).join('');

  const platform = (key, name, connected, rows, note) => `<article class="home-platform"><header><span class="acc-mark mark-${key}" aria-hidden="true">${name[0]}</span>
    <div><h3>${name}</h3><small>${connected ? 'Conectado' : 'Não conectado'}</small></div>
    <span class="state-badge ${connected ? 'is-ok' : 'is-idle'}">${connected ? 'Ativo' : 'Desligado'}</span></header>
    <dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>${note ? `<p class="muted">${note}</p>` : ''}</article>`;
  const count = (list, status) => list.filter(post => post.status === status).length;
  const ttPrivate = ttPosts.some(post => post.privacy === 'SELF_ONLY');

  // Return: views × RPM / 1000 per platform. Only YouTube has views; the others show what is missing.
  const rate = key => Number(String(rpm[key]).replace(',', '.'));
  const ytEstimate = Number.isFinite(rate('youtube')) && rate('youtube') > 0 ? ytViews / 1000 * rate('youtube') : null;
  const rpmField = (key, label, views) => `<div class="rpm-row"><label for="rpm-${key}">${label}</label>
    <div class="rpm-input"><span>R$</span><input id="rpm-${key}" data-rpm="${key}" inputmode="decimal" placeholder="0,00" value="${escapeHtml(rpm[key])}"><span>por mil views</span></div>
    <b>${views === null ? '<span class="muted">sem dados de views</span>' : Number.isFinite(rate(key)) && rate(key) > 0 ? money.format(views / 1000 * rate(key)) : '<span class="muted">informe o RPM</span>'}</b></div>`;

  view.innerHTML = heading('Início', 'Resumo de onde os cortes foram publicados, como estão indo e quanto podem render.',
    `<div class="tabs" role="tablist" aria-label="Período">${[7, 30, 90].map(value => `<button type="button" class="tab" role="tab" aria-selected="${homeDays === value}" data-action="home-days" data-id="${value}">${value} dias</button>`).join('')}</div>`) + `
    <div class="kpis">
      ${kpi('Views no YouTube', number.format(ytViews), `${yt.length} Shorts publicados nos últimos ${homeDays} dias`)}
      ${kpi('Curtidas', number.format(ytLikes), yt.length ? `${number.format(Math.round(ytViews / yt.length))} views por Short em média` : 'Nenhum Short no período')}
      ${kpi('Inscritos no canal', Number.isFinite(subscribers) ? number.format(subscribers) : '–', ytMetrics?.channel ? `${number.format(ytMetrics.channel.views)} views no canal desde o início` : 'Conecte o YouTube em Destinos')}
      ${kpi('Para revisar', number.format(ready), `${upcoming} publicações nas próximas 24 h`, 'accent')}
    </div>
    <div class="home-grid">
      <section class="panel home-span"><div class="section-head"><div><h2>Views por dia de publicação</h2><p>Soma das views atuais dos Shorts publicados em cada dia.</p></div></div>
        ${yt.length ? chart : '<p class="empty">Nenhum Short publicado neste período.</p>'}</section>
      <section class="panel"><div class="section-head"><h2>Mais vistos no período</h2></div>
        ${top ? `<ol class="home-top">${top}</ol>` : '<p class="empty">Os Shorts mais vistos aparecem aqui.</p>'}</section>
    </div>
    <h2 class="group-title">Por plataforma</h2>
    <div class="home-platforms">
      ${platform('youtube', 'YouTube Shorts', youtube.connected, [['Publicados', yt.length], ['Views', number.format(ytViews)], ['Curtidas', number.format(ytLikes)], ['Na agenda', upcoming]])}
      ${platform('instagram', 'Instagram Reels', ownsPlatform('instagram') && instagram.connected, [['Publicados', count(igPosts, 'publicado')], ['Com falha', count(igPosts, 'falhou')], ['Hoje', `${instagram.today ?? 0} de ${instagram.settings?.daily ?? '–'}`], ['Views', '–']],
        'O Cut Clip ainda não lê as views do Instagram.')}
      ${platform('tiktok', 'TikTok', ownsPlatform('tiktok') && tiktok.connected, [['Enviados', count(ttPosts, 'publicado')], ['Com falha', count(ttPosts, 'falhou')], ['Hoje', `${tiktok.today ?? 0} de ${tiktok.dailyLimit ?? '–'}`], ['Views', '–']],
        ttPrivate ? 'Os envios saem como privados até o TikTok aprovar o app. Views ainda não são lidas.' : 'O Cut Clip ainda não lê as views do TikTok.')}
    </div>
    <section class="panel rent"><div class="section-head"><div><h2>Rentabilidade estimada</h2>
      <p>Views do período × o RPM que você informar (quanto a plataforma paga por mil views). É uma estimativa: a receita real só aparece no painel de cada plataforma.</p></div>
      <div class="rent-total"><span>Total estimado em ${homeDays} dias</span><strong>${ytEstimate === null ? '–' : money.format(ytEstimate)}</strong></div></div>
      ${rpmField('youtube', 'YouTube Shorts', ytViews)}${rpmField('instagram', 'Instagram Reels', null)}${rpmField('tiktok', 'TikTok', null)}
    </section>`;
}

// Where a scheduled Short stands on each network. Instagram follows the YouTube upload (D15); TikTok posts publicly
// only after its app audit (D9). Tones match the state badges: ok, wait, warn, bad, idle.
function networkStates(post) {
  const id = post.clip_id;
  const yt = { planejado: ['queued', 'Na fila'], enviando: ['queued', 'Enviando'], agendado: ['wait', 'Agendado'], teste: ['wait', 'Teste'],
    publicado: ['ok', 'Publicado'], privado: ['idle', 'Privado'], excluido: ['idle', 'Excluído'] }[post.status] ?? ['bad', PUBLISH_STATUS[post.status] ?? post.status];
  const nets = [{ key: 'youtube', name: 'YouTube', tone: yt[0], label: yt[1] }];
  if (instagram.connected) {
    const sent = instagram.byClip?.[id];
    const ig = sent === 'publicado' ? ['ok', 'Publicado'] : sent === 'falhou' ? ['bad', 'Falhou'] : sent ? ['wait', 'Enviando']
      : !instagram.settings?.auto ? ['idle', 'Desligado'] : ['idle', 'Depois do YouTube'];
    nets.push({ key: 'instagram', name: 'Instagram', tone: ig[0], label: ig[1] });
  }
  if (tiktok.connected) {
    const sent = tiktok.byClip?.[id];
    const tt = sent === 'publicado' ? ['ok', 'Publicado'] : sent === 'privado' ? ['idle', 'Privado'] : sent === 'falhou' ? ['bad', 'Falhou']
      : sent ? ['wait', 'Enviando'] : ['warn', 'Aguarda auditoria'];
    nets.push({ key: 'tiktok', name: 'TikTok', tone: tt[0], label: tt[1] });
  }
  return nets;
}
const networkChips = post => `<span class="nets">${networkStates(post).map(net =>
  `<span class="net is-${net.tone}" title="${escapeHtml(`${net.name}: ${net.label}`)}">${net.name} · ${escapeHtml(net.label)}</span>`).join('')}</span>`;
const networkDots = post => `<span class="cal-nets">${networkStates(post).map(net =>
  `<i class="net-dot is-${net.tone}" title="${escapeHtml(`${net.name}: ${net.label}`)}">${net.name[0]}</i>`).join('')}</span>`;

// Weekly calendar (Monday to Sunday, Brasília time): every Short with a time, as a block in its day column.
let pubWeek = 0;
const weekdayShort = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'America/Sao_Paulo' });
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Sao_Paulo' });
function weekCalendar() {
  const DAY = 86400000;
  const today = dayKeyFormat.format(Date.now());
  const todayNoon = Date.parse(`${today}T12:00:00-03:00`);
  const monday = todayNoon - ((new Date(todayNoon).getUTCDay() + 6) % 7) * DAY + pubWeek * 7 * DAY;
  const days = Array.from({ length: 7 }, (_, index) => monday + index * DAY);
  const keys = days.map(day => dayKeyFormat.format(day));
  const tone = { planejado: 'queued', enviando: 'queued', agendado: 'scheduled', teste: 'scheduled', publicado: 'done', privado: 'muted', excluido: 'muted', cancelado: 'muted' };
  const posts = brandPublications().filter(post => Number.isFinite(post.slot_at) && keys.includes(dayKeyFormat.format(post.slot_at)) && post.status !== 'cancelado')
    .sort((a, b) => a.slot_at - b.slot_at);
  const block = post => {
    const clip = findClip(post.clip_id) ?? { id: post.clip_id, channel: post.payload?.channel, title: post.payload?.title };
    const title = (watchable(clip)?.publication?.youtube?.title ?? clip.title ?? 'Corte').replace(/ \| [^|]+$/, '');
    const state = tone[post.status] ?? 'problem';
    const views = Number.isFinite(post.payload?.views) ? ` · ${number.format(post.payload.views)} views` : '';
    return `<button type="button" class="cal-block is-${state}" data-action="review" data-id="${post.clip_id}"
      title="${escapeHtml(`${title} · ${PUBLISH_STATUS[post.status] ?? post.status}${views}`)}">
      <span class="cal-time">${escapeHtml(brasiliaShort.format(post.slot_at).slice(-5))}<i>${escapeHtml(PUBLISH_STATUS[post.status] ?? post.status)}</i></span>
      <span class="cal-channel">${escapeHtml(channelName(clip))}</span><span class="cal-title">${escapeHtml(title)}</span>
      ${views ? `<span class="cal-views">${escapeHtml(views.slice(3))}</span>` : ''}${networkDots(post)}</button>`;
  };
  const columns = days.map((day, index) => {
    const items = posts.filter(post => dayKeyFormat.format(post.slot_at) === keys[index]);
    const past = keys[index] < today;
    return `<div class="cal-day${keys[index] === today ? ' is-today' : ''}${past ? ' is-past' : ''}">
      <header><span>${escapeHtml(weekdayShort.format(day).replace('.', ''))}</span><b>${escapeHtml(dayMonth.format(day).replace('.', ''))}</b>${items.length ? `<small>${items.length}</small>` : ''}</header>
      <div class="cal-items">${items.map(block).join('') || `<p class="cal-empty">${past ? '—' : 'Livre'}</p>`}</div></div>`;
  }).join('');
  const label = `${dayMonth.format(days[0]).replace('.', '')} – ${dayMonth.format(days[6]).replace('.', '')}`;
  const total = { queued: 0, scheduled: 0, done: 0 };
  for (const post of posts) if (tone[post.status] in total) total[tone[post.status]] += 1;
  return `<section class="panel cal"><div class="cal-head"><div><h2>${pubWeek === 0 ? 'Esta semana' : pubWeek === 1 ? 'Próxima semana' : pubWeek === -1 ? 'Semana passada' : 'Semana'} <span>${escapeHtml(label)}</span></h2>
      <p class="cal-legend"><i class="is-queued"></i>Na fila ${total.queued} <i class="is-scheduled"></i>Agendado no YouTube ${total.scheduled} <i class="is-done"></i>Publicado ${total.done}
        <span class="cal-legend-nets">Y YouTube · I Instagram · T TikTok</span></p></div>
    <div class="cal-nav"><button type="button" data-action="pub-week" data-id="-1" aria-label="Semana anterior">‹</button>
      <button type="button" data-action="pub-week" data-id="0"${pubWeek === 0 ? ' disabled' : ''}>Hoje</button>
      <button type="button" data-action="pub-week" data-id="1" aria-label="Próxima semana">›</button></div></div>
    <div class="cal-grid">${columns}</div></section>`;
}

function calendarPage() {
  const slots = [...state.slots].sort((a, b) => a.at.localeCompare(b.at));
  const rows = slots.map(slot => {
    const clip = findClip(slot.clipId);
    return `<article class="item row"><div class="item-copy"><div class="identifier">${date.format(new Date(slot.at))}</div>
    <h3>${escapeHtml(slot.platform)}${slot.account ? ` · ${escapeHtml(slot.account)}` : ''}</h3><p>${escapeHtml(channelName(clip))} · ${clip ? `${clock(clip.start)} - ${clock(clip.end)} · ` : ''}Reserva editorial</p></div>
    <div class="actions"><button data-action="edit-slot" data-id="${slot.id}">Editar</button><button data-action="remove-slot" data-id="${slot.id}">Cancelar reserva</button></div></article>`;
  }).join('');
  // Publishing board: what is on its way, what is live, and what needs attention, each with its fix.
  // Agenda row: one line per Short (time, channel, title, score, status, actions), easier to scan than tall cards.
  const card = post => {
    const clip = findClip(post.clip_id) ?? { id: post.clip_id, score: post.score, channel: post.payload?.channel, title: post.payload?.title, status: 'approved' };
    const job = watchable(clip);
    const title = (job?.publication?.youtube?.title ?? clip.title ?? 'Corte').replace(/ \| [^|]+$/, '');
    const at = Number.isFinite(post.slot_at) ? brasiliaShort.format(post.slot_at) : '';
    const time = ['planejado', 'enviando', 'agendado', 'teste'].includes(post.status) ? at.slice(-5) : at;
    const views = Number.isFinite(post.payload?.views) ? `${number.format(post.payload.views)} views${post.payload.likes ? ` · ${number.format(post.payload.likes)} curtidas` : ''}` : '';
    const problem = ['falhou', 'expirado', 'travado'].includes(post.status) ? post.error : post.cleanup ? `Candidato à limpeza: ${post.cleanup}` :
      post.status === 'planejado' && post.error ? `Envio pendente: ${post.error}` : '';
    return `<li class="agenda-row${problem ? ' is-problem' : ''}"><time>${escapeHtml(time || '–')}</time>
      <div class="agenda-main"><div class="agenda-line"><span class="tag tag-${liveSource(clip)}">${escapeHtml(channelName(clip))}</span>
        <strong>${escapeHtml(title)}</strong></div>
        ${networkChips(post)}
        ${views || problem ? `<small>${views ? escapeHtml(views) : ''}${views && problem ? ' · ' : ''}${problem ? `<span class="agenda-error">${escapeHtml(problem)}</span>` : ''}</small>` : ''}</div>
      ${clip.manual || !Number.isFinite(clip.score) ? '' : `<span class="agenda-score">${clip.score}</span>`}
      <div class="actions">${postActions(post)}</div></li>`;
  };
  const postActions = post => {
    const open = post.video_id ? `<a class="button" href="https://www.youtube.com/shorts/${encodeURIComponent(post.video_id)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a>` : '';
    const fix = { falhou: 'Tentar de novo', expirado: 'Publicar agora', travado: 'Enviar de novo' }[post.status];
    const cleanButtons = `${post.status === 'publicado' ? `<button data-action="publish-hide" data-id="${post.clip_id}" title="Reversível: volta a ser público pelo YouTube Studio">Tornar privado</button>` : ''}
      <button class="no" data-action="publish-erase" data-id="${post.clip_id}" title="Exclui o vídeo do YouTube. Não dá para desfazer">Excluir do YouTube</button>`;
    const actions = post.status === 'excluido' ? open
      : post.status === 'privado' ? `${open}${cleanButtons}`
      : post.status === 'publicado' && post.cleanup ? `${open}${cleanButtons}`
      : ['planejado', 'enviando', 'agendado', 'teste'].includes(post.status)
      ? `${open}${post.status !== 'enviando' ? `<button data-action="publish-veto" data-id="${post.clip_id}">Cancelar</button>` : ''}`
      : post.status === 'publicado' ? open
      : `${open}<button class="primary" data-action="publish-now" data-id="${post.clip_id}">${fix}</button>
         <button data-action="publish-at" data-id="${post.clip_id}">Agendar</button>
         <button class="no" data-action="publish-dismiss" data-id="${post.clip_id}" title="Exclui o corte e todos os arquivos dele do computador">Dispensar e excluir</button>`;
    return actions;
  };
  const by = statuses => brandPublications().filter(post => statuses.includes(post.status));
  const scheduled = by(['planejado', 'enviando', 'agendado', 'teste']).sort((a, b) => a.slot_at - b.slot_at);
  const cleanup = by(['publicado', 'privado']).filter(post => post.cleanup || post.status === 'privado').sort((a, b) => a.slot_at - b.slot_at).map(card);
  const publishedPage = paginate('published', by(['publicado']).filter(post => !post.cleanup).sort((a, b) => b.slot_at - a.slot_at));
  const published = publishedPage.slice.map(card);
  const problems = by(['falhou', 'expirado', 'travado']).sort((a, b) => (b.slot_at ?? 0) - (a.slot_at ?? 0)).slice(0, 40).map(card);
  const dayKey = timestamp => Number.isFinite(timestamp) ? dayKeyFormat.format(timestamp) : '';
  const dayLabel = key => {
    if (!key) return 'Sem horário';
    if (key === dayKey(Date.now())) return 'Hoje';
    if (key === dayKey(Date.now() + 86400000)) return 'Amanhã';
    const parts = Object.fromEntries(dayLabelFormat.formatToParts(Date.parse(`${key}T12:00:00-03:00`)).map(part => [part.type, part.value]));
    return `${parts.day}/${parts.month}, ${parts.weekday}`;
  };
  const days = [];
  for (const post of scheduled) {
    const key = dayKey(post.slot_at);
    if (days.at(-1)?.key !== key) days.push({ key, cards: [] });
    days.at(-1).cards.push(card(post));
  }
  const upcoming = days.length
    ? days.map(day => `<h3 class="day-head">${escapeHtml(dayLabel(day.key))} <span>${day.cards.length}</span></h3><ul class="agenda">${day.cards.join('')}</ul>`).join('')
    : '<p class="empty">Nada agendado agora. Aprove cortes na Fila para preencher a agenda.</p>';
  const limitNote = youtube.limitUntil > Date.now()
    ? `<p class="yt-note warn">O YouTube limitou os envios. Novas tentativas pausadas até ${escapeHtml(brasiliaShort.format(youtube.limitUntil))}.</p>` : '';
  const timeline = `${limitNote}${problems.length ? `<section class="panel panel-danger"><div class="section-head"><h2>Precisa de atenção</h2><p>${problems.length}</p></div><ul class="agenda">${problems.join('')}</ul></section>` : ''}
    ${weekCalendar()}
    ${cleanup.length ? accordion('cleanup', { title: 'Candidatos à limpeza', purpose: 'Shorts com 7 dias ou mais, poucas views e nenhuma curtida, e os já tornados privados. Nada é apagado sem a sua confirmação.',
      status: ['warn', `${cleanup.length}`], body: `<ul class="agenda">${cleanup.join('')}</ul>` }) : ''}
    ${accordion('published', { title: 'Publicados', purpose: 'Shorts no ar, do mais recente para o mais antigo, com views e curtidas.', status: ['idle', `${by(['publicado']).filter(post => !post.cleanup).length}`],
      body: published.length ? `<ul class="agenda" data-list="published">${published.join('')}</ul>${publishedPage.pager}` : '<p class="empty">Nenhum Short publicado ainda.</p>' })}`;
  view.innerHTML = heading('Publicações', 'Agenda de cada Short no YouTube, no Instagram e no TikTok, e o que precisa de atenção.', '<a class="button ghost" href="#queue">← Fila de cortes</a>') +
    (youtube.connected ? timeline
      : '<div class="empty"><p>Conecte o canal do YouTube para acompanhar as publicações.</p><a class="button primary" href="#accounts">Ir para Destinos</a></div>') +
    (rows ? `<section><div class="section-head"><h2>Reservas</h2></div><div class="list">${rows}</div></section>` : '');
}

// shared: the active Brand has no channel of its own and publishes through the Principal one (D13).
function youtubePanel(shared = false) {
  if (youtube.unavailable) return '';
  const config = youtube.settings ?? {};
  const channel = youtube.channel;
  const hours = minutes => `${Math.round(minutes / 6) / 10} h`;
  const capacity = youtube.capacity;
  const intervalText = config.fixedInterval ? `${hours(config.fixedInterval)} (fixo)` : `${hours(youtube.interval?.current ?? config.interval)} (adaptativo)`;
  const head = youtube.connected
    ? `<div class="yt-channel">${channel?.thumbnail ? `<img src="${escapeHtml(channel.thumbnail)}" alt="" width="40" height="40">` : ''}
        <div><h3>${escapeHtml(channel?.title ?? 'Canal conectado')}</h3><p>${channel?.error ? escapeHtml(channel.error) : `${youtube.today ?? 0} Shorts publicados hoje`}</p></div></div>
        <div class="actions"><button data-action="youtube-settings">Regras de publicação</button>${shared
          ? '<button class="ghost" data-action="brand-account-create">Usar outro canal só para esta Marca</button>'
          : '<button data-action="youtube-disconnect">Desconectar</button>'}</div>`
    : `<div><h3>Canal do YouTube</h3><p>${hasSaved('youtubeClientId') ? 'Conecte o canal para publicar os Shorts automaticamente.' : 'Cadastre primeiro o Client ID e o Client Secret do Google em Chaves técnicas de publicação, abaixo.'}</p></div>
        <div class="actions">${hasSaved('youtubeClientId') ? '<button class="primary" data-action="youtube-connect">Conectar canal do YouTube</button>' : '<a class="button" href="#credentials">Abrir Credenciais</a>'}</div>`;
  return `<section class="panel yt-panel"><div class="section-head">${head}</div>
    ${shared ? '<p class="yt-note">Canal principal: os cortes desta Marca saem por ele. As regras de publicação valem também para a Marca Principal; para desconectar, abra a Marca Principal.</p>' : ''}
    ${youtube.connected ? `<div class="yt-rules">
      <span><b>${config.mode === 'auto' ? 'Automático com veto' : 'Só quando eu agendar'}</b> modo</span>
      <span><b>${escapeHtml(intervalText)}</b> entre Shorts</span>
      <span><b>${config.minScore}</b> nota para publicar sozinho</span>
      <span><b>${capacity?.limit ?? config.dailyLimit}</b> por dia${capacity ? ` (${capacity.remaining} restantes hoje)` : ''}</span>
      <span><b>até 30 min</b> após o pico</span></div>
      ${capacity ? `<p class="yt-note">Janelas de pico preferidas (Brasília): ${escapeHtml(capacity.windows.join(', '))}. Cabem até ${capacity.max} Shorts por dia com esse intervalo; o recomendado é ${capacity.recommended}. Sem envios entre 01h e 06h.</p>` : ''}
      ${youtube.interval?.reason ? `<p class="yt-note">${escapeHtml(youtube.interval.reason)}</p>` : ''}
      ${config.test ? '<p class="yt-note warn">Modo teste ligado: os Shorts sobem privados e sem agendamento. Desligue quando a auditoria da API do YouTube for aprovada.</p>' : ''}` : ''}
  </section>`;
}

async function refreshYoutube() {
  try {
    // The active Brand's channel, or the Principal one while the Brand has none (D13).
    const { result } = await api(`youtube?account=${encodeURIComponent(youtubeAccountId())}`);
    youtube = result;
  } catch {
    youtube = { unavailable: true };
  }
}

async function refreshTiktok() {
  try {
    const { result } = await api('tiktok');
    tiktok = result;
  } catch {
    tiktok = { unavailable: true };
  }
}

async function refreshInstagram() {
  try {
    const { result } = await api('instagram');
    instagram = result;
  } catch {
    instagram = { unavailable: true };
  }
}

function instagramPanel() {
  if (instagram.unavailable) return '';
  const account = instagram.account;
  const head = instagram.connected
    ? `<div class="yt-channel">${account?.avatar ? `<img src="${escapeHtml(account.avatar)}" alt="" width="40" height="40">` : ''}
        <div><h3>${escapeHtml(account?.username ? '@' + account.username : 'Instagram conectado')}</h3><p>${account?.error ? escapeHtml(account.error) : `${instagram.today} de ${instagram.settings.daily} envios hoje`}</p></div></div>
        <div class="actions"><button data-action="instagram-disconnect">Desconectar</button></div>`
    : `<div><h3>Conta do Instagram</h3><p>${hasSaved('instagramAppId') ? 'Conecte a conta para publicar os cortes como Reels.' : 'Cadastre primeiro o App ID e o App Secret do Instagram em Chaves técnicas de publicação, abaixo.'}</p></div>
        <div class="actions">${hasSaved('instagramAppId') ? '<button data-action="instagram-finish">Colar endereço</button><button class="primary" data-action="instagram-connect">Conectar Instagram</button>' : '<a class="button" href="#credentials">Abrir Credenciais</a>'}</div>`;
  if (!instagram.connected) return `<section class="panel yt-panel"><div class="section-head">${head}</div></section>`;
  // Account preview only: the posting itself follows the YouTube schedule and shows up in Publicações.
  const { auto, daily } = instagram.settings;
  const wait = instagram.nextAt > Date.now() ? `<p class="yt-note">Próximo envio liberado às ${escapeHtml(brasiliaShort.format(instagram.nextAt))} (30 min entre envios).</p>` : '';
  return `<section class="panel yt-panel"><div class="section-head">${head}</div>
    <div class="yt-rules">
      <span><b>${auto ? 'Automático' : 'Desligado'}</b> envio</span>
      <span><b>${daily}</b> por dia</span>
      <span><b>30 min</b> entre envios</span>
      <span><b>${youtube.channel?.title ? escapeHtml(youtube.channel.title) : 'YouTube'}</b> canal seguido</span></div>
    <div class="row"><p class="muted">${auto ? 'Cada Short que o YouTube recebe vai depois para o Instagram.' : 'Ligue para os Shorts do YouTube seguirem para o Instagram.'}</p>
      <div class="actions"><button data-action="instagram-daily">Limite: ${daily}/dia</button><button class="${auto ? '' : 'primary'}" data-action="instagram-auto">${auto ? 'Desligar' : 'Ligar'}</button></div></div>${wait}</section>`;
}

function tiktokPanel() {
  if (tiktok.unavailable) return '';
  const account = tiktok.account;
  const head = tiktok.connected
    ? `<div class="yt-channel">${account?.avatar ? `<img src="${escapeHtml(account.avatar)}" alt="" width="40" height="40">` : ''}
        <div><h3>${escapeHtml(account?.nickname ?? account?.username ?? 'TikTok conectado')}</h3><p>${account?.error ? escapeHtml(account.error) : `@${escapeHtml(account?.username ?? '')} · ${tiktok.today} de ${tiktok.dailyLimit} envios hoje`}</p></div></div>
        <div class="actions"><button data-action="tiktok-disconnect">Desconectar</button></div>`
    : `<div><h3>Conta do TikTok</h3><p>${hasSaved('tiktokClientKey') ? 'Conecte a conta para enviar os cortes ao TikTok.' : 'Cadastre primeiro o Client key e o Client secret do TikTok em Chaves técnicas de publicação, abaixo.'}</p></div>
        <div class="actions">${hasSaved('tiktokClientKey') ? '<button class="primary" data-action="tiktok-connect">Conectar TikTok</button>' : '<a class="button" href="#credentials">Abrir Credenciais</a>'}</div>`;
  if (!tiktok.connected) return `<section class="panel yt-panel"><div class="section-head">${head}</div></section>`;
  // Account preview only. Public posting waits for TikTok's app audit (D9); the videos stay on disk until then (D11).
  return `<section class="panel yt-panel"><div class="section-head">${head}</div>
    <div class="yt-rules">
      <span><b>Aguardando auditoria</b> app no TikTok</span>
      <span><b>${escapeHtml(TIKTOK_PRIVACY.SELF_ONLY)}</b> privacidade até lá</span>
      <span><b>${tiktok.dailyLimit ?? 10}</b> por dia no máximo</span></div>
    <p class="yt-note">Quando o TikTok aprovar o app, os Shorts do YouTube passam a seguir para cá como no Instagram. Até lá, os vídeos ficam guardados no computador.</p></section>`;
}

// Kick developer settings, where the app's Webhook URL is saved (Kick has no API for it).
const KICK_DEVELOPER_URL = 'https://kick.com/settings/developer';

function kickTunnelPanel() {
  const kick = live.kickLocal;
  if (!kick) return '';
  const status = kick.state === 'unconfigured' ? 'Receptor da Kick não configurado. Informe o Client ID e o Client Secret.'
    : kick.state === 'downloading_tunnel' ? 'Baixando o cloudflared (só na primeira vez)…'
    : kick.state === 'starting_tunnel' ? 'Abrindo o túnel…'
    : kick.error ?? (kick.webhook ? 'Túnel ativo.' : 'Aguardando o túnel.');
  const tunnel = kick.webhook?.replace(/\/webhook\/kick$/, '');
  const row = (label, value) => `<div class="credential"><div class="item-copy"><div class="identifier">${label}</div>
    <p><code>${escapeHtml(value)}</code></p></div><div class="actions">
    <button class="ghost" data-action="copy-text" data-id="${escapeHtml(value)}">Copiar</button></div></div>`;
  return `<section class="panel"><div class="section-head"><div><h2>Kick: túnel e webhook</h2>
    <p role="status">${escapeHtml(status)}</p></div>
    <div class="actions"><a class="button" href="${KICK_DEVELOPER_URL}" target="_blank" rel="noopener noreferrer">Abrir painel de desenvolvedor da Kick</a>
    <button data-action="kick-setup">${kick.state === 'unconfigured' ? 'Configurar Kick' : 'Editar configuração'}</button></div></div>
    ${tunnel ? row('Endereço do túnel', tunnel) + row('Webhook URL (cole em Enable webhooks no app da Kick)', kick.webhook) : ''}
    ${tunnel?.endsWith('.trycloudflare.com') ? kickWebhookSync(kick.webhookSync) : ''}
    </section>`;
}

// The temporary tunnel changes on every restart; Cut Clip saves the new Webhook URL on Kick by itself.
function kickWebhookSync(sync) {
  const text = !sync || sync.state === 'updating' ? 'Atualizando a Webhook URL no app da Kick (uma janela do Chrome abre e fecha sozinha)…'
    : sync.state === 'ok' ? 'Webhook URL atualizada no app da Kick automaticamente.'
    : `Não foi possível atualizar a Webhook URL na Kick: ${sync.error}${sync.reason === 'login' || sync.reason === 'challenge'
      ? ' Depois, clique em Tentar de novo.' : ' Copie a Webhook URL acima e salve no app da Kick, ou tente de novo.'}`;
  const tone = sync?.state === 'ok' ? 'success' : sync?.state === 'error' ? 'danger' : 'neutral';
  return `<div class="row"><p><span class="status ${tone}">${escapeHtml(text)}</span></p>
    ${sync?.state === 'error' ? '<button data-action="kick-webhook-sync">Tentar de novo</button>' : ''}</div>`;
}

// Credential groups split by intent: the first three read live chat and video, the rest publish clips.
const WATCH_GROUPS = CREDENTIALS.slice(0, 3);
const PUBLISH_GROUPS = CREDENTIALS.slice(3);
const credentialGroup = ([title, fields]) => `<article class="account"><div class="section-head"><h3>${title}</h3></div>
  ${fields.map(([name]) => credentialRow(name, vault.saved?.[name])).join('')}</article>`;

function accountsPage() {
  const done = fields => fields.filter(([name]) => vault.saved?.[name]?.saved).length;
  const keys = serverMode && !vault.unavailable ? `<h2 class="group-title">Chaves técnicas de publicação</h2>
    <p class="group-help">Só mexa aqui ao configurar um destino pela primeira vez.</p><div class="acc-list">
    ${PUBLISH_GROUPS.map(([title, fields], index) => accordion('dst-' + index, { platform: ['youtube', 'tiktok', 'instagram'][index], title: title.split(' · ')[0],
      purpose: title.split(' · ')[1] ?? '', status: done(fields) ? ['ok', `${done(fields)} de ${fields.length} salvas`] : ['idle', 'Nada salvo'],
      body: fields.map(([name]) => credentialRow(name, vault.saved?.[name])).join('') })).join('')}</div>` : '';
  // Destinations of the active Brand (D13). A Brand without its own channel publishes through Principal;
  // TikTok and Instagram per Brand come in phase 5, so other Brands only see a note about them.
  const principal = brandId === PRINCIPAL;
  const ownYoutube = principal || brandYoutube()
    ? youtubePanel()
    : !youtube.unavailable ? youtubePanel(true)
    : `<section class="panel yt-panel"><div class="section-head"><div><h3>Canal do YouTube</h3>
        <p>Esta Marca ainda não tem canal próprio. Os cortes dela saem pelo canal principal${youtube.channel?.title ? ` (${escapeHtml(youtube.channel.title)})` : ''}.</p></div>
        <div class="actions"><button class="primary" data-action="brand-account-create">+ Conectar canal do YouTube</button></div></div></section>`;
  // Instagram and TikTok are one account each and follow the YouTube channel that publishes (D15): with the Brands
  // sharing the Principal channel, both accounts get every Short, so their preview shows on every Brand.
  const others = instagramPanel() + tiktokPanel();
  view.innerHTML = heading('Destinos', `Para onde os cortes da Marca ${escapeHtml(brandName())} são postados.`) +
    ownYoutube + others + keys;
}

function credentialRow(name, info, editable = true) {
  const value = revealed.get(name);
  const updated = Date.parse(info?.updatedAt);
  const help = GUIDES[name] ? ` <button class="help" data-action="credential-help" data-id="${name}" title="Como obter" aria-label="Como obter: ${escapeHtml(CREDENTIAL_LABELS[name])}">?</button>` : '';
  return `<div class="credential"><div class="item-copy"><div class="identifier">${escapeHtml(CREDENTIAL_LABELS[name])}${help}</div>
    <p>${info?.saved ? `<code>${escapeHtml(value ?? info.hint)}</code>` : 'Não salvo'}${Number.isFinite(updated) ? ` · salvo em ${brasilia.format(updated)}` : ''}</p></div>
    <div class="actions">${info?.saved ? `<button class="ghost" data-action="credential-reveal" data-id="${name}">${value ? 'Ocultar' : 'Mostrar'}</button>
      <button class="ghost" data-action="credential-copy" data-id="${name}">Copiar</button>` : ''}
    ${editable ? `<button data-action="credential-edit" data-id="${name}">${info?.saved ? 'Alterar' : 'Adicionar'}</button>
      ${info?.saved ? `<button class="danger" data-action="credential-remove" data-id="${name}">Remover</button>` : ''}` : ''}</div></div>`;
}

function credentialsPage() {
  if (!serverMode || vault.unavailable) {
    view.innerHTML = heading('Fontes de live', 'Abra o Cut Clip pelo executável no Windows para guardar credenciais.') + kickTunnelPanel();
    return;
  }
  const kick = vault.kickLocal;
  const saved = name => Boolean(vault.saved?.[name]?.saved);
  const rows = names => names.map(name => credentialRow(name, vault.saved?.[name])).join('');
  const tunnel = live.kickLocal;
  const kickStatus = !tunnel || tunnel.state === 'unconfigured' ? ['warn', 'Falta configurar'] : tunnel.error ? ['bad', 'Precisa de atenção'] :
    tunnel.webhook ? ['ok', 'Túnel ativo'] : ['wait', 'Abrindo túnel'];
  view.innerHTML = heading('Fontes de live', 'De onde o Cut Clip assiste: acessos para ler o chat e gravar as lives. Clique em uma plataforma para ver os detalhes.',
    '<a class="button ghost" href="#accounts">Chaves de publicação →</a>') +
    `<div class="acc-list">
    ${accordion('src-twitch', { platform: 'twitch', title: 'Twitch', purpose: 'Lê o chat e grava as lives da Twitch.',
      status: saved('twitchToken') ? ['ok', saved('twitchRefreshToken') ? 'Pronto · renova sozinho' : 'Pronto'] : ['warn', 'Falta o token'],
      body: rows(['twitchToken']) + `<details class="acc-sub"><summary>Renovação automática do token (opcional)</summary>${rows(['twitchClientId', 'twitchClientSecret', 'twitchRefreshToken'])}</details>` })}
    ${accordion('src-kick', { platform: 'kick', title: 'Kick', purpose: 'Recebe o chat da Kick pelo túnel e grava as lives.', status: kickStatus,
      body: kickTunnelPanel() + `<div class="acc-block"><div class="acc-block-head"><h4>Receptor local</h4>
        <button data-action="kick-setup">${kick ? 'Editar configuração' : 'Configurar Kick'}</button></div>
        ${kick ? KICK_LOCAL.map(([name]) => credentialRow('kickLocal.' + name, kick[name], false)).join('') : '<p class="muted">Receptor local não configurado.</p>'}</div>
        <details class="acc-sub"><summary>Usar um receptor externo (avançado)</summary>${rows(['kickRelay', 'kickKey'])}</details>` })}
    ${accordion('src-youtube', { platform: 'youtube', title: 'YouTube', purpose: 'Descobre as lives e lê o chat do YouTube.',
      status: saved('youtubeKey') || saved('youtubeOAuth') ? ['ok', 'Pronto'] : ['idle', 'Usa o login de publicação'],
      body: rows(['youtubeKey', 'youtubeOAuth']) })}
    </div>`;
}

// Collapsible section that remembers whether it was open across the panel's periodic re-renders.
const openPanels = new Set();
let panelsTouched = false;
function accordion(key, { platform = '', title, purpose, status, body }) {
  const [tone, label] = status ?? ['idle', ''];
  const open = openPanels.has(key) || (!panelsTouched && ['warn', 'bad'].includes(tone));
  return `<details class="acc" data-panel="${key}"${open ? ' open' : ''}><summary>
    ${platform ? `<span class="acc-mark mark-${platform}" aria-hidden="true">${escapeHtml(title[0])}</span>` : ''}
    <span class="acc-title"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(purpose)}</small></span>
    ${label ? `<span class="state-badge is-${tone}">${escapeHtml(label)}</span>` : ''}<span class="acc-chevron" aria-hidden="true"></span></summary>
    <div class="acc-body">${body}</div></details>`;
}
view.addEventListener('toggle', event => {
  const key = event.target.dataset?.panel;
  if (!key) return;
  panelsTouched = true;
  if (event.target.open) openPanels.add(key); else openPanels.delete(key);
}, true);

// Tunable parameters kept on the server (Configurações > Parâmetros). Each entry is a number input.
const PARAMETER_FIELDS = [
  { name: 'minScore', label: 'Nota mínima para gerar um clipe', min: 0, max: 100,
    help: 'O pico continua sendo detectado e marcado, mas o clipe só é gerado quando a nota do pico for igual ou maior que este valor (0 a 100).' },
];
let parameters = { minScore: 80 };
let parametersUnavailable = false;

function parametersPage() {
  if (!serverMode || parametersUnavailable) {
    view.innerHTML = heading('Parâmetros', 'Abra o Cut Clip pelo executável no Windows para ajustar os parâmetros.');
    return;
  }
  view.innerHTML = heading('Parâmetros', `Ajustes da Marca ${escapeHtml(brandName())}. Valem para os canais dela e passam a valer nos próximos picos.${brandId === PRINCIPAL ? '' : ' Sem ajuste próprio, a Marca usa os valores da Principal.'}`) +
    `<form id="parameters-form" class="settings-form" novalidate>
    <section class="panel settings-group"><div class="section-head"><div><h2>Geração de cortes</h2>
      <p>Quando um pico do chat vira clipe. A nota para publicar sozinho fica em Contas, no YouTube.</p></div></div>
    ${PARAMETER_FIELDS.map(field => `<div class="setting">
      <label for="param-${field.name}"><strong>${escapeHtml(field.label)}</strong><p>${escapeHtml(field.help)}</p></label>
      <div class="setting-control"><input id="param-${field.name}-range" data-mirror="${field.name}" type="range" step="1" min="${field.min}" max="${field.max}" value="${escapeHtml(parameters[field.name])}" aria-hidden="true" tabindex="-1">
      <input id="param-${field.name}" name="${field.name}" type="number" inputmode="numeric" step="1" min="${field.min}" max="${field.max}" value="${escapeHtml(parameters[field.name])}" required></div>
    </div>`).join('')}</section>
    <div class="save-bar" hidden role="region" aria-label="Alterações não salvas"><span>Alterações não salvas</span>
      <button type="button" class="ghost" data-action="parameters-reset">Descartar</button>
      <button class="primary" type="submit">Salvar parâmetros</button></div></form>
    <form id="media-folder-form" class="settings-form" novalidate>
    <section class="panel settings-group"><div class="section-head"><div><h2>Pasta dos vídeos</h2>
      <p>Vale para todas as Marcas. Buffer da live, cortes e gravações importadas ficam aqui. Ao trocar, o Cut Clip reinicia, move os vídeos para a nova pasta e apaga da antiga.</p></div></div>
      <div class="setting"><label for="media-folder"><strong>Pasta atual</strong><p id="media-folder-state">Carregando…</p></label>
      <div class="setting-control"><input id="media-folder" name="folder" type="text" spellcheck="false" placeholder="E:\\CutClip">
      <button class="primary" type="submit">Mover e reiniciar</button></div></div></section></form>`;
  void loadMediaFolder();
}

async function loadMediaFolder() {
  try {
    const { result: state } = await api('media-folder');
    const input = document.querySelector('#media-folder');
    const label = document.querySelector('#media-folder-state');
    if (!input || !label) return;
    input.value = state.pending ?? state.active;
    label.textContent = state.pending ? `Em uso: ${state.active}. Mudança para ${state.pending} pendente, aplicada ao reiniciar.` : `Em uso: ${state.active}`;
  } catch (error) { const label = document.querySelector('#media-folder-state'); if (label) label.textContent = error.message; }
}

view.addEventListener('submit', async event => {
  if (event.target.id !== 'media-folder-form') return;
  event.preventDefault();
  const button = event.target.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const { result: state } = await api('media-folder', 'PUT', { folder: event.target.elements.folder.value });
    if (!state.pending) { tell('Essa já é a pasta em uso.'); button.disabled = false; return; }
    tell('Reiniciando para mover os vídeos. Pode levar alguns minutos.');
    await api('server-control', 'POST', { action: 'restart' });
  } catch (error) {
    tell(error.message, 'error');
    button.disabled = false;
  }
});

// Keeps slider and number in sync and shows the floating save bar only while something differs from the saved values.
function parametersDirty(form) {
  const dirty = PARAMETER_FIELDS.some(field => Number(form.elements[field.name].value) !== Number(parameters[field.name]));
  form.querySelector('.save-bar').hidden = !dirty;
}
view.addEventListener('input', event => {
  const form = event.target.closest?.('#parameters-form');
  if (!form) return;
  const mirror = event.target.dataset.mirror;
  if (mirror) form.elements[mirror].value = event.target.value;
  else { const range = form.querySelector(`[data-mirror="${event.target.name}"]`); if (range) range.value = event.target.value; }
  parametersDirty(form);
});

async function refreshParameters() {
  try {
    const { result } = await api(`parameters?brand=${encodeURIComponent(brandId)}`);
    parameters = result;
    parametersUnavailable = false;
  } catch {
    parametersUnavailable = true;
  }
}

view.addEventListener('submit', async event => {
  if (event.target.id !== 'parameters-form') return;
  event.preventDefault();
  const payload = {};
  for (const field of PARAMETER_FIELDS) {
    const value = Number(event.target.elements[field.name].value);
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      tell(`${field.label}: informe um número inteiro de ${field.min} a ${field.max}.`, 'error');
      return;
    }
    payload[field.name] = value;
  }
  const button = event.target.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Salvando…';
  try {
    const { result } = await api(`parameters?brand=${encodeURIComponent(brandId)}`, 'PUT', payload);
    parameters = result;
    tell('Parâmetros salvos.');
    parametersPage();
  } catch (error) {
    tell(error.message, 'error');
    button.disabled = false;
    button.textContent = 'Salvar parâmetros';
  }
});

function credentialHelp(name) {
  const guide = GUIDES[name];
  guideCommands = [];
  const command = text => {
    guideCommands.push(text);
    return `<div class="command"><code>${escapeHtml(text)}</code><button data-action="copy-command" data-id="${guideCommands.length - 1}">Copiar</button></div>`;
  };
  openDialog(escapeHtml(guide.title), `<ol class="guide">${guide.steps.map((step, index) =>
    `<li>${escapeHtml(step)}${(guide.commands?.[index] ?? []).map(command).join('')}</li>`).join('')}</ol>
    ${guide.link ? `<a class="text-button" href="${escapeHtml(guide.link[1])}" target="_blank" rel="noopener noreferrer">${escapeHtml(guide.link[0])} ↗</a>` : ''}`);
}

async function revealCredential(name) {
  if (revealed.has(name)) return revealed.get(name);
  const { result } = await api('credentials/reveal', 'POST', { name });
  return result.value;
}

async function refreshCredentials() {
  try {
    const { result } = await api('credentials');
    vault = { ...result, unavailable: false };
  } catch {
    vault = { saved: {}, unavailable: true };
  }
}

const channelActive = channel => ['connecting', 'connected', 'reconnecting'].includes(channel.status);

// Per-channel numbers shared by the niche overview and the niche detail.
function channelMetrics(channel) {
  const clips = allClips().filter(clip => clip.channelId === channel.id);
  const live = channel.status === 'connected' && Boolean(channel.stream);
  return {
    live, clips: clips.length, count: channelActive(channel) ? channel.lastCount ?? 0 : 0,
    ready: clips.filter(clip => clip.status === 'pending' && prepFor(clip)?.status === 'ready').length,
    state: live ? 'live' : channel.status === 'error' ? 'error' : channelActive(channel) ? 'waiting' : 'offline',
  };
}

const CHANNEL_STATES = { live: 'Ao vivo', waiting: 'Aguardando live', offline: 'Desconectado', error: 'Falha na conexão' };

function uptime(stream) {
  const started = Date.parse(stream?.started_at);
  if (!Number.isFinite(started)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - started) / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}min` : `${minutes} min`;
}

function previewImage(stream) {
  const url = stream?.thumbnail_url ?? stream?.thumbnail;
  if (typeof url !== 'string' || !/^https:\/\/(static-cdn\.jtvnw\.net|i\.ytimg\.com|([a-z0-9-]+\.)*kick\.com)\//.test(url)) return '';
  // Twitch serves a size template, but smaller sizes often redirect to its "no preview" image; 1280x720 is the one it keeps.
  // The minute suffix refreshes the frame without hammering the CDN.
  return url.replace('{width}', '1280').replace('{height}', '720') + (url.includes('jtvnw') ? '?m=' + Math.floor(Date.now() / 60000) : '');
}

function sparkline(windows, label) {
  const recent = (windows ?? []).slice(-24);
  if (!recent.length) return `<div class="spark empty-spark" aria-label="${label}: sem atividade registrada">Sem atividade registrada</div>`;
  const top = Math.max(...recent.map(window => window.count), 1);
  return `<div class="spark" role="img" aria-label="${label}: ${recent.length} intervalos, pico de ${top} mensagens">${recent.map(window =>
    `<span class="${window.peak ? 'peak' : ''}" style="height:${Math.max(4, window.count / top * 100)}%" title="${time.format(window.start)} · ${window.count} mensagens"></span>`).join('')}</div>`;
}

function nicheOverview() {
  const create = '<button class="primary" data-action="niche-create">+ Criar Marca</button>';
  if (!niches.length) {
    view.innerHTML = heading('Marcas', 'Organize os canais por assunto e acompanhe várias lives em paralelo.', create) +
      '<div class="empty"><p>Crie uma Marca, como GTA VI, e adicione os canais da Twitch, Kick e YouTube que deseja acompanhar.</p></div>';
    return;
  }
  const all = niches.flatMap(profile => profile.channels.map(channelMetrics));
  const sum = key => all.reduce((total, item) => total + item[key], 0);
  view.innerHTML = heading('Marcas', 'Escolha uma Marca para ver todos os canais e as métricas de cada um.', create) + `
    <div class="kpis">
      <div class="kpi"><span>Marcas</span><strong>${niches.length}</strong></div>
      <div class="kpi"><span>Canais ao vivo</span><strong>${all.filter(item => item.live).length}<small> de ${all.length}</small></strong></div>
      <div class="kpi"><span>Mensagens por 10 s</span><strong>${number.format(sum('count'))}</strong></div>
      <div class="kpi accent"><span>Prontos para revisar</span><strong>${sum('ready')}</strong></div>
    </div>
    <section class="niche-grid">${niches.map(profile => {
      const metrics = profile.channels.map(channel => ({ channel, ...channelMetrics(channel) }));
      const live = metrics.filter(item => item.live).length;
      const platforms = Object.entries(SOURCES).map(([key, label]) => [label, profile.channels.filter(channel => channel.platform === key).length])
        .filter(([, total]) => total).map(([label, total]) => `<span class="tag tag-${label.toLowerCase()}">${label} ${total}</span>`).join('');
      const total = key => metrics.reduce((value, item) => value + item[key], 0);
      return `<a class="niche-card" href="#niches/${profile.id}" aria-label="Abrir Marca ${escapeHtml(profile.name)}">
        <div class="niche-card-head"><h2>${escapeHtml(profile.name)}</h2>
          <span class="pill ${live ? 'pill-live' : ''}">${live ? `<i class="pulse"></i>${live} ao vivo` : 'Nenhum ao vivo'}</span></div>
        <div class="tags">${platforms || '<span class="tag">Sem canais</span>'}</div>
        <div class="niche-stats"><div><strong>${profile.channels.length}</strong><span>canais</span></div>
          <div><strong>${number.format(total('count'))}</strong><span>msgs / 10 s</span></div>
          <div><strong>${total('clips')}</strong><span>picos</span></div>
          <div><strong class="${total('ready') ? 'accent' : ''}">${total('ready')}</strong><span>para revisar</span></div></div>
        <ul class="niche-channels">${metrics.slice(0, 5).map(item => `<li><i class="state state-${item.state}"></i>
          <span class="name">${escapeHtml(item.channel.stream?.channel ?? item.channel.target.label)}</span>
          <span class="tag tag-${item.channel.platform}">${SOURCES[item.channel.platform]}</span>
          <span class="count">${item.live ? number.format(item.count) : CHANNEL_STATES[item.state]}</span></li>`).join('')}
          ${metrics.length > 5 ? `<li class="more">+ ${metrics.length - 5} canais</li>` : ''}</ul>
        <span class="open">Abrir Marca →</span></a>`;
    }).join('')}</section>`;
}

function channelCard(channel) {
  const metrics = channelMetrics(channel);
  const name = channel.stream?.channel ?? channel.target.label;
  const image = metrics.live ? previewImage(channel.stream) : '';
  const viewers = Number(channel.stream?.viewer_count);
  const capture = channel.capture?.state === 'recording' ? 'Captura ativa' : channel.capture?.state === 'starting' ? 'Iniciando captura' :
    channel.capture?.state === 'retrying' ? 'Reconectando captura' : '';
  const chat = channelActive(channel) ? { receiving: 'Chat ativo', waiting: 'Aguardando chat', unavailable: 'Chat indisponível', quota: 'Chat pausado: cota do YouTube' }[channel.chat] ?? (metrics.live ? 'Chat monitorado' : '') : '';
  const connected = channelActive(channel);
  const calibration = preparation.delays?.[channel.id];
  const delay = calibration?.calibrated
    ? `<span class="flag" title="Medido pelo pico de áudio em ${calibration.samples} cortes">Atraso do chat ${number.format(calibration.delay)} s</span>` : '';
  const quota = channel.quota && connected
    ? `<span class="flag" title="Cota diária da API do YouTube, compartilhada entre os canais. Zera à meia-noite do Pacífico.">Cota ${number.format(channel.quota.used)} / ${number.format(channel.quota.limit)}</span>` : '';
  const compact = !metrics.live && !image;
  const badge = inline => `<span class="badge${inline ? ' badge-inline' : ''} badge-${metrics.state}">${metrics.live ? '<i class="pulse"></i>' : ''}${CHANNEL_STATES[metrics.state]}</span>`;
  return `<article class="channel-card state-${metrics.state}">
    ${compact ? '' : `<div class="preview">${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` :
      `<div class="preview-fallback platform-${channel.platform}"><span>${escapeHtml(name.replace(/^@/, '')[0]?.toUpperCase() ?? '?')}</span></div>`}
      ${badge(false)}
      ${metrics.live ? `<span class="preview-meta">${uptime(channel.stream) ? `No ar há ${uptime(channel.stream)}` : ''}${Number.isFinite(viewers) && viewers > 0 ? ` · ${number.format(viewers)} espectadores` : ''}</span>` : ''}
    </div>`}
    <div class="channel-body">
      <div class="channel-title"><span class="tag tag-${channel.platform}">${SOURCES[channel.platform]}</span><h3>${escapeHtml(name)}</h3>${compact ? badge(true) : ''}</div>
      <p class="channel-sub">${escapeHtml(metrics.live ? channel.stream?.title || channel.stream?.game_name || 'Transmissão ao vivo' : channel.target.url.replace(/^https:\/\/(www\.)?/, ''))}</p>
      ${sparkline(channel.windows, 'Atividade do chat de ' + name)}
      <dl class="channel-stats"><div><dt>Msgs / 10 s</dt><dd>${number.format(metrics.count)}</dd></div>
        <div><dt>Picos</dt><dd>${metrics.clips}</dd></div>
        <div><dt>Para revisar</dt><dd class="${metrics.ready ? 'accent' : ''}">${metrics.ready}</dd></div></dl>
      ${chat || capture || delay || quota ? `<div class="flags">${chat ? `<span class="flag">${escapeHtml(chat)}</span>` : ''}${capture ? `<span class="flag flag-ok">${escapeHtml(capture)}</span>` : ''}${delay}${quota}</div>` : ''}
      ${channel.error ? `<p class="error" role="status">${escapeHtml(channel.error)}</p>` : ''}
      ${!channel.error && channel.capture?.message ? `<p class="channel-note">${escapeHtml(channel.capture.message)}</p>` : ''}
    </div>
    <div class="channel-actions">
      <a class="button" href="#monitor" data-action="niche-monitor" data-id="${channel.id}">Monitorar</a>
      <a class="button icon-button" href="${escapeHtml(channel.target.url)}" target="_blank" rel="noopener noreferrer" title="Abrir canal no site" aria-label="Abrir ${escapeHtml(name)} em nova aba">↗</a>
      <button class="ghost" data-action="${connected ? 'niche-disconnect' : 'niche-connect'}" data-id="${channel.id}">${connected ? 'Desconectar' : 'Conectar'}</button>
    </div></article>`;
}

let channelFilter = 'all';
let nichePlatform = '';

// Disconnected channel: one compact line instead of a full card with an empty chart.
function offlineRow({ channel, clips, ready }) {
  const name = channel.stream?.channel ?? channel.target.label;
  return `<li class="offline-row"><span class="tag tag-${channel.platform}">${SOURCES[channel.platform]}</span>
    <strong>${escapeHtml(name)}</strong><span class="muted">${clips} picos${ready ? ` · <b class="accent">${ready} para revisar</b>` : ''}</span>
    ${channel.error ? `<span class="error">${escapeHtml(channel.error)}</span>` : ''}
    <div class="actions"><a class="button icon-button" href="${escapeHtml(channel.target.url)}" target="_blank" rel="noopener noreferrer" title="Abrir canal no site" aria-label="Abrir ${escapeHtml(name)} em nova aba">↗</a>
    <button class="ghost" data-action="niche-connect" data-id="${channel.id}">Conectar</button></div></li>`;
}

// Publishing channel of a Brand (D13): its own YouTube account, or the Principal channel while it has none.
let brandAccounts = [];
async function refreshAccounts() {
  try {
    const { result } = await api('accounts');
    const changed = JSON.stringify(brandAccounts) !== JSON.stringify(result.accounts);
    brandAccounts = result.accounts;
    // The YouTube status loaded before the accounts may be the Principal's: reload it for the active Brand.
    if (!youtube.unavailable && youtube.accountId !== youtubeAccountId()) { await refreshYoutube(); return true; }
    return changed;
  } catch { return false; }
}
function publishPanel(profile) {
  const account = brandAccounts.find(item => item.brandId === profile.id && item.platform === 'youtube');
  const principal = brandAccounts.find(item => item.id === 'principal-youtube');
  if (!account) {
    // Without its own channel the Brand publishes through Principal: reconnecting that one is the main action here,
    // a separate channel only for this Brand is the secondary one (it refuses the Principal channel, D13).
    const connected = principal?.status?.connected;
    return `<section class="panel publish-panel"><div class="section-head"><h2>Canal de publicação</h2><div class="actions">
      ${connected ? '' : '<button class="primary" data-action="youtube-connect" data-id="principal-youtube">Conectar canal principal</button>'}
      <button class="ghost" data-action="brand-account-create">Usar outro canal só para esta Marca</button></div></div>
      <p>Sem canal próprio: os cortes desta Marca saem pelo canal principal${principal?.status?.channel?.title ? ` (${escapeHtml(principal.status.channel.title)})` : ''}${connected ? '' : ', que está desconectado'}.</p></section>`;
  }
  const status = account.status ?? {};
  const warm = status.warmup;
  const stateLabel = { aquecendo: 'Aquecendo', ativa: 'Ativa', pausada: 'Pausada', desconectada: 'Desconectada' }[account.state] ?? account.state;
  const capacity = status.capacity ?? {};
  const actions = [
    status.connected ? '' : `<button class="primary" data-action="brand-account-connect" data-id="${account.id}">Conectar ao Google</button>`,
    account.state === 'pausada' ? `<button class="ghost" data-action="brand-account-state" data-id="${account.id}:retomar">Retomar</button>`
      : `<button class="ghost" data-action="brand-account-state" data-id="${account.id}:pausada">Pausar envios</button>`,
    status.connected ? `<button class="ghost" data-action="brand-account-disconnect" data-id="${account.id}">Desconectar</button>` : '',
  ].join('');
  return `<section class="panel publish-panel"><div class="section-head"><h2>Canal de publicação</h2><div class="actions">${actions}</div></div>
    <div class="kpis kpis-compact">
      <div class="kpi"><span>Canal</span><strong>${escapeHtml(status.channel?.title ?? account.name)}</strong></div>
      <div class="kpi"><span>Estado</span><strong>${stateLabel}${warm ? `<small> dia ${warm.day} de ${warm.of}</small>` : ''}</strong></div>
      <div class="kpi"><span>Hoje</span><strong>${capacity.planned ?? 0}<small> de ${capacity.limit ?? '-'}</small></strong></div>
      <div class="kpi"><span>Pausa</span><strong>${status.limitUntil ? new Date(status.limitUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Nenhuma'}</strong></div>
    </div>
    ${!status.connected ? '<p>Conecte o canal desta Marca no Google. Na janela do Google, escolha o canal de marca certo.</p>' : ''}
    ${warm ? `<p>Aquecimento: até ${warm.cap} Short${warm.cap > 1 ? 's' : ''} por dia${warm.manual ? ', só publicação manual' : ''}. Regras anti-spam valem para cada canal.</p>` : ''}</section>`;
}
// Login pages open in the user's own Chrome (already signed in); the app window is the fallback.
async function openInBrowser(url) {
  try { await api('open-external', 'POST', { url }); }
  catch { window.open(url, '_blank', 'noopener'); }
}
async function connectAccount(id) {
  const { result } = await api(`accounts/${id}/connect`, 'POST', {});
  await openInBrowser(result.url);
  tell('Autorize na janela do Google e escolha o canal desta Marca. Depois volte para esta tela.');
  const started = Date.now();
  const wait = setInterval(async () => {
    await refreshAccounts();
    if (brandAccounts.find(item => item.id === id)?.status?.connected || Date.now() - started > 5 * 60000) {
      clearInterval(wait);
      if (currentPage() === 'niches' && !dialog.open) render();
    }
  }, 3000);
}

function nicheDetail(profile) {
  selectedNiche = profile.id;
  const metrics = profile.channels.map(channel => ({ channel, ...channelMetrics(channel) }));
  const total = key => metrics.reduce((value, item) => value + item[key], 0);
  const live = metrics.filter(item => item.live).length;
  const counts = { all: metrics.length, live, offline: metrics.filter(item => ['offline', 'waiting'].includes(item.state)).length,
    error: metrics.filter(item => item.state === 'error').length };
  if (!counts[channelFilter] && channelFilter !== 'all') channelFilter = 'all';
  const rank = { live: 0, error: 1, waiting: 2 };
  const nameOf = item => item.channel.stream?.channel ?? item.channel.target.label;
  const platforms = ['twitch', 'kick', 'youtube'].filter(key => metrics.some(item => item.channel.platform === key));
  if (nichePlatform && !platforms.includes(nichePlatform)) nichePlatform = '';
  const platformChips = platforms.length > 1 ? `<div class="chip-row" role="toolbar" aria-label="Filtrar por plataforma">${[['all', 'Todas', metrics.length], ...platforms.map(key => [key, SOURCES[key], metrics.filter(item => item.channel.platform === key).length])]
    .map(([key, label, total]) => `<button type="button" class="chip-filter ${key !== 'all' ? 'chip-' + key : ''}" aria-pressed="${(nichePlatform || 'all') === key}" data-action="niche-platform" data-id="${key}">${label} <span>${total}</span></button>`).join('')}</div>` : '';
  const visible = metrics.filter(item => !nichePlatform || item.channel.platform === nichePlatform)
    .filter(item => channelFilter === 'all' || (channelFilter === 'offline' ? ['offline', 'waiting'].includes(item.state) : item.state === channelFilter))
    .sort((a, b) => (rank[a.state] ?? 3) - (rank[b.state] ?? 3) || String(nameOf(a)).localeCompare(String(nameOf(b)), 'pt-BR'));
  const anyActive = profile.channels.some(channelActive);
  const canConnect = profile.channels.some(channel => !channelActive(channel));
  const tabs = [['all', 'Todos'], ['live', 'Ao vivo'], ['offline', 'Offline'], ['error', 'Com falha']]
    .filter(([key]) => key === 'all' || counts[key])
    .map(([key, label]) => `<button role="tab" aria-selected="${channelFilter === key}" data-action="channel-filter" data-id="${key}">${label}<span>${counts[key]}</span></button>`).join('');
  view.innerHTML = `<a class="back" href="#niches">← Todas as Marcas</a>` +
    heading(escapeHtml(profile.name), `${profile.channels.length} ${profile.channels.length === 1 ? 'canal' : 'canais'} · ${live} ao vivo`, `<div class="actions">
      ${canConnect && profile.channels.length ? '<button class="ghost" data-action="niche-connect">Conectar pendentes</button>' : ''}
      ${anyActive ? '<button class="ghost" data-action="niche-disconnect">Desconectar todos</button>' : ''}
      <a class="button" href="#queue" data-action="niche-queue">Ver cortes</a>
      <button class="primary" data-action="niche-add">+ Adicionar canal</button></div>`) + `
    ${profile.channels.some(channel => channel.platform === 'kick') ? kickSetupPanel() : ''}
    ${brandAccounts.length ? publishPanel(profile) : ''}
    <div class="kpis kpis-compact">
      <div class="kpi"><span>Ao vivo</span><strong>${live}<small> de ${metrics.length}</small></strong></div>
      <div class="kpi"><span>Mensagens por 10 s</span><strong>${number.format(total('count'))}</strong></div>
      <div class="kpi"><span>Picos detectados</span><strong>${total('clips')}</strong></div>
      <div class="kpi accent"><span>Prontos para revisar</span><strong>${total('ready')}</strong></div>
    </div>
    ${metrics.length ? `<div class="niche-bar"><div class="tabs status-tabs" role="tablist" aria-label="Filtrar canais">${tabs}</div>${platformChips}</div>
      <section class="channel-grid">${visible.filter(item => item.state !== 'offline').map(item => channelCard(item.channel)).join('')}</section>
      ${(() => {
        const offline = visible.filter(item => item.state === 'offline');
        if (!offline.length) return '';
        const { slice, pager } = paginate('offline-' + profile.id, offline);
        return `<section class="offline-list" data-list="offline-${profile.id}"><h2 class="group-title">Desconectados <span>${offline.length}</span></h2>
          <ul>${slice.map(item => offlineRow(item)).join('')}</ul>${pager}</section>`;
      })()}` :
      '<div class="empty"><p>Adicione um canal da Twitch, Kick ou YouTube para começar a acompanhar.</p><button class="primary" data-action="niche-add">+ Adicionar canal</button></div>'}`;
}

function nichesPage(id) {
  if (!serverMode) {
    view.innerHTML = heading('Marcas', 'Abra o Cut Clip pelo executável para acompanhar canais.');
    return;
  }
  if (nichesUnavailable) {
    view.innerHTML = heading('Marcas', NICHE_RESTART);
    return;
  }
  const profile = id && niches.find(item => item.id === id);
  // Opening a Brand makes it the active one (D13).
  if (profile) {
    if (profile.id !== brandId) { setBrand(profile.id, { quiet: true }); renderBrandPicker(); }
    return nicheDetail(profile);
  }
  nicheOverview();
}

function nicheConnect(channelId) {
  const profile = niches.find(item => item.id === selectedNiche);
  const platforms = new Set(profile.channels.filter(channel => channelId ? channel.id === channelId : !channelActive(channel))
    .map(channel => channel.platform));
  const secret = (name, label, required = true) =>
    `<label>${label}<input name="${name}" type="password" autocomplete="off" spellcheck="false" ${required && !hasSaved(name) ? 'required' : ''}${hasSaved(name) ? ' placeholder="Usar o salvo neste computador"' : ''}></label>`;
  const youtubeSaved = hasSaved('youtubeKey') || hasSaved('youtubeOAuth');
  formDialog('Conectar canais', `
    ${platforms.has('twitch') ? secret('twitchToken', 'Token de usuário da Twitch (user:read:chat)', !!channelId) : ''}
    ${platforms.has('kick') ? kickReceiverFields('kickRelay', 'kickKey', !!channelId, channelId ? live.kickConfig?.relay : '') : ''}
    ${platforms.has('youtube') ? `${secret('youtubeKey', 'Chave da API do YouTube', false)}
      ${secret('youtubeOAuth', 'Token OAuth de leitura do YouTube', false)}<p>${youtubeSaved ? 'Deixe em branco para usar a credencial salva.'
        : !youtube.unavailable && youtube.connected ? 'Deixe em branco para usar o login do YouTube feito em Contas, que se renova sozinho.'
        : 'Informe uma chave da API, ou conecte o YouTube em Contas para não precisar de chave.'}</p>` : ''}
    ${rememberField()}
    <p>${channelId ? '' : 'Preencha apenas as plataformas que deseja conectar. '}Campos em branco usam as credenciais salvas na tela Credenciais.</p>`, async data => {
    const { result } = await api(`niches/${profile.id}/connection${channelId ? '/' + channelId : ''}`, 'POST', Object.fromEntries(data));
    niches = result.profiles;
    await refreshCredentials();
  });
}

let closeEditor;

function render() {
  if (!ready) return;
  view.classList?.remove('page-board');
  const pages = { home: homePage, monitor: monitorPage, niches: nichesPage, queue: queuePage, editor: editorPage, calendar: calendarPage, accounts: accountsPage, credentials: credentialsPage, parameters: parametersPage };
  const [requested, param] = location.hash.slice(1).split('/');
  const page = Object.hasOwn(pages, requested) ? requested : 'monitor';
  const niche = page === 'niches' && niches.find(item => item.id === param);
  renderBrandPicker();
  document.querySelector('#breadcrumb').textContent = niche ? `${PAGE_NAMES.niches} / ${niche.name}` : `${brandName()} / ${PAGE_NAMES[page]}`;
  const mode = document.querySelector('#mode');
  mode.textContent = { twitch: 'Twitch ao vivo', kick: 'Kick ao vivo', demo: 'Modo simulado' }[source] ?? 'Canal da Marca';
  mode.hidden = page !== 'monitor';
  document.querySelectorAll('[data-page]').forEach(link => {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (page === 'editor' && closeEditor) return;
  if (closeEditor) {
    closeEditor();
    closeEditor = undefined;
  }
  // The boards redraw every few seconds; keep where the user scrolled to in each column and on the page.
  const columnsOf = () => [...(view.querySelectorAll?.('.column-cards') ?? [])];
  const columns = columnsOf().map(element => element.scrollTop);
  const pageScroll = window.scrollY ?? 0;
  const key = `${page}/${param ?? ''}`;
  const samePage = renderedPage === key;
  pages[page](param);
  renderedPage = key;
  if (samePage) {
    columnsOf().forEach((element, index) => { element.scrollTop = columns[index] ?? 0; });
    window.scrollTo?.(0, pageScroll);
  }
}

let renderedPage = '';

const currentPage = () => location.hash.slice(1).split('/')[0] || 'monitor';

function editorPage() {
  view.innerHTML = heading('Editor de clipes', 'Enquadre a webcam e o conteúdo e assista à composição vertical.') + '<section id="clip-editor"></section>';
  closeEditor = CutClipEditor.mount(view.querySelector('#clip-editor'));
}

function openDialog(title, content) {
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.classList.remove('prepared-dialog');
  dialog.innerHTML = `<div class="row dialog-head"><h2 id="dialog-title">${title}</h2><button data-action="close" aria-label="Fechar">×</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}

async function closeCutClip() {
  const button = document.querySelector('#local-app');
  if (button.disabled) return;
  const label = button.querySelector?.('.nav-text') ?? button;
  button.disabled = true;
  label.textContent = 'Fechando…';
  try {
    await writes;
    await api('server-control', 'POST', { action: 'close' });
    window.close();
    // If the browser keeps the window (it ignores close() on windows it did not open), say so instead of showing a dead panel.
    setTimeout(() => {
      document.body.innerHTML = '<main class="closed-state"><h1>Cut Clip encerrado</h1><p>O servidor foi desligado. Pode fechar esta janela.</p></main>';
    }, 1500);
  } catch (error) {
    button.disabled = false;
    label.textContent = 'Fechar Cut Clip';
    tell(error.message, 'error');
  }
}

// Whole lives imported as VOD: each one shows where the analysis is and how many clips it sent to the queue.
const VOD_STATUS = { aguardando: 'Aguardando o arquivo', processando: 'Analisando', 'aguardando curador': 'Aguardando curador', pronto: 'Concluída', falhou: 'Falhou', cancelado: 'Cancelada' };
function vodPanel() {
  if (vodUnavailable || !vodImports.length) return '';
  const rows = vodImports.slice(0, 6).map(item => {
    const progress = item.progress?.total ? Math.round((item.progress.done / item.progress.total) * 100) : null;
    const clips = item.clipIds?.length ?? 0;
    const detail = item.status === 'falhou' ? item.error ?? 'A análise falhou.'
      : item.status === 'processando' ? `${item.stage}${item.progress?.total ? ` (${item.progress.done} de ${item.progress.total})` : ''}`
        : item.status === 'pronto' ? (clips ? `${clips} ${clips === 1 ? 'corte enviado' : 'cortes enviados'} para a fila · ${item.candidates?.length ?? 0} momentos analisados` : item.stage)
          : item.stage;
    const waitingCurator = item.status === 'aguardando curador';
    const actions = [
      waitingCurator ? `<button data-action="vod-curator" data-id="${item.id}" title="Aplica a avaliação que o /curar-vod gravou">Aplicar avaliação</button>
        <button data-action="vod-auto" data-id="${item.id}" title="Escolhe os momentos pela nota automática do app, sem esperar o curador">Usar nota automática</button>
        ${item.count < 15 ? `<button data-action="vod-widen" data-id="${item.id}" title="Pede mais cortes: transcreve só os momentos novos e reaproveita o resto">Mais cortes</button>` : ''}` : '',
      ['pronto', 'aguardando curador'].includes(item.status) ? `<button data-action="vod-moments" data-id="${item.id}">Ver momentos</button>` : '',
      ['falhou', 'cancelado'].includes(item.status) ? `<button data-action="vod-retry" data-id="${item.id}">Refazer</button>` : '',
      `<button class="no" data-action="vod-remove" data-id="${item.id}" title="Apaga a gravação da live do disco; cortes já prontos continuam">${item.status === 'processando' ? 'Cancelar' : 'Apagar gravação'}</button>`,
    ].join('');
    return `<li class="vod-row ${item.status === 'falhou' ? 'is-error' : ''}">
      <div class="vod-main"><div class="vod-title"><span class="tag tag-vod">${escapeHtml(item.channel)}</span><h3>${escapeHtml(item.name)}</h3></div>
        <p class="vod-meta"><span class="vod-status">${VOD_STATUS[item.status] ?? item.status}</span>${Number.isFinite(item.duration) ? ` · ${clock(Math.round(item.duration))}` : ''} · ${escapeHtml(detail)}</p>
        ${item.status === 'processando' ? `<div class="vod-bar" role="progressbar" aria-label="Progresso da análise" ${progress === null ? '' : `aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100"`}><span style="width:${progress ?? 12}%" class="${progress === null ? 'is-indeterminate' : ''}"></span></div>` : ''}</div>
      <div class="actions">${actions}</div></li>`;
  }).join('');
  const busy = vodImports.filter(item => ['processando', 'aguardando curador', 'aguardando'].includes(item.status)).length;
  const failed = vodImports.filter(item => item.status === 'falhou').length;
  const status = failed ? ['bad', `${failed} com falha`] : busy ? ['wait', `${busy} em andamento`] : ['idle', `${vodImports.length} concluída${vodImports.length === 1 ? '' : 's'}`];
  return accordion('vod', { title: 'Lives completas', purpose: 'Gravações inteiras analisadas para achar os melhores momentos.', status,
    body: `<ul class="vod-list">${rows}</ul>` }).replace('<details class="acc"', `<details class="acc vod-panel"${busy && !panelsTouched ? ' open' : ''}`);
}

function importVod() {
  openDialog('Importar live completa', `<form id="vod-form">
    <label>Origem<select name="mode">${options([['link', 'Link da live gravada (YouTube, Twitch ou Kick)'], ['file', 'Arquivo no computador']], 'link')}</select></label>
    <label>Link da live<input name="sourceUrl" type="url" maxlength="500" required placeholder="https://www.twitch.tv/videos/..."></label>
    <label data-only="file" hidden>Gravação da live<input name="video" type="file" accept="video/*,.mp4,.webm,.mkv,.mov"></label>
    <label>Canal do streamer<input name="channel" maxlength="60" placeholder="Pelo link, vem da própria live"></label>
    <label>Jogo ou assunto<input name="topic" maxlength="80" placeholder="Ex.: GTA VI"></label>
    <label>Quantos cortes<select name="count">${options([3, 4, 5, 6, 8, 10, 12, 15].map(value => [value, `${value} cortes`]), 3)}</select></label>
    <p>Lives longas rendem mais: de 10 a 15 cortes para lives de várias horas. Cada corte pedido transcreve cerca de 5 momentos (uns 4 minutos de análise por corte).</p>
    <label>Quem escolhe os momentos<select name="judge">${options([['curador', 'Curador no Claude Code (recomendado)'], ['heuristica', 'Nota automática do app']], 'curador')}</select></label>
    <p data-judge-hint>Com o curador, a análise para em "Aguardando curador": no Claude Code, digite <code>/curar-vod</code> para avaliar e enviar os melhores momentos para a fila.</p>
    <label>Webcam na gravação<select name="camera">${options(cameraOptions, 'auto')}</select></label>
    <p>O Cut Clip mede o volume da live inteira, transcreve só os momentos mais altos, dá nota a cada um e manda os melhores para a fila. Pelo link, baixa só o áudio para a análise e só os trechos escolhidos em vídeo. Os cortes de live completa não são publicados sozinhos: revise e aprove na fila.</p>
    <p id="vod-status" role="status"></p><div class="actions"><button type="button" data-action="close">Fechar</button><button class="primary">Importar e analisar</button></div></form>`);
  const vodForm = dialog.querySelector('#vod-form');
  // Link: the link is the source and the channel comes from it. File: the file and the channel are required, the link is optional.
  const syncMode = () => {
    const byFile = vodForm.elements.mode.value === 'file';
    vodForm.querySelector('[data-only="file"]').hidden = !byFile;
    vodForm.elements.video.required = byFile;
    vodForm.elements.sourceUrl.required = !byFile;
    vodForm.elements.channel.required = byFile;
    vodForm.elements.sourceUrl.closest('label').firstChild.textContent = byFile ? 'Link da live (opcional)' : 'Link da live';
    vodForm.elements.channel.placeholder = byFile ? 'Ex.: Bistecone' : 'Pelo link, vem da própria live';
  };
  vodForm.elements.mode.addEventListener('change', syncMode);
  vodForm.elements.judge.addEventListener('change', () => { vodForm.querySelector('[data-judge-hint]').hidden = vodForm.elements.judge.value !== 'curador'; });
  vodForm.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const status = form.querySelector('#vod-status');
    const submit = form.querySelector('button.primary');
    const file = data.get('video');
    const byLink = data.get('mode') === 'link';
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    status.classList.remove('error');
    status.textContent = byLink ? 'Enviando o link para análise…' : 'Copiando a gravação para o Cut Clip. Arquivos de várias horas levam alguns minutos…';
    try {
      const common = { channel: data.get('channel'), topic: data.get('topic'), count: Number(data.get('count')), camera: data.get('camera'), judge: data.get('judge') };
      if (byLink) {
        await api('vod', 'POST', { ...common, url: data.get('sourceUrl') });
        if (form.isConnected) dialog.close();
        tell('Link recebido. O Cut Clip baixa o áudio, analisa e manda os melhores momentos para a fila.', 'success');
        await refreshVod();
        render();
        return;
      }
      const { result } = await api('vod', 'POST', { ...common, name: file.name, sourceUrl: data.get('sourceUrl') });
      const response = await fetch(`/api/vod/${result.id}/video`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      if (!response.ok) {
        const message = (await response.json().catch(() => null))?.error ?? 'Não foi possível importar o arquivo.';
        await fetch(`/api/vod/${result.id}`, { method: 'DELETE' }).catch(() => {});
        throw new Error(message);
      }
      if (form.isConnected) dialog.close();
      tell('Live importada. A análise roda em segundo plano e os melhores momentos vão para a fila.', 'success');
      await refreshVod();
      render();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
      if (!form.isConnected) tell(error.message, 'error');
    }
  });
}

// Every analysed moment of a VOD, best first; the user can send any of them to the queue.
const VOD_KIND = { conflito: 'Conflito', reacao: 'Reação', marco: 'Marco', misterio: 'Mistério', desafio: 'Desafio', transformacao: 'Transformação', terceiro: 'Terceiro citado', outro: 'Outro' };
async function vodMoments(id) {
  openDialog('Momentos da live', '<div class="sk sk-panel" aria-hidden="true"></div><p role="status">Carregando os momentos…</p>');
  let item;
  try { ({ result: item } = await api(`vod/${id}`)); } catch (error) {
    openDialog('Momentos da live', `<p class="error">${escapeHtml(error.message)}</p><div class="actions"><button type="button" data-action="close">Fechar</button><button data-action="vod-moments" data-id="${id}">Tentar de novo</button></div>`);
    return;
  }
  const scores = new Map((item.scores ?? []).map(score => [score.id, score]));
  const rows = (item.candidates ?? []).map(candidate => ({ candidate, score: scores.get(candidate.id) }))
    .sort((a, b) => (b.score?.nota ?? 0) - (a.score?.nota ?? 0));
  const chosen = new Set(item.chosen ?? []);
  const body = rows.length ? rows.map(({ candidate, score }) => {
    const taken = chosen.has(candidate.id);
    const label = score?.eliminado ? `Descartado: ${score.eliminado}` : score?.gancho ? `“${score.gancho}”` : 'Sem frase de destaque';
    return `<label class="vod-moment ${taken ? 'is-taken' : ''}">
      <input type="checkbox" name="ids" value="${candidate.id}" ${taken ? 'checked disabled' : ''}>
      <span class="vod-score">${score?.nota ?? 0}</span>
      <span class="vod-moment-text"><b>${clock(Math.round(candidate.centro))}</b> · ${VOD_KIND[score?.tipo] ?? 'Outro'}${taken ? ' · na fila' : ''}<small>${escapeHtml(label)}</small></span></label>`;
  }).join('') : '<p class="column-empty">Nenhum momento foi analisado nesta live.</p>';
  const waiting = item.status === 'aguardando curador';
  const judged = (item.scores ?? []).some(score => score.juiz === 'curador');
  const intro = waiting ? 'Prévia pela nota automática. A escolha sai depois que o curador avaliar (/curar-vod no Claude Code).'
    : `Nota de 0 a 100 ${judged ? 'dada pelo curador' : 'pela nota automática do app'}. Acima de 60 vai sozinho para a fila; marque outros para enviar também.`;
  openDialog('Momentos da live', `<form id="vod-moments">
    <p>${escapeHtml(item.name)} · ${intro}</p>
    <div class="vod-moments">${body}</div>
    <p id="vod-moments-status" role="status"></p>
    <div class="actions"><button type="button" data-action="close">Fechar</button>${rows.length && !waiting ? '<button class="primary">Enviar marcados para a fila</button>' : ''}</div></form>`);
  if (waiting) dialog.querySelectorAll('#vod-moments input[name="ids"]').forEach(input => { input.disabled = true; });
  dialog.querySelector('#vod-moments').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const ids = [...form.querySelectorAll('input[name="ids"]:checked:not(:disabled)')].map(input => Number(input.value));
    const status = form.querySelector('#vod-moments-status');
    const submit = form.querySelector('button.primary');
    if (!ids.length) { status.textContent = 'Marque pelo menos um momento que ainda não está na fila.'; return; }
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    try {
      await api(`vod/${id}/choose`, 'POST', { ids });
      dialog.close();
      tell(`${ids.length} ${ids.length === 1 ? 'momento enviado' : 'momentos enviados'} para a fila de preparação.`, 'success');
      await Promise.all([refreshVod(), refreshMonitoring()]);
      render();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
    }
  });
}

async function refreshVod() {
  try {
    const { result } = await api('vod');
    const changed = vodUnavailable || JSON.stringify(vodImports) !== JSON.stringify(result.imports);
    vodUnavailable = false;
    vodImports = result.imports;
    if (changed && !dialog.open && currentPage() === 'queue') renderUnlessBusy();
  } catch (error) {
    if (error.status === 404 && !vodUnavailable) { vodUnavailable = true; renderUnlessBusy(); }
  }
}

function importRecording(clip) {
  const streams = [...new Map(live.clips.slice().sort((a, b) => b.index - a.index)
    .map(item => [item.streamId, `${channelName(item)} · ${brasilia.format(new Date(item.detectedAt))} (Brasília)`])).entries()];
  openDialog('Importar gravação autorizada', `<form id="recording-form">
    <label>Transmissão<select name="stream">${options(streams, clip?.streamId)}</select></label>
    <label>Gravação da live<input name="video" type="file" accept="video/*,.mp4,.webm,.mkv,.mov" required></label>
    <label>Início do arquivo na live<input name="offset" placeholder="12:38:00" value="00:00:00" required></label>
    <p>Use 00:00:00 se importar a live inteira. Se importar só uma parte${clip ? `, inclua o trecho entre ${clock(clip.start)} e ${clock(clip.end)} e deixe folga antes e depois` : ', informe em que horário da live o arquivo começa'}.</p>
    <label>Webcam na gravação<select name="camera">${options(cameraOptions, 'auto')}</select></label>
    <label>Jogo ou assunto<input name="topic" maxlength="80" placeholder="Ex.: GTA VI"></label>
    <label>Legenda SRT da gravação (opcional)<input name="captions" type="file" accept=".srt"></label>
    <p>Se você não informar um SRT com os tempos relativos ao arquivo, o Cut Clip usa o Whisper local quando estiver configurado.</p>
    <p id="recording-status" role="status"></p><div class="actions"><button type="button" data-action="close">Fechar</button><button class="primary">Importar e preparar</button></div></form>`);
  dialog.querySelector('#recording-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const status = form.querySelector('#recording-status');
    const submit = form.querySelector('button.primary');
    const match = /^(\d{1,4}):([0-5]\d):([0-5]\d)$/.exec(data.get('offset').trim());
    if (!match) { status.textContent = 'Informe o início da mídia no formato 00:00:00.'; return; }
    const offset = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    const file = data.get('video');
    const captions = data.get('captions');
    submit.disabled = true;
    status.textContent = 'Copiando a gravação para o Cut Clip…';
    try {
      const { result } = await api('preparation/sources', 'POST', {
        streamId: data.get('stream'), offset, name: file.name, camera: data.get('camera'), topic: data.get('topic'),
      });
      const upload = async (kind, contents) => {
        const response = await fetch(`/api/preparation/sources/${result.id}/${kind}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: contents });
        if (!response.ok) throw new Error((await response.json()).error ?? 'Não foi possível importar o arquivo.');
      };
      if (captions.size) await upload('captions', captions);
      await upload('video', file);
      if (form.isConnected) dialog.close();
      tell('Gravação importada. A fila vai preparar os momentos cobertos pelo arquivo.', 'success');
      await refreshPreparation();
      render();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      submit.disabled = false;
      if (!form.isConnected) tell(error.message, 'error');
    }
  });
}

function publishSummary(clip) {
  const post = publicationFor(clip);
  if (!post) return '';
  const when = post.slot_at ? ` · ${brasilia.format(post.slot_at)} (Brasília)` : '';
  const link = post.video_id && ['agendado', 'publicado', 'teste', 'travado'].includes(post.status)
    ? ` · <a class="text-button" href="https://www.youtube.com/shorts/${encodeURIComponent(post.video_id)}" target="_blank" rel="noopener noreferrer">Abrir no YouTube ↗</a>` : '';
  return `<p class="publish publish-${post.status}">${escapeHtml(PUBLISH_STATUS[post.status] ?? post.status)}${escapeHtml(when)}${link}</p>
    ${post.error ? `<p class="error">${escapeHtml(post.error)}</p>` : ''}`;
}

function publishControls(clip, shortReady) {
  if (!youtube.connected) return '';
  const post = publicationFor(clip);
  if (post && ['planejado', 'agendado', 'teste'].includes(post.status)) return `<button data-action="publish-veto" data-id="${clip.id}">Cancelar publicação</button>`;
  if (!shortReady || (post && !['cancelado', 'expirado', 'falhou', 'travado'].includes(post.status))) return '';
  return `<button class="primary" data-action="publish-now" data-id="${clip.id}">Publicar no YouTube</button>
    <button data-action="publish-at" data-id="${clip.id}">Agendar</button>`;
}

// Two ways to publish: the best audience hour in 24 h, or the best within the next 2 h.
// The times are filled in by fillSlots() as soon as the dialog opens.
function publishButtons(id, approve) {
  const verb = approve ? 'Aprovar e publicar' : 'Publicar';
  return `<button class="primary" data-action="publish-best" data-id="${id}" title="Agenda no horário de maior audiência das próximas 24 horas">${verb} no melhor horário<span class="slot-preview" data-slot="best">calculando...</span></button>
    <button data-action="publish-soon" data-id="${id}" title="Agenda no melhor horário das próximas 2 horas">${verb} mais rápido<span class="slot-preview" data-slot="soon">calculando...</span></button>`;
}
const slotLabel = time => new Date(time).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit' });
async function fillSlots(id) {
  const targets = [...dialog.querySelectorAll('[data-slot]')];
  if (!targets.length) return;
  try {
    const { result } = await api(`publications/${id}/preview`);
    for (const element of targets) element.textContent = result[element.dataset.slot] ? slotLabel(result[element.dataset.slot]) : 'sem horário livre';
  } catch { targets.forEach(element => { element.textContent = ''; }); }
}

const chosenVersion = () => dialog.querySelector('#publish-version')?.value === 'longo' ? 'longo' : 'curto';

// Footer of the review dialog in three groups: the decision, the publication and the other tools.
function reviewActions(clip, { ready, shortReady, canApprove, reserved, job, origin }) {
  const id = clip.id;
  const post = publicationFor(clip);
  const longDuration = job?.publication?.duration;
  const longReady = ready && job?.status === 'ready' && Number.isFinite(longDuration) && longDuration <= 180;
  const pickVersion = shortReady && longReady
    ? `<label class="version-pick">Versão<select id="publish-version">
        <option value="curto">Curta · ${number.format(Math.round(job.publication.short.duration))} s</option>
        <option value="longo">Longa · ${number.format(Math.round(longDuration))} s</option></select></label>`
    : longReady && !shortReady ? '<input type="hidden" id="publish-version" value="longo">' : '';
  shortReady = shortReady || longReady;
  const scheduled = post && ['planejado', 'enviando', 'agendado', 'teste'].includes(post.status);
  const decision = clip.status === 'rejected'
    ? `<p class="action-note">Reprovado. Os arquivos deste corte serão excluídos 10 minutos após a reprovação.</p>
      <button data-action="quick-restore" data-id="${id}">Voltar para Revisar</button>`
    : clip.status === 'approved'
      ? `<p class="action-note">Aprovado.${youtube.connected ? (scheduled ? ' Já está na fila de publicação.' : ' Sem horário no YouTube ainda.') : ''}</p>
        <button data-action="quick-restore" data-id="${id}" title="Tira da aprovação e devolve o corte para Revisar">Desfazer aprovação</button>`
      : canApprove
        ? `${youtube.connected && shortReady
          ? `${publishButtons(id, true)}<button class="ok" data-action="approve-only" data-id="${id}" title="Move para a pilha Aprovado sem agendar. Você agenda depois, pela fila">Só aprovar</button>`
          : `<button class="primary" data-action="approve" data-id="${id}">Aprovar</button>`}`
        : '';
  const reject = clip.status === 'rejected' || reserved || scheduled ? ''
    : `<button class="danger" data-action="reject" data-id="${id}" title="Move para Reprovado. Os arquivos são excluídos do computador 10 minutos depois">Reprovar e excluir</button>`;
  let publish = '';
  if (youtube.connected && scheduled) publish = `<span class="action-note">Vai ao ar a versão ${post.payload?.version === 'longo' ? 'longa' : 'curta'}.</span>
    <button data-action="publish-veto" data-id="${id}" title="Remove o horário. O Short não vai ao ar">Cancelar publicação</button>`;
  else if (youtube.connected && shortReady && clip.status !== 'rejected' && (!post || ['cancelado', 'expirado', 'falhou', 'travado'].includes(post.status))) {
    publish = `${pickVersion}${clip.status === 'approved' ? publishButtons(id, false) : ''}
      <button data-action="publish-at" data-id="${id}" title="Aprova e publica no horário que você escolher">Escolher horário</button>`;
  }
  const tools = [`<a class="button" href="${origin}" target="_blank" rel="noopener noreferrer">Abrir live de origem ↗</a>`,
    !clip.detectedAt ? '<a class="button" href="#editor" data-action="close">Editor</a>' : '',
    clip.detectedAt && !ready && (!job || job.status === 'failed') ? `<button data-action="add-recording" data-id="${id}">Importar gravação</button>` : '',
    job?.status === 'failed' ? `<button data-action="retry-preparation" data-id="${id}">Tentar preparar de novo</button>` : '',
    ready && job.status !== 'removed' ? `<button data-action="edit-texts" data-id="${id}" title="Troca o título, a descrição e o texto que aparece no vídeo">Editar textos</button>` : '',
    ready ? `<button data-action="retry-preparation" data-id="${id}" title="Gera de novo o gancho, a legenda e as duas versões com as regras mais recentes">Refazer vídeo</button>` : '']
    .filter(Boolean).join('');
  const group = (title, body) => body.trim() ? `<div class="action-group"><h3>${title}</h3><div class="actions">${body}</div></div>` : '';
  return `<div class="review-actions dialog-copy">${group('Decisão', decision + reject)}${group('YouTube', publish)}${group('Ferramentas', tools)}</div>`;
}

function review(clip) {
  const reserved = state.slots.some(slot => slot.clipId === clip.id);
  const job = watchable(clip);
  const ready = job?.status === 'ready';
  const shortReady = ready && Number.isFinite(job.publication?.short?.duration);
  const canApprove = ready || !clip.detectedAt;
  const path = `/api/preparation/${clip.id}`;
  const origin = clip.sourceUrl ?? (clip.source === 'kick' ? 'https://kick.com/' + encodeURIComponent(clip.channel)
    : TWITCH + (clip.detectedAt ? '/videos' : ''));
  const signals = clip.signals ?? {};
  const chatFacts = [`${number.format(clip.ratio)}× o volume normal do chat`,
    Number.isFinite(signals.chatters) ? `${signals.chatters} pessoas diferentes (${number.format(signals.breadth)}× o normal)` : '',
    Number.isFinite(signals.laughs) && signals.laughs > 0 ? `${Math.round(signals.laughs * 100)}% das mensagens rindo` : '',
    Number.isFinite(signals.reactions) && signals.reactions > 0 ? `${Math.round(signals.reactions * 100)}% com reação` : '',
    signals.trigger === 'reactions' ? `onda de reações ${number.format(signals.reactionRatio)}× o normal` : ''].filter(Boolean);
  const moment = job?.publication?.moment;
  const audioFact = moment?.found ? `Momento ajustado pelo áudio: pico de +${number.format(moment.gain)} dB, ${number.format(moment.chat - moment.audio)} s antes da reação do chat.`
    : moment?.chat !== undefined ? 'Sem pico claro no áudio. O momento usa o atraso estimado do chat.' : '';
  const evidence = clip.manual ? escapeHtml(clip.reason) : `Pico do chat com ${chatFacts.join(', ')}.${audioFact ? ' ' + audioFact : ''}`;
  const message = job?.status === 'removed' ? 'O vídeo já está no YouTube e foi removido deste computador para liberar espaço.'
    : clip.detectedAt ? job?.error ?? (job?.status === 'capturing' ? 'O Cut Clip está aguardando o vídeo após o pico.' : job ? 'A preparação está na fila ou em processamento.' : 'Importe uma gravação que cubra este momento.') : 'Dados simulados de chat.';
  const reviewTitle = ready && clip.title ? clip.title.replace(/ \| [^|]+$/, '') : '';
  const when = [pickedAt(clip), preparedAt(job)].filter(Boolean).map(escapeHtml).join(' · ');
  const info = `<div class="review-info">
    ${reviewTitle ? `<h3 class="review-title">${escapeHtml(reviewTitle)}</h3>` : ''}
    <div class="chips"><span class="chip">${clock(clip.start)} - ${clock(clip.end)}</span><span class="chip">${escapeHtml(channelName(clip))}</span></div>
    ${when ? `<p class="review-when">${when}</p>` : ''}
    ${job?.refreshing ? '<p class="yt-note warn">Mostrando a versão anterior. A versão no formato novo está sendo preparada.</p>' : ''}
    <p class="review-evidence">${evidence}</p>${publishSummary(clip)}</div>`;
  openDialog(ready ? 'Assistir e revisar clipe' : escapeHtml(clip.title ?? 'Revisar momento'), `${ready ? `<div class="prepared-content"><div class="review-media">
      ${shortReady ? `<div class="tabs version-tabs" role="tablist" aria-label="Versão do corte">
        <button role="tab" aria-selected="false" data-version="curto">Curta · ${number.format(Math.round(job.publication.short.duration))} s</button>
        <button role="tab" aria-selected="true" data-version="clipe">Longa · ${number.format(Math.round(job.publication.duration))} s</button></div>` : ''}
      <video id="prepared-video" src="${path}/clipe.mp4" controls playsinline preload="metadata" aria-label="Clipe preparado"></video>
      ${job.publication.webcam?.mode === 'remembered' ? '<p class="review-note">A webcam não foi detectada neste corte. Usei a posição das últimas detecções deste canal.</p>' : ''}
      ${job.publication.webcam?.mode === 'full-frame' ? '<p class="review-note">A moldura da webcam ficou incerta. O vídeo usa o quadro original inteiro.</p>' : ''}
      ${job.publication.short?.error ? `<p class="review-note">Versão curta indisponível: ${escapeHtml(job.publication.short.error)}</p>` : ''}</div>
      <div class="review-side">${info}
        <section class="review-section"><div class="review-section-head"><h3>Texto de publicação</h3><label>Rede<select id="prepared-platform">${options([['youtube', 'YouTube Shorts'], ['instagram', 'Instagram Reels'], ['tiktok', 'TikTok']], 'youtube')}</select></label></div><div id="prepared-text"></div></section>
        <section class="review-section"><h3>Baixar</h3><div class="actions">${shortReady ? `<a class="button" href="${path}/curto.mp4?download=1">Baixar curta (Shorts)</a>` : ''}<a class="button" href="${path}/clipe.mp4?download=1">${shortReady ? 'Baixar longa (TikTok)' : 'Baixar MP4'}</a>${job.publication.hasCaptions === false ? '' : `<a class="button" href="${path}/legendas.srt?download=1">Legenda SRT</a>`}<a class="button" href="${path}/publicacao.json?download=1">Metadados</a></div></section>
      </div></div>` : `<div class="review-body">${info}<p class="review-message${job?.error ? ' error' : ''}">${escapeHtml(message)}</p></div>`}
    ${reviewActions(clip, { ready, shortReady, canApprove, reserved, job, origin })}`);
  dialog.classList.toggle('prepared-dialog', ready);
  void fillSlots(clip.id);
  if (ready) {
    const network = dialog.querySelector('#prepared-platform');
    const text = dialog.querySelector('#prepared-text');
    const video = dialog.querySelector('#prepared-video');
    const tabs = [...dialog.querySelectorAll('[data-version]')];
    // Short version for YouTube Shorts (monetizes at any length); long one for TikTok rewards (over 1 minute).
    const pick = version => {
      if (!tabs.length || video.getAttribute('src').endsWith(`/${version}.mp4`)) return;
      video.setAttribute('src', `${path}/${version}.mp4`);
      tabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.version === version)));
    };
    tabs.forEach(tab => tab.addEventListener('click', () => pick(tab.dataset.version)));
    const show = () => {
      const post = job.publication[network.value];
      const version = shortReady && network.value !== 'tiktok' ? 'curto' : 'clipe';
      const duration = version === 'curto' ? job.publication.short.duration : job.publication.duration;
      pick(version);
      const field = (id, label, control) => `<div class="field"><label>${label}${control}</label><button type="button" class="ghost copy-field" data-target="${id}">Copiar</button></div>`;
      text.innerHTML = `${field('field-title', 'Título', `<input id="field-title" readonly value="${escapeHtml(post.title)}">`)}${field('field-description', 'Descrição', `<textarea id="field-description" readonly rows="4">${escapeHtml(post.description)}</textarea>`)}${field('field-tags', 'Hashtags', `<input id="field-tags" readonly value="${escapeHtml(post.hashtags.join(' '))}">`)}<div class="chips">${shortReady ? `<span class="chip">${version === 'curto' ? 'Versão curta' : 'Versão longa'}</span>` : ''}<span class="chip">${number.format(duration)} s</span><span class="chip">${job.publication.hasCaptions === false ? 'Sem falas transcritas' : 'Legendado'}</span></div>`;
    };
    text.addEventListener('click', async event => {
      const button = event.target.closest?.('.copy-field');
      if (!button) return;
      try {
        await navigator.clipboard.writeText(text.querySelector(`#${button.dataset.target}`).value);
        tell('Copiado.', 'success');
      } catch { tell('Não foi possível copiar. Selecione o texto e use Ctrl+C.', 'error'); }
    });
    network.addEventListener('change', show);
    show();
  }
}

function formDialog(title, fields, onSubmit) {
  openDialog(title, `<form>${fields}<p class="error" role="alert" hidden></p><div class="actions"><button type="button" data-action="close">Cancelar</button><button class="primary">Salvar</button></div></form>`);
  dialog.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button.primary');
    submit.disabled = true;
    let error;
    try { error = await onSubmit(new FormData(form)); }
    catch (failure) { error = failure.message; }
    if (!form.isConnected || !dialog.open) return;
    submit.disabled = false;
    if (!error) {
      dialog.close();
      render();
    } else {
      const message = dialog.querySelector('.error');
      message.textContent = error;
      message.hidden = false;
    }
  });
}

function reserve(clipId, slot) {
  const localTime = new Date(slot?.at ?? Date.now() + 3600000);
  const localValue = new Date(localTime.getTime() - localTime.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  formDialog(slot ? 'Editar reserva' : 'Reservar horário', `<label>Horário local<input type="datetime-local" name="at" required value="${localValue}"></label>
    <label>Plataforma<select name="platform">${options(PLATFORMS.map(platform => [platform, platform]), slot?.platform)}</select></label>
    <p>O horário fica reservado no calendário para preparação do corte.</p>`, data => {
    const at = new Date(data.get('at'));
    if (!Number.isFinite(at.getTime()) || at <= new Date()) return 'Escolha um horário futuro.';
    const platform = data.get('platform');
    const timestamp = at.toISOString();
    if (state.slots.some(item => item.id !== slot?.id && item.at === timestamp && item.platform === platform)) {
      return 'Já existe uma reserva para este destino nesse horário.';
    }
    const payload = { clipId, at: timestamp, platform, account: slot?.account ?? '', accountId: slot?.accountId ?? null };
    if (slot) Object.assign(slot, payload);
    else state.slots.push({ id: Date.now(), ...payload });
    save('Horário reservado no calendário.');
  });
}


function simulationTick() {
  simulateWindow(state);
  save();
  if ((!location.hash || location.hash === '#monitor') && !dialog.open &&
    (document.activeElement === document.body || !view.contains(document.activeElement))) render();
}

const actions = {
  'close-cut-clip': closeCutClip,
  'kick-setup': () => formDialog('Configurar Kick', `
    <label>Client ID<input name="clientId" required autocomplete="off"></label>
    <label>Client Secret<input name="clientSecret" type="password" required autocomplete="off"></label>
    <details><summary>Usar um túnel fixo do Cloudflare</summary>
      <label>Endereço HTTPS público<input name="publicOrigin" type="url"></label>
      <label>Token do túnel<input name="tunnelToken" type="password" autocomplete="off"></label>
    </details>`, async data => {
    const { result } = await api('kick-local', 'PUT', Object.fromEntries(data));
    live = { ...live, kickLocal: result };
    await refreshCredentials();
  }),
  'kick-webhook-sync': async () => {
    const { result } = await api('kick-local/sync-webhook', 'POST');
    live = { ...live, kickLocal: { ...result, webhookSync: { state: 'updating', webhook: result.webhook } } };
    render();
  },
  'credential-reveal': async name => {
    try {
      if (revealed.has(name)) revealed.delete(name);
      else revealed.set(name, await revealCredential(name));
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'credential-help': credentialHelp,
  'youtube-connect': async id => {
    try {
      const { result } = await api(`youtube/connect?account=${encodeURIComponent(id || youtubeAccountId())}`, 'POST', {});
      await openInBrowser(result.url);
      tell('Autorize o Cut Clip na janela do Google. Depois volte para esta tela.');
      const started = Date.now();
      const wait = setInterval(async () => {
        await refreshYoutube();
        if (youtube.connected || Date.now() - started > 5 * 60000) {
          clearInterval(wait);
          if (currentPage() === 'accounts' && !dialog.open) render();
        }
      }, 3000);
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-connect': async () => {
    try {
      const { result } = await api('instagram/connect', 'POST', {});
      await openInBrowser(result.url);
      tell(result.manual ? 'Autorize na janela do Instagram. Depois copie o endereço que aparecer e use Colar endereço.' : 'Autorize o Cut Clip na janela do Instagram. Depois volte para esta tela.');
      const started = Date.now();
      const wait = setInterval(async () => {
        await refreshInstagram();
        if (instagram.connected || Date.now() - started > 5 * 60000) {
          clearInterval(wait);
          if (currentPage() === 'accounts' && !dialog.open) render();
        }
      }, 3000);
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-finish': async () => {
    const address = prompt('Cole o endereço completo que apareceu no navegador depois de autorizar no Instagram:');
    if (!address) return;
    try {
      const { result } = await api('instagram/finish', 'POST', { address });
      instagram = result;
      tell('Instagram conectado.');
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-disconnect': async () => {
    if (!confirm('Desconectar a conta do Instagram? Para revogar o acesso de vez, remova o app em Configurações, Apps e sites, no Instagram.')) return;
    try {
      const { result } = await api('instagram', 'DELETE');
      instagram = { ...instagram, ...result };
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-auto': async () => {
    const turnOn = !instagram.settings?.auto;
    if (turnOn && !confirm('Ligar a publicação automática no Instagram? Cada Short enviado ao YouTube vai depois para o Instagram, sem repetir envios.')) return;
    try {
      const { result } = await api('instagram/settings', 'PUT', { auto: turnOn });
      instagram = result;
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-daily': async () => {
    const answer = prompt(`Quantos Reels por dia no máximo (1 a ${instagram.maxDaily ?? 10})?`, String(instagram.settings?.daily ?? 3));
    if (!answer) return;
    try {
      const { result } = await api('instagram/settings', 'PUT', { daily: Number(answer) });
      instagram = result;
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'instagram-publish': async id => {
    if (!confirm('Publicar este corte no Instagram agora? Ele sai como Reel público e não pode ser reenviado pelo Cut Clip.')) return;
    try {
      tell('Enviando ao Instagram…');
      const { result } = await api('instagram/publish', 'POST', { clipId: id });
      instagram = result;
      tell('Vídeo enviado. O Instagram processa e o Cut Clip publica em alguns minutos.');
      render();
    } catch (error) { tell(error.message, 'error'); await refreshInstagram(); render(); }
  },
  'tiktok-connect': async () => {
    try {
      const { result } = await api('tiktok/connect', 'POST', {});
      await openInBrowser(result.url);
      tell('Autorize o Cut Clip na janela do TikTok. Depois volte para esta tela.');
      const started = Date.now();
      const wait = setInterval(async () => {
        await refreshTiktok();
        if (tiktok.connected || Date.now() - started > 5 * 60000) {
          clearInterval(wait);
          if (currentPage() === 'accounts' && !dialog.open) render();
        }
      }, 3000);
    } catch (error) { tell(error.message, 'error'); }
  },
  'tiktok-disconnect': async () => {
    if (!confirm('Desconectar a conta do TikTok? Para revogar o acesso de vez, remova o CutClip nas permissões do app do TikTok.')) return;
    try {
      const { result } = await api('tiktok', 'DELETE');
      tiktok = { ...tiktok, ...result };
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'tiktok-publish': async id => {
    if (!confirm('Enviar este corte ao TikTok agora? Ele sobe como privado (só você vê) e não pode ser reenviado pelo Cut Clip.')) return;
    try {
      tell('Enviando ao TikTok…');
      const { result } = await api('tiktok/publish', 'POST', { clipId: id, privacy: 'SELF_ONLY' });
      tiktok = result;
      tell('Corte enviado. O TikTok processa o vídeo em alguns minutos.');
      render();
    } catch (error) { tell(error.message, 'error'); await refreshTiktok(); render(); }
  },
  'youtube-disconnect': async () => {
    if (!confirm('Desconectar o canal do YouTube? Os Shorts já agendados continuam agendados no YouTube.')) return;
    try {
      const { result } = await api(`youtube?account=${encodeURIComponent(youtubeAccountId())}`, 'DELETE');
      youtube = result;
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'youtube-settings': () => {
    const config = youtube.settings;
    formDialog('Regras de publicação', `
      <label>Liberação<select name="mode">${options([['auto', 'Automática com veto (cortes com nota alta e gancho)'], ['manual', 'Só quando eu agendar (aprovar não agenda)']], config.mode)}</select></label>
      <label>Nota mínima para publicar sozinho<input name="minScore" type="number" min="0" max="100" value="${config.minScore}"></label>
      <label>Intervalo entre Shorts (minutos)<input name="fixedInterval" type="number" min="30" max="720" placeholder="Adaptativo (agora ${youtube.interval?.current ?? config.interval} min)" value="${config.fixedInterval ?? ''}"></label>
      <label>Limite de Shorts por dia<input name="dailyLimit" type="number" min="1" max="100" value="${config.dailyLimit}"></label>
      <label><input type="checkbox" name="test" ${config.test ? 'checked' : ''}> Modo teste (sobe privado, sem agendar)</label>
      <p>Intervalo de 30 a 720 minutos (30 min a 12 horas). Deixe em branco para o Cut Clip ajustar sozinho entre 30 min e 4 horas pelo desempenho. Nota 90 ou mais usa 30 min. O limite por dia nunca passa do que cabe entre 06h e 01h com esse intervalo.</p>`, async data => {
      const { result } = await api(`youtube?account=${encodeURIComponent(youtubeAccountId())}`, 'PUT', { mode: data.get('mode'), minScore: data.get('minScore'),
        fixedInterval: data.get('fixedInterval') || null, dailyLimit: data.get('dailyLimit'), test: data.get('test') === 'on' });
      youtube = result;
    });
  },
  'publish-veto': async id => {
    try {
      const { result } = await api(`publications/${id}/veto`, 'POST', {});
      publications = result.publications;
      dialog.close();
      render();
      tell('Publicação cancelada.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  'publish-best': id => actions['publish-now'](id, 'best'),
  'publish-soon': id => actions['publish-now'](id, 'soon'),
  'publish-now': async (id, horizon = 'best') => {
    try {
      const { result } = await api(`publications/${id}/approve`, 'POST', { version: chosenVersion(), horizon });
      publications = result.publications;
      if (findClip(id)?.status !== 'approved') decide(id, 'approved', 'Corte aprovado.');
      dialog.close();
      render();
      const slot = publications.find(post => post.clip_id === id)?.slot_at;
      tell(slot ? `Agendado no YouTube para ${slotLabel(slot)}, o melhor horário livre nas próximas ${horizon === 'soon' ? '2' : '24'} h.`
        : 'O Short entrou na fila do YouTube no melhor horário livre.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  'edit-texts': id => {
    const clip = findClip(id);
    const saved = prepFor(clip)?.edited ?? {};
    const found = watchable(clip)?.publication ?? {};
    const publication = { ...found, screen: { text: saved.hook ?? found.screen?.text },
      youtube: { title: saved.title || found.youtube?.title, description: saved.description ?? found.youtube?.description } };
    const channel = channelName(clip);
    const suffix = ` | ${clip.channel ?? channel}`;
    const title = publication.youtube.title ?? '';
    const description = (publication.youtube.description ?? '').replace(/\n\nLive original: .*$/s, '');
    const post = publicationFor(clip);
    const sent = post?.video_id ? '<p class="yt-note warn">Este Short já foi enviado ao YouTube. As mudanças valem só para este computador.</p>' : '';
    formDialog('Editar textos', `${sent}
      <label>Texto no vídeo<input name="hook" maxlength="90" value="${escapeHtml(publication.screen?.text ?? '')}"></label>
      <p>Aparece em destaque no topo do vídeo. Trocar este texto gera o vídeo de novo em alguns minutos.</p>
      <label>Título<input name="title" maxlength="100" value="${escapeHtml(title)}"></label>
      <p>Deixe o título igual ao texto do vídeo apagando-o; ele vira "texto${escapeHtml(suffix)}".</p>
      <label>Descrição<textarea name="description" rows="4" maxlength="4000">${escapeHtml(description)}</textarea></label>`, async data => {
      const hook = String(data.get('hook') ?? '').trim();
      if (!hook) return 'Escreva o texto do vídeo.';
      // Fields left as they were follow the new on-screen text instead of keeping the old automatic wording.
      const newTitle = String(data.get('title') ?? '').trim();
      const newDescription = String(data.get('description') ?? '').trim();
      const { result } = await api(`preparation/${id}/edit`, 'PUT', { hook,
        title: saved.title || newTitle !== title.trim() ? newTitle : '',
        description: saved.description || newDescription !== description.trim() ? newDescription : '' });
      preparation = (await api('preparation')).result;
      tell(result.rerender ? 'Textos salvos. O vídeo com o texto novo está sendo gerado; a versão atual continua disponível.' : 'Textos salvos.', 'success');
      render();
    });
  },
  'publish-at': id => {
    const version = chosenVersion();
    formDialog('Agendar no YouTube', `<label>Horário<input name="at" type="datetime-local" required></label>
      <p>Versão: ${version === 'longo' ? 'longa' : 'curta'}.</p>`, async data => {
    const at = new Date(data.get('at'));
    if (!Number.isFinite(at.getTime())) return 'Escolha um horário.';
    const { result } = await api(`publications/${id}/approve`, 'POST', { at: at.toISOString(), version });
    publications = result.publications;
    if (findClip(id)?.status !== 'approved') decide(id, 'approved', 'Corte aprovado e agendado.');
    });
  },
  'copy-text': async text => {
    try {
      await navigator.clipboard.writeText(text);
      tell('Copiado.', 'success');
    } catch { tell('Não foi possível copiar. Selecione o texto e use Ctrl+C.', 'error'); }
  },
  'copy-command': async index => {
    try {
      await navigator.clipboard.writeText(guideCommands[index]);
      tell('Comando copiado.', 'success');
    } catch { tell('Não foi possível copiar. Selecione o comando e use Ctrl+C.', 'error'); }
  },
  'credential-copy': async name => {
    try {
      await navigator.clipboard.writeText(await revealCredential(name));
      tell(`${CREDENTIAL_LABELS[name]} copiado.`, 'success');
    } catch (error) { tell(error.message || 'Não foi possível copiar.', 'error'); }
  },
  'credential-edit': name => formDialog(CREDENTIAL_LABELS[name], `<label>${escapeHtml(CREDENTIAL_LABELS[name])}
    <input name="value" type="${name === 'kickRelay' ? 'url' : 'password'}" required autocomplete="off" spellcheck="false"></label>
    <p>O valor fica protegido pelo Windows para o seu usuário neste computador.</p>`, async data => {
    const { result } = await api('credentials', 'PUT', { [name]: data.get('value') });
    vault = { ...vault, saved: result.saved };
    revealed.delete(name);
    tell('Credencial salva.', 'success');
  }),
  'credential-remove': async name => {
    if (!confirm(`Remover ${CREDENTIAL_LABELS[name]} das credenciais salvas?`)) return;
    try {
      const { result } = await api(`credentials/${name}`, 'DELETE');
      vault = { ...vault, saved: result.saved };
      revealed.delete(name);
      render();
      tell('Credencial removida.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  close: () => dialog.close(),
  'niche-create': () => formDialog('Criar Marca', '<label>Nome<input name="name" required maxlength="60" placeholder="GTA VI"></label>', async data => {
    try {
      const { result } = await api('niches', 'POST', Object.fromEntries(data));
      selectedNiche = result.id;
      if (!niches.some(profile => profile.id === result.id)) niches = [...niches, result];
      location.hash = '#niches/' + result.id;
    } catch (error) {
      if (error.status === 404) return NICHE_RESTART;
      throw error;
    }
  }),
  'niche-add': () => formDialog('Adicionar canal', `
    <label>Plataforma<select name="platform">${options(Object.entries(SOURCES), 'twitch')}</select></label>
    <label>Canal<input name="target" required maxlength="500" placeholder="Nome ou URL do canal"></label>
    <label>Webcam na live<select name="camera">${options(cameraOptions, 'auto')}</select></label>
    <p>No YouTube, use o @canal, a URL do canal ou o link direto da live.</p>`, async data => {
    await api(`niches/${selectedNiche}/channels`, 'POST', Object.fromEntries(data));
    await refreshNiches();
  }),
  'niche-connect': nicheConnect,
  'brand-account-create': () => formDialog('Canal de publicação', '<label>Nome do canal<input name="name" required maxlength="60" placeholder="GTA VI Cortes"></label><p>A conta começa aquecendo por 14 dias: 1, depois 2 e 3 Shorts por dia.</p>', async data => {
    // selectedNiche is empty outside the Marcas page (Destinos): the active Brand then.
    const { result } = await api(`brands/${selectedNiche || brandId}/accounts`, 'POST', { platform: 'youtube', name: data.get('name') });
    await refreshAccounts();
    await connectAccount(result.id);
  }),
  'move-brand': () => {
    const targets = brandList().filter(item => item.id !== brandId);
    const total = brandClips().length;
    formDialog('Mover cortes para outra Marca', `<p>Os ${total} cortes da Marca ${escapeHtml(brandName())} passam para a Marca escolhida. Os que já estão agendados ou publicados no YouTube continuam no canal atual; os próximos envios vão para o canal da nova Marca.</p>
      <label>Mover para<select name="to">${options(targets.map(item => [item.id, item.name]), targets[0]?.id)}</select></label>`, async data => {
      const { result } = await api('clips/brand', 'POST', { from: brandId, to: data.get('to') });
      await refreshMonitoring();
      tell(`${result.moved} cortes movidos.`);
      render();
    });
  },
  'brand-account-connect': async id => { try { await connectAccount(id); } catch (error) { tell(error.message, 'error'); } },
  'brand-account-disconnect': async id => {
    try { await api(`accounts/${id}/connection`, 'DELETE'); await refreshAccounts(); render(); } catch (error) { tell(error.message, 'error'); }
  },
  'brand-account-state': async value => {
    const [id, state] = String(value).split(':');
    try { await api(`accounts/${id}/state`, 'PUT', { state }); await refreshAccounts(); render(); } catch (error) { tell(error.message, 'error'); }
  },
  'niche-disconnect': async id => {
    try {
      const { result } = await api(`niches/${selectedNiche}/connection${id ? '/' + id : ''}`, 'DELETE');
      niches = result.profiles;
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'niche-queue': () => { queueNiche = selectedNiche; },
  'channel-filter': value => {
    channelFilter = value;
    render();
  },
  'niche-monitor': chooseMonitorSource,
  'parameters-reset': () => parametersPage(),
  'queue-tab': id => { queueTab = String(id); render(); },
  'home-days': id => { homeDays = Number(id); render(); },
  'pub-week': id => { pubWeek = Number(id) === 0 ? 0 : pubWeek + Number(id); render(); },
  'list-page': id => {
    const [key, page] = String(id).split(':');
    listPages.set(key, Number(page));
    render();
    document.querySelector(`[data-list="${key}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  },
  'niche-platform': id => { nichePlatform = id === 'all' ? '' : String(id); render(); },
  'monitor-pick': id => { chooseMonitorSource(String(id)); render(); },
  'monitor-platform': id => { monitorPlatform = id === 'all' ? '' : String(id); render(); },
  'monitor-niche': id => { selectedNiche = id; },
  'monitor-queue': id => { queueNiche = id; },
  'add-recording': id => importRecording(findClip(id)),
  'redo-all': async () => {
    if (!confirm('Preparar de novo todos os cortes que ainda têm a gravação e excluir os que falharam sem gravação? A exclusão não pode ser desfeita.')) return;
    try {
      const { result: redo } = await api('clips/redo-all', 'POST', {});
      const { result: clean } = await api('clips/cleanup', 'POST', {});
      tell(`${redo.queued} cortes na fila para atualizar · ${clean.removed} excluídos sem gravação.`, 'success');
      await Promise.all([refreshPreparation(), refreshNiches(), refreshMonitoring()]);
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'refresh-format': async () => {
    const pending = allClips().filter(clip => clip.status !== 'rejected' && prepFor(clip)?.status === 'ready' &&
      (!Number.isFinite(prepFor(clip).publication?.short?.duration) || prepFor(clip).publication?.screen?.kind === 'chat'));
    let queued = 0;
    for (const clip of pending) {
      try { await api(`preparation/${clip.id}/retry`, 'POST'); queued++; } catch { /* Recording no longer on disk. */ }
    }
    tell(queued ? `${queued} ${queued === 1 ? 'corte entrou' : 'cortes entraram'} na fila para refazer no formato novo.`
      : 'Nenhum corte pronto tem a gravação original disponível para refazer.', queued ? 'success' : 'info');
    await refreshPreparation();
    render();
  },
  'vod-import': () => importVod(),
  'vod-moments': id => vodMoments(id),
  'vod-curator': async id => {
    try {
      await api(`vod/${id}/curator`, 'POST');
      tell('Avaliação do curador aplicada. Os melhores momentos vão para a fila.', 'success');
      await refreshVod();
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'vod-widen': id => {
    const item = vodImports.find(entry => entry.id === id);
    const choices = [4, 5, 6, 8, 10, 12, 15].filter(value => value > (item?.count ?? 3));
    formDialog('Mais cortes desta live', `<label>Quantos cortes no total<select name="count">${options(choices.map(value => [value, `${value} cortes`]), choices.at(-1))}</select></label>
      <p>O Cut Clip mede o volume de novo, transcreve só os momentos novos (cerca de 5 por corte) e reaproveita o áudio e o que já foi transcrito. Depois, rode <code>/curar-vod</code> no Claude Code de novo.</p>`, async data => {
      try {
        await api(`vod/${id}/widen`, 'POST', { count: Number(data.get('count')) });
        tell('A live voltou para análise com mais momentos.', 'success');
        await refreshVod();
        render();
      } catch (error) { return error.message; }
    });
  },
  'vod-auto': async id => {
    if (!confirm('Escolher os momentos desta live pela nota automática do app, sem esperar o curador?')) return;
    try {
      await api(`vod/${id}/auto`, 'POST');
      tell('Momentos escolhidos pela nota automática.', 'success');
      await refreshVod();
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'vod-retry': async id => {
    try {
      await api(`vod/${id}/retry`, 'POST');
      tell('A análise da live recomeçou.', 'success');
      await refreshVod();
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'vod-remove': async id => {
    const item = vodImports.find(entry => entry.id === id);
    const verb = item?.status === 'processando' ? 'Cancelar a análise e apagar' : 'Apagar';
    if (!confirm(`${verb} a gravação "${item?.name ?? 'da live'}" do disco? Os cortes já prontos continuam na fila.`)) return;
    try {
      const response = await fetch(`/api/vod/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? 'Não foi possível apagar a gravação.');
      tell('Gravação da live apagada.', 'success');
      await refreshVod();
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  'retry-preparation': async id => {
    try {
      await api(`preparation/${id}/retry`, 'POST');
      tell('O corte entrou na fila para ser preparado de novo.', 'success');
      dialog.close();
      await refreshPreparation();
      render();
    } catch (error) { tell(error.message, 'error'); }
  },
  connect: () => source === 'kick' ? formDialog('Conectar Kick', `
    <label>Canal<input name="channel" required placeholder="coringa" value="${escapeHtml(live.kickConfig?.channel ?? '')}"></label>
    ${kickReceiverFields('relay', 'key', true, live.kickConfig?.relay)}
    <label>Webcam na live<select name="camera">${options(cameraOptions, live.kickCamera ?? 'auto')}</select></label>
    ${rememberField()}
    <p>Ao conectar, a captura passa para a Kick. Campos em branco usam as credenciais salvas.</p>`, data => {
    connectLive('kick', Object.fromEntries(data));
  }) : formDialog('Conectar Twitch', `<label>Token de usuário<input type="password" name="token" autocomplete="off" spellcheck="false"
      ${hasSaved('twitchToken') ? 'placeholder="Usar o token salvo neste computador"' : 'required'}></label>
    <label>Webcam na live<select name="camera">${options(cameraOptions, live.camera ?? 'auto')}</select></label>
    ${rememberField()}
    <p>Enquanto estiver conectado, o Cut Clip mantém um buffer local da live para preparar automaticamente cada pico.</p>
    <p>Use um token da Twitch com o escopo <code>user:read:chat</code>. Marque Salvar neste computador para não precisar informar de novo.</p>
    <a class="text-button" href="https://dev.twitch.tv/docs/chat/authenticating/" target="_blank" rel="noopener noreferrer">Documentação da Twitch ↗</a>`, data => {
    const token = data.get('token').trim().replace(/^oauth:/i, '');
    if (token && !/^[a-zA-Z0-9]{15,200}$/.test(token)) return 'Informe um token de usuário válido.';
    if (!token && !hasSaved('twitchToken')) return 'Informe o token de usuário.';
    connectLive('twitch', { token, camera: data.get('camera'), remember: data.get('remember') });
  }),
  disconnect: async () => {
    try {
      live = await monitoringStatus('DELETE');
      render();
    } catch { tell('Não foi possível desconectar. Confira se o servidor está aberto.', 'error'); }
  },
  simulate: () => {
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    } else {
      timer = setInterval(simulationTick, 1200);
      simulationTick();
    }
    render();
  },
  settings: () => formDialog('Configurar detector', '<label>Sensibilidade do pico<select name="threshold">' +
    options([[2.5, 'Alta · a partir de 2,5×'], [3, 'Média · a partir de 3×'], [4, 'Baixa · a partir de 4×']], state.threshold) +
    '</select></label><p>O detector compara cada janela com a mediana das oito anteriores.</p>', data => {
    state.threshold = Number(data.get('threshold'));
    save('Configuração salva.');
  }),
  review: id => {
    const clip = findClip(id);
    if (clip) review(clip);
  },
  'quick-approve': id => decide(id, 'approved', 'Corte aprovado.'),
  'quick-reject': id => decide(id, 'rejected', 'Corte reprovado. Ele será excluído do computador em 10 minutos.'),
  'quick-restore': id => decide(id, 'pending', 'Corte voltou para Revisar.'),
  'publish-hide': async id => {
    const post = publications.find(item => item.clip_id === id);
    if (!confirm(`Tornar este Short privado no YouTube?\n\n${post?.cleanup ?? ''}\n\nEle sai do canal, mas dá para torná-lo público de novo pelo YouTube Studio.`)) return;
    try {
      const { result } = await api(`publications/${id}/hide`, 'POST', {});
      publications = result.publications;
      render();
      tell('Short tornado privado.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  'publish-erase': async id => {
    const post = publications.find(item => item.clip_id === id);
    if (!confirm(`Excluir este Short do YouTube de vez?\n\n${post?.cleanup ?? 'Ele já está privado.'}\n\nNão dá para desfazer. As views e curtidas do vídeo se perdem.`)) return;
    try {
      const { result } = await api(`publications/${id}/erase`, 'POST', {});
      publications = result.publications;
      render();
      tell('Short excluído do YouTube.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  'publish-dismiss': async id => {
    if (!confirm('Excluir este corte de vez? O vídeo, os textos e o registro da publicação serão apagados.')) return;
    try {
      const { result } = await api(`publications/${id}/dismiss`, 'POST', {});
      publications = result.publications;
      const workspace = await api('state');
      revision = workspace.result.revision;
      state = workspace.result.data ?? state;
      render();
      tell('Corte excluído com todos os arquivos.', 'success');
    } catch (error) { tell(error.message, 'error'); }
  },
  approve: id => updateClip(id, 'approved'),
  // Approve without scheduling and close the dialog, so the next clip of the list can be reviewed.
  'approve-only': id => {
    decide(id, 'approved', 'Corte aprovado. Está na pilha Aprovado, sem horário.');
    dialog.close();
  },
  reject: id => updateClip(id, 'rejected'),
  reserve: id => reserve(id),
  'edit-slot': id => {
    const slot = state.slots.find(item => item.id === id);
    reserve(slot.clipId, slot);
  },
  'remove-slot': id => {
    state.slots = state.slots.filter(slot => slot.id !== id);
    save('Reserva cancelada.');
    render();
  },
};

function connectLive(platform, payload) {
  void api(platform, 'POST', payload).then(() => Promise.all([refreshMonitoring(), refreshCredentials()])).catch(error => {
    tell(error.message, 'error');
  });
}

// The server deletes a rejected clip 10 minutes after the rejection; restoring it before that cancels the deletion.
function markRejection(id, status) {
  state.rejectedAt ??= {};
  if (status === 'rejected') state.rejectedAt[id] = new Date().toISOString();
  else delete state.rejectedAt[id];
}

// Moves a card between columns without opening the review dialog.
function decide(id, status, message) {
  const clip = findClip(id);
  if (!clip) return;
  if (clip.detectedAt) {
    if (status === 'pending') delete state.liveDecisions[id];
    else state.liveDecisions[id] = status;
  }
  markRejection(id, status);
  clip.status = status;
  save(message);
  render();
}

function updateClip(id, status) {
  const clip = findClip(id);
  if (!clip) return;
  if (clip.detectedAt) state.liveDecisions[id] = status;
  markRejection(id, status);
  clip.status = status;
  save(status === 'approved' ? 'Corte aprovado.' : 'Corte reprovado. Ele será excluído em 10 minutos.');
  render();
  if (status === 'approved') review(clip);
  else dialog.close();
}

// Collapsible side menu: the toggle in the menu header shrinks it to an icon rail and expands it again.
(() => {
  const MENU_KEY = 'cut-clip-menu-collapsed';
  const sidebar = document.querySelector('.sidebar');
  if (typeof sidebar?.querySelector !== 'function') return;
  const toggle = sidebar.querySelector('.menu-toggle');
  if (!toggle) return;
  const set = collapsed => {
    document.body.classList.toggle('menu-collapsed', collapsed);
    const label = collapsed ? 'Expandir menu' : 'Recolher menu';
    toggle.textContent = collapsed ? '»' : '«';
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    try { localStorage.setItem(MENU_KEY, collapsed ? '1' : ''); } catch { /* Storage is optional. */ }
  };
  let saved = false;
  try { saved = localStorage.getItem(MENU_KEY) === '1'; } catch { /* Storage is optional. */ }
  set(saved);
  toggle.addEventListener('click', () => set(!document.body.classList.contains('menu-collapsed')));
})();

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) {
    const { action, id } = button.dataset;
    if (button.getAttribute?.('aria-busy') === 'true') return;
    const result = actions[action](id && /^-?\d+$/.test(id) ? Number(id) : id);
    if (typeof result?.then === 'function' && typeof button.setAttribute === 'function') {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      const release = () => {
        if (!button.isConnected) return;
        button.disabled = false;
        button.removeAttribute('aria-busy');
      };
      result.then(release, release);
    }
  }
});

// The Brand picker lives in the sidebar, outside the view.
document.querySelector('#brand-select')?.addEventListener?.('change', event => setBrand(event.target.value));

view.addEventListener('change', event => {
  if (event.target.dataset?.rpm) {
    rpm[event.target.dataset.rpm] = event.target.value.trim();
    try { localStorage.setItem('cutclip.rpm', JSON.stringify(rpm)); } catch { /* Keep it for this session. */ }
    render();
    return;
  }
  if (event.target.matches?.('[data-page-size]')) {
    pageSize = Number(event.target.value);
    try { localStorage.setItem('cutclip.pageSize', String(pageSize)); } catch { /* Keep it for this session. */ }
    listPages.clear();
    render();
    return;
  }
  if (event.target.id === 'filter') filter = event.target.value;
  else if (event.target.id === 'order') order = event.target.value;
  else if (event.target.id === 'source') chooseMonitorSource(event.target.value);
  else if (event.target.id === 'selected-niche') selectedNiche = event.target.value;
  else if (event.target.id === 'queue-niche') queueNiche = event.target.value;
  // A new filter or order starts every queue list again on page 1.
  if (['queue-niche', 'queue-channel', 'order'].includes(event.target.id)) for (const key of listPages.keys()) if (key.startsWith('queue-')) listPages.delete(key);
  else if (event.target.id === 'queue-channel') queueChannel = event.target.value;
  else return;
  const id = event.target.id;
  render();
  document.getElementById(id).focus();
});

window.addEventListener('hashchange', () => {
  revealed.clear();
  render();
  if (location.hash === '#credentials') {
    void refreshCredentials().then(() => { if (location.hash === '#credentials' && !dialog.open) render(); });
  }
  if (location.hash === '#parameters') {
    void refreshParameters().then(() => { if (location.hash === '#parameters' && !dialog.open) render(); });
  }
  if (location.hash === '#home') {
    void Promise.all([refreshYoutube(), refreshInstagram(), refreshTiktok(), refreshYoutubeMetrics()]).then(() => { if (location.hash === '#home' && !dialog.open) render(); });
  }
  if (location.hash === '#accounts') {
    void Promise.all([refreshYoutube(), refreshInstagram(), refreshTiktok(), refreshCredentials()]).then(() => { if (location.hash === '#accounts' && !dialog.open) render(); });
  }
  // The calendar shows each Short on Instagram and TikTok too.
  if (location.hash === '#calendar') {
    void Promise.all([refreshInstagram(), refreshTiktok()]).then(() => { if (location.hash === '#calendar' && !dialog.open) render(); });
  }
});

// Background refreshes must not redraw the page while the user selects text, edits a field or holds a button.
let pendingRender = false;
let pointerHeld = false;
let flushTimer;

function userBusy() {
  if (pointerHeld) return true;
  if (globalThis.getSelection?.()?.toString()) return true;
  const active = document.activeElement;
  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(active?.tagName) && Boolean(view.contains?.(active));
}

function renderUnlessBusy(afterRender) {
  if (userBusy()) {
    pendingRender = true;
    return;
  }
  render();
  afterRender?.();
}

function flushPendingRender() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    if (pendingRender && !userBusy() && !dialog.open) {
      pendingRender = false;
      render();
    }
  }, 300);
}

if (typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', event => { pointerHeld = Boolean(event.target?.closest?.('button')); });
  document.addEventListener('pointerup', () => { pointerHeld = false; flushPendingRender(); });
  document.addEventListener('pointercancel', () => { pointerHeld = false; });
  document.addEventListener('focusout', flushPendingRender);
  document.addEventListener('selectionchange', flushPendingRender);
}

async function refreshMonitoring() {
  try {
    const wasLegacy = legacyMonitoring;
    const result = await monitoringStatus();
    const setupChanged = JSON.stringify(live.kickLocal) !== JSON.stringify(result.kickLocal);
    const changed = wasLegacy !== legacyMonitoring || JSON.stringify(live) !== JSON.stringify(result);
    live = result;
    const page = currentPage();
    if (changed && !dialog.open && (page === 'queue' || (page === 'monitor' && source !== 'demo') || (['niches', 'accounts'].includes(page) && setupChanged))) {
      const active = document.activeElement;
      const selector = active?.id ? `#${CSS.escape(active.id)}` : undefined;
      renderUnlessBusy(() => { if (selector) view.querySelector(selector)?.focus(); });
    }
  } catch {
    if (!['twitch', 'kick'].includes(source) || live.status === 'error') return;
    live = { ...live, source, status: 'error', error: 'O servidor local está indisponível.' };
    if (!dialog.open) renderUnlessBusy();
  }
}

async function refreshPreparation() {
  try {
    const { result } = await api('preparation');
    let posts = publications;
    if (!youtube.unavailable) posts = await api('publications').then(({ result: data }) => data.publications).catch(() => publications);
    const changed = JSON.stringify(preparation) !== JSON.stringify(result) || JSON.stringify(posts) !== JSON.stringify(publications);
    preparation = result;
    publications = posts;
    if (changed && !dialog.open && ['queue', 'monitor', 'niches', 'calendar', 'home'].includes(currentPage())) renderUnlessBusy();
  } catch { /* Monitoring and editing remain usable while the media worker is unavailable. */ }
}

async function refreshNiches() {
  try {
    const { result } = await api('niches');
    // Accounts drive the active Brand's destination on every page (D13).
    const accountsChanged = await refreshAccounts();
    const changed = accountsChanged || nichesUnavailable || JSON.stringify(niches) !== JSON.stringify(result.profiles);
    nichesUnavailable = false;
    niches = result.profiles;
    const channels = niches.flatMap(profile => profile.channels);
    const restoredChannel = !sourceChosen && channels.find(channel => channel.id === savedSource);
    if (restoredChannel) {
      source = restoredChannel.id;
      sourceChosen = true;
    }
    const activeChannel = !sourceChosen && source === 'demo' && channels.find(channelActive);
    if (activeChannel) source = activeChannel.id;
    // First run without a chosen Brand: the Brand of the channel being monitored becomes the active one.
    const picked = (restoredChannel || activeChannel) && niches.find(profile => profile.channels.some(channel => channel.id === source));
    if (picked && !brandSaved && picked.id !== brandId) { brandSaved = true; setBrand(picked.id, { quiet: true }); }
    if ((changed || activeChannel || restoredChannel) && !dialog.open && ['monitor', 'niches', 'queue'].includes(currentPage())) {
      const focused = document.activeElement?.id;
      renderUnlessBusy(() => { if (focused) document.getElementById(focused)?.focus(); });
    }
  } catch (error) {
    if (error.status === 404 && !nichesUnavailable) {
      nichesUnavailable = true;
      if (!dialog.open && currentPage() === 'niches') renderUnlessBusy();
    }
  }
}

let startupRetry;

async function startApp() {
  if (serverMode) {
    document.querySelector('#local-app').hidden = false;
    clearTimeout(startupRetry);
    view.innerHTML = skeleton();
    try {
      const [workspace, monitoring] = await Promise.all([api('state'), monitoringStatus()]);
      state = workspace.result.data ?? state;
      revision = workspace.result.revision;
      live = monitoring;
      if (['demo', 'twitch', 'kick'].includes(savedSource)) {
        source = savedSource;
        sourceChosen = true;
      } else if (channelActive(live)) source = live.source;
    } catch (error) {
      view.innerHTML = `<div class="empty"><p role="status">Não foi possível carregar o painel. ${escapeHtml(error.message)}</p>
        <button type="button" id="retry-startup">Tentar novamente</button></div>`;
      view.querySelector('#retry-startup').addEventListener('click', startApp);
      startupRetry = setTimeout(startApp, 5000);
      return;
    }
    ready = true;
    void refreshPreparation();
    void refreshNiches();
    void refreshParameters().then(() => { if (location.hash === '#parameters' && !dialog.open) render(); });
    void refreshCredentials().then(() => { if (location.hash === '#credentials' && !dialog.open) render(); });
    void refreshYoutube().then(() => { if (['accounts', 'calendar', 'home'].includes(currentPage()) && !dialog.open) render(); });
    // Opening the app straight on Destinos must also load the Instagram and TikTok panels (and their profile photos).
    void Promise.all([refreshInstagram(), refreshTiktok(), refreshYoutubeMetrics()]).then(() => { if (['accounts', 'home', 'calendar'].includes(currentPage()) && !dialog.open) render(); });
    setInterval(refreshMonitoring, 2500);
    setInterval(refreshPreparation, 3500);
    void refreshVod();
    setInterval(refreshVod, 3000);
    setInterval(refreshNiches, 2500);
  }
  render();
}

void startApp();
