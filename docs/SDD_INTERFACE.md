# SDD: Reformulação visual e de usabilidade do painel Cut Clip

Versão 1.0 - 19/11/2026. Documento de especificação para execução por um modelo de menor custo (Sonnet 5.5 ou Haiku 5.5), tarefa a tarefa. Tudo que é preciso saber está aqui; não é necessário reanalisar a interface.

## 1. Objetivo

Melhorar hierarquia visual, legibilidade e usabilidade do painel web sem mudar comportamento de negócio, rotas, API ou nomes de `data-action`.

Fora do escopo:
- Backend (`src/**`), detector de picos, API.
- Frameworks, bundlers, bibliotecas externas, fontes externas. Continua HTML + CSS + JS puro.
- Reescrever `public/editor.js` por completo.

## 2. Arquivos envolvidos

| Arquivo | Tamanho | Papel |
|---|---|---|
| `public/styles.css` | 21 KB | Todo o CSS. Minificado em linhas longas, com remendos nas linhas 93-117. |
| `public/index.html` | 2 KB | Esqueleto: sidebar, topbar, `#view`, `#dialog`, `#notice`. |
| `public/app.js` | 105 KB | Renderização por `innerHTML`. Não ler inteiro: usar os números de linha abaixo. |
| `public/editor.js` | 18 KB | Editor de clipes (só T11 mexe nele). |
| `tests/panel-niches.test.cjs` | - | Testes do painel. Fazem `assert.match` sobre o HTML gerado. |

Mapa de `public/app.js` (linhas na versão de 19/11/2026):

| Função | Linha | Uso no SDD |
|---|---|---|
| `tell(message)` | 253 | T4 |
| `heading()` | 286 | - |
| `kanbanCard()` | 419 | T7 |
| `kanbanColumn()` | 444 | T8 |
| `queuePage()` | 454 | T7, T8 |
| `calendarPage()` | 510 | T10 |
| `credentialRow()` | 585 | T9 |
| `nicheOverview()` | 676 | T2 |
| `channelCard()` | 715 | T12 |
| `nicheDetail()` | 753 | T12 |
| `render()` | 821 | T8 |
| IIFE do menu recolhível | 1487-1513 | T0 |
| handler global de clique `[data-action]` | 1515 | T5 |
| `refreshMonitoring/Preparation/Niches` | 1547-1605 | T6 |
| `startApp()` | 1609 | T5 |

## 3. Regras para quem executa

1. Ler apenas o trecho do arquivo indicado na tarefa. Não reler após editar.
2. Manter todos os `data-action`, `data-id`, `id` de elementos e rotas `#hash`.
3. Textos em PT-BR, sem emojis e sem travessão (em-dash). Usar hífen ou ponto médio `·`.
4. Escapar todo dado dinâmico com `escapeHtml()`, como o código atual faz.
5. Espaçamentos só em múltiplos de 4px.
6. Respeitar `prefers-reduced-motion` em toda animação nova.
7. **Strings protegidas por teste** (não alterar a sequência exata de caracteres):
   - `Mensagens na última janela</p><strong>` e `Momentos detectados</p><strong>`
   - `Canais ao vivo</span><strong>N<small> de N` e `Mensagens por 10 s</span><strong>`
   - `class="channel-card state-live"` (o atributo `class` precisa terminar logo após `state-${state}`; não acrescentar classes depois nem antes)
   - `<h1>GTA VI</h1>`, `<h2>GTA VI</h2>`, `Abrir nicho`, `Criar nicho`, `Ver no monitoramento`, `msgs / 10 s`, `N ao vivo`
   - `aria-selected="true" data-action="channel-filter" data-id="all"` (ordem dos atributos do botão de aba)
   - `Tentar novamente`, `Desconectado`, `Captura automática ativa`, `Última atividade registrada`, `Atividade do chat, com N intervalos`
8. Ao fim de cada tarefa: rodar os testes (seção 7) e conferir no navegador (seção 8).

## 4. Linha de base dos testes (19/11/2026)

`.\.runtime\node.exe --test .\tests\*.test.cjs` -> 57 testes, 50 passam, **7 falham antes de qualquer mudança**. A causa vista no log: a IIFE do menu recolhível (`app.js:1497`) chama `sidebar.querySelector`, que não existe no DOM simulado do teste. A T0 corrige isso. Depois da T0 a meta é 57/57.

