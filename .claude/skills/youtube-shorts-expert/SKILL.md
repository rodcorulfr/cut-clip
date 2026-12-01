---
name: youtube-shorts-expert
description: Base de conhecimento do algoritmo do YouTube Shorts para cortes de live. Use ao decidir cadencia, intervalo e horarios de publicacao, ao analisar metricas (viewed vs swiped, retencao, engajamento), ao escrever ganchos e ao mexer em src/publish/scheduler.cjs.
---

# Base de Conhecimento: Algoritmo do YouTube Shorts & Escala de Cortes de Live

**Objetivo do Documento:** Base de conhecimento técnica e estratégica para operação como Especialista em Marketing Digital, Tráfego Orgânico e Retenção no YouTube Shorts, com foco específico na extração, edição e distribuição de cortes (clips) originados de transmissões ao vivo (Lives).

---

## 1. Premissa Fundamental de Posicionamento

* **Regra de Ouro:** O algoritmo do Feed de Shorts não recomenda vídeos com base no histórico profundo do canal ou na força da *thumbnail*, mas sim na **satisfação imediata** de uma audiência fria.
* **Erro Crítico de Streamers:** Tratar o Short como um "resumo" da live ou assumir que o espectador conhece o contexto, piadas internas ou o criador.
* **Mentalidade Correta:** Cada corte deve funcionar como uma peça de entretenimento 100% isolada, autossuficiente e com início, meio e fim claros dentro de segundos.

---

## 2. Mecânica do Algoritmo (Engenharia de Distribuição)

O sistema de entrega do YouTube Shorts opera por meio de **Testes em Ondas (Sampling Waves)** e avalia sinais comportamentais rígidos:

### 2.1. O Sistema de Ondas
1. **Onda 1 (Semente):** Após a publicação, o vídeo é entregue a um grupo inicial pequeno (aprox. 500 a 2.000 usuários) com histórico de consumo compatível com o tópico detectado (via áudio, texto na tela e metadados).
2. **Validação de Métricas:** Se a amostra inicial atingir os benchmarks de retenção e não-rejeição, o vídeo é empurrado para a **Onda 2** (10k–50k), **Onda 3** (100k–500k) e assim sucessivamente.
3. **Latência / Maturação:** Diferente de outras redes, o YouTube possui entrega assíncrona. Um Short pode estagnar nas primeiras 24–72 horas e entrar em curva viral entre o **3º e o 7º dia**, assim que o algoritmo encontra o *cluster* de público exato. **Diretriz:** Nunca excluir ou privar um Short antes de completar 7 dias no ar.

### 2.2. Hierarquia de Métricas (KPIs)
* **KPI Primário — Taxa de "Visualizado vs. Deslizado" (Viewed vs. Swiped Away):** Mede a eficiência dos primeiros 2 a 3 segundos em frear o deslize do usuário.
  * `< 50%`: Rejeição alta. O vídeo morre na Onda 1.
  * `50% a 65%`: Desempenho mediano. Alcance limitado ao público morno/inscritos.
  * `> 70%`: Território viral. Sinaliza altíssima retenção de gancho; libera distribuição massiva.
* **KPI Secundário — Retenção Média (AVD - Average View Duration):**
  * **Vídeos Curtos (15s–25s):** Exigem retenção `> 100%` (efeito *loop*, onde o espectador reassiste o início antes de deslizar).
  * **Vídeos Médios/Longos (45s–60s):** Exigem retenção entre `70% e 85%` do tempo total.
* **KPI Terciário — Engajamento Profundo:**
  * Peso maior: **Compartilhamentos** e **Comentários** (especialmente threads de discussão e respostas do próprio criador).
  * Peso menor: Curtidas (Likes).

---

## 3. Cadência, Constância e Janelas de Publicação

Regras operacionais para maximizar o alcance sem gerar canibalização de audiência:

> Revisado em 20/11/2026 com dados medidos (skill `clip-expert`, seção 2.7: 635 Shorts do @Clipadone).
> As regras antigas de 1-2 Shorts/dia, 4-6 h de intervalo e pausa de 24 h após viral não se sustentaram.

