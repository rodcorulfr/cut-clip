# Experimentos no proprio canal

Cada experimento tem hipotese, metrica, criterio e dono. O `analista-dados` mede; o `estrategista-viral`
decide o que fazer com o resultado e registra em `decisoes.md`.

Metrica padrao: views na 1a hora (`payload.views1h` em `publications`) e em 24 h (`views24h`), normalizadas
pela mediana do canal no periodo. Amostra minima para concluir: 20 Shorts por grupo.

| Id | Hipotese | Nivel atual | Metrica | Criterio de sucesso | Status |
|---|---|---|---|---|---|
| E1 | Intervalo curto (30-60 min) rende igual a intervalo longo no nosso canal | A em outro canal | views1h dos Shorts com gap <= 60 min / gap > 3 h | razao >= 0,9 | em andamento desde 20/11/2026 (o `adaptInterval` ja calcula) |
| E2 | Shorts de 90 s+ com arco completo rendem mais que 25-58 s | A no IG, B no YouTube | views24h por faixa de duracao | 90 s+ com mediana >= 1,3x | proposto; depende de publicar a versao longa |
| E3 | Gancho especifico (citacao ou sujeito + evento) rende mais que o fallback generico | B (16 frames) | views1h por origem do gancho (`quoteHook`, `contentHook`...) | especifico >= 1,3x generico | proposto; exige gravar a origem do gancho no payload |
| E4 | Titulo com transformacao absurda ("X virou Y?") ou terceiro nomeado rende mais | B (n = 15 e 64) | views24h por padrao de titulo | >= 1,3x | proposto |
| E5 | Corte com comentario do dono do canal (voz abrindo e fechando) mantem a retencao e libera monetizacao | C | retencao media e status de monetizacao | retencao sem queda > 10% | proposto; depende do modo comentario (backlog) |
| E8 | Chat do replay e termos de evento acham os momentos de jogo que o volume perde; "evento de jogo" rende (D8) | B (recall 3/19) e C | recall contra os 19 trechos-ouro do @Clipadone; depois views24h de 5 cortes do tipo | >= 10/19 candidatos, >= 5 com nota >= 60; views24h >= mediana do canal | proposto |
| E6 | Publicar durante a live do streamer traz mais views (anel "AO VIVO") | C | views1h com live ativa x sem live | >= 1,2x | proposto |