## 5. Design tokens (alvo)

Substituir a linha 1 e a linha 45 de `styles.css` por um único bloco `:root`. Todas as cores literais do arquivo passam a usar estas variáveis.

```css
:root{
  color-scheme:dark;
  /* superfícies, do fundo para cima */
  --bg-0:#0f1013;   /* body */
  --bg-1:#15171c;   /* sidebar, colunas do quadro, rodapé de card */
  --bg-2:#1b1d23;   /* cards, painéis, métricas */
  --bg-3:#23262e;   /* hover, item ativo, botão secundário */
  --field:#111318;  /* inputs, selects, blocos de código */
  --border:rgba(255,255,255,.08);
  --border-strong:rgba(255,255,255,.14);
  /* texto */
  --text-1:#ececf1;
  --text-2:#b4b7c3;  /* secundário */
  --text-3:#8b8fa0;  /* metadados; mínimo permitido, contraste AA sobre --bg-2 */
  /* destaque único */
  --accent:#d2fa70;
  --accent-ink:#161b0d;
  --accent-soft:rgba(210,250,112,.12);
  /* semânticas */
  --success:#5fd38d; --success-soft:rgba(95,211,141,.12);
  --info:#b7a4fb;    --info-soft:rgba(183,164,251,.12);
  --warning:#f5c26b; --warning-soft:rgba(245,194,107,.12);
  --danger:#ff6b6b;  --danger-soft:rgba(255,107,107,.12);
  --live:#ff4e5e;
  /* plataformas (só em tags de plataforma) */
  --twitch:#a970ff; --kick:#53fc18; --youtube:#ff4e5e;
  /* escala */
  --radius-sm:6px; --radius:8px; --radius-lg:12px;
  --topbar-h:56px;
  font-family:Inter,"Segoe UI",sans-serif;
}
```

Aliases temporários para não quebrar regras antigas durante a migração (remover no fim da T1): `--base:var(--bg-0); --surface:var(--bg-2); --line:var(--border); --ink:var(--text-1); --muted:var(--text-2); --lime:var(--accent); --purple:var(--info); --warn:var(--warning);`

**Regras de uso de cor**
- `--accent` (verde-limão) só em: `.primary`, indicador do item ativo no menu, foco (`:focus-visible`), `accent-color` de range. Nada mais.
- Nota/score, coluna "Aprovado", `.status`, `.flag-ok`, `.kpi.accent`, "Prontos para revisar": `--success`.
- Picos em gráficos (`.bar.peak`, `.spark span.peak`, `.legend .dot.peak`): `--warning`.
- Links de texto (`.text-button`, `.niche-card .open`): `--text-2`, hover `--text-1`.
- Ao vivo e erro não se distinguem só pela cor: ao vivo = ponto cheio com `.pulse` + texto "Ao vivo"; erro = anel vazado (`background:transparent; border:2px solid var(--danger)`) + texto do erro.
- "Aguardando..." e estados normais de progresso: `--text-2`. Só "Excluído em N min" e falhas usam `--danger`.

## 6. Tarefas

Ordem obrigatória: T0 -> T1 -> T2 -> T3 -> T4. Depois disso, T5 a T12 são independentes entre si (podem ir em qualquer ordem, uma por vez).

Coluna "Modelo": sugestão de menor custo que dá conta. O agente de projeto `painel-ui` cobre todas.

| ID | Fase | Tarefa | Modelo |
|---|---|---|---|
| T0 | 0 | Destravar os testes do painel | Haiku |
| T1 | 1 | Tokens e migração de cores | Sonnet |
| T2 | 1 | Hierarquia: uso do destaque e estados | Haiku |
| T3 | 1 | Tipografia, contraste e espaçamento | Haiku |
| T4 | 1 | Aviso com tom (sucesso, erro, info) | Haiku |
| T5 | 1 | Carregamento: skeleton e botões ocupados | Sonnet |
| T6 | 1 | Não redesenhar enquanto o usuário interage | Sonnet |
| T7 | 2 | Card da fila de cortes | Sonnet |
| T8 | 2 | Quadro com uma só rolagem | Sonnet |
| T9 | 2 | Shell: topbar, menu, credenciais | Haiku |
| T10 | 3 | Publicações como linha do tempo | Sonnet |
| T11 | 3 | Editor: estado vazio e legibilidade | Haiku |
| T12 | 3 | Detalhe do nicho: ao vivo primeiro | Haiku |

