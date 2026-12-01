---
name: clip-expert
description: Padroes do que da certo em cortes de live, medidos em 252 reels de 3 perfis oficiais de cortes (Casimiro, Coringa, Paulinho o Loko) e 635 YouTube Shorts do @Clipadone (frequencia de postagem, duracao, titulos). Use ao escolher qual trecho vira corte, escrever headline/gancho de tela e legenda do post, decidir duracao e layout, revisar um corte antes de publicar, mexer nos ganchos de src/media/prepare-media.cjs, ou repetir a coleta com scripts/analise-perfis.cjs.
---

# Clip Expert: o que funciona em cortes de live (dados reais)

Complementa a skill `youtube-shorts-expert` (algoritmo, cadencia, metricas do YouTube). Esta aqui responde
**qual corte fazer e como apresenta-lo**, com base em dados coletados, nao em opiniao.

## 1. Base de dados e metodo

| Perfil | Streamer | Reels coletados | Maduros (3+ dias) | Views mediana |
|---|---|---|---|---|
| @cortesdocasimiro | Casimiro (react, futebol, conversa) | 84 | 81 | 633 mil |
| @cortescoringa | Coringa / LOUD (games, IRL) | 84 | 45 | 103 mil |
| @paulinholokocortes | Paulinho o Loko (Kick, GTA RP, IRL) | 84 | 74 | 102 mil |

- Coleta em 20/11/2026 no Instagram (grade de reels + pagina de cada reel): views, curtidas, comentarios,
  data, autor (collab), duracao e legenda do post. Primeiro frame inspecionado em 16 reels (topo e fundo).
- **Metrica principal: `rel` = views do reel / mediana de views do proprio perfil.** Assim um perfil grande
  nao domina a analise. `rel >= 2` conta como "acerto".
- Reels com menos de 3 dias ficaram de fora das comparacoes (ainda acumulando views).
- Arquivos: `dados/analise-perfis/` (`grid-*.csv`, `meta-*.txt`, `dataset.csv`, `relatorio.json`,
  `frames-gancho.csv`).

**Limites (leia antes de aplicar):** amostra de 200 reels maduros, 3 criadores, um periodo (lancamento do
GTA 6 no meio). Sao correlacoes, nao causas. Grupos com n < 15 sao indicio, nao regra. Instagram Reels,
nao YouTube Shorts: o padrao de gancho e conteudo transfere bem; duracao e distribuicao nao necessariamente.

## 2. Achados, do mais forte ao mais fraco

### 2.1 Distribuicao pesa mais que edicao (collab)
| | n | rel mediana | taxa de acerto (rel >= 2) |
|---|---|---|---|
| Publicado em collab com conta maior (cazetv, loudgg...) | 65 | **1,58** | **40%** |
| So no perfil de cortes | 135 | 0,77 | 12% |

Quase todos os 8 maiores do Casimiro sao collab com a @cazetv. **Implicacao:** antes de otimizar o corte,
garantir distribuicao (collab, repost pelo streamer, conta principal). Os achados abaixo foram medidos
**sem collab** quando indicado, para nao confundir os efeitos.

### 2.2 Primeiro frame com texto e o padrao mais consistente do topo
- Topo: **7 de 9** reels tinham texto no frame 1 (faixa de manchete, citacao entre aspas, legenda grande
  palavra a palavra ou frase de loop aberto).
- Fundo: **1 de 7** tinha texto, e pequeno. Os 2 reels com video horizontal e tarjas pretas estavam no fundo.
- Formatos de texto vistos no topo:
  - Manchete em faixa no centro, caixa alta, 2 linhas: `O VASCO AINDA VAI MATAR O CASIMIRO` (rel 15),
    `A TORCIDA DO GALO FICOU BOLADA COM O PAULINHO` (rel 5,5).
  - Citacao da fala entre aspas: `"TU JA TA ME EMBUCHANDO?"` (rel 8,3).
  - Loop aberto: `O jogo do Real Madrid estava rolando normalmente ate que...` (rel 8,7).
  - Legenda grande animada palavra a palavra sobre um teaser visual (rel 19,5).
