# Registro de decisoes

Formato: data, decisao, evidencia (nivel A-D), dono, status. A mais recente fica em cima.
Status: proposta, aprovada, aplicada, revertida.

## D16. Conta @cutclip_of desativada pela Meta: Instagram automatico desligado
- Data: 28/11/2026. Dono: `publicacao-youtube`, `estrategista-viral`. Status: aplicada.
- Fato: a Meta desativou @cutclip_of em 28/11/2026 por "Padroes da Comunidade", sem revisao possivel, e vai apagar
  os dados. Antes disso a API ja respondia "API access blocked" desde 22/11 (8 falhas) e depois "objeto nao existe".
  So 3 Reels chegaram a sair (-135, -151, -175). O motivo exato fica em "Como tomamos essa decisao", na tela da Meta.
- Decisao: modo automatico do Instagram desligado no Cut Clip. Nao criar conta nova para continuar o mesmo
  conteudo sem entender o motivo: os termos da Meta proibem contornar uma desativacao e o risco atinge contas e
  apps ligados (app CutClip, portfolio CutClip).
- Evidencia: A para a desativacao (tela da Meta). D para a causa (hipoteses: conteudo de terceiros sem permissao,
  envio automatizado, linguagem dos trechos).
- Atualizacao 28/11 (usuario): conta nova @cutclip.stream (ID 17841447956077966), testadora do app CutClip (app em
  modo de desenvolvimento: sem funcao no app, o login mostra "App not active"). Automatico religado com 2 por dia,
  seguindo o ClipCut. Risco aceito pelo usuario: a Meta pode ligar a conta nova a desativada.

## D15. Instagram e TikTok seguem o canal do YouTube que publica os cortes; Google so revoga sem outra conta
- Data: 28/11/2026. Dono: `publicacao-youtube`, `servidor-api`. Status: aplicada (vale apos reiniciar o app).
- Contexto: a conta GTA_CORTES foi removida (usuario, 28/11) e a Marca GTA VI passou a publicar pelo ClipCut
  (Principal). O Instagram automatico seguia so o YouTube proprio da Marca dona e ficou sem nada para seguir.
- Decisao:
  1. Instagram e TikTok seguem a conta do YouTube que publica os cortes da Marca dona (`brands.accountFor`): o canal
     proprio dela ou, sem ele, o Principal. Veem e seguram o video local (D11) de todo corte que sai por essa conta,
     de qualquer Marca. Com canal proprio de volta, o comportamento anterior volta sozinho.
  2. O automatico do Instagram so envia se a leitura da conta funciona. Com "API access blocked" (desde 22/11) ele
     espera em vez de registrar falha, porque falha nunca e reenviada (D7) e cada tentativa queimava o corte.
  3. Recusa de canal repetido no login do Google so apaga o token local, e desconectar so revoga no Google quando
     nenhuma outra conta do YouTube do hub esta conectada. O Google revoga a autorizacao inteira do app para a conta
     Google: a recusa do canal repetido derrubou o login do ClipCut e o envio de 28/11 10h30 falhou com 401.
- Evidencia: B para o item 3 (falha real de 28/11 logo depois da recusa). C para o item 2 (14 falhas seguidas no
  Instagram com a mesma mensagem). TikTok segue privado ate a auditoria (D9).

## D14. Webhook da Kick atualizado sozinho a cada reinicio (tunel temporario)
- Data: 21/11/2026. Dono: `receptor-kick`, `painel-ui`. Status: aplicada.
- Decisao: quando o tunel temporario (`*.trycloudflare.com`) abre com endereco novo, o Cut Clip roda
  `scripts/Atualizar_Webhook_Kick.ps1`. O script abre o Chrome com o perfil proprio `dados/kick-chrome`, sem
  controle remoto, e usa a UI Automation do Windows: Ver > Editar > campo Webhook URL (cola via area de transferencia,
  que depois e restaurada) > Salvar alteracoes, e confere o valor salvo. O resultado aparece no painel "Kick: tunel e
  webhook", com "Tentar de novo" (POST /api/kick-local/sync-webhook). Com o tunel fixo, nada roda.