---

### T0 - Destravar os testes do painel

**Arquivo:** `public/app.js:1488-1491`.
**Mudança:** trocar a guarda `if (!sidebar) return;` por `if (typeof sidebar?.querySelector !== 'function') return;`.
**Aceite:** a suíte completa passa 57/57. Se algum teste ainda falhar, registrar o nome e a mensagem na seção 9 e seguir; não alterar os testes nesta tarefa.

### T1 - Tokens e migração de cores

**Arquivo:** `public/styles.css` (inteiro).
**Mudanças:**
1. Colocar o bloco `:root` da seção 5 no topo, com os aliases temporários. Remover a linha 45 (o segundo `:root`).
2. Substituir cada cor literal pela variável equivalente. Mapa:
   - `#101114` -> `--bg-0`; `#131419`, `#15161c` -> `--bg-1`; `#181a20`, `#1b1c26`, `#1c1e26`, `#1f2129` -> `--bg-2`; `#23262d`, `#24272e`, `#262934`, `#272733` -> `--bg-3`; `#111318`, `#0b0c10`, `#090a0d`, `#0d0e12` -> `--field`
   - `#2b2e37`, `#353444`, `#373b46`, `#3b3f4d`, `#3c3a50`, `#414552`, `#424655`, `#444753` -> `--border` ou `--border-strong` (inputs, dialog e botões usam `--border-strong`)
   - `#f3f3f6` -> `--text-1`; `#a5a8b6`, `#d0d2dd`, `#c4b4fb`, `#d6caff` -> `--text-2`; `#777b8a`, `#6d7080`, `#5a5e6c` -> `--text-3`
   - `#ffb5b9`, `#e5484d`, `#5b2f34` (borda) -> `--danger` (bordas com `color-mix(in srgb,var(--danger) 40%,transparent)`); fundos de erro -> `--danger-soft`
   - Fundos `#2a3122`, `#263324` -> `--success-soft`; `#536a42`, `#404735`, `#4d5a2c` -> `color-mix(in srgb,var(--success) 40%,transparent)`
   - `#5b507e`, `#4b4370` (barras normais) -> `color-mix(in srgb,var(--info) 45%,var(--bg-3))`
3. Unir `button.danger` (linha 97) e `.card-actions .no` numa regra única: `color:var(--danger); border-color:color-mix(in srgb,var(--danger) 40%,transparent)`.
4. Incorporar as regras das linhas 93-117 nos blocos correspondentes e apagar duplicatas. `#view{max-width:none}` substitui o `max-width:1380px` original (manter largura total).
5. Remover os aliases temporários e trocar os usos remanescentes pelos nomes novos.
**Aceite:** `Select-String -Path public/styles.css -Pattern '#[0-9a-fA-F]{3,8}\b'` só encontra cores dentro do bloco `:root` e a cor `#fff` do `.badge-live`. As telas ficam visualmente equivalentes (mesmo tema escuro), sem elementos sem cor.

### T2 - Hierarquia: uso do destaque e estados

**Arquivos:** `public/styles.css`; `public/app.js` só onde indicado.
**Mudanças:** aplicar as "Regras de uso de cor" da seção 5:
- `.score`, `.card-score`, `.kpi.accent strong`, `.accent`, `.column-ok h2`, `.status`, `.flag-ok` -> `--success`.
- `.bar.peak`, `.spark span.peak`, `.legend .dot.peak` -> `--warning`.
- `.text-button`, `.niche-card .open` -> `--text-2`, hover `--text-1`.
- `nav a[aria-current=page]`: fundo `--bg-3`, cor `--text-1`, e indicador `box-shadow: inset 3px 0 0 var(--accent)`; o ícone fica `--text-1` (não verde).
- `.card-countdown` -> `--text-2`. Para o contador de exclusão, em `queuePage()` (`app.js:490`), adicionar a classe `card-countdown is-danger` e criar `.card-countdown.is-danger{color:var(--danger)}`.
- `.state-error`: anel vazado (ver seção 5). `.state-waiting` -> `--warning`. `.state-live` mantém `--live`.
- `:focus-visible{outline:2px solid var(--accent);outline-offset:2px}` para `a, button, input, select, textarea, [tabindex]`.
**Aceite:** na tela Nichos, o único verde-limão é o botão "+ Criar nicho" e o indicador do menu. Na Fila, "Aguardando a gravação" aparece em cinza.

