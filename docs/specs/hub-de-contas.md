# Hub de contas: varios canais de postagem no Cut Clip

Status: proposta (decisao D13 em `docs/estrategia/decisoes.md`). Data: 21/11/2026.

## 1. Objetivo

Transformar o Cut Clip numa central de **Marcas**. Uma Marca reune:
- os canais **assistidos** (Twitch, Kick, YouTube de onde saem os cortes), como os nichos fazem hoje;
- as contas de **publicacao** dela (um canal do YouTube, depois um TikTok e um Instagram), cada uma com credencial,
  fila, limites, metricas e regras proprias.

O corte nasce na Marca e so sai pelas contas dela. As credenciais de leitura (token da Twitch, chave do YouTube,
receptor Kick) continuam globais e compartilhadas por todas as Marcas: so a publicacao e separada.

Caso de uso imediato: Marca "GTA VI" com canal proprio, sem misturar com o canal atual e sem herdar a rajada de 19/11.

### 1.1 Nome
"Nicho" deixa de existir no painel e nos documentos; passa a ser **Marca**. No codigo, o modulo `src/niches.cjs`,
as rotas `/api/niches` e os documentos atuais mantem o nome interno nesta mudanca (renomear arquivo, rotas e testes
nao entrega nada e aumenta o risco da migracao). Novas rotas e campos ja usam `brand`.

Fora do escopo: multiplos projetos do Google Cloud, proxies ou qualquer coisa para esconder que as contas sao da
mesma pessoa (ver `monetizacao-direitos`: nunca burlar deteccao).

## 2. Situacao atual (lida no codigo em 21/11)

| Ponto | Hoje | Problema para varias contas |
|---|---|---|
| Credencial YouTube | `youtubeRefreshToken` unico em Credenciais (`src/publish/youtube-auth.cjs`) | Conectar outro canal sobrescreve o atual |
| Regras D7 | Documentos `youtube-uploads`, `youtube-limit`, `youtube-settings` globais (`src/publish/scheduler.cjs`) | Limites e pausa seriam somados entre canais |
| Publicacoes | Tabela `publications`, chave `clip_id` | Um corte so pode ter um destino |
| Aprendizado | Horarios e intervalo adaptativo sobre todo o historico | Canal GTA aprenderia com o canal geral |
| TikTok / Instagram | `tiktok-posts`, `instagram-posts`, uma conta cada (D9, D10) | Mesmo problema, menor urgencia |
| Nichos | Perfis de nicho agrupam canais monitorados (`src/niches.cjs`) | Base natural para rotear corte -> conta |

## 3. Modelo

### 3.1 Marca e conta de publicacao
A Marca e o perfil de nicho atual (id, nome, canais assistidos) acrescido de `accounts`. No maximo uma conta por
plataforma por Marca:

```
account = { id: uuid, brandId: uuid, platform: 'youtube' | 'tiktok' | 'instagram', name: 'GTA VI Cortes',
  externalId: 'UC...' (canal confirmado apos o OAuth),
  state: 'aquecendo' | 'ativa' | 'pausada' | 'desconectada',
  createdAt, warmupStartedAt, settings: { mode, minScore, dailyLimit, fixedInterval, test } }
```

Guardado no documento `accounts` (lista), ligado a Marca por `brandId`.

Na migracao nasce a Marca **Principal**, dona do canal YouTube, do TikTok e do Instagram ja conectados, com os
mesmos settings e historico. Os perfis de nicho existentes viram Marcas sem conta de publicacao; enquanto uma
Marca nao tiver conta numa plataforma, os cortes dela saem pela conta Principal dessa plataforma (como antes da
D13). Revisto na fase 2: bloquear pararia os cortes dos nichos atuais ate a fase 3.