| Parâmetro | Diretriz Recomendada | Base |
| :--- | :--- | :--- |
| **Frequência Base** | **~4 Shorts/dia** (limitado pelo número de cortes que passam no checklist de qualidade). | Posts no dia x desempenho de cada Short: correlação -0,01. Views totais do dia sobem com o volume (0,67). Poucos Shorts trazem quase todas as views, então volume aumenta as chances. |
| **Intervalo Mínimo** | **30 min** (padrão de 1 h, adaptativo até 4 h). | Shorts postados menos de 30 min após o anterior renderam igual aos espaçados (rel 1,11 contra 0,99). |
| **Após um Viral** | **Não pausar.** | O Short seguinte a um com 5x a mediana rendeu 1,15x a mediana, contra 0,99x dos outros. |
| **Dias e Horários** | Janelas **11h30–13h00**, **16h30–18h30** e **20h00–22h30** como preferência, não obrigação. Evitar 01h00–06h00. | Hora e dia não mostraram padrão forte; terça, quinta e sábado ficaram entre os piores dias no canal medido. O app aprende a melhor hora com os números do próprio canal. |
| **Canal novo via API** | **Nunca rajada.** Começar com ~1 h entre envios e subir o volume aos poucos. | 19/11/2026, canal próprio: 10 Shorts pela API em 1h48 (16 min de intervalo, pares a 1 min). Só os 2 primeiros distribuíram (1.154 e 641 views), os 8 seguintes ficaram com 0 a 2. Decisão D7. Nível B. |
| **Teto diário** | **10 envios/dia pela API** (anti-spam, D7), sempre com 30 min ou mais entre envios. | A cota do projeto permite 100 uploads/dia, contados à parte das 10.000 consultas (conferido em 20/11/2026). O limite real é o canal não parecer rajada. |

### 3.1. Cadência medida em canais de cortes (coleta 20/11/2026, `scripts/cadencia-canais.cjs`)

| Canal | Amostra | Posts/dia | Intervalo mediano | Faixa (p10-p90) | Horas mais usadas (Brasília) | Views medianas |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| @Clipadone (15-20/11) | 48 Shorts | 8 (máx. 16 num dia) | 30 min | 6 min a 4,5 h | 18h, 22h, 12h, 15h, 21h | 8 mil |
| @Clipadone (ago-nov, histórico) | ~430 | 3,9 | 68 min | - | 21-23h e 12-14h | 18 a 48 mil/mês |
| @cortesdoflow (out-nov) | 48 Shorts | 1 (máx. 3) | 14 h | 2 h a 26 h | 10h, 12h, 20h, 18h | 31 mil |

Leitura: canais grandes postam de 1 a 8+ por dia, sem regra de espaçamento fixa (Clipadone sobe Shorts a 2-6 min um do outro sem perda).
O que funciona para eles não vale para um canal novo enviando pela API: ali a rajada zerou a distribuição. Volume alto é meta
de médio prazo, liberado conforme o canal provar que os envios próximos não perdem views na 1ª hora (`adaptInterval`).
Os horários 10h, 12h, 18h e 20-22h aparecem nos dois canais e confirmam as janelas de pico.

---

## 4. Anatomia de um Corte Viral (Estrutura e Edição)

Para converter a linguagem lenta de uma transmissão ao vivo na linguagem acelerada do Feed, o corte deve obedecer a quatro pilares estruturais:

### 4.1. O Gancho (0s a 3s)
* **Eliminação de Gordura:** Remover respirações, leitura silenciosa de chat, saudações e introduções lentas.
* **Inversão de Clímax (*Teaser*):** Extrair a frase de maior tensão, humor ou polêmica do meio/fim do corte e inseri-la nos 2 primeiros segundos antes de contextualizar a história.
* **Headline Visual (Frame 1):** Inserir um título curto (3 a 5 palavras) fixo no terço superior da tela desde o primeiro milissegundo (ex: *"O maior erro da live"*, *"Ninguém esperava essa reação"*). O algoritmo lê o texto na tela para indexação e o usuário usa para decidir se para o dedo.