### T3 - Tipografia, contraste e espaçamento

**Arquivo:** `public/styles.css`.
**Mudanças:**
- Tamanho mínimo de texto: 12px. Trocar todo `font-size:11px` por `12px` e `9px` (`.score small`) por `11px` em caixa alta com `letter-spacing:.04em`.
- Títulos (`h1`, `h2`, `.section-head h2`, `.column h2`, `.card h3`): `letter-spacing:-.02em`, peso 600 a 700. `.heading h1` fica `clamp(26px,3vw,34px)` com `letter-spacing:-.03em`.
- `font-variant-numeric:tabular-nums` em: `.kpi strong`, `.metric strong`, `.niche-stats strong`, `.channel-stats dd`, `.card-score`, `.card-live`, `.card-meta`, `.column header span`, `.tabs button span`, `.editor-time`, `.credential p`.
- Normalizar espaçamentos fora da escala de 4px. Mapa: 5->4, 6->8 (gaps de 6 podem ficar 8), 9->8, 10->8 ou 12, 11->12, 13->12, 14->16, 15->16, 17->16, 18->16, 19->20, 22->24, 23->24, 25->24, 29->28, 33->32, 35->32, 47->40. Raios: usar `--radius-sm`, `--radius`, `--radius-lg`.
- `p{color:var(--text-2)}`; metadados (`.card-meta`, `.channel-sub`, `.chart-labels`, `.kpi span`, `.metric p`) em `--text-3`.
**Aceite:** nenhum `font-size` abaixo de 12px exceto `.score small`. Nenhum padding, margin ou gap fora da escala de 4px.

### T4 - Aviso com tom

**Arquivos:** `public/app.js:253-257` e chamadas de `tell(`; `public/styles.css` (`#notice`).
**Mudanças:**
1. Nova assinatura `tell(message, tone = 'info')`, com `tone` em `'info' | 'success' | 'error'`. Definir `notice.dataset.tone = tone` e `notice.setAttribute('role', tone === 'error' ? 'alert' : 'status')`. Erros ficam 6000 ms na tela; os demais, 3600 ms.
2. Revisar as 35 chamadas de `tell(` com `Grep` (não ler o arquivo inteiro). Passar `'error'` nas que estão dentro de `catch`, nas que exibem `error.message` e nas que comunicam falha ("não", "falhou", "indisponível", "pendente"). Passar `'success'` nas confirmações ("aprovado", "salvo", "copiado", "publicado", "removido").
3. CSS: `#notice[data-tone=info]` com `--bg-3`/`--border-strong`; `[data-tone=success]` com `--success-soft` e borda success; `[data-tone=error]` com `--danger-soft`, borda danger e texto `--text-1`. Adicionar `box-shadow:0 8px 24px rgba(0,0,0,.35)` e `border-radius:var(--radius)`.
**Aceite:** desligar o servidor e clicar em uma ação gera aviso vermelho. Aprovar um corte gera aviso verde.

### T5 - Carregamento: skeleton e botões ocupados

