# Revisao de usabilidade e design do painel Cut Clip (21/11/2026)

Base: leitura de `public/index.html`, `public/app.js`, `public/styles.css`, `src/server.cjs`, `scripts/Reiniciar_Cut_Clip.ps1` e os pontos levantados pelo usuario. As telas nao foram inspecionadas com o app rodando; validar visualmente na implementacao.

## 1. Bugs (corrigir primeiro)

### 1.1 "Fechar Cut Clip" nao fecha a janela
- Fluxo: `closeCutClip()` (`public/app.js:1135`) chama `POST /api/server-control {action:'close'}` e depois `window.close()`.
- `window.close()` e ignorado pelo navegador em janela que nao foi aberta por script (a janela `--app` foi aberta pelo `spawn` em `src/server.cjs:851`). Logo, o fechamento depende 100% do script `Reiniciar_Cut_Clip.ps1 -CloseApplication`.
- O script (`scripts/Reiniciar_Cut_Clip.ps1:13-25`) tem tres filtros frageis que juntos quase nunca batem:
  1. `MainWindowTitle -match '^Cut Clip\s+[-–—]\s+Central de opera'`: o Chrome em modo app costuma prefixar/alterar o titulo; e so o processo raiz do navegador tem `MainWindowTitle`.
  2. `|StartTime - CreationDate| <= 2s`: compara a mesma informacao vinda de duas APIs; diferencas de fuso/precisao derrubam o candidato.
  3. Se o perfil ja estava aberto (segunda abertura), a janela pertence a um processo antigo cujo titulo pode ser outra aba.
- Correcao proposta: guardar o PID do processo do navegador retornado pelo `spawn` em `openWindow()` e, no `close`, encerrar a arvore desse PID (`taskkill /PID <pid> /T`) ou, como fallback, todos os processos cujo `--user-data-dir` seja o perfil dedicado do Cut Clip (o perfil e exclusivo, entao nao ha risco de fechar outras janelas do usuario). Remover o filtro de titulo e de idade.
- UX: depois do clique, trocar a tela por um estado final "Cut Clip encerrado. Pode fechar esta janela." caso a janela sobreviva, em vez de deixar o painel morto sem servidor.
- Dono: agente `servidor-api`.

### 1.2 Pre-visualizacao da live da Kick nao aparece
- `previewImage()` (`public/app.js:916`) aceita apenas URLs de `static-cdn.jtvnw.net` (Twitch) e `i.ytimg.com` (YouTube). Qualquer miniatura da Kick e descartada.
- Alem disso `src/monitors/kick.cjs` nao preenche `thumbnail`/`thumbnail_url` no objeto `stream`, entao nao ha URL para mostrar.
- Correcao: o monitor da Kick deve preencher `stream.thumbnail` com a miniatura que a API oficial da Kick devolve para o livestream (confirmar o campo na documentacao da API antes de codar) e incluir o dominio do CDN da Kick na allowlist de `previewImage`. Enquanto nao houver imagem, mostrar o fallback com a cor da Kick (ja existe `.preview-fallback.platform-kick`).
- Donos: `monitores-chat` (dado) e `painel-ui` (allowlist).

## 2. Arquitetura da informacao

Problema central: o menu mistura "o que eu faco todo dia" com "onde eu configuro", e duas telas de configuracao (Contas, Credenciais) se sobrepoem.

### Hoje
| Item | Mistura |
|---|---|
| Contas | YouTube (publicar), Instagram, TikTok, tunel da Kick (assistir), cadastro manual de perfis |
| Credenciais | tokens Twitch/Kick (assistir) + chaves de publicacao + receptor Kick repetido |
| Parametros | um campo so |

O tunel/receptor da Kick aparece em Contas **e** em Credenciais. "Nota minima" existe em Parametros (gerar clipe) **e** no painel do YouTube (publicar sozinho), com o mesmo nome.

