# Backlog estrategico

Ordem = prioridade. Cada item aponta a evidencia e o agente dono. O `estrategista-viral` reordena quando
chega dado novo; mudancas de ordem vao para `decisoes.md`.

| # | Item | Por que | Evidencia | Dono |
|---|---|---|---|---|
| 1 | Importar VOD completa e tirar 3 a 5 cortes (`docs/specs/importar-vod.md`). Fases 1 (arquivo), 2 (link via yt-dlp) e 3 (curador no Claude Code, `/curar-vod`) prontas em 20/11/2026; proximas: sinais extras (fase 4) e notas x views (fase 5) | Multiplica o volume de cortes bons sem depender de estar ao vivo; volume aumenta a chance de estouro | A (volume, 2.7) + C (fluxo de referencia) | importacao-vod |
| 1b | Feito em 20/11/2026 para o juiz curador: o gancho do `notas-curador.json` e o primeiro candidato no render. Pendente: tempo total da analise (Whisper ~45 s por momento) | Gancho especifico rende mais que generico | B | preparacao-midia, importacao-vod |
| 2 | Gravar a origem do gancho e o padrao do titulo em `publicacao.json` e no payload da publicacao | Sem isso nao da para medir E3 e E4 | D | preparacao-midia, publicacao-youtube |
| 3 | Fallback generico de gancho como ultimo recurso (preferir citacao e chat) | Ganchos genericos ficaram no fundo | B | preparacao-midia |
| 4 | Jump cuts automaticos (remover silencios e respiros) | Ritmo; tambem conta como edicao propria contra conteudo reutilizado | C | preparacao-midia |
| 5 | Modo comentario: voz do dono abrindo e fechando o corte | YouTube nao monetiza clipe reunido "com poucos ou nenhum comentario"; narrativa e comentario monetizam | C (politica oficial) | preparacao-midia, painel-ui |
| 6 | Publicar a versao longa (90 s+) quando o corte tem arco completo | 90 s+ teve 56% de acerto no YouTube e 39% no IG | A/B | publicacao-youtube, curador-cortes |
| 7 | Sinal "mais repetidos" do YouTube na escolha de momentos de VOD do YouTube | Mostra o que o publico ja reassistiu | C | importacao-vod |
| 8 | Painel de experimentos: views1h/24h por grupo (gap, duracao, gancho, titulo) | Fecha o ciclo de aprendizado sem coleta manual | D | painel-ui, servidor-api |
| 9 | Vincular "video relacionado" (VOD ou live) no Short | Funil Short -> live | C | publicacao-youtube |

Fora de escopo por decisao: espelhar imagem, distorcer ou mudar tom do audio para "enganar" a deteccao de
conteudo reutilizado. A politica do YouTube trata "pequenas mudancas" como violacao, e isso pode remover a
monetizacao do canal inteiro (`monetizacao-direitos`).