**Arquivos:** `public/app.js` (`startApp` linha 1613; handler de clique linha 1515); `public/styles.css`.
**Mudanças:**
1. Criar `function skeleton()` que retorna: bloco de título (2 barras), linha de 4 `.kpi` vazios e 2 painéis. Usar elementos `<div class="sk">` com `aria-hidden="true"` e um `<p class="visually-hidden" role="status">Abrindo o espaço de trabalho…</p>`.
2. Em `startApp()` trocar `view.innerHTML = '<p>Abrindo o espaço de trabalho…</p>'` por `view.innerHTML = skeleton()`.
3. CSS: `.sk{background:linear-gradient(90deg,var(--bg-2),var(--bg-3),var(--bg-2));background-size:200% 100%;animation:sk 1.4s infinite;border-radius:var(--radius)}`, `@keyframes sk{to{background-position:-200% 0}}`, desligar a animação em `prefers-reduced-motion`. Criar `.visually-hidden` (padrão clip 1px).
4. Botão ocupado: no handler global de clique, guardar o retorno de `actions[action](...)`. Se for uma Promise: `button.disabled = true; button.setAttribute('aria-busy','true')`, e no `finally`, se `button.isConnected`, reverter. CSS: `button[aria-busy=true]{position:relative;color:transparent}` + pseudo-elemento `::after` com spinner de 14px em `currentColor` (usar `border` + `border-top-color:transparent` + `animation:spin .7s linear infinite`). Como o texto fica transparente, usar no spinner `border-color: var(--text-1)`. Em `.primary`, usar `var(--accent-ink)`.
5. O erro de inicialização (`startApp`, linha 1624) passa a usar o mesmo visual do estado vazio (`.empty`) com o texto atual e o botão "Tentar novamente". Manter o id `retry-startup` e o texto exato.
**Aceite:** com a rede limitada no navegador, a abertura mostra o skeleton. "Tentar novamente" continua no HTML de erro (teste protegido). Clicar em "Atualizar todos" desabilita o botão até a resposta chegar.

### T6 - Não redesenhar enquanto o usuário interage

**Arquivo:** `public/app.js` (1547-1605).
**Mudanças:**
1. Criar `function userBusy()`, que retorna `true` se: `window.getSelection?.()?.toString()` não está vazio; ou `document.activeElement` é `INPUT`, `SELECT` ou `TEXTAREA` dentro de `view`; ou há um botão pressionado (registrar `pointerdown`/`pointerup` em `document` numa flag `pointerHeld`).
2. Nas três funções `refresh*`, quando a condição de redesenho for verdadeira e `userBusy()` também, marcar `pendingRender = true` em vez de chamar `render()`.
3. Em `pointerup`, `focusout` e `selectionchange` (com debounce de 300 ms): se `pendingRender && !userBusy() && !dialog.open`, chamar `render()` e zerar a flag.
4. No teste o `document` é simulado: usar `?.` em `getSelection` e checar `typeof document.addEventListener === 'function'` antes de registrar.
**Aceite:** com a Fila aberta, selecionar o texto de um card e esperar 10 s: a seleção não some. Abrir o select "Ordenar por" e esperar: ele não fecha sozinho.

### T7 - Card da fila de cortes

**Arquivos:** `public/app.js` (`kanbanCard` 419-442, `queuePage` 461-464 e 476); `public/styles.css` (bloco `.card`).
**Mudanças:**
1. Criar o helper `ago(timestamp)`: "agora" (< 1 min), "há N min" (< 60), "há N h" (< 24) ou `date.format(timestamp)`.
2. Nova estrutura do card (mesma assinatura da função):
   - Linha 1 (`.card-top`): tag do canal à esquerda. À direita, a métrica principal: `${number.format(clip.ratio)}× o chat` quando `clip.ratio` é finito; senão, `Nota ${clip.score}`. Elemento `<span class="card-score" title="Nota ${clip.score} de 100 · ${ratio}× a média do chat">`.
   - Linha 2: `<h3>` com o título (sem mudança).
   - Linha 3 (`.card-meta`, linha única com `text-overflow:ellipsis`): status · `capturado ${ago(captured)}` · `curta N s`. O `title` do `<p>` recebe o texto completo de hoje (horário da live e data em Brasília).
   - A linha `.card-live` passa a mostrar só `Live ${clock(start)} · ${clock(end - start)}`, em `--text-3`.
   - Views, erro e ações: sem mudança de conteúdo.
3. Ações de Revisar (`pendingActions`, linha 463): "Assistir" (secundário), "Aprovar" (`.ok`), e "Reprovar" vira botão de ícone: `<button class="no icon-button" data-action="quick-reject" data-id="..." title="Reprovar" aria-label="Reprovar">✕</button>`. Mesma troca na linha 476.
4. CSS: `.card-actions{flex-wrap:nowrap}` com o botão de ícone empurrado para a direita (`margin-left:auto`). `.card` com `gap:8px` e `padding:12px`. Hover do card: `border-color:var(--border-strong)`.
**Aceite:** em 1440px com 5 colunas, cada card de Revisar mostra as 3 ações em uma linha. Os metadados ocupam uma linha. Passar o mouse mostra a data completa.
**Nota para o backlog (fora do escopo):** todos os cortes observados têm nota 100. A nota está saturada no detector (`src/monitors/detector.js`, agente `monitores-chat`). A T7 só contorna isso na interface.