### Proposta: separar por intencao, nao por tipo de dado
```
OPERACAO
  Ao vivo            (antigo Monitoramento + Nichos fundidos, grade de cards)
  Cortes             (Fila)
  Editor
  Publicacoes        (calendario)
CONEXOES
  Fontes de live     Twitch, Kick (com tunel), YouTube   -> "de onde eu assisto"
  Destinos           YouTube Shorts, TikTok, Instagram    -> "para onde eu posto"
AJUSTES
  Regras             nota para gerar corte, nota para publicar sozinho, detector
```
- Cada conexao vira **um card por plataforma** com: logo, estado (Conectado / Falta configurar / Erro), conta conectada, ultimo uso, e um unico botao principal. Tokens ficam dentro de "Detalhes tecnicos" recolhido (progressive disclosure). A tela de Credenciais deixa de existir como pagina; o cofre continua igual por baixo.
- Cada card diz em uma frase para que serve: "Usado para ler o chat e gravar a live" / "Usado para publicar os cortes".
- "Cadastro local" de perfis manuais: mover para dentro do card do destino correspondente.

## 3. Monitoramento (Ao vivo)

Problemas:
- O `<select>` de Fonte (`app.js:442`) lista todos os canais de todos os nichos em texto corrido ("Nicho · Plataforma · Canal"). Nao mostra quem esta online e exige abrir o select para descobrir.
- "Abrir Twitch/Kick" leva para fora do app; o usuario nao quer sair.
- Nao ha separacao visual por plataforma.

Proposta (padrao de multiview de ferramentas como escharts/StreamGrid e mosaicos de monitoramento):
1. **Grade de cards, um por canal**, ordenados: Ao vivo primeiro (por espectadores), depois Conectando, depois Offline recolhidos em uma linha compacta.
2. Card: miniatura 16:9 atualizada por minuto (snapshot, nao video, para nao pesar), selo da plataforma com a cor dela, nome, categoria, tempo no ar, espectadores, sparkline do chat, contador "picos hoje / para revisar".
3. **Filtros em chips** no topo: Todos | Twitch | Kick | YouTube, e chips de nicho. Contagem em cada chip ("Kick 3").
4. Clicar no card abre o **detalhe in-app** (painel lateral ou pagina) com o grafico de atividade atual. "Abrir no site" vira acao secundaria com icone de link externo, nao botao principal.
5. Simulacao sai da lista de fontes e vira um botao "Modo demonstracao" discreto.
6. Mensagens de estado empilhadas (`app.js:449-456`, ate 6 paragrafos soltos) viram uma unica faixa de status com icone e acao ("Captura ativa", "Falta modelo de legendas: Instalar").

### Nichos
- Dentro do nicho, agrupar canais por plataforma (cabecalho com logo + contagem) ou ao menos selo colorido por card. Hoje so o fallback tem a cor.
- Fundir a visao do nicho com a grade de Ao vivo: o nicho vira um filtro, nao uma tela paralela.

## 4. Parametros (Regras)

- Hoje: um formulario dentro de `.account` com o botao "Salvar" logo abaixo do campo (`app.js:829-833`).
- Proposta:
  - Barra de acao **fixa no canto inferior direito** (sticky footer) que so aparece quando ha alteracao nao salva: "2 alteracoes . Descartar . Salvar". Botao com estado `disabled` + "Salvando..." durante a requisicao e toast de sucesso.
  - Campo numerico vira **slider + valor** (0 a 100) com marcacoes e uma frase dinamica: "Com 80, cerca de X de cada 10 picos viram corte" (usar dado real quando houver).
  - Agrupar em secoes: Deteccao (sensibilidade, que hoje esta num dialogo escondido em Monitoramento), Geracao de cortes (nota minima), Publicacao automatica (nota para publicar, modo). Nomes distintos para as duas notas.
  - Aviso ao sair da pagina com alteracoes nao salvas.

## 5. Sistema visual novo

