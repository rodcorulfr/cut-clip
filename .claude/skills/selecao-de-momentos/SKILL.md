---
name: selecao-de-momentos
description: Como achar os melhores momentos de uma live ou VOD longa para virar corte - sinais (volume, chat, transcricao, risadas, "mais repetidos" do YouTube), nota de 0 a 100 com regras de autossuficiencia, filtros e escolha de 3 a 5 cortes variados. Use ao mexer na deteccao de picos (src/monitors/detector.js, src/media/audio-peak.cjs, interestCurve em prepare-media.cjs), ao construir ou ajustar a importacao de VOD e ao julgar candidatos a corte.
---

# Selecao de momentos

Uma live de 4 h tem poucos minutos que funcionam para quem nunca viu o streamer. Achar esse minuto e o
trabalho de verdade. Esta skill define **como encontrar candidatos, como dar nota e como escolher**.
O que faz um corte bom depois de escolhido (gancho, titulo, duracao, layout) esta na `clip-expert`.

## 1. Funil

```
VOD inteira -> candidatos por sinais baratos -> transcricao so dos candidatos -> nota 0-100 -> 3 a 5 cortes
  (horas)        (dezenas a centenas)              (janelas de ~2 min)            (filtros)     (variados)
```

Referencia real (nivel C): 4 h -> 163 picos de volume -> 5 com nota >= 60 -> 3 cortes em 9 min.
Sinais caros (transcricao, modelo de linguagem) so rodam nos candidatos, nunca na VOD inteira, salvo se o
custo for aceitavel (ver 5).

## 2. Sinais e peso

| Sinal | Como medir | Forca | No codigo hoje |
|---|---|---|---|
| Velocidade do chat | mensagens por janela contra a mediana movel | Forte quando existe (ao vivo, replay de chat) | `src/monitors/detector.js` |
| Volume do audio | RMS a cada 0,5 s, pico >= +6 dB sobre a mediana | Forte para grito, susto, risada | `src/media/audio-peak.cjs` (`audioPeak`, `audioLevels`) |
| Risadas e reacoes na fala | marcas do Whisper ([Risos]), "KKK" no chat | Media | `cleanCues`, `interestCurve` |
| Piada repetida / nome chamado varias vezes | `findMotif` | Media, otima para gancho | `prepare-media.cjs` |
| "Mais repetidos" do YouTube | grafico de calor da linha do tempo de VODs do YouTube | Forte (o publico ja reassistiu) | nao existe; a validar como ler |
| Termos de evento | gol, morreu, ganhou, comprou, briga, nome de terceiro, tema do momento | Media | `HOOK_FAMILIES` (parcial) |

Live de jogo (D8, nivel B): audio comprimido satura (max_volume 0 dB); eventos do jogo ficam so 1,5 a 6 dB acima
do entorno. Em 2 lives de GTA VI o volume achou 3 de 19 trechos que um canal de referencia cortou. Em jogo, volume
sozinho nao basta: somar chat do replay e termos de evento da transcricao.

Combinacao: candidato = pico em pelo menos um sinal forte. Picos a menos de 45 s um do outro viram um
candidato so (o mais alto define o centro).

## 3. Nota de 0 a 100 (rubrica)

Avaliar a janela de transcricao em volta do candidato (~60 s antes, ~60 s depois).

| Criterio | Pontos | Fonte |
|---|---|---|
| Autossuficiente: entende quem nunca viu a live | 25 | referencia (C) + `youtube-shorts-expert` 1 |
| Comeca no inicio de um pensamento ou acao, nao no meio de um raciocinio | 15 | referencia (C) |
| Tem desfecho claro (reacao, punchline, resultado) | 15 | `clip-expert` 2.3 |
| Tipo de conteudo que estoura (`clip-expert` 2.5: conflito, reacao extrema a evento real, polemica com terceiro nomeado, misterio, marco, desafio simples, transformacao absurda) | 20 | A/B |
| Rende gancho especifico de frame 1 (citacao forte ou sujeito + evento) | 15 | B |
| Intensidade dos sinais (chat, volume, risadas) | 10 | A |

Eliminatorios (nota 0 sem discussao):
- precisa de contexto anterior da live para fazer sentido;
- conversa sem evento ("bebendo agua", "olha essa vibe"), mesmo com chat agitado (`clip-expert` 2.5);
- trecho dominado por musica com direitos, conteudo de terceiro sem reacao, ou material que viola
  diretrizes da plataforma;
- palavrao ou conteudo que o filtro `PROFANITY` derrubaria no gancho e nao ha alternativa.

Tipo "evento de jogo" (D8, proposta, nivel C): achado, perseguicao, policia, acidente, corrida, compra, morte no
jogo conta no criterio de tipo mesmo sem fala forte, se houver voz ou reacao do streamer no trecho e o gancho
descrever o evento (sujeito + evento, ex.: "Achou o Porsche 718 no GTA VI"). Jogo sem nenhuma voz do streamer
continua eliminado. Duracao 15 a 45 s. Compilacao de melhores momentos: fora (conteudo reutilizado).

Corte de nota: publicar >= 60; 45 a 59 so se faltar material e com gancho reescrito; < 45 descarta.

## 4. Escolha final de 3 a 5

1. Ordenar por nota.
2. Diversidade: no maximo 2 do mesmo tipo de conteudo; distancia minima de 5 min entre cortes da mesma VOD,
   salvo serie ("Pt.1/Pt.2", que conta como um item).
3. Duracao por tipo (`clip-expert` 2.3): reacao ou piada < 30 s; historia, debate ou polemica com arco
   completo pode ser versao longa (61 s a 3 min). Evitar 60-90 s sem arco.
4. Se o tema do momento aparece (ex.: lancamento de jogo), priorizar o candidato que o cita.
5. Menos de 3 cortes com nota >= 60: entregar so os que passaram e dizer quantos ficaram abaixo. Nao completar
   com corte fraco (o canal de referencia perdeu views postando "qualquer corte").

## 5. Quem da a nota

- **Heuristica local** (sem custo): sinais da tabela 2 + `interestCurve` + regras simples de autossuficiencia
  (comeca apos pausa de fala, termina apos risada ou pausa). Rapida, mas fraca em "precisa de contexto".
- **Modelo de linguagem** (melhor em autossuficiencia e tipo de conteudo): recebe a janela de transcricao e
  esta rubrica, devolve nota e justificativa por criterio. Opcoes: API paga, modelo local (Ollama, mais
  lento e pior) ou o agente `curador-cortes` no Claude Code lendo um `candidatos.json` exportado.
- Qualquer que seja o juiz, gravar nota por criterio no candidato para o `analista-dados` cruzar depois com
  as views (calibrar os pesos desta rubrica com dados do proprio canal).

## 6. Ao vivo x VOD

| | Ao vivo (hoje) | VOD (proxima funcionalidade) |
|---|---|---|
| Gatilho | pico de chat em tempo real | varredura completa depois |
| Prazo | publicar ate 30 min apos o pico | sem pressa; escolher os melhores |
| Chat | sempre disponivel | depende da plataforma (replay de chat nem sempre acessivel) |
| Volume | so em volta do pico | a VOD inteira (audio so, barato) |
| Escolha | todo pico acima da nota minima | os 3 a 5 melhores da VOD |

Especificacao: `docs/specs/importar-vod.md`.