### 3.2 Credenciais por conta
- Chave em Credenciais (DPAPI ja existente) com prefixo: `youtubeRefreshToken:<accountId>`.
- Client ID/Secret do Google continuam unicos (um projeto, cota de 100 uploads/dia compartilhada).
- Depois do OAuth, `channels.list?mine=true` confirma o `externalId`. Se o canal ja pertence a outra conta do hub,
  recusa ("este canal ja esta conectado como X"). Evita duas contas no mesmo canal.
- O `prompt: 'select_account consent'` atual ja mostra o seletor de canal de marca; manter.

### 3.3 Publicacoes
Tabela `publications` ganha `account_id TEXT NOT NULL`. Chave nova: `(clip_id, account_id)`.
Migracao: copia para tabela nova, todas as linhas com `account_id = principal`, troca de nome numa transacao.
Backup de `dados/cut-clip.sqlite` antes, automatico.

### 3.4 Roteamento corte -> conta
1. Todo corte tem `brandId`. Corte de canal assistido pela Marca X pertence a X.
2. Corte sem Marca (Twitch/Kick avulsos fora de qualquer Marca) pertence a Principal. Na importacao de VOD o
   usuario escolhe a Marca (padrao: a Marca que assiste aquele canal, senao Principal).
3. O corte sai pela conta da sua Marca em cada plataforma. Troca manual de Marca na Fila de cortes, antes de reservar.
4. **Um corte, uma Marca.** Mesmo video em dois canais do YouTube da mesma pessoa e duplicado entre canais ligados
   (risco de conteudo reutilizado e spam). Dentro da Marca, TikTok e Instagram seguem o YouTube dela (D11).
5. Canal assistido por duas Marcas: o corte vai para a primeira Marca em que o canal foi adicionado; o painel avisa.

## 4. Regras por conta (obrigatorias, fora do painel)

Cada conta roda sua instancia do agendador com documentos proprios: `youtube-settings:<id>`,
`youtube-uploads:<id>`, `youtube-limit:<id>`, `youtube-interval:<id>`. Assim valem **por conta**:

- D7.1 nunca repetir envio sozinho; D7.2 so sobe a 25 min do horario; D7.3 30 min entre chamadas;
  D7.4 maximo 10 chamadas/dia; D7.5 pausa ate 00h05 Pacifico em recusa por limite; D7.6 cancelar guarda o erro.
- D6 limpeza so com confirmacao, mediana calculada so com Shorts da propria conta.
- D3 aprendizado de horario e intervalo adaptativo so com o historico da propria conta.

Regras **globais** novas (todas as contas juntas, mesma maquina e mesmo projeto Google):

- G1. No maximo um upload em andamento por vez em todo o hub (fila unica de envio).
- G2. Minimo de 10 min entre uploads de contas diferentes. Evidencia D (sem dado proprio); conservador porque o
  YouTube liga contas por IP e projeto. Revisar com dados (experimento E13).
- G3. Soma diaria do hub <= 30 uploads, abaixo da cota de 100 do projeto.
- G4. Recusa por quota do projeto (`quotaExceeded`) pausa todas as contas; recusa do canal (`uploadLimitExceeded`)
  pausa so a conta que recebeu.
- G5. Conta em estado `pausada` ou com aviso/strike informado pelo usuario nao envia nada.

### 4.1 Aquecimento de conta nova
Estado `aquecendo` nos primeiros 14 dias:
- Dias 1 a 3: 1 Short/dia, modo manual, curadoria obrigatoria (nota do `curador-cortes` >= 70).
- Dias 4 a 7: ate 2/dia. Dias 8 a 14: ate 3/dia. Depois vira `ativa` com o limite escolhido (padrao 4).
- O painel nao deixa subir o limite acima da rampa enquanto `aquecendo`.
- Evidencia C/D: rampa de D10 (Instagram, 3/dia) e queda de 19/11 (D7). Medir com E13.

## 5. Painel (Nichos vira Marcas)

