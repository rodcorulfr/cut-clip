---
name: curar-vod
description: Avalia as lives completas (VOD) que o Cut Clip deixou aguardando o curador - chama o agente curador-cortes para dar nota aos momentos transcritos, grava notas-curador.json e manda o app aplicar a escolha. Use quando o usuario digitar /curar-vod, pedir para avaliar ou curar as lives importadas, ou quando o painel mostrar "Aguardando curador".
---

# /curar-vod: curadoria das lives importadas

O Cut Clip importa a live, mede o volume, transcreve os momentos mais altos e para em
**"aguardando curador"**. Esta skill fecha o ciclo: o agente `curador-cortes` le cada momento, da nota pela
rubrica e escolhe o gancho; o app escolhe os 3 a 5 melhores e manda para a fila.

## Passo a passo

1. **Listar o que esta aguardando.** `GET http://127.0.0.1:4173/api/vod` (PowerShell:
   `Invoke-RestMethod http://127.0.0.1:4173/api/vod`) e filtrar `status = "aguardando curador"`.
   Se o app estiver fechado, procurar `dados/vod/*/pedido-curador.json` sem `notas-curador.json` ao lado.
   Nenhuma pendente: dizer isso e parar.
2. **Avaliar cada live com o agente `curador-cortes`** (uma chamada por live; varias lives podem ir em
   paralelo). Mandar no prompt: a pasta `dados/vod/<id>/`, o canal, o tema, quantos cortes, e o contrato
   abaixo. O agente grava `dados/vod/<id>/notas-curador.json`.
3. **Conferir** que o arquivo existe e e JSON valido com um item por candidato.
4. **Aplicar:** `POST http://127.0.0.1:4173/api/vod/<id>/curator` sem corpo (o app le o arquivo, valida e
   escolhe). PowerShell: `Invoke-RestMethod -Method Post http://127.0.0.1:4173/api/vod/<id>/curator`.
   O app recalcula a nota como soma dos criterios (com teto por criterio) e ignora momentos fora da lista.
5. **Relatar** ao usuario: por live, os momentos escolhidos (tempo, nota, tipo, gancho) e quantos ficaram
   abaixo de 60. Pelo link, os trechos escolhidos baixam em segundo plano; o painel mostra o progresso.

Se o usuario preferir nao esperar o curador numa live: `POST /api/vod/<id>/auto` usa a nota automatica.

## Contrato de notas-curador.json

```json
{ "notas": [
  { "id": 3,
    "criterios": { "autossuficiente": 25, "inicio": 15, "desfecho": 15, "tipo": 20, "gancho": 15, "intensidade": 8 },
    "eliminado": null,
    "tipo": "conflito",
    "gancho": "O Cariani virou policial?",
    "titulo": "Cariani virou policial no meio da live e ninguem entendeu",
    "justificativa": "Comeca no inicio da historia, tem desfecho com risada e nomeia o terceiro." }
] }
```

- Um item por candidato de `candidatos.json` (campo `id`). Momento sem item conta como "nao avaliado".
- `criterios`: pontos inteiros, tetos 25 / 15 / 15 / 20 / 15 / 10 (rubrica da `selecao-de-momentos` 3).
  A nota final e a soma; publicar exige >= 60.
- `eliminado`: motivo em texto quando cai num eliminatorio (precisa de contexto, conversa sem evento, musica
  com direitos, so jogo sem fala do streamer); senao `null`.
- `tipo`: um de `conflito`, `reacao`, `marco`, `misterio`, `desafio`, `transformacao`, `terceiro`, `outro`
  (`clip-expert` 2.5).
- `gancho`: frase para a tela, ate 54 caracteres, sem palavrao, especifica (citacao da fala entre aspas ou
  sujeito + evento; pergunta termina com "?"). Nunca inventar o que nao esta na fala. Sem frase boa: `null`.
- `titulo` e `justificativa`: opcionais, para registro e revisao.

## Regras
- Transcricao vem do Whisper base: nomes e palavras podem estar errados. Corrigir o gancho so quando o
  contexto deixar claro; na duvida, usar sujeito + evento sem nome.
- Nao mudar `candidatos.json` nem `notas.json` (nota automatica, guardada para comparar depois).
- Sem emojis e sem travessoes.