- As 2 excecoes do topo sem texto tinham **premissa visual obvia** no frame 1 (streamer carregando um bebe
  num canguru) ou o gancho na legenda do post.

### 2.3 Duracao nao decide sozinha; existe uma zona morta
| Faixa | n | rel mediana | taxa de acerto |
|---|---|---|---|
| < 15 s | 22 | 1,30 | 27% |
| 15-30 s | 44 | 1,04 | 20% |
| 30-45 s | 39 | 1,00 | 18% |
| 45-60 s | 24 | 0,92 | 21% |
| **60-90 s** | 43 | 1,00 | **9%** |
| 90 s+ | 28 | 0,90 | **39%** |

- Correlacao de Spearman duracao x rel: -0,04 (nula).
- Padrao bimodal: **tiro curto (< 15 s)** ou **historia completa (90 s+)**. O meio-termo de 60-90 s quase
  nunca estoura: longo demais para reacao, curto demais para historia.
- 90 s+ so funciona com arco completo (debate, polemica com desfecho, historia). No Paulinho, 90 s+ teve
  rel mediana 5,5 (n=7); os maiores foram debates e polemicas.
- Para YouTube Shorts o projeto limita a 58 s (monetizacao com conteudo reivindicado). Ai a regra vira:
  **prefira < 30 s; acima disso, so com arco completo.**

### 2.4 Legenda do post (sem collab, n=135)
| Caracteristica da legenda | rel com | rel sem | acerto com | acerto sem |
|---|---|---|---|---|
| Termina em pergunta | 1,00 | 0,77 | 20% | 9% |
| Cita o nome do streamer | 0,99 | 0,76 | 20% | 8% |
| Tema do momento (GTA 6 no lancamento) | 1,15 | 0,73 | 27% | 9% |
| Legenda inteira em caixa alta | 0,59 | 0,89 | 9% | 13% |
| Contem "KKKK" | 0,77 | 0,78 | 0% | 13% |

- Pergunta tambem aumenta a taxa de comentarios (0,079% contra 0,048% das views).
- Legendas genericas ficam no fundo: `O final KKKKKKKKK` (rel 0,28), `Muito bom`, `Vem pra LOUD KKKK` (0,38).
- Legendas do topo nomeiam **quem + o que aconteceu + tensao**: `Simplesmente a GALOUCURA do GTA RP soltou
  uma nota repudiando o Paulinho`, `PAULINHO O LOKO VAI JOGAR O GTA 6 ANTES DE TODO MUNDO`.
- Caixa alta funciona **na tela** (manchete); **na legenda do post** inteira em caixa alta foi pior.

### 2.5 Tipo de conteudo que estoura
- **Conflito ou debate com lado a escolher:** serie `UM GAMER vs 30 MAES | ... Paulinho ganhou no
  argumento?` teve 3 de 4 episodios entre os maiores do perfil (rel 17,6 / 10,7 / 5,4).
- **Reacao emocional extrema a um evento real** (gol, virada): 4 dos 8 maiores do Casimiro.
- **Polemica com terceiro nomeado** (torcida, outro streamer, nota oficial).
- **Curiosidade ou misterio com teaser visual** (`MISTERIO no BRASIL ate o PERU?!`, rel 19,5).
- **Marco ou evento do momento** (lancamento do GTA 6, 1 milhao na Kick, estreia de serie).
- **Desafio com regra simples em IRL** (`Deixou a bola cair = 1 dose!`, rel 13,6).

Fundo recorrente: conversa sem evento (bebendo agua, "olha essa vibe"), react sem titulo, podcast sem
legenda, gameplay de jogo de gerenciamento, video horizontal com tarjas.

### 2.6 Engajamento
- Taxa de curtidas por view correlaciona com rel (Spearman 0,25); taxa de comentarios quase nao (0,08).
  Curtida acompanha alcance; comentario sozinho nao prediz estouro.