Tendencias 2026 relevantes para um painel operacional (fontes no fim):
- Dark-first, menos "chrome" e mais densidade de informacao, sem perder calma visual (referencia citada: Linear).
- Progressive disclosure: detalhe tecnico escondido ate ser pedido.
- Layout modular: visao geral em cards + detalhe sob demanda.
- Monitoramento de muitas lives com snapshots de baixa frequencia em vez de players, para escaneamento rapido.

Direcao proposta:
- **Tokens**: fundo base `#0E0F12`, superficie `#16181D`, superficie elevada `#1E2027`, bordas `rgb(255 255 255 / .08)`, texto principal `#E7E8EA`, secundario `#9A9DA6`. Nada de preto/branco puro.
- **Um accent so** (ex.: violeta ou verde-limao) para CTA principal e estado ativo. Cores de plataforma (Twitch roxo, Kick verde, YouTube vermelho) usadas **apenas** em selos pequenos, nunca em botoes, para nao competir com o accent.
- **Tipografia**: Inter ou Geist; titulos 600 com tracking -0.02em; numeros com `font-variant-numeric: tabular-nums`.
- **Icones**: trocar os glifos Unicode do menu (`◉ ◇ ☰ ◫ ▦ ◎ ◈ ⚙`) por um conjunto SVG consistente (Lucide), que renderiza igual em qualquer fonte.
- **Espacamento** em multiplos de 4/8 px; cards com 16-24 px de padding; raio 10-12 px.
- **Estados obrigatorios** em toda lista: skeleton no formato do card, vazio com acao direta ("Nenhum canal. Adicionar canal"), erro com "Tentar de novo".
- **Status** sempre com ponto + texto (nao so cor) para acessibilidade.

## 6. Outros achados de usabilidade

- Topbar "Central de operacoes / X" e o chip de modo ocupam espaco sem acao; trocar por busca rapida/atalho (Ctrl+K) ou pelo resumo global "3 ao vivo . 5 para revisar".
- Dialogos de importacao usam `<select>` para escolhas de 2 opcoes (Origem, Quem escolhe): trocar por segmented control.
- Botoes "Copiar" sem feedback visivel confirmado no codigo lido: garantir toast "Copiado".
- Varios textos de ajuda longos dentro das telas (ex.: tunel da Kick): mover para tooltip "?" ou link "Como configurar".
- Fila: filtros Nicho/Streamer/Ordenar em selects; com poucos valores, chips sao mais rapidos.

## 7. Ordem sugerida

1. Bugs 1.1 e 1.2.
2. Tokens visuais + icones (base para todo o resto, baixo risco).
3. Reorganizar Conexoes (Fontes / Destinos) e eliminar a pagina Credenciais.
4. Grade de cards de Ao vivo com filtros por plataforma e nicho.
5. Pagina Regras com barra de salvar fixa.

## Fontes
- [SaaS Dashboard Design Trends in 2026 (DEV Community)](https://dev.to/thekitbase/saas-dashboard-design-trends-in-2026-with-examples-121m)
- [The Anatomy of High-Performance SaaS Dashboard Design: 2026 (SaaSFrame)](https://www.saasframe.io/blog/the-anatomy-of-high-performance-saas-dashboard-design-2026-trends-patterns)
- [Why SaaS Products Are Moving Toward Denser Interfaces in 2026 (Portotheme)](https://www.portotheme.com/?p=48228)
- [7 SaaS UI design trends 2026](https://saasui.design/blog/7-saas-ui-design-trends-2026)
- [Multiwatch Streams: Twitch, Kick e YouTube (escharts)](https://escharts.com/multistream-viewer)
- [StreamGrid (AlternativeTo)](https://alternativeto.net/software/streamgrid/about)
- [Mosaic de monitoramento com snapshots (ImpleoTV)](https://impleotv.com/content/skyview/help/user-guide/mosaic.html)
- [Castr Multiview](https://docs.castr.com/en/articles/10363776-multiview-monitoring-multiple-livestreams-at-once)