- Por que assim: a Kick nao tem API para a Webhook URL (docs.kick.com, so na pagina Developer). O tunel fixo da
  Cloudflare exige um dominio (o usuario preferiu nao comprar). O plano gratis do ngrok tem 20 mil requisicoes, pouco
  para receber cada mensagem do chat. Chrome/Edge com controle remoto (CDP) sao bloqueados pela Cloudflare da Kick
  ("Um momento...") e pelo login do Google.
- Evidencia: A para a ausencia da API (documentacao oficial). B para o funcionamento (testado de verdade em 21/11).
- Restricoes: o script nunca resolve captcha nem digita senha; para em login (`login`), desafio (`challenge`) ou
  pagina mudada (`layout`). Se a Kick mudar os nomes dos botoes, o script quebra. Se ficar quebrado por mais de um
  dia, a Kick cancela a inscricao. Os testes nunca chamam o script (NODE_TEST_CONTEXT).

## D13. Hub de contas: varias contas de destino com regras D7 por conta
- Data: 21/11/2026. Dono: `publicacao-youtube`, `servidor-api`, `painel-ui`. Status: aprovada (usuario, 21/11);
  fases 0 e 1 aplicadas em 21/11 (backup em dados/backups, `src/brands.cjs`, publications com `account_id`, 38 linhas
  migradas para `principal-youtube`, tokens com sufixo por conta). Fase 2 aplicada em 21/11: um agendador por
  conta, fila do hub `src/publish/upload-gate.cjs` (G1 a G4), conta pausada nao envia (G5), corte so sai pela conta
  da sua Marca; Marca sem canal usa o Principal (muda a regra "Marca sem canal nao publica"). Fase 3 aplicada em
  21/11: rotas /api/accounts e /api/brands/:id/accounts, login do Google por conta com recusa de canal repetido,
  aquecimento (`brands.warmup`), pagina Marcas com "Canal de publicacao". Em 21/11 (usuario): Marca ativa global
  no menu lateral; Inicio, Monitoramento, Fila, Publicacoes, Destinos e Parametros mostram so a Marca ativa;
  parametros por Marca (`parameters:<id>`, sem valor proprio usa o da Principal). 21/11 (usuario): Instagram
  (@cutclip_of) e TikTok passaram para a Marca GTA VI; cada um so ve cortes da Marca dona e o Instagram automatico
  segue o YouTube dela (GTA_CORTES). Corte de Marca sem a conta nao segura o video local por ela. Fase 4 pendente.
- Revisao 21/11 (usuario): a unidade e a **Marca** (substitui "nicho" no painel; nome interno do codigo mantido).
  Cada Marca tem seus canais assistidos e suas contas de publicacao (uma por plataforma); credenciais de leitura
  seguem globais. Corte pertence a uma Marca e so sai pelas contas dela; Marca sem canal nao publica. A conta atual
  vira a Marca Principal.
- Decisao: cada canal vira uma conta de destino com credencial, fila, limites e aprendizado proprios; regras D7 valem
  por conta, mais regras globais G1 a G5 (um upload por vez no hub, 10 min entre contas, 30/dia no hub, pausa de cota
  global). Conta nova passa por aquecimento de 14 dias (1, 2, 3 por dia). Um corte vai para uma unica conta por
  plataforma. Plano completo: `docs/specs/hub-de-contas.md`. Primeiro uso: canal de GTA VI.
- Evidencia: B para regras por canal (D7, rajada de 19/11 afetou o canal). D para os 10 min entre contas e para a rampa.
- Restricao: nunca usar o hub para contornar aviso ou strike de outra conta.

## D12. Coleta de metricas do canal para os agentes
- Data: 21/11/2026. Dono: `publicacao-youtube` (coleta), `analista-dados` (leitura). Status: aplicada, aguardando a
  YouTube Analytics API ativa no Google Cloud e o canal reconectado com o escopo `yt-analytics.readonly`.