### 2.7 YouTube Shorts: frequencia nao canibaliza (@Clipadone, cortes do Bistecone)
Canal de cortes de um streamer medio (69 mil inscritos), 635 Shorts de fev a nov/2026, 595 maduros.
Resumo em `dados/analise-perfis/yt-clipadone-resumo.json`. Aqui `rel` = views / mediana dos 30 Shorts
vizinhos no tempo, para tirar o efeito do crescimento do canal.

- Passou de ~1 Short/dia (fev-jul, mediana 2-9 mil views) para ~4/dia desde agosto (intervalo mediano
  68 min, mediana 26-48 mil views). Crescimento coincide com a alta frequencia e com estouros de milhoes;
  correlacao, nao prova de causa.
- **Postar mais no dia nao reduziu a entrega de cada Short:** Spearman posts no dia x rel = -0,01. Taxa de
  acerto entre 21% e 35% em qualquer volume (1 a 6+ por dia). Views totais do dia sobem com o numero de
  posts (Spearman 0,67).
- **Intervalo curto nao prejudicou:** Shorts postados menos de 30 min apos o anterior tiveram rel 1,11;
  com 12 h+ de espaco, 0,99.
- **Postar logo apos um estouro nao prejudicou:** o Short seguinte a um com rel >= 5 teve rel 1,15 e 32% de
  acerto, contra 0,99 e 26%.
- Distribuicao muito concentrada: 10% dos Shorts somam 80% das views. Volume aumenta as chances de
  pegar um estouro.
- Duracao no YouTube repete o padrao do Instagram: 90 s+ teve 56% de acerto (n=32) contra 22-28% nas demais
  faixas. Canal posta Shorts de ate 3 min (provavelmente sem reivindicacao de direitos).
- Titulo: "virou" (transformacao absurda: "Bistecone virou lutador/rapper/fada?") teve 60% de acerto
  (n=15); terceiro nomeado (Cariani, Gabriel, Neymar) 36% contra 26%; "!!!" ficou abaixo da media (21%).
  Pergunta, nome do streamer e serie "Pt.N" foram neutros. Os maiores sao premissas absurdas ou de IA,
  nao momentos que dependem de conhecer o streamer.
- Horario e dia da semana nao mostraram padrao forte. Terca, quinta e sabado ficaram entre os piores dias
  (15-24% de acerto), o contrario do que diz a skill `youtube-shorts-expert`.

**Aplicado no codigo (20/11/2026):** `src/publish/scheduler.cjs` passou de 4-6 h de intervalo, 2 Shorts/dia
e pausa de 24 h apos viral para piso de 30 min, padrao de 1 h, teto adaptativo de 4 h, 4 Shorts/dia e sem
pausa viral. E um canal so: o `adaptInterval` segue comparando Shorts proximos com espacados no canal do
usuario e aumenta o intervalo se os proximos renderem 80% ou menos.

## 3. Regras praticas para o Cut Clip

1. **Frame 1 sempre com texto legivel**, a menos que a imagem sozinha conte a premissa. Prioridade:
   citacao forte da fala (aspas) > manchete com sujeito + evento > loop aberto ("ate que...").
2. **Manchete especifica, nunca generica.** Tem que ter sujeito nomeado e o que aconteceu. Evitar textos
   que servem para qualquer corte ("O final", "Muito bom", "O chat nao aguentou de rir").
3. **Duracao por tipo:** reacao ou piada seca < 15-30 s; historia ou debate so se tiver comeco, conflito e
   desfecho. Evitar 60-90 s.
4. **Layout vertical cheio ou dividido (streamer + conteudo).** Nunca horizontal com tarjas pretas.
5. **Legenda do post:** nome do streamer + evento + pergunta que divide opiniao. Caixa normal. Sem "KKKK"
   como conteudo principal. Tema do momento quando houver.