### T8 - Quadro com uma só rolagem

**Arquivos:** `public/app.js` (`render` 821; `queuePage`; `calendarPage`); `public/styles.css`.
**Mudanças:**
1. No início de `render()`, executar `view.classList?.remove('page-board')`. No fim de `queuePage()`, executar `view.classList?.add('page-board')`. Usar `?.` por causa do DOM simulado.
2. CSS, só acima de 980px:
   ```css
   @media (min-width:981px){
     #view.page-board{display:flex;flex-direction:column;height:calc(100vh - var(--topbar-h));overflow:hidden;padding-bottom:16px}
     .page-board .board{flex:1;min-height:0;margin-bottom:0}
     .page-board .column{display:flex;flex-direction:column;min-height:0;max-height:100%}
     .page-board .column-cards{flex:1;max-height:none;overflow:auto}
   }
   ```
3. Botões do cabeçalho da Fila (linha 496-498): "Atualizar todos" -> "Reprocessar todos"; "Refazer N no formato novo" -> "Atualizar N para o novo formato". Manter `title` e `data-action`.
4. Mover o link "Publicação no YouTube →" (linha 502) para fora de `.filters`, no grupo `.actions` do cabeçalho, como "Ver publicações".
**Aceite:** em 1440x900 a página da Fila não rola. Só as colunas rolam. Abaixo de 980px, volta a rolar a página.

### T9 - Shell: topbar, menu, credenciais

**Arquivos:** `public/index.html`; `public/styles.css`; `public/app.js` (`credentialRow` 585-595).
**Mudanças:**
1. Topbar com `height:var(--topbar-h)`.
2. Menu: nova ordem e ícones distintos. Itens: Monitoramento `◉`, Nichos `◇`, Fila de cortes `☰`, Editor de clipes `◫`, Publicações `▦`. Depois um rótulo `<p class="nav-label">Configurações</p>` com Contas `◎` e Credenciais `◈`. `.nav-label{font-size:12px;color:var(--text-3);text-transform:uppercase;letter-spacing:.06em;padding:16px 12px 4px}`.
3. `.sidebar{gap:32px}` (era 47px).
4. Credenciais: "Remover" recebe `class="danger"` e vai por último. "Mostrar"/"Ocultar" e "Copiar" recebem `class="ghost"` (`background:transparent;border-color:transparent;color:var(--text-2)`, hover `--bg-3`). O valor mascarado (`code`) fica em `--text-1` com 13px.
**Aceite:** os ícones do menu são todos diferentes. Monitoramento é o primeiro item. Em Credenciais, só "Remover" tem cor de perigo.

### T10 - Publicações como linha do tempo

**Arquivos:** `public/app.js` (`calendarPage` 510-541); `public/styles.css`.
**Mudanças:**
1. Substituir o `<div class="board">` de 3 colunas por seções em sequência:
   - "Precisa de atenção" (só se `problems.length > 0`): painel com borda `--danger` e grid de cards.
   - "Próximos": `scheduled` agrupado por dia de `slot_at`, com cabeçalhos "Hoje", "Amanhã" ou `dd/mm, dia da semana` (`Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'})`). Estado vazio: "Nada agendado agora."
   - "Publicados recentemente": `published` (até 40).
2. Cada seção usa `.timeline-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}` e reutiliza a função `card` existente.
3. Cabeçalho de dia: `.day-head{font-size:13px;font-weight:600;color:var(--text-2);margin:16px 0 8px}` com a contagem em `--text-3`.
4. Seção "Reservas" e a mensagem de YouTube desconectado: sem mudança.
**Aceite:** sem erros, "Precisa de atenção" não aparece. Os agendados aparecem separados por dia, em ordem crescente.

### T11 - Editor: estado vazio e legibilidade