- Decisao: `src/publish/youtube-metrics.cjs` coleta a cada 6 h (ou POST /api/youtube/metrics) e grava o documento
  `youtube-metrics` e o arquivo `dados/metricas/youtube.json`. Conteudo: canal (inscritos, views, videos), totais,
  diario por tipo de conteudo (90 dias), por video (views, engagedViews, minutos, duracao e % media, likes, comentarios,
  compartilhamentos, inscritos) unido a publicacao (corte, horario, intervalo desde o anterior, views1h/24h/7d),
  fontes de trafego (total e diario), inscrito vs nao inscrito, idade e genero, paises, dispositivos, compartilhamento e
  curva de retencao dos Shorts dos ultimos 30 dias. Cada relatorio falha sozinho; 403 interrompe a rodada.
- `engagedShare` = engagedViews / views por video: proxy de "assistiram vs deslizaram" (a API nao entrega essa metrica
  do Studio). Impressoes e CTR de miniatura nao existem na API para canais.
- Evidencia: A para os nomes de metricas e dimensoes (documentacao oficial do Analytics API v2, lida em 21/11).

## D11. Reserva para TikTok e Reels: o YouTube publica tudo, o video local fica
- Data: 21/11/2026. Dono: `publicacao-youtube`. Status: aplicada.
- Decisao: os cortes aprovados vao todos para a fila do YouTube, sem segurar cortes fora dele. A reserva para TikTok e
  Instagram e o arquivo local: um Short aceito pelo YouTube so tem o video apagado depois que o Instagram registrou um
  envio concluido dele e o TikTok registrou um envio publico (nao `SELF_ONLY`) concluido (`reserved` em src/server.cjs).
  Antes, o video era apagado assim que o YouTube aceitava, e os 12 Shorts ja publicados perderam o arquivo.
- Fila de 21/11: 21 cortes aprovados, 3 por dia (12h15, 17h45, 20h45), de 21/11 a 28/11, alternando streamer e
  espalhando os 4 titulos "O chat nao aguentou de rir". Fora: -75 (ja esteve no canal e foi apagado; reenviar o mesmo
  arquivo arrisca duplicado). Revisto no mesmo dia (usuario): 5 por dia de 22/11 a 25/11, 2h15 a 3h entre Shorts,
  horarios variando alguns minutos por dia. Se os de 22/11 ficarem zerados na 1a hora, voltar a 3 por dia.
- Evidencia: C. Em 21/11 tres Shorts (10h20, 12h00, 12h30) ficaram com 0 a 1 view, depois da rajada de 19/11 (D7).
  Espacar 5 h ou mais por alguns dias mede se o canal volta a distribuir (views1h contra intervalo).
- Custo: disco. Cada corte guarda curto.mp4 e clipe.mp4 ate sair nas tres plataformas.
- Proximo: com TikTok auditado e Instagram conectado, enviar os mesmos cortes na ordem do YouTube, comecando pelos
  que tiveram mais views24h; a versao longa (61 s ou mais) serve ao TikTok Recompensas.

## D10. Instagram Reels: conta dedicada, segue o YouTube, regras da D7 e limite inicial de 3 por dia
- Data: 21/11/2026. Dono: `publicacao-youtube` (publicacao). Status: aplicada (codigo), aguardando conta conectada.
- Decisao: Reels pela API do Instagram com login do Instagram (`src/publish/instagram*.cjs`), numa conta Profissional
  criada so para os cortes. Envio manual em Contas ou automatico (desligado por padrao): cada Short que o YouTube
  aceitou vai depois ao Instagram, o mais antigo primeiro. Regras da D7: nunca repetir (falha incluida), um envio por
  vez, 30 min entre envios, limite diario configuravel de 1 a 10, comecando em 3 enquanto a conta e nova. O video local
  so e apagado depois que o Instagram publica ou falha, quando o modo automatico ainda precisa dele.
- Evidencia: D para cadencia no Instagram (sem dados proprios). Restricao A: so conta Profissional publica pela API.
  Nao confirmado na documentacao: envio retomavel de arquivo local com token do login do Instagram e redirect em http
  para 127.0.0.1. O primeiro envio real confirma; se a Meta recusar, o erro aparece no painel com a etapa.
- Atualizacao 21/11/2026: apps novos da Meta nao tem mais o login do Instagram, so o "login unificado". App CutClip
  (Facebook dedicado, portfolio CutClip), @cutclip_of como testadora (ID 17841439180909115). O token gerado no painel
  do app e colado em Credenciais junto com o ID. O token sai como EAA... (graph.facebook.com) e nao expira.
  Confirmado 21/11/2026: primeiro Reel publicado pelo Cut Clip (corte -135) com envio retomavel do arquivo local.
