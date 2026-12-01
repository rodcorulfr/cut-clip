# Ecossistema de estrategia viral do Cut Clip

Objetivo: decidir, com dados, o que o Cut Clip deve cortar, como apresentar, quando publicar e o que construir
em seguida. Cada agente tem um papel, todos leem as mesmas fontes e registram o que decidiram aqui.

## Camadas

| Camada | O que e | Onde |
|---|---|---|
| Conhecimento | Skills: o que sabemos e com que evidencia | `.claude/skills/*/SKILL.md` |
| Papeis | Agentes: quem mede, quem julga, quem decide, quem implementa | `.claude/agents/*.md` |
| Quadro compartilhado | Decisoes, experimentos, backlog e referencias | `docs/estrategia/` (esta pasta) |
| Memoria de cada agente | O que cada agente aprendeu entre sessoes | `.claude/agent-memory/<agente>/` |
| Dados brutos | Coletas e resumos | `dados/analise-perfis/` |

## Skills (conhecimento)

| Skill | Responde | Mantida por |
|---|---|---|
| `clip-expert` | Que trecho vira corte, gancho, titulo, duracao, layout, cadencia medida | analista-dados |
| `youtube-shorts-expert` | Mecanica da plataforma, KPIs, funil, horarios | analista-dados |
| `selecao-de-momentos` | Como achar os melhores momentos numa live ou VOD (sinais, nota, filtros) | curador-cortes |
| `monetizacao-direitos` | O que monetiza, conteudo reutilizado, direitos, modo comentario | estrategista-viral |
| `conselho-viral` | Como o ecossistema trabalha junto (rodada de decisao, quem chamar) | estrategista-viral |
| `ui-ux-architect` | Telas do painel | painel-ui |

## Agentes

Estrategia (novos):
- `estrategista-viral`: coordena. Le tudo, consulta os outros agentes, decide e registra em `decisoes.md`.
- `analista-dados`: mede. Coleta dados de canais de referencia e do proprio canal, atualiza as tabelas das skills.
- `curador-cortes`: julga. Da nota a cortes e candidatos de VOD com o checklist da `clip-expert`.
- `importacao-vod`: constroi a proxima funcionalidade (VOD completa -> 3 a 5 cortes).

Implementacao (existentes): `captura-live`, `monitores-chat`, `nichos-canais`, `receptor-kick`,
`preparacao-midia`, `editor-clipes`, `publicacao-youtube`, `servidor-api`, `painel-ui`, `qa-testes`.

## Como conversam

1. **Rodada de decisao** (skill `conselho-viral`): a sessao principal chama o `estrategista-viral`. Ele
   consulta o `analista-dados` (o que os numeros dizem) e o `curador-cortes` (o que a qualidade diz), e quando
   a decisao mexe em codigo, pergunta ao agente dono do arquivo o custo e o risco. Sai uma decisao com
   evidencia em `decisoes.md` e um brief para o agente que implementa.
2. **Implementacao**: o agente dono do codigo implementa o brief e o `qa-testes` verifica.
3. **Aprendizado**: o `analista-dados` mede o resultado no canal e atualiza a skill e o experimento.
   Resultado que contradiz uma regra muda a regra (foi assim com a cadencia em 20/11/2026).

Agentes so trocam informacao por estes arquivos ou pelo `estrategista-viral` (que pode chamar outros
agentes). Nada fica so na conversa: o que foi decidido vai para `decisoes.md`.

## Niveis de evidencia

Toda regra nas skills e toda decisao indica o nivel:

| Nivel | Significado | Exemplo |
|---|---|---|
| A | Medido em dados com amostra grande (n >= 200) | Frequencia nao canibaliza (635 Shorts) |
| B | Medido com amostra pequena ou um canal so | "virou" no titulo (n = 15) |
| C | Fonte externa: documentacao oficial, video de criador, opiniao especializada | Politica de conteudo reutilizado |
| D | Hipotese ainda nao medida | Modo comentario aumenta retencao |

Regra: dado do proprio canal vence dado de referencia, que vence fonte externa, que vence hipotese.
Nivel C ou D vira experimento em `experimentos.md` antes de virar regra fixa no codigo.

## Arquivos desta pasta

- `decisoes.md`: registro de decisoes (data, decisao, evidencia, status).
- `experimentos.md`: hipoteses a testar no proprio canal, com metrica e criterio de sucesso.
- `backlog.md`: o que construir, em ordem de prioridade.
- `referencias.md`: resumo das fontes analisadas (perfis, canais, videos, politicas).
- Especificacoes de funcionalidade ficam em `docs/specs/`.