**Arquivos:** `public/styles.css` (linhas 13-31); `public/editor.js` (só o markup da prévia e do input de arquivo; localizar com `Grep "editor-phone|editor-file"`).
**Mudanças:**
1. `.editor-settings:disabled{opacity:1}`. Labels de campo desabilitado em `--text-3`; inputs desabilitados com `background:var(--bg-1)` e `color:var(--text-3)`.
2. Estado vazio dentro de `.editor-phone` (markup em `editor.js:68`) enquanto não há vídeo: `<div class="editor-empty">Escolha um vídeo em "Vídeo de origem" para ver a prévia.</div>`, sobreposto e centralizado (`.editor-phone{position:relative}`, `.editor-empty{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center}`), em `--text-3`, com 13px. Mostrar/esconder no mesmo ponto em que o fieldset é habilitado (`editor.js:189`, `settings.disabled = !ready || ...`): `emptyHint.hidden = ready`.
3. Input de arquivo: estilizar `input[type=file]::file-selector-button` igual a `button` (fundo `--bg-3`, borda `--border-strong`, raio `--radius`, `padding:8px 12px`, `margin-right:12px`).
**Aceite:** sem vídeo, a prévia mostra a orientação e os campos ficam legíveis, embora desabilitados.

### T12 - Detalhe do nicho: ao vivo primeiro

**Arquivos:** `public/app.js` (`nicheDetail` 761, `channelCard` 727-732); `public/styles.css`.
**Mudanças:**
1. Ordenar `visible` por estado: `live` (0), `error` (1), `waiting` (2), demais (3). Desempate pelo nome.
2. Em `channelCard`, quando `!metrics.live && !image`: não renderizar o bloco `.preview` 16:9. No lugar, colocar o `.badge` dentro de `.channel-title`, em fluxo normal (classe extra `badge-inline` no `<span class="badge ...">`). **Não mexer no atributo `class` do `<article>`** (teste protegido).
3. Cabeçalho do nicho: deixar "+ Adicionar canal" como `.primary` e "Ver cortes" como secundário. "Conectar pendentes" e "Desconectar todos" passam a usar `class="ghost"` (definida na T9; se a T9 ainda não foi feita, criar a regra aqui).
**Aceite:** canais ao vivo aparecem primeiro. Cards offline são mais baixos, sem o quadrado com a letra. Os testes do painel passam.

## 7. Verificação por tarefa

```powershell
.\.runtime\node.exe --test .\tests\*.test.cjs
```

Meta: 57/57 a partir da T0. Se um teste quebrar por causa de uma string protegida, corrigir o código, não o teste. Se o teste estiver mesmo obsoleto, registrar na seção 9 e acionar o agente `qa-testes`.

## 8. Conferência visual

App local em `http://127.0.0.1:4173` (portas de 4173 a 4177). Reiniciar o app após mudar `public/` só se o navegador não recarregar: `scripts/Reiniciar_Cut_Clip.ps1`.

Conferir, em 1440x900 e 375x812:
- `#niches`, `#niches/<id>`, `#monitor`, `#queue`, `#editor`, `#calendar`, `#accounts`, `#credentials`
- Sem rolagem horizontal da página em 375px.
- Alternar teclado (Tab): o foco é sempre visível.

## 9. Registro de execução