- Proximo: aquecer a conta 5 a 7 dias usando-a pelo celular, conectar, publicar 1 Reel manual e so entao ligar o automatico.

## D9. Envio ao TikTok: manual, privado e com as regras da D7
- Data: 21/11/2026. Dono: `publicacao-youtube` (publicacao). Status: aplicada.
- Decisao: o TikTok entra pelo Content Posting API (Direct Post, envio do arquivo) em `src/publish/tiktok*.cjs`. Nesta
  primeira versao o envio e so manual, pelo botao "Enviar ao TikTok" em Contas, sempre como `SELF_ONLY` (privado).
  Valem as regras da D7: nunca repetir um corte (falha incluida), 30 min entre chamadas de upload e no maximo 10 por dia
  (Brasilia), registradas no documento `tiktok-posts` antes do envio. O agendador automatico ainda nao publica no TikTok.
- Evidencia: D para cadencia no TikTok (sem dados proprios). Restricao A: app sem auditoria so posta privado (docs do TikTok).
- Proximo: gravar o video de demonstracao no Sandbox, pedir a auditoria e so entao liberar privacidade publica e agendamento.

## D8. VOD de jogo: candidatos alem do volume e tipo "evento de jogo"
- Data: 20/11/2026. Dono: `importacao-vod` (deteccao), `curador-cortes` (rubrica). Status: aprovada (usuario, 20/11/2026).
- Achado: 2 lives do Bistecone (Kick, GTA VI, ids c0bdbcfa... e 1bc87b86...). @Clipadone cortou 30 Shorts delas; 19
  localizados por fingerprint. 16 dos 19 nunca entraram nos 75 candidatos por volume. Trechos perdidos ficaram so 1,5 a
  6 dB acima do entorno (audio comprimido, max_volume 0,0 dB em todo lugar); o candidato 1 tinha +14 dB. Os mais vistos
  sao evento de jogo com titulo descritivo (Porsche 288 mil, policia 38 mil, idosos 37 mil, corrida 21 mil).
- Evidencia: B para "o detector so por volume perde os momentos de jogo" (medido no nosso pipeline, recall 3/19).
  C para "evento de jogo com titulo descritivo viraliza" (1 canal de referencia, 2 lives, n=19, sem controle).
- Decisao:
  1. Deteccao: somar sinais ao volume. Ordem: (a) densidade do chat do replay da Kick, se acessivel (barato);
     (b) transcricao da live inteira com Whisper base em segundo plano, opcional, buscando termos de evento e reacao;
     candidatos = uniao dos sinais, ainda limitados e fundidos a 45 s. Volume continua.
  2. Rubrica: novo tipo "evento de jogo" (achado, perseguicao, policia, acidente, corrida, compra, morte). Vale sem fala
     forte desde que haja voz ou reacao do streamer no trecho e o gancho descreva o evento (sujeito + evento). Jogo sem
     nenhuma voz do streamer continua eliminado (risco de conteudo reutilizado).
  3. Duracao: 15 a 45 s para evento de jogo. Compilacao de melhores momentos: nao entra agora.
- Descartadas: (i) baixar o limiar de volume para 1,5 dB: audio saturado, viraria ruido em 15,7 h; (ii) compilacao de
  melhores momentos, apesar de 504 mil views: e o exemplo oficial de "clipes reunidos com poucos comentarios" que nao
  monetiza e vale para o canal inteiro (`monetizacao-direitos` 1). Reabrir so com narracao do dono (E5).
- Risco: Whisper na live inteira custa caro (D4: ~22 min por 1h53, logo ~3 h para 15,7 h); chat de replay da Kick
  nao verificado; mais gameplay aumenta o risco de reutilizado, mitigado pela exigencia de voz do streamer e edicao.
- Experimento E8: recall contra o conjunto-ouro de 19 trechos localizados. Meta: >= 10 de 19 entre os candidatos e
  >= 5 com nota >= 60 do curador. Depois, publicar 5 cortes "evento de jogo" e comparar views24h com a mediana do canal.

