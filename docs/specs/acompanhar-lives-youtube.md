# Plano: acompanhar lives do YouTube

Data: 21/11/2026. Status: proposta.

## 1. O que ja existe (verificado no codigo)

A base do YouTube ja esta no app, no mesmo molde de Twitch e Kick:

| Peca | Onde | Estado |
|---|---|---|
| Validacao de alvo (@handle, URL de canal, `UC...`, link de live) | `src/monitors/youtube.cjs` `youtubeTarget` | pronto |
| Monitor (descobre live, le chat, janelas de 10 s, `detectPeak`) | `src/monitors/youtube.cjs` `createYoutubeMonitor` | pronto, sem teste proprio |
| Plataforma nos Nichos | `src/niches.cjs` (`channelTarget`, `credentials`, `startChannel`) | pronto |
| Monitor registrado no servidor | `src/server.cjs:100` | pronto |
| Credenciais `youtubeKey` / `youtubeOAuth` | `src/credentials.cjs`, `public/app.js` | pronto |
| Buffer local via Streamlink usando `stream.url` | `src/capture/live-capture.cjs:134` | funciona por URL generica, mensagens falam "Twitch" |
| Teste de integracao nos Nichos (com monitor falso) | `tests/panel-niches.test.cjs` | cobre so a orquestracao |

Conclusao: o trabalho nao e criar a integracao, e torna-la viavel em uso real. O bloqueio principal e a cota da API.

## 2. Problemas que impedem uso continuo

1. **Cota da Data API v3.** A cota padrao do projeto e 10.000 unidades/dia.
   - `search.list` custa 100 unidades. O monitor chama a cada 10 min (`DISCOVERY = 600000`) por canal: 144 chamadas/dia = 14.400 unidades. Um unico canal offline ja estoura a cota.
   - `liveChat/messages` e chamado a cada `pollingIntervalMillis` (tipicamente poucos segundos). O custo por chamada precisa ser confirmado na tabela oficial de cota antes de fechar os numeros, mas em qualquer valor acima de 1 unidade, horas de live consomem a cota inteira.
2. **Token OAuth sem renovacao.** `youtubeOAuth` e colado a mao e expira em cerca de 1 h; o monitor entra em `error` com 401 e para. Ja existe OAuth com PKCE e refresh em `src/publish/youtube-auth.cjs` (publicacao), que nao e reaproveitado.
3. **Atraso do chat nao calibrado.** `CHAT_DELAY = 15000` e o `chatDelay` do recorte vieram da Twitch. A latencia do YouTube (baixa, normal, ultrabaixa) e diferente; o corte pode sair deslocado.
4. **So uma live por canal.** `search` usa `maxResults: 1`; canais com duas transmissoes simultaneas pegam qualquer uma.
5. **Mensagens de erro da captura citam Twitch** (`live-capture.cjs:141`).
6. **Sem teste unitario do monitor do YouTube** (descoberta, fim de live, `offlineAt`, erros 401/403/cota, troca de video).

## 3. Plano por etapas

Cada etapa e um PR pequeno com teste. Ordem por impacto.

### Etapa 1. Descoberta de live sem gastar cota (resolve 2.1, parte da descoberta) - FEITA 21/11/2026
Implementada com RSS + `videos.list` em lote, fallback na playlist de uploads, intervalo 5 min (2 min com live agendada em ate 15 min ou atrasada ate 1 h) e escolha da live com mais espectadores. Testes em `tests/youtube-monitor.test.cjs`. Pendente: guardar o `channelId` resolvido entre reinicios (hoje custa 1 unidade por inicio).
- Trocar `search.list` por descoberta gratuita:
  - Opcao A (preferida): RSS publico do canal `https://www.youtube.com/feeds/videos.xml?channel_id=UC...` lista os ultimos envios, incluindo lives agendadas e em andamento; depois `videos.list` (1 unidade) em lote de ate 50 ids filtra quem tem `actualStartTime` sem `actualEndTime`.
  - Opcao B (fallback): `playlistItems.list` na playlist de uploads (`UU` + resto do id), 1 unidade.
  - Confirmar na documentacao oficial que o RSS continua ativo e qual o atraso de aparicao de uma live nova antes de implementar.
- Resolver handle para `channelId` uma vez e guardar no alvo do canal (evita `channels.list` repetido entre reinicios).
- Intervalo de descoberta adaptativo: 2 min quando ha live agendada para os proximos 15 min (`scheduledStartTime`), 5 min no resto.
- Dono: agente `monitores-chat`. Teste: fetcher falso com RSS e `videos.list`.