| Tarefa | Data | Modelo | Testes | Observações |
|---|---|---|---|---|
| T0 | 19/11/2026 | Sonnet 5.5 | 57/57 | Guarda da IIFE do menu trocada por `typeof sidebar?.querySelector !== 'function'`. |
| T1 | 19/11/2026 | Sonnet 5.5 | 57/57 | Tokens aplicados direto (sem aliases temporários). Duplicatas das linhas 93-117 incorporadas; regras mortas de `.board-4/5` removidas (a regra auto-fit já as sobrescrevia). `.status`, `.flag-ok`, `.score` etc. seguem em `--accent` até a T2. Conferência visual pendente. |
| T2 | 19/11/2026 | Sonnet 5.5 | 57/57 | Regras da seção 5 aplicadas. Extras: `.dot`/`.environment span`, `.card-actions .ok` e `.publish-publicado` passaram para `--success`. O "Cut Clip" da marca (`.brand`) segue em `--accent` por ser logotipo. Conferência visual pendente. |
| T3 | 19/11/2026 | Sonnet 5.5 | 57/57 | Espaçamento normalizado por script (1->0, 2/3->4, 7->8, 21/26->20/24 além do mapa do SDD). Raios simples migrados para tokens; pílulas (20px) e raios de 3-4px mantidos. Regras de título, tabular-nums e metadados em bloco novo "Tipografia e metadados". Conferência visual pendente. |
| T4 | 19/11/2026 | Sonnet 5.5 | 57/57 | `tell(message, tone)` com info/success/error (erro 6000 ms, role alert). 35 chamadas classificadas; `save()` repassa `success`; "Autorize o Cut Clip..." fica info; "Nenhum corte pronto..." fica info. `#notice` movido para 16px. Teste manual (servidor desligado -> vermelho; aprovar -> verde) pendente. |
| T5 | 19/11/2026 | Sonnet 5.5 | 57/57 | `skeleton()`, botão ocupado no handler global (ignora cliques enquanto `aria-busy`), CSS de skeleton/spinner/`.visually-hidden`. Erro de inicialização usa `.empty` com texto e `#retry-startup` inalterados. Conferência no navegador pendente. |
| T6 | 19/11/2026 | Sonnet 5.5 | 57/57 | `userBusy()`, `renderUnlessBusy()` e `pendingRender` nas três `refresh*` (incluindo o render do catch de monitoramento). Reenvio com debounce de 300 ms em pointerup, focusout e selectionchange. Usa `globalThis.getSelection?.()` por causa do DOM simulado. Aceite manual (selecao por 10 s, select aberto) pendente. |
| T7 | 19/11/2026 | Sonnet 5.5 | 57/57 | `ago()`, nova estrutura do card, "Reprovar" como botão de ícone (✕) nos dois pontos de `queuePage`. Quando há publicação, o horário agendado segue na linha de metadados. Conferência visual em 1440px pendente. |
| T8 | 19/11/2026 | Sonnet 5.5 | 57/57 | Classe `page-board` adicionada/removida em `render()`/`queuePage()`, CSS acima de 980px, botões renomeados e link "Ver publicações" movido para `.actions`. Antecipei o item 1 da T9 (`.topbar{height:var(--topbar-h)}`, 56px) para a altura calculada bater com a topbar real; `calendarPage` não foi alterada (T10 trata). Conferência em 1440x900 pendente. |
| T9 | 19/11/2026 | Sonnet 5.5 | 57/57 | Menu reordenado com ícones distintos e rótulo "Configurações" (oculto abaixo de 650px, onde o menu vira linha). `.sidebar` gap 32px editado na regra original para não sobrepor o gap do mobile. Credenciais: `ghost` em Mostrar/Copiar, `danger` em Remover. Topbar já feita na T8. Conferência visual pendente. |
| T10 | 19/11/2026 | Sonnet 5.5 | 57/57 | `calendarPage` com seções "Precisa de atenção" (só com erros), "Próximos" agrupado por dia (Hoje, Amanhã, dd/mm, dia da semana; sem horário vira "Sem horário") e "Publicados recentemente". Reservas e aviso de YouTube desconectado intactos. Conferência visual pendente. |
| T11 | 19/11/2026 | Sonnet 5.5 | 57/57 | `.editor-empty` dentro de `.editor-phone`, ligado/desligado em `setReady()` (`emptyHint.hidden = ready`); CSS de legibilidade dos campos desabilitados e do `::file-selector-button`. Regra antiga `opacity:.48` removida. Conferência visual pendente. |
| Seção 8 | 19/11/2026 | Sonnet 5.5 | 57/57 | Conferido no navegador: 1440x900 sem rolagem da página na Fila e sem rolagem horizontal nas 7 telas, ações em uma linha, metadados em uma linha, nenhum texto abaixo de 12px, sem erros de console; 375x812 sem rolagem horizontal (a Fila tinha 22px de excesso; corrigido com `.heading .actions{flex-wrap:wrap}`); foco por Tab com anel `--accent`; detalhe do nicho com ao vivo primeiro e offline sem `.preview`. Não conferido: Editor com vídeo carregado, `#niches` sem canais, calendário com erros, cores por inspeção visual detalhada, T4 (aviso vermelho/verde) e T6 (seleção por 10 s). |
| T12 | 19/11/2026 | Sonnet 5.5 | 57/57 | Canais ordenados por estado (ao vivo, erro, aguardando, demais) e nome. Cards sem transmissão não renderizam `.preview`; o badge vai para `.channel-title` com `badge-inline`. `class` do `<article>` intacto. "Conectar pendentes" e "Desconectar todos" com `ghost`. Conferência visual pendente. |