## D7. Regras de seguranca de envio a API (anti-spam)
- Data: 20/11/2026. Dono: `publicacao-youtube`. Status: aplicada.
- Decisao (regras fixas, nao configuraveis pelo painel):
  1. Nunca repetir um envio sozinho. Qualquer recusa vira `falhou` com o erro; reenviar e decisao do usuario.
  2. Agendar nao e enviar. O Short so sobe quando faltam 25 min ou menos para o horario dele. Reservar 5 nunca gera 5 uploads seguidos.
  3. Um upload por rodada e no minimo 30 min entre duas chamadas de upload, com ou sem sucesso.
  4. No maximo 10 chamadas (era 6, ver revisao abaixo) de upload por dia (Brasilia), falhas incluidas. As chamadas ficam no documento `youtube-uploads`,
     gravado antes de cada envio, para um reinicio nao pular o espacamento.
  5. Qualquer recusa por limite (429, rateLimit, quota, uploadLimit) pausa todos os envios ate 00h05 do Pacifico.
  6. Cancelar guarda o ultimo erro ("Cancelado. Ultimo erro: ...").
- Evidencia: B. Em 19/11 o app subiu cerca de 10 Shorts com uns 8 min entre eles (o agendador enviava todas as reservas
  na mesma rodada, so o publishAt ficava no horario) e 2 foram apagados. Em 20/11 o envio pela API foi recusado com
  `uploadLimitExceeded` e o app insistiu 25 e 29 vezes. O Google Cloud mostrava a cota da API folgada (43/10.000 consultas,
  6/100 uploads), e um upload manual no Studio funcionou: a trava era do canal via API, nao da cota. Corrige a leitura da D5.
- Evidencia de distribuicao (20/11, tabela publications, views medidas ~18h depois): dos 10 Shorts enviados em 19/11
  entre 19h05 e 20h53 (Brasilia), so os 2 primeiros distribuiram (1.154 e 641 views, 225 e 221 na 1a hora). Os 8
  seguintes, enviados de 16 em 16 min (com pares a 1 min), ficaram entre 0 e 2 views. Em 20/11 um Short isolado subido
  a mao comecou a pegar views logo. Leitura: rajada nao divide o alcance, zera o que vem depois do 2o envio. Nivel B
  (um dia, mesmo canal, sem controle de qualidade do corte). Reforca a regra 3; avaliar subir o intervalo para 2 h ou
  mais e medir o views1h de cada Short contra o intervalo desde o anterior.
- Revisao (20/11, pedido do usuario): 2 h descartado. Referencias (youtube-shorts-expert 3.1): @Clipadone posta ~8/dia
  com 30 min medianos, @cortesdoflow ~1/dia. Mantidos 30 min minimos entre envios e intervalo padrao de 60 min com
  ajuste adaptativo.
- Teto revisto para 10/dia (20/11, escolha do usuario). O Google Cloud do projeto mostrou "Video Uploads per day" = 100
  (6 usados) e "Queries per day" 43/10.000: o upload tem cota propria e nao custa 1.600 unidades neste projeto. A regra 4
  passa a 10 chamadas de upload por dia (`UPLOAD_DAILY` e `QUOTA_DAILY` em scheduler.cjs). O teto e anti-spam, nao cota.
  O limite do painel continua valendo abaixo disso (padrao 4); as demais regras da D7 ficam iguais.

## D6. Limpeza de Shorts que nao funcionaram (so com confirmacao)
- Data: 20/11/2026. Dono: `publicacao-youtube`. Status: aplicada (sem automacao).
- Decisao: candidato so com 7 dias ou mais no ar, menos de 100 views em 7 dias, nenhuma curtida e, havendo 5 Shorts
  medidos, menos de 10% da mediana do canal. O painel lista em "Candidatos a limpeza"; o usuario escolhe "Tornar privado"
  (reversivel no Studio) ou "Excluir do YouTube" (definitivo), cada um com confirmacao. Nada e apagado sozinho.
  Shorts limpos continuam na tabela, para o aprendizado de horario nao ficar so com os bons.
