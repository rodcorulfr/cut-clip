# Especificacao: importar VOD completa e tirar 3 a 5 cortes

Status: fase 1 implementada em 20/11/2026 (`src/vod/vod-scan.cjs`, `vod-score.cjs`, `vod-import.cjs`, rotas
`/api/vod`, painel "Lives completas" na Fila de cortes, `tests/vod.test.cjs`). Fase 2 implementada em 20/11/2026
com yt-dlp 2026.10.26 (`src/vod/vod-source.cjs`): `-J` para metadados, `-f ba/w` para o audio,
`--download-sections` com `--force-keyframes-at-cuts` para cada trecho escolhido (100 s antes e 110 s depois do
momento), cada trecho vira uma origem da fila com `offset` no tempo da live. Fase 3 implementada em 20/11/2026
com o juiz escolhido pelo usuario (7.2): o agente `curador-cortes` no Claude Code. A analise para em
"aguardando curador" e grava `pedido-curador.json`; a skill `/curar-vod` chama o agente, que grava
`notas-curador.json`; `POST /api/vod/:id/curator` valida (nota = soma dos criterios com teto) e escolhe;
`POST /api/vod/:id/auto` usa a nota automatica. O gancho do curador vira o primeiro candidato de gancho do
render (`curatorHook` em `prepare-media.cjs`). Diferencas da fase 1 em relacao a esta spec: a VOD vira uma unica origem da fila (sem recortar
trechos; a fila usa offset e pivot na gravacao inteira) e os cortes ficam em `manual_clip_marks`; a distancia
minima entre cortes encolhe em gravacoes curtas (duracao / (2 x cortes), minimo 60 s). Dono: agente
`importacao-vod`. Decisao: D4 em `docs/estrategia/decisoes.md`. Conhecimento: skill `selecao-de-momentos`.
Referencia: video "Como ganhar dinheiro com cortes do GTA 6 sem assistir nenhuma live" (resumo em
`docs/estrategia/referencias.md`).

## 1. Objetivo

O usuario cola o link de uma live gravada (YouTube, Twitch ou Kick) ou escolhe um arquivo local. O Cut Clip
varre a live inteira, encontra os momentos, da nota e entrega de 3 a 5 cortes prontos na fila, com gancho,
legenda, versao curta e longa e texto de publicacao. O usuario revisa e publica com a cadencia atual
(intervalo de 1 h, ate 4 por dia).

Sucesso: VOD de 4 h vira cortes em menos de 20 min num PC comum, e pelo menos 2 dos 3 primeiros cortes passam
no checklist da `clip-expert` (nota >= 7) na avaliacao do `curador-cortes`.

## 2. O que ja existe e sera reaproveitado

| Peca | Onde | Uso na VOD |
|---|---|---|
| Medicao de volume a cada 0,5 s | `src/media/audio-peak.cjs` (`audioLevels`, `audioPeak`) | Varredura do audio da VOD inteira |
| Whisper.cpp (`ggml-base.bin`, `ggml-small.bin`) | `.runtime`, `prepare-media.cjs` | Transcrever so as janelas candidatas |
| Escolha de intervalo, curva de interesse, piada repetida | `prepare-media.cjs` (`chooseRange`, `interestCurve`, `findMotif`) | Recorte fino de cada candidato |
| Render camera em cima + jogo embaixo, legendas, gancho, versoes curta e longa | `prepare-media.cjs` (`prepareClip`, `renderVersion`) | Render dos escolhidos |
| Fila de preparacao, origens importadas | `src/media/preparation.cjs` (`createSource`, `storeInput`, `tick`) | Jobs dos cortes da VOD |
| Cortes mantidos no proprio workspace (importados ou simulados) | `src/server.cjs` | Registro dos cortes da VOD na fila (confirmar o mecanismo ao implementar) |
| Streamlink | `.runtime\streamlink` | Possivel download de VOD da Twitch (ver 7.1) |
| Agendador | `src/publish/scheduler.cjs` | Publicacao espalhada no dia |

Diferenca para a importacao atual: hoje a origem importada precisa estar ligada a uma transmissao da fila
(`createSource` exige `streamId`) e cobrir um momento ja detectado. A VOD nao tem momento detectado: o
proprio importador cria os momentos.

## 3. Fluxo

1. **Entrada**: link ou arquivo. Validar plataforma e obter metadados (titulo, canal, duracao, data).
2. **Audio**: baixar so o audio (link) ou extrair o audio (arquivo) com ffmpeg, mono 16 kHz.
3. **Varredura barata** da VOD inteira:
   - volume (`audioLevels`), picos >= +6 dB sobre a mediana movel;
   - chat de replay, quando a plataforma permitir acesso oficial (ver 7.3);
   - grafico "mais repetidos" para VOD do YouTube, quando disponivel (ver 7.3).
   Picos a menos de 45 s viram um candidato so. Limite de 150 candidatos (os mais fortes).
4. **Transcricao das janelas**: ~2 min em volta de cada candidato (60 s antes, 60 s depois), com Whisper.
   Nunca transcrever a VOD inteira por padrao.
5. **Nota** 0 a 100 pela rubrica da `selecao-de-momentos` 3, com eliminatorios. Juiz definido em 7.2.
6. **Escolha** de 3 a 5 pela `selecao-de-momentos` 4 (nota >= 60, diversidade, distancia de 5 min).
7. **Video so dos trechos**: baixar ou extrair apenas os trechos escolhidos (com margem de 30 s) e criar uma
   origem por trecho para a fila de preparacao.
8. **Preparacao**: render normal (camera, legenda, gancho, curta e longa, `publicacao.json`). Gravar no
   `publicacao.json` a origem `vod`, a nota por criterio e o tempo na VOD.