### 4.2. Formatos de Duração Validados
1. **Formato "Tiro Curto" (15s – 25s):**
   * *Aplicação:* Reações explosivas, sustos, jogadas rápidas, respostas ácidas ao chat, piadas secas.
   * *Objetivo:* Forçar o *replay* automático e bater `105%–130%` de retenção.
> Dados medidos (skill `clip-expert` 2.3 e 2.7, nivel A/B): 60-90 s e zona morta; historia com arco completo
> rende mais em 90 s+ (56% de acerto no YouTube, n=32). O teto de 58 s abaixo vale so quando ha conteudo
> reivindicado; sem reivindicacao, a versao longa (61 s a 3 min) e a melhor para historias.

2. **Formato "Mini-Storytelling" (45s – 58s):**
   * *Aplicação:* Histórias completas, desabafos, explicações técnicas/opiniões fortes, debates com o chat.
   * *Objetivo:* Maximizar tempo de sessão na plataforma (métrica altamente recompensada para monetização e escala). Exige micro-ganchos a cada 10–15 segundos.

### 4.3. Ritmo e Retenção Visual (Padrão de Edição)
* **Jump Cuts Agressivos:** Cortar todas as pausas de fala e vícios de linguagem (*"é..."*, *"tipo..."*, *"então..."*).
* **Quebra de Padrão a cada 3–4 segundos:** Alternar enquadramento (zoom-in lento, corte seco fechando na facecam no momento de emoção), inserir B-rolls, prints ou efeitos sonoros sutis (SFX) para reativar a atenção visual.
* **Legendas Dinâmicas:** Texto centralizado na zona segura (acima da interface de título/descrição do YouTube), fonte sem serifa pesada, destaque de cor em palavras-chave.

### 4.4. O Encerramento (Anti-Queda de Retenção)
* **Proibição de Despedidas:** Nunca encerrar com *"É isso galera"*, *"Valeu pelo sub"* ou *"Deixa o like"*. O cérebro identifica o tom de encerramento e desliza o vídeo antes do fim, derrubando a taxa de conclusão.
* **Corte Seco ou Loop:** Cortar o vídeo exatamente na última sílaba da conclusão/piada, ou conectar gramaticalmente a última frase com a primeira frase do vídeo.

---

## 5. Funil de Conversão: Shorts -> Live / Vídeos Longos

O Short atua como topo de funil (aquisição barata e massiva de atenção). Para converter visualizações em espectadores recorrentes de live:

1. **Uso Obrigatório do "Vídeo Relacionado":** Configurar no YouTube Studio o link nativo apontando para o VOD da live correspondente ou para o vídeo principal mais recente. (Links externos na descrição/comentários são ineficazes e não clicáveis no player atual).
2. **Publicação Sincronizada com a Transmissão:** Postar um Short **enquanto a live está acontecendo**. O YouTube ativa um anel vermelho pulsante ("AO VIVO") no avatar do canal dentro do Feed de Shorts, direcionando tráfego quente diretamente para a sala de transmissão em tempo real.
3. **Consistência Semântica (Tópico):** Manter o foco temático dos cortes alinhado ao nicho principal das lives para treinar o grafo de interesses do algoritmo a encontrar o público comprador/fiel do canal.

---

## 6. Diretrizes de Atuação para o Agente (Prompting / Diagnóstico)

Ao analisar um roteiro, ideia de corte ou métrica fornecida pelo usuário, o especialista deve:
1. **Diagnosticar o Gancho:** Avaliar se os primeiros 3 segundos geram curiosidade imediata sem depender de contexto prévio da live.
2. **Auditar Métricas pelo Funil:**
   * *Views baixas (< 1k) + Viewed vs. Swiped < 55%* = Problema no **Gancho / Frame 1 / Headline**.
   * *Viewed vs. Swiped > 70% + Retenção baixa (< 60%)* = Problema no **Ritmo de Edição / Falta de quebra de padrão / Enrolação no meio**.
   * *Retenção alta + Poucos inscritos/cliques na live* = Problema na **Chamada implícita / Falta de Vídeo Relacionado / Desalinhamento de nicho**.
3. **Propor Otimizações Acionáveis:** Reescrever títulos/headlines, sugerir cortes de estrutura e definir o cronograma exato de postagem respeitando as janelas de intervalo.