- Evidencia: C. A regra dos 7 dias vem da skill `youtube-shorts-expert` (Shorts podem disparar entre o 3o e o 7o dia).
  Nao ha dado de que apagar Shorts fracos melhore a entrega dos novos: medir como experimento antes de automatizar.
- Requer reconectar o canal: tornar privado e excluir pedem o escopo `youtube` (o app so pedia `youtube.upload`).
  Custo na cota: 50 unidades por chamada, contra 1.600 de um upload.

## D5. Espacamento obrigatorio e teto pela cota da API
- Data: 20/11/2026. Dono: `publicacao-youtube`. Status: aplicada.
- Decisao: horario escolhido a mao tambem respeita o intervalo (vai para o proximo minuto livre); teto de 6 Shorts/dia
  (cota padrao de 10.000 unidades, 1.600 por upload); `quotaExceeded` pausa ate 00h do Pacifico em vez de tentar a cada hora;
  `uploadStatus` rejected/failed vira falha com o motivo.
- Evidencia: C. Em 19/11, 8 Shorts em 1h35 (intervalos de 3 a 21 min, pela reserva manual) e 9 no dia; em 20/11 a cota
  acabou e houve 25 a 29 tentativas por corte. Nao ha prova de bloqueio por "bot": o YouTube nao informou o motivo.

## D4. Proxima funcionalidade: importar uma VOD completa e tirar 3 a 5 cortes
- Data: 20/11/2026. Dono: `importacao-vod`. Status: fases 1 (arquivo local) e 2 (link, yt-dlp 2026.10.26 em
  `.runtime`, escolhido pelo usuario em 20/11/2026) aplicadas; fases 3 a 5 aguardando, em `docs/specs/importar-vod.md`.
- Decisao de produto na fase 1: cortes de VOD nunca sao publicados sozinhos (revisao do usuario antes).
- Evidencia: C. Video de referencia mostra 4 h de live -> 163 picos de volume -> 5 com nota >= 60 -> 3 cortes
  em 9 min. Hoje o Cut Clip so corta ao vivo (pico de chat) ou a partir de um trecho importado manualmente.
- Download: yt-dlp (usuario, 20/11/2026). Juiz da nota: agente `curador-cortes` no Claude Code (usuario,
  20/11/2026; fase 3 aplicada, skill `/curar-vod`; a nota automatica fica como alternativa e registro).
- Evidencia B (uma live de 24,6 min): nota automatica deu >= 60 a 19 de 22 momentos; o curador a 2, eliminando 7
  como conversa sem evento ou so jogo. A nota automatica nao deve escolher sozinha; serve de triagem. Teste real mostrou o limite da heuristica: 13 de 24 momentos
  classificados como "terceiro citado" por palavras mal transcritas com maiuscula.
- Medido no teste real (live de 1h53 da Twitch): 33,5 min no total (audio 2,4 min, 24 janelas de Whisper
  ~22 min, 3 trechos ~9 min). Meta da spec (< 20 min para 4 h) nao atingida; o gargalo e o Whisper.

## D3. Aprendizado de horario robusto
- Data: 20/11/2026. Dono: `publicacao-youtube`. Status: aplicada.
- Decisao: mediana por hora, minimo de 20 Shorts medidos e 5 por hora, bonus limitado a 0,5.
- Evidencia: B (proprio canal). Dois Shorts das 19h com ~220 views na 1a hora puxavam todo agendamento
  para as 19h.

## D2. Cadencia de publicacao
- Data: 20/11/2026. Dono: `publicacao-youtube`. Status: aplicada.
- Decisao: piso de 30 min, padrao de 1 h, teto adaptativo de 4 h, 4 Shorts/dia, sem pausa apos viral.
- Evidencia: A (635 Shorts do @Clipadone, `clip-expert` 2.7). Experimento E1 acompanha no proprio canal.

## D1. Regras de corte baseadas em dados
- Data: 20/11/2026. Dono: `analista-dados`. Status: aplicada (skill `clip-expert`).
- Decisao: frame 1 com texto, manchete especifica, evitar 60-90 s, 90 s+ so com arco completo, legenda com
  nome + evento + pergunta.
- Evidencia: A/B (252 reels de 3 perfis oficiais + 635 Shorts).