### Etapa 2. Orcamento de cota e leitura de chat mais barata (resolve 2.1, chat) - PARCIAL 21/11/2026
Feito: contador diario compartilhado (`src/monitors/youtube-quota.cjs`, chave `youtube-quota`, vira a meia-noite do Pacifico), 1 unidade por consulta e 5 por leitura do chat (tabela oficial), piso de 10 s entre leituras (cerca de 1.800 unidades por hora de live), chat pausa com menos de 500 unidades restantes e a descoberta segue, selo "Cota X / 10.000" no cartao do canal.
Verificado na doc oficial: `liveChatMessages.streamList` existe (streaming do servidor, 5 unidades por chamada), mas a pagina nao mostra o caminho REST nem o formato do stream. Fica para uma etapa propria apos teste manual com chave real.
Teste real do streamList (21/11/2026, `scripts/sonda-youtube-streamlist.cjs`, gRPC via `node:http2` sem dependencias, live -isRxm6m2c8, 2 min, login de publicacao com `youtube.readonly`):
- Funciona: 186 mensagens de texto em 135 respostas; atraso mediano de 2,1 s entre a mensagem e a chegada (o p90 de 45 s vem do historico enviado na primeira resposta).
- O servidor fecha cada stream apos cerca de 10 s; a sonda reabriu 11 vezes em 2 min (cerca de 330 chamadas por hora).
- Se a cobranca for 5 unidades por chamada: cerca de 1.650 unidades por hora, quase igual ao polling com piso de 10 s (1.800). Ganho principal e latencia, nao cota. Confirmar no painel de cotas do Google Cloud antes de decidir.
Nao feito: prioridade entre canais (hoje o primeiro que ler gasta), limite de cota configuravel (fixo em 10.000).
- Contador de unidades por dia (fuso do Pacifico, que e quando a cota zera) persistido no SQLite, exposto no snapshot e no painel.
- Respeitar `pollingIntervalMillis` com piso configuravel (ex.: 10 s) e janela de 10 s ja agrega bem; medir quantas mensagens se perde com piso maior.
- Avaliar o endpoint de streaming de mensagens do chat (`liveChatMessages.streamList`), se existir na documentacao atual: uma conexao longa em vez de polling. Verificar disponibilidade e custo antes de adotar; nao implementar com base em suposicao.
- Plano B sem cota: ler o chat pelo mesmo caminho que o yt-dlp usa para `live_chat` (nao oficial, pode quebrar). So adotar com decisao registrada em `docs/estrategia/decisoes.md`, por risco de termos de uso.
- Ao chegar perto do limite: parar chat dos canais de menor prioridade, manter so descoberta.
- Dono: `monitores-chat`; persistencia com `servidor-api`.

### Etapa 3. OAuth com renovacao (resolve 2.2) - FEITA 21/11/2026
Feito: o login de publicacao (Contas) ja pede `youtube.readonly`, entao nao foi preciso login novo. Ordem de credencial nos Nichos: chave da API > login de publicacao (`youtubeToken` em `createNiches`, renovado por `youtubeAuth.accessToken`) > token colado. Em 401 o monitor forca uma renovacao (`accessToken(true)`) e repete uma vez; `invalid_grant` para o monitor com aviso para reconectar em Contas. Reconexao no inicio do app tambem usa o login. Atencao: sem chave da API, o chat passa a gastar a cota do mesmo projeto usado nos uploads.
- Reaproveitar `src/publish/youtube-auth.cjs` para obter token de leitura (escopo `youtube.readonly`) com refresh automatico; o monitor recebe uma funcao `getToken()` em vez de string fixa.
- Manter a chave de API como alternativa (so le chat publico).
- Em 401: renovar uma vez e repetir antes de cair em `error`.
- Dono: `publicacao-youtube` (auth) + `monitores-chat` (consumo). Tela Contas: botao "Conectar leitura do YouTube".

### Etapa 4. Captura e calibracao (resolve 2.3 e 2.5)
- Confirmar com Streamlink que `https://www.youtube.com/watch?v=ID` de live grava em `720p60,720p,best`; tratar live so para membros ou com restricao de idade como `capture: unavailable` (monitor segue, corte vira so marcacao).
- Textos de erro neutros por plataforma.
- `chatDelay` inicial do YouTube medido em 3 lives reais (comparar momento na tela x pico do chat) e calibrado por canal como ja e feito.
- Dono: `captura-live`.

### Etapa 5. Varias lives por canal e alvo por link (resolve 2.4)
- Descoberta retorna todas as lives ativas; monitorar a de maior `concurrentViewers` e mostrar as demais no painel para troca manual.
- Dono: `monitores-chat` + `painel-ui`.

### Etapa 6. Testes e verificacao
- `tests/youtube-monitor.test.cjs`: descoberta (RSS e fallback), inicio e fim de live, `offlineAt`, chat desativado, 401 com renovacao, 403 de cota com espera de 60 s, troca de video, contador de cota.
- Cenarios em `docs/PLANO_DE_TESTES.md`. Teste manual com uma live publica real por 1 h, conferindo unidades gastas e cortes gerados.
- Dono: `qa-testes`.

## 4. Fora do escopo
- Publicacao (ja existe em `src/publish/`).
- Importacao de VOD do YouTube (segue `docs/specs/importar-vod.md`).

## 5. Riscos
- Leitura de chat por caminho nao oficial pode violar termos e quebrar sem aviso.
- Pedir aumento de cota ao Google exige auditoria do projeto; prazo incerto.
- Lives com chat muito lento geram poucos picos; o detector pode precisar de limiar proprio por plataforma (decisao para `estrategista-viral` com dados do `analista-dados`).