- Pagina **Marcas** substitui Nichos: um cartao por Marca com canais assistidos (como hoje) e, abaixo, as contas de
  publicacao: plataforma, canal confirmado, estado, Shorts hoje / limite, proximo horario, pausa ativa, saude
  (mediana views1h dos ultimos 5 contra os 5 anteriores), botao Pausar.
- "Nova Marca": nome -> canais assistidos -> Conectar YouTube (OAuth) -> conta entra em `aquecendo`.
- Contas fica so com as credenciais globais (Google Client ID/Secret, Twitch, Kick, Meta, TikTok).
- Calendario e Fila com filtro por conta e cor por conta.
- Configuracoes (modo, nota minima, limite, intervalo, teste) passam a ser por conta.
- Desconectar uma conta revoga so o token dela.

## 6. API

- `GET/POST /api/brands/:brandId/accounts`, `PATCH /api/accounts/:id` (nome, estado, settings), `DELETE` (so sem
  publicacoes pendentes). Criar/editar a Marca continua em `/api/niches` (nome interno).
- `GET /oauth/youtube/start?account=<id>`; o callback grava o token da conta do `state`.
- Rotas atuais `/api/youtube/*` e `/api/publications` ganham `?account=<id>`; sem parametro usam `principal`
  (compatibilidade com o painel durante a transicao).

## 7. Fases

Cada fase termina com `qa-testes` rodando a suite e app reiniciado.

| Fase | Entrega | Dono | Testes |
|---|---|---|---|
| 0 | Backup automatico do SQLite; D13 aprovada | `servidor-api`, `estrategista-viral` | backup restauravel |
| 1 | Marca Principal, `brandId` nos cortes, modelo `accounts`, migracao, credenciais com prefixo (token antigo como fallback) | `servidor-api`, `nichos-canais`, `publicacao-youtube` | migracao idempotente; app sobe sem perder fila |
| 2 | Agendador por conta (documentos com sufixo), fila global de envio com G1 a G4, roteamento por Marca | `publicacao-youtube` | duas Marcas: limites isolados, 10 min entre contas, pausa de quota global x pausa de canal, corte de Marca sem canal nao sai |
| 3 | OAuth por conta com checagem de canal duplicado; pagina Marcas; aquecimento | `publicacao-youtube`, `painel-ui` | conectar 2o canal nao mexe no 1o; rampa bloqueia limite |
| 4 | Metricas D12 por conta (`dados/metricas/youtube-<id>.json`) | `publicacao-youtube`, `analista-dados` | relatorio separado por canal |
| 5 | TikTok e Instagram por conta, seguindo a conta YouTube do corte | `publicacao-youtube` | `reserved` (D11) considera a conta certa |

**Caminho rapido para o GTA VI:** fases 0 a 3 bastam para postar no canal novo. Enquanto isso, o canal novo pode
ser aquecido a mao (criar canal de marca, foto, banner, 1 Short manual no Studio por dia nos primeiros dias); isso
ja conta para a rampa.

## 8. Riscos

- **Migracao da tabela**: maior risco de perda. Mitigacao: backup, transacao, teste com copia real do banco.
- **Canais ligados**: o YouTube sabe que as contas sao da mesma pessoa. Nunca usar o hub para contornar aviso ou
  strike (G5); nunca subir o mesmo corte em dois canais (3.4).
- **Cota compartilhada**: 100 uploads/dia no projeto; G3 deixa folga.
- **Conteudo de jogo**: canal GTA tem mais gameplay; manter a regra D8 (voz ou reacao do streamer obrigatoria).
- **Escopo**: e a maior mudanca do app ate agora. Nao comecar a fase 5 antes de a 3 rodar uma semana.

## 9. Experimento E13

Hipotese: conta nova com rampa da 4.1 distribui (views1h > 0 em >= 80% dos Shorts) nas duas primeiras semanas,
e G2 de 10 min nao derruba o views1h das contas. Medida: views1h por conta e intervalo desde o ultimo upload do hub.