6. **Escolha do trecho:** priorizar conflito, reacao extrema a evento real, polemica com terceiro, misterio,
   marco. Descartar conversa sem evento, mesmo com chat agitado.
7. **Series vencedoras viram formato:** quando um tema estoura, repetir com o mesmo prefixo
   (`UM GAMER vs 30 MAES | ...`).
8. **Distribuicao:** quando possivel, collab ou repost pela conta do streamer; o efeito medido e maior que
   qualquer ajuste de edicao.
9. **Volume no YouTube Shorts:** varios Shorts por dia nao derrubaram a entrega individual no canal medido
   (2.7). Como poucos Shorts trazem quase todas as views, postar mais cortes bons aumenta as chances.
   Filtro de qualidade continua valendo; o limite e o numero de cortes que passam no checklist, nao o relogio.

## 4. Checklist para avaliar um corte (0 a 10)

| Criterio | Pontos |
|---|---|
| Frame 1 tem manchete, citacao ou premissa visual clara | 3 |
| Texto de tela e especifico (sujeito + evento), nao generico | 2 |
| Duracao fora da zona de 60-90 s, e longo so com arco completo | 1 |
| Tipo de conteudo da lista 2.5 | 2 |
| Layout vertical, sem tarjas | 1 |
| Legenda do post com nome + evento + pergunta | 1 |

7 ou mais: publicar. 4 a 6: reescrever manchete ou recortar. Abaixo de 4: descartar o trecho.

## 5. Ligacao com o codigo

- Os ganchos de tela saem de `src/media/prepare-media.cjs`: `quoteHook` (citacao da fala, 3 a 10 palavras,
  ate 54 caracteres), `chatHook`, `speechHook`, `editorialHook`, `contentHook`/`HOOK_FAMILIES` e a
  quebra em 2 linhas de 27 caracteres em `headlineLines`. Isso ja segue o formato do topo (manchete em
  2 linhas, caixa alta, citacao entre aspas).
- Ponto de atencao pelos dados: os fallbacks genericos de `contentHook` e `HOOK_FAMILIES`
  ("O chat nao aguentou de rir", "Isso saiu do controle muito rapido", sub "(espera ate o final)") sao do
  tipo que ficou no fundo. Prefira `quoteHook`/`chatHook`; o fallback generico deve ser ultimo recurso.
- Mudancas nesse arquivo sao do agente `preparacao-midia`; testes pelo `qa-testes`.

## 6. Repetir ou ampliar a coleta

1. No Chrome logado (Claude in Chrome), abrir `instagram.com/<perfil>/reels/`, rolar e ler os links
   `a[href*="/reel/"]`: cada um traz curtidas, comentarios e views em `span` (`textContent`). Salvar em
   `dados/analise-perfis/grid-<perfil>.csv` (`code;likes;comments;views`).
2. Para cada reel, abrir a pagina e ler `meta[property="og:description"]` (autor, data, legenda) e
   `video.duration`. Salvar em `meta-<perfil>.txt` (`code|dur|autor|Mes D, AAAA|legenda`).
3. Rodar: `.runtime\node.exe scripts\analise-perfis.cjs AAAA-MM-DD` (data da coleta). Gera
   `relatorio.json` e `dataset.csv`.
YouTube: abrir `youtube.com/@<canal>/shorts`, rolar ate carregar tudo e ler `ytm-shorts-lockup-view-model`
(titulo e views). Para cada id, buscar o HTML publico `/watch?v=<id>` na mesma aba e extrair `"publishDate"`
(fuso do Pacifico, somar 5 h para Brasilia), `"lengthSeconds"` e `"viewCount"`. Curtidas nao vem nesse HTML.

4. No Instagram o video e servido como blob (MSE), sem URL direta. Para transcrever ganchos com o Whisper seria preciso
   um downloader externo (nao instalado no projeto).

Atualize as tabelas desta skill quando a amostra crescer; acima de ~500 reels maduros vale testar uma
regressao (log de rel contra as caracteristicas) em vez de comparar medianas.
