---
name: conselho-viral
description: Como o ecossistema de agentes e skills de estrategia viral do Cut Clip trabalha junto - quem chamar para cada pergunta, a rodada de decisao (medir, julgar, decidir, implementar, verificar, aprender), o quadro compartilhado em docs/estrategia e os niveis de evidencia. Use quando o pedido for sobre estrategia de crescimento, o que construir em seguida, mudar uma regra de corte ou publicacao, analisar um canal ou video de referencia, ou quando um agente precisar de outro.
---

# Conselho viral: como o ecossistema trabalha

Mapa completo: `docs/estrategia/README.md`. Este arquivo e o procedimento.

## 1. Quem chamar

| Pergunta | Agente | Skill de apoio |
|---|---|---|
| O que os numeros dizem? Analisar canal, perfil ou video de referencia; medir experimento | `analista-dados` | `clip-expert`, `youtube-shorts-expert` |
| Este corte (ou candidato de VOD) e bom? Qual nota? | `curador-cortes` | `clip-expert`, `selecao-de-momentos` |
| O que fazer, em que ordem, com que risco? | `estrategista-viral` | todas |
| Pode monetizar? Risco de direitos? | `estrategista-viral` | `monetizacao-direitos` |
| Implementar importacao de VOD | `importacao-vod` | `selecao-de-momentos` |
| Avaliar lives importadas que aguardam o curador | skill `curar-vod` (chama `curador-cortes`) | `selecao-de-momentos` |
| Implementar mudanca em corte, gancho, render | `preparacao-midia` | `clip-expert` |
| Implementar mudanca em agendamento e publicacao | `publicacao-youtube` | `youtube-shorts-expert` |
| Verificar e documentar testes | `qa-testes` | - |

## 2. Rodada de decisao

Usar quando a resposta muda o produto ou a estrategia.

1. **Pergunta**: escrever a pergunta em uma frase e o que mudaria conforme a resposta.
2. **Medir** (`analista-dados`): dados existentes primeiro (`dados/analise-perfis/`, metricas do proprio
   canal em `publications`); coleta nova so se faltar. Entrega numeros com n e nivel de evidencia.
3. **Julgar** (`curador-cortes`), quando envolve qualidade de corte: nota pela rubrica, exemplos bons e ruins.
4. **Custo e risco** (agente dono do codigo): o que muda, arquivos, testes afetados, risco.
5. **Decidir** (`estrategista-viral`): decisao, alternativa descartada e por que, nivel de evidencia,
   experimento de confirmacao se for C ou D. Registrar em `docs/estrategia/decisoes.md`.
6. **Implementar** (agente dono) a partir do brief da decisao; **verificar** (`qa-testes`).
7. **Aprender** (`analista-dados`): quando o experimento tiver amostra, medir, atualizar a skill e o
   status em `experimentos.md`. Resultado contrario muda a regra e gera nova decisao.

O usuario aprova decisoes que mudam o comportamento do app, custam dinheiro (API, ferramenta nova) ou
afetam monetizacao. O estrategista apresenta a recomendacao; nao aplica sozinho.

## 3. Regras para todos os agentes

- Ler `docs/estrategia/decisoes.md` antes de mudar comportamento de produto ligado a corte ou publicacao.
  Nao contradizer uma decisao aplicada sem abrir nova decisao.
- Toda afirmacao sobre "o que viraliza" cita o nivel de evidencia (A a D) e a fonte. Sem fonte = D.
- Dado do proprio canal > dado de referencia > fonte externa > hipotese.
- Agentes trocam informacao por arquivos (`docs/estrategia/`, `dados/analise-perfis/`) e pela memoria de
  agente (`.claude/agent-memory/<agente>/`). Nada importante fica so na conversa.
- Sem emojis e sem travessoes. Portugues, conciso. Verificar antes de afirmar (CLAUDE.md).

## 4. Manutencao do ecossistema

- Skill nova so quando houver um corpo de conhecimento que mais de um agente usa. Conhecimento de um agente
  so fica no proprio agente.
- Agente novo so quando houver um papel com dono claro (um modulo de codigo ou uma responsabilidade de
  decisao). Evitar dois agentes com o mesmo arquivo.
- Ao criar agente ou skill, atualizar `docs/estrategia/README.md` e a tabela 1 deste arquivo.
- Revisao mensal (`estrategista-viral`): skills com regra nivel C/D sem experimento, experimentos parados,
  backlog fora de ordem, memorias de agente desatualizadas.
