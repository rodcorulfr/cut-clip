---
name: monetizacao-direitos
description: O que um canal de cortes pode monetizar no YouTube, politica de conteudo reutilizado (texto oficial resumido), direitos autorais e reivindicacoes, permissao do streamer, modo comentario e o que nunca fazer para burlar deteccao. Use ao decidir edicao, formato de canal, funcionalidades de transformacao (comentario, jump cuts, apoio visual), duracao com conteudo reivindicado e ao avaliar riscos de um corte.
---

# Monetizacao e direitos para canal de cortes

Fonte principal: Politicas de monetizacao de canais do YouTube, secao "Conteudo reutilizado"
(https://support.google.com/youtube/answer/1311392, lida em 20/11/2026). Nivel C (oficial). Releia a pagina
antes de decisoes grandes: a politica muda (em 15/07/2025 "conteudo repetitivo" virou "conteudo nao original").

## 1. O que a politica diz (resumo)

- **Conteudo reutilizado** = reutilizar conteudo que ja esta no YouTube ou em outra fonte **sem adicionar
  comentarios originais significativos, alteracoes consideraveis ou valor educacional ou de entretenimento**.
- Vale para o **canal inteiro**: videos em violacao podem tirar a monetizacao de todo o canal.
- Revisores olham os videos, a descricao do canal, titulos e descricoes dos videos.
- **Permissao do criador original nao resolve.** Reutilizacao e independente de direitos autorais: mesmo sem
  reivindicacao e com permissao, o canal pode violar a politica.
- Monetiza (exemplos oficiais relevantes): video de reacao com comentario sobre o original; filmagem editada
  de outros criadores **com narrativa e comentarios**; filmagem editada com efeitos visuais e de audio que
  demonstra **edicao significativa e exclusiva do canal**; conteudo em que o criador aparece ou explica como
  modificou.
- Nao monetiza (exemplos oficiais relevantes): **clipes de momentos reunidos por edicao com poucos ou nenhum
  comentario**; conteudo baixado ou copiado sem alteracoes significativas; conteudo enviado varias vezes por
  outros criadores; reacoes nao verbais sem comentario de voz; **pequenas mudancas** postadas como original.

## 2. O que isso significa para o Cut Clip

| Pratica | Risco | Posicao |
|---|---|---|
| Corte cru, so recortado e verticalizado | Alto: e o exemplo de "clipes reunidos com poucos comentarios" | Evitar como unico formato do canal |
| Layout proprio (camera + jogo), legenda palavra a palavra, gancho de tela, decupagem (jump cuts) | Medio: e edicao, mas sem voz propria pode nao bastar | Padrao minimo de todo corte |
| Imagens e videos de apoio sobre o assunto, zoom com quadros-chave | Reduz o risco | Bom complemento |
| **Comentario do dono do canal** (voz abrindo e fechando, opiniao, contexto) | Baixo: "narrativa e comentarios" e exemplo de conteudo que monetiza | Caminho recomendado para monetizar (backlog 5, experimento E5) |
| Espelhar imagem, filtro de cor, mascara, mudar tom ou velocidade do audio para "parecer diferente" | Alto: politica cita "pequenas mudancas" e musica com tom alterado como violacao | **Nunca.** Nao implementar no produto |

O canal pode ganhar alcance e seguidores sem monetizar no YouTube; renda alternativa citada em referencia:
programas de streamers que pagam por visualizacao de corte, campeonatos de cortes, IG e TikTok.

## 3. Direitos autorais (Content ID) e permissao

- Reivindicacao de direitos e outra politica: o dono pode monetizar o video ou bloquear.
- O Cut Clip limita o Short curto a 58 s por causa de monetizacao com conteudo reivindicado
  (`prepare-media.cjs`). A versao longa (61 s a 3 min) e permitida como Short no YouTube.
- Antes de operar um canal sobre um streamer, conferir se ele permite cortes (muitos incentivam; alguns
  reivindicam). Registrar a permissao em `docs/estrategia/referencias.md` quando houver.
- Musica de fundo da live (radio, playlist) gera reivindicacao: penalizar trechos dominados por musica
  (`selecao-de-momentos` 3).

## 4. Checklist de risco por corte

1. Ha edicao propria visivel (layout, legenda, gancho, decupagem)? Obrigatorio.
2. Ha comentario ou narrativa do dono? Recomendado para monetizar.
3. O trecho tem musica com direitos ou conteudo de terceiros sem reacao? Reduzir ou descartar.
4. O mesmo trecho ja foi postado por outros canais de corte do mesmo streamer? Preferir outro angulo ou outro
   momento ("conteudo enviado varias vezes por outros criadores").
5. Titulo e descricao deixam claro que e um corte com edicao do canal? Revisores olham isso.