9. **Revisao**: os cortes aparecem na Fila de cortes com a nota e o motivo; publicar segue o fluxo atual.

Arquivos de trabalho por importacao: `dados/vod/<id>/` com `metadados.json`, `audio.m4a` (apagado ao fim),
`niveis.json`, `candidatos.json`, `notas.json`, `trechos/`. `candidatos.json` e `notas.json` ficam para o
ciclo de aprendizado (`analista-dados` cruza nota x views).

Formato de `candidatos.json` (por item): `id`, `inicio`, `fim`, `centro` (s na VOD), `sinais`
(`volumeDb`, `chatRate`, `replayed`, `risadas`), `transcricao` (texto da janela com tempos).
Formato de `notas.json`: `id`, `nota`, `criterios` (pontos por criterio da rubrica), `eliminado` (motivo ou
null), `tipo` (tipo de conteudo), `juiz` (heuristica, api, local, curador).

## 4. Interface

- Pagina "Importar gravacao" ganha a opcao "Live completa (VOD)": campo de link ou arquivo, numero de cortes
  (3 a 5, padrao 3), tema opcional, webcam (auto ou preset).
- Progresso por etapa com tempo estimado: baixando audio, medindo volume, transcrevendo candidatos (n de N),
  dando nota, baixando trechos, preparando cortes. Botao cancelar (AbortSignal).
- Resultado: lista dos candidatos com nota, tipo e motivo, os escolhidos marcados; o usuario pode trocar um
  escolhido por outro candidato antes do render.

## 5. API (proposta, alinhar com `servidor-api`)

- `POST /api/vod` `{ url | arquivo, cortes, tema, camera }` -> `{ id }` (202).
- `PUT /api/vod/:id/video` upload de arquivo local (mesmo padrao de `storeInput`).
- `GET /api/vod/:id` estado, etapa, progresso, candidatos e notas.
- `POST /api/vod/:id/escolha` `{ ids }` troca os escolhidos antes do render.
- `DELETE /api/vod/:id` cancela e limpa arquivos de trabalho.

## 6. Fases

| Fase | Entrega | Depende de |
|---|---|---|
| 1 | Arquivo local: audio, varredura de volume, candidatos, transcricao das janelas, nota heuristica, 3 cortes na fila | nada novo |
| 2 | Link de VOD (download de audio e de trechos) | decisao 7.1 |
| 3 | Juiz por modelo de linguagem ou exportacao para o `curador-cortes` | decisao 7.2 |
| 4 | Sinais extras: chat de replay e "mais repetidos" do YouTube | validacao 7.3 |
| 5 | Ciclo de aprendizado: nota por criterio x views no painel de experimentos | backlog 8 |

A fase 1 ja entrega valor e testa toda a cadeia sem decisao pendente.

## 7. Decisoes em aberto

### 7.1 Ferramenta de download (fase 2), decisao do usuario
| Opcao | Pro | Contra |
|---|---|---|
| yt-dlp (usado na referencia) | Cobre YouTube, Twitch e Kick; baixa so audio e so trechos | Binario novo em `.runtime`; precisa de atualizacao frequente |
| Streamlink (ja instalado) | Ja no projeto | Foco em transmissoes; suporte a VOD e a trechos por plataforma precisa ser verificado |
Instalar qualquer binario exige aprovacao explicita do usuario.

### 7.2 Quem da a nota final (fase 3), decisao do usuario
| Opcao | Qualidade em "precisa de contexto" | Custo |
|---|---|---|
| Heuristica local | Baixa | Zero |
| API de modelo de linguagem | Alta | Por VOD; exige chave de API e envio da transcricao a um servico externo |
| Modelo local (Ollama) | Media | Zero, mais lento; instalar Ollama |
| Exportar `candidatos.json` e o `curador-cortes` julga no Claude Code | Alta | Usa a assinatura do Claude Code; passo manual |

### 7.3 Sinais a validar antes de implementar
- Chat de replay: verificar se Twitch, Kick e YouTube oferecem acesso oficial ao chat de uma VOD. Sem acesso
  oficial, o sinal fica de fora (nao usar API interna nao documentada).
- "Mais repetidos" do YouTube: verificar onde o dado aparece na pagina publica do video e se e estavel.

## 8. Riscos

- Tempo de Whisper em CPU: transcrever 150 janelas de 2 min equivale a ~5 h de audio. Mitigar: limitar
  candidatos pela forca do sinal (ex.: 40 melhores), usar `ggml-base` na triagem e `ggml-small` so nos
  escolhidos.
- Monetizacao: cortes da VOD sao "clipes reunidos por edicao"; sem comentario podem nao monetizar
  (`monetizacao-direitos`). Modo comentario e o backlog 5.
- Direitos: VOD com musica de fundo gera reivindicacao; penalizar trechos dominados por musica.
- Disco: nunca baixar a VOD inteira em video por padrao.

## 9. Testes (para `qa-testes`)

- Varredura: niveis sinteticos com 3 picos -> 3 candidatos; picos a menos de 45 s viram um.
- Nota: candidato que comeca no meio de frase ou depende de contexto e eliminado; tipo da lista 2.5 pontua.
- Escolha: diversidade e distancia de 5 min; menos de 3 acima de 60 entrega so os aprovados.
- Fluxo com arquivo local pequeno (fixture) ate jobs na fila, com `spawnProcess` e `render` injetados.
- Cancelamento no meio de cada etapa limpa `dados/vod/<id>/`.
- Download (fase 2) com `spawnProcess` falso: so audio, depois so trechos.
